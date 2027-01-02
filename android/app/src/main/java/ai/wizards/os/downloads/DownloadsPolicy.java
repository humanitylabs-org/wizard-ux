package ai.wizards.os.downloads;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Pure rules for the in-app Downloads list (no Android classes, so they are unit-testable off-device).
 * The list is a small recent history of files WizardOS handed to Android's DownloadManager; the web shell
 * (web/core/downloads.js) shows it as a banner when one finishes and as the Downloads sheet.
 */
public final class DownloadsPolicy {
    public static final int MAX_ITEMS = 30;
    public static final int MAX_NAME = 120;
    // DownloadManager.STATUS_* (compile-time constants, repeated here so this class stays pure Java).
    static final int DM_PENDING = 1, DM_RUNNING = 2, DM_PAUSED = 4, DM_SUCCESSFUL = 8, DM_FAILED = 16;
    // DownloadManager.Request.VISIBILITY_*
    static final int DM_VISIBLE = 0, DM_VISIBLE_NOTIFY_COMPLETED = 1;

    private DownloadsPolicy() {}

    /** One row of the list. {@code status}: pending | running | paused | done | failed | gone. */
    public static final class Item {
        public long id;
        public String name = "";
        public String mime = "";
        public long total = -1;   // bytes, -1 until the server says
        public long got = 0;      // bytes so far
        public String status = "pending";
        public long started;      // ms epoch
        public long finished;     // ms epoch, 0 while in flight
        public boolean quiet;     // Android's tray says nothing when it ends (Wizard's banner does): kept, never sent to the page

        public boolean inFlight() { return "pending".equals(status) || "running".equals(status) || "paused".equals(status); }

        public JSONObject toJson() {
            try {
                return new JSONObject().put("id", String.valueOf(id)).put("name", name).put("mime", mime)
                        .put("size", total >= 0 ? total : !inFlight() && got > 0 ? got : -1) // unknown while it runs: never "100%"
                        .put("got", got)
                        .put("status", status).put("started", started).put("finished", finished);
            } catch (JSONException e) { throw new IllegalStateException(e); }
        }

        static Item from(JSONObject o) {
            long id = o.optLong("id", -1);
            if (id < 0) return null;
            Item it = new Item();
            it.id = id;
            it.name = displayName(o.optString("name", ""));
            it.mime = o.optString("mime", "");
            it.total = o.optLong("total", -1);
            it.got = o.optLong("got", 0);
            it.status = knownStatus(o.optString("status", "pending"));
            it.started = o.optLong("started", 0);
            it.finished = o.optLong("finished", 0);
            it.quiet = o.optBoolean("quiet", false);
            return it;
        }
    }

    /** A file name safe to show and to keep: no path, no control characters, capped (extension kept when cut). */
    public static String displayName(String raw) {
        String n = raw == null ? "" : raw;
        int slash = Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\'));
        if (slash >= 0) n = n.substring(slash + 1);
        n = n.replaceAll("[\\p{Cntrl}\\u2028\\u2029]", " ").trim();
        if (n.isEmpty() || n.equals(".") || n.equals("..")) return "download";
        if (n.length() > MAX_NAME) {
            int dot = n.lastIndexOf('.');
            String ext = dot > 0 && n.length() - dot <= 8 ? n.substring(dot) : "";
            n = n.substring(0, MAX_NAME - ext.length()) + ext;
        }
        return n;
    }

    /**
     * The file name a server gave in Content-Disposition (attachment or inline), or null when it gave none.
     * RFC 6266: filename* (RFC 5987, e.g. UTF-8''R%C3%A9sum%C3%A9.pdf) wins over filename. Android's own
     * URLUtil.guessFileName only reads a lone `attachment; filename="x"`, so Messenger's header (which adds filename*
     * for long or non-ASCII names) fell back to the URL's random media id (wizard-ux issue 1342).
     */
    public static String dispositionName(String disposition) {
        if (disposition == null) return null;
        String star = null, plain = null;
        for (String part : splitParams(disposition)) {
            int eq = part.indexOf('=');
            if (eq <= 0) continue;
            String key = part.substring(0, eq).trim().toLowerCase(Locale.ROOT);
            String val = part.substring(eq + 1).trim();
            if (key.equals("filename*") && star == null) star = extValue(val);
            else if (key.equals("filename") && plain == null) plain = unquote(val);
        }
        String n = star != null && !star.trim().isEmpty() ? star : plain;
        return n == null || n.trim().isEmpty() ? null : n;
    }

    /**
     * What a download is called (wizard-ux issue 3473): the server's own name, else the address's own file name, else
     * Android's guess. The guess swaps the address's ending for one it knows for the type, so "App.apk" sent as
     * octet-stream became "App.bin" and could not be opened. The address keeps its ending unless the type truly says
     * something else (an "export.php" that sends a PDF). {@code segment}: the address's last path part, decoded.
     */
    public static String fileName(String disposition, String segment, String mime, String guess) {
        String given = dispositionName(disposition);
        if (given != null) return given;
        String ext = ending(segment);
        if (ext.isEmpty()) return guess;
        String m = bareType(mime);
        if (genericType(m)) return segment;
        String own = typeOf(ext);
        boolean loose = m.equals("text/plain") || m.equals("application/zip") || m.equals("application/x-zip-compressed") || m.equals("application/java-archive");
        return own != null && (own.equals(m) || loose) ? segment : guess;
    }

    /**
     * A tapped link to a file that the server answered with an error inside a page's frame: nothing reaches the download
     * manager, so the app says so itself. The file's name, or null when this is no failed download (a page, a picture).
     */
    public static String failedLink(boolean mainFrame, boolean tapped, String accept, int status, String segment) {
        if (mainFrame || !tapped || status < 400 || accept == null || !accept.contains("text/html")) return null; // text/html: the frame itself, not something in it
        String ext = ending(segment), type = typeOf(ext);
        boolean file = type != null ? type.startsWith("application/") && !ext.equals("json")
                : java.util.Arrays.asList("bin", "dmg", "exe", "msi", "iso", "epub", "gz", "tar", "tgz", "7z", "rar").contains(ext);
        return file ? saveName(segment) : null;
    }

    public static String failedText(String name) { return "Couldn't download " + name; }

    /** The ending of a file name, lower case without the dot; "" when it has none that looks like one. */
    private static String ending(String name) {
        int dot = name == null ? -1 : name.lastIndexOf('.');
        String ext = dot < 1 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        return ext.matches("[a-z0-9]{1,8}") ? ext : "";
    }

    /** A name safe to save under Downloads: displayName, plus no characters Android's file systems refuse. */
    public static String saveName(String raw) {
        String n = displayName(raw).replaceAll("[\\\\/:*?\"<>|]", "_");
        while (n.startsWith(".")) n = "_" + n.substring(1); // never a hidden file
        return n;
    }

    /**
     * A free name for Downloads: DownloadManager never overwrites and fails with ERROR_FILE_ALREADY_EXISTS, so a second
     * "report.pdf" becomes "report (1).pdf". {@code taken} says whether a name is already used.
     */
    public static String uniqueName(String name, java.util.function.Predicate<String> taken) {
        if (taken == null || !taken.test(name)) return name;
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; i < 1000; i++) {
            String n = stem + " (" + i + ")" + ext;
            if (!taken.test(n)) return n;
        }
        return stem + " (" + System.currentTimeMillis() + ")" + ext;
    }

    /**
     * What Android's tray shows of a download: always its progress (wizard-ux issue 3473). Its "complete" pop-up only when no
     * shell is listening ({@code shellShows} false): Wizard's own banner says it otherwise (issue 1342).
     */
    public static int trayVisibility(boolean shellShows) { return shellShows ? DM_VISIBLE : DM_VISIBLE_NOTIFY_COMPLETED; }

    /** Android refused to start the download: it goes to the browser instead, and the owner is told. */
    public static String refusedText(String name) { return "Couldn't download " + name + " in Wizard · opening your browser"; }

    /**
     * A quiet download (Android's tray shows only its progress) that ends while no Wizard page is listening (the app is in the
     * background) gets Wizard's own quiet tray note, so its finish is never silent. One the page heard needs none.
     */
    public static boolean awayNotice(Item it, boolean pageListening) {
        return it != null && it.quiet && !pageListening && !it.inFlight() && !"gone".equals(it.status); // gone: the owner cancelled it
    }

    private static List<String> splitParams(String h) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < h.length(); i++) {
            char c = h.charAt(i);
            if (c == '"') quoted = !quoted;
            else if (c == '\\' && quoted && i + 1 < h.length()) { cur.append(c).append(h.charAt(++i)); continue; }
            if (c == ';' && !quoted) { out.add(cur.toString()); cur.setLength(0); }
            else cur.append(c);
        }
        out.add(cur.toString());
        return out;
    }

    private static String unquote(String v) {
        if (v.length() >= 2 && v.startsWith("\"") && v.endsWith("\"")) v = v.substring(1, v.length() - 1).replaceAll("\\\\(.)", "$1");
        return v;
    }

    /** RFC 5987 ext-value: charset'lang'pct-encoded. Only UTF-8 and ISO-8859-1 are read; anything else is ignored. */
    private static String extValue(String v) {
        v = unquote(v);
        int a = v.indexOf('\''), b = a < 0 ? -1 : v.indexOf('\'', a + 1);
        if (b < 0) return null;
        String cs = v.substring(0, a).trim().toUpperCase(Locale.ROOT);
        java.nio.charset.Charset charset;
        if (cs.equals("UTF-8")) charset = java.nio.charset.StandardCharsets.UTF_8;
        else if (cs.equals("ISO-8859-1")) charset = java.nio.charset.StandardCharsets.ISO_8859_1;
        else return null;
        String enc = v.substring(b + 1);
        java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
        for (int i = 0; i < enc.length(); i++) {
            char c = enc.charAt(i);
            if (c == '%') {
                if (i + 2 >= enc.length()) return null;
                int hi = Character.digit(enc.charAt(i + 1), 16), lo = Character.digit(enc.charAt(i + 2), 16);
                if (hi < 0 || lo < 0) return null;
                bytes.write(hi * 16 + lo); i += 2;
            } else if (c > 0x7f) return null;
            else bytes.write(c);
        }
        return new String(bytes.toByteArray(), charset);
    }

    static String knownStatus(String s) {
        switch (s == null ? "" : s) {
            case "pending": case "running": case "paused": case "done": case "failed": case "gone": return s;
            default: return "pending";
        }
    }

    /** DownloadManager.COLUMN_STATUS → our status word. */
    public static String status(int dm) {
        switch (dm) {
            case DM_SUCCESSFUL: return "done";
            case DM_FAILED: return "failed";
            case DM_PAUSED: return "paused";
            case DM_RUNNING: return "running";
            case DM_PENDING: default: return "pending";
        }
    }

    /** Ids are the DownloadManager's own long ids, passed through the bridge as digits only. */
    public static long parseId(String s) {
        if (s == null || !s.matches("[0-9]{1,18}")) return -1;
        return Long.parseLong(s);
    }

    /**
     * The type handed to the app that opens the file. A specific type from the server or DownloadManager wins; a
     * generic one (octet-stream, wildcard, empty) falls back to what the file name says, then to octet-stream.
     */
    public static String openMime(String stored, String name) {
        String m = bareType(stored);
        if (!genericType(m) && m.matches("[a-z0-9.+-]+/[a-z0-9.+-]+")) return m;
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        int dot = n.lastIndexOf('.');
        String type = typeOf(dot < 0 ? "" : n.substring(dot + 1));
        return type == null ? "application/octet-stream" : type;
    }

    private static String bareType(String mime) {
        String m = mime == null ? "" : mime.trim().toLowerCase(Locale.ROOT);
        int semi = m.indexOf(';');
        return semi >= 0 ? m.substring(0, semi).trim() : m;
    }

    private static boolean genericType(String m) {
        return m.isEmpty() || m.equals("application/octet-stream") || m.equals("binary/octet-stream") || m.contains("*");
    }

    /** The type a file ending stands for, or null for one this list does not know. */
    private static String typeOf(String ext) {
        switch (ext) {
            case "pdf": return "application/pdf";
            case "jpg": case "jpeg": return "image/jpeg";
            case "png": return "image/png";
            case "gif": return "image/gif";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            case "mp4": return "video/mp4";
            case "mov": return "video/quicktime";
            case "webm": return "video/webm";
            case "mp3": return "audio/mpeg";
            case "m4a": return "audio/mp4";
            case "wav": return "audio/wav";
            case "txt": case "log": return "text/plain";
            case "md": return "text/markdown";
            case "csv": return "text/csv";
            case "json": return "application/json";
            case "zip": return "application/zip";
            case "apk": return "application/vnd.android.package-archive";
            case "doc": return "application/msword";
            case "docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "xls": return "application/vnd.ms-excel";
            case "xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "ppt": return "application/vnd.ms-powerpoint";
            case "pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            default: return null;
        }
    }

    /** Newest first; keeps at most MAX_ITEMS but never drops a download that is still running. */
    public static List<Item> trim(List<Item> items) {
        List<Item> sorted = new ArrayList<>(items);
        sorted.sort((a, b) -> Long.compare(b.started, a.started));
        List<Item> out = new ArrayList<>();
        int kept = 0;
        for (Item it : sorted) {
            if (it.inFlight() || kept < MAX_ITEMS) { out.add(it); if (!it.inFlight()) kept++; }
        }
        return out;
    }

    public static String serialize(List<Item> items) {
        JSONArray a = new JSONArray();
        for (Item it : items) {
            try {
                JSONObject o = it.toJson().put("total", it.total);
                if (it.quiet) o.put("quiet", true);
                a.put(o);
            } catch (JSONException e) { throw new IllegalStateException(e); }
        }
        return a.toString();
    }

    public static List<Item> parse(String json) {
        List<Item> out = new ArrayList<>();
        if (json == null || json.isEmpty()) return out;
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                Item it = o == null ? null : Item.from(o);
                if (it != null) out.add(it);
            }
        } catch (JSONException e) { return new ArrayList<>(); }
        return out;
    }

    /** What the page gets: {"v":1,"items":[…]} newest first. */
    public static String listJson(List<Item> items) {
        JSONArray a = new JSONArray();
        for (Item it : trim(items)) a.put(it.toJson());
        try { return new JSONObject().put("v", 1).put("items", a).toString(); }
        catch (JSONException e) { throw new IllegalStateException(e); }
    }

    /** One event for window.__wosDownloads: type is start | done | failed | sync. */
    public static String eventJson(String type, Item item) {
        try {
            JSONObject o = new JSONObject().put("v", 1).put("type", type);
            if (item != null) o.put("item", item.toJson());
            return o.toString();
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
}
