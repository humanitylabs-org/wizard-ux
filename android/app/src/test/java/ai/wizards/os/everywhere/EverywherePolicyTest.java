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
