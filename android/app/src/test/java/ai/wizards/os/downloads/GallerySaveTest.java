package ai.wizards.os.downloads;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStreamReader;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/**
 * wizard-ux issue 2651: Save on a Messenger photo goes straight into Gallery. The fetch runs here against a real HTTP
 * server standing in for the box's Messenger media address (?save=<name>, ticketed), with the WebView's cookie and
 * user agent, and only a real photo/video answer is ever written.
 */
public class GallerySaveTest {
    private static final byte[] JPEG = {(byte) 0xff, (byte) 0xd8, (byte) 0xff, (byte) 0xe0, 1, 2, 3, 4, (byte) 0xff, (byte) 0xd9};
    private FakeBox box;
    private final AtomicReference<String> cookie = new AtomicReference<>(), agent = new AtomicReference<>();
    private String base;

    /** A plain-socket HTTP/1.1 server (the unit-test classpath has no com.sun.net.httpserver). */
    private final class FakeBox implements Runnable {
        final ServerSocket socket;
        FakeBox() throws IOException { socket = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1")); new Thread(this, "fake-box").start(); }
        int port() { return socket.getLocalPort(); }
        void stop() { try { socket.close(); } catch (IOException ignored) { } }
        @Override public void run() {
            while (!socket.isClosed()) {
                try (Socket s = socket.accept()) {
                    BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.ISO_8859_1));
                    String path = in.readLine().split(" ")[1];
                    for (String h; (h = in.readLine()) != null && !h.isEmpty(); ) {
                        String low = h.toLowerCase(Locale.ROOT);
                        if (low.startsWith("cookie:")) cookie.set(h.substring(7).trim());
                        if (low.startsWith("user-agent:")) agent.set(h.substring(11).trim());
                    }
                    answer(s.getOutputStream(), path.replaceAll("\\?.*", ""));
                } catch (IOException | RuntimeException e) { /* closed */ }
            }
        }
        void answer(OutputStream o, String path) throws IOException {
            switch (path) {
                case "/messenger/api/unified/media/m1": // what Messenger answers a Save: the original as an attachment
                    send(o, 200, "image/jpeg\r\nContent-Disposition: attachment; filename=\"Messenger photo.jpg\"", JPEG); break;
                case "/messenger/api/unified/media/expired": // a ticket that no longer opens it
                    send(o, 401, "application/json", "{\"ok\":false,\"error\":{\"code\":\"unauthorized\"}}".getBytes(StandardCharsets.UTF_8)); break;
                case "/messenger/api/unified/media/page": // a 200 that is not the photo (a sign-in page)
                    send(o, 200, "text/html", "<!doctype html><p>Open Messenger from Wizard</p>".getBytes(StandardCharsets.UTF_8)); break;
                case "/messenger/api/unified/media/generic":
                    send(o, 200, "application/octet-stream", JPEG); break;
                default:
                    send(o, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8));
            }
        }
        void send(OutputStream o, int status, String type, byte[] body) throws IOException {
            o.write(("HTTP/1.1 " + status + " X\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                    + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            o.write(body);
            o.flush();
        }
    }

    @Before public void up() throws IOException {
        box = new FakeBox();
        base = "http://127.0.0.1:" + box.port() + "/messenger/api/unified/media/";
    }

    @After public void down() { box.stop(); }

    @Test public void savesThePhotoWithTheWebViewsCredentials() throws IOException {
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        List<String> opened = new ArrayList<>();
        String mime = GalleryFetch.fetch(base + "m1?save=Messenger%20photo.jpg&t=ticket", "wizard_messenger_session=abc",
                "Mozilla/5.0 WizardOS-Android/0.10.121", "image/jpeg", m -> { opened.add(m); return file; });
        assertEquals("image/jpeg", mime);
        assertEquals(List.of("image/jpeg"), opened);
        assertArrayEquals(JPEG, file.toByteArray());
        assertEquals("wizard_messenger_session=abc", cookie.get());
        assertEquals("Mozilla/5.0 WizardOS-Android/0.10.121", agent.get());
        assertEquals(GallerySavePolicy.PICTURES, GallerySavePolicy.folder(mime));
    }

    @Test public void aGenericAnswerKeepsThePhotoType() throws IOException {
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        assertEquals("image/jpeg", GalleryFetch.fetch(base + "generic", null, null, "image/jpeg", m -> file));
        assertArrayEquals(JPEG, file.toByteArray());
    }

    @Test public void aRefusedOrWrongAnswerIsAFailureAndWritesNothing() {
        for (String path : new String[]{"expired", "page", "missing"}) {
            List<String> opened = new ArrayList<>();
            try {
                GalleryFetch.fetch(base + path, "c=1", "ua", "image/jpeg", m -> { opened.add(m); return new ByteArrayOutputStream(); });
                fail(path + " must fail");
            } catch (IOException expected) {
                assertTrue(path, opened.isEmpty());
            }
        }
    }

    @Test public void anUnreachableBoxIsAFailure() throws IOException {
        int port = box.port();
        box.stop();
        try {
            GalleryFetch.fetch("http://127.0.0.1:" + port + "/x", null, null, "image/jpeg", m -> new ByteArrayOutputStream());
            fail("must fail");
        } catch (IOException expected) { /* the toast then says Couldn't save */ }
    }

    @Test public void onlyPhotosAndVideosGoToGallery() {
        assertTrue(GallerySavePolicy.toGallery(35, "https", "image/jpeg", "Messenger photo.jpg"));
        assertTrue(GallerySavePolicy.toGallery(35, "https", "video/mp4; codecs=avc1", "clip.mp4"));
        assertTrue(GallerySavePolicy.toGallery(29, "https", null, "photo.png"));           // the bridge's download(url): no type
        assertTrue(GallerySavePolicy.toGallery(35, "https", "application/octet-stream", "photo.webp"));
        assertFalse(GallerySavePolicy.toGallery(35, "https", "application/pdf", "report.pdf"));
        assertFalse(GallerySavePolicy.toGallery(35, "https", null, "wizard.apk"));
        assertFalse(GallerySavePolicy.toGallery(35, "https", "audio/mpeg", "voice.mp3"));
        assertFalse(GallerySavePolicy.toGallery(28, "https", "image/jpeg", "photo.jpg"));  // Android 9: DownloadManager as before
        assertFalse(GallerySavePolicy.toGallery(35, "blob", "image/jpeg", "photo.jpg"));
        assertEquals(GallerySavePolicy.MOVIES, GallerySavePolicy.folder("video/mp4"));
        assertEquals("video/mp4", GallerySavePolicy.mediaType("video/mp4; codecs=avc1", "clip"));
    }

    @Test public void answerTypes() {
        assertEquals("image/png", GallerySavePolicy.answerType(200, "image/png", "image/jpeg"));
        assertEquals("image/jpeg", GallerySavePolicy.answerType(200, null, "image/jpeg"));
        assertNull(GallerySavePolicy.answerType(206, "image/jpeg", "image/jpeg"));
        assertNull(GallerySavePolicy.answerType(200, "text/html; charset=utf-8", "image/jpeg"));
        assertNull(GallerySavePolicy.answerType(200, "application/octet-stream", null));
    }

    @Test public void theToastSaysHowItEnded() {
        assertEquals("Saved Messenger photo.jpg to Gallery", GallerySavePolicy.savedText("Messenger photo.jpg"));
        assertEquals("Couldn't save Messenger photo.jpg", GallerySavePolicy.failedText("Messenger photo.jpg"));
    }
}
