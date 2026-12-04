package ai.wizards.os;

import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import org.json.JSONArray;
import org.json.JSONObject;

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
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

/**
 * Wizard-ux issue 2347 (reopened 3 Dec 2026, on for everyone) in the real app's Android WebView on an emulator, against a
 * disposable localhost Wizard (files/qa_home.txt), never an owner's server. James's shell kept running (it polled the
 * box) while no tap did anything, so the check after a tap (does the page run script?) never fired. Here the shell page
 * runs the same way (it polls the box every second) while it ignores every tap, two ways:
 *  - a see-through layer over the whole page takes every tap (taps reach the page and go nowhere);
 *  - a native layer takes the WebView's touches before the page (taps never reach the page).
 * Wizard-messenger issue 620: the app reports such a page to the box (its diagnostics report carries a "touch" entry with
 * what was under the taps) within DEAF_LIMIT_MS of the first tap that did nothing, and never rebuilds it: a page that
 * runs script is alive, and the rebuild restarted the phone app on Reply and Forward to Wizard. No can't-reach screen,
 * and once the cover is gone the same page takes a tap. Run by {@link DeviceBridgeE2eTest}.
 */
final class DeafShellScenario {
    private static final String TAG = "WizardDeafShellQa";
    /** From the first tap that did nothing to the shell asked for again: taps every 0.7 s, the check 1 s after a tap. */
    static final long DEAF_LIMIT_MS = 8_000L;

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable");
            long n0 = SystemClock.uptimeMillis();
            while (SystemClock.uptimeMillis() - n0 < 30_000 && PinInstant.network(c).isEmpty()) SystemClock.sleep(500);
            assertFalse("the emulator has a network", PinInstant.network(c).isEmpty());
            deaf(c, device, box, "see-through layer", false);
            deaf(c, device, box, "native layer", true);
        } finally {
            shell("svc wifi disable");
            // The next scenario turns Wi-Fi on again and waits for a network: it must not see this one going away.
            long g0 = SystemClock.uptimeMillis();
            while (SystemClock.uptimeMillis() - g0 < 15_000 && !PinInstant.network(c).isEmpty()) SystemClock.sleep(250);
            SystemClock.sleep(2_000);
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            StartGuard.forgetProcessForQa();
            device.pressHome();
        }
    }

    private static void deaf(Context c, UiDevice device, Box box, String name, boolean nativeLayer) throws Exception {
        StartGuard.forgetProcessForQa();
        c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        MainActivity a = waitShell(60_000);
        assertNotNull(name + ": the shell starts on the stand-in box; the box saw " + box.tail(), a);
        SystemClock.sleep(1_500);
        if (nativeLayer) InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().setOnTouchListener((v, e) -> true));
        else js(a, "(() => { const o = document.createElement('div'); o.id = 'qaDeafLayer'; o.style.cssText = 'position:fixed;inset:0;z-index:2147483647;opacity:0'; document.body.append(o); return 1; })()");
        int loads = box.count("GET /wizard-os-home/ ");
        int reports = box.reports.size();
        int w = device.getDisplayWidth(), h = device.getDisplayHeight();
        int[][] spots = { { w / 2, h / 2 }, { w / 3, h / 3 }, { 2 * w / 3, h / 2 }, { w / 2, 2 * h / 3 }, { w / 3, h / 2 }, { w / 2, h / 3 }, { 2 * w / 3, 2 * h / 3 }, { w / 3, 2 * h / 3 } };
        long t0 = SystemClock.uptimeMillis();
        boolean reported = false, cantReach = false;
        int taps = 0;
        while (!reported && SystemClock.uptimeMillis() - t0 < DEAF_LIMIT_MS + 15_000) {
            if (taps < spots.length && SystemClock.uptimeMillis() - t0 >= 700L * taps) { device.click(spots[taps][0], spots[taps][1]); taps++; }
            if (cantReach(device)) cantReach = true;
            for (int i = reports; i < box.reports.size() && !reported; i++) reported = box.reports.get(i).contains("\"kind\":\"touch\"");
            if (!reported) SystemClock.sleep(100);
        }
        long took = SystemClock.uptimeMillis() - t0;
        // The page is left alone: watch a while longer for a rebuild that must not come.
        long w0 = SystemClock.uptimeMillis();
        while (SystemClock.uptimeMillis() - w0 < 6_000) { if (cantReach(device)) cantReach = true; SystemClock.sleep(200); }
        Log.i(TAG, name + ": a shell that ignored taps was reported " + took + " ms after the first tap (" + taps + " taps); the box saw " + box.tail());
        assertTrue(name + ": the app reported the page that ignored taps to the box (kind touch)", reported);
        assertTrue(name + ": reported within " + DEAF_LIMIT_MS + " ms of the first tap (took " + took + ")", took <= DEAF_LIMIT_MS);
        assertEquals(name + ": the page that still runs is never rebuilt", loads, box.count("GET /wizard-os-home/ "));
        assertEquals(name + ": never safe mode", 0, box.count("GET /wizard-os-home/?safe=1"));
        assertFalse(name + ": the box answers, so never the can't-reach screen", cantReach);
        String report = "";
        for (int i = reports; i < box.reports.size(); i++) if (box.reports.get(i).contains("\"kind\":\"touch\"")) report = box.reports.get(i);
        assertTrue(name + ": the report says it was reported, not rebuilt: " + report, report.contains(ReachPolicy.DEAF_REPORTED));
        // The same page, its cover gone, takes a tap: it was alive all along.
        if (nativeLayer) InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().setOnTouchListener(null));
        else js(a, "(() => { document.getElementById('qaDeafLayer').remove(); return 1; })()");
        MainActivity b = waitShell(30_000);
        assertNotNull(name + ": the shell is still there", b);
        assertTrue(name + ": the same page as before", b == a);
        SystemClock.sleep(1_000);
        String before = js(b, "document.getElementById('n').textContent");
        JSONObject at = new JSONObject(str(js(b, "(() => { const r = document.getElementById('b').getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, r: devicePixelRatio }); })()")));
        int[] loc = new int[2];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> b.webForQa().getLocationOnScreen(loc));
        device.click(loc[0] + (int) Math.round(at.getDouble("x") * at.getDouble("r")), loc[1] + (int) Math.round(at.getDouble("y") * at.getDouble("r")));
        SystemClock.sleep(800);
        String count = js(b, "document.getElementById('n').textContent");
        Log.i(TAG, name + ": with the cover gone the button counted " + before + " -> " + count);
        assertEquals(name + ": with the cover gone a tap works on the same page", "\"" + (Integer.parseInt(unq(before)) + 1) + "\"", count);
    }

    private static boolean cantReach(UiDevice device) {
        return device.findObject(By.textStartsWith("Can't reach your Wizard")) != null
                || device.findObject(By.textStartsWith("Can’t reach your Wizard")) != null
                || device.findObject(By.textContains("isn’t answering")) != null;
    }

    /** evaluateJavascript's string literal, unquoted ("0" when there is none). */
    private static String unq(String v) {
        if (v == null || !v.startsWith("\"")) return "0";
        try { return new JSONArray("[" + v + "]").getString(0); } catch (Exception e) { return "0"; }
    }

    /** The resumed main window once its page runs (also after a rebuild: a new page). */
    private static MainActivity waitShell(long ms) throws Exception {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            MainActivity[] hit = new MainActivity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<android.app.Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (android.app.Activity x : r) if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
            });
            if (hit[0] != null && hit[0].webForQa() != null && "true".equals(js(hit[0], "!!window.__qaShell"))) return hit[0];
            UiObject2 wait = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(500);
        }
        return null;
    }

    /** The page's answer to a script (evaluateJavascript's JSON), null when it didn't answer within 5 s. */
    private static String js(MainActivity a, String script) throws InterruptedException {
        String[] out = { null };
        CountDownLatch done = new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            WebView w = a.webForQa();
            if (w == null) { done.countDown(); return; }
            try { w.evaluateJavascript(script, v -> { out[0] = v; done.countDown(); }); } catch (RuntimeException gone) { done.countDown(); }
        });
        done.await(5, TimeUnit.SECONDS);
        return out[0];
    }

    /** A JSON string literal from evaluateJavascript, unquoted ("{}" when there is none). */
    private static String str(String v) {
        if (v == null || !v.startsWith("\"")) return "{}";
        try { return new JSONArray("[" + v + "]").getString(0); } catch (Exception e) { return "{}"; }
    }

    private static void shell(String cmd) {
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { while (in.read() >= 0) { /* drain */ } }
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); }
    }

    /** A disposable Wizard: a shell page that runs (it polls the box every second) and counts its button's taps. */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        /** The bodies of the phone's diagnostics reports (POST /wizard-os-home/api/diagnostics/scroll-capture). */
        final List<String> reports = new CopyOnWriteArrayList<>();
        volatile boolean running = true;

        Box() throws IOException {
            // One thread per connection: the WebView opens idle connections ahead of use.
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "DeafBoxClient").start();
                } catch (IOException ignored) { }
            }, "DeafBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        int count(String line) { int n = 0; for (String s : seen) if (s.startsWith(line)) n++; return n; }

        String tail() { int n = seen.size(); return seen.subList(Math.max(0, n - 12), n).toString(); }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(5_000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h; int length = 0;
                while ((h = line(in)) != null && !h.isEmpty()) if (h.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(h.substring(15).trim());
                ByteArrayOutputStream body0 = new ByteArrayOutputStream();
                for (int i = 0, ch; i < length && (ch = in.read()) >= 0; i++) body0.write(ch);
                if (request.startsWith("POST /wizard-os-home/api/diagnostics/scroll-capture")) reports.add(body0.toString("UTF-8"));
                seen.add(request);
                String path = request.split(" ").length > 1 ? request.split(" ")[1].split("\\?")[0] : "/";
                String type = "application/json", out;
                if (path.equals("/wizard-os-home/")) {
                    type = "text/html; charset=utf-8";
                    out = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0;background:#05030c;color:#fff;font:24px sans-serif'>"
                            + "<button id='b' style='margin:160px 40px 20px;padding:40px;font-size:28px'>Tap me</button><p id='n'>0</p><script>"
                            + "window.__qaShell = true; let n = 0;"
                            + "document.getElementById('b').onclick = () => { document.getElementById('n').textContent = String(++n); };"
                            + "setInterval(() => fetch('/wizard-os-home/qa-tick'), 1000);</script>";
                } else if (path.equals("/wizard-os-home/shell-health")) out = "{\"ok\":true,\"component\":\"wizard-shell\"}";
                else out = "{}";
                byte[] body = out.getBytes(StandardCharsets.UTF_8);
                OutputStream o = client.getOutputStream();
                o.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                o.write(body);
                o.flush();
            }
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            int ch;
            while ((ch = in.read()) >= 0) { if (ch == '\n') break; if (ch != '\r') b.write(ch); }
            return ch < 0 && b.size() == 0 ? null : b.toString("UTF-8");
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
