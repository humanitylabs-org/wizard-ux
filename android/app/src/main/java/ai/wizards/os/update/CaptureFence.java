package ai.wizards.os.update;

import android.app.AppOpsManager;
import android.content.Context;
import android.os.Build;
import android.os.Process;
import android.util.Log;

import java.io.File;
import java.io.IOException;

import ai.wizards.os.BuildConfig;

/**
 * Is a recording (or a live microphone) in progress right now? The update commit fence, the web banner and the
 * Wizard-switch guard all ask, in every build: the sideload {@code Updater} and the Google Play build's
 * {@code Updater} both answer from here, so a server switch never strands a take whichever way the app was installed.
 */
public final class CaptureFence {
    static final String TAG = "WizardUpdate";

    private CaptureFence() {}

    /** Legacy callers ask about recording/mic use, not music playback. */
    public static boolean recording(Context c) {
        UpdatePolicy.Hold h = hold(c);
        return h == UpdatePolicy.Hold.TAKE || h == UpdatePolicy.Hold.MIC;
    }

    /** Fresh recording facts for both the commit fence and the web banner; no microphone claim inference. */
    public static boolean takeActive(Context c) {
        return ai.wizards.os.recording.RecorderService.active() != null
                || ai.wizards.os.everywhere.EverywhereService.appIsRecording()
                || ai.wizards.os.everywhere.EverywhereService.captureActive()
                || ai.wizards.os.assist.TakeRecovery.captureAlive()
                || (ai.wizards.os.mizel.MeetingRecorderService.live() != null
                    && !ai.wizards.os.mizel.MeetingRecorderService.updatePending(c));
    }

    static UpdatePolicy.Hold hold(Context c) {
        String holder = ai.wizards.os.MicOwner.holder();
        boolean alive = false;
        if (ai.wizards.os.MicOwner.ORB.equals(holder)) alive = ai.wizards.os.recording.RecorderService.serviceAlive();
        else if (ai.wizards.os.MicOwner.EVERYWHERE.equals(holder)) alive = ai.wizards.os.everywhere.EverywhereService.serviceAlive();
        else if (ai.wizards.os.MicOwner.MEETING.equals(holder)) alive = ai.wizards.os.mizel.MeetingRecorderService.serviceAlive();
        else if (ai.wizards.os.MicOwner.SIDE.equals(holder)) alive = ai.wizards.os.assist.TakeRecovery.captureAlive();
        boolean take = takeActive(c);
        Log.i(TAG, "hold holder=" + holder + " serviceAlive=" + alive + " recording=" + take);
        // Debug-only deterministic emulator holds. No override can hide an actual take.
        if (BuildConfig.DEBUG) {
            File fixture = new File(c.getFilesDir(), "qa_update_hold.txt");
            try {
                String value = new String(java.nio.file.Files.readAllBytes(fixture.toPath()), java.nio.charset.StandardCharsets.UTF_8).trim();
                if ("music".equals(value)) return UpdatePolicy.hold(take, holder != null, alive, true, false);
                if ("mic".equals(value)) return UpdatePolicy.hold(take, holder != null, alive, false, true);
            } catch (IOException ignored) { }
        }
        return UpdatePolicy.hold(take, holder != null, alive,
                ai.wizards.os.audio.BackgroundAudioService.active(), micActive(c));
    }

    private static boolean micActive(Context c) {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                AppOpsManager ops = c.getSystemService(AppOpsManager.class);
                if (ops != null && ops.isOpActive(AppOpsManager.OPSTR_RECORD_AUDIO, Process.myUid(), c.getPackageName())) return true;
            } catch (RuntimeException ignored) { }
        }
        return false;
    }
}
