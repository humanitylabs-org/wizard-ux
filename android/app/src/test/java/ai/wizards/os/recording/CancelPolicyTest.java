package ai.wizards.os.recording;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.Test;

public class CancelPolicyTest {
    // owner-correction: humanitylabs-org/wizard-ux#2577 · 2026-12-08 · "If I cancel a recording and it's shorter than like 20 seconds or something like that, do not automatically save it."
    @Test public void shortCancelIsGone() {
        assertEquals(20_000, CancelPolicy.KEEP_FROM_MS);
        assertFalse(CancelPolicy.keep(3_000, 50_000));
        assertFalse(CancelPolicy.keep(5_000, 80_000));
        assertFalse(CancelPolicy.keep(19_999, 500_000));
    }

    /** One number for every recorder: the web shell's Cancel (web/core/cancelled.js) uses the same 20 s. */
    @Test public void webAndPhoneShareTheCancelThreshold() throws Exception {
        File web = null;
        for (File d = new File("").getAbsoluteFile(); d != null && web == null; d = d.getParentFile()) {
            File f = new File(d, "web/core/cancelled.js");
            if (f.isFile()) web = f;
        }
        assertTrue("web/core/cancelled.js not found above " + new File("").getAbsolutePath(), web != null);
        Matcher m = Pattern.compile("KEEP_FROM_MS\\s*=\\s*(\\d+)").matcher(new String(Files.readAllBytes(web.toPath()), StandardCharsets.UTF_8));
        assertTrue("KEEP_FROM_MS not found in " + web, m.find());
        assertEquals(CancelPolicy.KEEP_FROM_MS, Long.parseLong(m.group(1)));
    }

    @Test public void longCancelIsKept() {
        assertTrue(CancelPolicy.keep(20_000, 120_000));
        assertTrue(CancelPolicy.keep(25_000, 200_000));
        assertTrue(CancelPolicy.keep(6 * 60_000, 3_000_000));
    }

    @Test public void emptyFileIsNotKept() { assertFalse(CancelPolicy.keep(60_000, 400)); }

    @Test public void keepsNewestTenForAWeek() {
        long now = 10L * 24 * 3600 * 1000;
        long[] ats = new long[12];
        for (int i = 0; i < ats.length; i++) ats[i] = now - i * 60_000L;
        assertEquals(Arrays.asList(10, 11), CancelPolicy.drop(ats, now));
        long[] old = { now - 1000, now - 8L * 24 * 3600 * 1000 };
        assertEquals(Arrays.asList(1), CancelPolicy.drop(old, now));
    }
}
