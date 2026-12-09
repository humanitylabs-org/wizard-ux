package ai.wizards.os.downloads;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Save on a photo or video from a Wizard page (wizard-ux issue 2651; Messenger's Save, its photo and video viewers):
 * the app fetches it itself ({@link GalleryFetch}) and writes it into the phone's photo library (Pictures/Wizard,
 * Movies/Wizard), dated now, so Gallery shows it at the top of Recent. DownloadManager used to fetch it a second time
 * out of the app's sight, and Wizard said "Downloading" before anything was saved; a failure there was silent.
 * {@code done} gets the text to show: saved, or couldn't save.
 */
public final class GallerySave {
    private static final ExecutorService IO = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "wizard-gallery-save");
        t.setDaemon(true);
        return t;
    });

    private GallerySave() {}

    public static void start(Context context, String url, String cookie, String userAgent, String name, String expected, Consumer<String> done) {
        final Context app = context.getApplicationContext();
        IO.execute(() -> done.accept(save(app, url, cookie, userAgent, name, expected)
                ? GallerySavePolicy.savedText(name) : GallerySavePolicy.failedText(name)));
    }

    static boolean save(Context c, String url, String cookie, String userAgent, String name, String expected) {
        ContentResolver cr = c.getContentResolver();
        Uri[] item = new Uri[1];
        try {
            GalleryFetch.fetch(url, cookie, userAgent, expected, mime -> {
                boolean video = mime.startsWith("video/");
                long now = System.currentTimeMillis();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); // MediaStore adds " (1)" itself when the name is taken
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, GallerySavePolicy.folder(mime));
                v.put(MediaStore.MediaColumns.DATE_TAKEN, now); // the top of Recent, not the date the photo was sent
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                item[0] = cr.insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                if (item[0] == null) throw new IOException("the photo library refused a new item");
                return cr.openOutputStream(item[0]);
            });
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(item[0], done, null, null);
            return true;
        } catch (IOException | RuntimeException e) {
            Log.w("WizardOS", "save to Gallery failed: " + e.getMessage());
            if (item[0] != null) try { cr.delete(item[0], null, null); } catch (RuntimeException ignored) { }
            return false;
        }
    }
}
