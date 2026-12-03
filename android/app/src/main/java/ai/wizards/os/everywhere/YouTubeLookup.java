package ai.wizards.os.everywhere;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The orb knows what you're watching (wizard-ux issue 2301): the phone looks up the YouTube video that is playing and
 * the captions of the two minutes before the playback position, through YouTube's public pages, with no account.
 *
 * Why on the phone: YouTube often asks a server's address to sign in before it shows captions ("confirm you're not a
 * bot"), while the phone, which is already watching that video on its own network, is asked far less. The Agent
 * Service still looks the video up itself when this comes back empty (server/screen-context.mjs).
 *
 * Plain Java (org.json, java.util.regex) behind a small {@link Http} so every step is JVM-tested with fixtures.
 */
public final class YouTubeLookup {
    private YouTubeLookup() { }

    public interface Http {
        String get(String url) throws IOException;
        String post(String url, String json) throws IOException;
    }

    /** The video's own app ids: a media session from one of these is a YouTube video. */
    public static boolean isYouTube(String pkg) {
        return "com.google.android.youtube".equals(pkg) || "com.google.android.apps.youtube.kids".equals(pkg)
                || "app.revanced.android.youtube".equals(pkg) || "app.rvx.android.youtube".equals(pkg)
                || "com.vanced.android.youtube".equals(pkg);
    }

    /** Captions kept before the position (a little more than the Agent Service's two minutes) and after it. */
    static final long BEFORE_MS = 150_000, AFTER_MS = 5_000;
    static final int MAX_LINES = 200;

    /** One search result. */
    static final class Hit {
        final String id, title, author; final long lengthMs;
        Hit(String id, String title, String author, long lengthMs) { this.id = id; this.title = title; this.author = author; this.lengthMs = lengthMs; }
    }

    /**
     * The video and the captions around {@code positionMs}: {video_id, title, author, length_ms, captions, lines:[[ms, text]]}.
     * Null when it can't tell which video it is or YouTube gives no captions (the server then tries on its own).
     */
    public static JSONObject lookup(Http http, String title, String artist, long durationMs, long positionMs) {
        try {
            if (title == null || title.trim().isEmpty()) return null;
            String q = (title + (artist == null || artist.isEmpty() ? "" : " " + artist)).trim();
            Hit hit = match(searchResults(http.get("https://www.youtube.com/results?hl=en&search_query=" + java.net.URLEncoder.encode(q, "UTF-8"))), title, artist, durationMs);
            if (hit == null) return null;
            JSONObject player = new JSONObject(http.post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                    new JSONObject().put("videoId", hit.id).put("context", new JSONObject().put("client",
                            new JSONObject().put("clientName", "ANDROID").put("clientVersion", "20.10.38").put("androidSdkVersion", 34).put("hl", "en"))).toString()));
            JSONObject track = pickTrack(player);
            if (track == null) return null;
            String url = track.optString("baseUrl", "");
            if (!url.startsWith("https://www.youtube.com/")) return null;
            List<long[]> times = new ArrayList<>();
            List<String> texts = new ArrayList<>();
            parseTimedText(http.get(url.replace("&fmt=srv3", "").replace("fmt=srv3&", "")), times, texts);
            JSONArray lines = window(times, texts, positionMs);
            if (lines.length() == 0) return null;
            JSONObject d = player.optJSONObject("videoDetails");
            return new JSONObject().put("video_id", hit.id)
                    .put("title", d != null && !d.optString("title").isEmpty() ? d.optString("title") : hit.title)
                    .put("author", d != null && !d.optString("author").isEmpty() ? d.optString("author") : hit.author)
                    .put("length_ms", hit.lengthMs)
                    .put("description", d == null ? "" : clip(d.optString("shortDescription", ""), 1500))
                    .put("captions", "asr".equals(track.optString("kind")) ? "asr" : "captions")
                    .put("lines", lines);
        } catch (Exception e) {
            return null;
        }
    }

    /** The videos on YouTube's search page: id, title, channel, length (from its ytInitialData). */
    static List<Hit> searchResults(String html) throws JSONException {
        List<Hit> out = new ArrayList<>();
        if (html == null) return out;
        int at = html.indexOf("var ytInitialData = ");
        if (at < 0) return out;
        int start = html.indexOf('{', at), end = html.indexOf(";</script>", start);
        if (start < 0 || end < 0) return out;
        collect(new JSONObject(html.substring(start, end)), out, 0);
        return out;
    }

    private static void collect(Object node, List<Hit> out, int depth) {
        if (depth > 40 || out.size() >= 10 || node == null) return;
        if (node instanceof JSONArray) {
            JSONArray a = (JSONArray) node;
            for (int i = 0; i < a.length(); i++) collect(a.opt(i), out, depth + 1);
            return;
        }
        if (!(node instanceof JSONObject)) return;
        JSONObject o = (JSONObject) node;
        JSONObject v = o.optJSONObject("videoRenderer");
        if (v != null && v.optString("videoId").matches("[\\w-]{11}")) {
            out.add(new Hit(v.optString("videoId"), runs(v.optJSONObject("title")), runs(v.has("ownerText") ? v.optJSONObject("ownerText") : v.optJSONObject("longBylineText")),
                    clockMs(runs(v.optJSONObject("lengthText")))));
            return;
        }
        for (java.util.Iterator<String> k = o.keys(); k.hasNext(); ) collect(o.opt(k.next()), out, depth + 1);
    }

    private static String runs(JSONObject t) {
        if (t == null) return "";
        JSONArray r = t.optJSONArray("runs");
        if (r == null) return t.optString("simpleText", "");
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < r.length(); i++) { JSONObject x = r.optJSONObject(i); if (x != null) b.append(x.optString("text")); }
        return b.toString();
    }

    private static String clip(String s, int max) { return s.length() <= max ? s : s.substring(0, max); }

    /** "15:05" → 905000; "1:02:03" → 3723000; anything else → -1. */
    static long clockMs(String s) {
        if (s == null || !s.trim().matches("\\d+(:\\d+){1,2}")) return -1;
        long t = 0;
        for (String p : s.trim().split(":")) t = t * 60 + Long.parseLong(p);
        return t * 1000;
    }

    /** The result whose title matches (and whose channel or length matches too, when the phone knows them). */
    static Hit match(List<Hit> hits, String title, String artist, long durationMs) {
        for (Hit h : hits) {
            if (!sameTitle(h.title, title)) continue;
            boolean length = durationMs > 0 && h.lengthMs > 0 && Math.abs(durationMs - h.lengthMs) <= 3000;
            if (artist == null || artist.isEmpty() || sameChannel(h.author, artist) || length) return h;
        }
        return null;
    }

    static String norm(String s) {
        if (s == null) return "";
        String t = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFKD).replaceAll("\\p{M}+", "");
        return t.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    static boolean sameTitle(String a, String b) {
        String x = norm(a), y = norm(b);
        if (x.isEmpty() || y.isEmpty()) return false;
        if (x.equals(y)) return true;
        String s = x.length() <= y.length() ? x : y, l = x.length() <= y.length() ? y : x;
        return s.length() >= 8 && l.contains(s) && (double) s.length() / l.length() >= 0.6;
    }

    static boolean sameChannel(String a, String b) {
        String x = norm(a), y = norm(b);
        return !x.isEmpty() && !y.isEmpty() && (x.equals(y) || x.contains(y) || y.contains(x));
    }

    /** A person's captions in English first, then automatic English ones, then any. */
    static JSONObject pickTrack(JSONObject player) {
        JSONObject c = player == null ? null : player.optJSONObject("captions");
        JSONObject r = c == null ? null : c.optJSONObject("playerCaptionsTracklistRenderer");
        JSONArray t = r == null ? null : r.optJSONArray("captionTracks");
        if (t == null || t.length() == 0) return null;
        JSONObject human = null, auto = null, any = null, humanAny = null;
        for (int i = 0; i < t.length(); i++) {
            JSONObject x = t.optJSONObject(i);
            if (x == null || x.optString("baseUrl").isEmpty()) continue;
            boolean en = x.optString("languageCode").split("-")[0].equals("en"), asr = "asr".equals(x.optString("kind"));
            if (any == null) any = x;
            if (!asr && humanAny == null) humanAny = x;
            if (en && !asr && human == null) human = x;
            if (en && asr && auto == null) auto = x;
        }
        return human != null ? human : auto != null ? auto : humanAny != null ? humanAny : any;
    }

    private static final Pattern TEXT = Pattern.compile("<text\\b([^>]*)>([\\s\\S]*?)</text>");
    private static final Pattern P = Pattern.compile("<p\\b([^>]*)>([\\s\\S]*?)</p>");

    /** YouTube timed text, classic {@code <text start dur>} or srv3 {@code <p t d>}: start/end ms and words. */
    static void parseTimedText(String xml, List<long[]> times, List<String> texts) {
        if (xml == null) return;
        Matcher m = TEXT.matcher(xml);
        while (m.find()) {
            double start = attr(m.group(1), "start"), dur = attr(m.group(1), "dur");
            String text = unescape(m.group(2).replaceAll("<[^>]+>", ""));
            if (start >= 0 && !text.isEmpty()) { times.add(new long[]{Math.round(start * 1000), Math.round((start + Math.max(0, dur)) * 1000)}); texts.add(text); }
        }
        if (!texts.isEmpty()) return;
        m = P.matcher(xml);
        while (m.find()) {
            double t = attr(m.group(1), "t"), d = attr(m.group(1), "d");
            String text = unescape(m.group(2).replaceAll("<[^>]+>", ""));
            if (t >= 0 && !text.isEmpty()) { times.add(new long[]{(long) t, (long) (t + Math.max(0, d))}); texts.add(text); }
        }
    }

    private static double attr(String attrs, String name) {
        Matcher m = Pattern.compile("\\b" + name + "=\"([\\d.]+)\"").matcher(attrs);
        if (!m.find()) return -1;
        try { return Double.parseDouble(m.group(1)); } catch (NumberFormatException e) { return -1; }
    }

    static String unescape(String s) {
        String out = s;
        for (int round = 0; round < 3; round++) {
            String next = out.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&nbsp;", " ");
            Matcher m = Pattern.compile("&#(x?)([0-9a-fA-F]+);").matcher(next);
            StringBuffer b = new StringBuffer();
            while (m.find()) {
                int cp;
                try { cp = Integer.parseInt(m.group(2), m.group(1).isEmpty() ? 10 : 16); } catch (NumberFormatException e) { cp = 0; }
                m.appendReplacement(b, cp > 0 && cp < 0x110000 ? Matcher.quoteReplacement(new String(Character.toChars(cp))) : "");
            }
            m.appendTail(b);
            next = b.toString();
            if (next.equals(out)) break;
            out = next;
        }
        return out.replaceAll("\\s+", " ").trim();
    }

    /** The lines heard from {@link #BEFORE_MS} before the position to just after it, as [[ms, text], …]. */
    static JSONArray window(List<long[]> times, List<String> texts, long positionMs) {
        JSONArray out = new JSONArray();
        long from = Math.max(0, positionMs - BEFORE_MS), to = positionMs + AFTER_MS;
        String last = "";
        for (int i = 0; i < times.size() && out.length() < MAX_LINES; i++) {
            long[] t = times.get(i);
            if (t[0] > to || Math.max(t[0], t[1]) < from) continue;
            String text = texts.get(i);
            if (text.equals(last)) continue;
            last = text;
            out.put(new JSONArray().put(t[0]).put(text.length() > 300 ? text.substring(0, 300) : text));
        }
        return out;
    }
}
