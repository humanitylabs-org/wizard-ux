package ai.wizards.os;

import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;

import static org.junit.Assert.*;

/** Wizard-ux issue 2313: the can't-reach screen's in-app recovery (Restart Wizard, Open Troubleshooter, Send a report). */
public class ReachRecoveryTest {
    @Test
    public void openTroubleshooterOnlyWhileTheBoxAnswers() {
        for (int h : new int[]{ 200, 204, 301, 401, 403, 404, 499 }) assertTrue("health " + h, ReachPolicy.offerTroubleshooter(h));
        for (int h : new int[]{ -1, 0, 500, 502, 503, 504 }) assertFalse("health " + h, ReachPolicy.offerTroubleshooter(h));
        assertEquals(ReachPolicy.BOX_UP, ReachPolicy.recoveryLine(200));
        assertEquals(ReachPolicy.BOX_QUIET, ReachPolicy.recoveryLine(-1));
        assertEquals(ReachPolicy.BOX_QUIET, ReachPolicy.recoveryLine(0));
        assertEquals("/troubleshoot/", ReachPolicy.TROUBLESHOOTER_PATH);
        assertEquals("https://w.example-tailnet.ts.net/troubleshoot/", TroubleshooterActivity.url("https://w.example-tailnet.ts.net"));
        assertEquals("http://localhost:8080/troubleshoot/", TroubleshooterActivity.url("http://localhost:8080/"));
        assertNull(TroubleshooterActivity.url(""));
    }

    @Test
    public void theSecondRestartIsSafeMode() {
        assertFalse(ReachPolicy.restartSafe(0));
        assertTrue(ReachPolicy.restartSafe(1));
        assertTrue(ReachPolicy.restartSafe(5));
        assertEquals("Restart Wizard", ReachPolicy.restartLabel(0));
        assertEquals("Restart in safe mode", ReachPolicy.restartLabel(1));
    }

    @Test
    public void connectingWaitsBeforeShowingButtons() {
        // A normal slow start never flashes buttons, and the row is up well before the give-up mark.
        assertTrue(ReachPolicy.RECOVERY_AFTER_MS > ReachPolicy.CONNECTING_MS);
        assertTrue(ReachPolicy.RECOVERY_AFTER_MS < ReachPolicy.GIVE_UP_MS);
        assertTrue(ReachPolicy.HEALTH_POLL_MS <= ReachPolicy.RETRY_MS);
    }

    @Test
    public void aReportCarriesTheReachStateAndNoUrl() {
        JSONObject r = ReachReport.build(1_764_000_000_000L, "NOT_ANSWERING", "net::ERR_CONNECTION_TIMED_OUT", 502, true, true, 1, false);
        assertEquals(new HashSet<>(Arrays.asList(ReachReport.FIELDS)), new HashSet<>(keys(r)));
        assertEquals("NOT_ANSWERING", r.optString("why"));
        assertEquals("ERR_CONNECTION_TIMED_OUT", r.optString("error"));
        assertEquals(502, r.optInt("health"));
        assertTrue(r.optBoolean("network"));
        assertTrue(r.optBoolean("vpn"));
        assertEquals(1, r.optInt("restarts"));
        assertFalse(r.optBoolean("safe"));
        // A URL or anything else odd in the error never leaves the phone.
        assertEquals("other", ReachReport.build(0, "CONNECTING", "https://wizard.example/secret?x=1", -1, true, false, 0, false).optString("error"));
        assertEquals("Wizard answered 502", ReachReport.build(0, "CONNECTING", "Wizard answered 502", 200, true, false, 0, false).optString("error"));
        assertEquals("CONNECTING", ReachReport.build(0, null, null, 0, false, false, 0, false).optString("why"));
        assertEquals("CONNECTING", ReachReport.build(0, "<b>", null, 0, false, false, 0, false).optString("why"));
        assertEquals(-1, ReachReport.build(0, "CONNECTING", null, -7, false, false, 0, false).optInt("health"));
        assertEquals(99, ReachReport.build(0, "CONNECTING", null, 0, false, false, 1000, false).optInt("restarts"));
    }

    /** The words of every look of the screen: never send the owner to another app or device (Tailscale and Google Play
     *  are the only other apps), and every look has an in-app action. */
    @Test
    public void noWordsSendTheOwnerOutsideWizard() {
        String[] words = {
            ReachPolicy.RESTART, ReachPolicy.RESTART_SAFE, ReachPolicy.TROUBLESHOOT, ReachPolicy.REPORT, ReachPolicy.REPORT_SENT,
            ReachPolicy.REPORT_KEPT, ReachPolicy.BOX_UP, ReachPolicy.BOX_QUIET, ReachPolicy.RESTARTING, ReachPolicy.RESTARTING_SAFE,
            TailscaleGuide.EYEBROW, TailscaleGuide.TITLE, TailscaleGuide.TITLE_AWAY, TailscaleGuide.TITLE_CHECKING, TailscaleGuide.OFF,
            TailscaleGuide.WRONG, TailscaleGuide.QUIET, TailscaleGuide.UNSURE, TailscaleGuide.WAKE, TailscaleGuide.STUCK,
            TailscaleGuide.WAKE_BODY, TailscaleGuide.LEAD, TailscaleGuide.GET, TailscaleGuide.SIGN_IN, TailscaleGuide.BACK,
            TailscaleGuide.SAME, TailscaleGuide.REMOVED, TailscaleGuide.VPN, TailscaleGuide.AUTO, TailscaleGuide.OPEN,
            TailscaleGuide.PLAY_HINT, TailscaleGuide.OTHER, TailscaleGuide.STILL,
        };
        java.util.List<String> all = new java.util.ArrayList<>(Arrays.asList(words));
        for (ReachPolicy.Why w : ReachPolicy.Why.values()) { all.add(ReachPolicy.title(w)); all.add(ReachPolicy.body(w)); }
        java.util.regex.Pattern elsewhere = java.util.regex.Pattern.compile(
            "(?i)\\b(telegram|whatsapp|signal app|terminal|ssh|command line|laptop|browser|another (phone|device|computer)|"
            + "other (phone|device|computer)|ask your agent|make sure the computer|go to (your|the) computer|on your computer, )");
        for (String w : all) {
            assertFalse("sends the owner outside Wizard: " + w, elsewhere.matcher(w).find());
            // Any other app named must be Tailscale or Google Play.
            java.util.regex.Matcher open = java.util.regex.Pattern.compile("\\b[Oo]pens? (?:the )?([A-Z][A-Za-z]+)").matcher(w);
            while (open.find()) assertTrue("names another app: " + w, open.group(1).matches("Tailscale|Google|Troubleshooter|Wizard"));
        }
        // Every look has an in-app action: Restart Wizard and Send a report always, never only Tailscale.
        assertFalse(ReachPolicy.RESTART.isEmpty());
        assertFalse(ReachPolicy.REPORT.isEmpty());
    }

    private static java.util.List<String> keys(JSONObject o) {
        java.util.List<String> k = new java.util.ArrayList<>();
        o.keys().forEachRemaining(k::add);
        return k;
    }
}
