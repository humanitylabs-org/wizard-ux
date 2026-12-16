package ai.wizards.os;

import static org.junit.Assert.*;

import org.junit.Test;

/** wizard-ux issue 3018: the rules that keep the long-pressed word in a long-press drag. */
public class LongPressSteerTest {
    private static final float SLOP = 20f; // px
    private static final long LP = 400;
    private static final float STEP = LongPressSteer.LINE_AT * SLOP;

    private static LongPressSteer pressed() {
        LongPressSteer s = held();
        s.lines(false, false); // a word in mid-line
        return s;
    }

    private static LongPressSteer held() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        assertEquals(LongPressSteer.PASS, s.move(502, 300, 1100, 1, false, false)); // before the long-press: as is
        assertEquals(LongPressSteer.HOLD, s.move(500, 300, 1500, 1, true, true));
        return s;
    }

    /** Chrome's drag position for a finger at (x, y): shifted finger + (moved end - steering move), as Chrome's offset. */
    private static float[] dragged(LongPressSteer s, float x, float y) {
        float[] p = s.points(), d = s.shift();
        return new float[] { x + d[0] - p[2], y + d[1] - p[3] };
    }

    @Test public void aWobbleTheOtherWayIsHeldBackAndChromeIsToldForwardByAStraightDownMove() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(470, 296, 1520, 1, true, true)); // rolls 30 px left first
        assertEquals(LongPressSteer.HOLD, s.move(540, 298, 1600, 1, true, true));
        assertEquals(LongPressSteer.STEER, s.move(570, 298, 1620, 1, true, true)); // then clearly right
        assertArrayEquals(new float[] { 500, 300, 500, 300 + STEP }, s.points(), 0.01f);
        // The moved end then follows the finger as Chrome's own straight drag would (first move just past its slop).
        assertArrayEquals(new float[] { 600 - (500 + STEP), 298 - 300 }, dragged(s, 600, 298), 0.01f);
        assertEquals(LongPressSteer.PASS, s.move(600, 298, 1640, 1, true, true)); // the rest of the drag is handed on
    }

    @Test public void backwardWithAnUpwardDriftIsToldBackwardByAStraightUpMove() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.STEER, s.move(438, 290, 1600, 1, true, true));
        assertArrayEquals(new float[] { 500, 300, 500, 300 - STEP }, s.points(), 0.01f);
        assertArrayEquals(new float[] { 400 - (500 - STEP), 290 - 300 }, dragged(s, 400, 290), 0.01f);
    }

    @Test public void downLeftToTheNextLineWaitsForTheLineChangeAndGoesForward() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(440, 310, 1600, 1, true, true)); // left and a little down: unclear
        assertEquals(LongPressSteer.HOLD, s.move(380, 322, 1620, 1, true, true));
        assertEquals(LongPressSteer.STEER, s.move(340, 331, 1640, 1, true, true)); // left the line: forward
        assertArrayEquals(new float[] { 500, 300, 500, 300 + STEP }, s.points(), 0.01f);
        assertArrayEquals(new float[] { 0, 0 }, s.shift(), 0.01f); // straight down is what Chrome's own drag would do
    }

    @Test public void anUpRightDriftThatStaysOnTheLineIsForwardOnceItRunsOn() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(560, 285, 1600, 1, true, true)); // right, a little up: unclear
        assertEquals(LongPressSteer.STEER, s.move(700, 290, 1640, 1, true, true)); // runs on along the line
        assertArrayEquals(new float[] { 500, 300, 500, 300 + STEP }, s.points(), 0.01f);
    }

    @Test public void aShortDragLiftedWhileUnclearStillLands() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(530, 296, 1600, 1, true, true));
        assertEquals(LongPressSteer.STEER, s.lift(530, 296, true, true));
        assertArrayEquals(new float[] { 500, 300, 500, 300 + STEP }, s.points(), 0.01f);
        s = pressed();
        assertEquals(LongPressSteer.PASS, s.lift(505, 300, true, true)); // lifted on the word: the word stays
    }

    @Test public void aSelectionThePageMadeIsSteeredAlongTheWayWithNoShift() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.STEER, s.move(430, 300, 1600, 1, true, false));
        assertArrayEquals(new float[] { 500, 300, 500 - STEP, 300 }, s.points(), 0.01f);
        assertArrayEquals(new float[] { 0, 0 }, s.shift(), 0.01f);
    }

    @Test public void aPressThatSelectedNothingIsLetGo() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        assertEquals(LongPressSteer.HOLD, s.move(500, 300, 1450, 1, false, false));
        assertEquals(LongPressSteer.PASS, s.move(505, 300, 1450 + LongPressSteer.NO_SELECTION_MS, 1, false, false));
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1900, 1, true, true));
        assertArrayEquals(new float[] { 0, 0 }, s.shift(), 0.01f);
    }

    @Test public void tapsScrollsAndSecondFingersPassUntouched() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        assertEquals(LongPressSteer.PASS, s.move(500, 340, 1100, 1, true, true)); // a scroll before the long-press
        assertEquals(LongPressSteer.PASS, s.move(500, 300, 1600, 1, true, true)); // stays a scroll
        assertEquals(LongPressSteer.PASS, s.lift(600, 300, true, true));
        s = pressed();
        assertEquals(LongPressSteer.PASS, s.move(500, 300, 1520, 2, true, true)); // pinch
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1540, 1, true, true));
        s = pressed();
        s.end(); // lifted: nothing more to steer
        assertFalse(s.holding());
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1540, 1, true, true));
    }

    @Test public void leftFromTheLastWordOnALineWaitsForTheLineChange() {
        LongPressSteer s = held();
        assertTrue(s.wantsLines());
        s.asking();
        assertFalse(s.wantsLines());
        assertEquals(LongPressSteer.HOLD, s.move(430, 296, 1560, 1, true, true)); // the page is still measuring
        s.lines(false, true);
        assertEquals(LongPressSteer.HOLD, s.move(430, 296, 1580, 1, true, true)); // left and a little up: may be the next line
        assertEquals(LongPressSteer.STEER, s.move(400, 332, 1600, 1, true, true)); // down to the next line: forward
        assertArrayEquals(new float[] { 500, 300, 500, 300 + STEP }, s.points(), 0.01f);
        s = held();
        s.lines(false, true);
        assertEquals(LongPressSteer.HOLD, s.move(300, 300, 1600, 1, true, true));
        assertEquals(LongPressSteer.STEER, s.move(190, 302, 1620, 1, true, true)); // ran on along the line: backward
        assertArrayEquals(new float[] { 500, 300, 500, 300 - STEP }, s.points(), 0.01f);
        s = held();
        s.lines(true, false);
        assertEquals(LongPressSteer.HOLD, s.move(570, 300, 1600, 1, true, true)); // right from a line's first word
        assertEquals(LongPressSteer.STEER, s.move(640, 270, 1620, 1, true, true)); // up to the line above: backward
        assertArrayEquals(new float[] { 500, 300, 500, 300 - STEP }, s.points(), 0.01f);
    }

    /** A text field (SelectionWebView turns steering off for it): every move passes the moment it comes. */
    @Test public void aPressTurnedOffPassesEveryMove() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        s.off();
        assertEquals(LongPressSteer.PASS, s.move(500, 300, 1500, 1, true, true));
        assertEquals(LongPressSteer.PASS, s.move(520, 300, 1520, 1, true, true));
        assertEquals(LongPressSteer.PASS, s.lift(520, 300, true, true));
        assertArrayEquals(new float[] { 0, 0 }, s.shift(), 0.01f);
    }
}
