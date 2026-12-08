package ai.wizards.os;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.integration.android.IntentResult;

/**
 * Native first-run / Change Wizard screen; no remote code runs until the owner confirms a checked address.
 * Dressed like the shell's Settings (st-title, st-group, st-row, st-note, st-wide in core/settings.css) in the
 * worn skin's colours (WizardLook), with the Nebula dark fallback on first run (James 24 Oct 2026: "hideous").
 */
public final class ConnectActivity extends Activity {
    private EditText address;
    private TextView status;
    private View connect, scan;
    private boolean checking;
    private int generation;
    private WizardLook look;
    private Typeface labelFace = Typeface.DEFAULT_BOLD;
    /* The Tailscale guide over this screen (TailscaleGuide) while a Wizard on Tailscale doesn't answer. */
    private FrameLayout root;
    private TailscaleGuideView guide;
    private String guideOrigin;
    private Boolean guideMissing;
    private boolean guideOn;
    private boolean resumed, guideChecking;
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable guideTick = this::checkGuide;
    /* First run only: two choices over the form ("I have a Wizard" scans and connects; "I don't have one yet" says where to get it). */
    private LinearLayout choices;
    private boolean fromChoices;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN | android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        look = WizardLook.load(this);
        if (look.square()) labelFace = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD);
        boolean switching = !ServerSettings.origin(this).isEmpty();
        if (switching && installPath(getIntent()) != null) { returnToWizard(); return; }
        getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);

        root = new FrameLayout(this);
        // The shell's .device glow: the accent rising softly from the bottom into the skin's base.
        GradientDrawable sky = new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{ WizardLook.over(WizardLook.withAlpha(look.accent, 0.16f), look.base), look.base, look.base });
        root.setBackground(sky);
        ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); scroll.setClipToPadding(false);
        root.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout body = new LinearLayout(this); body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20), dp(12), dp(20), dp(24));
        scroll.addView(body, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int ime = in.getInsets(WindowInsets.Type.ime()).bottom;
                scroll.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime));
                if (guide != null) guide.view().setPadding(bars.left, bars.top, bars.right, bars.bottom);
                if (choices != null) choices.setPadding(bars.left + dp(24), bars.top + dp(24), bars.right + dp(24), bars.bottom + dp(24));
                return WindowInsets.CONSUMED;
            }
            scroll.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            if (guide != null) guide.view().setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            if (choices != null) choices.setPadding(in.getSystemWindowInsetLeft() + dp(24), in.getSystemWindowInsetTop() + dp(24), in.getSystemWindowInsetRight() + dp(24), in.getSystemWindowInsetBottom() + dp(24));
            return in.consumeSystemWindowInsets();
        });

        // Header: back (when there is a Wizard to go back to) + title, like a Settings sub-page.
        LinearLayout head = new LinearLayout(this); head.setGravity(Gravity.CENTER_VERTICAL);
        if (switching) {
            TextView back = label("‹", 26, look.text, false); back.setGravity(Gravity.CENTER);
            back.setBackground(round(look.surface(), look.border, 99)); back.setContentDescription("Back to your Wizard");
            back.setOnClickListener(v -> back());
            head.addView(back, new LinearLayout.LayoutParams(dp(40), dp(40)));
        }
        TextView title = label(switching ? "Change Wizard" : "Connect to your Wizard", 22, look.text, true);
        title.setTypeface(look.square() ? labelFace : Typeface.create("sans-serif-medium", Typeface.NORMAL));
        LinearLayout.LayoutParams tl = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); tl.leftMargin = switching ? dp(12) : dp(4);
        head.addView(title, tl);
        body.addView(head);

        ImageView orb = new ImageView(this);
        try (java.io.InputStream in = getAssets().open("assist/orb-still.png")) { Bitmap b = BitmapFactory.decodeStream(in); orb.setImageBitmap(b); } catch (Exception ignored) { }
        orb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams ol = new LinearLayout.LayoutParams(dp(96), dp(96)); ol.gravity = Gravity.CENTER_HORIZONTAL; ol.topMargin = dp(28); ol.bottomMargin = dp(8);
        body.addView(orb, ol);
        TextView lead = label(switching ? "Point this phone at another Wizard, or this one again." : "Link this phone to your Wizard.", 15, look.text2, false);
        lead.setGravity(Gravity.CENTER_HORIZONTAL);
        body.addView(lead, margins(dp(4), 0, dp(28)));

        // Scan: one Settings row.
        body.addView(groupLabel("Scan"));
        scan = row("▦", "Scan QR code", "On your computer, open Setup › Use Wizard on your phone");
        scan.setOnClickListener(v -> { fromChoices = false; startScan(); });
        body.addView(scan, margins(0, 0, dp(16)));
        // The way back after a switch: the Wizard this phone was on before, one tap (an older Wizard's shell has no switcher).
        final String previous = switching ? ServerSettings.previous(this) : null;
        if (previous != null) {
            View back = row("‹", "Back to your previous Wizard", previous.replace("https://", ""));
            back.setOnClickListener(v -> { address.setText(previous); connect(); });
            body.addView(back, margins(0, 0, dp(16)));
        }

        // Or type it.
        body.addView(groupLabel("Or enter its address"));
        address = new EditText(this); address.setTextColor(look.text); address.setHintTextColor(look.muted);
        address.setHint("https://your-wizard.ts.net"); address.setSingleLine(true); address.setTextSize(15);
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v, id, ev) -> { if (id == EditorInfo.IME_ACTION_GO) { connect(); return true; } return false; });
        address.setBackground(round(look.surface(), look.border, 14)); address.setPadding(dp(14), 0, dp(14), 0);
        address.setMinHeight(dp(52)); address.setContentDescription("Wizard address");
        if (android.os.Build.VERSION.SDK_INT >= 29) { address.setTextCursorDrawable(null); }
        body.addView(address, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        status = label("", 13, look.text2, false); status.setVisibility(View.GONE);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        body.addView(status, margins(dp(10), 0, 0));

        View spacer = new View(this); body.addView(spacer, new LinearLayout.LayoutParams(1, 0, 1));

        TextView go = label("Connect", 16, look.onAccent(), true); go.setGravity(Gravity.CENTER);
        go.setBackground(round(look.accent, 0, 16)); go.setOnClickListener(v -> connect()); connect = go;
        body.addView(go, sized(ViewGroup.LayoutParams.MATCH_PARENT, dp(52), dp(24), 0));
        if (switching) {
            TextView keep = label("Keep current Wizard", 15, look.text2, true); keep.setGravity(Gravity.CENTER);
            keep.setOnClickListener(v -> returnToWizard());
            body.addView(keep, sized(ViewGroup.LayoutParams.MATCH_PARENT, dp(48), dp(4), 0));
            address.setText(ServerSettings.origin(this));
        }
        TextView note = label("A QR code only fills in the address. Your Wizard still asks you to sign in.", 12, look.muted, false);
        note.setGravity(Gravity.CENTER_HORIZONTAL);
        body.addView(note, margins(dp(8), dp(4), 0));

        if (state != null) fromChoices = state.getBoolean("fromChoices");
        String screen = state == null ? (!switching && getIntent().getData() == null ? "pick" : null) : state.getString("choices");
        if (screen != null) { showChoices(); if ("none".equals(screen)) noWizardScreen(); }
        setContentView(root);
        // After setContentView: the window's decor (and its insets controller) exists only from here.
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController bars = getWindow().getInsetsController();
            int lightBars = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (bars != null) bars.setSystemBarsAppearance(look.isLight() ? lightBars : 0, lightBars);
        }
        if (state != null) address.setText(state.getString("address", "")); else prefill(getIntent());
        if (android.os.Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    /* ---------- First run: two choices ---------- */
    private void showChoices() {
        choices = new LinearLayout(this); choices.setOrientation(LinearLayout.VERTICAL); choices.setGravity(Gravity.CENTER);
        choices.setBackground(root.getBackground().getConstantState().newDrawable().mutate()); choices.setClickable(true);
        choices.setPadding(dp(24), dp(24), dp(24), dp(24));
        root.addView(choices, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        pickScreen();
    }
    private void choiceHeader(String title) {
        ImageView orb = new ImageView(this);
        try (java.io.InputStream in = getAssets().open("assist/orb-still.png")) { orb.setImageBitmap(BitmapFactory.decodeStream(in)); } catch (Exception ignored) { }
        orb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams ol = new LinearLayout.LayoutParams(dp(96), dp(96)); ol.gravity = Gravity.CENTER_HORIZONTAL; ol.bottomMargin = dp(20);
        choices.addView(orb, ol);
        TextView t = label(title, 24, look.text, true); t.setGravity(Gravity.CENTER_HORIZONTAL);
        if (look.square()) t.setTypeface(labelFace);
        choices.addView(t, margins(0, 0, dp(32)));
    }
    private TextView choiceButton(String text, boolean primary) {
        TextView b = label(text, 16, primary ? look.onAccent() : look.text, true); b.setGravity(Gravity.CENTER);
        b.setBackground(primary ? round(look.accent, 0, 16) : round(look.surface(), look.border, 16));
        b.setClickable(true); b.setFocusable(true);
        choices.addView(b, sized(ViewGroup.LayoutParams.MATCH_PARENT, dp(54), 0, dp(12)));
        return b;
    }
    private boolean noWizardShown;
    private void pickScreen() {
        choices.removeAllViews(); noWizardShown = false;
        choiceHeader("Welcome to Wizard");
        choiceButton("I have a Wizard", true).setOnClickListener(v -> { fromChoices = true; startScan(); });
        choiceButton("I don't have one yet", false).setOnClickListener(v -> noWizardScreen());
    }
    private void noWizardScreen() {
        choices.removeAllViews(); noWizardShown = true;
        choiceHeader("Get Wizard on your Mac");
        // Why a computer (James, 8 Dec 2026), then where to go: two short lines.
        TextView m = label("Wizard is your own self-hosted AI, cloud, messenger and app manager, so it runs on your computer (Mac for now).", 16, look.text2, false);
        m.setGravity(Gravity.CENTER_HORIZONTAL);
        choices.addView(m, margins(0, 0, dp(16)));
        String where = "On your Mac, go to aiwizards.com/downloads";
        android.text.SpannableString sp = new android.text.SpannableString(where);
        int at = where.indexOf("aiwizards.com");
        sp.setSpan(new android.text.style.StyleSpan(Typeface.BOLD), at, where.length(), 0);
        sp.setSpan(new android.text.style.ForegroundColorSpan(look.text), at, where.length(), 0);
        TextView url = label("", 17, look.text2, false); url.setText(sp); url.setGravity(Gravity.CENTER_HORIZONTAL);
        url.setTextIsSelectable(true);
        url.setOnLongClickListener(v -> {
            android.content.ClipboardManager cb = getSystemService(android.content.ClipboardManager.class);
            if (cb != null) cb.setPrimaryClip(android.content.ClipData.newPlainText("Wizard downloads", "aiwizards.com/downloads"));
            android.widget.Toast.makeText(this, "Copied", android.widget.Toast.LENGTH_SHORT).show(); return true;
        });
        choices.addView(url, margins(0, 0, dp(32)));
        choiceButton("Back", false).setOnClickListener(v -> pickScreen());
    }
    private void hideChoices() { if (choices != null) { root.removeView(choices); choices = null; } }
    private void startScan() {
        new IntentIntegrator(this).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
                .setPrompt("Scan the Wizard QR in Setup").setBeepEnabled(false).setOrientationLocked(false).initiateScan();
    }

    /* ---------- Settings-styled pieces ---------- */
    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }
    private int radius(int r) { return look.square() ? dp(2) : dp(r); }
    private GradientDrawable round(int fill, int stroke, int r) {
        GradientDrawable g = new GradientDrawable(); g.setColor(fill); g.setCornerRadius(r >= 99 ? dp(99) : radius(r));
        if (stroke != 0) g.setStroke(Math.max(1, dp(1)), stroke);
        return g;
    }
    private TextView label(String value, float sp, int colour, boolean bold) {
        TextView t = new TextView(this); t.setText(value); t.setTextSize(sp); t.setTextColor(colour);
        t.setTypeface(bold ? Typeface.create("sans-serif-medium", Typeface.NORMAL) : Typeface.DEFAULT);
        t.setLineSpacing(0, 1.15f); return t;
    }
    /** .st-group h4: small, heavy, tracked, uppercase, muted. */
    private TextView groupLabel(String value) {
        TextView t = label(value.toUpperCase(java.util.Locale.ROOT), 11, look.muted, true);
        t.setTypeface(labelFace); t.setLetterSpacing(0.12f); t.setPadding(dp(4), 0, dp(4), dp(8)); return t;
    }
    /** .st-row: surface card, accent-soft icon tile, title + muted sub, chevron. */
    private LinearLayout row(String icon, String title, String sub) {
        LinearLayout r = new LinearLayout(this); r.setGravity(Gravity.CENTER_VERTICAL); r.setPadding(dp(12), dp(12), dp(12), dp(12));
        r.setBackground(round(look.surface(), look.border, 18)); r.setClickable(true); r.setFocusable(true);
        r.setContentDescription(title);
        TextView ic = label(icon, 17, look.accent, false); ic.setGravity(Gravity.CENTER); ic.setBackground(round(look.accentSoft(), 0, 12));
        r.addView(ic, new LinearLayout.LayoutParams(dp(34), dp(34)));
        LinearLayout tx = new LinearLayout(this); tx.setOrientation(LinearLayout.VERTICAL);
        TextView b = label(title, 15, look.text, true); TextView s = label(sub, 12.5f, look.muted, false);
        s.setEllipsize(TextUtils.TruncateAt.END);
        tx.addView(b); tx.addView(s, margins(dp(2), 0, 0));
        LinearLayout.LayoutParams txl = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); txl.leftMargin = dp(12); txl.rightMargin = dp(8);
        r.addView(tx, txl);
        r.addView(label("›", 22, look.muted, false));
        return r;
    }
    private LinearLayout.LayoutParams margins(int top, int sides, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top; p.bottomMargin = bottom; p.leftMargin = sides; p.rightMargin = sides; return p;
    }
    private LinearLayout.LayoutParams sized(int w, int h, int top, int bottom) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, h); p.topMargin = top; p.bottomMargin = bottom; return p;
    }
    private void say(String text, boolean problem) {
        status.setText(text); status.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
        status.setTextColor(problem ? look.text : look.text2);
        status.setPadding(problem ? dp(10) : dp(4), 0, dp(4), 0);
        if (problem) status.setBackground(accentBar());
        else status.setBackground(null);
    }
    /** .sc-error: a 2px accent rule on the left. */
    private android.graphics.drawable.Drawable accentBar() {
        android.graphics.drawable.ShapeDrawable line = new android.graphics.drawable.ShapeDrawable(); line.getPaint().setColor(look.accent);
        android.graphics.drawable.LayerDrawable l = new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{ line });
        l.setLayerWidth(0, dp(2)); l.setLayerGravity(0, Gravity.START | Gravity.FILL_VERTICAL); return l;
    }
    private void busy(boolean on) {
        connect.setEnabled(!on); scan.setEnabled(!on); address.setEnabled(!on);
        connect.setAlpha(on ? 0.5f : 1f); scan.setAlpha(on ? 0.5f : 1f);
    }

    private String installPath(Intent intent) {
        return intent == null || intent.getData() == null ? null : InstallLink.shellPath(intent.getData().toString());
    }
    private void prefill(Intent intent) {
        if (installPath(intent) != null) {
            if (!ServerSettings.origin(this).isEmpty()) returnToWizard();
            else say("Connect to your Wizard first, then review the shared app in the Store.", false);
            return;
        }
        if (intent.getData() == null) return;
        String origin = ServerOrigin.parse(intent.getData().toString());
        if (origin == null) say("That QR isn't a Wizard address. Scan the QR in Setup, not the Tailscale sign-in one.", true);
        else { address.setText(origin); say("Check the address, then tap Connect.", false); }
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); if (!checking) { if (intent.getData() != null) hideChoices(); prefill(intent); } }
    @Override protected void onSaveInstanceState(Bundle out) { out.putString("address", address.getText().toString());
        out.putBoolean("fromChoices", fromChoices);
        if (choices != null) out.putString("choices", noWizardShown ? "none" : "pick"); super.onSaveInstanceState(out); }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        IntentResult qr = IntentIntegrator.parseActivityResult(request, result, data);
        if (qr == null) { super.onActivityResult(request, result, data); return; }
        // From the first-run choice: any return lands on the connect form (scan again or type the address).
        boolean auto = fromChoices; fromChoices = false; hideChoices();
        if (qr.getContents() == null) { say("", false); return; }
        String origin = ServerOrigin.parse(qr.getContents());
        if (origin == null) say("That QR isn't a Wizard address. Scan the QR in Setup › Use Wizard on your phone.", true);
        else if (auto) { address.setText(origin); connect(); }
        else { address.setText(origin); say("Scanned. Check the address, then tap Connect.", false); }
    }
    private void connect() {
        if (checking) return;
        final String origin = ServerOrigin.parse(address.getText().toString(), BuildConfig.DEBUG);
        if (origin == null) { say("Enter your Wizard's https:// address, like https://wizard.your-tailnet.ts.net", true); return; }
        boolean[] net = ReachScreen.net(this);
        // A Tailscale address while Tailscale is off can't answer: show the guide now instead of waiting out the check.
        if (TailscaleGuide.applies(origin) && net[0] && !net[1]) { say("", false); guideMissing = null; showGuide(origin); return; }
        final int attempt = ++generation;
        checking = true; busy(true);
        say("Checking your Wizard…", false);
        InputMethodManager keyboard = getSystemService(InputMethodManager.class); if (keyboard != null) keyboard.hideSoftInputFromWindow(address.getWindowToken(), 0);
        new Thread(() -> {
            String error = null;
            try { WizardProbe.check(origin); }
            catch (Exception e) {
                error = "Couldn't reach that Wizard. Check the address and that Tailscale is on, then try again.";
                guideMissing = e instanceof java.net.UnknownHostException;
            }
            final String failure = error;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || generation != attempt) return;
                checking = false; busy(false);
                if (failure != null && TailscaleGuide.applies(origin)) { say("", false); showGuide(origin); return; }
                if (failure != null) { say(failure, true); return; }
                if (!ServerSettings.save(this, origin)) { say(ServerSwitchGuard.say(ServerSwitchGuard.blocker(this)), true); return; }
                returnToWizard();
            });
        }, "WizardConnect").start();
    }
    private void returnToWizard() {
        // App-session document tasks from the old box must not keep privileged bridges alive after a switch.
        android.app.ActivityManager am = getSystemService(android.app.ActivityManager.class);
        String install = installPath(getIntent());
        if (install == null && am != null) for (android.app.ActivityManager.AppTask task : am.getAppTasks()) {
            if (task.getTaskInfo().id != getTaskId()) task.finishAndRemoveTask();
        }
        Intent home = new Intent(this, MainActivity.class).addFlags(install == null
                ? Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK
                : Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (install != null) home.setData(android.net.Uri.parse(ServerSettings.origin(this) + install));
        startActivity(home); finish();
    }
    private void back() {
        if (guideOrigin != null) { hideGuide(); return; }
        if (choices != null) { if (choices.getChildCount() > 0 && !checking) pickScreen(); return; }
        if (checking) { generation++; checking = false; busy(false); say("", false); }
        if (!ServerSettings.origin(this).isEmpty()) returnToWizard();
        // Unconfigured root stays open. Camera/keyboard Back are consumed by their own nested surfaces first.
    }
    @Override public void onBackPressed() { back(); }

    /* ---------- Tailscale guide: checks again every few seconds and on return (from Tailscale or Google Play) ---------- */
    private void showGuide(String origin) {
        guideOrigin = origin;
        if (guide == null) {
            guide = new TailscaleGuideView(this, new TailscaleGuideView.Palette(look.base, look.text, look.text2, look.muted, look.accent,
                    look.accent, look.onAccent(), look.surface(), look.border), this::hideGuide);
            root.addView(guide.view(), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            root.requestApplyInsets(); // the root's listener pads the guide too
        }
        boolean[] net = ReachScreen.net(this);
        guideOn = net[1];
        if (!net[1]) guideMissing = null;
        guide.show(origin, net[1], guideMissing, ReachScreen.tailscaleInstalled(this));
        main.removeCallbacks(guideTick);
        main.postDelayed(guideTick, 4000);
    }
    private void hideGuide() {
        guideOrigin = null; generation++; guideChecking = false;
        main.removeCallbacks(guideTick);
        if (guide != null) guide.hide();
    }
    private void checkGuide() {
        main.removeCallbacks(guideTick);
        final String origin = guideOrigin;
        if (origin == null || !resumed || guideChecking) return;
        final boolean on = ReachScreen.net(this)[1];
        // A reason found while Tailscale was off (no ts.net name resolves then) says nothing once it's on.
        if (on != guideOn) { guideOn = on; guideMissing = null; }
        guide.show(origin, on, guideMissing, ReachScreen.tailscaleInstalled(this));
        final int attempt = ++generation;
        guideChecking = true;
        new Thread(() -> {
            boolean ok; Boolean missing = null;
            try { WizardProbe.check(origin); ok = true; }
            catch (Exception e) { ok = false; missing = e instanceof java.net.UnknownHostException; }
            final boolean reached = ok; final Boolean notFound = missing;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || generation != attempt || !origin.equals(guideOrigin)) return;
                guideChecking = false;
                if (reached && ServerSettings.save(this, origin)) { returnToWizard(); return; }
                // Only an answer found with Tailscale on the whole time counts.
                if (notFound != null && on && ReachScreen.net(this)[1]) { guideMissing = notFound; guide.show(origin, true, guideMissing, ReachScreen.tailscaleInstalled(this)); }
                main.postDelayed(guideTick, 4000);
            });
        }, "WizardGuideCheck").start();
    }
    @Override protected void onResume() { super.onResume(); resumed = true; if (guideOrigin != null) main.postDelayed(guideTick, 300); }
    @Override protected void onPause() { resumed = false; main.removeCallbacks(guideTick); super.onPause(); }
    @Override protected void onDestroy() { generation++; main.removeCallbacks(guideTick); super.onDestroy(); }
}
