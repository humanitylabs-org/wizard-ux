package ai.wizards.os.audio;

import android.app.Instrumentation;
import android.content.ComponentName;
import android.content.Context;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.lang.reflect.Field;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 3453: the device player's sleep timer with the screen off. The real BackgroundAudioService plays a
 * generated episode from a disposable localhost Wizard (files/qa_home.txt); every step talks to it the way the shell's
 * bridge does (command + snapshot).
 *  1. 16 real seconds at 2x with the screen off: it counts real time, fades over the last 10 s (the reported volume
 *     stays the app's), pauses on time, saves the place, and the volume is back for the next play.
 *  2. Pausing by hand keeps the timer; stop cancels it; another app taking the player cancels it.
 *  3. End of the episode at 2x: fades, ends by itself, saves it as finished and clears the timer.
 * Run by DeviceBridgeE2eTest. Logs go to tag WizardSleepTimer.
 */
public final class SleepTimerScenario {
    private static final String TAG = "WizardSleepTimer", PC = AudioPolicy.PODCASTS;
    private static final int SECONDS = 120;
    private SleepTimerScenario() { }

    public static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        UiDevice device = UiDevice.getInstance(inst);
        inst.runOnMainSync(() -> { if (BackgroundAudioService.current() != null) BackgroundAudioService.current().stopSelf(); });
        await("no player is left from earlier tests", () -> BackgroundAudioService.current() == null, 10_000);
        File home = new File(c.getFilesDir(), "qa_home.txt");
        byte[] was = home.isFile() ? Files.readAllBytes(home.toPath()) : null;
        MediaController[] controller = { null };
        try (Box box = new Box()) {
            Files.write(home.toPath(), box.origin().getBytes(StandardCharsets.UTF_8));
            ListenableFuture<?>[] connecting = { null };
            inst.runOnMainSync(() -> connecting[0] = new MediaController.Builder(c,
                    new SessionToken(c, new ComponentName(c, BackgroundAudioService.class))).buildAsync());
            controller[0] = (MediaController) connecting[0].get(20, TimeUnit.SECONDS);

            // 1. Sixteen real seconds at double speed, screen off.
            JSONObject st = load(inst, PC, track("ep:1", "/wizard-podcasts/api/episodes/1/audio").put("progress", "/wizard-podcasts/api/episodes/1/progress"), 0, 2);
            assertTrue("no timer yet", st.isNull("sleep"));
            await("the episode plays", () -> state(inst, PC).optLong("positionMs") > 500, 15_000);
            long start = SystemClock.elapsedRealtime();
            st = send(inst, PC, "sleep", new JSONObject().put("afterMs", 16_000));
            assertFalse(st.getJSONObject("sleep").getBoolean("atEnd"));
            device.sleep();
            await("the screen is off", () -> !c.getSystemService(PowerManager.class).isInteractive(), 5_000);
            Thread.sleep(Math.max(0, 3_000 - (SystemClock.elapsedRealtime() - start)));
            st = state(inst, PC);
            assertTrue("still playing", st.getBoolean("playing"));
            long ran = SystemClock.elapsedRealtime() - start, left = st.getJSONObject("sleep").getLong("leftMs");
            assertTrue("real time, not episode time: ran " + ran + " left " + left, Math.abs(16_000 - ran - left) < 500);
            assertEquals("full volume before the fade", 1f, heard(inst), 0.001f);
            Thread.sleep(Math.max(0, 11_000 - (SystemClock.elapsedRealtime() - start)));
            float mid = heard(inst);
            assertTrue("half faded at 11 of 16 s: " + mid, mid > 0.2f && mid < 0.7f);
            assertEquals("the app's volume never shows the fade", 1.0, state(inst, PC).getDouble("volume"), 0.001);
            await("it stops", () -> !state(inst, PC).getBoolean("wantPlaying"), 15_000);
            long took = SystemClock.elapsedRealtime() - start;
            st = state(inst, PC);
            Log.i(TAG, "1 stopped after " + took + " ms, half way volume " + mid + ", place " + st.getLong("positionMs") + ", screen on=" + c.getSystemService(PowerManager.class).isInteractive());
            assertTrue("stopped after 16 s: " + took, took > 15_500 && took < 18_000);
            assertFalse("the screen stayed off", c.getSystemService(PowerManager.class).isInteractive());
            assertTrue("the timer is gone", st.isNull("sleep"));
            long place = st.getLong("positionMs");
            await("the place is saved", () -> box.saved(place / 1000.0), 5_000);
            await("full volume again", () -> heard(inst) == 1f, 3_000);
            assertEquals("silent: nothing moved on", place, state(inst, PC).getLong("positionMs"));

            // 2. By hand.
            send(inst, PC, "play", new JSONObject());
            send(inst, PC, "sleep", new JSONObject().put("afterMs", 600_000));
            assertFalse("a pause by hand keeps the timer", send(inst, PC, "pause", new JSONObject()).isNull("sleep"));
            assertTrue("off", send(inst, PC, "sleep", new JSONObject().put("off", true)).isNull("sleep"));
            assertTrue("end of episode", send(inst, PC, "sleep", new JSONObject().put("atEnd", true)).getJSONObject("sleep").getBoolean("atEnd"));
            assertTrue("stopping the player cancels it", send(inst, PC, "stop", new JSONObject()).isNull("sleep"));
            load(inst, PC, track("ep:1", "/wizard-podcasts/api/episodes/1/audio"), 0, 1);
            send(inst, PC, "sleep", new JSONObject().put("afterMs", 600_000));
            assertTrue("another app taking the player cancels it", load(inst, AudioPolicy.MUSIC, track("lib:one", "/wizard-music/stream/lib:one"), 0, 1).isNull("sleep"));
            assertTrue(state(inst, PC).isNull("sleep"));
            send(inst, AudioPolicy.MUSIC, "stop", new JSONObject());

            // 3. The end of the episode: 26 s of it at 2x is 13 real seconds. The timer comes with the load.
            box.progress.clear();
            JSONObject t = track("ep:2", "/wizard-podcasts/api/episodes/2/audio").put("progress", "/wizard-podcasts/api/episodes/2/progress");
            JSONObject p = new JSONObject().put("queue", new JSONArray().put(t)).put("positionMs", (SECONDS - 26) * 1000).put("rate", 2)
                    .put("sleep", new JSONObject().put("atEnd", true));
            st = send(inst, PC, "load", p);
            assertTrue("load carries the timer", st.getJSONObject("sleep").getBoolean("atEnd"));
            await("fading near the end", () -> { float v = heard(inst); return v > 0.1f && v < 0.7f; }, 20_000);
            assertTrue(state(inst, PC).getBoolean("playing"));
            await("it ends", () -> !state(inst, PC).getBoolean("wantPlaying"), 15_000);
            assertTrue("the timer is gone", state(inst, PC).isNull("sleep"));
            await("saved as finished", () -> { for (JSONObject o : box.progress) if (o.optBoolean("completed")) return true; return false; }, 5_000);
            await("full volume again", () -> heard(inst) == 1f, 3_000);
            send(inst, PC, "stop", new JSONObject());
            Log.i(TAG, "all steps passed");
        } finally {
            device.wakeUp();
            inst.runOnMainSync(() -> {
                if (controller[0] != null) controller[0].release();
                BackgroundAudioService s = BackgroundAudioService.current();
                if (s != null) s.stopSelf();
            });
            if (was == null) { //noinspection ResultOfMethodCallIgnored
                home.delete();
            } else Files.write(home.toPath(), was);
            long end = SystemClock.uptimeMillis() + 5_000;
            while (BackgroundAudioService.current() != null && SystemClock.uptimeMillis() < end) Thread.sleep(100);
        }
    }

    private static JSONObject track(String id, String stream) throws Exception {
        return new JSONObject().put("id", id).put("title", "Sleep timer check").put("artist", "QA").put("stream", stream);
    }
    private static JSONObject load(Instrumentation inst, String app, JSONObject track, long at, double rate) throws Exception {
        return send(inst, app, "load", new JSONObject().put("queue", new JSONArray().put(track)).put("positionMs", at).put("rate", rate));
    }
    private static JSONObject state(Instrumentation inst, String app) throws Exception { return send(inst, app, "state", new JSONObject()); }
    /** What BackgroundAudioBridge does for a request from the shell. */
    private static JSONObject send(Instrumentation inst, String app, String method, JSONObject p) throws Exception {
        JSONObject[] out = { null }; Exception[] bad = { null };
        inst.runOnMainSync(() -> {
            try {
                BackgroundAudioService s = BackgroundAudioService.current();
                p.put("sessionId", s.snapshot(app, -1).getString("sessionId"));
                s.command(app, method, p);
                out[0] = s.snapshot(app, -1);
            } catch (Exception e) { bad[0] = e; }
        });
        if (bad[0] != null) throw bad[0];
        return out[0];
    }
    /** The volume the player really plays at. */
    private static float heard(Instrumentation inst) throws Exception {
        Field f = BackgroundAudioService.class.getDeclaredField("player");
        f.setAccessible(true);
        float[] v = { -1 }; Exception[] bad = { null };
        inst.runOnMainSync(() -> { try { v[0] = ((ExoPlayer) f.get(BackgroundAudioService.current())).getVolume(); } catch (Exception e) { bad[0] = e; } });
        if (bad[0] != null) throw bad[0];
        return v[0];
    }

    interface Cond { boolean ok() throws Exception; }
    private static void await(String what, Cond cond, long ms) throws Exception {
        long end = SystemClock.elapsedRealtime() + ms;
        while (SystemClock.elapsedRealtime() < end) { if (cond.ok()) return; Thread.sleep(100); }
        fail(what);
    }

    /** A disposable Wizard: a generated tone for every media address (with Range), and the places the player saves. */
    private static final class Box implements AutoCloseable {
        private static final int RATE = 8_000;
        final ServerSocket socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        final List<JSONObject> progress = new CopyOnWriteArrayList<>();
        private final byte[] wav = wav();
        private volatile boolean running = true;

        Box() throws IOException {
            new Thread(() -> {
                while (running) try {
                    Socket s = socket.accept();
                    new Thread(() -> { try { respond(s); } catch (Exception ignored) { } }, "SleepBoxClient").start();
                } catch (IOException ignored) { }
            }, "SleepBox").start();
        }
        String origin() { return "http://localhost:" + socket.getLocalPort(); }
        boolean saved(double seconds) {
            for (JSONObject o : progress) if (Math.abs(o.optDouble("position") - seconds) < 0.5) return true;
            return false;
        }
        private static byte[] wav() {
            int n = RATE * SECONDS;
            ByteBuffer b = ByteBuffer.allocate(44 + 2 * n).order(ByteOrder.LITTLE_ENDIAN);
            b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + 2 * n).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
                    .putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(2 * RATE).putShort((short) 2).putShort((short) 16)
                    .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(2 * n);
            for (int i = 0; i < n; i++) b.putShort((short) (6000 * Math.sin(2 * Math.PI * 440 * i / RATE)));
            return b.array();
        }
        private void respond(Socket s) throws Exception {
            try (Socket client = s) {
                client.setSoTimeout(60_000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in), h;
                int length = 0, from = -1;
                while ((h = line(in)) != null && !h.isEmpty()) {
                    String low = h.toLowerCase(java.util.Locale.ROOT);
                    if (low.startsWith("content-length:")) length = Integer.parseInt(low.substring(15).trim());
                    if (low.startsWith("range: bytes=")) from = Integer.parseInt(low.substring(13, low.indexOf('-', 13)));
                }
                byte[] sent = new byte[length];
                new DataInputStream(in).readFully(sent);
                OutputStream out = client.getOutputStream();
                if (request != null && request.contains("/progress ")) {
                    progress.add(new JSONObject(new String(sent, StandardCharsets.UTF_8)));
                    out.write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}".getBytes(StandardCharsets.US_ASCII));
                } else {
                    int at = Math.max(0, Math.min(from, wav.length - 1));
                    out.write(((from < 0 ? "HTTP/1.1 200 OK" : "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes " + at + "-" + (wav.length - 1) + "/" + wav.length)
                            + "\r\nContent-Type: audio/wav\r\nAccept-Ranges: bytes\r\nContent-Length: " + (wav.length - at) + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    out.write(wav, at, wav.length - at);
                }
                out.flush();
            }
        }
        private static String line(InputStream in) throws IOException {
            StringBuilder b = new StringBuilder(); int ch;
            while ((ch = in.read()) >= 0) { if (ch == '\n') break; if (ch != '\r') b.append((char) ch); }
            return ch < 0 && b.length() == 0 ? null : b.toString();
        }
        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
