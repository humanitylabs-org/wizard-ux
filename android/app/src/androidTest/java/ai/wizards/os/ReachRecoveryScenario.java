package ai.wizards.os;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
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
 * Wizard-ux issue 2313 (on for everyone) in the real app on an emulator, against a disposable localhost Wizard
 * (files/qa_home.txt), never an owner's server: every look of the can't-reach screen carries in-app recovery, and each
 * button does its job without the owner leaving the app.
 *  1. A shell page that busy-loops while the box's health check fails: the can't-reach screen shows Restart Wizard and
 *     Send a report (no Open Troubleshooter); tapping Restart Wizard gives a working shell.
 *  2. Still hung after a restart: the next tap says Restart in safe mode and opens the shell with ?safe=1.
 *  3. The box answers but the shell never comes: Connecting shows the row with Open Troubleshooter, which opens the
 *     box's /troubleshoot/ in its own window (never the shell); Back returns to Wizard.
 *  4. Send a report while the box can't take it: kept on the phone, then sent with the reach state on the next connect.
 *  5. The Tailscale guide in every state carries Restart Wizard and Send a report.
 * Run by {@link DeviceBridgeE2eTest}. Screens are logged (tag ReachShot) for the pull request.
 */
final class ReachRecoveryScenario {
    private static final String TAG = "WizardReachRecoveryQa";

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable"); // a phone with a network: this is about a box or a shell that doesn't come
            QaNet.waitForWifi(c, TAG);
            // The app sees it too, steadily (Wi-Fi was just switched on: a flap would read as "You're offline").
            long s0 = SystemClock.uptimeMillis(), steady = 0;
            while (SystemClock.uptimeMillis() - s0 < 30_000 && steady < 3_000) {
                steady = ReachScreen.net(c)[0] ? steady + 250 : 0;
                SystemClock.sleep(250);
            }
            assertTrue("the app sees the network", ReachScreen.net(c)[0]);
            c.getSharedPreferences("reach-report", Context.MODE_PRIVATE).edit().clear().commit();

            // 1. Busy-looping shell, health fails: the can't-reach screen with the recovery row; Restart Wizard fixes it.
            box.reset(503, false);
            launch(c);
            UiObject2 restart = waitText(device, ReachPolicy.RESTART, 30_000);
            assertNotNull("the can't-reach screen offers Restart Wizard; the box saw " + box.seen + "\n" + tree(device), restart);
            assertNotNull("and Send a report", device.findObject(By.text(ReachPolicy.REPORT)));
            assertNull("no Open Troubleshooter while the box's health check fails", device.findObject(By.text(ReachPolicy.TROUBLESHOOT)));
            screen(device, c, "cant-reach");
            assertNull("nothing painted yet", device.findObject(By.text("Working shell")));
            int before = box.count("GET /wizard-os-home/ ");
            box.heal = true; // the box would now serve a good page; a hung page process can't take it without a restart
            long t0 = SystemClock.uptimeMillis();
            tap(device, ReachPolicy.RESTART, 5_000);
            boolean works = shellRuns(device, box, "Working shell", 25_000);
            Log.i(TAG, "Restart Wizard: working shell after " + (SystemClock.uptimeMillis() - t0) + " ms; the box saw " + box.seen);
            assertTrue("Restart Wizard gives a working shell; the box saw " + box.seen + "\n" + tree(device), works);
            assertTrue("the restart loaded the shell again", box.count("GET /wizard-os-home/ ") > before);
            assertEquals("the owner never left the app", c.getPackageName(), device.getCurrentPackageName());

            // 2. A restart that doesn't help: the next tap is safe mode.
            box.reset(503, false);
            launch(c);
            restart = waitText(device, ReachPolicy.RESTART, 30_000);
            assertNotNull("Restart Wizard; the box saw " + box.seen, restart);
            tap(device, ReachPolicy.RESTART, 5_000);
            UiObject2 safeBtn = waitText(device, ReachPolicy.RESTART_SAFE, 30_000);
            assertNotNull("after a restart that didn't help, Restart in safe mode; the box saw " + box.seen + "\n" + tree(device), safeBtn);
            tap(device, ReachPolicy.RESTART_SAFE, 5_000);
            assertTrue("safe mode opens the shell; the box saw " + box.seen + "\n" + tree(device), shellRuns(device, box, "Safe shell", 25_000));
            Log.i(TAG, "safe mode: the box saw " + box.seen);
            assertTrue("safe mode was asked for", box.count("GET /wizard-os-home/?safe=1") >= 1);
            assertEquals(c.getPackageName(), device.getCurrentPackageName());

            // 3. The box answers, the shell never comes: Connecting carries the row with Open Troubleshooter.
            box.reset(200, true);
            launch(c);
            UiObject2 trouble = waitText(device, ReachPolicy.TROUBLESHOOT, 20_000);
            assertNotNull("Open Troubleshooter while the box answers; the box saw " + box.seen + "\n" + tree(device), trouble);
            assertNotNull("Restart Wizard leads", device.findObject(By.text(ReachPolicy.RESTART)));
            assertNotNull(device.findObject(By.text(ReachPolicy.BOX_UP)));
            screen(device, c, "connecting-box-up");
            int shellLoads = box.count("GET /wizard-os-home/");
            tap(device, ReachPolicy.TROUBLESHOOT, 5_000);
            assertTrue("the Troubleshooter opens in its own window; the box saw " + box.seen + "\n" + tree(device),
                    troubleshooterShows(device, 15_000));
            assertTrue("it is the box's /troubleshoot/", box.count("GET /troubleshoot/") >= 1);
            assertEquals("never through the shell", shellLoads, box.count("GET /wizard-os-home/"));
            assertEquals("the owner never left the app", c.getPackageName(), device.getCurrentPackageName());
            screen(device, c, "troubleshooter");
            // The shell behind it ends its stuck page process to recover (issue 2312), and every WebView in the app
            // shares that process: the Troubleshooter answers for its own page and opens again, the app lives on
            // (wizard-ux issue 3021: Android killed the whole app, mid-repair).
            int troubleLoads = box.count("GET /troubleshoot/");
            assertTrue("the shared page process was ended", endSharedPageProcess());
            long g0 = SystemClock.uptimeMillis();
            while (box.count("GET /troubleshoot/") == troubleLoads && SystemClock.uptimeMillis() - g0 < 15_000) SystemClock.sleep(250);
            assertTrue("the Troubleshooter opens again after its page process ended; the box saw " + box.seen + "\n" + tree(device),
                    troubleshooterShows(device, 15_000));
            assertEquals("the app outlived the page process", c.getPackageName(), device.getCurrentPackageName());
            device.pressBack();
            assertNotNull("Back returns to Wizard", waitText(device, ReachPolicy.RESTART, 30_000));
            assertEquals(c.getPackageName(), device.getCurrentPackageName());

            // 4. Send a report while the box can't take it: kept, then sent on the next connect.
            box.reset(503, false);
            box.takeReports = false;
            launch(c);
            UiObject2 report = waitText(device, ReachPolicy.REPORT, 30_000);
            assertNotNull("Send a report; the box saw " + box.seen, report);
            tap(device, ReachPolicy.REPORT, 5_000);
            assertNotNull("kept on the phone\n" + tree(device), waitText(device, ReachPolicy.REPORT_KEPT, 20_000));
            assertNotNull("kept in the app's storage", ReachReport.pending(c));
            assertTrue("it was tried", box.count("POST /wizard-os-home/api/diagnostics/scroll-capture") >= 1);
            box.takeReports = true;
            box.heal = true;
            tap(device, ReachPolicy.RESTART, 5_000);
            assertTrue("the shell comes back; the box saw " + box.seen, shellRuns(device, box, "Working shell", 25_000));
            long r0 = SystemClock.uptimeMillis();
            while (box.report == null && SystemClock.uptimeMillis() - r0 < 15_000) SystemClock.sleep(250);
            Log.i(TAG, "report the box took: " + box.report);
            assertNotNull("sent on the next connect", box.report);
            org.json.JSONObject reach = new org.json.JSONObject(box.report).getJSONObject("session").getJSONObject("reach");
            assertEquals("NOT_ANSWERING", reach.getString("why"));
            assertEquals(503, reach.getInt("health"));
            assertTrue(reach.getBoolean("network"));
            assertTrue(new org.json.JSONObject(box.report).getJSONObject("session").has("appVersion"));
            long d0 = SystemClock.uptimeMillis();
            while (ReachReport.pending(c) != null && SystemClock.uptimeMillis() - d0 < 5_000) SystemClock.sleep(200);
            assertNull("no longer kept once the box took it", ReachReport.pending(c));

            // 5. The Tailscale guide, in every state, carries the recovery row (the QA box is on localhost, which never
            //    gets the guide, so the real screen is asked to draw it for a Tailscale address).
            box.reset(503, false);
            launch(c);
            assertNotNull(waitText(device, ReachPolicy.RESTART, 30_000));
            MainActivity main = resumed();
            String ts = "https://wizard.example-tailnet.ts.net";
            for (boolean on : new boolean[]{ false, true }) for (Boolean missing : new Boolean[]{ null, true, false }) {
                if (!on && missing != null) continue;
                final boolean o = on; final Boolean m = missing;
                InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> main.reachForQa().guideForQa(ts, o, m, true));
                device.waitForIdle();
                String state = "on=" + on + " missing=" + missing;
                assertNotNull("guide " + state + ": Restart Wizard\n" + tree(device), device.wait(Until.findObject(By.text(ReachPolicy.RESTART)), 3000));
                assertNotNull("guide " + state + ": Send a report", device.findObject(By.text(ReachPolicy.REPORT)));
                if (on && Boolean.FALSE.equals(missing)) {
                    SystemClock.sleep(1500);
                    // Wizard-ux issue 3374: the Wizard is named, and the way to another one is on screen without
                    // scrolling, above the one step, with the recovery row showing and the Tailscale help folded.
                    assertNotNull("the Wizard's name\n" + tree(device), device.findObject(By.text("wizard isn’t answering")));
                    UiObject2 other = device.findObject(By.textContains(TailscaleGuide.OTHER)), step = device.findObject(By.text(TailscaleGuide.WAKE));
                    assertNotNull("Use a different Wizard, without scrolling\n" + tree(device), other);
                    assertTrue("with the address", other.getText().startsWith("wizard.example-tailnet.ts.net"));
                    assertNotNull("Check your Wizard is on, without scrolling", step);
                    assertTrue("the way out is above the step", other.getVisibleBounds().bottom <= step.getVisibleBounds().top);
                    assertNull("no Tailscale help before Still not connecting?", device.findObject(By.text(TailscaleGuide.STUCK)));
                    screen(device, c, "guide-after");
                    tap(device, TailscaleGuide.STILL, 5_000);
                    assertNotNull("Still not connecting? opens the help\n" + tree(device), device.wait(Until.findObject(By.text(TailscaleGuide.STUCK)), 5_000));
                    tap(device, TailscaleGuide.STILL, 5_000);
                    InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> main.reachForQa().recoveryRowForQa(false));
                    device.waitForIdle();
                    SystemClock.sleep(1500); // the guide settles after the row leaves (the picture is taken mid-layout otherwise)
                    screen(device, c, "guide-before");
                    InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> main.reachForQa().recoveryRowForQa(true));
                }
            }
            Log.i(TAG, "reach recovery scenario passed");
        } finally {
            shell("svc wifi disable");
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            c.getSharedPreferences("reach-report", Context.MODE_PRIVATE).edit().clear().commit();
            device.pressHome();
        }
    }

    /** A fresh Wizard: waits until the new window is in front and the old one is gone, so no button found next belongs
     *  to the window being closed. */
    private static void launch(Context c) {
        c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit(); // a normal start, no recovery card
        StartGuard.forgetProcessForQa();
        final Activity[] old = { current() };
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        long t0 = SystemClock.uptimeMillis();
        while (SystemClock.uptimeMillis() - t0 < 15_000) {
            Activity now = current();
            if (now != null && now != old[0] && (old[0] == null || old[0].isDestroyed())) break;
            SystemClock.sleep(200);
        }
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    }

    private static Activity current() {
        final Activity[] a = { null };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            for (Activity x : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED))
                if (x instanceof MainActivity) a[0] = x;
        });
        return a[0];
    }

    /** Taps the button showing `text`, finding it again if the screen redrew it meanwhile. */
    private static void tap(UiDevice device, String text, long ms) {
        for (int i = 0; i < 3; i++) {
            UiObject2 b = waitText(device, text, ms);
            assertNotNull(text + " on screen\n" + tree(device), b);
            try { b.click(); return; } catch (androidx.test.uiautomator.StaleObjectException redrawn) { SystemClock.sleep(300); }
        }
        fail(text + " kept redrawing");
    }

    private static MainActivity resumed() {
        final Activity[] a = { null };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            for (Activity x : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED))
                if (x instanceof MainActivity) a[0] = x;
        });
        assertNotNull("Wizard is in front", a[0]);
        return (MainActivity) a[0];
    }

    /**
     * The shell came back: its page ran its script (it asks the box for /wizard-os-home/ran) and the can't-reach screen
     * left, or its words are on screen. The WebView's text reaches the accessibility tree late on a slow CI emulator, so
     * the page's own request is the proof that it runs.
     */
    private static boolean shellRuns(UiDevice device, Box box, String words, long ms) throws InterruptedException {
        long t0 = SystemClock.uptimeMillis();
        boolean ran = false;
        while (SystemClock.uptimeMillis() - t0 < ms) {
            if (!ran) ran = box.waitFor("GET /wizard-os-home/ran", 500);
            UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            if (device.findObject(By.text(words)) != null) return true;
            if (ran && device.findObject(By.text(ReachPolicy.RESTART)) == null && device.findObject(By.text(ReachPolicy.RESTART_SAFE)) == null) return true;
            SystemClock.sleep(200);
        }
        return false;
    }

    /** The Troubleshooter window shows its page: UiAutomator sees it, or (Android 16, an empty WebView tree) the page says so. */
    private static boolean troubleshooterShows(UiDevice device, long ms) throws InterruptedException {
        return QaPage.waitText(device, a -> a instanceof TroubleshooterActivity, "Troubleshooter page", ms);
    }

    /** Ends the page process the Troubleshooter's WebView uses (the app's one, as the shell's recovery does). */
    private static boolean endSharedPageProcess() {
        if (android.os.Build.VERSION.SDK_INT < 29) return false;
        boolean[] ended = { false };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            android.webkit.WebView w = QaPage.shown(a -> a instanceof TroubleshooterActivity);
            android.webkit.WebViewRenderProcess p = w == null ? null : w.getWebViewRenderProcess();
            ended[0] = p != null && p.terminate();
        });
        return ended[0];
    }

    /** Waits for `text`, answering Android's "isn't responding" dialog with Wait (a hung page can raise it on CI). */
    private static UiObject2 waitText(UiDevice device, String text, long ms) {
        long t0 = SystemClock.uptimeMillis();
        UiObject2 found = null;
        while (found == null && SystemClock.uptimeMillis() - t0 < ms) {
            found = device.wait(Until.findObject(By.text(text)), 500);
            UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
        }
        return found;
    }

    private static String tree(UiDevice device) {
        try {
            ByteArrayOutputStream t = new ByteArrayOutputStream();
            device.dumpWindowHierarchy(t);
            String s = t.toString("UTF-8").replaceAll("\\s+", " ");
            StringBuilder texts = new StringBuilder("on screen:");
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("text=\"([^\"]+)\"").matcher(s);
            while (m.find()) texts.append(" | ").append(m.group(1));
            return texts.toString();
        } catch (IOException e) { return "(no window tree)"; }
    }

    private static void shell(String cmd) {
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { while (in.read() >= 0) { /* drain */ } }
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); }
    }

    /** The emulator's real screen at 412 px wide, logged (tag ReachShot, base64 PNG in chunks) for the pull request. */
    private static void screen(UiDevice device, Context c, String name) throws IOException {
        File f = new File(c.getCacheDir(), "reach-" + name + ".png");
        int w = c.getResources().getDisplayMetrics().widthPixels;
        if (!device.takeScreenshot(f, Math.min(1f, 412f / Math.max(1, w)), 90)) return;
        String all = android.util.Base64.encodeToString(Files.readAllBytes(f.toPath()), android.util.Base64.NO_WRAP);
        int n = (all.length() + 2999) / 3000;
        for (int i = 0; i < n; i++) Log.i("ReachShot", name + " " + i + "/" + n + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /**
     * A disposable Wizard. Its shell busy-loops its page process on load (unless healed, or in safe mode), or never
     * answers at all (`stall`); /shell-health answers `health`; /troubleshoot/ is a plain page; the diagnostics report
     * is taken (201) only while `takeReports`.
     */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        volatile boolean running = true, heal, stall, takeReports = true;
        volatile int health = 503;
        volatile String report;
        int read;

        Box() throws IOException {
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "ReachBoxClient").start();
                } catch (IOException ignored) { }
            }, "ReachBox").start();
        }

        void reset(int health, boolean stall) {
            this.health = health; this.stall = stall; heal = false; takeReports = true; report = null;
            seen.clear();
            synchronized (this) { read = 0; }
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

        private static final String PAGE = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#05030c;color:#fff;padding-top:120px;font:20px sans-serif'>";

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(5000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h; int length = 0;
                while ((h = line(in)) != null && !h.isEmpty()) {
                    if (h.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(h.substring(15).trim());
                }
                synchronized (this) { seen.add(request); notifyAll(); }
                String status = "200 OK", type = "text/html", out;
                if (request.startsWith("GET /wizard-os-home/?safe=1")) out = PAGE + "<p>Safe shell</p><script>fetch('/wizard-os-home/ran')</script>";
                else if (request.startsWith("GET /wizard-os-home/ ") && stall) {
                    client.setSoTimeout(0);
                    try { Thread.sleep(60_000); } catch (InterruptedException ignored) { }
                    return;
                }
                else if (request.startsWith("GET /wizard-os-home/ ") && heal) out = PAGE + "<p>Working shell</p><script>fetch('/wizard-os-home/ran')</script>";
                else if (request.startsWith("GET /wizard-os-home/ ")) out = "<!doctype html><script>for(;;){}</script><body><p>Hung shell</p>";
                else if (request.startsWith("GET /wizard-os-home/shell-health")) {
                    int code = health;
                    status = code + (code == 200 ? " OK" : " Service Unavailable");
                    type = "application/json"; out = code == 200 ? "{\"ok\":true}" : "{}";
                }
                else if (request.startsWith("GET /troubleshoot/")) out = PAGE + "<p>Troubleshooter page</p>";
                else if (request.startsWith("POST /wizard-os-home/api/diagnostics/scroll-capture")) {
                    byte[] body = new byte[Math.max(0, Math.min(length, 512 * 1024))];
                    int got = 0;
                    while (got < body.length) { int r = in.read(body, got, body.length - got); if (r < 0) break; got += r; }
                    type = "application/json";
                    if (takeReports) { report = new String(body, 0, got, StandardCharsets.UTF_8); status = "201 Created"; out = "{\"ok\":true}"; }
                    else { status = "503 Service Unavailable"; out = "{}"; }
                }
                else { status = "404 Not Found"; type = "application/json"; out = "{}"; }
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
