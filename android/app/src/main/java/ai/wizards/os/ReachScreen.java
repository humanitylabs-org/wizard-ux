package ai.wizards.os;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * The native "can't reach your Wizard" screen (rules in ReachPolicy). A plain Android view over the WebView, so it
 * shows even while the WebView sits on a connection that never answers (Tailscale off: the black screen).
 * Two looks: Connecting (orb + one line) and Offline (why, what to do, Try again, Open Tailscale). Every look, the
 * Tailscale guide included, carries the in-app recovery row (ReachActions, wizard-ux issue 2313): the owner never has to
 * leave Wizard to fix Wizard.
 */
final class ReachScreen {
    private static final int BG = Color.rgb(5, 3, 12);
    private static final int INK = Color.rgb(233, 228, 255);
    private static final int VIOLET = Color.rgb(155, 123, 255);

    private final Activity a;
    private final FrameLayout view;
    private final TextView title, body, status, detail, retry, tailscale, server;
    private final LinearLayout col;
    private final TailscaleGuideView guide;
    private final ReachActions actions;
    private final android.widget.ScrollView scroll;
    private boolean offline;
    /** Bumped by every Connecting look: the recovery row shows RECOVERY_AFTER_MS into it, if it is still up. */
    private int connectingSeq;
    private ReachPolicy.Why shown;
    /** The WebView's error for this outage (kept when a network change redraws without one). */
    private String lastError;

    ReachScreen(Activity a, FrameLayout parent, Runnable onRetry, Runnable onTailscale, ReachActions.Actions recover) {
        this.a = a;
        view = new FrameLayout(a);
        view.setBackgroundColor(BG);
        view.setClickable(true); // nothing reaches the error page underneath
        view.setVisibility(View.GONE);
        view.setContentDescription("Wizard connection");

        col = new LinearLayout(a);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER);
        col.setPadding(dp(32), dp(48), dp(32), dp(32));
        actions = new ReachActions(a, recover);

        TextView orb = text(48, VIOLET, false);
        orb.setText("◉");
        title = text(22, INK, true);
        body = text(16, INK, false);
        body.setAlpha(0.78f);
        status = text(13, INK, false);
        status.setAlpha(0.55f);
        retry = pill("Try again", true);
        tailscale = pill("Open Tailscale", false);
        detail = text(12, INK, false);
        detail.setAlpha(0.35f);
        retry.setOnClickListener(v -> onRetry.run());
        tailscale.setOnClickListener(v -> onTailscale.run());

        col.addView(orb);
        col.addView(title, lp(dp(12)));
        col.addView(body, lp(dp(10)));
        col.addView(retry, lp(dp(26)));
        col.addView(tailscale, lp(dp(12)));
        actions.place(col, tailscale, lp(dp(26)));
        // The address it is trying, quiet, with a way to fix a wrong one. Not a peer of Try again: a stuck owner
        // should never read "Change Wizard" as the cure for a box that is merely down (James, 24 Oct 2026).
        server = text(13, INK, false);
        server.setAlpha(0.55f);
        server.setPadding(dp(16), dp(10), dp(16), dp(10));
        server.setClickable(true);
        server.setFocusable(true);
        server.setOnClickListener(v -> a.startActivity(new android.content.Intent(a, ConnectActivity.class)));
        col.addView(status, lp(dp(18)));
        col.addView(detail, lp(dp(6)));
        col.addView(server, lp(dp(28)));
        // The column scrolls: with the recovery row it can be taller than a small phone's screen.
        scroll = new android.widget.ScrollView(a);
        scroll.setFillViewport(true);
        scroll.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        view.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // A Wizard on Tailscale: the step-by-step guide instead (TailscaleGuide), in this screen's colours.
        guide = new TailscaleGuideView(a, new TailscaleGuideView.Palette(BG, INK, TailscaleGuideView.withAlpha(INK, 0.78f),
                TailscaleGuideView.withAlpha(INK, 0.5f), VIOLET, Color.rgb(91, 61, 214), Color.WHITE,
                TailscaleGuideView.withAlpha(INK, 0.1f), TailscaleGuideView.withAlpha(INK, 0.13f)),
                () -> a.startActivity(new android.content.Intent(a, ConnectActivity.class)));
        guide.recovery(actions);
        view.addView(guide.view(), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        parent.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    /** Keep the screen above a rebuilt WebView. */
    void toFront() { view.bringToFront(); }

    boolean isOffline() { return offline; }
    boolean isShowing() { return view.getVisibility() == View.VISIBLE; }
    ReachPolicy.Why shown() { return shown; }

    /** Past the connecting mark with nothing painted yet. Never replaces the offline look. */
    void connecting() {
        if (offline) return;
        guide.hide(); scroll.setVisibility(View.VISIBLE); actions.place(col, status, lp(dp(22)));
        title.setVisibility(View.GONE);
        body.setVisibility(View.GONE);
        retry.setVisibility(View.GONE);
        tailscale.setVisibility(View.GONE);
        detail.setVisibility(View.GONE);
        server.setVisibility(View.GONE);
        status.setVisibility(View.VISIBLE);
        status.setText("Connecting to your Wizard…");
        // Wizard-ux issue 2313: a start that stays on Connecting gets the recovery row too, a few seconds in (a normal
        // slow start never flashes buttons). Restart Wizard leads: nothing here is the network's fault yet.
        actions.restartPrimary(true);
        final int seq = ++connectingSeq;
        if (!view.isShown() || !actions.isShowing()) {
            actions.show(false);
            view.postDelayed(() -> { if (seq == connectingSeq && !offline && isShowing()) actions.show(true); }, ReachPolicy.RECOVERY_AFTER_MS);
        }
        view.setVisibility(View.VISIBLE);
    }

    void offline(ReachPolicy.Why why, String raw, boolean tailscaleInstalled) {
        // A reason found under another state (e.g. no ts.net name resolves while Tailscale is off) no longer applies.
        if (shown != why) lastError = null;
        if (!offline) connectingSeq++; // no late Connecting timer
        offline = true;
        actions.show(true);
        // The screen's own fix (Try again, Open Tailscale) stays primary unless the box answers (then Restart is the fix).
        actions.restartPrimary(false);
        shown = why;
        String origin = ai.wizards.os.device.AppState.origin(a);
        if (why != ReachPolicy.Why.NO_NETWORK && TailscaleGuide.applies(origin)) {
            // On a Tailscale address with a network: the guide. NOT_ANSWERING here means Tailscale is on.
            if (raw != null) lastError = raw;
            // Tailscale on: a name that doesn't resolve means another network; a hang means the Wizard is off.
            showGuide(origin, why == ReachPolicy.Why.NOT_ANSWERING, TailscaleGuide.missingFrom(lastError), tailscaleInstalled);
            return;
        }
        guide.hide(); scroll.setVisibility(View.VISIBLE); actions.place(col, tailscale, lp(dp(26)));
        if (raw != null) lastError = raw;
        title.setText(ReachPolicy.title(why));
        body.setText(ReachPolicy.body(why));
        title.setVisibility(View.VISIBLE);
        body.setVisibility(View.VISIBLE);
        retry.setVisibility(View.VISIBLE);
        retry.setEnabled(true);
        retry.setAlpha(1f);
        tailscale.setVisibility(ReachPolicy.offerTailscale(why, tailscaleInstalled) ? View.VISIBLE : View.GONE);
        status.setVisibility(View.GONE);
        // The address actually being tried (QA override included), with any port: a wrong port is a real cause.
        String where = android.net.Uri.parse(ai.wizards.os.device.AppState.origin(a)).getAuthority();
        server.setText(where == null || where.isEmpty() ? "Edit address" : where + "  ·  Edit address");
        server.setContentDescription("Edit Wizard address");
        server.setVisibility(View.VISIBLE);
        String d = ReachPolicy.detail(raw);
        detail.setText(d);
        detail.setVisibility(d.isEmpty() ? View.GONE : View.VISIBLE);
        view.setVisibility(View.VISIBLE);
    }

    private void showGuide(String origin, boolean on, Boolean missing, boolean installed) {
        scroll.setVisibility(View.GONE);
        guide.show(origin, on, missing, installed);
        view.setVisibility(View.VISIBLE);
    }

    /** Emulator checks (ReachRecoveryScenario): the guide for a Tailscale address in a given state, as offline() draws
     *  it (the QA box is on localhost, which never gets the guide), and the recovery row hidden for a before picture. */
    void guideForQa(String origin, boolean on, Boolean missing, boolean installed) {
        offline = true;
        actions.show(true);
        actions.restartPrimary(false);
        showGuide(origin, on, missing, installed);
    }
    void recoveryRowForQa(boolean on) {
        // Out of the guide entirely (not only hidden), as the screen was before the row existed; back in when on.
        android.view.ViewParent was = actions.view().getParent();
        if (!on && was instanceof ViewGroup) ((ViewGroup) was).removeView(actions.view());
        guide.recovery(on ? actions : null);
        guide.redrawForQa();
    }

    /** A retry is under way: keep the explanation up, say it's trying. */
    void trying() {
        if (!offline) return;
        retry.setEnabled(false);
        retry.setAlpha(0.5f);
        status.setText("Trying again…");
        status.setVisibility(View.VISIBLE);
        // Re-enable after a moment so a hanging attempt never leaves a dead button.
        retry.postDelayed(() -> { retry.setEnabled(true); retry.setAlpha(1f); }, 2500);
    }

    void hide() {
        connectingSeq++;
        actions.clearSaid();
        offline = false;
        lastError = null;
        shown = null;
        view.setVisibility(View.GONE);
    }

    /* ---------------- in-app recovery (wizard-ux issue 2313) ---------------- */

    /** The box's health check answered `status` (-1: no answer): Open Troubleshooter shows only while it answers. */
    void health(int status) {
        actions.health(status);
        boolean up = ReachPolicy.offerTroubleshooter(status);
        // A box that answers: Restart Wizard is the one primary button, Try again goes quiet.
        styleRetry(!up);
    }

    void restarts(int n) { actions.restarts(n); }
    void reported(boolean sent) { actions.reported(sent); }
    /** The WebView's last error for this outage (for Send a report). */
    String lastError() { return lastError; }
    int healthForQa() { return actions.healthForQa(); }

    private void styleRetry(boolean primary) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(999));
        if (primary) g.setColor(Color.rgb(91, 61, 214));
        else { g.setColor(Color.TRANSPARENT); g.setStroke(dp(1), Color.argb(110, 155, 123, 255)); }
        retry.setBackground(g);
    }

    /* ---------------- the phone's network, as the screen needs it ---------------- */

    /** {network, vpn} for this app's default network. Debug builds can force the VPN answer (files/qa_vpn.txt). */
    static boolean[] net(Context c) {
        boolean network = false, vpn = false;
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm == null ? null : cm.getActiveNetwork();
            NetworkCapabilities nc = n == null ? null : cm.getNetworkCapabilities(n);
            network = nc != null;
            vpn = nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
        } catch (RuntimeException ignored) {}
        String qa = qaVpn(c);
        if (network && qa != null) vpn = qa.equals("on");
        return new boolean[]{network, vpn};
    }

    static ReachPolicy.Why why(Context c) {
        boolean[] n = net(c);
        return ReachPolicy.why(n[0], n[1], ServerOrigin.needsTailscale(ai.wizards.os.device.AppState.origin(c)));
    }

    static boolean tailscaleInstalled(Context c) {
        try { return c.getPackageManager().getLaunchIntentForPackage(ReachPolicy.TAILSCALE_PKG) != null; }
        catch (RuntimeException e) { return false; }
    }

    private static String qaVpn(Context c) {
        if (!BuildConfig.DEBUG) return null;
        File f = new File(c.getFilesDir(), "qa_vpn.txt");
        if (!f.isFile()) return null;
        try { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8).trim(); }
        catch (Exception e) { return null; }
    }

    /* ---------------- views ---------------- */

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, a.getResources().getDisplayMetrics()));
    }

    private LinearLayout.LayoutParams lp(int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top;
        p.gravity = Gravity.CENTER_HORIZONTAL;
        return p;
    }

    private TextView text(int sp, int color, boolean bold) {
        TextView t = new TextView(a);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    private TextView pill(String label, boolean primary) {
        TextView b = text(16, Color.WHITE, true);
        b.setText(label);
        b.setMinWidth(dp(200));
        b.setPadding(dp(24), dp(13), dp(24), dp(13));
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(999));
        if (primary) g.setColor(Color.rgb(91, 61, 214));
        else { g.setColor(Color.TRANSPARENT); g.setStroke(dp(1), Color.argb(110, 155, 123, 255)); }
        b.setBackground(g);
        b.setClickable(true);
        b.setFocusable(true);
        b.setContentDescription(label);
        return b;
    }
}
