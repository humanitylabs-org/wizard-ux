package ai.wizards.os.downloads;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import java.io.OutputStream;

/**
 * Save in Wizard's viewer for a picture or file the page only holds as bytes (a blob: or data: copy, e.g. Messenger's
 * photo view copy, wizard-ux issue 2519): the bytes go straight into this phone's Downloads, never Android's share
 * sheet. Real addresses keep going to DownloadManager (MainActivity.downloadOutside).
 */
public final class SaveToDownloads {
    /** Bytes a page may hand over in one Save (base64 text crosses the bridge, so keep it well inside the heap). */
    public static final int MAX_BYTES = 64 * 1024 * 1024;

    private SaveToDownloads() {}

    /** The answer the page reads: "saved-downloads", "failed", or "unsupported" (Android 9 has no MediaStore.Downloads). */
    public static String save(Context context, String b64, String name, String mime) {
        if (Build.VERSION.SDK_INT < 29) return "unsupported";
        if (b64 == null || b64.isEmpty() || (long) b64.length() * 3 / 4 > MAX_BYTES) return "failed";
        byte[] bytes;
        try { bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT); }
        catch (IllegalArgumentException e) { return "failed"; }
        String file = DownloadsPolicy.saveName(ai.wizards.os.SelectionPolicy.fileName(name));
        String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        ContentResolver cr = context.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, file); // MediaStore adds " (1)" itself when the name is taken
        v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return "failed";
            try (OutputStream o = cr.openOutputStream(uri)) {
                if (o == null) throw new java.io.IOException("no output stream");
                o.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            return "saved-downloads";
        } catch (Exception e) {
            android.util.Log.w("WizardOS", "save to Downloads failed", e);
            if (uri != null) try { cr.delete(uri, null, null); } catch (Exception ignored) { }
            return "failed";
        }
    }
}
