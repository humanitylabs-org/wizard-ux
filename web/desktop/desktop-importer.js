/* Wizard UX desktop shell › the Importer once beside the first chat (Miguel, 9 Dec 2026, wizard-ux issue 2656). The
 * Importer left onboarding (Mac setup and the Welcome): it is on the disk, pinned in the Apps column, and opens by itself
 * once per box, on the right of the chat, right after the owner's first message. Moved out of desktop.js and made
 * reliable for a fresh Wizard for Mac (Miguel, 9 Dec 2026: "100% reliable for every new user"):
 *   - Any owner send counts (core/outbox.js 'wizard:owner-send'): typed in the composer or the Welcome's Say hello,
 *     a voice reply, the orb, a suggested prompt, a new chat or a reply in setup's first chat. Never an orb take that
 *     is only being routed, a recording made elsewhere, or a send to another agent than the box's default one.
 *   - "A box with history never gets it": the box may hold at most one other chat of the owner's. Chats the box makes
 *     itself (scheduled jobs such as the Morning Report, the Tips thread, reminders, app and agent chats, background
 *     work, setup's wake-up check) are not the owner's history, and the chat just sent into is not counted either.
 *   - The box's chat list or app list not read yet when the message goes (a fresh window): it waits for both.
 *   - The Importer still installing or starting (listed without its page, the Store installing it, or its page not
 *     answering yet): it opens anyway, on its getting-ready page (core/app-getting-ready.html), which turns into the
 *     Importer once its page answers.
 *   - Once = the box's ui-preferences migration marker 'importer-beside-once', read before it opens and claimed only
 *     after the pane is on screen (a failed open tries again on the next message; no other device or reload opens it
 *     again once it showed). The claim is atomic on the box: two devices sending at the same moment may both open it,
 *     and the one whose claim loses closes its own pane again, so it stays open on one. After a close it comes back
 *     only from the Apps column.
 *   - The getting-ready page is watched from here, not from inside it (under the browser boundary an app window is an
 *     opaque sandbox that can read neither the shell nor the box): once the box lists the Importer's page and that page
 *     answers, the window goes to it and follows the registry again.
 *   - It never spins for good (wizard-ux issue 3467): an app that refuses this address (401/403), isn't installed or
 *     doesn't answer for a while gets its reason and one button on that page (Connect Tailscale, Install, Try again).
 *     The shell decides and acts; the page only shows the words it is sent and reports the tap. The watch goes on, so
 *     the app still opens by itself once its page answers.
 *   - Placed like a reply's link view (core/bound-view.js): the AI apps view's split (WosAppRail.openSplit), else the
 *     beside route, else a window beside the chat. Links waiting for a tap (wizard-ux issue 2131, on for everyone) is
 *     about a reply's links; this one first-run open is Miguel's own call and opens with it on (it once skipped there,
 *     and making that switch permanent removed this open altogether).
 * Loaded just before desktop.js, which calls it once with the names it reads. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.desktopParts = window.WizCore.desktopParts || {};
window.WizCore.desktopParts.importer = function ({ APP, C, closeWin, desktopVars, focusWin, LIVE, newWin, remount, save, winEl, wsOf }) {
  const ID = 'importer', MARKER = 'importer-beside-once', READY = 'core/app-getting-ready.html';
  const PREFS = '/wizard/v1/ui-preferences', SEED = PREFS + '/seed';
  // Chats the box makes by itself (agent-service: scheduler wizard_schedule_, onboarding wizard_tips_, app and agent
  // chats, cron deliveries such as the Morning Report), never the owner's history.
  const BOX_MADE = /^(?:cron_|wizard_(?:schedule|tips|app|agent)_)/;
  const ownerChat = s => !!s && typeof s.id === 'string' && !s.synthetic && !s.optimistic && !s.hidden && !s.background && !s.backgroundResult
    && s.source !== 'cron' && s.source !== 'wizard-setup' && !BOX_MADE.test(s.id);
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const log = s => { window.__importerOnceLog = (window.__importerOnceLog || []).concat(s).slice(-40); };
  let busy = false, done = false;
  const readyUrl = (to, id = ID, name = APP[id]?.name || 'Importer') => { const u = new URL(READY, location.href); u.searchParams.set('id', id); if (to) u.searchParams.set('to', to); u.searchParams.set('name', name); return u.pathname + u.search; };
  const isReady = u => typeof u === 'string' && u.includes(READY);
  const mine = (id = ID) => Object.values(desktopVars.W).find(x => x.app === 'frame' && x.appId === id && wsOf(x.id) >= 0) || null;
  const known = (id = ID) => !!listed(id) || installing(id);
  async function until(ok, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (ok()) return true; await nap(250); } return ok(); }
  // The app page's HTTP status, 0 when nothing answered.
  async function probe(url) {
    try { return (await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(5000) })).status; } catch (_) { return 0; }
  }
  const good = status => status >= 200 && status < 300;
  const answers = async url => good(await probe(url));
  const listed = id => APP[id] || (C.backendApps?.() || []).find(a => a?.id === id) || null;
  const installing = id => (C.installs?.list?.() || []).some(r => r?.id === id && r.state === 'installing');
  async function marked() {
    const r = await fetch(PREFS, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw new Error('preferences ' + r.status);
    return Object.hasOwn((await r.json())?.migrations || {}, MARKER);
  }
  const claim = () => fetch(SEED, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marker: MARKER, launcher: {} }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  // Open it on the right of the chat. With no page yet (or one that doesn't answer), the registry's record is lent the
  // getting-ready page for this one open, so every placement (the split, the beside route, a window) runs as for any app.
  // (An app's first open may wait on its setup check, core/app-setup.js gate, so the loan lasts until its window exists;
  // the window then keeps the getting-ready page as its own address, which a rebuilt registry can't take away.)
  async function place(url, id = ID, name = 'Importer') {
    const real = APP[id], lend = !real?.url || url !== real.url;
    const lent = lend ? { ...(real || (C.backendApps?.() || []).find(a => a?.id === id) || { id, name, kind: 'wizard' }), id, url } : null;
    if (lent) APP[id] = lent;
    try {
      if (!(window.WosAppRail?.state && window.WosAppRail.openSplit(id))) {
        let ran = false;
        const focus = desktopVars.ws[desktopVars.cur]?.focus, go = () => { ran = true; newWin({ app: 'frame', appId: id, ...(lend ? { url } : {}) }, {}); if (desktopVars.W[focus]) focusWin(focus, { scroll: false }); return true; };
        window.WosSkinHost?.routeOpen?.('beside', { url: '', app: id }, go);
        if (!ran && !mine(id)) go();
      }
      await until(() => mine(id), 6000);
    } finally {
      if (lent && APP[id] === lent) { if (real) APP[id] = real; else delete APP[id]; }
      const w = mine(id);
      if (lend && w) {
        if (!w.url || !w.title) { w.url ||= url; w.title ||= lent.name || name; save(); }   // its name, never the address, in its header
        const f = winEl(w.id)?.querySelector('iframe');
        if (f && !isReady(f.getAttribute('src') || '')) f.src = url;
      }
    }
  }
  /* ---- what the getting-ready page says (wizard-ux issue 3467) ---- */
  const SOURCE = 'wizard-getting-ready', SLOW = 90e3, REFUSED = [401, 403];
  const waits = new Map();   // app id -> what is known about its wait
  const waitOf = id => { if (!waits.has(id)) waits.set(id, { since: Date.now(), refused: 0, status: 0 }); return waits.get(id); };
  const frameOf = w => (w && winEl(w.id)?.querySelector('iframe')) || null;
  const nameOf = (id, w = mine(id)) => APP[id]?.name || (w && new URL(w.url, location.href).searchParams.get('name')) || id;
  const the = name => (name === 'Importer' ? 'the Importer' : name);
  // This Wizard's own Tailscale sign-in: the shared phone-connect (core/phone-connect.js), without its screen.
  let tailscale = null;
  const connect = () => (tailscale ||= window.WizPhoneConnect?.create?.({ onChange: () => { for (const id of waits.keys()) tell(id); } }) || null);
  const again = id => { Object.assign(waitOf(id), { since: Date.now(), refused: 0, failed: '' }); tell(id); waitOf(id).wake?.(); };

  /* This address opens the shell only: say what opens the rest. `why` is the sentence on what was refused. */
  function refusedView(id, name, why) {
    const c = connect(), v = c?.status === 'ok' ? c.view : null, retry = { action: 'Try again', act: () => again(id) };
    c?.refresh(1500);   // kept fresh for as long as this is what the page shows
    if (c?.status === 'loading') return {};
    const act = () => { void c.connect(); tell(id); };
    if (c?.starting) return { title: 'Connect Tailscale first', text: 'Starting Tailscale…', busy: true };
    if (v?.step === 'off') return { title: 'Connect Tailscale first', text: c.problem || `${why} This Wizard isn’t on Tailscale yet.`, action: c.problem ? 'Try again' : 'Connect Tailscale', act };
    if (v?.step === 'signin') return c.opened
      ? { title: 'Connect Tailscale first', text: `Sign in to Tailscale in your browser, then approve the new device ${v.device}.`, action: 'Open the sign-in page again', act }
      : { title: 'Connect Tailscale first', text: `${why} This Wizard isn’t signed in to Tailscale yet.`, action: 'Connect Tailscale', act };
    if (v?.step === 'https') return v.https
      ? { title: 'One more switch in Tailscale', text: 'Turn on HTTPS certificates, so your Wizard gets its own secure address.', action: 'Turn on HTTPS', act }
      : { title: 'Almost there', text: 'Setting up your Wizard’s secure address…', busy: true };
    if (c?.on && v.origin && v.origin !== location.origin) return { title: 'Tailscale is connected', text: `Open Wizard at its own address, ${new URL(v.origin).host}, to use ${the(name)}.`, action: 'Open Wizard there', act };
    if (/\.ts\.net$/.test(location.hostname)) return { title: `${name} can’t open here`, text: 'Your Wizard refused to open it on this device. Check that this device is signed in to Tailscale as this Wizard’s owner.', ...retry };
    return { title: 'Connect Tailscale first', text: `${why} On the computer running your Wizard, run “sudo tailscale up” and open the sign-in link it prints. Then run “wam links” and “wam store-data”, and open Wizard at its Tailscale address.`, ...retry };
  }
  // What the page shows now; {} = its own "is getting ready…".
  function viewOf(id) {
    const s = waitOf(id), name = nameOf(id), install = () => void installApp(id, name);
    if (s.installing || (!s.failed && installing(id))) return { title: `Installing ${the(name)}…`, text: 'It opens right here by itself when it’s done.', busy: true };
    if (s.failed) {
      const view = s.store ? refusedView(id, name, 'Installing needs the App Store, which opens only at your Wizard’s own private address.') : {};
      return view.title && view.action !== 'Try again' ? view : { title: view.title || `Couldn’t install ${the(name)}`, text: view.title ? view.text : s.failed, action: 'Try again', act: install };
    }
    if (s.missing) return { title: `${name} isn’t installed`, text: 'Install it from the App Store. It opens right here when it’s done.', action: `Install ${the(name)}`, act: install };
    const slow = Date.now() - s.since > SLOW, app = listed(id);
    // Running, and the box has no page for it at this address: the same reason as a refusal (welcome.js pageless).
    const pageless = slow && app && !app.url && (app.status == null || app.status === 'running');
    if (s.refused > 1 || pageless) return refusedView(id, name, `${name} opens only at your Wizard’s own private address.`);
    if (slow) return { title: `${name} is taking longer than usual`, text: s.status ? `It’s installed, but it isn’t answering (error ${s.status}).` : 'Your Wizard hasn’t opened it yet.', action: 'Try again', act: () => again(id) };
    return {};
  }
  function tell(id) {
    const w = mine(id); if (!w || !isReady(w.url)) return;
    const { act, ...view } = viewOf(id); waitOf(id).act = act;
    // '*': under the browser boundary the page's origin is opaque. Only the words above are sent.
    frameOf(w)?.contentWindow?.postMessage({ source: SOURCE, ...view }, '*');
  }
  addEventListener('message', e => {
    if (e.data?.source !== SOURCE || !e.source) return;
    const w = Object.values(desktopVars.W).find(x => x.app === 'frame' && isReady(x.url) && frameOf(x)?.contentWindow === e.source);
    if (!w) return;
    if (e.data.event === 'hello') tell(w.appId);
    else if (e.data.event === 'act') waits.get(w.appId)?.act?.();
  });
  async function installApp(id, name) {
    const s = waitOf(id); if (s.installing) return;
    Object.assign(s, { installing: true, failed: '', store: false }); tell(id);
    try {
      const base = new URL('./', document.baseURI), m = await import(new URL('store/store-install.js', base).href);
      const release = await m.listedRelease(id, { base }).catch(e => { s.store = true; throw e; });
      C.installs?.start?.({ id, job: release.id, name });   // the Apps column shows it, and a reload keeps following it
      await m.installRelease({ ...release, operation: 'install' }, { base });
      await C.refreshApps?.();
      s.missing = false;
      log('installed:' + id);
    } catch (e) {
      s.failed = String(e?.message || 'The install did not finish.');
      log('install-failed:' + id);
    } finally { Object.assign(s, { installing: false, since: Date.now() }); tell(id); s.wake?.(); }
  }
  // While its window shows the getting-ready page: the box's app list is read again now and then, and once it names the
  // app's page and that page answers, the window goes there. Until then the page is told what is in the way.
  const watching = new Set();
  async function watchReady(id = ID) {
    if (watching.has(id)) return; watching.add(id);
    const s = waitOf(id);
    try {
      for (let i = 0, last = 0; ; i++) {
        const w = mine(id); if (!w || !isReady(w.url)) return;
        if (!APP[id]?.url && Date.now() - last > 6000) {
          last = Date.now();
          // only a list read just now says an app isn't there (a failed read keeps the old one)
          const read = await Promise.resolve(C.refreshApps?.()).catch(() => false);
          if (read === true || known(id)) s.missing = !known(id);
        }
        const page = APP[id]?.url || new URL(w.url, location.href).searchParams.get('to') || '';
        if (page && !isReady(page) && !s.missing) {
          s.status = await probe(page);
          if (good(s.status)) {
            const f = frameOf(w);
            delete w.url; save();
            // The window is built again for the app's own page, not just pointed at it: its frame and app services were
            // made for the getting-ready page (another path, and under the browser boundary its own sandbox channel), so a
            // bare src swap left the app's own reads refused as outside its path, falling back to a sandboxed fetch the
            // box can't answer ("Load failed" in Feedback's step on a fresh Mac, Miguel, 15 Dec 2026).
            if (APP[id]?.url && remount?.(w.id)) { log('ready:' + id + ':remount'); return; }
            if (f) f.src = page;
            log('ready:' + id); return;
          }
          s.refused = REFUSED.includes(s.status) ? s.refused + 1 : 0;   // twice in a row: a route can blink while it is made
        }
        if (s.installing || installing(id)) s.since = Date.now();
        tell(id);
        await new Promise(r => { s.wake = r; setTimeout(r, i < 30 || s.refused > 1 ? 2000 : i < 400 ? 5000 : 15000); });
      }
    } finally { watching.delete(id); waits.delete(id); }
  }
  const onScreen = (id = ID) => { const w = mine(id), el = w && winEl(w.id); return !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 80; };
  async function once(d) {
    if (busy || done) return;
    busy = true;
    try {
      // a fresh window: the box's chats and its app list may not be read yet
      if (!await until(() => LIVE?.ok && Array.isArray(LIVE.sessions), 30000)) { log('no-chats'); return; }
      let t; await Promise.race([Promise.resolve(C.appsLoaded?.()).catch(() => {}), new Promise(r => { t = setTimeout(r, 20000); })]); clearTimeout(t);
      const others = LIVE.sessions.filter(s => ownerChat(s) && s.id !== d.sessionId);
      if (others.length > 1) { log('history:' + others.length); done = true; return; }
      if (!known()) { await Promise.resolve(C.refreshApps?.()).catch(() => {}); if (!known()) { log('not-installed'); return; } }
      if (await marked()) { log('marked'); done = true; return; }
      if (mine()) { log('already-open'); done = true; await claim(); return; }
      const page = APP[ID]?.url || '';
      const url = page && await answers(page) ? page : readyUrl(page);
      log('open:' + (url === page ? 'page' : 'getting-ready'));
      await place(url);
      if (!await until(onScreen, 8000)) { log('not-shown'); return; }
      if (isReady(mine()?.url)) watchReady();
      const j = await claim(); done = true; log('claimed:' + !!j?.seeded);
      // another device claimed it a moment before: it stays open there, this one closes its own again
      if (j && j.seeded === false) { const w = mine(); if (w) closeWin(w.id, true); log('lost-claim'); }
    } catch (e) { log('error:' + (e?.message || e)); }
    finally { busy = false; }
  }
  // Chat onboarding (Miguel, 10 Dec 2026): the Importer no longer opens by itself after the first message or beside
  // setup's first chat; it opens on the right only in the onboarding's Importer step (core/chat-onboarding.js), which
  // uses beside() below for each step's app. once() stays for that same placement rule set (tests).
  // beside(id): any installed app on the right of the chat, as a reply's link view would place it; still installing or
  // starting, its getting-ready page until it answers. Resolves true once its pane is on screen.
  async function beside(id, name, shellUrl) {
    try {
      // A shell page of its own (the chat onboarding's phone steps, web/phone/), placed like an app.
      if (typeof shellUrl === 'string' && shellUrl.startsWith('/')) {
        const w0 = mine(id);
        // already open (also hidden from the split): back beside the chat like an app's, not alone over it (wizard-ux issue 3166)
        if (w0 && window.WosAppRail?.state) { await place(shellUrl, id, name || id); return await until(() => onScreen(id), 8000); }
        if (w0) { focusWin(w0.id, { scroll: false }); return true; }
        // lent for the open only, so the window keeps the address and name itself (a rebuilt registry can't take them)
        if (APP[id]?.shellPage) delete APP[id];
        await place(shellUrl, id, name || id);
        return await until(() => onScreen(id), 8000);
      }
      if (!listed(id)) await Promise.resolve(C.refreshApps?.()).catch(() => {});
      if (!known(id)) log('beside:not-installed:' + id);   // its getting-ready page says so and offers the install
      const w = mine(id);
      if (w) { if (window.WosAppRail?.state) window.WosAppRail.openSplit(id); else focusWin(w.id, { scroll: false }); if (isReady(w.url)) watchReady(id); return true; }
      const page = APP[id]?.url || '';
      const url = page && await answers(page) ? page : readyUrl(page, id, name || APP[id]?.name || id);
      await place(url, id, name || APP[id]?.name || id);
      if (isReady(mine(id)?.url)) watchReady(id);
      return await until(() => onScreen(id), 8000);
    } catch (e) { log('beside:error:' + (e?.message || e)); return false; }
  }
  // a reload while an app is still getting ready
  setTimeout(() => { for (const w of Object.values(desktopVars.W)) if (w.app === 'frame' && isReady(w.url)) watchReady(w.appId); }, 3000);
  // The chat onboarding's one pane: a step's app is closed when the next step's opens (or at Finish).
  function closeBeside(id) {
    const w = mine(id); if (!w) return false;
    closeWin(w.id, true);
    return true;
  }
  // ready(id): its page answers now (a narrow window opens the app alone, else the getting-ready page).
  const ready = async id => !!APP[id]?.url && await answers(APP[id].url);
  return { once, beside, closeBeside, ready };
};
