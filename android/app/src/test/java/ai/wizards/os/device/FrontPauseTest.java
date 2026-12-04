package ai.wizards.os.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** wizard-ux issue 2333: the reply watcher (5 s young reads), unread badge (45 s) and app-notification reader (30 s)
 *  read nothing while WizardOS is in front, and leaving resumes each at once, then at its own interval. */
public class FrontPauseTest {
    static final long[] LOOPS = {5_000, 45_000, 30_000};

    @Test
    public void inFrontNoLoopReadsOrWakes() {
        assertFalse("no read while the shell is on screen", FrontPause.reads(true));
        for (long ms : LOOPS) assertEquals("the loop stops instead of waking every " + ms + " ms", -1, FrontPause.next(true, ms));
    }

    @Test
    public void goingToTheBackgroundResumesWithinOneInterval() {
        assertTrue(FrontPause.reads(false));
        assertEquals("the first read after leaving runs at once", 0, FrontPause.CATCH_UP_MS);
        for (long ms : LOOPS) {
            long next = FrontPause.next(false, ms);
            assertTrue("then every " + ms + " ms as before", next == ms);
        }
    }
}
