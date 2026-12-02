package ai.wizards.os;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The in-app recovery row of the can't-reach screen (wizard-ux issue 2313): Restart Wizard, Open Troubleshooter (only
 * while the box's health check answers) and Send a report, in that order, with one line saying what the box answered.
 * One instance per screen; ReachScreen moves it between its own column and the Tailscale guide, so every look of the
 * screen carries it. Words and rules: ReachPolicy. The caller does the work.
 */
final class ReachActions {
    interface Actions {
        void restart();
        void troubleshoot();
        void report();
    }

    private static final int INK = Color.rgb(233, 228, 255);
    private static final int BUTTON = Color.rgb(91, 61, 214);

    private final Context c;
    private final LinearLayout box;
    private final TextView line, restart, troubleshoot, report, said;
    private int health;
    private int restarts;
    private boolean restartPrimary;

    ReachActions(Context c, Actions act) {
        this.c = c;
        box = new LinearLayout(c);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setContentDescription("Fix Wizard");
        line = text(14, false);
        line.setAlpha(0.78f);
        restart = pill(ReachPolicy.RESTART);
        troubleshoot = pill(ReachPolicy.TROUBLESHOOT);
        report = pill(ReachPolicy.REPORT);
        said = text(13, false);
        said.setAlpha(0.65f);
        said.setVisibility(View.GONE);
        restart.setOnClickListener(v -> act.restart());
        troubleshoot.setOnClickListener(v -> act.troubleshoot());
        report.setOnClickListener(v -> { report.setEnabled(false); report.setAlpha(0.5f); act.report(); });
        box.addView(line, lp(0));
        box.addView(restart, lp(dp(14)));
        box.addView(troubleshoot, lp(dp(10)));
        box.addView(report, lp(dp(10)));
        box.addView(said, lp(dp(10)));
        paint();
    }

    View view() { return box; }

    /** Puts the row into `parent` right after `after` (at the end when `after` is null or not in it). */
    void place(ViewGroup parent, View after, ViewGroup.LayoutParams lp) {
        ViewGroup was = (ViewGroup) box.getParent();
        if (was != null) {
            if (was == parent && after != null && parent.indexOfChild(box) == parent.indexOfChild(after) + 1) return;
            was.removeView(box);
        }
        int at = after == null ? -1 : parent.indexOfChild(after);
        parent.addView(box, at < 0 ? parent.getChildCount() : at + 1, lp);
    }

    void show(boolean on) { box.setVisibility(on ? View.VISIBLE : View.GONE); }
    boolean isShowing() { return box.getVisibility() == View.VISIBLE && box.getParent() != null; }

    /** The box's last health answer: Open Troubleshooter only while it answers; Restart leads then (that's the fix). */
    void health(int status) { health = status; paint(); }

    /** Restart Wizard taps since the last paint (the next one is safe mode). */
    void restarts(int n) { restarts = n; paint(); }

    /** Restart Wizard is the screen's one primary button (Connecting, a box that answers); otherwise the screen's own
     *  fix (Try again, Open Tailscale) stays primary and this row is outlined. */
    void restartPrimary(boolean on) { restartPrimary = on; paint(); }

    int healthForQa() { return health; }

    /** A report was sent (true) or kept on the phone until the Wizard answers (false). */
    void reported(boolean sent) {
        report.setEnabled(true);
        report.setAlpha(1f);
        said.setText(sent ? ReachPolicy.REPORT_SENT : ReachPolicy.REPORT_KEPT);
        said.setVisibility(View.VISIBLE);
    }

    /** A new outage: no answer from an earlier one. */
    void clearSaid() { said.setVisibility(View.GONE); }

    private void paint() {
        line.setText(ReachPolicy.recoveryLine(health));
        String label = ReachPolicy.restartLabel(restarts);
        restart.setText(label);
        restart.setContentDescription(label);
        boolean primary = restartPrimary || ReachPolicy.offerTroubleshooter(health);
        style(restart, primary);
        style(troubleshoot, false);
        style(report, false);
        troubleshoot.setVisibility(ReachPolicy.offerTroubleshooter(health) ? View.VISIBLE : View.GONE);
    }

    /* ---------------- views ---------------- */

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()));
    }

    private LinearLayout.LayoutParams lp(int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top;
        p.gravity = Gravity.CENTER_HORIZONTAL;
        return p;
    }

    private TextView text(int sp, boolean bold) {
        TextView t = new TextView(c);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(INK);
        t.setGravity(Gravity.CENTER);
        t.setTypeface(bold ? Typeface.create("sans-serif-medium", Typeface.NORMAL) : Typeface.DEFAULT);
        return t;
    }

    private TextView pill(String label) {
        TextView b = text(16, true);
        b.setTextColor(Color.WHITE);
        b.setText(label);
        b.setMinWidth(dp(220));
        b.setPadding(dp(24), dp(13), dp(24), dp(13));
        b.setClickable(true);
        b.setFocusable(true);
        b.setContentDescription(label);
        return b;
    }

    private void style(TextView b, boolean primary) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(999));
        if (primary) g.setColor(BUTTON);
        else { g.setColor(Color.TRANSPARENT); g.setStroke(dp(1), Color.argb(110, 155, 123, 255)); }
        b.setBackground(g);
    }
}
