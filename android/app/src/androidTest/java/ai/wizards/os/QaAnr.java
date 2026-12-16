package ai.wizards.os;

import android.util.Log;

import androidx.test.uiautomator.UiDevice;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The launcher's "isn't responding" dialog (the Pixel Launcher on a busy CI emulator) takes the focus, so Back and
 * typing go to it instead of WizardOS, and UiAutomator can't read it to tap Wait. This closes it by stopping the
 * launcher, which Android starts again when Home is needed. Only the launcher: no other app is ever stopped, and
 * WizardOS's own dialog is left for the caller (wizard-ux issue 3021).
 */
final class QaAnr {
    private static final Pattern ANR = Pattern.compile("Application Not Responding: ([A-Za-z0-9_.]+)");

    private QaAnr() { }

    /** Closes the launcher's "isn't responding" dialog; true when there was one. */
    static boolean clearLauncher(UiDevice device) {
        try {
            String launcher = device.getLauncherPackageName();
            Matcher m = ANR.matcher(device.executeShellCommand("dumpsys window windows"));
            boolean found = false;
            while (m.find()) {
                String pkg = m.group(1);
                if (!pkg.equals(launcher)) continue;
                Log.w("WizardQaAnr", pkg + " isn't responding over the test: stopped so its dialog goes");
                device.executeShellCommand("am force-stop " + pkg);
                found = true;
            }
            return found;
        } catch (java.io.IOException e) {
            Log.w("WizardQaAnr", "dumpsys window: " + e);
            return false;
        }
    }
}
