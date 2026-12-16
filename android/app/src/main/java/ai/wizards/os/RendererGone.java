package ai.wizards.os;

import android.util.Log;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

/**
 * Every WebView in the app shares one page process. When it ends (Android reclaims it, it crashes, or the main window
 * ends a stuck shell page to recover it, wizard-ux issue 2312), Android asks every WebView that was using it; one that
 * doesn't answer takes the whole app down with it ("wasn't handled by all associated webviews, killing application").
 * So each secondary window (Troubleshooter, call, assist, screen mode) answers through here and rebuilds or closes
 * itself instead (wizard-ux issue 3021: the Troubleshooter open in front of a recovering shell killed the app).
 */
public final class RendererGone {
    private RendererGone() { }

    /** Logs why `v`'s page went, takes it out of its window and frees it: Android forbids any further use of it. */
    public static void drop(String tag, WebView v, RenderProcessGoneDetail d) {
        Log.w(tag, "page process gone (crashed=" + (d != null && d.didCrash()) + "): rebuilding this window");
        if (v == null) return;
        if (v.getParent() instanceof ViewGroup) ((ViewGroup) v.getParent()).removeView(v);
        v.destroy();
    }
}
