package ai.wizards.os;

/**
 * Pure rules (unit-tested on the JVM) for keeping the long-pressed word in a long-press drag selection
 * (wizard-ux issue 3018).
 *
 * Chrome's long-press drag (ui/touch_selection LongPressDragSelector) takes the first move after the word is selected as
 * its anchor, and the first move past the tap slop from there picks which end of the word it moves for the rest of the
 * drag: mostly up/down, the end above or below; mostly sideways, the end the finger heads to, or the nearer end when
 * both ends lie on one side (a word at the end of a line, whose end sits at the start of the next line). A finger that
 * rolls a few pixels the other way first, drifts up while heading right, or heads down-left to the next line makes
 * Chrome move the wrong end, so the selection runs from the word's far edge and the pressed word drops out.
 *
 * So once a press has become a long-press that selected text, its moves are held back until the finger's way is clear
 * (STEER_AT touch slops from the press; a slant against the way it goes waits until it leaves the line or runs
 * SIDEWAYS_AT slops along it). Then Chrome gets one move at the press point (its anchor) and one move just past its tap
 * slop, straight up for backward or straight down for forward when Chrome made the selection (the one rule Chrome
 * always follows), before the real move. The rest of the touch is shifted by {@link #shift()} so the moved end follows
 * the finger exactly as far as Chrome's own drag would. A press that selected nothing is let go unchanged.
 */
public final class LongPressSteer {
    /** What to do with an event: hand it on (shifted), hold it back, or hand on {@link #points()} first. */
    public static final int PASS = 0, HOLD = 1, STEER = 2;
    /** How far (in touch slops) the finger goes from the press before its way is taken. */
    public static final float STEER_AT = 3f;
    /** Up/down travel (in touch slops) that counts as heading to another line; also the steering move's length. */
    public static final float LINE_AT = 1.5f;
    /** A slant against the sideways way (down-left, up-right) waits for the line change up to this far sideways. */
    public static final float SIDEWAYS_AT = 15f;
    /** Up/down travel under this share of the sideways travel is a straight drag, not a slant. */
    public static final float SLANT = 0.1f;
    /** A held press that has selected nothing after this long is let go (e.g. a press on a handle held still). */
    public static final long NO_SELECTION_MS = 300;

    private static final int IDLE = 0, PRESS = 1, HELD = 2, STEERED = 3, OFF = 4;
    private final float slop;
    private final long longPressMs;
    private int st = IDLE;
    private float x0, y0, sx, sy;
    private boolean linesAsked, linesKnown, lineStart, lineEnd;
    private long t0, heldAt;
    private final float[] pts = new float[4];

    public LongPressSteer(float touchSlopPx, long longPressMs) {
        this.slop = Math.max(1f, touchSlopPx);
        this.longPressMs = longPressMs;
    }

    public void down(float x, float y, long t) { st = PRESS; x0 = x; y0 = y; t0 = t; sx = 0; sy = 0; linesAsked = linesKnown = lineStart = lineEnd = false; }

    /**
     * Where the selected word sits in its line, as the page measured it: first on its line (the text before it ends the
     * line above) or last (the text after it starts the next line). A drag right from a line's first word may be heading
     * up to the line above, and a drag left from a line's last word down to the next one, so those wait for the line.
     */
    public void lines(boolean first, boolean last) { linesKnown = true; lineStart = first; lineEnd = last; }

    /** Whether the page should be asked where the selected word sits in its line (once per touch). */
    public boolean wantsLines() { return st == HELD && !linesAsked && !linesKnown; }

    /** The page has been asked; until it answers, held moves wait (up to NO_SELECTION_MS into the hold). */
    public void asking() { linesAsked = true; }

    /** A lift or a cancel has been handed on: nothing more to steer in this touch. */
    public void end() { st = IDLE; sx = 0; sy = 0; }

    /** A second finger: hand everything on as it comes (a shift already applied stays for this touch). */
    public void off() { if (st != IDLE && st != STEERED) st = OFF; }

    public boolean holding() { return st == HELD; }

    /** Added to every later event of this touch, so Chrome's drag follows the finger as it would without steering. */
    public float[] shift() { return new float[] { sx, sy }; }

    /**
     * A move of the only finger at (x, y), time t. selected: text got selected after this press went down. chrome:
     * Chrome itself made that selection (its long-press), so it is the one dragging. Returns PASS, HOLD or STEER (then
     * {@link #points()} holds the anchor and the steering move, to hand on before this move).
     */
    public int move(float x, float y, long t, int pointers, boolean selected, boolean chrome) {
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
        if (chrome && !linesKnown && t - heldAt < NO_SELECTION_MS) return HOLD; // the page is still measuring the line
        float step = LINE_AT * slop;
        boolean slant = dx * dy < 0 && Math.abs(dy) > SLANT * Math.abs(dx);
        boolean lineTurn = (lineEnd && dx < 0) || (lineStart && dx > 0);
        if ((slant || lineTurn) && Math.abs(dy) < step && Math.abs(dx) < SIDEWAYS_AT * slop) return HOLD;
        return steer(dx, dy, chrome);
    }

    /** The finger lifted at (x, y) while held: steer it if it went past Chrome's tap slop, so the drag still lands. */
    public int lift(float x, float y, boolean selected, boolean chrome) {
        if (st != HELD || !selected) return PASS;
        float dx = x - x0, dy = y - y0;
        if (Math.hypot(dx, dy) <= slop) return PASS;
        return steer(dx, dy, chrome);
    }

    private int steer(float dx, float dy, boolean chrome) {
        st = STEERED;
        float step = LINE_AT * slop;
        boolean lines = Math.abs(dy) >= step;
        int way = (lines ? dy : dx) > 0 ? 1 : -1; // +1 forward, -1 backward
        // Where Chrome's own first move past its tap slop would have been, had the finger gone straight that way.
        float qx = lines ? x0 : x0 + way * step, qy = lines ? y0 + way * step : y0;
        // What Chrome is shown: straight down (forward) or up (backward) when it is the one dragging.
        float px = chrome ? x0 : qx, py = chrome ? y0 + way * step : qy;
        pts[0] = x0; pts[1] = y0; pts[2] = px; pts[3] = py;
        sx = px - qx; sy = py - qy;
        return STEER;
    }

    /** After STEER: {anchor x, anchor y, steer x, steer y}. */
    public float[] points() { return pts.clone(); }
}
