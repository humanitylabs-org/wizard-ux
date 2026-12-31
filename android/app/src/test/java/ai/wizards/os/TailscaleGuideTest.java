package ai.wizards.os;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import ai.wizards.os.TailscaleGuide.Step;
import org.junit.Test;

public class TailscaleGuideTest {
    @Test
    public void onlyTailscaleAddressesGetTheGuide() {
        assertEquals("example-tailnet.ts.net", TailscaleGuide.tailnet("https://wizard.example-tailnet.ts.net"));
        assertEquals("example-tailnet.ts.net", TailscaleGuide.tailnet("https://Wizard.Example-Tailnet.ts.net:8443/"));
        assertEquals("", TailscaleGuide.tailnet("https://ts.net"));
        assertEquals("", TailscaleGuide.tailnet("https://wizard.example.com"));
        assertEquals("", TailscaleGuide.tailnet("https://wizard.ts.net.evil.example"));
        assertEquals("", TailscaleGuide.tailnet(null));
        assertTrue(TailscaleGuide.applies("https://wizard.example-tailnet.ts.net"));
        assertFalse(TailscaleGuide.applies("https://wizard.example.com"));
    }

    @Test
    public void theWizardIsNamedByItsAddress() {
        assertEquals("wizard", TailscaleGuide.name("https://wizard.example-tailnet.ts.net"));
        assertEquals("attic-mac", TailscaleGuide.name("https://Attic-Mac.Example-Tailnet.ts.net:8443/"));
        assertEquals("Your Wizard", TailscaleGuide.name("https://wizard.example.com"));
        assertEquals("Your Wizard", TailscaleGuide.name(null));
    }

    @Test
    public void theStepNeededNowFollowsWhatThePhoneShows() {
        // Not installed: get it.
        assertArrayEquals(new Step[]{ Step.NOW, Step.TODO, Step.TODO }, TailscaleGuide.steps(false, null, false));
        // Installed but off: open it (sign in, allow the VPN).
        assertArrayEquals(new Step[]{ Step.DONE, Step.NOW, Step.TODO }, TailscaleGuide.steps(false, null, true));
        // On, still checking the phone's network: step 2 spins, step 3 waits.
        assertArrayEquals(new Step[]{ Step.DONE, Step.CHECKING, Step.TODO }, TailscaleGuide.steps(true, null, true));
        // On, and the Wizard's name doesn't exist from here: another account, or this phone was removed.
        assertArrayEquals(new Step[]{ Step.DONE, Step.NOW, Step.TODO }, TailscaleGuide.steps(true, true, true));
        // On, the name exists, nothing answers: the Wizard's computer is off, or Tailscale on this phone is stale.
        // Step 2 isn't ticked, but with Tailscale on the guide never leads with Open Tailscale (wizard-ux issue 2312):
        // step 3, check your Wizard is on, is the current step, and no step carries the Open Tailscale button.
        assertArrayEquals(new Step[]{ Step.DONE, Step.TODO, Step.NOW }, TailscaleGuide.steps(true, false, true));
        for (int step = 1; step <= 3; step++) assertFalse("no Open Tailscale while Tailscale is on and the Wizard is quiet", TailscaleGuide.hasButton(step, true, false, true));
        assertTrue("wrong network still leads with Open Tailscale (that is the fix there)", TailscaleGuide.hasButton(2, true, true, true));
        for (boolean on : new boolean[]{ false, true }) for (Boolean missing : new Boolean[]{ null, true, false }) for (boolean inst : new boolean[]{ false, true }) {
            Step[] s = TailscaleGuide.steps(on, missing, inst);
            assertEquals(3, s.length);
            for (int i = 1; i < s.length; i++) if (s[i] == Step.DONE) assertEquals("done in order", Step.DONE, s[i - 1]);
            int active = 0; for (Step x : s) if (x == Step.NOW || x == Step.CHECKING) active++;
            assertTrue("one active step at most", active <= 1);
        }
        String origin = "https://wizard.example-tailnet.ts.net";
        assertEquals(TailscaleGuide.OFF, TailscaleGuide.status(false, true));
        assertEquals(TailscaleGuide.WRONG, TailscaleGuide.status(true, true));
        assertEquals(TailscaleGuide.QUIET, TailscaleGuide.status(true, false));
        assertEquals(TailscaleGuide.UNSURE, TailscaleGuide.status(true, null));
        assertEquals("wizard isn’t answering", TailscaleGuide.headline(origin, true, false));
        assertEquals(TailscaleGuide.TITLE, TailscaleGuide.headline(origin, true, true));
        assertEquals(TailscaleGuide.TITLE_CHECKING, TailscaleGuide.headline(origin, true, null));
        assertEquals(TailscaleGuide.TITLE, TailscaleGuide.headline(origin, false, null));
        assertEquals(TailscaleGuide.WAKE, TailscaleGuide.title(3, true, false));
        assertEquals(TailscaleGuide.BACK, TailscaleGuide.title(3, true, true));
        assertTrue(TailscaleGuide.removed(true, true));
        assertFalse(TailscaleGuide.removed(true, false));
    }

    @Test
    public void oneButtonOnTheStepNeededNow() {
        assertEquals("Get Tailscale", TailscaleGuide.button(false, false));
        assertEquals("Opens Google Play.", TailscaleGuide.hint(false, false));
        assertEquals("Open Tailscale", TailscaleGuide.button(false, true));
        assertEquals("Open Tailscale", TailscaleGuide.button(true, true));
        assertTrue(TailscaleGuide.hasButton(1, false, null, false));
        assertTrue(TailscaleGuide.hasButton(2, false, null, true));
        assertTrue(TailscaleGuide.hasButton(2, true, true, true));
        assertFalse(TailscaleGuide.hasButton(1, true, true, true));
        // Wizard-ux issue 2312: Tailscale on and the Wizard quiet never leads with Open Tailscale.
        assertFalse("Wizard not answering: no Open Tailscale on step 2", TailscaleGuide.hasButton(2, true, false, true));
        assertFalse(TailscaleGuide.hasButton(3, true, false, true));
        for (int n = 1; n <= 3; n++) assertFalse("checking: no button", TailscaleGuide.hasButton(n, true, null, true));
    }

    @Test
    public void stepTwoNamesTheNetworkAndTheVpnTipUntilItIsDone() {
        assertEquals(TailscaleGuide.SAME + " " + TailscaleGuide.NETWORK, TailscaleGuide.body(2, false, null, false, "example-tailnet.ts.net"));
        assertEquals(TailscaleGuide.SAME, TailscaleGuide.body(2, false, null, false, ""));
        assertEquals(TailscaleGuide.INSTALLED, TailscaleGuide.body(1, true, true, true, ""));
        assertEquals(TailscaleGuide.FREE, TailscaleGuide.body(1, false, null, false, ""));
        assertEquals(TailscaleGuide.WAKE_BODY, TailscaleGuide.body(3, true, false, true, ""));
        assertTrue(TailscaleGuide.vpnTip(false, null, true));
        assertTrue(TailscaleGuide.vpnTip(true, null, true));
        assertFalse(TailscaleGuide.vpnTip(true, false, true));
    }

    @Test
    public void aNameThatDoesNotResolveMeansAnotherNetworkAndAHangMeansTheWizardIsOff() {
        assertTrue(TailscaleGuide.missingFrom("net::ERR_NAME_NOT_RESOLVED"));
        assertFalse(TailscaleGuide.missingFrom("net::ERR_CONNECTION_TIMED_OUT"));
        assertFalse(TailscaleGuide.missingFrom(null)); // the give-up mark: the load hung, so the name resolved
    }

    @Test
    public void theFirstHalfMinuteAfterAScanKeepsTryingInsteadOfTheGuide() {
        // Miguel's phone, 8 Dec 2026: the tailnet took 20–30 s to come up after the scan and the phone looked
        // disconnected meanwhile. Inside the grace, with Tailscale on, a failed check means try again in a moment.
        long t0 = 1_000_000L;
        assertTrue(TailscaleGuide.grace(t0, t0 + 1_000, true));
        assertTrue(TailscaleGuide.grace(t0, t0 + TailscaleGuide.GRACE_MS - 1, true));
        assertFalse("the grace is over: the guide", TailscaleGuide.grace(t0, t0 + TailscaleGuide.GRACE_MS, true));
        assertFalse("Tailscale off: the guide at once (Get/Open Tailscale is the fix)", TailscaleGuide.grace(t0, t0 + 1_000, false));
        assertFalse("no attempt started", TailscaleGuide.grace(0, t0, true));
        assertEquals(30_000L, TailscaleGuide.GRACE_MS);
        assertTrue("retries well inside the grace", TailscaleGuide.GRACE_RETRY_MS < TailscaleGuide.GRACE_MS / 4);
        assertEquals("Connecting… this can take up to 30 s.", TailscaleGuide.CONNECTING);
    }
}
