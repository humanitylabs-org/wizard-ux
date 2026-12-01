package ai.wizards.os.notify;

import org.junit.Test;

import static org.junit.Assert.*;

/** humanitylabs-org/notifications issue 34: one quiet notification for the phone's line to the box. */
public class QuietPushPolicyTest {
    @Test public void switchOffKeepsTheServicesOwnLine() {
        assertEquals(7404, QuietPushPolicy.foregroundId(false));
        assertEquals(QuietPushPolicy.PUSH_ID, QuietPushPolicy.foregroundId(false));
    }

    @Test public void switchOnShowsItUnderTheUnreadId() {
        assertEquals(7490, QuietPushPolicy.foregroundId(true));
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

    @Test public void zeroWithTheSwitchOffCancelsAsBefore() {
        assertEquals(QuietPushPolicy.Shows.NONE, QuietPushPolicy.unread(false, 0));
    }

    @Test public void aStoppingServiceLeavesOnlyACountBehind() {
        assertTrue(QuietPushPolicy.keepOnStop(true, 2));
        assertFalse(QuietPushPolicy.keepOnStop(true, 0));
        assertFalse(QuietPushPolicy.keepOnStop(false, 2));
    }
}
