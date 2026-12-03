package ai.wizards.os.everywhere;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Collections;

/** The orb knows what you're watching (wizard-ux issue 2301, switch wizard/orb-screen-context, off by default). */
public class ScreenContextTest {
    static final String OWN = "ai.wizards.os", YT = "com.google.android.youtube";

    private static ScreenContext.Media media(String title, String pkg, boolean playing) {
        return new ScreenContext.Media(title, "Stanford", pkg, 754_000, 905_000, playing);
    }

    @Test public void capturedOnlyWithTheSwitchOnForAQuestionOutsideWizardOS() {
        assertTrue(ScreenContext.shouldCapture(true, false, false, YT, OWN));
        assertFalse("switch off: nothing changes", ScreenContext.shouldCapture(false, false, false, YT, OWN));
        assertFalse("voice typing never carries a packet", ScreenContext.shouldCapture(true, true, false, YT, OWN));
        assertFalse("WizardOS in front: no context", ScreenContext.shouldCapture(true, false, true, YT, OWN));
        assertFalse("WizardOS's own window in front: no context", ScreenContext.shouldCapture(true, false, false, OWN, OWN));
        assertTrue("front app unknown (no accessibility): media alone may still go", ScreenContext.shouldCapture(true, false, false, "", OWN));
    }

    @Test public void playbackPositionMovesOnSinceAndroidLastReportedIt() {
        assertEquals(754_000, ScreenContext.positionNow(750_000, 10_000, 1f, true, 14_000, 905_000));
        assertEquals("paused stays put", 750_000, ScreenContext.positionNow(750_000, 10_000, 1f, false, 14_000, 905_000));
        assertEquals("double speed", 758_000, ScreenContext.positionNow(750_000, 10_000, 2f, true, 14_000, 905_000));
        assertEquals("never past the end", 905_000, ScreenContext.positionNow(904_000, 10_000, 1f, true, 20_000, 905_000));
    }

    @Test public void picksTheFrontAppsSessionThenOneThatPlays() {
        ScreenContext.Media spotify = media("Podcast", "com.spotify.music", true), yt = media("Talk", YT, false);
        assertSame(yt, ScreenContext.pick(Arrays.asList(spotify, yt), YT, OWN));
        assertSame(spotify, ScreenContext.pick(Arrays.asList(spotify, yt), "com.android.chrome", OWN));
        assertNull("nothing playing and none in front", ScreenContext.pick(Collections.singletonList(yt), "com.android.chrome", OWN));
        assertNull("WizardOS's own player is never the context", ScreenContext.pick(Collections.singletonList(media("Voice note", OWN, true)), "", OWN));
        assertNull(ScreenContext.pick(Collections.singletonList(media("", YT, true)), YT, OWN));
        assertNull(ScreenContext.pick(null, YT, OWN));
    }

    @Test public void packetCarriesAppMediaAndCappedText() throws Exception {
        String text = "Subscribe\n" + new String(new char[5000]).replace('\0', 'x');
        JSONObject p = ScreenContext.packet(YT, "YouTube", media("Steve Jobs' 2005 Stanford Commencement Address", YT, true), text);
        assertEquals(YT, p.getJSONObject("app").getString("package"));
        assertEquals("YouTube", p.getJSONObject("app").getString("label"));
        JSONObject m = p.getJSONObject("media");
        assertEquals("Steve Jobs' 2005 Stanford Commencement Address", m.getString("title"));
        assertEquals("Stanford", m.getString("artist"));
        assertEquals(754_000, m.getLong("position_ms"));
        assertEquals(905_000, m.getLong("duration_ms"));
        assertEquals("playing", m.getString("state"));
        assertEquals(YT, m.getString("package"));
        assertTrue("capped like Screen mode's context", p.getString("text").length() <= ScreenContext.TEXT_MAX);
        assertTrue(p.getString("text").startsWith("Subscribe\n"));
    }

    @Test public void withoutNotificationAccessItIsTheAppAndItsText() throws Exception {
        JSONObject p = ScreenContext.packet("com.android.chrome", "Chrome", null, "Why the Fed raised rates");
        assertFalse(p.has("media"));
        assertEquals("Why the Fed raised rates", p.getString("text"));
        assertEquals("Looking at: Chrome", ScreenContext.chip(p));
        assertNull("nothing at all: no packet", ScreenContext.packet("", "", null, "  "));
    }

    @Test public void chipSaysWhatRidesAlong() {
        assertEquals("Watching: Steve Jobs' 2005 Stanford Commencement Address · 12:34",
                ScreenContext.chip(ScreenContext.packet(YT, "YouTube", media("Steve Jobs' 2005 Stanford Commencement Address", YT, true), "")));
        assertEquals("", ScreenContext.chip(null));
        assertEquals("12:34", ScreenContext.clock(754_000));
        assertEquals("1:02:03", ScreenContext.clock(3_723_000));
        assertEquals("0:00", ScreenContext.clock(-5));
    }

    @Test public void runBodyGetsThePacketOnlyWhenThereIsOne() throws Exception {
        JSONObject plain = new JSONObject().put("session_id", "s").put("input", "what did he mean?");
        assertEquals("chip removed: the stored run has no packet", "{\"session_id\":\"s\",\"input\":\"what did he mean?\"}".length(),
                ScreenContext.withPacket(new JSONObject(plain.toString()), null, "f_1").toString().length());
        assertFalse(ScreenContext.withPacket(new JSONObject(plain.toString()), null, "f_1").has(ScreenContext.FIELD));
        JSONObject p = ScreenContext.packet(YT, "YouTube", media("Talk", YT, true), "");
        JSONObject b = ScreenContext.withPacket(new JSONObject(plain.toString()), p, "f_1");
        assertEquals("f_1", b.getJSONObject("screen_context").getString("screenshot_file_id"));
        assertEquals("what did he mean?", b.getString("input"));
        assertFalse("the captured packet itself is not changed", p.has("screenshot_file_id"));
        assertFalse(ScreenContext.withPacket(new JSONObject(plain.toString()), p, "").getJSONObject("screen_context").has("screenshot_file_id"));
    }

    /** Nothing is read in the background: media sessions, screen text and the screenshot are read only at the orb tap. */
    @Test public void capturedOnlyFromTheTapThatStartsAQuestion() throws Exception {
        String dir = System.getProperty("user.dir") + "/src/main/java/ai/wizards/os/everywhere/";
        String svc = new String(Files.readAllBytes(Paths.get(dir + "EverywhereService.java")), StandardCharsets.UTF_8);
        int start = svc.indexOf("private void start(boolean dictate) {");
        int end = svc.indexOf("\n    }\n", start);
        int call = svc.indexOf("captureContext();", start);
        assertTrue("start() captures", call > start && call < end);
        assertEquals("captured from nowhere else", call, svc.indexOf("captureContext();"));
        assertEquals("media sessions read only inside captureContext", svc.indexOf("MediaWatch.sessions("), svc.lastIndexOf("MediaWatch.sessions("));
        assertTrue(svc.indexOf("MediaWatch.sessions(") > svc.indexOf("private void captureContext() {"));
        assertTrue("a take finished before its chip showed sends no packet", svc.contains("dict || !chipReady ? null : context"));
        String watch = new String(Files.readAllBytes(Paths.get(dir + "MediaWatch.java")), StandardCharsets.UTF_8);
        assertFalse("the listener does nothing with notifications", watch.contains("onNotificationPosted"));
    }
}
