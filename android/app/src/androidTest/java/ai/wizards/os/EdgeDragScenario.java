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
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 3178: a selection dragged past the top or bottom of a thread scrolls it and keeps growing, instead of
 * stopping at the screen or jumping onto the header or composer. Real Android WebView (the app's SelectionWebView in
 * the main window) with the shell's own web/core/sel-menu.js; a page shaped like the phone app's thread (the document
 * scrolls under a pinned header and a pinned composer). Gestures: a long-press then a drag onto the composer, held; the
 * same upward onto the header; and the end handle of a selection dragged onto the composer, held. The long-press drags run
 * once with the app's edge scroll off (SelectionWebView.edgeScroll, Chrome's own behaviour, logged) and once on
 * (asserted). Chrome's handles live in their own window (their touches never reach the app's view or the page); the app
 * sees their drags through Chrome hiding its toolbar (SelectionWebView.modeHidden). Tag EdgeDrag.
 */
final class EdgeDragScenario {
    private EdgeDragScenario() { }
    private static final String TAG = "EdgeDrag";

    static void run() throws Exception {
        Instrumentation ins = InstrumentationRegistry.getInstrumentation();
        Context c = ins.getTargetContext();
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        MainActivity main = waitMain(30_000);
        assertNotNull("the main window never came up", main);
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
            for (boolean on : new boolean[] { false, true }) {
                SelectionWebView.edgeScroll = on;
                for (String how : new String[] { "down", "up", "handle" }) {
                    load(a, shell);
                    JSONObject r = gesture(ins, a, how);
                    int moved = r.getInt("after") - r.getInt("before");
                    String text = r.getString("text");
                    int first = mark(text, true), last = mark(text, false);
                    boolean chrome = text.contains("Header") || text.contains("Composer"), still = r.optBoolean("still", true);
                    boolean ok = how.equals("up")
                            ? moved < -300 && first > 0 && first <= r.getInt("start") - 4 && text.contains(r.getString("word")) && !chrome
                            : moved > 300 && last >= r.getInt("start") + 4 && (how.equals("handle") || text.contains(r.getString("word"))) && !chrome;
                    ok = ok && (!on || still);
                    String line = (on ? "fixed" : "chrome-only") + " " + how + ": scrolled " + moved + " css px, selected P" + first + "..P" + last
                            + " (" + text.length() + " chars" + (chrome ? ", ON THE HEADER/COMPOSER" : "") + (still ? "" : ", STILL SCROLLING AFTER THE LIFT") + ")" + (ok ? "" : "  <- stopped at the edge or lost");
                    Log.i(TAG, line + "  edge: " + SelectionWebView.lastEdge + "  log: " + r.optString("log"));
                    report.add(line);
                    if (on && !ok) failed.add(line + "\n    edge: " + SelectionWebView.lastEdge + "\n    " + r.optString("log"));
                }
            }
        } finally {
            SelectionWebView.edgeScroll = true;
            ins.runOnMainSync(() -> { a.destroy(); main.finish(); });
        }
        assertTrue("a selection drag past the edge did not scroll and grow:\n" + String.join("\n", failed) + "\nall:\n" + String.join("\n", report), failed.isEmpty());
    }

    /** The first (or last) paragraph marker P<n> in the selected text, 0 when none. */
    private static int mark(String text, boolean first) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("P(\\d+) ").matcher(text);
        int out = 0;
        while (m.find()) { out = Integer.parseInt(m.group(1)); if (first) break; }
        return out;
    }

    private static void load(WebView a, String js) throws Exception {
        StringBuilder ps = new StringBuilder();
        for (int i = 1; i <= 40; i++) ps.append("<p>P").append(i).append(" the launch needs a date, a venue and a short list of people to invite before we print.</p>");
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;padding:70px 18px 170px;font:18px/1.5 sans-serif}.bub,p{user-select:text;-webkit-user-select:text}"
                + "#hd,#cp{position:fixed;left:0;right:0;background:#222;color:#eee;user-select:text;-webkit-user-select:text;padding:12px}"
                + "#hd{top:0;height:36px}#cp{bottom:0;height:126px}.selmenu{display:none}</style>"
                + "<script>window.__log=[];const t0=()=>Math.round(performance.now()%100000);"
                + "document.addEventListener('scroll',()=>{if(__log.length<40)__log.push(t0()+' y'+Math.round(scrollY));});</script>"
                + "<script>" + js + "</script>"
                + "</head><body><div id='hd'>Header title</div><div class='ch-msgs'><div class='msg a'><div class='bub'>" + ps
                + "</div></div></div><div id='cp'>Composer Message Wizard</div></body></html>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.loadDataWithBaseURL("https://wizard.invalid/", html, "text/html", "utf-8", null));
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end && !"\"ok\"".equals(eval(a, "document.readyState==='complete'&&window.WosSelMenu?'ok':''"))) SystemClock.sleep(200);
        SystemClock.sleep(500);
    }

    /** One gesture; returns {before, after (scrollY), text, start (the pressed paragraph), word, log}. */
    private static JSONObject gesture(Instrumentation ins, WebView a, String how) throws Exception {
        boolean up = how.equals("up");
        int start = up ? 34 : 4;
        // The paragraph's 5th word ("date,") in the middle of the band.
        String j = eval(a, "(()=>{getSelection().removeAllRanges();const p=document.querySelectorAll('.bub p')[" + (start - 1) + "];"
                + "scrollTo(0,p.offsetTop-innerHeight/2);const n=p.firstChild,m=[...n.data.matchAll(/\\S+/g)][4],r=document.createRange();"
                + "r.setStart(n,m.index);r.setEnd(n,m.index+4);const q=r.getBoundingClientRect();"
                + "return JSON.stringify({x:q.left+q.width/2,y:q.top+q.height/2,hd:document.getElementById('hd').getBoundingClientRect().bottom,"
                + "cp:document.getElementById('cp').getBoundingClientRect().top,h:innerHeight,dpr:devicePixelRatio,word:m[0].slice(0,4)});})()");
        SystemClock.sleep(400);
        JSONObject o = new JSONObject(new JSONObject("{\"v\":" + j + "}").getString("v"));
        float dpr = (float) o.getDouble("dpr");
        int[] at = new int[2];
        ins.runOnMainSync(() -> a.getLocationOnScreen(at));
        float wx = at[0] + (float) o.getDouble("x") * dpr, wy = at[1] + (float) o.getDouble("y") * dpr;
        // Onto the composer (down, handle) or the header (up): past the thread's edge, where the finger really ends up.
        float ty = at[1] + (float) (up ? o.getDouble("hd") - 14 : o.getDouble("cp") + 30) * dpr;
        int before = Integer.parseInt(eval(a, "Math.round(scrollY)"));
        long down = SystemClock.uptimeMillis();
        float sx = wx, sy = wy;
        if (how.equals("handle")) { // a long-press, lift; then the end handle (under the selection's end) is dragged
            send(ins, down, MotionEvent.ACTION_DOWN, wx, wy);
            for (int t = 0; t < 10; t++) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, wx, wy); }
            send(ins, down, MotionEvent.ACTION_UP, wx, wy);
            SystemClock.sleep(900);
            String e = eval(a, "(()=>{const s=getSelection();if(!s.rangeCount||s.isCollapsed)return '';const q=[...s.getRangeAt(0).getClientRects()].pop();return JSON.stringify({x:q.right,y:q.bottom});})()");
            JSONObject h;
            try { h = new JSONObject(new JSONObject("{\"v\":" + e + "}").getString("v")); } catch (Exception x) { return result(a, before, start, o, "(no selection after the long-press)"); }
            sx = at[0] + ((float) h.getDouble("x") + 4) * dpr; sy = at[1] + ((float) h.getDouble("y") + 14) * dpr;
            before = Integer.parseInt(eval(a, "Math.round(scrollY)"));
            down = SystemClock.uptimeMillis();
            send(ins, down, MotionEvent.ACTION_DOWN, sx, sy);
            SystemClock.sleep(120);
        } else {
            send(ins, down, MotionEvent.ACTION_DOWN, wx, wy);
            for (int t = 0; t < 10; t++) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, wx, wy); } // a still finger, 1 s
        }
        for (int s = 1; s <= 30; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, sx + 10 * dpr * s / 30f, sy + (ty - sy) * s / 30f); }
        for (int t = 0; t < 25; t++) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, sx + 10 * dpr + (t % 2), ty); } // held there, 2.5 s
        send(ins, down, MotionEvent.ACTION_UP, sx + 10 * dpr, ty);
        SelectionWebView.lastEdge += " UP";
        SystemClock.sleep(900);
        JSONObject r = result(a, before, start, o, "");
        SystemClock.sleep(1200); // the finger is off the screen: nothing scrolls any more
        return r.put("still", Integer.parseInt(eval(a, "Math.round(scrollY)")) == r.getInt("after"));
    }

    private static JSONObject result(WebView a, int before, int start, JSONObject o, String note) throws Exception {
        String got = eval(a, "JSON.stringify([String(getSelection()),Math.round(scrollY),__log.join(', ').slice(-500)])");
        JSONArray r = new JSONArray(new JSONObject("{\"v\":" + got + "}").getString("v"));
        return new JSONObject().put("before", before).put("after", r.optInt(1)).put("text", r.optString(0, "")).put("start", start)
                .put("word", o.optString("word")).put("log", note + r.optString(2, ""));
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

    private static MainActivity waitMain(long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            MainActivity[] hit = new MainActivity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<android.app.Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (android.app.Activity x : r) if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
            });
            if (hit[0] != null && hit[0].webForQa() != null) return hit[0];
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
