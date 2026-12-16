package ai.wizards.os;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Open Troubleshooter on the can't-reach screen (wizard-ux issue 2313): the box's Troubleshooter (/troubleshoot/, a
 * self-contained page that works with the shell, the Agent Service and Hermes down) in a window of its own, never
 * through the shell, so a shell that doesn't open can still be repaired from the phone. Its own WebView with the app's
 * sign-in cookies; only this Wizard's own pages stay here, other links go to the browser. Back steps back in the page,
 * then returns to Wizard (never leaves the app). Only the can't-reach screen opens it (not exported).
 */
public final class TroubleshooterActivity extends Activity {
    private WebView web;
    private String origin;

    /** The Troubleshooter's address on the Wizard at `origin`, or null without one. */
    static String url(String origin) {
        if (origin == null || origin.isEmpty()) return null;
        return (origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin) + ReachPolicy.TROUBLESHOOTER_PATH;
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        origin = ai.wizards.os.device.AppState.origin(this);
        String start = url(origin);
        if (start == null) { finish(); return; }
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(5, 3, 12));
        // targetSdk 35+ (now 36) draws edge to edge: keep the page clear of the status and navigation bars.
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            return in;
        });
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 3, 12));
        web.setContentDescription("Troubleshooter");
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE); // a repair page is always the box's current one
        s.setUserAgentString(s.getUserAgentString() + " WizardOS-Troubleshooter");
        android.webkit.CookieManager.getInstance().setAcceptCookie(true);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String to = req.getUrl().toString();
                if (ServerOrigin.matches(origin, to)) return false; // this Wizard's own pages stay here
                if (req.isForMainFrame()) outside(req.getUrl());
                return true;
            }

            /** The shared page process ended (the shell behind recovering, issue 3021): open the Troubleshooter again. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail d) {
                RendererGone.drop("WizardOSTroubleshooter", view, d);
                if (view == web) { web = null; if (!isFinishing() && !isDestroyed()) recreate(); }
                return true;
            }
        });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        if (saved != null) web.restoreState(saved);
        if (web.getUrl() == null) web.loadUrl(start);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    private void outside(Uri u) {
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException ignored) { }
    }

    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("MissingSuperCall") // back() finishes this window itself
    @Override
    public void onBackPressed() { back(); }

    /** One step back in the Troubleshooter, then back to Wizard (the can't-reach screen, which tries again). */
    void back() {
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        finish();
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.stopLoading(); web.loadUrl("about:blank"); web.destroy(); web = null; }
        super.onDestroy();
    }
}
