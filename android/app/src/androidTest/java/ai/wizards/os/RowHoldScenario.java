package ai.wizards.os;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 3181 (kick-back, 21 Dec 2026: James held a chat in the Android app and got "no preview"): a real
 * finger hold on a Chats row opens its menu (where the peek card lives) on the first try. Android's own long-press can
 * fire contextmenu and/or pointercancel before the shell's 480 ms hold timer; the shell's real gesture code
 * (web/core/chats-swipe.js, from the androidTest assets) must treat that as the same hold, never drop it. Real Android
 * WebView (the app's SelectionWebView in the main window), real touch input injected into the window: a still hold
 * with the system long-press at 400 ms and at 500 ms, then a quick tap that must not open it. The DOM event order this WebView produced is logged (tag RowHold).
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class RowHoldScenario {
    private RowHoldScenario() { }
    private static final String TAG = "RowHold";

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
            main.setContentView(w);
            made[0] = w;
        });
        final WebView a = made[0];
        String swipe = read(ins.getContext().getAssets().open("chats-swipe.js"));
        String was = shell(ins, "settings get secure long_press_timeout").trim();
        try {
            load(a, swipe);
            // A still finger held 1.2 s (moves at the same point every 100 ms, as a real finger reports), then lifted:
            // with Android's long-press at 400 ms (many phones, e.g. Samsung's default: it comes before the shell's
            // 480 ms timer) and at 500 ms (this emulator's default: after it).
            for (String lp : new String[] { "400", "500" }) {
                shell(ins, "settings put secure long_press_timeout " + lp);
                SystemClock.sleep(600);
                String hold = gesture(ins, a, 1_200);
                Log.i(TAG, "hold (long-press " + lp + " ms): " + hold);
                JSONArray h = new JSONArray(hold);
                assertEquals("a real hold (Android long-press " + lp + " ms) opens the row's menu exactly once; events: " + h.optString(1), 1, h.getInt(0));
            }
            // A quick tap never opens it.
            String tap = gesture(ins, a, 80);
            Log.i(TAG, "tap: " + tap);
            JSONArray t = new JSONArray(tap);
            assertEquals("a tap opens no menu; events: " + t.optString(1), 0, t.getInt(0));
        } finally {
            if (was.isEmpty() || "null".equals(was)) shell(ins, "settings delete secure long_press_timeout");
            else shell(ins, "settings put secure long_press_timeout " + was);
            ins.runOnMainSync(() -> { a.destroy(); main.finish(); });
        }
    }

    private static void load(WebView a, String swipe) throws Exception {
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;padding:160px 0;font:18px sans-serif}.ch-row{display:block;width:100%;height:80px;border:0;background:#eee;text-align:left;padding:0 20px}</style>"
                + "<script>window.WizCore={chatsParts:{outbox:()=>({})}};window.WizComposerInput={bind(){}};window.__log=[];window.__menus=0;const t0=()=>Math.round(performance.now()%100000);"
                + "for(const e of ['pointerdown','pointerup','pointercancel','contextmenu','click','touchstart','touchend','touchcancel'])document.addEventListener(e,()=>__log.push(t0()+' '+e),true);</script>"
                + "<script>" + swipe + "</script>"
                + "</head><body><div data-chats='w1'><div class='ch-list'><div class='ch-scroll'><div class='ch-row-wrap'>"
                + "<button type='button' class='ch-row' id='row' data-chopen='s1'>Plan the trip</button></div></div></div></div>"
                + "<script>(function(){const chatVars={swipeOpen:null,lp:null,lpHeld:null,lpUntil:0};"
                + "const noop=function(){};const out=WizCore.chatsParts.swipe(new Proxy({chatVars,CH:{w1:{}},ROW_MENU:'.ch-list [data-chopen]',esc:String,"
                + "LIVE:{session:()=>({title:'Plan the trip'}),warm(){}},threadActions:()=>[],ACT:{},threadAct(){},openRowSheet(){},"
                + "rowMenu:()=>{__menus++;__log.push(t0()+' MENU');},repaintList(){},rowOf:()=>({}),vib(){},readGuard:()=>({touches:new Set()}),"
                + "TOUCH:new Map(),SEL:{},scheduleHeld(){},flushHeld(){},queueListPlace(){}},{get:(t,k)=>k in t?t[k]:noop,has:()=>true}));" // the rest of Chats: no-ops
                + "out.bindLate({idOf:t=>t.closest('[data-chats]')?.dataset.chats||'',elOf:()=>document.querySelector('[data-chats]')});"
                + "out.bindGestures(document.querySelector('[data-chats]'));window.__ready='ok';})();</script></body></html>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> a.loadDataWithBaseURL("https://wizard.invalid/", html, "text/html", "utf-8", null));
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end && !"\"ok\"".equals(eval(a, "window.__ready||''"))) SystemClock.sleep(200);
        assertEquals("the page with the shell's gesture code loaded", "\"ok\"", eval(a, "window.__ready||''"));
        SystemClock.sleep(500);
    }

    /** Touch the row, keep the finger still for ms, lift; returns [menus opened, the event log]. */
    private static String gesture(Instrumentation ins, WebView a, long ms) throws Exception {
        eval(a, "__menus=0;__log=[]");
        SystemClock.sleep(900); // past the last gesture's lift guard
        String j = eval(a, "(()=>{const r=document.getElementById('row').getBoundingClientRect();return JSON.stringify({x:r.left+60,y:r.top+r.height/2,dpr:devicePixelRatio});})()");
        JSONObject o = new JSONObject(new JSONObject("{\"v\":" + j + "}").getString("v"));
        float dpr = (float) o.getDouble("dpr");
        int[] at = new int[2];
        ins.runOnMainSync(() -> a.getLocationOnScreen(at));
        float x = at[0] + (float) o.getDouble("x") * dpr, y = at[1] + (float) o.getDouble("y") * dpr;
        long down = SystemClock.uptimeMillis();
        send(ins, down, MotionEvent.ACTION_DOWN, x, y);
        for (long t = 100; t < ms; t += 100) { SystemClock.sleep(100); send(ins, down, MotionEvent.ACTION_MOVE, x, y); }
        SystemClock.sleep(ms % 100 == 0 ? 0 : ms % 100);
        send(ins, down, MotionEvent.ACTION_UP, x, y);
        SystemClock.sleep(900);
        String got = eval(a, "JSON.stringify([__menus,__log.join(', ').slice(-700)])");
        return new JSONObject("{\"v\":" + got + "}").getString("v");
    }

    private static String shell(Instrumentation ins, String cmd) throws Exception {
        try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(ins.getUiAutomation().executeShellCommand(cmd))) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            for (int n; (n = in.read(buf)) > 0;) b.write(buf, 0, n);
            return b.toString(StandardCharsets.UTF_8.name());
        }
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

    /** The resumed main window; taps Wait on CI's "isn't responding" dialogs (as LongPressDragScenario). */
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
