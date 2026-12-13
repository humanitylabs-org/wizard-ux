package ai.wizards.os;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.service.notification.StatusBarNotification;
import androidx.test.platform.app.InstrumentationRegistry;
import ai.wizards.os.mizel.MeetingRecorderService;
import ai.wizards.os.mizel.MizelHub;
import ai.wizards.os.mizel.MizelJournal;
import ai.wizards.os.mizel.MizelStore;
import ai.wizards.os.mizel.Wav;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import static org.junit.Assert.*;

/**
 * wizard-ux#1724 on a real emulator: a phone meeting recording whose app process died mid-meeting continues in the SAME
 * meeting when WizardOS opens again (seq and start_ms carry on, no /stop with process_death), with a "Recording resumed
 * after the app was closed" notice, and still ends normally on the owner's Stop.
 *
 * The killed process is reproduced by what it leaves on disk, the only thing a new process sees: an open journal with
 * finished chunks and a torn last chunk, and no recorder in memory. Uploads go to a disposable localhost meetings server
 * (debug-only files/qa_home.txt), never an owner's Wizard. Run by {@link DeviceBridgeE2eTest} (the CI emulator job's
 * class list) as the first test of the process, so the recorder's uploader is created pointing at this fixture.
 */
final class MeetingProcessDeathScenario {
    private static final String ID = "qa_mt_death_resume";

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(BuildConfig.DEBUG);
        android.app.UiAutomation ua = InstrumentationRegistry.getInstrumentation().getUiAutomation();
        ua.grantRuntimePermission(c.getPackageName(), Manifest.permission.RECORD_AUDIO);
        if (android.os.Build.VERSION.SDK_INT >= 33) ua.grantRuntimePermission(c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS);
        File home = new File(c.getFilesDir(), "qa_home.txt"), cfg = new File(c.getFilesDir(), "qa_mizel.json");
        try (Meetings server = new Meetings()) {
            write(home, server.origin());
            write(cfg, "{\"fakeMic\": 2, \"staticNotification\": 1, \"noBatteryPrompt\": 1}");

            // What a process killed mid-recording leaves: 2 finished chunks, a torn third, the journal still open.
            MizelStore s = MizelHub.store(c);
            long t0 = System.currentTimeMillis() - 11_000;
            s.beginSession(ID, t0);
            assertTrue(s.noteCapture(ID, BuildConfig.VERSION_CODE, server.origin()));
            for (int seq = 0; seq < 2; seq++) {
                wav(s.chunkFile(ID, seq), Wav.CHUNK_SAMPLES, true);
                assertNotNull(s.chunkDone(ID, seq, Wav.CHUNK_SAMPLES, t0 + 5_000L * (seq + 1)));
            }
            wav(s.tmpFile(ID, 2), 8_000, false);
            assertNull("no recorder runs in the new process", MeetingRecorderService.live());

            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));

            assertTrue("capture never resumed into the same meeting", waitFor(() -> {
                MeetingRecorderService.Live l = MeetingRecorderService.live();
                return l != null && ID.equals(l.meetingId) && !l.paused;
            }, 45_000));
            assertTrue("no new chunk after the resume reached the server", waitFor(() -> server.chunks.containsKey(3), 45_000));
            assertEquals("start_ms continues from the stored media time (2 x 5 s + the torn 0.5 s)", Long.valueOf(10_500), server.chunks.get(3));
            for (int seq = 0; seq <= 3; seq++) assertTrue("seq " + seq + " missing", server.chunks.containsKey(seq));
            assertNull("the meeting was finalized instead of resumed: " + server.stop, server.stop);
            MizelJournal j = s.snapshot(ID);
            assertTrue(j.recording);
            assertNull(j.stopReason);
            assertTrue("no 'Recording resumed after the app was closed' notice", resumedNotice(c));

            orbTakeKeepsTheMeetingRecording(c, server);

            // The owner's Stop still ends it normally, with every chunk.
            c.startService(new Intent(c, MeetingRecorderService.class).setAction(MeetingRecorderService.ACTION_STOP).putExtra("meetingId", ID));
            assertTrue("no /stop after the owner's Stop", waitFor(() -> server.stop != null, 45_000));
            JSONObject stop = new JSONObject(server.stop);
            assertEquals("user", stop.getString("reason"));
            assertEquals("the notification's Stop says so (wizard-ux#2883): " + stop, "notification", stop.getString("source"));
            int last = stop.getJSONObject("final_seq").getInt("me");
            assertTrue(last >= 3);
            for (int seq = 0; seq <= last; seq++) assertTrue("seq " + seq + " missing before the stop", server.chunks.containsKey(seq));
            for (int seq = 3; seq <= last; seq++)
                assertEquals("no gap in the meeting: seq " + seq + " starts where the one before ended", Long.valueOf(10_500 + 5_000L * (seq - 3)), server.chunks.get(seq));
            // Leave nothing on screen for the next test: the recorder drains and leaves, its notices and toast go.
            waitFor(() -> !MeetingRecorderService.serviceAlive(), 20_000);
            Thread.sleep(4_000); // the LENGTH_LONG "resumed" toast
        } finally {
            c.getSystemService(NotificationManager.class).cancelAll();
            //noinspection ResultOfMethodCallIgnored
            home.delete();
            //noinspection ResultOfMethodCallIgnored
            cfg.delete();
        }
    }

    /**
     * wizard-ux#2883: an orb voice take during the meeting (the in-app orb's borrowed take, as DeviceBridge starts it)
     * records a copy of the meeting's stream. The meeting never pauses: its clock runs on and its 5 s chunks keep
     * reaching the server through the take, and the take has the audio for the agent.
     */
    private static void orbTakeKeepsTheMeetingRecording(Context c, Meetings server) throws Exception {
        String event = "orb-qa-tee-2883";
        MeetingRecorderService.Live live = MeetingRecorderService.live();
        assertNotNull(live);
        JSONObject loan = new JSONObject(MeetingRecorderService.beginBorrow(event, ID, true));
        assertTrue("the meeting should lend its running stream, not pause: " + loan, loan.getBoolean("teed"));
        assertFalse("a shared-stream loan never claims it paused the meeting", loan.getBoolean("pausedByHandoff"));
        String take = ai.wizards.os.recording.RecorderService.start(c, "auto", event);
        assertFalse("the borrowed orb take did not start: " + ai.wizards.os.recording.RecorderService.refusal(), take.isEmpty());
        long media0 = live.mediaMs();
        int chunks0 = server.chunks.size();
        long end = System.currentTimeMillis() + 12_000;
        while (System.currentTimeMillis() < end) {
            assertFalse("the meeting paused for the orb", live.paused);
            Thread.sleep(500);
        }
        long media1 = live.mediaMs();
        ai.wizards.os.recording.RecorderService.stopNow(take, "qa");
        assertTrue("the meeting clock stopped during the take: " + media0 + " -> " + media1, media1 - media0 >= 11_000);
        assertTrue("no meeting chunk reached the server during the take", waitFor(() -> server.chunks.size() >= chunks0 + 2, 15_000));
        File audio = ai.wizards.os.recording.RecordingStore.get(c).audio(take);
        assertTrue("the orb take has no audio: " + audio.length() + " bytes", audio.length() > 20_000);
        byte[] head = new byte[2];
        try (FileInputStream in = new FileInputStream(audio)) { assertEquals(2, in.read(head)); }
        assertTrue("the take is AAC/ADTS", (head[0] & 0xFF) == 0xFF && (head[1] & 0xF0) == 0xF0);
        assertTrue("the loan did not end", waitFor(() -> !new JSONObject(MeetingRecorderService.endBorrow(event, "stopped")).getBoolean("open"), 10_000));
        JSONObject after = new JSONObject(MeetingRecorderService.endBorrow(event, "stopped"));
        assertEquals("the meeting is still recording after the take: " + after, "recording", after.getString("status"));
        assertEquals("the meeting holds the microphone again", MicOwner.MEETING, MicOwner.holder());
        assertFalse(live.paused);
    }

    private static boolean resumedNotice(Context c) throws InterruptedException {
        long end = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < end) {
            for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) {
                CharSequence t = n.getNotification().extras.getCharSequence(android.app.Notification.EXTRA_TITLE);
                if (t != null && t.toString().equals("Recording resumed after the app was closed")) return true;
            }
            Thread.sleep(300);
        }
        return false;
    }

    private interface Check { boolean ok() throws Exception; }

    private static boolean waitFor(Check check, long ms) throws Exception {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (check.ok()) return true; Thread.sleep(250); }
        return check.ok();
    }

    private static void write(File f, String text) throws IOException {
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
    }

    /** A chunk as the recorder writes it; {@code finished} false = the torn one (header never fixed). */
    private static void wav(File f, long samples, boolean finished) throws IOException {
        //noinspection ResultOfMethodCallIgnored
        f.getParentFile().mkdirs();
        try (RandomAccessFile r = new RandomAccessFile(f, "rw")) {
            r.write(Wav.header(finished ? samples * 2 : 0));
            byte[] pcm = new byte[(int) samples * 2];
            for (int i = 0; i < pcm.length; i += 2) pcm[i] = (byte) (i % 64);
            r.write(pcm);
        }
    }

    /** Disposable meetings server on localhost: records chunk seq → start_ms and the stop body; shell page is a stub. */
    private static final class Meetings implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"));
        final Map<Integer, Long> chunks = new ConcurrentHashMap<>();
        volatile String stop;
        volatile boolean running = true;

        Meetings() throws IOException {
            new Thread(() -> { while (running) try { Socket s = socket.accept(); new Thread(() -> respond(s), "MeetingsFixture").start(); } catch (IOException ignored) {} }, "MeetingsAccept").start();
        }

        String origin() { return "http://localhost:" + socket.getLocalPort(); }

        private void respond(Socket s) {
            try (Socket client = s) {
                client.setSoTimeout(5000);
                InputStream in = new BufferedInputStream(client.getInputStream());
                String request = line(in); if (request == null) return;
                int length = 0; String h;
                while ((h = line(in)) != null && !h.isEmpty()) {
                    int colon = h.indexOf(':');
                    if (colon > 0 && h.substring(0, colon).trim().equalsIgnoreCase("content-length")) length = Integer.parseInt(h.substring(colon + 1).trim());
                }
                byte[] body = new byte[length];
                for (int got = 0; got < length; ) { int n = in.read(body, got, length - got); if (n < 0) break; got += n; }
                String[] parts = request.split(" ");
                URI u = URI.create(parts.length > 1 ? parts[1] : "/");
                String path = u.getPath(), out = "{}", type = "application/json";
                if (parts[0].equals("POST") && path.matches("/meetings/api/meetings/" + ID + "/chunks")) {
                    int seq = -1; long start = -1;
                    for (String kv : u.getQuery().split("&")) {
                        if (kv.startsWith("seq=")) seq = Integer.parseInt(kv.substring(4));
                        if (kv.startsWith("start_ms=")) start = Long.parseLong(kv.substring(9));
                    }
                    chunks.put(seq, start);
                } else if (parts[0].equals("POST") && path.equals("/meetings/api/meetings/" + ID + "/stop")) {
                    stop = new String(body, StandardCharsets.UTF_8);
                } else if (path.startsWith("/meetings/api/meetings/")) {
                    out = "{\"id\":\"" + ID + "\",\"status\":\"processing\"}";
                } else {
                    out = "<!doctype html><title>WizardOS</title><!-- core/ synthetic fixture --><body>Meeting fixture</body>";
                    type = "text/html";
                }
                byte[] bytes = out.getBytes(StandardCharsets.UTF_8);
                OutputStream o = client.getOutputStream();
                o.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                o.write(bytes); o.flush();
            } catch (IOException ignored) { }
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int ch;
            while ((ch = in.read()) >= 0 && ch != '\n') if (ch != '\r') b.write(ch);
            return ch < 0 && b.size() == 0 ? null : b.toString("UTF-8");
        }

        @Override public void close() throws IOException { running = false; socket.close(); }
    }
}
