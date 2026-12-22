package ai.wizards.os.everywhere;

import ai.wizards.os.audio.CaptureJournal;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Point;
import ai.wizards.os.audio.NoteRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.List;

import ai.wizards.os.MainActivity;

/**
 * Wizard Everywhere: the floating Wizard orb (formerly Archimedes Anywhere) inside WizardOS.
 *
 *  - The same orb as the app (web/orb.js, drawn in assets/assist/everywhere.html), not a portrait.
 *  - Switched on in WizardOS → Settings. Floats over other apps and the home screen, bottom right by default;
 *    drag to move, it snaps to the nearer edge and remembers where you left it — one place with the keyboard
 *    closed and another with it open.
 *  - Hidden whenever WizardOS itself is in front (the app has its own orb); back as soon as you leave.
 *  - Tap to talk. While it listens, Cancel · Pause · Screen fan out around it, like the app's orb. Tap the orb
 *    again to send. Going quiet never sends: only the side button sends by itself (James, 0.6.1). The recording goes into {@link EverywhereOutbox} before any network
 *    call, so a dropped connection never loses it.
 *  - With a keyboard open it becomes voice typing: tap, talk, and the words are typed where the cursor is
 *    (needs Accessibility → WizardOS, see {@link WizardKeyboardService}). Nothing goes to Wizard.
 *  - "Not sent" raises a notification with Retry; replies raise a notification that opens the thread.
 *  - Carry: while the app's own orb is recording and you leave WizardOS, this orb shows that recording (timer,
 *    Pause, Cancel; tap to send) so it is obvious the mic is still on. The app keeps the recording; the orb is
 *    its remote control. Works even when Wizard Everywhere is switched off (overlay permission permitting).
 */
public class EverywhereService extends Service implements EverywhereOutbox.Listener {
    static final String TAG = EverywhereOutbox.TAG;
    public static final String PREFS = "everywhere";
    static final String KEY_ENABLED = "enabled";
    static final String ACTION_START = "ai.wizards.os.everywhere.START";
    static final String ACTION_STOP = "ai.wizards.os.everywhere.STOP";
    static final String ACTION_FRONT = "ai.wizards.os.everywhere.FRONT";
    static final String ACTION_RETRY = "ai.wizards.os.everywhere.RETRY";
    static final String ACTION_KEYBOARD = "ai.wizards.os.everywhere.KEYBOARD";
    static final String ACTION_APP_VOICE = "ai.wizards.os.everywhere.APP_VOICE";
    /** "Show orb" on the notification while the orb is hidden (0.9.3). */
    static final String ACTION_SHOW = "ai.wizards.os.everywhere.SHOW";
    /** Hidden from the long-press menu (an app refuses to work with something drawn over it). Opening WizardOS clears it. */
    static final String KEY_HIDDEN = "hidden";
    /** The app orb's look (skin + colour filter), so the floating orb wears the same one (wizard-os#649). */
    static final String KEY_LOOK = "look";
    static final String EXTRA_FRONT = "front", EXTRA_KB = "kb", EXTRA_IME_TOP = "imeTop", EXTRA_SURFACE = "surface", EXTRA_FRESH = "fresh";
    static final String CH_RUNNING = "everywhere";
    static final String CH_UNSENT = "unsent";
    static final String CH_REPLIES = "replies";
    static final int N_RUNNING = 7101, N_UNSENT = 7102, N_APP_UNSENT = 7103, N_REPLY_BASE = 7200;
    /** The orb (Archimedes Anywhere's bubble is 84 dp) and its three buttons; each is its own small window, so every
     *  touch outside the orb and the buttons reaches the app underneath. */
    /** ORB_DP 76: the drawn orb is ~48 dp across, the size of Archimedes Anywhere's bubble face (James: 88 too big, 64 too small). */
    static final int ORB_DP = 76, CTL_DP = 40, FAN_DP = 84, MARGIN_DP = 4;
    static final int MAX_SHOTS = 4;
    /** Hold this long (still) for the orb's menu. A little longer than Android's 400 ms so a slow tap still talks. */
    static final int LONG_PRESS_MS = 450;

    private static volatile EverywhereService liveService;
    public static boolean serviceAlive() { return liveService != null; }
    /** Takes between Send and durable outbox custody (stop, fsync, outbox save). Static: survives a service teardown. */
    private static final java.util.concurrent.atomic.AtomicInteger saving = new java.util.concurrent.atomic.AtomicInteger();
    /** Includes paused takes/startup and a sent take until the outbox holds it; an idle foreground orb service is not recording. */
    public static boolean captureActive() {
        EverywhereService s = liveService;
        return ai.wizards.os.update.UpdatePolicy.captureHeld(s != null && s.listening, saving.get());
    }
    private static boolean appInFront;
    /** The side-button surface is showing: it has its own orb, so the floating one steps aside. */
    private static boolean surfaceInFront;
    private static boolean keyboardOpen;
    private static int imeTop = -1;
    /** The app's orb recording state: null (not recording), "listen" or "paused". */
    private static volatile String appVoice;
    private static volatile long appVoiceElapsed;
    /** How the orb reaches the app's recorder (set by MainActivity). */
    public interface AppVoiceRemote { void command(String cmd); }
    private static AppVoiceRemote appRemote;
    public static void setAppVoiceRemote(AppVoiceRemote r) { appRemote = r; }

    private final Handler main = new Handler(Looper.getMainLooper());
    private WindowManager wm;
    private WebView web;
    /** The orb's window (wizard-ux issue 2317): a native still of the orb with the page's WebView over it, so a WebView
     *  that draws nothing (stuck alpha, lost renderer or GPU state, a page that never loaded) never leaves an
     *  invisible window that still catches taps. Issue 2351: the still is the live orb's own resting frame
     *  (orb-still-wide.png, rendered from everywhere.html by tools/render-orb-still.cjs) with the white mic on it in
     *  the skins that show one, so it looks like the live orb; when the page draws, it covers it exactly. */
    private android.widget.FrameLayout orbView;
    private android.widget.ImageView disc, discMic;
    private Touch touch; // made in onCreate: it reads the touch slop from this (then attached) context
    /** Did the page draw a frame since the last attach / wake (WebView visual-state callback)? */
    private volatile boolean frameDrawn;
    private int drawCheck, rebuildsInARow;
    /** When the current page was built, and whether the guard already nudged it to draw (issue 2351). */
    private long pageBuiltAt;
    private boolean nudged;
    static final int DRAW_CHECK_MS = 3000, MAX_REBUILDS = 2, SHOT_TIMEOUT_MS = 2000;
    /** After MAX_REBUILDS in a row the live orb is tried again this much later (and on every wake), never given up. */
    static final int PAGE_RETRY_MS = 30_000;
    private boolean pageReady;
    private WindowManager.LayoutParams lp;
    private boolean attached, expanded;
    /** Battery (0.8.5): the display is off. With attached, decides whether the orb page may draw at all. */
    private boolean screenOff;
    private final BroadcastReceiver screenWatch = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            screenOff = Intent.ACTION_SCREEN_OFF.equals(i.getAction());
            syncOrbSleep();
        }
    };
    private Boolean orbAsleep;
    private EverywhereOutbox outbox;
    private NoteRecorder.Take recorder;
    private boolean stagedAudio;
    private volatile boolean listening;
    private boolean paused, dictating;
    private long startedAt;
    private int size, ctl, fan, margin;
    private float density;
    /** Centre of the orb on screen; the window is placed around it. */
    private int cx = -1, cy = -1;
    private int learnedOffY = -1;
    private final List<byte[]> shots = new ArrayList<>();
    private String lastState = "";
    /** Long-press → Select text / Translate screen (0.9.3). While it is open the orb steps aside. */
    private ScreenMode screen;
    private boolean screenOpen;

    /* ------------------------------------------------------------------ static API (MainActivity / Settings) */

    public static boolean enabled(Context c) { return prefs(c).getBoolean(KEY_ENABLED, false); }

    public static boolean overlayAllowed(Context c) { return Settings.canDrawOverlays(c); }

    /** The orb was hidden from its long-press menu; it stays switched on and comes back from WizardOS or the notification. */
    public static boolean hidden(Context c) { return prefs(c).getBoolean(KEY_HIDDEN, false); }

    static void setHidden(Context c, boolean on) { prefs(c).edit().putBoolean(KEY_HIDDEN, on).apply(); }
    /** The orb knows what you're watching (wizard-ux issue 2301) is on for everyone: Android app 0.10.104 kept the main
     *  page's copy of the old switch wizard/orb-screen-context here; it is cleared and never read. */
    static final String KEY_SCREEN_CONTEXT = "screenContext";
    public static void forgetScreenContextSwitch(Context c) {
        SharedPreferences p = prefs(c);
        if (p.contains(KEY_SCREEN_CONTEXT)) p.edit().remove(KEY_SCREEN_CONTEXT).apply();
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, MODE_PRIVATE); }

    /** Turn the orb on/off. Returns what is still missing ("overlay"), or "" when it is running. */
    public static String setEnabled(Context c, boolean on) {
        prefs(c).edit().putBoolean(KEY_ENABLED, on).apply();
        if (!on) { c.startService(new Intent(c, EverywhereService.class).setAction(ACTION_STOP)); return ""; }
        if (!overlayAllowed(c)) return "overlay";
        // Switching it on always builds a new window and page (issue 2317): a broken one is never reused.
        try { c.startForegroundService(new Intent(c, EverywhereService.class).setAction(ACTION_START).putExtra(EXTRA_FRESH, true)); }
        catch (Exception e) { Log.w(TAG, "could not start Everywhere: " + e.getMessage()); }
        return "";
    }

    public static void ensureRunning(Context c) {
        if (!enabled(c) || !overlayAllowed(c)) return;
        try { c.startForegroundService(new Intent(c, EverywhereService.class).setAction(ACTION_START)); }
        catch (Exception e) { Log.w(TAG, "could not start Everywhere: " + e.getMessage()); }
    }

    /** The side-button surface tells the orb when it opens / closes, so two orbs never show at once. */
    public static void setSurfaceInFront(Context c, boolean front) {
        surfaceInFront = front;
        if (!enabled(c) || !overlayAllowed(c)) return;
        try { c.startService(new Intent(c, EverywhereService.class).setAction(ACTION_FRONT).putExtra(EXTRA_SURFACE, front)); }
        catch (Exception ignored) { }
    }

    /** WizardOS tells the orb when it comes to the front / leaves, so the orb hides while the app is open. */
    public static void setAppInFront(Context c, boolean front) {
        appInFront = front;
        if (front && hidden(c)) {
            // James hid the orb for an app that refused to work under it; coming back to WizardOS brings it back.
            setHidden(c, false);
            Log.i(TAG, "orb unhidden: WizardOS opened");
            if (enabled(c)) Toast.makeText(c, "Floating orb is back · it shows when you leave WizardOS", Toast.LENGTH_SHORT).show();
        }
        if (!(enabled(c) || appRecording()) || !overlayAllowed(c)) return;
        try { c.startService(new Intent(c, EverywhereService.class).setAction(ACTION_FRONT).putExtra(EXTRA_FRONT, front)); }
        catch (Exception e) { // background start refused (rare): the foreground start path still works
            if (!front) ensureRunning(c);
        }
    }

    /** The keyboard service reports the on-screen keyboard coming and going. */
    static void keyboardChanged(Context c, boolean open, int top) {
        keyboardOpen = open;
        if (top >= 0) imeTop = top;
        if (!enabled(c) || !overlayAllowed(c)) return;
        try { c.startService(new Intent(c, EverywhereService.class).setAction(ACTION_KEYBOARD).putExtra(EXTRA_KB, open).putExtra(EXTRA_IME_TOP, top)); }
        catch (Exception e) { Log.w(TAG, "keyboard update refused: " + e.getMessage()); }
    }

    /**
     * The app's orb changed state (listen / paused / think / idle). While it records, this service runs as a
     * microphone foreground service (started now, while the app is in front, which Android requires) and the
     * floating orb mirrors the take whenever WizardOS is not in front.
     */
    public static void appVoiceState(Context c, String state, long elapsedMs) {
        boolean rec = "listen".equals(state) || "paused".equals(state);
        String was = appVoice;
        ai.wizards.os.audio.AudioRecordingGate.set("appVoice", rec);
        appVoice = rec ? state : null;
        appVoiceElapsed = Math.max(0, elapsedMs);
        if (!rec && was == null) return;
        if (!overlayAllowed(c)) return;
        Intent i = new Intent(c, EverywhereService.class).setAction(ACTION_APP_VOICE);
        try {
            if (rec && was == null && Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { Log.w(TAG, "app voice update refused: " + e.getMessage()); }
    }

    static boolean appRecording() { return appVoice != null; }

    /**
     * The app's page is gone (renderer died, or a new page load started): a take it was recording in the page went
     * with it, so its "listen"/"paused" must not outlive it (issue 2317: a stale appVoice made the Settings switch
     * reuse a broken, invisible orb window until a force stop). A native take (RecorderService) is still live and is
     * reported again by the new page, so it stays.
     */
    public static void appPageGone(Context c, String why) {
        if (appVoice == null || nativeTake()) return;
        Log.i(TAG, "app voice " + appVoice + " cleared: the app's page is gone (" + why + ")");
        appVoiceState(c, "idle", 0);
    }
    public static boolean appIsRecording() { return appRecording(); }

    /** WizardOS reports the skin its own orb wears; the floating orb takes the same look, now and after a restart. */
    public static void setLook(Context c, String skin, String filter) {
        String look = EverywherePolicy.look(skin, filter);
        if (look.equals(prefs(c).getString(KEY_LOOK, ""))) return;
        prefs(c).edit().putString(KEY_LOOK, look).apply();
        EverywhereService s = liveService;
        if (s != null) s.main.post(s::pushLook);
    }

    private void pushLook() { tintDisc(); js("E.look(" + prefs(this).getString(KEY_LOOK, EverywherePolicy.DEFAULT_LOOK) + ")"); }

    /** JSON for Settings. */
    public static String status(Context c) {
        boolean notif = canNotify(c);
        boolean mic = c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        return "{\"enabled\":" + enabled(c) + ",\"overlay\":" + overlayAllowed(c) + ",\"notifications\":" + notif + ",\"mic\":" + mic
                + ",\"hidden\":" + hidden(c) + ",\"hold\":true"
                + ",\"keyboard\":" + WizardKeyboardService.enabled(c) + ",\"keyboardLive\":" + (WizardKeyboardService.get() != null) + "}";
    }

    /** The web outbox reports its own "not sent" count, so a failure in the app is noticed after leaving it. */
    public static void appUnsent(Context c, int failed, String firstText) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        channels(c);
        if (failed <= 0) { nm.cancel(N_APP_UNSENT); return; }
        if (!canNotify(c)) return;
        String title = failed == 1 ? "1 message not sent" : failed + " messages not sent";
        Notification n = new Notification.Builder(c, CH_UNSENT)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle(title)
                .setContentText(EverywherePolicy.clip(firstText, 90))
                .setContentIntent(openApp(c, MainActivity.ACTION_UNSENT, 1))
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .build();
        nm.notify(N_APP_UNSENT, n);
    }

    static boolean canNotify(Context c) {
        return Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static PendingIntent openApp(Context c, String action, int req) { return openApp(c, action, req, null); }

    static PendingIntent openApp(Context c, String action, int req, String thread) {
        Intent i = new Intent(c, MainActivity.class).setAction(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (thread != null) i.putExtra(MainActivity.EXTRA_THREAD, thread);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_RUNNING) != null) return;
        NotificationChannel run = new NotificationChannel(CH_RUNNING, "Wizard Everywhere", NotificationManager.IMPORTANCE_MIN);
        run.setDescription("Keeps the floating Wizard orb available over other apps");
        run.setShowBadge(false);
        NotificationChannel uns = new NotificationChannel(CH_UNSENT, "Not sent", NotificationManager.IMPORTANCE_HIGH);
        uns.setDescription("Messages that could not reach Wizard, with Retry");
        NotificationChannel rep = new NotificationChannel(CH_REPLIES, "Replies", NotificationManager.IMPORTANCE_DEFAULT);
        rep.setDescription("Wizard answered something you said to the orb or the side button");
        nm.createNotificationChannel(run);
        nm.createNotificationChannel(uns);
        nm.createNotificationChannel(rep);
    }

    /** "Not sent": raised by the outbox itself, so it works for the side button too, with or without the orb. */
    static void notifyFailed(Context c, EverywhereOutbox ob, EverywhereOutbox.Item it) {
        channels(c);
        if (!canNotify(c)) return;
        int n = 0;
        for (EverywhereOutbox.Item x : ob.unsent()) if ("failed".equals(x.state)) n++;
        PendingIntent retry = PendingIntent.getBroadcast(c, 5,
                new Intent(c, RetryReceiver.class).setAction(ACTION_RETRY), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification note = new Notification.Builder(c, CH_UNSENT)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle(n > 1 ? n + " messages not sent" : "Not sent · " + it.error)
                .setContentText(EverywherePolicy.clip(it.text.isEmpty() ? "Voice note (kept on this phone)" : it.text, 90))
                .setContentIntent(openApp(c, MainActivity.ACTION_UNSENT, 6))
                .addAction(new Notification.Action.Builder(null, "Retry", retry).build())
                .addAction(new Notification.Action.Builder(null, "See all", openApp(c, MainActivity.ACTION_UNSENT, 7)).build())
                .setAutoCancel(true)
                .build();
        c.getSystemService(NotificationManager.class).notify(N_UNSENT, note);
    }

    static void clearFailed(Context c, EverywhereOutbox ob) {
        for (EverywhereOutbox.Item it : ob.unsent()) if ("failed".equals(it.state)) return;
        c.getSystemService(NotificationManager.class).cancel(N_UNSENT);
    }

    /** The answer is ready: a notification that opens the thread (not while WizardOS is in front). */
    static void notifyReply(Context c, EverywhereOutbox.Item it, String text) {
        channels(c);
        if (!canNotify(c) || appInFront || it.dictation()) return;
        Notification note = new Notification.Builder(c, CH_REPLIES)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(ai.wizards.os.device.WizardIdentity.everywhereTitle(ai.wizards.os.device.WizardIdentity.name(c), EverywherePolicy.clip(it.text, 50)))
                .setContentText(EverywherePolicy.clip(text, 140))
                .setStyle(new Notification.BigTextStyle().bigText(EverywherePolicy.clip(text, 600)))
                .setContentIntent(openApp(c, MainActivity.ACTION_THREAD, 100 + (it.id.hashCode() & 0xffff), it.sessionId))
                .setAutoCancel(true)
                .addExtras(ai.wizards.os.notify.ReplyWatcher.threadExtras(it.sessionId))
                .build();
        c.getSystemService(NotificationManager.class).notify(N_REPLY_BASE + (it.id.hashCode() & 0xff), note);
    }

    /* ------------------------------------------------------------------ lifecycle */

    @Override
    public void onCreate() {
        super.onCreate();
        liveService = this;
        forgetScreenContextSwitch(this); // issue 2301: the orb's screen context is on for everyone
        ai.wizards.os.badge.UnreadBadges.hold(this, this, true); // foreground service: unread icon badge may poll while backgrounded
        ai.wizards.os.mizel.MeetingEventSync.kick(this); // meeting markers still unsent from an earlier run
        wm = getSystemService(WindowManager.class);
        touch = new Touch();
        density = getResources().getDisplayMetrics().density;
        size = Math.round(ORB_DP * density);
        ctl = Math.round(CTL_DP * density);
        fan = Math.round(FAN_DP * density);
        margin = Math.round(MARGIN_DP * density);
        channels(this);
        outbox = EverywhereOutbox.get(this);
        outbox.addListener(this);
        IntentFilter sf = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        sf.addAction(Intent.ACTION_SCREEN_ON);
        registerReceiver(screenWatch, sf);
    }

    /**
     * Battery (0.8.5): the orb's WebGL page draws only while its window is on screen and the display is on.
     * Off screen it gets Orb.sleep(true) and the WebView is paused, so it costs nothing behind WizardOS,
     * under the side-button surface or with the screen off. Android used to bill ~38% of a day's battery to it.
     */
    static boolean orbShouldSleep(boolean attached, boolean screenOff) { return !attached || screenOff; }

    private void syncOrbSleep() {
        if (web == null && !orbShouldSleep(attached, screenOff)) ensurePage("wake");
        if (web == null) return;
        boolean sleep = orbShouldSleep(attached, screenOff);
        if (orbAsleep != null && orbAsleep == sleep && pageReady) return;
        orbAsleep = pageReady ? sleep : null;
        if (sleep) web.onPause(); else web.onResume();
        js("Orb.sleep(" + sleep + ")");
        if (!sleep) watchDraw("wake");
        Log.i(TAG, "orb " + (sleep ? "asleep" : "awake") + " (attached=" + attached + ", screenOff=" + screenOff + ")");
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent == null ? ACTION_START : String.valueOf(intent.getAction());
        if (!startForegroundSafe(micInUse())) { stopSelf(); return START_NOT_STICKY; }
        boolean carrying = appRecording() && overlayAllowed(this);
        if (ACTION_STOP.equals(a) || (!listening && intent != null && intent.getBooleanExtra(EXTRA_FRESH, false))) {
            // The Settings switch always takes the window and its page down (issue 2317); a fresh one is built when
            // the orb shows again, even while an app take keeps this service running.
            dropWindow(ACTION_STOP.equals(a) ? "switched off" : "switched on");
        }
        if (ACTION_STOP.equals(a) && !carrying) { shutdown(); return START_NOT_STICKY; }
        if ((!enabled(this) || !overlayAllowed(this)) && !carrying) { shutdown(); return START_NOT_STICKY; }
        if (ACTION_APP_VOICE.equals(a)) onAppVoice();
        if (ACTION_FRONT.equals(a)) {
            if (intent.hasExtra(EXTRA_FRONT)) appInFront = intent.getBooleanExtra(EXTRA_FRONT, appInFront);
            if (intent.hasExtra(EXTRA_SURFACE)) surfaceInFront = intent.getBooleanExtra(EXTRA_SURFACE, surfaceInFront);
        }
        if (ACTION_RETRY.equals(a)) { outbox.retry("*"); getSystemService(NotificationManager.class).cancel(N_UNSENT); }
        if (ACTION_SHOW.equals(a) && hidden(this)) { setHidden(this, false); Log.i(TAG, "orb unhidden: notification"); startForegroundSafe(micInUse()); }
        if (ACTION_KEYBOARD.equals(a)) {
            keyboardOpen = intent.getBooleanExtra(EXTRA_KB, keyboardOpen);
            int t = intent.getIntExtra(EXTRA_IME_TOP, -1);
            if (t >= 0) imeTop = t;
            onKeyboard();
        }
        syncBubble();
        outbox.pump();
        return START_STICKY;
    }

    private boolean startForegroundSafe(boolean mic) {
        boolean hid = hidden(this) && !listening && !appRecording();
        Notification n = hid ? new Notification.Builder(this, CH_RUNNING)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Floating orb hidden")
                .setContentText("Tap to bring it back · opening WizardOS does too")
                .setContentIntent(PendingIntent.getService(this, 8, new Intent(this, EverywhereService.class).setAction(ACTION_SHOW),
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(true)
                .build()
                : new Notification.Builder(this, CH_RUNNING)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(appRecording() && !listening ? (nativeTake() ? "Floating orb shows your recording" : "paused".equals(appVoice) ? "WizardOS recording paused" : "WizardOS is recording")
                        : listening ? (dictating ? "Typing what you say…" : "Listening…") : "Wizard Everywhere is on")
                .setContentText(appRecording() && !listening ? "Tap the orb to send, or open WizardOS"
                        : listening ? "Tap the orb to finish"
                        : WizardKeyboardService.get() == null ? "Voice typing is off · tap to turn it on" : "Tap the orb to talk · hold it to select text, translate or hide")
                .setContentIntent(appRecording() && !listening ? openApp(this, null, 5) : openApp(this, MainActivity.ACTION_SETTINGS, 2))
                .setOngoing(true)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE | (mic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0);
                startForeground(N_RUNNING, n, type);
            } else if (Build.VERSION.SDK_INT >= 30) {
                startForeground(N_RUNNING, n, mic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE);
            } else {
                startForeground(N_RUNNING, n);
            }
            return true;
        } catch (Exception e) {
            Log.w(TAG, "foreground start refused: " + e.getMessage());
            return false;
        }
    }

    private void shutdown() {
        discard();
        detach();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        ai.wizards.os.badge.UnreadBadges.hold(this, this, false);
        outbox.removeListener(this);
        try { unregisterReceiver(screenWatch); } catch (Exception ignored) { }
        discard();
        if (screen != null) screen.close();
        detach();
        if (web != null) { web.destroy(); web = null; }
        orbView = null; disc = null; discMic = null;
        main.removeCallbacksAndMessages(null);
        liveService = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        cx = -1; // rotation / split screen: this shape of screen's own saved spot (storedSpot, issue 3199)
        if (attached) place();
    }

    /* ------------------------------------------------------------------ the orb window */

    /** The app's recording is being shown on this orb (WizardOS is in the background). */
    private boolean carrying() { return appRecording() && !listening && !appInFront && !surfaceInFront; }

    /**
     * 0.7.0: an in-app take is recorded by the app's own microphone service (recording/RecorderService), which
     * keeps it with the screen off, in the background and across an app kill. Then this service only mirrors it
     * (timer, Pause, Cancel, tap to send — all driven through the page, which drives that one recorder) and must
     * not claim the microphone itself. Browsers/older pages without the native recorder still record in the
     * WebView, and this service keeps them alive as before.
     */
    static boolean nativeTake() { return ai.wizards.os.recording.RecorderService.active() != null; }
    private boolean micInUse() { return listening || (appRecording() && !nativeTake()); }

    private void onAppVoice() {
        Log.i(TAG, "app voice " + (appVoice == null ? "stopped" : appVoice) + " elapsed=" + appVoiceElapsed + " appInFront=" + appInFront);
        if (!appRecording() && (!enabled(this) || !overlayAllowed(this))) { shutdown(); return; }
        startForegroundSafe(micInUse());
        if (!appRecording() && !listening) setExpanded(false);
        lastState = "";
    }

    private void syncBubble() {
        boolean show = !screenOpen && (EverywherePolicy.orbVisible(enabled(this), overlayAllowed(this), appInFront || surfaceInFront, hidden(this))
                || listening || carrying());
        if (carrying() && !expanded) { if (show && !attached) attach(); setExpanded(true); }
        if (!carrying() && !listening && expanded) setExpanded(false);
        if (show) attach(); else detach();
        Log.i(TAG, "bubble " + (show ? "shown" : "hidden") + " (appInFront=" + appInFront + ", surface=" + surfaceInFront + ", keyboard=" + keyboardOpen
                + ", hiddenByUser=" + hidden(this) + ", screen=" + screenOpen + ")");
    }

    @SuppressLint({"ClickableViewAccessibility", "SetJavaScriptEnabled", "JavascriptInterface"})
    private void buildWeb() {
        pageBuiltAt = android.os.SystemClock.uptimeMillis();
        nudged = false;
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setContentDescription("Wizard Everywhere. Tap to talk, hold for Select text, Translate and Hide, drag to move.");
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(true); // only file:///android_asset/assist/ is served; everything else is blocked
        s.setBlockNetworkLoads(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "EverywhereNative");
        final WebView mine = web;
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith("file:///android_asset/assist/")) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (v != web) return;
                if (!url.startsWith("file:///android_asset/assist/everywhere.html")) return;
                pageReady = true; place(); pushLook(); lastState = ""; pushState(); orbAsleep = null; syncOrbSleep(); watchDraw("page loaded");
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (v != web || !r.isForMainFrame()) return;
                Log.w(TAG, "orb page failed to load: " + e.getErrorCode() + " " + e.getDescription());
                main.post(() -> { if (v == web) rebuildWeb("page failed to load"); });
            }
            /** The orb page's renderer died: rebuild the page instead of keeping a dead (blank) one or crashing. */
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                Log.w(TAG, "orb page renderer gone (crashed=" + d.didCrash() + ")");
                if (v == mine) main.post(() -> { if (web == mine) rebuildWeb("renderer gone"); else safeDestroy(mine); });
                return true;
            }
        });
        web.setOnTouchListener(touch);
        long slow = qaSlowPageMs; // debug builds only: a slow phone's page load (issue 2351), for the emulator
        if (slow > 0 && ai.wizards.os.BuildConfig.DEBUG) {
            main.postDelayed(() -> { if (web == mine) mine.loadUrl("file:///android_asset/assist/everywhere.html"); }, slow);
        } else {
            web.loadUrl("file:///android_asset/assist/everywhere.html");
        }
    }

    /** The native still of the orb, on the whole window like the page's own canvas and #orbDisc (issue 2351). */
    private void buildWindow() {
        orbView = new android.widget.FrameLayout(this);
        orbView.setOnTouchListener(touch); // touches still work while a page is being rebuilt
        disc = asset("assist/orb-still-wide.png");
        discMic = asset("assist/orb-mic.png");
        android.widget.FrameLayout.LayoutParams all = new android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT, android.widget.FrameLayout.LayoutParams.MATCH_PARENT);
        orbView.addView(disc, all);
        orbView.addView(discMic, new android.widget.FrameLayout.LayoutParams(all));
        tintDisc();
        if (web == null) buildWeb();
        orbView.addView(web, new android.widget.FrameLayout.LayoutParams(android.widget.FrameLayout.LayoutParams.MATCH_PARENT, android.widget.FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private android.widget.ImageView asset(String path) {
        android.widget.ImageView v = new android.widget.ImageView(this);
        v.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        try (java.io.InputStream in = getAssets().open(path)) {
            v.setImageBitmap(android.graphics.BitmapFactory.decodeStream(in));
        } catch (Exception e) { Log.w(TAG, "orb still missing: " + path + ": " + e.getMessage()); }
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return v;
    }

    /** The still wears the skin's orb colour, like the page's canvas (same CSS filter, as a colour matrix); the white
     *  mic is on it in the skins whose orb shows one, untinted like the page's .orb-app. */
    private void tintDisc() {
        if (disc == null) return;
        String look = prefs(this).getString(KEY_LOOK, EverywherePolicy.DEFAULT_LOOK), filter = "none";
        try { filter = new JSONObject(look).optString("filter", "none"); }
        catch (Exception ignored) { }
        float[] m = EverywherePolicy.orbFilterMatrix(filter);
        disc.setColorFilter(m == null ? null : new android.graphics.ColorMatrixColorFilter(m));
        if (discMic != null) discMic.setVisibility(EverywherePolicy.micSkin(look) ? View.VISIBLE : View.GONE);
    }

    private void attach() {
        if (attached) { pushState(); return; }
        if (orbView == null) buildWindow();
        else if (web == null) ensurePage("attach");
        lp = new WindowManager.LayoutParams(size, size,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.setTitle("WizardEverywhere");
        cx = -1;
        place();
        try {
            overlaysVisible(!shotPending);
            wm.addView(orbView, lp);
            attached = true;
            lastState = "";
            pushState();
            syncOrbSleep();
            watchDraw("attach");
        } catch (Exception e) {
            Log.w(TAG, "overlay refused: " + e.getMessage());
        }
    }

    private void detach() {
        hideMenu();
        hideControls();
        if (!attached || orbView == null) return;
        try { wm.removeViewImmediate(orbView); } catch (Exception ignored) { }
        attached = false;
        syncOrbSleep();
    }

    /** Take the orb's window and page down for good; the next attach builds new ones. */
    private void dropWindow(String why) {
        if (orbView == null && web == null) return;
        Log.i(TAG, "orb window rebuilt from scratch: " + why);
        detach();
        WebView w = web;
        web = null; pageReady = false; orbAsleep = null; lastState = ""; frameDrawn = false; drawCheck++;
        rebuildsInARow = 0;
        main.removeCallbacks(pageRetry);
        orbView = null; disc = null; discMic = null;
        safeDestroy(w);
    }

    private static void safeDestroy(WebView w) {
        if (w == null) return;
        try { if (w.getParent() instanceof android.view.ViewGroup) ((android.view.ViewGroup) w.getParent()).removeView(w); } catch (Exception ignored) { }
        try { w.destroy(); } catch (Exception ignored) { }
    }

    /** Replace the page (blank, dead renderer, failed load) and keep the window and its picture orb where they are. */
    private void rebuildWeb(String why) {
        WebView old = web;
        web = null; pageReady = false; orbAsleep = null; lastState = ""; frameDrawn = false;
        safeDestroy(old);
        if (orbView == null) { Log.w(TAG, "orb page dropped: " + why); return; }
        if (rebuildsInARow >= MAX_REBUILDS) {
            // Issue 2351: never for good. The still stays for now; the live orb is tried again later and on every wake.
            Log.w(TAG, "orb page still not drawing after " + rebuildsInARow + " rebuilds (" + why + "): showing the still, trying again in "
                    + PAGE_RETRY_MS / 1000 + " s or on the next wake");
            main.removeCallbacks(pageRetry);
            main.postDelayed(pageRetry, PAGE_RETRY_MS);
            return;
        }
        rebuildsInARow++;
        Log.w(TAG, "orb page rebuilt (" + rebuildsInARow + "/" + MAX_REBUILDS + "): " + why);
        buildWeb();
        orbView.addView(web, new android.widget.FrameLayout.LayoutParams(android.widget.FrameLayout.LayoutParams.MATCH_PARENT, android.widget.FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private final Runnable pageRetry = () -> { if (web == null && attached && !orbShouldSleep(attached, screenOff)) ensurePage("retry"); };

    /** A window with no page (the guard ran out of rebuilds) gets a new one: a fresh round of MAX_REBUILDS. */
    private void ensurePage(String why) {
        if (web != null || orbView == null) return;
        main.removeCallbacks(pageRetry);
        rebuildsInARow = 0;
        Log.i(TAG, "orb page built again: " + why);
        buildWeb();
        orbView.addView(web, new android.widget.FrameLayout.LayoutParams(android.widget.FrameLayout.LayoutParams.MATCH_PARENT, android.widget.FrameLayout.LayoutParams.MATCH_PARENT));
        if (attached) watchDraw(why);
    }

    /**
     * The guard (issue 2317): a few seconds after every attach, page load and wake, the window that takes touches
     * must be visible and its page must have drawn a frame. A see-through window is made visible again; a page
     * that never drew is rebuilt (twice at most, then the picture orb alone). Every check logs what it found.
     */
    private void watchDraw(String why) {
        if (web == null || !attached || orbShouldSleep(attached, screenOff)) return;
        final int id = ++drawCheck;
        final WebView w = web;
        frameDrawn = false;
        try {
            w.postVisualStateCallback(id, new WebView.VisualStateCallback() {
                @Override public void onComplete(long requestId) { if (requestId == id && w == web) frameDrawn = true; }
            });
        } catch (Exception e) { Log.w(TAG, "orb frame check refused: " + e.getMessage()); }
        main.postDelayed(() -> guard(id, why), DRAW_CHECK_MS);
    }

    private void guard(int id, String why) {
        if (id != drawCheck || !attached || orbView == null || orbShouldSleep(attached, screenOff)) return;
        float alpha = orbView.getAlpha();
        if (!shotPending && (alpha < 1f || (web != null && web.getAlpha() < 1f))) {
            Log.w(TAG, "orb window was see-through while taking touches (alpha=" + alpha + "): shown again");
            overlaysVisible(true);
        }
        final boolean drawn = frameDrawn, ready = pageReady;
        String wv = "?";
        try { android.content.pm.PackageInfo pi = WebView.getCurrentWebViewPackage(); if (pi != null) wv = pi.packageName + " " + pi.versionName; }
        catch (Exception ignored) { }
        final String line = "orb check after " + why + ": webview=" + wv + " pageReady=" + ready + " frameDrawn=" + drawn
                + " alpha=" + orbView.getAlpha() + " disc=" + (disc != null && disc.isShown());
        if (web != null && ready) web.evaluateJavascript("String(window.Orb && Orb.webgl)", v -> Log.i(TAG, line + " webgl=" + v));
        else Log.i(TAG, line);
        long loading = android.os.SystemClock.uptimeMillis() - pageBuiltAt;
        switch (EverywherePolicy.guard(ready, drawn, loading, nudged)) {
            case OK: rebuildsInARow = 0; nudged = false; return; // each later no-frame episode gets its own nudge
            case WAIT: watchDraw(why); return; // still loading (issue 2351): its own load finishing checks it again too
            case NUDGE:
                nudged = true;
                if (web != null) { web.onResume(); web.invalidate(); js("Orb.sleep(false)"); }
                watchDraw(why);
                return;
            default:
                rebuildWeb(!ready ? "page not ready " + loading + " ms after it was built" : "no frame drawn after " + why + ", nudged too");
                if (web != null) watchDraw("rebuild");
        }
    }

    /**
     * The room the orb is placed in, in its window's coordinates. Issue 3199: a side navigation bar or camera cutout
     * (landscape) is left out of the width, so an orb flush on that side sits beside it, not under it where it can't
     * be seen or touched. The overlay is laid out beside those bars already, so x 0 is the room's left edge.
     */
    private Point screen() {
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowMetrics wmx = wm.getCurrentWindowMetrics();
            android.graphics.Rect b = wmx.getBounds();
            android.graphics.Insets side = wmx.getWindowInsets().getInsetsIgnoringVisibility(
                    android.view.WindowInsets.Type.navigationBars() | android.view.WindowInsets.Type.displayCutout());
            return new Point(b.width() - side.left - side.right, b.height());
        }
        android.util.DisplayMetrics m = getResources().getDisplayMetrics();
        return new Point(m.widthPixels, m.heightPixels);
    }

    /** Which saved spot is in use: one for "keyboard open", one for everything else. */
    private String slot() { return keyboardOpen ? "kb" : ""; }

    /** The prefs key of {@code slot}'s spot on this shape of screen: "", "l", "kb", "kbl" (issue 3199). */
    private static String spotKey(String slot, Point s) { return slot + EverywherePolicy.shape(s.x, s.y); }

    /** The spot James saved in {@code slot} for this shape of screen, or null (EverywherePolicy.spotFor, issue 3199). */
    private int[] storedSpot(String slot, Point s) {
        return EverywherePolicy.spotFor(prefs(this).getAll(), slot, s.x, s.y, size, margin);
    }

    /** Orb top-left from the saved spot for the current context (or the default), clamped to the screen. */
    private int[] savedSpot() {
        Point s = screen();
        int[] spot = storedSpot(slot(), s);
        if (spot != null) return EverywherePolicy.clamp(spot[0], spot[1], size, s.x, s.y, margin);
        int[] def;
        if (keyboardOpen) {
            // First time over a keyboard: just above it on the same side, so it never covers the keys.
            int top = imeTop > 0 ? imeTop : Math.round(s.y * 0.55f);
            int[] plain = storedSpot("", s);
            int side = plain != null ? plain[0] : s.x;
            def = EverywherePolicy.snap(side, top - size - margin * 2, size, s.x, s.y, margin);
            if (imeTop > 0) def[1] = Math.min(def[1], imeTop - size - margin); // first time only
        } else {
            def = EverywherePolicy.defaultPosition(size, s.x, s.y, margin);
        }
        return EverywherePolicy.clamp(def[0], def[1], size, s.x, s.y, margin);
    }

    /** The window is just the orb. While talking, Cancel · Pause · Screen open as their own small windows. */
    private void place() {
        if (lp == null) return;
        if (cx < 0) { int[] p = savedSpot(); cx = p[0] + size / 2; cy = p[1] + size / 2; }
        int w = size;
        int wx = cx - size / 2, wy = cy - size / 2;
        if (keyboardOpen && imeTop > 0 && storedSpot("kb", screen()) == null) {
            // First time over a keyboard only: start clear of the keys. Once James drags it (onto the keys, next to
            // Gboard's mic, anywhere), his spot wins and is never pushed back up.
            // imeTop is in screen pixels; the overlay's y is offset by the status bar on most phones.
            int off = screenOffsetY();
            if (wy + off + w > imeTop - margin) {
                wy = Math.max(margin, imeTop - margin - w - off);   // over a keyboard the orb never covers the keys
                cy = wy + size / 2;
            }
        }
        lp.width = w; lp.height = w; lp.x = wx; lp.y = wy;
        if (keyboardOpen && !expanded) Log.i(TAG, "placed over keyboard y=" + wy + " bottom=" + (wy + w) + " screenBottom=" + (wy + w + screenOffsetY()) + " imeTop=" + imeTop);
        if (attached) try { wm.updateViewLayout(orbView, lp); } catch (Exception ignored) { }
        js("E.layout({ox:" + px(size / 2) + ",oy:" + px(size / 2) + "})");
        placeControls();
    }

    /** A drag ended at (cx, cy): tuck it in and save it as this context's spot for this shape of screen. */
    private void dropped() {
        Point sc = screen();
        // Over a keyboard it stays exactly where it is dropped (e.g. on the keys by Gboard's mic);
        // otherwise it tucks to the nearer edge.
        int[] q = keyboardOpen ? EverywherePolicy.clamp(cx - size / 2, cy - size / 2, size, sc.x, sc.y, margin)
                : EverywherePolicy.snap(cx - size / 2, cy - size / 2, size, sc.x, sc.y, margin);
        cx = q[0] + size / 2; cy = q[1] + size / 2;
        String k = spotKey(slot(), sc); // this shape's spot only: a landscape drag keeps the portrait spot (3199)
        prefs(this).edit().putInt(k + "x", q[0]).putInt(k + "y", q[1]).putInt(k + "w", sc.x).putInt(k + "h", sc.y).apply();
        Log.i(TAG, "moved to " + q[0] + "," + q[1] + (keyboardOpen ? " (keyboard)" : "") + " on " + sc.x + "x" + sc.y);
        if (listening || carrying()) setExpanded(true); else place();
    }

    /* ------------------------------------------------------------------ Cancel · Pause · Screen */

    private static final int C_CANCEL = 0, C_PAUSE = 1, C_SHOT = 2;
    private final android.widget.FrameLayout[] ctlView = new android.widget.FrameLayout[3];
    private final WindowManager.LayoutParams[] ctlLp = new WindowManager.LayoutParams[3];
    private final boolean[] ctlShown = new boolean[3];
    private android.widget.ImageView pauseIcon;
    private android.widget.TextView shotCount;

    private android.widget.FrameLayout control(int which) {
        if (ctlView[which] != null) return ctlView[which];
        android.widget.FrameLayout f = new android.widget.FrameLayout(this);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        bg.setColor(which == C_CANCEL ? 0xE6461226 : 0xE0120A2A);
        bg.setStroke(Math.max(1, Math.round(density)), which == C_CANCEL ? 0x80FF8FA6 : 0x55CDBEFF);
        f.setBackground(bg);
        f.setElevation(6 * density);
        android.widget.ImageView i = new android.widget.ImageView(this);
        i.setImageResource(which == C_CANCEL ? ai.wizards.os.R.drawable.ev_cancel : which == C_PAUSE ? ai.wizards.os.R.drawable.ev_pause : ai.wizards.os.R.drawable.ev_screen);
        int pad = Math.round(10 * density);
        f.addView(i, new android.widget.FrameLayout.LayoutParams(ctl - pad * 2, ctl - pad * 2, Gravity.CENTER));
        f.setContentDescription(which == C_CANCEL ? "Cancel recording" : which == C_PAUSE ? "Pause recording" : "Attach a screenshot");
        if (which == C_PAUSE) pauseIcon = i;
        if (which == C_SHOT) {
            shotCount = new android.widget.TextView(this);
            shotCount.setTextColor(0xFF140B2C);
            shotCount.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 9);
            shotCount.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
            shotCount.setGravity(Gravity.CENTER);
            android.graphics.drawable.GradientDrawable b = new android.graphics.drawable.GradientDrawable();
            b.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            b.setColor(0xFFB99BFF);
            shotCount.setBackground(b);
            shotCount.setVisibility(View.GONE);
            int s = Math.round(15 * density);
            f.addView(shotCount, new android.widget.FrameLayout.LayoutParams(s, s, Gravity.TOP | Gravity.END));
        }
        f.setOnClickListener(v -> {
            buzz(10);
            if (which == C_CANCEL) { if (carrying()) remote("cancel"); else cancelByUser(); }
            else if (which == C_PAUSE) { if (carrying()) remote("pause"); else togglePause(); }
            else screenshot();
        });
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(ctl, ctl,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.START;
        p.setTitle(which == C_CANCEL ? "WizOrbCtl-cancel" : which == C_PAUSE ? "WizOrbCtl-pause" : "WizOrbCtl-screen");
        ctlLp[which] = p;
        ctlView[which] = f;
        return f;
    }

    /** Which buttons belong on screen right now: all three while talking; no Screen while typing or carrying the app's take. */
    private boolean controlWanted(int which) {
        if (!attached || !expanded || !(listening || carrying())) return false;
        if (which == C_SHOT) return listening && !dictating && !keyboardOpen;
        return true;
    }

    /** Fan the buttons out around the orb, towards the middle of the screen (the same quarter circle as before). */
    private void placeControls() {
        Point s = screen();
        int dx = cx > s.x / 2 ? -1 : 1, dy = cy > s.y * 0.42f ? -1 : 1;
        int d = Math.round(fan * 0.7071f);
        int[][] spot = { {0, dy * fan}, {dx * d, dy * d}, {dx * fan, 0} };   // Cancel, Pause, Screen
        boolean showPaused = carrying() ? "paused".equals(appVoice) : paused;
        if (pauseIcon != null) {
            pauseIcon.setImageResource(showPaused ? ai.wizards.os.R.drawable.ev_play : ai.wizards.os.R.drawable.ev_pause);
            ctlView[C_PAUSE].setContentDescription(showPaused ? "Resume recording" : "Pause recording");
        }
        if (shotCount != null) {
            shotCount.setText(String.valueOf(shots.size()));
            shotCount.setVisibility(shots.isEmpty() ? View.GONE : View.VISIBLE);
            ctlView[C_SHOT].setContentDescription(shots.isEmpty() ? "Attach a screenshot" : shots.size() + " screenshots attached");
        }
        for (int i = 0; i < 3; i++) {
            boolean want = controlWanted(i);
            if (!want) { hideControl(i); continue; }
            android.widget.FrameLayout v = control(i);
            WindowManager.LayoutParams p = ctlLp[i];
            p.x = Math.max(0, Math.min(s.x - ctl, cx + spot[i][0] - ctl / 2));
            p.y = Math.max(0, Math.min(s.y - ctl, cy + spot[i][1] - ctl / 2));
            if (ctlShown[i]) { try { wm.updateViewLayout(v, p); } catch (Exception ignored) { } continue; }
            try {
                wm.addView(v, p);
                ctlShown[i] = true;
                v.setScaleX(.3f); v.setScaleY(.3f); v.setAlpha(0f);
                v.animate().scaleX(1f).scaleY(1f).alpha(1f).setStartDelay(i * 30L).setDuration(320)
                        .setInterpolator(new android.view.animation.OvershootInterpolator(1.6f)).start();
            } catch (Exception e) { Log.w(TAG, "control refused: " + e.getMessage()); }
        }
        placeChip();
    }

    private void hideControl(int i) {
        if (!ctlShown[i] || ctlView[i] == null) return;
        ctlView[i].animate().cancel();
        try { wm.removeViewImmediate(ctlView[i]); } catch (Exception ignored) { }
        ctlShown[i] = false;
    }

    private void hideControls() { for (int i = 0; i < 3; i++) hideControl(i); hideChip(); }

    /** Screenshots: the orb and its buttons step out of the picture. */
    private void overlaysVisible(boolean on) {
        if (orbView != null) orbView.setAlpha(on ? 1f : 0f);
        if (web != null) web.setAlpha(1f); // the window hides as a whole; the page itself is never left see-through
        for (int i = 0; i < 3; i++) if (ctlShown[i] && ctlView[i] != null) ctlView[i].setAlpha(on ? 1f : 0f);
        if (chipShown && chipView != null) chipView.setAlpha(on ? 1f : 0f);
    }

    /* ------------------------------------------------------------------ screen context (wizard-ux issue 2301) */

    /**
     * The orb knows what you're watching (on for everyone). At the tap that starts a
     * question, and only then, one packet: the app in front, what is playing (with notification access), the visible
     * text, and a screenshot the Agent Service uses only when it can't tell what is on screen. A chip beside the orb
     * says what rides along ("Watching: <title> · 12:34"); tapping it removes the packet, and nothing extra is sent.
     */
    private org.json.JSONObject context;
    private byte[] contextShot;
    private int contextToken;
    /** The chip waits for the screenshot (at most 1.5 s), so it is never in the picture. */
    private boolean chipReady;
    private android.widget.TextView chipView;
    private WindowManager.LayoutParams chipLp;
    private boolean chipShown;

    private void captureContext() {
        context = null; contextShot = null; chipReady = false;
        final int token = ++contextToken;
        WizardKeyboardService k = WizardKeyboardService.get();
        String front = k == null ? "" : k.frontPackage();
        if (!ScreenContext.shouldCapture(dictating, appInFront || surfaceInFront, front, getPackageName())) return;
        ScreenContext.Media m = ScreenContext.pick(MediaWatch.sessions(this), front, getPackageName());
        if (front.isEmpty() && m != null) front = m.pkg;
        String text = k == null ? "" : k.visibleText(ScreenContext.TEXT_MAX);
        org.json.JSONObject p = ScreenContext.packet(front, MediaWatch.appLabel(this, front), m, text);
        if (p == null) { Log.i(TAG, "screen context: nothing to send"); return; }
        context = p;
        Log.i(TAG, "screen context: app=" + front + " media=" + (m != null) + " text=" + text.length() + " access=" + MediaWatch.allowed(this));
        main.postDelayed(() -> contextShotDone(token, null), 1500);
        if (k == null || Build.VERSION.SDK_INT < 30) { contextShotDone(token, null); return; }
        try { k.screenshotJpeg(jpeg -> main.post(() -> contextShotDone(token, jpeg))); }
        catch (RuntimeException e) { Log.w(TAG, "screen context shot failed: " + e.getMessage()); contextShotDone(token, null); }
    }

    private void contextShotDone(int token, byte[] jpeg) {
        if (token != contextToken || chipReady) return;
        if (context != null && jpeg != null && jpeg.length > 0) contextShot = jpeg;
        chipReady = true;
        placeChip();
    }

    /** One tap on the chip: the packet is dropped and the question goes with the owner's words only. */
    private void removeContext() {
        if (context == null) return;
        Log.i(TAG, "screen context removed by the owner");
        dropContext();
        buzz(10);
        toast("Removed · only your words will be sent");
    }

    private void dropContext() {
        contextToken++;
        context = null; contextShot = null; chipReady = false;
        hideChip();
    }

    private boolean chipWanted() {
        return attached && expanded && listening && !dictating && context != null && chipReady;
    }

    private void placeChip() {
        if (!chipWanted()) { hideChip(); return; }
        Point s = screen();
        if (chipView == null) {
            android.widget.TextView t = new android.widget.TextView(this);
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
            bg.setCornerRadius(18 * density);
            bg.setColor(0xE6120A2A);
            bg.setStroke(Math.max(1, Math.round(density)), 0x55CDBEFF);
            t.setBackground(bg);
            t.setElevation(6 * density);
            t.setTextColor(0xFFF4F0FF);
            t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 13);
            t.setSingleLine(true);
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            int ph = Math.round(14 * density), pv = Math.round(8 * density);
            t.setPadding(ph, pv, ph, pv);
            t.setOnClickListener(v -> removeContext());
            chipView = t;
            WindowManager.LayoutParams p = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                    PixelFormat.TRANSLUCENT);
            p.gravity = Gravity.TOP | Gravity.START;
            p.setTitle("WizOrbCtl-context");
            chipLp = p;
        }
        String label = ScreenContext.chip(context);
        chipView.setText(label + "   ✕");
        chipView.setContentDescription(label + ". Sent with your question. Tap to remove it.");
        chipView.setMaxWidth(Math.round(s.x * 0.82f));
        chipView.measure(View.MeasureSpec.makeMeasureSpec(Math.round(s.x * 0.82f), View.MeasureSpec.AT_MOST), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        int w = chipView.getMeasuredWidth(), h = chipView.getMeasuredHeight();
        // Beyond the fan of Cancel · Pause · Screen, towards the middle of the screen, lined up with the orb's edge.
        int dx = cx > s.x / 2 ? -1 : 1, dy = cy > s.y * 0.42f ? -1 : 1;
        int x = dx > 0 ? cx - ctl / 2 : cx + ctl / 2 - w;
        int y = dy > 0 ? cy + fan + ctl / 2 + Math.round(10 * density) : cy - fan - ctl / 2 - Math.round(10 * density) - h;
        chipLp.x = Math.max(Math.round(8 * density), Math.min(s.x - w - Math.round(8 * density), x));
        chipLp.y = Math.max(0, Math.min(s.y - h, y));
        if (chipShown) { try { wm.updateViewLayout(chipView, chipLp); } catch (Exception ignored) { } return; }
        try {
            wm.addView(chipView, chipLp);
            chipShown = true;
            chipView.setAlpha(0f);
            chipView.animate().alpha(1f).setDuration(220).start();
        } catch (Exception e) { Log.w(TAG, "context chip refused: " + e.getMessage()); }
    }

    private void hideChip() {
        if (!chipShown || chipView == null) return;
        chipView.animate().cancel();
        try { wm.removeViewImmediate(chipView); } catch (Exception ignored) { }
        chipShown = false;
    }

    private float px(int p) { return p / density; }

    /** How far below lp.y the window really lands on screen (status bar inset), learned from the live window. */
    private int screenOffsetY() {
        if (attached && orbView != null && orbView.isAttachedToWindow()) {
            int[] loc = new int[2];
            orbView.getLocationOnScreen(loc);
            int off = loc[1] - lp.y;
            if (off >= 0 && off < screen().y / 4) learnedOffY = off;
        }
        if (learnedOffY >= 0) return learnedOffY;
        int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
        return id > 0 ? getResources().getDimensionPixelSize(id) : 0;
    }

    private void setExpanded(boolean on) {
        if (expanded == on) return;
        expanded = on;
        place();
    }

    private void onKeyboard() {
        if (listening) { pushState(); return; }  // never jump away mid-recording; the new spot applies after
        cx = -1;
        if (attached) place();
        pushState();
    }

    /**
     * The orb's window keeps the screen on while it has a live take, its own (talking or paused) or the app's take it
     * carries outside WizardOS, so a screen timeout can't cut the take short or lock the phone (0.5.1; carry 0.8.6).
     */
    private void syncAwake() {
        if (lp == null || orbView == null) return;
        boolean on = listening || carrying();
        if (on != ((lp.flags & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0)) Log.i(TAG, "keep screen on " + on);
        int f = on ? (lp.flags | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) : (lp.flags & ~WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (f == lp.flags) return;
        lp.flags = f;
        try { if (attached) wm.updateViewLayout(orbView, lp); } catch (RuntimeException ignored) { }
    }

    private void pushState() {
        syncAwake();
        if (!pageReady) return;
        int failed = 0;
        for (EverywhereOutbox.Item it : outbox.unsent()) if ("failed".equals(it.state)) failed++;
        boolean carry = carrying();
        String pending = outbox.floatingProcessingMode();
        String mode = carry ? appVoice : listening ? (paused ? "paused" : dictating ? "typing" : "listen")
                : !pending.isEmpty() ? pending : keyboardOpen ? "type" : "idle";
        if (web != null) web.setContentDescription(!pending.isEmpty() ?
                ("retry".equals(pending) ? "Waiting to retry…" : "transcribe".equals(pending) ? "Transcribing…" : "Processing…")
                : keyboardOpen ? "Start dictation" : "Wizard Everywhere");
        long ms = carry ? appVoiceElapsed : 0;
        String st = "{mode:'" + mode + "',kb:" + (!carry && (keyboardOpen || dictating)) + ",expanded:" + expanded + ",failed:" + failed
                + ",shots:" + shots.size() + ",carry:" + carry + ",ms:" + ms + "}";
        placeControls();
        if (st.equals(lastState)) return;
        lastState = st;
        js("E.state(" + st + ")");
    }

    private void js(String code) {
        if (web == null || !pageReady) return;
        main.post(() -> { if (web != null) web.evaluateJavascript("try{" + code + "}catch(e){}", null); });
    }

    /** Touches on the orb: tap = talk / finish, hold = the menu (Select text · Translate screen · Hide orb), drag = move. */
    private final class Touch implements View.OnTouchListener {
        float downX, downY; int startCx, startCy; boolean mine, moved, held;
        final int slop = ViewConfiguration.get(EverywhereService.this).getScaledTouchSlop();
        final Runnable hold = () -> {
            if (!mine || moved || listening || carrying() || processing()) return;
            held = true;
            buzz(18);
            showMenu();
        };

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN: {
                    int ox = cx - lp.x, oy = cy - lp.y;
                    mine = Math.hypot(e.getX() - ox, e.getY() - oy) <= size * 0.5f;
                    if (!mine) return false;
                    downX = e.getRawX(); downY = e.getRawY(); startCx = cx; startCy = cy; moved = false; held = false;
                    // A touch on the orb while the menu is up just closes it (the outside-touch may have closed it a moment ago).
                    if (menuShown || SystemClock.uptimeMillis() - menuClosedAt < 350) { hideMenu(); held = true; return true; }
                    main.removeCallbacks(hold);
                    if (!listening && !carrying() && !processing()) main.postDelayed(hold, LONG_PRESS_MS);
                    return true;
                }
                case MotionEvent.ACTION_MOVE: {
                    if (!mine) return false;
                    if (held) return true; // the menu is open: holding still or wobbling never drags the orb away from it
                    float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                    if (!moved && Math.hypot(dx, dy) < slop * 1.5) return true;
                    moved = true;
                    main.removeCallbacks(hold);
                    Point s = screen();
                    int[] p = EverywherePolicy.clamp(startCx - size / 2 + Math.round(dx), startCy - size / 2 + Math.round(dy), size, s.x, s.y, margin);
                    cx = p[0] + size / 2; cy = p[1] + size / 2;
                    if (expanded) { setExpanded(false); }
                    lp.x = p[0]; lp.y = p[1];
                    if (attached) try { wm.updateViewLayout(orbView, lp); } catch (Exception ignored) { }
                    return true;
                }
                case MotionEvent.ACTION_UP: {
                    if (!mine) return false;
                    mine = false;
                    main.removeCallbacks(hold);
                    if (held) { held = false; return true; } // the hold opened (or closed) the menu: not a tap
                    if (moved) {
                        dropped();
                    } else {
                        v.performClick();
                        tap();
                    }
                    return true;
                }
                case MotionEvent.ACTION_CANCEL:
                    main.removeCallbacks(hold);
                    boolean was = mine; mine = false; held = false; return was;
                default:
                    return mine;
            }
        }
    }

    /* ------------------------------------------------------------------ long-press menu (0.9.3) */

    private android.widget.LinearLayout menu;
    private WindowManager.LayoutParams menuLp;
    private boolean menuShown;
    private long menuClosedAt;
    private final Runnable menuTimeout = this::hideMenu;

    static final String M_SELECT = "select", M_TRANSLATE = "translate", M_HIDE = "hide";

    private View menuRow(String glyph, String label, String sub, String id) {
        android.widget.LinearLayout r = new android.widget.LinearLayout(this);
        r.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        int ph = Math.round(14 * density), pv = Math.round(9 * density);
        r.setPadding(ph, pv, ph, pv);
        r.setMinimumHeight(Math.round(52 * density));
        android.graphics.drawable.GradientDrawable press = new android.graphics.drawable.GradientDrawable();
        press.setColor(0x33B99BFF);
        press.setCornerRadius(14 * density);
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_pressed}, press);
        r.setBackground(bg);
        android.widget.TextView g = new android.widget.TextView(this);
        g.setText(glyph);
        g.setTextColor(M_HIDE.equals(id) ? 0xFFFFB4C4 : 0xFFB99BFF);
        g.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 18);
        g.setGravity(Gravity.CENTER);
        r.addView(g, new android.widget.LinearLayout.LayoutParams(Math.round(30 * density), Math.round(30 * density)));
        android.widget.LinearLayout tx = new android.widget.LinearLayout(this);
        tx.setOrientation(android.widget.LinearLayout.VERTICAL);
        tx.setPadding(Math.round(12 * density), 0, 0, 0);
        android.widget.TextView t = new android.widget.TextView(this);
        t.setText(label);
        t.setTextColor(0xFFF4F1FF);
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
        t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        tx.addView(t);
        android.widget.TextView s = new android.widget.TextView(this);
        s.setText(sub);
        s.setTextColor(0xFFA79FC4);
        s.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 12);
        tx.addView(s);
        r.addView(tx, new android.widget.LinearLayout.LayoutParams(0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        r.setContentDescription(label);
        r.setTag(id);
        r.setOnClickListener(v -> { buzz(10); onMenu(id); });
        return r;
    }

    @SuppressLint("ClickableViewAccessibility")
    private void showMenu() {
        if (!attached || menuShown) return;
        if (menu == null) {
            // Focusable, so Back closes the menu (one layer) instead of reaching the app underneath.
            menu = new android.widget.LinearLayout(this) {
                @Override public boolean dispatchKeyEvent(android.view.KeyEvent e) {
                    if (e.getKeyCode() == android.view.KeyEvent.KEYCODE_BACK) {
                        if (e.getAction() == android.view.KeyEvent.ACTION_UP && !e.isCanceled()) hideMenu();
                        return true;
                    }
                    return super.dispatchKeyEvent(e);
                }
            };
            menu.setFocusable(true);
            menu.setFocusableInTouchMode(true);
            menu.setOrientation(android.widget.LinearLayout.VERTICAL);
            int pad = Math.round(6 * density);
            menu.setPadding(pad, pad, pad, pad);
            android.graphics.drawable.GradientDrawable card = new android.graphics.drawable.GradientDrawable();
            card.setColor(0xF7120E26);
            card.setCornerRadius(20 * density);
            card.setStroke(Math.max(1, Math.round(density)), 0x33CDBEFF);
            menu.setBackground(card);
            menu.setElevation(10 * density);
            menu.addView(menuRow("⌖", "Select text", "Copy · search · translate anything on screen", M_SELECT));
            menu.addView(menuRow("文", "Translate screen", "English over the text, in place", M_TRANSLATE));
            menu.addView(menuRow("⊘", "Hide orb", "Until you open WizardOS", M_HIDE));
            menu.setOnTouchListener((v, e) -> {
                if (e.getActionMasked() == MotionEvent.ACTION_OUTSIDE) { hideMenu(); return true; }
                return false;
            });
        }
        Point s = screen();
        int w = Math.min(Math.round(268 * density), s.x - margin * 4);
        menu.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(s.y, View.MeasureSpec.AT_MOST));
        int h = menu.getMeasuredHeight();
        int off = screenOffsetY();
        int[] at = EverywherePolicy.menuSpot(cx, cy + off, size, w, h, s.x, s.y, margin * 3);
        menuLp = new WindowManager.LayoutParams(w, h,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM,
                PixelFormat.TRANSLUCENT);
        menuLp.gravity = Gravity.TOP | Gravity.START;
        menuLp.x = at[0]; menuLp.y = at[1] - off;
        menuLp.setTitle("WizOrbMenu");
        try {
            wm.addView(menu, menuLp);
            menuShown = true;
            menu.setAlpha(0f); menu.setScaleX(.92f); menu.setScaleY(.92f);
            menu.setPivotX(at[0] + w / 2f < cx ? w : 0); menu.setPivotY(h / 2f);
            menu.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(140).start();
            menu.requestFocus();
            main.removeCallbacks(menuTimeout);
            main.postDelayed(menuTimeout, 10_000);
            Log.i(TAG, "orb menu shown at " + at[0] + "," + at[1]);
        } catch (Exception e) { Log.w(TAG, "orb menu refused: " + e.getMessage()); }
    }

    private void hideMenu() {
        main.removeCallbacks(menuTimeout);
        if (!menuShown || menu == null) return;
        menu.animate().cancel();
        try { wm.removeViewImmediate(menu); } catch (Exception ignored) { }
        menuShown = false;
        menuClosedAt = SystemClock.uptimeMillis();
    }

    private void onMenu(String id) {
        hideMenu();
        Log.i(TAG, "orb menu: " + id);
        if (M_HIDE.equals(id)) {
            setHidden(this, true);
            syncBubble();
            startForegroundSafe(micInUse());
            Toast.makeText(this, "Orb hidden · open WizardOS (or tap its notification) to bring it back", Toast.LENGTH_LONG).show();
            return;
        }
        openScreen(M_TRANSLATE.equals(id) ? "translate" : "select");
    }

    /* ------------------------------------------------------------------ Screen mode (Select text · Translate screen) */

    private void openScreen(String mode) {
        if (screenOpen) return;
        WizardKeyboardService k = WizardKeyboardService.get();
        if (k == null) {
            // Reading another app's screen needs the same Accessibility switch as voice typing: open its one-step setup.
            Log.i(TAG, "screen mode without accessibility: opening setup");
            toast("Turn on voice typing & screenshots once, then hold the orb again");
            try { openApp(this, MainActivity.ACTION_ACCESSIBILITY, 6).send(); } catch (PendingIntent.CanceledException ignored) { }
            return;
        }
        screenOpen = true;
        syncBubble(); // the orb steps out of the picture
        final Point s = screen();
        main.postDelayed(() -> {
            List<ScreenPolicy.Block> blocks = ScreenPolicy.clean(k.screenText(), s.x, s.y);
            Log.i(TAG, "screen text blocks=" + blocks.size());
            k.screenshotJpeg(jpeg -> main.post(() -> {
                if (!screenOpen) return;
                if (screen == null) screen = new ScreenMode(this, () -> { screenOpen = false; syncBubble(); }, EverywhereOutbox.qaOrigin(this));
                Log.i(TAG, "screen shot " + (jpeg == null ? "refused" : jpeg.length + " bytes"));
                screen.open(mode, blocks, jpeg, s.x, s.y);
            }));
        }, 180);
    }

    /* ------------------------------------------------------------------ QA (emulator test OrbVisibleScenario, issue 2317) */

    static EverywhereService qaLive() { return liveService; }
    private static volatile long qaSlowPageMs;
    /** Debug builds: every orb page load takes this long (issue 2351: a cold WebView on a busy phone). */
    static void qaSlowPage(long ms) { qaSlowPageMs = ms; }
    /** A left-over app take with nothing behind it, as a crashed or reloaded app page leaves it. */
    static void qaSetAppVoice(String state) { appVoice = state; }
    static void qaOutsideTheApp() { appInFront = false; surfaceInFront = false; keyboardOpen = false; }
    View qaWindow() { return orbView; }
    /** Issue 3199: the orb window's spot {x, y}, the orb's size and margin, and the screen size the service places on. */
    int[] qaSpot() { Point sc = screen(); return new int[]{lp == null ? -1 : lp.x, lp == null ? -1 : lp.y, size, margin, sc.x, sc.y}; }
    /** Issue 3199: James's drag let go with the orb's top-left at (x, y), as the touch handler ends one. */
    void qaDropAt(int x, int y) { cx = x + size / 2; cy = y + size / 2; dropped(); }
    /** Issue 3199: the orb window's left and right edge on the real screen, and the side bars' widths (left, right). */
    int[] qaOnScreen() {
        int[] loc = new int[2];
        orbView.getLocationOnScreen(loc);
        int left = 0, right = 0, full = screen().x;
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowMetrics m = wm.getCurrentWindowMetrics();
            android.graphics.Insets i = m.getWindowInsets().getInsetsIgnoringVisibility(
                    android.view.WindowInsets.Type.navigationBars() | android.view.WindowInsets.Type.displayCutout());
            left = i.left; right = i.right; full = m.getBounds().width();
        }
        return new int[]{loc[0], loc[0] + orbView.getWidth(), left, right, full, loc[1]};
    }
    WebView qaPage() { return web; }
    boolean qaAttached() { return attached; }
    boolean qaPageReady() { return pageReady; }
    boolean qaFrameDrawn() { return frameDrawn; }
    boolean qaShotPending() { return shotPending; }
    /** Screen off and on again, as the screen-off broadcast does. */
    void qaScreen(boolean off) { screenOff = off; syncOrbSleep(); }
    /** A screenshot whose answer never comes (the accessibility service died mid-capture). */
    void qaCaptureNeverAnswers() { captureHidden(cb -> { }); }
    void qaPageJs(String code) { js(code); }

    /** The page's buttons (Cancel · Pause · Screen). Called on a binder thread. */
    private final class Bridge {
        @JavascriptInterface public void cancel() { main.post(() -> { if (carrying()) remote("cancel"); else cancelByUser(); }); }
        @JavascriptInterface public void pause() { main.post(() -> { if (carrying()) remote("pause"); else togglePause(); }); }
        @JavascriptInterface public void shot() { main.post(EverywhereService.this::screenshot); }
        @JavascriptInterface public void log(String s) { Log.i(TAG, "page: " + s); }
    }

    private boolean processing() { return outbox != null && !outbox.floatingProcessingMode().isEmpty(); }

    private void tap() {
        // Existing takes always retain Send. The pending-work lock controls admission of a NEW take.
        buzz(12);
        // James 20 Oct 2026: a tap on a paused take resumes it and never sends; the next tap (recording) sends.
        // A take whose mic was lost cannot resume, so its tap still sends what was kept.
        if (carrying()) { remote("paused".equals(appVoice) ? "pause" : "send"); return; }
        if (listening && paused && !micLost && !dictating) { togglePause(); return; }
        if (listening) { finish(); return; }
        if (processing()) { toast("Still processing your recording…"); return; }
        if (nativeTake()) {
            // One take, one microphone: an in-app recording is still going (the app's window is gone, so the orb
            // can't drive it). Open WizardOS, which picks that take back up, instead of starting a second one.
            Log.i(TAG, "native take running; opening the app instead of a second recording");
            toast("Your recording is still going in WizardOS");
            try { openApp(this, null, 5).send(); } catch (PendingIntent.CanceledException ignored) { }
            return;
        }
        WizardKeyboardService k = WizardKeyboardService.get();
        boolean dictate = KeyboardSignal.dictate(k != null && k.inputActiveNow(), keyboardOpen);
        start(dictate);
    }

    /** Drive the app's orb from here. The app answers with appVoiceState, which redraws this orb. */
    private void remote(String cmd) {
        AppVoiceRemote r = appRemote;
        Log.i(TAG, "remote " + cmd + (r == null ? " (app gone)" : ""));
        if (r != null) { r.command(cmd); if (!"pause".equals(cmd)) toast("send".equals(cmd) ? "Sending to Wizard…" : "Discarded"); return; }
        // The app's process is alive (it recorded a moment ago) but its window is gone: open it; it finishes there.
        try { openApp(this, null, 5).send(); } catch (PendingIntent.CanceledException ignored) { }
    }

    /* ------------------------------------------------------------------ recording */

    private void start(boolean dictate) {
        if (listening || processing()) return;
        dropShot();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "Open WizardOS once and allow the microphone", Toast.LENGTH_LONG).show();
            try { openApp(this, MainActivity.ACTION_SETTINGS, 4).send(); } catch (PendingIntent.CanceledException ignored) { }
            return;
        }
        // One mic owner. A recording meeting lends it: it keeps recording and this take encodes a copy of its stream
        // (wizard-ux#2883, no gap in the meeting); a paused meeting simply frees the mic. The lease goes back as soon as
        // the take's file is kept.
        String take = EverywhereOutbox.newId(dictate ? EverywhereOutbox.SRC_DICTATION : EverywhereOutbox.SRC_EVERYWHERE);
        WizardKeyboardService kb = WizardKeyboardService.get();
        String target = dictate && kb != null ? ai.wizards.os.mizel.MeetingLoans.appLabel(this, kb.targetPackage()) : "";
        ai.wizards.os.mizel.MicLoan l = ai.wizards.os.mizel.MeetingLoans.acquire(this, ai.wizards.os.MicOwner.EVERYWHERE,
                "everywhere", dictate ? "dictation" : "ask", take, target, true);
        if (l == null) {
            Log.i(TAG, "start refused: mic held by " + ai.wizards.os.MicOwner.holder() + " · " + ai.wizards.os.mizel.MicLoan.refusal());
            Toast.makeText(this, ai.wizards.os.mizel.MicLoan.refusal(), Toast.LENGTH_LONG).show();
            return;
        }
        loan = l; takeId = take; meetingEvent = l.borrowed ? l.eventId : "";
        listening = true; // the foreground notification and the window both read it
        if (!startForegroundSafe(true)) {
            listening = false;
            endLoan("start_failed", "Android blocked the microphone");
            Toast.makeText(this, "Android blocked the microphone. Open WizardOS and try again.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            // Resolve the journal before moving the staged file so legacy adoption cannot steal its identity.
            CaptureJournal.get(this);
            File qa = qaAudio(); // debug builds on the emulator: staged audio, used once
            stagedAudio = qa != null;
            NoteRecorder.Reservation reservation = NoteRecorder.reserve(ai.wizards.os.MicOwner.EVERYWHERE, l::releaseMic);
            if (qa != null) recorder = NoteRecorder.staged(this, reservation, takeId, "everywhere", qa);
            else recorder = NoteRecorder.start(this, reservation, takeId, "everywhere",
                    new File(getFilesDir(), "everywhere-takes"),
                    (lost, what) -> main.post(() -> micLost(lost, what)));
            Log.i(TAG, "recording via " + recorder.routed());
        } catch (Exception e) {
            Log.w(TAG, "recorder failed", e);
            dropRecorder();
            listening = false;
            endLoan("start_failed", "The microphone did not start");
            Toast.makeText(this, ai.wizards.os.audio.MicRoute.why(e, "The microphone is busy. Try again in a moment."), Toast.LENGTH_LONG).show();
            startForegroundSafe(false);
            return;
        }
        dictating = dictate;
        paused = false;
        shots.clear();
        captureContext(); // the orb knows what you're watching (issue 2301): once, at this tap, switch on only
        startedAt = SystemClock.elapsedRealtime();
        Log.i(TAG, "listening" + (dictate ? " (voice typing)" : "") + (meetingEvent.isEmpty() ? "" : " meeting paused for " + meetingEvent));
        setExpanded(true);
        pushState();
        main.post(meter);
        if (stagedAudio) main.postDelayed(qaAutoFinish, QA_FINISH_MS); // QA canned audio
    }

    /** QA builds: the staged recording finishes by itself after QA_FINISH_MS of not being paused. */
    private final Runnable qaAutoFinish = new Runnable() {
        @Override public void run() {
            if (!listening) return;
            if (paused) { main.postDelayed(this, 500); return; }
            finish();
        }
    };

    private final Runnable meter = new Runnable() {
        @Override
        public void run() {
            if (!listening) return;
            int amp = 0;
            if (recorder != null) {
                try { amp = recorder.getMaxAmplitude(); } catch (IllegalStateException e) { return; }
                // Only a tap ends a take (Archimedes Anywhere's rule): no silence send, no time limit.
            }
            js("E.level(" + (paused ? 0 : Math.min(1f, amp / 12000f)) + ")");
            main.postDelayed(this, 90);
        }
    };

    private boolean micLost;
    /** Debug builds, staged QA audio only: the scripted "tap to send" comes this long after the take starts. */
    private static final long QA_FINISH_MS = 4000;

    /** Android took the microphone away mid-take: keep what was recorded, pause, and let a tap send it. */
    private void micLost(NoteRecorder.Take mr, int what) {
        if (!listening || mr != recorder) return;
        Log.w(TAG, "microphone lost (" + what + "): recording kept, paused");
        // NoteRecorder already closed the hardware and released its mic reservation; retain the take for Send/Cancel.
        micLost = true;
        paused = true;
        // What was recorded is kept; the meeting gets its microphone back now rather than when this is sent.
        returnLoan("mic_lost");
        toast("Mic interrupted · recording kept · tap the orb to send");
        pushState();
    }

    private void togglePause() {
        if (!listening) return;
        if (micLost) { toast("The mic was interrupted · tap the orb to send what you have"); return; }
        long now = SystemClock.elapsedRealtime();
        if (!paused) {
            if (recorder != null) try { recorder.pause(); } catch (IllegalStateException e) { Log.w(TAG, "pause failed", e); return; }
            paused = true;
        } else {
            if (recorder != null) try { recorder.resume(); } catch (IllegalStateException e) { Log.w(TAG, "resume failed", e); return; }
            paused = false;
            if (stagedAudio) { main.removeCallbacks(qaAutoFinish); main.postDelayed(qaAutoFinish, QA_FINISH_MS); } // QA: the full wait again after carrying on
        }
        Log.i(TAG, paused ? "paused" : "resumed");
        buzz(10);
        pushState();
    }

    private void cancelByUser() {
        if (!listening) return;
        Log.i(TAG, "cancelled");
        // A long take cancelled by accident is kept (Settings → Cancelled recordings); a quick one is just gone.
        long ms = SystemClock.elapsedRealtime() - startedAt;
        boolean kept = recorder != null && recorder.cancel(ms);
        recorder = null;
        discard();
        buzz(14);
        toast(kept ? "Cancelled · kept in WizardOS Settings for a week" : "Discarded");
    }

    /** Screen: hide the orb, capture what is behind it, attach it to this message (up to four). */
    private boolean shotPending, finishAfterShot;

    private void screenshot() {
        Log.i(TAG, "screenshot requested listening=" + listening + " dictating=" + dictating);
        if (!listening || dictating || shotPending) return;
        if (shots.size() >= MAX_SHOTS) { toast("Four screenshots already attached"); return; }
        WizardKeyboardService k = WizardKeyboardService.get();
        if (Build.VERSION.SDK_INT < 30) { toast("Screenshots need Android 11 or newer"); return; }
        if (k == null) {
            // Not set up yet: bring WizardOS forward on the one-step setup dialog. The take keeps recording.
            Log.i(TAG, "screen tapped without accessibility: opening setup");
            try { openApp(this, MainActivity.ACTION_ACCESSIBILITY, 6).send(); } catch (PendingIntent.CanceledException ignored) { }
            return;
        }
        captureHidden(cb -> k.screenshot(cb::done));
    }

    /** One capture: what the screen holds without the orb on it. {@link #captureHidden} answers it at most once. */
    interface Capture { void take(ShotDone cb); }
    interface ShotDone { void done(byte[] png); }
    private int shotToken;

    /**
     * The orb and its buttons step out of the picture for one capture and always come back: on the answer, or after
     * {@link #SHOT_TIMEOUT_MS} when none comes (issue 2317: an accessibility service that died mid-capture left
     * the orb at alpha 0 and shotPending set, so it stayed invisible and no screenshot could be taken again).
     */
    void captureHidden(Capture cap) {
        final int token = ++shotToken;
        overlaysVisible(false);
        shotPending = true;
        main.postDelayed(() -> {
            if (token != shotToken || !shotPending) return;
            Log.w(TAG, "screenshot: no answer in " + SHOT_TIMEOUT_MS + " ms, orb shown again");
            shotDone(token, null, true);
        }, SHOT_TIMEOUT_MS);
        main.postDelayed(() -> {
            if (token != shotToken) return;
            try { cap.take(png -> main.post(() -> shotDone(token, png, false))); }
            catch (RuntimeException e) { Log.w(TAG, "screenshot failed: " + e.getMessage()); shotDone(token, null, false); }
        }, 160);
    }

    private void shotDone(int token, byte[] png, boolean timedOut) {
        if (token != shotToken || !shotPending) { if (!timedOut) Log.i(TAG, "screenshot answered too late: ignored"); return; }
        shotPending = false;
        overlaysVisible(true);
        if (!listening) return;
        if (timedOut) toast("The screenshot didn’t come through");
        else if (png == null || png.length == 0) { Log.w(TAG, "screenshot empty"); toast("This screen blocked capture"); }
        else {
            shots.add(png);
            Log.i(TAG, "screenshot attached " + shots.size() + " bytes=" + png.length);
            toast("Screenshot attached (" + shots.size() + "/" + MAX_SHOTS + ")");
        }
        pushState();
        if (finishAfterShot) { finishAfterShot = false; finish(); }
    }

    /** A capture in flight is dropped (take cancelled or a new one started): the orb is shown again at once. */
    private void dropShot() {
        if (!shotPending) return;
        shotToken++;
        shotPending = false;
        overlaysVisible(true);
    }

    private void finish() {
        if (!listening) return;
        if (shotPending) { finishAfterShot = true; return; } // the screenshot being taken rides along
        if (paused && recorder != null) try { recorder.resume(); } catch (IllegalStateException ignored) { }
        // Still a take for the updater until the outbox holds it: an install landing between stop and save loses it.
        saving.incrementAndGet();
        try { finishIntoOutbox(); } finally { saving.decrementAndGet(); }
    }

    private void finishIntoOutbox() {
        listening = false; paused = false; micLost = false;
        main.removeCallbacks(meter);
        main.removeCallbacks(qaAutoFinish);
        NoteRecorder.Take r = recorder;
        recorder = null;
        File f = r == null ? null : r.stop();
        final String take = takeId, event = meetingEvent;
        takeId = null; meetingEvent = "";
        final boolean dict = dictating;
        List<byte[]> attach = new ArrayList<>(shots);
        shots.clear();
        // Only what the owner saw on the chip rides along: a take finished before the chip showed sends no packet.
        final org.json.JSONObject screenContext = dict || !chipReady ? null : context;
        final byte[] screenShot = contextShot;
        dropContext();
        setExpanded(false);
        startForegroundSafe(false);
        if (f == null) {
            endLoan("empty", event, "cancelled", "Nothing was recorded");
            toast("Didn’t catch anything");
            dictating = false;
            pushState();
            return;
        }
        try {
            // Saved on the phone before any network call. That custody (not words or a reply) hands the mic back.
            // The marker moves on before the outbox can (its notes — words, sent, failed — always come later).
            if (!event.isEmpty()) ai.wizards.os.mizel.MeetingLoans.note(this, event, ai.wizards.os.mizel.MeetingLoans.obj(
                    "event", dict ? "captured" : "queued", "voiceTakeId", take, "deliveryKey", dict ? null : take));
            outbox.enqueueRecording(f, dict ? EverywhereOutbox.SRC_DICTATION : EverywhereOutbox.SRC_EVERYWHERE, attach, null, false, take, event, screenContext, screenShot);
            endLoan("stopped");
            buzz(20);
            if (!dict) toast(attach.isEmpty() ? "Sending to Wizard…" : "Sending to Wizard with " + attach.size() + " screenshot" + (attach.size() == 1 ? "" : "s") + "…");
        } catch (Exception e) {
            Log.e(TAG, "could not keep the recording", e);
            endLoan("save_failed", event, "failed", "The recording could not be saved on the phone");
            toast("Couldn’t save that recording");
        }
        dictating = false;
        pushState();
        syncBubble();
    }

    private void discard() {
        dropShot();
        listening = false; paused = false; dictating = false; finishAfterShot = false; micLost = false;
        main.removeCallbacks(meter);
        main.removeCallbacks(qaAutoFinish);
        dropRecorder();
        String event = meetingEvent;
        takeId = null; meetingEvent = "";
        endLoan("cancelled", event, "cancelled", null);
        shots.clear();
        dropContext();
        if (lp != null) setExpanded(false);
        startForegroundSafe(false);
        pushState();
    }

    /* ------------------------------------------------------------------ meeting microphone loan */

    private ai.wizards.os.mizel.MicLoan loan;
    private String takeId;
    /** The meeting interruption this take belongs to; outlives the loan (mic loss returns the mic early). */
    private String meetingEvent = "";

    /** Give the microphone back (to the meeting when it lent it). Idempotent. */
    private void returnLoan(String outcome) {
        ai.wizards.os.mizel.MicLoan l = loan;
        loan = null;
        if (l == null) return;
        ai.wizards.os.mizel.MeetingLoans.release(this, l, outcome);
    }

    private void endLoan(String outcome, String why) {
        String event = meetingEvent;
        meetingEvent = ""; takeId = null;
        endLoan(outcome, event, "cancelled", why);
    }

    /** Return the mic and close the transcript marker for a take that ended without being kept for sending. */
    private void endLoan(String outcome, String event, String status, String why) {
        returnLoan(outcome);
        if (event != null && !event.isEmpty() && status != null)
            ai.wizards.os.mizel.MeetingLoans.note(this, event, ai.wizards.os.mizel.MeetingLoans.obj("event", status, "error", why));
    }

    private void endLoan(String outcome) { returnLoan(outcome); }

    private void dropRecorder() {
        if (recorder == null) return;
        NoteRecorder.Take take = recorder;
        recorder = null;
        take.abandon();
    }

    /** Debug builds only: files/qa_next.m4a stands in for the emulator's missing microphone; used once. */
    private File qaAudio() {
        if (!ai.wizards.os.BuildConfig.DEBUG) return null;
        File f = new File(getFilesDir(), "qa_next.m4a");
        if (!f.isFile()) return null;
        File copy = new File(getCacheDir(), "everywhere-qa-" + SystemClock.elapsedRealtime() + ".m4a");
        return f.renameTo(copy) ? copy : null;
    }

    /* ------------------------------------------------------------------ outbox events */

    @Override
    public void onOutboxChanged() {
        // Empty/audio readiness notifications can originate on the outbox I/O executor.
        main.post(() -> {
            pushState();
            MainActivity.notifyUnsentChanged();
            clearFailed(this, outbox);
        });
    }

    @Override
    public void onFailed(EverywhereOutbox.Item it) {
        if (!canNotify(this)) toast("Not sent: " + it.error);
    }

    @Override
    public void onSent(EverywhereOutbox.Item it) {
        if (EverywhereOutbox.SRC_EVERYWHERE.equals(it.source)) toast("Sent to Wizard");
    }

    /** Voice typing: type the words where the cursor is; if no field takes them, they're on the clipboard. */
    @Override
    public void onDictated(EverywhereOutbox.Item it, String words) {
        // Archimedes Anywhere's path: reject decoder loops, run its clean-up, skip a duplicate, insert at the cursor.
        if (DictationCleanup.isLikelyRepetitionLoop(words)) {
            WizardKeyboardService.copyAsLatest(this, words.trim());
            toast("That came back garbled · copied instead of typed");
            Log.w(TAG, "dictation looked like a repetition loop chars=" + words.length());
            buzz(30);
            return;
        }
        String text = DictationCleanup.cleanTranscriptForInsertion(words);
        long now = System.currentTimeMillis();
        // One take types once (wizard-ux#2132): never a second time for the same take id, and a take that was being
        // typed when the app died goes to the clipboard on its retry, since its words may already be in the field.
        InsertPolicy.Take once = InsertPolicy.forTake(typedTakes.contains(it.id), it.typedBefore);
        if (once == InsertPolicy.Take.SKIP) { Log.i(TAG, "dictation take already typed " + it.id); return; }
        if (once == InsertPolicy.Take.COPY) {
            WizardKeyboardService.copyAsLatest(this, text.trim());
            toast("Copied · check the field before pasting, it may already hold these words");
            Log.i(TAG, "dictation retry copied, not retyped " + it.id);
            return;
        }
        if (text.equals(lastInserted) && now - lastInsertAt < 2500L) { Log.i(TAG, "dictation duplicate skipped"); return; }
        boolean fresh = now - it.createdAt < 3 * 60_000L;
        WizardKeyboardService k = WizardKeyboardService.get();
        boolean typed = fresh && k != null && k.insertText(text);
        if (typed) { lastInserted = text; lastInsertAt = now; rememberTyped(it.id); }
        else {
            WizardKeyboardService.copyAsLatest(this, text.trim());
            toast(k == null ? "Copied · turn on Accessibility → WizardOS to type it for you" : "Copied · paste it where you want it");
        }
        Log.i(TAG, "dictation " + (typed ? "typed" : "copied") + " chars=" + text.length());
        if (it.meetingEvent != null && !it.meetingEvent.isEmpty())
            ai.wizards.os.mizel.MeetingLoans.note(this, it.meetingEvent, ai.wizards.os.mizel.MeetingLoans.obj(
                    "event", "local", "kind", "dictation", "text", text, "inserted", typed ? "typed" : "copied"));
        buzz(typed ? 18 : 30);
    }

    private String lastInserted = "";
    private long lastInsertAt;
    /** Ids of the takes typed in this run, newest 32. */
    private final java.util.LinkedHashSet<String> typedTakes = new java.util.LinkedHashSet<>();

    private void rememberTyped(String id) {
        if (id == null) return;
        typedTakes.add(id);
        while (typedTakes.size() > 32) { String first = typedTakes.iterator().next(); typedTakes.remove(first); }
    }

    /* ------------------------------------------------------------------ util */

    private void toast(String s) { main.post(() -> Toast.makeText(this, s, Toast.LENGTH_SHORT).show()); }

    private void buzz(int ms) {
        Vibrator v = getSystemService(Vibrator.class);
        if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
    }

    /** "Retry" on a Not-sent notification: works whether or not the floating orb is switched on. */
    public static final class RetryReceiver extends android.content.BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            EverywhereOutbox ob = EverywhereOutbox.get(c);
            ob.retry("*");
            c.getSystemService(NotificationManager.class).cancel(N_UNSENT);
        }
    }

    static String quote(String s) { return JSONObject.quote(s == null ? "" : s); }
}
