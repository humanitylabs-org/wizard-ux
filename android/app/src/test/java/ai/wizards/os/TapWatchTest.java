package ai.wizards.os;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

/** Wizard-ux issue 2347, reopened 3 Dec 2026: a page that runs while it ignores touches is told apart and rebuilt. */
public class TapWatchTest {
    @Test public void severalTapsThePageNeverGotMakeItDeaf() {
        assertTrue("three missed taps over 2 s", ReachPolicy.deafPage(3, 2_000, 0));
        assertFalse("two missed taps are not enough", ReachPolicy.deafPage(2, 5_000, 0));
        assertFalse("three in one burst (under DEAF_SPAN_MS) are one try", ReachPolicy.deafPage(3, ReachPolicy.DEAF_SPAN_MS - 1, 0));
        assertTrue("four taps in a row that went nowhere", ReachPolicy.deafPage(0, 0, ReachPolicy.DEAD_TAPS));
        assertFalse("three that went nowhere are not enough", ReachPolicy.deafPage(0, 0, ReachPolicy.DEAD_TAPS - 1));
        assertFalse("a page that got every tap and acted on it", ReachPolicy.deafPage(0, 0, 0));
    }

    @Test public void onlySettledRecentTapsAreAskedAbout() {
        long now = 100_000;
        List<TapWatch.Tap> taps = new ArrayList<>();
        taps.add(new TapWatch.Tap(1, 1, now - ReachPolicy.DEAF_WINDOW_MS - 1)); // too old
        taps.add(new TapWatch.Tap(2, 2, now - 5_000));
        taps.add(new TapWatch.Tap(3, 3, now - ReachPolicy.DEAF_SETTLE_MS));
        taps.add(new TapWatch.Tap(4, 4, now - 10));                             // too fresh
        List<TapWatch.Tap> r = TapWatch.recent(taps, now);
        assertEquals(2, r.size());
        assertEquals(2f, r.get(0).x, 0f);
        String js = TapWatch.ask(taps, now);
        assertTrue(js, js.contains("state([[2,2,5000],[3,3," + ReachPolicy.DEAF_SETTLE_MS + "]])"));
        assertTrue("installs the watcher when the page has none", js.contains("window.__wosTapWatch = W"));
    }

    @Test public void readsThePagesAnswer() {
        String json = "{\"missed\":3,\"span\":2400,\"frames\":1,\"streak\":0,\"dead\":[],\"at\":[\"div.hc-grid\",\"div.hc-grid\",\"button.hc-hit\"],"
                + "\"centre\":[\"div#cover.x\",\"main\"],\"active\":\"body\",\"focus\":false,\"sheet\":\"settings\"}";
        // evaluateJavascript hands a returned string back as a JSON string literal
        String raw = org.json.JSONObject.quote(json);
        TapWatch.Answer a = TapWatch.parse(raw);
        assertEquals(3, a.missed); assertEquals(2400, a.span); assertEquals(1, a.frames);
        assertTrue(a.deaf());
        assertTrue(a.what.toString(), a.what.contains("missed tap at button.hc-hit"));
        assertTrue(a.what.toString(), a.what.contains("centre div#cover.x main"));
        assertTrue(a.what.toString(), a.what.contains("focus body (page not focused)"));
        assertTrue(a.what.toString(), a.what.contains("sheet settings"));
        TapWatch.Answer none = TapWatch.parse("\"\"");
        assertFalse("a page that only just got the watcher says nothing", none.deaf());
        assertFalse(TapWatch.parse(null).deaf());
        assertFalse(TapWatch.parse("1").deaf());
        assertFalse(TapWatch.parse("\"{broken\"").deaf());
    }

    @Test public void aDeafPageIsReportedInWordsTheBoxKeeps() {
        // Wizard-messenger issue 620: the report's first reason line passes the phone's own frame filter unchanged.
        assertEquals(ReachPolicy.DEAF_REPORTED, HangLog.frame(ReachPolicy.DEAF_REPORTED));
        assertTrue(TapWatch.RESET.contains("streak=0"));
    }

    @Test public void theHealthCheckIsAskedInsideTheShellMount() {
        // An owner edge may forward only /wizard-os-home/ to the shell (James's answered the root /shell-health with 404).
        assertEquals("/wizard-os-home/shell-health", PinInstantPolicy.HEALTH_PATH);
    }
}
