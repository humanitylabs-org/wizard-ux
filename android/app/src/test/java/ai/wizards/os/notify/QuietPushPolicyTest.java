package ai.wizards.os.notify;

import org.junit.Test;

import static org.junit.Assert.*;

/** humanitylabs-org/notifications issue 34: one quiet notification for the phone's line to the box, on for
 *  everyone (switch wizard/phone-quiet-push removed). The push service always shows its notification under the
 *  Unread id ({@link QuietPushPolicy#UNREAD_ID}). */
public class QuietPushPolicyTest {
    @Test public void theServiceAlwaysSharesTheUnreadId() {
        assertEquals(7490, QuietPushPolicy.UNREAD_ID);
    }

    @Test public void anUnreadCountAlwaysShowsTheCount() {
        assertEquals(QuietPushPolicy.Shows.UNREAD, QuietPushPolicy.unread(true, 3));
        assertEquals(QuietPushPolicy.Shows.UNREAD, QuietPushPolicy.unread(false, 3));
        assertEquals(QuietPushPolicy.Shows.UNREAD, QuietPushPolicy.unread(true, 1000));
    }

    @Test public void zeroWhileTheServiceHoldsTheIdTurnsBareNeverCancels() {
        assertEquals(QuietPushPolicy.Shows.BARE, QuietPushPolicy.unread(true, 0));
        assertEquals(QuietPushPolicy.Shows.BARE, QuietPushPolicy.unread(true, -1));
    }

    @Test public void zeroWithTheServiceNotRunningCancelsAsBefore() {
        assertEquals(QuietPushPolicy.Shows.NONE, QuietPushPolicy.unread(false, 0));
    }

    @Test public void aStoppingServiceLeavesOnlyACountBehind() {
        assertTrue(QuietPushPolicy.keepOnStop(true, 2));
        assertFalse(QuietPushPolicy.keepOnStop(true, 0));
        assertFalse(QuietPushPolicy.keepOnStop(false, 2));
    }
}
