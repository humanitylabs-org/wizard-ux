package ai.wizards.os;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import ai.wizards.os.ReachPolicy.Why;
import org.junit.Test;

public class ReachPolicyTest {
    @Test
    public void reasonFollowsNetworkThenTailscale() {
        assertEquals(Why.NO_NETWORK, ReachPolicy.why(false, false));
        assertEquals(Why.NO_NETWORK, ReachPolicy.why(false, true));
        assertEquals(Why.TAILSCALE_OFF, ReachPolicy.why(true, false));
        assertEquals(Why.NOT_ANSWERING, ReachPolicy.why(true, true));
    }

    @Test
    public void tailscaleOffOrOfflineSaysWhyAtOnce() {
        assertTrue(ReachPolicy.failNow(true, false));   // James's case: Wi-Fi up, Tailscale off
        assertTrue(ReachPolicy.failNow(false, false));
        assertFalse(ReachPolicy.failNow(true, true));   // Tailscale on: give it time, show Connecting
    }

    @Test
    public void onlyServerFailuresCountOnThePage() {
        assertTrue(ReachPolicy.httpFailure(502));
        assertTrue(ReachPolicy.httpFailure(503));
        assertTrue(ReachPolicy.httpFailure(504));
        assertFalse(ReachPolicy.httpFailure(200));
        assertFalse(ReachPolicy.httpFailure(304));
        assertFalse(ReachPolicy.httpFailure(403));  // a sign-in or access page is a real page
        assertFalse(ReachPolicy.httpFailure(404));
    }

    @Test
    public void networkChangeRetriesOnlyWhenItHelps() {
        assertTrue(ReachPolicy.retryOnChange(Why.TAILSCALE_OFF, Why.NOT_ANSWERING)); // Tailscale came on
        assertTrue(ReachPolicy.retryOnChange(Why.NO_NETWORK, Why.TAILSCALE_OFF));
        assertFalse(ReachPolicy.retryOnChange(Why.TAILSCALE_OFF, Why.NO_NETWORK));
        assertFalse(ReachPolicy.retryOnChange(Why.NOT_ANSWERING, Why.NOT_ANSWERING)); // signal-strength noise
    }

    @Test
    public void wordsNameTheFix() {
        assertEquals("Tailscale is off", ReachPolicy.title(Why.TAILSCALE_OFF));
        assertTrue(ReachPolicy.body(Why.TAILSCALE_OFF).contains("Turn Tailscale on"));
        assertTrue(ReachPolicy.body(Why.NO_NETWORK).contains("by itself"));
        assertTrue(ReachPolicy.body(Why.NOT_ANSWERING).contains("keeps trying"));
        for (Why w : Why.values()) assertFalse(ReachPolicy.title(w).isEmpty());
    }

    @Test
    public void openTailscaleOnlyWhenItCanHelp() {
        assertTrue(ReachPolicy.offerTailscale(Why.TAILSCALE_OFF, true));
        assertTrue(ReachPolicy.offerTailscale(Why.NOT_ANSWERING, true));
        assertFalse(ReachPolicy.offerTailscale(Why.TAILSCALE_OFF, false));
        assertFalse(ReachPolicy.offerTailscale(Why.NO_NETWORK, true));
    }

    @Test
    public void detailIsShort() {
        assertEquals("ERR_NAME_NOT_RESOLVED", ReachPolicy.detail("net::ERR_NAME_NOT_RESOLVED"));
        assertEquals("", ReachPolicy.detail(null));
        assertEquals(60, ReachPolicy.detail(new String(new char[200]).replace('\0', 'x')).length());
    }

    @Test
    public void anAnswerStopsConnecting() {
        // wizard-ux issue 1607: the Wizard answered the load being watched (always on since the switch was removed).
        assertTrue(ReachPolicy.answerDisarms(true, false, true));
        assertFalse(ReachPolicy.answerDisarms(false, false, true));  // about:blank, data: and file pages are not answers
        assertFalse(ReachPolicy.answerDisarms(true, true, true));    // this load already failed (5xx or error)
        assertFalse(ReachPolicy.answerDisarms(true, false, false));  // a late answer from another Wizard's address
    }

    @Test
    public void anAnswerHidesConnectingButNeverTheOfflineScreen() {
        assertTrue(ReachPolicy.answerHides(true, false));   // Connecting… up: it leaves
        assertFalse(ReachPolicy.answerHides(true, true));   // Can't reach / Retry: stays until a page paints
        assertFalse(ReachPolicy.answerHides(false, false));
    }

    @Test
    public void theGiveUpMarkStillEndsAnOpenThatNeverPaints() {
        // The answer only stops the connecting mark; GIVE_UP_MS is still the offline screen's time (MainActivity.answered).
        assertTrue(ReachPolicy.CONNECTING_MS < ReachPolicy.GIVE_UP_MS);
        assertEquals(10_000L, ReachPolicy.GIVE_UP_MS);
        assertEquals(1_200L, ReachPolicy.CONNECTING_MS);
    }

    /** Replays one load's timeline the way MainActivity runs it: each entry is a try that fails fast at its time (ms
     *  since the load began) or, the last one, succeeds; returns when the offline screen showed (-1: never). */
    private static long offlineAt(Why why, long[] failAt, long okAt) {
        long t = 0; int tries = 0;
        for (long f : failAt) {
            t = Math.max(t, f);
            if (t >= ReachPolicy.GIVE_UP_MS) return ReachPolicy.GIVE_UP_MS; // the give-up mark came first
            if (!ReachPolicy.retryQuietly(why, t, false)) return t;
            t += ReachPolicy.quietRetryDelay(tries++);
        }
        return okAt >= 0 && Math.max(t, okAt) < ReachPolicy.GIVE_UP_MS ? -1 : ReachPolicy.GIVE_UP_MS;
    }

    @Test
    public void aFastFailureWithTailscaleOnRetriesQuietlyAndNeverFlashesTheGuide() {
        // wizard-ux issue 2008 (James, Android): Tailscale on, the tunnel still waking after resume. The first try fails
        // in 300 ms, the next one reaches the Wizard: no guide at all, Connecting at most.
        assertEquals(-1, offlineAt(Why.NOT_ANSWERING, new long[]{ 300 }, 1_800));
        assertEquals(-1, offlineAt(Why.NOT_ANSWERING, new long[]{ 300, 800, 1_700 }, 4_000));
        // A 502 while the Wizard restarts is the same: quiet tries until it answers.
        assertTrue(ReachPolicy.retryQuietly(Why.NOT_ANSWERING, 50, false));
    }

    @Test
    public void aWizardThatNeverAnswersStillShowsTheGuideAtTheGiveUpMark() {
        long[] fails = new long[40];
        for (int i = 0; i < fails.length; i++) fails[i] = 100L + i * 10L;
        assertEquals(ReachPolicy.GIVE_UP_MS, offlineAt(Why.NOT_ANSWERING, fails, -1));
        assertFalse("past the give-up mark: show it", ReachPolicy.retryQuietly(Why.NOT_ANSWERING, ReachPolicy.GIVE_UP_MS, false));
        assertFalse("no known start: as before", ReachPolicy.retryQuietly(Why.NOT_ANSWERING, -5, false));
        // The waits back off and never pass the give-up mark on their own.
        long sum = 0;
        for (int i = 0; i < ReachPolicy.QUIET_RETRY_MS.length; i++) {
            assertTrue(ReachPolicy.quietRetryDelay(i) >= ReachPolicy.quietRetryDelay(Math.max(0, i - 1)));
            sum += ReachPolicy.quietRetryDelay(i);
        }
        assertTrue(sum < ReachPolicy.GIVE_UP_MS);
        assertEquals(ReachPolicy.QUIET_RETRY_MS[ReachPolicy.QUIET_RETRY_MS.length - 1], ReachPolicy.quietRetryDelay(99));
    }

    @Test
    public void noNetworkTailscaleOffOrTheScreenAlreadyUpStillSayItAtOnce() {
        assertEquals(300, offlineAt(Why.TAILSCALE_OFF, new long[]{ 300 }, 1_800));
        assertEquals(300, offlineAt(Why.NO_NETWORK, new long[]{ 300 }, 1_800));
        assertFalse("the offline screen's own retries keep it up", ReachPolicy.retryQuietly(Why.NOT_ANSWERING, 300, true));
    }

    /** Wizard-ux issue 2054: the shell already painted, Tailscale switched off: the guide comes at once. */
    @Test
    public void tailscaleOffUnderAPaintedPageAsksAtOnce() {
        // Painted, nothing on screen, Wi-Fi up, no VPN, a Tailscale address: check now.
        assertTrue(ReachPolicy.checkUnderPage(true, false, true, false, true));
        // Tailscale on and connected never asks (issue 2008).
        assertFalse(ReachPolicy.checkUnderPage(true, false, true, true, true));
        // No network is the page's own offline story; an address off Tailscale never needs it.
        assertFalse(ReachPolicy.checkUnderPage(true, false, false, false, true));
        assertFalse(ReachPolicy.checkUnderPage(true, false, true, false, false));
        // A load under way (nothing painted yet) or a screen already up: the load's own marks handle it.
        assertFalse(ReachPolicy.checkUnderPage(false, false, true, false, true));
        assertFalse(ReachPolicy.checkUnderPage(true, true, true, false, true));
    }

    @Test
    public void guideUnderAPaintedPageOnlyWhenTheBoxDoesNotAnswer() {
        assertTrue(ReachPolicy.tailscaleOffUnderPage(-1, Why.TAILSCALE_OFF));   // name doesn't resolve without Tailscale
        assertTrue(ReachPolicy.tailscaleOffUnderPage(502, Why.TAILSCALE_OFF));
        assertFalse(ReachPolicy.tailscaleOffUnderPage(200, Why.TAILSCALE_OFF)); // Funnel or another route still answers
        assertFalse(ReachPolicy.tailscaleOffUnderPage(401, Why.TAILSCALE_OFF));
        assertFalse(ReachPolicy.tailscaleOffUnderPage(-1, Why.NOT_ANSWERING));  // Tailscale came back meanwhile
        assertFalse(ReachPolicy.tailscaleOffUnderPage(-1, Why.NO_NETWORK));
    }

    @Test
    public void guideStaysOverACachedPaintWhileTailscaleIsOff() {
        assertTrue(ReachPolicy.keepOnPaint(true, Why.TAILSCALE_OFF, Why.TAILSCALE_OFF));
        assertFalse(ReachPolicy.keepOnPaint(true, Why.TAILSCALE_OFF, Why.NOT_ANSWERING)); // Tailscale back: the paint wins
        assertFalse(ReachPolicy.keepOnPaint(true, Why.NOT_ANSWERING, Why.NOT_ANSWERING));
        assertFalse(ReachPolicy.keepOnPaint(false, null, Why.TAILSCALE_OFF));            // Connecting only: leaves as before
    }

    // Wizard-ux issue 2312: a box that answers is never a reach problem; a page that doesn't paint is recovered.
    @Test
    public void boxAnswersAndNothingPaintsRecoversNeverTheGuide() {
        // Health 2xx (or any answer below 500) + a page process that is stuck: recover, then safe mode.
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, true, false, 0, 0, true));
        assertEquals(ReachPolicy.NoPaint.SAFE_MODE, ReachPolicy.noPaint(200, true, false, 0, 1, true));
        assertEquals(ReachPolicy.NoPaint.SAFE_MODE, ReachPolicy.noPaint(401, true, false, 0, 2, true));
        // Nothing painted at the give-up mark and script still runs: slow, one more mark, then recover.
        assertEquals(ReachPolicy.NoPaint.WAIT, ReachPolicy.noPaint(200, false, false, 0, 0, true));
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, false, false, 1, 0, true));
        // A load that failed (a 502 while an app restarts) with the box answering: keep trying, quietly.
        assertEquals(ReachPolicy.NoPaint.WAIT, ReachPolicy.noPaint(204, false, true, 3, 0, true));
        // A pinned app window never opens safe mode; a page that runs script but hasn't painted is loaded again at the
        // first mark and rebuilt at the next (issue 3161; it used to wait at every mark).
        assertEquals(ReachPolicy.NoPaint.RELOAD, ReachPolicy.noPaint(200, false, false, 0, 0, false, true));
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, false, false, 1, 0, false, true));
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, false, false, 5, 0, false, true));
        // Its page not sent yet (a slow cold load, issue 1830): two more marks first, then the same reload and rebuild.
        assertEquals(ReachPolicy.NoPaint.WAIT, ReachPolicy.noPaint(200, false, false, 0, 0, false, false));
        assertEquals(ReachPolicy.NoPaint.WAIT, ReachPolicy.noPaint(200, false, false, 1, 0, false, false));
        assertEquals(ReachPolicy.NoPaint.RELOAD, ReachPolicy.noPaint(200, false, false, 2, 0, false, false));
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, false, false, 3, 0, false, false));
        assertEquals(ReachPolicy.NoPaint.RECOVER, ReachPolicy.noPaint(200, true, false, 0, 1, false));
        // After MAX_RECOVERIES in a row it stops ending page processes and only waits.
        assertEquals(ReachPolicy.NoPaint.WAIT, ReachPolicy.noPaint(200, true, false, 0, ReachPolicy.MAX_RECOVERIES, true));
        // No combination with a box that answers ever shows the can't-reach screen or the Tailscale guide.
        for (int health : new int[]{ 200, 204, 301, 401, 404, 499 })
            for (boolean hung : new boolean[]{ false, true }) for (boolean failed : new boolean[]{ false, true })
                for (int marks = 0; marks < 3; marks++) for (int rec = 0; rec <= ReachPolicy.MAX_RECOVERIES; rec++)
                    for (boolean shell : new boolean[]{ false, true })
                        assertFalse(ReachPolicy.noPaint(health, hung, failed, marks, rec, shell) == ReachPolicy.NoPaint.CANT_REACH);
    }

    /** Wizard-ux issue 3161: the marks a window passes with the box answering and a page that never paints, as
     *  MainActivity.giveUp acts on them (WAIT and RELOAD count a mark; RECOVER rebuilds, which starts a new load). */
    private static java.util.List<ReachPolicy.NoPaint> marks(boolean shell, boolean answered, int count) {
        java.util.List<ReachPolicy.NoPaint> out = new java.util.ArrayList<>();
        int slow = 0, rec = 0;
        for (int i = 0; i < count; i++) {
            ReachPolicy.NoPaint n = ReachPolicy.noPaint(200, false, false, slow, rec, shell, answered);
            out.add(n);
            if (n == ReachPolicy.NoPaint.WAIT || n == ReachPolicy.NoPaint.RELOAD) slow++;
            else { rec++; slow = 0; }
        }
        return out;
    }

    @Test
    public void pinnedWindowServedButNeverPaintedLeavesConnectingByItself() {
        java.util.List<ReachPolicy.NoPaint> pin = marks(false, true, 12);
        // A fresh load at the first give-up mark (10 s), the page process rebuilt at the next (20 s): within ~20 s.
        assertEquals(ReachPolicy.NoPaint.RELOAD, pin.get(0));
        assertEquals(ReachPolicy.NoPaint.RECOVER, pin.get(1));
        assertTrue(2 * ReachPolicy.GIVE_UP_MS <= 20_000L);
        // Bounded: MAX_RECOVERIES rebuilds, then it only waits (the box-answers and network tries still run).
        assertEquals(ReachPolicy.MAX_RECOVERIES, java.util.Collections.frequency(pin, ReachPolicy.NoPaint.RECOVER));
        assertEquals(ReachPolicy.NoPaint.WAIT, pin.get(pin.size() - 1));
        assertFalse(pin.contains(ReachPolicy.NoPaint.SAFE_MODE));
        // A page the box hasn't sent yet (held 13 s, PinInstantScenario 1b) still gets the 10 s and 20 s marks to come.
        java.util.List<ReachPolicy.NoPaint> slow = marks(false, false, 4);
        assertEquals(java.util.Arrays.asList(ReachPolicy.NoPaint.WAIT, ReachPolicy.NoPaint.WAIT,
                ReachPolicy.NoPaint.RELOAD, ReachPolicy.NoPaint.RECOVER), slow);
        // The main shell is unchanged: one more mark, recover, then safe mode; it never uses RELOAD.
        java.util.List<ReachPolicy.NoPaint> shell = marks(true, false, 4);
        assertEquals(shell, marks(true, true, 4));
        assertEquals(java.util.Arrays.asList(ReachPolicy.NoPaint.WAIT, ReachPolicy.NoPaint.RECOVER,
                ReachPolicy.NoPaint.WAIT, ReachPolicy.NoPaint.SAFE_MODE), shell);
        for (int marks = 0; marks < 3; marks++) for (int rec = 0; rec <= ReachPolicy.MAX_RECOVERIES; rec++)
            for (boolean hung : new boolean[]{ false, true }) for (boolean failed : new boolean[]{ false, true })
                for (boolean answered : new boolean[]{ false, true })
                    assertFalse(ReachPolicy.noPaint(200, hung, failed, marks, rec, true, answered) == ReachPolicy.NoPaint.RELOAD);
    }

    @Test
    public void pinnedWindowTriesAgainTheMomentTheBoxIsBack() {
        // The box answers after no answer, page not painted: a fresh load now (pinned windows only).
        assertTrue(ReachPolicy.freshOnAnswer(true, false, -1, 200, true));
        assertTrue(ReachPolicy.freshOnAnswer(true, false, -1, 401, true));
        assertFalse(ReachPolicy.freshOnAnswer(true, false, 0, 200, true));   // first answer: only slow, the marks decide
        assertFalse(ReachPolicy.freshOnAnswer(true, false, 200, 200, true)); // already answering: no loop
        assertFalse(ReachPolicy.freshOnAnswer(true, false, -1, -1, true));
        assertFalse(ReachPolicy.freshOnAnswer(true, false, -1, 502, true));
        assertFalse(ReachPolicy.freshOnAnswer(true, true, -1, 200, true));   // painted
        assertFalse(ReachPolicy.freshOnAnswer(false, false, -1, 200, true)); // main shell unchanged
        assertFalse(ReachPolicy.freshOnAnswer(true, false, -1, 200, false)); // a load begun after the outage: no restart
        // Asked every 1.5 s while the box is quiet, so the page loads within ~5 s of the box answering.
        assertEquals(ReachPolicy.HEALTH_POLL_QUIET_MS, ReachPolicy.healthPollMs(true, false, -1));
        assertTrue(ReachPolicy.HEALTH_POLL_QUIET_MS < ReachPolicy.HEALTH_POLL_MS);
        assertEquals(ReachPolicy.HEALTH_POLL_MS, ReachPolicy.healthPollMs(true, false, 200));
        assertEquals(ReachPolicy.HEALTH_POLL_MS, ReachPolicy.healthPollMs(false, false, -1));
        assertEquals(ReachPolicy.HEALTH_POLL_MS, ReachPolicy.healthPollMs(true, true, -1));
        // A real network change with a route to the box, for a load that began before it: a fresh load.
        assertTrue(ReachPolicy.freshOnNetChange(true, false, true, Why.NOT_ANSWERING, 30_000L));
        assertFalse(ReachPolicy.freshOnNetChange(true, false, false, Why.NOT_ANSWERING, 30_000L)); // signal-strength noise
        assertFalse(ReachPolicy.freshOnNetChange(true, false, true, Why.NO_NETWORK, 30_000L));
        assertFalse(ReachPolicy.freshOnNetChange(true, false, true, Why.TAILSCALE_OFF, 30_000L));   // the guide's own rules
        assertFalse(ReachPolicy.freshOnNetChange(true, false, true, Why.NOT_ANSWERING, 300L));      // a load that just began
        assertFalse(ReachPolicy.freshOnNetChange(true, true, true, Why.NOT_ANSWERING, 30_000L));
        assertFalse(ReachPolicy.freshOnNetChange(false, false, true, Why.NOT_ANSWERING, 30_000L));
    }

    @Test
    public void reachEventsNameTheWindowNeverAUrl() {
        assertEquals("main", ReachPolicy.windowKind(false, "messenger"));
        assertEquals("app-session:messenger", ReachPolicy.windowKind(true, "messenger"));
        assertEquals("app-session:other", ReachPolicy.windowKind(true, null));
        assertEquals("app-session:other", ReachPolicy.windowKind(true, "https://box.example/x?y"));
    }

    @Test
    public void onlyAFailedHealthCheckShowsTheGuide() {
        // Health fails (no answer, or the gateway's own 5xx) with the VPN on: the can't-reach screen / guide as today.
        for (int health : new int[]{ -1, 500, 502, 503 })
            for (boolean hung : new boolean[]{ false, true })
                assertEquals(ReachPolicy.NoPaint.CANT_REACH, ReachPolicy.noPaint(health, hung, false, 0, 0, true));
        assertEquals(ReachPolicy.NoPaint.CANT_REACH, ReachPolicy.noPaint(-1, false, true, 0, 0, false));
        assertTrue(ReachPolicy.boxAnswers(200));
        assertFalse(ReachPolicy.boxAnswers(-1));
        assertFalse(ReachPolicy.boxAnswers(502));
    }

    @Test
    public void aStuckPageProcessIsEnded() {
        assertTrue("before a paint at once", ReachPolicy.endUnresponsive(false, 0));
        assertFalse("after a paint, a short stall is left alone", ReachPolicy.endUnresponsive(true, 5_000));
        assertTrue("after a paint, ended once stuck for the limit", ReachPolicy.endUnresponsive(true, ReachPolicy.HUNG_AFTER_PAINT_MS));
        // The whole climb fits the issue's ~15 s: two probes and answers, plus the loads.
        assertTrue(2 * (ReachPolicy.HANG_PROBE_MS + ReachPolicy.HANG_ANSWER_MS) <= 11_000L);
    }

    @Test
    public void aShellThatHangsAgainRightAfterItPaintsOpensSafeMode() {
        assertFalse("the first hang after a paint: a normal rebuild", ReachPolicy.safeAfterHang(-1));
        assertTrue("hung again a minute later: safe mode", ReachPolicy.safeAfterHang(60_000));
        assertTrue(ReachPolicy.safeAfterHang(0));
        assertFalse("long after: a new freeze, a normal rebuild", ReachPolicy.safeAfterHang(ReachPolicy.HANG_AGAIN_MS));
    }

    /* Wizard-ux issue 2347: a page that froze in a tap's own script, with the box answering, is rebuilt by the app's own
     * check after the tap, not only on Android's unresponsive reports. */
    @Test
    public void aPageFrozenAfterATapIsRebuilt() {
        long limit = ReachPolicy.HUNG_AFTER_PAINT_MS;
        assertEquals("silent for the limit after a paint, app in front: rebuilt",
                ReachPolicy.TouchProbe.REBUILD, ReachPolicy.touchProbe(false, true, true, limit, false));
        assertEquals("not silent long enough yet: asked again",
                ReachPolicy.TouchProbe.AGAIN, ReachPolicy.touchProbe(false, true, true, limit - 1, false));
        assertEquals("the first check of a series: asked", ReachPolicy.TouchProbe.AGAIN, ReachPolicy.touchProbe(false, true, true, 0, false));
        assertEquals("the page answered: stop", ReachPolicy.TouchProbe.STOP, ReachPolicy.touchProbe(true, true, true, limit * 3, false));
        assertEquals("the app left the front: stop", ReachPolicy.TouchProbe.STOP, ReachPolicy.touchProbe(false, true, false, limit * 3, false));
        assertEquals("no painted page (a load is under way; the no-paint rules own it): stop",
                ReachPolicy.TouchProbe.STOP, ReachPolicy.touchProbe(false, false, true, limit * 3, false));
        assertEquals("a confirm the owner is reading holds the script: never rebuilt, asked again",
                ReachPolicy.TouchProbe.AGAIN, ReachPolicy.touchProbe(false, true, true, limit * 30, true));
        // From the tap to the rebuild: the first check, then checks until silent for the limit, plus one interval.
        long worst = ReachPolicy.TOUCH_PROBE_AFTER_MS + limit + ReachPolicy.TOUCH_PROBE_EVERY_MS;
        assertTrue("a frozen page is rebuilt within about 15 s of the tap (" + worst + " ms)", worst <= 15_000L);
    }

    @Test
    public void safeModeIsTheShellWithSafeOne() {
        assertEquals("https://w.example/wizard-os-home/?safe=1", ReachPolicy.recoveryUrl("https://w.example/wizard-os-home/", true));
        assertEquals("https://w.example/wizard-os-home/?open=wizard-music&safe=1", ReachPolicy.recoveryUrl("https://w.example/wizard-os-home/?open=wizard-music", true));
        assertEquals("https://w.example/wizard-os-home/?safe=1", ReachPolicy.recoveryUrl("https://w.example/wizard-os-home/#settings", true));
        assertEquals("https://w.example/wizard-os-home/?safe=1", ReachPolicy.recoveryUrl("https://w.example/wizard-os-home/?safe=1", true));
        assertEquals("https://w.example/wizard-os-home/", ReachPolicy.recoveryUrl("https://w.example/wizard-os-home/", false));
    }

    /** Wizard-ux issue 3463: safe mode is one load; a retry or a recreated window opens the normal shell. */
    @Test
    public void safeModeLastsForOneLoad() {
        assertEquals("https://w.example/wizard-os-home/", ReachPolicy.withoutSafe("https://w.example/wizard-os-home/?safe=1"));
        assertEquals("https://w.example/wizard-os-home/?open=wizard-music", ReachPolicy.withoutSafe("https://w.example/wizard-os-home/?open=wizard-music&safe=1"));
        assertEquals("https://w.example/wizard-os-home/?open=wizard-music#x", ReachPolicy.withoutSafe("https://w.example/wizard-os-home/?safe=1&open=wizard-music#x"));
        assertEquals("https://w.example/wizard-os-home/#settings", ReachPolicy.withoutSafe("https://w.example/wizard-os-home/?safe=1#settings"));
        for (String normal : new String[] { null, "https://w.example/wizard-os-home/", "https://w.example/wizard-os-home/?safe=10", "https://w.example/wizard-os-home/?unsafe=1", "https://w.example/wizard-os-home/#?safe=1" }) {
            assertFalse(String.valueOf(normal), ReachPolicy.isSafeUrl(normal));
            assertEquals(normal, ReachPolicy.withoutSafe(normal));
        }
    }
}
