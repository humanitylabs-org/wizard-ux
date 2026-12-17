package ai.wizards.os;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The switcher's background check of the owner's other Wizards (wizard-ux issue 3118). The shell page can't reach another
 * Wizard (its CSP allows only its own origin), so it hands the app the origins it lists; the app asks each one's shell
 * health answer, without cookies or redirects and with a short timeout, and tells the page which answered. Only Wizards
 * the switcher could open in one tap (WizardSwitch.target: same tailnet, https) are asked. The answer is a yes or no per
 * origin, never anything the other Wizard said.
 */
public final class WizardReach {
    private WizardReach() {}

    /** The page's event name; core/workspaces.js listens for it. */
    public static final String EVENT = "wos-wizard-reach";
    static final int MAX = 20;

    /** The origins worth asking: a JSON array of strings from the page, each one a one-tap switch target from current. */
    static List<String> targets(String current, String json, boolean qa) {
        List<String> out = new ArrayList<>();
        JSONArray in;
        try { in = new JSONArray(json == null ? "[]" : json); } catch (JSONException e) { return out; }
        for (int i = 0; i < in.length() && out.size() < MAX; i++) {
            String to = WizardSwitch.target(current, in.optString(i, ""), qa);
            if (to != null && !out.contains(to)) out.add(to);
        }
        return out;
    }

    /** The origins to forget: a JSON array of strings from the page, each normalized (ServerOrigin.parse); bad ones dropped. */
    static List<String> origins(String json, boolean qa) {
        List<String> out = new ArrayList<>();
        JSONArray in;
        try { in = new JSONArray(json == null ? "[]" : json); } catch (JSONException e) { return out; }
        for (int i = 0; i < in.length() && out.size() < 200; i++) {
            String o = ServerOrigin.parse(in.optString(i, ""), qa);
            if (o != null && !out.contains(o)) out.add(o);
        }
        return out;
    }

    /** The script that tells the page; detail is JSON built here, so it is a safe JS literal. */
    static String script(Map<String, Boolean> results) {
        JSONObject r = new JSONObject();
        try { for (Map.Entry<String, Boolean> e : results.entrySet()) r.put(e.getKey(), e.getValue().booleanValue()); } catch (JSONException ignored) {}
        String detail;
        try { detail = new JSONObject().put("results", r).toString(); } catch (JSONException e) { detail = "{\"results\":{}}"; }
        return "window.dispatchEvent(new CustomEvent('" + EVENT + "',{detail:" + detail + "}))";
    }

    /** Whether the Wizard at origin answers its shell health check. Not on the UI thread. */
    static boolean answers(String origin) {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(origin + PinInstantPolicy.HEALTH_PATH).openConnection();
            con.setInstanceFollowRedirects(false);
            con.setConnectTimeout(PinInstantPolicy.HEALTH_TIMEOUT_MS); con.setReadTimeout(PinInstantPolicy.HEALTH_TIMEOUT_MS);
            con.setUseCaches(false);
            // Any answer below 500 is a Wizard that is up (an owner edge may answer an unsigned check with 302/401/403).
            return ReachPolicy.boxAnswers(con.getResponseCode());
        } catch (java.io.IOException | RuntimeException none) { return false; }
        finally { if (con != null) con.disconnect(); }
    }

    /** Asks every target (one after another, at most MAX of them) and returns origin -> answered. */
    static Map<String, Boolean> check(List<String> targets) {
        Map<String, Boolean> out = new LinkedHashMap<>();
        for (String t : targets) out.put(t, answers(t));
        return out;
    }
}
