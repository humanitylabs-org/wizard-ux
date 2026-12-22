package ai.wizards.os.everywhere;

import android.app.Instrumentation;
import android.content.Context;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 3199: the floating orb jumped to the bottom middle when the phone turned to landscape. On the real
 * service and window, with the screen rotated by the system:
 *  1. Saved flush bottom-right in portrait, then landscape: flush on the right edge, in the lower part of the screen.
 *  2. Back to portrait: exactly the portrait spot again.
 *  3. Dragged (a real swipe) to the left edge in landscape: back in portrait the portrait spot is unchanged, and in
 *     landscape again the orb is on its landscape spot (left edge), not the portrait one.
 *  4. A portrait spot flush left at mid-height: landscape puts it flush left, about mid-height.
 * Run by DeviceBridgeE2eTest.
 */
public final class OrbRotationScenario {
    private static final String TAG = "WizardOrbRotation";

    private OrbRotationScenario() { }

    public static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        String pkg = c.getPackageName();
        shell(inst, "appops set " + pkg + " SYSTEM_ALERT_WINDOW allow");
        shell(inst, "input keyevent KEYCODE_WAKEUP");
        shell(inst, "wm dismiss-keyguard");
        shell(inst, "settings put system accelerometer_rotation 0");
        rotate(inst, 0);
        // A screen that turns with the phone (the launcher may be portrait-only), as with full-screen YouTube.
        shell(inst, "am start -W -a android.settings.SETTINGS");
        SystemClock.sleep(1500);
        assertTrue("overlay permission", EverywhereService.overlayAllowed(c));
        EverywhereService.setHidden(c, false);
        android.content.SharedPreferences.Editor e = EverywhereService.prefs(c).edit();
        for (String k : new String[]{"", "l", "kb", "kbl"}) for (String f : new String[]{"x", "y", "w", "h"}) e.remove(k + f);
        e.commit();
        inst.runOnMainSync(EverywhereService::qaOutsideTheApp);
        try {
            // 1. Flush bottom-right in portrait (a spot saved before 3199: pixels only), then landscape.
            EverywhereService.prefs(c).edit().putInt("x", 100_000).putInt("y", 100_000).commit();
            assertEquals("", EverywhereService.setEnabled(c, true));
            EverywhereService s = waitAttached(inst, "switched on");
            int[] p0 = waitShape(inst, s, false, "portrait");
            int size = p0[2], margin = p0[3];
            assertEquals("portrait: flush right", p0[4] - size - margin, p0[0]);
            int[] l1 = rotateTo(inst, s, 1, true, "landscape");
            log("landscape from bottom-right", l1);
            assertTrue("landscape: flush on the right edge, not the middle (x=" + l1[0] + " of " + l1[4] + ")",
                    l1[0] >= l1[4] - size - margin * 2);
            assertTrue("landscape: lower part of the screen (y=" + l1[1] + " of " + l1[5] + ")", l1[1] + size / 2 > l1[5] / 2);
            clearOfSideBars(inst, s, "landscape, flush right");

            // 2. Back to portrait: exactly where it was.
            int[] p1 = rotateTo(inst, s, 0, false, "portrait again");
            assertTrue("portrait again: the same spot (" + p0[0] + "," + p0[1] + " -> " + p1[0] + "," + p1[1] + ")",
                    Math.abs(p1[0] - p0[0]) <= 3 && Math.abs(p1[1] - p0[1]) <= 3);

            // 3. Dragged to the left edge in landscape: the portrait spot stays, the landscape spot is kept.
            int[] l2 = rotateTo(inst, s, 1, true, "landscape for the drag");
            int[] on = onMain(inst, s::qaOnScreen);
            int fx = on[0] + size / 2, fy = on[5] + size / 2;
            shell(inst, "input swipe " + fx + " " + fy + " " + (size) + " " + Math.max(size, fy - l2[5] / 3) + " 900");
            SystemClock.sleep(1500);
            int[] l3 = onMain(inst, s::qaSpot);
            log("landscape after the drag", l3);
            assertEquals("landscape drag: tucked to the left edge", margin, l3[0]);
            int[] p2 = rotateTo(inst, s, 0, false, "portrait after the landscape drag");
            assertTrue("portrait after a landscape drag: the portrait spot is unchanged (" + p0[0] + "," + p0[1] + " -> " + p2[0] + "," + p2[1] + ")",
                    Math.abs(p2[0] - p0[0]) <= 3 && Math.abs(p2[1] - p0[1]) <= 3);
            int[] l4 = rotateTo(inst, s, 1, true, "landscape again");
            assertTrue("landscape again: the landscape spot (" + l3[0] + "," + l3[1] + " -> " + l4[0] + "," + l4[1] + ")",
                    Math.abs(l4[0] - l3[0]) <= 3 && Math.abs(l4[1] - l3[1]) <= 3);

            // 4. Flush left at mid-height in portrait, no landscape spot yet: flush left, about mid-height.
            rotateTo(inst, s, 0, false, "portrait for the left spot");
            EverywhereService.setEnabled(c, false);
            SystemClock.sleep(800);
            android.content.SharedPreferences.Editor e2 = EverywhereService.prefs(c).edit();
            for (String k : new String[]{"", "l"}) for (String f : new String[]{"x", "y", "w", "h"}) e2.remove(k + f);
            e2.putInt("x", margin).putInt("y", p0[5] / 2 - size / 2).putInt("w", p0[4]).putInt("h", p0[5]).commit();
            inst.runOnMainSync(EverywhereService::qaOutsideTheApp);
            assertEquals("", EverywhereService.setEnabled(c, true));
            EverywhereService s2 = waitAttached(inst, "switched on with a left spot");
            // The other landscape (rotation 270): a side bar or cutout there is on the left.
            int[] l5 = rotateTo(inst, s2, 3, true, "landscape from the left edge");
            clearOfSideBars(inst, s2, "landscape, flush left");
            log("landscape from mid-left", l5);
            assertEquals("landscape: flush left", margin, l5[0]);
            assertTrue("landscape: about mid-height (centre " + (l5[1] + size / 2) + " of " + l5[5] + ")",
                    Math.abs(l5[1] + size / 2 - l5[5] / 2) <= l5[5] / 10);
        } finally {
            rotate(inst, 0);
            shell(inst, "settings put system accelerometer_rotation 1");
            EverywhereService.setEnabled(c, false);
            android.content.SharedPreferences.Editor e3 = EverywhereService.prefs(c).edit();
            for (String k : new String[]{"", "l", "kb", "kbl"}) for (String f : new String[]{"x", "y", "w", "h"}) e3.remove(k + f);
            e3.commit();
            shell(inst, "input keyevent KEYCODE_HOME");
            SystemClock.sleep(1000);
        }
    }

    /** The orb window on the real screen is beside the side navigation bar and cutout, never under them. */
    private static void clearOfSideBars(Instrumentation inst, EverywhereService s, String what) {
        int[] o = onMain(inst, s::qaOnScreen);
        Log.i(TAG, what + ": window on screen " + o[0] + ".." + o[1] + " of " + o[4] + ", side bars " + o[2] + " / " + o[3]);
        assertTrue(what + ": not under a left bar (" + o[0] + " < " + o[2] + ")", o[0] >= o[2]);
        assertTrue(what + ": not under a right bar (" + o[1] + " > " + (o[4] - o[3]) + ")", o[1] <= o[4] - o[3]);
    }

    private static void rotate(Instrumentation inst, int r) {
        shell(inst, "settings put system user_rotation " + r);
        shell(inst, "wm user-rotation lock " + r);
    }

    private static int[] rotateTo(Instrumentation inst, EverywhereService s, int r, boolean landscape, String what) {
        rotate(inst, r);
        return waitShape(inst, s, landscape, what);
    }

    /** Waits until the service sees a screen of that shape and has placed the orb on it (settled for 600 ms). */
    private static int[] waitShape(Instrumentation inst, EverywhereService s, boolean landscape, String what) {
        long end = SystemClock.uptimeMillis() + 15_000;
        int[] last = null; long since = 0;
        while (SystemClock.uptimeMillis() < end) {
            int[] q = onMain(inst, s::qaSpot);
            boolean ok = (q[4] > q[5]) == landscape && q[0] >= 0;
            if (ok && last != null && q[0] == last[0] && q[1] == last[1] && q[4] == last[4]) {
                if (SystemClock.uptimeMillis() - since >= 600) { log(what, q); return q; }
            } else { since = SystemClock.uptimeMillis(); }
            last = ok ? q : null;
            SystemClock.sleep(100);
        }
        fail(what + ": the screen never turned " + (landscape ? "landscape" : "portrait") + " (last " + java.util.Arrays.toString(onMain(inst, s::qaSpot)) + ")");
        return null;
    }

    private static EverywhereService waitAttached(Instrumentation inst, String what) {
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end) {
            EverywhereService s = EverywhereService.qaLive();
            if (s != null && onMain(inst, () -> s.qaAttached() && s.qaWindow() != null && s.qaWindow().isAttachedToWindow())) return s;
            SystemClock.sleep(100);
        }
        fail(what + ": orb not attached");
        return null;
    }

    private static void log(String what, int[] q) {
        Log.i(TAG, what + ": orb at " + q[0] + "," + q[1] + " size " + q[2] + " margin " + q[3] + " on " + q[4] + "x" + q[5]);
    }

    interface Get<T> { T get(); }

    private static <T> T onMain(Instrumentation inst, Get<T> g) {
        AtomicReference<T> out = new AtomicReference<>();
        inst.runOnMainSync(() -> out.set(g.get()));
        return out.get();
    }

    private static void shell(Instrumentation inst, String cmd) {
        try (android.os.ParcelFileDescriptor pfd = inst.getUiAutomation().executeShellCommand(cmd);
             java.io.InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            byte[] buf = new byte[4096]; StringBuilder out = new StringBuilder(); int n;
            while ((n = in.read(buf)) > 0) out.append(new String(buf, 0, n, java.nio.charset.StandardCharsets.UTF_8));
            Log.i(TAG, cmd + " -> " + out.toString().trim());
        } catch (java.io.IOException e) { Log.w(TAG, cmd + ": " + e); }
    }
}
