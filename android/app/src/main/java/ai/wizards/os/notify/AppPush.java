package ai.wizards.os.notify;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import java.net.HttpURLConnection;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import ai.wizards.os.MainActivity;
import ai.wizards.os.device.AppState;

/**
 * Box-to-phone push for app notifications (wizard-ux issue 1618, on for everyone).
 *
 * {@link AppNotify} reads the Notifications app every 30 s while this app's process lives and every 15 minutes after
 * that (a JobScheduler job Doze defers further), so a locked phone could see an item up to ~15 minutes late. So,
 * whenever this app may post notifications, a small foreground service keeps one connection to the box's
 * Notifications app open over the owner's Tailscale ({@link AppPushPolicy}: nothing goes through Google), and each
 * hello / new-item ping runs the same reader once. A foreground service keeps its network while the phone dozes;
 * Android requires it to show a notification, which goes on its own silent, minimised channel the owner can hide.
 *
 * Without permission to post notifications there is no service and no connection. The switch wizard/phone-push is
 * gone: older versions kept its copy in prefs ("on"), which {@link #forgetSwitch} drops once.
 *
 * One quiet notification (humanitylabs-org/notifications issue 34, switch wizard/phone-quiet-push, off by default):
 * with it on, the service shows its notification under the Messenger Unread notification's id instead of its own
 * "Ready for app notifications" line, so there is one line: the unread count when something is unread, a bare line
 * with no words when nothing is ({@link QuietPushPolicy}). The line to the box is the same either way.
 */
public final class AppPush {
    static final String TAG = "WizardAppPush";
    static final String CH = "wizard-push";
    static final int FG_ID = QuietPushPolicy.PUSH_ID;
    private static final String PREFS = "app-push";
    private static final String QUIET = "quiet";

    private AppPush() {}

    static SharedPreferences prefs(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Push runs on top of Phone notifications per app (AppNotify): it only makes that reader read sooner. */
    public static boolean wanted(Context c) { return AppNotify.canNotify(c); }

    /** The line to the box is up (its hello came): each new item is read at once, so the 30 s reads can rest. */
    public static boolean listening() { return AppPushService.running && AppPushService.connected; }

    /** From the main page (WizardOSNative.appPushSwitch, kept for pages from before the switch went): drops the copy
     *  of the removed switch wizard/phone-push older versions kept, then starts the line when it is wanted. */
    public static void forgetSwitch(Context c) {
        SharedPreferences p = prefs(c);
        if (p.contains("on")) p.edit().remove("on").apply();
        ensure(c);
    }

    /** The switch wizard/phone-quiet-push, as the main page last copied it (off until it says on). */
    public static boolean quiet(Context c) { return prefs(c).getBoolean(QUIET, false); }

    /** The running service shows its notification under the Unread id (the switch was on when it last started). */
    public static boolean sharesUnread() { return AppPushService.running && AppPushService.shownId == QuietPushPolicy.UNREAD_ID; }

    /** From the main page (WizardOSNative.appPushQuietSwitch): store the switch and re-show the service's notification. */
    public static void setQuiet(Context c, boolean on) {
        boolean was = quiet(c);
        if (was != on) {
            prefs(c).edit().putBoolean(QUIET, on).commit(); // before the service re-reads it
            Log.i(TAG, "quiet switch " + (on ? "on" : "off"));
        }
        ensure(c); // a running service re-shows its notification under the right id; a stopped one starts with it
    }

    /** Start the service when it is wanted, stop it when not. Safe to call any time (boot, update, job, page). */
    public static void ensure(Context c) {
        Context app = c.getApplicationContext();
        if (wanted(app)) {
            try { app.startForegroundService(new Intent(app, AppPushService.class)); }
            catch (RuntimeException e) { Log.w(TAG, "start: " + e); } // Android refuses a start from the background: next boot / open
        } else if (AppPushService.running) {
            try { app.stopService(new Intent(app, AppPushService.class)); } catch (RuntimeException ignored) { }
        }
    }

    static void channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "Instant app notifications", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("Keeps this phone listening to your Wizard, so app notifications arrive at once. You can hide this one.");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
    }

    private static PendingIntent openWizard(Context c) {
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, FG_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification ongoing(Context c) {
        channel(c);
        PendingIntent pi = openWizard(c);
        return new Notification.Builder(c, CH)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("Ready for app notifications")
                .setContentText("Your Wizard tells this phone the moment something arrives.")
                .setContentIntent(pi)
                .setOngoing(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
    }

    /** Switch on, nothing unread: the service's line with no title and no text, on the minimised silent channel. */
    public static Notification bare(Context context) {
        Context c = context.getApplicationContext();
        channel(c);
        return new Notification.Builder(c, CH)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentIntent(openWizard(c))
                .setOngoing(true)
                .setShowWhen(false)
                .setLocalOnly(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
    }

    /** The foreground service holding the one connection. */
    public static class AppPushService extends Service {
        static volatile boolean running, connected;
        /** The id the service's notification is shown under (QuietPushPolicy.foregroundId), 0 before it starts. */
        static volatile int shownId;
        private final Object lock = new Object();
        private final AtomicBoolean pending = new AtomicBoolean();
        private ExecutorService reads;
        private Thread loop;
        private volatile boolean stopped;
        private volatile HttpURLConnection open;
        private volatile String lineOrigin; // the Wizard the line is open to
        private ConnectivityManager.NetworkCallback net;
        private Network netNow; // the default network the callback last reported (null: none yet, or lost)

        @Override public IBinder onBind(Intent i) { return null; }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            int was = shownId;
            try {
                int id = QuietPushPolicy.foregroundId(quiet(this));
                // Set before it shows: UnreadNotification reads it to turn a zero bare instead of cancelling.
                shownId = id;
                Notification n = id == FG_ID ? ongoing(this) : ai.wizards.os.badge.UnreadNotification.forService(this);
                if (Build.VERSION.SDK_INT >= 34) startForeground(id, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                else startForeground(id, n);
                if (was != 0 && was != id) switched(was);
            } catch (RuntimeException e) {
                Log.w(TAG, "startForeground: " + e);
                stopSelf();
                return START_NOT_STICKY;
            }
            if (!wanted(this)) { stopSelf(); return START_NOT_STICKY; }
            running = true;
            if (loop == null || !loop.isAlive()) start();
            else if (lineOrigin != null && !java.util.Objects.equals(lineOrigin, AppState.origin(this))) redial(); // Change Wizard
            return START_STICKY;
        }

        /** The switch flipped while running: drop the line under the old id and let the Unread count show again. */
        private void switched(int was) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) try { nm.cancel(was); } catch (RuntimeException ignored) { }
            // Switch off: the Unread id was the service's; the count, if any, comes back as its own notification.
            if (was == QuietPushPolicy.UNREAD_ID) ai.wizards.os.badge.UnreadBadges.reshow(this);
        }

        private void start() {
            stopped = false;
            if (reads == null) reads = Executors.newSingleThreadExecutor();
            ConnectivityManager cm = getSystemService(ConnectivityManager.class);
            if (cm != null && net == null) {
                net = new ConnectivityManager.NetworkCallback() {
                    @Override public void onAvailable(Network n) { // back online: reconnect now, not after the backoff
                        Network was = netNow;
                        netNow = n;
                        // Wi-Fi to mobile or back: the line on the old network is dead; with a 12-minute read timeout
                        // (issue 2333) it must not wait to find out.
                        if (AppPushPolicy.redial(was, n)) redial(); else wake();
                    }
                    @Override public void onLost(Network n) {
                        if (!n.equals(netNow)) return;
                        netNow = null;
                        redial(); // the 30 s reads cover the gap until a network is back
                    }
                };
                try { cm.registerDefaultNetworkCallback(net); } catch (RuntimeException e) { net = null; }
            }
            loop = new Thread(this::listenLoop, "wizard-app-push");
            loop.start();
        }

        private void wake() { synchronized (lock) { lock.notifyAll(); } }

        /** The owner changed Wizards: drop the line to the old one; the loop opens one to the new one at once. */
        private void redial() {
            connected = false; // the 30 s reads cover the gap
            HttpURLConnection h = open;
            if (h != null) new Thread(h::disconnect, "wizard-app-push-redial").start();
            wake();
        }

        private void pause(long ms) {
            synchronized (lock) {
                if (stopped) return;
                try { lock.wait(ms); } catch (InterruptedException ignored) { }
            }
        }

        private void listenLoop() {
            int attempt = 0;
            final Context c = getApplicationContext();
            AppPushPolicy.Keep keep = new AppPushPolicy.Keep() {
                @Override public boolean on() { return !stopped && wanted(c); }
                @Override public void opened(HttpURLConnection h) { open = h; }
            };
            while (keep.on()) {
                String origin = AppState.origin(c);
                lineOrigin = origin;
                long t0 = System.currentTimeMillis();
                try {
                    AppPushPolicy.listen(AppPushPolicy.url(origin), keep, this::read, "Origin", origin);
                } catch (AppPushPolicy.Ended e) {
                    if (!keep.on()) break;
                    long held = System.currentTimeMillis() - t0;
                    if (held > 60_000L || !java.util.Objects.equals(origin, AppState.origin(c))) attempt = 0; // a fresh drop or a new Wizard: retry soon
                    long wait = e.status == 404 ? AppPushPolicy.MISSING_RETRY_MS : AppPushPolicy.backoffMs(attempt++);
                    // Anything published while the line was down is read on the next hello.
                    Log.i(TAG, "line down (" + e.getMessage() + "), again in " + wait / 1000 + " s");
                    pause(wait);
                } finally {
                    open = null;
                    connected = false;
                }
            }
            if (!stopped) stopSelf();
        }

        /** One read of Notifications, off the line's thread; reads asked for meanwhile fold into one more. */
        private void read(String why) {
            if ("hello".equals(why)) connected = true;
            if (!pending.compareAndSet(false, true)) return;
            final Context c = getApplicationContext();
            PowerManager pm = getSystemService(PowerManager.class);
            final PowerManager.WakeLock wl = pm == null ? null : pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wizard:app-push");
            if (wl != null) wl.acquire(45_000L); // the phone may be dozing: stay awake for the one read
            try {
                reads.execute(() -> {
                    pending.set(false);
                    try { AppNotify.pollOnce(c); }
                    catch (RuntimeException e) { Log.w(TAG, "read: " + e); }
                    finally { if (wl != null && wl.isHeld()) wl.release(); }
                });
            } catch (RuntimeException e) {
                pending.set(false);
                if (wl != null && wl.isHeld()) wl.release();
            }
        }

        @Override
        public void onDestroy() {
            boolean shared = shownId == QuietPushPolicy.UNREAD_ID;
            // Holding the Unread id with a count on it: leave the count in the tray; a bare line goes with the service.
            if (QuietPushPolicy.keepOnStop(shared, ai.wizards.os.badge.UnreadBadges.storedCount(this, ai.wizards.os.badge.UnreadBadges.APP_ID))) {
                try { stopForeground(STOP_FOREGROUND_DETACH); } catch (RuntimeException ignored) { }
            }
            shownId = 0;
            running = false;
            connected = false;
            stopped = true;
            HttpURLConnection h = open;
            if (h != null) new Thread(h::disconnect, "wizard-app-push-stop").start(); // unblocks the line's read at once
            wake();
            ConnectivityManager cm = getSystemService(ConnectivityManager.class);
            if (cm != null && net != null) try { cm.unregisterNetworkCallback(net); } catch (RuntimeException ignored) { }
            net = null; netNow = null;
            if (reads != null) reads.shutdown();
            super.onDestroy();
        }
    }
}
