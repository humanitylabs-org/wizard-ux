package ai.wizards.os.everywhere;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** The orb knows what you're watching (wizard-ux issue 2301): the phone finds the video and its captions, no account. */
public class YouTubeLookupTest {
    static final String TITLE = "Steve Jobs' 2005 Stanford Commencement Address";

    static String search(String... rows) throws Exception {
        JSONArray contents = new JSONArray();
        for (int i = 0; i < rows.length; i += 4)
            contents.put(new JSONObject().put("videoRenderer", new JSONObject().put("videoId", rows[i])
                    .put("title", new JSONObject().put("runs", new JSONArray().put(new JSONObject().put("text", rows[i + 1]))))
                    .put("ownerText", new JSONObject().put("runs", new JSONArray().put(new JSONObject().put("text", rows[i + 2]))))
                    .put("lengthText", new JSONObject().put("simpleText", rows[i + 3]))));
        JSONObject data = new JSONObject().put("contents", new JSONObject().put("sectionListRenderer", new JSONObject().put("contents",
                new JSONArray().put(new JSONObject().put("itemSectionRenderer", new JSONObject().put("contents", contents))))));
        return "<html><script>var ytInitialData = " + data + ";</script></html>";
    }

    static String captions() {
        StringBuilder b = new StringBuilder("<?xml version=\"1.0\"?><transcript>");
        for (int i = 0; i < 46; i++) b.append("<text start=\"").append(i * 20).append("\" dur=\"19.5\">line ").append(i).append(" it&amp;#39;s</text>");
        return b.append("</transcript>").toString();
    }

    static final class Fake implements YouTubeLookup.Http {
        final List<String> calls = new ArrayList<>();
        String searchHtml, player;
        Fake(String searchHtml, String player) { this.searchHtml = searchHtml; this.player = player; }
        @Override public String get(String url) throws IOException {
            calls.add("GET " + url.replaceAll("\\?.*", ""));
            if (url.startsWith("https://www.youtube.com/results")) return searchHtml;
            if (url.startsWith("https://www.youtube.com/api/timedtext")) { assertFalse(url.contains("fmt=srv3")); return captions(); }
            throw new IOException("404");
        }
        @Override public String post(String url, String json) throws IOException {
            calls.add("POST " + url.replaceAll("\\?.*", ""));
            if (player == null) throw new IOException("blocked");
            return player;
        }
    }

    static String player(String kind) throws Exception {
        JSONObject track = new JSONObject().put("baseUrl", "https://www.youtube.com/api/timedtext?v=UF8uR6Z6KLc&lang=en&fmt=srv3").put("languageCode", "en");
        if (kind != null) track.put("kind", kind);
        return new JSONObject().put("playabilityStatus", new JSONObject().put("status", "OK"))
                .put("videoDetails", new JSONObject().put("title", TITLE).put("author", "Stanford").put("shortDescription", "Steve Jobs urged graduates to pursue their dreams."))
                .put("captions", new JSONObject().put("playerCaptionsTracklistRenderer", new JSONObject().put("captionTracks", new JSONArray().put(track)))).toString();
    }

    @Test public void findsTheVideoAndTheCaptionsAroundThePosition() throws Exception {
        Fake f = new Fake(search("aaaaaaaaaaa", "Something else", "Other", "3:00", "UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), player(null));
        JSONObject r = YouTubeLookup.lookup(f, TITLE, "Stanford", 905_000, 400_000);
        assertEquals("UF8uR6Z6KLc", r.getString("video_id"));
        assertEquals(TITLE, r.getString("title"));
        assertEquals("Stanford", r.getString("author"));
        assertEquals(905_000, r.getLong("length_ms"));
        assertEquals("captions", r.getString("captions"));
        assertEquals("Steve Jobs urged graduates to pursue their dreams.", r.getString("description"));
        JSONArray lines = r.getJSONArray("lines");
        // 150 s before 6:40 (from 4:10, the cue at 4:00 still runs) to 6:45.
        assertEquals(240_000, lines.getJSONArray(0).getLong(0));
        assertEquals(400_000, lines.getJSONArray(lines.length() - 1).getLong(0));
        assertEquals("line 20 it's", lines.getJSONArray(lines.length() - 1).getString(1));
        assertEquals(3, f.calls.size());
    }

    @Test public void automaticCaptionsAreNamed() throws Exception {
        JSONObject r = YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), player("asr")), TITLE, "Stanford", 0, 60_000);
        assertEquals("asr", r.getString("captions"));
    }

    @Test public void unknownVideoBlockedPlayerOrNoCaptionsGiveNothing() throws Exception {
        assertNull("no matching title", YouTubeLookup.lookup(new Fake(search("bbbbbbbbbbb", "Cat compilation", "Cats", "9:00"), player(null)), TITLE, "Stanford", 0, 400_000));
        assertNull("same title, other channel and length", YouTubeLookup.lookup(new Fake(search("bbbbbbbbbbb", TITLE, "Reuploads", "9:00"), player(null)), TITLE, "Stanford", 905_000, 400_000));
        assertNull("player refused", YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), null), TITLE, "Stanford", 0, 400_000));
        assertNull("no captions", YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), "{\"playabilityStatus\":{\"status\":\"LOGIN_REQUIRED\"}}"), TITLE, "Stanford", 0, 400_000));
        assertNull("a search page without data", YouTubeLookup.lookup(new Fake("<html></html>", player(null)), TITLE, "Stanford", 0, 400_000));
        assertNull(YouTubeLookup.lookup(new Fake("", ""), "", "", 0, 0));
        assertNull("unknown playback position: no opening captions in its place", YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), player(null)), TITLE, "Stanford", 905_000, -1));
        assertNull("no artist, known length that differs", YouTubeLookup.lookup(new Fake(search("bbbbbbbbbbb", TITLE, "Reuploads", "9:00"), player(null)), TITLE, "", 905_000, 400_000));
        assertTrue("no artist, length matches", YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), player(null)), TITLE, "", 905_000, 400_000) != null);
        assertTrue("neither known: title alone", YouTubeLookup.lookup(new Fake(search("UF8uR6Z6KLc", TITLE, "Stanford", "15:05"), player(null)), TITLE, "", 0, 400_000) != null);
    }

    @Test public void titlesMatchLooselyButNotLoosely() {
        assertTrue(YouTubeLookup.sameTitle("Steve Jobs' 2005 Stanford Commencement Address", "steve jobs 2005 stanford commencement address"));
        assertTrue(YouTubeLookup.sameTitle("Steve Jobs' 2005 Stanford Commencement Address (HD)", "Steve Jobs' 2005 Stanford Commencement Address"));
        assertFalse(YouTubeLookup.sameTitle("Intro", "Intro to quantum computing for complete beginners"));
        assertTrue(YouTubeLookup.sameChannel("Stanford", "Stanford University"));
        assertEquals(3_723_000, YouTubeLookup.clockMs("1:02:03"));
        assertEquals(-1, YouTubeLookup.clockMs("LIVE"));
    }

    @Test public void timedTextInBothShapes() {
        List<long[]> t = new ArrayList<>(); List<String> x = new ArrayList<>();
        YouTubeLookup.parseTimedText("<timedtext><body><p t=\"61000\" d=\"2000\"><s>hello</s><s> there</s></p></body></timedtext>", t, x);
        assertEquals(61_000, t.get(0)[0]);
        assertEquals("hello there", x.get(0));
        assertEquals("it's \"fine\" & ok", YouTubeLookup.unescape("it&amp;#39;s &quot;fine&quot; &amp;amp; ok"));
    }

    @Test public void onlyYouTubesOwnAppsCount() {
        assertTrue(YouTubeLookup.isYouTube("com.google.android.youtube"));
        assertFalse(YouTubeLookup.isYouTube("com.google.android.apps.youtube.music"));
        assertFalse(YouTubeLookup.isYouTube(null));
    }
}
