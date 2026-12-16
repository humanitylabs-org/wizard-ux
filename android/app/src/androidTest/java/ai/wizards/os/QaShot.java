package ai.wizards.os;

import android.content.Context;
import android.util.Base64;
import android.util.Log;
import androidx.test.uiautomator.UiDevice;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

/** A screenshot to logcat (base64 PNG in 3000-character chunks under {@code tag}), for CI runs with no file access. */
final class QaShot {
    private QaShot() { }

    static void log(UiDevice device, Context c, String tag, String name) throws IOException {
        File f = new File(c.getCacheDir(), tag + "-" + name + ".png");
        if (!device.takeScreenshot(f, 0.4f, 90)) return;
        String all = Base64.encodeToString(Files.readAllBytes(f.toPath()), Base64.NO_WRAP);
        int count = (all.length() + 2999) / 3000;
        for (int i = 0; i < count; i++) Log.i(tag, name + " " + i + "/" + count + " " + all.substring(i * 3000, Math.min(all.length(), (i + 1) * 3000)));
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
