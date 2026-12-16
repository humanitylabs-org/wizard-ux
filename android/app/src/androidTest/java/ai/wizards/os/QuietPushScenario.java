package ai.wizards.os;

import android.Manifest;
import android.app.Instrumentation;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import android.util.Base64;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import ai.wizards.os.badge.UnreadBadges;
import ai.wizards.os.notify.AppPush;
import ai.wizards.os.notify.QuietPushPolicy;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import static org.junit.Assert.*;

/**
 * humanitylabs-org/notifications issue 34: the always-there "Ready for app notifications" line is gone, on for
 * everyone (switch wizard/phone-quiet-push removed). What the shade holds, read from Android itself
 * (NotificationManager.getActiveNotifications):
 *  1. Something unread: one line, the Messenger Unread one, and it is the push service's foreground notification
 *     (so the line to the box, and instant delivery on a locked phone, stays up).
 *  2. Nothing unread: still one line, with no title and no text, on the push service's silent channel; the
 *     service still runs (a zero never cancels it).
 * Logs a 412 px wide picture of the opened shade for each step (tag QuietPushShot, base64 PNG in chunks).
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class QuietPushScenario {
    private static final String TAG = "WizardQuietPush";

    private QuietPushScenario() { }

    static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        UiDevice device = UiDevice.getInstance(inst);
        if (Build.VERSION.SDK_INT >= 33) inst.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS);
        // Android refuses a foreground service start from the background; the test process is not on screen, so it
        // goes on the temporary allowlist the way a push or an alarm would put it.
        shell(inst, "cmd deviceidle tempwhitelist -d 300000 " + c.getPackageName());
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        try {
            AppPush.ensure(c);

            // 1. Something unread: one line, the Unread one, held by the service.
            UnreadBadges.applyCount(c, 0);
            UnreadBadges.applyCount(c, 3);
            List<StatusBarNotification> on = waitFor(nm, "3 unread: only the Unread line", s -> ids(s).equals(List.of(QuietPushPolicy.UNREAD_ID)) && fgs(s.get(0)) && "3 unread".equals(text(s.get(0))));
            // (the count of 0 just before posts the bare line first: wait for the 3 to replace it, not for any line)
            StatusBarNotification one = on.get(0);
            assertEquals("Messenger", title(one));
            assertEquals("3 unread", text(one));
            assertTrue("the service holds it", fgs(one));
            Log.i(TAG, "3 unread: " + describe(on));
            shot(device, "on-unread");

            // 2. Nothing unread: one bare line, no words, the service still holds it.
            UnreadBadges.applyCount(c, 0);
            List<StatusBarNotification> bare = waitFor(nm, "nothing unread: one bare line", s -> ids(s).equals(List.of(QuietPushPolicy.UNREAD_ID)) && title(s.get(0)) == null);
            StatusBarNotification b = bare.get(0);
            assertNull("no title", title(b));
            assertNull("no text", text(b));
            assertTrue("the service still holds it", fgs(b));
            // The push service's own silent channel (Android lifts a foreground service's MIN channel to LOW: it
            // stays in Silent, with no sound and no status-bar icon).
            assertEquals("the push service's silent channel", "wizard-push", b.getNotification().getChannelId());
            assertTrue("silent", nm.getNotificationChannel("wizard-push").getImportance() <= NotificationManager.IMPORTANCE_LOW);
            Log.i(TAG, "0 unread: " + describe(bare));
            shot(device, "on-bare");
        } finally {
            UnreadBadges.applyCount(c, 0);
            device.pressHome();
        }
    }

    private static void shell(Instrumentation inst, String cmd) {
        try (android.os.ParcelFileDescriptor pfd = inst.getUiAutomation().executeShellCommand(cmd);
             java.io.InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            byte[] buf = new byte[4096]; StringBuilder out = new StringBuilder(); int n;
            while ((n = in.read(buf)) > 0) out.append(new String(buf, 0, n, java.nio.charset.StandardCharsets.UTF_8));
            Log.i(TAG, cmd + " -> " + out.toString().trim());
        } catch (java.io.IOException e) { Log.w(TAG, cmd + ": " + e); }
    }

    interface Check { boolean ok(List<StatusBarNotification> s); }

    private static List<StatusBarNotification> ours(NotificationManager nm) {
        List<StatusBarNotification> out = new ArrayList<>();
        for (StatusBarNotification s : nm.getActiveNotifications()) {
            if (s.getId() == QuietPushPolicy.UNREAD_ID) out.add(s);
        }
        return out;
    }

    private static List<StatusBarNotification> waitFor(NotificationManager nm, String what, Check check) {
        long end = SystemClock.uptimeMillis() + 15_000;
        List<StatusBarNotification> s = ours(nm);
        while (SystemClock.uptimeMillis() < end) {
            s = ours(nm);
            if (check.ok(s)) return s;
            SystemClock.sleep(250);
        }
        fail(what + ": shade has " + describe(s));
        return s;
    }

    private static List<Integer> ids(List<StatusBarNotification> s) {
        List<Integer> out = new ArrayList<>();
        for (StatusBarNotification n : s) out.add(n.getId());
        return out;
    }

    private static String title(StatusBarNotification s) {
        CharSequence t = s.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE);
        return t == null ? null : t.toString();
    }

    private static String text(StatusBarNotification s) {
        CharSequence t = s.getNotification().extras.getCharSequence(Notification.EXTRA_TEXT);
        return t == null ? null : t.toString();
    }

    private static boolean fgs(StatusBarNotification s) { return (s.getNotification().flags & Notification.FLAG_FOREGROUND_SERVICE) != 0; }

    private static String describe(List<StatusBarNotification> s) {
        StringBuilder b = new StringBuilder("[");
        for (StatusBarNotification n : s) b.append(n.getId()).append(' ').append(n.getNotification().getChannelId()).append(" '").append(title(n)).append("' '").append(text(n)).append("'").append(fgs(n) ? " fgs" : "").append("; ");
        return b.append(']').toString();
    }

    /** The opened shade, 412 px wide, as a base64 PNG in the log (the pull request's Before / After pictures). */
    private static void shot(UiDevice device, String name) {
        try {
            device.openNotification();
            SystemClock.sleep(2500);
            File f = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir(), "quiet-push-" + name + ".png");
            if (!device.takeScreenshot(f)) { Log.w(TAG, "no screenshot " + name); return; }
            Bitmap full = BitmapFactory.decodeFile(f.getPath());
            Bitmap b = Bitmap.createScaledBitmap(full, 412, Math.round(full.getHeight() * 412f / full.getWidth()), true);
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, png);
            String all = Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP);
            int n = (all.length() + 2999) / 3000;
            for (int i = 0; i < n; i++) Log.i("QuietPushShot", name + " " + i + "/" + n + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        } catch (RuntimeException e) {
            Log.w(TAG, "shot " + name + ": " + e);
        } finally {
            device.pressBack();
            SystemClock.sleep(500);
        }
    }
}
