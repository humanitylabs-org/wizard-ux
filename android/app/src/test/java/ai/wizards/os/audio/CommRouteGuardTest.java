package ai.wizards.os.audio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** wizard-ux issue 2106: a page mic's communication route is taken back outside calls, never during one. */
public class CommRouteGuardTest {
    @Test public void outsideACallThePagesRouteIsTakenBack() {
        assertEquals(CommRouteGuard.CLEAR_DEVICE, CommRouteGuard.decide(false, CallHold.MODE_NORMAL, false, 35));
        assertEquals(CommRouteGuard.CLEAR_DEVICE, CommRouteGuard.decide(false, CallHold.MODE_NORMAL, true, 31));
        // Android 9-11: the WebView started SCO itself; only then is there anything to stop.
        assertEquals(CommRouteGuard.STOP_SCO, CommRouteGuard.decide(false, CallHold.MODE_NORMAL, true, 30));
        assertEquals(CommRouteGuard.NONE, CommRouteGuard.decide(false, CallHold.MODE_NORMAL, false, 28));
    }

    @Test public void callsKeepTheirRoute() {
        for (int sdk : new int[]{28, 30, 31, 35}) {
            assertEquals("call window", CommRouteGuard.NONE, CommRouteGuard.decide(true, CallHold.MODE_NORMAL, true, sdk));
            assertEquals("call window in call mode", CommRouteGuard.NONE, CommRouteGuard.decide(true, CallHold.MODE_IN_COMMUNICATION, true, sdk));
            // a page's own call (echo cancellation on puts the phone in call mode) or another app's VoIP call
            assertEquals(CommRouteGuard.NONE, CommRouteGuard.decide(false, CallHold.MODE_IN_COMMUNICATION, true, sdk));
            assertEquals(CommRouteGuard.NONE, CommRouteGuard.decide(false, CallHold.MODE_COMMUNICATION_REDIRECT, true, sdk));
            // a phone call, ringing or screening
            for (int m : new int[]{CallHold.MODE_RINGTONE, CallHold.MODE_IN_CALL, CallHold.MODE_CALL_SCREENING, CallHold.MODE_CALL_REDIRECT})
                assertEquals(CommRouteGuard.NONE, CommRouteGuard.decide(false, m, true, sdk));
        }
    }

    @Test public void callWindowsAreCounted() {
        assertFalse(CommRouteGuard.callWindowOpen());
        CommRouteGuard.callWindow(true);
        CommRouteGuard.callWindow(true);
        CommRouteGuard.callWindow(false);
        assertTrue("one call window is still open", CommRouteGuard.callWindowOpen());
        CommRouteGuard.callWindow(false);
        CommRouteGuard.callWindow(false); // a stray close never goes below zero
        assertFalse(CommRouteGuard.callWindowOpen());
        CommRouteGuard.callWindow(true);
        assertTrue(CommRouteGuard.callWindowOpen());
        CommRouteGuard.callWindow(false);
    }
}
