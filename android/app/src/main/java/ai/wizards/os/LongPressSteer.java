package ai.wizards.os;

/**
 * Pure rules (unit-tested on the JVM) for keeping the long-pressed word in a long-press drag selection
 * (wizard-ux issue 3018).
 *
 * Chrome's long-press drag (ui/touch_selection LongPressDragSelector) takes the first move after the word is selected as
 * its anchor, and the first move past the tap slop from there picks which end of the word it moves: the end the finger
 * heads to (up or down when the move is mostly vertical). The other end stays put for the rest of the drag. A finger
 * that rolls a few pixels the other way first, or drifts up while heading right, makes Chrome move the wrong end, so
 * the selection runs from the word's far edge and the pressed word drops out.
 *
 * So once a press has become a long-press, its moves are held back until the finger is clearly on its way (STEER_AT
 * touch slops from where it went down). Then Chrome gets one move at the press point (its anchor) and one move straight
 * in the direction the finger really went, before the real move: Chrome picks the end of the word the finger is
 * heading to and keeps the pressed word. A press that selected nothing is let go unchanged.
 */
public final class LongPressSteer {
    /** What to do with a move: hand it on, hold it back, or hand on {@link #points()} first and then the move. */
    public static final int PASS = 0, HOLD = 1, STEER = 2;
    /** How far (in touch slops) the finger goes from the press before its direction is taken. */
    public static final float STEER_AT = 3f;
    /** How steep (in touch slops of up/down travel at the decision) a move counts as heading to another line. */
    public static final float LINE_AT = 1.5f;
    /** A held press that has selected nothing after this long is let go (e.g. a press on a handle held still). */
    public static final long NO_SELECTION_MS = 300;

    private static final int IDLE = 0, PRESS = 1, HELD = 2, OFF = 3;
    private final float slop;
    private final long longPressMs;
    private int st = IDLE;
    private float x0, y0;
    private long t0, heldAt;
    private final float[] pts = new float[4];

    public LongPressSteer(float touchSlopPx, long longPressMs) {
        this.slop = Math.max(1f, touchSlopPx);
        this.longPressMs = longPressMs;
    }

    public void down(float x, float y, long t) { st = PRESS; x0 = x; y0 = y; t0 = t; }

    /** A second finger, a lift or a cancel: nothing more to steer in this touch. */
    public void end() { st = IDLE; }

    public void off() { if (st != IDLE) st = OFF; }

    public boolean holding() { return st == HELD; }

    /**
     * A move of the only finger at (x, y), time t. selected: the page's text was selected after this press went down.
     * Returns PASS, HOLD or STEER (then {@link #points()} holds the anchor and the steering move, in that order).
     */
    public int move(float x, float y, long t, int pointers, boolean selected) {
        if (pointers > 1) { off(); return PASS; }
        float dx = x - x0, dy = y - y0;
        double d = Math.hypot(dx, dy);
        if (st == PRESS) {
            if (t - t0 >= longPressMs) { st = HELD; heldAt = t; }
            else { if (d > slop) st = OFF; return PASS; }
        }
        if (st != HELD) return PASS;
        if (!selected) {
            if (t - heldAt >= NO_SELECTION_MS) { st = OFF; return PASS; }
            return HOLD;
        }
        if (d < STEER_AT * slop) return HOLD;
        st = OFF;
        float step = LINE_AT * slop;
        pts[0] = x0; pts[1] = y0;
        // Just past Chrome's tap slop, as its own first move would be: Chrome keeps the end it moves this far ahead of
        // the finger, so the drag reaches as far as it does without steering.
        if (Math.abs(dy) >= step) { // heading to another line: straight up or down from the press
            pts[2] = x0; pts[3] = y0 + (dy > 0 ? step : -step);
        } else { // along the line: straight left or right from the press
            pts[2] = x0 + (dx > 0 ? step : -step); pts[3] = y0;
        }
        return STEER;
    }

    /** After STEER: {anchor x, anchor y, steer x, steer y}. */
    public float[] points() { return pts.clone(); }
}
