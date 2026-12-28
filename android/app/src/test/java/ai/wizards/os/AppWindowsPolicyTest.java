package ai.wizards.os;

import org.junit.Test;
import static org.junit.Assert.*;

/** App windows (wizard-os issue 650): what a link may open and when. */
public class AppWindowsPolicyTest {
    @Test public void appStartAndPagesInsideAnAppAreKept() {
        assertEquals("", AppWindowsPolicy.path(null));
        assertEquals("", AppWindowsPolicy.path(""));
        assertEquals("/wizard-health/", AppWindowsPolicy.path("/wizard-health/"));
        assertEquals("/wizard-health/day?d=2026-11-17#sleep", AppWindowsPolicy.path("/wizard-health/day?d=2026-11-17#sleep"));
        assertEquals("/messenger/chat/a%20b?x=%2F", AppWindowsPolicy.path("/messenger/chat/a%20b?x=%2F")); // encoded only in the query
    }

    @Test public void otherHostsSchemesAndTrickyPathsAreRefused() {
        assertNull(AppWindowsPolicy.path("https://elsewhere.example/app/"));
        assertNull(AppWindowsPolicy.path("//elsewhere.example/app/"));
        assertNull(AppWindowsPolicy.path("javascript:alert(1)"));
        assertNull(AppWindowsPolicy.path("wizard-health/"));
        assertNull(AppWindowsPolicy.path("/app\\..\\wizard-os-home/"));
        assertNull(AppWindowsPolicy.path("/app/%2e%2e/wizard-os-home/"));
        assertNull(AppWindowsPolicy.path("/app/%2F..%2Fx"));
        assertNull(AppWindowsPolicy.path("/app/%252e"));
        assertNull(AppWindowsPolicy.path("/app/../wizard-os-home/"));
        assertNull(AppWindowsPolicy.path("/app/./x"));
        assertNull(AppWindowsPolicy.path("/app/ x"));
        assertNull(AppWindowsPolicy.path("/app/\nx"));
        StringBuilder long_ = new StringBuilder("/app/");
        while (long_.length() <= 2048) long_.append('a');
        assertNull(AppWindowsPolicy.path(long_.toString()));
    }

    @Test public void wizardsOwnPagesStayInTheMainWindow() {
        assertNull(AppWindowsPolicy.path("/wizard-os-home/"));
        assertNull(AppWindowsPolicy.path("/wizard-os-home"));
        assertNull(AppWindowsPolicy.path("/wizard-os-home/?open=wizard-health"));
        assertNull(AppWindowsPolicy.path("/wizard-os-home-next/index.html"));
        assertEquals("/wizard-os-homework/", AppWindowsPolicy.path("/wizard-os-homework/"));
    }

    @Test public void onlyRightAfterATapOrOnceAfterALinkIntent() {
        assertFalse("boot is not a tap", AppWindowsPolicy.admitted(10_000, 0, 0, 0));
        assertTrue(AppWindowsPolicy.admitted(10_000, 9_000, 0, 0));
        assertTrue(AppWindowsPolicy.admitted(10_000, 10_000 - AppWindowsPolicy.TAP_MS, 0, 0));
        assertFalse("a stale tap", AppWindowsPolicy.admitted(10_000, 10_000 - AppWindowsPolicy.TAP_MS - 1, 0, 0));
        assertFalse("a clock going back", AppWindowsPolicy.admitted(10_000, 11_000, 0, 0));
        assertTrue("a notification's link", AppWindowsPolicy.admitted(30_000, 0, 15_000, 0));
        assertFalse(AppWindowsPolicy.admitted(40_000, 0, 15_000, 0));
    }

    @Test public void oneTapOpensOneWindow() {
        assertFalse(AppWindowsPolicy.admitted(10_000, 9_900, 0, 9_950));
        assertTrue(AppWindowsPolicy.admitted(10_000, 9_900, 0, 10_000 - AppWindowsPolicy.REPEAT_MS));
    }

    @Test public void recentsNameIsPlainAndShort() {
        assertEquals("", AppWindowsPolicy.name(null));
        assertEquals("Health", AppWindowsPolicy.name("  Health\n"));
        assertEquals("A B", AppWindowsPolicy.name("A\u0007B"));
        StringBuilder n = new StringBuilder();
        for (int i = 0; i < 100; i++) n.append('x');
        assertEquals(80, AppWindowsPolicy.name(n.toString()).length());
    }

    // wizard-ux issue 2713: an app's icon hands its app to the main Wizard at the shell's own ?open= link, marked
    // "iw" so the page never also asks the native bridge for the app's own window (Codex P1, wizard-ux#2778).
    @Test public void appIconOpensTheMainWizardAtTheShellLink() {
        assertEquals("/wizard-os-home/?open=wizard-music&iw=1", AppWindowsPolicy.inWizardPath("wizard-music"));
        assertNull(AppWindowsPolicy.inWizardPath(null));
        assertNull(AppWindowsPolicy.inWizardPath(""));
        assertNull(AppWindowsPolicy.inWizardPath("a_b"));
        assertNull(AppWindowsPolicy.inWizardPath("../x"));
        assertNull(AppWindowsPolicy.inWizardPath("a&view=settings"));
        StringBuilder long_ = new StringBuilder();
        while (long_.length() <= 64) long_.append('a');
        assertNull(AppWindowsPolicy.inWizardPath(long_.toString()));
    }

    // wizard-ux issue 3161: an icon tap needs no page from the box to open the main Wizard; only a link to a page inside
    // the app keeps the app's own window.
    @Test public void anIconOpensTheMainWizardWithoutAskingTheBox() {
        assertTrue(AppWindowsPolicy.opensInWizard("messenger", ""));
        assertTrue(AppWindowsPolicy.opensInWizard("messenger", null));
        assertFalse(AppWindowsPolicy.opensInWizard("messenger", "/messenger/#chat=1"));
        assertFalse("an id the shell's link doesn't take keeps its window", AppWindowsPolicy.opensInWizard("a_b", ""));
        assertFalse(AppWindowsPolicy.opensInWizard(null, ""));
    }

    // An icon tap's load starts again as soon as the box is back; the main Wizard's own loads keep their rules.
    @Test public void onlyAnIconTapsAddressIsAnIconLink() {
        assertTrue(AppWindowsPolicy.isIconLink("https://box.example" + AppWindowsPolicy.inWizardPath("messenger")));
        assertTrue(AppWindowsPolicy.isIconLink("http://localhost:4321" + AppWindowsPolicy.inWizardPath("qa-pin")));
        assertFalse(AppWindowsPolicy.isIconLink("https://box.example/wizard-os-home/"));
        assertFalse(AppWindowsPolicy.isIconLink("https://box.example/wizard-os-home/?open=messenger"));
        assertFalse(AppWindowsPolicy.isIconLink("https://box.example/wizard-os-home/?app-session=messenger"));
        assertFalse(AppWindowsPolicy.isIconLink(null));
    }
}
