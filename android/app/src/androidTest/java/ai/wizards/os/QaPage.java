package ai.wizards.os;

import android.app.Activity;
import android.graphics.Rect;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import android.os.SystemClock;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.Until;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

/**
 * Asks a page itself what it shows. Android 16's WebView sometimes leaves its accessibility tree empty after the page
 * process was replaced (UiAutomator then sees a WebView with no text while the page is on screen), so device tests
 * fall back to this (wizard-ux issue 3021).
 */
final class QaPage {
    private QaPage() { }

    /** The shown WebView of the first resumed window `which` accepts, or null. Call on the main thread. */
    static WebView shown(Predicate<Activity> which) {
        for (Activity a : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)) {
            if (!which.test(a)) continue;
            WebView w = a instanceof MainActivity ? ((MainActivity) a).webForQa() : find(a.getWindow().getDecorView());
            if (w != null && w.isShown()) return w;
        }
        return null;
    }

    /** Where that window shows its page when the page's text has `text`, or null (asked within 1 s). */
    static Rect shows(Predicate<Activity> which, String text) throws InterruptedException {
        Rect[] at = { null };
        WebView[] web = { null };
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            WebView w = shown(which);
            Rect r = new Rect();
            if (w != null && w.getGlobalVisibleRect(r)) { web[0] = w; at[0] = r; }
        });
        if (web[0] == null) return null;
        String[] out = { null };
        CountDownLatch done = new CountDownLatch(1);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try { web[0].evaluateJavascript("document.body ? document.body.innerText : ''", v -> { out[0] = v; done.countDown(); }); }
            catch (RuntimeException gone) { done.countDown(); }
        });
        done.await(1, TimeUnit.SECONDS);
        return out[0] != null && out[0].contains(text) ? at[0] : null;
    }

    /** Waits (`ms` at most) until the text is on screen: UiAutomator sees it, or the window's page says it has it. */
    static boolean waitText(UiDevice device, Predicate<Activity> which, String text, long ms) throws InterruptedException {
        long t0 = SystemClock.uptimeMillis();
        while (SystemClock.uptimeMillis() - t0 < ms) {
            if (device.wait(Until.findObject(By.text(text)), 500) != null) return true;
            if (shows(which, text) != null) return true;
        }
        return false;
    }

    private static WebView find(View v) {
        if (v instanceof WebView) return (WebView) v;
        if (!(v instanceof ViewGroup)) return null;
        ViewGroup g = (ViewGroup) v;
        for (int i = 0; i < g.getChildCount(); i++) { WebView w = find(g.getChildAt(i)); if (w != null) return w; }
        return null;
    }
}
