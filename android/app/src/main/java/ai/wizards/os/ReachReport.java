package ai.wizards.os;

import android.content.Context;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Send a report on the can't-reach screen (wizard-ux issue 2313): the reach state, as the phone saw it, for whoever
 * fixes the Wizard. Kept in the app's own storage until the Wizard takes it, so a report made while the box doesn't
 * answer goes out on the next connect, also after the app was closed. It rides in the private diagnostics report
 * (ScrollCaptureDiagnostics, POST /wizard-os-home/api/diagnostics/scroll-capture), whose server accepts exactly these
 * fields (scroll_diagnostics.py). No page text, no URLs: the reason is the short error code only.
 */
final class ReachReport {
    private ReachReport() {}

    private static final String PREFS = "reach-report", KEY = "pending";
    /** The fields a report carries; the box refuses any other (scroll_diagnostics.REACH_KEYS). */
    static final String[] FIELDS = { "at", "why", "error", "health", "network", "vpn", "restarts", "safe" };

    /**
     * The report: `why` (NO_NETWORK, TAILSCALE_OFF, NOT_ANSWERING, or CONNECTING while nothing has been decided), the
     * page's last error (short code), the box's last health answer (-1 none, 0 not asked), the phone's network and VPN,
     * Restart Wizard taps since the last paint and whether the last one was safe mode. The app version rides in the
     * report's session (appVersion, versionCode).
     */
    static JSONObject build(long at, String why, String error, int health, boolean network, boolean vpn, int restarts, boolean safe) {
        JSONObject o = new JSONObject();
        try {
            o.put("at", at);
            o.put("why", why == null || !why.matches("[A-Z_]{1,20}") ? "CONNECTING" : why);
            o.put("error", ReachPolicy.reportError(error));
            o.put("health", Math.max(-1, Math.min(health, 999)));
            o.put("network", network);
            o.put("vpn", vpn);
            o.put("restarts", Math.max(0, Math.min(restarts, 99)));
            o.put("safe", safe);
        } catch (JSONException ignored) { }
        return o;
    }

    /** Keeps the report on the phone (replacing an older one not sent yet). */
    static void keep(Context c, JSONObject report) {
        c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, report.toString()).apply();
    }

    /** The report waiting for the Wizard, or null. */
    static JSONObject pending(Context c) {
        String s = c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "");
        if (s == null || s.isEmpty()) return null;
        try { return new JSONObject(s); } catch (JSONException e) { return null; }
    }

    /** The Wizard took `sent`: forget it, unless a newer report replaced it meanwhile. */
    static void delivered(Context c, JSONObject sent) {
        if (sent == null) return;
        JSONObject now = pending(c);
        if (now != null && now.optLong("at") != sent.optLong("at")) return;
        c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply();
    }
}
