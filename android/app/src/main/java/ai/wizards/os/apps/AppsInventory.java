package ai.wizards.os.apps;

import android.content.Context;
import android.os.Build;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ai.wizards.os.device.AppState;
import ai.wizards.os.device.Http;

/** Tells the Android Apps server what is installed. Every build does this; only the sideload build also installs APKs. */
final class AppsInventory {
    private static final ExecutorService io = Executors.newSingleThreadExecutor();

    private AppsInventory() {}

    static void postSoon(Context c) {
        Context app = c.getApplicationContext();
        io.execute(() -> post(app));
    }

    static boolean post(Context app) {
        try {
            JSONObject body = new JSONObject().put("apps", AppsCatalog.list(app)).put("self", app.getPackageName())
                    .put("device", Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE);
            String o = AppState.origin(app);
            Http.json("POST", o + "/android-apps/api/inventory", o, body.toString().getBytes(StandardCharsets.UTF_8), "application/json");
            return true;
        } catch (IOException | JSONException | RuntimeException e) {
            Log.i(AppsInstaller.TAG, "inventory: " + e.getMessage());
            return false;
        }
    }
}
