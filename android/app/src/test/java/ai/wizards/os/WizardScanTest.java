package ai.wizards.os;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

/** Add a Wizard › Scan QR code (wizard-ux#2599): the page only ever gets a checked Wizard address or a reason. */
public class WizardScanTest {
    @Test public void setupQrGivesTheWizardAddress() throws Exception {
        JSONObject r = new JSONObject(WizardScan.result("wizard://connect?origin=https%3A%2F%2Fmac.example.ts.net"));
        assertTrue(r.getBoolean("ok"));
        assertEquals("https://mac.example.ts.net", r.getString("origin"));
        JSONObject plain = new JSONObject(WizardScan.result("https://Mac.example.ts.net/wizard-os-home/"));
        assertEquals("https://mac.example.ts.net", plain.getString("origin"));
    }

    @Test public void otherQrIsNotAWizardAndCarriesNoText() throws Exception {
        for (String qr : new String[]{"https://login.tailscale.com/a/abc123", "hello", "http://mac.example", "https://user:pw@mac.example"}) {
            JSONObject r = new JSONObject(WizardScan.result(qr));
            assertFalse(qr, r.getBoolean("ok"));
            assertEquals(qr, "not-wizard", r.getString("why"));
            assertFalse(qr, r.has("origin"));
        }
    }

    @Test public void backOutOfTheScannerIsCancelled() throws Exception {
        assertEquals("cancelled", new JSONObject(WizardScan.result(null)).getString("why"));
    }

    @Test public void scriptDispatchesTheEventWithJsonDetail() {
        String s = WizardScan.script("wizard://connect?origin=https%3A%2F%2Fmac.example.ts.net");
        assertTrue(s.startsWith("window.dispatchEvent(new CustomEvent('wos-wizard-scan',{detail:{"));
        assertTrue(s.endsWith("}}))"));
        assertFalse(WizardScan.script("x');alert(1);//").contains("alert"));
    }
}
