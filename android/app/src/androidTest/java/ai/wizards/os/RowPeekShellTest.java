package ai.wizards.os;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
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
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.*;

/**
 * wizard-ux issue 3181 (kick-back, 25 Dec 2026: "Not seeing it" on James's Samsung): the real app opens the real shell
 * (the repo's web/, from the test assets) from a disposable localhost box with made-up chats, and a real finger holds
 * chat rows in AI Chats {@link #HOLDS} times. Every hold shows the chat's preview card above its actions on the first try,
 * also when the page is busy as the finger lands, Back closes only the card, and the app tells the box what the hold did
 * (chats.hold, with the phone's Touch and hold delay).
 *
 * The WebView reads the Touch and hold delay once per process, so tools/android_emulator_smoke.sh runs this class in its
 * own process per delay (-e longPressMs 300, 250, 400). It is not part of the connected test run.
 */
@RunWith(AndroidJUnit4.class)
public class RowPeekShellTest {
    private static final String TAG = "RowPeekShell";
    private static final int HOLDS = 20;
    private static final Instrumentation INS = InstrumentationRegistry.getInstrumentation();

    @Test public void everyHoldShowsTheCard() throws Exception {
        Context c = INS.getTargetContext();
        String want = InstrumentationRegistry.getArguments().getString("longPressMs", "");
        if (!want.isEmpty()) assertEquals("the phone's Touch and hold delay", want, String.valueOf(ViewConfiguration.getLongPressTimeout()));
        UiDevice device = UiDevice.getInstance(INS);
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box(INS.getContext())) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable");
            QaNet.waitForWifi(c, TAG);
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            assertTrue("the shell never got ready; the box saw " + box.tail(), until(120_000, "!!(window.__qaPeek&&__qaPeek.ready())"));
            js("__qaPeek.chats()");
            assertTrue("AI Chats never listed its chats", until(60_000, "JSON.parse(__qaPeek.rows()).length>4"));
            SystemClock.sleep(3_000);
            List<String> missed = new ArrayList<>();
            for (int i = 0; i < HOLDS; i++) {
                JSONArray rows = new JSONArray(text("__qaPeek.rows()"));
                assertTrue("chat rows on screen before hold " + i + ": " + rows, rows.length() > 2);
                JSONObject row = rows.getJSONObject(i % (rows.length() - 1)); // the last may sit at the bar's edge
                boolean busy = i % 4 == 3;
                hold(row, busy);
                JSONObject s = new JSONObject(text("__qaPeek.state()"));
                Log.i(TAG, "hold " + i + (busy ? " (busy page) " : " ") + row.getString("id") + ": " + s);
                if (s.getInt("sheets") != 1 || s.getInt("cards") != 1 || !s.getString("peek").equals(row.getString("id"))) missed.add(i + (busy ? " busy" : "") + " " + row.getString("id") + " " + s);
                if (s.getInt("sheets") > 0) device.pressBack();
                SystemClock.sleep(900);
                JSONObject after = new JSONObject(text("__qaPeek.state()"));
                assertEquals("Back closed the card: " + after, 0, after.getInt("sheets"));
                assertTrue("and stayed on the chats", new JSONArray(text("__qaPeek.rows()")).length() > 2);
            }
            assertEquals("holds without a card, of " + HOLDS + " (reports: " + box.reports + ")", new ArrayList<String>(), missed);
            SystemClock.sleep(1_500);
            List<String> told = new ArrayList<>();
            for (String r : box.reports) if (r.contains("\"chats.hold\"")) told.add(r);
            Log.i(TAG, "reports: " + told);
            assertFalse("the app told the box what a hold did; it saw " + box.tail(), told.isEmpty());
            JSONObject r = new JSONObject(told.get(0)).getJSONArray("events").getJSONObject(0).getJSONObject("data").getJSONObject("result");
            assertEquals(told.get(0), "opened", r.getString("decision"));
            assertTrue("the card was on screen: " + r, r.getBoolean("seen"));
            assertEquals("the phone's own delay is in it: " + r, ViewConfiguration.getLongPressTimeout(), r.getInt("longPressMs"));
            String marks = r.getJSONObject("marks").toString();
            assertTrue("the finger's own times are in it: " + r, marks.contains("\"pointerup\"") || marks.contains("\"pointercancel\""));
            assertFalse("never a row's id or text: " + told, told.toString().contains("qa-row") || told.toString().contains("Chat number"));
        } finally {
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            shell("svc wifi disable");
        }
    }

    /** A still finger on the row for 1.1 s, then lifted; busy: the page runs a 300 ms task as the finger lands. */
    private static void hold(JSONObject row, boolean busy) throws Exception {
        MainActivity a = main();
        int[] at = new int[2];
        INS.runOnMainSync(() -> a.webForQa().getLocationOnScreen(at));
        double dpr = Double.parseDouble(js("devicePixelRatio"));
        float x = at[0] + (float) (row.getDouble("x") * dpr), y = at[1] + (float) (row.getDouble("y") * dpr);
        if (busy) { js("setTimeout(()=>{const t=performance.now();while(performance.now()-t<300);},30);1"); SystemClock.sleep(40); }
        long down = SystemClock.uptimeMillis();
        send(down, MotionEvent.ACTION_DOWN, x, y);
        for (int i = 0; i < 11; i++) { SystemClock.sleep(100); send(down, MotionEvent.ACTION_MOVE, x, y); }
        send(down, MotionEvent.ACTION_UP, x, y);
        SystemClock.sleep(500);
    }

    private static void send(long down, int action, float x, float y) {
        MotionEvent.PointerProperties pp = new MotionEvent.PointerProperties();
        pp.id = 0; pp.toolType = MotionEvent.TOOL_TYPE_FINGER;
        MotionEvent.PointerCoords pc = new MotionEvent.PointerCoords();
        pc.x = x; pc.y = y; pc.pressure = 1f; pc.size = 1f;
        MotionEvent e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 1, new MotionEvent.PointerProperties[] { pp },
                new MotionEvent.PointerCoords[] { pc }, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        // Injected without waiting for the page (sendPointerSync would wait out a busy one).
        try { INS.getUiAutomation().injectInputEvent(e, false); } finally { e.recycle(); }
    }

    private static boolean until(long ms, String condition) throws Exception {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            if ("true".equals(js("(()=>{try{return " + condition + "}catch(e){return false}})()"))) return true;
            UiObject2 wait = UiDevice.getInstance(INS).findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(500);
        }
        return false;
    }

    private static MainActivity main() {
        MainActivity[] hit = new MainActivity[1];
        INS.runOnMainSync(() -> {
            for (Activity x : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED))
                if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
        });
        return hit[0];
    }

    private static String js(String script) throws Exception {
        MainActivity a = main();
        if (a == null) return "null";
        CountDownLatch done = new CountDownLatch(1);
        String[] out = { "null" };
        INS.runOnMainSync(() -> {
            WebView w = a.webForQa();
            if (w == null) { done.countDown(); return; }
            w.evaluateJavascript(script, v -> { out[0] = v; done.countDown(); });
        });
        done.await(10, TimeUnit.SECONDS);
        return out[0];
    }

    /** A script's string answer. */
    private static String text(String script) throws Exception { return new JSONArray("[" + js(script) + "]").getString(0); }

    private static void shell(String cmd) throws IOException {
        try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(INS.getUiAutomation().executeShellCommand(cmd))) { while (in.read() >= 0) { /* drain */ } }
    }

    /** A disposable Wizard on localhost: the shell's files from the test assets and the made-up chats of row-peek-box.json. */
    private static final class Box implements AutoCloseable {
        private static final String PRE = "/wizard-os-home/";
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>(), reports = new CopyOnWriteArrayList<>();
        final Context assets;
        final JSONObject data;
        final String seed;
        volatile boolean running = true;

        Box(Context assets) throws Exception {
            this.assets = assets;
            data = new JSONObject(dated(new String(asset("row-peek-box.json"), StandardCharsets.UTF_8)));
            seed = new String(asset("row-peek-box-seed.js"), StandardCharsets.UTF_8);
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "RowPeekBoxClient").start();
                } catch (IOException ignored) { }
            }, "RowPeekBox").start();
        }

        /** "@iso:-60", "@ms:-60", "@sec:-60": a minute ago, as a date, milliseconds or seconds. */
        private static String dated(String json) {
            long now = System.currentTimeMillis();
            Matcher m = Pattern.compile("\"@(iso|ms|sec):(-?\\d+)\"").matcher(json);
            StringBuffer out = new StringBuffer();
            while (m.find()) {
                long t = now + Long.parseLong(m.group(2)) * 1000;
                m.appendReplacement(out, "iso".equals(m.group(1)) ? "\"" + Instant.ofEpochMilli(t) + "\"" : String.valueOf("ms".equals(m.group(1)) ? t : t / 1000));
            }
            return m.appendTail(out).toString();
        }

        private byte[] asset(String name) throws IOException {
            try (InputStream in = assets.getAssets().open(name)) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                for (int n; (n = in.read(buf)) > 0;) b.write(buf, 0, n);
                return b.toByteArray();
            }
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        String tail() { int n = seen.size(); return seen.subList(Math.max(0, n - 12), n).toString(); }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(5_000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in);
                if (request == null || request.split(" ").length < 2) return;
                int length = 0;
                for (String h; (h = line(in)) != null && !h.isEmpty();) if (h.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(h.substring(15).trim());
                ByteArrayOutputStream posted = new ByteArrayOutputStream();
                for (int i = 0, ch; i < length && (ch = in.read()) >= 0; i++) posted.write(ch);
                String[] url = request.split(" ")[1].split("\\?", 2);
                String path = url[0], query = url.length > 1 ? url[1] : "", type = "application/json";
                seen.add(request);
                int code = 200;
                byte[] body = "{}".getBytes(StandardCharsets.UTF_8);
                if (path.equals(PRE + "api/diagnostics/scroll-capture")) { reports.add(posted.toString("UTF-8")); code = 201; }
                else if (path.equals(PRE + "shell-health")) body = "{\"ok\":true,\"component\":\"wizard-shell\"}".getBytes(StandardCharsets.UTF_8);
                else if (path.startsWith(PRE) && !path.equals(PRE + "installed-apps.json")) {
                    String f = path.length() == PRE.length() ? "index.html" : path.substring(PRE.length());
                    type = type(f);
                    try {
                        if (f.equals("sw.js")) throw new IOException("no service worker here");
                        body = asset(f);
                        if (f.equals("index.html")) body = new String(body, StandardCharsets.UTF_8).replaceFirst("(?i)<head[^>]*>", "$0" + Matcher.quoteReplacement("<script>" + seed + "</script>")).getBytes(StandardCharsets.UTF_8);
                    } catch (IOException missing) { code = 404; body = new byte[0]; }
                } else if (path.equals("/wizard/v1/pages/wizard-look/look.json")) code = 404;
                else if (request.startsWith("GET ")) {
                    Matcher kind = Pattern.compile("(?:^|&)kind=(\\w+)").matcher(query);
                    JSONObject hit = kind.find() ? data.optJSONObject(path + "?kind=" + kind.group(1)) : null;
                    if (hit == null) hit = data.optJSONObject(path);
                    if (hit != null) body = hit.toString().getBytes(StandardCharsets.UTF_8);
                }
                OutputStream o = client.getOutputStream();
                o.write(("HTTP/1.1 " + code + " OK\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                o.write(body);
                o.flush();
            }
        }

        private static String type(String f) {
            String e = f.substring(f.lastIndexOf('.') + 1);
            switch (e) {
                case "html": return "text/html; charset=utf-8";
                case "js": return "text/javascript; charset=utf-8";
                case "css": return "text/css; charset=utf-8";
                case "json": return "application/json";
                case "svg": return "image/svg+xml";
                case "png": case "webp": return "image/" + e;
                case "woff2": return "font/woff2";
                default: return "application/octet-stream";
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
