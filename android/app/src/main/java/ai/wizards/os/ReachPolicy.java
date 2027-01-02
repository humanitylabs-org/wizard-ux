package ai.wizards.os;

/**
 * The "can't reach your Wizard" screen (James, 12 Oct: Tailscale off on GrapheneOS left a pure black screen).
 * Pure rules, unit-tested: when the screen shows, what it says, and when the app tries again on its own.
 *
 * For tailnet-configured boxes, a connection without Tailscale can hang, so
 * with Tailscale off the old name's connection hangs with nothing on screen. Instead: a normal open paints before
 * CONNECTING_MS and never sees this screen; past that mark an open that cannot work (no network, no VPN) says why
 * at once; anything else says "Connecting…" and, at GIVE_UP_MS, that the Wizard isn't answering. The load keeps
 * going underneath and the screen leaves by itself the moment a page paints.
 */
final class ReachPolicy {
    private ReachPolicy() {}

    enum Why { NO_NETWORK, TAILSCALE_OFF, NOT_ANSWERING }

    /** A normal open paints before this, so it never flashes the screen. */
    static final long CONNECTING_MS = 1_200L;
    /** Still nothing painted: say so (the load keeps going underneath). */
    static final long GIVE_UP_MS = 10_000L;
    /** While the screen is up and the app is in front, try again on its own this often. */
    static final long RETRY_MS = 15_000L;
    /** Network changes arrive in bursts: wait this long before trying. */
    static final long NET_SETTLE_MS = 700L;

    static final String TAILSCALE_PKG = "com.tailscale.ipn";

    static Why why(boolean network, boolean vpn) { return why(network, vpn, true); }

    static Why why(boolean network, boolean vpn, boolean needsTailscale) {
        if (!network) return Why.NO_NETWORK;
        if (needsTailscale && !vpn) return Why.TAILSCALE_OFF;
        return Why.NOT_ANSWERING;
    }

    /** At the connecting mark: an open that cannot succeed (no network, Tailscale off) says why right away. */
    static boolean failNow(boolean network, boolean vpn) { return failNow(network, vpn, true); }
    static boolean failNow(boolean network, boolean vpn, boolean needsTailscale) {
        return why(network, vpn, needsTailscale) != Why.NOT_ANSWERING;
    }

    /** Wizard-ux issue 2008: waits before each quiet try after a fast failure (then the last one, until GIVE_UP_MS). */
    static final long[] QUIET_RETRY_MS = { 400L, 800L, 1_500L, 2_500L };

    /** Wizard-ux issue 2008: a load that failed fast (an error or a 5xx) while the phone has a network and Tailscale is
     *  on (or not needed) is not yet a Wizard that can't be reached: right after a network change or a resume, the
     *  Tailscale tunnel and its names are still waking and the first try fails in milliseconds. It tries again quietly
     *  (Connecting at most) until GIVE_UP_MS after the load began. No network and Tailscale off still say so at once, and
     *  once the offline screen is up its own retries keep it as it is. */
    static boolean retryQuietly(Why why, long sinceLoadMs, boolean offlineShowing) {
        return why == Why.NOT_ANSWERING && !offlineShowing && sinceLoadMs >= 0 && sinceLoadMs < GIVE_UP_MS;
    }

    /** Wizard-ux issue 2054: a page already painted, nothing on the connection screen, and Tailscale goes off (or is
     *  off when the owner comes back). No page load is under way, so none of the marks above ever run: the app checks
     *  for itself on a network change, a return to the app and a paint. Only with a network, a Tailscale address and
     *  no VPN; Tailscale on never asks (wizard-ux issue 2008). */
    static boolean checkUnderPage(boolean painted, boolean showing, boolean network, boolean vpn, boolean needsTailscale) {
        return painted && !showing && why(network, vpn, needsTailscale) == Why.TAILSCALE_OFF;
    }

    /** Wizard-ux issue 2054: the box's own health check didn't answer and Tailscale is still off: the guide shows at
     *  once. A box that answers anyway (Tailscale Funnel, another route) keeps the page as it is. */
    static boolean tailscaleOffUnderPage(int health, Why now) {
        return now == Why.TAILSCALE_OFF && !(health >= 200 && health < 500);
    }

    /** Wizard-ux issue 2054: a page painted while the Tailscale guide is up and Tailscale is still off (the shell from
     *  its cache on a retry): the guide stays, so it doesn't leave and come back on every retry. */
    static boolean keepOnPaint(boolean offline, Why shown, Why now) {
        return offline && shown == Why.TAILSCALE_OFF && now == Why.TAILSCALE_OFF;
    }

    /* ---- Wizard-ux issue 2312: a box that answers is never a reach problem ----
     * James's phone showed "Tailscale is on, but your Wizard isn't answering" while the box answered every request: the
     * page process was stuck in a script loop, so the next page never painted and the give-up mark blamed the network.
     * Now nothing painted asks the box's own health check first; only no answer shows the can't-reach screen (or guide).
     * A box that answers with nothing painted is recovered on the phone: the hung page process is ended and the shell
     * loads fresh past the cache, then, if that still doesn't paint, in safe mode (no Try new features switches). */

    /** What the app does when nothing has painted. */
    enum NoPaint {
        /** The box didn't answer its health check: the can't-reach screen (or the Tailscale guide), as before. */
        CANT_REACH,
        /** The box answers and the page is only slow (or its load failed, e.g. a 502 while an app restarts): keep
         *  Connecting up, try again, and look again at the next mark. Never the guide. */
        WAIT,
        /** The box answers and the page doesn't: end the page process, make a fresh page, load the shell past the cache. */
        RECOVER,
        /** A fresh load didn't paint either: the shell in safe mode (no Try new features switches, nothing restored). */
        SAFE_MODE,
        /** Wizard-ux issue 3161: a pinned app window that the box answers and that runs script but hasn't painted: the
         *  same page loads again past the cache, keeping its marks; the next mark rebuilds it (RECOVER). */
        RELOAD
    }

    /** While nothing has painted, the page is asked to run one line of script this long after its load began... */
    static final long HANG_PROBE_MS = 3_000L;
    /** ...and a page process that hasn't answered within this is stuck (a busy loop, a frozen script). */
    static final long HANG_ANSWER_MS = 2_500L;
    /** A page that painted and then stops answering input for this long is ended and rebuilt (it would never come back). */
    static final long HUNG_AFTER_PAINT_MS = 10_000L;
    /** Said once when the safe-mode shell has painted. */
    static final String SAFE_MODE_NOTE = "Opened in safe mode. Reopen Wizard to start normally."; // a toast shows two lines
    /** Recoveries in a row with nothing painted before the app stops ending page processes and only waits. */
    static final int MAX_RECOVERIES = 4;

    /** The box's health check answered (any HTTP answer below 500: it is up, whatever it thinks of this phone). */
    static boolean boxAnswers(int health) { return health >= 200 && health < 500; }

    /**
     * Nothing has painted and the app must decide. `health`: the box's /shell-health status, -1 for no answer.
     * `hung`: the page process didn't run one line of script in time. `failed`: this load ended in an error or a 5xx.
     * `slowMarks`: give-up marks already passed for this load with the box answering. `recoveries`: page processes
     * already ended in a row without a paint. `shell`: the main shell (a pinned app window never goes to safe mode).
     */
    static NoPaint noPaint(int health, boolean hung, boolean failed, int slowMarks, int recoveries, boolean shell) {
        return noPaint(health, hung, failed, slowMarks, recoveries, shell, false);
    }

    /** Marks a pinned window waits, with the box answering, for a page whose response hasn't come yet (issue 1830: a
     *  cold load right after a deploy is only slow) before it loads it again. A page that came and didn't paint: none. */
    static final int PIN_SLOW_MARKS = 2;

    /** As above; `answered`: the page being watched committed (the box sent it) since its load began, reloads kept. */
    static NoPaint noPaint(int health, boolean hung, boolean failed, int slowMarks, int recoveries, boolean shell, boolean answered) {
        if (!boxAnswers(health)) return NoPaint.CANT_REACH;
        if (recoveries >= MAX_RECOVERIES) return NoPaint.WAIT;
        if (failed && !hung) return NoPaint.WAIT;
        // A page process that runs script but hasn't painted is slow, not stuck: the shell gets one more mark first.
        if (!hung && shell && slowMarks < 1) return NoPaint.WAIT;
        // Wizard-ux issue 3161: a pinned app window used to keep waiting here at every mark, so a page served but never
        // painted sat on Connecting until Restart. Now a page that came and didn't paint is loaded again past the cache
        // at the first mark and rebuilt at the next; one still waiting for the box's answer gets PIN_SLOW_MARKS first.
        if (!hung && !shell) {
            int wait = answered ? 0 : PIN_SLOW_MARKS;
            if (slowMarks < wait) return NoPaint.WAIT;
            if (slowMarks == wait) return NoPaint.RELOAD;
        }
        if (recoveries == 0 || !shell) return NoPaint.RECOVER;
        return NoPaint.SAFE_MODE;
    }

    /* ---- Wizard-ux issue 3161: a pinned window tries again the moment the box is back ----
     * James's pinned Messenger sat on Connecting while the phone's Tailscale tunnel re-established: the load that began on
     * the stale tunnel hung with no error, and nothing started a new one when the box answered again (a Tailscale re-path
     * fires no Android network callback, and the reason on screen never changed). While a pinned window hasn't painted,
     * the box's health check answering after no answer, or a real network change, starts a fresh load at once. */

    /** While a pinned window's box doesn't answer its health check, it is asked this often (HEALTH_POLL_MS otherwise). */
    static final long HEALTH_POLL_QUIET_MS = 1_500L;

    /** The next health check: sooner while a pinned window waits on a box that doesn't answer. */
    static long healthPollMs(boolean pinned, boolean painted, int health) {
        return pinned && !painted && !boxAnswers(health) ? HEALTH_POLL_QUIET_MS : HEALTH_POLL_MS;
    }

    /** The box's health check went from no answer (-1) to an answer while the pinned page hasn't painted, and the load
     *  being watched began before that no answer (it left on the dead route): load it fresh now. Not on the first answer
     *  (0: not asked yet), which is only a slow page and has the marks above, nor for a load begun after the outage. */
    static boolean freshOnAnswer(boolean pinned, boolean painted, int was, int now, boolean loadBeforeQuiet) {
        return pinned && !painted && was == -1 && boxAnswers(now) && loadBeforeQuiet;
    }

    /** A network change that settled while a pinned page hasn't painted: a fresh load when the network really changed
     *  (default network, VPN, validation or the real networks under it, not a signal-strength update), it could reach the box
     *  (a network, Tailscale on or not needed: the offline screen keeps its own rules otherwise), and the load being watched
     *  began before the change (not one that just started on the new network). */
    static boolean freshOnNetChange(boolean pinned, boolean painted, boolean changed, Why now, long sinceLoadMs) {
        return pinned && !painted && changed && now == Why.NOT_ANSWERING && sinceLoadMs >= CONNECTING_MS;
    }

    /** The window a diagnostics event came from: "main", or "app-session:<app id>" (an id only, never a URL). */
    static String windowKind(boolean pinned, String app) {
        if (!pinned) return "main";
        return "app-session:" + (app != null && app.matches("[A-Za-z0-9._-]{1,40}") ? app : "other");
    }

    /** A page process the WebView says stopped answering is ended: before any paint at once, after a paint once it has
     *  been stuck for HUNG_AFTER_PAINT_MS. */
    static boolean endUnresponsive(boolean painted, long stuckMs) {
        return !painted || stuckMs >= HUNG_AFTER_PAINT_MS;
    }

    /** A page that paints and then hangs again this soon after the last hang rebuild is the shell itself (a switch
     *  that freezes it right after it paints): that rebuild opens safe mode instead of looping through normal ones. */
    static final long HANG_AGAIN_MS = 120_000L;

    /** After a paint: does this hang's rebuild open safe mode? `sinceLastMs`: since the last hang rebuild, -1 for none. */
    static boolean safeAfterHang(long sinceLastMs) {
        return sinceLastMs >= 0 && sinceLastMs < HANG_AGAIN_MS;
    }

    /* ---- Wizard-ux issue 2347: a page that freezes after a tap, while the box answers ----
     * After a paint the app used to rely only on Android's "render process unresponsive" report, and it ended the page
     * only on a second report at least HUNG_AFTER_PAINT_MS after the first. Android reports only an unanswered input
     * event, and with the page stuck the touches behind it may stay queued, so a page that froze in a tap's own script
     * could stay frozen for minutes (James, 2 Dec 2026: 4.5 minutes, until he swiped the app away). Now the app checks
     * for itself after each tap: TOUCH_PROBE_AFTER_MS after the finger lifts the page is asked to run one line of
     * script, and asked again every TOUCH_PROBE_EVERY_MS while it doesn't answer. Silent for HUNG_AFTER_PAINT_MS = the
     * same rebuild as above (safe mode when it hangs again within HANG_AGAIN_MS). Nothing runs while nobody touches. */

    /** The first check after a tap: the tap's own script has started by then. */
    static final long TOUCH_PROBE_AFTER_MS = 1_000L;
    /** While the page doesn't answer, it is asked again this often. */
    static final long TOUCH_PROBE_EVERY_MS = 2_500L;

    /** What a check after a tap does next. */
    enum TouchProbe {
        /** The page answered, the app left the front or the page was replaced: stop checking. */
        STOP,
        /** Not answered yet, not for long enough (or a script dialog the owner is reading holds it): ask again. */
        AGAIN,
        /** Silent for HUNG_AFTER_PAINT_MS after a paint, the app in front, no dialog up: end it and rebuild. */
        REBUILD
    }

    /** `silentMs`: since the first unanswered check of this series. `dialog`: a page alert/confirm/prompt showed since. */
    static TouchProbe touchProbe(boolean answered, boolean painted, boolean front, long silentMs, boolean dialog) {
        if (answered || !painted || !front) return TouchProbe.STOP;
        if (dialog || silentMs < HUNG_AFTER_PAINT_MS) return TouchProbe.AGAIN;
        return TouchProbe.REBUILD;
    }

    /* ---- Wizard-ux issue 2347, reopened 3 Dec 2026: a page that keeps running while it ignores touches ----
     * On 0.10.99 James's shell kept polling the box after a Home card tap, so it answered every check above, yet no tap
     * did anything until he swiped the app away. The app now also asks the page, after each tap, what became of the
     * recent taps (TapWatch): a tap the app handed to the page that the page never received (and that didn't land on an
     * app's own frame, which has its own document), or a tap the page received that went nowhere (no click reached a
     * visible target and nothing on the page changed). Several in a row is a deaf page. Wizard-messenger issue 620: it is
     * reported to the box (kind "touch"), never rebuilt; the page still runs script, so it is alive. */

    /** Taps the page never received, within DEAF_WINDOW_MS... */
    static final int DEAF_TAPS = 3;
    /** ...spread over at least this long (one burst of a single gesture is not three tries)... */
    static final long DEAF_SPAN_MS = 1_500L;
    /** ...and taps older than this no longer count. */
    static final long DEAF_WINDOW_MS = 15_000L;
    /** A tap this fresh may not have reached the page's script yet: not asked about. */
    static final long DEAF_SETTLE_MS = 300L;
    /** Taps in a row that reached the page and went nowhere (TapWatch's own count, within its 20 s window). */
    static final int DEAD_TAPS = 4;
    /** A deaf page is reported at most this often (its taps are counted afresh after each report). */
    static final long DEAF_REPORT_EVERY_MS = 60_000L;
    /** The first reason line of a deaf-page report: it was reported only, the page was not rebuilt. */
    static final String DEAF_REPORTED = "ignored taps reported, page not rebuilt";

    /** What the page's answer about recent taps means. `missed`: taps it never received, the first `missedSpanMs`
     *  apart from the last; `deadStreak`: taps in a row that went nowhere. */
    static boolean deafPage(int missed, long missedSpanMs, int deadStreak) {
        return (missed >= DEAF_TAPS && missedSpanMs >= DEAF_SPAN_MS) || deadStreak >= DEAD_TAPS;
    }

    /** The shell address for a recovery load: safe mode adds safe=1 (and keeps any other query). */
    static String recoveryUrl(String home, boolean safeMode) {
        if (!safeMode || home == null) return home;
        int hash = home.indexOf('#');
        String base = hash < 0 ? home : home.substring(0, hash);
        if (isSafeUrl(base)) return base;
        return base + (base.contains("?") ? "&" : "?") + "safe=1";
    }

    /** Is this address a safe-mode load? */
    static boolean isSafeUrl(String url) { return url != null && !url.equals(withoutSafe(url)); }

    /** The same address opening the normal shell: safe mode lasts for one load (wizard-ux issue 3463). */
    static String withoutSafe(String url) {
        if (url == null) return null;
        int hash = url.indexOf('#'), end = hash < 0 ? url.length() : hash, q = url.indexOf('?');
        if (q < 0 || q > end) return url;
        StringBuilder kept = new StringBuilder();
        for (String p : url.substring(q + 1, end).split("&", -1)) if (!p.equals("safe=1")) kept.append(kept.length() == 0 ? "?" : "&").append(p);
        return url.substring(0, q) + kept + url.substring(end);
    }

    /* ---- Wizard-ux issue 2313: the owner never has to leave Wizard to fix Wizard ----
     * Every look of the can't-reach screen (Connecting, can't reach, the Tailscale guide) carries the same in-app
     * recovery, in this order: Restart Wizard (always), Open Troubleshooter (while the box's health check answers), Send
     * a report (always). Words here; ReachActions draws them, MainActivity does the work. */

    static final String RESTART = "Restart Wizard", RESTART_SAFE = "Restart in safe mode";
    static final String TROUBLESHOOT = "Open Troubleshooter", REPORT = "Send a report";
    static final String REPORT_SENT = "Report sent to your Wizard.";
    static final String REPORT_KEPT = "Report saved on this phone. It goes to your Wizard as soon as it answers.";
    static final String RESTARTING = "Restarting Wizard…", RESTARTING_SAFE = "Restarting Wizard in safe mode…";
    /** Over the recovery row: what the box's own health check said, so the owner knows which button helps. */
    static final String BOX_UP = "Your Wizard answers, but its screen didn’t open. Restart Wizard, or let the Troubleshooter fix it.";
    static final String BOX_QUIET = "Stuck? Restart Wizard, or send a report so it can be fixed.";
    /** The Troubleshooter's own address on the box (wizard-troubleshooter: self-contained, works with the shell down). */
    static final String TROUBLESHOOTER_PATH = "/troubleshoot/";
    /** Connecting shows the recovery row only after this long: a normal slow start never flashes buttons. */
    static final long RECOVERY_AFTER_MS = 4_000L;
    /** While the screen is up and the app is in front, the box's health check is asked this often. */
    static final long HEALTH_POLL_MS = 5_000L;

    /** Open Troubleshooter shows while the box's health check answers 2xx-4xx (the box is up, whatever the shell does). */
    static boolean offerTroubleshooter(int health) { return boxAnswers(health); }

    /** The first Restart Wizard in an outage restarts normally; the next one (it didn't help) restarts in safe mode. */
    static boolean restartSafe(int restartsSincePaint) { return restartsSincePaint >= 1; }

    /** The Restart button's label: the next tap is a safe-mode restart once a normal one didn't bring the shell back. */
    static String restartLabel(int restartsSincePaint) { return restartSafe(restartsSincePaint) ? RESTART_SAFE : RESTART; }

    /** The line over the recovery row for the box's last health answer (-1: none, 0: not asked yet). */
    static String recoveryLine(int health) { return boxAnswers(health) ? BOX_UP : BOX_QUIET; }

    /** The page's error for a report: the short reason only (net::ERR_..., "Wizard answered 502"), never a URL. */
    static String reportError(String raw) {
        String d = detail(raw);
        return d.matches("[A-Za-z0-9_ .:-]{0,60}") ? d : "other";
    }

    /** The wait before quiet try number `tries` (0 first). */
    static long quietRetryDelay(int tries) {
        return QUIET_RETRY_MS[Math.max(0, Math.min(tries, QUIET_RETRY_MS.length - 1))];
    }

    /** A gateway or server failure on the page itself (Caddy 502 while the Wizard restarts, 503, 504). */
    static boolean httpFailure(int status) {
        return status >= 500 && status <= 599;
    }

    /** Wizard-ux issue 1607: the Wizard answered the load being watched (its main frame committed, same host, not
     *  already failed), so the connecting mark stops. The give-up mark is not part of this: it stays armed until a
     *  page paints. */
    static boolean answerDisarms(boolean web, boolean failed, boolean sameHost) {
        return web && !failed && sameHost;
    }

    /** After an answer, a Connecting screen already up leaves; the offline screen (and its Retry) stays until a paint. */
    static boolean answerHides(boolean showing, boolean offline) {
        return showing && !offline;
    }

    /** A network change worth a fresh try: the reason changed, and there is now a network to try on. */
    static boolean retryOnChange(Why shown, Why now) {
        return shown != now && now != Why.NO_NETWORK;
    }

    static String title(Why w) {
        switch (w) {
            case NO_NETWORK: return "You're offline";
            case TAILSCALE_OFF: return "Tailscale is off";
            default: return "Can't reach your Wizard";
        }
    }

    static String body(Why w) {
        switch (w) {
            case NO_NETWORK: return "This phone has no connection. Wizard opens by itself when it's back.";
            case TAILSCALE_OFF: return "Wizard lives on your private network. Turn Tailscale on and Wizard opens by itself.";
            default: return "Your Wizard isn't answering yet. Check its address and connection. Wizard keeps trying by itself.";
        }
    }

    /** Offer Open Tailscale whenever there is a network and Tailscale is on this phone. */
    static boolean offerTailscale(Why w, boolean installed) {
        return installed && w != Why.NO_NETWORK;
    }

    /** The small grey line: the WebView's reason, kept short and readable. */
    static String detail(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.startsWith("net::")) s = s.substring(5);
        return s.length() > 60 ? s.substring(0, 60) : s;
    }
}
