package ai.wizards.os;

/**
 * Selecting past the edge (wizard-ux issue 3178): Chrome's own long-press drag and handle drag have no edge scroll,
 * and past the thread's edge the finger is over the pinned header or composer, where Chrome moved the selection's end.
 * The page (web/core/sel-menu.js WosSelMenu.band()) gives the band of the thread the owner sees, in view px; this keeps
 * the finger Chrome sees inside it and says how fast to scroll at its top or bottom. Pure, so it is unit tested.
 */
final class EdgeDrag {
    /** The band (view px): top and bottom of the visible thread, the edge zone's depth and the most px per frame. */
    final float top, bottom, edge, max;

    /** The selection's signature and its scroller's position when the page answered (a handle drag changes only the first). */
    final float sig, st;

    EdgeDrag(float top, float bottom, float edge, float max) { this(top, bottom, edge, max, Float.NaN, Float.NaN); }

    EdgeDrag(float top, float bottom, float edge, float max, float sig, float st) {
        this.top = top; this.bottom = bottom; this.edge = edge; this.max = max; this.sig = sig; this.st = st;
    }

    /** Whether, between the press (this) and now, the selection moved while nothing scrolled: a handle drag. */
    boolean handleDragSince(EdgeDrag now) {
        return now != null && !Float.isNaN(sig) && !Float.isNaN(now.sig) && now.sig != sig && Math.abs(now.st - st) < 1;
    }

    /** From the page's band() answer (JSON text, possibly quoted by evaluateJavascript); null when there is none. */
    static EdgeDrag parse(String v) {
        if (v == null) return null;
        String s = v.trim();
        if (s.startsWith("\"")) s = s.substring(1, s.length() - 1).replace("\\\"", "\"");
        if (!s.startsWith("{")) return null;
        float t = num(s, "top"), b = num(s, "bottom"), e = num(s, "edge"), m = num(s, "max");
        if (Float.isNaN(t) || Float.isNaN(b) || Float.isNaN(e) || Float.isNaN(m) || b - t < 2 * e) return null;
        return new EdgeDrag(t, b, e, m, num(s, "sig"), num(s, "st"));
    }

    /** The selection's two ends from the same answer ("ends":[x1,y1,x2,y2], view px), or null. */
    static float[] ends(String v) {
        if (v == null) return null;
        String s = v.replace("\\\"", "\"");
        int i = s.indexOf("\"ends\":["); if (i < 0) return null;
        int j = s.indexOf(']', i); if (j < 0) return null;
        String[] p = s.substring(i + 8, j).split(",");
        if (p.length != 4) return null;
        float[] out = new float[4];
        try { for (int k = 0; k < 4; k++) out[k] = Float.parseFloat(p[k].trim()); } catch (NumberFormatException x) { return null; }
        return out;
    }

    private static float num(String s, String key) {
        int i = s.indexOf("\"" + key + "\":"); if (i < 0) return Float.NaN;
        int j = i + key.length() + 3, k = j;
        while (k < s.length() && "-0123456789.".indexOf(s.charAt(k)) >= 0) k++;
        try { return Float.parseFloat(s.substring(j, k)); } catch (NumberFormatException x) { return Float.NaN; }
    }

    /** The y Chrome is shown for a finger at y: never past the band (the header or composer). */
    float clamp(float y) {
        return Math.min(bottom - 2, Math.max(top + 2, y));
    }

    /** Px to scroll this frame for a finger at y: negative up, positive down, 0 away from the edges. */
    float speed(float y) {
        float d = y < top + edge ? y - top - edge : y > bottom - edge ? y - bottom + edge : 0;
        if (d == 0) return 0;
        return Math.signum(d) * Math.min(max, 2 + Math.abs(d) * 0.4f);
    }

    /** Whether a touch at (x, y) starts on one of Chrome's selection handles: they hang below the selection's ends. */
    static boolean onHandle(float x, float y, float[] ends, float dp) {
        if (ends == null) return false;
        for (int i = 0; i + 1 < ends.length; i += 2) {
            float dx = Math.abs(x - ends[i]), dy = y - ends[i + 1];
            if (dx <= 36 * dp && dy >= -14 * dp && dy <= 52 * dp) return true;
        }
        return false;
    }
}
