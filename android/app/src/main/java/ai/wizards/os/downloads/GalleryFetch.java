package ai.wizards.os.downloads;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The network half of a Gallery save (wizard-ux issue 2651): fetch the photo or video from the box with the WebView's
 * own cookies and user agent, from this app's own process (the network route the page itself just used), and stream
 * it into the place {@link Sink} opens once the box's answer is known to be a photo or video. Plain JDK, so a JVM test
 * runs it against a real local HTTP server.
 */
public final class GalleryFetch {
    public static final int CONNECT_MS = 15_000, READ_MS = 30_000;

    /** Opens where the bytes go for a stored type; called at most once, only after a good answer. */
    public interface Sink { OutputStream open(String mime) throws IOException; }

    private GalleryFetch() {}

    /** The stored type on success; IOException when the box refused, the answer was not a photo/video, or a write failed. */
    public static String fetch(String url, String cookie, String userAgent, String expected, Sink sink) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(CONNECT_MS);
            c.setReadTimeout(READ_MS);
            c.setInstanceFollowRedirects(true);
            if (userAgent != null) c.setRequestProperty("User-Agent", userAgent);
            if (cookie != null && !cookie.isEmpty()) c.setRequestProperty("Cookie", cookie);
            int status = c.getResponseCode();
            String mime = GallerySavePolicy.answerType(status, c.getContentType(), expected);
            if (mime == null) throw new IOException("box answered " + status + " " + c.getContentType());
            long want = c.getContentLengthLong(), got = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = sink.open(mime)) {
                if (out == null) throw new IOException("no place to write");
                byte[] buf = new byte[64 * 1024];
                for (int n; (n = in.read(buf)) > 0; got += n) out.write(buf, 0, n);
            }
            if (got == 0 || (want >= 0 && got != want)) throw new IOException("short answer: " + got + " of " + want);
            return mime;
        } finally {
            c.disconnect();
        }
    }
}
