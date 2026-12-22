package ai.wizards.os.everywhere;

/**
 * Pure decisions for Wizard Everywhere, kept free of Android types so they are unit-tested off-device.
 * Retry timing and error wording match the web outbox (web/outbox.js) so both buttons behave the same.
 */
public final class EverywherePolicy {
    /** Same schedule as the web outbox: 2 s, 5 s, 15 s, 30 s, 1 min, 2 min, then it waits for James. */
    static final long[] BACKOFF_MS = {2000, 5000, 15000, 30000, 60000, 120000};
    static final int AUTO_TRIES = BACKOFF_MS.length;

    private EverywherePolicy() {}

    /** The floating orb's look before WizardOS has said which skin it wears: Nebula, the default skin. */
    static final String DEFAULT_LOOK = "{\"skin\":\"nebula\",\"filter\":\"none\"}";
    private static final String SKIN_ID = "[a-z0-9][a-z0-9-]{0,39}";
    private static final String ORB_FILTER =
            "hue-rotate\\(-?\\d{1,3}(\\.\\d{1,3})?deg\\) saturate\\(\\d(\\.\\d{1,3})?\\) brightness\\(\\d(\\.\\d{1,3})?\\)";

    /**
     * The app orb's look as the web shell reports it (wizard-os#649): the skin id and the skin's orb colour filter
     * (web/core/skins.js --sk-orb). The result is pasted into the overlay page as a JS literal, so only a plain skin
     * id and the exact filter shape skins.js writes get through; anything else is Nebula / no filter.
     */
    static String look(String skin, String filter) {
        String s = skin == null ? "" : skin.trim();
        if (!s.matches(SKIN_ID)) return DEFAULT_LOOK;
        String f = filter == null ? "" : filter.trim();
        if (!f.matches(ORB_FILTER)) f = "none";
        return "{\"skin\":\"" + s + "\",\"filter\":\"" + f + "\"}";
    }

    /** The five skins whose orb wears the white mic (everywhere.html .orb-app, orb.js coreTarget). */
    static boolean micSkin(String lookJson) {
        String skin = "nebula";
        try { skin = new org.json.JSONObject(lookJson == null ? DEFAULT_LOOK : lookJson).optString("skin", "nebula"); }
        catch (Exception ignored) { }
        return java.util.Arrays.asList("nebula", "grove", "tide", "ember", "signal").contains(skin);
    }

    /** What the orb guard (issues 2317, 2351) does with the page it checked. */
    enum Guard { OK, WAIT, NUDGE, REBUILD }
    /** A page still loading gets this long before it counts as stalled (a cold WebView on a busy phone takes > 3 s). */
    static final long LOAD_WAIT_MS = 20_000;

    /**
     * Issue 2351: the 0.10.96 guard rebuilt any page not ready 3 s after an attach or wake. A slow load was thrown away
     * and restarted, three times, and then the live orb was given up for good. Now a page that is still loading is
     * waited for, a loaded page with no frame reported is nudged to draw once before it counts as broken, and only a
     * stalled load or a page that still draws nothing is rebuilt.
     */
    static Guard guard(boolean ready, boolean drawn, long loadingMs, boolean nudged) {
        if (ready && drawn) return Guard.OK;
        if (!ready) return loadingMs < LOAD_WAIT_MS ? Guard.WAIT : Guard.REBUILD;
        return nudged ? Guard.REBUILD : Guard.NUDGE;
    }

    private static final java.util.regex.Pattern ORB_FILTER_PARTS = java.util.regex.Pattern.compile(
            "hue-rotate\\((-?[\\d.]+)deg\\) saturate\\(([\\d.]+)\\) brightness\\(([\\d.]+)\\)");

    /**
     * The skin's orb filter (the CSS "hue-rotate(Hdeg) saturate(S) brightness(B)" the page's disc wears) as an
     * Android 4x5 colour matrix, so the native picture orb behind the page (issue 2317) wears the same colour.
     * Filter Effects spec matrices, applied in CSS order (hue, then saturation, then brightness). null: no filter.
     */
    static float[] orbFilterMatrix(String filter) {
        if (filter == null || !filter.trim().matches(ORB_FILTER)) return null;
        java.util.regex.Matcher m = ORB_FILTER_PARTS.matcher(filter.trim());
        if (!m.matches()) return null;
        double a = Math.toRadians(Double.parseDouble(m.group(1))), cos = Math.cos(a), sin = Math.sin(a);
        double sat = Double.parseDouble(m.group(2)), b = Double.parseDouble(m.group(3));
        double[][] hue = {
                {0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928},
                {0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283},
                {0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072}};
        double[][] satM = {
                {0.213 + 0.787 * sat, 0.715 - 0.715 * sat, 0.072 - 0.072 * sat},
                {0.213 - 0.213 * sat, 0.715 + 0.285 * sat, 0.072 - 0.072 * sat},
                {0.213 - 0.213 * sat, 0.715 - 0.715 * sat, 0.072 + 0.928 * sat}};
        float[] out = new float[20];
        for (int r = 0; r < 3; r++) {
            for (int c = 0; c < 3; c++) {
                double v = 0;
                for (int k = 0; k < 3; k++) v += satM[r][k] * hue[k][c];
                out[r * 5 + c] = (float) (v * b);
            }
        }
        out[18] = 1f; // alpha unchanged
        return out;
    }

    /** Network trouble, gateway restarts and overload are retried; anything else needs a human. */
    static boolean transientFailure(int status) {
        return status == 0 || status == 408 || status == 425 || status == 429 || status >= 500;
    }

    /** Delay before the next automatic try after {@code attempts} failures, or -1 when it should stop. */
    static long nextDelay(int attempts, int status) {
        if (!transientFailure(status) || attempts >= AUTO_TRIES) return -1;
        return BACKOFF_MS[Math.max(0, attempts - 1)];
    }

    static String reason(int status, String message) {
        if (status == 0) return "Couldn’t reach Wizard";
        if (status == 403) return "Wizard sign-in needed";
        if (status == 413) return "Too large for Wizard";
        if (status >= 500) return "Wizard was unavailable (" + status + ")";
        return message == null || message.isEmpty() ? "Wizard refused it (" + status + ")" : message;
    }

    /** A stopped floating take owns logical admission until delivery/insertion finishes.
     * The microphone is free; that does not mean the orb is ready for another take. */
    static String processingMode(String source, String state, String text, boolean retryWait) {
        if (!("dictation".equals(source) || "everywhere".equals(source))) return "";
        if (!("waiting".equals(state) || "sending".equals(state))) return "";
        if (retryWait) return "retry";
        return text == null || text.isEmpty() ? "transcribe" : "sending";
    }

    /** The floating button shows only when it is switched on, Android allows it, and WizardOS is not in front. */
    public static boolean bubbleVisible(boolean enabled, boolean overlayAllowed, boolean appInFront) {
        return enabled && overlayAllowed && !appInFront;
    }

    /** 0.9.3: the long-press menu's "Hide orb" hides it (switched on, just out of the way) until WizardOS is opened. */
    public static boolean orbVisible(boolean enabled, boolean overlayAllowed, boolean appInFront, boolean hiddenByUser) {
        return bubbleVisible(enabled, overlayAllowed, appInFront) && !hiddenByUser;
    }

    /**
     * Where the long-press menu goes: beside the orb, on the side facing the middle of the screen, vertically centred
     * on it and kept fully on screen. {@code ocx, ocy} is the orb's centre in screen pixels. Returns the menu's {x, y}.
     */
    static int[] menuSpot(int ocx, int ocy, int orb, int w, int h, int screenW, int screenH, int margin) {
        boolean right = ocx > screenW / 2;
        int x = right ? ocx - orb / 2 - w : ocx + orb / 2;
        x = Math.max(margin, Math.min(screenW - w - margin, x));
        int y = ocy - h / 2;
        y = Math.max(margin * 4, Math.min(screenH - h - margin * 4, y));
        return new int[]{x, y};
    }

    /** Clamp a dragged position on screen. Returns {x, y}. */
    static int[] clamp(int x, int y, int size, int screenW, int screenH, int margin) {
        int maxX = Math.max(margin, screenW - size - margin);
        int maxY = Math.max(margin, screenH - size - margin);
        return new int[]{Math.max(margin, Math.min(maxX, x)), Math.max(margin, Math.min(maxY, y))};
    }

    /** Snap to the nearer side edge after a drag, keeping the height James chose. */
    static int[] snap(int x, int y, int size, int screenW, int screenH, int margin) {
        int[] c = clamp(x, y, size, screenW, screenH, margin);
        int centre = c[0] + size / 2;
        c[0] = centre < screenW / 2 ? margin : Math.max(margin, screenW - size - margin);
        return c;
    }

    /**
     * Issue 3199: a spot saved on one screen shape, moved to another (rotation, split screen). An orb flush on a side
     * edge stays flush on that same side (right stays right), anywhere else keeps its fraction of the free width; the
     * height keeps its fraction of the free height. Returns the orb's {x, y} on the new screen, clamped.
     */
    static int[] remap(int x, int y, int size, int fromW, int fromH, int toW, int toH, int margin) {
        int fromMaxX = Math.max(margin, fromW - size - margin), fromMaxY = Math.max(margin, fromH - size - margin);
        int toMaxX = Math.max(margin, toW - size - margin), toMaxY = Math.max(margin, toH - size - margin);
        int near = Math.max(2, margin); // within this of an edge counts as flush
        int nx;
        if (x <= margin + near) nx = margin;
        else if (x >= fromMaxX - near) nx = toMaxX;
        else nx = margin + Math.round((x - margin) * (float) (toMaxX - margin) / Math.max(1, fromMaxX - margin));
        int ny = margin + Math.round((y - margin) * (float) (toMaxY - margin) / Math.max(1, fromMaxY - margin));
        return clamp(nx, ny, size, toW, toH, margin);
    }

    /** Which saved spot a screen of this size uses (issue 3199): "" portrait (the pre-3199 keys), "l" landscape. */
    static String shape(int screenW, int screenH) {
        return screenW > screenH ? "l" : "";
    }

    /**
     * Issue 3199: the orb top-left James saved in {@code slot} ("" or "kb") for a screen of this size, or null when he
     * never moved it there. {@code saved} is the orb's prefs: each shape (portrait {@code slot}, landscape
     * {@code slot + "l"}) keeps its own spot {@code x, y} with the screen size it was saved on ({@code w, h}), so a
     * trip to landscape never moves the portrait spot. A shape with no spot yet starts from the other shape's spot
     * moved to this screen ({@link #remap}); a spot saved on another size (split screen) is moved the same way. Spots
     * saved before 3199 carry no size and are read as portrait spots of the same display.
     */
    static int[] spotFor(java.util.Map<String, ?> saved, String slot, int screenW, int screenH, int size, int margin) {
        String here = slot + shape(screenW, screenH);
        for (String k : new String[]{here, here.equals(slot) ? slot + "l" : slot}) {
            Integer x = savedInt(saved, k + "x"), y = savedInt(saved, k + "y");
            if (x == null || y == null) continue;
            Integer w = savedInt(saved, k + "w"), h = savedInt(saved, k + "h");
            int fw, fh;
            if (w != null && h != null && w > 0 && h > 0) { fw = w; fh = h; }
            else { // pre-3199 pixel spot: this key's shape of the same display
                int lo = Math.min(screenW, screenH), hi = Math.max(screenW, screenH);
                boolean land = !k.equals(slot);
                fw = land ? hi : lo; fh = land ? lo : hi;
            }
            if (fw == screenW && fh == screenH) return new int[]{x, y};
            int[] q = remap(x, y, size, fw, fh, screenW, screenH, margin);
            return slot.isEmpty() ? snap(q[0], q[1], size, screenW, screenH, margin) : q; // off the keyboard it sits on an edge
        }
        return null;
    }

    private static Integer savedInt(java.util.Map<String, ?> saved, String key) {
        Object v = saved == null ? null : saved.get(key);
        return v instanceof Integer ? (Integer) v : null;
    }

    /** Default: lower right, above the dock and search bar, like Archimedes Anywhere. */
    static int[] defaultPosition(int size, int screenW, int screenH, int margin) {
        return snap(screenW, Math.round(screenH * 0.70f) - size / 2, size, screenW, screenH, margin);
    }

    static String clip(String s, int n) {
        if (s == null) return "";
        String t = s.trim().replaceAll("\\s+", " ");
        return t.length() <= n ? t : t.substring(0, Math.max(0, n - 1)).trim() + "…";
    }
}
