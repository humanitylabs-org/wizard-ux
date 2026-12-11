package ai.wizards.os;

import android.Manifest;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import ai.wizards.os.recording.RecorderService;
import ai.wizards.os.recording.RecordingStore;
import ai.wizards.os.recording.SendHold;
import java.io.File;
import java.io.FileOutputStream;
import java.util.function.BooleanSupplier;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 2801: a voice note sat unsent for 26 minutes because the phone's "Sending to Wizard…" hold ended
 * as soon as the page had the take saved (recDone), before its transcription and run. On the emulator, with the real
 * RecorderService (debug builds stream files/qa_mic.aac instead of the microphone):
 *  1. The page says a message is on its way (sendHold true), the take stops and the page saves it (recDone), the screen
 *     goes off: WizardOS stays in the foreground ("Sending to Wizard…") well past the old release, until the page says
 *     nothing is left to send (sendHold false), then it lets go at once.
 *  2. An older page that never says sendHold: the hold ends a few seconds after recDone, as before.
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class SendHoldScenario {
    private SendHoldScenario() { }

    static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        UiDevice device = UiDevice.getInstance(inst);
        assertTrue(BuildConfig.DEBUG);
        inst.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33) inst.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS);
        File mic = new File(c.getFilesDir(), "qa_mic.aac");
        boolean ownMic = !mic.isFile();
        if (ownMic) try (FileOutputStream o = new FileOutputStream(mic)) { o.write(new byte[64_000]); }
        String first = null, second = null;
        // The page's bridge listens in the app; on CI's debug build (no Wizard, Connect screen) a stand-in does.
        RecorderService.Listener was = RecorderService.listener();
        if (was == null) RecorderService.setListener((type, id) -> { });
        try {
            device.wakeUp();
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            Thread.sleep(4_000); // WizardOS in front: a microphone foreground service may start

            // 1. A long note: still sending after it is saved and the screen is off.
            first = take(c);
            RecorderService.sendHold(true);
            RecorderService.stopNow(first, "app");
            assertTrue("the stopped take is held for sending", waitFor(RecorderService::holdingSend, 5_000));
            RecorderService.done(first);
            device.sleep();
            Thread.sleep(SendHold.GRACE_MS + 3 * SendHold.TICK_MS);
            assertTrue("still held while the page is sending, screen off, after recDone", RecorderService.holdingSend());
            assertTrue("the recorder service is still in the foreground", RecorderService.serviceAlive());
            assertTrue("the \"Sending to Wizard…\" notification shows", sendingShown(c));
            RecorderService.sendHold(false);
            assertTrue("let go once nothing is left to send", waitFor(() -> !RecorderService.serviceAlive(), 5_000));
            assertFalse(RecorderService.holdingSend());
            device.wakeUp();
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            Thread.sleep(3_000);

            // 2. An older page that never calls sendHold: released shortly after recDone, as before.
            second = take(c);
            RecorderService.stopNow(second, "app");
            assertTrue(waitFor(RecorderService::holdingSend, 5_000));
            RecorderService.done(second);
            Thread.sleep(1_000);
            assertTrue("a moment for the page's sendHold to arrive", RecorderService.holdingSend());
            assertTrue("released after recDone when the page never says it is sending",
                    waitFor(() -> !RecorderService.serviceAlive(), SendHold.GRACE_MS + 2 * SendHold.TICK_MS));
        } finally {
            if (was == null) RecorderService.setListener(null);
            RecorderService.sendHold(false);
            device.wakeUp();
            if (first != null) RecordingStore.get(c).delete(first);
            if (second != null) RecordingStore.get(c).delete(second);
            //noinspection ResultOfMethodCallIgnored
            if (ownMic) mic.delete();
            c.getSystemService(NotificationManager.class).cancelAll();
        }
    }

    private static String take(Context c) throws InterruptedException {
        String id = RecorderService.start(c, "auto");
        assertFalse("the recorder started: " + RecorderService.refusal(), id == null || id.isEmpty());
        assertTrue("the recorder service runs", waitFor(RecorderService::serviceAlive, 5_000));
        Thread.sleep(2_500);
        return id;
    }

    private static boolean sendingShown(Context c) {
        for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) {
            CharSequence t = n.getNotification().extras.getCharSequence(android.app.Notification.EXTRA_TITLE);
            if (t != null && t.toString().startsWith("Sending to Wizard")) return true;
        }
        return false;
    }

    private static boolean waitFor(BooleanSupplier ok, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (ok.getAsBoolean()) return true; Thread.sleep(200); }
        return ok.getAsBoolean();
    }
}
