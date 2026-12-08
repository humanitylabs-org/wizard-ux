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
    /* The quiet first half minute after a scan or Connect (TailscaleGuide.grace): the tailnet is still coming up, so a
     * failed check means "try again in a moment", shown as Connecting… with a spinner, never the Can't reach guide. */
    private long connectingSince;
    private String connectingOrigin; // the address the attempt started with: a retry never follows a changed one
    private final Runnable connectRetry = () -> {
        if (connectingSince == 0 || checking || connectingOrigin == null) return;
        if (!connectingOrigin.equals(ServerOrigin.parse(address.getText().toString(), BuildConfig.DEBUG))) { stopConnecting(); return; }
        connect();
    };
    /* First run only: the welcome (FirstRunView) over the form. "I have a Wizard" scans and connects; "I don't have one
     * yet" says where to get Wizard. The form below is only for "Enter address instead" and for Change Wizard. */
    private static final int SCAN = 0xc0de;
    private FirstRunView firstRun;
    private boolean fromChoices, manualFromWelcome;
    private TextView backButton, title, lead;
    private View scanLabel, typeLabel;
    private TextView note;
    private android.widget.ProgressBar spinner;
    /** The Connecting… spinner (grace after a scan): next to the status in the form, above it on the welcome. */
    private void spinning(boolean on) {
        if (spinner != null) spinner.setVisibility(on ? View.VISIBLE : View.GONE);
        if (firstRun != null) firstRun.spinning(on);
    }
    private int[] bars = new int[4];

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN | android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        look = WizardLook.load(this);
        if (look.square()) labelFace = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD);
        boolean switching = !ServerSettings.origin(this).isEmpty();
        if (switching && installPath(getIntent()) != null) { returnToWizard(); return; }
        getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);
        // Edge to edge: the glow runs under the status and navigation bars; the insets listener below pads the content.
        if (android.os.Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        if (android.os.Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);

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
                this.bars = new int[]{ bars.left, bars.top, bars.right, bars.bottom };
                if (firstRun != null) firstRun.insets(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            scroll.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            if (guide != null) guide.view().setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            bars = new int[]{ in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom() };
            if (firstRun != null) firstRun.insets(bars[0], bars[1], bars[2], bars[3]);
            return in.consumeSystemWindowInsets();
        });

        // Header: back (when there is a Wizard to go back to) + title, like a Settings sub-page.
        LinearLayout head = new LinearLayout(this); head.setGravity(Gravity.CENTER_VERTICAL);
        TextView back = label("‹", 26, look.text, false); back.setGravity(Gravity.CENTER);
        back.setBackground(round(look.surface(), look.border, 99)); back.setContentDescription(switching ? "Back to your Wizard" : "Back");
        back.setOnClickListener(v -> back()); back.setVisibility(switching ? View.VISIBLE : View.GONE); backButton = back;
        head.addView(back, new LinearLayout.LayoutParams(dp(40), dp(40)));
        title = label(switching ? "Change Wizard" : "Connect to your Wizard", 22, look.text, true);
        title.setTypeface(look.square() ? labelFace : Typeface.create("sans-serif-medium", Typeface.NORMAL));
        LinearLayout.LayoutParams tl = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); tl.leftMargin = dp(12);
        head.addView(title, tl);
        body.addView(head);

        ImageView orb = new ImageView(this);
        try (java.io.InputStream in = getAssets().open("assist/orb-still-wide.png")) { Bitmap b = BitmapFactory.decodeStream(in); orb.setImageBitmap(b); } catch (Exception ignored) { }
        orb.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams ol = new LinearLayout.LayoutParams(dp(132), dp(132)); ol.gravity = Gravity.CENTER_HORIZONTAL; ol.topMargin = dp(10); ol.bottomMargin = dp(-10);
        body.addView(orb, ol);
        lead = label(switching ? "Point this phone at another Wizard, or this one again." : "Link this phone to your Wizard.", 15, look.text2, false);
        lead.setGravity(Gravity.CENTER_HORIZONTAL);
        body.addView(lead, margins(dp(4), 0, dp(28)));

        // Scan: one Settings row.
        scanLabel = groupLabel("Scan"); body.addView(scanLabel);
        scan = row("▦", "Scan QR code", "On your Mac: Wizard › Settings › Phones\u00a0&\u00a0devices");
        scan.setOnClickListener(v -> { fromChoices = false; startScan(); });
        body.addView(scan, margins(0, 0, dp(16)));
        // The way back after a switch: the Wizard this phone was on before, one tap (an older Wizard's shell has no switcher).
        final String previous = switching ? ServerSettings.previous(this) : null;
        if (previous != null) {
            View previousRow = row("‹", "Back to your previous Wizard", previous.replace("https://", ""));
            previousRow.setOnClickListener(v -> { address.setText(previous); connect(); });
            body.addView(previousRow, margins(0, 0, dp(16)));
        }

        // Or type it.
        typeLabel = groupLabel("Or enter its address"); body.addView(typeLabel);
        address = new EditText(this); address.setTextColor(look.text); address.setHintTextColor(look.muted);
        address.setHint("https://your-wizard.ts.net"); address.setSingleLine(true); address.setTextSize(15);
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v, id, ev) -> { if (id == EditorInfo.IME_ACTION_GO) { connect(); return true; } return false; });
        address.setBackground(round(look.surface(), look.border, 14)); address.setPadding(dp(14), 0, dp(14), 0);
        address.setMinHeight(dp(52)); address.setContentDescription("Wizard address");
        if (android.os.Build.VERSION.SDK_INT >= 29) { address.setTextCursorDrawable(null); }
        body.addView(address, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        // The status line, with the Connecting… spinner beside it while the phone keeps trying (TailscaleGuide.grace).
        status = label("", 13, look.text2, false); status.setVisibility(View.GONE);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        spinner = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        spinner.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(look.accent)); spinner.setVisibility(View.GONE);
        spinner.setContentDescription("Connecting");
        LinearLayout statusRow = new LinearLayout(this); statusRow.setOrientation(LinearLayout.HORIZONTAL); statusRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams spinLp = new LinearLayout.LayoutParams(dp(18), dp(18)); spinLp.rightMargin = dp(8);
        statusRow.addView(spinner, spinLp);
        statusRow.addView(status, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        body.addView(statusRow, margins(dp(10), 0, 0));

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
        note = label("A QR code only fills in the address. Your Wizard still asks you to sign in.", 12, look.muted, false);
        note.setGravity(Gravity.CENTER_HORIZONTAL);
        body.addView(note, margins(dp(8), dp(4), 0));

        if (state != null) fromChoices = state.getBoolean("fromChoices");
        String screen = state == null ? (!switching && getIntent().getData() == null ? "pick" : null) : state.getString("choices");
        if ("manual".equals(screen)) manualForm();
        else if (screen != null) { showChoices(false); if ("none".equals(screen)) firstRun.showNoWizard(false); }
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

    /* ---------- First run: welcome, scanner, or (Enter address instead) the form ---------- */
    private void showChoices(boolean fade) {
        if (firstRun != null) return;
        manualForm(false);
        firstRun = new FirstRunView(this, look, root.getBackground().getConstantState().newDrawable().mutate(), () -> { fromChoices = true; startScan(); });
        firstRun.insets(bars[0], bars[1], bars[2], bars[3]);
        firstRun.showWelcome(false);
        root.addView(firstRun.view(), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (fade) { firstRun.view().setAlpha(0f); firstRun.view().animate().alpha(1f).setDuration(220).start(); }
        root.requestApplyInsets();
    }
    private void hideChoices() {
        if (firstRun == null) return;
        View v = firstRun.view(); firstRun = null;
        v.animate().alpha(0f).setDuration(200).withEndAction(() -> root.removeView(v)).start();
    }
    /** "Enter address instead" from the first-run scanner: the form, titled for typing, with Back to the welcome. */
    private void manualForm() { manualForm(true); hideChoices(); }
    private void manualForm(boolean on) {
        manualFromWelcome = on;
        if (!ServerSettings.origin(this).isEmpty()) return;
        backButton.setVisibility(on ? View.VISIBLE : View.GONE);
        title.setText(on ? "Enter your Wizard's address" : "Connect to your Wizard");
        lead.setText(on ? "Find it on your Mac in Wizard › Settings › Phones\u00a0&\u00a0devices." : "Link this phone to your Wizard.");
        scanLabel.setVisibility(on ? View.GONE : View.VISIBLE); scan.setVisibility(on ? View.GONE : View.VISIBLE);
        typeLabel.setVisibility(on ? View.GONE : View.VISIBLE); note.setVisibility(on ? View.GONE : View.VISIBLE);
        if (on) address.postDelayed(() -> {
            if (isFinishing() || !manualFromWelcome) return;
            address.requestFocus();
            if (android.os.Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) getWindow().getInsetsController().show(WindowInsets.Type.ime());
            else { InputMethodManager keyboard = getSystemService(InputMethodManager.class); if (keyboard != null) keyboard.showSoftInput(address, InputMethodManager.SHOW_IMPLICIT); }
        }, 250);
    }
    private void startScan() {
        startActivityForResult(new Intent(this, ScanActivity.class), SCAN);
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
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
        if (firstRun != null) firstRun.say(text, problem);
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
        if (firstRun != null) firstRun.busy(on);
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
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent);
        if (checking) return;
        if (connectingSince != 0) { stopConnecting(); say("", false); } // a new link ends the attempt between retries: nothing connects unasked
        if (intent.getData() != null && firstRun != null) { root.removeView(firstRun.view()); firstRun = null; }
        prefill(intent);
    }
    @Override protected void onSaveInstanceState(Bundle out) { out.putString("address", address.getText().toString());
        out.putBoolean("fromChoices", fromChoices);
        if (firstRun != null) out.putString("choices", firstRun.noWizardShown() ? "none" : "pick");
        else if (manualFromWelcome) out.putString("choices", "manual");
        super.onSaveInstanceState(out); }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request != SCAN) { super.onActivityResult(request, result, data); return; }
        // From the welcome: Back lands on the welcome again; a good code connects straight away.
        boolean auto = fromChoices && firstRun != null; fromChoices = false;
        if (result == ScanActivity.RESULT_MANUAL) { if (auto) manualForm(); else address.requestFocus(); return; }
        String text = result == RESULT_OK && data != null ? data.getStringExtra(ScanActivity.EXTRA_TEXT) : null;
        if (text == null) { say("", false); return; }
        String origin = ServerOrigin.parse(text, BuildConfig.DEBUG); // same rule as a typed address (debug: loopback fakes)
        if (origin == null) say("That code isn't a Wizard address. Scan the one in Wizard › Settings › Phones\u00a0&\u00a0devices on your Mac.", true);
        else if (auto) { address.setText(origin); stopConnecting(); connect(); } // a fresh scan, a fresh grace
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
        if (connectingSince == 0 || !origin.equals(connectingOrigin)) { connectingSince = android.os.SystemClock.elapsedRealtime(); connectingOrigin = origin; }
        boolean retrying = TailscaleGuide.applies(origin) && TailscaleGuide.grace(connectingSince, android.os.SystemClock.elapsedRealtime(), net[1]);
        say(retrying ? TailscaleGuide.CONNECTING : "Checking your Wizard…", false); spinning(retrying);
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
                checking = false;
                if (failure != null && TailscaleGuide.applies(origin) && TailscaleGuide.grace(connectingSince, android.os.SystemClock.elapsedRealtime(), ReachScreen.net(this)[1])) {
                    // Still inside the grace: keep the Connecting… spinner and try again in a moment (busy stays on).
                    say(TailscaleGuide.CONNECTING, false); spinning(true);
                    main.removeCallbacks(connectRetry); main.postDelayed(connectRetry, TailscaleGuide.GRACE_RETRY_MS);
                    return;
                }
                busy(false); spinning(false);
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
    private void stopConnecting() {
        connectingSince = 0; connectingOrigin = null; main.removeCallbacks(connectRetry); spinning(false);
        if (checking) { generation++; checking = false; }
        busy(false);
    }
    private void back() {
        if (guideOrigin != null) { hideGuide(); return; }
        if (firstRun != null) {
            if (checking || connectingSince != 0) { stopConnecting(); say("", false); }
            else if (firstRun.noWizardShown()) firstRun.showWelcome(true);
            return;
        }
        if (manualFromWelcome && ServerSettings.origin(this).isEmpty()) {
            stopConnecting();
            say("", false);
            InputMethodManager keyboard = getSystemService(InputMethodManager.class); if (keyboard != null) keyboard.hideSoftInputFromWindow(address.getWindowToken(), 0);
            showChoices(true); return;
        }
        if (checking || connectingSince != 0) { stopConnecting(); say("", false); }
        if (!ServerSettings.origin(this).isEmpty()) returnToWizard();
        // Unconfigured root stays open. Camera/keyboard Back are consumed by their own nested surfaces first.
    }
    @Override public void onBackPressed() { back(); }

    /* ---------- Tailscale guide: checks again every few seconds and on return (from Tailscale or Google Play) ---------- */
    private void showGuide(String origin) {
        guideOrigin = origin; connectingSince = 0; main.removeCallbacks(connectRetry); spinning(false);
        if (guide == null) {
            guide = new TailscaleGuideView(this, new TailscaleGuideView.Palette(look.base, look.text, look.text2, look.muted, look.accent,
                    look.accent, look.onAccent(), look.surface(), look.border), this::hideGuide);
            root.addView(guide.view(), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            root.requestApplyInsets(); // the root's listener pads the guide too
        } else guide.view().bringToFront(); // over the welcome, which may have been added after the guide (a scan from it)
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
    @Override protected void onDestroy() { generation++; main.removeCallbacks(guideTick); main.removeCallbacks(connectRetry); super.onDestroy(); }
}
