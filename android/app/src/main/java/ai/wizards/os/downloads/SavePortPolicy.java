package ai.wizards.os.downloads;

/**
 * The shell's Save port (wizard-ux issue 2519): Save in Wizard's viewer for a picture or file the page only holds as
 * bytes (a blob: or data: copy) writes them straight into Downloads, never Android's share sheet.
 *
 * It is {@code window.wizardSavePort}, added with {@code WebViewCompat.addWebMessageListener} for the private Wizard
 * origin only, and admitted by the same rules as the Downloads port ({@link DownloadsCallerPolicy#admit}: the current
 * WebView, the main frame, the selected Wizard's own origin, the shell on top). A JavascriptInterface would reach every
 * frame, so any hosted iframe could fill Downloads without a tap. Pure Java, unit-tested off-device.
 *
 * Request (one string): {@code save1\n<id>\n<name, URI-encoded>\n<mime, URI-encoded>\n<base64 bytes>}.
 * Reply: {@code {"v":1,"id":"<id>","result":"saved-downloads"|"failed"|"unsupported"}}.
 */
public final class SavePortPolicy {
    public static final String NAME = "wizardSavePort";
    static final String HEAD = "save1";
    static final int MAX_ID = 64, MAX_FIELD = 1024;
    /** The longest request: the base64 of {@link SaveToDownloads#MAX_BYTES} plus the head. */
    public static final int MAX_MESSAGE = SaveToDownloads.MAX_BYTES / 3 * 4 + 8 + 3 * MAX_FIELD;

    private SavePortPolicy() {}

    public static final class Request {
        public final String id, name, mime, b64;
        Request(String id, String name, String mime, String b64) { this.id = id; this.name = name; this.mime = mime; this.b64 = b64; }
    }

    /** The request, or null for anything malformed (no answer is sent then). */
    public static Request parse(String data) {
        if (data == null || data.length() > MAX_MESSAGE || !data.startsWith(HEAD + "\n")) return null;
        int a = HEAD.length() + 1, b = data.indexOf('\n', a);
        if (b < 0) return null;
        int c = data.indexOf('\n', b + 1);
        if (c < 0) return null;
        int d = data.indexOf('\n', c + 1);
        if (d < 0) return null;
        String id = data.substring(a, b);
        if (id.isEmpty() || id.length() > MAX_ID || !id.matches("[A-Za-z0-9_-]+")) return null;
        String name = decode(data.substring(b + 1, c)), mime = decode(data.substring(c + 1, d));
        if (name == null || mime == null || mime.length() > 200 || !mime.matches("[A-Za-z0-9.+_/-]*(;[ A-Za-z0-9=._+-]*)*")) return null;
        String b64 = data.substring(d + 1);
        if (b64.isEmpty()) return null;
        return new Request(id, name, mime, b64);
    }

    public static String reply(String id, String result) {
        String r = "saved-downloads".equals(result) || "unsupported".equals(result) ? result : "failed";
        return "{\"v\":1,\"id\":\"" + id + "\",\"result\":\"" + r + "\"}";
    }

    private static String decode(String s) {
        if (s.length() > MAX_FIELD) return null;
        try { return java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8"); }
        catch (Exception e) { return null; }
    }
}
