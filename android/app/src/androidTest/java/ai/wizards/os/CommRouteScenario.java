package ai.wizards.os;

import android.Manifest;
import android.app.Instrumentation;
import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import ai.wizards.os.audio.CommRouteGuard;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 2106: a page's microphone in this app's WebView never leaves the phone's audio in call mode.
 *
 * The orb's page mic (getUserMedia with echo cancellation, noise suppression and auto gain off, as ux#1705 asks on
 * phones) makes the WebView set a "communication device" for this app: a Bluetooth headset first, so a Bluetooth
 * speaker drops to the call profile. With those three off the WebView never clears it again. On this emulator (no
 * Bluetooth) it picks the speaker, which shows the same leftover in `dumpsys audio` as a communication route client
 * with this app's pid.
 *  0. Opening WizardOS (earlier tests in this process did) started the guard.
 *  1. Inside a call window (the guard leaves calls alone) a plain page mic is opened and stopped: the WebView's
 *     leftover route is logged (the cause, reproduced). Closing the call window takes it back.
 *  2. Outside a call: the same page mic, opened and stopped; afterwards no route of this app is left, the audio mode
 *     is normal and Bluetooth SCO is off.
 *  3. What the WebView does, straight from this process: a communication device set, then a recording: outside a
 *     call it is taken back within a second of the recording starting; inside a call window it is kept until the
 *     window closes.
 * Run by {@link DeviceBridgeE2eTest}. Logs go to tag WizardCommRoute.
 */
final class CommRouteScenario {
    private static final String TAG = "WizardCommRoute";
    /** A route client names its app by pid (Android 12-15: `pid: 4863 device: ...`) or by uid (Android 16:
     *  `CommunicationRouteClient: mAttributionSource: AttributionSource { uid = 10216, ... }`, no pid). */
    private static final Pattern CLIENT = Pattern.compile("(?i)\\b(pid|uid)\\s*[:=]?\\s*(\\d+)");

    private CommRouteScenario() { }

    /** The orb's page mic before this fix: plain constraints, open 1.5 s, then every track stopped. */
    static final String PAGE = "<!doctype html><title>idle</title><body><script>"
            + "function take(n){document.title='opening '+n;"
            + "navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}}})"
            + ".then(function(s){document.title='open '+n;setTimeout(function(){s.getTracks().forEach(function(t){t.stop()});document.title='stopped '+n},1500)},"
            + "function(e){document.title='err '+n+' '+e.name})}"
            + "</script>";

    static void run() throws Exception {
        Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        Context c = inst.getTargetContext();
        if (Build.VERSION.SDK_INT < 31) { Log.i(TAG, "communication devices need Android 12; this is " + Build.VERSION.SDK_INT); return; }
        inst.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.RECORD_AUDIO);
        // Android keeps one route request per AudioManager instance; the WebView and the guard both use the app's own
        // (application context), so this test does too.
        AudioManager am = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
        int pid = android.os.Process.myPid();
        // The meeting test (always first in DeviceBridgeE2eTest) opened WizardOS in this process; its window started the guard.
        assertTrue("opening WizardOS starts the route guard (MainActivity.onCreate)", CommRouteGuard.installed());
        Log.i(TAG, "before: mode=" + am.getMode() + " clients=" + clients(inst));
        assertFalse("no route of this app is left from earlier tests", waitOurs(inst, pid, false, 3000));

        try (Page page = new Page()) {
            AtomicReference<WebView> web = new AtomicReference<>();
            inst.runOnMainSync(() -> {
                WebView w = new WebView(c);
                w.getSettings().setJavaScriptEnabled(true);
                w.setWebChromeClient(new WebChromeClient() {
                    @Override public void onPermissionRequest(PermissionRequest r) { r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); }
                });
                w.loadUrl(page.origin() + "/");
                web.set(w);
            });
            awaitTitle(inst, web.get(), "idle", 20000);

            // 1. The cause: inside a call window the guard waits, so the WebView's own leftover stays visible.
            CommRouteGuard.callWindow(true);
            String r1 = take(inst, web.get(), 1);
            boolean left = waitOurs(inst, pid, true, 3000);
            Log.i(TAG, "1 page mic in a call window: " + r1 + ", leftover route of this app=" + left + " mode=" + am.getMode() + " clients=" + clients(inst));
            CommRouteGuard.callWindow(false);
            assertFalse("closing the call window takes back the page mic's route", waitOurs(inst, pid, false, 5000));

            // 2. Outside a call: the page mic leaves nothing behind.
            String r2 = take(inst, web.get(), 2);
            boolean after = waitOurs(inst, pid, false, 5000);
            Log.i(TAG, "2 page mic outside a call: " + r2 + ", leftover=" + after + " mode=" + am.getMode() + " sco=" + am.isBluetoothScoOn() + " clients=" + clients(inst));
            assertFalse("a page mic leaves no communication route of this app behind", after);
            assertEquals("the audio mode is normal after the take", AudioManager.MODE_NORMAL, am.getMode());
            assertFalse("Bluetooth SCO is off after the take", am.isBluetoothScoOn());
            inst.runOnMainSync(() -> web.get().destroy());
        }

        // 3. Straight from this process, as the WebView does.
        AudioDeviceInfo dev = null;
        for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) if (d.getType() != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) { dev = d; break; }
        if (dev == null && !am.getAvailableCommunicationDevices().isEmpty()) dev = am.getAvailableCommunicationDevices().get(0);
        assertNotNull("the emulator lists a communication device", dev);
        final AudioDeviceInfo pick = dev;
        AtomicReference<Boolean> set = new AtomicReference<>(false);
        int checks = CommRouteGuard.clearedCount();
        inst.runOnMainSync(() -> set.set(am.setCommunicationDevice(pick)));
        assertTrue("Android took the request", set.get());
        // Android 16 tells the guard about the new device at once, so it may take the request back before the first
        // dumpsys; either the request shows, or the guard already answered it.
        boolean shown = waitOurs(inst, pid, true, 2000);
        assertTrue("the request shows in dumpsys, or the guard already took it back", shown || CommRouteGuard.clearedCount() > checks);
        String rec = record(1200);
        assertFalse("outside a call the request is taken back once a recording starts (" + rec + ") " + clients(inst), waitOurs(inst, pid, false, 3000));
        CommRouteGuard.callWindow(true);
        try {
            inst.runOnMainSync(() -> set.set(am.setCommunicationDevice(pick)));
            assertTrue(set.get());
            record(1200);
            Thread.sleep(800);
            assertTrue("inside a call window the call's route is kept", ours(inst, pid));
        } finally {
            CommRouteGuard.callWindow(false);
        }
        assertFalse("closing the call window takes it back", waitOurs(inst, pid, false, 3000));
        Log.i(TAG, "3 direct request (" + pick.getType() + ") taken back outside calls, kept in a call window; guard checks=" + CommRouteGuard.clearedCount());
    }

    /** A short recording from this process (an AudioRecord on the default mic); returns how it went. */
    @SuppressWarnings("MissingPermission")
    private static String record(long ms) throws InterruptedException {
        int min = android.media.AudioRecord.getMinBufferSize(16000, android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT);
        android.media.AudioRecord r = new android.media.AudioRecord(android.media.MediaRecorder.AudioSource.MIC, 16000,
                android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 3200));
        try {
            if (r.getState() != android.media.AudioRecord.STATE_INITIALIZED) return "not initialized";
            r.startRecording();
            String st = "state " + r.getRecordingState();
            Thread.sleep(ms);
            r.stop();
            return st;
        } finally { r.release(); }
    }

    /** Opens and stops the page mic (take {@code n}); returns what the page said ("stopped n", or "err n <name>"). */
    private static String take(Instrumentation inst, WebView w, int n) throws InterruptedException {
        inst.runOnMainSync(() -> w.evaluateJavascript("take(" + n + ")", null));
        String t = "";
        long end = System.currentTimeMillis() + 15000;
        while (System.currentTimeMillis() < end) {
            t = title(inst, w);
            if (t.equals("stopped " + n) || t.startsWith("err " + n + " ")) break;
            Thread.sleep(100);
        }
        return t;
    }

    private static void awaitTitle(Instrumentation inst, WebView w, String want, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end && !want.equals(title(inst, w))) Thread.sleep(100);
        assertEquals("the test page loaded", want, title(inst, w));
    }

    private static String title(Instrumentation inst, WebView w) {
        AtomicReference<String> t = new AtomicReference<>("");
        inst.runOnMainSync(() -> t.set(String.valueOf(w.getTitle())));
        return t.get();
    }

    /** Waits until this app's route is present ({@code want} true) or gone (false); returns whether it is present. */
    private static boolean waitOurs(Instrumentation inst, int pid, boolean want, long ms) throws Exception {
        long end = System.currentTimeMillis() + ms;
        boolean now = ours(inst, pid);
        while (now != want && System.currentTimeMillis() < end) { Thread.sleep(200); now = ours(inst, pid); }
        return now;
    }

    private static boolean ours(Instrumentation inst, int pid) throws IOException {
        List<String> cl = clients(inst);
        for (String line : cl) {
            java.util.regex.Matcher m = CLIENT.matcher(line);
            while (m.find()) {
                String who = m.group(1).toLowerCase(java.util.Locale.ROOT);
                if (m.group(2).equals(String.valueOf("pid".equals(who) ? pid : android.os.Process.myUid()))) return true;
            }
        }
        return false;
    }

    /** The "Communication route clients" lines of `dumpsys audio`. */
    static List<String> clients(Instrumentation inst) throws IOException {
        String dump = shell(inst, "dumpsys audio");
        int at = dump.indexOf("Communication route clients:");
        if (at < 0) {
            for (int i = 0; i < Math.min(dump.length(), 12000); i += 3000) Log.i(TAG, "dumpsys: " + dump.substring(i, Math.min(dump.length(), i + 3000)));
            fail("dumpsys audio has no communication route clients section");
        }
        List<String> out = new ArrayList<>();
        String[] lines = dump.substring(at).split("\n");
        for (int i = 1; i < lines.length; i++) {
            String l = lines[i];
            if (l.trim().isEmpty() || !Character.isWhitespace(l.charAt(0))) break;
            out.add(l.trim());
        }
        return out;
    }

    private static String shell(Instrumentation inst, String cmd) throws IOException {
        ParcelFileDescriptor pfd = inst.getUiAutomation().executeShellCommand(cmd);
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            return b.toString("UTF-8");
        }
    }

    /** The test page on localhost (a secure context, so the page may ask for the mic). */
    private static final class Page implements AutoCloseable {
        final ServerSocket socket = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        Page() throws IOException {
            Thread t = new Thread(this::serve, "comm-route-page");
            t.setDaemon(true);
            t.start();
        }
        String origin() { return "http://localhost:" + socket.getLocalPort(); }
        private void serve() {
            while (!socket.isClosed()) {
                try {
                    Socket s = socket.accept();
                    Thread t = new Thread(() -> answer(s), "comm-route-client");
                    t.setDaemon(true);
                    t.start();
                } catch (IOException ignored) { }
            }
        }
        private void answer(Socket client) {
            try (Socket s = client) {
                s.setSoTimeout(5000);
                BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                String line = in.readLine();
                if (line == null || line.isEmpty()) return;
                while ((line = in.readLine()) != null && !line.isEmpty()) { }
                byte[] body = PAGE.getBytes(StandardCharsets.UTF_8);
                OutputStream out = s.getOutputStream();
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: "
                        + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                out.write(body);
                out.flush();
            } catch (IOException ignored) { }
        }
        @Override public void close() throws IOException { socket.close(); }
    }
}
