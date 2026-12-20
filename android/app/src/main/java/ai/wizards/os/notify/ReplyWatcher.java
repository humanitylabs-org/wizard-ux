package ai.wizards.os.notify;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.net.URLEncoder;

import ai.wizards.os.MainActivity;
import ai.wizards.os.device.AppState;
import ai.wizards.os.device.Http;

/**
 * Reply-ready notifications for any chat James started or answered from WizardOS (gap #21).
 * The page reports each accepted send (session + run). This polls the run until it settles and, if WizardOS is
 * not on screen, posts the configured wizard name with the start of the answer; a tap opens that thread in the app.
 * Polls in-process every few seconds while the app lives, with a JobScheduler job as the backstop after a kill.
 */
public final class ReplyWatcher {
    static final String TAG = "WizardReplies";
    public static final String CH = "chat-replies";
    static final int JOB_ID = 7401, N_BASE = 7500;
    static final long MAX_AGE = 6 * 3600_000L;
    /** Boomerang returns (wzb_<schedule id>) can be weeks out; the scheduler answers 404 once one is cancelled. */
    static final long BOOMERANG_MAX_AGE = 400L * 86_400_000L;
    static boolean boomerang(String run) { return run != null && run.startsWith("wzb_"); }
    private static final Object LOCK = new Object();
    private static Handler loop;

    private ReplyWatcher() {}

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reply-watch", Context.MODE_PRIVATE); }

    static JSONArray list(Context c) {
        try { return new JSONArray(prefs(c).getString("w", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static void save(Context c, JSONArray a) { prefs(c).edit().putString("w", a.toString()).apply(); }

    public static int count(Context c) { synchronized (LOCK) { return list(c).length(); } }

    public static void watch(Context c, String session, String run, String title) { watch(c, session, run, title, 0); }

    /** dueAt: a Snooze's return time in ms (0 = unknown), so it is not read before anything can have come back. */
    public static void watch(Context c, String session, String run, String title, long dueAt) {
        if (session == null || session.isEmpty() || run == null || run.isEmpty()) return;
        Context app = c.getApplicationContext();
        synchronized (LOCK) {
            JSONArray a = list(app), out = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                // The newest run per thread wins; a Boomerang and a reply on the same thread are watched side by side.
                if (o != null && !(session.equals(o.optString("s")) && boomerang(run) == boomerang(o.optString("r")))) out.put(o);
            }
            try {
                out.put(new JSONObject().put("s", session).put("r", run).put("t", title == null ? "" : title)
                        .put("at", System.currentTimeMillis()).put("asked", false).put("due", Math.max(0, dueAt)));
            } catch (JSONException ignored) { }
            save(app, out);
        }
        Log.i(TAG, "watch " + session + " run=" + run);
        kick(app);
    }

    /** Extra carried by every per-thread notification (reply watcher + Wizard Everywhere) so it can be found again. */
    public static final String EXTRA_THREAD = "wos.thread";

    public static Bundle threadExtras(String session) {
        Bundle b = new Bundle();
        if (session != null) b.putString(EXTRA_THREAD, session);
        return b;
    }

    /** Extra carried by an app's note: the page on this Wizard a tap opens, so reading that page clears it (Messenger issue 928). */
    public static final String EXTRA_LINK = "wos.link";

    public static Bundle linkExtras(String link) {
        Bundle b = new Bundle();
        if (link != null && !link.isEmpty()) b.putString(EXTRA_LINK, link);
        return b;
    }

    /** Thread notifications on the shade right now, as [{"s": session, "at": postedAtMillis}]. */
    public static String active(Context c) {
        JSONArray out = new JSONArray();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return "[]";
        try {
            for (StatusBarNotification sbn : nm.getActiveNotifications()) {
                String s = sbn.getNotification().extras.getString(EXTRA_THREAD);
                if (s == null || s.isEmpty()) continue;
                out.put(new JSONObject().put("s", s).put("at", sbn.getPostTime()));
            }
        } catch (RuntimeException | JSONException e) { Log.w(TAG, "active: " + e); }
        return out.toString();
    }

    /** The thread was read in Wizard (any route, any surface): its notifications have done their job. Also takes a
     *  page link (an app's note, {@link #EXTRA_LINK}): the owner read that page in its app. */
    public static int clearThread(Context c, String session) {
        if (session == null || session.isEmpty()) return 0;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return 0;
        int n = 0;
        try {
            for (StatusBarNotification sbn : nm.getActiveNotifications()) {
                Bundle x = sbn.getNotification().extras;
                if (!session.equals(x.getString(EXTRA_THREAD)) && !session.equals(x.getString(EXTRA_LINK))) continue;
                nm.cancel(sbn.getTag(), sbn.getId());
                n++;
            }
        } catch (RuntimeException e) { Log.w(TAG, "clear: " + e); }
        if (n > 0) Log.i(TAG, "cleared " + n + " for " + session);
        return n;
    }

    /** WizardOS came to the front: the shell streams the same runs and nothing may be posted, so the poll rests
     *  (wizard-ux issue 2333). The backstop job stays scheduled; {@link #appBack} restarts the poll. */
    public static void appFront(Context c) {
        synchronized (LOCK) { if (loop != null) loop.removeCallbacksAndMessages(null); }
    }

    /** WizardOS left the screen: read every watch once now with front rules (a reply that came while the app was in
     *  front was on screen: it is settled without a notification), then poll on as in the background. */
    public static void appBack(Context c) { start(c.getApplicationContext(), ai.wizards.os.device.FrontPause.CATCH_UP_MS, true); }

    /** Start (or keep) the in-process poll and make sure the backstop job is scheduled. */
    public static void kick(Context c) { start(c.getApplicationContext(), 3000, false); }

    private static void start(Context app, long first, boolean catchUp) {
        if (count(app) == 0) { cancelJob(app); return; }
        synchronized (LOCK) {
            if (loop == null) {
                HandlerThread t = new HandlerThread("wizard-replies");
                t.start();
                loop = new Handler(t.getLooper());
            }
            loop.removeCallbacksAndMessages(null);
            loop.postDelayed(new Runnable() {
                boolean quiet = catchUp;
                @Override public void run() {
                    if (!ai.wizards.os.device.FrontPause.reads(AppState.front())) return; // in front: rests until appBack
                    pollOnce(app, quiet);
                    quiet = false;
                    long wait = soonest(app);
                    if (wait >= 0) loop.postDelayed(this, ReplyPolicy.nextDelay(wait));
                }
            }, first);
        }
        scheduleJob(app);
    }

    /** When each watch was last read in this process (key session + run); a new process reads each once. */
    private static final java.util.Map<String, Long> LAST = new java.util.HashMap<>();

    private static long lastPoll(String s, String r) { synchronized (LAST) { Long t = LAST.get(s + "\n" + r); return t == null ? 0 : t; } }

    /** catchUp: read it now whatever its last read was (only a Snooze before its return time still waits). */
    private static long waitOf(JSONObject w, long now, boolean catchUp) {
        String s = w.optString("s"), r = w.optString("r");
        return ReplyPolicy.waitMs(boomerang(r), w.optBoolean("asked"), w.optLong("at"), w.optLong("due"), catchUp ? 0 : lastPoll(s, r), now);
    }

    /** Ms until the next watch wants a read; -1 when nothing is watched. */
    static long soonest(Context c) {
        JSONArray a;
        synchronized (LOCK) { a = list(c); }
        long now = System.currentTimeMillis(), best = -1;
        for (int i = 0; i < a.length(); i++) {
            JSONObject w = a.optJSONObject(i);
            if (w == null) continue;
            long t = waitOf(w, now, false);
            if (best < 0 || t < best) best = t;
        }
        return best;
    }

    static void scheduleJob(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        // The backstop after a kill waits as long as the soonest watch allows (a far Snooze: hours, not 15 minutes).
        long now = System.currentTimeMillis(), wait = Math.max(60_000, Math.min(6 * ReplyPolicy.MAX_WAIT, soonest(c)));
        // A pending job stays unless a newer watch wants a read sooner than it would run (a reply after a far Snooze).
        if (js.getPendingJob(JOB_ID) != null && prefs(c).getLong("jobAt", 0) <= now + wait + 60_000) return;
        prefs(c).edit().putLong("jobAt", now + wait).apply();
        JobInfo j = new JobInfo.Builder(JOB_ID, new ComponentName(c, ReplyJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(wait)
                .setOverrideDeadline(wait + 15 * 60_000)
                .build();
        try { js.schedule(j); } catch (RuntimeException e) { Log.w(TAG, "job: " + e); }
    }

    static void cancelJob(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js != null) js.cancel(JOB_ID);
    }

    /** One pass over every watched run. Network: call off the main thread. */
    static void pollOnce(Context c) { pollOnce(c, false); }

    /** quiet: the catch-up right after WizardOS left the screen; every watch is read and nothing is posted, as what
     *  settled meanwhile was on screen (the same rule the front reads applied before wizard-ux issue 2333). */
    static void pollOnce(Context c, boolean quiet) {
        JSONArray a;
        synchronized (LOCK) { a = list(c); }
        if (a.length() == 0) return;
        String origin = AppState.origin(c);
        long now = System.currentTimeMillis();
        for (int i = 0; i < a.length(); i++) {
            JSONObject w = a.optJSONObject(i);
            if (w == null) continue;
            String s = w.optString("s"), r = w.optString("r");
            if (now - w.optLong("at") > (boomerang(r) ? BOOMERANG_MAX_AGE : MAX_AGE)) { drop(c, s, r); continue; }
            if (waitOf(w, now, quiet) > 1000) continue; // not due yet: no network read, no wake-up
            synchronized (LAST) { LAST.put(s + "\n" + r, now); }
            JSONObject run;
            try {
                run = Http.json("GET", origin + "/wizard/hermes/v1/runs/" + URLEncoder.encode(r, "UTF-8"), origin, null, null);
            } catch (Http.Error e) {
                if (e.status == 404) drop(c, s, r);
                continue;
            } catch (IOException e) { continue; }
            String st = run.optString("status");
            String title = w.optString("t");
            if ("waiting_for_approval".equals(st) && !w.optBoolean("asked")) {
                mark(c, s, r);
                if (!quiet && !AppState.front()) post(c, s, title.isEmpty() ? "Waiting on you" : title, ai.wizards.os.device.WizardIdentity.approvalText(ai.wizards.os.device.WizardIdentity.name(c)));
            } else if (ReplyPolicy.settled(st)) {
                drop(c, s, r);
                String text = "completed".equals(st) ? ReplyPolicy.excerpt(run.optString("output", "")) : ReplyPolicy.ended(st);
                if (!quiet && !AppState.front()) post(c, s, title.isEmpty() ? ai.wizards.os.device.WizardIdentity.replyTitle(ai.wizards.os.device.WizardIdentity.name(c)) : title, text.isEmpty() ? "Reply ready" : text);
                Log.i(TAG, "settled " + s + " " + st + " front=" + AppState.front() + " quiet=" + quiet);
            }
        }
    }

    private static void drop(Context c, String s, String r) {
        synchronized (LOCK) {
            JSONArray a = list(c), out = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o != null && !(s.equals(o.optString("s")) && r.equals(o.optString("r")))) out.put(o);
            }
            save(c, out);
        }
    }

    private static void mark(Context c, String s, String r) {
        synchronized (LOCK) {
            JSONArray a = list(c);
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o != null && s.equals(o.optString("s")) && r.equals(o.optString("r"))) {
                    try { o.put("asked", true); } catch (JSONException ignored) { }
                }
            }
            save(c, a);
        }
    }

    static boolean canNotify(Context c) {
        return Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static void channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = nm.getNotificationChannel(CH);
        if (ch == null) ch = new NotificationChannel(CH, "Chat replies", NotificationManager.IMPORTANCE_DEFAULT);
        // Update existing installs too; preserve the channel id and user-selected notification settings.
        ch.setDescription(ai.wizards.os.device.WizardIdentity.channelDescription(ai.wizards.os.device.WizardIdentity.name(c)));
        nm.createNotificationChannel(ch);
    }

    static void post(Context c, String session, String title, String text) {
        if (!canNotify(c)) { Log.i(TAG, "notifications off; skipped " + session); return; }
        channel(c);
        Intent open = new Intent(c, MainActivity.class).setAction(MainActivity.ACTION_THREAD)
                .putExtra(MainActivity.EXTRA_THREAD, session)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int id = N_BASE + (session.hashCode() & 0x3ff);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(c, CH)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .addExtras(threadExtras(session))
                .build();
        c.getSystemService(NotificationManager.class).notify(id, n);
        Log.i(TAG, "notified " + session);
    }
}
