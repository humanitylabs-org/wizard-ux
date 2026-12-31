package ai.wizards.os;

import android.app.ActivityManager;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.os.Bundle;

/** Android document task: component + canonical data URI selects/reuses exactly one app session. */
public final class AppSessionActivity extends MainActivity {
    @Override protected void onCreate(Bundle state) {
        // An exported document target is not an assistant/share/settings entry point.
        // Drop caller extras/actions before MainActivity sees them; invalid data gets
        // only the isolated unavailable surface, never the ordinary workspace.
        String requested = HomeScreenShortcuts.appId(this,getIntent());
        // A link to this app asked for this window (AppWindows): where to open, and that Back at the app's start
        // returns to the window the link was in. Read before the extras are dropped.
        if (requested != null) linked(getIntent());
        setIntent(new Intent(this,AppSessionActivity.class).setAction(Intent.ACTION_VIEW)
            .setData(requested == null ? null : getIntent().getData()));
        // An icon tap opens the main Wizard with this app in it (wizard-ux issue 2713), and needs no page for that: this
        // window used to load one from the box only to be told so, and sat on Connecting while the box was out of reach
        // (issue 3161). Only a link to a page inside the app keeps a window of its own.
        toWizard = requested == null ? null : AppWindows.iconLaunch(this, requested, linkPath);
        // Instant home-screen apps (wizard-ux issue 1830): the app's last screen starts decoding now, beside the WebView.
        if (toWizard == null) pinShotStart();
        super.onCreate(state);
        if (isFinishing()) return; // handed over, or no Wizard is set up yet (Connect)
        applyImmersive(false);
        String app = HomeScreenShortcuts.appId(this,getIntent());
        if (app != null && !linkName.isEmpty()) setTaskDescription(new ActivityManager.TaskDescription(linkName,null,0xff110d1b));
        if (app != null) {
            // ShortcutManager performs binder/disk work; keep it off the first-paint UI thread.
            new Thread(() -> updateTaskLabel(app), "home-screen-task-label").start();
        }
    }
    /** Where this icon tap goes (the main Wizard at its app); null: this window shows the app itself. */
    private Intent toWizard;
    /** The main Wizard takes this icon tap over, and this window goes before it has drawn anything. False: it stays. */
    boolean handToWizard() {
        final Intent launch = toWizard;
        toWizard = null;
        if (launch == null) return false;
        try { startActivity(launch); } catch (RuntimeException failed) { return false; }
        reachEvent("in-wizard");
        finishAndRemoveTask();
        return true;
    }
    private void updateTaskLabel(String app) {
        try {
            ShortcutManager manager = getSystemService(ShortcutManager.class);
            if (manager == null) return;
            for (ShortcutInfo shortcut : manager.getPinnedShortcuts()) {
                if (!HomeScreenPolicy.identity(HomeScreenShortcuts.origin(this),app).equals(shortcut.getId())) continue;
                android.graphics.Bitmap bitmap = null;
                try {
                    String png = getSharedPreferences("home-screen-pins",MODE_PRIVATE).getString(shortcut.getId() + ":icon", "");
                    if (png.startsWith("data:image/png;base64,")) {
                        byte[] bytes = android.util.Base64.decode(png.substring(22),android.util.Base64.DEFAULT);
                        bitmap = android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);
                    }
                } catch (Exception ignored) { /* label remains useful */ }
                ActivityManager.TaskDescription label = new ActivityManager.TaskDescription(shortcut.getShortLabel().toString(),bitmap,0xff110d1b);
                runOnUiThread(() -> { if (!isFinishing() && !isDestroyed()) setTaskDescription(label); });
                return;
            }
        } catch (RuntimeException unavailable) { /* launcher/service unavailable; keep the isolated task */ }
    }
    @Override String startUrl(Intent intent) {
        String app = HomeScreenShortcuts.appId(this,intent);
        String at = linkPath; linkPath = "";
        return ai.wizards.os.device.AppState.homeUrl(this) + "?app-session=" + android.net.Uri.encode(app == null ? "" : app)
            + (app != null && !at.isEmpty() ? "&app-path=" + android.net.Uri.encode(at) : "");
    }
    /* ---- App windows (wizard-os issue 650) ---- */
    private String linkPath = "", linkName = "";
    private boolean fromLink = false;
    /** Takes what a link launch carries; an icon tap (no extras) clears "opened by a link". */
    private void linked(Intent intent) {
        fromLink = intent.getBooleanExtra(AppWindows.EXTRA_FROM_LINK, false);
        String at = AppWindows.path(intent.getStringExtra(AppWindows.EXTRA_PATH));
        linkPath = at == null ? "" : at;
        linkName = AppWindows.name(intent.getStringExtra(AppWindows.EXTRA_NAME));
    }
    /** Back at the app's start in a window a link opened: return to where the link was (once), never exit. */
    boolean backToLink() {
        if (!fromLink) return false;
        fromLink = false;
        return moveTaskToBack(true);
    }
    @Override protected void onNewIntent(Intent intent) {
        // intoExisting has already selected this exact canonical component/data task.
        // Re-tapping an icon resumes the WebView instead of resetting its route/history.
        if (HomeScreenShortcuts.appId(this,intent) == null || getIntent().getData() == null
                || !getIntent().getData().equals(intent.getData())) return;
        super.onNewIntent(intent);
        linked(intent);
        // The icon tapped again while this window has nothing on screen yet: the main Wizard opens the app instead of
        // showing the same wait again (wizard-ux issue 3161). A window that shows the app keeps it, with its place.
        if (!pagePainted()) {
            toWizard = AppWindows.iconLaunch(this, HomeScreenShortcuts.appId(this,intent), linkPath);
            if (handToWizard()) return;
        }
        // A link to a page inside this app: the open window goes there (its page checks the page is in the app).
        String at = linkPath; linkPath = "";
        if (!at.isEmpty()) evalJs("(window.__wosSessionGo && window.__wosSessionGo(" + org.json.JSONObject.quote(at) + "))");
        setIntent(new Intent(this,AppSessionActivity.class).setAction(Intent.ACTION_VIEW).setData(intent.getData()));
    }
    boolean acceptsUrl(String raw) {
        try {
            android.net.Uri u = android.net.Uri.parse(raw);
            String id = HomeScreenShortcuts.appId(this,getIntent());
            return HomeScreenShortcuts.origin(this).equals(u.getScheme() + "://" + u.getEncodedAuthority())
                && ("/wizard-os-home/".equals(u.getPath()) || "/wizard-os-home/index.html".equals(u.getPath()))
                && (id == null ? "" : id).equals(u.getQueryParameter("app-session"));
        } catch (Exception invalid) { return false; }
    }
    /** A pinned app is a normal Android app window: status bar and navigation buttons stay visible (James, 18 Oct). */
    @Override void applyImmersive(boolean ignored) { super.applyImmersive(false); }
}
