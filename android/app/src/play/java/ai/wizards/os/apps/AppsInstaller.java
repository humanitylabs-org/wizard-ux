package ai.wizards.os.apps;

import android.content.Context;

import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * The Google Play build installs no APKs: Android Apps hands every install to Google Play ({@link AppsBridge}), and
 * Google Play updates what it installed. Same surface as the sideload build's installer, so the shared code is unchanged.
 */
public final class AppsInstaller {
    public static final String TAG = "WizardApps";
    /** This build never installs APKs itself (Play policy: REQUEST_INSTALL_PACKAGES is not in its manifest). */
    public static final boolean INSTALLS_APKS = false;
    /** Push hook (the bridge); this build has no install status to push. */
    static volatile Listener listener;

    public interface Listener { void onStatus(String owner, JSONObject s); }

    private AppsInstaller() {}

    public static final class Request {
        public final String sha256, pkg, signer;
        public final long versionCode;
        public final boolean background;
        public Request(String sha256, String pkg, String signer, long versionCode, boolean background) {
            this.sha256 = sha256; this.pkg = pkg; this.signer = signer == null ? "" : signer; this.versionCode = versionCode; this.background = background;
        }
    }

    /** Apps a sideload build of WizardOS installed before this phone moved to Google Play: still listed as WizardOS's. */
    static Set<String> known(Context c) {
        return new HashSet<>(c.getSharedPreferences("android_apps", Context.MODE_PRIVATE).getStringSet("known", new HashSet<>()));
    }

    public static JSONObject status(Context c) { return new JSONObject(); }

    public static String start(Context c, Request r) { return "Install it from Google Play"; }

    public static void postInventorySoon(Context c) { AppsInventory.postSoon(c); }
}
