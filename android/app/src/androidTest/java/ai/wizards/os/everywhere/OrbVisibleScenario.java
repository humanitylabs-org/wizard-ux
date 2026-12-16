package ai.wizards.os.everywhere;

import android.Manifest;
import android.app.Instrumentation;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 2317: the floating orb went fully invisible but still caught taps, and switching Wizard Everywhere
 * off and on in Settings did not bring it back (only a force stop did). On the real service and window:
 *  1. Switched on: the orb's window is attached, its page drew a frame, and the orb is visibly drawn on screen.
 *  2. With the page forced blank (it draws nothing), the native still behind it is visibly drawn and (issue 2351)
 *     looks like the live orb: its colour matches the live orb's and the white mic is on it.
 *  3. A screenshot whose answer never comes: the orb is see-through at once and visible again within ~2 s, and no
 *     capture is left pending (so the next one can attach).
 *  4. 20 screen off / on rounds, with a forced WebGL context loss on every fifth: after every wake the window is
 *     opaque and the page draws a frame; visibly drawn at the end.
 *  5. A stale app take (appVoice left by a crashed or reloaded app page): the Settings switch off and on still
 *     builds a new window, which is visibly drawn; the app page going away clears the stale take.
 *  6. (issue 2351) A slow phone whose orb page takes 4.5 s to load: the live page still comes up and stays.
 * "Visibly drawn" compares a screen picture with the orb's window shown against one with it hidden, over the
 * middle of the orb. Logs the blank-page picture (tag OrbVisibleShot, base64 PNG in chunks). Run by DeviceBridgeE2eTest.
 */
public final class OrbVisibleScenario {
    private static final String TAG = "WizardOrbVisible";

    private OrbVisibleScenario() { }

    public static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        String pkg = c.getPackageName();
        shell(inst, "appops set " + pkg + " SYSTEM_ALERT_WINDOW allow");
        shell(inst, "cmd deviceidle tempwhitelist -d 300000 " + pkg);
        if (Build.VERSION.SDK_INT >= 33) inst.getUiAutomation().grantRuntimePermission(pkg, Manifest.permission.POST_NOTIFICATIONS);
        // A carried app take makes the orb a microphone foreground service, as on an owner's phone.
        inst.getUiAutomation().grantRuntimePermission(pkg, Manifest.permission.RECORD_AUDIO);
        shell(inst, "input keyevent KEYCODE_WAKEUP");
        shell(inst, "wm dismiss-keyguard");
        shell(inst, "input keyevent KEYCODE_HOME");
        SystemClock.sleep(1000);
        assertTrue("overlay permission", EverywhereService.overlayAllowed(c));
        EverywhereService.setHidden(c, false);
        inst.runOnMainSync(EverywhereService::qaOutsideTheApp);
        try {
            // 1. Switched on.
            assertEquals("", EverywhereService.setEnabled(c, true));
            EverywhereService s = waitDrawn(inst, "switched on");
            View first = onMain(inst, s::qaWindow);
            assertVisible(inst, s, "switched on", "live");
            SystemClock.sleep(2500); // the live orb settles into its still resting frame
            double[] live = look(inst, s, "live");

            // 2. The page draws nothing: the still under it is still there, and (issue 2351) it looks like the live orb,
            //    white mic included, not the old glossy picture.
            inst.runOnMainSync(() -> s.qaPageJs("document.documentElement.style.visibility='hidden'"));
            SystemClock.sleep(800);
            assertVisible(inst, s, "page blank", "page-blank");
            double[] still = look(inst, s, "page blank");
            assertTrue("page blank: the white mic is on the still (" + still[3] + ")", still[3] > 0.02);
            for (int k = 0; k < 3; k++) {
                assertTrue("page blank: the still's colour matches the live orb (channel " + k + ": " + Math.round(still[k]) + " vs " + Math.round(live[k]) + ")",
                        Math.abs(still[k] - live[k]) < 40);
            }
            inst.runOnMainSync(() -> s.qaPageJs("document.documentElement.style.visibility=''"));

            // 3. A screenshot that never answers.
            inst.runOnMainSync(s::qaCaptureNeverAnswers);
            long t0 = SystemClock.uptimeMillis();
            assertEquals("the orb steps out of the picture", 0f, onMain(inst, () -> s.qaWindow().getAlpha()), 0.001f);
            while (SystemClock.uptimeMillis() - t0 < 4000 && (onMain(inst, s::qaShotPending) || onMain(inst, () -> s.qaWindow().getAlpha()) < 1f)) SystemClock.sleep(50);
            long back = SystemClock.uptimeMillis() - t0;
            Log.i(TAG, "screenshot with no answer: orb visible again after " + back + " ms");
            assertFalse("no capture left pending", onMain(inst, s::qaShotPending));
            assertEquals("visible again", 1f, onMain(inst, () -> s.qaWindow().getAlpha()), 0.001f);
            assertTrue("within about 2 s (" + back + " ms)", back <= 2600);
            assertVisible(inst, s, "after a screenshot with no answer", null);

            // 4. Sleep / wake, with WebGL context losses.
            for (int i = 1; i <= 20; i++) {
                if (i % 5 == 0) {
                    inst.runOnMainSync(() -> s.qaPageJs("var g=Orb.canvas.getContext('webgl');var x=g&&g.getExtension('WEBGL_lose_context');x&&x.loseContext()"));
                    SystemClock.sleep(150);
                }
                inst.runOnMainSync(() -> s.qaScreen(true));
                SystemClock.sleep(150);
                inst.runOnMainSync(() -> s.qaScreen(false));
                long end = SystemClock.uptimeMillis() + 3000;
                while (SystemClock.uptimeMillis() < end && !s.qaFrameDrawn()) SystemClock.sleep(50);
                assertTrue("wake " + i + ": page drew a frame", s.qaFrameDrawn());
                assertEquals("wake " + i + ": opaque", 1f, onMain(inst, () -> s.qaWindow().getAlpha()), 0.001f);
            }
            assertVisible(inst, s, "after 20 wakes", null);

            // 5. A stale app take, then the Settings switch off and on.
            EverywhereService.qaSetAppVoice("listen");
            EverywhereService.setEnabled(c, false);
            SystemClock.sleep(1500);
            inst.runOnMainSync(EverywhereService::qaOutsideTheApp);
            assertEquals("", EverywhereService.setEnabled(c, true));
            SystemClock.sleep(500);
            EverywhereService s2 = waitDrawn(inst, "switched off and on with a stale app take");
            View again = onMain(inst, s2::qaWindow);
            assertNotSame("switching off and on builds a new window", first, again);
            assertVisible(inst, s2, "switched off and on with a stale app take", null);
            EverywhereService.appPageGone(c, "qa");
            assertFalse("the app page going away clears the stale take", EverywhereService.appIsRecording());

            // 6. A slow phone (issue 2351): every orb page load takes 4.5 s, longer than the guard's 3 s check. The
            //    live page must still come up and stay, instead of the guard giving up on it and leaving the picture.
            slowPhone(inst, c);
        } finally {
            EverywhereService.qaSlowPage(0);
            EverywhereService.qaSetAppVoice(null);
            EverywhereService.setEnabled(c, false);
            SystemClock.sleep(1000);
        }
    }

    private static void slowPhone(Instrumentation inst, Context c) {
        EverywhereService.qaSlowPage(4500);
        EverywhereService.setEnabled(c, false);
        SystemClock.sleep(1500);
        inst.runOnMainSync(EverywhereService::qaOutsideTheApp);
        assertEquals("", EverywhereService.setEnabled(c, true));
        long t0 = SystemClock.uptimeMillis();
        EverywhereService s = null;
        while (SystemClock.uptimeMillis() - t0 < 30_000) {
            EverywhereService x = EverywhereService.qaLive();
            if (x != null && onMain(inst, () -> x.qaAttached() && x.qaPage() != null && x.qaPageReady()) && x.qaFrameDrawn()) { s = x; break; }
            SystemClock.sleep(100);
        }
        EverywhereService x = EverywhereService.qaLive();
        Log.i(TAG, "slow phone: live page drawn after " + (SystemClock.uptimeMillis() - t0) + " ms, page="
                + (x != null && onMain(inst, () -> x.qaPage() != null)));
        assertNotNull("slow phone: the live orb page comes up (the guard waits for a slow load instead of giving up)", s);
        final EverywhereService live = s;
        // Through three more guard rounds: the live page stays.
        SystemClock.sleep(10_000);
        assertTrue("slow phone: the live page is still there 10 s later", onMain(inst, () -> live.qaPage() != null && live.qaPageReady()));
        EverywhereService.qaSlowPage(0);
        assertVisible(inst, live, "slow phone", null);
    }

    interface Get<T> { T get(); }

    private static <T> T onMain(Instrumentation inst, Get<T> g) {
        AtomicReference<T> out = new AtomicReference<>();
        inst.runOnMainSync(() -> out.set(g.get()));
        return out.get();
    }

    private static EverywhereService waitDrawn(Instrumentation inst, String what) {
        long end = SystemClock.uptimeMillis() + 15_000;
        while (SystemClock.uptimeMillis() < end) {
            EverywhereService s = EverywhereService.qaLive();
            if (s != null && onMain(inst, () -> s.qaAttached() && s.qaPageReady() && s.qaWindow() != null && s.qaWindow().isAttachedToWindow()) && s.qaFrameDrawn()) return s;
            SystemClock.sleep(100);
        }
        EverywhereService s = EverywhereService.qaLive();
        fail(what + ": orb not attached and drawn (service=" + (s != null)
                + (s == null ? "" : ", attached=" + onMain(inst, s::qaAttached) + ", pageReady=" + onMain(inst, s::qaPageReady) + ", frame=" + s.qaFrameDrawn()) + ")");
        return null;
    }

    /** The middle of the orb on screen differs from the same spot with the orb's window hidden. */
    private static void assertVisible(Instrumentation inst, EverywhereService s, String what, String shotName) {
        int[] box = onMain(inst, () -> {
            View w = s.qaWindow();
            int[] loc = new int[2];
            w.getLocationOnScreen(loc);
            return new int[] { loc[0], loc[1], w.getWidth(), w.getHeight() };
        });
        SystemClock.sleep(300);
        Bitmap on = inst.getUiAutomation().takeScreenshot();
        inst.runOnMainSync(() -> s.qaWindow().setVisibility(View.INVISIBLE));
        SystemClock.sleep(400);
        Bitmap off = inst.getUiAutomation().takeScreenshot();
        inst.runOnMainSync(() -> s.qaWindow().setVisibility(View.VISIBLE));
        assertNotNull(what + ": screenshot", on);
        assertNotNull(what + ": screenshot", off);
        int cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2, r = Math.round(box[2] * 0.2f);
        // Shown again: wait (3 s at most) until the screen is back to the picture with the window on, so the next
        // look never reads the screen before Android has drawn it again (Android 16 emulators take longer, issue 3021).
        long back0 = SystemClock.uptimeMillis();
        do { SystemClock.sleep(200); } while (SystemClock.uptimeMillis() - back0 < 3000 && !same(on, inst.getUiAutomation().takeScreenshot(), cx, cy, r));
        int n = 0, differ = 0;
        for (int y = cy - r; y < cy + r; y += 2) {
            for (int x = cx - r; x < cx + r; x += 2) {
                if (x < 0 || y < 0 || x >= on.getWidth() || y >= on.getHeight()) continue;
                int a = on.getPixel(x, y), b = off.getPixel(x, y);
                int d = Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255));
                n++;
                if (d > 30) differ++;
            }
        }
        Log.i(TAG, what + ": orb at " + box[0] + "," + box[1] + " " + box[2] + "x" + box[3] + ", " + differ + "/" + n + " pixels drawn");
        if (shotName != null) shot(on, box, shotName);
        assertTrue(what + ": the orb is visibly drawn (" + differ + "/" + n + " pixels differ from the screen without it)", n > 0 && differ * 2 > n);
    }

    /** Issue 2351: the orb's look on screen, over its middle (the sphere): mean red, green, blue and the share of
     *  white pixels (the mic). The old glossy picture is near black there with no white; the live orb is violet. */
    /** The two screen pictures look alike around (cx, cy): at least 9 in 10 sampled pixels within 30 of each other. */
    private static boolean same(Bitmap a, Bitmap b, int cx, int cy, int r) {
        if (a == null || b == null) return false;
        int n = 0, close = 0;
        for (int y = cy - r; y < cy + r; y += 4) {
            for (int x = cx - r; x < cx + r; x += 4) {
                if (x < 0 || y < 0 || x >= a.getWidth() || y >= a.getHeight() || x >= b.getWidth() || y >= b.getHeight()) continue;
                int p = a.getPixel(x, y), q = b.getPixel(x, y);
                int d = Math.abs(((p >> 16) & 255) - ((q >> 16) & 255)) + Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) + Math.abs((p & 255) - (q & 255));
                n++;
                if (d <= 30) close++;
            }
        }
        return n > 0 && close * 10 >= n * 9;
    }

    private static double[] look(Instrumentation inst, EverywhereService s, String what) {
        int[] box = onMain(inst, () -> {
            View w = s.qaWindow();
            int[] loc = new int[2];
            w.getLocationOnScreen(loc);
            return new int[] { loc[0], loc[1], w.getWidth(), w.getHeight() };
        });
        Bitmap on = inst.getUiAutomation().takeScreenshot();
        assertNotNull(what + ": screenshot", on);
        int cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2, r = Math.round(box[2] * 0.28f);
        double sr = 0, sg = 0, sb = 0; int n = 0, white = 0;
        for (int y = cy - r; y <= cy + r; y++) {
            for (int x = cx - r; x <= cx + r; x++) {
                if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r || x < 0 || y < 0 || x >= on.getWidth() || y >= on.getHeight()) continue;
                int p = on.getPixel(x, y), R = (p >> 16) & 255, G = (p >> 8) & 255, B = p & 255;
                sr += R; sg += G; sb += B; n++;
                if (R > 225 && G > 225 && B > 225) white++;
            }
        }
        double[] out = { sr / n, sg / n, sb / n, white / (double) n };
        Log.i(TAG, what + ": orb look rgb=" + Math.round(out[0]) + "," + Math.round(out[1]) + "," + Math.round(out[2]) + " white=" + out[3]);
        return out;
    }

    /** A 412 px wide crop around the orb, as a base64 PNG in the log. */
    private static void shot(Bitmap full, int[] box, String name) {
        try {
            int w = full.getWidth();
            int h = Math.min(full.getHeight(), Math.round(w * 0.6f));
            int top = Math.max(0, Math.min(full.getHeight() - h, box[1] + box[3] / 2 - h / 2));
            Bitmap crop = Bitmap.createBitmap(full, 0, top, w, h);
            Bitmap b = Bitmap.createScaledBitmap(crop, 412, Math.round(h * 412f / w), true);
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, png);
            String all = Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP);
            int k = (all.length() + 2999) / 3000;
            for (int i = 0; i < k; i++) Log.i("OrbVisibleShot", name + " " + i + "/" + k + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        } catch (RuntimeException e) { Log.w(TAG, "shot " + name + ": " + e); }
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
