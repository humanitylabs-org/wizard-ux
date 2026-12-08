package ai.wizards.os;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Add a Wizard › Scan QR code (wizard-ux#2599): the shell asks the app to scan (WizardOSNative.scanWizardQr), the app
 * opens the same scanner Connect uses (ScanActivity) and hands the page only what Connect would accept: a Wizard address
 * checked with ServerOrigin.parse, "not-wizard" or "cancelled". The raw QR text never reaches the page.
 */
public final class WizardScan {
    private WizardScan() {}

    /** The page's event name; the shell (core/workspaces.js) listens for it while its Add a Wizard sheet is open. */
    public static final String EVENT = "wos-wizard-scan";

    /** JSON for the page: {"ok":true,"origin":"https://…"} or {"ok":false,"why":"not-wizard"|"cancelled"}. */
    public static String result(String contents) {
        try {
            if (contents == null) return new JSONObject().put("ok", false).put("why", "cancelled").toString();
            String origin = ServerOrigin.parse(contents);
            if (origin == null) return new JSONObject().put("ok", false).put("why", "not-wizard").toString();
            return new JSONObject().put("ok", true).put("origin", origin).toString();
        } catch (JSONException e) {
            return "{\"ok\":false,\"why\":\"cancelled\"}";
        }
    }

    /** The script that tells the page; detail is JSON built above, so it is a safe JS literal. */
    public static String script(String contents) {
        return "window.dispatchEvent(new CustomEvent('" + EVENT + "',{detail:" + result(contents) + "}))";
    }
}
