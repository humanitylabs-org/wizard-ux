package ai.wizards.os;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;

import static org.junit.Assert.*;

/**
 * Miguel's phone, 8 Dec 2026: after scanning the Mac's code, the phone looked disconnected for 20–30 s while its
 * freshly signed-in Tailscale brought the tailnet up, then connected. Now, with Tailscale on (the debug qa_vpn.txt
 * hook says so here), a Wizard that doesn't answer yet keeps the welcome on "Connecting… this can take up to 30 s."
 * with a spinner for the first half minute (TailscaleGuide.GRACE_MS), trying again every few seconds; only after
 * that does the Can't reach your Wizard guide show. The scanner's answer is stubbed with a *.ts.net address nothing
 * answers from the emulator. No owner server is touched. Needs no local Wizard; runs on its own.
 */
@RunWith(AndroidJUnit4.class)
public class FirstRunConnectingGraceTest {
    /** The guide's eyebrow (TailscaleGuide.EYEBROW, upper-cased): the same whatever its headline says. */
    private static final String GUIDE = "REACH YOUR WIZARD";
    @Test public void aScannedWizardThatIsNotAnsweringYetSaysConnectingNotDisconnected() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
        File vpn = new File(c.getFilesDir(), "qa_vpn.txt");
        Files.write(vpn.toPath(), "on".getBytes(StandardCharsets.UTF_8)); // ReachScreen.net: Tailscale is on
        String origin = "https://wizard-grace.tail0000.ts.net:8796";
        Instrumentation.ActivityMonitor scanned = InstrumentationRegistry.getInstrumentation().addMonitor(ScanActivity.class.getName(),
                new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().putExtra(ScanActivity.EXTRA_TEXT, origin)), true);
        try {
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            UiObject2 have = device.wait(Until.findObject(By.text("I have a Wizard")), 30000);
            assertNotNull("the welcome", have);
            have.click();
            long t0 = System.currentTimeMillis();
            assertNotNull("Connecting… with the 30 s hint, at once", device.wait(Until.findObject(By.text(TailscaleGuide.CONNECTING)), 8000));
            assertNotNull("a spinner", device.findObject(By.desc("Connecting")));
            Thread.sleep(400); device.takeScreenshot(new File(c.getExternalCacheDir(), "first-run-connecting.png"), 0.5f, 90);
            // Well inside the grace (a failed name lookup comes back in well under 10 s on the emulator): still connecting.
            Thread.sleep(9000);
            assertTrue("still Connecting… after " + (System.currentTimeMillis() - t0) + " ms", device.hasObject(By.text(TailscaleGuide.CONNECTING)));
            assertFalse("no Can't reach guide inside the grace", device.hasObject(By.textContains(GUIDE)));
            assertFalse("no disconnected wording", device.hasObject(By.textContains("Couldn't reach")));
            assertEquals("the scanner was asked once", 1, scanned.getHits());
            // Past the grace: the guide, as before.
            long until = t0 + TailscaleGuide.GRACE_MS + 12000;
            UiObject2 guide = null;
            while (System.currentTimeMillis() < until && (guide = device.findObject(By.textContains(GUIDE))) == null) Thread.sleep(500);
            assertNotNull("the guide once the grace is over", guide);
            assertFalse("Connecting… has gone", device.hasObject(By.text(TailscaleGuide.CONNECTING)));
        } finally {
            InstrumentationRegistry.getInstrumentation().removeMonitor(scanned);
            //noinspection ResultOfMethodCallIgnored
            vpn.delete();
            c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
        }
    }

    /** Back inside the grace ends the attempt: no retry fires later, nothing connects unasked (Codex P1). */
    @Test public void backInsideTheGraceEndsTheAttempt() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
        File vpn = new File(c.getFilesDir(), "qa_vpn.txt");
        Files.write(vpn.toPath(), "on".getBytes(StandardCharsets.UTF_8));
        String origin = "https://wizard-grace.tail0000.ts.net:8796";
        Instrumentation.ActivityMonitor scanned = InstrumentationRegistry.getInstrumentation().addMonitor(ScanActivity.class.getName(),
                new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().putExtra(ScanActivity.EXTRA_TEXT, origin)), true);
        try {
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            UiObject2 have = device.wait(Until.findObject(By.text("I have a Wizard")), 30000);
            assertNotNull("the welcome", have);
            have.click();
            assertNotNull("Connecting…", device.wait(Until.findObject(By.text(TailscaleGuide.CONNECTING)), 8000));
            device.pressBack();
            assertNotNull("the welcome's button is back", device.wait(Until.findObject(By.text("I have a Wizard")), 5000));
            Thread.sleep(TailscaleGuide.GRACE_RETRY_MS * 3); // past several retries that must not fire
            assertFalse("no Connecting… after Back", device.hasObject(By.text(TailscaleGuide.CONNECTING)));
            assertFalse("no guide after Back", device.hasObject(By.textContains(GUIDE)));
            assertTrue("still the welcome", device.hasObject(By.text("I have a Wizard")));
            assertEquals("no Wizard saved", "", c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).getString("origin", ""));
        } finally {
            InstrumentationRegistry.getInstrumentation().removeMonitor(scanned);
            //noinspection ResultOfMethodCallIgnored
            vpn.delete();
            c.getSharedPreferences("wizard_server", Context.MODE_PRIVATE).edit().clear().commit();
        }
    }
}
