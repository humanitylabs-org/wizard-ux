package ai.wizards.os;

import android.content.Context;
import android.content.Intent;
import android.content.res.AssetManager;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.UiDevice;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

/**
 * Wizard-ux issue 2347 (reopened 3 Dec 2026, on for everyone) in the real app's Android WebView on an emulator: the real
 * phone shell (all of web/, packed into the test APK) on a disposable localhost Wizard, never an owner's server, with
 * App cards and widgets on Home (wizard/home-widgets) first alone and then with every Try new features switch on.
 *
 * 1. Every Home card kind (each Settings card, an app's card, an app's widget) is tapped with a real touch. Each opens
 *    its target within 1 s with no page task over 1 s. After each tap the log says what is under the finger and at the
 *    screen centre, the open sheet and window, the page's focus and the native window in focus. Then Back (the real
 *    key) returns to Home and a second control (another card) is tapped: it must respond.
 * 2. (deafRun, a small stand-in shell) A page that keeps running while it ignores touches is rebuilt by the app itself (TapWatch): a see-through layer
 *    over the whole shell that takes every tap, and a native layer that takes touches before the page. Each must end
 *    in a fresh shell load, with no can't-reach screen, within DEAF_LIMIT_MS of the first tap that did nothing.
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class HomeCardTapScenario {
    private static final String TAG = "WizardHomeTapQa";
    /** The issue: every card opens its target within 1 s, with no main-thread task over 1 s. */
    static final long OPEN_MS = 1_000L, LONG_TASK_MS = 1_000L;
    /** From the first tap that did nothing to the shell asked for again: taps every 0.7 s, the check 1 s after a tap. */
    static final long DEAF_LIMIT_MS = 8_000L;

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AssetManager assets = InstrumentationRegistry.getInstrumentation().getContext().getAssets();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        JSONArray catalog = new JSONObject(new String(read(assets, "shell/tweaks/catalog.json"), StandardCharsets.UTF_8)).getJSONArray("tweaks");
        try (Box box = new Box(assets)) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable");
            long n0 = SystemClock.uptimeMillis();
            while (SystemClock.uptimeMillis() - n0 < 30_000 && PinInstant.network(c).isEmpty()) SystemClock.sleep(500);
            assertFalse("the emulator has a network", PinInstant.network(c).isEmpty());
            JSONObject widgets = new JSONObject().put("wizard/home-widgets", true);
            JSONObject all = new JSONObject();
            for (int i = 0; i < catalog.length(); i++) all.put(catalog.getString(i), true);
            List<String> fails = new ArrayList<>();
            taps(c, device, box, "widgets", widgets, fails);
            taps(c, device, box, "all", all, fails);
            assertTrue("every card opened at once and the next control responded: " + fails, fails.isEmpty());
        } finally {
            done(c, device, home);
        }
    }

    /** Part 2 on a small stand-in shell (a page that runs: it polls the box every second, and counts its button's taps). */
    static void deafRun() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AssetManager assets = InstrumentationRegistry.getInstrumentation().getContext().getAssets();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        try (Box box = new Box(assets)) {
            box.simple = true;
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            shell("svc wifi enable");
            long n0 = SystemClock.uptimeMillis();
            while (SystemClock.uptimeMillis() - n0 < 30_000 && PinInstant.network(c).isEmpty()) SystemClock.sleep(500);
            assertFalse("the emulator has a network", PinInstant.network(c).isEmpty());
            deaf(c, device, box, "see-through layer", false);
            deaf(c, device, box, "native layer", true);
        } finally {
            done(c, device, home);
        }
    }

    private static void done(Context c, UiDevice device, File home) {
        {
            shell("svc wifi disable");
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
            StartGuard.forgetProcessForQa();
            device.pressHome();
        }
    }

    /** The shell with this switch set; every visible Home card tapped, each followed by Back and a second tap. */
    private static void taps(Context c, UiDevice device, Box box, String name, JSONObject mix, List<String> fails) throws Exception {
        MainActivity a = open(c, box, mix);
        String shown = str(js(a, "JSON.stringify([...document.querySelectorAll('[data-hc-host] [data-hc-card]')].filter(c => c.getClientRects().length).map(c => c.dataset.hcCard))"));
        JSONArray ids = new JSONArray(shown);
        Log.i(TAG, name + ": Home shows " + ids);
        assertTrue(name + ": Home shows Settings cards, app cards and a widget: " + ids,
                shown.contains("\"ai\"") && shown.contains("app:messenger/card") && shown.contains("app:messenger/chat"));
        for (int i = 0; i < ids.length(); i++) {
            String id = ids.getString(i);
            JSONObject r = tap(a, device, id);
            if (r.optLong("ms", 99_999) > OPEN_MS || r.optLong("long") > LONG_TASK_MS) { Log.i(TAG, name + ": " + id + " slow once " + r + ", again"); r = tap(a, device, id); }
            Log.i(TAG, name + ": tap " + id + " -> " + r);
            String want = id.startsWith("app:") ? id.substring(4).split("/")[0] : "";
            boolean ok = want.isEmpty() ? !r.optString("page").isEmpty() : want.equals(r.optString("app"));
            if (!ok) fails.add(name + " " + id + " did not open: " + r);
            if (r.optLong("ms", 99_999) > OPEN_MS) fails.add(name + " " + id + " took " + r.optLong("ms", -1) + " ms");
            if (r.optLong("long") > LONG_TASK_MS) fails.add(name + " " + id + " long task " + r.optLong("long") + " ms");
            // The second control: Back (the real key) to Home, then another card. It must respond.
            if (!backHome(a, device)) fails.add(name + " " + id + ": Back never returned to Home");
            String next = ids.getString(i == 0 ? 1 : 0);
            JSONObject r2 = tap(a, device, next);
            Log.i(TAG, name + ": after " + id + ", the next control " + next + " -> " + r2);
            if (r2.optString("page").isEmpty() && r2.optString("app").isEmpty()) fails.add(name + " after " + id + ": the next tap (" + next + ") did nothing: " + r2);
            backHome(a, device);
        }
        screen(device, c, name + "-home");
    }

    /** One real tap on a card; what opened, how fast, the longest page task, and what was under the finger after it. */
    private static JSONObject tap(MainActivity a, UiDevice device, String id) throws Exception {
        String q = JSONObject.quote("[data-hc-host] [data-hc-card=\"" + id + "\"] .hc-hit");
        JSONObject box = new JSONObject(str(js(a, "(() => { const h = [...document.querySelectorAll(" + q + ")].find(x => x.getClientRects().length);"
                + " if (!h) return JSON.stringify({});"
                + " h.scrollIntoView({ block: 'center' }); const b = h.getBoundingClientRect();"
                + " window.__long = []; window.__tap = null; window.__open = null;"
                + " try { if (!window.__longObs) { window.__longObs = new PerformanceObserver(l => { for (const e of l.getEntries()) (window.__long = window.__long || []).push(Math.round(e.duration)); }); window.__longObs.observe({ type: 'longtask' }); } } catch (_) {}"
                + " addEventListener('pointerdown', () => { window.__tap = performance.now(); }, { capture: true, once: true });"
                + " const S = window.__wos, seen = () => { const w = S.wins?.[S.desks?.[S.idx]?.focus]; return S.sheet === 'settings' || w?.app === 'frame'; };"
                + " const look = () => { if (window.__tap != null && seen()) window.__open = performance.now(); else requestAnimationFrame(look); }; requestAnimationFrame(look);"
                + " return JSON.stringify({ x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 14), r: devicePixelRatio }); })()")));
        if (!box.has("x")) return new JSONObject().put("missing", true);
        SystemClock.sleep(300); // scrolled into view
        int[] at = new int[2];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().getLocationOnScreen(at));
        int x = at[0] + (int) Math.round(box.getDouble("x") * box.getDouble("r")), y = at[1] + (int) Math.round(box.getDouble("y") * box.getDouble("r"));
        long t0 = SystemClock.uptimeMillis();
        device.click(x, y);
        JSONObject o = opened(a);
        while (o.optString("page").isEmpty() && o.optString("app").isEmpty() && SystemClock.uptimeMillis() - t0 < 3_000) { SystemClock.sleep(50); o = opened(a); }
        SystemClock.sleep(1_200);
        String after = str(js(a, "(() => { const d = el => el ? (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')) : '-';"
                + " const S = window.__wos, w = S.wins?.[S.desks?.[S.idx]?.focus];"
                + " return JSON.stringify({ ms: window.__open != null && window.__tap != null ? Math.round(window.__open - window.__tap) : null, long: Math.max(0, ...(window.__long || [])),"
                + " under: d(document.elementFromPoint(" + box.getDouble("x") + ", " + box.getDouble("y") + ")), centre: document.elementsFromPoint(innerWidth / 2, innerHeight / 2).slice(0, 4).map(d),"
                + " sheet: S.sheet || '', window: w ? (w.app + ':' + (w.appId || '')) : '', overlays: [...document.querySelectorAll('.sheet.open, [role=dialog], .home-pin-backdrop')].filter(n => n.getClientRects().length).map(d),"
                + " active: d(document.activeElement), pageFocus: document.hasFocus() }); })()"));
        JSONObject r = new JSONObject(after);
        r.put("page", o.optString("page")).put("app", o.optString("app"));
        if (r.isNull("ms")) r.put("ms", SystemClock.uptimeMillis() - t0);
        boolean[] focus = {false};
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> focus[0] = a.hasWindowFocus());
        r.put("nativeFocus", focus[0]).put("focusedWindow", focusedWindow());
        return r;
    }

    private static JSONObject opened(MainActivity a) throws Exception {
        return new JSONObject(str(js(a, "(() => { const S = window.__wos, w = S.wins?.[S.desks?.[S.idx]?.focus];"
                + " return JSON.stringify({ page: S.sheet === 'settings' ? (document.querySelector('[data-st-cur]')?.dataset.stCur || 'settings') : '', app: w?.app === 'frame' ? w.appId : '' }); })()")));
    }

    private static boolean atHome(MainActivity a) throws Exception {
        return "true".equals(js(a, "(() => { const S = window.__wos; return !S.sheet && S.idx === S.HOME && !S.desks[S.idx].focus; })()"));
    }

    /** Back (the real key) until Home; Back never leaves the app. */
    private static boolean backHome(MainActivity a, UiDevice device) throws Exception {
        for (int i = 0; i < 6 && !atHome(a); i++) { device.pressBack(); SystemClock.sleep(450); }
        SystemClock.sleep(400);
        return atHome(a);
    }

    /**
     * A shell that runs (it keeps polling the box) while it ignores every tap: `nativeLayer` false = a see-through layer
     * over the whole page takes every tap; true = the WebView's own touches never reach the page. The app must rebuild
     * the page by itself, within DEAF_LIMIT_MS of the first tap that did nothing, with no can't-reach screen.
     */
    private static void deaf(Context c, UiDevice device, Box box, String name, boolean nativeLayer) throws Exception {
        MainActivity a = open(c, box, null);
        if (nativeLayer) InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().setOnTouchListener((v, e) -> true));
        else js(a, "(() => { const o = document.createElement('div'); o.id = 'qaDeafLayer'; o.style.cssText = 'position:fixed;inset:0;z-index:2147483647;opacity:0'; document.body.append(o);"
                + " setInterval(() => fetch('/wizard-os-home/qa-tick'), 1000); return 1; })()");
        int loads = box.count("GET /wizard-os-home/ ");
        int w = device.getDisplayWidth(), h = device.getDisplayHeight();
        int[][] spots = { { w / 2, h / 2 }, { w / 3, h / 3 }, { 2 * w / 3, h / 2 }, { w / 2, 2 * h / 3 }, { w / 3, h / 2 }, { w / 2, h / 3 }, { 2 * w / 3, 2 * h / 3 }, { w / 3, 2 * h / 3 } };
        long t0 = SystemClock.uptimeMillis();
        boolean rebuilt = false, cantReach = false;
        int taps = 0;
        while (!rebuilt && SystemClock.uptimeMillis() - t0 < DEAF_LIMIT_MS + 15_000) {
            if (taps < spots.length && SystemClock.uptimeMillis() - t0 >= 700L * taps) { device.click(spots[taps][0], spots[taps][1]); taps++; }
            if (device.findObject(androidx.test.uiautomator.By.textStartsWith("Can't reach your Wizard")) != null
                    || device.findObject(androidx.test.uiautomator.By.textStartsWith("Can’t reach your Wizard")) != null
                    || device.findObject(androidx.test.uiautomator.By.textContains("isn’t answering")) != null) cantReach = true;
            rebuilt = box.count("GET /wizard-os-home/ ") > loads || box.count("GET /wizard-os-home/?safe=1") > 0;
            if (!rebuilt) SystemClock.sleep(100);
        }
        long took = SystemClock.uptimeMillis() - t0;
        Log.i(TAG, name + ": a shell that ignored taps was loaded again " + took + " ms after the first tap (" + taps + " taps); the box saw " + box.tail());
        assertTrue(name + ": the app rebuilt the page that ignored taps", rebuilt);
        assertFalse(name + ": the box answers, so never the can't-reach screen", cantReach);
        assertTrue(name + ": rebuilt within " + DEAF_LIMIT_MS + " ms of the first tap (took " + took + ")", took <= DEAF_LIMIT_MS);
        boolean safe = box.count("GET /wizard-os-home/?safe=1") > 0;
        MainActivity b = waitShell(30_000, false);
        assertNotNull(name + ": the shell is back" + (safe ? " (safe mode)" : ""), b);
        assertFalse(name + ": one rebuild after a fresh start is a normal one, not safe mode", safe);
        // The fresh page takes taps again: its button counts a real tap.
        SystemClock.sleep(1_000);
        JSONObject at = new JSONObject(str(js(b, "(() => { const r = document.getElementById('b').getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, r: devicePixelRatio }); })()")));
        int[] loc = new int[2];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> b.webForQa().getLocationOnScreen(loc));
        device.click(loc[0] + (int) Math.round(at.getDouble("x") * at.getDouble("r")), loc[1] + (int) Math.round(at.getDouble("y") * at.getDouble("r")));
        SystemClock.sleep(800);
        String count = js(b, "document.getElementById('n').textContent");
        Log.i(TAG, name + ": after the rebuild the button counted " + count);
        assertEquals(name + ": after the rebuild a tap works again", "\"1\"", count);
        screen(device, c, "deaf-" + name.replace(' ', '-'));
    }

    /** The app opened on the stand-in box with this switch set (a seed page writes it on the device first). */
    private static MainActivity open(Context c, Box box, JSONObject mix) throws Exception {
        box.seed = mix == null ? null : new JSONObject().put("version", 1).put("preset", "none").put("off", new JSONObject()).put("mix", mix).toString();
        StartGuard.forgetProcessForQa();
        c.getSharedPreferences("start-guard", Context.MODE_PRIVATE).edit().clear().commit();
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        Log.i(TAG, "opening the app on the stand-in box" + (mix == null ? " (small shell)" : " (real shell)"));
        MainActivity a = waitShell(60_000, mix != null);
        Log.i(TAG, "the shell is up; the box answered " + box.seen.size() + " requests");
        assertNotNull("the shell starts on the stand-in box; the box saw " + box.tail(), a);
        js(a, "(() => { document.getElementById('wosWelcome')?.remove(); return 1; })()");
        SystemClock.sleep(2_500);
        return a;
    }

    /** The resumed main window once its shell is up with Home cards on (also after a rebuild: a new page). */
    private static MainActivity waitShell(long ms) throws Exception { return waitShell(ms, true); }

    /** `cards`: Home cards must be up (false: any shell page that runs, e.g. safe mode with no switches). */
    private static MainActivity waitShell(long ms, boolean cards) throws Exception {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            MainActivity[] hit = new MainActivity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<android.app.Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (android.app.Activity x : r) if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
            });
            if (hit[0] != null && hit[0].webForQa() != null && "true".equals(js(hit[0], cards
                    ? "!!(window.WosSettings && window.__wos && (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/home-widgets') && document.querySelectorAll('[data-hc-host] [data-hc-card]').length >= 5)"
                    : "!!(window.WosSettings && window.__wos)")))
                return hit[0];
            UiDevice d = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
            androidx.test.uiautomator.UiObject2 wait = d.findObject(androidx.test.uiautomator.By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(500);
        }
        return null;
    }

    /** The page's answer to a script (evaluateJavascript's JSON), null when it didn't answer within 5 s. */
    static String js(MainActivity a, String script) throws InterruptedException {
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
    static String str(String v) {
        if (v == null || !v.startsWith("\"")) return "{}";
        try { return new JSONArray("[" + v + "]").getString(0); } catch (Exception e) { return "{}"; }
    }

    private static void shell(String cmd) { shellOut(cmd); }

    /** The window Android has in focus (dumpsys window: mCurrentFocus). */
    private static String focusedWindow() {
        for (String l : shellOut("dumpsys window").split("\n")) if (l.contains("mCurrentFocus")) return l.trim();
        return "?";
    }

    private static String shellOut(String cmd) {
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { return new String(readAll(in), StandardCharsets.UTF_8); }
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); return ""; }
    }

    /** The emulator's real screen, logged (tag HomeTapShot, base64 PNG in chunks) for the pull request. */
    private static void screen(UiDevice device, Context c, String name) throws IOException {
        File f = new File(c.getCacheDir(), "hometap-" + name + ".png");
        if (!device.takeScreenshot(f, 0.5f, 90)) return;
        String all = android.util.Base64.encodeToString(Files.readAllBytes(f.toPath()), android.util.Base64.NO_WRAP);
        int n = (all.length() + 2999) / 3000;
        for (int i = 0; i < n; i++) Log.i("HomeTapShot", name + " " + i + "/" + n + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    static byte[] read(AssetManager assets, String name) throws IOException {
        try (InputStream in = assets.open(name)) { return readAll(in); }
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    /** No WebGL in the page (software GPU on the CI emulator); every other canvas as usual. */
    static final String NO_GL = "(() => { const g = HTMLCanvasElement.prototype.getContext;"
            + " HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(String(t)) ? null : g.call(this, t, ...a); };"
            + " const s = document.createElement('style'); s.textContent = '*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important;animation:none!important;transition:none!important}';"
            + " (document.head || document.documentElement).append(s); })();";

    /** A disposable Wizard: the shell from the test APK's assets, a Messenger with a Chat widget, a Calendar, quiet APIs. */
    private static final class Box implements AutoCloseable {
        private static final String[] PAGES = { "ai", "storage", "appearance", "chats", "notifications", "agents", "devices", "network",
                "backups", "security", "schedules", "updates", "voice", "phone", "try-features" };
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        final AssetManager assets;
        volatile boolean running = true;
        volatile String seed = null;
        /** A small stand-in shell instead of the real one (part 2). */
        volatile boolean simple = false;
        final String cards;

        Box(AssetManager assets) throws Exception {
            this.assets = assets;
            JSONArray pins = new JSONArray();
            for (String p : PAGES) pins.put(p);
            pins.put("app:messenger/card").put("app:messenger/chat:wide?chat=bo").put("app:calendar/card");
            cards = new JSONObject().put("text", new JSONObject().put("version", 1).put("pins", pins).put("updated", "2026-12-03T00:00:00Z").toString() + "\n").put("version", "1").toString();
            // A bounded pool: the real shell opens hundreds of requests at once; idle preconnects time out (soTimeout).
            java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(24);
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    pool.execute(() -> { try { respond(s); } catch (IOException ignored) { } });
                } catch (IOException ignored) { }
                pool.shutdownNow();
            }, "HomeTapBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        int count(String line) { int n = 0; for (String s : seen) if (s.startsWith(line)) n++; return n; }

        String tail() { int n = seen.size(); return seen.subList(Math.max(0, n - 25), n).toString(); }

        private static String type(String p) {
            String f = p.toLowerCase(Locale.ROOT);
            if (f.endsWith(".js") || f.endsWith(".mjs")) return "text/javascript";
            if (f.endsWith(".css")) return "text/css";
            if (f.endsWith(".html")) return "text/html";
            if (f.endsWith(".json") || f.endsWith(".webmanifest")) return "application/json";
            if (f.endsWith(".svg")) return "image/svg+xml";
            if (f.endsWith(".png")) return "image/png";
            if (f.endsWith(".webp")) return "image/webp";
            if (f.endsWith(".woff2")) return "font/woff2";
            if (f.endsWith(".ico")) return "image/x-icon";
            return "application/octet-stream";
        }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                client.setSoTimeout(3_000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h; int length = 0;
                while ((h = line(in)) != null && !h.isEmpty()) if (h.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(h.substring(15).trim());
                for (int i = 0; i < length && in.read() >= 0; i++) { /* the body */ }
                seen.add(request);
                String[] parts = request.split(" ");
                String method = parts[0], target = parts.length > 1 ? parts[1] : "/", path = target.split("\\?")[0];
                String status = "200 OK", type = "application/json";
                byte[] body;
                if (path.endsWith("/sw.js")) { status = "404 Not Found"; body = "".getBytes(StandardCharsets.UTF_8); } // no service worker between the shell and this box
                else if (path.equals("/messenger/") || path.equals("/calendar/") || path.equals("/messenger/widget.html")) {
                    type = "text/html";
                    body = ("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><script src='/wizard-os-home/core/app-client.js'></script><h1>"
                            + (path.contains("widget") ? "Chat with Bo" : path) + "</h1>").getBytes(StandardCharsets.UTF_8);
                }
                else if (path.equals("/wizard-os-home/shell-health")) body = "{\"ok\":true,\"component\":\"wizard-shell\"}".getBytes(StandardCharsets.UTF_8);
                else if (path.equals("/wizard-os-home/") && simple) {
                    type = "text/html";
                    body = ("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0;background:#05030c;color:#fff;font:24px sans-serif'>"
                            + "<button id='b' style='margin:160px 40px 20px;padding:40px;font-size:28px'>Tap me</button><p id='n'>0</p><script>"
                            + "window.__wos = {}; window.WosSettings = {}; let n = 0;"
                            + "document.getElementById('b').onclick = () => { document.getElementById('n').textContent = String(++n); };"
                            + "setInterval(() => fetch('/wizard-os-home/qa-tick'), 1000);</script>").getBytes(StandardCharsets.UTF_8);
                }
                else if (path.equals("/wizard-os-home/") && seed != null && !target.contains("safe=1")) {
                    // Once per start: the switch set goes on the device, then the shell itself loads.
                    String mix = seed; seed = null;
                    type = "text/html";
                    body = ("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#05030c'><script>"
                            + "const set = { 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': " + JSONObject.quote(mix) + " };"
                            + "for (const [k, v] of Object.entries(set)) localStorage.setItem(k, v);"
                            + "location.replace('/wizard-os-home/');</script>").getBytes(StandardCharsets.UTF_8);
                } else if (path.startsWith("/wizard-os-home/") && !path.startsWith("/wizard-os-home/api/")) {
                    String f = path.substring("/wizard-os-home/".length());
                    if (f.isEmpty() || f.endsWith("/")) f += "index.html";
                    if (f.equals("qa-nogl.js")) { body = NO_GL.getBytes(StandardCharsets.UTF_8); type = "text/javascript"; }
                    else try {
                        body = read(assets, "shell/" + f); type = type(f);
                        // The CI emulator draws with a software GPU: the orb's WebGL is left out (the orb shows its picture).
                        if (f.equals("index.html")) body = new String(body, StandardCharsets.UTF_8).replaceFirst("<head>", "<head><script src=\"/wizard-os-home/qa-nogl.js\"></script>").getBytes(StandardCharsets.UTF_8);
                    }
                    catch (FileNotFoundException none) { status = "404 Not Found"; body = "{\"error\":\"not_found\"}".getBytes(StandardCharsets.UTF_8); }
                } else body = api(method, path).getBytes(StandardCharsets.UTF_8);
                if (type.startsWith("text/html")) type += "; charset=utf-8";
                OutputStream out = client.getOutputStream();
                out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                out.write(body);
                out.flush();
            }
        }

        private String api(String method, String path) {
            switch (path) {
                case "/wizard/v1/pages/wizard-home/cards.json": return "PUT".equals(method) ? "{\"version\":\"2\"}" : cards;
                case "/wizard/v1/bootstrap": return "{\"bootstrap\":1,\"settings\":{},\"capabilities\":{},\"endpoints\":{\"apps\":\"/wizard/v1/apps\"}}";
                case "/wizard/v1/apps": return "{\"apps\":[{\"id\":\"messenger\",\"name\":\"Messenger\",\"url\":\"/messenger/\",\"source\":\"apps.json\",\"type\":\"view\",\"colors\":[\"#3fe0ff\",\"#3f6bff\"]},"
                        + "{\"id\":\"calendar\",\"name\":\"Calendar\",\"url\":\"/calendar/\",\"source\":\"apps.json\",\"type\":\"view\",\"colors\":[\"#ffbe55\",\"#ff6b86\"]}]}";
                case "/messenger/api/inbox": return "{\"inbox\":1,\"items\":[{\"key\":\"a\",\"title\":\"Ana: see you at 6\",\"time\":" + (System.currentTimeMillis() - 60_000) + "}]}";
                case "/messenger/api/widgets": return "{\"schema\":\"wizard.app-widgets/1\",\"widgets\":[{\"id\":\"chat\",\"name\":\"Chat\",\"sizes\":[\"wide\",\"tall\"],\"page\":\"/messenger/widget.html?w=chat\","
                        + "\"options\":[{\"id\":\"chat\",\"name\":\"Chat with\",\"choices\":[{\"id\":\"bo\",\"name\":\"Bo\"}]}]}]}";
                case "/api/system/load": return "{\"cpuLoad\":12,\"percentUsedMemory\":40,\"percentUsed\":50,\"diskUsed\":100,\"diskSize\":400,\"memoryTotal\":8000000000,\"netRxBps\":1000,\"netTxBps\":200}";
                case "/api/system/devices": return "{\"devices\":[{\"id\":\"box\",\"name\":\"Wizard\",\"group\":\"agent\",\"online\":true}]}";
                case "/api/system/health": return "{\"available\":true,\"checks\":[]}";
                case "/wizard/ai-usage": return "{\"accounts\":[]}";
                case "/wizard/v1/ui-preferences": return "{\"launcher\":{},\"migrations\":{\"launcher-seed-v1\":true}}";
                default:
                    if (path.endsWith("/v1/setup")) return "{\"first_run\":false}";
                    return "{\"sessions\":[],\"agents\":[],\"apps\":[],\"connected\":false}";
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
