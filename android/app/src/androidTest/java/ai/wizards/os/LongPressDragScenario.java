package ai.wizards.os;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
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
 * backwards, also when the finger first wobbles the other way. Real Android WebView (the app's SelectionWebView) with
 * the shell's own web/core/sel-menu.js, real touch input injected into the window: a hold, then a drag without lifting.
 * The same gestures run once on the page without sel-menu.js too, and both results are logged (tag LongPressDrag), so
 * Chrome's own behaviour on this WebView is on record next to the shell's. Run by {@link DeviceBridgeE2eTest}.
 */
final class LongPressDragScenario {
    private LongPressDragScenario() { }
    private static final String TAG = "LongPressDrag";
    private static final String TEXT = "So it is a test of selection behaviour today and the pressed word stays in what gets selected";

    static void run() throws Exception {
        Instrumentation ins = InstrumentationRegistry.getInstrumentation();
        Context c = ins.getTargetContext();
        Intent i = new Intent(c, SelectionDragTarget.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        SelectionDragTarget.last = null;
        c.startActivity(i);
        long end = SystemClock.uptimeMillis() + 20_000;
        while (SelectionDragTarget.last == null && SystemClock.uptimeMillis() < end) SystemClock.sleep(200);
        SelectionDragTarget a = SelectionDragTarget.last;
        assertNotNull("the selection window never came up", a);
        String shell = read(ins.getContext().getAssets().open("sel-menu.js"));
        List<String> report = new ArrayList<>(), failed = new ArrayList<>();
        try {
            for (boolean withShell : new boolean[] { false, true }) {
                load(a, withShell ? shell : "");
                for (String word : new String[] { "test", "it", "behaviour" }) {
                    for (String move : new String[] { "forward", "backward", "wobble-forward", "wobble-backward" }) {
                        String got = gesture(ins, a, word, move);
                        boolean keeps = got.contains(word) && got.trim().length() > word.length();
                        String line = (withShell ? "shell" : "chrome-only") + " " + word + " " + move + ": \"" + got + "\"" + (keeps ? "" : "  <- pressed word dropped");
                        Log.i(TAG, line);
                        report.add(line);
                        if (withShell && !keeps) failed.add(line);
                    }
                }
            }
        } finally {
            ins.runOnMainSync(a::finish);
        }
        assertTrue("a long-press drag dropped the pressed word:\n" + String.join("\n", failed) + "\nall:\n" + String.join("\n", report), failed.isEmpty());
    }

    private static void load(SelectionDragTarget a, String js) throws Exception {
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;padding:120px 24px;font:22px/1.5 sans-serif}p{user-select:text;-webkit-user-select:text}.selmenu{display:none}</style>"
                + (js.isEmpty() ? "" : "<script>" + js + "</script>")
                + "</head><body><p id='t'>" + TEXT + "</p></body></html>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().loadDataWithBaseURL("https://wizard.invalid/", html, "text/html", "utf-8", null));
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end && !"\"ok\"".equals(eval(a, "document.readyState==='complete'&&document.getElementById('t')?'ok':''"))) SystemClock.sleep(200);
        SystemClock.sleep(500);
    }

    /** Long-press the word, hold, drag three words on (or back) without lifting, lift; returns the selected text. */
    private static String gesture(Instrumentation ins, SelectionDragTarget a, String word, String move) throws Exception {
        eval(a, "getSelection().removeAllRanges()");
        SystemClock.sleep(400);
        String j = eval(a, "(()=>{const n=document.getElementById('t').firstChild,ws=[...n.data.matchAll(/[A-Za-z]+/g)];"
                + "const box=k=>{const m=ws[k],r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);const q=r.getBoundingClientRect();return [q.left+q.width/2,q.top+q.height/2,q.width];};"
                + "const k=ws.findIndex(m=>m[0]==='" + word + "');return JSON.stringify({w:box(k),f:box(Math.min(ws.length-1,k+3)),b:box(Math.max(0,k-3)),dpr:devicePixelRatio});})()");
        JSONObject o = new JSONObject(new JSONObject("{\"v\":" + j + "}").getString("v"));
        float dpr = (float) o.getDouble("dpr");
        int[] at = new int[2];
        ins.runOnMainSync(() -> a.webForQa().getLocationOnScreen(at));
        float wx = at[0] + (float) o.getJSONArray("w").getDouble(0) * dpr, wy = at[1] + (float) o.getJSONArray("w").getDouble(1) * dpr;
        boolean fwd = move.endsWith("forward");
        String to = fwd ? "f" : "b";
        float tx = at[0] + (float) o.getJSONArray(to).getDouble(0) * dpr, ty = at[1] + (float) o.getJSONArray(to).getDouble(1) * dpr;
        long down = SystemClock.uptimeMillis();
        send(ins, down, MotionEvent.ACTION_DOWN, wx, wy);
        for (int t = 0; t < 10; t++) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, wx, wy); } // a still finger, 1 s
        float x = wx, y = wy;
        if (move.startsWith("wobble")) { // the finger rolls a little the other way before the drag
            float dx = (fwd ? -1 : 1) * 12 * dpr;
            for (int s = 1; s <= 4; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, wx + dx * s / 4f, wy - 3 * dpr * s / 4f); }
            x = wx + dx; y = wy - 3 * dpr;
        }
        for (int s = 1; s <= 24; s++) { SystemClock.sleep(16); send(ins, down, MotionEvent.ACTION_MOVE, x + (tx - x) * s / 24f, y + (ty - y) * s / 24f); }
        SystemClock.sleep(150);
        send(ins, down, MotionEvent.ACTION_UP, tx, ty);
        SystemClock.sleep(700);
        String got = eval(a, "String(getSelection())");
        return new JSONObject("{\"v\":" + got + "}").optString("v", "");
    }

    private static void send(Instrumentation ins, long down, int action, float x, float y) {
        MotionEvent e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
        e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try { ins.sendPointerSync(e); } finally { e.recycle(); }
    }

    private static String eval(SelectionDragTarget a, String js) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] out = { "null" };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.webForQa().evaluateJavascript(js, v -> { out[0] = v; done.countDown(); }));
        done.await(10, TimeUnit.SECONDS);
        return out[0];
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
