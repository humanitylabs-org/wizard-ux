package ai.wizards.os.recording;

import org.json.JSONObject;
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
import ai.wizards.os.audio.NoteRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import ai.wizards.os.BuildConfig;
import ai.wizards.os.MainActivity;
import ai.wizards.os.device.DeviceBridge;

/**
 * The orb's recorder (gap #14). A foreground service of type microphone, so a take keeps going when the screen
 * locks or James leaves the app, with an ongoing notification that has Stop and Send. Audio goes straight to
 * disk as AAC ADTS (RecordingStore), so an app kill loses at most the last frame and the take is recovered on
 * the next start. The web shell drives it through WizardOSDevice.rec* (DeviceBridge, web/device.js).
 */
public class RecorderService extends Service {
    static final String TAG = "WizardRecorder";
    public static final String CH_RECORDING = "recording";
    static final String ACTION_START = "ai.wizards.os.rec.START";
    static final String ACTION_PAUSE = "ai.wizards.os.rec.PAUSE";
    static final String ACTION_RESUME = "ai.wizards.os.rec.RESUME";
    public static final String ACTION_STOP = "ai.wizards.os.rec.STOP";   // notification Stop: keep the take, send nothing
    public static final String ACTION_SEND = "ai.wizards.os.rec.SEND";   // notification Send
    static final String ACTION_CANCEL = "ai.wizards.os.rec.CANCEL";
    static final String EXTRA_ID = "id";
    static final int N_RECORDING = 7301, N_SAVED = 7302;

    /** The one live take (process-wide). */
    private static volatile String activeId, stopWanted;
    private static volatile boolean paused;
    private static volatile long startedAt, pausedMs, pauseStart;
    private static volatile int level; // 0..100 for the orb
    private static volatile String source = "";
    private static volatile String borrowEvent;
    private static volatile Listener listener;
    private static volatile RecorderService live;
    public static boolean serviceAlive() { return live != null; }

    public interface Listener { void onRecorderEvent(String type, String id); }

    private NoteRecorder.Take rec;
    private static NoteRecorder.Reservation reservation;
    private String holding; // a stopped take the app is still sending
    // wizard-ux issue 2801: the hold lasts until the page says nothing is on its way any more (sendHold), not only
    // until it has the take saved (recDone); SendHold decides. A CPU wake lock keeps it going with the screen off.
    private static volatile boolean sending;
    private long heldAt, safeAt;
    private boolean safe;
    private PowerManager.WakeLock sendCpu;
    private final Runnable check = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (holding == null || activeId != null) return;
            long t = SystemClock.elapsedRealtime();
            if (SendHold.keep(t - heldAt, safe, t - safeAt, sending)) main.postDelayed(this, SendHold.TICK_MS);
            else release();
        }
    };
    private Thread canned; // debug builds only: the emulator has no microphone
    private volatile boolean cannedRun;
    private PowerManager.WakeLock cpu;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable meter = new Runnable() {
        @Override public void run() {
            try { if (rec != null && !paused) level = Math.min(100, (int) (Math.sqrt(rec.getMaxAmplitude()) / 1.81)); } catch (RuntimeException ignored) { }
            if (rec != null) main.postDelayed(this, 90);
        }
    };

    /* ------------------------------------------------------------------ API for the bridge */

    public static void setListener(Listener l) { listener = l; }
    public static Listener listener() { return listener; }
    public static String active() { return activeId; }
    public static int level() { return level; }
    public static boolean isPaused() { return paused; }
    public static String source() { return source; }

    public static long elapsedMs() {
        if (activeId == null) return 0;
        long now = SystemClock.elapsedRealtime();
        return Math.max(0, now - startedAt - pausedMs - (paused ? now - pauseStart : 0));
    }

    public static boolean micAllowed(Context c) {
        return c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    /** Why the last {@link #start} gave no take, in words for the orb's message (wizard-ux issue 2106); "" after a start. */
    public static final String NO_PERMISSION = "Allow the microphone for WizardOS, then tap the orb again",
            MEETING = "A meeting is recording. Pause or stop it first.",
            NO_START = "The phone's recorder didn't start. Tap the orb to try again.";
    private static volatile String refusal = "";
    public static String refusal() { return refusal; }

    /** Starts a take and returns its id; "" when the mic is not allowed. A running take is returned as-is. */
    public static synchronized String start(Context c, String kind) {
        return start(c, kind, null);
    }

    public static synchronized String start(Context c, String kind, String eventId) {
        refusal = NO_START;
        if (!micAllowed(c)) { refusal = NO_PERMISSION; return ""; }
        boolean borrowed = eventId != null && ai.wizards.os.mizel.MeetingRecorderService.permitsBorrow(eventId);
        if (eventId != null && !borrowed) { refusal = MEETING; return ""; }
        if (!borrowed && ai.wizards.os.mizel.MeetingRecorderService.live() != null) { refusal = MEETING; return ""; }
        if (activeId != null) { refusal = ""; return activeId; }
        try { reservation = NoteRecorder.reserve(ai.wizards.os.MicOwner.ORB); }
        catch (IOException e) { refusal = e.getMessage() == null ? NO_START : e.getMessage(); return ""; }
        try {
            String id = RecordingStore.get(c).create(kind);
            if (borrowed && !ai.wizards.os.mizel.MeetingRecorderService.bindBorrow(eventId, id)) {
                closeReservation();
                new Handler(Looper.getMainLooper()).post(() -> ai.wizards.os.mizel.MeetingRecorderService.endBorrow(eventId, "start_failed"));
                RecordingStore.get(c).delete(id); return "";
            }
            borrowEvent = borrowed ? eventId : null;
            if (borrowed) RecordingStore.get(c).set(id, "meetingHandoffId", eventId);
            JSONObject saved = RecordingStore.get(c).read(id);
            if (saved == null || (borrowed && !eventId.equals(saved.optString("meetingHandoffId")))) {
                closeReservation();
                borrowEvent = null;
                if (borrowed) new Handler(Looper.getMainLooper()).post(() -> ai.wizards.os.mizel.MeetingRecorderService.endBorrow(eventId, "start_failed"));
                return "";
            }
            activeId = id; stopWanted = null; paused = false; pausedMs = 0; level = 0; source = "";
            ai.wizards.os.audio.AudioRecordingGate.set("recorder", true);
            startedAt = SystemClock.elapsedRealtime();
            Intent i = new Intent(c, RecorderService.class).setAction(ACTION_START).putExtra(EXTRA_ID, id);
            try { c.startForegroundService(i); }
            catch (RuntimeException e) { Log.w(TAG, "start: " + e); activeId = null; ai.wizards.os.audio.AudioRecordingGate.set("recorder", false);
                closeReservation();
                if (borrowed) new Handler(Looper.getMainLooper()).post(() -> ai.wizards.os.mizel.MeetingRecorderService.endBorrow(eventId, "start_failed"));
                RecordingStore.get(c).delete(id); return ""; }
            refusal = "";
            return id;
        } catch (RuntimeException e) {
            closeReservation();
            activeId = null; borrowEvent = null;
            ai.wizards.os.audio.AudioRecordingGate.set("recorder", false);
            if (borrowed) new Handler(Looper.getMainLooper()).post(() -> ai.wizards.os.mizel.MeetingRecorderService.endBorrow(eventId, "start_failed"));
            Log.w(TAG, "recording metadata failed", e);
            return "";
        }
    }

    public static void pause(Context c, boolean on) { command(c, on ? ACTION_PAUSE : ACTION_RESUME); }
    public static void cancel(Context c, String id) { if (id != null && id.equals(activeId)) command(c, ACTION_CANCEL); }

    private static void command(Context c, String action) {
        if (activeId == null) return;
        try { c.startService(new Intent(c, RecorderService.class).setAction(action).putExtra(EXTRA_ID, activeId)); }
        catch (RuntimeException e) { Log.w(TAG, action + ": " + e); }
    }

    /** The app's "send": stop the take now and wait (bridge thread, never the UI thread) until the file is closed. */
    public static void stopNow(String id, String via) {
        if (id == null || !id.equals(activeId)) return;
        stopWanted = id;
        final CountDownLatch done = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            RecorderService s = live;
            if (s != null && id.equals(activeId) && (s.rec != null || s.canned != null)) s.finishTake("stopped", via);
            done.countDown();
        });
        try {
            done.await(3, TimeUnit.SECONDS);
            for (int i = 0; i < 30 && id.equals(activeId); i++) Thread.sleep(100); // still starting: begin() honours stopWanted
        } catch (InterruptedException ignored) { }
    }

    /* ------------------------------------------------------------------ service */

    @Override
    public void onCreate() {
        super.onCreate();
        live = this;
        channel(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent == null ? null : intent.getAction();
        String id = intent == null ? null : intent.getStringExtra(EXTRA_ID);
        if (a == null || activeId == null) { // a stale tap, or restarted after a kill: the take on disk is recovered by the app
            if (ACTION_START.equals(a)) foreground();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        switch (a) {
            case ACTION_START:
                holding = null;
                dropSendCpu();
                main.removeCallbacksAndMessages(null);
                if (!foreground()) { finishTake("failed", "fgs"); return START_NOT_STICKY; }
                begin(id);
                break;
            case ACTION_PAUSE:
                if (!paused && (rec != null || canned != null)) {
                    try { if (rec != null) rec.pause(); paused = true; pauseStart = SystemClock.elapsedRealtime(); } catch (RuntimeException ignored) { }
                }
                notifyRecording();
                break;
            case ACTION_RESUME:
                if (paused) {
                    try { if (rec != null) rec.resume(); pausedMs += SystemClock.elapsedRealtime() - pauseStart; paused = false; } catch (RuntimeException ignored) { }
                }
                notifyRecording();
                break;
            case ACTION_STOP:
            case ACTION_SEND:
                if (id != null && id.equals(activeId)) {
                    boolean send = ACTION_SEND.equals(a);
                    String take = activeId;
                    if (send) RecordingStore.get(this).set(take, "send", true);
                    finishTake("stopped", send ? "notification-send" : "notification-stop");
                    Listener l = listener;
                    if (l != null) l.onRecorderEvent(send ? "send" : "stopped", take);
                    else savedNotice(take, send);
                }
                break;
            case ACTION_CANCEL:
                if (id != null && id.equals(activeId)) {
                    String take = activeId;
                    finishTake("cancelled", "app");
                    RecordingStore st = RecordingStore.get(this);
                    JSONObject m = st.read(take); // a long take cancelled by accident is kept for Settings → Cancelled recordings
                    // A meeting-linked loan keeps its original even when short/cancelled.
                    // Normal recovery/explicit acknowledgement owns eventual deletion.
                    if (m != null && m.has("meetingHandoffId")) break;
                    st.delete(take); // finishTake applied the engine's explicit Cancel policy.
                }
                break;
            default:
                break;
        }
        return START_NOT_STICKY;
    }

    private void begin(String id) {
        if (id == null || !id.equals(activeId)) { stopSelf(); return; }
        File out = RecordingStore.get(this).audio(id);
        File qa = new File(getFilesDir(), "qa_mic.aac");
        try {
            if (BuildConfig.DEBUG && qa.isFile()) {
                rec = NoteRecorder.staged(this, reservation, id, "app", out);
                startCanned(qa, out);
            } else {
                rec = NoteRecorder.start(this, reservation, id, "app", out.getParentFile(),
                        (take, what) -> main.post(() -> {
                            if (rec != take || !id.equals(activeId)) return;
                            finishTake("stopped", "mic-lost");
                            Listener l = listener;
                            if (l != null) l.onRecorderEvent("stopped", id);
                        }));
                source = "mic";
                RecordingStore.get(this).set(id, "route", rec.routed());
                main.post(meter);
            }
        } catch (Exception e) {
            Log.w(TAG, "recorder failed: " + e);
            RecordingStore.get(this).set(id, "error", ai.wizards.os.audio.MicRoute.why(e, String.valueOf(e.getMessage())));
            finishTake("failed", "error");
            RecordingStore.get(this).delete(id);
            Listener l = listener;
            if (l != null) l.onRecorderEvent("error", id);
            return;
        }
        PowerManager pm = getSystemService(PowerManager.class);
        cpu = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WizardOS:recording");
        cpu.acquire(2 * 60 * 60 * 1000L); // a take never runs past two hours
        RecordingStore.get(this).set(id, "source", source);
        Log.i(TAG, "recording " + id + " source=" + source);
        notifyRecording();
        if (id.equals(stopWanted)) finishTake("stopped", "app");
    }

    /** QA builds: stream a canned AAC file to disk at roughly real time, so lifecycle QA works without a mic. */
    private void startCanned(File qa, File out) {
        source = "qa";
        cannedRun = true;
        canned = new Thread(() -> {
            byte[] src;
            try (FileInputStream in = new FileInputStream(qa)) { src = ai.wizards.os.device.Http.readAll(in); }
            catch (IOException e) { return; }
            try (FileOutputStream w = new FileOutputStream(out, true)) {
                int off = 0;
                while (cannedRun) {
                    if (!paused) {
                        int n = Math.min(2000, src.length - off); // ~32 kbit/s in 250 ms steps
                        w.write(src, off, n); w.flush();
                        off = (off + n) % src.length;
                        level = 20 + (int) (Math.random() * 40);
                    } else level = 0;
                    Thread.sleep(250);
                }
                w.getFD().sync();
            } catch (IOException | InterruptedException ignored) { }
        }, "wizard-qa-mic");
        canned.start();
    }

    private static void closeReservation() {
        NoteRecorder.Reservation r = reservation;
        reservation = null;
        if (r != null) r.close();
    }

    /** Stops the recorder and the service; the file stays for the app to collect. Main thread. */
    private void finishTake(String state, String via) {
        String id = activeId;
        if (canned != null) {
            cannedRun = false;
            try { canned.join(1500); } catch (InterruptedException ignored) { }
            canned = null;
        }
        NoteRecorder.Take take = rec;
        rec = null;
        if (take != null) {
            try {
                if ("cancelled".equals(state) && borrowEvent == null) take.cancel(elapsedMs());
                else take.stop(); // A meeting-linked Cancel retains the original for the meeting handoff.
            } catch (RuntimeException e) { Log.w(TAG, "take custody update failed; original retained", e); }
        }
        main.removeCallbacks(meter);
        if (cpu != null && cpu.isHeld()) cpu.release();
        cpu = null;
        if (id != null) {
            RecordingStore st = RecordingStore.get(this);
            st.set(id, "ms", elapsedMs());
            st.set(id, "stoppedAt", System.currentTimeMillis());
            st.set(id, "via", via);
            st.set(id, "state", state);
        }
        activeId = null; stopWanted = null; paused = false; level = 0;
        closeReservation();
        // Native file closure is durable custody. Keep it until the normal outbox acknowledges it.
        String event = borrowEvent; borrowEvent = null;
        if (event != null) {
            boolean durable = false;
            try {
                File audio = RecordingStore.get(this).audio(id);
                // The engine may have released a header-only take. Never recreate it after that decision.
                if (audio.isFile()) try (java.io.RandomAccessFile file = new java.io.RandomAccessFile(audio, "r")) {
                    file.getFD().sync();
                }
                JSONObject saved = RecordingStore.get(this).read(id);
                durable = saved != null && state.equals(saved.optString("state"));
            } catch (IOException e) { Log.w(TAG, "handoff custody not confirmed", e); }
            if (durable) ai.wizards.os.mizel.MeetingRecorderService.endBorrow(event, state);
        }
        ai.wizards.os.audio.AudioRecordingGate.set("recorder", false);
        Log.i(TAG, "take " + id + " " + state + " via=" + via);
        if (id != null && listener != null && "stopped".equals(state)) {
            // The app takes it from here (transcribe, outbox). Stay in the foreground until it says it has the take
            // safe (recDone), so a screen that is off or an app in the background can't freeze the send half-way.
            holding = id;
            heldAt = SystemClock.elapsedRealtime(); safe = false;
            getSystemService(NotificationManager.class).notify(N_RECORDING, sending());
            dropSendCpu();
            try {
                sendCpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WizardOS:sending");
                sendCpu.acquire(SendHold.MAX_MS);
            } catch (RuntimeException e) { Log.w(TAG, "sending wake lock: " + e); }
            main.postDelayed(check, SendHold.TICK_MS);
            return;
        }
        release();
    }

    private void release() {
        boolean held = holding != null;
        holding = null;
        dropSendCpu();
        main.removeCallbacksAndMessages(null);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        if (held) MainActivity.sendHoldEnded();
    }

    private void dropSendCpu() {
        if (sendCpu != null && sendCpu.isHeld()) try { sendCpu.release(); } catch (RuntimeException ignored) { }
        sendCpu = null;
    }

    /** The app has the take safe (in the outbox, or handled); the "Sending" hold ends once nothing is on its way. */
    public static void done(String id) {
        new Handler(Looper.getMainLooper()).post(() -> {
            RecorderService s = live;
            if (s != null && id != null && id.equals(s.holding) && activeId == null) {
                if (!s.safe) { s.safe = true; s.safeAt = SystemClock.elapsedRealtime(); }
                s.check.run();
            }
        });
    }

    /** The page: a message is still on its way (true), or nothing is left to send (false). wizard-ux issue 2801. */
    public static void sendHold(boolean on) {
        sending = on;
        new Handler(Looper.getMainLooper()).post(() -> {
            RecorderService s = live;
            if (s != null && s.holding != null) s.check.run();
        });
    }

    /** True while a stopped take's send keeps WizardOS awake: the page must keep running in the background. */
    public static boolean holdingSend() {
        RecorderService s = live;
        return s != null && s.holding != null;
    }

    private Notification sending() {
        return new Notification.Builder(this, CH_RECORDING)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Sending to Wizard…")
                .setContentText("Your recording is saved on this phone")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
    }

    @Override
    public void onDestroy() {
        if (activeId != null || rec != null || canned != null) finishTake("interrupted", "destroyed");
        if (live == this) live = null;
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // James swiped WizardOS away mid-take: the recording keeps going (it is his, and the notification has
        // Stop and Send). Nothing to do here; the service is foreground and outlives the task.
        // After the take, the page that was sending it is gone: its saved copy sends when WizardOS opens again.
        if (holding != null && activeId == null) { sending = false; check.run(); }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    /* ------------------------------------------------------------------ notifications */

    static void channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_RECORDING) != null) return;
        NotificationChannel ch = new NotificationChannel(CH_RECORDING, "Recording", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Shows while the orb is recording, with Stop and Send");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification build() {
        PendingIntent open = PendingIntent.getActivity(this, 31, new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(this, CH_RECORDING)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(paused ? "Recording paused" : "Recording for Wizard")
                .setContentText(paused ? "Tap Send when you’re done" : "Keeps going with the screen off · Send when you’re done")
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .addAction(new Notification.Action.Builder(null, "Stop", action(ACTION_STOP, 32)).build())
                .addAction(new Notification.Action.Builder(null, "Send", action(ACTION_SEND, 33)).build());
        if (!paused) b.setUsesChronometer(true).setWhen(System.currentTimeMillis() - elapsedMs());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    private PendingIntent action(String a, int req) {
        return PendingIntent.getService(this, req, new Intent(this, RecorderService.class).setAction(a).putExtra(EXTRA_ID, activeId),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private boolean foreground() {
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(N_RECORDING, build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(N_RECORDING, build());
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "foreground: " + e);
            return false;
        }
    }

    private void notifyRecording() {
        if (activeId == null) return;
        getSystemService(NotificationManager.class).notify(N_RECORDING, build());
    }

    /** The app is not open: say the take is safe, and let a tap finish the job in WizardOS. */
    private void savedNotice(String id, boolean send) {
        if (id == null) return;
        Intent i = new Intent(this, MainActivity.class).setAction(DeviceBridge.ACTION_RECOVER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 34, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CH_RECORDING)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(send ? "Recording saved · tap to send" : "Recording saved")
                .setContentText(send ? "Open WizardOS and it sends" : "Open WizardOS to send or delete it")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        getSystemService(NotificationManager.class).notify(N_SAVED, n);
    }

    public static void clearSavedNotice(Context c) {
        c.getSystemService(NotificationManager.class).cancel(N_SAVED);
    }
}
