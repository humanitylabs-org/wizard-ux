/* WizardOS · Settings → About & updates: one update card, Automatic / Ask me, release channel; the Home pop-up.
 *
 * Two kinds of update, two names (Miguel, 27 Oct 2026). "WizardOS" is only the box (App Manager, Agent Service,
 * apps): a 10–20 minute install that waits for a quiet moment, like a macOS update. A new version of the screens you
 * use is already on the box and only needs a reload, so its notice says "Wizard update ready" · Update (wizard-ux#2283).
 *
 * The box updates the one documented way: the App Manager reruns the installer (`os.sh | bash -s start`) onto the
 * release the box's channel names. Automatic does that overnight, skipping while a chat run is active (Install now
 * is the "now" escape); on For testers an App Manager that says `auto_installs: "soon"` does it within the hour
 * (wizard-app-manager#1247: its hourly tester timer), so the words say "soon" there instead of "tonight"; Ask me never installs by itself and waits for a tap on Install. The always-automatic
 * experiment (wizard-app-manager#465) was reverted (wizard-app-manager#483, James: "Automatic, Ask Me"): only an
 * App Manager that still reports `always_auto: true` gets no choice, because it would not keep Ask me.
 * Channels keep their ids (stable / latest) but are shown as "For everyone" and "For testers": every merge to main
 * reaches For testers; a For testers release moves to For everyone after about 3 days with no release blocker.
 * New work ships behind off-by-default feature switches, which testers turn on in Settings › Appearance ("Try new
 * features") or in the WizardOS Tracker app: one shared state (look.json `tweaks`).
 *
 * Same path as the Store's Get: `../store-install/_updates` is the App Manager's owner-only listener behind
 * Tailscale Serve (owner login, the shell's own Origin, JSON + X-Wizard-Store). No token reaches the browser.
 *   GET                       {mode, chosen, always_auto (only the 0.3.107 App Manager: updates always automatic),
 *                              installed, latest, update_available, unpinned, checked, installing,
 *                              interrupted (the last update was cut short, e.g. by a reboot; it is retried),
 *                              quick (the release only swaps the interface image in place: about 2 minutes, not
 *                              the 10–20 minute installer; App Managers without it never send it),
 *                              draining (the update's Hermes restart waits for the agent to finish its running work),
 *                              drain_started_at / drain_deadline_at (epoch seconds; the deadline is when the restart
 *                              goes ahead anyway, from the wait Hermes announced; null when the App Manager can't tell;
 *                              App Managers from before this never send them),
 *                              follows_main ({ref, at} or null: on an unpinned box, whatever keeps it on main reported
 *                              in recently; older App Managers never send it, wizard-ux#2296),
 *                              started_at (epoch seconds the running install began, null otherwise; the shell's
 *                              update clock in core/status.js counts from it; older App Managers never send it)}
 *   An unpinned box shows no Automatic / Ask me, channel or Check for updates: the App Manager never moves it.
 *   POST {"mode":"auto"|"ask"|"off"} the owner's choice (kept across installer reruns; "off" only on an App Manager
 *                              whose `night` has quiet_minutes, wizard-os#1672: never checks or asks)
 *   POST {"action":"tonight"|"skip", "version"?} Ask me's answers (older App Managers: "later" instead of "skip")
 *   POST {"channel":"stable"|"latest"} release channel (DECISIONS #75): stable = "For everyone" (default),
 *                              latest = "For testers". GET then also returns {channel, stable};
 *                              `latest` is this box's channel release, and what Automatic installs (#458).
 *                              An App Manager without channels returns no `channel`, so the picker stays hidden.
 *   POST {"action":"apply"}    start the update now
 * An unavailable route is reported in About; no install/policy controls are enabled without a valid response.
 *
 * One card, same look in every state; only the words change. Nothing to do = no card:
 *   behind    "WizardOS update" · Automatic: "Installs tonight when it’s quiet" (For testers, auto_installs "soon":
 *                                "Installs soon when it’s quiet") · Install now
 *                                Ask me:    "Takes 10–20 minutes" · Install
 *   building  "Updating WizardOS…" · "Takes 10–20 minutes · Wizard reconnects by itself" · Install (disabled)
 *             (quick: "Takes about 2 minutes" in both; the new interface then offers its own Update)
 *             (draining: "Waiting for your agent to finish what it is doing · installs by 14:32 at the latest", the
 *             time in the owner's clock and left out when unknown; back to the line above once the wait ends)
 *   failed    "WizardOS update didn’t finish" · "Tries again tonight" (For testers: "Tries again soon"; Ask me: "Takes
 *             10–20 minutes") · Try again
 *   reload    the interface changed under this page (core/web-update.js) → "Wizard update ready" · "Takes a few
 *             seconds" · Update (armed: Cancel; going: Updating…)
 *
 *   WosUpdates.card()       → {state, title, line, action, label, disabled} or null
 *   WosUpdates.cardHtml()   → the card's markup ('' when there is nothing to do); Settings puts it on top
 *   WosUpdates.html()       → the About & updates group, including loading/unavailable status
 *   WosUpdates.act(el, ctx) → handles a [data-osu] tap; true if handled
 *   WosUpdates.load(force)  → refresh the status (cached 60 s here; the App Manager caches stable ~10 min)
 *   WosUpdates.popup()      → show / hide the Home pop-up now
 *
 * Wizard for Mac (App Manager `by_host`: the Mac saves a copy of WizardOS before every update and starts it):
 * core/os-update-flow.js owns the notices (the top-bar update banner, the confirm and heads-up sheets, one
 * "Updating WizardOS" panel, the result). Here the card says "WizardOS x is ready" / "Updating WizardOS…", Update now
 * opens that flow's confirm sheet, and the Home pop-up stays away. Other boxes are unchanged.
 *
 * Updates wait for running work on every box (wizard-app-manager#696): Install can answer `waiting` with what Wizard
 * is working on; the flow's sheet names it and offers Update when it finishes / Update anyway, and while that request
 * waits the card says so, with Options.
 *
 * Home pop-up: when the card says Update, Try again or Install, Home shows the same words and the same button in a
 * small card clear of the dock, with a ×. × hides it for that exact state (keyed by the release or the web build)
 * until something new arrives. It replaces the "Wizard update ready" banner (core/web-update.js asks
 * ownsReload() and stays away while the pop-up has the reload, or after its ×), so only one notice shows.
 */
(() => {
  'use strict';
  if (window.WosUpdates) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const API = new URL('../store-install/_updates', document.currentScript?.src || location.href).href;
  const FRESH = 60e3;
  let st = null, at = 0, inflight = null, busy = '', off = false, issue = '';
  let freshAt = 0;   // when Check for updates last brought a fresh answer: a read asked before it is older, never shown

  // Product name: WizardOS, always one word (James, 8 Nov 2026; wizard-os#436).
  const OS = () => 'WizardOS';
  const valid = d => d && typeof d === 'object' && ['auto', 'ask', 'off'].includes(d.mode) && 'update_available' in d;
  // Updates install by themselves on Automatic, and always on the one App Manager (0.3.107) that says always_auto.
  const isAuto = () => st?.always_auto === true || st?.mode === 'auto';
  const mac = () => st?.by_host === true;
  const CHANNEL_NAME = { stable: 'For everyone', latest: 'For testers' };
  // A box that isn't on a release (no release.json: a developer box, WAM_REF, one that follows main) is never moved by
  // the App Manager: its Automatic run and Install refuse it (wizard-app-manager updates.apply_if_auto). So it gets no
  // Automatic / Ask me, channel or Check for updates, only what really updates it (wizard-ux#2296). `follows_main`
  // ({ref, at}, optional): whatever keeps the box on main reported in recently; App Managers without it never send it.
  const unpinned = () => st?.unpinned === true;
  const followsMain = () => unpinned() && !!st?.follows_main;
  let saidUpdating = false;
  function changed() {
    try { window.WosSettings?.refresh(); } catch (_) {} try { popup(); } catch (_) {}
    // Only when it starts or stops updating: the shell banner (core/status.js) repaints then.
    const u = updating(); if (u !== saidUpdating) { saidUpdating = u; try { window.dispatchEvent(new Event('wos:os-update')); } catch (_) {} }
  }
  // WizardOS is installing right now (not the Mac, whose core/os-update-flow.js has its own panel): the shell banner
  // says so over every screen (core/status.js, wizard-ux#2367). The App Manager restarts during the update too, so the
  // last answer stands while it can't be read, for at most 30 minutes after the last one that said installing.
  let okAt = 0;
  const UPDATING_FOR = 30 * 60e3;
  const updating = () => !mac() && st?.installing === true && Date.now() - okAt < UPDATING_FOR;
  // A status check that brings nothing new must not redraw Settings: a redraw resets its scroll, and a Mac's Wizard
  // checks every few seconds while it updates (core/os-update-flow.js).
  let lastSig = '';
  function changedIfNew() {
    const sig = JSON.stringify([st, issue, off, why, ts, fin > Date.now()]);
    if (sig === lastSig) { try { popup(); } catch (_) {} return; }
    lastSig = sig; changed();
  }

  /* ---- Apps (wizard-ux#1191, on for everyone since James approved it; its switch wizard/app-updates-list is gone) ----
   * Every installed app: installed version, latest Store version and a plain status, read from the same Runtipi
   * list the App Manager's app updater reads (`wam app-updates` candidates): the Store's
   * `../store-data/api/apps/installed` (id, name, status, version, ignoredVersion, latestVersion). Read only; never
   * a copy of its own. Holds, failed versions (with the plain reason), rollbacks, the last run and the app
   * Automatic / Ask mode come from the App Manager's own app-update state, `../store-install/_app-updates`
   * (owner only; an older App Manager answers 404 and the list stays as above). Only once that state has answered, each row also gets its buttons, all POSTs to the same
   * route: Update now (ready, or held with a newer version) and Retry (failed) send {action:"apply", app}, which
   * the App Manager runs in the background and which overrides a hold or a past failure, never a system app;
   * Hold / Unhold send {hold}/{unhold}; the Automatic / Ask me choice sends {mode}. A button reads Starting… /
   * Holding… while it waits, then the row says what happened (or the App Manager's own words when it refused),
   * and the list is read again from GET. */
  const APPS_API = new URL('../store-data/api/apps/installed', document.currentScript?.src || location.href).href;
  const STORE_SLUG = 'wizardapps';   // wizard-app-manager cli.STORE: app updates only move this store's apps
  // wizard-app-manager app_updates.SYSTEM_APPS: these move with the WizardOS release, never one by one.
  const WITH_OS = new Set(['hermes-agent', 'wizard-ux', 'wizard-agent-service', 'wizard-shell']);
  const AU_API = new URL('../store-install/_app-updates', document.currentScript?.src || location.href).href;
  const AU_WAIT = 4000;   // ms the optional App Manager state may take before the list paints without it
  let apps = null, appsAt = 0, appsBusy = null, appsIssue = '', au = null;
  let appAct = '', appMsg = {}, appsPoll = 0;   // the app button waiting for the App Manager; {id: {ok, text, at}} after it answered
  const APP_MSG_FOR = 120e3;      // how long a row keeps saying what its button did
  const num = v => (typeof v === 'number' || (typeof v === 'string' && /^\d{1,9}$/.test(v))) ? Number(v) : null;
  // One row per installed app of the Wizard store. Same comparison as the App Manager's candidates(): latest > have.
  const BUG_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/[1-9][0-9]{0,9}$/;
  // Every in-between Runtipi status (App Manager store_start.TRANSITIONAL, plus restarting) is busy (issue 1481).
  const MIDWAY = /^(installing|updating|backing_up|restoring|starting|stopping|resetting|uninstalling|restarting)$/;
  // The App Manager's running app updates (`running`, older App Managers: none): busy from its first step (issue 1481).
  const STEP = { preparing: 'Updating…', updating: 'Updating…', installing: 'Updating…', checking: 'Checking…', 'rolling back': 'Rolling back…' };
  function appRows(doc, mgr) {
    const out = [], m = mgr && typeof mgr === 'object' ? mgr : {};
    const held = new Set(Array.isArray(m.holds) ? m.holds : []);
    const failed = m.failed && typeof m.failed === 'object' ? m.failed : {};
    const rolled = new Set(Array.isArray(m.last?.rolled_back) ? m.last.rolled_back : []);
    const fresh = new Set(Array.isArray(m.last?.updated) ? m.last.updated : []);
    const notes = m.notes && typeof m.notes === 'object' && !Array.isArray(m.notes) ? m.notes : null;
    const running = new Map((Array.isArray(m.running) ? m.running : []).filter(r => r && typeof r.app === 'string').map(r => [r.app, String(r.step || '')]));
    // Update requests waiting for the app update that is running (wizard-app-manager#764): `app` null = every due app.
    const queue = Array.isArray(m.queued) ? m.queued.filter(q => q && (typeof q.app === 'string' || q.app === null)) : [];
    const queued = new Set(queue.map(q => q.app)), queuedAll = queued.has(null);
    for (const x of Array.isArray(doc?.installed) ? doc.installed : []) {
      const id = x?.info?.id; if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) continue;
      const urn = typeof x.info.urn === 'string' ? x.info.urn : '';
      if (urn && urn.split(':')[1] !== STORE_SLUG) continue;
      const have = num(x.app?.version), latest = num(x.metadata?.latestVersion), run = String(x.app?.status || '');
      let state = 'unknown', label = 'Couldn’t check';
      if (have != null && latest != null) {
        if (latest <= have) { state = 'current'; label = 'Up to date'; }
        else if (WITH_OS.has(id)) { state = 'with-os'; label = `Updates with ${OS()}`; }
        else if (num(x.app?.ignoredVersion) === latest) { state = 'skipped'; label = 'This version skipped'; }
        else if (failed[id] && num(failed[id].to) === latest) { state = 'failed'; label = rolled.has(id) ? 'Rolled back' : 'Update failed'; }
        else { state = 'ready'; label = 'Update ready'; }
      }
      // A hold is standing policy: show it even while the app is up to date (Codex P2), never over a failure.
      if (held.has(id) && ['ready', 'current', 'unknown'].includes(state)) { state = 'held'; label = 'Held'; }
      if (MIDWAY.test(run)) { state = 'busy'; label = run === 'updating' ? 'Updating…' : `${run[0].toUpperCase()}${run.slice(1).replace(/_/g, ' ')}…`; }
      else if (running.has(id)) { state = 'busy'; label = STEP[running.get(id)] || 'Updating…'; }
      else if ((queued.has(id) && ['ready', 'failed', 'held'].includes(state)) || (queuedAll && state === 'ready')) { state = 'busy'; label = 'Queued'; }
      const ver = have == null ? 'Version unavailable' : latest != null && latest > have ? `Version ${have} · latest ${latest}` : `Version ${have}`;
      const why = state === 'failed' ? String(failed[id].reason || '').slice(0, 300) : '';
      // The bug the App Manager filed or found for this failed version (wizard-app-manager#524), only a plain GitHub
      // issue link. An App Manager without `bug`, or with bug reports switched off, gives no link.
      const bug = state === 'failed' && typeof failed[id].bug === 'string' && BUG_URL.test(failed[id].bug) ? failed[id].bug : '';
      // One line of What's new for the version waiting (Update ready, or held with a newer one) or the version the
      // last run just installed: the App Manager's `notes` (wizard.md whats_new in the Store's copy), only when it
      // is about exactly that version. An App Manager without `notes` says nothing rather than "no notes".
      let news = '';
      const nv = notes ? (state === 'ready' || (state === 'held' && latest != null && have != null && latest > have) ? latest
        : fresh.has(id) && (state === 'current' || (state === 'held' && have != null && latest != null && latest <= have)) ? have : null) : null;
      if (nv != null) {
        const n = notes[id], text = n && typeof n === 'object' && num(n.version) === nv && typeof n.text === 'string' ? n.text.trim().slice(0, 140) : '';
        news = text ? `What’s new in ${nv}: ${text}` : 'What’s new: no notes';
      }
      out.push({ id, name: String(x.info.name || id).slice(0, 80), have, latest, state, label, ver, why, bug, news, held: held.has(id) });
    }
    const rank = { failed: 0, ready: 1, busy: 2, held: 3, unknown: 4, skipped: 5, 'with-os': 6, current: 7 };
    return out.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
  }
  function loadApps(force) {
    if (!force && appsAt && Date.now() - appsAt < FRESH) return Promise.resolve(apps);
    if (appsBusy) return appsBusy;
    appsBusy = (async () => {
      try {
        // The App Manager state is optional: bounded, so a slow or hung answer never holds up the list (Codex P2).
        const mgr = fetch(AU_API, { credentials: 'same-origin', cache: 'no-store' })
          .then(m => m.ok ? m.json() : null).catch(() => null);
        const r = await fetch(APPS_API, { credentials: 'same-origin', cache: 'no-store' });
        const d = r.ok ? await r.json().catch(() => null) : null;
        const md = await Promise.race([mgr, new Promise(ok => setTimeout(() => ok(null), AU_WAIT))]);
        au = md && typeof md === 'object' && ['auto', 'ask'].includes(md.app_mode) ? md : null;
        if (d && Array.isArray(d.installed)) { apps = appRows(d, au); appsIssue = ''; }
        else appsIssue = 'Couldn’t read the installed apps.';
      } catch (_) { appsIssue = 'Couldn’t reach the installed apps.'; }
      appsAt = Date.now(); appsBusy = null; changed(); pollApps(); return apps;
    })();
    return appsBusy;
  }
  // While a row is busy, read the list again every 5 s so it clears by itself when the run ends; only while the list
  // is on screen (a hidden page waits without reading), and it stops once nothing is busy (issue 1481).
  function pollApps() {
    if (appsPoll || !apps?.some(a => a.state === 'busy')) return;
    appsPoll = setTimeout(() => {
      appsPoll = 0;
      let shown = false; try { shown = !!document.querySelector('[data-osu-apps]')?.getClientRects().length; } catch (_) {}
      if (!shown) return;
      if (document.hidden) pollApps(); else void loadApps(true);
    }, 5000);
  }
  // Recently updated (wizard-app-manager#1618): successful app updates no longer reach the Notifications inbox, so
  // they are listed here from the App Manager's `history` (newest first, last 30 days). An App Manager without the
  // history: nothing is shown.
  function recentHtml() {
    if (!Array.isArray(au?.history)) return '';
    const rows = au.history.filter(e => e && typeof e.id === 'string' && Number.isInteger(e.at) && e.at > 0).slice(0, 10).map(e => {
      const when = new Date(e.at * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      const what = e.moved ? 'Moved to its new release' : typeof e.version === 'string' && e.version ? `Updated to ${e.version}` : 'Updated';
      return `<div class="st-row static" data-osu-app-recent="${esc(e.id)}"><span class="st-tx"><b>${esc(typeof e.name === 'string' && e.name ? e.name : e.id)}</b><span>${esc(`${what} · ${when}`)}</span></span></div>`;
    }).join('');
    return rows ? `<span class="osu-lbl" data-osu-app-recent-lbl>Recently updated</span>${rows}` : '';
  }
  function appsHtml() {
    // One read per minute at most, failed or not: a failed read must not refetch on every repaint.
    if (!appsAt || Date.now() - appsAt > FRESH) void loadApps(); else pollApps();
    const head = '<span class="osu-lbl">Apps</span>';
    if (!apps) return `<div class="osu-sec" data-osu-apps>${head}<p class="st-note" role="status">${esc(appsIssue || 'Checking apps…')}</p></div>`;
    const rows = apps.map(a => {
      const m = appMsg[a.id] && Date.now() - appMsg[a.id].at < APP_MSG_FOR ? appMsg[a.id] : null;
      const said = m ? `<span data-osu-app-msg="${m.ok ? 'done' : 'failed'}" role="status">${esc(m.text)}</span>` : '';
      const acts = appButtons(a).map(([key, text]) => `<button type="button" data-osu="${key}:${esc(a.id)}"${appAct ? ' disabled' : ''}${appAct === `${key}:${a.id}` ? ' aria-busy="true"' : ''}>${esc(appAct === `${key}:${a.id}` ? PENDING[key] : text)}</button>`).join('');
      return `<div class="st-row static" data-osu-app="${esc(a.id)}" data-osu-app-state="${a.state}"><span class="st-tx"><b>${esc(a.name)}</b><span>${esc(a.ver)}</span>${a.news ? `<span data-osu-app-news>${esc(a.news)}</span>` : ''}${a.why ? `<span data-osu-app-why>${esc(`Version ${a.latest}: ${a.why}`)}</span>` : ''}${a.bug ? `<a data-osu-app-bug href="${esc(a.bug)}" target="_blank" rel="noopener noreferrer">Bug report</a>` : ''}${said}</span><span class="st-val">${esc(a.label)}</span>${acts ? `<span class="osu-app-acts">${acts}</span>` : ''}</div>`;
    }).join('');
    const note = appsIssue ? `<p class="st-note" role="status">${esc(appsIssue)} Showing the last check.</p>` : '';
    const at = typeof au?.last?.at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(au.last.at) ? au.last.at.slice(0, 16).replace('T', ' ') + ' UTC' : '';
    // The app Automatic / Ask me switch (`wam app-updates --auto/--ask`): only with the App Manager's state.
    const mode = au ? `<span class="osu-lbl" data-osu-app-modes-lbl>App updates</span><div class="st-seg" role="radiogroup" aria-label="App updates" data-osu-app-modes>${[['auto', 'Automatic'], ['ask', 'Ask me']].map(([k, t]) => `<button type="button" data-osu="app-mode:${k}" role="radio" aria-checked="${au.app_mode === k}"${appAct ? ' disabled' : ''}>${esc(t)}</button>`).join('')}</div>` : '';
    const mgr = au ? `${mode}<p class="st-hint" data-osu-app-mode>App updates: ${au.app_mode === 'auto' ? 'Automatic, every hour' : 'Ask me'}${at ? ` · last run ${esc(at)}` : ' · not run yet'}</p>` : '';
    return `<div class="osu-sec" data-osu-apps>${head}${note}${rows || '<p class="st-hint">No apps installed from the App Store yet.</p>'}${recentHtml()}${mgr}<p class="st-hint">Installed version and the App Store’s latest, from the App Manager.</p></div>`;
  }
  // The buttons a row gets. None without the App Manager's state (an older App Manager has no route to send them to),
  // none for system apps (they move with the WizardOS release) or while Runtipi is already busy with the app.
  const PENDING = { 'app-apply': 'Starting…', 'app-retry': 'Starting…', 'app-hold': 'Holding…', 'app-unhold': 'Unholding…' };
  function appButtons(a) {
    if (!au || a.state === 'with-os' || a.state === 'busy') return [];
    const out = [];
    if (a.state === 'failed') out.push(['app-retry', 'Retry']);
    else if (a.state === 'ready' || (a.state === 'held' && a.have != null && a.latest != null && a.latest > a.have)) out.push(['app-apply', 'Update now']);
    out.push(a.held ? ['app-unhold', 'Unhold'] : ['app-hold', 'Hold']);
    return out;
  }
  async function postApps(body) {
    const r = await fetch(AU_API, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    // A request made while another app update runs is queued for that run (wizard-app-manager#764): that is a yes too.
    const queuedOk = Array.isArray(d?.queued) && d.queued.length > 0;
    return { ok: r.ok && (body.action !== 'apply' || d?.started === true || queuedOk), status: r.status, d: d && typeof d === 'object' ? d : {} };
  }
  // Read the rows again from GET after a POST: wait out a read already on its way (it may predate the POST).
  const reloadApps = () => (appsBusy || Promise.resolve()).then(() => loadApps(true));
  // A tap on an app button. True when it was one (handled even while the server update controls are unavailable).
  function appTap(what, ctx) {
    const [key, arg] = what.split(':');
    if (!au || appAct) return true;
    let body, done;
    if (key === 'app-mode') {
      if (!['auto', 'ask'].includes(arg) || arg === au.app_mode) return true;
      body = { mode: arg }; done = arg === 'auto' ? 'App updates: Automatic' : 'App updates: Ask me';
    } else {
      const a = (apps || []).find(x => x.id === arg);
      if (!a || !appButtons(a).some(([k]) => k === key)) return true;
      if (key === 'app-apply' || key === 'app-retry') { body = { action: 'apply', app: a.id }; done = `Update started · ${a.name}`; }
      else if (key === 'app-hold') { body = { hold: a.id }; done = 'Held: updates skip this app until you unhold it'; }
      else if (key === 'app-unhold') { body = { unhold: a.id }; done = 'Hold removed'; }
      else return true;
    }
    appAct = what; ctx?.render?.(); ctx?.haptic?.(8);
    const id = key === 'app-mode' ? '' : arg;
    postApps(body).then(({ ok, status, d }) => {
      if (!ok) throw new Error(String(d.note || d.error || `The App Manager said ${status}`).slice(0, 200));
      if (body.action === 'apply' && d.started !== true && Array.isArray(d.queued)) done = `Queued · ${(apps || []).find(x => x.id === id)?.name || id}: updates after the one running`;
      if (key === 'app-mode') au = { ...au, app_mode: arg };
      if (id) appMsg[id] = { ok: true, text: done, at: Date.now() };
      ctx?.toast?.('✓', done, 2200);
    }).catch(e => {
      const text = e?.message || 'Couldn’t reach the App Manager';
      if (id) appMsg[id] = { ok: false, text, at: Date.now() };
      ctx?.toast?.('!', text, 2600);
    }).finally(() => {
      appAct = ''; changed();
      // Read the rows again from GET; an update starts in the background, so look once more a moment later.
      // The run takes a few seconds to name the app in the App Manager's `running`; look until it does (issue 1481).
      void reloadApps().then(() => { if (body.action === 'apply') for (const ms of [1500, 5000, 10000]) setTimeout(() => void loadApps(true), ms); });
    });
    return true;
  }

  /* ---- Wizard for Mac (wizard-ux issue 1624, on for everyone; native half try-wizard#126) ----
   * The Mac app's own updates, under the WizardOS group: which version runs, up to date or not, a new version
   * downloading or ready to restart, or one that needs a new download from the website. Only inside Wizard for Mac
   * (WizCore.bridge.native() === 'mac') and only once the app answers `updates.status`; in a browser, on a phone or
   * in an older Mac app (the call rejects or times out) there is no group and nothing is logged. The app pushes the
   * same status object as the window event `wizard:app-update`, so the card moves live; otherwise it is read again
   * at most once a minute while the page is shown. Buttons: updates.check / updates.install / updates.download. */
  const MAU_PHASES = ['idle', 'checking', 'current', 'downloading', 'verifying', 'ready', 'installing', 'manual', 'failed'];
  const MAU_HOSTS = ['www.aiwizards.com', 'downloads.aiwizards.com'];
  const mauMac = () => { try { const b = window.WizCore?.bridge; return typeof b?.native === 'function' ? b.native() === 'mac' : !!window.webkit?.messageHandlers?.wizardNative; } catch (_) { return false; } };
  let mau = null, mauAt = 0, mauBusy = null, mauAct = '', mauEv = 0;   // mauEv counts the app's events
  const mauText = (v, n) => (typeof v === 'string' || typeof v === 'number') ? String(v).trim().slice(0, n) : '';
  // Only the app's own status shape (schema 1); anything else is no answer.
  function mauValid(d) {
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return null; } }
    if (!d || typeof d !== 'object' || !d.installed || typeof d.installed !== 'object' || !MAU_PHASES.includes(d.phase)) return null;
    const version = mauText(d.installed.version, 40);
    return version ? d : null;
  }
  function mauDownloadOk(url) {
    try { const u = new URL(String(url)); return u.protocol === 'https:' && MAU_HOSTS.includes(u.hostname) && !u.username && !u.password && (!u.port || u.port === '443'); } catch (_) { return false; }
  }
  function mauLoad(force) {
    if (!mauMac()) return Promise.resolve(mau);
    if (mauBusy) return mauBusy;
    if (!force && mauAt && Date.now() - mauAt < FRESH) return Promise.resolve(mau);
    const call = window.WizCore?.bridge?.call;
    if (typeof call !== 'function') return Promise.resolve(mau);
    mauAt = Date.now();
    // An event that lands while the read is on its way is newer than the read's answer: keep the event's.
    const ev = mauEv;
    mauBusy = Promise.resolve().then(() => call('updates.status', {})).then(d => { const v = mauValid(d); if (v && ev === mauEv) mau = v; }, () => {})
      .then(() => { mauBusy = null; mauAt = Date.now(); changed(); return mau; });
    return mauBusy;
  }
  function mauAgo(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) { const h = Math.floor(s / 3600); return `${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
    const d = Math.floor(s / 86400); return `${d} ${d === 1 ? 'day' : 'days'} ago`;
  }
  // The card: {title, line, action, label} or null (up to date, idle, checking: nothing to do).
  // A critical release (`urgent: true`, try-wizard#128; the Mac sends it only with its UpdateDeadlines switch on) says
  // so in the title and asks for it soon; without the field the card is what it always was.
  const MAU_URGENT = ['downloading', 'verifying', 'ready', 'ready-waiting', 'installing'];
  function mauCard(d) {
    const c = mauCardPlain(d);
    if (!c || d.urgent !== true || !MAU_URGENT.includes(c.state)) return c;
    return { ...c, urgent: true, title: `Important update: ${c.title}`, line: `${c.line} It fixes something that matters, so install it soon.` };
  }
  function mauCardPlain(d) {
    const v = mauText(d.latest?.version, 40) || mauText(d.latest?.build, 40);
    const name = `Wizard for Mac${v ? ' ' + v : ''}`;
    if (d.phase === 'downloading' || d.phase === 'verifying') {
      const p = typeof d.progress === 'number' && isFinite(d.progress) ? Math.round(Math.min(1, Math.max(0, d.progress)) * 100) : null;
      return { state: d.phase, title: name, line: `${d.phase === 'verifying' ? 'Checking the download' : 'Downloading'}${p != null ? ` · ${p}%` : ''}. It installs only when you say so.` };
    }
    if (d.phase === 'ready') {
      if (d.waitingFor === 'recording') return { state: 'ready-waiting', title: `${name} is ready`, line: 'It can restart once the recording ends.' };
      if (d.waitingFor === 'work') return { state: 'ready-waiting', title: `${name} is ready`, line: 'It can restart once Wizard finishes what it’s working on.' };
      return { state: 'ready', title: `${name} is ready`, line: 'Restart to finish. Takes about a minute; chats, files and apps stay as they are.', action: 'install', label: 'Update and restart', busyLabel: 'Restarting…' };
    }
    if (d.phase === 'installing') return { state: 'installing', title: 'Updating Wizard for Mac', line: 'Wizard restarts in a moment.' };
    if (d.phase === 'manual') return { state: 'manual', title: `${name} needs a new download`, line: 'This version can’t install itself. Download it and drag it to Applications. Your Wizard, chats and files stay.', action: 'download', label: 'Download', busyLabel: 'Opening…' };
    if (d.phase === 'failed') return { state: 'failed', title: 'Couldn’t update Wizard for Mac', line: mauText(d.error, 200) || 'The version you have keeps working.', action: 'check', label: 'Try again', busyLabel: 'Checking…' };
    return null;
  }
  function mauHtml(ctx) {
    if (!mauAt || Date.now() - mauAt >= FRESH) void mauLoad();
    const d = mau; if (!d) return '';
    const c = mauCard(d);
    const build = mauText(d.installed.build, 40);
    const title = `Wizard for Mac ${mauText(d.installed.version, 40)}${build ? ` (${build})` : ''}`;
    const checking = d.phase === 'checking' || mauAct === 'check';
    const checked = typeof d.checkedAt === 'number' && isFinite(d.checkedAt) && d.checkedAt > 0 ? ` · checked ${mauAgo(d.checkedAt)}` : '';
    const value = c ? 'Installed on this Mac' : checking ? 'Checking…' : `Up to date${checked}`;
    if (ctx?.aboutTabbed) return mauRow(d, c, title, checking, checked);
    const card = c ? `<div class="osu-card" data-osu-card="mac-${c.state}"${c.urgent ? ' data-osu-urgent' : ''} data-osu-stack role="status"><div class="osu-tx"><b data-osu-title>${esc(c.title)}</b><span>${esc(c.line)}</span></div>${c.action ? `<button type="button" class="osu-go" data-mau="${c.action}"${mauAct ? ' disabled' : ''}>${esc(mauAct === c.action ? c.busyLabel : c.label)}</button>` : ''}</div>` : '';
    const head = `<div class="st-row static osu-head" data-settings-version="mac"><span class="st-tx"><b data-osu-title>${esc(title)}</b></span><span class="st-val">${esc(value)}</span></div>`;
    const hint = `<p class="st-hint">${MAU_HINT}</p>`;
    const check = c ? '' : `<button type="button" class="st-wide wz-button secondary" data-mau="check"${checking ? ' disabled aria-busy="true"' : ''}>${checking ? 'Checking…' : 'Check for updates'}</button>`;
    return `<div class="st-group" data-mau-group data-mau-phase="${esc(d.phase)}">${card}${head}${hint}${check}</div>`;
  }
  const MAU_HINT = 'Wizard for Mac looks for a new version every hour and downloads it by itself. It restarts only when you say so, never while you’re recording.';
  // The same, as a compact row (wizard-ux#3252).
  function mauRow(d, c, title, checking, checked) {
    const act = c ? (c.action ? rowBtn(`data-mau="${c.action}"`, mauAct === c.action ? c.busyLabel : c.label, { main: true, disabled: !!mauAct }) : '') : rowBtn('data-mau="check"', checking ? 'Checking…' : 'Check for updates', { disabled: checking, busy: checking });
    const bad = c && (c.state === 'failed' || c.state === 'manual' || c.urgent);
    return `<div class="st-group" data-mau-group data-mau-phase="${esc(d.phase)}">${row({ key: 'mac', icon: !c ? 'ok' : bad ? 'warn' : c.action ? 'ready' : 'busy', tone: bad ? 'warn' : c?.action ? 'todo' : '', title: c ? c.title : title,
      sub: [c ? `${mauText(d.installed.version, 40)} installed` : checking ? 'Checking…' : `Up to date${checked}`], note: c ? c.line : '', acts: act, body: lines(c && title, MAU_HINT), attrs: ` data-settings-version="mac"${c ? ` data-osu-card="mac-${c.state}"` : ''}${c?.urgent ? ' data-osu-urgent' : ''}` })}</div>`;
  }
  function mauTap(ctx, el) {
    const b = el?.closest?.('[data-mau]'); if (!b) return false;
    const what = b.dataset.mau, call = window.WizCore?.bridge?.call;
    if (mauAct || !mau || typeof call !== 'function' || !mauMac()) return true;
    const toast = (...a) => { try { ctx?.toast?.(...a); } catch (_) {} };
    const c = mauCard(mau);
    if (what === 'check' && (c ? c.action === 'check' : mau.phase !== 'checking')) {
      mauAct = 'check'; changed(); ctx?.haptic?.(8);
      const ev = mauEv;
      Promise.resolve().then(() => call('updates.check', {})).then(d => { const v = mauValid(d); if (v && ev === mauEv) mau = v; mauAt = Date.now(); },
        e => toast('!', mauText(e?.message, 160) || 'Couldn’t check for updates', 2600))
        .finally(() => { mauAct = ''; changed(); });
    } else if (what === 'install' && c?.action === 'install') {
      mauAct = 'install'; changed(); ctx?.haptic?.(8);
      Promise.resolve().then(() => call('updates.install', {})).then(d => {
        if (d?.started === false) toast('!', mauText(d.reason, 200) || 'Wizard for Mac can’t restart right now.', 3200);
      }, e => toast('!', mauText(e?.message, 160) || 'Couldn’t start the update', 2600)).finally(() => { mauAct = ''; changed(); void mauLoad(true); });
    } else if (what === 'download' && c?.action === 'download') {
      // Only Wizard's own download pages; the app checks the same again before it opens the browser.
      const url = mau.manual?.url;
      if (!mauDownloadOk(url)) { toast('!', 'Get the new version from aiwizards.com/downloads', 3200); return true; }
      mauAct = 'download'; changed(); ctx?.haptic?.(8);
      Promise.resolve().then(() => call('updates.download', {})).catch(e => toast('!', mauText(e?.message, 160) || 'Couldn’t open the download page', 2600))
        .finally(() => { mauAct = ''; changed(); });
    }
    return true;
  }
  // While the app is checking, look again every 5 s (its event normally comes first); otherwise once a minute, and only
  // while the group is on screen.
  function mauTick() {
    if (!mau || !mauMac() || mauBusy || mauAct || document.hidden) return;
    let shown = false; try { shown = !!document.querySelector('[data-mau-group]')?.getClientRects().length; } catch (_) {}
    if (shown && Date.now() - mauAt >= (mau.phase === 'checking' ? 5e3 : FRESH)) void mauLoad(true);
  }
  try {
    window.addEventListener?.('wizard:app-update', e => {
      if (!mauMac()) return;
      const v = mauValid(e?.detail); if (!v) return;
      // The same status again (the app dedupes, but a re-read may cross an event) redraws nothing.
      const same = JSON.stringify(v) === JSON.stringify(mau);
      mau = v; mauAt = Date.now(); mauEv++; if (!same) changed();
    });
  } catch (_) {}

  // A valid App Manager answer becomes the status (load, and Check for updates).
  function accept(d) {
    st = d; off = false; issue = ''; okAt = Date.now();
    sendZone();
    // core/experience.js: For everyone keeps feature switches off; tell it the channel this box is on.
    // Persist first: experience.js is deferred and reads wos.channel.v1 when it starts, so the channel holds even
    // if this answer lands before its wos:channel listener exists.
    if (['stable', 'latest'].includes(d.channel)) try { localStorage.setItem('wos.channel.v1', d.channel); } catch (_) {}
    if (['stable', 'latest'].includes(d.channel)) try { window.dispatchEvent(new CustomEvent('wos:channel', { detail: { channel: d.channel } })); } catch (_) {}
  }
  function load(force) {
    if (off && !force) return Promise.resolve(st);
    if (!force && st && Date.now() - at < FRESH) return Promise.resolve(st);
    if (inflight) return inflight;
    inflight = (async () => {
      const asked = Date.now();
      try {
        // A time limit: a request on a dead connection must fail, or `inflight` never settles and the update status
        // (and the Mac's Updating panel) freezes on the last answer.
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const limit = ctl ? setTimeout(() => ctl.abort(), 20e3) : 0;
        const r = await fetch(API, { credentials: 'same-origin', cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) })
          .finally(() => { if (limit) clearTimeout(limit); });
        // A refusal carries the App Manager's reason ({"error": "owner only"}, "store installs need Tailscale …").
        const d = await r.json().catch(() => null);
        const denied = r.status === 401 || r.status === 403;
        if (asked < freshAt) { /* asked before a Check for updates answered: older than what is shown */ }
        else if (r.ok && valid(d)) { accept(d); ts = null; why = ''; fin = 0; }
        else {
          off = true; why = !r.ok && typeof d?.error === 'string' ? d.error.slice(0, 300) : '';
          issue = r.status === 404 ? 'Update controls are not available on this Wizard.' : denied ? 'Sign in as this Wizard’s owner to manage server updates.' : 'Could not check server updates.';
          if (denied) tsAfterRefusal();
        }
      } catch (_) { if (asked >= freshAt) { off = true; issue = 'Could not reach server updates.'; why = ''; } }
      at = Date.now(); inflight = null; changedIfNew(); return st;
    })();
    return inflight;
  }
  /* ---- Signed out of Tailscale (wizard-ux#2518) ----
   * The App Manager refuses `_updates` (401/403) on a Wizard with no Tailscale sign-in: it can't tell who the owner
   * is ("store installs need Tailscale (no owner login known)"), so Try again can never work. Ask the Agent Service's
   * Phone Setup status once (the same endpoint and reading as Settings › Phones & devices, core/phone-connect.js);
   * when it says the Wizard is signed out, the section offers that sign-in right here: a plain link to Tailscale's
   * page (target _blank, like Phones & devices, so the Mac window hands it to the browser), or Phone Setup's own
   * start when Tailscale is off. While it waits it looks every 3 s, only while the section is on screen; once
   * signed in it loads the server section and the Apps list by itself, and keeps trying for up to a minute while the
   * App Manager still refuses right after the sign-in (wizard-app-manager#1392). Any other refusal keeps today's
   * words plus the App Manager's reason. */
  let ts = null, why = '', fin = 0, tsTimer = 0, tsBusy = false, tsStarting = false;
  const TS_OUT = ['signin', 'off'], TS_IN = ['https', 'serving', 'phone_seen'], TS_POLL = 3e3, FINISH = 60e3;
  const phoneSetup = () => { const P = window.WizPhoneConnect; return typeof P?.serviceApi === 'function' && typeof P.norm === 'function' ? P : null; };
  function tsAfterRefusal() {
    if (fin > Date.now()) { tsSchedule(5e3, () => load(true)); return; }   // just signed in: the App Manager catches up
    if (fin) { fin = 0; ts = null; return; }                                // a minute is up: the reason, and Try again
    if (!ts) void tsCheck();
  }
  async function tsCheck() {
    const P = phoneSetup(); if (!P || tsBusy) return;
    tsBusy = true;
    let r = null; try { r = await P.serviceApi()('status'); } catch (_) {}
    tsBusy = false;
    tsTake(r);
  }
  // One Phone Setup answer (a status read, or the start's own answer) moves the section on.
  function tsTake(r) {
    const P = phoneSetup(); if (!P) return;
    const v = r?.kind === 'ok' ? P.norm(r.data) : null;
    // Tailscale missing or its helper broken: a sign-in can't help, so the reason shows instead.
    if (v && TS_OUT.includes(v.step) && !(v.step === 'off' && v.error)) {
      // A link we already opened stays "waiting"; a new link (the old one expired) starts over.
      const waiting = !!ts?.waiting && (!v.signin || v.signin === ts.signin);
      ts = { step: v.step, signin: v.step === 'signin' ? v.signin : '', device: v.device, waiting };
      if (tsStarting && ts.signin) { tsStarting = false; tsOpen(ts.signin); ts.waiting = true; }
      changedIfNew(); tsSchedule(TS_POLL, tsCheck); return;
    }
    if (ts && v && TS_IN.includes(v.step)) {          // it signed in: load the section by itself
      ts = null; tsStarting = false; fin = Date.now() + FINISH; off = false; changedIfNew();
      void load(true); void loadApps(true); return;
    }
    if (ts && v && !TS_IN.includes(v.step)) { ts = null; tsStarting = false; changedIfNew(); return; }   // Tailscale broke: the reason shows
    if (ts && !v) tsSchedule(TS_POLL, tsCheck);       // no answer this time: keep what is shown and look again
  }
  // Only while About & updates is on screen and the page is visible; opening Settings again starts it from html().
  const onScreen = () => typeof document?.querySelectorAll === 'function' && [...document.querySelectorAll('[data-osu-group]')].some(n => n.getClientRects?.().length) && document.visibilityState !== 'hidden';
  function tsSchedule(ms, fn) {
    clearTimeout(tsTimer); tsTimer = 0;
    if (typeof setTimeout !== 'function') return;
    tsTimer = setTimeout(() => { tsTimer = 0; if (onScreen()) void fn(); }, ms);
    tsTimer?.unref?.();
  }
  function tsOpen(url) {
    try { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; document.body.appendChild(a); a.click(); a.remove(); } catch (_) {}
  }
  async function tsStart(ctx) {
    const P = phoneSetup(); if (!P || tsStarting) return;
    tsStarting = true; changed(); ctx?.haptic?.(8);
    let r = null; try { r = await P.serviceApi()('start'); } catch (_) {}
    if (r?.kind !== 'ok') { tsStarting = false; ctx?.toast?.('!', 'Couldn’t start Tailscale. Try again.', 2600); changed(); return; }
    tsTake(r);   // the start answers with the new state (its sign-in link), like WizPhoneConnect's own start
    setTimeout(() => { if (tsStarting) { tsStarting = false; changed(); } }, 15e3);
  }
  // The App Manager's reason in plain words (wam store_install.check_request); anything else as it said it.
  function plainWhy(w) {
    const s = String(w || '').trim(); if (!s) return '';
    if (/need[s]? Tailscale|no owner login/i.test(s)) return `this Wizard isn’t signed in to Tailscale, so it can’t tell who its owner is (${s}).`;
    if (/^owner only$|only the box owner/i.test(s)) return `this device isn’t signed in as this Wizard’s owner (${s}).`;
    if (/^wrong origin$/i.test(s)) return `this address isn’t set up for update changes yet (${s}).`;
    if (/refused from this Wizard itself/i.test(s)) return 'changes can’t come from this Wizard itself, only from your own devices.';
    return s.replace(/\.?$/, '.');
  }
  const tsLink = (label, cls) => `<a class="st-wide wz-button ${cls}" data-osu="ts-signin" href="${esc(ts.signin)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  function tsHtml(withApps = true) {
    const appsPart = withApps ? appsHtml() : '';
    if (fin > Date.now()) return `<div class="st-group" data-osu-group><h4>${OS()} (server)</h4><p class="st-note" role="status" data-osu-tailscale="finishing">Finishing setup…</p><p class="st-hint">Signed in to Tailscale. Wizard is getting its update controls ready.</p>${appsPart}</div>`;
    let go;
    if (tsStarting) go = `<button type="button" class="st-wide wz-button primary" data-osu="ts-start" disabled aria-busy="true">Starting Tailscale…</button>`;
    else if (ts.signin && ts.waiting) go = `<p class="st-note" role="status">Waiting for the sign-in in your browser…</p>${tsLink('Open the sign-in page again', 'secondary')}`;
    else if (ts.signin) go = tsLink('Sign in to Tailscale', 'primary');
    else go = `<button type="button" class="st-wide wz-button primary" data-osu="ts-start">Sign in to Tailscale</button>`;
    return `<div class="st-group" data-osu-group><h4>${OS()} (server)</h4><p class="st-note" role="status" data-osu-tailscale="${ts.waiting ? 'waiting' : 'out'}"><b>This Wizard is signed out of Tailscale.</b></p><p class="st-hint">Sign in to manage updates and reach Wizard from your phone. Approve the device called <b>${esc(ts.device)}</b>.</p>${go}${appsPart}</div>`;
  }
  async function post(body) {
    const r = await fetch(API, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok && !d.note) throw new Error(d.error || `The App Manager said ${r.status}`);
    return d;
  }

  /* ---- Check for updates (wizard-os#1111, on for everyone) ----
   * A button under the WizardOS (server) row. A tap sends POST {"action":"check"}: the App Manager reads the box's
   * channel again now instead of its ~10 minute cache and answers the usual status (plus checked_at). A newer release
   * then shows as "Update available: <version>" with Update now (the same install path as always); nothing newer says
   * "Up to date · checked just now". An App Manager without the action (400) gets a fresh GET instead. A failed check
   * says so and keeps the last status. */
  let checking = false, checkedAt = 0;
  async function checkNow(ctx) {
    if (checking || busy) return;
    checking = true; changed(); ctx?.haptic?.(8);
    let ok = false, old = false;
    // Bounded like load(): a connection that never answers must not leave the button on Checking… (Codex P2).
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const limit = ctl ? setTimeout(() => ctl.abort(), 20e3) : 0;
    try {
      const r = await fetch(API, { method: 'POST', credentials: 'same-origin', cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}),
        headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify({ action: 'check' }) });
      const d = await r.json().catch(() => null);
      if (r.ok && valid(d)) { accept(d); at = freshAt = Date.now(); ok = true; }
      // An older App Manager has no check action: read it again, but its answer may be up to 10 minutes old, so it
      // can show a newer release, never a fresh "Up to date" (Codex P2).
      else if (r.status === 400) { old = true; await (inflight || Promise.resolve()); await load(true); }
    } catch (_) {}
    if (limit) clearTimeout(limit);
    checking = false;
    const found = st?.checked && st.update_available && !st.unpinned && st.latest;
    if (ok && st?.checked) {
      checkedAt = Date.now();
      if (found) ctx?.toast?.('↻', `Update available: ${st.latest}`, 2600);
      else if (!st.installing) ctx?.toast?.('✓', st.unpinned ? 'Updated by hand · not on a release' : `Up to date · ${st.installed} is the newest`, 2600);
    } else if (old && !issue && found) ctx?.toast?.('↻', `Update available: ${st.latest}`, 2600);
    else if (old && !issue) ctx?.toast?.('!', 'This Wizard can’t check right now · it looks again within 10 minutes', 3200);
    else ctx?.toast?.('!', 'Couldn’t check for updates', 2600);
    changed();
  }
  function checkHtml() {
    if (!st || issue || unpinned()) return '';
    const c = card(); if (c && c.state !== 'reload') return '';   // the card already has what to do
    return `<button type="button" class="st-wide wz-button secondary" data-osu="check"${checking ? ' disabled aria-busy="true"' : ''}>${checking ? 'Checking…' : 'Check for updates'}</button>`;
  }

  // "installs by 14:32 at the latest": the restart's deadline in the owner's clock (core/config.js WizConfig.hm, else
  // the device's), rounded up to the minute so it is never earlier than the real one. Left out when unknown or past.
  function drainLine() {
    const wait = 'Waiting for your agent to finish what it is doing';
    const end = Number(st?.drain_deadline_at);
    if (!Number.isFinite(end) || end <= 0 || end * 1000 <= Date.now()) return wait;
    const t = Math.ceil(end * 1000 / 60e3) * 60e3;
    let hm = '';
    try { hm = window.WizConfig?.hm?.(t) || new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) {}
    return hm ? `${wait} · installs by ${hm} at the latest` : wait;
  }
  /* ---- Hermes behind the tested version (wizard-os#1485, on for everyone: James said yes, 9 Dec 2026) ----
   * The App Manager's `hermes` block (wizard-app-manager wam/hermes_behind.py): behind (the box's Hermes is older than
   * its WizardOS release's pin), move_to {tag, commit} (exactly the pin, never newer), can_update (Wizard can move it
   * here), updating, running_version, receipt (the last Hermes update). A second card under the WizardOS one, and the
   * same small pop-up on Home (with ×, once per pinned version): "Hermes is behind the tested version" · "Running
   * v0.22.2 · tested v0.23.3" · Update, which sends POST {"action":"hermes_update"} (the App Manager starts the existing
   * explicit update, to exactly the pin, with its rollback). A Hermes installed outside WizardOS gets no button, only
   * the exact version to move to. Never automatic. */
  const HERMES_FAILED = ['rolled_back', 'rollback_failed', 'refused', 'interrupted', 'busy'];
  function hermesCard() {
    const h = st?.hermes;
    if (!st || issue || !h || typeof h !== 'object') return null;
    const to = String(h.move_to?.tag || '');
    if (h.updating === true || busy === 'hermes') return { state: 'hermes', title: 'Updating Hermes…', line: `Moving to the tested version${to ? ' ' + to : ''} · your agent reconnects by itself`, action: 'hermes', label: 'Updating…', disabled: true };
    if (h.behind !== true || !to) return null;
    const have = String(h.running_version || '');
    // The hermes-agent app (container) is named by its recipe version on both sides.
    const tested = String(h.move_to?.recipe || to);
    const line = have ? `Running ${have} · tested ${tested}` : `Tested version: ${tested}`;
    const title = 'Hermes is behind the tested version';
    if (h.can_update === true) {
      const failed = HERMES_FAILED.includes(h.receipt?.state);
      return { state: 'hermes', title, line: failed ? `${line} · the last update didn’t finish` : line, action: 'hermes', label: failed ? 'Try again' : 'Update', disabled: !!busy };
    }
    const commit = String(h.move_to?.commit || '').slice(0, 12);
    return { state: 'hermes', title, line: `${line} · move it to exactly ${to}${commit ? ` (${commit})` : ''}`, action: '', label: '' };
  }
  function hermesGo(ctx = shellCtx()) {
    const c = hermesCard(); if (!c || c.disabled || c.action !== 'hermes') return;
    busy = 'hermes'; ctx?.render?.(); ctx?.haptic?.(8);
    post({ action: 'hermes_update' }).then(d => {
      if (d?.started) { st = { ...st, hermes: { ...(st?.hermes || {}), updating: true, can_update: false } }; ctx?.toast?.('↻', 'Updating Hermes to the tested version', 3200); return; }
      ctx?.toast?.('!', d?.error || d?.note || 'Hermes wasn’t updated', 2600);
    }).catch(e => ctx?.toast?.('!', e.message || 'Couldn’t reach the App Manager', 2600))
      .finally(() => { busy = ''; changed(); setTimeout(() => load(true), 1500); });
  }
  // Automatic installs within the hour (For testers on a Linux App Manager with the hourly tester timer), not tonight.
  function soon() { return st?.auto_installs === 'soon' && st?.channel === 'latest'; }
  // Overnight in the owner's time, and Ask me's Tonight / Skip answers (wizard-os#1672): an App Manager that sends
  // `night` {from, to, zone, zone_source, quiet_minutes, tonight, skip, asked_today} installs only then, on every
  // channel. Older ones never send it. One that sends `quiet_minutes` also keeps Off and Skip and says in `prompt`
  // {show, version} whether Ask me asks now (at most once a day, the newest release).
  const night = () => (st?.night && typeof st.night === 'object' ? st.night : null);
  const hours = n => `${n.from}–${n.to} a.m. your time`;
  const offOk = () => Number.isFinite(night()?.quiet_minutes);   // this App Manager keeps Off, Skip and `prompt`
  const isOff = () => st?.mode === 'off';
  const asks = () => (st?.prompt && typeof st.prompt === 'object' ? st.prompt.show === true : !night()?.later);
  // The owner's own zone is in settings.json; until then the App Manager uses this device's zone (sent once).
  let zoneSent = '';
  function sendZone() {
    const n = night(); let z = '';
    try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) {}
    if (!n || mac() || n.zone_source === 'owner' || !z || z === n.zone || z === zoneSent) return;   // a Mac uses its own clock
    zoneSent = z; post({ timezone: z }).catch(() => { if (zoneSent === z) zoneSent = ''; });   // a failed write tries again on the next read
  }
  // Tonight / Skip: the App Manager keeps the answer for every device. Skip skips this release (the next one asks
  // again); an older App Manager without Skip gets Later (quiet until the morning).
  function answer(what, ctx) {
    busy = what; ctx?.render?.(); ctx?.haptic?.(8);
    const v = st?.latest;
    const body = what === 'skip' ? (offOk() ? { action: 'skip', ...(v ? { version: v } : {}) } : { action: 'later' }) : { action: what };
    post(body).then(d => {
      st = valid(d) ? d : st;
      ctx?.toast?.('✓', what === 'tonight' ? 'Installs tonight when Wizard is quiet' : what === 'skip' ? `Skipped${v ? ' ' + v : ''} · the next update asks again` : 'Asks again tomorrow', 2200);
      at = Date.now();
    }).catch(e => ctx?.toast?.('!', e.message || 'Couldn’t reach the App Manager', 2600))
      .finally(() => { busy = ''; changed(); });
    return true;
  }
  // The one card. Same shape for every state; null when there is nothing to do.
  const card = () => reloadCard() || osCard();
  function reloadCard() {
    // The interface: already on the box, a tap away. Plain words (wizard-ux#2283), never "Interface" or "Reload".
    if (window.WizWebUpdate?.pending) {
      const s = window.WizWebUpdate.reloadStatus?.() || {};
      const c = { state: 'reload', title: 'Wizard update ready', line: 'Takes a few seconds', action: 'reload', label: 'Update' };
      return { ...c, line: s.reason || c.line, label: s.rescuing ? 'Saving…' : s.checking ? 'Getting ready…' : s.going ? 'Updating…' : s.armed ? 'Cancel' : c.label, disabled: !!(s.rescuing || s.checking || s.going) };
    }
    return null;
  }
  // WizardOS itself, whatever the interface has waiting.
  function osCard() {
    if (!st || issue) return null;
    if (mac()) return window.WosUpdateFlow?.card?.() ?? null;
    const auto = isAuto();
    const takes = st.quick === true ? 'Takes about 2 minutes' : 'Takes 10–20 minutes';
    // The update's Hermes restart is waiting for the agent's running work (App Manager `draining`): say so, and the
    // latest time it goes ahead, so a long wait doesn't look like nothing is happening. Old App Managers: as before.
    if (st.draining === true) return { state: 'building', title: `Updating ${OS()}…`, line: drainLine(), action: 'apply', label: auto ? 'Install now' : 'Install', disabled: true };
    if (st.installing) return { state: 'building', title: `Updating ${OS()}…`, line: st.quick === true ? takes : `${takes} · Apps restart; Wizard reconnects by itself`, action: 'apply', label: auto ? 'Install now' : 'Install', disabled: true };
    if (st.unpinned || !st.update_available) return null;
    // "Update when it finishes" is waiting for Wizard's work (core/os-update-flow.js): Options asks again.
    if (st.when_idle && window.WosUpdateFlow) return { state: 'waiting', title: `${OS()} update waiting`, line: 'Updates when Wizard finishes', action: 'waitopts', label: 'Options', disabled: !!busy };
    // WizardOS: the box itself. Automatic waits for a quiet night; the button is the "now" escape, like macOS.
    const start = busy === 'apply' ? 'Starting…' : '';
    // For testers on an App Manager with the hourly tester timer (auto_installs "soon", wizard-app-manager#1247).
    const when = soon() ? 'soon' : 'tonight';
    if (st.interrupted) return { state: 'failed', title: `${OS()} update didn’t finish`, line: auto ? `Tries again ${when}` : takes, action: 'apply', label: start || 'Try again', disabled: !!busy };
    const n = night();
    if (n && !auto) {
      const title = st.latest ? `Update available: ${st.latest}` : `${OS()} update`;
      // Off: found by Check for updates; installs only by hand, never Tonight or Skip (those are Ask me's).
      if (isOff()) return { state: 'checked', title, line: takes, action: 'apply', label: start || 'Install now', disabled: !!busy };
      // Tonight: one answer covers every release until the night, which installs the newest; no more prompts.
      if (n.tonight) return { state: 'tonight', title, line: `Installs tonight (${hours(n)})`, action: 'apply', label: start || 'Install now', disabled: !!busy };
      // Skipped this release, or already answered today: no new question; Install now stays.
      if (offOk() && st.latest && n.skip === st.latest) return { state: 'skipped', title, line: 'Skipped · the next update asks again', action: 'apply', label: start || 'Install now', disabled: !!busy };
      return { state: 'behind', title, line: takes, action: 'apply', label: start || 'Install now', disabled: !!busy, more: [['tonight', 'Tonight'], [offOk() ? 'skip' : 'later', offOk() ? 'Skip' : 'Later']] };
    }
    if (st.latest) return { state: 'behind', title: `Update available: ${st.latest}`, line: auto ? `Installs ${when} when it’s quiet` : takes, action: 'apply', label: start || 'Update now', disabled: !!busy };
    return { state: 'behind', title: `${OS()} update`, line: auto ? `Installs ${when} when it’s quiet` : takes, action: 'apply', label: start || (auto ? 'Install now' : 'Install'), disabled: !!busy };
  }
  function cardHtml() { return cardMarkup(card()) + cardMarkup(hermesCard()); }
  function cardMarkup(c) {
    if (!c) return '';
    return `<div class="osu-card" data-osu-card="${c.state}"${mac() || c.more ? ' data-osu-stack' : ''} role="status"><div class="osu-tx"><b data-osu-title>${esc(c.title)}</b><span>${esc(c.line)}</span></div>${c.action ? (c.more ? `<div class="osu-acts">${moreHtml(c, 'osu-go')}</div>` : `<button type="button" class="osu-go" data-osu="${c.action}" ${c.disabled ? 'disabled' : ''}>${esc(c.label)}</button>`) : ''}${c.state === 'reload' ? window.WizWebUpdate?.rescueHtml?.('osu') || '' : ''}</div>`;
  }
  // Ask me's three answers (wizard-os#1672): Install now first, then Tonight and Skip.
  function moreHtml(c, cls) {
    return [[c.action, c.label], ...c.more].map(([k, t], i) => `<button type="button" class="${cls}${i ? ' osu-alt' : ''}" data-osu="${k}" ${c.disabled ? 'disabled' : ''}>${esc(t)}</button>`).join('');
  }
  const seg = (name, items) => `<div class="st-seg" role="radiogroup" aria-label="${esc(name)}">${items.map(([key, text, on]) => `<button type="button" data-osu="${key}" role="radio" aria-checked="${on}" ${busy ? 'disabled' : ''}>${esc(text)}</button>`).join('')}</div>`;
  // Always retain the installed server version, including when an update card is present.
  function quietHead() {
    if (!st) return '';
    const have = st.installed ? `${OS()} (server) ${st.installed}` : `${OS()} (server) · version unavailable`;
    const sub = issue ? 'Last checked · previously verified' : followsMain() ? 'Follows main automatically' : unpinned() ? 'Updated by hand' : card() ? 'Installed on your Wizard' : !st.checked ? 'Couldn’t check for updates' : 'Up to date';
    // Check for updates: when the last tap asked, under the version.
    const when = checkedAt && !issue && st.checked ? `<small data-osu-checked>Checked ${esc(mauAgo(checkedAt))}</small>` : '';
    return `<div class="st-row static osu-head" data-settings-version="server"><span class="st-tx"><b data-osu-title>${esc(have)}</b>${when}</span><span class="st-val">${esc(sub)}</span></div>`;
  }
  /* ---- About & updates in rows (switch wizard/about-updates-rows, wizard-ux#3252, off by default) ----
   * The same status, choices and buttons as html() below, as one compact row per thing: the interface, WizardOS, Hermes.
   * core/settings-view.js draws the tabs and says which one through ctx.aboutTab. What needs a person, a failure and
   * progress stay in the row; an update that already installs by itself keeps its button under Details, and opening
   * Details (a plain <details>, outside every button) sends nothing. */
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const ROW_ICONS = {
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    warn: '<path d="M12 4.5l8.5 15h-17z"/><path d="M12 10v4.5M12 17h.01"/>',
    ok: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
    ready: '<path d="M12 4v10.5M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    busy: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4h-4"/>',
  };
  const rowBtn = (attr, label, { main = false, disabled = false, busy: wait = false } = {}) => `<button type="button" class="osr-btn${main ? ' osr-main' : ''}" ${attr}${disabled ? ' disabled' : ''}${wait ? ' aria-busy="true"' : ''}>${esc(label)}</button>`;
  // body: HTML under Details ('' = no Details). note: a line that stays in sight (progress, a failure, what happens next).
  function row({ key, icon, tone = '', title, sub = [], note = '', acts = '', body = '', attrs = '' }) {
    const head = `<span class="osr-ic">${svg(ROW_ICONS[icon])}</span><span class="osr-tx"><b data-osu-title>${esc(title)}</b><span class="osr-sub">${sub.filter(Boolean).map(s => `<span>${esc(s)}</span>`).join(' ')}</span></span>`;
    return `<div class="osr" data-osr="${key}"${tone ? ` data-tone="${tone}"` : ''}${attrs}>${body ? `<details class="osr-fold" data-fold="osr-${key}"><summary tabindex="0" data-osr-sum="${key}">${head}<span class="osr-more"><span>Details</span>${svg('<path d="M6 9.5l6 6 6-6"/>')}</span></summary><div class="osr-body">${body}</div></details>` : `<div class="osr-head">${head}</div>`}${note ? `<p class="osr-note" role="status">${esc(note)}</p>` : ''}${acts ? `<div class="osr-acts">${acts}</div>` : ''}</div>`;
  }
  const lines = (...all) => all.filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('');
  function reloadRow() {
    const c = reloadCard(); if (!c) return '';
    return row({ key: 'reload', icon: 'ready', tone: 'todo', title: c.title, sub: [c.line], acts: rowBtn('data-osu="reload"', c.label, { main: true, disabled: c.disabled }) + (window.WizWebUpdate?.rescueHtml?.('osu') || '') });
  }
  function osRow() {
    const c = osCard(), n = night(), have = st.installed ? `${st.installed} installed` : 'Version unavailable';
    const name = st.latest ? `${OS()} ${st.latest}` : `${OS()} update`;
    const checked = checkedAt && st.checked ? `checked ${mauAgo(checkedAt)}` : '';
    const attrs = ` data-settings-version="server"${c ? ` data-osu-card="${c.state}"` : ''}`;
    const about = lines(modeWords(), !unpinned() && channelNow() && `${CHANNEL_NAME[channelNow()]}: ${channelNow() === 'stable' ? 'releases testers have used for about 3 days.' : 'every new release as soon as it’s out.'}`);
    if (!c) {
      const check = unpinned() ? '' : rowBtn('data-osu="check"', checking ? 'Checking…' : 'Check for updates', { disabled: checking, busy: checking });
      if (unpinned()) return row({ key: 'os', icon: 'ok', title: followsMain() ? `${OS()} follows main` : OS(), sub: [have, followsMain() ? 'Follows main automatically' : 'Updated by hand'], attrs });
      return st.checked ? row({ key: 'os', icon: 'ok', title: `${OS()} is up to date`, sub: [have, checked], acts: check, body: about, attrs })
        : row({ key: 'os', icon: 'warn', tone: 'warn', title: 'Couldn’t check for updates', sub: [have], acts: check, body: about, attrs });
    }
    const go = main => c.action ? rowBtn(`data-osu="${c.action}"`, c.label, { main, disabled: c.disabled }) : '';
    if (c.state === 'building') return row({ key: 'os', icon: 'busy', tone: 'busy', title: c.title, sub: [have], note: c.line, body: about, attrs });
    if (c.state === 'failed') return row({ key: 'os', icon: 'warn', tone: 'warn', title: c.title, sub: [have], note: c.line, acts: go(true), body: about, attrs });
    if (c.state === 'waiting') return row({ key: 'os', icon: 'clock', title: c.title, sub: [have], note: c.line, acts: go(false), body: about, attrs });
    const takes = mac() ? '' : st.quick === true ? 'Takes about 2 minutes.' : 'Takes 10–20 minutes. Apps restart; Wizard reconnects by itself.';
    // Already going to install by itself (Automatic, or Tonight chosen on Ask me): nothing to do, so the button is under Details.
    const asked = !isAuto() && !isOff();
    if (isAuto() || (asked && n?.tonight)) {
      const soonNow = !n && st.channel === 'latest' && (mac() || soon());
      return row({ key: 'os', icon: 'clock', title: `${name} installs ${soonNow ? 'soon' : 'tonight'}`, sub: [have], body: `${lines(takes)}${about}<div class="osr-acts">${go(false)}</div>`, attrs });
    }
    const skipped = asked && offOk() && !!st.latest && n.skip === st.latest;
    const more = (c.more || []).map(([k, t]) => rowBtn(`data-osu="${k}"`, t, { disabled: c.disabled })).join('');
    return row({ key: 'os', icon: skipped ? 'clock' : 'ready', tone: asked && !skipped ? 'todo' : '', title: `${name} ${skipped ? 'skipped' : isOff() ? 'is available' : 'is ready'}`, sub: [have], note: skipped ? 'The next update asks again' : '', acts: go(asked && !skipped) + more, body: lines(takes) + about, attrs });
  }
  function hermesRow() {
    const c = hermesCard(); if (!c) return '';
    const h = st.hermes, to = String(h.move_to?.tag || ''), have = String(h.running_version || ''), commit = String(h.move_to?.commit || '').slice(0, 12);
    const sub = [have && `${have} installed`, (h.move_to?.recipe || to) && `${h.move_to?.recipe || to} tested`];
    const exact = to ? `${to}${commit ? ` (${commit})` : ''}` : '';
    if (h.updating === true || busy === 'hermes') return row({ key: 'hermes', icon: 'busy', tone: 'busy', title: c.title, sub, note: c.line, body: exact ? lines(`Moving to exactly ${exact}.`) : '' });
    const failed = c.action && HERMES_FAILED.includes(h.receipt?.state);
    return row({ key: 'hermes', icon: 'warn', tone: 'warn', title: c.title, sub, note: failed ? 'The last update didn’t finish' : '', acts: c.action ? rowBtn('data-osu="hermes"', c.label, { main: true, disabled: c.disabled }) : '',
      body: lines(c.action ? `${c.label} moves Hermes to exactly ${exact}, the version this ${OS()} was tested with. Your agent reconnects by itself.` : `Wizard can’t update this Hermes from here. Move it to exactly ${exact}, the version this ${OS()} was tested with.`) });
  }
  // When updates install, in a few words; the full sentence is under WizardOS › Details.
  function scheduleWords() {
    const n = night(), at = n ? `${n.from}–${n.to} a.m.` : '';
    if (isOff()) return 'Never checks or asks';
    if (!isAuto()) return n?.tonight ? `Tonight, ${at}` : n ? 'Only when you say so' : 'Only when you tap Update now';
    if (mac()) return n ? `${at} when you’re not using your Mac` : st.channel === 'latest' ? 'As soon as Wizard is free' : '1–5 a.m.';
    if (n) return offOk() ? `${at} after ${n.quiet_minutes} minutes of inactivity` : `${at} when you’re not using Wizard`;
    return soon() ? 'Soon after release, never during a chat' : 'Overnight, never during a chat';
  }
  const setRow = (label, control, attrs = '') => `<div class="osk"${attrs}><span class="osk-l">${esc(label)}</span>${control}</div>`;
  function systemHtml() {
    if (!st || issue) {
      if (!off && !inflight) load();
      if (issue && (ts || fin > Date.now())) { if (!tsTimer && !tsBusy && !inflight) tsSchedule(TS_POLL, fin > Date.now() ? () => load(true) : tsCheck); return reloadRow() + tsHtml(false); }
      if (!issue) return `<div class="st-group" data-osu-group>${reloadRow()}${row({ key: 'os', icon: 'busy', title: OS(), sub: ['Checking server updates…'] })}</div>`;
      const said = [why && `Reason: ${plainWhy(why)}`, st?.installing && `Last checked: Updating ${OS()}… Connection lost; latest progress unverified.`, st ? 'The installed version is from the last check.' : 'No update preference was changed by this check.'].filter(Boolean).join(' ');
      return `<div class="st-group" data-osu-group>${reloadRow()}${row({ key: 'os', icon: 'warn', tone: 'warn', title: issue.replace(/\.$/, ''), sub: [st?.installed ? `${st.installed} installed` : ''], note: said, acts: rowBtn('data-osu="retry"', inflight ? 'Checking…' : 'Try again', { main: true, disabled: !!inflight, busy: !!inflight }), attrs: ' data-settings-version="server"' })}</div>`;
    }
    if (Date.now() - at > FRESH) load();
    const rows = reloadRow() + osRow() + hermesRow();
    const settings = unpinned() ? `<p class="st-hint" data-osu-unpinned>${esc(unpinnedWords())}</p>`
      : setRow('Installation', modeSeg('Installation') || '<span class="osk-v">Automatic</span>', ' data-osu-auto') + setRow('Schedule', `<span class="osk-v">${esc(scheduleWords())}</span>`) + (channelNow() ? setRow('Release channel', channelSeg()) : '');
    return `<div class="st-group" data-osu-group>${rows}<h4 class="osk-h">${OS()} updates</h4>${settings}</div>`;
  }
  // The parts both layouts share.
  const channelNow = () => (['stable', 'latest'].includes(st.channel) ? st.channel : '');
  const channelSeg = () => seg('Release channel', [['ch-latest', CHANNEL_NAME.latest, channelNow() === 'latest'], ['ch-stable', CHANNEL_NAME.stable, channelNow() === 'stable']]);
  const channelWords = () => (channelNow() === 'stable' ? 'Releases testers have used for about 3 days.' : 'Every new release as soon as it’s out. Try new features in Appearance.');
  // Automatic / Ask me (wizard-app-manager#483). The 0.3.107 App Manager (always_auto) would not keep Ask me: no choice there.
  // Automatic / Ask me / Off (wizard-os#1672: Off only on an App Manager that keeps it; only here, never in a prompt).
  const modeSeg = name => (st.always_auto === true ? '' : seg(name, [['auto', 'Automatic', isAuto()], ['ask', 'Ask me', !isAuto() && !isOff()], ...(offOk() ? [['off', 'Off', isOff()]] : [])]));
  const unpinnedWords = () => `${followsMain() ? 'This Wizard installs each change from main by itself, not a release.' : 'This Wizard isn’t on a release, so it doesn’t update by itself.'} Automatic, Ask me and the channel don’t apply here.`;
  // Each mode in plain words (Miguel's captions on wizard-os#1672); the Mac's own heads-up is added there.
  function modeWords() {
    const n = night(), auto = isAuto();
    if (n) return isOff() ? 'Never checks or asks. Use Check for updates when you want one.'
      : auto ? (mac() ? `Installs between ${n.from} and ${n.to} a.m. your time, when you’re not using your Mac, after a 5-minute heads-up you can stop.` : offOk() ? `Installs between ${n.from} and ${n.to} a.m. your time, once Wizard has been quiet for ${n.quiet_minutes} minutes.` : `Install overnight (${hours(n)}) when you’re not using Wizard. Never during a chat.`)
      : offOk() ? 'Nothing installs until you tap Install.' : 'Asks first when an update is ready: Install now, Tonight or Later.';
    if (mac()) return auto ? `Install by themselves ${st.channel === 'latest' ? 'as soon as Wizard is free' : 'at night (1–5 am)'}, after a 5-minute heads-up you can stop. Never during a chat.` : 'Nothing installs until you tap Update now. You’ll see when an update is ready.';
    return auto ? (soon() ? 'Install by themselves soon after they come out, never during a chat.' : 'Install by themselves overnight, never during a chat.') : 'Nothing installs until you tap Update now.';
  }
  function html(ctx) {
    if (ctx?.aboutTabbed) return ctx.aboutTab === 'apps' ? `<div class="st-group" data-osu-tab="apps">${appsHtml()}</div>` : systemHtml();
    // The Apps list reads its own source, so it shows even when the server update controls can't be reached.
    if (!st || issue) {
      if (!off && !inflight) load();
      if (issue && (ts || fin > Date.now())) { if (!tsTimer && !tsBusy && !inflight) tsSchedule(TS_POLL, fin > Date.now() ? () => load(true) : tsCheck); return tsHtml(); }
      const reason = issue && why ? `<p class="st-hint" data-osu-why>Reason: ${esc(plainWhy(why))}</p>` : '';
      return `<div class="st-group" data-osu-group><h4>${OS()} (server)</h4><p class="st-note" role="status">${esc(issue || 'Checking server updates…')}</p>${reason}${issue ? `${quietHead()}${st?.installing ? `<p class="st-note" role="status" data-osu-last-progress>Last checked: Updating ${esc(OS())}… Connection lost; latest progress unverified.</p>` : ''}<p class="st-hint">The current server version and update preference could not be verified.${st ? ' The information above was previously verified, not a live update.' : ' No update preference was changed by this check.'}</p><button type="button" class="st-wide wz-button secondary" data-osu="retry" ${inflight ? 'disabled aria-busy="true"' : ''}>${inflight ? 'Checking…' : 'Try again'}</button>` : ''}${appsHtml()}</div>`;
    }
    if (Date.now() - at > FRESH) load();
    // Not on a release: one plain line in place of controls that would do nothing (wizard-ux#2296).
    if (unpinned()) {
      return `<div class="st-group" data-osu-group>${cardHtml()}${quietHead()}<div class="osu-sec" data-osu-unpinned><span class="osu-lbl">Updates</span><p class="st-hint">${esc(unpinnedWords())}</p></div>${appsHtml()}</div>`;
    }
    const channel = channelNow() ? `<div class="osu-sec"><span class="osu-lbl">Channel</span>${channelSeg()}<p class="st-hint">${channelWords()}</p></div>` : '';
    const install = `<div class="osu-sec" data-osu-auto><span class="osu-lbl">Updates</span>${modeSeg('Updates')}<p class="st-hint">${esc(modeWords())}</p></div>`;
    return `<div class="st-group" data-osu-group>${cardHtml()}${quietHead()}${checkHtml()}${install}${channel}${appsHtml()}</div>`;
  }
  function pick(chan, ctx) {
    if (!['stable', 'latest'].includes(chan) || chan === st.channel) return true;
    busy = 'ch'; ctx?.render?.(); ctx?.haptic?.(8);
    post({ channel: chan }).then(d => {
      st = valid(d) ? d : { ...st, channel: chan };
      try { window.dispatchEvent(new CustomEvent('wos:channel', { detail: { channel: st.channel || chan } })); } catch (_) {}
      ctx?.toast?.('✓', `Channel: ${CHANNEL_NAME[chan]}`, 2200);
      at = Date.now();
    }).catch(e => ctx?.toast?.('!', e.message || 'Couldn’t reach the App Manager', 2600))
      .finally(() => { busy = ''; changed(); });
    return true;
  }
  // Reload through the shell's guarded reload (waits for a recording, saves first) when it is there.
  function reload() {
    const W = window.WizWebUpdate;
    if (typeof W?.reload === 'function') { W.reload('tap'); return; }
    location.reload();
  }
  function act(el, ctx) {
    const b = el.closest('[data-osu]'); if (!b) return false;
    const what = b.dataset.osu;
    if (what === 'rescue-save' || what === 'rescue-discard' || what === 'rescue-open') { void window.WizWebUpdate?.rescue?.(what.slice(7)); return true; }
    if (what === 'reload') { ctx?.haptic?.(8); reload(); return true; }
    if (what === 'retry') { if (!inflight) { off = false; void load(true); ctx?.render?.(); } return true; }
    // The sign-in link leaves on its own (a plain target=_blank link); then it waits for the sign-in.
    if (what === 'ts-signin') { if (ts) { ts.waiting = true; setTimeout(() => { changed(); tsSchedule(TS_POLL, tsCheck); }, 50); } return true; }
    if (what === 'ts-start') { void tsStart(ctx); return true; }
    if (what.startsWith('app-')) return appTap(what, ctx);   // the Apps list works even without the server controls
    if (what === 'check') { void checkNow(ctx); return true; }
    if (busy || !st || issue) return true;
    if (unpinned() && (what.startsWith('ch-') || what === 'auto' || what === 'ask' || what === 'off')) return true;   // nothing to change there
    if (what.startsWith('ch-')) return pick(what.slice(3), ctx);
    if (what === 'ask' && st.always_auto === true) return true;   // that App Manager would answer Automatic anyway
    if ((what === 'auto' || what === 'ask' || what === 'off') && what === (isAuto() ? 'auto' : isOff() ? 'off' : 'ask') && (st.chosen || st.always_auto === true)) return true;
    if (what === 'off' && !offOk()) return true;   // an App Manager without Off would refuse it
    if (what === 'hermes') { hermesGo(ctx); return true; }
    if (what === 'apply' && card()?.disabled) return true;
    if (what === 'apply' && mac() && window.WosUpdateFlow) { window.WosUpdateFlow.confirm(); return true; }
    if (what === 'waitopts') { window.WosUpdateFlow?.options?.(); return true; }
    if (what === 'tonight' || what === 'later' || what === 'skip') return answer(what, ctx);
    if (what === 'apply') { apply({}, ctx); return true; }
    busy = what; ctx?.render?.(); ctx?.haptic?.(8);
    post({ mode: what }).then(d => {
      st = valid(d) ? d : { ...st, mode: what, chosen: true };
      ctx?.toast?.('✓', st.mode === 'ask' ? 'Updates: Ask me' : st.mode === 'off' ? 'Updates: Off' : 'Updates: Automatic', 1800);
      at = Date.now();
    }).catch(e => ctx?.toast?.('!', e.message || 'Couldn’t reach the App Manager', 2600))
      .finally(() => { busy = ''; changed(); });
    return true;
  }
  const shellCtx = () => { const H = window.__wos || window.__wux; return { toast: (...a) => { try { H?.toast?.(...a); } catch (_) {} } }; };
  // Install / Try again (and the flow's Update anyway on a box that isn't a Mac: extra = { anyway: true }).
  function apply(extra = {}, ctx = shellCtx()) {
    if (busy || !st) return;
    busy = 'apply'; ctx?.render?.(); ctx?.haptic?.(8);
    post({ action: 'apply', ...extra }).then(d => { applied(d, ctx); at = Date.now(); })
      .catch(e => ctx?.toast?.('!', e.message || 'Couldn’t reach the App Manager', 2600))
      .finally(() => { busy = ''; changed(); setTimeout(() => load(true), 1500); });
  }
  // What the App Manager said to an apply. `waiting`: Wizard is working on something the update would stop. Never a
  // silent no-op or "Already up to date": the flow's sheet names the work, or a plain line does.
  function applied(d, ctx = shellCtx()) {
    if (d?.started) { const quick = d.quick === true || (d.quick !== false && st?.quick === true); st = { ...st, installing: true, quick }; okAt = Date.now(); ctx?.toast?.('↻', `Updating ${OS()} · takes ${quick ? 'about 2 minutes' : '10–20 minutes'}`, 3200); return; }
    if (d?.waiting) {
      if (valid(d)) st = d;
      if (window.WosUpdateFlow?.waiting) { window.WosUpdateFlow.waiting(st?.latest, d); return; }
      const names = (Array.isArray(d.waiting_for) ? d.waiting_for : []).map(w => String(w?.name || '')).filter(Boolean);
      ctx?.toast?.('!', `Wizard is still working${names.length ? ' on ' + names.slice(0, 2).join(', ') : ''} · update when it’s done`, 3200); return;
    }
    ctx?.toast?.('!', d?.note || d?.error || 'Already up to date', 2600);
  }
  /* ---- Home pop-up ---- */
  const POP_STATES = ['behind', 'reload', 'failed', 'hermes'], DISMISS = 'wos.osu.dismissed';
  const store = { get() { try { return window.localStorage.getItem(DISMISS) || ''; } catch (_) { return ''; } }, set(v) { try { window.localStorage.setItem(DISMISS, v); } catch (_) {} } };
  // One key per state worth telling: a new release or a new web build each count as new.
  function popKey(c) {
    if (!c || !POP_STATES.includes(c.state)) return '';
    if (c.more && !asks()) return '';   // Ask me asks at most once a day, the newest release (wizard-os#1672)
    if (isOff() && c.state !== 'reload') return '';   // Off never asks: Settings shows what Check for updates found
    if (c.state === 'reload') return 'reload:' + (window.WizWebUpdate?.version || 'web');
    if (c.state === 'hermes') return c.disabled && st?.hermes?.updating === true ? '' : 'hermes:' + (st?.hermes?.move_to?.tag || '');
    return c.state + ':' + (st?.latest || '');
  }
  // Home in view, nothing over it: phone desk 0 with no windows and no sheet; desktop Home or an empty desk, no Settings.
  function homeInView() {
    if (typeof document === 'undefined' || document.hidden || document.querySelector?.('.mz-intro, .rs-sheet, .wos-burst, .tour.on')) return false;
    const P = window.__wos, D = window.__wux;
    // Desktop: any overlay (Settings, the palette, Inbox, the keys sheet, Usage) hides it; it never sits above a modal.
    if (D) return !!(D.homeOpen || !D.ws?.[D.cur]?.wins?.length) && !document.querySelector?.('.dsettings:not([hidden]), #palette:not([hidden]), #keys:not([hidden]), #inbox:not([hidden]), .usage-ov:not([hidden])');
    if (P) return P.idx === 0 && !P.sheet && !P.desks?.[0]?.wins?.length;
    return false;
  }
  function ownsReload() { const c = card(); if (c?.state !== 'reload') return false; const k = popKey(c); return k === store.get() || popShown === k; }
  let popEl = null, popShown = '', popTimer = 0;
  const popCtx = () => { const H = window.__wos || window.__wux; return { toast: (...a) => H?.toast?.(...a), haptic: n => { try { navigator.vibrate?.(n); } catch (_) {} }, render: () => popup(), root: popEl }; };
  // Phone: sit just above the dock (measured, so any skin's pill or orb stays clear); desktop: bottom right (CSS).
  function place() {
    if (!popEl || window.__wux) return;
    // In the notification stack (wizard/mac-style-notifications) the stack places it: no measured bottom.
    if (popEl.classList?.contains?.('wz-nx-dock')) { popEl.style.bottom = ''; return; }
    const dock = document.querySelector('#dock, .dock'), r = dock?.getBoundingClientRect?.();
    const vh = window.innerHeight || 0, top = r && r.height ? Math.min(r.top, vh) : vh - 140;
    popEl.style.bottom = Math.max(16, vh - top + 12) + 'px';
  }
  function popup() {
    if (typeof document === 'undefined' || !document.body) return;
    if (mac()) { if (popEl) { popEl.remove(); popEl = null; } popShown = ''; clearInterval(popTimer); popTimer = 0; return; }   // core/os-update-flow.js
    // The WizardOS card first; Hermes behind the tested version only when there is nothing else to say.
    const c = card() || hermesCard(), k = popKey(c), show = !!k && k !== store.get() && homeInView();
    const was = popShown; popShown = show ? k : '';
    if (!show) { if (popEl) { popEl.remove(); popEl = null; } }
    else {
      if (!popEl) {
        popEl = document.createElement('div'); popEl.className = 'osu-pop'; popEl.setAttribute('role', 'status'); popEl.setAttribute('aria-live', 'polite');
        popEl.dataset.shell = window.__wux ? 'desktop' : 'phone';
        popEl.addEventListener('click', e => {
          const x = e.target.closest('[data-osu-dismiss]');
          if (x) { store.set(popEl?.dataset.key || ''); popup(); return; }
          if (e.target.closest('[data-osu]')) act(e.target, popCtx(), e);
          popup();
        });
        // WosNotify.place: in the notification stack with wizard/mac-style-notifications on, else here (wizard-ux#2528);
        // a move (the switch turned) measures its place again.
        if (!window.WosNotify?.place?.(popEl, document.body, { moved: place })) document.body.appendChild(popEl);
      }
      const armed = c.state === 'reload' && window.WizWebUpdate?.armed;
      const go = c.more ? `<div class="osu-pop-acts">${moreHtml(c, 'osu-pop-go')}</div>` : `<button type="button" class="osu-pop-go" data-osu="${c.action}" ${c.disabled ? 'disabled' : ''}>${esc(c.label)}</button>`;
      const html = `<div class="osu-pop-tx"><b>${esc(c.title)}</b><span>${esc(c.line)}</span></div>${c.action ? go : ''}<button type="button" class="osu-pop-x" data-osu-dismiss aria-label="Dismiss">×</button>${c.state === 'reload' ? window.WizWebUpdate?.rescueHtml?.('osu') || '' : ''}`;
      if (popEl.dataset.key !== k || popEl.dataset.html !== html) { popEl.innerHTML = html; popEl.dataset.key = k; popEl.dataset.html = html; popEl.dataset.state = c.state; }
      place();
    }
    // The "Wizard update ready" banner steps aside while the pop-up has the reload (and after its ×).
    if (was !== popShown) { try { window.WizWebUpdate?.render?.(); } catch (_) {} }
    // Home comes and goes without telling this module; while there is something to say, look again every second.
    clearInterval(popTimer); popTimer = 0;
    if (k && k !== store.get() && typeof setInterval === 'function') { popTimer = setInterval(popup, 1000); popTimer?.unref?.(); }
  }
  window.WosUpdates = { html, act, load, card, cardHtml, hermesCard, popup, popKey, ownsReload, homeInView, appRows, loadApps, post, changed, apply, applied, answer,
    get state() { return st; }, get issue() { return issue; }, get updating() { return updating(); },
    // Answered (or failed) at least once since this page loaded: until then `updating` is unknown (core/status.js).
    get read() { return at > 0 || !!st; }, set state(d) { if (valid(d)) { st = d; at = okAt = Date.now(); } } };
  // Turning a switch on or off repaints Settings (wizard/os-update-waits and the other update switches).
  try { window.addEventListener?.('wos:tweak-choice', () => changed()); } catch (_) {}
  // The switches are applied after the first status read: look at Home again then (Hermes behind, wizard-os#1485).
  try { window.addEventListener?.('wos:experience', () => { if (st?.hermes?.behind === true) popup(); }); } catch (_) {}
  window.WosSettings?.register({ id: 'updates', aliases: ['updates'], available: () => true, html: ctx => html(ctx), act: (ctx, el) => act(el, ctx) });
  // Wizard for Mac's own group, right under WizardOS (core/settings-view.js keeps it second). Never on a phone or in a
  // browser; inside the Mac app only once the app answered updates.status.
  if (mauMac()) {
    window.WosSettings?.register({ id: 'mac-app-updates', page: 'about', aliases: ['mac-app-updates', 'wizard-for-mac'],
      available: () => { if (!mau) void mauLoad(); return !!mau; }, html: ctx => mauHtml(ctx), act: (ctx, el) => mauTap(ctx, el) });
    const mt = typeof setInterval === 'function' ? setInterval(mauTick, 5e3) : 0;
    mt?.unref?.();
  }
  load();
  // Look again by itself so Home hears about a new release without a reload: every minute while an update runs,
  // otherwise every 10 minutes (the App Manager caches stable ~10 min), and whenever the page comes back into view.
  const IDLE = 10 * FRESH;
  // A Mac's Wizard looks every minute (the heads-up is 5 minutes; core/os-update-flow.js polls faster while updating).
  // An update waiting for Wizard's work looks every minute too, so the card and the 6-hour ask follow it, and so does
  // a restart waiting for the agent (draining), so the card goes back to "Updating…" when that wait ends.
  const tick = () => { if (!st || document.hidden) return; if (st.installing || st.draining === true || mac() || st.when_idle || st.hermes?.updating === true || Date.now() - at >= IDLE) load(true); };
  const timer = typeof setInterval === 'function' ? setInterval(tick, FRESH) : 0;
  timer?.unref?.();
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden && st && Date.now() - at >= FRESH) load(true); });
})();
