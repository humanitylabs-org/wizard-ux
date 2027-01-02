/* Shared app platform host v1. Registry + live Window/document/path are the authority.
 * No generic RPC, parent-global proxy, guessed Back, or expiring safety holds. */
(() => {
  'use strict';
  if (window.WizAppServices) return;
  const VERSION = 1, ORIGIN = location.origin, frames = new Map();
  const OPS = new Set(['ready', 'share.text', 'share.file', 'share.wizard', 'voice.transcribe', 'lookup.explain', 'share.receive', 'share.targets', 'share.pending', 'share.ack', 'share.pick', 'capture.pending', 'capture.ack', 'update.hold', 'update.release', 'badge.set', 'titlebar.set', 'tabs.set', 'menu.set', 'chat.actions', 'orb.set', 'audio.duck', 'identity.info', 'identity.sign', 'identity.nip44_encrypt', 'identity.nip44_decrypt', 'shell.openCompanion', 'shell.closeCompanion', 'shell.postCompanion', 'shell.focusApp', 'access.allow']);
  let registry, available = null, serial = 0, rootArm = null;
  // Share receiving (docs/SHARE-SHEET.md): the share sheet hands its per-app ops here once, at shell load, before
  // any app frame exists; they are never on a global, so a frame reaches only its own app id's items.
  let shareOps = null;
  const claimShare = ops => { if (shareOps || !ops) return false; shareOps = ops; return true; };
  // WizardApp.share.pick (docs/SHARE-SHEET.md, switch wizard/quick-file-share): the shell's own picker of files from the
  // owner's AI chats and Wizard Files. The app never sees the lists; the one file the owner taps is handed to that
  // window as a pending share. `check` only says whether the picker is there.
  function pickShare(st, args, alive) {
    const F = window.WosFiles;
    if (!shareOps || !F?.canPick?.()) return false;
    if (args?.check === true) return true;
    const target = typeof args?.target === 'string' && args.target.length <= 160 ? args.target : null;
    return F.pick({ from: args?.from, place: file => alive() && shareOps.place(st.appId, { file }, target, { owner: st, alive }) });
  }
  const uid = () => 'as-' + (++serial) + '-' + Math.random().toString(36).slice(2);
  const fault = message => new Error(message);
  // Apps use the box's one configured transcriber; no microphone or provider credentials cross the frame.
  async function transcribeFile(file, opts = {}) {
    if (!file || !['[object Blob]', '[object File]'].includes(Object.prototype.toString.call(file)) || !file.size || file.size > 25 * 1024 * 1024) throw fault('Use an audio file up to 25 MB');
    if (opts.language != null && (typeof opts.language !== 'string' || !/^[a-zA-Z-]{0,35}$/.test(opts.language))) throw fault('Invalid transcription language');
    const config = window.WizConfig;
    await config?.ready;
    if (!config?.transcribe) return { unavailable: true };
    try { const result = await config.transcribe(file, { language: opts.language || '', prompt: config.voicePrompt?.() || '' }); return { text: String(result.text || '').trim() }; }
    catch (e) { if (e.code === 'no_voice') return { unavailable: true }; throw e; }
  }
  // Apps use the system Look up (core/lookup-pop.js -> Agent Service /wizard/v1/lookup/stream, wizard-agent-service
  // issue 885): only the words and their passage cross the frame; the owner's session and the model route stay here.
  // Two at a time per app, so a page cannot spend the owner's subscription in a loop.
  const lookupUse = new Map();
  async function lookupExplain(appId, args) {
    const q = args && typeof args === 'object' ? args : {};
    for (const k of ['text', 'before', 'after']) if (q[k] != null && (typeof q[k] !== 'string' || q[k].length > 4000)) throw fault('Invalid Ask AI text');
    if (!window.WosLookup?.explain) return { unavailable: true, reason: 'Ask AI is not available in this Wizard yet.' };
    const running = lookupUse.get(appId) || 0;
    if (running >= 2) return { unavailable: true, reason: 'Ask AI is busy with other questions. Tap Ask AI again in a moment.' };
    lookupUse.set(appId, running + 1);
    try { return await window.WosLookup.explain({ text: q.text, before: q.before, after: q.after }); }
    finally { const n = (lookupUse.get(appId) || 1) - 1; if (n) lookupUse.set(appId, n); else lookupUse.delete(appId); }
  }
  // Vault is an independent op group. Native uses the one device envelope, never an app-supplied appId.
  for (const op of ['vault.has', 'vault.seal', 'vault.open', 'vault.forget']) OPS.add(op);
  let vaultSeq = 0, vaultBound = null; const vaultWaits = new Map();
  function vaultPort() { const p = window.wizardVaultPort; if (!p?.postMessage) return null; if (vaultBound !== p) { vaultBound = p; p.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (_) { return; } const w = vaultWaits.get(m?.id); if (!w) return; vaultWaits.delete(m.id); clearTimeout(w.timer); m.ok ? w.resolve(m.result || {}) : w.reject(Object.assign(new Error(m.error || 'failed'), { code: m.error || 'failed' })); }; } return p; }
  // APK 0.10.8 exposes its own wizardVaultPort; 0.10.9+ answers vault.* on the shared device envelope (wizardDevicePort).
  async function deviceVaultCall(appId, method, extra) {
    try { return await window.WizCore.bridge.call('vault.' + method, { ...extra, appId }); }
    catch (e) { const code = e.message === 'unknown method' || e.message === 'unavailable' ? 'unavailable' : e.message || 'failed'; if (method === 'has' && code === 'unavailable') return { available: false, saved: false }; throw Object.assign(new Error(code), { code }); }
  }
  function vaultCall(appId, method, extra = {}) {
    if (!window.wizardVaultPort?.postMessage && window.wizardDevicePort?.postMessage && window.WizCore?.bridge?.call) return deviceVaultCall(appId, method, extra);
    const p = vaultPort(); if (!p) return Promise.resolve(method === 'has' ? { available: false, saved: false } : Promise.reject(Object.assign(new Error('unavailable'), { code: 'unavailable' })));
    const id = 'vault-' + (++vaultSeq);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { vaultWaits.delete(id); reject(Object.assign(new Error('timeout'), { code: 'timeout' })); }, 120000);
      vaultWaits.set(id, { resolve, reject, timer });
      try { p.postMessage(JSON.stringify({ ...extra, id, v: 1, appId, method })); } catch (e) { clearTimeout(timer); vaultWaits.delete(id); reject(e); }
    });
  }
  // A fingerprint prompt only for the app you are looking at (James, 27 Oct 2026: after a reload a background
  // app asked for a fingerprint over a different view). seal/open wait until the app is in front and has stayed there
  // briefly (a reload passes desks on screen on its way to where you were); after VAULT_WAIT_MS the app gets
  // code 'not_in_front' and simply asks again when opened.
  const VAULT_STEADY_MS = 600, VAULT_WAIT_MS = 60000;
  function inFront(st) {
    if (document.hidden) return false;
    try { return (st.isFront || st.isVisible || (() => false))() === true; } catch (_) { return false; }
  }
  // Already steadily in front (the usual tap on "Unlock with fingerprint"): no added wait.
  function steadyFront(st) {
    const now = Date.now();
    if (!inFront(st)) { st.frontSince = 0; return false; }
    st.frontSince ||= now; return now - st.frontSince >= VAULT_STEADY_MS;
  }
  // On the shell's shared 1 s tick (wizard-ux issue 2331; was its own 250 ms timer): whenInFront still checks every 150 ms
  // while a fingerprint prompt waits, so this only keeps frontSince warm.
  (window.WizCore?.tick?.every || ((ms, fn) => setInterval(fn, ms)))(1000, () => { for (const st of frames.values()) steadyFront(st); });
  function whenInFront(st, alive) {
    if (steadyFront(st)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t0 = Date.now(); let since = 0;
      const tick = () => {
        if (!alive()) return reject(Object.assign(new Error('closed'), { code: 'cancelled' }));
        const now = Date.now();
        if (inFront(st)) { since ||= now; if (now - since >= VAULT_STEADY_MS) return resolve(); } else since = 0;
        if (now - t0 > VAULT_WAIT_MS) return reject(Object.assign(new Error('not_in_front'), { code: 'not_in_front' }));
        setTimeout(tick, 150);
      };
      tick();
    });
  }
  function apps() { if (!registry) registry = [window.WizCore.apps('mobile'), window.WizCore.apps('desktop')]; return registry.flatMap(r => r.APPS); }
  function registered(st) {
    const a = apps().find(a => a.id === st.appId && a.kind !== 'native' && a.url);
    if (!a) return false;
    try { return new URL(a.url, ORIGIN).href === st.url.href; } catch (_) { return false; }
  }
  // A file entry grants its directory, not arbitrary adjacent paths or the origin root.
  function within(url, base) {
    if (url.origin !== base.origin) return false;
    if (/%(?:2f|5c|2e|25)/i.test(url.pathname)) return false;
    const root = base.pathname.endsWith('/') ? base.pathname : base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1);
    return root !== '/' ? url.pathname.startsWith(root) : url.pathname === base.pathname;
  }
  // The window's app path for its page's own links (browser boundary link.open): the same root within() grants.
  function appHome(base) { const p = base.pathname.endsWith('/') ? base.pathname : base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1); return p !== '/' ? p : ''; }
  function valid(st, doc) {
    if (!st || frames.get(st.frame) !== st || !st.frame.isConnected || !registered(st)) return false;
    try {
      const w = st.frame.contentWindow;
      return !!w && !st.frame.hasAttribute('srcdoc') && within(new URL(st.frame.src), st.url) && w.location.origin === ORIGIN && within(new URL(w.location.href), st.url) && (!doc || w.document === doc);
    } catch (_) { return false; } // off-origin resources fail closed: current path cannot be verified
  }
  // Browser owner boundary (wizard-os#133): a sandboxed app frame cannot be read, so it is verified by what the shell
  // itself controls: the registered element, still connected, its src inside the installed app's path, a document the
  // shell itself loaded there (navOk), and a ready answer on the frame's current boundary channel. Only window-local
  // services (badge, title bar) accept it.
  // navOk: the src attribute keeps the shell's URL when a page navigates its own frame (a link to another app, a
  // location change), and the new document can't be read. So a load counts only when the shell set src since the last
  // one; a self-navigated document gets no badge or title bar until the shell loads the window again.
  function trackNav(st) {
    st.navOk = true; st.navExpect = true;
    if (typeof MutationObserver !== 'function') return () => {}; // every real browser has it
    const mo = new MutationObserver(() => { st.navExpect = true; });
    mo.observe(st.frame, { attributes: true, attributeFilter: ['src'] });
    return () => mo.disconnect();
  }
  // The Store removed this window's app after the window opened (web/store/store-remove.js markRemoved, shell storage
  // `wos.app-removed.v1`): the window is still here until the app list refreshes, but it never writes the app's data
  // again, so the data the Store deleted stays deleted and a reinstall starts empty.
  function removedSince(st) {
    try { const at = JSON.parse(window.localStorage.getItem('wos.app-removed.v1') || '{}')?.[st.appId]?.at; return Number.isFinite(at) && at >= st.since; } catch (_) { return false; }
  }
  function boundaryLive(st) {
    if (!st || frames.get(st.frame) !== st || !st.frame.isConnected || !registered(st) || st.frame.hasAttribute('srcdoc') || st.navOk !== true) return false;
    if (window.WizBrowserBoundary?.ready?.(st.frame) !== true) return false;
    try { return within(new URL(st.frame.src), st.url); } catch (_) { return false; }
  }
  const live = (st, doc) => valid(st, doc) || boundaryLive(st);
  // wizard-ux issue 3047: a page that moves its own window to another page of its app (Claude's sign-in does
  // location.replace('claude-code/?connect=1')) got a document the shell did not load, so every service, its own
  // backend included, refused it and the page stayed blank. When such a document answers and says an address inside
  // the window's own app path, the shell loads that address itself, once, and the page it loaded is verified as usual.
  // The address is only a claim: a page elsewhere that names this app's path just gets this app's real page loaded.
  function reloadOwn(st) {
    if (!st?.boundaryNav || st.navOk !== false || frames.get(st.frame) !== st || !st.frame.isConnected || !registered(st) || st.frame.hasAttribute('srcdoc')) return false;
    const B = window.WizBrowserBoundary;
    let u; try { u = new URL(B?.said?.(st.frame) || '', ORIGIN); } catch (_) { return false; }
    if (u.origin !== ORIGIN || !/^https?:$/.test(u.protocol) || u.username || u.password || !within(u, st.url) || B.ownerRoute?.(u.href)) return false;
    st.navExpect = true;
    try { st.frame.contentWindow.location.replace(u.href); } catch (_) { st.frame.src = u.href; }
    return true;
  }
  function from(source) { return [...frames.values()].find(st => st.frame.contentWindow === source); }
  const changed = () => window.dispatchEvent(new CustomEvent('wizard:app-holds'));
  function reset(st) { window.WizBackgroundAudio?.duck?.(st, false); window.WizCompanionPane?.detach(st.frame); if (st.tools) setTools(st, null); if (st.tabs) setTabs(st, null); dropMenu(st); if (st.orb) setOrb(st, null); dropChatActions(st); for (const [token, pin] of conversationPins) if (pin.st === st) conversationPins.delete(token); for (const off of st.captureOffs || []) { try { off(); } catch (_) {} } st.captureOffs?.clear(); window.WizVoiceCall?.endFor?.(st.appId); st.holds.clear(); st.drafts?.clear(); st.messageHolds?.clear(); st.requests?.clear(); wsCloseAll(st); mediaRevoke(st); st.client = null; st.doc = null; st.pendingBack = null; changed(); }
  function reconcile() {
    for (const st of frames.values()) {
      if (st.tools && st.frame.isConnected && !barOf(st)?.querySelector(':scope > .wtools')) paintTools(st);
      if (!st.frame.isConnected || !registered(st)) { st.detach(); continue; }
      if (st.doc && !valid(st, st.doc)) reset(st);
    }
  }
  // Android Chrome places the Paste bubble of a framed field from the frame's geometry before the keyboard resized it,
  // so the first hold-to-paste in an app showed Paste at the top of the screen (or off it) until the app was reopened.
  // One extra layout of the app document after each frame resize puts it back on the caret. Same-origin frames only.
  function pasteRelayout(frame) {
    let win; try { win = frame.contentWindow; if (!win || win.__wosPasteRelayout || !win.document) return; win.__wosPasteRelayout = true; } catch (_) { return; }
    // Coalesced: several resizes before the next frame make one nudge, and the app's own min-height comes back.
    let pending = null;
    win.addEventListener('resize', () => {
      try {
        const b = win.document.body; if (!b || pending) return;
        pending = { b, was: b.style.minHeight }; b.style.minHeight = '1px';
        win.requestAnimationFrame(() => { const p = pending; pending = null; if (p) p.b.style.minHeight = p.was; });
      } catch (_) { pending = null; }
    });
  }
  function attach(frame, { appId, path, openThread, openContextDraft, isFront, isVisible, back, readingStorage } = {}) {
    frames.get(frame)?.detach();
    if (!frame || frame.tagName !== 'IFRAME' || !appId || !path) return () => {};
    let url; try { url = new URL(path, ORIGIN); } catch (_) { return () => {}; }
    const st = { frame, appId, url, openThread, openContextDraft, isVisible, isFront, back, doc: null, client: null, holds: new Map(), pendingBack: null, lastAlive: Date.now(), since: Date.now() };
    if (!registered(st)) return () => {};
    const load = () => { if (st.boundaryNav) { st.navOk = st.navExpect; st.navExpect = false; } if (st.doc && !valid(st, st.doc)) reset(st); try { if (rootArm) frame.contentWindow.document.addEventListener('pointerdown', rootArm, true); } catch (_) {} pasteRelayout(frame); cleanupLegacy(st).catch(() => {}); restoreReturn(st); stoppedCheck(st); };
    st.detach = () => { if (frames.get(frame) !== st) return; frames.delete(frame); frame.removeEventListener('load', load); reset(st); stoppedShow(st, false); if (st.badged) setBadge(st.appId, 0); };
    frames.set(frame, st); frame.addEventListener('load', load); pasteRelayout(frame);
    const detachReading = window.WizAppReadingPosition?.attach(frame, { appId, authorize: () => valid(st), ...(readingStorage ? { storage: readingStorage } : {}) });
    // Browser owner boundary (wizard-os#133): a sandboxed frame gets its Back/appearance/field channel. Every legacy
    // service below fails closed for it on its own (valid() cannot read an opaque document).
    const detachBoundary = window.WizBrowserBoundary?.enabled ? window.WizBrowserBoundary.attach(frame, { home: appHome(url) }) : null;
    const stopNav = detachBoundary ? (st.boundaryNav = true, trackNav(st)) : null;
    // A sandboxed document that answers on a new channel learns a pending shell update, as a connecting one does.
    const onBoundaryReady = () => { if (available && boundaryLive(st)) window.WizBrowserBoundary.notice(frame, 'update', { available }); reloadOwn(st); edgeTell(st); };
    if (detachBoundary) frame.addEventListener('wizard:boundary-ready', onBoundaryReady);
    const detachServices = st.detach;
    st.detach = () => { detachReading?.(); stopNav?.(); detachBoundary?.(); if (detachBoundary) frame.removeEventListener('wizard:boundary-ready', onBoundaryReady); detachServices(); queueSweep(); };
    // App scripts can run before the frame load event. Attach when mounting, not only on load.
    try { frame.contentWindow.WizardApp?.ready?.(); } catch (_) {}
    cleanupLegacy(st).catch(() => {});
    stoppedCheck(st, true);
    return st.detach;
  }
  /* A stopped app says so (wizard-ux issue 1464). With the app stopped, its address answers 502/503 with an empty
   * body (Tailscale Serve with nothing behind it), which showed as a blank white window. The box's own list says
   * `status: stopped` before the page loads; a same-origin page that loads blank (or opaque, under the browser
   * boundary) is asked once more. An owner edge's own "restarting" page (X-Wizard-Waiting) is left alone. */
  const DOWN = new Set([502, 503, 504]);
  const appName = st => apps().find(a => a.id === st.appId)?.name || st.appId;
  const listedStopped = st => apps().some(a => a.id === st.appId && a.status === 'stopped');
  function pageUrl(frame) {
    let href = ''; try { href = frame.contentWindow.location.href; } catch (_) {}
    if (!href || href === 'about:blank') href = frame.getAttribute?.('src') || frame.src || '';
    try { return new URL(href, ORIGIN); } catch (_) { return null; }
  }
  // 'opaque' when the page can't be read (browser boundary), else whether it loaded with nothing in it.
  function blankPage(frame) {
    try { const d = frame.contentDocument; if (!d) return 'opaque'; const b = d.body; return !b || (!b.childElementCount && !String(b.textContent || '').trim()); } catch (_) { return 'opaque'; }
  }
  async function answersDown(href) {
    if (typeof fetch !== 'function') return false;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, t = ctl && setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(href, { cache: 'no-store', credentials: 'same-origin', redirect: 'manual', headers: { Accept: 'text/html' }, ...(ctl ? { signal: ctl.signal } : {}) });
      try { r.body?.cancel?.(); } catch (_) {}
      return DOWN.has(r.status) && !r.headers?.get?.('x-wizard-waiting');
    } catch (_) { return false; } finally { if (t) clearTimeout(t); }
  }
  // Same-origin pages are asked (the box's list can be stale: a start does not rewrite it). Another origin can't be
  // asked, so its listed status decides until the owner taps Try again once in that window.
  async function stoppedCheck(st, early) {
    const frame = st.frame, check = st.stopCheck = (st.stopCheck || 0) + 1, u = pageUrl(frame);
    const listed = listedStopped(st) && !st.stopTried;
    let down = listed, blank = false;
    if (!early && u && u.origin === ORIGIN && within(u, st.url)) down = (blank = blankPage(frame)) ? await answersDown(u.href) : false;
    if (frames.get(frame) !== st || check !== st.stopCheck) return;
    if (down || !early) stoppedShow(st, down);
    if (down) st.stopReloaded = false;
    // The app came up between the empty answer and the check: load it again once, so no blank window is left.
    else if (blank === true && !st.stopReloaded) { st.stopReloaded = true; stoppedReload(st, u); }
  }
  function stoppedReload(st, u) {
    const frame = st.frame, href = u ? u.href : st.url.href;
    try { expectLoad(frame); frame.contentWindow.location.replace(href); } catch (_) { frame.src = href; }
  }
  const STOP_CSS = '.wos-app-stopped{position:absolute;inset:0;z-index:4;display:grid;place-content:center;justify-items:center;gap:10px;padding:0 24px;text-align:center;background:var(--bg,Canvas);color:var(--ink,CanvasText)}.wos-app-stopped h3{margin:0;font-size:1.1rem}.wos-app-stopped p{margin:0;max-width:32ch;color:var(--ink-2,GrayText);font-size:.9rem;line-height:1.45}.wos-app-stopped button{margin-top:6px;padding:.6em 1.2em;border-radius:999px;border:1px solid var(--line-2,currentColor);background:transparent;color:inherit;font:inherit;font-weight:650}';
  function stoppedShow(st, on) {
    const frame = st.frame, host = frame.parentElement;
    if (!on) { st.stopEl?.remove(); st.stopEl = null; return; }
    if (!host || typeof document === 'undefined' || !document.createElement) return;
    if (!document.getElementById('wos-app-stopped-css')) { const s = document.createElement('style'); s.id = 'wos-app-stopped-css'; s.textContent = STOP_CSS; document.head?.appendChild(s); }
    if (st.stopEl?.isConnected) return;
    const el = document.createElement('div'); el.className = 'wos-app-stopped'; el.setAttribute('role', 'status');
    const h = document.createElement('h3'), p = document.createElement('p'), b = document.createElement('button');
    h.textContent = appName(st) + ' is stopped.'; p.textContent = 'Tap Start to start it again.';
    b.type = 'button'; b.textContent = 'Start';
    b.addEventListener('click', () => stoppedStart(st, el, p, b));
    el.append(h, p, b); host.appendChild(el); st.stopEl = el;
  }
  /* Start from the stopped page (wizard-ux issue 1475): the agent has no tool that starts an app, so the page starts it
   * itself through the App Manager's owner route (wizard-app-manager#716, same owner gate as Store Update):
   * POST store-install/_start/<app> {} -> 202 job, then GET the same address until `running` or `failed`. An App
   * Manager without the route answers 400 "bad app id" or 404 "not found": the owner updates WizardOS first. */
  const START_API = (() => {
    try { const src = globalThis.document?.currentScript?.src; if (src) return new URL('../store-install/_start/', src).href; } catch (_) {}
    return ORIGIN + '/wizard-os-home/store-install/_start/';
  })();
  const START_WAIT_MS = 180000, UP_WAIT_MS = 45000;
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const oneLine = (e, fallback) => String(e || '').split('\n')[0].trim().slice(0, 240) || fallback;
  async function startAsk(id, post) {
    // Each request is bounded, so a box that takes the connection but never answers can't leave "Starting…" forever.
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, t = ctl && setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetch(START_API + encodeURIComponent(id), { credentials: 'same-origin', cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}),
        ...(post ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: '{}' } : {}) });
      let j = null; try { j = await res.json(); } catch (_) {}
      return { status: res.status, j: j && typeof j === 'object' ? j : {} };
    } finally { if (t) clearTimeout(t); }
  }
  // {ok: true} | {old: true} (App Manager without the route) | {error: '<one line>'}
  async function startApp(id) {
    if (typeof fetch !== 'function') return { error: 'This device cannot start apps.' };
    try {
      let { status, j } = await startAsk(id, true), polls = 0, reposted = false;
      const until = Date.now() + START_WAIT_MS;
      for (;;) {
        if (j.state === 'running') return { ok: true };
        if (j.state === 'failed') return { error: oneLine(j.error, 'It did not start.') };
        if (status === 400 && j.error === 'bad app id') return { old: true };
        if (status === 404 && !/not installed/i.test(j.error || '')) {
          if (polls && !reposted) { reposted = true; ({ status, j } = await startAsk(id, true)); continue; } // the App Manager restarted mid-start
          return { old: true };
        }
        if (status === 405) return { old: true };
        if (status < 200 || status > 299 || j.state !== 'starting') return { error: oneLine(j.error, 'Your Wizard answered ' + status + '.') };
        if (Date.now() > until) return { error: 'It is taking a long time to start.' };
        await nap(polls++ ? 1500 : 600);
        ({ status, j } = await startAsk(id, false));
      }
    } catch (_) { return { error: 'Could not reach your Wizard.' }; }
  }
  async function stoppedStart(st, el, p, b) {
    if (b.disabled) return;
    const frame = st.frame, alive = () => frames.get(frame) === st && st.stopEl === el;
    b.disabled = true; b.textContent = 'Starting…'; p.textContent = 'Starting ' + appName(st) + '…';
    const r = await startApp(st.appId);
    if (!alive()) return;
    if (r.ok) {
      // Running for the App Manager can come a moment before the app answers: wait for its address, then load it.
      const u = pageUrl(frame), until = Date.now() + UP_WAIT_MS;
      if (u && u.origin === ORIGIN && within(u, st.url)) while (Date.now() < until && await answersDown(u.href)) { await nap(1500); if (!alive()) return; }
      try { await window.WizCore?.refreshApps?.(); } catch (_) {}
      if (!alive()) return;
      st.stopTried = true; stoppedShow(st, false);
      stoppedReload(st, pageUrl(frame));
      return;
    }
    b.disabled = false;
    if (r.old) { b.textContent = 'Start'; p.textContent = 'Update WizardOS in Settings, then tap Start.'; return; }
    b.textContent = 'Retry'; p.textContent = 'Could not start ' + appName(st) + ': ' + r.error;
  }
  /* Agent access under the browser boundary (wizard-ux issue 1668, on for everyone): Connected
   * accounts' Agent access screen shows and sets which agents may use an account app (the owner's agent.json ticks,
   * wizard-os spec/PERMISSIONS.md). A sandboxed page's own owner call carries no shell token, so the shell makes it:
   * GET / PUT /wizard/v1/apps/<id>/agents, the same routes the App Manager's Connections page uses (core/agents.js).
   * Only the installed Connected accounts app asks, only for the apps that hold accounts (ACCESS_APPS, the list on its
   * screen), only while its window is on screen, and a change only right after a real tap in that window. Nothing is
   * kept here; only the ticks cross back (browser-boundary.js accessShape). */
  const ACCESS_ASKERS = ['connected-accounts', 'wizard-connectors'];
  const ACCESS_APPS = new Set(['connected-accounts', 'wizard-google', 'wizard-microsoft', 'messenger', 'wizard-mail', 'money', 'wizard-health',
    'wizard-apple-health', 'wizard-fitbit', 'wizard-oura', 'wizard-whoop', 'wizard-withings']);
  const ACCESS_AGENT = /^[a-z0-9][a-z0-9._-]{0,63}$/;
  async function agentAccess(st, method, args, ctx) {
    if (!apps().some(a => a.id === st.appId && a.source === 'apps.json' && ACCESS_ASKERS.includes(a.id))) throw fault('Only Connected accounts may ask');
    if (document.hidden || st?.isVisible?.() !== true) throw fault('Open the app first');
    const app = typeof args?.app === 'string' ? args.app : '';
    if (!ACCESS_APPS.has(app)) throw fault('Not an app that holds accounts');
    let body = null;
    if (method === 'agents.set') {
      if (ctx?.tapped !== true) throw fault('Changing agent access needs a tap in the app');
      const ids = args?.agents;
      if (!Array.isArray(ids) || ids.length > 64 || !ids.every(x => typeof x === 'string' && ACCESS_AGENT.test(x))) throw fault('Invalid agent list');
      body = JSON.stringify({ agents: [...new Set(ids)] });
    }
    const headers = body ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' };
    const r = await fetch('/wizard/v1/apps/' + encodeURIComponent(app) + '/agents', { method: body ? 'PUT' : 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers, ...(body ? { body } : {}) });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (r.status === 404 && j?.error === 'app_not_found') return { access: { state: 'absent' } };
    if (!r.ok || !Array.isArray(j?.agents)) throw fault(typeof j?.error === 'string' && /^[a-z0-9_]{1,64}$/.test(j.error) ? j.error : 'request_failed');
    return { access: { state: 'ok', agents: j.agents } };
  }
  /* Allow, inside the asking app (wizard-social issue 11): an app that asked an account app for access (the Google
   * app's per-operation requests) gets Wizard's own sheet over its window instead of a trip to that app and back.
   * Wizard reads the requests and records the answer on that app's owner route (X-Wizard-App-Access, like Connected
   * accounts' /api/panel/agent-access), always for the verified window's own app id, never one the page names. Only
   * right after a real tap in that window, and the Allow tap is on Wizard's own sheet, out of the app's reach. The app
   * only learns one word: allowed, not_now, nothing_waiting or unavailable. */
  const ALLOW_FROM = { 'wizard-google': 'api/panel/requests' };
  const allowEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let allowOpen = null;
  async function allowAccess(st, args, tapped, alive = () => valid(st)) {
    if (tapped !== true) throw fault('Allow needs a tap in the app');
    if (document.hidden || st?.isVisible?.() !== true) throw fault('Open the app first');
    const app = typeof args?.app === 'string' ? args.app : '';
    const holder = ALLOW_FROM[app] && apps().find(a => a.id === app && a.kind !== 'native' && a.url);
    if (!holder || allowOpen) return 'unavailable';
    allowOpen = 'asking'; // one at a time from the first await on: a second call from the same tap gets 'unavailable'
    try { return await allowAsk(st, app, holder, alive); } finally { if (allowOpen === 'asking') allowOpen = null; }
  }
  async function allowAsk(st, app, holder, alive) {
    let route; try { route = new URL(ALLOW_FROM[app], new URL(String(holder.url).replace(/\/?$/, '/'), ORIGIN)); } catch (_) { return 'unavailable'; }
    if (route.origin !== ORIGIN) return 'unavailable';
    // Deciding needs the account app's own owner session and its CSRF token, as its own Approve does: Wizard opens one
    // on that app's /api/session just before the decision (the app frame never sees it).
    const session = async () => {
      const r = await fetch(new URL('api/session', route.href.replace(/api\/panel\/requests$/, '')).href, { method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Wizard-Request': 'bootstrap' }, body: '{}' });
      let j = null; try { j = await r.json(); } catch (_) {}
      if (!r.ok || typeof j?.csrf !== 'string') throw fault('request_failed');
      return j.csrf;
    };
    const call = async (url, body, csrf) => {
      const headers = { Accept: 'application/json', 'X-Wizard-App-Access': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) };
      const r = await fetch(url, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers, ...(body ? { body: JSON.stringify(body) } : {}) });
      let j = null; try { j = await r.json(); } catch (_) {}
      if (!r.ok || !Array.isArray(j?.requests)) throw fault('request_failed');
      return j;
    };
    let doc; try { doc = await call(route.href + '?app=' + encodeURIComponent(st.appId)); } catch (_) { return 'unavailable'; }
    const req = doc.requests[0];
    if (!req || typeof req.id !== 'string') return 'nothing_waiting';
    const answer = await allowSheet(st, String(doc.name || holder.name || app), req, Array.isArray(doc.accounts) ? doc.accounts : []);
    if (!answer || !alive()) return 'not_now'; // the same window still shows this app (boundary: boundaryLive)
    await call(route.href + '/' + encodeURIComponent(req.id), { app: st.appId, approve: true, ...(answer.account ? { account: answer.account } : {}) }, await session());
    return 'allowed';
  }
  // Wizard's own sheet over the app: what the app asks for in the account app's own words, which account, Allow or Not now.
  function allowSheet(st, holderName, req, accounts) {
    return new Promise(resolve => {
      const d = document.createElement('dialog'), id = 'wos-allow-' + Math.random().toString(36).slice(2, 8);
      d.className = 'wz-sheet wos-allow-sheet'; d.setAttribute('aria-labelledby', id);
      const ops = (Array.isArray(req.operations) ? req.operations : []).slice(0, 12);
      const choose = !req.account && accounts.length > 1;
      d.innerHTML = `<h2 id="${id}">Allow ${allowEsc(appName(st))}?</h2><p>${allowEsc(appName(st))} asks ${allowEsc(holderName)} to:</p>`
        + `<ul>${ops.map(o => `<li>${allowEsc(o.label || o.id)}</li>`).join('')}</ul>`
        + (typeof req.reason === 'string' && req.reason ? `<p class="wos-allow-why">“${allowEsc(req.reason.slice(0, 200))}”</p>` : '')
        + (choose ? `<fieldset class="wos-allow-accounts"><legend>Account</legend>${accounts.slice(0, 8).map((a, i) => `<label><input type="radio" name="wos-allow-account" value="${allowEsc(a.id)}"${i ? '' : ' checked'}> ${allowEsc(a.email || a.id)}</label>`).join('')}</fieldset>`
          : accounts.length === 1 ? `<p class="wos-allow-why">${allowEsc(accounts[0].email || '')}</p>` : '')
        + `<p class="wos-allow-why">You can take it back in ${allowEsc(holderName)} at any time.</p>`
        + `<div class="wz-actions"><button type="button" class="wz-button dismiss" data-allow-no>Not now</button><button type="button" class="wz-button" data-allow-yes>Allow</button></div>`;
      document.body.appendChild(d);
      let chose = null;
      d.addEventListener('click', e => {
        if (e.target.closest('[data-allow-yes]')) chose = { account: choose ? d.querySelector('input[name="wos-allow-account"]:checked')?.value : null };
        else if (!e.target.closest('[data-allow-no]')) return;
        d.close();
      });
      d.addEventListener('close', () => { if (allowOpen === d) allowOpen = null; d.remove(); resolve(chose); });
      allowOpen = d;
      if (window.WzSheet?.open) window.WzSheet.open(d); else d.showModal();
    });
  }
  // App badge: an installed app's own unread count on its desk mark / bar badge (same slot Notifications uses).
  // Keyed by the verified frame's app id, so an app can only badge itself; shell-owned counts are not writable.
  const SHELL_COUNTS = new Set(['wizard', 'notifications']);
  function setBadge(appId, n, plus) {
    if (SHELL_COUNTS.has(appId) || String(appId).startsWith('agent:')) throw fault('Badge unavailable');
    n = Number(n); window.WizCore?.workspaceNav?.setCount(appId, Number.isFinite(n) ? Math.min(999, Math.max(0, Math.floor(n))) : 0, plus === true);
  }
  /* Title-bar tools: a hosted app may put a few controls (older/newer, a picker, a same-app link) into its own
   * window bar instead of drawing a toolbar of its own, so its content keeps the screen. The shell renders them
   * from validated data (never app markup); taps go back to that verified document only. */
  /* Icon names are a fixed set (stroke paths on a 24 grid); `dot: true` adds a small attention dot (e.g. an account
   * that needs reconnecting). On phones each icon tool keeps a 44px tap target whatever size the skin draws it. */
  /* `glyph` names a newer icon, `icon` the one to draw on a shell that does not have it yet. */
  const TOOL_ICONS = { prev: 'm15 5-7 7 7 7', next: 'm9 5 7 7-7 7',
    search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM16 16l5 5',
    more: 'M5 12h.5M11.75 12h.5M18.5 12h.5',   // ⋯ (wizard-os issue 1205: an app's other actions behind one button)
    compose: 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z', // New message (wizard-ux issue 2544)
    tagplus: 'M12 20 4 12V4h8l7 7M8 8v.01M17.25 14.5V20M14.5 17.25H20', // Add chats to a label (wizard-messenger issue 996)
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2h-2z',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' };
  const barOf = st => st.frame.closest('.win')?.querySelector(':scope > .wbar') || null;
  function cleanTools(st, list, base) {
    if (list == null) return null;
    if (!Array.isArray(list) || list.length > 6) throw fault('Use up to 6 title-bar tools');
    const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    return list.map(x => {
      if (!x || !/^[a-z0-9-]{1,32}$/.test(x.id || '') || x.id === TAB_TOOL || x.id === TAB_HOLD_TOOL || x.id === MENU_TOOL || !['button', 'select', 'link'].includes(x.kind)) throw fault('Invalid title-bar tool');
      const o = { id: x.id, kind: x.kind, label: str(x.label, 60) || x.id, text: str(x.text, 16), icon: [x.glyph, x.icon].find(i => TOOL_ICONS[i]) || '', disabled: x.disabled === true, dot: x.dot === true };
      if (x.kind === 'select') {
        if (!Array.isArray(x.options) || x.options.length > 500) throw fault('Invalid picker options');
        o.options = x.options.map(p => ({ value: str(p?.value, 64), label: str(p?.label, 60) })); o.value = str(x.value, 64);
      }
      if (x.kind === 'link') {
        let u = null; try { u = new URL(String(x.href || ''), base || st.doc?.location?.href || st.url.href); } catch (_) {}
        if (!u || !within(u, st.url)) throw fault('Title-bar links stay inside the app');
        o.href = u.href;
      }
      return o;
    });
  }
  function paintTools(st) {
    const bar = barOf(st); if (!bar) return false;
    let box = bar.querySelector(':scope > .wtools');
    if (!st.tools?.length) { box?.remove(); bar.classList.remove('has-tools'); return true; }
    if (!box) {
      box = document.createElement('span'); box.className = 'wtools';
      bar.insertBefore(box, [...bar.children].find(c => c.matches('button, .wb, .wpin, .wroute-slot')) || null);
    }
    renderTools(st.frame, box);
    bar.classList.add('has-tools');
    return true;
  }
  // Both desktop renderers use the same validated model and verified-document
  // dispatch. A layout-owned slot is not a clone of Classic's titlebar.
  const toolSlots = new WeakMap();
  /* One app frame (wizard-ux issue 2544, on for everyone): the header's actions sit in two
   * fixed places at its right, so switching apps never moves them. Search (the tool with the search icon) always takes
   * the left place, the app's one other action (with an icon) the right place; more than one other action, or one with
   * only a word, share one ⋯ More button there (core/context-menu.js lists them). An app with only Search leaves the right place empty. The places
   * themselves are drawn by core/app-title-frame.css (data-slot). */
  const isSearch = x => x.kind === 'button' && (x.icon === 'search' || x.id === 'search');
  /* The frame's icons are one set drawn to one ink box: Agents' header glyphs (core/chats-sent.js TB_FIND_SVG, TB_FILT_SVG,
   * TB_MORE_SVG) fill 4..20 of the 24 grid, about 15 px of ink at 20 px with a 1.5 px line, so every glyph the frame can
   * draw fills that same box with that same line, whichever app gave it and whichever place it sits in: Search is Agents'
   * magnifier, More Agents' three dots (pulled into the box), New message a lone pencil with the magnifier's ink (the boxed pencil drew 17.5 px
   * with twice the ink), and a glyph drawn bigger on the 24 grid is scaled into the box (`k`) with its line kept. A glyph
   * not listed here (prev, next, qr) already fits the box. tests/app-frame.test.mjs measures every one. */
  const FRAME_ICONS = { search: { d: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5' },
    more: { d: 'M4 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M17 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0' },
    compose: { d: 'M4 20l1-4.5L15.7 4.8a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19zM13.8 6.7l3.5 3.5' },
    settings: { d: TOOL_ICONS.settings, k: 0.72 } };
  const FRAME_LINE = 1.8; // in 24-grid units at 20 px: Agents' 1.5 px line
  function frameGlyph(name) {
    const g = FRAME_ICONS[name] || { d: TOOL_ICONS[name] };
    const fit = g.k ? ` transform="translate(12 12) scale(${g.k}) translate(-12 -12)" stroke-width="${+(FRAME_LINE / g.k).toFixed(2)}"` : '';
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path${fit} d="${g.d}"/></svg>`;
  }
  function frameSlots(tools) {
    // A place holds one icon: a lone action with no icon (a word, a picker) goes under More too.
    const search = tools.find(isSearch) || null, rest = tools.filter(x => x !== search);
    const action = rest.length === 1 && rest[0].icon && rest[0].kind !== 'select' ? rest[0] : null;
    return { search, action, more: action ? [] : rest };
  }
  function moreMenu(box, anchor) {
    const held = toolSlots.get(box), tools = held?.owner?.tools || [];
    // A picker lists its choices (the current one marked); a link opens as its own row would; a button is its tap.
    const items = frameSlots(tools).more.filter(x => !x.disabled).flatMap(x => x.kind === 'select'
      ? x.options.map(o => ({ label: `${x.label}: ${o.label}${o.value === x.value ? ' ✓' : ''}`, action: () => dispatchTool(box, x.id, o.value) }))
      : [{ label: x.label, action: () => { if (x.kind === 'link') { const a = box.querySelector(`a[data-tool="${CSS.escape(x.id)}"]`); a?.click(); } else dispatchTool(box, x.id); } }]);
    if (!items.length || !window.WosContextMenu?.open) return false;
    window.WosContextMenu.open({ anchor, label: 'More', items });
    return true;
  }
  function renderTools(frame, box) {
    const st = frames.get(frame), owner = st && live(st, st.doc) ? st : null;
    if (!toolSlots.has(box)) {
      toolSlots.set(box, { owner: null, key: '' });
      // Own the gesture: a tap here is never a title-bar double tap, a drag or a window action.
      for (const ev of ['pointerdown', 'dblclick']) box.addEventListener(ev, e => e.stopPropagation());
      box.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button[data-tool]'); if (b && !b.disabled) { if (b.dataset.tool === '__more') moreMenu(box, b); else dispatchTool(box, b.dataset.tool); } });
      box.addEventListener('change', e => { const s = e.target.closest('select[data-tool]'); if (s) dispatchTool(box, s.dataset.tool, s.value); });
    }
    const state = toolSlots.get(box), tools = owner?.tools || [], key = JSON.stringify(tools);
    if (state.owner === owner && state.doc === owner?.doc && state.key === key) return !!tools.length;
    state.owner = owner; state.doc = owner?.doc; state.key = key; box.replaceChildren();
    const slots = frameSlots(tools);
    box.classList.add('wtools-frame');
    box.classList[slots.action || slots.more.length ? 'add' : 'remove']('has-action');
    for (const x of tools) {
      let el;
      if (x.kind === 'select') {
        el = document.createElement('select'); el.className = 'wtool wtool-pick';
        for (const p of x.options) { const op = document.createElement('option'); op.value = p.value; op.textContent = p.label; el.append(op); }
        el.value = x.value;
      } else {
        el = document.createElement(x.kind === 'link' ? 'a' : 'button'); el.className = 'wtool';
        if (x.kind === 'link') { el.href = x.href; el.target = '_blank'; el.rel = 'noopener'; } else el.type = 'button';
        if (x.icon) { el.classList.add('wtool-ic'); el.innerHTML = frameGlyph(x.icon); }
        else el.textContent = x.text || x.label;
        if (x.dot) el.classList.add('wtool-dot');
        if (x.disabled) { if (x.kind === 'link') el.setAttribute('aria-disabled', 'true'); else el.disabled = true; }
      }
      el.dataset.tool = x.id; el.dataset.wact = 'tool'; el.setAttribute('aria-label', x.label); el.title = x.label;
      if (x === slots.search) el.dataset.slot = 'search';
      else if (x === slots.action) el.dataset.slot = 'action';
      else el.hidden = true; // under More (a link stays in the row, hidden, so More can follow it)
      box.append(el);
    }
    if (slots.more.length) {
      const m = document.createElement('button'); m.type = 'button'; m.className = 'wtool wtool-ic wtool-more';
      m.innerHTML = frameGlyph('more');
      if (slots.more.some(x => x.dot)) m.classList.add('wtool-dot');
      m.dataset.tool = '__more'; m.dataset.wact = 'tool'; m.dataset.slot = 'action'; m.setAttribute('aria-label', 'More'); m.title = 'More'; m.setAttribute('aria-haspopup', 'menu');
      box.append(m);
    }
    return !!tools.length;
  }
  function dispatchTool(box, id, value) {
    const held = toolSlots.get(box), st = held?.owner;
    if (!st || !live(st, held.doc)) return false;
    const tool = st.tools?.find(x => x.id === id);
    if (!tool || tool.disabled || (value === undefined ? tool.kind !== 'button' : tool.kind !== 'select' || !tool.options.some(o => o.value === value))) return false;
    if (!valid(st, held.doc)) return window.WizBrowserBoundary.tool(st.frame, id, value);
    try { st.frame.contentWindow.postMessage({ type: 'wizard:app:tool', version: VERSION, id, value }, ORIGIN); return true; } catch (_) { return false; }
  }
  /* An app's quick actions for a new chat over its window (wizard-ux issue 2629, on for everyone): WizardApp.chat.
   * setActions([{ label, prompt }]) hands Wizard up to 4, in order; core/chats-status.js draws them (and nothing
   * else) on a new, empty chat opened over that app, and a tap sends the prompt there. Kept per app id while the
   * declaring page lives; null or [] takes them away. Resolves true. */
  const chatActs = new Map(); // appId -> { st, list }
  // An open new chat over the app draws the row again (core/chats.js), so it always shows what the app declares now.
  const chatActsChanged = appId => { try { window.dispatchEvent(new CustomEvent('wizard:app-chat-actions', { detail: { appId } })); } catch (_) {} };
  function setChatActions(st, list) {
    if (list == null || (Array.isArray(list) && !list.length)) { if (chatActs.delete(st.appId)) chatActsChanged(st.appId); return true; }
    if (!Array.isArray(list) || list.length > 4) throw fault('Use up to 4 chat actions');
    const clean = list.map(x => {
      const label = typeof x?.label === 'string' ? x.label.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
      const prompt = typeof x?.prompt === 'string' ? x.prompt.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim() : '';
      if (!label || [...label].length > 40 || !prompt || prompt.length > 2000) throw fault('Invalid chat action');
      return Object.freeze({ label, prompt });
    });
    chatActs.set(st.appId, { st, list: Object.freeze(clean) }); chatActsChanged(st.appId);
    return true;
  }
  const dropChatActions = st => { if (chatActs.get(st.appId)?.st === st) { chatActs.delete(st.appId); chatActsChanged(st.appId); } };
  const chatActions = appId => (typeof appId === 'string' && chatActs.get(appId)?.list) || [];
  /* App orb claims: one fixed icon set, a short label, the app's own registry colour. The shell decides when it shows. */
  const ORB_ICONS = new Set(['plus', 'mic', 'record', 'stop', 'send', 'search', 'edit']);
  let orbShown = () => false;
  function setOrb(st, spec) {
    const icon = spec && ORB_ICONS.has(spec.icon) ? spec.icon : null;
    const next = icon ? { icon, label: String(spec.label || '').replace(/[\x00-\x1f]/g, '').slice(0, 40) } : null;
    if (JSON.stringify(next) === JSON.stringify(st.orb || null)) return orbShown(st.frame);
    st.orb = next; window.dispatchEvent(new CustomEvent('wizard:app-orb', { detail: { appId: st.appId } }));
    return orbShown(st.frame);
  }
  function orbOf(frame) {
    const st = frames.get(frame); if (!st?.orb || !valid(st, st.doc)) return null;
    const a = apps().find(x => x.id === st.appId);
    return Object.freeze({ appId: st.appId, name: a?.name || st.appId, icon: st.orb.icon, label: st.orb.label || a?.name || st.appId, colors: Array.isArray(a?.colors) ? a.colors.slice(0, 2) : (a?.g || []) });
  }
  function orbTap(frame) {
    const st = frames.get(frame); if (!st?.orb || !valid(st, st.doc)) return false;
    try { st.frame.contentWindow.postMessage({ type: 'wizard:app:orb', version: VERSION }, ORIGIN); return true; } catch (_) { return false; }
  }
  /* An app may pass {own: true} instead of a list to ask for its own header (wizard-messenger issue 640). The one app
   * frame (wizard-ux issue 2544, on for everyone) always refuses it (setTools below): the shell's header is the only one.
   * This breaks no caller: Messenger, the one app that asks, has had issue 640 on for everyone with no switch since
   * its switch-default, and its static/unified.js wantOwnHead() never asks while html[data-wz-frame] is set (it hands
   * Search and New message to the frame instead); in an edge-to-edge window (no frame, no shell header) a refusal
   * leaves its own top bar as it is, the same as an older Wizard. The desktop keeps its title bar either way. */
  const ownHead = list => !!list && typeof list === 'object' && !Array.isArray(list) && list.own === true && Object.keys(list).length === 1;
  function setTools(st, list, base) {
    // One app frame (wizard-ux issue 2544, on for everyone): the shell's header is the only one, so an own-header
    // request clears the app's tools and resolves false; it never gets its own header.
    if (ownHead(list)) { st.tools = []; paintTools(st); window.dispatchEvent(new CustomEvent('wizard:app-tools')); return false; }
    st.tools = cleanTools(st, list, base);
    const shown = paintTools(st); window.dispatchEvent(new CustomEvent('wizard:app-tools')); return shown;
  }
  /* An app's own tabs in the one app frame (wizard-ux issue 2544): WizardApp.tabs.set([{ id,
   * label, count?, on?, menu? }]) hands them to Wizard, which draws them in the one shared bar Agents' Inbox · Sent use
   * (core/phone-sections.css .ch-pdock/.ch-pbar: the same 36 px bar, the same place above the phone bar, worked out
   * once by the shell, never by the app). A tap comes back on the title-bar channel as the tool `--tab` with the tab's id
   * as its value (app-client.js hands it to the tabs callback; cleanTools refuses `--tab` as an app's own tool id). Resolves true while Wizard shows them: on the phone, in a
   * window or on the app's own icon; otherwise false and the app keeps its own. null takes them away.
   * wizard-messenger issue 818: a tab with `hold: true` also reports a hold (a touch long-press, a right-click, or the
   * Menu key / Shift+F10 on the focused tab) as the tool `--tab-hold` with the tab's id, so the app can open that tab's
   * own menu; the hold never counts as a tap. Tabs without it behave exactly as before. wizard-messenger issue 828:
   * the hold also carries `rect` ({ x, y, width, height }: the held pill in the frame's CSS pixels). */
  const TAB_TOOL = '--tab', TAB_HOLD_TOOL = '--tab-hold', TAB_HOLD_MS = 450;
  function cleanTabs(list) {
    if (list == null) return null;
    if (!Array.isArray(list) || list.length > 5) throw fault('Use up to 5 tabs');
    return list.map(x => {
      if (!x || !/^[a-z0-9-]{1,24}$/.test(x.id || '')) throw fault('Invalid tab');
      const label = typeof x.label === 'string' ? x.label.replace(/[\x00-\x1f]/g, '').slice(0, 24) : '';
      const n = Number.isSafeInteger(x.count) && x.count >= 0 ? Math.min(x.count, 9999) : null;
      return { id: x.id, label: label || x.id, count: n, on: x.on === true, menu: x.menu === true, hold: x.hold === true };
    });
  }
  const phoneFrame = () => document.documentElement.dataset.shell !== 'desktop';
  function paintTabs(st) {
    const win = st.frame.closest('.win'); if (!win) return false;
    let dock = win.querySelector(':scope > .wapp-tabs');
    if (!st.tabs?.length || !phoneFrame()) { dock?.remove(); win.classList.remove('has-app-tabs'); return false; }
    if (!dock) {
      dock = document.createElement('div'); dock.className = 'ch-pdock wapp-tabs';
      const bar = document.createElement('nav'); bar.className = 'ch-pbar'; bar.setAttribute('role', 'tablist'); dock.append(bar);
      bar.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button[data-tab]'); if (tookHold(b)) return; const cur = frames.get(st.frame) === st ? st : null; if (b && cur) tabTap(cur, b.dataset.tab); });
      bindTabHold(bar, () => frames.get(st.frame) === st ? st : null);
      win.append(dock);
    }
    const bar = dock.firstChild; bar.setAttribute('aria-label', `${apps().find(a => a.id === st.appId)?.name || st.appId} tabs`);
    bar.replaceChildren(...st.tabs.map(t => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ch-ppill' + (t.on ? ' on' : ''); b.dataset.tab = t.id;
      b.setAttribute('role', t.menu ? 'button' : 'tab'); if (!t.menu) b.setAttribute('aria-selected', String(t.on)); else b.setAttribute('aria-haspopup', 'menu');
      const w = document.createElement('span'); w.className = 'wapp-tab-t'; w.textContent = t.label; b.append(w);
      if (t.count != null) { const c = document.createElement('span'); c.className = 'wapp-tab-n'; c.textContent = String(t.count); b.append(c); }
      if (t.hold) b.dataset.hold = '';
      if (t.menu) { b.insertAdjacentHTML('beforeend', '<svg class="wapp-tab-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 14 5-5 5 5"/></svg>'); }
      return b;
    }));
    win.classList.add('has-app-tabs');
    placeTabs(dock);
    return true;
  }
  // The same rectangle as Agents' Inbox · Sent bar: one placement shared with it (core/chats-sent.js pillBar.placeLike),
  // which also places it again whenever the bar or its words change size.
  const placeTabs = dock => window.WizCore?.pillBar?.placeLike?.(dock);
  addEventListener('resize', () => { for (const d of document.querySelectorAll('.win > .wapp-tabs')) placeTabs(d); });
  function tabTap(st, id, tool = TAB_TOOL, rect) {
    if (!st.tabs?.some(t => t.id === id && (tool === TAB_TOOL || t.hold))) return false;
    if (!valid(st, st.doc)) return window.WizBrowserBoundary?.tool?.(st.frame, tool, id, rect);
    try { st.frame.contentWindow.postMessage({ type: 'wizard:app:tool', version: VERSION, id: tool, value: id, ...(rect ? { rect } : {}) }, ORIGIN); return true; } catch (_) { return false; }
  }
  // wizard-messenger issue 828: where the held tab is, in the app frame's own CSS pixels (the pill floats over the
  // frame, so the app can't measure it), so the app's menu opens right above it with its pointer on the tab.
  function tabRect(st, b) {
    let r, f; try { r = b.getBoundingClientRect(); f = st.frame.getBoundingClientRect(); } catch (_) { return undefined; }
    if (!r || !f) return undefined;
    const x = r.left - f.left - (st.frame.clientLeft || 0), y = r.top - f.top - (st.frame.clientTop || 0);
    const v = [x, y, r.width, r.height].map(n => Math.round(n * 10) / 10);
    return v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? { x: v[0], y: v[1], width: v[2], height: v[3] } : undefined;
  }
  // wizard-messenger issue 818: the hold on a `hold: true` tab. A finger held still for TAB_HOLD_MS (a move of more than
  // 8 px, a lift or a cancel first: nothing), a right-click, or the Menu key / Shift+F10 sends `--tab-hold`; the click
  // that ends a long-press is dropped, so it never also picks the tab. A mouse only holds by right-click.
  function bindTabHold(bar, current) {
    bindHold(bar, 'button[data-tab][data-hold]', b => { const cur = current(); if (cur) tabTap(cur, b.dataset.tab, TAB_HOLD_TOOL, tabRect(cur, b)); });
  }
  /* The hold itself, shared with the Sent pill of AI Chats (wizard-ux issue 3260, core/chats-sent.js): `sel` the buttons
   * under `bar` that take one, `mouse` also a mouse button held still. tookHold(button) is true once for the click that
   * ends a hold; it lapses soon after the lift, because Android sends no click then and the next tap is a real one. */
  const heldTill = new WeakMap(), HELD_CLICK_MS = 700;
  const tookHold = b => { const till = b ? heldTill.get(b) || 0 : 0; if (b) heldTill.delete(b); return till > Date.now(); };
  function bindHold(bar, sel, fire, { mouse = false } = {}) {
    let timer = null, down = null, x0 = 0, y0 = 0;
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const lift = () => { cancel(); if (down && heldTill.has(down)) heldTill.set(down, Date.now() + HELD_CLICK_MS); down = null; };
    const held = e => e.target?.closest?.(sel);
    bar.addEventListener('pointerdown', e => {
      const b = held(e); cancel(); if (!b) return; heldTill.delete(b);
      if (e.button > 0 || (e.pointerType === 'mouse' && !mouse)) return;
      x0 = e.clientX; y0 = e.clientY; down = b;
      timer = setTimeout(() => { timer = null; heldTill.set(b, Infinity); navigator.vibrate?.(10); fire(b); }, TAB_HOLD_MS);
    });
    bar.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave']) bar.addEventListener(k, lift);
    bar.addEventListener('contextmenu', e => {
      const b = held(e); if (!b) return; e.preventDefault(); if (heldTill.has(b)) return;
      if (timer) heldTill.set(b, Infinity); // Android's own long-press came first: its lift is no tap either
      cancel(); fire(b);
    });
    bar.addEventListener('keydown', e => { const b = held(e); if (!b || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return; e.preventDefault(); fire(b); });
  }
  function setTabs(st, list) {
    st.tabs = cleanTabs(list);
    return paintTabs(st);
  }
  /* An app's own menu for its bar tile (wizard-ux issue 2854, on for everyone since issue 2860, James 13 Dec 2026: "put
   * filters in that menu, instead of having it be an additional submenu"). WizardApp.menu.set([{ id, label, group?,
   * icon?, img?, tint?, toggle?, on?, count? }], onPick) hands Wizard the app's choices (Messenger: All, Unread, its labels,
   * networks, priorities and types); a tap on the bar tile that holds the app in front opens them in the bar's own menu
   * (app-appspanel.js, the sheet the Chats and Apps menus use) instead of the app picker. Issue 2860 ("make networks one
   * row with just app icons, multiselect or unselect"): `img` is the item's own mark as a small data: image (png, jpeg,
   * webp or svg, base64, at most MENU_IMG chars; an <img> never runs a script), and a run of img items in one group is drawn
   * as one row of icons, wrapping onto more rows as needed (issue 2874); `toggle` items flip on a tap and keep the menu
   * open, so several can be on. `tint` (#rrggbb, with `img` only) is the mark's own colour: where it would vanish on the
   * skin (a black mark on a dark skin, a pale one on a light skin) Wizard draws the mark in the skin's text colour.
   * A pick comes back on the title-bar channel as the tool `--menu` with the item's id as its value (app-client.js hands
   * it to onPick; cleanTools refuses `--menu` as an app's own tool id). The app stays the source of truth: it sends the
   * list again whenever it or the chosen ones change. Resolves true. null takes it away. */
  const MENU_TOOL = '--menu', MENU_IMG = 12000;
  const MENU_ICONS = new Set(['all', 'unread', 'label', 'network', 'priority', 'low', 'person', 'group', 'merged', 'settings']);
  const menuImg = v => typeof v === 'string' && v.length <= MENU_IMG && /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : '';
  function cleanMenu(list) {
    if (list == null) return null;
    if (!Array.isArray(list) || list.length > 80) throw fault('Use up to 80 menu items');
    const text = (v, n) => typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '';
    const seen = new Set();
    return Object.freeze(list.map(x => {
      if (!x || !/^[A-Za-z0-9._:-]{1,64}$/.test(x.id || '') || seen.has(x.id)) throw fault('Invalid menu item');
      seen.add(x.id);
      const n = Number.isSafeInteger(x.count) && x.count > 0 ? Math.min(x.count, 9999) : null;
      const img = menuImg(x.img);
      const tint = img && typeof x.tint === 'string' && /^#[0-9a-fA-F]{6}$/.test(x.tint) ? x.tint.toLowerCase() : '';
      return Object.freeze({ id: x.id, label: text(x.label, 40) || x.id, group: text(x.group, 24), icon: MENU_ICONS.has(x.icon) ? x.icon : '', on: x.on === true, count: n, ...(img ? { img } : {}), ...(tint ? { tint } : {}), ...(x.toggle === true ? { toggle: true } : {}) });
    }));
  }
  const menuChanged = st => { try { window.dispatchEvent(new CustomEvent('wizard:app-menu', { detail: { appId: st.appId } })); } catch (_) {} };
  function setMenu(st, list) {
    const next = cleanMenu(list);
    if (JSON.stringify(next) !== JSON.stringify(st.menu || null)) { st.menu = next; menuChanged(st); }
    return true;
  }
  const dropMenu = st => { if (st.menu) { st.menu = null; menuChanged(st); } };
  // The menu of `appId`'s window in front (the bar tile's app), or null: no menu, or no window of it showing.
  function menuOf(appId) {
    if (typeof appId !== 'string') return null;
    for (const st of frames.values()) {
      if (st.appId !== appId || !st.menu?.length || !(valid(st, st.doc) || boundaryLive(st)) || !inFront(st)) continue;
      return Object.freeze({ appId, name: apps().find(a => a.id === appId)?.name || appId, items: st.menu, pick: id => menuPick(st, id) });
    }
    return null;
  }
  // Whether the phone bar's tile holds this frame's app (so a tap there opens its menu): the appearance context tells
  // the app (core/appearance-host.js `barMenu`, html[data-wz-bar-menu] in the app), which can then drop its own filter
  // control (issue 2860: Messenger's Filter ▴). The desktop shell has no such tile, so the app keeps its own there, and
  // neither does a hidden bar (distraction-free hides #dock and takes its taps away, styles.css .device.zen .dock).
  function menuOnBar(frame) {
    const st = frames.get(frame), P = window.WizCore?.phoneSections;
    try {
      if (!st || !P?.on?.() || P.slotId?.() !== st.appId) return false;
      const dock = typeof document.getElementById === 'function' ? document.getElementById('dock') : null;
      return !(dock && window.getComputedStyle?.(dock)?.pointerEvents === 'none');
    } catch (_) { return false; }
  }
  function menuPick(st, id) {
    if (frames.get(st.frame) !== st || !st.menu?.some(x => x.id === id)) return false;
    if (!valid(st, st.doc)) return window.WizBrowserBoundary?.tool?.(st.frame, MENU_TOOL, id) === true;
    try { st.frame.contentWindow.postMessage({ type: 'wizard:app:tool', version: VERSION, id: MENU_TOOL, value: id }, ORIGIN); return true; } catch (_) { return false; }
  }
  // What the phone's approval sheet gets: the catalog's name for the app (never the page's) and only the needed fields.
  function identityParams(app, method, args) {
    const params = { requester: String(app.name || app.id).replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 80) };
    if (method === 'sign') params.event = args?.event;
    if (method === 'nip44_encrypt' || method === 'nip44_decrypt') {
      params.pubkey = args?.pubkey;
      const key = method === 'nip44_encrypt' ? 'plaintext' : 'ciphertext'; params[key] = args?.[key];
    }
    return params;
  }
  // Owner-key access is narrower than ordinary app services: installed apps.json entries only,
  // never owner links, arbitrary same-origin frames or off-origin apps. Label comes from the catalog.
  async function identity(st, doc, method, args) {
    const authorize = () => {
      const app = apps().find(a => a.id === st.appId && a.kind === 'wizard' && a.source === 'apps.json');
      if (!app || !valid(st, doc) || st.url.origin !== ORIGIN) throw fault('Wizard ID needs an installed same-origin app');
      return app;
    };
    const app = authorize(), bridge = window.WizCore?.bridge;
    if (!window.wizardDevicePort || !bridge?.call) return { unavailable: true }; // Desktop-to-phone routing is not v1.
    const params = identityParams(app, method, args);
    // Copy now: an app cannot mutate its event after the sheet is opened.
    const payload = JSON.stringify(params);
    if (payload.length > 140000) throw fault('Wizard ID request too large');
    const result = await bridge.call('identity.' + method, JSON.parse(payload));
    authorize(); // No signature/plaintext to a reloaded, navigated, detached or uninstalled document.
    return result;
  }
  /* Which installed app opens which IndexedDB database on this device while its window is same-origin
   * (`wos.app-idb-owners.v1`: { name: { app } }, app '' = more than one app opened it). When the box turns the browser
   * boundary on, the sandboxed page can no longer open them, and core/browser-boundary.js copies a database over to
   * the one app that alone opened it (wizard-os#133). Only names; the shell's own databases are never noted. */
  const IDB_OWNERS = 'wos.app-idb-owners.v1', IDB_OWNERS_MAX = 512, idbNoted = new Set(), idbWatched = new WeakSet();
  function noteIdb(appId, name) {
    if (typeof name !== 'string' || !name || name.length > 256 || /^wos/i.test(name) || /^wizard-app-capture/i.test(name) || idbNoted.has(appId + '\n' + name)) return;
    let o = {}; try { o = JSON.parse(window.localStorage.getItem(IDB_OWNERS) || '{}') || {}; } catch (_) { o = {}; }
    if (typeof o !== 'object' || Array.isArray(o)) o = {};
    const had = Object.prototype.hasOwnProperty.call(o, name) ? o[name] : null;
    if (!had && Object.keys(o).length >= IDB_OWNERS_MAX) return;
    const app = !had || had.app === appId ? appId : '';
    idbNoted.add(appId + '\n' + name);
    if (had && had.app === app) return;
    o[name] = { app };
    try { window.localStorage.setItem(IDB_OWNERS, JSON.stringify(o)); } catch (_) {}
  }
  // The app's own window (same-origin, verified): its page's indexedDB.open notes the name, then opens as before.
  function watchIdb(st, source) {
    try {
      const f = source.indexedDB, open = f?.open;
      if (!f || typeof open !== 'function' || idbWatched.has(f)) return;
      const appId = st.appId;
      Object.defineProperty(f, 'open', { configurable: true, writable: true, value: function (name, ...rest) { try { noteIdb(appId, String(name)); } catch (_) {} return open.call(this, name, ...rest); } });
      idbWatched.add(f);
    } catch (_) {}
  }
  /* Likewise its saved settings: which installed app writes which localStorage key from its same-origin window
   * (`wos.app-ls-owners.v1`: { key: { app } }, app '' = more than one app wrote it). With the boundary on,
   * core/browser-boundary.js copies a key once into the one app's own copy (wizard-os#133). Only names. The shell's own
   * keys (LS_SHELL; the same rule is in browser-boundary.js) are never noted, even when an app page writes them. */
  const LS_OWNERS = 'wos.app-ls-owners.v1', LS_OWNERS_MAX = 2048, lsNoted = new Set(), lsWatched = new WeakSet();
  const LS_SHELL = /^(?:wos|wux\.|wz\.|wizard\.|wizard-pwa-install:|wizardapp\.)/i;
  function noteLs(appId, key) {
    if (typeof key !== 'string' || !key || key.length > 1024 || LS_SHELL.test(key) || lsNoted.has(appId + '\n' + key)) return;
    let o = {}; try { o = JSON.parse(window.localStorage.getItem(LS_OWNERS) || '{}') || {}; } catch (_) { o = {}; }
    if (typeof o !== 'object' || Array.isArray(o)) o = {};
    const had = Object.prototype.hasOwnProperty.call(o, key) ? o[key] : null;
    if (!had && Object.keys(o).length >= LS_OWNERS_MAX) return;
    const app = !had || had.app === appId ? appId : '';
    lsNoted.add(appId + '\n' + key);
    if (had && had.app === app) return;
    o[key] = { app };
    try { window.localStorage.setItem(LS_OWNERS, JSON.stringify(o)); } catch (_) {}
  }
  /* A key already copied into the app's own copy (`wos.app-ls-carried.v1` { app: [keys] }) that its same-origin page
   * sets or removes again (the boundary was turned off in between) is marked `wos.app-ls-changed.v1` { app: [keys] },
   * so the next turn-on copies that newer value, or the removal, over the copy's older one (wizard-ux#1434). Checked
   * once per key and tab; another tab's copy (a write of the carried note) starts the checks again. */
  const LS_CARRIED = 'wos.app-ls-carried.v1', LS_CHANGED = 'wos.app-ls-changed.v1', lsSeen = new Set();
  const lsRead = k => { try { const o = JSON.parse(window.localStorage.getItem(k) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (_) { return {}; } };
  function lsChanged(appId, key) {
    const id = appId + '\n' + key;
    if (typeof key !== 'string' || !key || key.length > 1024 || LS_SHELL.test(key) || lsSeen.has(id)) return;
    const carried = lsRead(LS_CARRIED)[appId];
    // Not copied yet: the copy takes the value as it is then.
    if (!Array.isArray(carried) || !carried.includes(key)) { lsSeen.add(id); return; }
    const ch = lsRead(LS_CHANGED), list = Array.isArray(ch[appId]) ? ch[appId].filter(k => typeof k === 'string') : [];
    if (!list.includes(key)) {
      ch[appId] = [...list, key];
      try { window.localStorage.setItem(LS_CHANGED, JSON.stringify(ch)); } catch (_) { return; }   // full: tried again on the next write
    }
    lsSeen.add(id);
  }
  // The page's localStorage.clear() also wipes the shell's notes: they are put back, every key copied for this app
  // marked changed (so the next turn-on clears them from its copy too).
  function lsCleared(appId, clear) {
    const notes = [LS_OWNERS, LS_CARRIED, LS_CHANGED].map(k => [k, window.localStorage.getItem(k)]);
    const r = clear();
    try {
      for (const [k, v] of notes) if (v !== null && window.localStorage.getItem(k) === null) window.localStorage.setItem(k, v);
      const carried = lsRead(LS_CARRIED)[appId];
      if (Array.isArray(carried) && carried.length) {
        const ch = lsRead(LS_CHANGED), list = Array.isArray(ch[appId]) ? ch[appId].filter(k => typeof k === 'string') : [];
        ch[appId] = [...new Set([...list, ...carried.filter(k => typeof k === 'string')])];
        window.localStorage.setItem(LS_CHANGED, JSON.stringify(ch));
      }
      for (const k of [...lsSeen]) if (k.startsWith(appId + '\n')) lsSeen.delete(k);
    } catch (_) {}
    return r;
  }
  // The page's localStorage.setItem notes the key (its own realm's Storage, so the shell's writes are never seen here).
  function watchLs(st, source) {
    try {
      const proto = source.Storage?.prototype, set = proto?.setItem, ls = source.localStorage;
      if (!proto || typeof set !== 'function' || lsWatched.has(proto)) return;
      const appId = st.appId;
      Object.defineProperty(proto, 'setItem', { configurable: true, writable: true, value: function (key, ...rest) { try { if (this === ls) { noteLs(appId, String(key)); lsChanged(appId, String(key)); } } catch (_) {} return set.call(this, key, ...rest); } });
      const drop = proto.removeItem;
      if (typeof drop === 'function') Object.defineProperty(proto, 'removeItem', { configurable: true, writable: true, value: function (key, ...rest) { try { if (this === ls) lsChanged(appId, String(key)); } catch (_) {} return drop.call(this, key, ...rest); } });
      const wipe = proto.clear;
      if (typeof wipe === 'function') Object.defineProperty(proto, 'clear', { configurable: true, writable: true, value: function (...rest) { return this === ls ? lsCleared(appId, () => wipe.call(this, ...rest)) : wipe.call(this, ...rest); } });
      lsWatched.add(proto);
    } catch (_) {}
  }
  // Named writes (localStorage.x = …) and writes before the page says hello: the shell hears them as storage events
  // naming the page's address; noted only when exactly one verified same-origin app window holds that address.
  window.addEventListener?.('storage', e => {
    try {
      if (!e || e.key == null || e.storageArea !== window.localStorage) return;
      if (e.key === LS_CARRIED) { lsNoted.clear(); lsSeen.clear(); return; }   // another tab copied: check again
      const u = new URL(e.url), ids = new Set();
      for (const st of frames.values()) if (st.url.origin === ORIGIN && within(u, st.url) && valid(st)) ids.add(st.appId);
      if (ids.size !== 1) return;
      if (e.newValue != null) noteLs([...ids][0], e.key);
      lsChanged([...ids][0], e.key);
    } catch (_) {}
  });
  function connect(source, client) {
    const st = from(source); if (!valid(st)) return null;
    watchIdb(st, source); watchLs(st, source);
    const doc = source.document;
    if (st.doc && st.doc !== doc) reset(st);
    st.doc = doc; if (client !== undefined) st.client = client; st.lastAlive = Date.now();
    edgeTell(st);
    const check = () => { if (!valid(st, doc)) throw fault('App frame is no longer authorized'); st.lastAlive = Date.now(); };
    const shareAlive = () => frames.get(st.frame) === st && st.frame.isConnected && valid(st, st.doc);
    const hold = (reason, options = {}) => {
      check(); if (st.holds.size >= 64) throw fault('Too many update holds');
      const id = uid(); st.holds.set(id, String(reason || 'Unsaved work').slice(0, 160)); changed();
      // A draft is skippable only after its owner confirms durable readback.
      // Capture holds never opt into this contract, even with a keep callback.
      const draft = typeof options.keep === 'function' && !/record|captur|voice|audio/i.test(reason) ? {keep: options.keep, doc, generation: 0, kept: false} : null;
      if (draft) { st.drafts ||= new Map(); st.drafts.set(id, draft); }
      let released = false;
      return { release() { if (released) return; released = true; st.holds.delete(id); st.drafts?.delete(id); changed(); } };
    };
    // Capture holds start before permission, end only after stop/cancel settles. Lifecycle never cancels capture.
    const start = async (opts, attaching = false) => {
      check(); if (!window.WizAppCapture) throw fault('Shared capture unavailable');
      if (['auto', 'command'].includes(opts?.kind)) throw fault('Capture kind is reserved for Wizard voice; use audio/meeting and task metadata');
      const shell = window.__wos || window.__wux;
      if (shell?.voice && shell.voice !== 'idle') throw Object.assign(fault('Microphone held by Wizard voice'), { code: 'busy', appId: 'wizard-voice' });
      const h = hold('Recording');
      const resource = window.WizAppCapture;
      const release = () => { h.release(); removeEventListener('wizard-app-capture-state', onCaptureState); };
      const onCaptureState = () => { const now = resource.getState?.(); if (now?.active === false && !now.appLoan) release(); }; // actual recorder state, never elapsed time (a borrowed meeting mic counts)
      addEventListener('wizard-app-capture-state', onCaptureState);
      let session;
      try {
        const safe = {}; for (const key of ['kind','mime','audio','pcm','chunkMs','maxMs','maxBytes','systemAudio','meta','seqBase','offsetMs','preparedId','resumeId','borrow']) if(opts?.[key] !== undefined) safe[key]=opts[key];
        session = await (attaching ? resource.attach(st.appId) : safe.resumeId && resource.resume ? resource.resume(st.appId, safe.resumeId, safe) : resource.start(st.appId, safe));
        if (!session) { release(); check(); return null; }
        // A take on a meeting's borrowed mic (wizard-ux#2107) ends with its frame: the meeting gets the mic back.
        if (session.meetingLoan) { st.captureOffs ||= new Set(); st.captureOffs.add(() => { void session.cancel().catch(() => {}); }); }
        const finished = {};
        const finish = method => {
          check();
          // Stop and explicit Discard are distinct intents. The resource arbitrates their race;
          // sharing one promise here used to turn a Discard into another Stop.
          if (!finished[method]) finished[method] = Promise.resolve().then(() => session[method]()).then(r => { release(); return r; }, e => { delete finished[method]; throw e; });
          return finished[method];
        };
        check();
        const observe = (method, fn) => {
          check(); if (typeof fn !== 'function' || !session[method]) throw fault('Capture listener unavailable');
          const off=session[method](value=>{ if(valid(st,doc)) { try { fn(value); } catch (_) {} } });
          st.captureOffs ||= new Set(); const release=()=>{off();st.captureOffs.delete(release);};st.captureOffs.add(release);return release;
        };
        const call = (method, ...args) => { check(); if(!session[method]) throw fault('Capture method unavailable');return session[method](...args); };
        return Object.freeze({ id: session.id, onLevel: fn=>observe('onLevel',fn),
          onPcm: fn=>observe('onPcm',fn), onChunk: fn=>observe('onChunk',fn), onState: fn=>observe('onState',fn), onWarn: fn=>observe('onWarn',fn),
          getInfo: ()=>call('getInfo'), chunks: ()=>call('chunks'), setSystemAudio: on=>call('setSystemAudio',on),
          stop: () => finish('stop'), cancel: () => finish('cancel'),
          pause() { check(); if (!session.pause) return Promise.reject(fault('Capture pause unavailable')); return session.pause(); },
          resume() { check(); if (!session.resume) return Promise.reject(fault('Capture resume unavailable')); return session.resume(); } });
      } catch (e) {
        // The permission/native await can outlive this document. Stop and retain the take before rejecting.
        // A same-app replacement document that already attached owns the take now: leave it recording.
        if (session && !session.reattached?.()) { try { await session.stop(); } catch (_) { /* capture service retains retryable custody */ } }
        release();
        if (e.code === 'busy' && e.appId) {
          const owner = apps().find(a => a.id === e.appId);
          e.message = 'The microphone is recording in ' + (owner?.name || String(e.appId).replace(/[-_]/g, ' ')) + '. Stop that recording first.';
        }
        throw e;
      }
    };
    // Recheck the exact requesting document after the biometric prompt as well as before it.
    const vault = async (method, extra) => {
      check();
      if (method === 'seal' || method === 'open') {
        await whenInFront(st, () => { try { check(); return true; } catch (_) { return false; } });
        check();
        if (!inFront(st)) throw Object.assign(new Error('not_in_front'), { code: 'not_in_front' });
      }
      const result = await vaultCall(st.appId, method, extra); check(); return result;
    };
    source.addEventListener('pagehide', () => { if (st.doc === doc) reset(st); }, { once: true });
    return Object.freeze({ version: VERSION, appId: st.appId,
      ready() { check(); window.WizCompanionPane?.ready(st.frame); return { version: VERSION, hosted: true, appId: st.appId }; },
      identity: Object.freeze({
        info: () => identity(st, doc, 'info'),
        sign: event => identity(st, doc, 'sign', { event }),
        nip44_encrypt: args => identity(st, doc, 'nip44_encrypt', args),
        nip44_decrypt: args => identity(st, doc, 'nip44_decrypt', args),
      }),
      shell: Object.freeze({
        openCompanion(opts = {}) {
          check();
          if (typeof opts.path !== 'string' || !opts.path || opts.path.length > 4096) throw fault('Companion needs an app path');
          const url = new URL(opts.path, source.location.href);
          if (!within(url, st.url) || url.username || url.password) throw fault('Companion must stay inside the registered app path');
          if (!window.WizCompanionPane) throw fault('Companion panes unavailable');
          return window.WizCompanionPane.open(st, { ...opts, path: url.pathname + url.search + url.hash });
        },
        closeCompanion() { check(); return window.WizCompanionPane?.close(st.frame) === true; },
        postCompanion(value) { check(); return window.WizCompanionPane?.post(st.frame, value) === true; },
        focusApp() { check(); return window.WizCompanionPane?.focusApp(st.frame) === true || window.WizOpenApp?.(st.appId) === true; },
        toast(icon, message) { check(); if (typeof icon !== 'string' || typeof message !== 'string') return false; const shell = window.__wos || window.__wux; shell?.toast?.(icon.slice(0, 20), message.slice(0, 2000), 2600); return !!shell?.toast; },
      }),
      badge: Object.freeze({ set(n, o) { check(); setBadge(st.appId, n, !!(o && o.more === true)); st.badged = true; return true; } }),
      orb: Object.freeze({ set(spec) { check(); return setOrb(st, spec); }, shown() { check(); return orbShown(st.frame); } }),
      // Lower Wizard Music while this app plays a short sound; duck(false) restores it. Resolves true when ducked.
      audio: Object.freeze({ duck(on) { check(); return window.WizBackgroundAudio?.duck ? window.WizBackgroundAudio.duck(st, !!on) : Promise.resolve(false); } }),
      // Wizard's own Allow sheet for an access request this app made (allowAccess): only right after a tap in it.
      access: Object.freeze({ allow(args) { check(); return allowAccess(st, args, source.navigator?.userActivation?.isActive === true); } }),
      tabs: Object.freeze({ set(list) { check(); return setTabs(st, list); } }),
      menu: Object.freeze({ set(list) { check(); return setMenu(st, list); } }),
      chat: Object.freeze({ setActions(list) { check(); return setChatActions(st, list); } }),
      titlebar: Object.freeze({ set(list) { check(); return setTools(st, list); },
        shown() { check(); const b = barOf(st)?.querySelector(':scope > .wtools'); return !!b && b.getClientRects().length > 0 && b.offsetHeight > 0; } }),
      view: Object.freeze({ isVisible() { check(); return !document.hidden && st.isVisible?.() === true; } }),
      // The media viewer (see mediaView): only this app's own origin (or its blob: URLs) is opened; relative URLs
      // resolve against the app's document.
      media: Object.freeze({ view(items, index = 0) {
        check();
        const base = source.location.href;
        return mediaView(st, items, index, it => {
          if (it?.blob != null) return null; // bytes come only from a sandboxed window (boundaryMedia)
          let u; try { u = new URL(String(it?.url || ''), base); } catch (_) { return null; }
          const own = u.origin === location.origin && /^https?:$/.test(u.protocol);
          const blob = u.protocol === 'blob:' && u.href.startsWith('blob:' + location.origin + '/');
          return own || blob ? u.href : null;
        });
      } }),
      nav: Object.freeze({ threadAgents: true, threadDrafts: true,
      back() { check(); return navBack(st); },
      openContextDraft(data) { check(); return contextDraft(st, data); },
      openThread(id, opts) { check(); return threadOpen(st, id, opts, hostedThreadAuthorized(st)); },
      hasThread(id, agent) { check(); return threadHas(st, id, agent, hostedThreadAuthorized(st)); } }),
      share: Object.freeze({ text(data) {
        check();
        if (data?.url && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(String(data.url))) {
          try { data = { ...data, url: new URL(String(data.url), source.location.href).href }; } catch (_) { return Promise.resolve('unsupported'); }
        }
        return window.WosChat?.sharePayload(data) || Promise.resolve('unsupported');
      },
        async wizard(data) {
          check();
          if (!window.WizShareWizard) return 'unsupported';
          window.WizShareWizard.valid(data);
          const h = hold('Share to Wizard');
          try { return await window.WizShareWizard.wizard(data, () => valid(st, doc)); }
          finally { h.release(); }
        },
        file(file, opts) { check(); if (!file || !['[object Blob]', '[object File]'].includes(Object.prototype.toString.call(file))) return Promise.resolve('unsupported'); return window.WosChat?.shareFile(file, opts) || Promise.resolve('unsupported'); },
        // Receiving (docs/SHARE-SHEET.md): this verified frame registers its own app id only; items stay pending
        // until the app acks that it placed one in its own composer.
        receive(opts) { check(); return !!shareOps?.register(st.appId, { accepts: opts?.accepts, targets: opts?.targets }); },
        targets(list) { check(); return !!shareOps?.setTargets(st.appId, list); },
        pending() { check(); return shareOps?.pending(st.appId, { owner: st, alive: shareAlive }) || []; },
        pick(opts) { check(); return pickShare(st, opts, () => st.doc === doc && shareAlive()); }, // this page only: a reload while the picker is open gets nothing
        ack(id) { check(); return typeof id === 'string' && !!shareOps?.ack(st.appId, id); } }),
      device: Object.freeze({ legacy: Object.freeze({
        available(method) { check(); return !!window.WizAndroidRelay?.legacyAvailable(source, st.appId, method); },
        call(method, args = []) { check(); if (!window.WizAndroidRelay) throw fault('Legacy device unavailable'); return window.WizAndroidRelay.legacy(source, st.appId, method, args); },
      }), backgroundAudio: Object.freeze({request(method, params) {
        check();
        if (!window.WizBackgroundAudio) return Promise.reject(fault('Background audio unavailable'));
        return window.WizBackgroundAudio.request(source, method, params);
      }}) }),
      voice: Object.freeze({ stripAddress(text) { check(); return window.WizConfig.stripAddress(String(text || '')); },
        // A live voice call (core/voice-call.js): the shell owns the mic, the call and its playback; events go to notify.
        async call(op, args, notify) { check(); if (!window.WizVoiceCall) return op === 'available' ? { available: false } : Promise.reject(fault('Voice calls unavailable')); return window.WizVoiceCall.serve(st.appId, op, args, (event, value, id) => { try { check(); } catch (_) { window.WizVoiceCall.endFor(st.appId); return; } if (typeof notify === 'function') notify(event, value, id); }); }, async transcribe(file, opts) { check(); const result = await transcribeFile(file, opts); check(); return result; } }),
      lookup: Object.freeze({ async explain(q) { check(); const result = await lookupExplain(st.appId, q); check(); return result; } }),
      theme: Object.freeze({ get() { check(); return window.WizAppearance?.get(frameOf(st)) || null; } }),
      update: Object.freeze({ hold, available() { check(); return available; } }),
      capture: Object.freeze({ attach: () => { check(); if (st.frame.dataset?.voiceService) throw fault('Voice service has no capture authority'); return start({}, true); },
        start: opts => { if (st.frame.dataset?.voiceService) throw fault('Voice service has no capture authority'); return start(opts); },
        prepare(opts) {
          check(); const shell=window.__wos||window.__wux;
          if(shell?.voice && shell.voice!=='idle') throw Object.assign(fault('Microphone held by Wizard voice'),{code:'busy',appId:'wizard-voice'});
          if(!window.WizAppCapture?.prepare) throw fault('Capture preparation unavailable');
          const p=window.WizAppCapture.prepare(st.appId,opts);st.captureOffs ||= new Set();
          const release=()=>{p.release();st.captureOffs.delete(release);};st.captureOffs.add(release);
          return Object.freeze({id:p.id,release});
        },
        capabilities(opts) {check();return window.WizAppCapture?.capabilities?.(opts) || {};},
        current() {check();return window.WizAppCapture?.current?.(st.appId) || null;},
        async settle(keepId) {
          check(); if (st.frame.dataset?.voiceService) throw fault('Voice service has no capture authority');
          if (!window.WizAppCapture?.settle) throw fault('Stop-only capture recovery unavailable');
          const takes = await window.WizAppCapture.settle(st.appId, keepId); check(); return takes;
        },
        pending() { check(); if (!window.WizAppCapture) return Promise.reject(fault('Shared capture unavailable')); return window.WizAppCapture.pending(st.appId); },
        ack(id) { check(); if (!window.WizAppCapture) return Promise.reject(fault('Shared capture unavailable')); return window.WizAppCapture.ack(st.appId, id); } }),
      vault: Object.freeze({
        has: () => vault('has'),
        seal: (secret, title) => vault('seal', { secret, title }),
        open: title => vault('open', { title }),
        forget: () => vault('forget'),
      }),
      alive() { check(); return true; },
    });
  }
  const frameOf = st => st.frame;
  addEventListener('wizard-app-capture-state', changed);
  // A share was handed to an app that is already open: tell its verified frame to pull.
  addEventListener('wizard:share-pending', e => {
    for (const st of frames.values()) if (st.appId === e.detail?.appId && valid(st, st.doc)) {
      try { st.frame.contentWindow.postMessage({ type: 'wizard:app:share', version: VERSION }, ORIGIN); } catch (_) {}
    } else if (st.appId === e.detail?.appId && boundaryLive(st)) window.WizBrowserBoundary.notice(st.frame, 'share');
  });
  // onRoot: the shell's own next step, run later when a sandboxed app (browser boundary) answers that it is at its root.
  function back(frame, onRoot) {
    const st = frames.get(frame); if (!st || !registered(st) || !frame.isConnected) return 'notReady';
    if (window.WizBrowserBoundary?.owns(frame)) return window.WizBrowserBoundary.back(frame, onRoot);
    if (st.url.origin !== ORIGIN) {
      // A registered off-origin frame can only be asked to navigate, never access resources.
      if (st.pendingBack) return 'stay';
      const id = uid(); st.pendingBack = id;
      frame.contentWindow.postMessage({ type: 'wizard:app:back', version: VERSION, id }, st.url.origin);
      setTimeout(() => { if (st.pendingBack === id) st.pendingBack = null; }, 1200);
      return 'pending'; // no later shell step, including on timeout
    }
    if (!valid(st)) return 'stay';
    try {
      if (st.client && st.doc === frame.contentDocument) return st.client.back() === true ? 'handled' : 'atRoot';
      const hook = frame.contentWindow.__wizardCloseOverlay;
      if (typeof hook === 'function') return hook.call(frame.contentWindow) === true ? 'handled' : 'atRoot';
    } catch (_) { return 'stay'; }
    return 'notReady';
  }
  /* Home (wizard-ux issue 1332): the app's first view, as if just opened, without a reload. 'handled' / 'atRoot' from a
   * same-origin WizardApp, 'pending' when a sandboxed one answers later; 'unsupported' = no Home here (an off-origin
   * frame, or an app on a WizardApp without it): the caller steps Back instead. */
  function home(frame) {
    const st = frames.get(frame); if (!st || !registered(st) || !frame.isConnected) return 'notReady';
    if (window.WizBrowserBoundary?.owns(frame)) return window.WizBrowserBoundary.home ? window.WizBrowserBoundary.home(frame) : 'unsupported';
    if (st.url.origin !== ORIGIN || !valid(st)) return 'unsupported';
    try {
      if (st.client && st.doc === frame.contentDocument && typeof st.client.home === 'function') return st.client.home() === true ? 'handled' : 'atRoot';
    } catch (_) { return 'stay'; }
    return 'unsupported';
  }
  function busy() {
    reconcile();
    if ([...frames.values()].some(st => [...st.holds.keys()].some(id => !st.drafts?.get(id)?.kept))) return true;
    try {
      const s = window.WizAppCapture?.getState?.();
      if (s && (s.hold || s.active || s.recording || s.session || s.appId || /record|start|stop|permission/.test(s.state || s.status || ''))) return true;
    } catch (_) { return true; }
    return false;
  }
  function announce(detail) {
    available = detail;
    for (const st of frames.values()) if (valid(st, st.doc)) {
      try { st.frame.contentWindow.postMessage({ type: 'wizard:app:update', version: VERSION, available: detail }, ORIGIN); } catch (_) {}
    } else if (boundaryLive(st)) window.WizBrowserBoundary.notice(st.frame, 'update', { available: detail });
    window.dispatchEvent(new CustomEvent('wizard:app-update', { detail }));
  }
  /* Fresh data (issue 1243): an open app window must not keep old data until it is closed and reopened. The shell asks
   * a connected app to read again (`wizard:app:refresh`, see WizardApp.view.onRefresh) when its window comes back into
   * view or to the front, about once a minute while it is in view (never while hidden), and soon after an agent tool
   * named for that app finishes. At most one ask per FRESH_GAP per frame; a later ask waits for the gap, never dropped. */
  const FRESH_GAP = 3000, FRESH_POLL = 60000, FRESH_REASONS = ['visible', 'focus', 'poll', 'agent'];
  const freshSeen = st => { if (document.hidden) return false; try { return st.isVisible?.() === true; } catch (_) { return false; } };
  const freshFront = st => { try { return st.isFront?.() === true; } catch (_) { return false; } };
  function freshAsk(st, reason, now = Date.now()) {
    if (!FRESH_REASONS.includes(reason)) return false;
    if (now - (st.freshAt || 0) < FRESH_GAP) { st.freshWant = st.freshWant || reason; return false; }
    if (valid(st, st.doc)) {
      st.freshAt = now; st.freshWant = null;
      try { st.frame.contentWindow.postMessage({ type: 'wizard:app:refresh', version: VERSION, reason }, ORIGIN); return true; } catch (_) { return false; }
    }
    // A sandboxed app (browser boundary) gets the same ask over its channel; the shell never reads its document.
    if (!boundaryLive(st)) return false;
    st.freshAt = now; st.freshWant = null;
    return window.WizBrowserBoundary.notice(st.frame, 'refresh', { reason });
  }
  // The document a fresh-data ask is for: the connected same-origin document, or, for a sandboxed app (browser
  // boundary), the verified document now answering on its channel (its generation).
  const freshDocOf = st => st.doc || (boundaryLive(st) ? 'boundary:' + window.WizBrowserBoundary.gen(st.frame) : null);
  /* The iPhone's edge swipe in an app's window (core/edge-back.js, issue 3404): only the shell knows where the frame sits
   * and how far Text size zooms it, so it says how much of the edge strip the frame covers: to each new document, and
   * again when that changes (checked every second, and at once after a resize or a move). Nothing off iOS. */
  function edgeTell(st) {
    const doc = window.WizEdgeBack?.on ? freshDocOf(st) : null; if (!doc) return;
    const px = window.WizEdgeBack.reach(st.frame);
    if (st.edgeDoc === doc && st.edgePx === px) return;
    if (valid(st, st.doc)) { try { st.frame.contentWindow.postMessage({ type: 'wizard:app:edge', version: VERSION, px }, ORIGIN); } catch (_) { return; } }
    else if (!boundaryLive(st) || !window.WizBrowserBoundary.notice(st.frame, 'edge', { px })) return;
    st.edgeDoc = doc; st.edgePx = px;
  }
  const edgeTick = () => { for (const st of frames.values()) edgeTell(st); };
  (window.WizCore?.tick?.every || ((ms, fn) => setInterval(fn, ms)))(1000, edgeTick);
  for (const type of ['resize', 'pointerup', 'transitionend', 'animationend']) addEventListener(type, edgeTick, true);
  function freshTick(now = Date.now()) {
    if (document.hidden) return;
    for (const st of frames.values()) {
      const doc = freshDocOf(st);
      if (!doc) { st.freshDoc = null; continue; }
      const seen = freshSeen(st), front = seen && freshFront(st);
      // A new document has just read its data: start counting from its load, not from the last one.
      if (st.freshDoc !== doc) { st.freshDoc = doc; st.freshAt = now; st.freshWant = null; }
      else if (seen && !st.freshWasSeen) freshAsk(st, 'visible', now);
      else if (front && !st.freshWasFront) freshAsk(st, 'focus', now);
      else if (seen && st.freshWant) freshAsk(st, st.freshWant, now);
      else if (seen && now - (st.freshAt || 0) >= FRESH_POLL) freshAsk(st, 'poll', now);
      st.freshWasSeen = seen; st.freshWasFront = front;
    }
  }
  /* Looking at an app (issue 1701): its window in view and in front, on a visible page. Each new look tells
   * Notifications (WosBell.looked) so the items counted on that app's badge are read: a badge never outlives a look. */
  function lookTick() {
    for (const st of frames.values()) {
      const on = !document.hidden && freshSeen(st) && freshFront(st);
      if (on && !st.looking) { try { window.WosBell?.looked?.(st.appId); } catch (_) {} }
      st.looking = on;
    }
  }
  (window.WizCore?.tick?.every || ((ms, fn) => setInterval(fn, ms)))(1000, () => { freshTick(); lookTick(); }); // the shared 1 s tick, visible only (issue 2331)
  // A hidden page may never tick (mobile browsers suspend timers): the look ends as it hides, and coming back is a new one.
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const st of frames.values()) st.looking = false; else lookTick(); });
  // The whole page coming back already gives every app frame its own real visibilitychange: count that as the read.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const now = Date.now();
    for (const st of frames.values()) { st.freshAt = now; st.freshWant = null; st.freshWasSeen = freshSeen(st); st.freshWasFront = st.freshWasSeen && freshFront(st); }
  });
  // An agent tool finished (live.js run stream): `mcp_wizard_calendar_update_event` and `calendar_update_event` both
  // name the Calendar app (`wizard-calendar`). Apps out of view read again when they come back into view anyway.
  function freshTool(tool, now = Date.now()) {
    const name = String(tool || '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    let asked = 0;
    for (const st of frames.values()) {
      const short = String(st.appId || '').toLowerCase().replace(/^wizard(?:os)?-/, '').replace(/[^a-z0-9]+/g, '_');
      if (short.length < 3 || !freshDocOf(st) || !freshSeen(st) || !new RegExp('(^|_)' + short + '(_|$)').test(name)) continue;
      freshAsk(st, 'agent', now); asked++;
    }
    return asked;
  }
  addEventListener('wizard:agent-tool', e => { freshTool(e?.detail?.tool); });
  // The shell supplies reviewed exact migration entries; apps cannot ask to unregister workers or delete caches.
  async function cleanupLegacy(st) {
    const policy = window.WizCore.appMigrations?.[st.appId]; if (!policy || !valid(st) || st.url.origin !== ORIGIN) return [];
    // An app that declares home_screen.offline owns its worker: legacy cleanup would race its clients.claim().
    if (window.WizCore.appHomeScreen?.(st.appId)?.offline) return [];
    const scope = new URL(policy.scope, ORIGIN), scripts = policy.scripts.map(path => new URL(path, ORIGIN));
    if (!within(scope, st.url) || scripts.some(script => !within(script, st.url)) || scope.pathname === '/') return [];
    const removed = [];
    for (const reg of await navigator.serviceWorker?.getRegistrations?.() || []) {
      if (!valid(st)) return removed;
      const workers = [reg.active, reg.waiting, reg.installing].filter(Boolean);
      if (reg.scope !== scope.href || !workers.length || workers.some(w => !scripts.some(script => w.scriptURL === script.href))) continue;
      if (await reg.unregister()) removed.push(reg.scope);
    }
    for (const name of policy.caches) { if (!valid(st)) return removed; if (await window.caches?.delete(name)) removed.push(name); }
    return removed;
  }
  addEventListener('message', async e => {
    const d = e.data; if (!d || d.type !== 'wizard:app:request' || d.version !== VERSION || !OPS.has(d.op) || typeof d.id !== 'string' || d.id.length > 96) return;
    const st = from(e.source); if (!st || e.origin !== ORIGIN || !valid(st, st.doc)) return;
    st.requests ||= new Set(); if (st.requests.size >= 32 || st.requests.has(d.id)) return; st.requests.add(d.id);
    // Bounded message transport handles serializable operations only. Session functions never cross it.
    const requestDoc = e.source.document;
    const reply = (value, error) => { if (valid(st, requestDoc)) e.source.postMessage({ type: 'wizard:app:reply', version: VERSION, id: d.id, value, error }, ORIGIN); };
    try {
      const svc = connect(e.source, st.client); let value;
      if (d.op === 'ready') value = svc.ready();
      if (d.op.startsWith('shell.')) value = svc.shell[d.op.slice(6)](d.args);
      if (d.op === 'share.text') value = await svc.share.text(d.args);
      if (d.op === 'share.wizard') value = await svc.share.wizard(d.args);
      if (d.op === 'share.file') value = await svc.share.file(d.args?.file, d.args?.options);
      if (d.op === 'voice.transcribe') value = await svc.voice.transcribe(d.args?.file, { language: d.args?.language });
      if (d.op === 'lookup.explain') value = await svc.lookup.explain(d.args);
      if (d.op === 'share.receive') value = svc.share.receive(d.args);
      if (d.op === 'share.targets') value = svc.share.targets(d.args?.targets);
      if (d.op === 'share.pending') value = svc.share.pending();
      if (d.op === 'share.ack') value = svc.share.ack(d.args?.id);
      if (d.op === 'share.pick') value = svc.share.pick(d.args);
      if (d.op === 'capture.pending') value = await svc.capture.pending();
      if (d.op === 'capture.ack') value = await svc.capture.ack(d.args?.id);
      if (d.op === 'update.hold') { const h = svc.update.hold(d.args?.reason, typeof d.args?.keepId === 'string' ? {keep: () => keepMessage(st, d.args.keepId)} : {}), id = uid(); st.messageHolds ||= new Map(); st.messageHolds.set(id, h); value = id; }
      if (d.op === 'badge.set') value = svc.badge.set(d.args?.n, { more: d.args?.more === true });
      if (d.op === 'tabs.set') value = svc.tabs.set(d.args?.tabs);
      if (d.op === 'menu.set') value = svc.menu.set(d.args?.items);
      if (d.op === 'chat.actions') value = svc.chat.setActions(d.args?.actions);
      if (d.op === 'audio.duck') value = await svc.audio.duck(d.args?.on === true);
      if (d.op === 'access.allow') value = await svc.access.allow(d.args);
      if (d.op.startsWith('vault.')) { try { value = await svc.vault[d.op.slice(6)](d.op === 'vault.seal' ? d.args?.secret : d.args?.title, d.args?.title); } catch (err) { reply(null, 'vault:' + (err.code || 'failed')); return; } }
      if (d.op === 'titlebar.set') value = svc.titlebar.set(d.args?.tools);
      if (d.op === 'orb.set') value = svc.orb.set(d.args?.spec);
      if (d.op === 'identity.info') value = await svc.identity.info();
      if (d.op === 'identity.sign') value = await svc.identity.sign(d.args?.event);
      if (d.op === 'identity.nip44_encrypt') value = await svc.identity.nip44_encrypt(d.args);
      if (d.op === 'identity.nip44_decrypt') value = await svc.identity.nip44_decrypt(d.args);
      if (d.op === 'update.release') { st.messageHolds?.get(d.args?.id)?.release(); st.messageHolds?.delete(d.args?.id); value = true; }
      reply(value);
    } catch (err) { reply(null, String(err.message || err).slice(0, 200)); }
    finally { st.requests.delete(d.id); }
  });
  function mount() { new MutationObserver(reconcile).observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
  // Liveness is diagnostic only. Never discard a hold or recorder because a clock ran out.
  setInterval(() => {
    reconcile();
    for (const st of frames.values()) if (st.doc && valid(st, st.doc)) {
      try { if (st.client?.alive?.() === true) st.lastAlive = Date.now(); } catch (_) {}
      st.suspect = Date.now() - st.lastAlive > 60000;
    }
  }, 15000);
  function guardBack(step, toast) {
    let watcher = null, armed = false;
    // James: every shell stays home at root, including an ordinary browser tab.
    // Keep this in the shared guard too: adapters must not need to fake a handled
    // step to prevent the old double-Back exit path.
    function consume() {
      if (!step()) toast?.('⌂', "You're home · Back never leaves Wizard", 1400);
    }
    function arm() {
      if (!armed && navigator.userActivation?.isActive) { history.pushState({ ...history.state, __wizardShellGuard: true }, ''); armed = true; }
      if (!watcher && 'CloseWatcher' in window) { watcher = new CloseWatcher(); watcher.onclose = () => { watcher = null; consume(); setTimeout(arm, 0); }; }
    }
    window.WizEdgeBack?.install({ back: consume });
    rootArm = arm; document.addEventListener('pointerdown', arm, true);
    addEventListener('popstate', e => {
      if (e.state?.__wizardApp?.version === VERSION) return;
      armed = false;
      if (!window.WizEdgeBack?.lately()) consume(); // not a second step for the edge swipe edge-back.js already took
      history.pushState({ ...history.state, __wizardShellGuard: true }, ''); armed = true;
    });
  }
  // Only a trusted installed catalog capability admits app voice input.
  // No endpoint supplied by apps; no postMessage/global RPC. A token binds the live
  // document AND receiver at recording start. Reload/navigation requires recovery,
  // never a replacement recipient or a fallback to Chats.
  const conversationPins = new Map();
  const voiceApp = appId => apps().find(a => a.id === appId && a.kind === 'wizard' && a.url && a.receives_voice_input === true);
  const receiverOf = st => st?.client?.voiceInput || st?.client?.conversation;
  function voiceAuthorized(st, appId) {
    const app = voiceApp(appId); if (!app || !st) return false;
    try {
      const url = new URL(app.url, location.href);
      return url.origin === ORIGIN && url.href === st.url.href && valid(st, st.doc);
    } catch (_) { return false; }
  }
  function freezeTarget(value) {
    let nodes = 0, chars = 0;
    function copy(v, depth) {
      if (++nodes > 256 || depth > 8) throw fault('Voice target too complex');
      if (v === null || typeof v === 'boolean') return v;
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') { chars += v.length; if (chars > 8192) throw fault('Voice target too large'); return v; }
      if (!v || typeof v !== 'object' || Object.prototype.toString.call(v) !== (Array.isArray(v) ? '[object Array]' : '[object Object]')) throw fault('Voice target must be JSON');
      const out = Array.isArray(v) ? [] : {};
      for (const key of Object.keys(v)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) throw fault('Invalid voice target key');
        chars += key.length; if (chars > 8192) throw fault('Voice target too large');
        out[key] = copy(v[key], depth + 1);
      }
      return Object.freeze(out);
    }
    if (!value || Array.isArray(value) || typeof value.label !== 'string' || !value.label.trim() || value.label.length > 160) throw fault('Voice target needs a label');
    return copy(value, 0);
  }
  function pinConversation(frame, appId) {
    const app = voiceApp(appId); if (!app) return null;
    const st = frames.get(frame), token = 'conversation-' + crypto.randomUUID();
    const pin = { appId, token, label: String(app.name || appId).slice(0, 160), target: null };
    try {
      if (!voiceAuthorized(st, appId) || !st.doc || st.appId !== appId) throw fault('App frame unavailable');
      const receiver = receiverOf(st);
      if (typeof receiver?.snapshot !== 'function' || typeof receiver?.receive !== 'function') throw fault('Voice receiver unavailable');
      const target = receiver.snapshot();
      if (target === null) return null; // deliberate inactive view, unlike absent/broken receiver
      pin.target = freezeTarget(target);
      pin.label = pin.target.label;
      conversationPins.set(token, { st, doc: st.doc, receiver, target: pin.target });
    } catch (_) { /* Keep a sealed unavailable destination, not a null/fallback route. */ }
    return Object.freeze(pin);
  }
  async function deliverConversation(pin, message) {
    const held = conversationPins.get(pin?.token);
    const authorize = () => {
      if (!held || pin.appId !== held.st.appId || !voiceAuthorized(held.st, pin.appId) || !valid(held.st, held.doc) || receiverOf(held.st) !== held.receiver)
        throw fault('App view closed, reloaded or unavailable · recording kept; copy transcript from Recordings');
    };
    authorize();
    if (!message || !/^[A-Za-z0-9_-]{8,100}$/.test(message.request_id || '') || typeof message.text !== 'string' || !message.text.trim() || message.text.length > 12000 || message.files?.length)
      throw fault('App voice input accepts text only, up to 12000 characters · original kept');
    const receipt = await held.receiver.receive(Object.freeze({ request_id: message.request_id, text: message.text, target: held.target }), authorize);
    // Receipt is evidence of durable admission even if focus changed during POST.
    if (receipt?.accepted !== true || receipt.request_id !== message.request_id) throw fault('App receipt uncertain · original kept');
    return { accepted: true, request_id: message.request_id };
  }
  // Same policy as chats.js openHosted (WizLauncher.hasHostedThread): every installed Wizard app may lay the real
  // Chats thread over its own window (wizard-ux issue 1838).
  // `sandboxed`: a window under the browser boundary, verified by boundaryLive (its document can't be read).
  function hostedThreadAuthorized(st, sandboxed = false) {
    if (!st || !window.WizLauncher?.hasHostedThread(st.appId) || !(sandboxed ? boundaryLive(st) : valid(st, st.doc)) || typeof st.openThread !== 'function') return false;
    const app = apps().find(a => a.id === st.appId && a.kind === 'wizard' && a.url);
    try { return !!app && new URL(app.url, location.href).href === st.url.href; } catch (_) { return false; }
  }
  /* Media viewer, Back, thread links and the Update ready reload plan: core/app-services-windows.js. */
  const { boundaryMedia, commitReload, contextDraft, keepDrafts, keepMessage, mediaRevoke, mediaView, navBack, ownsThreadLink, prepareReload, reloadPlan, restoreReturn, threadHas, threadOpen, updateFrames } = window.WizCore.servicesParts.windows({ apps, changed, fault, frames, from, ORIGIN, reconcile, uid, valid, VERSION, within });
  /* Closed means closed (James, 19 Oct 2026). Each shell reports the app ids that still have a window after a
   * close; any app outside that set loses its microphone at once (its take is saved for recovery, never
   * discarded). Hidden desks, Back and frame reloads keep the window, so they never reach this. */
  function appsClosed(openIds) {
    const open = new Set([...(openIds || [])].filter(Boolean)), cap = window.WizAppCapture;
    if (!cap?.closeApp) return [];
    reconcile(); // a still-mounted frame of the app (any surface) also counts as open
    for (const f of frames.values()) if (f.frame.isConnected && !f.frame.dataset?.voiceService) open.add(f.appId);
    const st = cap.getState?.() || {}, owners = new Set();
    if (st.active && st.appId) owners.add(st.appId);
    const stopped = [];
    for (const appId of owners) if (!open.has(appId)) {
      try { stopped.push(cap.closeApp(appId).catch(() => null)); } catch (_) {}
    }
    return stopped;
  }
  // The shell registers its window model once; every frame detach (a window closing) then re-checks it.
  let openProvider = null, sweepTimer = 0;
  function trackOpenApps(fn) { openProvider = typeof fn === 'function' ? fn : null; }
  function queueSweep() {
    if (!openProvider || sweepTimer) return;
    sweepTimer = setTimeout(() => { sweepTimer = 0; try { appsClosed(openProvider()); } catch (_) {} }, 0);
  }
  // Installed providers may opt into cold command handling with the existing
  // `provides` capability list. The app owns grammar; core only warms its page.
  const voiceFrames = new Map();
  let warmingVoice = false;
  function warmVoice() {
    if (warmingVoice || !document.createElement || !document.body) return;
    warmingVoice = true;
    try {
    // Browser owner boundary (wizard-os#133, box switch): no hidden app frames. They would run app code unsandboxed and
    // out of sight, and voice commands need same-origin access; any already warmed are removed.
    const wanted = window.WizBrowserBoundary?.enabled ? new Map() : new Map(apps().filter(a => a.provides?.includes('voice-commands')).slice(0, 64).map(a => [a.id, a]));
    for (const [id, entry] of voiceFrames) if (!wanted.has(id) || wanted.get(id).url !== entry.url) { entry.detach(); entry.frame.remove(); voiceFrames.delete(id); }
    for (const [id, app] of wanted) {
      if (voiceFrames.has(id)) continue;
      let url; try { url = new URL(app.url, location.href); } catch (_) { continue; }
      if (url.origin !== location.origin) continue;
      const frame = document.createElement('iframe'); frame.className = 'appframe'; frame.hidden = true; frame.dataset.voiceService = id;
      frame.setAttribute('allow', "geolocation 'none'"); // never location for a hidden app frame (wizard-ux issue 1629)
      frame.src = url.href; frame.style.display = 'none'; frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('tabindex', '-1');
      document.body.appendChild(frame);
      const detach = attach(frame, {appId:id, path:app.url});
      voiceFrames.set(id, {frame, detach, url:app.url});
    }
    } finally { warmingVoice = false; }
  }
  addEventListener('wizard:apps', warmVoice);
  addEventListener('DOMContentLoaded', warmVoice);
  setTimeout(warmVoice, 0);
  const voiceClaims = new Map();
  function voiceCommand(text, context) {
    if (typeof text !== 'string' || !text.trim() || text.length > 8000) return null;
    const meta = Object.freeze({stage:context.stage, kind:context.kind, view:Object.freeze({kind:String(context.view?.kind || ''), appId:String(context.view?.appId || '')})});
    for (const app of apps()) for (const st of frames.values()) {
      try {
        const handler = st.client?.voiceCommands;
        if (st.appId !== app.id || typeof handler?.claims !== 'function' || typeof handler?.receive !== 'function' || !valid(st, st.doc)) continue;
        if (handler.claims(text, meta) !== true || !valid(st, st.doc)) continue;
        const token = uid();
        if (voiceClaims.size >= 32) voiceClaims.delete(voiceClaims.keys().next().value);
        voiceClaims.set(token, {st, doc:st.doc, handler, text, meta});
        return {action:'app_voice', appId:st.appId, token};
      } catch (_) {} // An app's bad claim cannot swallow shell commands.
    }
    return null;
  }
  function runVoiceCommand(command, done) {
    const claim = voiceClaims.get(command.token); voiceClaims.delete(command.token);
    if (!claim || !valid(claim.st, claim.doc) || claim.st.client?.voiceCommands !== claim.handler) return false;
    try {
      Promise.resolve(claim.handler.receive(claim.text, claim.meta)).then(ok => done?.(ok === true), () => done?.(false));
      return true;
    } catch (_) { done?.(false); return false; }
  }
  // Per app id, over every window of that app: 2 at once, and 30 files or 150 MB in any 10 minutes.
  const TRANSCRIBE = Object.freeze({ at: 2, calls: 30, bytes: 150 * 1024 * 1024, window: 10 * 60 * 1000 });
  const transcribeUse = new Map();
  function transcribeBudget(appId, file, now = Date.now()) {
    const use = transcribeUse.get(appId) || { running: 0, log: [] };
    use.log = use.log.filter(e => now - e.at < TRANSCRIBE.window);
    const size = Number(file?.size) || 0, spent = use.log.reduce((n, e) => n + e.size, 0);
    if (use.running >= TRANSCRIBE.at || use.log.length >= TRANSCRIBE.calls || spent + size > TRANSCRIBE.bytes) throw fault('Transcription budget for this app is used up for now');
    use.running++; use.log.push({ at: now, size }); transcribeUse.set(appId, use);
    let done = false;
    return () => { if (!done) { done = true; use.running--; } };
  }
  /* A sandboxed window's services (vault, Wizard ID, recording, net.fetch, streams, WebSockets): core/app-services-boundary.js. */
  const { boundaryCapture, boundaryIdentity, boundaryNet, boundaryVault, boundaryWsClose, boundaryWsOpen, boundaryWsSend, captureForget, holdFor, wsCloseAll } = window.WizCore.servicesParts.boundary({ apps, boundaryLive, changed, fault, frames, identityParams, inFront, ORIGIN, uid, vaultCall, whenInFront, within });
  async function boundaryVoiceCall(st, frame, args, ctx) {
    const V = window.WizVoiceCall, B = window.WizBrowserBoundary, op = String(args?.op || '');
    if (!V) return { voice: op === 'available' ? { available: false } : null };
    if (op === 'open' && !ctx?.tapped) throw fault('voice:needs_tap');
    const gen = B.gen(frame), rest = { ...(args || {}) }; delete rest.op;
    let value;
    try {
      value = await V.serve(st.appId, op, rest, (event, data, id) => {
        if (!boundaryLive(st) || B.gen(frame) !== gen) { V.endFor(st.appId); return; }
        B.notice(frame, 'voice', { id, event, value: data });
      });
    } catch (e) { throw fault('voice:' + (/^[a-z_]{1,32}$/.test(String(e?.code)) ? e.code : 'failed')); } // the code crosses (app-client)
    return { voice: value };
  }
  if (window.WizBrowserBoundary?.serve) {
    window.WizBrowserBoundary.serve((frame, method, args, ctx) => {
      const st = frames.get(frame);
      if (!boundaryLive(st)) throw fault('App window not verified');
      if (method === 'badge.set') { setBadge(st.appId, args?.n, args?.more === true); st.badged = true; return true; }
      if (method === 'agents.read' || method === 'agents.set') return agentAccess(st, method, args, ctx);
      if (method === 'tabs.set') return setTabs(st, args?.tabs);
      if (method === 'menu.set') return setMenu(st, args?.items);
      if (method === 'chat.actions') return setChatActions(st, args?.actions);
      if (method === 'titlebar.set') {
        // The page's own address, only as the base for relative links (each link must still stay inside the app).
        let base = null; try { if (typeof args?.base === 'string' && args.base.length <= 2048) { const u = new URL(args.base); if (within(u, st.url)) base = u.href; } } catch (_) {}
        return setTools(st, args?.tools, base);
      }
      // A link the page's own tap opens outside its window (a new tab, another site, another app, window.open):
      // browser-boundary.js already checked a real tap in this focused, visible window. The shell opens it the way it
      // does for a same-origin app (core/links.js follow: the link sheet, an app window, the owner's browser, the image
      // viewer or a download). Only the address crosses; a relative one resolves against the page's own address.
      if (method === 'link.open') {
        const href = typeof args?.href === 'string' && args.href.length <= 8192 ? args.href : '';
        if (!href) return false;
        let base = st.url; try { if (typeof args?.base === 'string' && args.base.length <= 2048) { const u = new URL(args.base); if (within(u, st.url)) base = u; } } catch (_) {}
        let u; try { u = new URL(href, base); } catch (_) { return false; }
        if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
        // A download link to the app's own file (the browser ignores `download` for an opaque page): saved by the shell,
        // as for a same-origin app, only inside the window's own app path.
        if (args?.download === true) {
          if (!within(u, st.url) || window.WizBrowserBoundary?.ownerRoute?.(u.href)) return false;
          const name = typeof args.name === 'string' ? args.name.replace(/[\\/\u0000-\u001f]/g, '').slice(0, 255) : '';
          return window.WizLinks?.download ? window.WizLinks.download(u.href, name) === true : false;
        }
        return window.WizLinks?.follow ? window.WizLinks.follow(st.frame, u.href, { browse: args?.browse === true }) === true : false;
      }
      // Sharing out: browser-boundary.js already checked a real tap in this visible window. The shell's own share
      // sheet always opens (never `direct`), so the owner picks where it goes; the app gets only the outcome.
      if (method === 'share.text') {
        const payload = {};
        for (const k of ['text', 'title', 'url']) if (typeof args?.[k] === 'string' && args[k]) payload[k] = args[k];
        if (payload.url && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(payload.url)) {
          // A relative link resolves against the page's own address, which must be inside the app.
          let base = null; try { if (typeof args?.base === 'string' && args.base.length <= 2048) { const u = new URL(args.base); if (within(u, st.url)) base = u; } } catch (_) {}
          try { payload.url = new URL(payload.url, base || st.url).href; } catch (_) { return 'unsupported'; }
        }
        return window.WosChat?.sharePayload ? window.WosChat.sharePayload(payload) : 'unsupported';
      }
      if (method === 'share.file') {
        const file = args?.file;
        if (!file || !['[object Blob]', '[object File]'].includes(Object.prototype.toString.call(file))) return 'unsupported';
        const title = typeof args?.options?.title === 'string' ? args.options.title.slice(0, 1024) : undefined;
        return window.WosChat?.shareFile ? window.WosChat.shareFile(file, { title, direct: false }) : 'unsupported';
      }
      // Share to Wizard: browser-boundary.js already checked a real tap in this visible window. The shell's own Send to
      // <agent> sheet opens; the owner reads it and sends or cancels. It sends only while this same document is still
      // the verified app in this window (gen), and a shell update waits while the sheet is open.
      if (method === 'share.wizard') {
        if (!window.WizShareWizard) return 'unsupported';
        const data = { files: args?.files ?? [], text: args?.text ?? '', title: args?.title ?? '' };
        window.WizShareWizard.valid(data);
        const gen = window.WizBrowserBoundary.gen(frame);
        // This hold is the shell's own sheet's: it lasts until the sheet settles, also across a reload of the window.
        const id = holdFor(st, 'Share to Wizard'); (st.sheetHolds ||= new Set()).add(id);
        return Promise.resolve(window.WizShareWizard.wizard(data, () => boundaryLive(st) && window.WizBrowserBoundary.gen(frame) === gen))
          .finally(() => { st.sheetHolds.delete(id); if (st.holds.delete(id)) changed(); });
      }
      // Update holds: the app's unsaved work makes a shell update wait. They belong to the document now in the window and
      // end with it (onReset). No keep callback crosses the boundary, so such a hold always waits (never skipped).
      if (method === 'update.hold') return holdFor(st, args?.reason);
      if (method === 'update.release') { const id = args?.id; if (typeof id !== 'string' || !st.holds.delete(id)) return false; changed(); return true; }
      // The box's one transcriber, within a per-app budget (an app could otherwise spend the owner's transcription
      // provider without limit). No microphone or provider credential crosses the frame.
      if (method === 'voice.transcribe') {
        const take = transcribeBudget(st.appId, args?.file);
        return transcribeFile(args?.file, { language: args?.language }).finally(take);
      }
      if (method === 'lookup.explain') return lookupExplain(st.appId, args);
      // A live voice call (core/voice-call.js, switch wizard/voice-call): the shell opens the microphone and the call only
      // right after a real tap in this window, plays the model and shows the mic indicator; the call's events go only to
      // the document that opened it, and a new document in the window ends it.
      if (method === 'voice.call') return boundaryVoiceCall(st, frame, args, ctx);
      // Receiving shares (docs/SHARE-SHEET.md): the same per-app ops a same-origin frame uses, always for this window's
      // installed app id (never one the page names). An item stays pending, claimed by this window, until the app acks
      // that it placed it; browser-boundary.js lets only the item's own share fields cross.
      if (method === 'share.receive') return !!shareOps?.register(st.appId, { accepts: args?.accepts, targets: args?.targets });
      if (method === 'share.targets') return !!shareOps?.setTargets(st.appId, args?.targets);
      if (method === 'share.pending') return shareOps?.pending(st.appId, { owner: st, alive: () => boundaryLive(st) }) || [];
      if (method === 'share.pick') {
        if (args?.check !== true && !ctx?.tapped) throw fault('Attaching a file needs a tap in the app');
        const gen = window.WizBrowserBoundary.gen(frame);
        return pickShare(st, args, () => boundaryLive(st) && window.WizBrowserBoundary.gen(frame) === gen);
      }
      if (method === 'share.ack') return typeof args?.id === 'string' && !!shareOps?.ack(st.appId, args.id);
      // Lower Wizard Music while this app plays a short sound. The window owns the duck: a new document or closing the
      // window restores the music (onReset, reset).
      if (method === 'audio.duck') return window.WizBackgroundAudio?.duck ? window.WizBackgroundAudio.duck(st, args?.on === true) : false;
      // Wizard's own Allow sheet (allowAccess); browser-boundary.js already required a real tap in this window.
      if (method === 'access.allow') return allowAccess(st, args, ctx?.tapped, () => boundaryLive(st));
      if (method === 'vault.has' || method === 'vault.seal' || method === 'vault.open' || method === 'vault.forget') return boundaryVault(st, frame, method.slice(6), args);
      if (['identity.info', 'identity.sign', 'identity.nip44_encrypt', 'identity.nip44_decrypt'].includes(method)) return boundaryIdentity(st, frame, method.slice(9), args);
      if (method.startsWith('capture.')) return boundaryCapture(st, frame, method, args, ctx);
      // The app's own saved settings (its localStorage stand-in, core/app-client.js): always the window's installed
      // app id, never one the page names.
      if (method === 'storage.load') return window.WizBrowserBoundary.appStorage.load(st.appId);
      if (method === 'storage.save') return !removedSince(st) && window.WizBrowserBoundary.appStorage.save(st.appId, args?.ops);
      // Its IndexedDB (the stand-in in core/app-client.js), the same way. After a change, the app's other windows read
      // that database again before their next transaction.
      if (method === 'idb.load') return window.WizBrowserBoundary.appIdb.load(st.appId, args?.name);
      if (method === 'idb.list') return window.WizBrowserBoundary.appIdb.list(st.appId);
      if (method === 'idb.commit' || method === 'idb.drop') {
        if (method === 'idb.commit' && removedSince(st)) return false;
        const B = window.WizBrowserBoundary, name = args?.name;
        return (method === 'idb.commit' ? B.appIdb.commit(st.appId, name, args?.ops, args?.base) : B.appIdb.drop(st.appId, name)).then(v => {
          const ok = v === true || !!v?.idb;
          if (ok) for (const o of frames.values()) if (o !== st && o.appId === st.appId && boundaryLive(o)) B.notice(o.frame, 'idb', { name });
          return v;
        });
      }
      if (method === 'net.fetch') return boundaryNet(st, args);
      if (method === 'net.abort') { const c = typeof args?.key === 'string' ? st.netCalls?.get(args.key) : null; if (!c) return false; c.abort(); st.netCalls.delete(args.key); return true; }
      // How much of a streamed answer the page has taken (see netPump): the shell may read on.
      if (method === 'net.ack') { const fl = typeof args?.key === 'string' ? st.netFlows?.get(args.key) : null; if (!fl) return false; fl.ack(Number(args.n)); return true; }
      // The app's own WebSocket (see boundaryWsOpen): open, a message from the page, close.
      if (method === 'ws.open') return boundaryWsOpen(st, args);
      if (method === 'ws.send') return boundaryWsSend(st, args);
      if (method === 'ws.close') return boundaryWsClose(st, args);
      // The shell's photo viewer and the app's navigation calls (WizardApp.media.view, WizardApp.nav.*), with the
      // same rules as for a same-origin window (see mediaView). A context draft's receipt stays in the shell.
      if (method === 'media.view') return boundaryMedia(st, args);
      if (method === 'nav.back') return navBack(st);
      if (method === 'nav.openContextDraft') return !!contextDraft(st, args);
      if (method === 'nav.openThread') return threadOpen(st, args?.id, args?.opts, hostedThreadAuthorized(st, true));
      if (method === 'nav.hasThread') return threadHas(st, args?.id, args?.agent, hostedThreadAuthorized(st, true));
      throw fault('Not available');
    });
    window.WizBrowserBoundary.onReset(frame => {
      const st = frames.get(frame); if (!st) return;
      if (st.tools) setTools(st, null);
      if (st.tabs) setTabs(st, null);
      dropMenu(st); // (its client sends the menu again)
      dropChatActions(st); // the old document's chat actions go with it (its client sends them again)
      window.WizBackgroundAudio?.duck?.(st, false); // the old document's duck ends with it
      captureForget(st, window.WizBrowserBoundary.gen(frame)); // its recording events and preparations end; the recorder keeps going
      for (const c of st.netCalls?.values() || []) c.abort(); // the old document's backend calls stop; no page gets their answers
      st.netCalls?.clear(); st.netFlows?.clear();
      wsCloseAll(st); // and its sockets close
      mediaRevoke(st); // and the shell's blob: copies of its pictures go
      // A new document: the old one's holds end with it (its client places its holds again on the new channel). An open
      // Send to sheet is the shell's, not the document's: its hold stays until the sheet settles.
      let gone = false;
      for (const id of [...st.holds.keys()]) if (!st.sheetHolds?.has(id)) { st.holds.delete(id); st.drafts?.delete(id); gone = true; }
      if (gone) changed();
    });
  }
  // The shell is about to load a page in this window itself (location.replace keeps src as it was): see trackNav.
  // `url`: where it goes, so a new `#place` in the same document keeps the page's channel (browser-boundary.js moving).
  const expectLoad = (frame, url) => { const st = frames.get(frame); if (!st) return; st.navExpect = true; window.WizBrowserBoundary?.moving?.(frame, url); };
  window.WizAppServices = Object.freeze({ bindHold, tookHold, expectLoad, fresh: Object.freeze({ tick: freshTick, tool: freshTool, look: lookTick }), voiceCommand, runVoiceCommand, authorized: frame => { const st = frames.get(frame); return valid(st, st?.doc); }, version: VERSION, claimShare, attach, connect, back, home, guardBack, ownsThreadLink, appsClosed, trackOpenApps,
    titlebar: Object.freeze({ render: renderTools }),
    menu: Object.freeze({ of: menuOf, onBar: menuOnBar }), // an app's own bar-tile menu (wizard-ux issues 2854, 2860)
    chatActions, // an app's quick actions for its new chats (wizard-ux issue 2629, on for everyone)
    frame: () => true, // the one app frame, on for everyone (wizard-ux issue 2544); core/appearance-host.js tells apps through it
    orb: Object.freeze({ of: orbOf, tap: orbTap, presenter(fn) { orbShown = typeof fn === 'function' ? fn : () => false; } }),
    voiceInput: Object.freeze({ pin: pinConversation, deliver: deliverConversation }),
    conversation: Object.freeze({ pin: pinConversation, deliver: deliverConversation }),
    update: Object.freeze({ busy, announce, available: () => available, reloadPlan, keepDrafts, prepareReload, commitReload, frames: updateFrames }),
    inspect: () => { reconcile(); return [...frames.values()].map(st => ({ appId: st.appId, path: st.url.pathname, ready: !!st.doc, holds: [...st.holds.values()], suspect: !!st.suspect })); },
  });
})();
