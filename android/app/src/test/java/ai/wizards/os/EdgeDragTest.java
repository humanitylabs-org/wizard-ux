package ai.wizards.os;

import static org.junit.Assert.*;

import org.junit.Test;

/** wizard-ux issue 3178: the band a selection drag is held in, and the edge scroll speed. */
public class EdgeDragTest {
    // What evaluateJavascript hands back for WosSelMenu.band() (an object, as JSON text).
    private static final String BAND = "{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48}";

    @Test public void readsThePagesBand() {
        EdgeDrag b = EdgeDrag.parse(BAND);
        assertNotNull(b);
        assertEquals(120f, b.top, 0); assertEquals(1560f, b.bottom, 0); assertEquals(88f, b.edge, 0); assertEquals(48f, b.max, 0);
        // A quoted string answer reads the same.
        assertNotNull(EdgeDrag.parse("\"" + BAND.replace("\"", "\\\"") + "\""));
    }

    @Test public void noBandWithoutASelection() {
        assertNull(EdgeDrag.parse(null));
        assertNull(EdgeDrag.parse("null"));
        assertNull(EdgeDrag.parse("{\"top\":0,\"bottom\":100,\"edge\":88,\"max\":48}")); // too short for two edges
    }

    @Test public void theFingerChromeSeesStaysInsideTheBand() {
        EdgeDrag b = EdgeDrag.parse(BAND);
        assertEquals(1558f, b.clamp(1800), 0); // over the composer: the band's last line
        assertEquals(122f, b.clamp(10), 0);    // over the header: its first line
        assertEquals(800f, b.clamp(800), 0);   // inside: untouched
    }

    @Test public void scrollsOnlyAtTheEdgesAndFasterDeeper() {
        EdgeDrag b = EdgeDrag.parse(BAND);
        assertEquals(0f, b.speed(800), 0);
        assertTrue(b.speed(1500) > 0);
        assertTrue(b.speed(150) < 0);
        assertTrue(b.speed(1550) > b.speed(1500));
        assertEquals(48f, b.speed(4000), 0); // capped
        assertEquals(-48f, b.speed(-4000), 0);
    }
}
