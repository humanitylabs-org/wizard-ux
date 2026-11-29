package ai.wizards.os.audio;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioManager;
import android.media.AudioRecordingConfiguration;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.util.List;

/**
 * WizardOS never leaves the phone's Bluetooth in call mode (wizard-ux issue 2106).
 *
 * Any microphone a page opens in this app's WebView (an app frame, or the shell on an older phone app) makes the
 * WebView pick a "communication device" for it: a Bluetooth headset or speaker with a mic first. Android then moves
 * that device from the music profile (A2DP) to the call profile (HFP/SCO): music drops to call quality. Since
 * echo cancellation is off for phone mics (ux#1705) the WebView also never clears that device again, so the speaker
 * stays in call mode and the volume keys stay on the call stream until the app's process dies.
 *
 * This guard runs once per process (started by the app window). Whenever a communication device or Bluetooth SCO is
 * requested while no call window ({@link ai.wizards.os.call.CallAudio}) is open and the phone is not in a call, it
 * takes this app's request back: a quarter second after any of this app's recordings starts or ends (Android tells no
 * one about a route set in normal mode, so the recording is the signal), and when the device or the mode changes. Clearing only ever drops this
 * app's own request (Android keeps one per app), so another app's call is never touched. A page's mic then records
 * from the phone's own mic, which is what WizardOS records from anyway ({@link MicRoute}).
 * The decision itself is {@link #decide}, pure for unit tests.
 */
public final class CommRouteGuard {
    private static final String TAG = "WizardOSAudio";
    public static final int NONE = 0, CLEAR_DEVICE = 1, STOP_SCO = 2;
    /** The WebView sets the call mode right after it picks the device (a page's real call): look once it had time. */
    static final long SETTLE_MS = 250;

    private static int callWindows;
    private static boolean installed;
    private static AudioManager am;
    private static Handler main;
    private static int cleared;

    private CommRouteGuard() { }

    /**
     * What to undo now. {@code callWindow}: a call window holds the call audio; {@code mode}: AudioManager's mode;
     * {@code scoOn}: Bluetooth SCO is on (Android 11 and older, where the WebView starts SCO itself). From Android 12
     * on, clearing this app's communication device is always safe outside a call, so it is always done.
     */
    public static int decide(boolean callWindow, int mode, boolean scoOn, int sdk) {
        if (callWindow || CallHold.telephony(mode) || CallHold.voip(mode)) return NONE;
        if (sdk >= 31) return CLEAR_DEVICE;
        return scoOn ? STOP_SCO : NONE;
    }

    /** A call window opened ({@code true}) or closed: while one is open its call audio is left alone. */
    public static synchronized void callWindow(boolean open) {
        callWindows = Math.max(0, callWindows + (open ? 1 : -1));
        if (!open) later();
    }

    public static synchronized boolean callWindowOpen() { return callWindows > 0; }

    /** Whether the guard runs in this process. */
    public static synchronized boolean installed() { return installed; }

    /** How many times this process took a page's communication route back (for tests and logs). */
    public static synchronized int clearedCount() { return cleared; }

    /** Starts the guard for this process; later calls do nothing. */
    @SuppressWarnings("deprecation")
    public static synchronized void install(Context c) {
        if (installed || c == null) return;
        AudioManager a = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
        if (a == null) return;
        installed = true;
        am = a;
        main = new Handler(Looper.getMainLooper());
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                a.addOnCommunicationDeviceChangedListener(main::post, d -> later());
                a.addOnModeChangedListener(main::post, m -> later()); // a call that ended may leave the route behind
            }
            a.registerAudioRecordingCallback(new AudioManager.AudioRecordingCallback() {
                // A page mic starts (the WebView set its route just before) or the app's last recording ends.
                @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> configs) { later(); }
            }, main);
            if (Build.VERSION.SDK_INT < 31) {
                c.getApplicationContext().registerReceiver(new BroadcastReceiver() {
                    @Override public void onReceive(Context ctx, Intent i) {
                        int st = i.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, AudioManager.SCO_AUDIO_STATE_DISCONNECTED);
                        if (st == AudioManager.SCO_AUDIO_STATE_CONNECTED || st == AudioManager.SCO_AUDIO_STATE_CONNECTING) later();
                    }
                }, new IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED));
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "route guard: " + e);
        }
        later(); // a route left from before this window (a page reload, a restarted activity)
    }

    private static synchronized void later() {
        if (main == null) return;
        main.removeCallbacks(CHECK);
        main.postDelayed(CHECK, SETTLE_MS);
    }

    private static final Runnable CHECK = CommRouteGuard::check;

    @SuppressWarnings("deprecation")
    private static synchronized void check() {
        AudioManager a = am;
        if (a == null) return;
        int mode;
        boolean sco;
        try { mode = a.getMode(); sco = a.isBluetoothScoOn(); } catch (RuntimeException e) { return; }
        int what = decide(callWindowOpen(), mode, sco, Build.VERSION.SDK_INT);
        try {
            if (what == CLEAR_DEVICE && Build.VERSION.SDK_INT >= 31) {
                android.media.AudioDeviceInfo d = a.getCommunicationDevice();
                a.clearCommunicationDevice();
                cleared++;
                if (d != null && d.getType() != android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)
                    Log.i(TAG, "took back a page mic's communication route (" + MicRoute.typeName(d.getType()) + ")");
            } else if (what == STOP_SCO) {
                a.stopBluetoothSco();
                a.setBluetoothScoOn(false);
                cleared++;
                Log.i(TAG, "took back a page mic's Bluetooth SCO");
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "route guard check: " + e);
        }
    }
}
