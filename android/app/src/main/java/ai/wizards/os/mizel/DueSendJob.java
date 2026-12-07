package ai.wizards.os.mizel;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.PowerManager;
import android.util.Log;

import java.io.IOException;
import java.security.SecureRandom;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import ai.wizards.os.device.Http;

/**
 * Runs {@link DueSend} on the phone with WizardOS closed or the phone locked (humanitylabs-org/wizard-recorder#51).
 *
 * When it runs:
 *  - each background read of the Notifications app (the 30 s loop, every wake-up of the push line to the box, the
 *    15-minute job after a kill): {@link #kick}, at most once per {@link #MIN_GAP_MS};
 *  - after a recording on this phone is stopped, or when a pass finds one due that came from another device: this
 *    job, every minute for {@link #WATCH_MS} (Android runs it in Doze's maintenance windows too), so a recording
 *    goes out within about two minutes of becoming ready with the phone in a pocket.
 * While WizardOS is on screen the shell's Ready extension sends them; the server's lease keeps the two apart.
 *
 * The rest of the issue lives in Recorder itself (humanitylabs-org/wizard-recorder#55): a recording still unsent after
 * 10 minutes (a phone that never woke, a send that keeps failing) gets ONE notification from Recorder's live service
 * through the Notifications app, "Meeting ready to send to Private agent", which this app already shows (AppNotify,
 * channel per app) and whose tap opens Recorder at ?send=<id> to send it at once. A recording made on a desktop with
 * no Wizard window open is sent from here: every pass reads the whole due list, whichever device recorded it.
 * Where the screen runs: see {@link DueSend#LIVE_BASES} (a box with a host /mizel-live/ service has no live service
 * in its Recorder app, as on the box this issue came from, so there only the host one answers a due list).
 */
public class DueSendJob extends JobService {
    static final String TAG = "WizardDueSend";
    static final int JOB_ID = 0x4d5a03;
    static final long MIN_GAP_MS = 25_000L, IDLE_GAP_MS = 2 * 60_000L, NO_RECORDER_GAP_MS = 15 * 60_000L;
    static final long EVERY_MS = 60_000L;
    static final long WATCH_MS = 60 * 60_000L;
    static final long AUTO_WATCH_MS = 2 * 60 * 60_000L;
    private static final String PREFS = "wizard_due_send";
    private static final ExecutorService ONE = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);
    private static volatile long last, nextGap = MIN_GAP_MS;

    private static SharedPreferences prefs(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** A recording on this phone was stopped: look every minute for the next WATCH_MS. */
    public static void watch(Context c) {
        prefs(c).edit().putLong("watchUntil", System.currentTimeMillis() + WATCH_MS).apply();
        schedule(c, EVERY_MS);
    }

    static void schedule(Context c, long delayMs) {
        try {
            JobScheduler js = c.getSystemService(JobScheduler.class);
            if (js == null) return;
            js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, DueSendJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(delayMs)
                    .setOverrideDeadline(delayMs + 2 * EVERY_MS)
                    .build());
        } catch (RuntimeException e) { Log.w(TAG, "could not schedule", e); }
    }

    /** One pass off the caller's thread, unless one ran moments ago or is running. The gap grows when nothing is due
     *  ({@link #IDLE_GAP_MS}) or this Wizard has no Recorder ({@link #NO_RECORDER_GAP_MS}), unless a watch is on. */
    public static void kick(Context c) {
        final Context app = c.getApplicationContext();
        long now = System.currentTimeMillis();
        long gap = now < prefs(app).getLong("watchUntil", 0) ? MIN_GAP_MS : nextGap;
        if (now - last < gap || !RUNNING.compareAndSet(false, true)) return;
        try { ONE.execute(() -> { try { runOnce(app); } finally { RUNNING.set(false); } }); }
        catch (RuntimeException e) { RUNNING.set(false); }
    }

    /** One pass now, on this thread (network: never the main thread). True when something is still due. */
    static boolean runOnce(Context c) {
        last = System.currentTimeMillis();
        PowerManager pm = c.getSystemService(PowerManager.class);
        PowerManager.WakeLock wl = pm == null ? null : pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wizard:due-send");
        if (wl != null) wl.acquire(90_000L);
        try {
            final String origin = MizelConfig.origin(c);
            DueSend.Pass p = DueSend.pump((method, path, body, headers) -> {
                try { return Http.json(method, origin + path, origin, DueSend.bytes(body), body == null ? null : "application/json", headers); }
                catch (Http.Error e) { throw new DueSend.Failure(e.status, e.getMessage(), e.body); }
            }, System.currentTimeMillis(), new SecureRandom());
            if (p.sent > 0 || p.failed > 0) Log.i(TAG, "sent " + p.sent + ", failed " + p.failed);
            boolean waiting = p.recorder && p.waiting && p.sent == 0;
            nextGap = !p.recorder ? NO_RECORDER_GAP_MS : p.waiting ? MIN_GAP_MS : IDLE_GAP_MS;
            // Something is due that this phone didn't record (made on a desktop, say): watch it too, once per AUTO_WATCH_MS.
            SharedPreferences sp = prefs(c);
            long now = System.currentTimeMillis();
            if (waiting && now > sp.getLong("watchUntil", 0) && now - sp.getLong("autoWatchAt", 0) > AUTO_WATCH_MS) {
                sp.edit().putLong("autoWatchAt", now).apply();
                watch(c);
            }
            return waiting;
        } finally {
            if (wl != null && wl.isHeld()) wl.release();
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        final Context app = getApplicationContext();
        new Thread(() -> {
            if (RUNNING.compareAndSet(false, true)) {
                try { runOnce(app); } finally { RUNNING.set(false); }
            }
            jobFinished(params, false);
            if (System.currentTimeMillis() < prefs(app).getLong("watchUntil", 0)) schedule(app, EVERY_MS);
        }, "wizard-due-send").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return false; } // the pass finishes on its own and schedules the next
}
