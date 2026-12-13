package ai.wizards.os.mizel;

import ai.wizards.os.audio.CaptureJournal;
import ai.wizards.os.audio.PcmTee;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.TimeZone;

import ai.wizards.os.MainActivity;
import ai.wizards.os.MicOwner;
import ai.wizards.os.ProcessExitLog;

/**
 * Mizel meeting recorder: a microphone foreground service that writes 5-second 16 kHz mono PCM16 WAV chunks to
 * filesDir/mizel/&lt;meetingId&gt;/me/&lt;seq&gt;.wav (temp file + rename) and hands each one to {@link MizelUploader}.
 * The journal (MizelStore) owns seq and media time, so a process death never loses or reuses a seq.
 *
 * Pause releases the microphone (AudioRecord stopped and released) and starts a 30-minute countdown; at zero the
 * meeting stops with reason pause_timeout. Stop queues {"final_seq":{"me":N},"reason":…}, which the uploader sends
 * only after every chunk up to N is acknowledged. After a process death the service never restarts the microphone
 * from the background (Android 14 forbids a background mic start). A meeting that was capturing when the process died
 * (or when a package update replaced it) becomes a durable pause in the same meeting: a visible Activity restart or a
 * direct notification tap continues it with the next seq and media time (wizard-ux#1724). A process-death pause nobody
 * resumes within the pause limit, or that can't restart (mic permission, foreground service refused), ends the meeting
 * with reason process_death and a visible notice; a user pause, a mic loan or a reboot ends it as before.
 */
public class MeetingRecorderService extends Service {
    static final String TAG = MizelHub.TAG;
    public static final String ACTION_START = "ai.wizards.os.mizel.START";
    private static final String ACTION_RESTORE = "ai.wizards.os.mizel.RESTORE_UPDATE";
    private static final int N_UPDATE_PAUSED = 7319, N_RESUMED = 7320;
    public static final String ACTION_PAUSE = "ai.wizards.os.mizel.PAUSE";
    public static final String ACTION_RESUME = "ai.wizards.os.mizel.RESUME";
    public static final String ACTION_STOP = "ai.wizards.os.mizel.STOP";
    static final String EXTRA_MEETING = "meetingId", EXTRA_REASON = "reason", EXTRA_REQ = "req";
    static final String CH_REC = "mizel", CH_ALERT = "mizel-alerts";
    static final int N_REC = 7303, N_ENDED_BASE = 7310; // distinct from orb recorder notification
    public static final String LIVE_PATH = "/mizel-live/#/m/";

    /** What the bridge and the notification read about the session in progress. */
    public static final class Live {
        public final String meetingId;
        public volatile boolean paused;
        public volatile long pausedAtWall;
        /** Committed samples (finished chunks) + samples in the chunk being written. */
        volatile long mediaSamples;
        volatile boolean stopping;

        Live(String id, long committed) { meetingId = id; mediaSamples = committed; }

        public long mediaMs() { return mediaSamples * 1000L / Wav.RATE; }
    }

    private static volatile Live live;
    private static volatile MeetingRecorderService instance;
    private static volatile MeetingBorrow borrow;

    public static Live live() { return live; }
    public static boolean serviceAlive() { return instance != null; }

    /** Bridge thread waits for actual pause/flush/release, never just a posted intent. */
    public static String beginBorrow(String eventId, String meetingId) { return beginBorrow(eventId, meetingId, true); }

    /**
     * Lend the meeting's microphone to one voice take. {@code tee}: the borrower records through NoteRecorder, which can
     * take a copy of the meeting's running stream (wizard-ux#2883): the meeting keeps recording, no gap. Otherwise (or
     * when the meeting is already paused) the meeting pauses for the take as before.
     */
    public static String beginBorrow(String eventId, String meetingId, boolean tee) {
        if (eventId == null || !eventId.matches("[A-Za-z0-9_-]{8,100}")) return "null";
        return onMain(() -> {
            MeetingRecorderService s = instance; Live l = live;
            if (s == null || l == null || !l.meetingId.equals(meetingId) || l.stopping) return "null";
            if (borrow != null && borrow.open()) return borrow.eventId.equals(eventId) ? s.borrowJson(borrow, "paused").toString() : "null";
            if (ai.wizards.os.recording.RecorderService.active() != null) return "null";
            if (tee && !l.paused && s.capture != null && MicOwner.heldBy(MicOwner.MEETING)) {
                MeetingBorrow b = new MeetingBorrow(eventId, meetingId, false, l.mediaMs(), System.currentTimeMillis(), true);
                if (!s.saveBorrow(b, "paused")) return "null";
                borrow = b;
                ai.wizards.os.audio.AudioRecordingGate.set("meeting-tee", true); // the mic stays on through the hand-over
                PcmTee.arm(eventId);
                MicOwner.release(MicOwner.MEETING); // the borrower holds the single lease; the meeting's capture runs on
                Log.i(TAG, "loan " + eventId + ": meeting " + meetingId + " keeps recording and shares its stream at media_ms=" + b.atMediaMs);
                // "paused" is the loan ABI v1 word for "lent" (older shells check it); "teed" says the meeting kept recording.
                return s.borrowJson(b, "paused").toString();
            }
            boolean wasPaused = l.paused;
            s.pause(0, false); // internal loan pause is not a user override
            if (!l.paused || s.capture != null || MicOwner.holder() != null) return "null";
            MeetingBorrow b = new MeetingBorrow(eventId, meetingId, wasPaused, l.mediaMs(), System.currentTimeMillis());
            if (!s.saveBorrow(b, "paused")) {
                // No request was admitted: restore only the pause we introduced.
                if (!wasPaused) s.resume(0);
                return "null";
            }
            borrow = b;
            return s.borrowJson(b, "paused").toString();
        });
    }

    /** Whether loan {@code eventId} shares the meeting's running stream (the meeting did not pause). */
    public static boolean lentStream(String eventId) {
        MeetingBorrow b = borrow;
        return b != null && b.teed && b.eventId.equals(eventId);
    }

    public static boolean permitsBorrow(String eventId) {
        MeetingBorrow b = borrow; Live l = live;
        return b != null && l != null && b.permits(eventId, l.meetingId, !l.stopping && (l.paused || b.teed), MicOwner.holder() == null);
    }

    public static boolean bindBorrow(String eventId, String takeId) {
        MeetingRecorderService s = instance; MeetingBorrow b = borrow;
        return s != null && b != null && b.bind(eventId, takeId) && s.saveBorrow(b, "capturing");
    }

    /** File closure/release happens before this call. No upload/STT/assistant wait. */
    public static String endBorrow(String eventId, String outcome) {
        return onMain(() -> {
            MeetingRecorderService s = instance; MeetingBorrow b = borrow; Live l = live;
            if (s == null || b == null || !b.eventId.equals(eventId)) return "null";
            if (b.open() && (ai.wizards.os.recording.RecorderService.active() != null || MicOwner.holder() != null)) return "null";
            if (b.open()) {
                b.outcome = outcome;
                if (!s.saveBorrow(b, outcome)) return "null";
                b.close(eventId);
                if (b.teed) s.endTee(b);
                // Notification Stop and pre-existing manual Pause always win.
                else if (b.shouldResume() && l != null && l.meetingId.equals(b.meetingId) && l.paused && !l.stopping) s.resume(0);
            }
            String status = live != null && live.meetingId.equals(b.meetingId) ? (live.paused ? "paused" : "recording") : "stopped";
            s.saveBorrow(b, status);
            return s.borrowJson(b, status).toString();
        });
    }

    /** A shared-stream loan is over: the meeting, still recording, takes its lease back. */
    private void endTee(MeetingBorrow b) {
        PcmTee.disarm(b.eventId);
        Live l = live;
        if (l != null && l.meetingId.equals(b.meetingId) && !l.paused && !l.stopping && capture != null && !MicOwner.tryAcquire(MicOwner.MEETING))
            Log.w(TAG, "loan " + b.eventId + " ended but the mic lease is held by " + MicOwner.holder());
        ai.wizards.os.audio.AudioRecordingGate.set("meeting-tee", false);
        Log.i(TAG, "loan " + b.eventId + " ended; meeting " + b.meetingId + (l != null && !l.paused ? " recorded throughout" : " is " + (l == null ? "stopped" : "paused")));
    }

    private org.json.JSONObject borrowJson(MeetingBorrow b, String status) {
        org.json.JSONObject o = new org.json.JSONObject();
        try { o.put("id", b.eventId).put("meetingId", b.meetingId).put("voiceTakeId", b.take())
            .put("atMediaMs", b.atMediaMs).put("pausedAt", b.pausedAt).put("pausedByHandoff", b.shouldResume()).put("userPaused", b.userPaused())
            .put("status", status).put("outcome", b.outcome).put("open", b.open()).put("teed", b.teed); } catch (org.json.JSONException ignored) { }
        return o;
    }
    private boolean saveBorrow(MeetingBorrow b, String status) {
        return writeReceipt(this, b.eventId, borrowJson(b, status));
    }

    /* Loan receipts ("meeting-handoffs-v1", one JSON string per interruption). The loan's own fields come from
     * borrowJson; a native borrower adds what the meeting transcript shows (source, kind, words, thread) with
     * annotate(). Every write bumps "rev"; native rows are posted to the meeting by MeetingEventSync until the
     * server confirms that revision ("acked"). One store, no parallel journal. */
    public static final String RECEIPTS = "meeting-handoffs-v1";
    private static final Object RECEIPT_LOCK = new Object();

    /** Merge {@code patch} into the stored receipt (JSONObject.NULL deletes a key) and bump its revision. */
    public static boolean writeReceipt(Context c, String eventId, org.json.JSONObject patch) {
        if (c == null || eventId == null || eventId.isEmpty()) return false;
        boolean ok, sync;
        synchronized (RECEIPT_LOCK) {
            android.content.SharedPreferences p = c.getSharedPreferences(RECEIPTS, MODE_PRIVATE);
            org.json.JSONObject cur = readReceipt(p, eventId);
            org.json.JSONObject next = MeetingEventProjection.merge(cur, patch);
            try { next.put("rev", cur.optLong("rev", 0) + 1); } catch (org.json.JSONException ignored) { }
            ok = p.edit().putString(eventId, next.toString()).commit();
            sync = ok && next.has("source");
        }
        if (sync) MeetingEventSync.kick(c);
        return ok;
    }

    /** A native borrower's notes for the transcript marker (words typed, thread, failure, ...). */
    public static boolean annotate(Context c, String eventId, org.json.JSONObject patch) {
        return writeReceipt(c, eventId, patch);
    }

    /** The server has this revision: remember it without bumping the revision. */
    static void markAcked(Context c, String eventId, long rev) {
        synchronized (RECEIPT_LOCK) {
            android.content.SharedPreferences p = c.getSharedPreferences(RECEIPTS, MODE_PRIVATE);
            org.json.JSONObject cur = readReceipt(p, eventId);
            if (cur.optLong("rev", 0) != rev) return; // changed meanwhile: the next pass posts the newer one
            try { cur.put("acked", rev); } catch (org.json.JSONException ignored) { }
            p.edit().putString(eventId, cur.toString()).commit();
        }
    }

    public static java.util.List<org.json.JSONObject> receipts(Context c) {
        java.util.List<org.json.JSONObject> out = new java.util.ArrayList<>();
        synchronized (RECEIPT_LOCK) {
            android.content.SharedPreferences p = c.getSharedPreferences(RECEIPTS, MODE_PRIVATE);
            for (String k : p.getAll().keySet()) out.add(readReceipt(p, k));
        }
        return out;
    }

    private static org.json.JSONObject readReceipt(android.content.SharedPreferences p, String eventId) {
        try { Object v = p.getAll().get(eventId); return v instanceof String ? new org.json.JSONObject((String) v) : new org.json.JSONObject(); }
        catch (org.json.JSONException e) { return new org.json.JSONObject(); }
    }
    private static String onMain(java.util.concurrent.Callable<String> work) {
        if (Looper.myLooper() == Looper.getMainLooper()) { try { return work.call(); } catch (Exception e) { return "null"; } }
        java.util.concurrent.FutureTask<String> task = new java.util.concurrent.FutureTask<>(work);
        new Handler(Looper.getMainLooper()).post(task);
        try { return task.get(12, java.util.concurrent.TimeUnit.SECONDS); }
        catch (Exception e) { task.cancel(false); return "null"; } // ambiguous failure never grants a mic lease
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private MizelStore store;
    private MizelUploader uploader;
    private Capture capture;
    private PowerManager.WakeLock wake;
    private long drainDeadline;
    private int drainLastPending = -1;

    /* ------------------------------------------------------------------ entry points */

    /** Whether a durably paused meeting is waiting for an update/open. */
    public static boolean updatePending(Context c) {
        for (MizelJournal j : MizelHub.store(c).all()) if (MizelUpdatePolicy.pending(j)) return true;
        return false;
    }

    /** Updater IO thread waits until the last WAV and the resume intent are durably stored. */
    public static boolean prepareForUpdate() {
        return "ok".equals(onMain(() -> {
            MeetingRecorderService s = instance; Live l = live;
            if (s == null || l == null || l.stopping) return "no";
            if (MizelUpdatePolicy.pending(s.store.snapshot(l.meetingId))) return "ok";
            // A user's pause or a mic loan must never become an automatic restart.
            if (l.paused || (borrow != null && borrow.open())) return "no";
            if (!s.stopCapture()) return "no";
            long now = System.currentTimeMillis();
            if (!s.store.pauseForUpdate(l.meetingId, ai.wizards.os.BuildConfig.VERSION_CODE, MizelConfig.origin(s), now)) {
                s.startCapture(l); // failed custody => refuse installation, keep the current take
                return "no";
            }
            l.paused = true; l.pausedAtWall = now;
            s.main.removeCallbacks(s.pauseTimeout);
            MicOwner.release(MicOwner.MEETING); s.releaseWake();
            s.refreshNotification(true);
            notifyUpdatePaused(s, l.meetingId);
            MizelHub.pushState(s);
            s.uploader.kick();
            return "ok";
        }));
    }

    /** Both existing replacement receivers call this; deliberately no background mic/FGS start. */
    public static void afterPackageReplaced(Context c) {
        if (live != null) return; // the other receiver may already have reopened the visible Activity
        MizelStore store = MizelHub.store(c);
        synchronized (store) {
            for (MizelJournal j : store.all()) {
                // Legacy journals have no version/origin; an actual replacement broadcast can migrate an open take.
                if (j.recording && !j.paused && j.stopReason == null && !j.stopSent)
                    store.pauseForUpdate(j.meetingId, j.captureVersion, j.uploadOrigin == null || j.uploadOrigin.isEmpty()
                            ? MizelConfig.origin(c) : j.uploadOrigin, System.currentTimeMillis());
            }
        }
        recover(c);
    }

    /** Called only by a resumed visible Activity, including a direct notification Activity PendingIntent. */
    public static void resumeUpdateFromActivity(android.app.Activity a) {
        // On a cold start the store opens off the UI thread first (wizard-ux#1769). The microphone only comes back
        // while WizardOS is still in front then; otherwise the paused notice stays for a tap.
        MizelHub.whenLoaded(a, () -> {
            if (!a.isFinishing() && !a.isDestroyed() && ai.wizards.os.device.AppState.front()) resumeUpdate(a);
            else resumeAfterFailedUpdate(a.getApplicationContext());
        });
    }

    /** {@link #recover(Context)} from an Activity start: the store and exit records load off the UI thread first. */
    public static void recoverFromActivity(android.app.Activity a) {
        Context c = a.getApplicationContext();
        MizelHub.whenLoaded(c, () -> recover(c));
    }

    /** Installation never took custody: resume only while visible, otherwise keep the tap-to-resume notice. */
    public static void resumeAfterFailedUpdate(Context c) {
        onMain(() -> {
            if (ai.wizards.os.device.AppState.front()) resumeUpdate(c);
            else for (MizelJournal j : MizelHub.store(c).all())
                if (MizelUpdatePolicy.pending(j)) notifyUpdatePaused(c, j.meetingId);
            return "ok";
        });
    }

    private static void resumeUpdate(Context a) {
        recover(a);
        for (MizelJournal j : MizelHub.store(a).all()) {
            if (!MizelUpdatePolicy.canResume(j, MizelConfig.origin(a))) continue;
            if (live != null && (!live.meetingId.equals(j.meetingId) || !live.paused)) return;
            String refuse = canStart(a);
            if (refuse != null) {
                // Without the microphone permission a process-death pause can never continue: end it visibly now.
                if (MizelProtocol.E_MIC_PERMISSION.equals(refuse) && MizelUpdatePolicy.afterProcessDeath(j))
                    endAfterDeath(a, j.meetingId, "Microphone permission is off, so it could not continue.");
                else notifyUpdatePaused(a, j.meetingId);
                return;
            }
            send(a, ACTION_RESTORE, j.meetingId, null, 0, true);
            return;
        }
    }

    /** A process-death pause that can't continue ends here: queue /stop (process_death) and tell the owner why. */
    static void endAfterDeath(Context ctx, String id, String why) {
        Context c = ctx.getApplicationContext();
        MizelStore s = MizelHub.store(c);
        long endedAt;
        synchronized (s) {
            if (!MizelUpdatePolicy.afterProcessDeath(s.snapshot(id))) return;
            endedAt = s.recover(id, System.currentTimeMillis());
        }
        Log.w(TAG, "process-death pause of " + id + " ended: " + why);
        c.getSystemService(NotificationManager.class).cancel(N_UPDATE_PAUSED);
        notifyEnded(c, id, endedAt, why);
        MizelUploader.get(c).kick();
        MizelUploadJob.schedule(c);
        MizelHub.pushState(c);
    }

    private void restoreUpdate(String id, int req) {
        if (live != null && !live.meetingId.equals(id)) { refuseStart(req, MizelProtocol.E_BUSY_OTHER); return; }
        if (live != null && !live.paused) { foreground(); return; } // duplicate Activity delivery
        MizelJournal j = store.updateResumeSnapshot(id, MizelConfig.origin(this), System.currentTimeMillis());
        if (j == null || canStart(this) != null) { refuseStart(req, MizelProtocol.E_START_FAILED); return; }
        boolean created = live == null;
        if (created) { live = new Live(id, j.mediaSamples); live.paused = true; live.pausedAtWall = j.pausedAt; }
        if (!foreground()) {
            if (created) live = null;
            if (MizelUpdatePolicy.afterProcessDeath(j)) endAfterDeath(this, id, "Android did not let the recorder restart.");
            else notifyUpdatePaused(this, id);
            stopSelf(); return;
        }
        resume(req);
        if (created && live != null && live.paused) {
            live = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf();
            notifyUpdatePaused(this, id);
        } else if (created) main.post(ticker);
    }

    public static void stopUpdatePaused(Context c, String id, String source) {
        MizelStore s = MizelHub.store(c);
        synchronized (s) {
            if (!MizelUpdatePolicy.pending(s.snapshot(id))) return;
            s.requestStop(id, MizelPolicy.stopWhy(MizelPolicy.REASON_USER, source), System.currentTimeMillis());
        }
        Log.i(TAG, "stop " + id + " while paused for an update (source=" + source + ")");
        c.getSystemService(NotificationManager.class).cancel(N_UPDATE_PAUSED);
        MizelUploadJob.schedule(c);
        MizelHub.pushState(c);
    }

    private static void notifyUpdatePaused(Context c, String id) {
        channels(c);
        MizelJournal j = MizelHub.store(c).snapshot(id);
        String title = "Recording paused for the app update", text = "Tap to resume the same meeting",
                big = "Recording paused for the app update — tap to resume the same meeting.";
        if (MizelUpdatePolicy.afterProcessDeath(j)) {
            String ends = MizelPolicy.clock(j.pausedAt + MizelConfig.pauseTimeoutMs(c), TimeZone.getDefault());
            String why = ProcessExitLog.plainName(j.exitReason);
            title = "Recording stopped when the app was closed";
            text = "Tap to resume the same meeting";
            big = "Android closed WizardOS" + (why.isEmpty() ? "" : " (" + why + ")") + " during the meeting. Tap to resume the same meeting; "
                    + "if you don't, it ends at " + ends + " and everything recorded is kept.";
        }
        Notification n = new Notification.Builder(c, CH_ALERT)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(big))
                .setCategory(Notification.CATEGORY_REMINDER).setOnlyAlertOnce(true)
                .setContentIntent(openMeeting(c, id, 6)).setAutoCancel(true).build();
        try { c.getSystemService(NotificationManager.class).notify(N_UPDATE_PAUSED, n); }
        catch (RuntimeException e) { Log.w(TAG, "could not post update pause notice", e); }
    }

    public static String canStart(Context c) {
        if (c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            return MizelProtocol.E_MIC_PERMISSION;
        // DeviceBridge's foreground voice/task recorder does not use the side-button MicOwner lease.
        if (ai.wizards.os.recording.RecorderService.active() != null) return MizelProtocol.E_MIC_BUSY;
        String h = MicOwner.holder();
        if (h != null && !MicOwner.MEETING.equals(h)) {
            Log.i(TAG, "start refused: mic held by " + h);
            Toast.makeText(c, MicOwner.reason(MicOwner.MEETING).replace("Finish that first.", "Finish that before recording a meeting."), Toast.LENGTH_LONG).show();
            return MizelProtocol.E_MIC_BUSY;
        }
        return null;
    }

    /**
     * Recovery mode (wizard-ux issue 1775): a meeting still recording in this process is paused like the owner's own
     * Pause (chunks kept, the notification offers Resume, the usual pause limit applies). Returns the paused meeting's
     * id, or null when nothing was recording.
     */
    public static String pauseForRecovery(Context c) {
        Live l = live;
        if (l == null || l.paused || instance == null) return null;
        Log.i(TAG, "recovery mode: pausing " + l.meetingId);
        send(c, ACTION_PAUSE, l.meetingId, null, 0, false);
        return l.meetingId;
    }

    /**
     * Start normally after recovery mode: what the start held back runs now (meeting recovery, the uploader), and the
     * meeting recovery mode paused ({@code pausedId}, may be null) records again if it is still that paused meeting.
     */
    public static void endRecovery(android.app.Activity a, String pausedId) {
        recoverFromActivity(a);
        MizelUploader.get(a).kick();
        Live l = live;
        if (pausedId == null || l == null || !l.paused || !l.meetingId.equals(pausedId)) return;
        Log.i(TAG, "recovery mode ended: resuming " + pausedId);
        send(a, ACTION_RESUME, pausedId, null, 0, false); // the service is running: a plain start from the visible app
    }

    static void send(Context c, String action, String meetingId, String reason, int req, boolean foreground) {
        Intent i = new Intent(c, MeetingRecorderService.class).setAction(action).putExtra(EXTRA_MEETING, meetingId).putExtra(EXTRA_REQ, req);
        if (reason != null) i.putExtra(EXTRA_REASON, reason);
        try {
            if (foreground) c.startForegroundService(i); else c.startService(i);
        } catch (RuntimeException e) {
            Log.w(TAG, "could not reach the recorder service", e);
            MizelHub.done(req, MizelProtocol.E_START_FAILED);
        }
    }

    /**
     * Handles any session the journal says was open when the process died. One that was capturing becomes a durable
     * pause in the same meeting (adopted chunk files, no /stop) that a visible Activity resumes; any other (paused by
     * the owner, a mic loan) is closed with reason process_death and a notice. Never restarts the microphone itself.
     * Safe to call from anywhere, any time.
     */
    public static void recover(Context ctx) { recover(ctx, true, false); }

    /** {@code scheduleJob} false from inside the upload job itself (rescheduling the running job would restart it). */
    static void recover(Context ctx, boolean scheduleJob) { recover(ctx, scheduleJob, false); }

    /** After a reboot the meeting is over: close what was open (an app-update pause still waits for its tap). */
    public static void recoverAfterReboot(Context ctx) { recover(ctx, true, true); }

    private static void recover(Context ctx, boolean scheduleJob, boolean reboot) {
        Context c = ctx.getApplicationContext();
        ProcessExitLog exits = ai.wizards.os.ProcessExits.refresh(c);
        if (live != null) return;
        MizelStore s = MizelHub.store(c);
        long limit = MizelConfig.pauseTimeoutMs(c);
        boolean any = false;
        long waitUntil = 0;
        synchronized (s) {
        for (MizelJournal j : s.all()) {
            if (!j.recording) continue;
            long now = System.currentTimeMillis();
            if (MizelUpdatePolicy.interruptedByUpdate(j, ai.wizards.os.BuildConfig.VERSION_CODE))
                s.pauseForUpdate(j.meetingId, j.captureVersion, j.uploadOrigin, now);
            MizelJournal snap = s.snapshot(j.meetingId);
            if (MizelUpdatePolicy.pending(snap) && !MizelUpdatePolicy.afterProcessDeath(snap)) {
                notifyUpdatePaused(c, j.meetingId);
                continue; // background jobs and either receiver must not queue /stop
            }
            if (!reboot && MizelUpdatePolicy.afterProcessDeath(snap) && !MizelUpdatePolicy.expiredAfterDeath(snap, now, limit)) {
                notifyUpdatePaused(c, j.meetingId); // still waiting for a visible Activity or a tap
                waitUntil = waitUntil == 0 ? snap.pausedAt + limit : Math.min(waitUntil, snap.pausedAt + limit);
                continue;
            }
            String exitReason = "";
            ProcessExitLog.Exit exit = exits.near(j.lastBeatAt);
            if (exit != null) exitReason = exit.reasonName();
            if (!reboot && !MizelUpdatePolicy.pending(snap)
                    && s.pauseForProcessDeath(j.meetingId, MizelConfig.origin(c), exitReason, now, limit)) {
                MizelJournal p = s.snapshot(j.meetingId);
                MicOwner.release(MicOwner.MEETING);
                Log.w(TAG, "process died while recording " + j.meetingId + " (" + (exit == null ? "no exit record" : ProcessExitLog.line(exit))
                        + "): kept open at seq " + p.nextSeq + " media_ms=" + p.mediaMs() + " for a resume");
                notifyUpdatePaused(c, j.meetingId);
                waitUntil = waitUntil == 0 ? p.pausedAt + limit : Math.min(waitUntil, p.pausedAt + limit);
                any = true;
                continue;
            }
            boolean expired = !reboot && MizelUpdatePolicy.afterProcessDeath(snap);
            String why = snap != null && snap.exitReason != null && !snap.exitReason.isEmpty() ? snap.exitReason : exitReason;
            long endedAt = s.recover(j.meetingId, now);
            MicOwner.release(MicOwner.MEETING);
            Log.w(TAG, "recovered " + j.meetingId + " after process death: final_seq=" + s.get(j.meetingId).finalSeq
                    + " pending=" + s.pendingCount(j.meetingId) + " ended=" + endedAt + " exit=" + why
                    + (expired ? " (not resumed within the pause limit)" : reboot ? " (reboot)" : ""));
            if (MizelUpdatePolicy.afterProcessDeath(snap)) c.getSystemService(NotificationManager.class).cancel(N_UPDATE_PAUSED);
            String plain = ProcessExitLog.plainName(why);
            notifyEnded(c, j.meetingId, endedAt, reboot ? "The phone restarted."
                    : expired ? "Android closed WizardOS" + (plain.isEmpty() ? "" : " (" + plain + ")") + " and it wasn't resumed within " + MizelPolicy.spoken(limit) + "."
                    : plain.isEmpty() ? null : "Android closed WizardOS: " + plain + ".");
            any = true;
        }
        }
        MizelUploader up = MizelUploader.get(c);
        up.kick();
        if (scheduleJob && (any || up.outstanding())) MizelUploadJob.schedule(c);
        // Nobody may open the app again: a job ends a process-death pause once the pause limit has passed (the
        // earliest one; that run schedules the next).
        if (waitUntil > 0) MizelUploadJob.scheduleCheck(c, waitUntil - System.currentTimeMillis() + 5_000);
        if (any) MizelHub.pushState(c);
    }

    /* ------------------------------------------------------------------ lifecycle */

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        store = MizelHub.store(this);
        uploader = MizelUploader.get(this);
        channels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent == null ? null : intent.getAction();
        String id = intent == null ? null : intent.getStringExtra(EXTRA_MEETING);
        int req = intent == null ? 0 : intent.getIntExtra(EXTRA_REQ, 0);
        if (a == null) {
            // START_STICKY restart after the process died (or a stray start): never re-open the microphone.
            Log.i(TAG, "service restarted without a command (live=" + (live != null) + ")");
            if (live == null) {
                recover(this);
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }
        switch (a) {
            case ACTION_START: start(id, req); break;
            case ACTION_RESTORE: restoreUpdate(id, req); break;
            case ACTION_PAUSE: pause(req); break;
            case ACTION_RESUME: resume(req); break;
            case ACTION_STOP: {
                String r = intent.getStringExtra(EXTRA_REASON);
                // No reason: the notification's own Stop button (the only sender without one).
                stop(r == null ? MizelPolicy.stopWhy(MizelPolicy.REASON_USER, MizelPolicy.SOURCE_NOTIFICATION) : r, req);
                break;
            }
            default: MizelHub.done(req, MizelProtocol.E_BAD_REQUEST);
        }
        if (live == null && capture == null && drainDeadline == 0) stopSelf();
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        Live l = live;
        if (l != null && !l.stopping) {
            // Destroyed by the system while a session was open: same as a process death, minus the death.
            Log.w(TAG, "service destroyed with a session open: closing it");
            stopCapture();
            live = null;
            recover(this);
        }
        MicOwner.release(MicOwner.MEETING);
        releaseWake();
        if (instance == this) instance = null;
        super.onDestroy();
    }

    /* ------------------------------------------------------------------ commands */

    private void start(String id, int req) {
        // A foreground start must call startForeground() promptly whatever happens next.
        if (!MizelPolicy.validMeetingId(id)) { refuseStart(req, MizelProtocol.E_BAD_MEETING_ID); return; }
        if (live != null) {
            boolean same = live.meetingId.equals(id);
            foreground();
            MizelHub.done(req, same ? null : MizelProtocol.E_BUSY_OTHER);
            return;
        }
        String admission = canStart(this); // Recheck after the asynchronous service-start hop.
        if (admission != null) { refuseStart(req, admission); return; }
        if (!MicOwner.tryAcquire(MicOwner.MEETING)) {
            Log.i(TAG, "start refused: mic held by " + MicOwner.holder());
            toast(MicOwner.reason(MicOwner.MEETING));
            refuseStart(req, MizelProtocol.E_MIC_BUSY);
            return;
        }
        recover(this); // any older session left open by a dead process is closed first
        MizelJournal j = store.beginSession(id, System.currentTimeMillis());
        if (!store.noteCapture(id, ai.wizards.os.BuildConfig.VERSION_CODE, MizelConfig.origin(this))) {
            store.abandonSession(id);
            MicOwner.release(MicOwner.MEETING);
            refuseStart(req, MizelProtocol.E_START_FAILED);
            return;
        }
        Live l = new Live(id, j.mediaSamples);
        live = l;
        drainDeadline = 0;
        if (!foreground()) {
            live = null;
            store.abandonSession(id);
            MicOwner.release(MicOwner.MEETING);
            MizelHub.done(req, MizelProtocol.E_START_FAILED);
            stopSelf();
            return;
        }
        if (!startCapture(l)) {
            live = null;
            store.abandonSession(id);
            MicOwner.release(MicOwner.MEETING);
            stopForeground(STOP_FOREGROUND_REMOVE);
            toast("The microphone is busy. Try again in a moment.");
            MizelHub.done(req, MizelProtocol.E_MIC_BUSY);
            stopSelf();
            return;
        }
        acquireWake();
        Log.i(TAG, "recording " + id + " from seq " + j.nextSeq + " media_ms=" + l.mediaMs());
        MizelHub.done(req, null);
        // Samsung and other OEM killers end even a microphone service unless WizardOS is "Unrestricted" (#1724).
        if (!MizelConfig.qaNoBatteryPrompt(this)) ai.wizards.os.ProcessExits.askBatteryExemptionOnce(this);
        main.post(ticker);
        MizelHub.pushState(this);
    }

    private void refuseStart(int req, String err) {
        // We were started with startForegroundService(): satisfy Android, then leave quietly.
        try {
            startForegroundCompat(buildRecording(null), true);
        } catch (RuntimeException ignored) { }
        if (live == null) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
        MizelHub.done(req, err);
    }

    private void pause(int req) {
        pause(req, true);
    }
    private void pause(int req, boolean user) {
        Live l = live;
        if (l == null) { MizelHub.done(req, MizelProtocol.E_NOT_RECORDING); return; }
        if (user && borrow != null && borrow.open() && borrow.meetingId.equals(l.meetingId)) {
            borrow.userPause(); // fail closed in memory even if persistence fails
            if (!saveBorrow(borrow, "paused")) { MizelHub.done(req, MizelProtocol.E_MIC_BUSY); return; }
        }
        if (l.paused) { MizelHub.done(req, null); return; }
        if (!stopCapture()) { MizelHub.done(req, MizelProtocol.E_MIC_BUSY); return; }
        long now = System.currentTimeMillis();
        l.paused = true;
        l.pausedAtWall = now;
        store.setPaused(l.meetingId, true, now);
        MicOwner.release(MicOwner.MEETING);
        releaseWake();
        long timeout = MizelConfig.pauseTimeoutMs(this);
        main.removeCallbacks(pauseTimeout);
        main.postDelayed(pauseTimeout, timeout);
        Log.i(TAG, "paused " + l.meetingId + " media_ms=" + l.mediaMs() + " (mic released; auto-stop in " + timeout + " ms)");
        refreshNotification(true);
        MizelHub.done(req, null);
        MizelHub.pushState(this);
    }

    private void resume(int req) {
        Live l = live;
        if (l == null) { MizelHub.done(req, MizelProtocol.E_NOT_RECORDING); return; }
        if (!l.paused) { MizelHub.done(req, null); return; }
        if ((borrow != null && borrow.open()) || ai.wizards.os.recording.RecorderService.active() != null) {
            MizelHub.done(req, MizelProtocol.E_MIC_BUSY); return;
        }
        if (!MicOwner.tryAcquire(MicOwner.MEETING)) {
            Log.i(TAG, "resume refused: mic held by " + MicOwner.holder());
            toast(MicOwner.reason(MicOwner.MEETING));
            MizelHub.done(req, MizelProtocol.E_MIC_BUSY);
            return;
        }
        if (!startCapture(l)) {
            MicOwner.release(MicOwner.MEETING);
            toast("The microphone is busy. Try again in a moment.");
            MizelHub.done(req, MizelProtocol.E_MIC_BUSY);
            return;
        }
        main.removeCallbacks(pauseTimeout);
        l.paused = false;
        l.pausedAtWall = 0;
        MizelJournal before = store.snapshot(l.meetingId);
        boolean afterDeath = MizelUpdatePolicy.afterProcessDeath(before);
        store.setPaused(l.meetingId, false, System.currentTimeMillis());
        if (MizelUpdatePolicy.pending(store.snapshot(l.meetingId))) {
            if (!store.finishUpdateResume(l.meetingId, ai.wizards.os.BuildConfig.VERSION_CODE)) {
                stopCapture(); l.paused = true;
                MicOwner.release(MicOwner.MEETING);
                notifyUpdatePaused(this, l.meetingId);
                MizelHub.done(req, MizelProtocol.E_START_FAILED); return;
            }
            getSystemService(NotificationManager.class).cancel(N_UPDATE_PAUSED);
            if (afterDeath) notifyResumed(this, before);
        }
        acquireWake();
        Log.i(TAG, "resumed " + l.meetingId + " media_ms=" + l.mediaMs() + (afterDeath ? " after the process died (" + before.exitReason + ")" : ""));
        refreshNotification(true);
        MizelHub.done(req, null);
        MizelHub.pushState(this);
    }

    private void stop(String reason, int req) {
        Live l = live;
        if (l == null) { MizelHub.done(req, MizelProtocol.E_NOT_RECORDING); return; }
        l.stopping = true;
        main.removeCallbacks(pauseTimeout);
        if (!stopCapture()) { l.stopping = false; MizelHub.done(req, MizelProtocol.E_MIC_BUSY); return; }
        if (borrow != null && borrow.open()) {
            borrow.close(borrow.eventId); saveBorrow(borrow, "meeting_stopped");
            if (borrow.teed) { PcmTee.disarm(borrow.eventId); ai.wizards.os.audio.AudioRecordingGate.set("meeting-tee", false); }
        }
        MizelJournal j = store.requestStop(l.meetingId, reason, System.currentTimeMillis());
        getSystemService(NotificationManager.class).cancel(N_UPDATE_PAUSED);
        live = null;
        MicOwner.release(MicOwner.MEETING);
        releaseWake();
        Log.i(TAG, "stopped " + l.meetingId + " reason=" + reason + " final_seq=" + (j == null ? -1 : j.finalSeq)
                + " media_ms=" + (j == null ? 0 : j.mediaMs()) + " pending=" + store.pendingCount(l.meetingId));
        uploader.kick();
        MizelHub.done(req, null);
        MizelHub.pushState(this);
        // Stay in front while the last chunks and the stop go out; then hand the rest to a network job.
        drainDeadline = SystemClock.elapsedRealtime() + MizelConfig.drainGraceMs(this);
        drainLastPending = -1;
        MizelUploadJob.schedule(this);
        main.post(drainWatch);
    }

    private final Runnable pauseTimeout = () -> {
        Live l = live;
        if (l == null || !l.paused || updatePending(MeetingRecorderService.this)) return;
        Log.i(TAG, "paused too long: stopping " + l.meetingId + " (pause_timeout)");
        stop(MizelPolicy.REASON_PAUSE_TIMEOUT, 0);
    };

    private final Runnable drainWatch = new Runnable() {
        @Override public void run() {
            if (live != null) { drainDeadline = 0; return; }
            int pend = 0; boolean stopPending = false;
            for (MizelJournal j : store.all()) { pend += j.pending.size(); stopPending |= j.stopPending(); }
            if (pend == 0 && !stopPending) {
                Log.i(TAG, "all meeting audio delivered; recorder service done");
                finishDrain();
                return;
            }
            if (pend != drainLastPending) { // progress: give it more time
                drainLastPending = pend;
                drainDeadline = SystemClock.elapsedRealtime() + MizelConfig.drainGraceMs(MeetingRecorderService.this);
            }
            if (SystemClock.elapsedRealtime() > drainDeadline) {
                Log.i(TAG, "uploads stalled with " + pend + " chunk(s) left: handing over to the network job");
                MizelUploadJob.schedule(MeetingRecorderService.this);
                finishDrain();
                return;
            }
            showDraining(pend);
            main.postDelayed(this, 1000);
        }
    };

    private void finishDrain() {
        drainDeadline = 0;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Once a second while a session is open: state push + notification refresh. */
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (live == null) return;
            MizelHub.pushState(MeetingRecorderService.this);
            refreshNotification(false);
            main.postDelayed(this, 1000);
        }
    };

    /* ------------------------------------------------------------------ capture */

    private boolean startCapture(Live l) {
        Capture c = new Capture(l);
        if (!c.open()) return false;
        capture = c;
        c.start();
        return true;
    }

    private boolean stopCapture() {
        Capture c = capture;
        if (c != null && !c.finish()) return false;
        capture = null;
        return true;
    }

    /** Owns one AudioRecord between start/resume and pause/stop; writes chunks on its own thread. */
    private final class Capture extends Thread {
        private final Live l;
        private AudioRecord rec;
        private volatile boolean running = true;
        private volatile boolean custodyFailed;
        private RandomAccessFile out;
        private int seq;
        private long chunkSamples;
        private long committed;
        private int levelPeak;
        private long levelSamples;

        Capture(Live l) { super("mizel-capture"); this.l = l; }

        /** Debug (.qa) builds on an emulator without a usable microphone: a paced synthetic tone stands in. */
        private boolean fake;
        private long fakeT0, fakeSent;

        boolean open() {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false;
            if (MizelConfig.qaFakeMic(MeetingRecorderService.this) == 2) return openFake("forced");
            int min = AudioRecord.getMinBufferSize(Wav.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int size = Math.max(min, Wav.RATE * 2); // ≥ 1 s of slack
            for (int src : new int[]{MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC}) {
                try {
                    AudioRecord r = new AudioRecord(src, Wav.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size);
                    if (r.getState() != AudioRecord.STATE_INITIALIZED) { r.release(); continue; }
                    // The phone's mic, never a Bluetooth speaker's: a source Android routes elsewhere is dropped.
                    if (!ai.wizards.os.audio.MicRoute.startOnBuiltIn(MeetingRecorderService.this, r)) continue;
                    rec = r;
                    int next = store.currentSeq(l.meetingId);
                    CaptureJournal.get(MeetingRecorderService.this).register(CaptureJournal.chunkId(l.meetingId, next),
                            "meeting", "meeting_chunk", store.tmpFile(l.meetingId, next), System.currentTimeMillis());
                    Log.i(TAG, "AudioRecord open source=" + src + " buffer=" + size + " via " + ai.wizards.os.audio.MicRoute.routed(r));
                    return true;
                } catch (SecurityException | IllegalStateException | IllegalArgumentException e) {
                    if (rec != null) {
                        try { rec.stop(); } catch (IllegalStateException ignored) { }
                        rec.release(); rec = null;
                    }
                    Log.w(TAG, "AudioRecord source " + src + " failed", e);
                }
            }
            return MizelConfig.qaFakeMic(MeetingRecorderService.this) == 1 && openFake("no AudioRecord");
        }

        private boolean openFake(String why) {
            fake = true;
            fakeT0 = SystemClock.elapsedRealtime();
            Log.w(TAG, "QA build: synthetic microphone (" + why + ")");
            return true;
        }

        private int read(short[] buf) {
            if (!fake) return rec.read(buf, 0, buf.length);
            long due = (SystemClock.elapsedRealtime() - fakeT0) * Wav.RATE / 1000 - fakeSent;
            if (due < buf.length) { SystemClock.sleep(Math.max(1, (buf.length - due) * 1000 / Wav.RATE)); return 0; }
            for (int i = 0; i < buf.length; i++) {
                long t = fakeSent + i;
                buf[i] = (short) (6000 * Math.sin(2 * Math.PI * 440 * t / Wav.RATE) * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / (Wav.RATE * 2.0))));
            }
            fakeSent += buf.length;
            return buf.length;
        }

        @Override
        public void run() {
            short[] buf = new short[Wav.RATE / 10]; // 100 ms
            byte[] bytes = new byte[buf.length * 2];
            committed = store.mediaSamples(l.meetingId);
            int errors = 0;
            LivePcmFrames pcm = new LivePcmFrames((data, at) -> {
                if (MizelHub.wantsPcm()) MizelHub.pushPcm(MizelProtocol.pcmPush(l.meetingId, data, at));
            });
            try {
                while (running) {
                    int n = read(buf);
                    if (n < 0) {
                        Log.w(TAG, "AudioRecord read error " + n);
                        if (++errors > 20) break;
                        SystemClock.sleep(50);
                        continue;
                    }
                    errors = 0;
                    if (n == 0) continue;
                    int off = 0;
                    while (off < n) {
                        if (out == null) openChunk();
                        int take = (int) Math.min(n - off, Wav.CHUNK_SAMPLES - chunkSamples);
                        for (int i = 0; i < take; i++) {
                            short s = buf[off + i];
                            bytes[2 * i] = (byte) s;
                            bytes[2 * i + 1] = (byte) (s >> 8);
                            int a = s < 0 ? -s : s;
                            if (a > levelPeak) levelPeak = a;
                        }
                        out.write(bytes, 0, take * 2);
                        chunkSamples += take;
                        off += take;
                        l.mediaSamples = committed + chunkSamples;
                        if (chunkSamples >= Wav.CHUNK_SAMPLES) closeChunk();
                    }
                    PcmTee.feed(buf, n); // an orb take borrowing this stream gets the same audio (wizard-ux#2883)
                    if (MizelHub.wantsPcm()) pcm.append(buf, n, l.mediaSamples - n); else pcm.reset();
                    levelSamples += n;
                    if (levelSamples >= Wav.RATE / 5) { // ~5 level pushes a second
                        MizelHub.push(MizelProtocol.levelPush(Math.min(1f, levelPeak / 12000f)));
                        levelPeak = 0;
                        levelSamples = 0;
                    }
                }
            } catch (IOException e) {
                custodyFailed = true;
                Log.e(TAG, "chunk write failed", e);
            } finally {
                pcm.flush();
                try { if (out != null) closeChunk(); } catch (IOException e) { custodyFailed = true; Log.e(TAG, "last chunk failed", e); }
                if (rec != null) {
                    try { rec.stop(); } catch (IllegalStateException ignored) { }
                    rec.release();
                }
                PcmTee.sourceLost(); // a take recording from this stream stops and keeps what it has
                Log.i(TAG, "AudioRecord released (" + l.meetingId + ")");
            }
        }

        private void openChunk() throws IOException {
            seq = store.currentSeq(l.meetingId);
            File tmp = store.tmpFile(l.meetingId, seq);
            //noinspection ResultOfMethodCallIgnored
            tmp.getParentFile().mkdirs();
            CaptureJournal.get(MeetingRecorderService.this).register(CaptureJournal.chunkId(l.meetingId, seq),
                    "meeting", "meeting_chunk", tmp, System.currentTimeMillis());
            out = new RandomAccessFile(tmp, "rw");
            out.setLength(0);
            out.write(Wav.header(0)); // placeholder; a dead process leaves a fixable file behind
            chunkSamples = 0;
        }

        private void closeChunk() throws IOException {
            RandomAccessFile f = out;
            out = null;
            if (f == null) return;
            long samples = chunkSamples;
            chunkSamples = 0;
            File tmp = store.tmpFile(l.meetingId, seq);
            if (samples == 0) {
                f.close();
                // No receipt/discard. Leave this placeholder in place, recoverable, rather than deleting on failure.
                CaptureJournal.get(MeetingRecorderService.this).stopped(CaptureJournal.chunkId(l.meetingId, seq));
                return;
            }
            f.seek(0);
            f.write(Wav.header(samples * Wav.BYTES_PER_SAMPLE));
            f.getFD().sync();
            f.close();
            File done = store.chunkFile(l.meetingId, seq);
            if (!tmp.renameTo(done)) throw new IOException("rename " + tmp + " failed");
            MizelJournal.Chunk c = store.chunkDone(l.meetingId, seq, samples, System.currentTimeMillis());
            committed += samples;
            l.mediaSamples = committed;
            if (c != null) Log.i(TAG, "chunk " + l.meetingId + " seq=" + c.seq + " start_ms=" + c.startMs + " samples=" + samples);
            uploader.kick();
        }

        /** Stop reading, flush the partial chunk, release the microphone. Blocks until done. */
        boolean finish() {
            running = false;
            try { join(3000); } catch (InterruptedException ignored) { }
            if (isAlive()) {
                Log.w(TAG, "capture thread slow to stop; stopping AudioRecord");
                if (rec != null) try { rec.stop(); } catch (IllegalStateException ignored) { }
                try { join(2000); } catch (InterruptedException ignored) { }
            }
            return !isAlive() && !custodyFailed;
        }
    }

    /* ------------------------------------------------------------------ notifications */

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_REC) == null) {
            NotificationChannel rec = new NotificationChannel(CH_REC, "Meeting recording", NotificationManager.IMPORTANCE_LOW);
            rec.setDescription("Shows while Mizel records a meeting, with Pause, Resume and Stop");
            rec.setShowBadge(false);
            nm.createNotificationChannel(rec);
        }
        if (nm.getNotificationChannel(CH_ALERT) == null) {
            NotificationChannel al = new NotificationChannel(CH_ALERT, "Meeting recording problems", NotificationManager.IMPORTANCE_HIGH);
            al.setDescription("A meeting recording ended unexpectedly");
            nm.createNotificationChannel(al);
        }
    }

    static PendingIntent openMeeting(Context c, String id, int req) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(MizelConfig.origin(c) + LIVE_PATH + (id == null ? "" : Uri.encode(id))))
                .setClass(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent action(String a, int req) {
        Live l = live;
        Intent i = new Intent(this, MeetingRecorderService.class).setAction(a).putExtra(EXTRA_MEETING, l == null ? null : l.meetingId);
        return PendingIntent.getService(this, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification buildRecording(Live l) {
        Notification.Builder b = new Notification.Builder(this, CH_REC)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if (l == null) return b.setContentTitle("Mizel").setContentText("Starting…").build();
        b.setContentIntent(openMeeting(this, l.meetingId, 1));
        boolean ticking = !MizelConfig.qaStaticNotification(this);
        MizelJournal waiting = store.snapshot(l.meetingId);
        if (MizelUpdatePolicy.pending(waiting)) {
            return b.setContentTitle(MizelUpdatePolicy.afterProcessDeath(waiting) ? "Resuming the meeting after the app was closed"
                            : "Recording paused for the app update")
                    .setContentText("Tap to resume the same meeting")
                    .setContentIntent(openMeeting(this, l.meetingId, 6))
                    .addAction(new Notification.Action.Builder(null, "Stop", action(ACTION_STOP, 4)).build()).build();
        }
        if (l.paused) {
            long ends = l.pausedAtWall + MizelConfig.pauseTimeoutMs(this);
            b.setContentTitle("Meeting paused · " + MizelPolicy.duration(l.mediaMs()) + " recorded")
                    .setContentText("Microphone off. Ends by itself in " + MizelPolicy.duration(Math.max(0, ends - System.currentTimeMillis())))
                    .setWhen(ends).setShowWhen(true).setUsesChronometer(ticking).setChronometerCountDown(true)
                    .addAction(new Notification.Action.Builder(null, "Resume", action(ACTION_RESUME, 3)).build())
                    .addAction(new Notification.Action.Builder(null, "Stop", action(ACTION_STOP, 4)).build());
        } else {
            b.setContentTitle("Recording meeting")
                    .setContentText("Mizel is listening · tap to open")
                    .setWhen(System.currentTimeMillis() - l.mediaMs()).setShowWhen(true).setUsesChronometer(ticking)
                    .addAction(new Notification.Action.Builder(null, "Pause", action(ACTION_PAUSE, 2)).build())
                    .addAction(new Notification.Action.Builder(null, "Stop", action(ACTION_STOP, 4)).build());
        }
        return b.build();
    }

    private boolean foreground() {
        try {
            startForegroundCompat(buildRecording(live), true);
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "startForeground refused", e);
            return false;
        }
    }

    private void startForegroundCompat(Notification n, boolean mic) {
        if (Build.VERSION.SDK_INT >= 30) startForeground(N_REC, n, mic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE);
        else startForeground(N_REC, n);
    }

    private long lastNoteAt;

    private void refreshNotification(boolean force) {
        Live l = live;
        if (l == null) return;
        long now = SystemClock.elapsedRealtime();
        long every = MizelConfig.qaStaticNotification(this) ? 5000 : l.paused ? 1000 : 15_000;
        if (!force && now - lastNoteAt < every) return; // the chronometer counts by itself
        lastNoteAt = now;
        getSystemService(NotificationManager.class).notify(N_REC, buildRecording(l));
    }

    private void showDraining(int pend) {
        Notification n = new Notification.Builder(this, CH_REC)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setOngoing(true).setOnlyAlertOnce(true)
                .setContentTitle("Saving meeting")
                .setContentText(pend == 0 ? "Finishing…" : "Uploading " + pend + " piece" + (pend == 1 ? "" : "s") + " of audio")
                .build();
        getSystemService(NotificationManager.class).notify(N_REC, n);
    }

    /** "Recording resumed after the app was closed": the same meeting continues; says how long the gap was. */
    private static void notifyResumed(Context c, MizelJournal before) {
        channels(c);
        long gap = Math.max(0, System.currentTimeMillis() - before.pausedAt);
        String why = ProcessExitLog.plainName(before.exitReason);
        String text = "Same meeting. About " + MizelPolicy.spoken(gap) + " wasn't recorded"
                + (why.isEmpty() ? "." : " (Android closed WizardOS: " + why + ").");
        Notification n = new Notification.Builder(c, CH_ALERT)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Recording resumed after the app was closed")
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(openMeeting(c, before.meetingId, 7))
                .setOnlyAlertOnce(true).setAutoCancel(true).setTimeoutAfter(60_000)
                .build();
        try { c.getSystemService(NotificationManager.class).notify(N_RESUMED, n); }
        catch (RuntimeException e) { Log.w(TAG, "could not post the resumed notice", e); }
        try { Toast.makeText(c, "Recording resumed after the app was closed", Toast.LENGTH_LONG).show(); }
        catch (RuntimeException ignored) { }
        Log.i(TAG, "notified: Recording resumed after the app was closed (" + before.meetingId + ", gap " + gap + " ms)");
    }

    static void notifyEnded(Context c, String id, long at) { notifyEnded(c, id, at, null); }

    static void notifyEnded(Context c, String id, long at, String why) {
        channels(c);
        String hhmm = MizelPolicy.clock(at, TimeZone.getDefault());
        String text = "Everything recorded until then is saved and uploading.";
        Notification n = new Notification.Builder(c, CH_ALERT)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle("Recording ended unexpectedly at " + hhmm)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(why == null || why.isEmpty() ? text : why + " " + text))
                .setContentIntent(openMeeting(c, id, 5))
                .setAutoCancel(true)
                .build();
        try { c.getSystemService(NotificationManager.class).notify(N_ENDED_BASE + (id.hashCode() & 0x7), n); }
        catch (RuntimeException e) { Log.w(TAG, "could not post the ended notice", e); }
        Log.i(TAG, "notified: Recording ended unexpectedly at " + hhmm + " (" + id + ")");
    }

    /* ------------------------------------------------------------------ util */

    private void acquireWake() {
        if (wake == null) {
            wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WizardOS:mizel");
            wake.setReferenceCounted(false);
        }
        try { wake.acquire(4 * 60 * 60_000L); }
        catch (RuntimeException e) { Log.w(TAG, "wake lock refused; recording continues without it", e); }
    }

    private void releaseWake() {
        if (wake != null && wake.isHeld()) wake.release();
    }

    private void toast(String s) { main.post(() -> Toast.makeText(this, s, Toast.LENGTH_LONG).show()); }
}
