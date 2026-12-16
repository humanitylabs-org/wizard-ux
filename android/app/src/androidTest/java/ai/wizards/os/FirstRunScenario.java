package ai.wizards.os;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Rect;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

import static org.junit.Assert.*;

/**
 * wizard-ux#2609: a phone with no Wizard opens on the welcome, in the real app on an emulator (no camera there).
 *  1. Welcome: "Welcome to Wizard", I have a Wizard above I don't have one yet (portrait).
 *  2. I have a Wizard opens Wizard's own scanner (title, Enter address instead); Back is the welcome again.
 *  3. Enter address instead: the form titled "Enter your Wizard's address" with the keyboard up; Back is the welcome.
 *  4. I don't have one yet: Get Wizard on your Mac (aiwizards.com/downloads, Copy, Send the link to myself, Back);
 *     turned to landscape it stays on that page; its Back is the welcome, buttons side by side.
 *  5. A good code connects straight away: the scanner's answer is stubbed with the test's localhost Wizard (the CI
 *     emulator has no camera) and I have a Wizard lands in that Wizard's shell with no form in between.
 * Run by {@link DeviceBridgeE2eTest}. Screenshots go to logcat (tag FirstRunShot, base64 PNG in chunks).
 */
final class FirstRunScenario {
    private static final String TAG = "WizardFirstRunQa";

    static void run(String origin) throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
        InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(c.getPackageName(), "android.permission.CAMERA");
        device.setOrientationNatural();
        Instrumentation.ActivityMonitor scanned = null;
        try {
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            // 1. The welcome, two choices stacked.
            visible(device, "Welcome to Wizard", 30000);
            UiObject2 have = visible(device, "I have a Wizard", 5000), none = visible(device, "I don't have one yet", 5000);
            Rect h = have.getVisibleBounds(), n = none.getVisibleBounds();
            assertTrue("portrait: I have a Wizard sits above I don't have one yet " + h + " " + n, h.bottom <= n.top);
            Thread.sleep(500); shot(device, c, "welcome");

            // 2. The scanner, and Back to the welcome.
            have.click();
            visible(device, "Scan your Wizard's code", 15000); visible(device, "Enter address instead", 5000);
            Thread.sleep(500); shot(device, c, "scanner");
            device.pressBack();
            visible(device, "Welcome to Wizard", 15000);
            assertFalse("Back from the scanner must not land on the form", device.hasObject(By.text("Enter your Wizard's address")));

            // 3. Enter address instead: the form with the keyboard up; Back to the welcome.
            visible(device, "I have a Wizard", 5000).click();
            visible(device, "Enter address instead", 15000).click();
            visible(device, "Enter your Wizard's address", 15000);
            assertTrue("the welcome leaves when the form opens", device.wait(Until.gone(By.text("Welcome to Wizard")), 5000));
            assertTrue("keyboard up on the address form", waitKeyboard(device, true));
            shot(device, c, "address");
            device.pressBack();
            if (device.hasObject(By.text("Enter your Wizard's address")) && !device.hasObject(By.text("Welcome to Wizard"))) device.pressBack();
            visible(device, "Welcome to Wizard", 15000);

            // 4. Get Wizard on your Mac; kept across rotation; Back; landscape buttons side by side.
            visible(device, "I don't have one yet", 5000).click();
            visible(device, "Get Wizard on your Mac", 15000); visible(device, "aiwizards.com/downloads", 5000);
            visible(device, "Send the link to myself", 5000);
            visible(device, "Copy", 5000).click(); copiedShows();
            Thread.sleep(400); shot(device, c, "mac");
            device.setOrientationLeft(); Thread.sleep(1500);
            visible(device, "Get Wizard on your Mac", 15000);
            visible(device, "aiwizards.com/downloads", 5000);
            shot(device, c, "mac-landscape");
            visible(device, "Back", 5000).click();
            visible(device, "Welcome to Wizard", 15000); Thread.sleep(600);
            have = visible(device, "I have a Wizard", 5000); none = visible(device, "I don't have one yet", 5000);
            h = have.getVisibleBounds(); n = none.getVisibleBounds();
            assertTrue("landscape: the two choices sit side by side " + h + " " + n, h.right <= n.left && Math.abs(h.centerY() - n.centerY()) < 8);
            shot(device, c, "welcome-landscape");

            // 5. A scanned Wizard code connects straight from the welcome.
            device.setOrientationNatural(); Thread.sleep(1200);
            scanned = InstrumentationRegistry.getInstrumentation().addMonitor(ScanActivity.class.getName(),
                    new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().putExtra(ScanActivity.EXTRA_TEXT, origin)), true);
            visible(device, "I have a Wizard", 15000).click();
            visible(device, "Device bridge verified", 45000);
            assertEquals("the scanner was asked once", 1, scanned.getHits());
            assertEquals(origin, ServerSettings.origin(c));
            Log.i(TAG, "first run ok");
        } finally {
            if (scanned != null) InstrumentationRegistry.getInstrumentation().removeMonitor(scanned);
            // The fixture Wizard closes after this scenario: leave the phone with no Wizard and on the home screen.
            device.pressHome();
            c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
            device.setOrientationNatural();
            device.unfreezeRotation();
        }
    }

    /**
     * Copy says "Copied ✓" for 1.8 s. Android 13+ also puts its own clipboard preview over the screen, and on Android 16
     * UiAutomator waits for that preview to settle (3 s on CI) before it reads the screen, past the label. So the label
     * is read from the app's own window (no idle wait), and the clipboard must hold the link.
     */
    private static void copiedShows() {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        long end = android.os.SystemClock.uptimeMillis() + 1500;
        boolean[] seen = {false};
        while (!seen[0] && android.os.SystemClock.uptimeMillis() < end) {
            inst.runOnMainSync(() -> {
                for (Activity a : androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance()
                        .getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED))
                    if (hasText(a.getWindow().getDecorView(), "Copied ✓")) seen[0] = true;
            });
            if (!seen[0]) android.os.SystemClock.sleep(50);
        }
        assertTrue("Copied ✓ shows after Copy", seen[0]);
        String[] clip = {null};
        inst.runOnMainSync(() -> {
            android.content.ClipboardManager cb = inst.getTargetContext().getSystemService(android.content.ClipboardManager.class);
            android.content.ClipData d = cb == null ? null : cb.getPrimaryClip();
            if (d != null && d.getItemCount() > 0) clip[0] = String.valueOf(d.getItemAt(0).getText());
        });
        assertEquals("Copy puts the download link on the clipboard", "https://" + FirstRunView.DOWNLOADS, clip[0]);
    }

    private static boolean hasText(android.view.View v, String text) {
        if (v instanceof android.widget.TextView && text.contentEquals(((android.widget.TextView) v).getText())) return v.isShown();
        if (v instanceof android.view.ViewGroup) {
            android.view.ViewGroup g = (android.view.ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) if (hasText(g.getChildAt(i), text)) return true;
        }
        return false;
    }

    private static UiObject2 visible(UiDevice device, String text, long ms) {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            UiObject2 hit = device.wait(Until.findObject(By.text(text)), 1500);
            if (hit != null) return hit;
            UiObject2 wait = device.findObject(By.res("android:id/aerr_wait")); // CI's "isn't responding" over the app
            if (wait != null) wait.click();
        }
        fail(text + " not visible; top=" + device.getCurrentPackageName());
        return null;
    }

    private static boolean waitKeyboard(UiDevice device, boolean shown) throws Exception {
        long end = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < end) {
            if (device.executeShellCommand("dumpsys input_method").contains("mInputShown=" + shown)) return true;
            Thread.sleep(250);
        }
        return false;
    }

    /** The emulator's real screen, logged (tag FirstRunShot, base64 PNG in chunks) for the pull request. */
    private static void shot(UiDevice device, Context c, String name) throws IOException {
        File f = new File(c.getCacheDir(), "first-run-" + name + ".png");
        if (!device.takeScreenshot(f, 0.4f, 90)) return;
        String all = android.util.Base64.encodeToString(Files.readAllBytes(f.toPath()), android.util.Base64.NO_WRAP);
        int count = (all.length() + 2999) / 3000;
        for (int i = 0; i < count; i++) Log.i("FirstRunShot", name + " " + i + "/" + count + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private FirstRunScenario() {}
}
