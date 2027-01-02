package ai.wizards.os;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import ai.wizards.os.assist.PageCamera;
import ai.wizards.os.downloads.DownloadsCallerPolicy;

/**
 * WizardOS: a native home for the owner's configured WizardOS shell.
 *
 * Rules this activity enforces:
 *  - Back never exits. Every Back is handed to the shell (window.__wosNativeBack), which closes the top
 *    overlay, leaves a thread/full-screen window, then returns to Home and stays there.
 *  - Only the private origin loads inside the app; any other link opens in the phone's browser.
 *  - The microphone is granted to the private origin only, after Android's own permission prompt.
 */
public class MainActivity extends androidx.fragment.app.FragmentActivity {
    static final String UA_TAG = " WizardOS-Android/" + BuildConfig.VERSION_NAME;
    private static final int REQ_MIC = 41;
    private static final int REQ_FILE = 42;
    private static final int REQ_SIDE_MIC = 43;

    static final String ACTION_LISTEN = "ai.wizards.os.action.LISTEN";
    static final String ACTION_SAY = "ai.wizards.os.action.SAY";
    /** Opens WizardOS on the side-button switch (Android's assistant settings gear lands here). */
    public static final String ACTION_SIDE_BUTTON = "ai.wizards.os.action.SIDE_BUTTON";
    /** Notifications and the Everywhere button open WizardOS on Settings / the Unsent list / a thread. */
    public static final String ACTION_SETTINGS = "ai.wizards.os.action.SETTINGS";
    /** With ACTION_SETTINGS: the Settings feature to open on (e.g. "photos-backup"). Older web ignores it. */
    public static final String EXTRA_SETTINGS_FOCUS = "ai.wizards.os.extra.SETTINGS_FOCUS";
    public static final String ACTION_UNSENT = "ai.wizards.os.action.UNSENT";
    public static final String ACTION_THREAD = "ai.wizards.os.action.THREAD";
    /** The floating orb's Screen button (voice typing / screenshots not set up yet) opens the setup dialog. */
    public static final String ACTION_ACCESSIBILITY = "ai.wizards.os.action.ACCESSIBILITY";
    public static final String EXTRA_THREAD = "ai.wizards.os.extra.THREAD";
    /** Food hands back to its canonical app id; the former intent action remains accepted. */
    public static final String ACTION_FOOD = "ai.wizards.os.action.FOOD";
    public static final String ACTION_USUALS = "ai.wizards.os.action.USUALS"; // migration alias for installed callers
    private static final int REQ_EVERYWHERE = 44;
    private static final int REQ_CAMERA = 45;
    private static final int REQ_APP_NOTIFY = 46;
    private static final int REQ_LOCATION = 47; // an app that declared location asked for it (AppLocation)
    private static final int REQ_WIZARD_SCAN = 48; // Add a Wizard › Scan QR code: Connect's own scanner (ScanActivity)
    private static java.lang.ref.WeakReference<MainActivity> current = new java.lang.ref.WeakReference<>(null);
    private boolean everywhereSetup; // James is on Android's "Display over other apps" page
    private boolean sideSetupActive; // the user tapped Turn on and is in the system picker
    private boolean a11ySetup;       // James is on Android's Accessibility / App info page for voice typing
    private android.app.AlertDialog a11yDialog;
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    private String pendingHandoff; // JSON handed to window.__wosHandoff once the shell is ready
    private int handoffTries;
    /** In-app Downloads (ai.wizards.os.downloads): events waiting for the shell to take them on the private downloads port. */
    private final java.util.ArrayDeque<String> pendingDownloads = new java.util.ArrayDeque<>();
    private int downloadsTries;
    private final ai.wizards.os.downloads.Downloads.Listener downloadsListener = json -> main.post(() -> queueDownloadPush(json));
    private SelectionWebView web;
    private FrameLayout root;
    private PermissionRequest pendingMic;
    private GeolocationPermissions.Callback pendingGeo; // waiting on Android's location prompt (AppLocation)
    private String pendingGeoOrigin;
    private ValueCallback<Uri[]> pendingFiles;
    private java.io.File pendingPhoto; // the empty file the camera writes the page's photo into (issue 1534)
    private WebChromeClient.FileChooserParams pendingChooser; // waiting on the CAMERA prompt
    /** The native "can't reach your Wizard" screen over the WebView (ReachScreen / ReachPolicy). */
    private ReachScreen reach;
    /** Recovery mode's card (wizard-ux issue 1775); null on a normal start. */
    private RecoveryScreen recovery;
    private static String recoveryPausedMeeting; // the live meeting recovery mode paused (this process), resumed by Start normally
    private volatile boolean mainFailed; // this main-frame load failed: its error page must not count as "landed"
    private volatile String wantUrl;     // the page the last main-frame load was for (Try again reloads it)
    private boolean resumed;
    /* Wizard-ux issue 2312: a hung page is recovered on the phone, never blamed on the network (ReachPolicy.NoPaint). */
    private int noPaintRecoveries;   // page processes ended in a row with nothing painted since
    private int slowMarks;           // give-up marks passed for this load with the box answering
    private boolean freshLoad;       // the next page loads past the HTTP cache (until it paints)
    private boolean safeLoad;        // the next shell load is safe mode (?safe=1), until it paints
    private int commitSeq;           // bumped on every main-frame start and commit: a probe across one is no verdict
    private long unresponsiveSince;  // uptime the WebView first said its page process stopped answering, 0 when it answers
    private long lastHangRebuild;    // uptime of the last rebuild after a hang that came after a paint, 0 for none
    /* Wizard-ux issue 2313: the can't-reach screen's in-app recovery (ReachActions). */
    private int restartTaps;         // Restart Wizard taps since the last paint (the second one is safe mode)
    private boolean lastRestartSafe; // the last Restart Wizard was a safe-mode one
    private int reachHealthStatus;   // the box's last health answer while the screen was up (-1 none, 0 not asked)
    private boolean reachHealthAsking;
    private String lastLoadError;    // the last main-frame load error (for Send a report)
    private WebView endingPage;      // a page whose process is being ended: its late callbacks never count
    /* Wizard-ux issue 2347: the page is checked after taps (ReachPolicy.touchProbe). */
    private long touchProbeAt;       // uptime of the first unanswered check of this series, 0 when none is running
    private boolean touchProbeAnswered; // the page ran a check's script since this series began
    private boolean touchProbeQueued;  // a check after a tap is waiting to run
    private boolean jsDialog;        // a page alert/confirm/prompt showed since the page last answered a check (it holds the page's script)
    /* Wizard-ux issue 2347, reopened: the taps this app handed to the page (TapWatch), newest last. */
    private final java.util.ArrayList<TapWatch.Tap> pageTaps = new java.util.ArrayList<>();
    private android.net.ConnectivityManager.NetworkCallback netWatch;
    /** Native-parity features (background recorder, share, reply notifications, in-app update): device/DeviceBridge. */
    private ai.wizards.os.device.DeviceBridge device;
    private Bridge shellBridge; // window.WizardOSNative
    private NativeGate gate; // non-null: the browser owner boundary is on and the bridges are the shell origin's only
    // Every open Wizard window (the shell, pinned app sessions): all of them gate at once when the boundary turns on.
    private static final java.util.Set<MainActivity> LIVE = java.util.Collections.newSetFromMap(new java.util.WeakHashMap<>());

    /**
     * WizardOSNative and WizardOSDevice. Off (the default): both go into the WebView as they always have, which puts them
     * in every frame. With the browser owner boundary on for this box (the shell said so, Bridge.browserBoundary), app
     * windows are sandboxed and must not reach them, so only the gate goes in and the shell's own origin gets both back
     * from a document-start script (NativeGate; wizard-os#133, issue 1430).
     */
    private void installNativeBridges(WebView target) {
        gate = null;
        LIVE.add(this);
        String origin = ai.wizards.os.device.AppState.primaryOrigin(this);
        if (NativeGate.on(this, origin)) { armGate(target, origin); return; }
        target.addJavascriptInterface(shellBridge, "WizardOSNative");
        target.addJavascriptInterface(device, "WizardOSDevice");
    }

    /** Takes effect on the next page load. Without document-start scripts (a very old WebView) the shell gets no bridge. */
    private void armGate(WebView target, String origin) {
        target.removeJavascriptInterface("WizardOSNative");
        target.removeJavascriptInterface("WizardOSDevice");
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
            android.util.Log.w("WizardOSGate", "browser boundary on, WebView lacks DOCUMENT_START_SCRIPT: no native bridge");
            return;
        }
        NativeGate g = new NativeGate(NativeGate.named(shellBridge, device));
        try {
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(target, g.shim(), java.util.Collections.singleton(origin));
        } catch (RuntimeException e) {
            android.util.Log.w("WizardOSGate", "browser boundary on, no document-start script: no native bridge", e);
            return;
        }
        target.addJavascriptInterface(g, NativeGate.NAME);
        gate = g;
    }

    /** The shell (core/shell-token.js, top-level page only) says whether this box has the boundary on. */
    private void browserBoundary(boolean on) {
        if (web == null) return;
        String origin = ai.wizards.os.device.AppState.primaryOrigin(this);
        NativeGate.remember(this, origin, on);
        // Turning off needs nothing now: the gate keeps working, and the next WebView registers the bridges as before.
        // The native calls' shell token goes at once (ShellToken).
        // Turning on: every open window gates now, not only the one whose shell said so.
        if (!on) { ai.wizards.os.device.ShellToken.clear(this); return; }
        for (MainActivity a : new java.util.ArrayList<>(LIVE)) a.gateNow(origin);
    }

    /**
     * Gates this window's WebView and reloads it, because bridge changes only reach the next page load: the page and
     * frames already open keep the old bridges until then. At most once per WebView (after that the gate is in place),
     * so a page can never make it reload again.
     */
    /**
     * The shell page hands over the box's shell token so the app's own native calls to owner routes carry it
     * (ShellToken). Taken only while this WebView's bridges are gated: then only the shell origin's own page can call
     * here (NativeGate), never an app frame, so no page can plant a token of its own.
     */
    private void shellToken(String token) {
        if (web == null || gate == null || !ai.wizards.os.device.ShellToken.valid(token)) return;
        ai.wizards.os.device.ShellToken.set(this, ai.wizards.os.device.AppState.primaryOrigin(this), token);
    }

    private void gateNow(String origin) {
        if (web == null || gate != null || isFinishing() || isDestroyed()) return;
        if (!origin.equals(ai.wizards.os.device.AppState.primaryOrigin(this))) return;
        armGate(web, origin);
        if (gate != null) web.reload();
    }
    private ai.wizards.os.mizel.MizelBridge mizel; // window.wizardMizelPort, private origin only
    private ai.wizards.os.audio.BackgroundAudioBridge audio;
    private ai.wizards.os.apps.AppsBridge apps; // window.wizardAppsPort: the shell only (Android Apps relay)
    private ai.wizards.os.photos.PhotosBridge photos; // window.wizardPhotosPort: Settings › Photos backup (web page)

    private String screenCaptureId;

    /** Same established main-frame/origin boundary as wizardAppsPort; hosted app frames cannot request captures. */
    private void installScreenPort(WebView target) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        java.util.Set<String> origins = new java.util.HashSet<>();
        origins.add(ai.wizards.os.device.AppState.primaryOrigin(this));
        androidx.webkit.WebViewCompat.addWebMessageListener(target, "wizardScreenPort", origins,
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (!isMainFrame || web != target || sourceOrigin == null) return;
                    String source = sourceOrigin.getScheme() + "://" + sourceOrigin.getHost()
                            + (sourceOrigin.getPort() == -1 ? "" : ":" + sourceOrigin.getPort());
                    if (!origins.contains(source)) return;
                    String data = message == null ? null : message.getData();
                    if (data != null && data.startsWith("cancel:")) {
                        String id = data.substring(7);
                        if (id.equals(screenCaptureId)) screenCaptureId = null;
                        return;
                    }
                    new Bridge().captureScreen(data);
                });
    }

    /** Bumped on the UI thread at every main-frame page start: an admitted Downloads message is stale after a load. */
    private volatile androidx.webkit.JavaScriptReplyProxy downloadsReply; // main-frame shell document's port, set only after admission
    private volatile long downloadsReplyEpoch = -1;
    private volatile long downloadsEpoch;
    private final java.util.concurrent.ExecutorService downloadsIo = java.util.concurrent.Executors.newSingleThreadExecutor();

    /**
     * In-app Downloads port (web/core/downloads.js): the same main-frame/origin boundary as wizardScreenPort, and the
     * ONLY way the page reaches the downloads list. It replaces four frame-blind JavascriptInterface methods that every
     * hosted-app iframe could call. Rules and tests: downloads/DownloadsCallerPolicy. Without WEB_MESSAGE_LISTENER the
     * port is simply absent (fail closed). A denied message gets no answer and runs nothing.
     */
    private void installDownloadsPort(WebView target) {
        if (!DownloadsCallerPolicy.supported(
                androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER))) return;
        java.util.Set<String> origins = new java.util.HashSet<>();
        origins.add(ai.wizards.os.device.AppState.primaryOrigin(this));
        try {
            androidx.webkit.WebViewCompat.addWebMessageListener(target, DownloadsCallerPolicy.NAME, origins,
                    (view, message, sourceOrigin, isMainFrame, reply) -> onDownloadsMessage(target, view, message, sourceOrigin, isMainFrame, reply));
        } catch (RuntimeException e) {
            android.util.Log.w("WizardDownloads", "addWebMessageListener failed: no downloads port", e);
        }
    }

    private final DownloadsCallerPolicy.Actions downloadsActions = new DownloadsCallerPolicy.Actions() {
        @Override public String list() { return ai.wizards.os.downloads.Downloads.listJson(MainActivity.this); }
        @Override public String open(String id) { return ai.wizards.os.downloads.Downloads.open(MainActivity.this, id); }
        @Override public String cancel(String id) { return ai.wizards.os.downloads.Downloads.cancel(MainActivity.this, id); }
        @Override public String remove(String id) { return ai.wizards.os.downloads.Downloads.remove(MainActivity.this, id); }
    };

    /** Runs on the UI thread (WebView listener thread): admission, then the work, with the navigation re-checked. */
    private void onDownloadsMessage(WebView target, WebView view, androidx.webkit.WebMessageCompat message, Uri sourceOrigin,
                                    boolean isMainFrame, androidx.webkit.JavaScriptReplyProxy reply) {
        final String primary = DownloadsCallerPolicy.normalizeOrigin(ai.wizards.os.device.AppState.primaryOrigin(this));
        final String source = sourceOrigin == null ? null
                : DownloadsCallerPolicy.originOf(sourceOrigin.getScheme(), sourceOrigin.getHost(), sourceOrigin.getPort());
        final DownloadsCallerPolicy.Verdict verdict = DownloadsCallerPolicy.admit(true,
                view == target && web == target, isMainFrame, primary, source, web == null ? null : web.getUrl());
        if (verdict != DownloadsCallerPolicy.Verdict.ALLOW) return; // no answer, no action
        // Events (download finished, ...) go back through the proxy of the last ADMITTED main-frame message, onto the port the shell
        // module holds privately. A denied frame never gets here, so it can never become the event target.
        downloadsReply = reply;
        downloadsReplyEpoch = downloadsEpoch;
        // getData() throws for ArrayBuffer messages; only plain strings are requests.
        final String data = message != null && message.getType() == androidx.webkit.WebMessageCompat.TYPE_STRING ? message.getData() : null;
        final DownloadsCallerPolicy.Request req = DownloadsCallerPolicy.parse(data);
        if (req == null) return;
        final long epoch = downloadsEpoch;
        if (!req.isList()) { // open / cancel / remove: admitted and carried out in this one UI-thread task, so no load can land between
            String out = DownloadsCallerPolicy.handle(verdict, data, downloadsActions);
            if (out != null) postDownloadsReply(reply, out, target, epoch, primary);
            return;
        }
        try {
            downloadsIo.execute(() -> { // the list reads DownloadManager off the UI thread; the answer is re-checked before it is posted
                final String out = DownloadsCallerPolicy.execute(req, downloadsActions);
                main.post(() -> postDownloadsReply(reply, out, target, epoch, primary));
            });
        } catch (java.util.concurrent.RejectedExecutionException ignored) { } // the activity is going away
    }

    /**
     * Save port (wizard-ux issue 2519, web/core/chat-kit.js saveFile): bytes the shell holds (a blob:/data: picture in the
     * viewer) go straight into Downloads, never the share sheet. The Downloads port's admission rules
     * (DownloadsCallerPolicy.admit: this WebView, the main frame, the Wizard's own origin, the shell on top), so a hosted
     * iframe can't fill Downloads. Rules and tests: downloads/SavePortPolicy. Without WEB_MESSAGE_LISTENER it is absent.
     */
    private void installSavePort(WebView target) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        java.util.Set<String> origins = new java.util.HashSet<>();
        origins.add(ai.wizards.os.device.AppState.primaryOrigin(this));
        try {
            androidx.webkit.WebViewCompat.addWebMessageListener(target, ai.wizards.os.downloads.SavePortPolicy.NAME, origins,
                    (view, message, sourceOrigin, isMainFrame, reply) -> onSaveMessage(target, view, message, sourceOrigin, isMainFrame, reply));
        } catch (RuntimeException e) {
            android.util.Log.w("WizardDownloads", "addWebMessageListener failed: no save port", e);
        }
    }

    private void onSaveMessage(WebView target, WebView view, androidx.webkit.WebMessageCompat message, Uri sourceOrigin,
                               boolean isMainFrame, androidx.webkit.JavaScriptReplyProxy reply) {
        final String primary = DownloadsCallerPolicy.normalizeOrigin(ai.wizards.os.device.AppState.primaryOrigin(this));
        final String source = sourceOrigin == null ? null
                : DownloadsCallerPolicy.originOf(sourceOrigin.getScheme(), sourceOrigin.getHost(), sourceOrigin.getPort());
        if (DownloadsCallerPolicy.admit(true, view == target && web == target, isMainFrame, primary, source,
                web == null ? null : web.getUrl()) != DownloadsCallerPolicy.Verdict.ALLOW) return; // no answer, no action
        final String data = message != null && message.getType() == androidx.webkit.WebMessageCompat.TYPE_STRING ? message.getData() : null;
        final ai.wizards.os.downloads.SavePortPolicy.Request req = ai.wizards.os.downloads.SavePortPolicy.parse(data);
        if (req == null) return;
        final long epoch = downloadsEpoch;
        try {
            downloadsIo.execute(() -> { // the write runs off the UI thread; the answer is re-checked before it is posted
                final String out = ai.wizards.os.downloads.SavePortPolicy.reply(req.id,
                        ai.wizards.os.downloads.SaveToDownloads.save(MainActivity.this, req.b64, req.name, req.mime));
                main.post(() -> postDownloadsReply(reply, out, target, epoch, primary));
            });
        } catch (java.util.concurrent.RejectedExecutionException ignored) { } // the activity is going away
    }

    private void postDownloadsReply(androidx.webkit.JavaScriptReplyProxy reply, String out, WebView target, long epoch, String primary) {
        if (!DownloadsCallerPolicy.stillCurrent(epoch, downloadsEpoch, web == target, primary, web == null ? null : web.getUrl())) return;
        try { reply.postMessage(out); } catch (RuntimeException ignored) { }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollCaptureCrashGuard.install();
        // A page's mic never leaves the phone's Bluetooth in call mode (wizard-ux issue 2106).
        ai.wizards.os.audio.CommRouteGuard.install(this);
        // The removed switch wizard/pin-reach-answer (wizard-ux issue 1607) kept its copy here; it is always on now.
        if (!(this instanceof AppSessionActivity)) deleteSharedPreferences("reach-answer");
        // The same for the removed switch wizard/app-windows (wizard-os issue 650).
        if (!(this instanceof AppSessionActivity)) AppWindows.forgetOldSwitch(this);
        // The same for the removed switch wizard/phone-badge-look (wizard-ux issue 1669); badges drawn before redraw once.
        if (!(this instanceof AppSessionActivity)) ai.wizards.os.badge.BadgeLook.upgrade(this);
        // And for the removed switches wizard/assist-attach (wizard-os issue 655) and wizard/assist-agent-note (wizard-ux issue 1528).
        if (!(this instanceof AppSessionActivity)) ai.wizards.os.assist.AssistAttach.forgetOldSwitch(this);
        if (ai.wizards.os.device.AppState.origin(this).isEmpty()) {
            startActivity(new Intent(this, ConnectActivity.class)); finish(); return;
        }
        // An app's icon opens the main Wizard, before this window makes a page of its own (wizard-ux issue 3161).
        if (this instanceof AppSessionActivity && ((AppSessionActivity) this).handToWizard()) return;
        // Recovery mode (wizard-ux issue 1775, on for everyone): the last start froze
        // or never finished, so this one is the shell only with the meeting recorder and uploads paused.
        final boolean recoveryStart = !(this instanceof AppSessionActivity) && StartGuard.begin(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(5, 3, 12));
        // targetSdk 35+ (now 36) draws edge to edge. The page itself runs under the status bar so its background reaches the
        // top of the glass (James, 10 Oct: "like Telegram"); the shell keeps its content clear of the bar with the
        // inset it is told (--nat-t). Only the side cutouts, the navigation bar and the keyboard still pad the view.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                // Immersive full screen: the bars are hidden and only the keyboard pushes the shell up.
                int types = immersive ? WindowInsets.Type.ime()
                        : WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout();
                android.graphics.Insets i = insets.getInsets(types);
                int cut = insets.getInsets(WindowInsets.Type.displayCutout()).top;
                reportCutout(cut);
                reportTop(immersive ? 0 : Math.max(cut, insets.getInsets(WindowInsets.Type.statusBars()).top));
                v.setPadding(i.left, 0, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            return insets; // API 28-29 do not draw edge to edge; the system already keeps content clear
        });
        // Let the window extend into the camera cutout; the insets listener decides when content actually goes there.
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        getWindow().setAttributes(lp);
        setContentView(root);
        buildWebView();
        if (this instanceof AppSessionActivity) pinShotShow(); // over the WebView, under the connection screen
        reach = new ReachScreen(this, root, this::retryReach, this::openTailscale, new ReachActions.Actions() {
            @Override public void restart() { restartWizard(); }
            @Override public void troubleshoot() { openTroubleshooter(); }
            @Override public void report() { sendReachReport(); }
        });
        if (recoveryStart && StartGuard.paused()) showRecovery();
        watchNetwork();
        if (state != null && ai.wizards.os.device.AppState.origin(this).equals(state.getString("serverOrigin"))) web.restoreState(state);
        if (this instanceof AppSessionActivity && web.getUrl() != null && !((AppSessionActivity)this).acceptsUrl(web.getUrl())) web.clearHistory();
        if (web.getUrl() == null || (this instanceof AppSessionActivity && !((AppSessionActivity)this).acceptsUrl(web.getUrl()))) go(startUrl(getIntent()));
        installBack();
        if (!(this instanceof AppSessionActivity)) ai.wizards.os.everywhere.EverywhereService.setAppVoiceRemote(cmd -> main.post(() -> {
            if (web != null) web.evaluateJavascript("(window.__wosVoiceCmd && window.__wosVoiceCmd(" + Handoff.quote(cmd) + "))", null);
        }));
        if (!(this instanceof AppSessionActivity)) {
            if (ACTION_ACCESSIBILITY.equals(getIntent().getAction())) { getIntent().setAction(Intent.ACTION_MAIN); main.post(() -> offerAccessibility(true)); }
            linkIntent(getIntent().getData());
            queueHandoff(getIntent());
            device.onIntent(getIntent());
        }
    }

    /* ---- App windows (wizard-os issue 650): a link to a Wizard app opens
     * that app's own window (AppWindows). Only right after a real tap here, or once after a link intent to an app. ---- */
    private long tapUpAt = 0, linkIntentAt = 0, appWindowAt = 0;
    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent e) {
        // Wizard-ux issue 2347, reopened: each tap handed to the page is kept for the check after it (TapWatch).
        if (e.getActionMasked() == android.view.MotionEvent.ACTION_DOWN && pagePainted && web != null) keepPageTap(e);
        if (e.getActionMasked() == android.view.MotionEvent.ACTION_UP) {
            tapUpAt = android.os.SystemClock.elapsedRealtime();
            // Wizard-ux issue 2347: after a tap, check the page still runs script (one series at a time).
            // A check already waiting is never put off by more taps (someone tapping a frozen screen keeps tapping).
            if (pagePainted && web != null && touchProbeAt == 0 && !touchProbeQueued) { touchProbeQueued = true; main.postDelayed(touchProbe, ReachPolicy.TOUCH_PROBE_AFTER_MS); }
        }
        return super.dispatchTouchEvent(e);
    }
    /** A touch that lands on the page (not on a native screen over it) is kept: where on the WebView, and when. */
    private void keepPageTap(android.view.MotionEvent e) {
        final WebView w = web;
        if (w.getVisibility() != View.VISIBLE || !w.isAttachedToWindow() || (reach != null && reach.isShowing())) return;
        int[] at = new int[2];
        w.getLocationInWindow(at);
        float x = e.getX() - at[0], y = e.getY() - at[1];
        if (x < 0 || y < 0 || x >= w.getWidth() || y >= w.getHeight()) return;
        android.view.ViewParent parent = w.getParent();
        if (parent instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) parent;
            int[] o = new int[2];
            for (int i = g.indexOfChild(w) + 1; i < g.getChildCount(); i++) {
                View v = g.getChildAt(i);
                if (v.getVisibility() != View.VISIBLE || v.getAlpha() == 0f) continue;
                v.getLocationInWindow(o);
                if (e.getX() >= o[0] && e.getY() >= o[1] && e.getX() < o[0] + v.getWidth() && e.getY() < o[1] + v.getHeight()) return; // a native screen took it
            }
        }
        long now = android.os.SystemClock.uptimeMillis();
        pageTaps.add(new TapWatch.Tap(x, y, now));
        while (pageTaps.size() > 12 || (!pageTaps.isEmpty() && now - pageTaps.get(0).at > ReachPolicy.DEAF_WINDOW_MS)) pageTaps.remove(0);
    }

    /** This app was opened with a link to an app (…/wizard-os-home/?open=<id>, e.g. from a notification). */
    private void linkIntent(Uri data) {
        try {
            if (data != null && Origin.isInApp(this, data) && data.getQueryParameter("open") != null) linkIntentAt = android.os.SystemClock.elapsedRealtime();
        } catch (RuntimeException malformed) { /* not a link to an app */ }
    }
    void evalJs(String js) { if (web != null) web.evaluateJavascript(js, null); }
    private boolean openAppWindow(String appId, String path, String name) {
        final String id = String.valueOf(appId), at = AppWindows.path(path);
        if (!HomeScreenPolicy.validId(id) || at == null) return false;
        // This app's own window keeps its links in place.
        if (this instanceof AppSessionActivity && id.equals(HomeScreenShortcuts.appId(this, getIntent()))) return false;
        final Intent launch;
        synchronized (this) {
            long now = android.os.SystemClock.elapsedRealtime();
            if (!AppWindows.admitted(now, tapUpAt, linkIntentAt, appWindowAt)) return false;
            if (!(tapUpAt > 0 && now - tapUpAt <= AppWindows.TAP_MS)) linkIntentAt = 0; // a link intent opens one window
            try { launch = AppWindows.intent(this, id, at, name); } catch (RuntimeException noOrigin) { return false; }
            appWindowAt = now;
        }
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try { startActivity(launch); } catch (RuntimeException e) { android.util.Log.w("WizardAppWindows", "could not open " + id, e); }
        });
        return true;
    }

    private void buildWebView() {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true); // QA build only
        web = new SelectionWebView(this); // its own text-selection menu in chats (SelectionWebView)
        web.setBackgroundColor(Color.rgb(5, 3, 12));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (pinShot != null) pinShot.bringToFront(); // and under a pinned window's cover (wizard-ux issue 2464)
        if (reach != null) reach.toFront(); // a rebuilt WebView goes under the connection screen
        if (recovery != null) recovery.toFront(); // and under recovery mode's card
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + UA_TAG + " WizardOS-DocScroll");
        // Wizard-ux issue 2312: a page rebuilt after a hang loads past the HTTP cache until it paints (landed resets it).
        s.setCacheMode(freshLoad ? WebSettings.LOAD_NO_CACHE : WebSettings.LOAD_DEFAULT);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        shellBridge = new Bridge(); // WizardOSNative: registered with WizardOSDevice below (installNativeBridges)
        if (this instanceof AppSessionActivity && androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web,
                "if(window!==top){try{top.WizHomeScreenPolicy?.installPresentationStorage(window)}catch(_){}}",
                java.util.Collections.singleton(HomeScreenShortcuts.origin(this)));
        }
        installScreenPort(web);
        installDownloadsPort(web);
        installSavePort(web);
        if (!(this instanceof AppSessionActivity)) HomeScreenShortcuts.attach(this, web);
        if (photos != null) photos.detach();
        photos = ai.wizards.os.photos.PhotosBridge.install(this, web); // status/settings only; no media or credentials
        if (!StartGuard.paused()) ai.wizards.os.photos.BackupScheduler.schedule(this); // recovery mode: uploads wait
        String carried = null; // a share or recovery action the replaced page never received (wizard-ux issue 2313)
        if (device != null) { device.onPageStarted(); carried = device.handOff(); }
        device = new ai.wizards.os.device.DeviceBridge(this, web);
        device.takeOver(carried);
        installNativeBridges(web);
        if (mizel != null) mizel.detach();
        mizel = ai.wizards.os.mizel.MizelBridge.install(web, ai.wizards.os.device.AppState.origin(this));
        if (apps != null) apps.detach();
        apps = ai.wizards.os.apps.AppsBridge.install(this, web, device);
        if (audio != null) audio.detach();
        audio = ai.wizards.os.audio.BackgroundAudioBridge.install(this, web);

        // A WebView cannot save files. Anything it is asked to download (an APK, a PDF, an export) goes to
        // Android's download manager, so the file lands in Downloads with a notification you can tap to open or install.
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> downloadOutside(url, userAgent, disposition, mime));
        // A page process that stops answering is saved with the UI-thread freezes (wizard-ux#1762), so a frozen screen
        // tells us whether page JS or native code was stuck.
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) web.setWebViewRenderProcessClient(new android.webkit.WebViewRenderProcessClient() {
            @Override public void onRenderProcessUnresponsive(WebView v, android.webkit.WebViewRenderProcess p) {
                HangWatch.webviewUnresponsive(MainActivity.this);
                pageUnresponsive(v, p);
            }
            @Override public void onRenderProcessResponsive(WebView v, android.webkit.WebViewRenderProcess p) {
                unresponsiveSince = 0;
                HangWatch.webviewResponsive(MainActivity.this);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (req.isForMainFrame() && MainActivity.this instanceof AppSessionActivity && !((AppSessionActivity)MainActivity.this).acceptsUrl(u.toString())) {
                    // Explicit public http(s) links retain the system-browser utility.
                    // Same-box, shell, custom-scheme and gestureless hops are never forwarded.
                    if (req.hasGesture() && ("https".equals(u.getScheme()) || "http".equals(u.getScheme()))
                            && !HomeScreenShortcuts.origin(MainActivity.this).equals(u.getScheme() + "://" + u.getEncodedAuthority())
                            && !Origin.isPrivate(MainActivity.this, u) && u.getPath() != null && !Origin.isShellPath(u.getPath())) {
                        openOutside(u); return true;
                    }
                    // Never route a rejected task navigation through ACTION_VIEW: a same-box
                    // shell/deep link can resolve back to MainActivity and mutate Wizard desks.
                    Toast.makeText(MainActivity.this,"Use Android Home to switch apps",Toast.LENGTH_SHORT).show();
                    return true;
                }
                if (Origin.isPrivate(MainActivity.this, u) || ai.wizards.os.device.AppState.isQaPage(MainActivity.this, u)) { if (req.isForMainFrame()) navStarted(u.toString()); return false; }
                if (!req.isForMainFrame()) return false; // hosted app frames stay inside their window
                openOutside(u);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // A load replaced by a newer one (Try again over a hanging attempt) is not a failure of the new one.
                if (req.isForMainFrame() && err.getErrorCode() == ERROR_UNKNOWN && String.valueOf(err.getDescription()).contains("ERR_ABORTED")) return;
                // Unreachable: stay on this Wizard's own name and show the Retry screen (never the retired name).
                if (req.isForMainFrame()) { mainFailed = true; loadFailed(String.valueOf(err.getDescription())); }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, android.webkit.WebResourceResponse resp) {
                // A file link in a page (Pages, an app) the server refused or doesn't have: say so, it never becomes a download (issue 3473).
                String file = resp == null ? null : ai.wizards.os.downloads.DownloadsPolicy.failedLink(req.isForMainFrame(), req.hasGesture(),
                        req.getRequestHeaders() == null ? null : req.getRequestHeaders().get("Accept"), resp.getStatusCode(), req.getUrl().getLastPathSegment());
                if (file != null) Toast.makeText(MainActivity.this, ai.wizards.os.downloads.DownloadsPolicy.failedText(file), Toast.LENGTH_LONG).show();
                // The gateway answered but the Wizard behind it didn't (502 while it restarts): same screen, it retries.
                if (!req.isForMainFrame() || resp == null || !ReachPolicy.httpFailure(resp.getStatusCode())) return;
                mainFailed = true;
                loadFailed("Wizard answered " + resp.getStatusCode());
            }

            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (req.isForMainFrame() && MainActivity.this instanceof AppSessionActivity && !((AppSessionActivity)MainActivity.this).acceptsUrl(req.getUrl().toString())) {
                    return new android.webkit.WebResourceResponse("text/html","UTF-8",new java.io.ByteArrayInputStream("<!doctype html><h2>App session unavailable</h2><p>Use Android Home to return to Wizard.</p>".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                }
                // Reloads and anything else not started by go() or a link: watch it too (not reached when a service
                // worker answers the page, hence go() and shouldOverrideUrlLoading). Never intercepts anything.
                if (req.isForMainFrame()) {
                    final String u = req.getUrl().toString();
                    if (!u.equals(wantUrl)) { wantUrl = u; mainFailed = false; main.post(MainActivity.this::armReach); }
                }
                // Instant home-screen apps (wizard-ux issue 1830): a pinned window's app files come from the phone
                // (PinCache); null for anything it does not keep, which passes through as before.
                else if (pinCache != null) {
                    PinCache.Reply kept = pinCache.answer(req.getUrl().toString(), req.getMethod(), false, req.getRequestHeaders());
                    if (kept != null) return PinInstant.response(kept);
                }
                return null;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                // A commit (also a same-document hop). Never fires for a load that was abandoned or still hangs.
                // The Wizard answered (wizard-ux issue 1607): Connecting stops, the give-up mark waits for a paint.
                if (view == endingPage || view != web) return; // a page being ended or replaced (wizard-ux issue 2313)
                commitSeq++;
                answered(url);
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                // A real page painted: the connection screen leaves by itself (also after Tailscale comes back).
                // Same host as the load we're waiting on, so a late paint of an abandoned attempt can't count, nor
                // one from a page whose process is being ended (wizard-ux issue 2313: it reset a safe-mode restart).
                if (view == endingPage || view != web) return;
                if (qaSkipPaints > 0 && MainActivity.this instanceof AppSessionActivity) { qaSkipPaints--; return; }
                if (isWeb(url) && !mainFailed && sameHost(url, wantUrl)) landed();
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                commitSeq++;
                if (device != null) device.onPageStarted();
                pageUrl = url;
                screenCaptureId = null;
                downloadsEpoch++; // a new page load revokes every earlier Downloads admission
                setKeepAwake(false);
                if (apps != null) apps.onVaultPageStarted();
                // A new page has no take in it: a take the old page recorded in the WebView is gone (issue 2317).
                if (!(MainActivity.this instanceof AppSessionActivity)) ai.wizards.os.everywhere.EverywhereService.appPageGone(MainActivity.this, "page load");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                topSent = -1; cutoutSent = -1; reportTop(topPx); reportCutout(cutoutPx); // a reload starts fresh: push both again
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Never let a renderer crash take the app down: rebuild the WebView and go home.
                if (view != web) return true; // a page already replaced, and destroyed by rebuildPage (wizard-ux issues 2312, 2313)
                // Wizard-messenger issue 598: a page the app did not end itself is saved with why it went, and sent.
                if (view != endingPage) HangWatch.pageRebuilt(MainActivity.this, "renderer", 0, HangWatch.rendererGone(MainActivity.this,
                        detail.didCrash(), detail.rendererPriorityAtExit(), MainActivity.this instanceof AppSessionActivity));
                if (!(MainActivity.this instanceof AppSessionActivity)) ai.wizards.os.everywhere.EverywhereService.appPageGone(MainActivity.this, "renderer gone");
                rebuildPage();
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // Wizard-ux issue 2347: a page alert/confirm/prompt holds the page's script while the owner reads it; the
            // check after a tap must not take that for a frozen page. Android shows its own dialog as before (false).
            @Override public boolean onJsAlert(WebView v, String url, String message, android.webkit.JsResult r) { jsDialog = true; return false; }
            @Override public boolean onJsConfirm(WebView v, String url, String message, android.webkit.JsResult r) { jsDialog = true; return false; }
            @Override public boolean onJsPrompt(WebView v, String url, String message, String value, android.webkit.JsPromptResult r) { jsDialog = true; return false; }
            @Override public boolean onJsBeforeUnload(WebView v, String url, String message, android.webkit.JsResult r) { jsDialog = true; return false; }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleWebPermission(request));
            }

            // Location (wizard-ux issue 1629, AppLocation): only reached for a frame the shell let ask (Maps).
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                runOnUiThread(() -> handleGeolocation(origin, callback));
            }

            @Override
            public void onGeolocationPermissionsHidePrompt() {
                runOnUiThread(() -> { pendingGeo = null; pendingGeoOrigin = null; });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                PageCamera.drop(pendingPhoto);
                pendingPhoto = null;
                pendingFiles = cb;
                pendingChooser = null;
                if (PageCamera.galleryType(params.getAcceptTypes(), params.isCaptureEnabled()) == null
                        && !PageCamera.plainFile(params.getAcceptTypes(), params.isCaptureEnabled())
                        && PageCamera.wantsImages(params.getAcceptTypes()) && PageCamera.needsPermission(MainActivity.this)) {
                    pendingChooser = params;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    return true;
                }
                if (openChooser(params, true)) return true;
                pendingFiles = null;
                return false;
            }
        });
    }

    /* A page's file picker (wizard-ux issue 1534). WebView's own createIntent() is a plain ACTION_GET_CONTENT that
     * ignores `capture`, so Camera buttons opened the gallery. Now, as in Chrome: capture + images opens the camera
     * straight away; images without capture shows the usual picker with Camera beside it. No camera app (or no
     * camera allowed): the plain picker, as before. */
    private boolean openChooser(WebChromeClient.FileChooserParams params, boolean camera) {
        String[] accept = params.getAcceptTypes();
        if (openGallery(params)) return true;
        Intent cam = null;
        // File (accept "*/*", wizard-ux issue 1634): the file picker straight away, no Camera/Files chooser.
        if (camera && PageCamera.wantsImages(accept) && !PageCamera.plainFile(accept, params.isCaptureEnabled())) {
            try {
                pendingPhoto = PageCamera.newPhoto(this);
                cam = PageCamera.captureIntent(PageCamera.uriOf(this, pendingPhoto));
            } catch (java.io.IOException | RuntimeException e) {
                PageCamera.drop(pendingPhoto);
                pendingPhoto = null;
            }
        }
        if (cam != null && PageCamera.direct(accept, params.isCaptureEnabled())) {
            try {
                startActivityForResult(cam, REQ_FILE);
                return true;
            } catch (ActivityNotFoundException | SecurityException e) {
                cam = null; // no camera app: the picker below
            }
        }
        if (cam != null && cam.resolveActivity(getPackageManager()) == null) cam = null;
        if (cam == null) {
            PageCamera.drop(pendingPhoto);
            pendingPhoto = null;
        }
        try {
            Intent pick = params.createIntent();
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
            pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent go = pick;
            if (cam != null) {
                go = Intent.createChooser(pick, null);
                go.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
            }
            startActivityForResult(go, REQ_FILE);
            return true;
        } catch (ActivityNotFoundException e) {
            PageCamera.drop(pendingPhoto);
            pendingPhoto = null;
            return false;
        }
    }

    /* Photo or video (wizard-ux issue 1634): a picture/video input without capture opens the system picture picker
     * straight away, with no Camera/Files chooser (Camera is its own menu item). Older Android without the picker,
     * or a picker that will not start: false, so openChooser keeps its old picker. */
    private boolean openGallery(WebChromeClient.FileChooserParams params) {
        String type = PageCamera.galleryType(params.getAcceptTypes(), params.isCaptureEnabled());
        if (type == null) return false;
        int limit;
        if (Build.VERSION.SDK_INT >= 33) limit = android.provider.MediaStore.getPickImagesMaxLimit();
        else if (Build.VERSION.SDK_INT >= 30 && android.os.ext.SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2) limit = 100;
        else return false;
        boolean many = params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        Intent pick = PageCamera.galleryIntent(type, many ? limit : 1);
        if (pick.resolveActivity(getPackageManager()) == null) return false;
        try {
            startActivityForResult(pick, REQ_FILE);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    /* ---------------- Back: always a step inside WizardOS, never an exit ---------------- */

    private void installBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("MissingSuperCall") // Back never exits: super would finish the activity
    @Override
    public void onBackPressed() {
        handleBack(); // API < 33; never calls super, so Back can never finish the activity
    }

    void handleBack() {
        if (reach != null && reach.isOffline()) { retryReach(); return; } // Back on the connection screen: try again, stay
        web.evaluateJavascript("(window.__wosNativeBack ? window.__wosNativeBack() : 'nojs')", result -> {
            String r = result == null ? "" : result.replace("\"", "");
            // An app window a link opened (wizard-os issue 650): Back at the app's start returns to the link's window.
            if ("root".equals(r) && this instanceof AppSessionActivity && ((AppSessionActivity)this).backToLink()) return;
            if (!r.equals("nojs") && !r.isEmpty() && !r.equals("null")) return; // the shell handled it
            if (this instanceof AppSessionActivity) return; // not-yet-loaded sessions consume Back too
            // The shell is not loaded (or is a page off the shell): step back in the WebView, else go home.
            String url = web.getUrl();
            if (web.canGoBack()) web.goBack();
            else if (url == null || !url.startsWith(ai.wizards.os.device.AppState.homeUrl(this))) go(ai.wizards.os.device.AppState.homeUrl(this));
            else Toast.makeText(this, "You're home", Toast.LENGTH_SHORT).show();
        });
    }

    /* ---------------- Links, intents, errors ---------------- */

    String startUrl(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        String target = data != null && Origin.isInApp(MainActivity.this, data) ? inAppUrl(data.toString()) : null;
        if (target != null) return target;
        return ai.wizards.os.device.AppState.homeUrl(this); // HOME_URL; QA builds may point at a fake Wizard
    }

    /** An in-app link (already checked by Origin.isInApp: this Wizard's own name). */
    static String inAppUrl(String url) {
        return url;
    }

    private volatile String pageUrl;

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (this instanceof AppSessionActivity) return; // document root owns resume; no workspace handoff/navigation
        setIntent(intent);
        Uri data = intent.getData();
        linkIntent(data);
        if (data != null && Origin.isInApp(MainActivity.this, data)) {
            // An app's icon handed its app to this Wizard (wizard-ux issue 2713): a Wizard page already showing (its link
            // handlers registered) opens it through its own router, without a reload (unsaved work stays); otherwise load it.
            if (intent.getBooleanExtra(AppWindows.EXTRA_IN_WIZARD, false) && web != null && pageUrl != null
                    && Origin.isShell(MainActivity.this, Uri.parse(pageUrl))) {
                final String url = inAppUrl(data.toString());
                web.evaluateJavascript("(function(){try{return !!(window.WizCore&&WizCore.deeplink&&WizCore.deeplink.ready&&WizCore.deeplink.route("
                    + org.json.JSONObject.quote(url) + "));}catch(e){return false;}})()", r -> { if (!"true".equals(r)) go(url); });
            } else go(inAppUrl(data.toString()));
        }
        if (ACTION_ACCESSIBILITY.equals(intent.getAction())) { intent.setAction(Intent.ACTION_MAIN); main.post(() -> offerAccessibility(true)); return; }
        queueHandoff(intent);
        device.onIntent(intent);
    }

    /* ---------------- Assistant handoff (the side-key app opens WizardOS) ----------------
     * LISTEN opens the orb listening. SAY carries words (EXTRA_TEXT) that appear as a draft James sends with one
     * tap; nothing is ever sent on another app's behalf. */
    void queueHandoff(Intent intent) {
        if (intent == null) return;
        String act = intent.getAction();
        String json = ACTION_SIDE_BUTTON.equals(act) ? "{\"action\":\"side-button\"}"
                : ACTION_SETTINGS.equals(act) ? Handoff.settings(intent.getStringExtra(EXTRA_SETTINGS_FOCUS))
                : ACTION_UNSENT.equals(act) ? "{\"action\":\"unsent\"}"
                : (ACTION_FOOD.equals(act) || ACTION_USUALS.equals(act)) ? "{\"action\":\"food\"}"
                : ACTION_THREAD.equals(act) && intent.getStringExtra(EXTRA_THREAD) != null
                    ? "{\"action\":\"thread\",\"id\":" + Handoff.quote(intent.getStringExtra(EXTRA_THREAD)) + "}"
                : Handoff.json(act, intent.getStringExtra(Intent.EXTRA_TEXT));
        if (json == null) return;
        if (ACTION_THREAD.equals(act)) android.util.Log.i("WizardHandoff", "open thread " + intent.getStringExtra(EXTRA_THREAD)); // QA: notification → thread
        intent.setAction(Intent.ACTION_MAIN); // a handoff runs once, not again on rotation/restore
        pendingHandoff = json;
        handoffTries = 0;
        main.removeCallbacks(deliverHandoff);
        main.post(deliverHandoff);
    }

    private final Runnable deliverHandoff = new Runnable() {
        @Override
        public void run() {
            if (pendingHandoff == null || web == null) return;
            final String json = pendingHandoff;
            web.evaluateJavascript("(window.__wosHandoff ? window.__wosHandoff(" + json + ") : false)", r -> {
                if ("true".equals(r)) { if (json.equals(pendingHandoff)) pendingHandoff = null; return; }
                if (++handoffTries < 60) main.postDelayed(this, 300); // shell still loading: retry for ~18 s
                else pendingHandoff = null;
            });
        }
    };

    /** Hands one Downloads event (start | done | failed | sync) to the shell; retries while the shell is still loading. */
    private void queueDownloadPush(String json) {
        if (json == null) return;
        if (pendingDownloads.size() >= 8) pendingDownloads.pollFirst();
        pendingDownloads.addLast(json);
        downloadsTries = 0;
        main.removeCallbacks(deliverDownloads);
        main.post(deliverDownloads);
    }

    private final Runnable deliverDownloads = new Runnable() {
        @Override
        public void run() {
            final String json = pendingDownloads.peekFirst();
            if (json == null || web == null) return;
            // Download names go only to the main-frame shell document that has talked to us on the port in THIS page load.
            final String primary = DownloadsCallerPolicy.normalizeOrigin(ai.wizards.os.device.AppState.primaryOrigin(MainActivity.this));
            final androidx.webkit.JavaScriptReplyProxy proxy = downloadsReply;
            final String envelope = proxy != null && downloadsReplyEpoch == downloadsEpoch
                    && DownloadsCallerPolicy.canPush(primary, web.getUrl()) ? DownloadsCallerPolicy.eventEnvelope(json) : null;
            if (envelope == null) { // not the shell right now (loading, another page, port not opened yet): retry briefly, then the page's own list read catches up
                if (++downloadsTries < 60) main.postDelayed(this, 300); else pendingDownloads.clear();
                return;
            }
            try { proxy.postMessage(envelope); } catch (RuntimeException e) { // the document went away: try again for a while
                if (++downloadsTries < 60) main.postDelayed(this, 300); else pendingDownloads.clear();
                return;
            }
            pendingDownloads.remove(json);
            if (!pendingDownloads.isEmpty()) main.post(this);
        }
    };

    private void downloadOutside(String url, String userAgent, String disposition, String mime) {
        Uri u = Uri.parse(url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) { openOutside(u); return; }
        String name = ai.wizards.os.downloads.DownloadsPolicy.saveName(null);
        try {
            // The server's own name first (filename* included), then the address's; Android's guess reads only a lone
            // attachment; filename="x" (issue 1342) and renames an .apk sent as octet-stream to .bin (issue 3473).
            name = ai.wizards.os.downloads.DownloadsPolicy.saveName(ai.wizards.os.downloads.DownloadsPolicy.fileName(
                    disposition, u.getLastPathSegment(), mime, android.webkit.URLUtil.guessFileName(url, disposition, mime)));
            if (ai.wizards.os.downloads.GallerySavePolicy.toGallery(android.os.Build.VERSION.SDK_INT, u.getScheme(), mime, name)) {
                saveToGallery(url, userAgent, name, ai.wizards.os.downloads.GallerySavePolicy.mediaType(mime, name));
                return;
            }
            final java.io.File dir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS);
            name = ai.wizards.os.downloads.DownloadsPolicy.uniqueName(name, n -> new java.io.File(dir, n).exists()
                    || ai.wizards.os.downloads.Downloads.inFlightName(this, n)); // DownloadManager never overwrites: the same file twice would fail
            // Android's tray always shows the progress (issue 3473). When the shell's Downloads port is live, Wizard's own banner
            // says it finished, so Android's "complete" heads-up over the app is left out (issue 1342).
            // One that finishes while Wizard is in the background gets Wizard's own quiet tray note (Downloads.onComplete).
            boolean shellShows = downloadsReply != null && downloadsReplyEpoch == downloadsEpoch;
            android.app.DownloadManager.Request r = new android.app.DownloadManager.Request(u)
                    .setMimeType(mime)
                    .setTitle(name)
                    .setNotificationVisibility(ai.wizards.os.downloads.DownloadsPolicy.trayVisibility(shellShows))
                    .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, name);
            if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
            String cookie = android.webkit.CookieManager.getInstance().getCookie(url);
            if (cookie != null) r.addRequestHeader("Cookie", cookie);
            long downloadId = ((android.app.DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            try { ai.wizards.os.downloads.Downloads.track(this, downloadId, name, mime, shellShows); } catch (RuntimeException ignored) { } // the list is extra; the download itself already runs
            Toast.makeText(this, "Downloading " + name + " · it'll be in Downloads", Toast.LENGTH_SHORT).show();
        } catch (RuntimeException e) {
            android.util.Log.w("WizardDownloads", "start refused: " + e);
            // No download manager / storage refused: say so, and let the browser (never this app again) fetch it.
            Toast.makeText(this, ai.wizards.os.downloads.DownloadsPolicy.refusedText(name), Toast.LENGTH_LONG).show();
            openInOwnBrowser(u);
        }
    }

    /** A photo (wizard-ux issue 2651): straight into Gallery, and the toast says how it ended (GallerySave). */
    private void saveToGallery(String url, String userAgent, String name, String mime) {
        final android.content.Context app = getApplicationContext();
        Toast.makeText(app, ai.wizards.os.downloads.GallerySavePolicy.savingText(name), Toast.LENGTH_SHORT).show();
        ai.wizards.os.downloads.GallerySave.start(app, url, android.webkit.CookieManager.getInstance().getCookie(url), userAgent, name, mime,
                text -> main.post(() -> Toast.makeText(app, text, Toast.LENGTH_SHORT).show()));
    }

    private void openInOwnBrowser(Uri u) {
        Intent view = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
        // This app may claim its own Wizard's links: send them to the default browser explicitly.
        android.content.pm.ResolveInfo ri = getPackageManager().resolveActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).addCategory(Intent.CATEGORY_BROWSABLE), android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
        String pkg = ri == null || ri.activityInfo == null ? null : ri.activityInfo.packageName;
        if (pkg != null && !"android".equals(pkg) && !getPackageName().equals(pkg)) view.setPackage(pkg);
        try { startActivity(view); }
        catch (ActivityNotFoundException e) {
            try { startActivity(Intent.createChooser(new Intent(Intent.ACTION_VIEW, u), "Open in")); }
            catch (ActivityNotFoundException e2) { Toast.makeText(this, "No browser can open that link", Toast.LENGTH_SHORT).show(); }
        }
    }

    private void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app can open that link", Toast.LENGTH_SHORT).show();
        }
    }

    /**
     * Browser panel (settings.json links.panel, on by default; the shell calls this unless it is false): an outside link
     * opens in a Custom Tab over Wizard, launched into this task so its X or Back lands on the chat it was tapped from.
     * The default browser's Custom Tab, else any installed Custom Tabs browser, Brave first (PanelLinks.pick), else the
     * existing default-browser open.
     */
    private void openPanel(Uri u) {
        if (openInApp(u)) return;
        android.content.pm.PackageManager pm = getPackageManager();
        java.util.List<String> providers = new java.util.ArrayList<>();
        try {
            for (android.content.pm.ResolveInfo ri : pm.queryIntentServices(new Intent(androidx.browser.customtabs.CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION), 0))
                if (ri.serviceInfo != null) providers.add(ri.serviceInfo.packageName);
        } catch (RuntimeException ignored) { }
        android.content.pm.ResolveInfo def = pm.resolveActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).addCategory(Intent.CATEGORY_BROWSABLE), android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
        String pkg = PanelLinks.pick(providers, def == null || def.activityInfo == null ? null : def.activityInfo.packageName, getPackageName());
        if (pkg == null) { openInOwnBrowser(u); return; }
        androidx.browser.customtabs.CustomTabColorSchemeParams dark = new androidx.browser.customtabs.CustomTabColorSchemeParams.Builder()
                .setToolbarColor(PanelLinks.TOOLBAR).setNavigationBarColor(PanelLinks.TOOLBAR).build();
        androidx.browser.customtabs.CustomTabsIntent tab = new androidx.browser.customtabs.CustomTabsIntent.Builder()
                .setColorScheme(androidx.browser.customtabs.CustomTabsIntent.COLOR_SCHEME_DARK)
                .setDefaultColorSchemeParams(dark).setColorSchemeParams(androidx.browser.customtabs.CustomTabsIntent.COLOR_SCHEME_DARK, dark)
                .setShowTitle(true).setShareState(androidx.browser.customtabs.CustomTabsIntent.SHARE_STATE_DEFAULT).build();
        tab.intent.setPackage(pkg);
        try { tab.launchUrl(this, u); }
        catch (ActivityNotFoundException | SecurityException e) { openInOwnBrowser(u); }
    }

    /**
     * A link an installed app owns (YouTube, Spotify, Instagram, Maps…) opens in that app, the way every Android app does,
     * before the browser panel (wizard-ux issue 1948: Custom Tabs never hand their first URL to an app). It follows
     * Android's own per-app "Open supported links" choice: Android 11+ starts only a non-browser app the system would
     * pick for the link (FLAG_ACTIVITY_REQUIRE_NON_BROWSER), else throws and the panel opens as before. Never for a link
     * this app claims itself (the owner's own Wizard), so it can't loop back into Wizard. True when an app took it.
     */
    private boolean openInApp(Uri u) {
        android.content.pm.PackageManager pm = getPackageManager();
        Intent view = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
        java.util.List<String> handlers = new java.util.ArrayList<>();
        try {
            for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(view, android.content.pm.PackageManager.MATCH_ALL))
                if (ri.activityInfo != null) handlers.add(ri.activityInfo.packageName);
        } catch (RuntimeException ignored) { }
        if (PanelLinks.claimsSelf(handlers, getPackageName())) return false;
        if (Build.VERSION.SDK_INT >= 30) {
            view.addFlags(Intent.FLAG_ACTIVITY_REQUIRE_NON_BROWSER);
        } else {
            java.util.List<String> browsers = new java.util.ArrayList<>(), preferred = new java.util.ArrayList<>();
            try {
                for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(new Intent(Intent.ACTION_VIEW, Uri.parse("https://no-app-owns-this.invalid/")).addCategory(Intent.CATEGORY_BROWSABLE), android.content.pm.PackageManager.MATCH_ALL))
                    if (ri.activityInfo != null) browsers.add(ri.activityInfo.packageName);
                for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(view, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY))
                    if (ri.activityInfo != null) preferred.add(ri.activityInfo.packageName);
            } catch (RuntimeException e) { return false; }
            String app = PanelLinks.appFor(preferred, browsers, getPackageName());
            if (app == null) return false;
            view.setPackage(app);
        }
        try { startActivity(view); return true; }
        catch (ActivityNotFoundException | SecurityException e) { return false; } // no app owns it: the panel, as before
    }

    /* ---------------- Can't reach your Wizard (James, 12 Oct: Tailscale off gave a pure black screen) ----------------
     * Every main-frame load arms two marks. A page that paints (onPageCommitVisible) disarms them and hides the screen.
     * CONNECTING_MS: no network or Tailscale off → say why now; else "Connecting to your Wizard…".
     * GIVE_UP_MS or a load error / 5xx: the offline screen. The load keeps going underneath; the app retries on
     * return to the app, on a network change (Tailscale turning on), and every RETRY_MS while in front. */

    static boolean isWeb(String url) {
        return url != null && (url.startsWith("https://") || url.startsWith("http://"));
    }

    static String noFragment(String u) {
        int i = u.indexOf('#');
        return i < 0 ? u : u.substring(0, i);
    }

    static boolean sameHost(String a, String b) {
        if (a == null || b == null) return false;
        String ha = Uri.parse(a).getHost(), hb = Uri.parse(b).getHost();
        return ha != null && ha.equalsIgnoreCase(hb);
    }

    private final Runnable reachMark = () -> {
        if (reach == null) return;
        boolean[] n = ReachScreen.net(this);
        if (ReachPolicy.failNow(n[0], n[1], ServerOrigin.needsTailscale(ai.wizards.os.device.AppState.origin(this)))) showOffline(null);
        // Instant home-screen apps (wizard-ux issue 1830): a Wizard window was answered a moment ago on this network, so
        // a pinned window leaves Connecting out; Can't reach still comes at GIVE_UP_MS if nothing paints.
        else if (this instanceof AppSessionActivity && PinInstant.skipConnecting(this)) { android.util.Log.i("WizardOSReach", "connecting skipped: reached recently"); reachEvent("connecting", "skipped", true); }
        else { pinShotHide("Connecting"); reach.connecting(); pollReachHealth(); reachEvent("connecting", "skipped", false); }
    };

    private final Runnable reachGiveUp = () -> giveUp(null, false);

    /** Bumped by every new watch of a load and by a paint, so a late health answer can't act on a later load. */
    private int reachWatch = 0;
    /** The watch whose health check is on its way (-1: none), so a burst of hang signals asks the box once. */
    private int askingWatch = -1;

    /**
     * Nothing painted (the give-up mark, a load error past its quiet tries, or a page process that didn't run script):
     * no network or Tailscale off say so at once, as before. Otherwise the box's own health check decides first
     * (wizard-ux issue 2312; pinned windows since issue 1830): only a box that doesn't answer gets the can't-reach screen
     * or the Tailscale guide. A box that answers is waited for, or its page is recovered here (ReachPolicy.noPaint).
     */
    private void giveUp(String why, boolean hung) {
        if (reach == null || web == null) return;
        if (ReachScreen.why(this) != ReachPolicy.Why.NOT_ANSWERING) { showOffline(why); return; }
        final int watch = reachWatch;
        if (askingWatch == watch) return; // the box is being asked for this load already
        askingWatch = watch;
        final boolean failed = mainFailed;
        final android.content.Context app = getApplicationContext();
        new Thread(() -> {
            int status = PinInstant.health(app);
            main.post(() -> {
                if (askingWatch == watch) askingWatch = -1;
                if (reach != null) { reachHealthStatus = status; reach.health(status); } // wizard-ux issue 2313
                if (status == -1) boxQuietAt = android.os.SystemClock.uptimeMillis();
                if (watch != reachWatch || failed != mainFailed || pagePainted || isFinishing() || isDestroyed()) return;
                ReachPolicy.NoPaint next = ReachPolicy.noPaint(status, hung, failed, slowMarks, noPaintRecoveries, !(this instanceof AppSessionActivity), pageAnswered);
                android.util.Log.i("WizardOSReach", "nothing painted: box " + status + (hung ? ", page process stuck" : "")
                        + (failed ? ", load failed" : "") + ", " + slowMarks + " marks, " + noPaintRecoveries + " recoveries: " + next);
                reachEvent("noPaint", "health", status, "hung", hung, "failed", failed, "answered", pageAnswered, "marks", slowMarks,
                        "recoveries", noPaintRecoveries, "decision", next.name(), "deviceNet", DeviceNet.state(this));
                switch (next) {
                    case CANT_REACH: showOffline(why); break;
                    case WAIT: slowMarks++; keepWaiting(failed); break;
                    case RELOAD: reloadPage(); break;
                    case RECOVER: recoverPage(false); break;
                    default: recoverPage(true); break;
                }
            });
        }, "reach-health").start();
    }

    /** The box answers: never the can't-reach screen. Connecting (a pinned window keeps its cover), the next mark, and
     *  for a load that failed a quiet try again. */
    private void keepWaiting(boolean failed) {
        connectingCover();
        main.removeCallbacks(reachGiveUp);
        main.postDelayed(reachGiveUp, ReachPolicy.GIVE_UP_MS);
        main.removeCallbacks(hangProbe);
        if (!failed) main.postDelayed(hangProbe, ReachPolicy.HANG_PROBE_MS);
        else {
            main.removeCallbacks(quietRetry);
            quietPending = true;
            main.postDelayed(quietRetry, ReachPolicy.quietRetryDelay(quietTries++));
        }
    }

    /** Wizard-ux issue 3161: a pinned window the box answers, whose page runs script but hasn't painted at a mark: the
     *  same page loads again past the cache under its cover, keeping its marks, so the next mark rebuilds it. */
    private void reloadPage() {
        if (web == null) return;
        reachWatch++; // a health answer still on its way is for the load being replaced
        slowMarks++;
        freshLoad = true;
        web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
        mainFailed = false;
        String u = isWeb(wantUrl) ? wantUrl : startUrl(getIntent());
        wantUrl = u;
        keepWaiting(false);
        android.util.Log.w("WizardOSReach", "nothing painted with the box answering: loading the page again past the cache");
        reachEvent("reload", "marks", slowMarks);
        web.loadUrl(u);
    }

    /** Wizard-ux issue 3161: a pinned window that hasn't painted tries a new load at once (the box answers again, or the
     *  network really changed): the load that began on a stale tunnel may hang with no error and is never retried. */
    private void freshTry(String why) {
        if (web == null || reach == null) return;
        android.util.Log.i("WizardOSReach", "fresh load: " + why);
        reachEvent("fresh", "why", why);
        if (reach.isOffline()) { retryReach(); return; }
        go(isWeb(wantUrl) ? wantUrl : startUrl(getIntent()));
    }

    private boolean pinned() { return this instanceof AppSessionActivity; }
    boolean pagePainted() { return pagePainted; }
    /** The main Wizard is opening at an app whose icon was tapped, and nothing has painted yet (wizard-ux issue 3161). */
    private boolean iconLoad() { return !pinned() && !pagePainted && AppWindowsPolicy.isIconLink(wantUrl); }
    /** Loads that start again the moment the box is back: an app's own window and an icon tap. Others keep their marks. */
    private boolean opensApp() { return pinned() || iconLoad(); }

    /** Wizard-ux issue 3161: the page being watched committed since its load began (navStarted; a reloadPage keeps it). */
    private boolean pageAnswered;
    /** Wizard-ux issue 3161: when the box's health check last didn't answer (uptime ms, 0: not yet). */
    private long boxQuietAt;
    /** Emulator checks (PinInstantScenario) only: this many next paints of a pinned page are not seen, as on a phone
     *  whose page was served and never painted. */
    static volatile int qaSkipPaints = 0;

    /** A pinned window (or an icon tap's main Wizard) whose page hasn't painted, with a load being watched. */
    private boolean pinnedWaiting() {
        return opensApp() && !pagePainted && web != null && reach != null && isWeb(wantUrl);
    }

    private String windowKind;
    /** Wizard-ux issue 3161: which window a diagnostics event came from ("main", "app-session:<app id>"). */
    String windowKind() {
        if (windowKind == null) windowKind = ReachPolicy.windowKind(pinned(), pinned() ? HomeScreenShortcuts.appId(this, getIntent()) : null);
        return windowKind;
    }

    /** Wizard-ux issue 3161: a reach step goes to the diagnostics ring with its window (numbers and short reasons only,
     *  never a URL or page text), so a window stuck on Connecting can be read back from the box. */
    void reachEvent(String what, Object... kv) {
        Object[] all = new Object[kv.length + 2];
        all[0] = "window"; all[1] = windowKind();
        System.arraycopy(kv, 0, all, 2, kv.length);
        ScrollCaptureDiagnostics.record("Reach." + what, ScrollCaptureDiagnostics.fields(all));
    }

    /** Connecting over a page that hasn't painted: an offline screen already up gives way to it. */
    private void connectingCover() {
        if (reach == null) return;
        if (reach.isOffline()) { main.removeCallbacks(reachRetry); reach.hide(); }
        if (this instanceof AppSessionActivity && pinShot != null) return; // the pinned window's cover stays
        pinShotHide("Connecting");
        reach.connecting();
        pollReachHealth();
    }

    /**
     * Wizard-ux issue 2312: the box answers and the page doesn't. The page process is ended (a hung one never comes back)
     * and a fresh page loads the shell past the HTTP cache; with `safe`, in safe mode (no Try new features switches,
     * nothing restored), so a switch that breaks the shell can't lock the owner out. Connecting covers it meanwhile.
     */
    private void recoverPage(boolean safe) {
        reachWatch++; // a health answer still on its way is for the page being ended
        noPaintRecoveries++;
        freshLoad = true;
        safeLoad = safe && !(this instanceof AppSessionActivity);
        connectingCover();
        main.removeCallbacks(reachMark);
        main.removeCallbacks(reachGiveUp);
        main.removeCallbacks(hangProbe);
        main.removeCallbacks(quietRetry);
        quietPending = false;
        android.util.Log.w("WizardOSReach", "recovering the page" + (safeLoad ? " in safe mode" : "") + " (" + noPaintRecoveries + ")");
        reachEvent("recover", "safe", safeLoad, "recoveries", noPaintRecoveries);
        final WebView ended = web;
        endingPage = ended;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ended != null) {
            android.webkit.WebViewRenderProcess p = ended.getWebViewRenderProcess();
            if (p != null && p.terminate()) {
                // onRenderProcessGone rebuilds the page; if Android never says so, rebuild here.
                main.postDelayed(() -> { if (web == ended && !isFinishing() && !isDestroyed()) rebuildPage(); }, 2_000L);
                return;
            }
        }
        rebuildPage();
    }

    /** A new WebView in place of the current one, loading the shell (or this window's app), as a recovery asked. */
    private void rebuildPage() {
        unresponsiveSince = 0;
        if (web != null) { root.removeView(web); web.destroy(); }
        buildWebView();
        endingPage = null;
        String home = this instanceof AppSessionActivity ? startUrl(getIntent())
                : iconLoad() && !safeLoad ? wantUrl // the app whose icon was tapped, not Wizard's home (issue 3161)
                : ai.wizards.os.device.AppState.homeUrl(this);
        go(ReachPolicy.recoveryUrl(home, safeLoad));
    }

    /** Wizard-ux issue 2312: while nothing has painted, the page is asked to run one line of script. No answer in
     *  HANG_ANSWER_MS (and no new page committed meanwhile) means its process is stuck: giveUp decides with the box. */
    private final Runnable hangProbe = () -> {
        final WebView w = web;
        if (w == null || this.pagePainted || mainFailed || !resumed) return;
        final int watch = reachWatch, seq = commitSeq;
        final boolean[] ran = { false };
        try { w.evaluateJavascript("1", v -> ran[0] = true); } catch (RuntimeException gone) { return; }
        main.postDelayed(() -> {
            if (ran[0] || w != web || watch != reachWatch || this.pagePainted || mainFailed) return;
            if (seq != commitSeq) { main.removeCallbacks(this.hangProbe); main.post(this.hangProbe); return; } // a page committed meanwhile: ask again
            android.util.Log.w("WizardOSReach", "the page process didn't run script in " + ReachPolicy.HANG_ANSWER_MS + " ms, nothing painted");
            main.removeCallbacks(reachGiveUp);
            giveUp(null, true);
        }, ReachPolicy.HANG_ANSWER_MS);
    };

    /** The WebView says its page process stopped answering. Before a paint, the box decides as for any hang; after a
     *  paint, a process stuck for HUNG_AFTER_PAINT_MS is ended and the page rebuilt (wizard-ux issue 2312). */
    @androidx.annotation.RequiresApi(29) // only the Q+ WebViewRenderProcessClient calls it
    private void pageUnresponsive(WebView v, android.webkit.WebViewRenderProcess p) {
        long now = android.os.SystemClock.uptimeMillis();
        if (unresponsiveSince == 0) unresponsiveSince = now;
        if (v != web || p == null || !ReachPolicy.endUnresponsive(pagePainted, now - unresponsiveSince)) return;
        if (!pagePainted) { main.removeCallbacks(hangProbe); main.removeCallbacks(reachGiveUp); giveUp(null, true); return; }
        android.util.Log.w("WizardOSReach", "the page process stopped answering for " + (now - unresponsiveSince) + " ms: rebuilding the page");
        rebuildAfterHang(p);
    }

    /** A page that painted and then hung: its process is ended and a fresh page built; safe mode when the last such
     *  rebuild was moments ago (a switch that freezes the shell right after it paints). */
    @androidx.annotation.RequiresApi(29)
    private void rebuildAfterHang(android.webkit.WebViewRenderProcess p) {
        long now = android.os.SystemClock.uptimeMillis();
        unresponsiveSince = 0;
        touchProbeAt = 0;
        touchProbeQueued = false;
        main.removeCallbacks(touchProbe);
        pageTaps.clear();
        noPaintRecoveries++;
        freshLoad = true;
        // The same hang right after the last rebuild painted (a switch that freezes the shell once it shows): safe mode.
        safeLoad = !(this instanceof AppSessionActivity) && ReachPolicy.safeAfterHang(lastHangRebuild == 0 ? -1 : now - lastHangRebuild);
        lastHangRebuild = now;
        if (safeLoad) android.util.Log.w("WizardOSReach", "hung again soon after a rebuild: safe mode");
        final WebView ended = web;
        endingPage = ended;
        if (p.terminate()) main.postDelayed(() -> { if (web == ended && !isFinishing() && !isDestroyed()) rebuildPage(); }, 2_000L);
        else rebuildPage();
    }

    /* ---------------- in-app recovery on the can't-reach screen (wizard-ux issue 2313) ---------------- */

    /**
     * Restart Wizard: the page process is ended, a new WebView loads the shell past the cache (the cached copy is
     * dropped first). The next tap in the same outage, when that didn't bring the shell back, opens it in safe mode
     * (?safe=1: no Try new features switches, nothing restored; a pinned app window just restarts). Native, so it works
     * whatever the page does.
     */
    void restartWizard() {
        boolean safe = ReachPolicy.restartSafe(restartTaps) && !(this instanceof AppSessionActivity);
        restartTaps++;
        lastRestartSafe = safe;
        android.util.Log.w("WizardOSReach", "Restart Wizard" + (safe ? " in safe mode" : "") + " (" + restartTaps + ")");
        reachEvent("restart", "safe", safe, "taps", restartTaps);
        Toast.makeText(this, safe ? ReachPolicy.RESTARTING_SAFE : ReachPolicy.RESTARTING, Toast.LENGTH_SHORT).show();
        reachWatch++; // a health answer still on its way is for the page being ended
        freshLoad = true;
        safeLoad = safe;
        main.removeCallbacks(reachMark);
        main.removeCallbacks(reachGiveUp);
        main.removeCallbacks(reachRetry);
        main.removeCallbacks(hangProbe);
        main.removeCallbacks(quietRetry);
        quietPending = false;
        if (reach != null) reach.restarts(restartTaps);
        final WebView ended = web;
        if (ended != null) { try { ended.clearCache(true); } catch (RuntimeException gone) { /* a dead page process */ } }
        connectingCover();
        // The owner asked: the new page is made at once (no wait for Android to report the old process gone), so no
        // late callback of the page being ended can count as a paint (onRenderProcessGone ignores a replaced page).
        endingPage = ended;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ended != null) {
            android.webkit.WebViewRenderProcess p = ended.getWebViewRenderProcess();
            if (p != null) p.terminate();
        }
        rebuildPage();
    }

    /** Emulator checks (ReachRecoveryScenario) only. */
    ReachScreen reachForQa() { return reach; }
    /** Emulator checks (DeafShellScenario) only: the page's WebView, to read the page and to stand in for a native
     *  layer that takes touches before the page. */
    WebView webForQa() { return web; }

    /** Open Troubleshooter: the box's Troubleshooter in its own window, past the shell (only offered while the box's
     *  health check answers). */
    void openTroubleshooter() {
        android.util.Log.i("WizardOSReach", "Open Troubleshooter (box " + reachHealthStatus + ")");
        startActivity(new Intent(this, TroubleshooterActivity.class));
    }

    /** Send a report: the reach state goes to the box now, or stays on the phone and goes on the next connect. */
    void sendReachReport() {
        boolean[] n = ReachScreen.net(this);
        String why = reach != null && reach.isOffline() && reach.shown() != null ? reach.shown().name() : "CONNECTING";
        String err = reach != null && reach.lastError() != null ? reach.lastError() : lastLoadError;
        org.json.JSONObject r = ReachReport.build(System.currentTimeMillis(), why, err, reachHealthStatus, n[0], n[1], restartTaps, lastRestartSafe);
        ReachReport.keep(this, r);
        android.util.Log.i("WizardOSReach", "Send a report: " + r);
        ScrollCaptureDiagnostics.sendNow(this, "reach", ok -> { if (reach != null) reach.reported(ok); });
    }

    /** While the screen is up and the app is in front, the box's own health check is asked every HEALTH_POLL_MS. */
    private void pollReachHealth() {
        main.removeCallbacks(reachHealth);
        main.post(reachHealth);
    }

    private final Runnable reachHealth = new Runnable() {
        @Override
        public void run() {
            main.removeCallbacks(this);
            if (reach == null || !reach.isShowing() || !resumed || reachHealthAsking) return;
            reachHealthAsking = true;
            final android.content.Context app = getApplicationContext();
            new Thread(() -> {
                int status = PinInstant.health(app);
                main.post(() -> {
                    reachHealthAsking = false;
                    if (isFinishing() || isDestroyed() || reach == null || !reach.isShowing()) return;
                    int was = reachHealthStatus;
                    reachHealthStatus = status;
                    reach.health(status);
                    if (status != was) reachEvent("health", "status", status);
                    if (status == -1) boxQuietAt = android.os.SystemClock.uptimeMillis();
                    // Wizard-ux issue 3161: the box answers again while a pinned page that left on the dead route hasn't
                    // painted: a fresh load now.
                    if (ReachPolicy.freshOnAnswer(opensApp(), pagePainted, was, status, reachSince < boxQuietAt)) freshTry("box answers");
                    if (resumed) main.postDelayed(reachHealth, ReachPolicy.healthPollMs(opensApp(), pagePainted, status));
                });
            }, "reach-recovery-health").start();
        }
    };

    /** Wizard-ux issue 2347: after a tap, the page is asked to run one line of script, again while it stays silent; a page
     *  silent for HUNG_AFTER_PAINT_MS with the app in front is rebuilt (rebuildAfterHang), whatever Android reports. */
    private final Runnable touchProbe = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            touchProbeQueued = false;
            final WebView w = web;
            long now = android.os.SystemClock.uptimeMillis();
            if (touchProbeAt == 0) { touchProbeAt = now; touchProbeAnswered = false; } // jsDialog clears only when the page answers
            ReachPolicy.TouchProbe next = ReachPolicy.touchProbe(touchProbeAnswered, pagePainted && w != null, resumed, now - touchProbeAt, jsDialog);
            if (next == ReachPolicy.TouchProbe.STOP) { touchProbeAt = 0; return; }
            if (next == ReachPolicy.TouchProbe.REBUILD) {
                long silent = now - touchProbeAt;
                touchProbeAt = 0;
                // Before Android 10 a stuck page process cannot be ended from the app.
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
                android.webkit.WebViewRenderProcess p = w.getWebViewRenderProcess();
                if (p == null) return;
                android.util.Log.w("WizardOSReach", "the page ran no script for " + silent + " ms after a tap: rebuilding the page");
                HangWatch.pageRebuilt(MainActivity.this, "silent", silent, java.util.Collections.singletonList(
                        MainActivity.this instanceof AppSessionActivity ? "app window" : "main window"));
                rebuildAfterHang(p);
                return;
            }
            // The page answers with what became of the recent taps (wizard-ux issue 2347, reopened): a page that runs
            // while it ignores touches is rebuilt like a silent one.
            try { w.evaluateJavascript(TapWatch.ask(pageTaps, now), v -> {
                if (w != web) return;
                touchProbeAnswered = true; jsDialog = false;
                // Answered: this series is over, so the owner's next tap asks again (a check already queued stays).
                touchProbeAt = 0;
                if (!touchProbeQueued) main.removeCallbacks(touchProbe);
                deafCheck(w, v);
            }); }
            catch (RuntimeException gone) { touchProbeAt = 0; return; }
            main.postDelayed(this, ReachPolicy.TOUCH_PROBE_EVERY_MS);
        }
    };

    /** The page answered the check after a tap: when it never received several taps, or several in a row went
     *  nowhere, that is reported to the box (kind "touch", with what was under each tap). Wizard-messenger issue 620:
     *  the page is never rebuilt for it. A page that answers script is alive, and this rule restarted the phone app
     *  on Reply (603) and Forward to Wizard (620); a page that stops running script is still rebuilt (touchProbe). */
    private void deafCheck(WebView w, String answer) {
        TapWatch.Answer a = TapWatch.parse(answer);
        if (!a.deaf() || !resumed || !pagePainted || w != web || jsDialog) return;
        pageTaps.clear();
        try { w.evaluateJavascript(TapWatch.RESET, null); } catch (RuntimeException gone) { /* a page being replaced */ }
        long now = android.os.SystemClock.uptimeMillis();
        if (lastDeafReport != 0 && now - lastDeafReport < ReachPolicy.DEAF_REPORT_EVERY_MS) return;
        lastDeafReport = now;
        android.util.Log.w("WizardOSReach", "the page ignored taps (never received " + a.missed + " over " + a.span + " ms, "
                + a.frames + " on app frames, " + a.streak + " in a row went nowhere): reported, not rebuilt " + a.what);
        java.util.List<String> why = new java.util.ArrayList<>();
        why.add(ReachPolicy.DEAF_REPORTED);
        why.add(this instanceof AppSessionActivity ? "app window" : "main window");
        why.addAll(a.what);
        HangWatch.deafPage(this, why, Math.max(a.span, 1));
    }
    private long lastDeafReport = 0;

    private final Runnable reachRetry = new Runnable() {
        @Override
        public void run() {
            main.removeCallbacks(this);
            if (reach == null || !reach.isOffline() || !resumed) return;
            retryReach();
        }
    };

    /** Every native page load. onPageStarted only fires once a response commits, so a connection that never answers
     *  (Tailscale off) never reaches it: the connection screen is armed here, before the network. */
    void go(String url) {
        navStarted(url);
        web.loadUrl(url);
    }

    /** A main-frame load is leaving for the network: watch it until a page paints. */
    void navStarted(String url) {
        if (!isWeb(url)) return;
        String now = pageUrl;
        if (now != null && url.contains("#") && noFragment(url).equals(noFragment(now))) return; // same page, a #hop
        mainFailed = false;
        wantUrl = url;
        pagePainted = false;
        pageAnswered = false;
        if (iconLoad()) pinNetKey = netKey(); // as watchNetwork does for a pinned window's first load
        pinPageShown = false;
        pinLanded = false;
        pinPageAt = 0;
        armReach();
    }

    void armReach() {
        if (mainFailed) return; // this load already failed fast (its screen is up)
        main.removeCallbacks(reachMark);
        main.removeCallbacks(reachGiveUp);
        main.removeCallbacks(quietRetry);
        quietPending = false;
        reachWatch++;
        reachSince = android.os.SystemClock.uptimeMillis();
        quietTries = 0;
        slowMarks = 0;
        main.postDelayed(reachMark, ReachPolicy.CONNECTING_MS);
        main.postDelayed(reachGiveUp, ReachPolicy.GIVE_UP_MS);
        main.removeCallbacks(hangProbe);
        main.postDelayed(hangProbe, ReachPolicy.HANG_PROBE_MS);
        reachEvent("arm", "recoveries", noPaintRecoveries, "deviceNet", DeviceNet.state(this));
    }

    void landed() {
        if (!pagePainted) reachEvent("landed", "ms", android.os.SystemClock.uptimeMillis() - reachSince, "recoveries", noPaintRecoveries);
        PinInstant.reached(this);
        reachWatch++;
        pinLanded = true;
        pagePainted = true;
        main.removeCallbacks(hangProbe);
        // Wizard-ux issue 2347, reopened: the page keeps account of its taps from its first paint (TapWatch).
        pageTaps.clear();
        if (web != null) { try { web.evaluateJavascript(TapWatch.SCRIPT, null); } catch (RuntimeException gone) { /* a page being replaced */ } }
        // Wizard-ux issue 2313: the shell is back. Restart Wizard starts over; a report kept on the phone goes out now.
        restartTaps = 0;
        lastRestartSafe = false;
        reachHealthStatus = 0;
        main.removeCallbacks(reachHealth);
        if (reach != null) { reach.restarts(0); reach.health(0); }
        if (ReachReport.pending(this) != null) ScrollCaptureDiagnostics.sendNow(this, "reach", null);
        // Wizard-ux issue 2312: a recovered page painted. The cache is used again; safe mode says so once.
        noPaintRecoveries = 0;
        slowMarks = 0;
        if (freshLoad) { freshLoad = false; if (web != null) web.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); }
        if (safeLoad) {
            safeLoad = false;
            wantUrl = ReachPolicy.withoutSafe(wantUrl); // a later retry loads the normal shell (wizard-ux issue 3463)
            android.util.Log.w("WizardOSReach", "safe mode shell painted");
            Toast.makeText(this, ReachPolicy.SAFE_MODE_NOTE, Toast.LENGTH_LONG).show();
        }
        // Wizard-ux issue 2054: a page that paints with Tailscale off (the shell from its cache) still gets the guide:
        // one already up stays up (no flash every retry) until the box answers or Tailscale is back.
        boolean keepGuide = reach != null && ReachPolicy.keepOnPaint(reach.isOffline(), reach.shown(), ReachScreen.why(this));
        main.removeCallbacks(tailnetCheck);
        main.postDelayed(tailnetCheck, keepGuide ? 0 : ReachPolicy.NET_SETTLE_MS);
        // wizard-ux issue 1959: the box answered and the pinned page has painted, so the cover (placeholder or last
        // screen) leaves at most COVER_AFTER_PAGE_MS from now, whether or not the app ever says it has loaded.
        main.removeCallbacks(pinStall);
        if (pinPageAt == 0) {
            pinPageAt = android.os.SystemClock.uptimeMillis();
            if (pinShot != null) { main.removeCallbacks(pinShotGiveUp); main.postDelayed(pinShotGiveUp, PinInstantPolicy.COVER_AFTER_PAGE_MS); }
        }
        main.removeCallbacks(reachMark);
        main.removeCallbacks(reachGiveUp);
        main.removeCallbacks(reachRetry);
        main.removeCallbacks(quietRetry);
        quietPending = false;
        if (keepGuide) {
            // The guide's own retries go on (a route that answers later still opens the Wizard).
            android.util.Log.i("WizardOSReach", "painted " + pageUrl + " with Tailscale off: guide stays");
            if (resumed) main.postDelayed(reachRetry, ReachPolicy.RETRY_MS);
            return;
        }
        if (reach != null && reach.isShowing()) android.util.Log.i("WizardOSReach", "reached " + pageUrl);
        if (reach != null) reach.hide();
    }

    /** Connecting only while the Wizard hasn't answered (wizard-ux issue 1607): the Wizard answered the load being
     *  watched (its main frame committed: doUpdateVisitedHistory; never onPageStarted, which can fire before any
     *  response), so "Connecting…" has nothing to wait for. Only the connecting mark stops: a Wizard that answers but
     *  never paints still ends on the offline screen at GIVE_UP_MS, and only a paint (landed) clears that. */
    void answered(String url) {
        if (!ReachPolicy.answerDisarms(isWeb(url), mainFailed, sameHost(url, wantUrl))) return;
        if (!pagePainted && !pageAnswered) reachEvent("answered", "ms", android.os.SystemClock.uptimeMillis() - reachSince);
        pageAnswered = true;
        PinInstant.reached(this);
        main.removeCallbacks(reachMark);
        if (reach != null && ReachPolicy.answerHides(reach.isShowing(), reach.isOffline())) reach.hide();
    }

    /* ---- Instant home-screen apps (wizard-ux issue 1830, on for everyone) ----
     * A pinned window's file cache (PinCache, asked from shouldInterceptRequest) and the app's last screen: saved when
     * the window leaves the screen, shown at the next cold open over the WebView (under the connection screen) until the
     * pinned page says the app has loaded (WizardOSNative.pinShown), a connection screen shows, or SHOT_MAX_MS. */
    volatile PinCache pinCache;
    /** What covers a pinned window until its app has loaded: the app's last screen, else a placeholder (never blank). */
    private View pinShot;
    private boolean pinShotIsPicture = false, pinShownSaved = false;
    private boolean pinPageShown = false;
    /** The cover gives way COVER_AFTER_PAGE_MS after the pinned page has painted (wizard-ux issue 1959), else at
     *  SHOT_MAX_MS, but only to a page that has painted: never to an empty window. */
    private boolean pinLanded = false;
    private final Runnable pinShotGiveUp = new Runnable() {
        @Override public void run() {
            if (pinShot == null) return;
            if (pinLanded) pinShotHide(PinInstantPolicy.coverWhy(pinPageAt, android.os.SystemClock.uptimeMillis()));
            else main.postDelayed(this, 1_000L);
        }
    };
    /** Each stage of a pinned open (uptime ms, 0: not yet), for the timing line and PinInstantScenario (issue 1959):
     *  the pinned page painted (the box answered), the pinned page said the app has loaded, the cover left. */
    private long pinPageAt = 0, pinShownAt = 0, pinCoverGoneAt = 0;
    private String pinCoverWhy = "";

    /** Started at the top of a pinned window's onCreate, so the picture decodes while the WebView is being made. */
    private java.util.concurrent.FutureTask<android.graphics.Bitmap> pinShotLoad;
    /** The pinned icon's picture and name, for the placeholder; read beside the WebView too. */
    private java.util.concurrent.FutureTask<Object[]> pinLabelLoad;
    private long pinCreateAt = 0, pinFirstDrawAt = 0, pinShotDrawnAt = 0, pinCoverDrawnAt = 0;

    /** wizard-ux issue 2464: the pinned icon's picture and name, kept for a loading screen that replaces a last screen. */
    private java.util.concurrent.FutureTask<Object[]> pinLabelLater;
    /** Stall marks passed with nothing painted (0: none yet). */
    private int pinStalls = 0;
    /** wizard-ux issue 2464: a pinned window whose page hasn't painted STALL_MS after the tap never keeps the app's last
     *  screen up as if it were live: the loading screen shows instead and offers Reload, and the stall is saved (kind
     *  "load") and sent. Still nothing RELOAD_AFTER_MS later: the page loads again once, fresh. */
    private final Runnable pinStall = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (!(MainActivity.this instanceof AppSessionActivity) || isFinishing() || isDestroyed() || web == null) return;
            PinInstantPolicy.Stall next = PinInstantPolicy.stall(pagePainted || pinLanded, reach != null && reach.isShowing(), pinStalls);
            if (next == PinInstantPolicy.Stall.NONE) return;
            if (!resumed) { main.postDelayed(this, 1_000L); return; } // acted on once the window is in front again
            String app = HomeScreenShortcuts.appId(MainActivity.this, getIntent());
            long waited = android.os.SystemClock.uptimeMillis() - pinCreateAt;
            android.util.Log.w("WizardOSPinInstant", "open " + app + ": nothing painted " + waited + " ms after the tap (" + next + ")");
            HangWatch.pageRebuilt(MainActivity.this, "load", waited, PinInstantPolicy.stallWhy(app, pinShotIsPicture, reachHealthStatus, mainFailed, next));
            pinStalls++;
            pinShotLoading();
            pinOfferReload();
            // Wizard-ux issue 3161: not when the reach marks already rebuilt this page (one rebuild, not two in a row).
            if (next == PinInstantPolicy.Stall.RELOAD) { if (noPaintRecoveries == 0) recoverPage(false); }
            else main.postDelayed(this, PinInstantPolicy.RELOAD_AFTER_MS);
        }
    };

    /** The cover becomes the loading screen (icon, name, progress line): an old last screen never stays up as if live. */
    private void pinShotLoading() {
        if (pinShot != null && !pinShotIsPicture) return;
        Object[] label = null;
        try { if (pinLabelLater != null) label = pinLabelLater.get(50, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (Exception slow) { /* the app id as its name */ }
        View cover = pinPlaceholder(label);
        cover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        View old = pinShot;
        pinShot = cover;
        pinShotIsPicture = false;
        root.addView(cover, root.indexOfChild(web) + 1, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (old != null) root.removeView(old);
        if (reach != null) reach.toFront();
        if (recovery != null) recovery.toFront();
        main.removeCallbacks(pinShotGiveUp);
        main.postDelayed(pinShotGiveUp, PinInstantPolicy.SHOT_MAX_MS);
    }

    /** The loading screen's Reload: the page loads again, fresh. */
    private void pinOfferReload() {
        View b = pinShot == null ? null : pinShot.findViewWithTag(PIN_RELOAD);
        if (b == null) return;
        pinShot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO); // Reload is reachable by TalkBack
        b.setVisibility(View.VISIBLE);
        b.setOnClickListener(v -> {
            android.util.Log.i("WizardOSPinInstant", "Reload tapped");
            main.removeCallbacks(pinStall); // the owner reloaded: no second, automatic one
            recoverPage(false);
        });
    }
    static final String PIN_RELOAD = "pin-reload";
    boolean pinReloadOffered() { View b = pinShot == null ? null : pinShot.findViewWithTag(PIN_RELOAD); return b != null && b.getVisibility() == View.VISIBLE; }
    int pinStalls() { return pinStalls; }

    void pinShotStart() {
        pinCreateAt = android.os.SystemClock.uptimeMillis();
        final String origin = ai.wizards.os.device.AppState.origin(this), app = HomeScreenShortcuts.appId(this, getIntent());
        final android.content.Context ctx = getApplicationContext();
        pinShotLoad = new java.util.concurrent.FutureTask<>(() -> PinInstant.shot(ctx, origin, app));
        new Thread(pinShotLoad, "pin-shot-load").start();
        final String pinOrigin = HomeScreenShortcuts.origin(this);
        pinLabelLoad = new java.util.concurrent.FutureTask<>(() -> new Object[]{
                PinInstant.pinnedIcon(ctx, pinOrigin, app), PinInstant.pinnedName(ctx, pinOrigin, app), WizardLook.load(ctx)});
        new Thread(pinLabelLoad, "pin-label-load").start();
    }

    private void pinShotShow() {
        pinCache = PinInstant.cache(this);
        long built = android.os.SystemClock.uptimeMillis();
        android.graphics.Bitmap b = null;
        try { if (pinShotLoad != null) b = pinShotLoad.get(400, java.util.concurrent.TimeUnit.MILLISECONDS); }
        catch (Exception slow) { if (pinShotLoad != null) pinShotLoad.cancel(true); }
        pinShotLoad = null;
        final long waited = android.os.SystemClock.uptimeMillis() - built;
        if (b != null) {
            android.widget.ImageView picture = new android.widget.ImageView(this);
            picture.setScaleType(android.widget.ImageView.ScaleType.FIT_START);
            picture.setBackgroundColor(Color.rgb(5, 3, 12));
            picture.setImageBitmap(b);
            pinShot = picture;
            pinShotIsPicture = true;
        } else if (pinLabelLoad != null) {
            // No picture yet (first open on this phone, or the app was never left): never a blank window (field report
            // 2). Android paints the app's icon and name on the skin's background with a quiet progress line.
            Object[] label = null;
            final java.util.concurrent.FutureTask<Object[]> later = pinLabelLoad;
            try { label = later.get(200, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (Exception slow) { /* filled in when it comes */ }
            final View cover = pinPlaceholder(label);
            pinShot = cover;
            if (label == null) new Thread(() -> {
                try { Object[] l = later.get(5, java.util.concurrent.TimeUnit.SECONDS); main.post(() -> { if (pinShot == cover) pinLabel(cover, l); }); }
                catch (Exception none) { /* the app id stays as its name */ }
            }, "pin-label-wait").start();
        }
        pinLabelLater = pinLabelLoad;
        pinLabelLoad = null;
        pinStalls = 0;
        main.postDelayed(pinStall, PinInstantPolicy.STALL_MS); // wizard-ux issue 2464
        if (pinShot != null) {
            pinShot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            root.addView(pinShot, root.indexOfChild(web) + 1, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            main.postDelayed(pinShotGiveUp, PinInstantPolicy.SHOT_MAX_MS);
        }
        final View shown = pinShot;
        final boolean picture = pinShotIsPicture;
        // The window's first frame (with the picture when there is one): timed for PinInstantScenario and the log.
        root.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                if (root != null) root.getViewTreeObserver().removeOnPreDrawListener(this);
                pinFirstDrawAt = android.os.SystemClock.uptimeMillis();
                if (shown != null && pinShot == shown) { pinCoverDrawnAt = pinFirstDrawAt; if (picture) pinShotDrawnAt = pinFirstDrawAt; }
                if (shown != null) android.util.Log.i("WizardOSPinInstant", (picture ? "last screen" : "placeholder '" + shown.getTag() + "'") + " on the first frame, " + (pinFirstDrawAt - pinCreateAt)
                        + " ms after the window was created (WebView " + (built - pinCreateAt) + " ms, waited " + waited + " ms for the picture)");
                return true;
            }
        });
    }

    /** When the first frame with the last screen on it was drawn (0: not shown); read by PinInstantScenario. */
    long pinShotDrawnAt() { return pinShotDrawnAt; }
    /** When the first frame with the last screen or the placeholder on it was drawn (0: neither). */
    long pinCoverDrawnAt() { return pinCoverDrawnAt; }
    boolean pinPlaceholderShowing() { return pinShot != null && !pinShotIsPicture; }
    boolean reachOfflineShowing() { return reach != null && reach.isShowing() && reach.isOffline(); }
    /** Emulator checks (PinInstantScenario, wizard-ux issue 3161): any reach screen (Connecting or Can't reach) is up. */
    boolean reachShowingForQa() { return reach != null && reach.isShowing(); }

    /** The placeholder: the app's icon and name on the worn skin's background, a quiet progress line under them. */
    private View pinPlaceholder(Object[] label) {
        android.graphics.Bitmap icon = label == null ? null : (android.graphics.Bitmap) label[0];
        String name = label == null ? PinInstantPolicy.placeholderName("", HomeScreenShortcuts.appId(this, getIntent())) : (String) label[1];
        WizardLook look = label == null ? WizardLook.load(this) : (WizardLook) label[2];
        float dp = getResources().getDisplayMetrics().density;
        FrameLayout cover = new FrameLayout(this);
        cover.setBackgroundColor(look.base);
        cover.setContentDescription("pin-placeholder");
        android.widget.LinearLayout col = new android.widget.LinearLayout(this);
        col.setOrientation(android.widget.LinearLayout.VERTICAL);
        col.setGravity(android.view.Gravity.CENTER_HORIZONTAL);
        android.widget.ImageView i = new android.widget.ImageView(this);
        i.setImageBitmap(icon);
        i.setVisibility(icon == null ? View.GONE : View.VISIBLE);
        col.addView(i, new android.widget.LinearLayout.LayoutParams(Math.round(72 * dp), Math.round(72 * dp)));
        android.widget.TextView t = new android.widget.TextView(this);
        t.setText(name);
        cover.setTag(name);
        t.setTextColor(look.text);
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 17);
        t.setGravity(android.view.Gravity.CENTER);
        android.widget.LinearLayout.LayoutParams tl = new android.widget.LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tl.topMargin = Math.round(14 * dp);
        col.addView(t, tl);
        android.widget.ProgressBar line = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        line.setIndeterminate(true);
        line.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(look.accent));
        line.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(WizardLook.withAlpha(look.text, 0.12f)));
        line.setAlpha(0.85f);
        android.widget.LinearLayout.LayoutParams ll = new android.widget.LinearLayout.LayoutParams(Math.round(96 * dp), Math.round(4 * dp));
        ll.topMargin = Math.round(18 * dp);
        col.addView(line, ll);
        // wizard-ux issue 2464: offered when the page still hasn't loaded after one fresh try (pinStall).
        android.widget.Button reload = new android.widget.Button(this);
        reload.setText("Reload");
        reload.setTag(PIN_RELOAD);
        reload.setAllCaps(false);
        reload.setTextColor(look.text);
        reload.setBackgroundTintList(android.content.res.ColorStateList.valueOf(WizardLook.withAlpha(look.text, 0.14f)));
        reload.setVisibility(View.GONE);
        android.widget.LinearLayout.LayoutParams rl = new android.widget.LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rl.topMargin = Math.round(22 * dp);
        col.addView(reload, rl);
        cover.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER));
        return cover;
    }

    /** The pinned icon's picture and name arrived after the placeholder was drawn: put them on it. */
    private void pinLabel(View cover, Object[] label) {
        if (label == null || !(cover instanceof FrameLayout) || ((FrameLayout) cover).getChildCount() == 0) return;
        android.widget.LinearLayout col = (android.widget.LinearLayout) ((FrameLayout) cover).getChildAt(0);
        android.graphics.Bitmap icon = (android.graphics.Bitmap) label[0];
        android.widget.ImageView i = (android.widget.ImageView) col.getChildAt(0);
        if (icon != null) { i.setImageBitmap(icon); i.setVisibility(View.VISIBLE); }
        ((android.widget.TextView) col.getChildAt(1)).setText((String) label[1]);
        cover.setTag(label[1]);
    }
    /** When this pinned window's first frame was drawn, with or without a picture (0: not yet). */
    long pinFirstDrawAt() { return pinFirstDrawAt; }
    boolean pinShotShowing() { return pinShot != null; }

    long pinPageAt() { return pinPageAt; }
    long pinShownAt() { return pinShownAt; }
    long pinCoverGoneAt() { return pinCoverGoneAt; }
    String pinCoverWhy() { return pinCoverWhy; }

    void pinShotHide() { pinShotHide("other"); }

    void pinShotHide(String why) {
        final View shot = pinShot;
        if (shot == null) return;
        pinCoverGoneAt = android.os.SystemClock.uptimeMillis();
        pinCoverWhy = why;
        // One line per open: where the time went (wizard-ux issue 1959).
        android.util.Log.i("WizardOSPinInstant", PinInstantPolicy.timingLine(HomeScreenShortcuts.appId(this, getIntent()),
                pinShotIsPicture, pinCreateAt, pinCoverDrawnAt, pinPageAt, pinShownAt, pinCoverGoneAt, why));
        pinShot = null;
        pinShotIsPicture = false;
        main.removeCallbacks(pinShotGiveUp);
        shot.animate().alpha(0f).setDuration(150).withEndAction(() -> { if (root != null) root.removeView(shot); }).start();
    }

    private void pinShotSaveIfFront() { if (resumed && hasWindowFocus()) pinShotSave(); }

    /** Leaving the screen: keep a picture of the app as it is now, for the next cold open (only a loaded app page). */
    private void pinShotSave() {
        if (web == null || root == null || !pinPageShown || pinShot != null || (reach != null && reach.isShowing())) return;
        final String app = HomeScreenShortcuts.appId(this, getIntent());
        final int w = web.getWidth(), h = web.getHeight();
        if (app == null || w <= 0 || h <= 0) return;
        final float scale = Math.min(1f, PinInstantPolicy.SHOT_WIDTH / (float) w);
        final android.graphics.Bitmap dest;
        try { dest = android.graphics.Bitmap.createBitmap(Math.round(w * scale), Math.round(h * scale), android.graphics.Bitmap.Config.ARGB_8888); }
        catch (OutOfMemoryError oom) { return; }
        int[] at = new int[2];
        web.getLocationInWindow(at);
        final String origin = ai.wizards.os.device.AppState.origin(this);
        try {
            android.view.PixelCopy.request(getWindow(), new android.graphics.Rect(at[0], at[1], at[0] + w, at[1] + h), dest, result -> {
                if (result == android.view.PixelCopy.SUCCESS) PinInstant.saveShot(this, origin, app, dest); else dest.recycle();
            }, main);
        } catch (RuntimeException unavailable) { dest.recycle(); }
    }

    /** When the load being watched began (armReach): the give-up mark counts from here, across quiet tries. */
    private long reachSince;
    /** Quiet tries of this load so far (wizard-ux issue 2008). */
    private int quietTries;
    /** A quiet try is waiting to run (Handler.hasCallbacks needs API 29; minSdk is 28). */
    private boolean quietPending;

    /** Wizard-ux issue 2008: a main-frame load failed (an error, or a 5xx from the gateway). With a network and Tailscale
     *  on, the tunnel may still be waking (network change, resume): try again quietly under Connecting, and leave the
     *  give-up mark (armed when the load began) to show the offline screen if the Wizard never answers. No network,
     *  Tailscale off, or the offline screen already up: show it now, as before. */
    private void loadFailed(String why) {
        lastLoadError = why;
        long since = android.os.SystemClock.uptimeMillis() - reachSince;
        ReachPolicy.Why w = ReachScreen.why(this);
        if (reach == null || web == null || !ReachPolicy.retryQuietly(w, since, reach.isOffline())) { giveUp(why, false); return; }
        long wait = ReachPolicy.quietRetryDelay(quietTries++);
        android.util.Log.i("WizardOSReach", "quiet retry in " + wait + "ms after " + since + "ms: " + w + " " + why);
        reachEvent("quiet-retry", "try", quietTries, "after", since, "error", ReachPolicy.reportError(why));
        // Never the failed load's error page: Connecting covers it (a pinned window that skips Connecting keeps its cover).
        if (!(this instanceof AppSessionActivity && PinInstant.skipConnecting(this) && pinShot != null)) { pinShotHide("Connecting"); reach.connecting(); }
        main.removeCallbacks(quietRetry);
        quietPending = true;
        main.postDelayed(quietRetry, wait);
    }

    /** The quiet try: the same load again, without re-arming its marks (the give-up mark keeps the first try's time). */
    private final Runnable quietRetry = () -> {
        quietPending = false;
        if (web == null || !mainFailed || (reach != null && reach.isOffline())) return;
        String u = isWeb(wantUrl) ? wantUrl : ai.wizards.os.device.AppState.homeUrl(this);
        android.util.Log.i("WizardOSReach", "quiet retry " + quietTries + " " + u);
        mainFailed = false;
        wantUrl = u;
        web.loadUrl(u);
    };

    private void showOffline(String why) {
        main.removeCallbacks(reachMark);
        main.removeCallbacks(reachGiveUp);
        main.removeCallbacks(quietRetry);
        quietPending = false;
        pinShotHide("Can't reach");
        if (reach == null) return;
        ReachPolicy.Why w = ReachScreen.why(this);
        reach.offline(w, why, ReachScreen.tailscaleInstalled(this));
        android.util.Log.i("WizardOSReach", "offline " + w + " " + why);
        reachEvent("offline", "why", w.name(), "error", ReachPolicy.reportError(why), "deviceNet", DeviceNet.state(this));
        pollReachHealth(); // wizard-ux issue 2313: Open Troubleshooter while the box answers
        main.removeCallbacks(reachRetry);
        if (resumed) main.postDelayed(reachRetry, ReachPolicy.RETRY_MS);
    }

    /** Try the page again with the explanation still up; it leaves only when a page paints. */
    void retryReach() {
        if (web == null || reach == null) return;
        reach.trying();
        String u = wantUrl;
        if (!isWeb(u)) u = ai.wizards.os.device.AppState.homeUrl(this);
        android.util.Log.i("WizardOSReach", "retry " + u);
        go(u);
        main.removeCallbacks(reachRetry);
        if (resumed) main.postDelayed(reachRetry, ReachPolicy.RETRY_MS);
    }

    /** The switch did not happen: the page puts its switcher back on the Wizard that is still showing. */
    void switchFailed() {
        if (web != null) web.evaluateJavascript("window.WizWorkspaces&&window.WizWorkspaces.switchFailed&&window.WizWorkspaces.switchFailed()", null);
    }

    /** A switch was refused for a recording not sent yet: the page shows it with Send / Delete (wizard-ux#1220). */
    void showUnsentRecordings() {
        if (web != null) web.evaluateJavascript("window.WosDevice&&window.WosDevice.showUnsent&&window.WosDevice.showUnsent()", null);
    }

    void changeServer() {
        Intent target = new Intent(this, ConnectActivity.class);
        if (web == null) { startActivity(target); return; }
        // Connect dresses in the worn skin: resolve the shell's colour roles first (colours only, validated natively).
        web.evaluateJavascript(WizardLook.READ_JS, raw -> { WizardLook.save(this, raw); startActivity(target); });
    }

    void openTailscale() {
        TailscaleGuideView.openTailscale(this); // Tailscale, or Google Play when it isn't installed; onResume tries again
    }

    /** Tailscale turning on (or the network coming back) retries at once instead of waiting for the next tick. */
    private void watchNetwork() {
        if (pinned()) pinNetKey = netKey(); // the network as the first load leaves: only a later change starts a fresh one (issue 3161)
        try {
            android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
            if (cm == null) return;
            netWatch = new android.net.ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(android.net.Network n) { main.post(MainActivity.this::netChanged); }
                @Override public void onLost(android.net.Network n) { main.post(MainActivity.this::netChanged); }
                @Override public void onCapabilitiesChanged(android.net.Network n, android.net.NetworkCapabilities c) { main.post(MainActivity.this::netChanged); }
            };
            cm.registerDefaultNetworkCallback(netWatch);
        } catch (RuntimeException e) { netWatch = null; }
        // Wizard-ux issue 3140: every network other than a VPN, so airplane mode is seen with Tailscale still up.
        try {
            android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
            if (cm == null) return;
            android.net.NetworkRequest any = new android.net.NetworkRequest.Builder()
                    .addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build();
            deviceNetWatch = new android.net.ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(android.net.Network n) { main.post(MainActivity.this::tellDeviceNet); }
                @Override public void onLost(android.net.Network n) { main.post(MainActivity.this::tellDeviceNet); }
            };
            cm.registerNetworkCallback(any, deviceNetWatch);
        } catch (RuntimeException e) { deviceNetWatch = null; }
    }

    private android.net.ConnectivityManager.NetworkCallback deviceNetWatch;
    private String deviceNetTold = "";

    /** The phone gained or lost its last real network: tell the shell at once (core/poll-clock.js WosPoll.net). */
    void tellDeviceNet() {
        String now = DeviceNet.state(this);
        if (now.equals(deviceNetTold) || web == null) return;
        deviceNetTold = now;
        web.evaluateJavascript(DeviceNet.js(now), null);
    }

    private final Runnable netSettled = () -> {
        if (reach == null || !reach.isOffline()) return;
        ReachPolicy.Why now = ReachScreen.why(this);
        if (ReachPolicy.retryOnChange(reach.shown(), now)) { if (resumed) retryReach(); }
        else if (now != reach.shown()) reach.offline(now, null, ReachScreen.tailscaleInstalled(this));
    };

    void netChanged() {
        tailnetAsk++; // wizard-ux issue 2054: a health answer from before this change no longer speaks for the screen
        // Wizard-ux issue 3161: a pinned window that hasn't painted decides once the burst settles (pinNetSettled).
        if (pinnedWaiting()) {
            main.removeCallbacks(pinNetSettled);
            main.postDelayed(pinNetSettled, ReachPolicy.NET_SETTLE_MS);
            return;
        }
        // Wizard-ux issue 2008: a quiet try is waiting and the network changed (the Tailscale tunnel came up): try now.
        if (reach != null && !reach.isOffline() && mainFailed && quietPending) {
            main.removeCallbacks(quietRetry); // still pending: it runs once the burst settles
            main.postDelayed(quietRetry, ReachPolicy.NET_SETTLE_MS);
            return;
        }
        if (reach != null && !reach.isShowing()) {
            // Wizard-ux issue 2054: Tailscale went off under a page that already painted: check once the burst settles.
            main.removeCallbacks(tailnetCheck);
            main.postDelayed(tailnetCheck, ReachPolicy.NET_SETTLE_MS);
            return;
        }
        if (reach == null || !reach.isOffline()) return;
        main.removeCallbacks(netSettled);
        main.postDelayed(netSettled, ReachPolicy.NET_SETTLE_MS);
    }

    /** The network as last seen by a pinned window that hasn't painted (wizard-ux issue 3161). */
    private String pinNetKey = "";

    /** Wizard-ux issue 3161: the network settled while a pinned page hasn't painted. A real change (netKey) with a
     *  network that can reach the box starts a fresh load at once; anything else is what netChanged does for any window. */
    private final Runnable pinNetSettled = () -> {
        if (!pinnedWaiting() || isFinishing() || isDestroyed()) return;
        String key = netKey();
        boolean changed = !key.equals(pinNetKey);
        pinNetKey = key;
        long since = android.os.SystemClock.uptimeMillis() - reachSince;
        if (changed) reachEvent("network", "deviceNet", DeviceNet.state(this));
        if (resumed && ReachPolicy.freshOnNetChange(true, this.pagePainted, changed, ReachScreen.why(this), since)) { freshTry("network"); return; }
        if (reach.isOffline()) netSettled.run();
        else if (mainFailed && quietPending) { main.removeCallbacks(quietRetry); main.post(quietRetry); }
    };

    /** The default network, whether it is a VPN and validated, and the real networks under it: what a change has to
     *  move to count (a signal-strength update moves none of it). Network ids only. */
    @SuppressWarnings("deprecation") // getAllNetworks: the one call that lists every network, on every API level we run
    private String netKey() {
        try {
            android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
            if (cm == null) return "";
            android.net.Network active = cm.getActiveNetwork();
            android.net.NetworkCapabilities c = active == null ? null : cm.getNetworkCapabilities(active);
            StringBuilder k = new StringBuilder(String.valueOf(active)).append('|')
                    .append(c != null && c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)).append('|')
                    .append(c != null && c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED));
            java.util.List<String> real = new java.util.ArrayList<>();
            for (android.net.Network n : cm.getAllNetworks()) {
                android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                if (nc != null && nc.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                        && !nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) real.add(String.valueOf(n));
            }
            java.util.Collections.sort(real);
            return k.append('|').append(real).toString();
        } catch (RuntimeException e) { return ""; }
    }

    /** A page has painted since the last main-frame load began (wizard-ux issue 2054). */
    private boolean pagePainted;
    /** Bumped by every check below, so a late health answer only acts for the latest one. */
    private int tailnetAsk;

    /** Wizard-ux issue 2054: with the shell already painted, Tailscale off left only the page's own "Can't reach Wizard"
     *  pill and a Troubleshooter that can't work without Tailscale; this screen, the only part that sees Tailscale is
     *  off, never ran because no page load failed. Now: a network, a Tailscale address and no VPN under a painted page
     *  asks the box's health check once; no answer and Tailscale still off shows the Tailscale guide at once. */
    private final Runnable tailnetCheck = () -> {
        if (reach == null || web == null || !resumed || isFinishing() || isDestroyed()) return;
        String origin = ai.wizards.os.device.AppState.origin(this);
        boolean[] n = ReachScreen.net(this);
        final boolean guideUp = ReachPolicy.keepOnPaint(reach.isOffline(), reach.shown(), ReachScreen.why(this));
        if (!ReachPolicy.checkUnderPage(pagePainted, reach.isShowing() && !guideUp, n[0], n[1], ServerOrigin.needsTailscale(origin))) return;
        final int ask = ++tailnetAsk;
        final android.content.Context app = getApplicationContext();
        new Thread(() -> {
            int status = PinInstant.health(app);
            main.post(() -> {
                if (ask != tailnetAsk || reach == null || !pagePainted || isFinishing() || isDestroyed()) return;
                ReachPolicy.Why now = ReachScreen.why(this);
                android.util.Log.i("WizardOSReach", "under page: " + now + " health " + status);
                boolean off = ReachPolicy.tailscaleOffUnderPage(status, now);
                if (off && !reach.isShowing() && resumed) showOffline(null);
                // The guide kept over a painted page leaves once the box answers after all (Funnel, another route).
                else if (guideUp && PinInstantPolicy.boxAnswers(status) && reach.isOffline() && reach.shown() == ReachPolicy.Why.TAILSCALE_OFF
                        && now != ReachPolicy.Why.NO_NETWORK) reach.hide();
            });
        }, "reach-tailnet-check").start();
    };

    /* ---------------- Microphone for the orb ---------------- */

    /* Location for the apps that ask for it (wizard-ux issue 1629, on for everyone): never granted silently. Another
     * address: denied with no prompt. Otherwise Android's own location prompt
     * first (once; Android remembers the answer and it can be turned off in the phone's settings), and the WebView is
     * told never to remember the grant itself, so each ask re-checks Android's permission. */
    private void handleGeolocation(String origin, GeolocationPermissions.Callback cb) {
        if (!AppLocation.mayAsk(ai.wizards.os.device.AppState.primaryOrigin(this), origin)) {
            cb.invoke(origin, false, false);
            return;
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            cb.invoke(origin, true, false);
            return;
        }
        if (pendingGeo != null) pendingGeo.invoke(pendingGeoOrigin, false, false);
        pendingGeo = cb;
        pendingGeoOrigin = origin;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
    }

    private void handleWebPermission(PermissionRequest request) {
        if (!Origin.isPrivate(MainActivity.this, request.getOrigin())) { request.deny(); return; }
        boolean wantsMic = false;
        for (String r : request.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMic = true;
        if (!wantsMic) { request.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            if (pendingMic != null) pendingMic.deny();
            pendingMic = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_APP_NOTIFY) { ai.wizards.os.notify.AppNotify.kick(this); return; }
        if (code == REQ_CAMERA) {
            WebChromeClient.FileChooserParams p = pendingChooser;
            pendingChooser = null;
            if (p == null || pendingFiles == null) return;
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (!openChooser(p, ok)) { pendingFiles.onReceiveValue(null); pendingFiles = null; }
            return;
        }
        if (code == REQ_LOCATION) {
            GeolocationPermissions.Callback cb = pendingGeo;
            String origin = pendingGeoOrigin;
            pendingGeo = null;
            pendingGeoOrigin = null;
            if (cb == null) return;
            boolean ok = false;
            for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
            // Still re-check the address: only this Wizard's own pages are ever answered.
            cb.invoke(origin, ok && AppLocation.mayAsk(ai.wizards.os.device.AppState.primaryOrigin(this), origin), false);
            return;
        }
        if (code == REQ_EVERYWHERE) { continueEverywhere(); return; }
        if (code == ai.wizards.os.photos.PhotosBridge.REQ_PERMISSIONS) { if (photos != null) photos.onPermissions(); return; }
        if (code == REQ_SIDE_MIC) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) continueSideButton();
            else { Toast.makeText(this, "The side button needs the microphone", Toast.LENGTH_LONG).show(); pushSideButton(); }
            return;
        }
        if (code != REQ_MIC || pendingMic == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMic.deny();
            Toast.makeText(this, "WizardOS needs the microphone for the orb", Toast.LENGTH_LONG).show();
        }
        pendingMic = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        // Add a Wizard › Scan QR code (wizard-ux#2599): only a checked Wizard address or a reason goes to the page.
        // "Enter address instead" (RESULT_MANUAL) counts as cancelled: the sheet's own address fields are right below.
        if (code == REQ_WIZARD_SCAN) {
            String text = result == Activity.RESULT_OK && data != null ? data.getStringExtra(ScanActivity.EXTRA_TEXT) : null;
            if (web != null) web.evaluateJavascript(WizardScan.script(text), null);
            return;
        }
        if (code != REQ_FILE || pendingFiles == null) return;
        // The camera wrote into our file (straight camera, or Camera picked from the picker): hand that photo over.
        java.io.File photo = pendingPhoto;
        pendingPhoto = null;
        Uri[] got = photo != null && result == Activity.RESULT_OK && photo.length() > 0 ? PageCamera.taken(this, photo) : null;
        if (got == null) {
            PageCamera.drop(photo);
            got = pickedUris(result, data); // a cancelled camera or picker answers null, so the page's picker is not stuck
        }
        pendingFiles.onReceiveValue(got);
        pendingFiles = null;
    }

    /* A multi-pick comes back as ClipData; FileChooserParams.parseResult only reads getData(), so it dropped
     * every file but one. Read every ClipData item, then fall back to the single result. */
    static Uri[] pickedUris(int result, Intent data) {
        if (result != Activity.RESULT_OK || data == null) return null;
        java.util.ArrayList<Uri> out = new java.util.ArrayList<>();
        android.content.ClipData clip = data.getClipData();
        if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) { Uri u = clip.getItemAt(i).getUri(); if (u != null && !out.contains(u)) out.add(u); }
        if (out.isEmpty() && data.getData() != null) out.add(data.getData());
        if (out.isEmpty()) return WebChromeClient.FileChooserParams.parseResult(result, data);
        return out.toArray(new Uri[0]);
    }

    /* ---------------- Lifecycle ---------------- */

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        // A safe-mode page is not kept (wizard-ux issue 3463): a recreated window then loads the normal shell.
        if (web != null && !ReachPolicy.isSafeUrl(web.getUrl())) web.saveState(out);
        out.putString("serverOrigin", ai.wizards.os.device.AppState.origin(this));
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (!(this instanceof AppSessionActivity)) current = new java.lang.ref.WeakReference<>(this);
        if (device == null) return;
        device.onStart();
        ai.wizards.os.everywhere.EverywhereService.setAppInFront(this, ai.wizards.os.device.AppState.front());
        // Recovery mode (wizard-ux issue 1775): this background work waits for Start normally.
        if (ai.wizards.os.StartGuard.paused()) return;
        ai.wizards.os.everywhere.EverywhereOutbox.get(this).pump();
        // A meeting cut off by a process death is closed and uploaded; the store opens off the UI thread (wizard-ux#1769).
        ai.wizards.os.mizel.MeetingRecorderService.recoverFromActivity(this);
    }

    @Override
    protected void onStop() {
        if (!(this instanceof AppSessionActivity)) StartGuard.settle(this); // left the screen: this start went on
        if (device != null) device.onStop();
        ai.wizards.os.everywhere.EverywhereService.setAppInFront(this, ai.wizards.os.device.AppState.front());
        super.onStop();
    }

    private boolean immersive;
    /** Sticky immersive: the system bars hide, a swipe from the edge shows them briefly over the app. */
    @SuppressWarnings("deprecation")
    void applyImmersive(boolean on) {
        boolean changed = immersive != on;
        immersive = on;
        if (changed && root != null) root.requestApplyInsets(); // re-pad: edge to edge in, clear of the bars out
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            if (on) {
                c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.systemBars());
            } else c.show(WindowInsets.Type.systemBars());
        } else {
            View d = getWindow().getDecorView();
            d.setSystemUiVisibility(on ? (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION) : 0);
        }
    }

    private volatile int cutoutCss = 0;
    private int cutoutSent = -1;
    /** The camera cutout height in CSS px, so full-screen pages can keep small top controls clear of it.
     *  Pushed on change; the page also reads it with WizardOSNative.cutoutTop() when it boots. */
    private int cutoutPx = 0;
    private void reportCutout(int px) {
        cutoutPx = px;
        cutoutCss = Math.round(px / getResources().getDisplayMetrics().density);
        if (cutoutCss == cutoutSent || web == null) return;
        cutoutSent = cutoutCss;
        web.evaluateJavascript("(window.__wosCutout && window.__wosCutout(" + cutoutCss + "))", null);
    }

    private volatile int topCss = 0;
    private int topSent = -1;
    /** Status bar (or camera, whichever is taller) height in CSS px the shell keeps its content below; 0 in immersive. */
    private int topPx = 0;
    private void reportTop(int px) {
        topPx = px;
        topCss = Math.round(px / getResources().getDisplayMetrics().density);
        if (topCss == topSent || web == null) return;
        topSent = topCss;
        web.evaluateJavascript("(window.__wosTop && window.__wosTop(" + topCss + "))", null);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        if(!hasFocus)ScrollCaptureDiagnostics.arm("window-focus-lost");
        ScrollCaptureDiagnostics.record("Activity.onWindowFocusChanged",ScrollCaptureDiagnostics.fields("hasFocus",hasFocus,"window",windowKind()));
        super.onWindowFocusChanged(hasFocus);
        if(hasFocus)ScrollCaptureDiagnostics.resumed(this);
        if (hasFocus && immersive) applyImmersive(true); // a dialog or the shade can bring the bars back
    }

    @Override
    protected void onResume() {
        super.onResume();
        HangWatch.start(this); // saves the UI thread's stack if it freezes while WizardOS is in front (wizard-ux#1762)
        ScrollCaptureDiagnostics.record("Activity.onResume",ScrollCaptureDiagnostics.fields("window",windowKind()));
        if (web == null) return; // Connect owns the screen until an origin is set
        ScrollCaptureDiagnostics.resumed(this);
        web.onResume();
        if (!(this instanceof AppSessionActivity) && StartGuard.resumed()) main.postDelayed(settleStart, StartPolicy.SETTLE_MS);
        if (recovery != null && recovery.isShowing()) pollRecovery();
        if (!StartGuard.paused()) resumeBackgroundWork();
        resumed = true;
        ai.wizards.os.downloads.Downloads.addListener(downloadsListener);
        queueDownloadPush(ai.wizards.os.downloads.DownloadsPolicy.eventJson("sync", null)); // a download may have finished while away
        if (!pagePainted) { main.removeCallbacks(hangProbe); main.postDelayed(hangProbe, ReachPolicy.HANG_PROBE_MS); } // wizard-ux issue 2312
        if (reach != null && reach.isShowing()) pollReachHealth(); // wizard-ux issue 2313
        if (reach != null && reach.isOffline()) main.postDelayed(this::retryReach, 300); // back from Tailscale: try now
        else if (reach != null) { main.removeCallbacks(tailnetCheck); main.postDelayed(tailnetCheck, 300); } // wizard-ux issue 2054: Tailscale turned off while away
        if (mizel != null) mizel.setPcmForeground(true);
        if (everywhereSetup) {
            everywhereSetup = false;
            boolean ok = ai.wizards.os.everywhere.EverywhereService.overlayAllowed(this);
            if (ok) ai.wizards.os.everywhere.EverywhereService.ensureRunning(this);
            Toast.makeText(this, ok ? "Wizard Everywhere is on. It shows when you leave WizardOS." : "Wizard Everywhere needs “Display over other apps”", Toast.LENGTH_LONG).show();
            if (ok) main.postDelayed(() -> offerAccessibility(true), 350);
        }
        if (a11ySetup) { a11ySetup = false; main.postDelayed(() -> offerAccessibility(false), 350); }
        pushEverywhere();
        web.evaluateJavascript("window.dispatchEvent(new Event('wos-native-resume'))", null);
        pushSideButton();
        web.evaluateJavascript("(window.__wosUsuals && window.__wosUsuals())", null);
        device.onResume();
        if (apps != null) apps.onResume();
        if (photos != null) photos.onResume();
        if (sideSetupActive) {
            sideSetupActive = false;
            if (SideButton.assistant(this)) Toast.makeText(this, "Side button is on. Hold it to talk.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override public void onTopResumedActivityChanged(boolean top) {
        if(android.os.Build.VERSION.SDK_INT>=29)super.onTopResumedActivityChanged(top);
        ScrollCaptureDiagnostics.record("Activity.onTopResumedActivityChanged",ScrollCaptureDiagnostics.fields("top",top,"window",windowKind()));
    }
    @Override public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        ScrollCaptureDiagnostics.record("Activity.onConfigurationChanged",ScrollCaptureDiagnostics.fields(
            "orientation",c.orientation,"widthDp",c.screenWidthDp,"heightDp",c.screenHeightDp,"densityDpi",c.densityDpi));
    }

    /* ---------------- Side button switch ----------------
     * One tap in WizardOS: ask for the mic in place, then land on the one system page Android keeps for itself
     * (the assistant pick). Coming back, the shell is told the new state and the switch updates on its own. */
    void pushSideButton() {
        if (web == null) return;
        web.evaluateJavascript("(window.__wosSideButton && window.__wosSideButton(" + SideButton.status(this) + "))", null);
    }

    void startSideButton() {
        if (!SideButton.mic(this)) { requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_SIDE_MIC); return; }
        continueSideButton();
    }

    private void continueSideButton() {
        if (!SideButton.assistant(this)) {
            sideSetupActive = true;
            if (SideButton.openAssistantPage(this)) {
                Toast.makeText(this, "Pick WizardOS, then come back", Toast.LENGTH_LONG).show();
                return;
            }
            sideSetupActive = false;
            Toast.makeText(this, "This phone has no assistant setting", Toast.LENGTH_LONG).show();
        } else if (!SideButton.openSideKeyPage(this)) {
            Toast.makeText(this, "WizardOS is your assistant. Hold the side button to talk.", Toast.LENGTH_LONG).show();
        }
        pushSideButton();
    }

    /** Background work a start resumes; recovery mode holds it until Start normally (wizard-ux issue 1775). */
    private void resumeBackgroundWork() {
        ai.wizards.os.mizel.MeetingRecorderService.resumeUpdateFromActivity(this);
        ai.wizards.os.share.ShareService.resumeIfPending(this); // shares left queued (force-stop, reboot) carry on
        ai.wizards.os.mizel.MeetingEventSync.kick(this); // meeting markers from the floating orb / side button still unsent
    }

    /* ---------------- Recovery mode (wizard-ux issue 1775, on for everyone) ----------------
     * The last start froze or never finished (StartGuard / StartPolicy). This start is the shell only: the meeting
     * recorder (a live meeting is paused), meeting/share/photo uploads and the outbox wait, and a native card offers
     * Check for update (the normal updater: check, download, verify, install), Send diagnostics (the report with the
     * saved freeze stacks and process exits) and Start normally. */
    private final Runnable settleStart = () -> StartGuard.settle(this);
    private final Runnable recoveryPoll = new Runnable() {
        @Override public void run() {
            if (recovery == null || !recovery.isShowing() || !resumed) return;
            try { recovery.updateState(new org.json.JSONObject(ai.wizards.os.update.Updater.state())); } catch (org.json.JSONException ignored) { }
            main.postDelayed(this, 1000);
        }
    };
    private void pollRecovery() { main.removeCallbacks(recoveryPoll); main.post(recoveryPoll); }

    private void showRecovery() {
        recovery = new RecoveryScreen(this, root, new RecoveryScreen.Actions() {
            @Override public void update(boolean install) {
                if (install) { ai.wizards.os.update.Updater.install(MainActivity.this); return; }
                recovery.checking(true);
                ai.wizards.os.update.Updater.check(MainActivity.this, () -> main.post(() -> { if (recovery != null) recovery.checking(false); }));
            }
            @Override public void diagnostics() {
                ScrollCaptureDiagnostics.sendNow(MainActivity.this, ok -> { if (recovery != null) recovery.diagnosticsSent(ok); });
            }
            @Override public void startNormally() { leaveRecovery(); }
        });
        recovery.show(StartGuard.why());
        // A meeting still recording in this process (the service outlived the frozen screen) is paused, not ended.
        String paused = ai.wizards.os.mizel.MeetingRecorderService.pauseForRecovery(this);
        if (paused != null) recoveryPausedMeeting = paused; // a recreated Activity keeps the one paused before
        pollRecovery();
    }

    /** Start normally: the card goes, the held work runs now, and this start is watched like any other. */
    private void leaveRecovery() {
        StartGuard.startNormally(this);
        main.removeCallbacks(recoveryPoll);
        if (recovery != null) { recovery.hide(); root.removeView(recovery.view()); recovery = null; }
        ai.wizards.os.photos.BackupScheduler.schedule(this);
        ai.wizards.os.everywhere.EverywhereOutbox.get(this).pump();
        ai.wizards.os.mizel.MeetingRecorderService.endRecovery(this, recoveryPausedMeeting); // recovery, uploads, the paused meeting
        recoveryPausedMeeting = null;
        resumeBackgroundWork();
        main.removeCallbacks(settleStart);
        main.postDelayed(settleStart, StartPolicy.SETTLE_MS);
    }

    @Override
    protected void onPause() {
        ScrollCaptureDiagnostics.arm("activity-pause");
        ScrollCaptureDiagnostics.record("Activity.onPause",ScrollCaptureDiagnostics.fields("window",windowKind()));
        if (web != null && !(this instanceof AppSessionActivity)) web.evaluateJavascript(WizardLook.READ_JS, raw -> WizardLook.save(this, raw)); // the reach/Connect screens wear the last skin
        if (this instanceof AppSessionActivity && web != null) web.evaluateJavascript("window.__wosSessionCheckpoint?.()", null);
        if (this instanceof AppSessionActivity) pinShotSave();
        if (mizel != null) mizel.setPcmForeground(false);
        // Mid-recording the page must keep running in the background (the floating orb can send/pause/cancel it), and
        // so must a voice note still being sent (wizard-ux issue 2801): sendHoldEnded pauses it once it is sent.
        if (web != null && !ai.wizards.os.everywhere.EverywhereService.appIsRecording()
                && !ai.wizards.os.recording.RecorderService.holdingSend()) web.onPause();
        CookieManager.getInstance().flush();
        resumed = false;
        ai.wizards.os.downloads.Downloads.removeListener(downloadsListener);
        main.removeCallbacks(reachRetry);
        HangWatch.stop();
        super.onPause();
    }

    /* ---------------- Wizard Everywhere (the floating button, formerly Archimedes Anywhere) ---------------- */

    /** Called by the native outbox on any change, so Settings / the Inbox update while open. */
    /** wizard-ux issue 2801: the send the page ran on for in the background is done; pause it as onPause would have. */
    public static void sendHoldEnded() {
        MainActivity a = current.get();
        if (a == null) return;
        a.main.post(() -> {
            if (!a.resumed && a.web != null && !ai.wizards.os.everywhere.EverywhereService.appIsRecording()) a.web.onPause();
        });
    }

    public static void notifyUnsentChanged() {
        MainActivity a = current.get();
        if (a == null || a.web == null) return;
        a.main.post(() -> a.web.evaluateJavascript("(window.__wosUnsent && window.__wosUnsent())", null));
    }

    void pushEverywhere() {
        if (web != null) web.evaluateJavascript("(window.__wosEverywhere && window.__wosEverywhere())", null);
    }

    /** Switch on: ask for the mic and notifications in place, then Android's overlay page if needed. */
    void startEverywhere() {
        ai.wizards.os.everywhere.EverywhereService.setEnabled(this, true);
        java.util.List<String> need = new java.util.ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!need.isEmpty()) { requestPermissions(need.toArray(new String[0]), REQ_EVERYWHERE); return; }
        continueEverywhere();
    }

    private void continueEverywhere() {
        if (!ai.wizards.os.everywhere.EverywhereService.overlayAllowed(this)) {
            everywhereSetup = true;
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
                Toast.makeText(this, "Turn on “Allow display over other apps”, then come back", Toast.LENGTH_LONG).show();
            } catch (ActivityNotFoundException e) {
                everywhereSetup = false;
                Toast.makeText(this, "This phone has no overlay setting", Toast.LENGTH_LONG).show();
            }
        } else {
            ai.wizards.os.everywhere.EverywhereService.ensureRunning(this);
            Toast.makeText(this, "Wizard Everywhere is on. It shows when you leave WizardOS.", Toast.LENGTH_LONG).show();
            offerAccessibility(true);
        }
        pushEverywhere();
    }

    /* ---------------- Voice typing & screenshots (Accessibility → WizardOS) ----------------
     * One dialog, one button, the next step only. Sideloaded on Android 13+, the switch is greyed out as a
     * "Restricted setting": the dialog walks through tap-the-grey-row-once → App info ⋮ → Allow restricted settings
     * → switch on, re-checking each time James comes back. */
    void offerAccessibility(boolean firstAsk) {
        if (isFinishing() || isDestroyed()) return;
        if (a11yDialog != null && a11yDialog.isShowing()) a11yDialog.dismiss();
        ai.wizards.os.everywhere.AccessibilitySetup.Step step = ai.wizards.os.everywhere.AccessibilitySetup.step(this);
        android.util.Log.i("WizardOS", "accessibility setup step=" + step + " first=" + firstAsk);
        pushEverywhere();
        if (step == ai.wizards.os.everywhere.AccessibilitySetup.Step.DONE) {
            if (!firstAsk) Toast.makeText(this, "Voice typing & screenshots are on", Toast.LENGTH_SHORT).show();
            return;
        }
        String title, msg, go; final Intent target;
        switch (step) {
            case TAP_ONCE:
                title = "Turn on voice typing & screenshots";
                msg = "Lets the orb type what you say into any app and attach screenshots.\n\n"
                    + "On the next screen tap “WizardOS voice typing” and turn it on.\n\n"
                    + "If Android says “Restricted setting” or “App was denied access”, that’s expected for apps installed "
                    + "outside the Play Store: tap OK, come back here, and I’ll take you to the unlock.";
                go = "Open Accessibility";
                target = ai.wizards.os.everywhere.AccessibilitySetup.accessibilityPage(this);
                break;
            case ALLOW_RESTRICTED:
                title = "Unlock it for WizardOS";
                msg = "Android locks this for apps installed outside the Play Store.\n\n"
                    + "On the next screen tap ⋮ (top right) → Allow restricted settings, confirm, then come back here. "
                    + "I’ll take you straight to the switch.";
                go = "Open App info";
                target = ai.wizards.os.everywhere.AccessibilitySetup.appInfoPage(this);
                break;
            default:
                title = "Turn on voice typing & screenshots";
                msg = "Lets the orb type what you say into any app and attach screenshots.\n\n"
                    + "On the next screen: “WizardOS voice typing” → turn it on → Allow. Then come back."
                    + (ai.wizards.os.everywhere.AccessibilitySetup.stage(this) >= ai.wizards.os.everywhere.AccessibilitySetup.STAGE_UNLOCK_VISITED
                        ? "\n\nStill greyed out? App info → ⋮ → Allow restricted settings." : "");
                go = "Open Accessibility";
                target = ai.wizards.os.everywhere.AccessibilitySetup.accessibilityPage(this);
        }
        a11yDialog = new android.app.AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(title)
                .setMessage(msg)
                .setPositiveButton(go, (d, w) -> {
                    a11ySetup = true;
                    ai.wizards.os.everywhere.AccessibilitySetup.reached(this,
                            step == ai.wizards.os.everywhere.AccessibilitySetup.Step.ALLOW_RESTRICTED
                                    ? ai.wizards.os.everywhere.AccessibilitySetup.STAGE_UNLOCK_VISITED
                                    : ai.wizards.os.everywhere.AccessibilitySetup.STAGE_A11Y_VISITED);
                    try { startActivity(target); }
                    catch (ActivityNotFoundException e) {
                        a11ySetup = false;
                        try { startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS)); } catch (Exception ignored) { }
                    }
                })
                .setNegativeButton("Not now", null)
                .create();
        if (step != ai.wizards.os.everywhere.AccessibilitySetup.Step.ALLOW_RESTRICTED
                && ai.wizards.os.everywhere.AccessibilitySetup.stage(this) >= ai.wizards.os.everywhere.AccessibilitySetup.STAGE_UNLOCK_VISITED) {
            a11yDialog.setButton(android.app.AlertDialog.BUTTON_NEUTRAL, "App info", (d, w) -> {
                a11ySetup = true;
                try { startActivity(ai.wizards.os.everywhere.AccessibilitySetup.appInfoPage(this)); } catch (Exception ignored) { }
            });
        }
        if (step == ai.wizards.os.everywhere.AccessibilitySetup.Step.ALLOW_RESTRICTED) {
            a11yDialog.setButton(android.app.AlertDialog.BUTTON_NEUTRAL, "Accessibility", (d, w) -> {
                a11ySetup = true;
                try { startActivity(ai.wizards.os.everywhere.AccessibilitySetup.accessibilityPage(this)); } catch (Exception ignored) { }
            });
        }
        a11yDialog.show();
    }

    @Override
    protected void onDestroy() {
        LIVE.remove(this);
        if (device != null) device.onDestroy();
        main.removeCallbacks(reachMark); main.removeCallbacks(reachGiveUp); main.removeCallbacks(reachRetry); main.removeCallbacks(netSettled);
        main.removeCallbacks(settleStart); main.removeCallbacks(recoveryPoll);
        if (netWatch != null) { try { getSystemService(android.net.ConnectivityManager.class).unregisterNetworkCallback(netWatch); } catch (RuntimeException ignored) {} netWatch = null; }
        if (deviceNetWatch != null) { try { getSystemService(android.net.ConnectivityManager.class).unregisterNetworkCallback(deviceNetWatch); } catch (RuntimeException ignored) {} deviceNetWatch = null; }
        if (!(this instanceof AppSessionActivity)) {
            ai.wizards.os.everywhere.EverywhereService.setAppVoiceRemote(null);
            if (ai.wizards.os.everywhere.EverywhereService.appIsRecording()) ai.wizards.os.everywhere.EverywhereService.appVoiceState(this, "idle", 0);
        }
        if (mizel != null) { mizel.detach(); mizel = null; }
        if (apps != null) { apps.detach(); apps = null; }
        if (photos != null) { photos.detach(); photos = null; }
        downloadsIo.shutdownNow();
        if (audio != null) { audio.detach(); audio = null; }
        if (web != null) { root.removeView(web); web.destroy(); }
        super.onDestroy();
    }

    /** FLAG_KEEP_SCREEN_ON while the web orb records; cleared on every page load so a reload can't leave it stuck. */
    void setKeepAwake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** Small, read-mostly bridge: the shell can ask for a haptic tick and learn it runs natively. */
    private final class Bridge {
        /** Wizard-ux issue 3140: "online", "offline" (no network but a VPN at most: airplane mode) or "" (unknown). */
        @JavascriptInterface public String deviceOnline() { return DeviceNet.state(MainActivity.this); }
        /** Browser owner boundary on or off for this box (core/shell-token.js); see installNativeBridges. */
        @JavascriptInterface public void browserBoundary(boolean on) {
            main.post(() -> MainActivity.this.browserBoundary(on));
        }
        /** The box's shell token for the app's own owner calls (core/shell-token.js, gated bridge only; see shellToken). */
        @JavascriptInterface public void shellToken(String token) {
            main.post(() -> MainActivity.this.shellToken(token));
        }

        /** A Wizard app's call page (wizard-messenger issue 445, Messenger switch calls) in a call window of its own:
         *  camera, microphone and earpiece / speaker / Bluetooth sound. Only this Wizard's own pages; false otherwise. */
        @JavascriptInterface public boolean openCall(String url) {
            final String u = String.valueOf(url);
            if (!ai.wizards.os.call.CallActivity.allowed(ai.wizards.os.device.AppState.primaryOrigin(MainActivity.this), u)) return false;
            runOnUiThread(() -> ai.wizards.os.call.CallActivity.open(MainActivity.this, u));
            return true;
        }
        /** Long-press › Open in your browser, also for this Wizard's own pages: the phone's default browser, never this app. */
        @JavascriptInterface public void openInBrowser(String url) {
            final Uri u = Uri.parse(String.valueOf(url));
            if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
            runOnUiThread(() -> openInOwnBrowser(u));
        }
        /** Browser panel: a tapped outside link in a Custom Tab over Wizard (the default browser's). Shell: links.panel. */
        @JavascriptInterface public void openInPanel(String url) {
            final Uri u = Uri.parse(String.valueOf(url));
            if (!PanelLinks.web(u.getScheme())) return;
            runOnUiThread(() -> openPanel(u));
        }
        /** A file link (APK, PDF…) on this Wizard: Android's download manager, so it lands in Downloads with a notification. */
        @JavascriptInterface public void download(String url) {
            final Uri u = Uri.parse(String.valueOf(url));
            if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
            runOnUiThread(() -> downloadOutside(u.toString(), web == null ? null : web.getSettings().getUserAgentString(), null, null));
        }
        @JavascriptInterface public void changeServer() { runOnUiThread(MainActivity.this::changeServer); }
        /**
         * The shell's Wizard switcher: open another of this owner's Wizards in this app. Returns "started" (the app
         * reopens on it, or the page is told via WizWorkspaces.switchFailed) or "refused" (not a same-tailnet Wizard
         * address); the page then keeps its own browser fallback. Only the current Wizard's own shell may ask.
         */
        @JavascriptInterface
        public String switchWizard(String origin) {
            if (MainActivity.this instanceof AppSessionActivity) return "refused";
            final String target = WizardSwitch.target(ai.wizards.os.device.AppState.primaryOrigin(MainActivity.this), String.valueOf(origin), BuildConfig.DEBUG);
            if (target == null) return "refused";
            runOnUiThread(() -> {
                WebView w = web;
                String url = w == null ? null : w.getUrl();
                if (url == null || !Origin.isShell(MainActivity.this, Uri.parse(url))) { switchFailed(); return; }
                WizardSwitch.start(MainActivity.this, target, MainActivity.this::switchFailed);
            });
            return "started";
        }
        /**
         * Saved Wizards (wizard-ux issue 1237): the Wizards this app was connected to through Connect / Change Wizard,
         * as [{url, name}] without the current one. The shell adds each to the owner's saved Wizards once, so the
         * switcher appears without anyone typing an address. Names and addresses only; never any access.
         */
        @JavascriptInterface
        public String knownWizards() {
            if (MainActivity.this instanceof AppSessionActivity || !onShell()) return "[]";
            return ServerSettings.known(MainActivity.this);
        }
        /**
         * The owner removed these Wizards (the box's forgottenWizards, wizard-ux issue 3118): a JSON array of origins. The
         * app forgets them too, so a removed Wizard never comes back from this phone's own list. Answers "ok" or "refused".
         */
        @JavascriptInterface
        public String forgetWizards(String origins) {
            if (MainActivity.this instanceof AppSessionActivity || !onShell()) return "refused";
            ServerSettings.forget(MainActivity.this, WizardReach.origins(String.valueOf(origins), BuildConfig.DEBUG));
            return "ok";
        }
        /**
         * The switcher's background check (wizard-ux issue 3118): a JSON array of the origins it lists. The app asks each
         * one it could switch to whether it answers (WizardReach) and tells the page with a wos-wizard-reach event.
         * Answers "started" or "refused" (nothing to check, or not this Wizard's own shell).
         */
        @JavascriptInterface
        public String checkWizards(String origins) {
            if (MainActivity.this instanceof AppSessionActivity || !onShell()) return "refused";
            final java.util.List<String> targets = WizardReach.targets(ai.wizards.os.device.AppState.primaryOrigin(MainActivity.this), String.valueOf(origins), BuildConfig.DEBUG);
            if (targets.isEmpty()) return "refused";
            new Thread(() -> {
                final String script = WizardReach.script(WizardReach.check(targets));
                runOnUiThread(() -> { if (web != null && !isFinishing() && !isDestroyed()) web.evaluateJavascript(script, null); });
            }, "wizard-reach").start();
            return "started";
        }
        /**
         * Add a Wizard › Scan QR code (wizard-ux#2599): the same scanner Connect uses (ScanActivity), from the shell, without
         * leaving the current Wizard. Answers "started" (the page gets a wos-wizard-scan event, WizardScan) or "refused".
         */
        @JavascriptInterface
        public String scanWizardQr() {
            if (MainActivity.this instanceof AppSessionActivity || !onShell()) return "refused";
            runOnUiThread(() -> startActivityForResult(new Intent(MainActivity.this, ScanActivity.class), REQ_WIZARD_SCAN));
            return "started";
        }
        /** The current Wizard's shell names itself, so the next Wizard can list this one by name. */
        @JavascriptInterface
        public void nameThisWizard(String name) {
            if (MainActivity.this instanceof AppSessionActivity || name == null || !onShell()) return;
            ServerSettings.nameCurrent(MainActivity.this, name);
        }
        /** The page shown is this Wizard's own shell (asked on the UI thread, as WebView requires). */
        private boolean onShell() {
            final boolean[] ok = {false};
            final java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
            main.post(() -> {
                try { WebView w = web; String url = w == null ? null : w.getUrl(); ok[0] = url != null && Origin.isShell(MainActivity.this, Uri.parse(url)); }
                finally { l.countDown(); }
            });
            try { l.await(2, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return ok[0];
        }
        @JavascriptInterface
        public String platform() { return "android:" + BuildConfig.VERSION_NAME; }

        /* ---- Usuals: James's regular Grab orders (usuals/*). Nothing here can place an order. ---- */
        @JavascriptInterface
        public String usuals() {
            ai.wizards.os.usuals.UsualsRunner r = ai.wizards.os.usuals.UsualsRunner.get(MainActivity.this);
            try {
                return new org.json.JSONObject()
                        .put("list", new org.json.JSONArray(ai.wizards.os.usuals.UsualsStore.json(MainActivity.this)))
                        .put("blocker", r.blocker(ai.wizards.os.usuals.UsualsPolicy.GRAB))
                        .put("state", new org.json.JSONObject(r.stateJson())).toString();
            } catch (org.json.JSONException e) { return "{}"; }
        }

        @JavascriptInterface
        public String usualsTeach(String name) {
            final String[] out = {""};
            java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
            main.post(() -> { out[0] = ai.wizards.os.usuals.UsualsRunner.get(MainActivity.this).teach(name); l.countDown(); });
            try { l.await(3, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            return out[0];
        }

        @JavascriptInterface
        public String usualsRun(String id) {
            final String[] out = {""};
            java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
            main.post(() -> {
                ai.wizards.os.usuals.UsualsRunner r = ai.wizards.os.usuals.UsualsRunner.get(MainActivity.this);
                out[0] = ai.wizards.os.usuals.UsualsRunner.NEW.equals(id) ? r.teach("") : r.run(String.valueOf(id));
                l.countDown();
            });
            try { l.await(3, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            return out[0];
        }

        /** The usual whose name James said ("order my usual kra pao"), "+new" for "order something new", or "". */
        @JavascriptInterface
        public String usualsMatch(String said) {
            String id = ai.wizards.os.usuals.UsualsVoice.match(MainActivity.this, String.valueOf(said));
            return id == null ? "" : id;
        }

        @JavascriptInterface
        public boolean usualsSave(String id, String name, String script) {
            ai.wizards.os.usuals.UsualsStore.Usual u = ai.wizards.os.usuals.UsualsStore.get(MainActivity.this, String.valueOf(id));
            if (u == null) return false;
            if (name != null && !name.trim().isEmpty()) { u.name = name.trim(); u.needsName = false; }
            if (script != null && !"null".equals(script) && !"undefined".equals(script) && !script.equals(ai.wizards.os.usuals.UsualsPolicy.write(u.steps))) {
                java.util.List<ai.wizards.os.usuals.UsualsPolicy.Step> s = ai.wizards.os.usuals.UsualsPolicy.parse(script);
                if (s.isEmpty()) return false;
                u.steps = s;
            }
            ai.wizards.os.usuals.UsualsStore.put(MainActivity.this, u);
            return true;
        }

        /** "Keep" on a new usual's suggested name. */
        @JavascriptInterface
        public void usualsKeepName(String id) {
            ai.wizards.os.usuals.UsualsStore.Usual u = ai.wizards.os.usuals.UsualsStore.get(MainActivity.this, String.valueOf(id));
            if (u != null && u.needsName) { u.needsName = false; ai.wizards.os.usuals.UsualsStore.put(MainActivity.this, u); }
        }
        @JavascriptInterface
        public void usualsDelete(String id) { ai.wizards.os.usuals.UsualsStore.delete(MainActivity.this, String.valueOf(id)); }

        @JavascriptInterface
        public void usualsCancel() { main.post(() -> ai.wizards.os.usuals.UsualsRunner.get(MainActivity.this).cancel()); }

        /** {"mic","assistant","used","samsung","step"}: what the side-button switch should show. */
        @JavascriptInterface
        public String sideButton() { return SideButton.status(MainActivity.this); }

        /** The Turn on tap. Does the next missing step; the result comes back through window.__wosSideButton. */
        @JavascriptInterface
        public void setupSideButton() { runOnUiThread(MainActivity.this::startSideButton); }

        /** Samsung's own Side button page (or Android's gesture page), for "not opening Wizard?". */
        @JavascriptInterface
        public void sideButtonSettings() {
            runOnUiThread(() -> {
                if (!SideButton.openSideKeyPage(MainActivity.this)) SideButton.openAssistantPage(MainActivity.this);
            });
        }

        /** {"enabled","overlay","notifications","mic"} for the Wizard Everywhere switch in Settings. */
        @JavascriptInterface
        public String everywhere() { return ai.wizards.os.everywhere.EverywhereService.status(MainActivity.this); }

        /** The skin WizardOS's own orb wears (id + its orb colour filter), so the floating orb matches it. */
        @JavascriptInterface
        public void everywhereLook(String skin, String filter) {
            ai.wizards.os.everywhere.EverywhereService.setLook(MainActivity.this, skin, filter);
        }

        @JavascriptInterface
        public void setEverywhere(boolean on) {
            runOnUiThread(() -> {
                if (on) startEverywhere();
                else { ai.wizards.os.everywhere.EverywhereService.setEnabled(MainActivity.this, false); pushEverywhere(); }
            });
        }

        /* ---- The orb knows what you're watching (wizard-ux issue 2301, on for everyone). Settings › Assistant shows
         * one line for notification access and opens Android's page for it. The old switch's copy call stays so pages
         * that still send it don't fail; it only clears what Android app 0.10.104 stored. ---- */
        @JavascriptInterface
        public void orbScreenContextSwitch(boolean on) {
            ai.wizards.os.everywhere.EverywhereService.forgetScreenContextSwitch(MainActivity.this);
        }

        @JavascriptInterface
        public String orbScreenContext() {
            try {
                return new org.json.JSONObject()
                        .put("on", true)
                        .put("media", ai.wizards.os.everywhere.MediaWatch.allowed(MainActivity.this))
                        .put("screen", ai.wizards.os.everywhere.WizardKeyboardService.enabled(MainActivity.this)).toString();
            } catch (org.json.JSONException e) { return "{}"; }
        }

        @JavascriptInterface
        public void orbScreenContextSettings() {
            runOnUiThread(() -> {
                try { startActivity(ai.wizards.os.everywhere.MediaWatch.settingsIntent(MainActivity.this)); }
                catch (Exception e) {
                    try { startActivity(new android.content.Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)); }
                    catch (Exception ignored) { }
                }
            });
        }

        /** Messages from the floating button that Wizard has not accepted yet (no paths, no bodies). */
        /** Android's Accessibility page, to switch on voice typing + screenshots for Wizard Everywhere. */
        @JavascriptInterface
        public void voiceTypingSettings() { runOnUiThread(() -> offerAccessibility(false)); }

        /** "listen" | "paused" | "think" | "idle" + elapsed ms: leaving WizardOS mid-take shows the floating orb. */
        @JavascriptInterface
        public void appVoice(String state, long elapsedMs) {
            ai.wizards.os.everywhere.EverywhereService.appVoiceState(MainActivity.this, String.valueOf(state), elapsedMs);
        }

        @JavascriptInterface
        public String unsent() { return ai.wizards.os.everywhere.EverywhereOutbox.get(MainActivity.this).unsentJson(); }

        @JavascriptInterface
        public void retryUnsent(String id) { ai.wizards.os.everywhere.EverywhereOutbox.get(MainActivity.this).retry(String.valueOf(id)); }

        @JavascriptInterface
        public void deleteUnsent(String id) { ai.wizards.os.everywhere.EverywhereOutbox.get(MainActivity.this).delete(String.valueOf(id)); }

        /** The web outbox's "not sent" count, so a notification is waiting if James leaves the app. */
        @JavascriptInterface
        public void appUnsent(int failed, String firstText) {
            ai.wizards.os.everywhere.EverywhereService.appUnsent(MainActivity.this, failed, firstText == null ? "" : firstText);
        }

        /** The orb is recording (or transcribing): keep the screen from locking until it says otherwise. */
        @JavascriptInterface
        public void keepAwake(boolean on) { runOnUiThread(() -> setKeepAwake(on)); }

        /** Full-screen window in the shell: hide Android's status and navigation bars too (edge swipe peeks them). */
        @JavascriptInterface
        public void immersive(boolean on) { runOnUiThread(() -> applyImmersive(on)); }

        /** Camera cutout height in CSS px (0 when the phone has none). */
        @JavascriptInterface
        public int cutoutTop() { return cutoutCss; }

        /** Status bar inset in CSS px the page draws under (0 in immersive full screen). */
        @JavascriptInterface
        public int insetTop() { return topCss; }

        /** Explicit Screenshot in the in-app recording dock. Captures this WebView only, no permission dialog.
         * PixelCopy includes composited canvas/WebGL and iframe pixels; View.draw does not reliably do that. */
        private void captureScreen(String id) {
            if (id == null || !id.matches("[a-fA-F0-9]{32}")) return;
            runOnUiThread(() -> {
                final WebView target = web;
                final String url = target == null ? "" : target.getUrl();
                boolean trusted = Origin.isShell(MainActivity.this, Uri.parse(url == null ? "" : url));
                if (BuildConfig.DEBUG) {
                    Uri u = Uri.parse(url == null ? "" : url);
                    trusted = trusted || (ai.wizards.os.device.AppState.isQaPage(MainActivity.this, u)
                            && u.getPath() != null && Origin.isShellPath(u.getPath()));
                }
                if (!trusted || target == null || target.getWidth() < 1 || target.getHeight() < 1) {
                    screenResult(target, id, "", "Screen capture unavailable"); return;
                }
                if (screenCaptureId != null) { screenResult(target, id, "", "Screen capture already in progress"); return; }
                screenCaptureId = id;
                main.postDelayed(() -> { if (id.equals(screenCaptureId)) screenResult(target, id, "", "Screen capture timed out"); }, 8000);
                // Main frame acknowledges this specific operation before chrome is hidden and two frames paint.
                target.evaluateJavascript("window.__wosScreenSample && window.__wosScreenSample(" + Handoff.quote(id) + ")", ack -> {
                    if (!id.equals(screenCaptureId)) return;
                    final org.json.JSONObject bounds;
                    try { bounds = new org.json.JSONObject(ack); }
                    catch (Exception e) { screenResult(target, id, "", "Screen capture cancelled"); return; }
                    target.postVisualStateCallback(android.os.SystemClock.uptimeMillis(), new WebView.VisualStateCallback() {
                    @Override public void onComplete(long requestId) {
                    target.postOnAnimation(() -> target.postOnAnimation(() -> {
                    if (!id.equals(screenCaptureId) || web != target || !java.util.Objects.equals(url, target.getUrl())) return;
                    try {
                        int[] xy = new int[2]; target.getLocationInWindow(xy);
                        double viewportHeight = bounds.getDouble("height"), appHeight = bounds.getDouble("contentHeight");
                        if (!Double.isFinite(viewportHeight) || viewportHeight <= 0 || !Double.isFinite(appHeight) || appHeight <= 0) throw new IllegalArgumentException("Invalid capture bounds");
                        // The dock is not part of the app. Crop it out even on a late compositor frame.
                        int height = Math.max(1, Math.min(target.getHeight(), (int) Math.floor(target.getHeight() * Math.min(appHeight, viewportHeight) / viewportHeight)));
                        android.graphics.Rect rect = new android.graphics.Rect(xy[0], xy[1], xy[0] + target.getWidth(), xy[1] + height);
                        float scale = Math.min(1f, 1600f / Math.max(rect.width(), rect.height()));
                        final android.graphics.Bitmap bitmap = android.graphics.Bitmap.createBitmap(
                                Math.max(1, Math.round(rect.width() * scale)), Math.max(1, Math.round(rect.height() * scale)), android.graphics.Bitmap.Config.ARGB_8888);
                        android.view.PixelCopy.request(getWindow(), rect, bitmap, result -> {
                            if (!id.equals(screenCaptureId)) { bitmap.recycle(); return; }
                            target.evaluateJavascript("window.__wosScreenSampled && window.__wosScreenSampled(" + Handoff.quote(id) + ")", null);
                            if (result != android.view.PixelCopy.SUCCESS) {
                                bitmap.recycle(); screenResult(target, id, "", "Screen capture failed · tap Screenshot again"); return;
                            }
                            new Thread(() -> {
                                String data = "", error = "";
                                try {
                                    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                                    if (!bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)) throw new java.io.IOException("PNG encoding failed");
                                    if (out.size() > 8 * 1024 * 1024) throw new java.io.IOException("Screen capture too large");
                                    data = "data:image/png;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
                                } catch (Exception e) { error = "Screen capture failed"; }
                                finally { bitmap.recycle(); }
                                final String image = data, failure = error;
                                runOnUiThread(() -> { if (web == target && java.util.Objects.equals(url, target.getUrl())) screenResult(target, id, image, failure); });
                            }, "WizardScreenPNG").start();
                        }, main);
                    } catch (Exception e) { screenResult(target, id, "", "Screen capture failed"); }
                    }));
                    }
                    });
                });
            });
        }

        private void screenResult(WebView target, String id, String data, String error) {
            if (id.equals(screenCaptureId)) screenCaptureId = null;
            if (target == null || web != target) return;
            target.evaluateJavascript("window.__wosScreenResult && window.__wosScreenResult(" + Handoff.quote(id) + ","
                    + Handoff.quote(data) + "," + Handoff.quote(error) + ")", null);
        }

        /* ---- Share (James, 12 Oct): Android's share sheet for a message, selected words or a file. ---- */
        @JavascriptInterface
        public void shareText(String text, String title) {
            String t = SelectionPolicy.shareText(text);
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t);
                if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
                try { startActivity(Intent.createChooser(send, null)); }
                catch (Exception e) { android.util.Log.w("WizardOS", "share sheet failed", e); }
            });
        }

        @JavascriptInterface
        public void shareFile(String b64, String name, String mime) {
            try {
                byte[] bytes = android.util.Base64.decode(b64 == null ? "" : b64, android.util.Base64.DEFAULT);
                java.io.File root = ai.wizards.os.share.OutShareProvider.dir(MainActivity.this);
                long cutoff = System.currentTimeMillis() - 24L * 3600 * 1000;
                java.io.File[] old = root.listFiles();
                if (old != null) for (java.io.File d : old) if (d.lastModified() < cutoff) { java.io.File[] fs = d.listFiles(); if (fs != null) for (java.io.File f : fs) f.delete(); d.delete(); }
                String token = java.util.UUID.randomUUID().toString().replace("-", "");
                java.io.File dir = new java.io.File(root, token); dir.mkdirs();
                String fn = SelectionPolicy.fileName(name);
                java.io.File out = new java.io.File(dir, fn);
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(out)) { o.write(bytes); }
                Uri uri = new Uri.Builder().scheme("content").authority(ai.wizards.os.share.OutShareProvider.authority(MainActivity.this)).appendPath(token).appendPath(fn).build();
                String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
                runOnUiThread(() -> {
                    Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(android.content.ClipData.newRawUri(fn, uri));
                    try { startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
                    catch (Exception e) { android.util.Log.w("WizardOS", "file share failed", e); }
                });
            } catch (Exception e) { android.util.Log.w("WizardOS", "file share failed", e); }
        }

        /** The page's selection state for SelectionWebView: 1 press on text, 2 press in a field, 3 own selection, 0 none. */
        @JavascriptInterface
        public void selection(int state) { WebView w = web; if (w instanceof SelectionWebView) ((SelectionWebView) w).selectionState(state); }

        @JavascriptInterface
        public void haptic(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v == null || !v.hasVibrator()) return;
            int d = Math.max(5, Math.min(ms, 60));
            v.vibrate(VibrationEffect.createOneShot(d, VibrationEffect.DEFAULT_AMPLITUDE));
        }

        /** Phone notifications per app (wizard-ux issue 1567, on for everyone): the main page hands over the installed
         *  apps' names for their Android channels. The name and the on/off argument stay for pages from before the
         *  switch wizard/phone-app-notifications went; the argument is ignored. */
        @JavascriptInterface
        public void appNotifySwitch(boolean on, String names) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            ai.wizards.os.notify.AppNotify.apps(MainActivity.this, names);
            // Android 13+: asks for permission to post once, never on its own.
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                    && ai.wizards.os.notify.AppNotify.askOnce(MainActivity.this)) {
                main.post(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_APP_NOTIFY));
            }
        }
        /** Alerts look like alerts (humanitylabs-org/wizard-ux#2867, on for everyone). The name and the on/off
         *  argument stay for pages from before the switch wizard/alert-labels went; the argument is ignored and the
         *  copy older versions kept is dropped. */
        @JavascriptInterface
        public void alertLabelsSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            ai.wizards.os.notify.AppNotify.alertLabels(MainActivity.this);
        }
        /** What buzzes this phone per source (wizard-os issue 1197, on for everyone). The name and the on/off argument
         *  stay for pages from before the switch wizard/phone-notify-choice went; the argument is ignored and the copy
         *  older versions kept is dropped. The levels themselves come from the box. */
        @JavascriptInterface
        public void phoneChoiceSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            ai.wizards.os.notify.AppNotify.phoneChoice(MainActivity.this);
        }
        /** Recovery mode (wizard-ux issue 1775, on for everyone). The main page still calls recoveryModeSwitch(true) for
         *  Phone 0.10.71 to 0.10.87, which kept a copy of the old switch; here it only removes that copy once. */
        @JavascriptInterface
        public void recoveryModeSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            StartGuard.forgetSwitch(MainActivity.this);
        }
        /** Box-to-phone push (wizard-ux issue 1618, on for everyone). The name and the on/off argument stay for pages from
         *  before the switch wizard/phone-push went; the argument is ignored and the copy older versions kept is dropped. */
        @JavascriptInterface
        public void appPushSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            ai.wizards.os.notify.AppPush.forgetSwitch(MainActivity.this);
        }
        /** One quiet notification (humanitylabs-org/notifications issue 34, on for everyone; switch
         *  wizard/phone-quiet-push removed). The name and the on/off argument stay for pages from before the switch
         *  went; the argument is ignored and the copy older versions kept is dropped. */
        @JavascriptInterface
        public void appPushQuietSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            ai.wizards.os.notify.AppPush.forgetQuietSwitch(MainActivity.this);
        }
        /* ---- Location for the apps that ask for it (wizard-ux issue 1629, on for everyone). The name and the on/off
         * argument stay for pages from before the switch wizard/app-location went; the argument is ignored and the
         * copy older versions kept is dropped. ---- */
        @JavascriptInterface
        public void appLocationSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            AppLocation.forgetSwitch(MainActivity.this);
        }
        /* ---- Instant home-screen apps (wizard-ux issue 1830, on for everyone): a pinned page says its shell release and
         * when its app has loaded. The main page still calls pinInstantSwitch(true) for Phone 0.10.72 to 0.10.83, which
         * kept a copy of the old switch; here it only removes that copy once. ---- */
        @JavascriptInterface
        public void pinInstantSwitch(boolean on) {
            if (MainActivity.this instanceof AppSessionActivity) return;
            PinInstant.forgetSwitch(MainActivity.this);
        }
        @JavascriptInterface
        public void pinRelease(String token) {
            PinCache c = pinCache;
            if (c != null) c.release(token);
        }
        @JavascriptInterface
        public void pinShown() {
            if (!(MainActivity.this instanceof AppSessionActivity)) return;
            main.post(() -> {
                if (pinShownAt == 0) pinShownAt = android.os.SystemClock.uptimeMillis();
                pinPageShown = true; pinShotHide("app shown");
                // Keep a picture once the app has shown, not only when the window leaves (field report 2), so the
                // very next open has its last screen even if this window is swiped away.
                if (!pinShownSaved) { pinShownSaved = true; main.postDelayed(MainActivity.this::pinShotSaveIfFront, PinInstantPolicy.SHOT_AFTER_SHOWN_MS); }
            });
        }
        /* ---- App windows (wizard-os issue 650, on for everyone): any page asks to open an app's own window for a link
         * (false = keep the link where it is). ---- */
        @JavascriptInterface
        public boolean openAppWindow(String appId, String path, String name) {
            return MainActivity.this.openAppWindow(appId, path, name);
        }
        /* ---- App icons open the main Wizard (wizard-ux issue 2713): an app's own window hands its app to the main Wizard
         * and closes; false keeps it. An icon tap goes there before any page loads (AppSessionActivity.handToWizard,
         * issue 3161); this is for a window that loaded its page all the same (a link's window loaded again). ---- */
        @JavascriptInterface
        public boolean openAppInWizard(String appId) {
            if (!(MainActivity.this instanceof AppSessionActivity)) return false;
            final String id = String.valueOf(appId);
            if (!id.equals(HomeScreenShortcuts.appId(MainActivity.this, getIntent()))) return false;
            final Intent launch;
            try { launch = AppWindows.inWizard(MainActivity.this, id); } catch (RuntimeException noOrigin) { return false; }
            if (launch == null) return false;
            runOnUiThread(() -> {
                try { startActivity(launch); } catch (RuntimeException failed) { return; }
                finishAndRemoveTask();
            });
            return true;
        }
    }
}
