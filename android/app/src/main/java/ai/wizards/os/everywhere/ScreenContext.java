package ai.wizards.os.everywhere;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;
import java.util.Locale;

/**
 * The orb knows what you're watching (wizard-ux issue 2301, switch wizard/orb-screen-context, off by default).
 *
 * When the owner taps the floating orb to talk over another app, one packet is captured at that moment and never in
 * the background: the app in front, what is playing (Android media sessions, through notification access), the
 * visible text (accessibility, capped) and a screenshot. The question shows a chip ("Watching: <title> · 12:34")
 * while it records; one tap on the chip removes the packet and nothing extra is sent. The Agent Service resolves the
 * packet before the turn (a YouTube video becomes the two minutes of transcript before that moment).
 *
 * Plain Java (org.json only) so the decisions are JVM-tested; EverywhereService and MediaWatch do the Android calls.
 */
public final class ScreenContext {
    private ScreenContext() { }

    /** The shell switch the main page copies to the app (core/android-relay.js). */
    public static final String SWITCH = "wizard/orb-screen-context";
    /** Visible text sent with the packet, at most (the Agent Service also caps it here). */
    public static final int TEXT_MAX = 4000;
    static final int FIELD_MAX = 300;
    /** The run body's field the Agent Service resolves (server/screen-context.mjs). */
    public static final String FIELD = "screen_context";

    /** One media session as Android reports it. */
    public static final class Media {
        public final String title, artist, pkg;
        public final long positionMs, durationMs;
        public final boolean playing;

        public Media(String title, String artist, String pkg, long positionMs, long durationMs, boolean playing) {
            this.title = clip(title, FIELD_MAX); this.artist = clip(artist, FIELD_MAX); this.pkg = pkg == null ? "" : pkg;
            this.positionMs = positionMs; this.durationMs = durationMs; this.playing = playing;
        }
    }

    /**
     * Capture at this tap? Only with the switch on, for a question (never voice typing), and never while WizardOS
     * itself (its app or its side-button surface) is in front.
     */
    public static boolean shouldCapture(boolean switchOn, boolean dictating, boolean wizardInFront, String frontPackage, String ownPackage) {
        if (!switchOn || dictating || wizardInFront) return false;
        return frontPackage == null || ownPackage == null || !frontPackage.equals(ownPackage);
    }

    /**
     * Where playback is now: Android reports the position at its last update, so a playing session moves on by the
     * time since then (at its speed). Clamped to the length when that is known.
     */
    public static long positionNow(long reported, long updatedAtElapsed, float speed, boolean playing, long nowElapsed, long durationMs) {
        long p = Math.max(0, reported);
        if (playing && updatedAtElapsed > 0 && nowElapsed > updatedAtElapsed) p += (long) ((nowElapsed - updatedAtElapsed) * (speed > 0 ? speed : 1f));
        if (durationMs > 0 && p > durationMs) p = durationMs;
        return p;
    }

    /**
     * The session the owner means: the one in the app in front, else one that is playing; never an empty title, never
     * WizardOS's own player. Null when none fits.
     */
    public static Media pick(List<Media> sessions, String frontPackage, String ownPackage) {
        if (sessions == null) return null;
        Media playing = null, front = null;
        for (Media m : sessions) {
            if (m == null || m.title.isEmpty() || (ownPackage != null && ownPackage.equals(m.pkg))) continue;
            if (frontPackage != null && !frontPackage.isEmpty() && frontPackage.equals(m.pkg) && front == null) front = m;
            if (m.playing && playing == null) playing = m;
        }
        return front != null ? front : playing;
    }

    /** The packet; null when there is nothing to say (no app, nothing playing, no text). */
    public static JSONObject packet(String frontPackage, String frontLabel, Media media, String visibleText) {
        String pkg = frontPackage == null ? "" : frontPackage.trim(), label = clip(frontLabel, 120);
        // The same cap Screen mode uses for its context (ScreenPolicy.clipContext); keeps line breaks.
        String text = ScreenPolicy.clipContext(visibleText, TEXT_MAX);
        if (pkg.isEmpty() && label.isEmpty() && media == null && text.isEmpty()) return null;
        try {
            JSONObject o = new JSONObject().put("v", 1).put("app", new JSONObject().put("package", pkg).put("label", label));
            if (media != null) o.put("media", new JSONObject().put("title", media.title).put("artist", media.artist)
                    .put("package", media.pkg).put("position_ms", media.positionMs).put("duration_ms", media.durationMs)
                    .put("state", media.playing ? "playing" : "paused"));
            if (!text.isEmpty()) o.put("text", text);
            return o;
        } catch (JSONException e) { return null; }
    }

    /** The chip on the question: "Watching: <title> · 12:34" for what is playing, else "Looking at: <app>". */
    public static String chip(JSONObject packet) {
        if (packet == null) return "";
        JSONObject m = packet.optJSONObject("media");
        if (m != null && !m.optString("title").isEmpty()) {
            long pos = m.optLong("position_ms", -1);
            return "Watching: " + clip(m.optString("title"), 48) + (pos >= 0 ? " · " + clock(pos) : "");
        }
        JSONObject app = packet.optJSONObject("app");
        String name = app == null ? "" : app.optString("label", "");
        if (name.isEmpty() && app != null) name = app.optString("package", "");
        return name.isEmpty() ? "Looking at: this screen" : "Looking at: " + clip(name, 48);
    }

    /** The run body with the packet (and its uploaded screenshot's Wizard Files id) added; unchanged without one. */
    public static JSONObject withPacket(JSONObject runBody, JSONObject packet, String screenshotFileId) throws JSONException {
        if (packet == null) return runBody;
        JSONObject p = new JSONObject(packet.toString());
        if (screenshotFileId != null && !screenshotFileId.isEmpty()) p.put("screenshot_file_id", screenshotFileId);
        return runBody.put(FIELD, p);
    }

    /** 754000 → "12:34"; 3723000 → "1:02:03". */
    public static String clock(long ms) {
        long s = Math.max(0, ms / 1000), h = s / 3600, m = (s % 3600) / 60, r = s % 60;
        return h > 0 ? String.format(Locale.US, "%d:%02d:%02d", h, m, r) : String.format(Locale.US, "%d:%02d", m, r);
    }

    static String clip(String s, int max) {
        if (s == null) return "";
        String t = s.replaceAll("[\\u0000-\\u001f\\u007f\\u2028\\u2029]+", " ").replaceAll("\\s+", " ").trim();
        return t.length() <= max ? t : t.substring(0, Math.max(0, max - 1)).trim() + "…";
    }
}
