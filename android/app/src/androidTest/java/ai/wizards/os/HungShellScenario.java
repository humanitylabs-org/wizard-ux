package ai.wizards.os;

import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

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
 * Wizard-ux issue 2312 (bug, on for everyone) in the real app on an emulator, against a disposable localhost Wizard
 * (files/qa_home.txt), never an owner's server. The box answers its health check, but its shell page busy-loops on load
 * unless it is opened in safe mode (?safe=1): the app must never show the can't-reach screen, must end the stuck page
 * process, try a fresh load, then open the shell in safe mode, all without the owner leaving the app, in about 15 s.
 * Wizard-ux issue 2347 adds a shell that paints and then freezes in a tap's own script: the app ends it and loads the
 * shell again by itself, within TAP_LIMIT_MS of the tap.
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class HungShellScenario {
    private static final String TAG = "WizardHungShellQa";
    /** The issue's "within ~15 s", with room for a slow CI emulator's WebView start. */
    static final long LIMIT_MS = 25_000L;
    /** Wizard-ux issue 2347: from the tap that froze the page to the shell asked for again (the app's check: ~1 s to the
     *  first check, 10 s silent, one 2.5 s interval, then ending the page process), with room for a slow CI emulator. */
    static final long TAP_LIMIT_MS = 30_000L;

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            // CI turns Wi-Fi off, and with no network the app rightly says "You're offline" at once: this is about a phone
            // whose network and box are fine.
            shell("svc wifi enable");
            QaNet.waitForWifi(c, TAG);
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit(); // a normal start, no recovery card
            StartGuard.forgetProcessForQa();
            // 1. A healthy shell that is only slow (its page takes 7 s to come) is waited for: no recovery, no safe mode.
            box.mode = "slow";
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            UiObject2 slow = null;
            long s0 = SystemClock.uptimeMillis();
            while (slow == null && SystemClock.uptimeMillis() - s0 < 30_000) {
                slow = device.wait(Until.findObject(By.text("Slow shell")), 500);
                UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
                if (wait != null) wait.click();
            }
            assertNotNull("the slow shell paints; the box saw " + box.seen, slow);
            assertEquals("a slow page is not recovered: one load; the box saw " + box.seen, 1, box.count("GET /wizard-os-home/ "));
            assertEquals("no safe mode for a slow page", 0, box.count("GET /wizard-os-home/?safe=1"));
            device.pressHome();
            box.seen.clear();
            synchronized (box) { box.read = 0; }
            // 2. The shell hangs its page process on load, the box answers: recovered by itself, safe mode in the end.
            box.mode = "hung";
            StartGuard.forgetProcessForQa();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            long t0 = SystemClock.uptimeMillis();
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            assertTrue("the shell is asked for", box.waitFor("GET /wizard-os-home/ ", 20000));
            UiObject2 safe = null;
            boolean cantReach = false, safeShown = false;
            while (!safeShown && SystemClock.uptimeMillis() - t0 < LIMIT_MS + 10_000) {
                if (device.findObject(By.textStartsWith("Can't reach your Wizard")) != null
                        || device.findObject(By.text("You're offline")) != null
                        || device.findObject(By.textStartsWith("Can’t reach your Wizard")) != null
                        || device.findObject(By.textContains("isn’t answering")) != null) cantReach = true;
                safe = device.wait(Until.findObject(By.text("Safe shell")), 500);
                safeShown = safe != null || pageShows("Safe shell") != null;
                UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
                if (wait != null) wait.click();
            }
            long took = SystemClock.uptimeMillis() - t0;
            Log.i(TAG, "safe shell on screen after " + took + " ms; the box saw " + box.seen);
            if (!safeShown) {
                ByteArrayOutputStream tree = new ByteArrayOutputStream();
                device.dumpWindowHierarchy(tree);
                String t = tree.toString("UTF-8").replaceAll("\\s+", " ");
                for (int i = 0; i < t.length(); i += 3000) Log.i(TAG, "window: " + t.substring(i, Math.min(t.length(), i + 3000)));
                fail("the app never recovered to the safe shell; the box saw " + box.seen);
            }
            screen(device, c, "safe-shell");
            assertFalse("the box answers: never the can't-reach screen", cantReach);
            assertTrue("the box's health check was asked", box.count("GET /wizard-os-home/shell-health") >= 1);
            assertTrue("a fresh load came before safe mode", box.count("GET /wizard-os-home/ ") >= 2);
            assertEquals("safe mode was asked for once", 1, box.count("GET /wizard-os-home/?safe=1"));
            assertTrue("recovered within " + LIMIT_MS + " ms (took " + took + ")", took <= LIMIT_MS);
            assertTrue("the safe shell runs its script", box.waitFor("GET /wizard-os-home/ran", 5000));
            Log.i(TAG, "hung shell scenario passed in " + took + " ms");
            // 3. Wizard-ux issue 2347: the shell paints, then a tap freezes its page (the tap's own script never returns)
            //    while the box answers. Android may never report the stuck page, so the app's own check after the tap
            //    ends it and loads the shell again by itself: no can't-reach screen, no swipe away.
            device.pressHome();
            box.seen.clear();
            synchronized (box) { box.read = 0; }
            box.mode = "tap";
            StartGuard.forgetProcessForQa();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            android.graphics.Rect at = null;
            long p0 = SystemClock.uptimeMillis();
            while (at == null && SystemClock.uptimeMillis() - p0 < 30_000) {
                UiObject2 tapShell = device.wait(Until.findObject(By.text("Tap shell")), 500);
                at = tapShell != null ? tapShell.getVisibleBounds() : pageShows("Tap shell");
                UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
                if (wait != null) wait.click();
            }
            assertNotNull("the tap shell paints; the box saw " + box.seen, at);
            assertTrue("the tap shell runs its script", box.waitFor("GET /wizard-os-home/ran", 10_000));
            long f0 = SystemClock.uptimeMillis();
            device.click(at.centerX(), at.centerY());   // the tap that freezes the page
            boolean tapCantReach = false, rebuilt = false;
            int taps = 0;
            while (!rebuilt && SystemClock.uptimeMillis() - f0 < TAP_LIMIT_MS + 10_000) {
                // The owner keeps tapping the frozen screen, as James did, faster than the app's first check after a tap:
                // more taps must never put that check off.
                if (taps < 8 && SystemClock.uptimeMillis() - f0 > 700L * (taps + 1)) { device.click(at.centerX(), at.centerY()); taps++; }
                if (device.findObject(By.textStartsWith("Can't reach your Wizard")) != null
                        || device.findObject(By.textStartsWith("Can’t reach your Wizard")) != null
                        || device.findObject(By.textContains("isn’t answering")) != null) tapCantReach = true;
                rebuilt = box.count("GET /wizard-os-home/ ") >= 2 || box.count("GET /wizard-os-home/?safe=1") >= 1;
                UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
                if (wait != null) wait.click();
                if (!rebuilt) SystemClock.sleep(250);
            }
            long frozeFor = SystemClock.uptimeMillis() - f0;
            Log.i(TAG, "page frozen by a tap was reloaded after " + frozeFor + " ms; the box saw " + box.seen);
            assertTrue("the page frozen by a tap is ended and the shell loaded again; the box saw " + box.seen, rebuilt);
            assertTrue("the shell paints again", device.wait(Until.hasObject(By.text("Tap shell")), 20_000)
                    || device.wait(Until.hasObject(By.text("Safe shell")), 1_000)
                    || pageShows("Tap shell") != null || pageShows("Safe shell") != null);
            screen(device, c, "after-tap-freeze");
            assertFalse("the box answers: never the can't-reach screen after a tap freeze", tapCantReach);
            assertTrue("recovered within " + TAP_LIMIT_MS + " ms of the tap (took " + frozeFor + ")", frozeFor <= TAP_LIMIT_MS);
            Log.i(TAG, "tap freeze scenario passed in " + frozeFor + " ms");
        } finally {
            shell("svc wifi disable");
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            StartGuard.forgetProcessForQa();
            device.pressHome();
        }
    }

    /**
     * Where the main window shows its page when that page has {@code text}, or null. Android 16's WebView sometimes
     * leaves its accessibility tree empty after the page process was replaced (UiAutomator then sees a WebView with no
     * text while the page is on screen), so this asks the page itself, in the resumed main window, on screen.
     */
    private static android.graphics.Rect pageShows(String text) throws InterruptedException {
        android.graphics.Rect[] at = { null };
        android.webkit.WebView[] web = { null };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            for (android.app.Activity a : androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance()
                    .getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED)) {
                if (!(a instanceof MainActivity) || a instanceof AppSessionActivity) continue;
                android.webkit.WebView w = ((MainActivity) a).webForQa();
                if (w == null || !w.isShown()) continue;
                android.graphics.Rect r = new android.graphics.Rect();
                if (w.getGlobalVisibleRect(r)) { web[0] = w; at[0] = r; }
            }
        });
        if (web[0] == null) return null;
        String[] out = { null };
        java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try { web[0].evaluateJavascript("document.body ? document.body.innerText : ''", v -> { out[0] = v; done.countDown(); }); }
            catch (RuntimeException gone) { done.countDown(); }
        });
        done.await(1, java.util.concurrent.TimeUnit.SECONDS);
        return out[0] != null && out[0].contains(text) ? at[0] : null;
    }

    private static void shell(String cmd) {
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { while (in.read() >= 0) { /* drain */ } }
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); }
    }

    /** The emulator's real screen, logged (tag HungShellShot, base64 PNG in chunks) for the pull request. */
    private static void screen(UiDevice device, Context c, String name) throws IOException {
        File f = new File(c.getCacheDir(), "hung-" + name + ".png");
        if (!device.takeScreenshot(f, 0.5f, 90)) return;
        String all = android.util.Base64.encodeToString(Files.readAllBytes(f.toPath()), android.util.Base64.NO_WRAP);
        int n = (all.length() + 2999) / 3000;
        for (int i = 0; i < n; i++) Log.i("HungShellShot", name + " " + i + "/" + n + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** A disposable Wizard whose shell hangs its page process on load, except in safe mode; its health check answers. */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        volatile boolean running = true;
        volatile String mode = "hung";
        int read;

        Box() throws IOException {
            // One thread per connection: the WebView opens idle connections ahead of use.
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "HungBoxClient").start();
                } catch (IOException ignored) { }
            }, "HungBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        int count(String line) { int n = 0; for (String s : seen) if (s.startsWith(line)) n++; return n; }

        synchronized boolean waitFor(String line, long ms) throws InterruptedException {
            long end = System.currentTimeMillis() + ms;
            while (System.currentTimeMillis() < end) {
                for (int i = read; i < seen.size(); i++) if (seen.get(i).startsWith(line)) { read = i + 1; return true; }
                wait(200);
            }
            return false;
        }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(5000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h;
                while ((h = line(in)) != null && !h.isEmpty()) { /* headers */ }
                String status = "200 OK", type = "text/html", out;
                if (request.startsWith("GET /wizard-os-home/?safe=1")) out = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#05030c;color:#fff;padding-top:120px'><p>Safe shell</p><script>fetch('/wizard-os-home/ran')</script>";
                else if (request.startsWith("GET /wizard-os-home/ ") && "slow".equals(mode)) {
                    synchronized (this) { seen.add(request); notifyAll(); }
                    try { Thread.sleep(7_000); } catch (InterruptedException ignored) { }
                    request = "(answered) " + request;
                    out = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#05030c;color:#fff;padding-top:120px'><p>Slow shell</p>";
                }
                // Wizard-ux issue 2347: a shell that paints and runs, until a tap: its click handler never returns.
                else if (request.startsWith("GET /wizard-os-home/ ") && "tap".equals(mode)) out = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#05030c;color:#fff;margin:0;min-height:100vh;padding-top:120px'><p style='font-size:28px;padding:40px'>Tap shell</p><script>fetch('/wizard-os-home/ran');document.addEventListener('click',()=>{for(;;){}})</script>";
                // Every other open of the shell: a page whose first script never returns (its process hangs before it paints).
                else if (request.startsWith("GET /wizard-os-home/ ")) out = "<!doctype html><script>for(;;){}</script><body><p>Hung shell</p>";
                else if (request.startsWith("GET /wizard-os-home/shell-health")) { type = "application/json"; out = "{\"ok\":true}"; }
                else { status = "404 Not Found"; type = "application/json"; out = "{}"; }
                synchronized (this) { seen.add(request); notifyAll(); }
                byte[] bytes = out.getBytes(StandardCharsets.UTF_8);
                OutputStream o = client.getOutputStream();
                o.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                o.write(bytes); o.flush();
            }
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int ch;
            while ((ch = in.read()) >= 0 && ch != '\n') if (ch != '\r') b.write(ch);
            return ch < 0 && b.size() == 0 ? null : b.toString("UTF-8");
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
