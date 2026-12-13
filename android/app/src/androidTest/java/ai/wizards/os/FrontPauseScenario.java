package ai.wizards.os;

import android.Manifest;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import ai.wizards.os.badge.UnreadBadges;
import ai.wizards.os.device.AppState;
import ai.wizards.os.notify.AppNotify;
import ai.wizards.os.notify.ReplyWatcher;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 2333: the native loops rest while WizardOS is on screen, and the background behaves as before.
 * The real ReplyWatcher, UnreadBadges, AppNotify and the AppPush line run against a disposable localhost Wizard
 * (files/qa_home.txt); the app's front/back steps are the ones DeviceBridge.onStart / onStop make.
 *  1. In front for 12 s, with a young reply being watched, a holder on the badge (the Everywhere service) and the
 *     app-notification reader kicked: no run read, no unread read, no Notifications read except the ones the push
 *     line's own hello / inbox asked for. A reply that settles meanwhile posts nothing (the shell shows it).
 *  2. Leaving the app: within a few seconds the reply is read once, settled without a notification (it was on
 *     screen), and the badge is read at once (the icon count is current). The pinned Messenger icon is the debug-only
 *     stand-in files/qa_unread.txt (the launcher's pin prompt is not reliable on CI's emulator).
 *  3. In the background: a new reply posts its notification, an app note pushed over the line posts at once, the
 *     badge updates, and the line asked the box for a 240 s ping.
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class FrontPauseScenario {
    private static final String TAG = "WizardFrontPause";

    private FrontPauseScenario() { }

    static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        UiDevice device = UiDevice.getInstance(inst);
        assertTrue(BuildConfig.DEBUG);
        device.wakeUp();
        if (Build.VERSION.SDK_INT >= 33) inst.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS);
        shell(inst, "cmd deviceidle tempwhitelist -d 300000 " + c.getPackageName());
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        File home = new File(c.getFilesDir(), "qa_home.txt");
        byte[] homeWas = home.isFile() ? Files.readAllBytes(home.toPath()) : null;
        File qaUnread = new File(c.getFilesDir(), "qa_unread.txt");
        Object activity = new Object(), everywhere = new Object(), later = new Object();
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            c.getSharedPreferences("reply-watch", Context.MODE_PRIVATE).edit().clear().commit();
            c.getSharedPreferences("app-notify", Context.MODE_PRIVATE).edit().clear().commit();
            c.getSharedPreferences("unread-badge", Context.MODE_PRIVATE).edit().clear().commit();
            nm.cancelAll();
            // A pinned Messenger icon gives the badge something to show; the launcher's pin prompt is not reliable on
            // CI's emulator, so the debug-only stand-in (files/qa_unread.txt) says it is there.
            Files.write(qaUnread.toPath(), new byte[0]);

            // The reader learns the watermark once, as on a phone that already had the app (no replay of old items).
            AppNotify.apps(c, "{\"wizard-calendar\":\"Calendar\"}");
            box.await("the push line opened", () -> box.inboxQueries.size() > 0, 20000);
            box.await("the first read set the watermark", () -> c.getSharedPreferences("app-notify", Context.MODE_PRIVATE).contains("since"), 20000);

            // 1. WizardOS in front (DeviceBridge.onStart), the Everywhere service holding the badge loop.
            AppState.setFront(activity, true);
            ReplyWatcher.appFront(c);
            UnreadBadges.hold(c, activity, true);
            UnreadBadges.hold(c, everywhere, true);
            SystemClock.sleep(500);
            box.clearCounts();
            int lineReads = box.lineReads.get();
            ReplyWatcher.watch(c, "s-front", "r-front", "Front");   // the page reports a send, as the shell does
            AppNotify.kick(c);                                      // the page hands over the app names again
            SystemClock.sleep(4000);
            box.runs.put("r-front", "completed");                   // the reply lands while the shell shows it
            box.addItem("i-front", "Seen in the app");
            box.tell("i-front");                                    // the push line still tells at once
            SystemClock.sleep(8000);
            int itemsFront = box.count("/notifications/api/items"), toldFront = box.lineReads.get() - lineReads;
            Log.i(TAG, "front 12 s: runs=" + box.count("/wizard/hermes/v1/runs/") + " unread=" + box.count("/messenger/api/unread")
                    + " items=" + itemsFront + " (line asked " + toldFront + ")");
            assertEquals("no reply-watcher read while in front", 0, box.count("/wizard/hermes/v1/runs/"));
            assertEquals("no unread-badge read while in front", 0, box.count("/messenger/api/unread"));
            assertTrue("no app-notification loop read while in front, only the push line's (" + itemsFront + " reads, "
                    + toldFront + " asked by the line)", itemsFront <= Math.max(1, toldFront));
            assertNull("nothing posted for the reply shown in the app", thread(nm, "s-front"));
            assertNull("nothing posted for the app note shown in the app", appNote(nm, "i-front"));

            // 2. Leaving the app (DeviceBridge.onStop): one catch-up read each, nothing posted for what was on screen.
            box.unread = 4;
            AppState.setFront(activity, false);
            UnreadBadges.hold(c, activity, false);
            ReplyWatcher.appBack(c);
            AppNotify.appBack(c);
            box.await("the reply is read right after leaving", () -> box.count("/wizard/hermes/v1/runs/r-front") >= 1, 5000);
            box.await("the settled reply is no longer watched", () -> ReplyWatcher.count(c) == 0, 5000);
            box.await("the badge is read right after leaving", () -> UnreadBadges.storedCount(c, UnreadBadges.APP_ID) == 4, 5000);
            SystemClock.sleep(1500);
            assertNull("the reply that settled while in front posts nothing after leaving", thread(nm, "s-front"));
            assertNull("the app note seen in front posts nothing after leaving", appNote(nm, "i-front"));

            // 3. Background: replies, pushed app notes and the badge work as before.
            ReplyWatcher.watch(c, "s-back", "r-back", "Back");
            SystemClock.sleep(2000);
            box.runs.put("r-back", "completed");
            box.await("the background reply posts its notification", () -> thread(nm, "s-back") != null, 20000);
            long sent = SystemClock.uptimeMillis();
            box.addItem("i-back", "Sent while away");
            box.tell("i-back");
            box.await("the app note pushed in the background arrives", () -> appNote(nm, "i-back") != null, 10000);
            Log.i(TAG, "pushed app note posted after " + (SystemClock.uptimeMillis() - sent) + " ms");
            // Alerts look like alerts (humanitylabs-org/wizard-ux#2867, switch wizard/alert-labels, off by default): off,
            // the sub-text is the app's channel name as before; on (the page's AppNotify.alertLabels), "Alert · <source>".
            assertEquals("switch off: the channel's name", "Calendar", subText(appNote(nm, "i-back")));
            AppNotify.alertLabels(c, true);
            box.addItem("i-alert", "Alert while away");
            box.tell("i-alert");
            box.await("the alert pushed with the switch on arrives", () -> appNote(nm, "i-alert") != null, 10000);
            assertEquals("switch on: the alert and its source", "Alert · Calendar", subText(appNote(nm, "i-alert")));
            box.unread = 6;
            UnreadBadges.hold(c, later, true); // a holder starting in the background reads at once
            box.await("the badge updates in the background", () -> UnreadBadges.storedCount(c, UnreadBadges.APP_ID) == 6, 10000);
            box.await("the Unread notification shows the new count", () -> unreadNumber(nm) == 6, 5000);
            assertTrue("the line asks the box for a 240 s ping: " + box.inboxQueries, box.inboxQueries.contains("ping=240"));
            Log.i(TAG, "ok: " + box.paths);
        } finally {
            AppNotify.alertLabels(c, false);
            UnreadBadges.hold(c, everywhere, false);
            UnreadBadges.hold(c, later, false);
            AppState.setFront(activity, false);
            c.getSharedPreferences("reply-watch", Context.MODE_PRIVATE).edit().clear().commit();
            if (homeWas != null) Files.write(home.toPath(), homeWas); else home.delete();
            qaUnread.delete();
            nm.cancelAll();
            device.pressHome();
        }
    }

    private static StatusBarNotification thread(NotificationManager nm, String session) {
        for (StatusBarNotification s : nm.getActiveNotifications())
            if (session.equals(s.getNotification().extras.getString(ReplyWatcher.EXTRA_THREAD))) return s;
        return null;
    }

    /** The count on Messenger's silent Unread notification (id 7490), -1 when it is not shown. */
    private static int unreadNumber(NotificationManager nm) {
        for (StatusBarNotification s : nm.getActiveNotifications()) if (s.getId() == 7490) return s.getNotification().number;
        return -1;
    }

    private static String subText(StatusBarNotification s) {
        CharSequence t = s == null ? null : s.getNotification().extras.getCharSequence(android.app.Notification.EXTRA_SUB_TEXT);
        return t == null ? null : t.toString();
    }

    private static StatusBarNotification appNote(NotificationManager nm, String id) {
        for (StatusBarNotification s : nm.getActiveNotifications()) if (("app-note:" + id).equals(s.getTag())) return s;
        return null;
    }

    private static void shell(Instrumentation inst, String cmd) {
        try (android.os.ParcelFileDescriptor pfd = inst.getUiAutomation().executeShellCommand(cmd);
             InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            byte[] buf = new byte[4096]; StringBuilder out = new StringBuilder(); int n;
            while ((n = in.read(buf)) > 0) out.append(new String(buf, 0, n, StandardCharsets.UTF_8));
            Log.i(TAG, cmd + " -> " + out.toString().trim());
        } catch (IOException e) { Log.w(TAG, cmd + ": " + e); }
    }

    interface Cond { boolean ok() throws Exception; }

    /** A disposable Wizard: Hermes runs, Messenger's unread count, Notifications' items, routes and phone inbox line. */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<String> paths = new CopyOnWriteArrayList<>();
        final List<String> inboxQueries = new CopyOnWriteArrayList<>();
        final Map<String, String> runs = new ConcurrentHashMap<>();
        final JSONArray items = new JSONArray();
        final List<LinkedBlockingQueue<String>> lines = new CopyOnWriteArrayList<>();
        final AtomicInteger lineReads = new AtomicInteger(); // hello + inbox events the line sent (each asks for one read)
        volatile int unread = 2;
        volatile boolean running = true;

        Box() throws IOException {
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (Exception ignored) { } }, "FrontPauseBoxClient").start();
                } catch (IOException ignored) { }
            }, "FrontPauseBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }
        void clearCounts() { paths.clear(); }
        int count(String prefix) { int n = 0; for (String p : paths) if (p.startsWith(prefix)) n++; return n; }

        synchronized void addItem(String id, String title) throws Exception {
            items.put(new JSONObject().put("id", id).put("time", System.currentTimeMillis() / 1000.0 + 1).put("app", "wizard-calendar")
                    .put("title", title).put("message", "QA " + id).put("priority", 3));
        }

        void tell(String id) { for (LinkedBlockingQueue<String> q : lines) q.add(id); }

        void await(String what, Cond cond, long ms) throws Exception {
            long end = SystemClock.uptimeMillis() + ms;
            while (SystemClock.uptimeMillis() < end) { if (cond.ok()) return; SystemClock.sleep(100); }
            fail(what + " (box saw " + paths + ")");
        }

        private void respond(Socket s) throws Exception {
            try (Socket client = s) {
                client.setSoTimeout(60000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h;
                while ((h = line(in)) != null && !h.isEmpty()) { /* headers */ }
                String target = request.split(" ").length > 1 ? request.split(" ")[1] : "";
                String path = target.contains("?") ? target.substring(0, target.indexOf('?')) : target;
                OutputStream out = client.getOutputStream();
                if (path.equals("/notifications/api/phone/inbox")) { inbox(target, out); return; }
                paths.add(path);
                String body;
                int status = 200;
                if (path.startsWith("/wizard/hermes/v1/runs/")) {
                    String run = runs.getOrDefault(path.substring("/wizard/hermes/v1/runs/".length()), "running");
                    body = new JSONObject().put("status", run).put("output", "QA answer").toString();
                } else if (path.equals("/messenger/api/unread")) {
                    body = new JSONObject().put("unread_total", unread).toString();
                } else if (path.equals("/notifications/api/items")) {
                    synchronized (this) { body = new JSONObject().put("items", new JSONArray(items.toString())).toString(); }
                } else if (path.equals("/notifications/api/routes")) {
                    body = new JSONObject().put("routes", new JSONObject()).put("phone", new JSONObject().put("wizard-calendar", "all")).toString();
                } else { status = 404; body = "{}"; }
                byte[] b = body.getBytes(StandardCharsets.UTF_8);
                out.write(("HTTP/1.1 " + status + (status == 200 ? " OK" : " Not Found") + "\r\nContent-Type: application/json\r\nContent-Length: "
                        + b.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                out.write(b);
                out.flush();
            }
        }

        /** The phone's wake-up line: hello, then one inbox event per tell(); held open like the box holds it. */
        private void inbox(String target, OutputStream out) throws Exception {
            inboxQueries.add(target.contains("?") ? target.substring(target.indexOf('?') + 1) : "");
            LinkedBlockingQueue<String> q = new LinkedBlockingQueue<>();
            lines.add(q);
            try {
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nConnection: close\r\n\r\nretry: 5000\n\n"
                        + "event: hello\ndata: {\"type\":\"hello\",\"v\":1}\n\n").getBytes(StandardCharsets.UTF_8));
                out.flush();
                lineReads.incrementAndGet();
                while (running) {
                    String id = q.poll(500, TimeUnit.MILLISECONDS);
                    if (id == null) continue;
                    out.write(("event: inbox\ndata: {\"type\":\"inbox\",\"id\":\"" + id + "\",\"time\":1}\n\n").getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    lineReads.incrementAndGet();
                }
            } finally { lines.remove(q); }
        }

        private static String line(InputStream in) throws IOException {
            StringBuilder b = new StringBuilder(); int ch;
            while ((ch = in.read()) >= 0) { if (ch == '\n') break; if (ch != '\r') b.append((char) ch); }
            return ch < 0 && b.length() == 0 ? null : b.toString();
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
