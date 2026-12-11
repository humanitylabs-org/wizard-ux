package ai.wizards.os.recording;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** wizard-ux issue 2801: a voice note is sent even when the phone locks right after Send. */
public class SendHoldTest {
    @Test public void heldWhileTheMessageIsOnItsWayEvenAfterTheTakeIsSaved() {
        // The page saved the take (recDone) at once, then uploads for minutes and transcribes for up to 180 s.
        assertTrue(SendHold.keep(1_000, true, 500, true));
        assertTrue(SendHold.keep(7 * 60_000, true, 7 * 60_000, true));
        assertTrue(SendHold.keep(SendHold.SAVE_MS + 1, false, 0, true)); // past the old 2 min ceiling
    }

    @Test public void letGoOnceSentOrAfterTheCeiling() {
        assertFalse(SendHold.keep(90_000, true, 80_000, false));      // sent: the page said nothing is on its way
        assertFalse(SendHold.keep(SendHold.MAX_MS, true, 1, true));   // never held past 15 minutes
        assertFalse(SendHold.keep(SendHold.SAVE_MS, false, 0, false)); // the page never took the take: as before
    }

    @Test public void anOlderPageWithoutSendHoldStillLetsGoAfterSaving() {
        assertTrue(SendHold.keep(10_000, false, 0, false));                  // waiting for the page to save it
        assertTrue(SendHold.keep(10_000, true, SendHold.GRACE_MS - 1, false)); // a moment for sendHold to arrive
        assertFalse(SendHold.keep(10_000, true, SendHold.GRACE_MS, false));    // none came: let go
    }
}
