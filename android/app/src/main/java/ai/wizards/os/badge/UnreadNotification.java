package ai.wizards.os.badge;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import ai.wizards.os.AppSessionActivity;
import ai.wizards.os.HomeScreenPolicy;
import ai.wizards.os.HomeScreenShortcuts;
import ai.wizards.os.notify.AppPush;
import ai.wizards.os.notify.QuietPushPolicy;

/**
 * (2) Secondary: one silent low-importance "Unread" notification carrying the count and the Messenger shortcut id,
 * so launchers that dot pinned shortcuts by shortcutId (Pixel/AOSP) and the Wizard app icon's own dot show it.
 * Cancelled at zero. Holds only a number: no sender or message text.
 *
 * The push service (notify/AppPush) shows its required notification under this same id while it runs
 * (humanitylabs-org/notifications issue 34, on for everyone; switch wizard/phone-quiet-push removed), so the owner
 * sees one line instead of two: this count when something is unread, a bare line with no words when nothing is
 * ({@link QuietPushPolicy}). While it does, a zero turns the line bare instead of cancelling it (Android ignores a
 * cancel of a foreground service's notification, which would leave the old count showing).
 */
public final class UnreadNotification implements BadgeSync.Mechanism {
    static final String CH = "unread";
    public static final int ID = QuietPushPolicy.UNREAD_ID;
    private final Context c;
    UnreadNotification(Context c) { this.c = c; }
    @Override public String id() { return "notify"; }
    @Override public boolean rateLimited() { return false; }

    @Override public boolean apply(int count) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return false;
        boolean shared = AppPush.sharesUnread();
        QuietPushPolicy.Shows shows = QuietPushPolicy.unread(shared, count);
        if (shows == QuietPushPolicy.Shows.NONE) { nm.cancel(ID); return true; }
        if (shows == QuietPushPolicy.Shows.BARE) { nm.notify(ID, AppPush.bare(c)); Log.i(UnreadBadges.TAG, "notification bare (shared)"); return true; }
        Notification n = build(c, count, shared);
        if (n == null) return false;
        nm.notify(ID, n);
        Log.i(UnreadBadges.TAG, "notification count=" + count + (shared ? " (shared)" : ""));
        return true;
    }

    /** Take the count off the tray: cancel it, or turn it bare while the push service holds this id. */
    static void clear(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (AppPush.sharesUnread()) nm.notify(ID, AppPush.bare(c));
        else nm.cancel(ID);
    }

    /** The push service's notification under this id (switch on): the newest known count, or bare at zero. */
    public static Notification forService(Context context) {
        Context c = context.getApplicationContext();
        int count = UnreadBadges.storedCount(c, UnreadBadges.APP_ID);
        Notification n = QuietPushPolicy.unread(true, count) == QuietPushPolicy.Shows.UNREAD ? build(c, count, true) : null;
        return n != null ? n : AppPush.bare(c);
    }

    /** The Unread notification for count (> 0); null without permission to post. ongoing: the service holds it. */
    static Notification build(Context c, int count, boolean ongoing) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return null;
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return null;
        NotificationChannel ch = nm.getNotificationChannel(CH);
        if (ch == null) {
            ch = new NotificationChannel(CH, "Unread", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Silent unread count for the Messenger icon");
            ch.setShowBadge(true);
            ch.setSound(null, null);
            ch.enableVibration(false);
            nm.createNotificationChannel(ch);
        }
        String shortcutId = HomeScreenPolicy.identity(HomeScreenShortcuts.origin(c), UnreadBadges.APP_ID);
        Intent open = new Intent(c, AppSessionActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(HomeScreenShortcuts.taskUri(c, UnreadBadges.APP_ID))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(c, CH)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("Messenger")
                .setContentText(BadgeText.label(count) + " unread")
                .setNumber(count)
                .setShortcutId(shortcutId)
                .setBadgeIconType(Notification.BADGE_ICON_SMALL)
                .setCategory(Notification.CATEGORY_STATUS)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setContentIntent(pi);
        if (ongoing) b.setOngoing(true);
        return b.build();
    }
}
