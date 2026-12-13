package ai.wizards.os.assist;

import ai.wizards.os.audio.CaptureJournal;

import ai.wizards.os.BuildConfig;
import ai.wizards.os.R;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

import ai.wizards.os.everywhere.EverywhereOutbox;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * One capture engine for the whole app: the microphone, the pause detector and the trip to
 * Wizard voice. The lock-screen surface (an activity) and the corner orb (the assistant session
 * window) are just two views of it, so a recording survives moving from one to the other —
 * e.g. unlocking mid-sentence shrinks the full surface into the corner orb without a gap.
 */
final class VoiceCapture {
    static final String TAG = AssistLockActivity.TAG;

    interface View {
        void onBegin();
        void onLevel(float level);
        void onNothing();
        void onSending(String via);
        void onHeard(String text, long ms);
        void onError(String kind, String message);
        /** Wizard accepted it: the thread to open. */
        default void onDelivered(String sessionId) { }
        /** Wizard isn't reachable yet: it's saved on the phone and retrying by itself. */
        default void onQueued(String why) { }
        default void onPaused(boolean paused) { }
        /** Back from the Camera or Attach picker (wizard-os issue 655): counts JSON from AttachPolicy.counts. */
        default void onAttached(String counts) { }
    }

    private static volatile VoiceCapture instance;
    static boolean captureAlive() { VoiceCapture c = instance; return c != null && (c.listening || c.loan != null); }

    static synchronized VoiceCapture get(Context c) {
        if (instance == null) instance = new VoiceCapture(c.getApplicationContext());
        return instance;
    }

    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final CaptureStore store;
    private View view;
    private MediaRecorder recorder;
    /** wizard-ux#2883: during a recording meeting the take is a copy of the meeting's stream instead of a MediaRecorder. */
    private ai.wizards.os.audio.PcmTee.Writer tee;
    private File recording;
    private File qaAudio;
    private SilenceDetector detector;
    private volatile boolean listening;
    private boolean sending;
    private boolean paused;
    private final android.app.KeyguardManager keyguard;
    private long startedAt;
    /** Screenshots taken with the corner orb's Screen button while talking; they ride with this take. */
    static final int MAX_SHOTS = 4;
    private final List<byte[]> shots = new ArrayList<>();
    /** Pictures (Camera) and files (Attach) for this take, (wizard-os issue 655). */
    private final List<EverywhereOutbox.Attachment> picked = new ArrayList<>();

    private VoiceCapture(Context app) {
        this.app = app;
        this.store = new CaptureStore(app);
        this.keyguard = (android.app.KeyguardManager) app.getSystemService(Context.KEYGUARD_SERVICE);
        recoverOrphans(app, null); // a take cut off by a kill / update / crash in the previous process
    }

    /* ---------------------------------------------------------------- crash-proof takes (0.8.6) */

    /**
     * Side-button takes record straight into files/side-takes/ as AAC ADTS: every frame on disk is playable on its
     * own, so if the process dies mid-take (an app update, Android reclaiming memory, a crash) everything said up to
     * that moment survives. On the next start the orphan is handed to the outbox and sent like any other take.
     * Only explicit short cancel may discard bytes; unheard/failed takes stay recoverable in native custody.
     */
    static File takesDir(Context c) {
        File d = new File(c.getFilesDir(), "side-takes");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    private static boolean recovered;

    /** Boot / app-updated receiver: recover a cut-off take without waiting for the next side-button press. */
    static void recoverAfterRestart(Context c) { get(c); }

    /** Sends any take a dead process left behind (once per process). {@code live}: this process's own take, skipped. */
    static synchronized void recoverOrphans(Context c, File live) {
        if (recovered) return;
        recovered = true;
        File[] fs = takesDir(c).listFiles();
        if (fs == null) return;
        int n = 0;
        for (File f : fs) {
            if (f.equals(live) || !f.getName().endsWith(".aac")) continue;
            if (!TakeRecovery.worthSending(f.length())) { //noinspection ResultOfMethodCallIgnored
                CaptureJournal.get(c).releaseIfEmpty(f, "side"); continue; } // under 2 KB: nothing was said
            try {
                long bytes = f.length();
                EverywhereOutbox.get(c).enqueueRecording(f, EverywhereOutbox.SRC_SIDE, null, false);
                n++;
                Log.i(TAG, "recovered an unfinished take bytes=" + bytes + " -> outbox");
            } catch (Exception e) { Log.w(TAG, "could not recover " + f.getName(), e); }
        }
        if (n > 0) {
            final int count = n;
            new Handler(Looper.getMainLooper()).post(() -> android.widget.Toast.makeText(c.getApplicationContext(),
                    count == 1 ? "Recovered your unfinished message · sending to Wizard" : "Recovered " + count + " unfinished messages · sending to Wizard",
                    android.widget.Toast.LENGTH_LONG).show());
        }
    }

    CaptureStore store() { return store; }

    boolean listening() { return listening; }

    int shotCount() { return shots.size(); }

    /** Everything this take carries: screenshots, pictures and files. */
    int attachedCount() { return shots.size() + picked.size(); }

    /** One cap for the whole take: four screenshots with the switch off (as before), eight things with it on. */
    int attachCap() { return AttachPolicy.MAX; }

    int photoCount() {
        int n = 0;
        for (EverywhereOutbox.Attachment a : picked) if (AttachPolicy.KIND_PHOTO.equals(a.kind)) n++;
        return n;
    }

    String attachCounts(int added, int skipped, int tooBig) {
        int pictures = photoCount();
        return AttachPolicy.counts(shots.size(), pictures, picked.size() - pictures, added, skipped, tooBig);
    }

    /** Attach a screenshot to the take in progress. False when nothing is being recorded or the take is full. */
    boolean addShot(byte[] png) {
        if (!listening || png == null || png.length == 0 || attachedCount() >= attachCap()) return false;
        shots.add(png);
        Log.i(TAG, "screenshot attached " + shots.size() + " bytes=" + png.length);
        return true;
    }

    /* ---------------------------------------------------------------- Camera / Attach (wizard-os issue 655) */

    private boolean away, pausedForPick;
    private final Runnable awayTimeout = () -> {
        if (!away) return;
        Log.i(TAG, "picker never came back; the take goes on");
        View v = view;
        endAway();
        if (v == null) finishOnDismiss("pick-timeout");
        else v.onAttached(attachCounts(0, 0, 0));
    };

    /** True while the camera or the file picker is open for this take: hiding the orb then must not end it. */
    boolean away() { return away; }

    /** The camera or picker is opening: the take pauses (nothing is lost) until it comes back. */
    boolean beginAway() {
        if (!listening || away) return false;
        away = true;
        pausedForPick = false;
        if (!paused) { togglePause(); pausedForPick = paused; }
        main.removeCallbacks(awayTimeout);
        main.postDelayed(awayTimeout, AttachPolicy.AWAY_MS);
        Log.i(TAG, "away for camera/attach paused=" + paused);
        return true;
    }

    private void endAway() {
        main.removeCallbacks(awayTimeout);
        if (!away) return;
        away = false;
        if (pausedForPick && listening && paused) togglePause();
        pausedForPick = false;
    }

    /**
     * The camera or picker came back with these (possibly none). They join the take up to its cap and the recording
     * carries on. Returns true when a surface showed it; false = nothing is on screen and the caller shows the orb.
     */
    boolean pickDone(List<EverywhereOutbox.Attachment> got, int tooBig) {
        if (!away) { PickedFiles.drop(got); return view != null; }
        int added = 0, skipped = 0;
        if (got != null) for (EverywhereOutbox.Attachment a : got) {
            if (a == null || a.file == null || !a.file.isFile() || a.file.length() == 0) { if (a != null) PickedFiles.drop(a.file); continue; }
            if (!listening || attachedCount() >= attachCap()) { skipped++; PickedFiles.drop(a.file); continue; }
            picked.add(a);
            added++;
        }
        endAway();
        Log.i(TAG, "camera/attach back added=" + added + " skipped=" + skipped + " tooBig=" + tooBig + " total=" + attachedCount());
        String counts = attachCounts(added, skipped, tooBig);
        if (view == null) { lastCounts = counts; return false; }
        lastCounts = null;
        view.onAttached(counts);
        return true;
    }

    private String lastCounts;

    /** What the orb should show when it comes back after a picker (null when nothing is waiting). */
    String takeLastCounts() { String c = lastCounts; lastCounts = null; return c; }

    /**
     * The surface went away mid-take (Back, Home, screen off, another app). What was said is never lost:
     * if any speech was heard it is sent, exactly as if the pause had ended it; an empty take is dropped.
     * Only the Cancel button throws a take away on purpose.
     */
    void finishOnDismiss(String via) {
        DismissPolicy.Action a = DismissPolicy.onDismiss(listening, detector != null && detector.heardSpeech(), qaAudio != null);
        if (a == DismissPolicy.Action.NONE) return;
        Log.i(TAG, "dismissed while listening via=" + via + " action=" + a);
        if (a == DismissPolicy.Action.SEND) send(via);
        else discard();
    }

    /**
     * The surface was dismissed. A message still on its way finishes by itself in the outbox (saved on the phone
     * first), silently: no "still sending" / "sent" toasts hanging around (James, 10 Oct: snappy, no lingering).
     * Only trouble speaks up (queued toast, and the outbox's Not sent notification).
     */
    void noteDismissed() {
        if (sending && !reported) Log.i(TAG, "dismissed while sending; the outbox finishes it");
    }

    /** True once a take has been handed to the outbox (the surfaces close themselves right after). */
    boolean sending() { return sending; }

    /** Only a live recording blocks a new one: anything already said is in the outbox and delivers by itself. */
    boolean busy() { return listening; }

    /** The view that receives events; a new view takes over from the old one. */
    void attach(View v) { view = v; }

    void detach(View v) { if (view == v) view = null; }

    /**
     * Start listening. qa is a debug-only canned recording (the emulator has no microphone);
     * autoSendMs > 0 sends it automatically.
     */
    void start(File qa, long autoSendMs) {
        if (listening) return;
        discard();
        qaAudio = qa;
        if (qa == null && app.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitError("mic", "Open WizardOS once and allow the microphone.");
            return;
        }
        // One mic owner. A recording meeting lends it: it keeps recording and this take copies its stream (wizard-ux#2883);
        // a paused meeting just frees the mic. The lease goes back once this take is kept.
        String take = EverywhereOutbox.newId(EverywhereOutbox.SRC_SIDE);
        ai.wizards.os.mizel.MicLoan l = ai.wizards.os.mizel.MeetingLoans.acquire(app, ai.wizards.os.MicOwner.SIDE, "side", "ask", take, "", qa == null);
        if (l == null) {
            String why = ai.wizards.os.mizel.MicLoan.refusal();
            Log.i(TAG, "start refused: mic held by " + ai.wizards.os.MicOwner.holder() + " · " + why);
            android.widget.Toast.makeText(app, why, android.widget.Toast.LENGTH_LONG).show();
            emitError("mic", why);
            return;
        }
        loan = l; takeId = take; meetingEvent = l.borrowed ? l.eventId : "";
        boolean shared = l.borrowed && ai.wizards.os.mizel.MeetingRecorderService.lentStream(l.eventId);
        if (l.borrowed) Log.i(TAG, (shared ? "meeting keeps recording, sharing its stream for " : "meeting paused for ") + l.eventId);
        try {
            CaptureJournal.get(app); // Adopt legacy files before creating this take's file.
            // ADTS on internal storage: what was said survives the process dying mid-take (see recoverOrphans)
            recording = new File(takesDir(app), "side-" + System.currentTimeMillis() + ".aac");
            final File file = recording;
            ai.wizards.os.audio.PcmTee.Writer w = shared ? ai.wizards.os.audio.PcmTee.claim(file) : null;
            if (w != null) {
                tee = w;
                w.onLost(() -> main.post(() -> { if (tee == w) send("meeting-stopped"); }));
                CaptureJournal.get(app).register(takeId, "side", "note", recording, System.currentTimeMillis());
            } else {
            // The phone's mic, never a Bluetooth speaker's: MicRoute refuses a take Android puts elsewhere.
            MediaRecorder r = ai.wizards.os.audio.MicRoute.start(app,
                    () -> Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(app) : new MediaRecorder(),
                    (m, src) -> {
                        m.setAudioSource(src);
                        m.setOutputFormat(MediaRecorder.OutputFormat.AAC_ADTS);
                        m.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                        m.setAudioChannels(1);
                        m.setAudioSamplingRate(32000);
                        m.setAudioEncodingBitRate(64000);
                        m.setOutputFile(file.getAbsolutePath());
                    });
            recorder = r;
            CaptureJournal.get(app).register(takeId, "side", "note", recording, System.currentTimeMillis());
            }
        } catch (Exception e) {
            dropRecorder();
            if (qa == null) {
                endLoan("start_failed", "cancelled", "The microphone did not start");
                Log.w(TAG, "recorder failed", e);
                emitError("mic", ai.wizards.os.audio.MicRoute.why(e, "The microphone is busy. Try again in a moment."));
                return;
            }
            Log.i(TAG, "qa: no emulator mic, using qa_audio");
        }
        listening = true;
        startedAt = SystemClock.elapsedRealtime();
        detector = SilenceDetector.standard();
        Log.i(TAG, "listening");
        if (view != null) view.onBegin();
        main.post(meter);
        paused = false;
        if (autoSendMs > 0) main.postDelayed(qaSend = () -> { if (paused) main.postDelayed(qaSend, 500); else send("qa"); }, autoSendMs);
    }


    private final Runnable meter = new Runnable() {
        @Override
        public void run() {
            if (!listening) return;
            int amp = 0;
            MediaRecorder r = recorder;
            if (tee != null) amp = tee.amplitude();
            else if (r != null) {
                try {
                    amp = r.getMaxAmplitude();
                } catch (IllegalStateException e) {
                    return;
                }
            }
            if (view != null) view.onLevel(Math.min(1f, amp / 12000f));
            if (qaAudio == null && !paused) {
                SilenceDetector.Result res = detector.feed(amp, SystemClock.elapsedRealtime());
                if (res == SilenceDetector.Result.SEND) {
                    send("pause");
                    return;
                }
                if (res == SilenceDetector.Result.NOTHING_HEARD) {
                    Log.i(TAG, "nothing heard");
                    discard();
                    if (view != null) view.onNothing();
                    return;
                }
            }
            main.postDelayed(this, 90);
        }
    };

    void send(String via) {
        if (!listening) return;
        main.removeCallbacks(awayTimeout);
        away = false; pausedForPick = false;
        listening = false;
        main.removeCallbacks(meter);
        if (paused && recorder != null) try { recorder.resume(); } catch (IllegalStateException ignored) { }
        paused = false;
        MediaRecorder r = recorder;
        recorder = null;
        ai.wizards.os.audio.PcmTee.Writer w = tee;
        tee = null;
        long heldMs = SystemClock.elapsedRealtime() - startedAt;
        boolean ok = r != null || w != null;
        if (w != null) try { w.resume(); w.stop(); } catch (RuntimeException e) { ok = false; }
        if (r != null) {
            try {
                r.stop();
            } catch (RuntimeException e) {
                ok = false; // stop() throws when nothing was captured
            }
            r.release();
        }
        ai.wizards.os.MicOwner.release(ai.wizards.os.MicOwner.SIDE);
        final String take = takeId, event = meetingEvent;
        if (take != null) CaptureJournal.get(app).stopped(take);
        final File qa = qaAudio;
        final File audio = qa != null ? qa : recording;
        if (qa != null && recording != null) //noinspection ResultOfMethodCallIgnored
            CaptureJournal.get(app).releaseFile(recording, "side", null); // QA replacement is not proof of identical bytes.
        recording = null;
        if ((!ok && qa == null) || audio == null || !audio.isFile() || audio.length() < 512) {
            if (audio != null && qa == null) //noinspection ResultOfMethodCallIgnored
                CaptureJournal.get(app).releaseIfEmpty(audio, "side");
            endLoan("empty", "cancelled", "Nothing was recorded");
            if (view != null) view.onNothing();
            return;
        }
        boolean locked = keyguard != null && keyguard.isKeyguardLocked();
        Log.i(TAG, "sending via=" + via + " ms=" + heldMs + " locked=" + locked + " shots=" + shots.size() + (qa != null ? " qa_audio=" + qa.getName() : ""));
        // Same path as the floating orb: saved on the phone first, then words → Wizard, retried until it lands.
        // No draft, no confirm: holding the side button and talking is sending.
        final EverywhereOutbox.Item it;
        try {
            if (!event.isEmpty()) ai.wizards.os.mizel.MeetingLoans.note(app, event, ai.wizards.os.mizel.MeetingLoans.obj(
                    "event", "queued", "voiceTakeId", take, "deliveryKey", take));
            // Debug QA audio is a different file from the take the journal registered; it gets its own id.
            it = outbox().enqueueRecording(audio, EverywhereOutbox.SRC_SIDE, shots.isEmpty() ? null : new ArrayList<>(shots),
                    picked.isEmpty() ? null : new ArrayList<>(picked), locked, qa != null ? null : take, event);
            endLoan("stopped", null, null);
        } catch (Exception e) {
            endLoan("save_failed", "failed", "The recording could not be saved on the phone");
            Log.e(TAG, "could not keep the recording", e);
            emitError("net", "Couldn’t save that recording on the phone.");
            return;
        }
        shots.clear();
        picked.clear();
        pendingId = it.id;
        reported = false;
        sending = true;
        if (view != null) view.onSending(via);
        main.removeCallbacks(slow);
        main.postDelayed(slow, 15000);
    }

    /* ---------------------------------------------------------------- following the message */

    private String pendingId;
    private boolean reported;
    private EverywhereOutbox ob;

    private EverywhereOutbox outbox() {
        if (ob == null) {
            ob = EverywhereOutbox.get(app);
            ob.addListener(follow);
        }
        return ob;
    }

    /** Wizard is slow to answer: say it's safe on the phone and free the button. The outbox keeps going. */
    private final Runnable slow = () -> {
        if (pendingId == null || reported) return;
        EverywhereOutbox.Item it = ob == null ? null : ob.item(pendingId);
        queued(it != null && !it.error.isEmpty() ? it.error : "Still sending");
    };

    private void queued(String why) {
        reported = true;
        sending = false;
        Log.i(TAG, "queued: " + why);
        if (view != null) view.onQueued(why);
        else toast("Saved on your phone · sends when Wizard is back");
    }

    private final EverywhereOutbox.Listener follow = new EverywhereOutbox.Listener() {
        @Override
        public void onWords(EverywhereOutbox.Item it, String text) {
            if (!it.id.equals(pendingId)) return;
            store.add(text, System.currentTimeMillis());
            Log.i(TAG, "transcribed chars=" + text.length());
            if (view != null && !reported) view.onHeard(text, SystemClock.elapsedRealtime() - startedAt);
        }

        @Override
        public void onSent(EverywhereOutbox.Item it) {
            if (!it.id.equals(pendingId)) return;
            pendingId = null;
            sending = false;
            main.removeCallbacks(slow);
            Log.i(TAG, "delivered session=" + it.sessionId);
            if (view != null) view.onDelivered(it.sessionId);
        }

        @Override
        public void onOutboxChanged() {
            main.post(() -> {
                if (pendingId == null || ob == null) return;
                EverywhereOutbox.Item it = ob.item(pendingId);
                if (it == null || "empty".equals(it.state)) {     // nothing intelligible in the recording
                    pendingId = null; sending = false; main.removeCallbacks(slow);
                    if (view != null) view.onNothing();
                    else toast("Didn’t catch that");
                    return;
                }
                if (!reported && it.attempts > 0 && ("waiting".equals(it.state) || "failed".equals(it.state))) queued(it.error);
            });
        }
    };

    private Runnable qaSend;

    boolean paused() { return paused; }

    /** Pause / resume the recording (the Pause control). The pause detector stops its clock while paused. */
    void togglePause() {
        if (!listening) return;
        long now = SystemClock.elapsedRealtime();
        try {
            if (!paused) { if (recorder != null) recorder.pause(); if (tee != null) tee.pause(); detector.pause(now); }
            else { if (recorder != null) recorder.resume(); if (tee != null) tee.resume(); detector.resume(now); }
        } catch (IllegalStateException e) { Log.w(TAG, "pause failed", e); return; }
        paused = !paused;
        Log.i(TAG, paused ? "paused" : "resumed");
        if (view != null) view.onPaused(paused);
    }

    /**
     * The X: stop and throw the take away, except that a long one (an accident hurts) is kept for
     * Settings → Cancelled recordings. Returns true when kept.
     */
    boolean cancelByUser() {
        boolean kept = false;
        if (listening && recording != null && qaAudio == null) {
            long ms = SystemClock.elapsedRealtime() - startedAt;
            dropRecorder(); // closes the file
            kept = CaptureJournal.get(app).cancel(recording, "side", ms);
            recording = null;
        }
        discard();
        return kept;
    }

    /** Stop and throw the recording away (Back, cancel, screen off). Never sends. */
    void discard() {
        listening = false;
        paused = false;
        shots.clear();
        PickedFiles.drop(picked); // a cancelled or empty take never carries them
        picked.clear();
        main.removeCallbacks(awayTimeout);
        away = false; pausedForPick = false; lastCounts = null;
        main.removeCallbacks(meter);
        if (qaSend != null) main.removeCallbacks(qaSend);
        dropRecorder();
        endLoan("cancelled", "cancelled", null);
        if (recording != null) {
            //noinspection ResultOfMethodCallIgnored
            CaptureJournal.get(app).releaseIfEmpty(recording, "side");
            recording = null;
        }
    }

    /* ---------------------------------------------------------------- meeting microphone loan */

    private volatile ai.wizards.os.mizel.MicLoan loan;
    private String takeId;
    private String meetingEvent = "";

    /** Give the mic back (to the meeting when it lent it) and, for a borrowed take, set its transcript marker. */
    private void endLoan(String outcome, String status, String why) {
        ai.wizards.os.mizel.MicLoan l = loan;
        String event = meetingEvent;
        loan = null; takeId = null; meetingEvent = "";
        if (l == null) { ai.wizards.os.MicOwner.release(ai.wizards.os.MicOwner.SIDE); return; }
        ai.wizards.os.mizel.MeetingLoans.release(app, l, outcome);
        if (!event.isEmpty() && status != null)
            ai.wizards.os.mizel.MeetingLoans.note(app, event, ai.wizards.os.mizel.MeetingLoans.obj("event", status, "error", why));
    }

    private void dropRecorder() {
        ai.wizards.os.audio.PcmTee.Writer w = tee;
        tee = null;
        if (w != null) try { w.stop(); } catch (RuntimeException ignored) { }
        if (recorder != null) {
            try { recorder.stop(); } catch (RuntimeException ignored) { }
            recorder.release();
            recorder = null;
        }
    }

    /** The surface is gone (Back/Home) but the message is still on its way: say how it ended. */
    private void toast(String msg) {
        main.post(() -> {
            Log.i(TAG, "toast: " + msg);
            android.widget.Toast.makeText(app, msg, android.widget.Toast.LENGTH_SHORT).show();
        });
    }

    private void emitError(String kind, String msg) {
        if (view != null) view.onError(kind, msg);
    }

    /* ---------------------------------------------------------------- debug-only QA hook */

    /**
     * Debug builds only: a QA run stages files/qa_next.m4a; the next listen uses it (the emulator
     * has no microphone) and auto-sends after 2.5 s. Consumed once. Release builds never read it.
     */
    static File takeQaNext(Context c) {
        if (!BuildConfig.DEBUG) return null;
        File f = new File(c.getFilesDir(), "qa_next.m4a");
        if (!f.isFile()) return null;
        File used = new File(c.getFilesDir(), "qa_used.m4a");
        //noinspection ResultOfMethodCallIgnored
        if (used.exists() && !CaptureJournal.get(c).releaseFile(used, "side", null)) return null;
        return f.renameTo(used) ? used : null;
    }

    /** Debug builds only: files/qa_autosend_ms.txt overrides the QA auto-send delay (0 = never; QA ends the take). */
    static long qaAutoSendMs(Context c, long dflt) {
        if (!BuildConfig.DEBUG) return dflt;
        File f = new File(c.getFilesDir(), "qa_autosend_ms.txt");
        if (!f.isFile()) return dflt;
        try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
            byte[] b = new byte[32];
            int n = in.read(b);
            return n > 0 ? Long.parseLong(new String(b, 0, n, java.nio.charset.StandardCharsets.US_ASCII).trim()) : dflt;
        } catch (Exception e) { return dflt; }
    }
}
