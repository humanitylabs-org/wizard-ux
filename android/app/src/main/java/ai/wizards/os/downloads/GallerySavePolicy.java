package ai.wizards.os.downloads;

import java.util.Locale;

/**
 * Rules for Save on a photo or video from a Wizard page (wizard-ux issue 2651): it goes straight into the phone's photo
 * library (Gallery), not through Android's DownloadManager, so the app itself knows it was saved before it says so.
 * Pure Java, unit-tested off-device; the I/O is {@link GallerySave}.
 */
public final class GallerySavePolicy {
    /** Android 10: MediaStore RELATIVE_PATH and IS_PENDING. Older phones keep the DownloadManager route. */
    public static final int MIN_SDK = 29;
    public static final String PICTURES = "Pictures/Wizard", MOVIES = "Movies/Wizard";

    private GallerySavePolicy() {}

    /** The bare type: lower case, no parameters; "" for nothing usable. */
    static String bare(String mime) {
        String m = mime == null ? "" : mime.trim().toLowerCase(Locale.ROOT);
        int semi = m.indexOf(';');
        if (semi >= 0) m = m.substring(0, semi).trim();
        return m.matches("[a-z0-9.+-]+/[a-z0-9.+-]+") ? m : "";
    }

    static boolean media(String bare) { return bare.startsWith("image/") || bare.startsWith("video/"); }

    /**
     * The photo or video type a save hands over, from the type the page gave (the box's answer) or, when that is
     * generic, from the file name; null when it is not a photo or video (that file keeps going to Downloads).
     */
    public static String mediaType(String mime, String name) {
        String m = DownloadsPolicy.openMime(bare(mime), name);
        return media(m) ? m : null;
    }

    /** Whether this save goes to the Gallery: a photo or video, http(s), on Android 10 or newer. */
    public static boolean toGallery(int sdk, String scheme, String mime, String name) {
        return sdk >= MIN_SDK && ("https".equals(scheme) || "http".equals(scheme)) && mediaType(mime, name) != null;
    }

    /**
     * The type the file is stored as once the box answered: the answer's own photo/video type, else (a generic
     * answer) the expected one; null when the answer is something else (an error page, JSON): that save failed.
     */
    public static String answerType(int status, String contentType, String expected) {
        if (status != 200) return null;
        String m = bare(contentType);
        if (media(m)) return m;
        boolean generic = m.isEmpty() || m.equals("application/octet-stream") || m.equals("binary/octet-stream");
        return generic && expected != null && media(expected) ? expected : null;
    }

    /** Where it goes inside the photo library. */
    public static String folder(String mime) { return mime != null && mime.startsWith("video/") ? MOVIES : PICTURES; }

    public static String savingText(String name) { return "Saving " + name + " to Gallery…"; }
    public static String savedText(String name) { return "Saved " + name + " to Gallery"; }
    public static String failedText(String name) { return "Couldn't save " + name; }
}
