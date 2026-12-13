package ai.wizards.os;

import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import java.util.Collection;
import static org.junit.Assert.*;

/**
 * wizard-ux issue 2862: an open thread scrolls the whole page (html.wos-doc-scroll) under the pinned header, composer
 * and dock, and Android drew its own scroll bar for the main WebView down the full window, over the composer and the
 * dock. In the real app on an emulator: the main window's WebView draws no scroll bar of its own, and a page longer
 * than the window still scrolls the WebView itself (what Android's scrolling screenshot captures).
 * Run by {@link DeviceBridgeE2eTest}.
 */
final class RootScrollBarScenario {
    private RootScrollBarScenario() { }

    static void run() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        MainActivity a = waitMain(30_000);
        assertNotNull("the main window never came up", a);
        try {
            boolean[] bars = new boolean[3];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                WebView w = a.webForQa();
                bars[0] = w instanceof SelectionWebView;
                bars[1] = w.isVerticalScrollBarEnabled();
                bars[2] = w.isHorizontalScrollBarEnabled();
                // A thread in document-scroll mode: the page itself is longer than the window.
                w.loadDataWithBaseURL("https://wizard.invalid/", "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'>"
                        + "<html style='overflow-y:auto'><body style='margin:0'><div style='height:6000px'>thread</div></body></html>",
                        "text/html", "utf-8", null);
            });
            assertTrue("the main window's page view is SelectionWebView", bars[0]);
            assertFalse("no vertical scroll bar drawn over the composer and dock", bars[1]);
            assertFalse("no horizontal scroll bar either", bars[2]);
            assertTrue("a long page still scrolls the WebView itself (scrolling screenshot)", waitScrolls(a, 15_000));
        } finally {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(a::finish);
        }
    }

    private static boolean waitScrolls(MainActivity a, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        boolean[] ok = { false };
        while (SystemClock.uptimeMillis() < end && !ok[0]) {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> ok[0] = a.webForQa().canScrollVertically(1));
            if (!ok[0]) SystemClock.sleep(300);
        }
        return ok[0];
    }

    /** The resumed main window (not a home-screen app window); taps Wait on CI's "isn't responding" dialogs. */
    private static MainActivity waitMain(long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        while (SystemClock.uptimeMillis() < end) {
            MainActivity[] hit = new MainActivity[1];
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                Collection<android.app.Activity> r = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED);
                for (android.app.Activity x : r) if (x instanceof MainActivity && !(x instanceof AppSessionActivity)) hit[0] = (MainActivity) x;
            });
            if (hit[0] != null && hit[0].webForQa() != null) return hit[0];
            UiObject2 wait = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).findObject(By.res("android:id/aerr_wait"));
            if (wait != null) wait.click();
            SystemClock.sleep(500);
        }
        return null;
    }
}
