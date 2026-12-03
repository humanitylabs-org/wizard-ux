package ai.wizards.os.everywhere;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.util.Log;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * What is playing, for the orb's screen context (wizard-ux issue 2301, switch wizard/orb-screen-context).
 *
 * Android only lets an app read other apps' media sessions (title, channel, position) when the owner has given it
 * notification access, and that access names a notification-listener component: this one. It does nothing with
 * notifications. The sessions are read once, at the orb tap ({@link #sessions}); nothing is read in the background.
 * Without the access the orb works the same, with the app name and visible text only.
 */
public class MediaWatch extends NotificationListenerService {
    static final String TAG = EverywhereOutbox.TAG;

    /** Has the owner given WizardOS notification access (Settings › Notification access)? */
    public static boolean allowed(Context c) {
        try {
            String on = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
            if (on == null || on.isEmpty()) return false;
            ComponentName me = new ComponentName(c, MediaWatch.class);
            for (String one : on.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(one);
                if (me.equals(cn)) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    /** Android's page for this one switch (Android 11+), else the list of notification-access apps. */
    public static Intent settingsIntent(Context c) {
        Intent i;
        if (Build.VERSION.SDK_INT >= 30) {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(c, MediaWatch.class).flattenToString());
        } else i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        return i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** The active media sessions right now (empty without notification access). Call at the orb tap only. */
    public static List<ScreenContext.Media> sessions(Context c) {
        if (!allowed(c)) return Collections.emptyList();
        List<ScreenContext.Media> out = new ArrayList<>();
        try {
            MediaSessionManager m = c.getSystemService(MediaSessionManager.class);
            if (m == null) return out;
            long now = SystemClock.elapsedRealtime();
            for (MediaController mc : m.getActiveSessions(new ComponentName(c, MediaWatch.class))) {
                MediaMetadata md = mc.getMetadata();
                if (md == null) continue;
                String title = first(md, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
                String artist = first(md, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE,
                        MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_AUTHOR);
                long duration = Math.max(0, md.getLong(MediaMetadata.METADATA_KEY_DURATION));
                PlaybackState ps = mc.getPlaybackState();
                boolean playing = ps != null && ps.getState() == PlaybackState.STATE_PLAYING;
                long pos = ps == null || ps.getPosition() == PlaybackState.PLAYBACK_POSITION_UNKNOWN ? -1
                        : ScreenContext.positionNow(ps.getPosition(), ps.getLastPositionUpdateTime(), ps.getPlaybackSpeed(), playing, now, duration);
                out.add(new ScreenContext.Media(title, artist, mc.getPackageName(), pos, duration, playing));
            }
        } catch (SecurityException e) {
            Log.w(TAG, "media sessions refused: " + e.getMessage());
        } catch (Exception e) {
            Log.w(TAG, "media sessions failed", e);
        }
        return out;
    }

    /** The app's name as its launcher shows it ("" when Android won't say). */
    public static String appLabel(Context c, String pkg) {
        if (pkg == null || pkg.isEmpty()) return "";
        try {
            android.content.pm.PackageManager pm = c.getPackageManager();
            CharSequence label = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            return label == null ? "" : label.toString();
        } catch (Exception e) { return ""; }
    }

    private static String first(MediaMetadata md, String... keys) {
        for (String k : keys) {
            CharSequence v = md.getText(k);
            if (v != null && v.toString().trim().length() > 0) return v.toString().trim();
        }
        return "";
    }
}
