package ai.wizards.os;

import static org.junit.Assert.*;

import org.junit.Test;

/** wizard-ux issue 3018: the rules that keep the long-pressed word in a long-press drag. */
public class LongPressSteerTest {
    private static final float SLOP = 20f; // px
    private static final long LP = 400;

    private static LongPressSteer pressed() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        assertEquals(LongPressSteer.PASS, s.move(502, 300, 1100, 1, false)); // before the long-press: as is
        return s;
    }

    @Test public void aWobbleTheOtherWayIsHeldBackAndChromeIsShownTheRealDirection() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(500, 300, 1500, 1, true));
        assertEquals(LongPressSteer.HOLD, s.move(470, 296, 1520, 1, true)); // rolls 30 px left first
        assertEquals(LongPressSteer.HOLD, s.move(540, 298, 1600, 1, true));
        assertEquals(LongPressSteer.STEER, s.move(570, 296, 1620, 1, true)); // then clearly right
        float[] p = s.points();
        assertArrayEquals(new float[] { 500, 300, 500 + LongPressSteer.LINE_AT * SLOP, 300 }, p, 0.01f); // anchor on the word, then straight right
        assertEquals(LongPressSteer.PASS, s.move(600, 296, 1640, 1, true)); // the rest of the drag as is
    }

    @Test public void backwardWithAnUpwardDriftIsSteeredStraightLeft() {
        LongPressSteer s = pressed();
        s.move(500, 300, 1500, 1, true);
        assertEquals(LongPressSteer.STEER, s.move(442, 283, 1600, 1, true));
        float[] p = s.points();
        assertEquals(500 - LongPressSteer.LINE_AT * SLOP, p[2], 0.01f);
        assertEquals(300, p[3], 0.01f); // no up/down component: Chrome moves the start, not by the drift
        assertTrue(p[2] < p[0] - SLOP);
    }

    @Test public void downToTheNextLineIsSteeredStraightDownEvenWhenGoingLeft() {
        LongPressSteer s = pressed();
        s.move(500, 300, 1500, 1, true);
        assertEquals(LongPressSteer.STEER, s.move(450, 335, 1600, 1, true));
        float[] p = s.points();
        assertEquals(500, p[2], 0.01f);
        assertEquals(300 + LongPressSteer.LINE_AT * SLOP, p[3], 0.01f);
    }

    @Test public void theSteeringMoveIsAlwaysPastChromesTapSlop() {
        LongPressSteer s = pressed();
        s.move(500, 300, 1500, 1, true);
        assertEquals(LongPressSteer.STEER, s.move(520, 240, 1600, 1, true)); // up, a little right
        float[] p = s.points();
        assertEquals(500, p[2], 0.01f);
        assertEquals(300 - LongPressSteer.LINE_AT * SLOP, p[3], 0.01f);
    }

    @Test public void aPressThatSelectedNothingIsLetGo() {
        LongPressSteer s = pressed();
        assertEquals(LongPressSteer.HOLD, s.move(500, 300, 1450, 1, false));
        assertEquals(LongPressSteer.PASS, s.move(505, 300, 1450 + LongPressSteer.NO_SELECTION_MS, 1, false));
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1900, 1, true));
    }

    @Test public void tapsScrollsAndSecondFingersPassUntouched() {
        LongPressSteer s = new LongPressSteer(SLOP, LP);
        s.down(500, 300, 1000);
        assertEquals(LongPressSteer.PASS, s.move(500, 340, 1100, 1, true)); // a scroll before the long-press
        assertEquals(LongPressSteer.PASS, s.move(500, 300, 1600, 1, true)); // stays a scroll
        s = pressed();
        s.move(500, 300, 1500, 1, true);
        assertEquals(LongPressSteer.PASS, s.move(500, 300, 1520, 2, true)); // pinch
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1540, 1, true));
        s = pressed();
        s.move(500, 300, 1500, 1, true);
        s.end(); // lifted on the word: nothing to steer
        assertFalse(s.holding());
        assertEquals(LongPressSteer.PASS, s.move(600, 300, 1540, 1, true));
    }
}
