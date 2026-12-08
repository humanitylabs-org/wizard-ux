package ai.wizards.os;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * First run on a phone with no Wizard yet (Miguel, 8 Dec 2026): one calm screen, the Wizard orb, one line, two
 * choices. "I have a Wizard" opens the scanner; "I don't have one yet" slides to where to get Wizard (on a Mac, at
 * aiwizards.com/downloads) with Copy and Share. Same colours and shapes as Connect (WizardLook, the shell's .device glow).
 */
final class FirstRunView {
    static final String DOWNLOADS = "aiwizards.com/downloads";
    interface Host { void scan(); }

    private final Activity a;
    private final WizardLook look;
    private final Host host;
    private final FrameLayout frame;
    private final Typeface heading;
    private View page;
    private boolean noWizard;
    private TextView status, primary;
    private android.widget.ProgressBar spinner;
    private int[] pad = new int[4];

    FirstRunView(Activity activity, WizardLook look, android.graphics.drawable.Drawable background, Host host) {
        this.a = activity; this.look = look; this.host = host;
        heading = look.square() ? Typeface.create(Typeface.MONOSPACE, Typeface.BOLD) : Typeface.create("sans-serif-medium", Typeface.NORMAL);
        frame = new FrameLayout(activity); frame.setBackground(background); frame.setClickable(true);
    }

    View view() { return frame; }
    boolean noWizardShown() { return noWizard; }

    void insets(int left, int top, int right, int bottom) {
        pad = new int[]{ left, top, right, bottom };
        if (page != null) page.setPadding(left, top, right, bottom);
    }

    /** Welcome (two choices). animate: slide back in from the left, as from "I don't have one yet". */
    void showWelcome(boolean animate) { swap(welcome(), animate ? -1 : 0); noWizard = false; }
    void showNoWizard(boolean animate) { swap(noWizardPage(), animate ? 1 : 0); noWizard = true; }

    /** Connect status shown under the buttons (a bad QR, can't reach, or "Connecting…"). */
    void say(String text, boolean problem) {
        if (status == null) return;
        status.setText(text); status.setVisibility(text.isEmpty() ? View.INVISIBLE : View.VISIBLE);
        status.setTextColor(problem ? look.text : look.text2);
    }
    void busy(boolean on) {
        if (primary == null) return;
        primary.setEnabled(!on); primary.setAlpha(on ? 0.6f : 1f);
        primary.setText(on ? "Connecting…" : "I have a Wizard");
    }
    /** The spinner over the status line while the phone keeps trying after a scan (TailscaleGuide.grace). */
    void spinning(boolean on) { if (spinner != null) spinner.setVisibility(on ? View.VISIBLE : View.INVISIBLE); }

    /* ---------- pages ---------- */
    private View welcome() {
        LinearLayout col = column();
        boolean shortScreen = a.getResources().getConfiguration().screenHeightDp < 520;
        col.addView(new View(a), new LinearLayout.LayoutParams(1, 0, 1));
        // The glowing orb (its soft glow is part of the image, so it sits a little larger than it looks).
        View orb = orb();
        col.addView(orb, centred(shortScreen ? 96 : 176, 0, dp(shortScreen ? 0 : 4)));
        TextView h = text("Welcome to Wizard", shortScreen ? 26 : 30, look.text, heading); h.setGravity(Gravity.CENTER);
        h.setLetterSpacing(look.square() ? 0 : -0.01f);
        col.addView(h, lp(0, 0));
        TextView sub = text("Your own private AI, on your own computer.", 16, look.text2, null); sub.setGravity(Gravity.CENTER);
        col.addView(sub, lp(dp(10), 0));
        col.addView(new View(a), new LinearLayout.LayoutParams(1, 0, 1.25f));
        spinner = new android.widget.ProgressBar(a, null, android.R.attr.progressBarStyleSmall);
        spinner.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(look.accent)); spinner.setVisibility(View.INVISIBLE);
        spinner.setContentDescription("Connecting");
        col.addView(spinner, centred(28, dp(12), 0));
        status = text("", 14, look.text2, null); status.setGravity(Gravity.CENTER); status.setVisibility(View.INVISIBLE);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        col.addView(status, lp(dp(8), dp(14)));
        primary = button("I have a Wizard", true); primary.setOnClickListener(v -> host.scan());
        TextView second = button("I don't have one yet", false); second.setOnClickListener(v -> showNoWizard(true));
        pair(col, primary, second, shortScreen, 0);
        return scroll(col, shortScreen);
    }

    private View noWizardPage() {
        LinearLayout col = column();
        boolean shortScreen = a.getResources().getConfiguration().screenHeightDp < 520;
        TextView back = text("‹", 26, look.text, null); back.setGravity(Gravity.CENTER); back.setPadding(0, 0, 0, dp(3));
        back.setBackground(round(look.surface(), look.border, 99)); back.setContentDescription("Back");
        back.setOnClickListener(v -> showWelcome(true));
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(dp(44), dp(44)); bl.gravity = Gravity.START;
        if (!shortScreen) col.addView(back, bl); // short screens: the Back button below is enough
        col.addView(new View(a), new LinearLayout.LayoutParams(1, 0, 1));
        if (!shortScreen) col.addView(orb(), centred(120, 0, dp(8)));
        TextView h = text("Get Wizard on your Mac", shortScreen ? 24 : 28, look.text, heading); h.setGravity(Gravity.CENTER);
        col.addView(h, lp(0, 0));
        TextView why = text("Wizard is your own private AI, cloud, messenger and app manager. It runs on your computer, Mac for now.", 16, look.text2, null);
        why.setGravity(Gravity.CENTER);
        col.addView(why, lp(dp(12), 0));

        // The address card: what to open on the Mac, big enough to read across a desk, with Copy.
        LinearLayout card = new LinearLayout(a); card.setOrientation(LinearLayout.VERTICAL); card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackground(round(look.surface(), look.border, 20)); card.setPadding(dp(18), dp(18), dp(18), dp(18));
        TextView label = text("ON YOUR MAC, OPEN", 11, look.muted, heading); label.setLetterSpacing(0.12f); label.setGravity(Gravity.CENTER);
        card.addView(label, lp(0, 0));
        TextView url = text(DOWNLOADS, shortScreen ? 22 : 24, look.text, heading); url.setGravity(Gravity.CENTER);
        url.setTextIsSelectable(true); url.setContentDescription("aiwizards dot com slash downloads");
        card.addView(url, lp(dp(8), 0));
        TextView copy = text("Copy", 14, look.accent, Typeface.create("sans-serif-medium", Typeface.NORMAL)); copy.setGravity(Gravity.CENTER);
        copy.setBackground(round(look.accentSoft(), 0, 99)); copy.setPadding(dp(18), 0, dp(18), 0);
        copy.setContentDescription("Copy the address");
        copy.setOnClickListener(v -> {
            ClipboardManager cb = a.getSystemService(ClipboardManager.class);
            if (cb != null) cb.setPrimaryClip(ClipData.newPlainText("Wizard download", "https://" + DOWNLOADS));
            copy.setText("Copied ✓");
            copy.postDelayed(() -> copy.setText("Copy"), 1800);
        });
        LinearLayout.LayoutParams cl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)); cl.topMargin = dp(14); cl.gravity = Gravity.CENTER_HORIZONTAL;
        card.addView(copy, cl);
        if (shortScreen) card.setPadding(dp(16), dp(12), dp(16), dp(12));
        col.addView(card, lp(dp(shortScreen ? 16 : 28), 0));

        col.addView(new View(a), new LinearLayout.LayoutParams(1, 0, 1.25f));
        TextView share = button("Send the link to myself", true);
        share.setOnClickListener(v -> {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, "Get Wizard on your Mac")
                    .putExtra(Intent.EXTRA_TEXT, "Get Wizard on your Mac: https://" + DOWNLOADS);
            try { a.startActivity(Intent.createChooser(send, "Send the link")); } catch (Exception ignored) { }
        });
        TextView done = button("Back", false); done.setOnClickListener(v -> showWelcome(true));
        pair(col, share, done, shortScreen, dp(16));
        return scroll(col, shortScreen);
    }

    /* ---------- motion: a short slide and fade between pages ---------- */
    private void swap(View next, int direction) {
        View old = page; page = next;
        next.setPadding(pad[0], pad[1], pad[2], pad[3]);
        frame.addView(next, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (old == null || direction == 0) { if (old != null) frame.removeView(old); return; }
        float shift = frame.getWidth() * 0.18f * direction;
        next.setAlpha(0f); next.setTranslationX(shift);
        next.animate().alpha(1f).translationX(0).setDuration(280).setStartDelay(40).setInterpolator(new DecelerateInterpolator(2f)).start();
        old.setEnabled(false);
        old.animate().alpha(0f).translationX(-shift).setDuration(200).setInterpolator(new DecelerateInterpolator())
                .withEndAction(() -> frame.removeView(old)).start();
    }

    /* ---------- pieces (Connect's .st- look) ---------- */
    private LinearLayout column() {
        LinearLayout col = new LinearLayout(a); col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(24), dp(16), dp(24), dp(24));
        return col;
    }
    /** Two big buttons: stacked on a phone held upright, side by side when the screen is short (landscape). */
    private void pair(LinearLayout col, TextView first, TextView second, boolean row, int top) {
        if (!row) { col.addView(first, sized(dp(56), top, dp(12))); col.addView(second, sized(dp(56), 0, 0)); return; }
        LinearLayout r = new LinearLayout(a);
        LinearLayout.LayoutParams fl = new LinearLayout.LayoutParams(0, dp(52), 1); fl.rightMargin = dp(6);
        LinearLayout.LayoutParams sl = new LinearLayout.LayoutParams(0, dp(52), 1); sl.leftMargin = dp(6);
        r.addView(first, fl); r.addView(second, sl);
        col.addView(r, lp(top, 0));
    }
    private View scroll(LinearLayout col, boolean wide) {
        ScrollView s = new ScrollView(a); s.setFillViewport(true); s.setClipToPadding(false); s.setVerticalScrollBarEnabled(false);
        // At most a phone's width, centred (tablets, landscape).
        FrameLayout holder = new FrameLayout(a);
        int max = Math.min(a.getResources().getConfiguration().screenWidthDp, wide ? 600 : 440);
        FrameLayout.LayoutParams hl = new FrameLayout.LayoutParams(dp(max), ViewGroup.LayoutParams.MATCH_PARENT); hl.gravity = Gravity.CENTER_HORIZONTAL;
        holder.addView(col, hl);
        s.addView(holder, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return s;
    }
    private ImageView orb() { // sized by the caller's LayoutParams
        ImageView orb = new ImageView(a);
        try (java.io.InputStream in = a.getAssets().open("assist/orb-still-wide.png")) { orb.setImageBitmap(BitmapFactory.decodeStream(in)); } catch (Exception ignored) { }
        orb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return orb;
    }
    private TextView button(String label, boolean primary) {
        TextView b = text(label, 16, primary ? look.onAccent() : look.text, Typeface.create("sans-serif-medium", Typeface.NORMAL));
        b.setGravity(Gravity.CENTER); b.setClickable(true); b.setFocusable(true);
        b.setBackground(primary ? round(look.accent, 0, 16) : round(look.surface(), look.border, 16));
        if (android.os.Build.VERSION.SDK_INT >= 23) b.setForeground(ripple());
        return b;
    }
    private android.graphics.drawable.Drawable ripple() {
        GradientDrawable mask = new GradientDrawable(); mask.setColor(0xffffffff); mask.setCornerRadius(look.square() ? dp(2) : dp(16));
        return new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(WizardLook.withAlpha(look.text, 0.16f)), null, mask);
    }
    private TextView text(String value, float sp, int colour, Typeface face) {
        TextView t = new TextView(a); t.setText(value); t.setTextSize(sp); t.setTextColor(colour); t.setLineSpacing(0, 1.18f);
        t.setTypeface(face == null ? Typeface.DEFAULT : face); return t;
    }
    private GradientDrawable round(int fill, int stroke, int r) {
        GradientDrawable g = new GradientDrawable(); g.setColor(fill);
        g.setCornerRadius(r >= 99 ? dp(99) : look.square() ? dp(2) : dp(r));
        if (stroke != 0) g.setStroke(Math.max(1, dp(1)), stroke);
        return g;
    }
    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, a.getResources().getDisplayMetrics())); }
    private LinearLayout.LayoutParams lp(int top, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top; p.bottomMargin = bottom; return p;
    }
    private LinearLayout.LayoutParams sized(int h, int top, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h); p.topMargin = top; p.bottomMargin = bottom; return p;
    }
    private LinearLayout.LayoutParams centred(int sizeDp, int top, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)); p.gravity = Gravity.CENTER_HORIZONTAL;
        p.topMargin = top; p.bottomMargin = bottom; return p;
    }
}
