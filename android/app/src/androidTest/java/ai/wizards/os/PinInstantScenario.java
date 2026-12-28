package ai.wizards.os;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.SystemClock;
import android.util.Log;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.Assert.*;

/**
 * Instant home-screen apps (wizard-ux issue 1830, on for everyone) in the real app on an emulator,
 * against a disposable localhost Wizard (files/qa_home.txt) whose pinned page and app are stand-ins that never heard
 * of the feature (the pinned page only makes the two calls core/single-app-session.js makes). Each open is a cold one:
 * the pinned window's task is removed first, as when Android has dropped it.
 *  1. First open (no picture yet, the pinned page held back 4 s): Android's placeholder (the app's name on
 *     the skin's background) is on the window's first frame, never an empty window and no Connecting; then the app
 *     loads from the box, and a picture of it is kept while it is still on screen (field report 2, 26 Nov).
 *  1b. The pinned page held back 13 s, past the 10 s Can't-reach mark, while the box's /shell-health answers: no
 *     Can't reach, the placeholder or last screen stays, then the app (field report 1).
 *  2. Five more opens with the pinned page held back 4 s by the box: the last screen is on screen at once (time to the
 *     window's first frame with it, median logged), no Connecting, then the live app; the box is asked only whether the
 *     app's page changed (no script, stylesheet or shell file).
 *  2b. (wizard-ux issue 2464) The pinned page never comes (the box holds it 60 s): by 9 s the last screen has given
 *     way to the loading screen with Reload, and the stall is saved as a hang (kind "load"); Reload brings the app.
 *     Held once more: the window loads it again by itself at 20 s and the app shows.
 *  3. The app is updated on the box: the next open shows the new version.
 *  3b. (wizard-ux issue 1959) The app's address is a redirect and its frame never finishes loading (a picture the box
 *     holds 15 s), so the pinned page never says the app has loaded: the cover still leaves within 2 s of the pinned
 *     page painting, the app is on screen, and on the next open the phone no longer reads the redirect itself.
 *  4. (wizard-ux issue 3161) The pinned page is served and never paints (its paints aren't seen), the box answering its
 *     health check: the window loads it again, then rebuilds it, and lands within ~20 s with no tap; the steps are in
 *     the diagnostics ring with the window (app-session:qa-pin).
 *  5. (wizard-ux issue 3161) The box drops off the route (every request held, as on a stale tunnel) while the pinned
 *     icon opens, then comes back after ~20 s: the app lands within a few seconds of the box answering, no tap.
 *  6. (wizard-ux issue 3161, 28 Dec) The app's home-screen icon opens the main Wizard straight away: no page is asked
 *     for the app's own window, no Connecting, also with the box out of reach and over a window still waiting. With
 *     Wizard not running and no copy of it on the phone, the app opens by itself within seconds of the box being back.
 *  Steps 1 to 5 are the app's own window, which a link to a page inside the app still opens.
 * Run by {@link DeviceBridgeE2eTest}. Numbers and screenshots go to logcat (tags WizardPinQa, PinShot).
 */
final class PinInstantScenario {
    private static final String TAG = "WizardPinQa", APP = "qa-pin";
    private static final int BLUE = 0x1e88e5;

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        File home = new File(c.getFilesDir(), "qa_home.txt");
        // CI turns Wi-Fi off; a network is what "the same network as the last answer" is about.
        shell("svc wifi enable");
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            waitForNetwork(c);
            forget(c);

            // The main app answered a moment ago on this network (as when it is open).
            PinInstant.reached(c);
            // The app's home-screen icon, as pinning keeps it (its picture and name are what the placeholder shows).
            pinIcon(c, true);

            // 1. first open with nothing kept yet and the page held back: the placeholder, never an empty window
            File shot = PinInstant.shotFile(c, box.origin(), APP);
            assertFalse(shot.exists());
            box.pageDelayMs = 4000;
            long first = open(c);
            Activity a0 = waitResumed(10000);
            long cover = waitCoverDrawn(a0, first, 5000);
            assertTrue("first open: the placeholder was on the window's first frame", cover >= 0);
            boolean[] placeholder = {false};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> placeholder[0] = ((MainActivity) a0).pinPlaceholderShowing());
            assertTrue("first open: it is the placeholder (no picture kept yet)", placeholder[0]);
            SystemClock.sleep(Math.max(0, 2200 - (SystemClock.uptimeMillis() - first)));
            assertNotNull("first open: the placeholder names the app", find(device, By.text("QA Pin"), 1500));
            assertNull("first open: no Connecting", device.findObject(By.text("Connecting to your Wizard…")));
            shot(device, c, "placeholder");
            Log.i(TAG, "first open (nothing kept yet): placeholder on the first frame after " + cover + " ms");
            assertNotNull("the app never showed", find(device, By.textStartsWith("Pinned app v1"), 30000));
            Log.i(TAG, "first open: app page after " + (SystemClock.uptimeMillis() - first) + " ms");
            assertTrue("the app's files came from the box", box.saw("GET /qa-pin/app.js"));
            // A picture is kept once the app has shown, while the window is still on screen.
            assertTrue("a picture of the app was kept while it was on screen", waitFile(shot, 10000));
            shot(device, c, "after-first");
            device.pressHome();
            SystemClock.sleep(1200);

            // 1b. a slow cold load past the Can't-reach mark while the box answers its health check: no Can't reach
            close(c);
            box.clear();
            box.pageDelayMs = 13000;
            long slow = open(c);
            Activity a1 = waitResumed(10000);
            SystemClock.sleep(Math.max(0, 11500 - (SystemClock.uptimeMillis() - slow)));
            boolean[] offline = {true}, covered = {false};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                offline[0] = ((MainActivity) a1).reachOfflineShowing(); covered[0] = ((MainActivity) a1).pinShotShowing(); });
            assertFalse("slow load, box answering: no Can't reach at 11.5 s", offline[0]);
            assertTrue("slow load: the window is still covered (never empty)", covered[0]);
            assertTrue("slow load: the phone asked the box's health check", box.saw("GET /wizard-os-home/shell-health"));
            assertNotNull("slow load: the live app", find(device, By.textStartsWith("Pinned app v1"), 20000));
            Log.i(TAG, "slow load (page held back 13 s): no Can't reach, the app by " + (SystemClock.uptimeMillis() - slow) + " ms");
            device.pressHome();
            SystemClock.sleep(1200);

            // 2. five cold opens with the pinned page held back: the last screen at once, no Connecting
            List<Long> toShot = new ArrayList<>();
            for (int i = 0; i < 5; i++) {
                close(c);
                box.clear();
                box.pageDelayMs = 4000;
                long t0 = open(c);
                Activity a = waitResumed(10000);
                long shown = waitShotDrawn(a, t0, 5000);
                assertTrue("open " + (i + 1) + ": the last screen was on screen", shown >= 0);
                toShot.add(shown);
                if (i == 0) {
                    // Screenshots trail the screen on CI emulators: take it well inside the 3 s the page is held back.
                    SystemClock.sleep(Math.max(0, 1500 - (SystemClock.uptimeMillis() - t0)));
                    // CI emulators sometimes raise "… isn't responding" over everything: wait it out, then look again
                    // (still well inside the 4 s the page is held back).
                    boolean blue = false;
                    for (int k = 0; k < 3 && !blue && SystemClock.uptimeMillis() - t0 < 3300; k++) {
                        UiObject2 anr = device.findObject(By.res("android:id/aerr_wait"));
                        if (anr != null) { anr.click(); SystemClock.sleep(300); }
                        Bitmap b = screen(device, c);
                        assertNotNull(b);
                        int px = b.getPixel(b.getWidth() / 2, b.getHeight() / 2);
                        Log.i(TAG, "screen centre while the page is held back: #" + Integer.toHexString(px & 0xffffff));
                        blue = near(px, BLUE);
                        if (blue) shot(device, c, "on-held-back");
                    }
                    assertTrue("open 1: the app's last screen fills the window while its page is held back", blue);
                }
                SystemClock.sleep(Math.max(0, 3000 - (SystemClock.uptimeMillis() - t0)));
                assertNull("open " + (i + 1) + ": no Connecting", device.findObject(By.text("Connecting to your Wizard…")));
                assertNotNull("open " + (i + 1) + ": the live app", find(device, By.textStartsWith("Pinned app v1"), 20000));
                assertTrue("open " + (i + 1) + ": the picture gave way to the live page", waitShotGone(a, 5000));
                SystemClock.sleep(800);
                List<String> files = box.files();
                Log.i(TAG, "open " + (i + 2) + ": last screen after " + shown + " ms; box saw " + files);
                assertTrue("open " + (i + 1) + ": the page was checked with the box", box.saw("GET /qa-pin/ (conditional)"));
                assertFalse("open " + (i + 1) + ": no app script read", box.saw("GET /qa-pin/app.js"));
                assertFalse("open " + (i + 1) + ": no app stylesheet read", box.saw("GET /qa-pin/app.css"));
                assertFalse("open " + (i + 1) + ": no shell file read", box.saw("GET /wizard-os-home/core/"));
                device.pressHome();
                SystemClock.sleep(1200);
            }
            List<Long> sorted = new ArrayList<>(toShot); Collections.sort(sorted);
            Log.i(TAG, "last screen on screen after " + toShot + " ms, median " + sorted.get(2) + " ms (5 cold opens, page held back 4 s)");

            // 2b. the pinned page never comes (wizard-ux issue 2464): loading with Reload, a saved trace, then the app
            close(c);
            box.clear(); box.pageDelayMs = 0; box.holdPages = 1;
            long stuck = open(c);
            Activity as = waitResumed(10000);
            assertTrue("stuck: the last screen was on screen first", waitShotDrawn(as, stuck, 5000) >= 0);
            SystemClock.sleep(Math.max(0, PinInstantPolicy.STALL_MS + 1500 - (SystemClock.uptimeMillis() - stuck)));
            boolean[] st = new boolean[3];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> { MainActivity m = (MainActivity) as;
                st[0] = m.pinPlaceholderShowing(); st[1] = m.pinReloadOffered(); st[2] = m.reachOfflineShowing(); });
            assertTrue("stuck: the old last screen gave way to the loading screen", st[0]);
            assertTrue("stuck: the loading screen offers Reload", st[1]);
            assertFalse("stuck: no Can't reach (the box answers)", st[2]);
            HangLog.Hang trace = null;
            for (HangLog.Hang h : HangWatch.log(c).hangs()) if ("load".equals(h.kind) && h.frames.contains("app " + APP)) trace = h;
            assertNotNull("stuck: the stall is saved as a hang of kind load", trace);
            Log.i(TAG, "stuck page: saved " + trace.ms + " ms " + trace.frames);
            shot(device, c, "stuck-reload");
            UiObject2 reload = find(device, By.text("Reload"), 3000);
            assertNotNull("stuck: Reload is on the screen", reload);
            reload.click();
            assertNotNull("stuck: Reload brings the app", find(device, By.textStartsWith("Pinned app v1"), 20000));
            Log.i(TAG, "stuck page: the app after Reload at " + (SystemClock.uptimeMillis() - stuck) + " ms");
            device.pressHome();
            SystemClock.sleep(1200);
            // held once more and left alone: the window loads it again by itself
            close(c);
            box.clear(); box.holdPages = 1;
            long alone = open(c);
            waitResumed(10000);
            assertNotNull("stuck, left alone: the app after the window's own reload", find(device, By.textStartsWith("Pinned app v1"), 35000));
            long took = SystemClock.uptimeMillis() - alone;
            Log.i(TAG, "stuck page left alone: the app at " + took + " ms; box saw " + box.files());
            assertTrue("stuck, left alone: it came from the reload at 20 s (" + took + " ms)", took >= PinInstantPolicy.STALL_MS + PinInstantPolicy.RELOAD_AFTER_MS - 500);
            box.holdPages = 0;
            device.pressHome();
            SystemClock.sleep(1200);

            // 3. the app is updated on the box: the next open shows it
            box.version = 2;
            close(c);
            box.clear(); box.pageDelayMs = 0;
            open(c);
            assertNotNull("an updated app shows its new version on the next open", find(device, By.textStartsWith("Pinned app v2"), 30000));
            assertTrue("its changed script was read again", box.saw("GET /qa-pin/app.js"));
            device.pressHome();
            SystemClock.sleep(1200);

            // 3b. a redirecting address and an app frame that never finishes loading (wizard-ux issue 1959)
            box.redirectStart = true; box.holdPictureMs = 15000;
            for (int i = 0; i < 2; i++) {
                close(c);
                box.clear(); box.pageDelayMs = 0;
                long t0 = open(c);
                Activity a = waitResumed(10000);
                assertNotNull("held frame " + (i + 1) + ": the app is on screen", find(device, By.textStartsWith("Pinned app v2"), 20000));
                long[] at = new long[4]; String[] why = {""};
                long end = SystemClock.uptimeMillis() + 8000;
                while (SystemClock.uptimeMillis() < end) {
                    InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                        MainActivity m = (MainActivity) a;
                        at[0] = m.pinPageAt(); at[1] = m.pinShownAt(); at[2] = m.pinCoverGoneAt(); at[3] = m.pinShotShowing() ? 1 : 0; why[0] = m.pinCoverWhy(); });
                    if (at[3] == 0 && at[2] > 0) break;
                    SystemClock.sleep(50);
                }
                Log.i(TAG, "held frame " + (i + 1) + ": page painted " + (at[0] - t0) + " ms, app ready " + (at[1] > 0 ? (at[1] - t0) + " ms" : "-")
                        + ", cover left " + (at[2] - t0) + " ms (" + why[0] + "); box saw " + box.files());
                assertTrue("held frame " + (i + 1) + ": the pinned page painted", at[0] > 0);
                assertEquals("held frame " + (i + 1) + ": the cover has left", 0, at[3]);
                assertTrue("held frame " + (i + 1) + ": the app never said it loaded (its frame is held)", at[1] == 0 || at[1] > at[2]);
                assertTrue("held frame " + (i + 1) + ": the cover left within 2 s of the page (" + (at[2] - at[0]) + " ms)",
                        at[2] - at[0] <= PinInstantPolicy.COVER_AFTER_PAGE_MS + 1000);
                if (i == 1) shot(device, c, "held-frame");
                int starts = 0; for (String f : box.files()) if (f.startsWith("GET /qa-pin/start")) starts++;
                if (i == 0) assertEquals("first open: the phone and the WebView each read the redirect", 2, starts);
                else assertEquals("next open: only the WebView reads the redirect", 1, starts);
                device.pressHome();
                SystemClock.sleep(1200);
            }
            box.redirectStart = false; box.holdPictureMs = 0;

            // 4. served, never painted, box answering (wizard-ux issue 3161): reload, rebuild, landed by itself
            close(c);
            box.clear();
            long seq4 = ScrollCaptureDiagnostics.RING.sequence();
            MainActivity.qaSkipPaints = 2; // the first load and its reload never paint
            long t4 = open(c);
            waitResumed(10000);
            long landed4 = waitReach("landed", seq4, t4, 40000);
            long took4 = landed4 < 0 ? -1 : landed4 - t4;
            List<String> steps4 = reachSteps(seq4);
            Log.i(TAG, "never painted: landed after " + took4 + " ms; steps " + steps4 + "; box saw " + box.files());
            MainActivity.qaSkipPaints = 0;
            assertTrue("never painted: the window landed by itself; steps " + steps4, landed4 >= 0);
            assertTrue("never painted: landed within ~20 s (" + took4 + " ms)", took4 <= 2 * ReachPolicy.GIVE_UP_MS + 6000);
            int reload4 = steps4.indexOf("reload"), recover4 = steps4.indexOf("recover");
            assertTrue("never painted: it loaded the page again, then rebuilt it: " + steps4, reload4 >= 0 && recover4 > reload4);
            assertTrue("never painted: the ring names the window", ScrollCaptureDiagnostics.RING.json(null).contains("app-session:" + APP));
            device.pressHome();
            SystemClock.sleep(1200);

            // 5. the box drops off the route, then comes back (wizard-ux issue 3161): the app within seconds, no tap
            close(c);
            box.clear();
            box.down = true;
            long seq5 = ScrollCaptureDiagnostics.RING.sequence();
            long t5 = open(c);
            Activity a5 = waitResumed(10000);
            SystemClock.sleep(Math.max(0, 20000 - (SystemClock.uptimeMillis() - t5)));
            boolean[] up5 = new boolean[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> up5[0] = ((MainActivity) a5).reachShowingForQa());
            assertTrue("box down: a reach screen is up at 20 s", up5[0]);
            shot(device, c, "box-down");
            long back = SystemClock.uptimeMillis();
            box.down = false;
            long landed5 = waitReach("landed", seq5, back, 30000);
            List<String> steps5 = reachSteps(seq5);
            Log.i(TAG, "box back: landed " + (landed5 < 0 ? -1 : landed5 - back) + " ms after the box answered again; steps " + steps5);
            assertTrue("box back: the window landed by itself; steps " + steps5, landed5 >= 0);
            assertTrue("box back: landed within ~5 s of the box answering (+ one health timeout) (" + (landed5 - back) + " ms)",
                    landed5 - back <= PinInstantPolicy.HEALTH_TIMEOUT_MS + ReachPolicy.HEALTH_POLL_QUIET_MS + 3000);
            assertNotNull("box back: the live app", find(device, By.textStartsWith("Pinned app v"), 10000));
            device.pressHome();
            SystemClock.sleep(1200);

            // 6. the app's icon (wizard-ux issue 3161, 28 Dec): the main Wizard at once, with nothing asked for the app's own window
            close(c);
            box.clear();
            long t6 = tapIcon(c);
            long up6 = waitMain(device, "Main Wizard: " + APP, t6, 30000);
            assertNoAppWindow(c, "icon, box up");
            assertFalse("icon: no page of the app's own window was asked for; box saw " + box.files(), box.saw("GET /wizard-os-home/?app-session="));
            device.pressHome();
            SystemClock.sleep(1200);
            // 6b. the box is out of reach (every request held, as on a sleeping tunnel) with Wizard already running
            box.clear();
            box.down = true;
            long t6b = tapIcon(c);
            long asleep6 = waitMain(device, "Routed to " + APP + " x1", t6b, 8000);
            assertNull("icon, box out of reach: no Connecting", device.findObject(By.text("Connecting to your Wizard…")));
            assertNoAppWindow(c, "icon, box out of reach");
            shot(device, c, "icon-box-down");
            Log.i(TAG, "icon: the main Wizard with the app after " + up6 + " ms (box up), " + asleep6 + " ms (box out of reach)");
            box.down = false;
            device.pressHome();
            SystemClock.sleep(1200);
            // 6c. the app's own window (from a link) never got its page: the icon goes to the main Wizard, not back to the wait
            box.down = true;
            open(c);
            waitResumed(10000);
            SystemClock.sleep(3000);
            long t6c = tapIcon(c);
            long left6 = waitMain(device, "Routed to " + APP + " x2", t6c, 8000);
            SystemClock.sleep(1000);
            assertNoAppWindow(c, "icon over a window still waiting");
            Log.i(TAG, "icon over a window still waiting: the main Wizard after " + left6 + " ms");
            box.down = false;
            device.pressHome();
            SystemClock.sleep(1200);

            // 6d. Wizard isn't running, the phone has no copy of it and the box is out of reach: once the box is back the app
            // opens by itself, no tap
            closeAll(c);
            box.clear();
            box.down = true;
            long t6d = tapIcon(c);
            SystemClock.sleep(Math.max(0, 20000 - (SystemClock.uptimeMillis() - t6d)));
            boolean[] waiting6 = new boolean[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                for (Activity a : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED))
                    if (mainWizard(a)) waiting6[0] = ((MainActivity) a).reachShowingForQa(); });
            assertTrue("icon, cold, box out of reach: the main Wizard says so at 20 s", waiting6[0]);
            long back6 = SystemClock.uptimeMillis();
            box.down = false;
            long after6 = waitMain(device, "Main Wizard: " + APP, back6, 30000);
            Log.i(TAG, "icon, cold, box back: the main Wizard with the app after " + after6 + " ms");
            assertTrue("icon, cold: within ~5 s of the box answering (+ one health timeout) (" + after6 + " ms)",
                    after6 <= PinInstantPolicy.HEALTH_TIMEOUT_MS + ReachPolicy.HEALTH_POLL_QUIET_MS + 3000);
            assertNoAppWindow(c, "icon, cold");
            device.pressHome();
            SystemClock.sleep(1200);

            Log.i(TAG, "pin instant open scenario passed");
        } finally {
            pinIcon(c, false);
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            forget(c);
            close(c);
            closeAll(c); // the main Wizard that step 6 opened: later scenarios start from their own
            shell("svc wifi disable");
            device.pressHome();
        }
    }

    /** Wizard-ux issue 3161: the reach steps in the diagnostics ring after `seq` (Reach.<step>), oldest first. */
    private static List<String> reachSteps(long seq) {
        List<String> out = new ArrayList<>();
        try {
            org.json.JSONArray ev = new org.json.JSONObject(ScrollCaptureDiagnostics.RING.json(null)).getJSONArray("events");
            for (int i = 0; i < ev.length(); i++) {
                org.json.JSONObject e = ev.getJSONObject(i);
                String m = e.optString("method");
                if (e.optLong("seq") > seq && m.startsWith("Reach.")) out.add(m.substring(6));
            }
        } catch (org.json.JSONException e) { throw new AssertionError(e); }
        return out;
    }

    /** The uptime of the first Reach.<step> after `seq` at or after `from`, or -1 within `ms`. */
    private static long waitReach(String step, long seq, long from, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            try {
                org.json.JSONArray ev = new org.json.JSONObject(ScrollCaptureDiagnostics.RING.json(null)).getJSONArray("events");
                for (int i = 0; i < ev.length(); i++) {
                    org.json.JSONObject e = ev.getJSONObject(i);
                    if (e.optLong("seq") > seq && ("Reach." + step).equals(e.optString("method")) && e.optLong("uptimeMs") >= from) return e.optLong("uptimeMs");
                }
            } catch (org.json.JSONException e) { throw new AssertionError(e); }
            SystemClock.sleep(200);
        }
        return -1;
    }

    /** Nothing kept from an earlier run: no reached mark, no kept files, no saved pictures. */
    private static void forget(Context c) {
        c.getApplicationContext().getSharedPreferences("pin-instant-open", Context.MODE_PRIVATE).edit().clear().commit();
        PinCache.clear(PinInstant.cacheDir(c));
        PinCache.clear(PinInstant.shotDir(c));
    }

    /** Stores (or removes) a pinned icon for the stand-in app the way HomeScreenShortcuts does: name and PNG picture. */
    private static void pinIcon(Context c, boolean on) {
        android.content.SharedPreferences p = c.getSharedPreferences("home-screen-pins", Context.MODE_PRIVATE);
        String id = HomeScreenPolicy.identity(HomeScreenShortcuts.origin(c), APP);
        if (!on) { p.edit().remove(id + ":name").remove(id + ":icon").commit(); return; }
        Bitmap b = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888);
        android.graphics.Canvas k = new android.graphics.Canvas(b);
        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        paint.setColor(0xff000000 | BLUE);
        k.drawCircle(96, 96, 88, paint);
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, png);
        p.edit().putString(id + ":name", "QA Pin")
                .putString(id + ":icon", "data:image/png;base64," + android.util.Base64.encodeToString(png.toByteArray(), android.util.Base64.NO_WRAP)).commit();
    }

    /** A JPEG of a flat colour comes back within a few steps of it. */
    private static boolean near(int a, int b) {
        for (int shift = 0; shift <= 16; shift += 8) if (Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) > 16) return false;
        return true;
    }

    /** The app's own window: since icons open the main Wizard, a link to a page inside the app is what opens it. */
    private static long open(Context c) {
        long t0 = SystemClock.uptimeMillis();
        c.startActivity(new Intent(c, AppSessionActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(HomeScreenShortcuts.taskUri(c, APP)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(AppWindows.EXTRA_PATH, "/" + APP + "/"));
        return t0;
    }

    /** A tap on the app's home-screen icon: the very intent its shortcut carries (HomeScreenShortcuts.pin). */
    private static long tapIcon(Context c) {
        long t0 = SystemClock.uptimeMillis();
        c.startActivity(new Intent(c, AppSessionActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(HomeScreenShortcuts.taskUri(c, APP)).addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT | Intent.FLAG_ACTIVITY_NEW_TASK));
        return t0;
    }

    private static boolean mainWizard(Activity a) { return a instanceof MainActivity && !(a instanceof AppSessionActivity); }

    /** ms from the tap until the main Wizard, in front, shows `text`; fails after `ms`. */
    private static long waitMain(UiDevice device, String text, long t0, long ms) throws InterruptedException {
        assertTrue("icon: the main Wizard shows '" + text + "'", QaPage.waitText(device, PinInstantScenario::mainWizard, text, ms));
        return SystemClock.uptimeMillis() - t0;
    }

    /** The app's own window is not there: not in front and not left behind in Recents. */
    private static void assertNoAppWindow(Context c, String when) {
        for (ActivityManager.AppTask t : c.getSystemService(ActivityManager.class).getAppTasks()) {
            Intent base = null;
            try { base = t.getTaskInfo().baseIntent; } catch (RuntimeException gone) { /* already gone */ }
            assertFalse(when + ": no window of the app's own", base != null && base.getData() != null && APP.equals(base.getData().getQueryParameter("app")));
        }
    }

    /** The pinned window's task goes, so the next open is a cold one. */
    private static void close(Context c) {
        ActivityManager am = c.getSystemService(ActivityManager.class);
        for (ActivityManager.AppTask t : am.getAppTasks()) {
            try {
                Intent base = t.getTaskInfo().baseIntent;
                if (base != null && base.getData() != null && APP.equals(base.getData().getQueryParameter("app"))) t.finishAndRemoveTask();
            } catch (RuntimeException gone) { /* already gone */ }
        }
        SystemClock.sleep(1500);
    }

    /** Every window of the app goes, and is gone (its bridges let go in onDestroy) before the next scenario. */
    private static void closeAll(Context c) {
        for (ActivityManager.AppTask t : c.getSystemService(ActivityManager.class).getAppTasks()) {
            try { t.finishAndRemoveTask(); } catch (RuntimeException gone) { /* already gone */ }
        }
        SystemClock.sleep(1500);
    }

    private static Activity waitResumed(long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            Activity[] hit = new Activity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (Activity a : r) if (a instanceof AppSessionActivity) hit[0] = a;
            });
            if (hit[0] != null) return hit[0];
            SystemClock.sleep(20);
        }
        fail("the pinned window never came to the front");
        return null;
    }

    /** ms from the tap to a drawn frame of the window with the last screen on it; -1 if it never showed. */
    private static long waitShotDrawn(Activity a, long t0, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            long[] at = {-1};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> at[0] = ((MainActivity) a).pinShotDrawnAt());
            if (at[0] > 0) return at[0] - t0;
            SystemClock.sleep(10);
        }
        return -1;
    }

    /** ms from the tap to a drawn frame of the window with its last screen or the placeholder on it; -1 if neither. */
    private static long waitCoverDrawn(Activity a, long t0, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            long[] at = {-1};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> at[0] = ((MainActivity) a).pinCoverDrawnAt());
            if (at[0] > 0) return at[0] - t0;
            SystemClock.sleep(10);
        }
        return -1;
    }

    private static boolean waitShotGone(Activity a, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            boolean[] showing = {true};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> showing[0] = ((MainActivity) a).pinShotShowing());
            if (!showing[0]) return true;
            SystemClock.sleep(50);
        }
        return false;
    }

    private static void waitForNetwork(Context c) {
        QaNet.waitForWifi(c, TAG);
    }

    private static boolean waitFile(File f, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) { if (f.isFile() && f.length() > 0) return true; SystemClock.sleep(100); }
        return false;
    }

    private static void shell(String cmd) {
        try {
            android.os.ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(cmd);
            try (InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(out)) { while (in.read() >= 0) { /* drain */ } }
        } catch (IOException | RuntimeException e) { Log.w(TAG, "shell " + cmd + ": " + e); }
    }

    /** CI emulators raise "Pixel Launcher isn't responding" over the app; tap Wait and keep looking. */
    private static UiObject2 find(UiDevice device, androidx.test.uiautomator.BySelector target, long ms) {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            UiObject2 hit = device.wait(Until.findObject(target), 500);
            if (hit != null) return hit;
            UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
        }
        return null;
    }

    private static Bitmap screen(UiDevice device, Context c) {
        File f = new File(c.getCacheDir(), "pin-qa-screen.png");
        if (!device.takeScreenshot(f, 1f, 100)) return null;
        Bitmap b = BitmapFactory.decodeFile(f.getPath());
        //noinspection ResultOfMethodCallIgnored
        f.delete();
        return b;
    }

    /** The emulator's real screen, logged (tag PinShot, base64 PNG in chunks) for the pull request. */
    private static void shot(UiDevice device, Context c, String name) throws IOException {
        File f = new File(c.getCacheDir(), "pin-" + name + ".png");
        if (!device.takeScreenshot(f, 0.5f, 90)) return;
        String all = android.util.Base64.encodeToString(Files.readAllBytes(f.toPath()), android.util.Base64.NO_WRAP);
        int n = (all.length() + 2999) / 3000;
        for (int i = 0; i < n; i++) Log.i("PinShot", name + " " + i + "/" + n + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** A disposable Wizard: a pinned page that frames the app, the app (page, script, stylesheet) and one shell file. */
    private static final class Box implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<String> seen = new CopyOnWriteArrayList<>();
        volatile boolean running = true;
        volatile long pageDelayMs = 0;
        /** wizard-ux issue 2464: this many next pinned-page requests are held 60 s (a page that never comes). */
        volatile int holdPages = 0;
        volatile int version = 1;
        /** wizard-ux issue 1959: the pinned page frames /qa-pin/start, a redirect to /qa-pin/; the app page asks for a
         *  picture the box holds this long (its frame's load waits for it). */
        volatile boolean redirectStart = false;
        volatile long holdPictureMs = 0;
        /** wizard-ux issue 3161: off the route, as on a stale tunnel: every request taken meanwhile is never answered. */
        volatile boolean down = false;

        Box() throws IOException {
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (IOException ignored) { } }, "PinBoxClient").start();
                } catch (IOException ignored) { }
            }, "PinBox").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }
        void clear() { seen.clear(); }
        boolean saw(String start) { for (String s : seen) if (s.startsWith(start)) return true; return false; }
        List<String> files() { return new ArrayList<>(seen); }

        private void respond(Socket s) throws IOException {
            try (Socket client = s) {
                if (down) { SystemClock.sleep(60000); return; } // never answered (the connection just goes away later)
                client.setSoTimeout(15000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                String h, ifNone = null;
                while ((h = line(in)) != null && !h.isEmpty()) if (h.toLowerCase(java.util.Locale.ROOT).startsWith("if-none-match:")) ifNone = h.substring(14).trim();
                String path = request.split(" ").length > 1 ? request.split(" ")[1] : "";
                String status = "200 OK", type = "text/html", out, etag = null, cache = "no-cache", location = null;
                int v = version;
                if (path.startsWith("/wizard-os-home/?app-session=" + APP)) {
                    boolean hold;
                    synchronized (this) { hold = holdPages > 0; if (hold) holdPages--; }
                    if (hold) SystemClock.sleep(60000);
                    else if (pageDelayMs > 0) SystemClock.sleep(pageDelayMs);
                    cache = "no-store";
                    out = "<!doctype html><meta charset='utf-8'><meta name='wos-release' content='abcdef012345'>"
                        + "<meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0;background:#05030c'>"
                        // As core/single-app-session.js does: the release first, then the app frame.
                        + "<script>try{WizardOSNative.pinRelease('abcdef012345')}catch(e){}"
                        + "var f=document.createElement('iframe');f.src='" + (redirectStart ? "/qa-pin/start" : "/qa-pin/") + "';f.style.cssText='border:0;width:100vw;height:100vh;display:block';"
                        + "f.addEventListener('load',function(){requestAnimationFrame(function(){setTimeout(function(){try{WizardOSNative.pinShown()}catch(e){}},120)})});"
                        + "document.body.appendChild(f);</script>";
                } else if (path.equals("/wizard-os-home/") || path.startsWith("/wizard-os-home/?open=")) {
                    // The main Wizard, as far as an icon needs it: which app it opened, and its link router.
                    cache = "no-store";
                    out = "<!doctype html><meta charset='utf-8'><body><h1 id='m'></h1><script>var n=0,m=document.getElementById('m'),o=function(u){return new URL(u).searchParams.get('open')||'home'};"
                        + "m.textContent='Main Wizard: '+o(location.href);"
                        + "window.WizCore={deeplink:{ready:true,route:function(u){m.textContent='Routed to '+o(u)+' x'+(++n);return true}}};</script>";
                } else if (path.equals("/wizard-os-home/shell-health")) {
                    type = "application/json"; out = "{\"ok\":true}";
                } else if (path.equals("/qa-pin/start")) {
                    status = "302 Found"; out = ""; location = "/qa-pin/";
                } else if (path.equals("/qa-pin/held.png")) {
                    if (holdPictureMs > 0) SystemClock.sleep(holdPictureMs);
                    status = "404 Not Found"; type = "text/plain"; out = "no";
                } else if (path.equals("/qa-pin/")) {
                    long held = holdPictureMs;
                    etag = "\"page" + v + (held > 0 ? "-held" : "") + "\"";
                    out = "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                        + "<link rel='stylesheet' href='/qa-pin/app.css'><body><h1 id='t'>Loading</h1>"
                        + (held > 0 ? "<img src='/qa-pin/held.png' alt=''>" : "")
                        + "<script src='/wizard-os-home/core/app-client.js'></script><script src='/qa-pin/app.js'></script>";
                } else if (path.equals("/qa-pin/app.css")) {
                    type = "text/css"; etag = "\"css1\"";
                    out = "html,body{margin:0;height:100%;background:#1e88e5;color:#fff;font:28px sans-serif}h1{padding:120px 24px}";
                } else if (path.equals("/qa-pin/app.js")) {
                    type = "text/javascript"; etag = "\"js" + v + "\"";
                    out = "document.getElementById('t').textContent='Pinned app v" + v + "';";
                } else if (path.equals("/wizard-os-home/core/app-client.js")) {
                    type = "text/javascript"; etag = "\"client1\"";
                    out = "window.WizardApp={};";
                } else { status = "404 Not Found"; type = "text/plain"; out = "no"; }
                boolean notModified = etag != null && etag.equals(ifNone);
                seen.add(request.split(" HTTP")[0] + (ifNone != null ? " (conditional)" : ""));
                byte[] bytes = notModified ? new byte[0] : out.getBytes(StandardCharsets.UTF_8);
                OutputStream o = client.getOutputStream();
                o.write(("HTTP/1.1 " + (notModified ? "304 Not Modified" : status) + "\r\nContent-Type: " + type + "; charset=utf-8\r\nCache-Control: " + cache
                    + (etag != null ? "\r\nETag: " + etag : "") + (location != null ? "\r\nLocation: " + location : "") + "\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                o.write(bytes); o.flush();
            }
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int ch;
            while ((ch = in.read()) >= 0 && ch != '\n') if (ch != '\r') b.write(ch);
            return ch < 0 && b.size() == 0 ? null : b.toString("UTF-8");
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
