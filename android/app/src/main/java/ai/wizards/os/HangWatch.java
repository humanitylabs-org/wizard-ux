package ai.wizards.os;

import android.content.Context;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import java.io.File;

/**
 * Notices a blocked UI thread while WizardOS is in front (wizard-ux#1762: "WizardOS isn't responding" with no stack in
 * the diagnostics). A background thread asks the main thread to answer every 2 s (wizard-ux issue 2333: once a second
 * was one more 1 Hz wake-up while the app is open; 2 s still catches a 4 s stall); when it hasn't answered for
 * {@link #STALL_MS} (before Android's 5 s ANR) the main thread's stack is saved to {@link HangLog}, once per stall, and
 * the stall's real length is written when it ends. Uptime clock, so a sleeping phone never counts as a hang.
 * Also records a WebView page process that stopped responding (kind "webview"), so page JS and native can be told apart.
 */
public final class HangWatch {
    static final String TAG = "WizardHang";
    static final long STALL_MS = 4000, TICK_MS = 2000;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static HangLog log;
    private static HandlerThread thread;
    private static Handler bg;
    private static Context app;
    private static volatile long beatAt;
    private static volatile boolean waiting;
    private static HangLog.Hang open, webview;
    private static int users;

    private HangWatch() {}

    public static synchronized HangLog log(Context c) {
        if (log == null) log = new HangLog(new File(new File(c.getApplicationContext().getFilesDir(), "diagnostics"), "hangs.json"));
        return log;
    }

    private static final Runnable beat = () -> {
        long now = SystemClock.uptimeMillis();
        HangLog.Hang h;
        synchronized (HangWatch.class) { h = open; open = null; waiting = false; beatAt = now; }
        if (h == null) return;
        final long ms = now - h.at0;
        Log.w(TAG, "UI thread answered again after " + ms + " ms");
        Handler b = bg; // the file write and the report never run on the UI thread
        Runnable done = () -> { log.lasted(h, ms); ScrollCaptureDiagnostics.hang(app); };
        if (b == null || !b.post(done)) new Thread(done, "WizardHangReport").start();
    };

    private static final Runnable check = new Runnable() {
        @Override public void run() {
            long now = SystemClock.uptimeMillis();
            synchronized (HangWatch.class) {
                if (bg == null) return;
                if (!waiting) { waiting = true; beatAt = now; MAIN.post(beat); }
                else if (open == null && now - beatAt >= STALL_MS) {
                    HangLog.Hang h = new HangLog.Hang();
                    h.at = System.currentTimeMillis() - (now - beatAt); h.at0 = beatAt; h.ms = now - beatAt; h.kind = "main";
                    h.frames.addAll(HangLog.frames(Looper.getMainLooper().getThread().getStackTrace()));
                    open = h;
                    log.add(h);
                    Log.w(TAG, "UI thread blocked " + h.ms + " ms at " + (h.frames.isEmpty() ? "?" : h.frames.get(0)));
                }
                bg.postDelayed(this, TICK_MS);
            }
        }
    };

    /** An Activity came to the front. Counted, so a second Activity (app session) can't stop the first one's watch. */
    public static synchronized void start(Context c) {
        app = c.getApplicationContext();
        log(app);
        users++;
        if (bg != null) return;
        thread = new HandlerThread("WizardHangWatch");
        thread.start();
        bg = new Handler(thread.getLooper());
        waiting = false; open = null;
        bg.post(check);
    }

    public static synchronized void stop() {
        if (users > 0) users--;
        if (users > 0) return;
        webview = null; // its WebView may be gone with no "responsive" callback: the next stall starts a new record
        if (bg == null) return;
        bg.removeCallbacksAndMessages(null);
        MAIN.removeCallbacks(beat);
        thread.quitSafely();
        bg = null; thread = null; waiting = false; open = null;
    }

    /** WebView told us its page process stopped answering input (WebViewRenderProcessClient). */
    public static void webviewUnresponsive(Context c) {
        HangLog l = log(c);
        synchronized (HangWatch.class) {
            if (webview != null) return;
            HangLog.Hang h = new HangLog.Hang();
            h.at = System.currentTimeMillis(); h.at0 = SystemClock.uptimeMillis(); h.kind = "webview";
            webview = h;
            l.add(h);
        }
        Log.w(TAG, "WebView page process stopped responding");
    }

    /** Wizard-ux issue 2347 (reopened): the page ran but ignored taps, and the app rebuilt it. `what`: element names under
     *  the taps, at the centre and in focus (TapWatch, never content). Saved like a hang and sent with the next report. */
    public static void deafPage(Context c, java.util.List<String> what, long ms) {
        HangLog l = log(c);
        HangLog.Hang h = new HangLog.Hang();
        h.at = System.currentTimeMillis(); h.at0 = SystemClock.uptimeMillis(); h.kind = "touch"; h.ms = ms;
        for (String s : what) if (h.frames.size() < HangLog.FRAMES) h.frames.add(HangLog.frame(s));
        l.add(h);
        Log.w(TAG, "page ignored taps: " + what);
        ScrollCaptureDiagnostics.hang(c);
    }

    /** Wizard-messenger issue 598: the app rebuilt its page (`kind` "renderer", "silent" or "load", see HangLog.KINDS). Saved
     *  like a hang with its short reasons (never content) and sent at once, so a restart is explained on the box. */
    public static void pageRebuilt(Context c, String kind, long ms, java.util.List<String> why) {
        HangLog l = log(c);
        HangLog.Hang h = new HangLog.Hang();
        h.at = System.currentTimeMillis(); h.at0 = SystemClock.uptimeMillis(); h.kind = kind; h.ms = Math.max(ms, 0);
        for (String s : why) if (h.frames.size() < HangLog.FRAMES) h.frames.add(HangLog.frame(s));
        l.add(h);
        Log.w(TAG, "page rebuilt (" + kind + "): " + why);
        ScrollCaptureDiagnostics.hang(c);
    }

    /** Why the page process went (RenderProcessGoneDetail) and how much memory the phone had then: short words only. */
    public static java.util.List<String> rendererGone(Context c, boolean crashed, int priority, boolean appWindow) {
        java.util.List<String> why = new java.util.ArrayList<>();
        why.add(crashed ? "renderer crashed" : "renderer ended by Android");
        why.add("priority " + (priority == 2 ? "important" : priority == 1 ? "bound" : "waived"));
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo m = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(m);
            why.add("memory " + (m.availMem >> 20) + " of " + (m.totalMem >> 20) + " MB free" + (m.lowMemory ? " (low)" : ""));
        } catch (RuntimeException ignored) { /* no memory line */ }
        why.add(appWindow ? "app window" : "main window");
        return why;
    }

    public static void webviewResponsive(Context c) {
        HangLog.Hang h;
        synchronized (HangWatch.class) { h = webview; webview = null; }
        if (h == null) return;
        long ms = SystemClock.uptimeMillis() - h.at0;
        log(c).lasted(h, ms);
        Log.w(TAG, "WebView page process answered again after " + ms + " ms");
        ScrollCaptureDiagnostics.hang(c);
    }
}
