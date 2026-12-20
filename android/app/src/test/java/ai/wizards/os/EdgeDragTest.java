package ai.wizards.os;

import static org.junit.Assert.*;

import org.junit.Test;

/** wizard-ux issue 3178: the band a selection drag is held in, and the edge scroll speed. */
public class EdgeDragTest {
    // What evaluateJavascript hands back for WosSelMenu.band() (an object, as JSON text).
    private static final String BAND = "{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48,\"ends\":[40,400,900,1200]}";

    @Test public void readsThePagesBand() {
        EdgeDrag b = EdgeDrag.parse(BAND);
        assertNotNull(b);
        assertEquals(120f, b.top, 0); assertEquals(1560f, b.bottom, 0); assertEquals(88f, b.edge, 0); assertEquals(48f, b.max, 0);
        assertArrayEquals(new float[] { 40, 400, 900, 1200 }, EdgeDrag.ends(BAND), 0);
        // A quoted string answer reads the same.
        assertNotNull(EdgeDrag.parse("\"" + BAND.replace("\"", "\\\"") + "\""));
        assertArrayEquals(new float[] { 40, 400, 900, 1200 }, EdgeDrag.ends("\"" + BAND.replace("\"", "\\\"") + "\""), 0);
    }

    @Test public void noBandWithoutASelection() {
        assertNull(EdgeDrag.parse(null));
        assertNull(EdgeDrag.parse("null"));
        assertNull(EdgeDrag.parse("{\"top\":0,\"bottom\":100,\"edge\":88,\"max\":48}")); // too short for two edges
        assertNull(EdgeDrag.ends("{\"top\":1}"));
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

    @Test public void aHandleDragMovesTheSelectionNotTheThread() {
        EdgeDrag press = EdgeDrag.parse("{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48,\"sig\":5000,\"st\":300,\"ends\":[]}");
        assertTrue(press.handleDragSince(EdgeDrag.parse("{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48,\"sig\":5077,\"st\":300}")));
        assertFalse(press.handleDragSince(EdgeDrag.parse("{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48,\"sig\":5000,\"st\":300}"))); // nothing moved
        assertFalse(press.handleDragSince(EdgeDrag.parse("{\"top\":120,\"bottom\":1560,\"edge\":88,\"max\":48,\"sig\":5000,\"st\":900}"))); // a scroll
        assertFalse(press.handleDragSince(null));
        assertFalse(EdgeDrag.parse(BAND).handleDragSince(press)); // no signature
    }

    @Test public void aPressBelowASelectionEndIsOnItsHandle() {
        float[] ends = { 40, 400, 900, 1200 };
        assertTrue(EdgeDrag.onHandle(900, 1240, ends, 2.5f));  // just under the end
        assertTrue(EdgeDrag.onHandle(30, 430, ends, 2.5f));    // just under the start
        assertFalse(EdgeDrag.onHandle(500, 800, ends, 2.5f));  // in the middle of the text
        assertFalse(EdgeDrag.onHandle(900, 1400, ends, 2.5f)); // well below it
        assertFalse(EdgeDrag.onHandle(900, 1240, null, 2.5f));
    }
}
