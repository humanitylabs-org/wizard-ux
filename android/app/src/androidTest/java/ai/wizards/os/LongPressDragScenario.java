package ai.wizards.os;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import java.util.Collection;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 3018: a long-press on a word then a drag must keep the pressed word in the selection, forwards and
 * backwards, also when the finger first wobbles the other way, and still reach the finger wherever Chrome alone does. Real Android WebView (the app's SelectionWebView in the main window) with
 * the shell's own web/core/sel-menu.js, real touch input injected into the window: a hold, then a drag without lifting.
 * The same gestures run once with the app's steering off (SelectionWebView.steerLongPress) too, and both results are
 * logged (tag LongPressDrag), so Chrome's own behaviour on this WebView is on record next to the fixed one. Run by {@link DeviceBridgeE2eTest}.
 */
final class LongPressDragScenario {
    private LongPressDragScenario() { }
    private static final String TAG = "LongPressDrag";
    private static String lastLog = "", dragLog = "";
    private static final String TEXT = "So it is a test of selection behaviour today and the pressed word stays in what gets selected";
    private static final List<String> TEXT_WORDS = java.util.Arrays.asList(TEXT.split(" "));
    private static final java.util.Map<String, Boolean> chromeReach = new java.util.HashMap<>();

    static void run() throws Exception {
        Instrumentation ins = InstrumentationRegistry.getInstrumentation();
        Context c = ins.getTargetContext();
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        MainActivity main = waitMain(30_000);
        assertNotNull("the main window never came up", main);
        // The app's own SelectionWebView with the page's WizardOSNative.selection bridge, alone in the main window.
        SelectionWebView[] made = new SelectionWebView[1];
        ins.runOnMainSync(() -> {
            SelectionWebView w = new SelectionWebView(main);
            w.getSettings().setJavaScriptEnabled(true);
            w.addJavascriptInterface(new Object() {
                @JavascriptInterface public void selection(int s) { w.selectionState(s); }
            }, "WizardOSNative");
            main.setContentView(w);
            made[0] = w;
        });
        final WebView a = made[0];
        String shell = read(ins.getContext().getAssets().open("sel-menu.js"));
        List<String> report = new ArrayList<>(), failed = new ArrayList<>();
        try {
            for (boolean withShell : new boolean[] { false, true }) {
                SelectionWebView.steerLongPress = withShell;
                load(a, shell);
                for (String word : new String[] { "test", "it", "behaviour" }) {
                    for (String move : new String[] { "forward", "backward", "wobble-forward", "wobble-backward", "drift-forward", "drift-backward" }) {
                        String got = gesture(ins, a, word, move);
                        List<String> ws = java.util.Arrays.asList(got.trim().split("[^A-Za-z]+"));
                        int at = TEXT_WORDS.indexOf(word);
                        // Reach: a word past the pressed one in the drag's direction (the finger's end), when Chrome alone got one.
                        boolean reach = false;
                        for (String x : ws) { int k = TEXT_WORDS.indexOf(x); if (k >= 0 && (move.endsWith("forward") ? k > at : k < at)) reach = true; }
                        // Reach is held to Chrome's own straight drag the same way (a wobbled drag that dropped the word may
                        // have reached further only because it moved the wrong end).
                        String key = word + " " + (move.endsWith("forward") ? "forward" : "backward");
                        if (!withShell && !move.contains("-")) chromeReach.put(key, reach);
                        boolean keeps = ws.contains(word) && (!withShell || reach || !Boolean.TRUE.equals(chromeReach.get(key)));
                        String line = (withShell ? "fixed" : "chrome-only") + " " + word + " " + move + ": \"" + got + "\"" + (keeps ? "" : "  <- pressed word dropped or the drag stopped short");
                        Log.i(TAG, line + "  steered: " + SelectionWebView.lastSteer + " lines: " + SelectionWebView.lastLines);
                        report.add(line);
                        if (withShell && !keeps) failed.add(line + "\n    " + lastLog);
                    }
                }
                // The owner then drags the start handle one word on, off the pressed word, soon after lifting: that is
                // the owner's choice and must stay (Chrome alone shows where the handle lands).
                for (String word : new String[] { "test", "selection" }) for (int after : new int[] { 400, 1200 }) {
                    String got = handleDrag(ins, a, word, after);
                    boolean dropped = !java.util.Arrays.asList(got.trim().split("[^A-Za-z]+")).contains(word);
                    String key = "handle " + word + " " + after;
                    if (!withShell) chromeReach.put(key, dropped);
                    boolean ok = !withShell || dropped || !Boolean.TRUE.equals(chromeReach.get(key));
                    String line = (withShell ? "fixed" : "chrome-only") + " start handle off '" + word + "' " + after + " ms after lift: \"" + got + "\"" + (ok ? "" : "  <- the handle was snapped back onto the pressed word");
                    Log.i(TAG, line + "  before: " + dragLog + "  handle: " + lastLog);
                    report.add(line);
                    if (!ok) failed.add(line + "\n    before: " + dragLog + "\n    handle: " + lastLog);
                }
            }
        } finally {
            // Destroyed, not just left behind: a later scenario ends the page process on purpose (HungShellScenario), and a
            // live WebView without a renderer-gone handler would take the app down with it.
            SelectionWebView.steerLongPress = true;
            ins.runOnMainSync(() -> { a.destroy(); main.finish(); });
        }
        assertTrue("a long-press drag dropped the pressed word:\n" + String.join("\n", failed) + "\nall:\n" + String.join("\n", report), failed.isEmpty());
    }

    private static void load(WebView a, String js) throws Exception {
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;padding:120px 24px;font:22px/1.5 sans-serif}p{user-select:text;-webkit-user-select:text}.selmenu{display:none}</style>"
                + "<script>window.__log=[];const t0=()=>Math.round(performance.now()%100000);let mv=0;"
                + "document.addEventListener('selectionchange',()=>{const s=getSelection();__log.push(t0()+' sel '+(s.rangeCount?s.anchorOffset+'>'+s.focusOffset:'-'));});"
                + "for(const e of ['touchstart','touchend','touchcancel','pointercancel'])document.addEventListener(e,()=>__log.push(t0()+' '+e+(e==='touchend'||e==='touchcancel'?' mv'+mv:'')),true);"
                + "document.addEventListener('touchmove',()=>mv++,true);</script>"
                + (js.isEmpty() ? "" : "<script>" + js + "</script>")
                + "</head><body><p id='t'>" + TEXT + "</p></body></html>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.loadDataWithBaseURL("https://wizard.invalid/", html, "text/html", "utf-8", null));
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end && !"\"ok\"".equals(eval(a, "document.readyState==='complete'&&document.getElementById('t')?'ok':''"))) SystemClock.sleep(200);
        SystemClock.sleep(500);
    }

    /** Long-press the word, hold, drag three words on (or back) without lifting, lift; returns the selected text. */
    private static String gesture(Instrumentation ins, WebView a, String word, String move) throws Exception {
        eval(a, "getSelection().removeAllRanges();__log=[]");
        SelectionWebView.lastSteer = "-";
        SelectionWebView.lastLines = "-";
        SystemClock.sleep(400);
        String j = eval(a, "(()=>{const n=document.getElementById('t').firstChild,ws=[...n.data.matchAll(/[A-Za-z]+/g)];"
                + "const box=k=>{const m=ws[k],r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);const q=r.getBoundingClientRect();return [q.left+q.width/2,q.top+q.height/2,q.width];};"
                + "const k=ws.findIndex(m=>m[0]==='" + word + "');return JSON.stringify({w:box(k),f:box(Math.min(ws.length-1,k+3)),b:box(Math.max(0,k-3)),dpr:devicePixelRatio});})()");
        JSONObject o = new JSONObject(new JSONObject("{\"v\":" + j + "}").getString("v"));
        float dpr = (float) o.getDouble("dpr");
        int[] at = new int[2];
        ins.runOnMainSync(() -> a.getLocationOnScreen(at));
        float wx = at[0] + (float) o.getJSONArray("w").getDouble(0) * dpr, wy = at[1] + (float) o.getJSONArray("w").getDouble(1) * dpr;
        boolean fwd = move.endsWith("forward");
        String to = fwd ? "f" : "b";
        float tx = at[0] + (float) o.getJSONArray(to).getDouble(0) * dpr, ty = at[1] + (float) o.getJSONArray(to).getDouble(1) * dpr;
        QaAnr.clearLauncher(androidx.test.uiautomator.UiDevice.getInstance(ins)); // its dialog on top would take the touch
        long down = SystemClock.uptimeMillis();
        send(ins, down, MotionEvent.ACTION_DOWN, wx, wy);
        for (int t = 0; t < 10; t++) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, wx, wy); } // a still finger, 1 s
        float x = wx, y = wy;
        if (move.startsWith("wobble")) { // the finger rolls a little the other way before the drag
            float dx = (fwd ? -1 : 1) * 12 * dpr;
            for (int s = 1; s <= 4; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, wx + dx * s / 4f, wy - 3 * dpr * s / 4f); }
            x = wx + dx; y = wy - 3 * dpr;
        } else if (move.startsWith("drift")) { // the finger first slides a little up (forward) or down (backward)
            float dx = (fwd ? 1 : -1) * 6 * dpr, dy = (fwd ? -9 : 9) * dpr;
            for (int s = 1; s <= 4; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, wx + dx * s / 4f, wy + dy * s / 4f); }
            x = wx + dx; y = wy + dy;
        }
        for (int s = 1; s <= 24; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, x + (tx - x) * s / 24f, y + (ty - y) * s / 24f); }
        SystemClock.sleep(150);
        send(ins, down, MotionEvent.ACTION_UP, tx, ty);
        SystemClock.sleep(700);
        String got = eval(a, "JSON.stringify([String(getSelection()),__log.join(', ').slice(-700)])");
        org.json.JSONArray r = new org.json.JSONArray(new JSONObject("{\"v\":" + got + "}").getString("v"));
        lastLog = r.optString(1, "");
        return r.optString(0, "");
    }

    /** Long-press the word, drag forward and lift; after a pause drag the start handle to the next word; returns the selection. */
    private static String handleDrag(Instrumentation ins, WebView a, String word, int after) throws Exception {
        dragLog = "\"" + gesture(ins, a, word, "forward") + "\" " + lastLog;
        SystemClock.sleep(Math.max(0, after - 700)); // gesture() already waited 700 ms after the lift
        String j = eval(a, "(()=>{const s=getSelection();if(!s.rangeCount)return '';const r=s.getRangeAt(0).cloneRange();r.collapse(true);"
                + "const q=r.getClientRects()[0]||r.getBoundingClientRect(),n=document.getElementById('t').firstChild,ws=[...n.data.matchAll(/[A-Za-z]+/g)];"
                + "const k=ws.findIndex(m=>m[0]==='" + word + "'),m=ws[k+1],x=document.createRange();x.setStart(n,m.index);x.setEnd(n,m.index+1);const t=x.getBoundingClientRect();"
                + "return JSON.stringify({x:q.left,b:q.bottom,h:q.height,to:t.left+1,dpr:devicePixelRatio});})()");
        JSONObject o;
        try { o = new JSONObject(new JSONObject("{\"v\":" + j + "}").getString("v")); } catch (Exception e) { return "(no selection to drag)"; }
        float dpr = (float) o.getDouble("dpr");
        int[] at = new int[2];
        ins.runOnMainSync(() -> a.getLocationOnScreen(at));
        // Chrome's start handle hangs below the line, left of the selection's start.
        float hx = at[0] + ((float) o.getDouble("x") - 10) * dpr, hy = at[1] + ((float) o.getDouble("b") + 10) * dpr;
        float dx = ((float) o.getDouble("to") - (float) o.getDouble("x")) * dpr;
        eval(a, "__log=[]");
        long down = SystemClock.uptimeMillis();
        send(ins, down, MotionEvent.ACTION_DOWN, hx, hy);
        SystemClock.sleep(80);
        for (int s = 1; s <= 20; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, hx + dx * s / 20f, hy); }
        SystemClock.sleep(150);
        send(ins, down, MotionEvent.ACTION_UP, hx + dx, hy);
        SystemClock.sleep(900);
        String got = eval(a, "JSON.stringify([String(getSelection()),__log.join(', ').slice(-500)])");
        org.json.JSONArray r = new org.json.JSONArray(new JSONObject("{\"v\":" + got + "}").getString("v"));
        lastLog = r.optString(1, "");
        return r.optString(0, "");
    }

    private static void send(Instrumentation ins, long down, int action, float x, float y) {
        MotionEvent e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
        e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try { ins.sendPointerSync(e); } finally { e.recycle(); }
    }

    private static String eval(WebView a, String js) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] out = { "null" };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.evaluateJavascript(js, v -> { out[0] = v; done.countDown(); }));
        done.await(10, TimeUnit.SECONDS);
        return out[0];
    }

    /** The resumed main window; taps Wait on CI's "isn't responding" dialogs (as RootScrollBarScenario). */
    private static MainActivity waitMain(long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            MainActivity[] hit = new MainActivity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<android.app.Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (android.app.Activity x : r) if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
            });
            if (hit[0] != null && hit[0].webForQa() != null) return hit[0];
            UiObject2 wait = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(500);
        }
        return null;
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream s = in) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = s.read(buf)) > 0;) b.write(buf, 0, n);
            return b.toString(StandardCharsets.UTF_8.name());
        }
    }
}
