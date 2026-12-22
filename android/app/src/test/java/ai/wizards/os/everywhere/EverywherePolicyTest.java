package ai.wizards.os.everywhere;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class EverywherePolicyTest {
    /** wizard-os#649: the floating orb wears the app orb's skin; only a plain id and skins.js's filter shape get through. */
    @Test public void orbLookIsTheSkinOrNebula() {
        assertEquals("{\"skin\":\"ember\",\"filter\":\"hue-rotate(115.0deg) saturate(1.150) brightness(1.050)\"}",
                EverywherePolicy.look("ember", "hue-rotate(115.0deg) saturate(1.150) brightness(1.050)"));
        assertEquals("{\"skin\":\"grove\",\"filter\":\"hue-rotate(-160.0deg) saturate(0.850) brightness(1.080)\"}",
                EverywherePolicy.look("grove", " hue-rotate(-160.0deg) saturate(0.850) brightness(1.080) "));
        assertEquals("{\"skin\":\"nebula\",\"filter\":\"none\"}", EverywherePolicy.look("nebula", ""));
        assertEquals("{\"skin\":\"landscapes-light\",\"filter\":\"none\"}", EverywherePolicy.look("landscapes-light", "url(x)"));
        assertEquals(EverywherePolicy.DEFAULT_LOOK, EverywherePolicy.look(null, null));
        assertEquals(EverywherePolicy.DEFAULT_LOOK, EverywherePolicy.look("x\"});alert(1);({", "none"));
        assertEquals("{\"skin\":\"ember\",\"filter\":\"none\"}",
                EverywherePolicy.look("ember", "hue-rotate(1deg) saturate(1) brightness(1)\"});alert(1"));
    }

    /** wizard-ux#2317: the native picture orb behind the page wears the page disc's CSS filter as a colour matrix. */
    @Test public void pictureOrbWearsTheSkinFilter() {
        assertEquals(null, EverywherePolicy.orbFilterMatrix("none"));
        assertEquals(null, EverywherePolicy.orbFilterMatrix("url(x)"));
        assertEquals(null, EverywherePolicy.orbFilterMatrix(null));
        float[] id = EverywherePolicy.orbFilterMatrix("hue-rotate(0.0deg) saturate(1.000) brightness(1.000)");
        assertArrayEquals(new float[] {1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0}, id, 1e-3f);
        float[] grey = EverywherePolicy.orbFilterMatrix("hue-rotate(0.0deg) saturate(0.000) brightness(2.000)");
        for (int r = 0; r < 3; r++) {   // saturate(0) is luminance; brightness(2) doubles it
            assertEquals(0.426f, grey[r * 5], 1e-3f);
            assertEquals(1.430f, grey[r * 5 + 1], 1e-3f);
            assertEquals(0.144f, grey[r * 5 + 2], 1e-3f);
        }
        // A hue turn keeps grey grey: every row still sums to 1 (white stays white).
        float[] ember = EverywherePolicy.orbFilterMatrix("hue-rotate(115.0deg) saturate(1.150) brightness(1.050)");
        for (int r = 0; r < 3; r++) assertEquals(1.05f, ember[r * 5] + ember[r * 5 + 1] + ember[r * 5 + 2], 1e-3f);
        assertEquals(1f, ember[18], 0f);
    }

    @Test public void hiddenWhileWizardOsIsInFront() {
        assertFalse(EverywherePolicy.bubbleVisible(true, true, true));
        assertTrue(EverywherePolicy.bubbleVisible(true, true, false));
    }

    @Test public void hiddenWhenOffOrNotAllowed() {
        assertFalse(EverywherePolicy.bubbleVisible(false, true, false));
        assertFalse(EverywherePolicy.bubbleVisible(true, false, false));
    }

    @Test public void retriesTransientFailuresOnTheWebSchedule() {
        assertEquals(2000, EverywherePolicy.nextDelay(1, 0));
        assertEquals(5000, EverywherePolicy.nextDelay(2, 502));
        assertEquals(60000, EverywherePolicy.nextDelay(5, 503));
        assertEquals(-1, EverywherePolicy.nextDelay(6, 503));
        assertEquals(-1, EverywherePolicy.nextDelay(EverywherePolicy.AUTO_TRIES, 0));
        assertEquals(15000, EverywherePolicy.nextDelay(3, 429));
    }

    @Test public void stopsAtOnceOnHumanErrors() {
        assertEquals(-1, EverywherePolicy.nextDelay(1, 403));
        assertEquals(-1, EverywherePolicy.nextDelay(1, 400));
        assertEquals(-1, EverywherePolicy.nextDelay(1, 413));
    }

    @Test public void reasonsReadLikeTheApp() {
        assertEquals("Couldn’t reach Wizard", EverywherePolicy.reason(0, "x"));
        assertEquals("Wizard sign-in needed", EverywherePolicy.reason(403, ""));
        assertEquals("Wizard was unavailable (502)", EverywherePolicy.reason(502, ""));
        assertEquals("Wizard refused it (422)", EverywherePolicy.reason(422, ""));
    }

    @Test public void dragStaysOnScreenAndSnapsToTheNearerEdge() {
        assertArrayEquals(new int[]{10, 10}, EverywherePolicy.clamp(-500, -500, 100, 1080, 2400, 10));
        assertArrayEquals(new int[]{970, 2290}, EverywherePolicy.clamp(5000, 5000, 100, 1080, 2400, 10));
        assertArrayEquals(new int[]{10, 700}, EverywherePolicy.snap(300, 700, 100, 1080, 2400, 10));
        assertArrayEquals(new int[]{970, 700}, EverywherePolicy.snap(700, 700, 100, 1080, 2400, 10));
    }

    /** Issue 3199: a flush portrait spot moved to landscape stays flush on its side at the same height fraction. */
    @Test public void rotationKeepsTheSideAndTheHeightFraction() {
        // Portrait 1080x2400, orb 150, margin 20: bottom-right corner (x 910, y 1530) on a 2400x1080 landscape screen.
        int[] p = EverywherePolicy.remap(910, 1530, 150, 1080, 2400, 2400, 1080, 20);
        assertEquals("flush right, not bottom centre", 2400 - 150 - 20, p[0]);
        assertEquals(20 + Math.round(1510 * (890f / 2210)), p[1]);
        assertTrue("lower part of the screen", p[1] > 1080 / 2);
        // Left edge mid-height stays flush left, about mid-height.
        int[] l = EverywherePolicy.remap(20, 1125, 150, 1080, 2400, 2400, 1080, 20);
        assertEquals(20, l[0]);
        assertTrue(Math.abs(l[1] + 75 - 540) < 10);
        // Off an edge (over a keyboard), x keeps its fraction of the free width.
        int[] m = EverywherePolicy.remap(465, 400, 150, 1080, 2400, 2400, 1080, 20);
        assertEquals(20 + Math.round(445 * (2210f / 890)), m[0]);
        assertEquals("", EverywherePolicy.shape(1080, 2400));
        assertEquals("l", EverywherePolicy.shape(2400, 1080));
    }

    /** Issue 3199: each screen shape keeps its own spot; a landscape trip or drag never moves the portrait spot. */
    @Test public void eachScreenShapeKeepsItsOwnSpot() {
        java.util.Map<String, Object> saved = new java.util.HashMap<>();
        assertEquals(null, EverywherePolicy.spotFor(saved, "", 1080, 2400, 150, 20));
        // A spot saved before 3199 (pixels, no size) is a portrait spot: exact in portrait, flush right in landscape.
        saved.put("x", 910); saved.put("y", 1530);
        assertArrayEquals(new int[]{910, 1530}, EverywherePolicy.spotFor(saved, "", 1080, 2400, 150, 20));
        int[] land = EverywherePolicy.spotFor(saved, "", 2400, 1080, 150, 20);
        assertEquals(2230, land[0]);
        assertTrue(land[1] > 540);
        // James drags in landscape: saved under "l" with its screen size; portrait still reads its own spot exactly.
        saved.put("lx", 20); saved.put("ly", 100); saved.put("lw", 2400); saved.put("lh", 1080);
        assertArrayEquals(new int[]{20, 100}, EverywherePolicy.spotFor(saved, "", 2400, 1080, 150, 20));
        assertArrayEquals(new int[]{910, 1530}, EverywherePolicy.spotFor(saved, "", 1080, 2400, 150, 20));
        // Split screen (another size, same shape): the spot is moved to that screen, still flush on its side.
        saved.put("w", 1080); saved.put("h", 2400);
        int[] split = EverywherePolicy.spotFor(saved, "", 1080, 1200, 150, 20);
        assertEquals(910, split[0]);
        assertTrue(split[1] > 600 && split[1] <= 1200 - 150 - 20);
        // The keyboard spot has its own keys per shape and is never snapped (it may sit on the keys).
        assertEquals(null, EverywherePolicy.spotFor(saved, "kb", 1080, 2400, 150, 20));
        saved.put("kbx", 465); saved.put("kby", 1900); saved.put("kbw", 1080); saved.put("kbh", 2400);
        assertArrayEquals(new int[]{465, 1900}, EverywherePolicy.spotFor(saved, "kb", 1080, 2400, 150, 20));
        int[] kbl = EverywherePolicy.spotFor(saved, "kb", 2400, 1080, 150, 20);
        assertTrue(kbl[0] > 20 && kbl[0] < 2230);
        assertArrayEquals(new int[]{465, 1900}, EverywherePolicy.spotFor(saved, "kb", 1080, 2400, 150, 20));
    }

    @Test public void defaultsToBottomRight() {
        int[] p = EverywherePolicy.defaultPosition(150, 1080, 2400, 20);
        assertEquals(1080 - 150 - 20, p[0]);
        assertTrue(p[1] > 2400 / 2);
        assertTrue("clear of the dock and search bar", p[1] + 150 < 2400 - 400);
    }

    @Test public void clipsLongText() {
        assertEquals("abc", EverywherePolicy.clip("  abc ", 10));
        assertEquals("abcd…", EverywherePolicy.clip("abcdefghij", 5));
    }

    /** Issue 2351: a slow page load is waited for, never thrown away, and a quiet page is nudged before a rebuild. */
    @Test public void guardWaitsForASlowPageInsteadOfGivingUpOnTheLiveOrb() {
        assertEquals(EverywherePolicy.Guard.OK, EverywherePolicy.guard(true, true, 3000, false));
        assertEquals(EverywherePolicy.Guard.WAIT, EverywherePolicy.guard(false, false, 3000, false));
        assertEquals(EverywherePolicy.Guard.WAIT, EverywherePolicy.guard(false, false, 9000, false));
        assertEquals(EverywherePolicy.Guard.REBUILD, EverywherePolicy.guard(false, false, EverywherePolicy.LOAD_WAIT_MS, false));
        assertEquals(EverywherePolicy.Guard.NUDGE, EverywherePolicy.guard(true, false, 3000, false));
        assertEquals(EverywherePolicy.Guard.REBUILD, EverywherePolicy.guard(true, false, 6000, true));
    }

    @Test public void theMicShowsInJamesFiveSkins() {
        assertTrue(EverywherePolicy.micSkin(null));
        assertTrue(EverywherePolicy.micSkin(EverywherePolicy.DEFAULT_LOOK));
        assertTrue(EverywherePolicy.micSkin(EverywherePolicy.look("ember", "none")));
        assertFalse(EverywherePolicy.micSkin(EverywherePolicy.look("obsidian", "none")));
    }
}
