package ai.wizards.os;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.Assert.*;

/**
 * Wizard-ux issue 3473 in the real app on an emulator, against a disposable localhost Wizard (files/qa_home.txt): the page
 * runs the shell's real web/core/downloads.js, and the download links sit in a frame sandboxed the way Pages does it (no
 * same-origin), sent without a name or a real type. A tap reaches Android's download manager; while the file comes in, Wizard's banner shows the number and
 * Android's tray holds the progress; when it is in, Wizard says Downloaded and Android adds no "complete" of its own; a
 * file the box refuses, or doesn't have, says it couldn't be downloaded. Run by {@link DeviceBridgeE2eTest}.
 */
final class DownloadProgressScenario {
    private DownloadProgressScenario() { }
    private static final String TAG = "WizardDownloadQa", FILE = "keyboard-3473.apk", REFUSED = "refused-3473.bin", GONE = "gone-3473.apk";
    private static final int CHUNK = 64 * 1024, CHUNKS = 60; // one chunk each 400 ms: about 24 s

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable"); // the download manager waits for a network
            QaNet.waitForWifi(c, TAG);
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            StartGuard.forgetProcessForQa();
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            assertNotNull("the page is up; the box saw " + box.seen, waitPage(device, "Downloads ready", 60_000));

            // The frame is the top 60% of the page, three links of a third each: the big file, the refused one, the missing one.
            tap(device, 0.10f);
            assertNotNull("Wizard says the download runs; the box saw " + box.seen, waitPage(device, "%", 30_000));
            assertNotNull("with its name", waitPage(device, FILE, 2_000));
            assertTrue("Android's tray holds its progress", waitTray(true, 10_000));
            QaShot.log(device, c, TAG, "wizard");
            device.openNotification();
            SystemClock.sleep(1_500);
            QaShot.log(device, c, TAG, "tray");
            device.pressBack();
            assertNotNull("Wizard says it is in; the box saw " + box.seen, waitPage(device, "Downloaded", 90_000));
            assertEquals("saved by Android's download manager", DownloadManager.STATUS_SUCCESSFUL, status(c, FILE));
            assertTrue("Android adds no \"complete\" notification of its own", waitTray(false, 10_000));

            // Cancelled from Android's side (its tray's Cancel): Wizard's banner goes, and nothing calls it a failure.
            tap(device, 0.10f);
            assertNotNull("the second download runs; the box saw " + box.seen, waitPage(device, "%", 40_000));
            removeRunning(c);
            long end = SystemClock.uptimeMillis() + 10_000;
            while (shown("%") != null && SystemClock.uptimeMillis() < end) SystemClock.sleep(200);
            assertNull("the banner of a cancelled download goes", shown("%"));
            assertNull("a cancelled download is not a failed one", waitPage(device, "Couldn’t download", 2_000));

            tap(device, 0.30f);
            assertNotNull("a refused file says so; the box saw " + box.seen, waitPage(device, "Couldn’t download " + REFUSED, 60_000));
            QaShot.log(device, c, TAG, "refused");

            // A link to a file that isn't there never becomes a download: the app itself says so.
            String gone = ai.wizards.os.downloads.DownloadsPolicy.failedText(GONE);
            InstrumentationRegistry.getInstrumentation().getUiAutomation().executeAndWaitForEvent(() -> {
                try { tap(device, 0.50f); } catch (InterruptedException e) { throw new IllegalStateException(e); }
            }, e -> e.getEventType() == android.view.accessibility.AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED
                    && String.valueOf(e.getText()).contains(gone), 20_000);
            QaShot.log(device, c, TAG, "missing");
            Log.i(TAG, "download scenario passed; the box saw " + box.seen);
        } finally {
            DownloadManager dm = c.getSystemService(DownloadManager.class);
            try (Cursor q = dm.query(new DownloadManager.Query())) {
                while (q != null && q.moveToNext()) dm.remove(q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_ID))); // this app's own rows and files
            }
            c.getSharedPreferences("wizard_downloads", Context.MODE_PRIVATE).edit().clear().commit();
            // Wi-Fi stays on: the next scenarios (HungShellScenario first) want it up themselves, and Android 16's emulator does not
            // always bring it back after another off and on.
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            StartGuard.forgetProcessForQa();
            device.pressHome();
        }
    }

    /** A finger on the page, at this part of its height; the shell page fills the window. */
    private static void tap(UiDevice device, float down) throws InterruptedException {
        Rect r = waitPage(device, "Downloads ready", 10_000);
        assertNotNull("the page is in front", r);
        device.click(r.centerX(), r.top + Math.round(r.height() * down));
    }

    /** Waits for the text on the main window's page (also taps Wait on CI's "isn't responding" dialogs). */
    private static Rect waitPage(UiDevice device, String text, long ms) throws InterruptedException {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            Rect at = shown(text);
            if (at != null) return at;
            UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(200);
        }
        return null;
    }

    private static Rect shown(String text) throws InterruptedException {
        return QaPage.shows(a -> a instanceof MainActivity && !(a instanceof AppSessionActivity), text);
    }

    private static void removeRunning(Context c) {
        DownloadManager dm = c.getSystemService(DownloadManager.class);
        try (Cursor q = dm.query(new DownloadManager.Query().setFilterByStatus(DownloadManager.STATUS_RUNNING | DownloadManager.STATUS_PENDING | DownloadManager.STATUS_PAUSED))) {
            assertTrue("one download runs", q != null && q.moveToFirst());
            dm.remove(q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)));
        }
    }

    private static int status(Context c, String name) {
        try (Cursor q = c.getSystemService(DownloadManager.class).query(new DownloadManager.Query())) {
            while (q != null && q.moveToNext())
                if (name.equals(q.getString(q.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)))) return q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        }
        return -1;
    }

    /** Whether the tray holds (or no longer holds) a notification of Android's download manager. */
    private static boolean waitTray(boolean want, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            boolean there = false;
            for (String l : shell("dumpsys notification").split("\n"))
                if (l.contains("NotificationRecord(") && l.contains("pkg=com.android.providers.downloads")) { there = true; Log.i(TAG, "tray: " + l.trim()); }
            if (there == want) return true;
            SystemClock.sleep(500);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    private static String shell(String cmd) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { copy(in, b); }
            return b.toString("UTF-8");
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); return ""; }
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0;) out.write(buf, 0, n);
    }

    private static String asset(String name) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(name)) { copy(in, b); }
        return b.toString("UTF-8");
    }

    /** A disposable Wizard: a page with the shell's own Downloads code, a sandboxed page with links, and a slow file. */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        final String page;
        volatile boolean running = true;

        Box() throws IOException {
            page = "<!doctype html><html data-shell='phone'><title>WizardOS</title><meta name='viewport' content='width=device-width,initial-scale=1'>"
                    + "<style>:root{--wz-text:#fff;--wz-text-secondary:#ccc;--wz-text-muted:#999;--wz-accent:#a78bfa;--wz-panel:#1c1a26;--wz-panel-raised:#2a2833;--wz-on-accent:#111;--wz-danger:#f66}"
                    + "body{margin:0;background:#05030c;color:#fff;font:16px sans-serif}iframe{display:block;border:0;width:100%;height:60vh;background:#fff}" + asset("downloads.css") + "</style>"
                    + "<body><iframe sandbox='allow-scripts allow-forms allow-popups allow-downloads' src='/pages/p/'></iframe><p>Downloads ready</p><p id='toast'></p>"
                    + "<script>window.WizCore={};window.__wos={toast:(i,t)=>{document.getElementById('toast').textContent=t;}};</script>"
                    + "<script>" + asset("swipe-away.js") + "</script><script>" + asset("downloads.js") + "</script>";
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "DownloadBoxClient").start();
                } catch (IOException ignored) { }
            }, "DownloadBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(5000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h;
                while ((h = line(in)) != null && !h.isEmpty()) { /* headers */ }
                seen.add(request);
                OutputStream o = client.getOutputStream();
                // The page's own first try of the refused file is let through; the download manager's own fetch after it is not.
                boolean refuse = request.startsWith("GET /pages/p/" + REFUSED) && count("GET /pages/p/" + REFUSED) > 1;
                if (request.startsWith("GET /pages/p/" + FILE) || request.startsWith("GET /pages/p/" + REFUSED) && !refuse) {
                    head(o, "200 OK", "application/octet-stream", (long) CHUNK * CHUNKS);
                    byte[] chunk = new byte[CHUNK];
                    for (int i = 0; i < CHUNKS && running; i++) { o.write(chunk); o.flush(); SystemClock.sleep(400); }
                    return;
                }
                String status = "200 OK", out;
                if (request.startsWith("GET /pages/p/ ")) out = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}a{display:grid;place-items:center;height:33vh;font:20px sans-serif}</style>"
                        + "<a href='" + FILE + "' download>Download keyboard</a><a href='" + REFUSED + "' download>Download refused</a><a href='" + GONE + "' download>Download missing</a>";
                else if (request.startsWith("GET /wizard-os-home/shell-health")) out = "{\"ok\":true}";
                else if (request.startsWith("GET /wizard-os-home/")) out = page;
                else { status = refuse ? "403 Forbidden" : "404 Not Found"; out = "{}"; }
                byte[] bytes = out.getBytes(StandardCharsets.UTF_8);
                head(o, status, "text/html; charset=utf-8", bytes.length);
                o.write(bytes); o.flush();
            }
        }

        private int count(String line) { int n = 0; for (String s : seen) if (s.startsWith(line)) n++; return n; }

        private static void head(OutputStream o, String status, String type, long length) throws IOException {
            o.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nContent-Length: " + length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int ch;
            while ((ch = in.read()) >= 0 && ch != '\n') if (ch != '\r') b.write(ch);
            return ch < 0 && b.size() == 0 ? null : b.toString("UTF-8");
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
