/* Wizard UX core: banners that sit above every screen, in both shells (feature/chat-polish).
 *
 *   Connection  "Offline — …" / "Reconnecting…" / "Back online" (2 s), from the browser's online state and
 *               from whether the last Wizard read worked (WizLive.error === 'offline').
 *   Critical    "N critical issues need attention · View" (opens Chats on the phone) for threads Wizard marked critical
 *               (attention_level === 'critical'), except ones already shown as errors and the thread in front.
 *   Fatal       "Wizard needs attention · <message> · Reload": the shell failed to start (an uncaught error and
 *               no shell API a few seconds after load), or a caller hands one over with WizCore.status.fatal().
 *
 * Loaded right after core/config.js so it can see boot errors. A shell plugs in with
 *   WizCore.status.attach({ openChats(), inboxOpen(), current() })     current() = the thread in front, or ''
 * Back: WizCore.status.back() closes the fatal card (Chats' closeOverlay asks it first), the offline pop-up or the "Back
 *   after a restart" pill, returns a step name or ''.
 */
(() => {
  'use strict';
  const C = window.WizCore = window.WizCore || {};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const agent = () => { try { return window.WizConfig?.agent() || 'Wizard'; } catch (e) { return 'Wizard'; } };
  let netOpen = false;
  /* Restart notice (on for everyone, humanitylabs-org/wizard-os#1650; the switch wizard/restart-notice is gone).
   * Before a planned restart the box says what restarts, why and for how long (Agent Service /wizard/health
   * `restart_notice`, read by core/reach.js and handed over as the 'wos:restart-notice' event; a WizardOS update
   * counts too). The shell keeps it on this device while the box is gone, so the pill says "Oscar is restarting ·
   * System update · usually back in about 2 min · 0:45" instead of "Reconnecting…". With no notice it says "Can't
   * reach your server since 9:20 · retrying" and offers the Troubleshooter only after a few minutes. Once back:
   * "Back after a restart (system update, 2 min)". */
  const RN_KEY = 'wos.restart-notice.v1';
  const RN_OFFER_MS = 3 * 60e3, RN_LATE_MS = 2 * 60e3, RN_BACK_MS = 8000, RN_CHAT_MS = 3 * 60e3, RN_KEEP_MS = 30 * 60e3;
  let rn = null, rnBack = '', rnBackT = 0, rnDone = '', rnInChat = false, rnMiss = false;
  const rnBoot = Date.now();
  let rnLoaded = false;
  function rnLoad() {
    if (rn || rnLoaded) return;
    rnLoaded = true; // read once; after that this page's own copy is the truth
    try { const v = JSON.parse(localStorage.getItem(RN_KEY) || 'null'); if (v && Number.isFinite(v.since) && Date.now() - v.since < RN_KEEP_MS) rn = v; } catch (_) {}
  }
  function rnSave() { try { if (rn) localStorage.setItem(RN_KEY, JSON.stringify(rn)); else localStorage.removeItem(RN_KEY); } catch (_) {} }
  function rnSet(at, what, reason, expect) {
    if (at === rnDone) return;
    rnLoad();
    if (rn && rn.at === at) return;
    // A second notice for the same outage (the Agent Service's own stop after the computer's shutdown hook) keeps
    // when it started and, when it gives none, the reason already known.
    try { window.WizReach?.noteBack?.(''); } catch (_) {} // a new restart replaces the last one's back line
    rn = { at, what, reason: reason || rn?.reason || '', expect: Math.max(1, Math.min(3600, Number(expect) || 120)), since: rn ? rn.since : Date.now(), down: !!rn?.down };
    rnSave();
  }
  // The restart is over: say so once, in plain words, and forget it.
  function rnFinish() {
    rnLoad(); if (!rn) return;
    const took = Date.now() - rn.since, done = rn;
    rnDone = rn.at; rn = null; rnSave(); rnWatch(false);
    if (!done.down && took < 5000) return; // a restart nobody could notice needs no line
    // Mid-sentence: "system update", but names keep their capitals ("Hermes update", "WizardOS update").
    // A WizardOS update the agent stayed up through is not a restart (issue 2956).
    const why = done.reason ? (/^(System|App|Apps|Update|Security|Kernel|Planned|Scheduled)\b/.test(done.reason) ? done.reason.charAt(0).toLowerCase() + done.reason.slice(1) : done.reason) + ', ' : '';
    const mins = Math.max(1, Math.round(took / 60e3));
    const line = rnIsUpdate(done) && !done.down ? `WizardOS updated (${mins} min)` : `Back after a restart (${why}${mins} min)`;
    // One short line in the open chat (where the message box is), kept for a couple of minutes so it is still there
    // when the phone is picked up again; with no chat on screen, the top pill says it for a moment.
    rnInChat = false;
    try { rnInChat = window.WizReach?.noteBack?.(line, RN_CHAT_MS) === true; } catch (_) {}
    rnBack = line;
    clearTimeout(rnBackT); rnBackT = setTimeout(() => { rnBack = ''; render(); }, RN_BACK_MS);
  }
  // The owner tapped, swiped or pressed Back on the pill: gone at once, here and in the chats (wizard-ux issue 3312).
  const rnPill = () => !!rnBack && !rnInChat && !rn && !osUpdating();
  function rnDismiss() {
    if (!rnPill()) return false;
    rnInChat = true; log('restart:dismiss');
    try { window.WizReach?.endBack?.(); } catch (_) {}
    render(); return true;
  }
  function rnHealth(n) {
    rnMiss = false;
    if (n && typeof n === 'object' && typeof n.at === 'string') rnSet(n.at, String(n.what || 'system'), typeof n.reason === 'string' ? n.reason.slice(0, 80) : '', n.expect_s);
    // The box answers with no notice: the restart is over. An update's own notice ends when the update does, also
    // when this page was reloaded during it and never saw the update end. Right after a reload the updates status is
    // not read yet (WosUpdates.updating is false until then): the update is still on, or its clock would restart at
    // 0:00 on every reload (issue 2956).
    else { rnLoad(); if (rn && (!rnIsUpdate(rn) || (osKnown() && !osUpdating()))) rnFinish(); }
  }
  // Each WizardOS update gets its own identity, so a second update in the same session is told too.
  const rnIsUpdate = n => String(n?.at || '').startsWith('os-update:');
  // The App Manager's update status (core/os-updates.js): read once since this page loaded (an older os-updates.js
  // without `read`, or none at all after a minute, counts as read), when the running install started (`started_at`,
  // epoch seconds; older App Managers never send it) and whether it only swaps the interface image (`quick`).
  const osKnown = () => { try { const U = window.WosUpdates; return U ? U.read !== false : Date.now() - rnBoot > 60e3; } catch (_) { return true; } };
  const osStart = () => { try { const t = Number(window.WosUpdates?.state?.started_at) * 1000; return Number.isFinite(t) && t > 0 ? Math.min(t, Date.now()) : 0; } catch (_) { return 0; } };
  // About how long: a quick update ~2 min, the full installer ~6 min (oscar-main, 15 Dec: 7 min; issue 2956).
  const osExpect = () => { try { return window.WosUpdates?.state?.quick === true ? 120 : 360; } catch (_) { return 360; } };
  function rnOsUpdate() {
    rnLoad();
    if (osUpdating()) {
      const start = osStart();
      rnSet(rn ? rn.at : `os-update:${start || Date.now()}`, rn ? rn.what : 'wizardos', rn ? rn.reason : 'WizardOS update', osExpect());
      // The update's own start and length, also for a notice kept from before a reload or one this page started.
      if (rnIsUpdate(rn)) { rn.expect = osExpect(); if (start) rn.since = start; rnSave(); }
    }
    else if (rnIsUpdate(rn) && osKnown()) rnFinish();
  }
  // While a restart is known, core/reach.js reads the box's health every 5 s (its restart cadence) instead of every
  // 30 s: an answer without the notice means it is back, also when no read of the shell failed in between (a Hermes
  // restart, a quiet phone screen); a read that fails means the box is gone.
  const rnWatch = on => { try { window.WizReach?.watchNotice?.(on); } catch (_) {} };
  addEventListener('wos:health-miss', () => { rnMiss = true; if (rn) { if (!rn.down) { rn.down = true; rnSave(); } render(); } });
  const rnClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const rnLate = () => !!rn && Date.now() - rn.since > rn.expect * 1000 + RN_LATE_MS;
  const rnHhmm = t => { try { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };
  // When the Troubleshooter may be offered (and pop up): 3 minutes, or for a planned restart once it is 2 minutes
  // past the time the box gave.
  const tooSoon = () => (rn ? !rnLate() : downFor() < RN_OFFER_MS);
  /* Connection trouble is a small pill at the top, after a grace so a momentary blip shows nothing. The checks open
   * only when the owner taps the pill, and a voice or capture starting tucks them away again (James, 1 Nov: no pop-up
   * for a short outage). After the offer time the Troubleshooter itself pops up, once per outage (James,
   * 15 Nov, issue 1472: "It should pop up"); closed, it stays closed, and Troubleshoot on the pill opens it again.
   * An unplanned drop offers it after RN_OFFER_MS (3 minutes, hidden time not counted); a planned restart only once
   * it runs RN_LATE_MS past the time the box gave, and is skipped while the Troubleshooter's own status says ok. */
  function captureBusy() {
    const shared = window.WizAppCapture?.getState?.();
    const voice = window.__wos?.voice || window.__wux?.voice;
    return !!(shared?.active || shared?.recording || shared?.hold || (voice && voice !== 'idle'));
  }
  function captureChanged(e) {
    if ((captureBusy() || (e?.detail?.state && e.detail.state !== 'idle')) && offOpen) dismissOffline(false);
  }
  addEventListener('click', e => {
    if (offOpen && !e.target?.closest?.('#wxOffline .wx-off-card')) dismissOffline();
  }, true);
  addEventListener('wizard-app-capture-state', captureChanged);
  addEventListener('wizard-voice-state', captureChanged);
  // A slow server flaps for a few seconds at a time and heals itself: wait longer before saying anything. A device
  // that reports itself offline is certain, so it keeps the short wait.
  // The phone with no network at all (airplane mode; core/poll-clock.js, which trusts the Android app's own signal over
  // navigator.onLine) is certain: it says so within a second, calmly, and nothing retries (issue 3140).
  const deviceOffline = () => { try { return window.WosPoll?.offline ? window.WosPoll.offline() : navigator.onLine === false; } catch (_) { return navigator.onLine === false; } };
  const graceMs = () => (deviceOffline() ? 800 : 8000);
  let netAlerted = false; // An online hint cannot retract feedback already shown in this outage.
  // Once per outage, and not again for 10 minutes even if Wizard flaps, so a closed Troubleshooter stays closed.
  const AUTO_AGAIN_MS = 10 * 60e3;
  let autoDone = false, autoAt = 0, autoProbe = null, autoProbeAt = 0;
  function autoTroubleshoot() {
    if (autoDone || autoProbe || document.hidden || captureBusy() || fatalOpen || (osUpdating() && !rn) || tooSoon()) return;
    if (autoAt && Date.now() - autoAt < AUTO_AGAIN_MS) { autoDone = true; return; }
    // Only as a window inside the shell: never leave the shell for the bare page by itself.
    if (typeof window.WizOpenApp !== 'function' || !window.WizReach?.open) return;
    if (Date.now() - autoProbeAt < 5000) return;
    // Ask the Troubleshooter first: when it says everything is ok, the owner has nothing to fix (issue 1828).
    autoProbeAt = Date.now(); const since = downSince;
    autoProbe = statusOk().then(okNow => {
      autoProbe = null;
      if (okNow) { log('net:troubleshooter-skip'); return; }
      if (autoDone || since !== downSince || !(net === 'offline' || net === 'reconnecting')) return;
      if (document.hidden || captureBusy() || fatalOpen || tooSoon()) return;
      autoDone = true; autoAt = Date.now(); log('net:troubleshooter');
      try { window.WizReach.open({ auto: true }); } catch (_) {}
    });
  }
  async function statusOk() {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 5000) : 0;
    try {
      const r = await fetch('/troubleshoot/api/status?source=connection-banner', { cache: 'no-store', credentials: 'same-origin', signal: ctl?.signal });
      return !!(r.ok && reachableBy(await r.json()));
    } catch (_) { return false; } finally { if (timer) clearTimeout(timer); }
  }
  // A Troubleshooter answer means Wizard is reachable unless a check on the route a read takes failed: a full disk or
  // low memory is its own warning, never an outage (issue 2689; the rule lives in core/reach.js).
  function reachableBy(body) {
    try { window.WizReach?.noteStatus?.(body); } catch (_) {}
    const rule = window.WizReach?.reachable;
    return typeof rule === 'function' ? rule(body) : body?.overall === 'ok';
  }
  let offReturn = null, downSince = 0, graceT = 0, offDismissed = false, offOpen = false, offChecks = null, offBusy = false, offT = 0, offN = 0, offHappy = 0;
  let H = {}, net = deviceOffline() ? 'offline' : 'online', restoredT = 0, critHidden = '', fatalMsg = '', fatalOpen = false;
  if (net === 'offline') downSince = Date.now(); // the device said offline at boot: the grace runs from now (render re-checks)
  /* Outage time counts only while the page is in front (issue 1828): a phone that comes back to Wizard after a read
   * failed in the background starts the grace from its return, instead of popping things up on the first render. */
  let hiddenAt = document.hidden ? Date.now() : 0, downHidden = 0;
  const hiddenPart = () => (downSince && document.hidden && hiddenAt ? Date.now() - Math.max(hiddenAt, downSince) : 0);
  const downFor = () => (downSince ? Date.now() - downSince - downHidden - hiddenPart() : 0);
  function armGrace() {
    clearTimeout(graceT); graceT = 0;
    const left = graceMs() - downFor();
    if (downSince && !netAlerted && left > 0) graceT = setTimeout(() => { graceT = 0; render(); }, left + 50);
  }
  document.addEventListener?.('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (downSince && hiddenAt) downHidden += Date.now() - Math.max(hiddenAt, downSince);
    hiddenAt = 0; armGrace(); render();
  });
  const log = s => { window.__statusLog = (window.__statusLog || []).concat(s).slice(-40); };

  /* ---------- boot errors → fatal card ---------- */
  const bootErrors = [];
  addEventListener('error', e => { if (!shellUp()) bootErrors.push(String(e.message || e.error || 'Script error')); }, true);
  addEventListener('unhandledrejection', e => { if (!shellUp()) bootErrors.push(String(e.reason?.message || e.reason || 'Promise rejected')); });
  let bootAttached = false, bootFatal = false, bootTimer = 0, bootLimit = 0;
  function shellUp() { return bootAttached || !!(window.__wos || window.__wux); }
  function checkBoot(expired = false) {
    if (shellUp() || document.documentElement.dataset.leaving) return;
    // Slow bootstrap/preferences are not a device failure. Only a real script
    // error uses the short watchdog; a missing shell gets a full 15 seconds.
    if (!expired && !bootErrors.length) return;
    // A boot error is most often a phone mixing cached files from two releases: reload once to fetch one matching
    // set before showing the card (Robert's iPhone, 24 Oct 2026). Once per minute per tab, so a real bug can't loop.
    if (bootErrors.length) try {
      const k = 'wos.bootReloadAt', t = +sessionStorage.getItem(k) || 0;
      if (Date.now() - t > 60e3) { sessionStorage.setItem(k, String(Date.now())); log('fatal:auto-reload'); location.reload(); return; }
    } catch (e) {}
    bootFatal = true;
    fatal(bootErrors.length ? `${agent()} couldn’t start on this device: ${bootErrors[0].replace(/^Uncaught\s+/, '').slice(0, 160)}` : `${agent()} is taking longer to open. Reload if it stays here.`);
  }
  addEventListener('load', () => {
    bootTimer = setTimeout(() => checkBoot(), 2500);
    bootLimit = setTimeout(() => checkBoot(true), 15000);
  });

  /* ---------- DOM ---------- */
  function host() { return document.getElementById('device') || document.body; }
  function box() {
    let el = document.getElementById('wxBanners');
    if (!el) { el = document.createElement('div'); el.id = 'wxBanners'; el.className = 'wx-banners'; host().appendChild(el); el.addEventListener('click', onClick); }
    return el;
  }
  function onClick(e) {
    if (e.target.closest('[data-wxback]')) { rnDismiss(); return; }
    if (e.target.closest('[data-wxoffopen]')) { openOffline(); return; }
    if (e.target.closest('[data-wxtroubleshoot]')) { window.WizReach?.open(); return; }
    if (e.target.closest('[data-wxmore]')) { netOpen = !netOpen; log('net:' + (netOpen ? 'open' : 'fold')); unfold(); return; }
    if (e.target.closest('[data-wxretry]')) { window.WosOutbox?.retryAll(); verifyWizard(true); LIVE()?.refresh(); return; }
    if (e.target.closest('[data-wxres-x]')) { resHidden = resSig(); log('resource:dismiss'); render(); return; }
    if (e.target.closest('[data-wxres]')) { log('resource:open'); window.WizReach?.open(); return; }
    if (e.target.closest('[data-wxcrit-x]')) { critHidden = critSig(); log('critical:dismiss'); render(); return; }
    if (e.target.closest('[data-wxcrit]')) { log('critical:open'); H.openChats?.(); render(); }
  }
  function unfold() {
    const b = document.querySelector?.('#wxBanners .wx-banner.net'); if (!b?.classList) return;
    b.classList.toggle('open', netOpen); b.querySelector('[data-wxmore]')?.setAttribute('aria-expanded', String(netOpen));
  }
  const LIVE = () => window.WizLive || null;
  // WizardOS is updating itself (core/os-updates.js reads the App Manager): runtipi, the apps and the Agent Service
  // restart, so an app page or a read can fail for a minute. Say so over every screen, in place of the connection pill
  // and the Troubleshooter pop-up, which would read as "broken" (wizard-ux#2367).
  const UPDATING = 'Your Wizard is updating. Back in a minute.';
  const osUpdating = () => { try { return window.WosUpdates?.updating === true; } catch (_) { return false; } };
  addEventListener('wos:os-update', () => { rnOsUpdate(); render(); });
  addEventListener('wos:restart-notice', e => { rnHealth(e?.detail ?? null); render(); });

  /* ---------- connection state ---------- */
  function setNet(n) {
    if (n === net || (n === 'online' && net === 'restored')) return;
    const was = net; clearTimeout(restoredT);
    // Coming back from offline/reconnecting says so for 2 s, then the banner goes; a blip nobody was told about
    // (shorter than the grace) comes back silently.
    if (n === 'online' && (was === 'offline' || was === 'reconnecting') && alerted()) {
      n = 'restored';
      restoredT = setTimeout(() => { if (net === 'restored') { net = 'online'; log('net:online'); render(); } }, 2000);
    }
    net = n; log('net:' + n);
    const down = n === 'offline' || n === 'reconnecting';
    rnLoad(); if (rn && down && !rn.down) { rn.down = true; rnSave(); } else if (rn && !down && (was === 'offline' || was === 'reconnecting')) rnFinish();
    if (down && !downSince) {
      downSince = Date.now(); downHidden = 0; armGrace();
      // An outage may be a WizardOS update this page hasn't heard about yet (Automatic, another device): ask now.
      try { window.WosUpdates?.load?.(true); } catch (_) {}
    }
    if (!down) { downSince = 0; downHidden = 0; netAlerted = false; autoDone = false; clearTimeout(graceT); graceT = 0; offDismissed = false; if (offOpen) recovered(); }
    render();
  }
  const alerted = () => downSince && (netAlerted || (netAlerted = downFor() >= graceMs()));
  // Browser connectivity is a hint: Android/VPN networks can report offline while
  // Wizard is reachable. Only fresh evidence may overrule an offline event:
  // a new successful live read, or a healthy same-origin Wizard status probe.
  let offlineReadAt = 0, evidenceGeneration = 0, liveEvidenceAt = 0, verifying = null, verifyAgain = false, verifiedAt = 0, probedGeneration = -1;
  function verifyWizard(force = false) {
    if (verifying) { if (force) verifyAgain = true; return verifying; }
    verifiedAt = Date.now();
    const generation = evidenceGeneration;
    verifying = (async () => {
      // AbortController + timer, not AbortSignal.timeout: iOS 16.0-16.3 WebViews lack it.
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 5000) : 0;
      try {
        const r = await fetch('/troubleshoot/api/status?source=connection-banner', { cache: 'no-store', credentials: 'same-origin', signal: ctl?.signal });
        const body = r.ok ? await r.json() : null;
        // Remember which evidence this probe beat, so later non-network emits keep it.
        if (body && reachableBy(body) && generation === evidenceGeneration) { probedGeneration = generation; log('net:verified'); setNet('online'); return true; }
      } catch (e) {} finally { if (timer) clearTimeout(timer); }
      return false;
    })().finally(() => {
      verifying = null;
      if (verifyAgain) { verifyAgain = false; verifyWizard(); }
    });
    return verifying;
  }
  function fromLive() {
    const L = LIVE(); if (!L) return;
    // A failed read leaves L.at alone, so failures carry their own errorAt: any new live
    // result (success or failure) invalidates a Wizard probe that started before it.
    const liveAt = Math.max(L.at || 0, L.errorAt || 0);
    if (liveAt && liveAt !== liveEvidenceAt) { liveEvidenceAt = liveAt; evidenceGeneration++; }
    if (L.ok && !L.error && L.at > offlineReadAt) return setNet('online');
    // A healthy probe stands until a newer offline event or live result moves the generation.
    if (probedGeneration === evidenceGeneration) return setNet('online');
    // The phone has no network (core/poll-clock.js stops every read meanwhile): offline, never "Can't reach".
    if (deviceOffline()) return setNet('offline');
    if (L.error) setNet('reconnecting');
  }
  addEventListener('offline', () => {
    const L = LIVE(); offlineReadAt = L?.at || 0; evidenceGeneration++;
    setNet('offline');
    // Verify against Wizard itself, even if the browser never emits 'online'.
    verifyWizard(); L?.refresh();
  });
  // Back online: ask at once (no backoff) and read the chats again; the outbox wakes its waiting sends itself.
  addEventListener('online', () => {
    setNet('reconnecting'); const L = LIVE();
    if (L) L.refresh(); else setNet('online');
    verifyWizard(true);
  });

  /* ---------- critical issues (legacy attention.ts) ---------- */
  const ERR = new Set(['failed', 'interrupted']);
  function criticals() {
    const L = LIVE(); if (!L?.ok) return [];
    const cur = H.current?.() || '';
    return L.sessions.filter(s => s.critical && !s.hidden && !s.archived && !ERR.has(s.status) && s.id !== cur);
  }
  const critSig = () => criticals().map(s => s.id).sort().join(',');
  /* ---------- the box's own trouble: storage almost full, memory low (issue 2689) ---------- */
  let resHidden = '';
  const resource = () => { try { return window.WizReach?.resource?.() || null; } catch (_) { return null; } };
  const resSig = () => { const r = resource(); return r ? `${r.id}:${r.detail}` : ''; };

  /* ---------- render ---------- */
  let lastHtml = '', lastSub = '';
  function render() {
    const parts = [];
    let rnSub = '';
    // This is connection feedback, not a second outbox. A saved message may wait on
    // upload, device storage or admission while chat reads work. Chats keeps its
    // delivery card and Retry; only failed connection evidence raises this banner.
    if (!(net === 'offline' || net === 'reconnecting')) netOpen = false;
    const updating = osUpdating();
    rnLoad();
    const restarting = !!rn;
    if (restarting) {
      // The planned restart the box announced: what, why, about how long, and how long it has been.
      if (net === 'offline' || net === 'reconnecting') autoTroubleshoot();
      rnWatch(true);
      const late = rnLate(), took = Date.now() - rn.since;
      // Two lines, so a phone shows all of it: who and why, then how long. A WizardOS update while the agent still
      // answers is WizardOS updating, not the agent restarting (issue 2956).
      const upd = rnIsUpdate(rn) && !rnMiss && net !== 'offline' && net !== 'reconnecting';
      const head = upd ? 'WizardOS is updating' : [`${agent()} is restarting`, rn.reason].filter(Boolean).join(' · ');
      const sub = rnSub = `${late ? 'Taking longer than usual' : `Usually ${upd ? 'done' : 'back'} in about ${Math.max(1, Math.round(rn.expect / 60))} min`} · ${rnClock(took)}`;
      parts.push(`<div class="wx-banner net reconnecting rn" role="status" aria-label="${esc(head + ' · ' + sub)}" data-wxnet="restarting"><span class="wx-row"><span class="wx-spin" aria-hidden="true"></span><span class="wx-s" data-wxrn>${esc(head)}</span>${late ? '<span class="wx-actions"><button type="button" data-wxtroubleshoot aria-label="Open the Troubleshooter">Troubleshoot</button></span>' : ''}</span><span class="wx-rn-sub">${esc(sub)}</span></div>`);
    }
    else if (updating) parts.push(`<div class="wx-banner upd" role="status" data-wxupd><span class="wx-spin" aria-hidden="true"></span><span class="wx-m">${esc(UPDATING)}</span></div>`);
    else if ((net === 'offline' || net === 'reconnecting') && alerted()) {
      if (captureBusy()) captureChanged();
      autoTroubleshoot();
      // Tucked away: one small pill that says what still works. Tapping it brings the checks back; its Troubleshoot
      // button opens the real Troubleshooter in one tap (issue 1472: the only visible way there during an outage, so
      // tests/offline-pill-troubleshoot.test.mjs fails if a redesign drops it).
      if (!offOpen && net === 'offline' && deviceOffline()) {
        // The phone itself has no network: one still line, no spinner and no retrying (core/poll-clock.js holds every
        // read until it is back). Troubleshoot still comes after a few minutes (issue 1472), where it says what to turn on.
        const line = 'You’re offline · showing saved chats';
        parts.push(`<div class="wx-banner net offline calm" role="status" title="Messages wait here and send when you’re back." data-wxnet="offline"><span class="wx-row"><span class="wx-i" aria-hidden="true"></span><button type="button" class="wx-s" data-wxoffopen aria-label="${esc(line)}. Show connection checks">${esc(line)}</button>${!tooSoon() ? '<span class="wx-actions"><button type="button" data-wxtroubleshoot aria-label="Open the Troubleshooter">Troubleshoot</button></span>' : ''}</span></div>`);
      }
      else if (!offOpen) {
        const kind = net === 'offline' ? 'offline' : 'reconnecting';
        const diagnosis = window.WizReach?.failure();
        const full = diagnosis?.message || 'Checking the connection to Wizard. Messages are kept on this device while we retry.';
        // The same request-neutral words every read surface uses (WizReach.label); a device that is simply offline
        // also says what still happens to what you write.
        let short = String(window.WizReach?.label?.('read', { diagnosis }) || diagnosis?.short || 'Reconnecting…').replace(/ · retrying$/, '');
        // An unplanned drop says since when, and the Troubleshooter is offered after a few minutes.
        const plain = kind === 'reconnecting' && /^(Reconnecting|Can’t reach Wizard)/.test(short);
        if (plain) short = `Can’t reach your server since ${rnHhmm(downSince)} · retrying`;
        const offer = !tooSoon();
        parts.push(`<div class="wx-banner net ${kind}" role="status" title="${esc(full)}" data-wxnet="${kind}"><span class="wx-row"><span class="wx-spin" aria-hidden="true"></span><button type="button" class="wx-s" data-wxoffopen aria-label="${esc(short)}. Show connection checks">${esc(short)}</button>${offer ? '<span class="wx-actions"><button type="button" data-wxtroubleshoot aria-label="Open the Troubleshooter">Troubleshoot</button></span>' : ''}</span></div>`);
      }
    }
    // The old chain stays as it was: "Back online" never shows beside the WizardOS update banner or a down pill.
    // Shown in the chat already: the pill stays quiet (no "Back online" either) for those few seconds.
    if (rnBack && !restarting && !updating) { if (!rnInChat) parts.push(`<div class="wx-banner net restored" role="status" data-wxnet="restored-restart" data-wxback title="Dismiss"><span class="wx-row"><span class="wx-i" aria-hidden="true">✓</span><button type="button" class="wx-s">${esc(rnBack)}</button></span></div>`); }
    else if (!restarting && !updating && net === 'restored' && !offHappy) parts.push(`<div class="wx-banner net restored" role="status" data-wxnet="restored"><span class="wx-i">✓</span><span class="wx-m">Back online</span></div>`);
    const crit = criticals(), sig = crit.map(s => s.id).sort().join(',');
    if (crit.length && sig !== critHidden && !H.inboxOpen?.()) {
      const n = crit.length;
      const detail = `Tap to see ${n === 1 ? 'the critical issue' : 'the critical issues'}.`;
      parts.push(`<div class="wx-banner crit" role="alert" data-wxcritbox><button class="wx-crit" data-wxcrit title="${esc(detail)}" aria-label="${n} critical ${n === 1 ? 'issue needs' : 'issues need'} attention. ${esc(detail)}"><span class="wx-i">!</span><span class="wx-m">${n} critical ${n === 1 ? 'issue needs' : 'issues need'} attention<small> · ${esc(detail)}</small></span><span class="wx-go" aria-hidden="true">View ›</span></button><button class="wx-x" data-wxcrit-x aria-label="Hide until something changes">×</button></div>`);
    }
    // Its own plain warning, never under the connection pill (issue 2689). × hides it until the report changes.
    const res = resource();
    if (res && resSig() !== resHidden) {
      const tip = `${res.title}. ${res.detail} Tap to open the Troubleshooter.`;
      parts.push(`<div class="wx-banner crit res" role="status" data-wxresbox><button type="button" class="wx-crit" data-wxres title="${esc(tip)}" aria-label="${esc(tip)}"><span class="wx-i">!</span><span class="wx-m">${esc(res.title)}<small> · ${esc(res.detail)}</small></span><span class="wx-go" aria-hidden="true">View ›</span></button><button type="button" class="wx-x" data-wxres-x aria-label="Hide until something changes">×</button></div>`);
    }
    const html = parts.join('');
    if (html === lastHtml && document.getElementById('wxBanners')) return;
    // Only the restart clock moved (every second): change its words in place, so the pill doesn't replay its
    // entrance animation and its spinner every tick (issue 2956).
    const cur = document.getElementById('wxBanners')?.querySelector?.('[data-wxnet="restarting"]');
    if (cur && rnSub && lastSub && rnSub !== lastSub && html.split(esc(rnSub)).join('\u0000') === lastHtml.split(esc(lastSub)).join('\u0000')) {
      const subEl = cur.querySelector?.('.wx-rn-sub');
      if (subEl) {
        subEl.textContent = rnSub;
        cur.setAttribute('aria-label', String(cur.getAttribute('aria-label') || '').split(lastSub).join(rnSub));
        lastHtml = html; lastSub = rnSub; return;
      }
    }
    lastHtml = html; lastSub = rnSub;
    const el = box(); el.innerHTML = html; el.hidden = !html; unfold();
    const pill = el.querySelector?.('[data-wxback]'); if (pill) C.swipeAway?.(pill, { min: 12, onDismiss: rnDismiss });
    // The unfolded diagnosis floats over the screen; only the one-line pill makes room.
    document.documentElement.style?.setProperty('--wx-banner-height', `${Math.ceil((el.getBoundingClientRect?.().height || 28) - (el.querySelector?.('.wx-banner.net.open .wx-m')?.getBoundingClientRect?.().height || 0)) + 10}px`);
    document.getElementById('device')?.classList.toggle('wx-on', !!html);
    document.documentElement.classList.toggle('wx-banner-on', !!html);
  }

  /* ---------- offline pop-up ---------- */
  const ROWS = [['internet', 'Internet'], ['tailscale', 'Tailscale'], ['wizard', 'Wizard']];
  const STATE_WORD = { ok: 'OK', slow: 'Slow', bad: 'Problem', wait: 'Waiting', skip: 'Skipped', run: 'Checking' };
  function offEl() {
    let el = document.getElementById('wxOffline');
    if (!el) {
      el = document.createElement('div'); el.id = 'wxOffline'; el.className = 'wx-off'; el.hidden = true;
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'false'); el.setAttribute('aria-labelledby', 'wxOffT');
      (document.body || document.documentElement).appendChild(el);
      el.addEventListener('click', e => {
        if (e.target.closest?.('[data-wxoffx]')) { dismissOffline(); return; }
        if (e.target.closest?.('[data-wxoffcheck]')) { offN = 0; window.WosOutbox?.retryAll?.(); verifyWizard(true); LIVE()?.refresh(); runChecks(); return; }
        if (e.target.closest?.('[data-wxoffhelp]')) { dismissOffline(); window.WizReach?.open(); }
      });
      el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation?.(); dismissOffline(); } });
    }
    return el;
  }
  // The offline card (Calm offline card, on for everyone since humanitylabs-org/wizard-ux#2665): one dotted path,
  // one short next step with its detail muted, a small Check again with the automatic re-check time. Built from the
  // shared kit's .wz-card panel; its look is in core/status-calm.css, coloured by the skin.
  function calmFix(c) {
    if (!c) return ['', ''];
    if (c.internet?.state === 'bad') return ['Turn on Wi‑Fi or mobile data.', 'Or turn off airplane mode.'];
    if (c.tailscale?.state === 'bad') return c.tailnet
      ? ['Turn on Tailscale on this device.', 'If it’s already on, your Wizard’s computer may be off or asleep.']
      : ['Check this device can reach your Wizard’s address.', 'The computer running it may be off or asleep.'];
    if (c.wizard?.state === 'slow') return ['Your Wizard is busy.', 'Messages send by themselves.'];
    if (c.wizard?.state === 'bad') return ['Your Wizard isn’t answering properly.', 'It usually recovers within a minute.'];
    if (c.internet?.state === 'slow' || c.tailscale?.state === 'slow') return ['Connected, just slow.', ''];
    return ['', ''];
  }
  let offNextAt = 0, offTick = 0;
  const nextText = () => { const s = Math.max(0, Math.ceil((offNextAt - Date.now()) / 1000)); return offBusy ? 'Checking…' : offNextAt && s ? `Checking again in ${s} s` : ''; };
  function tickNext() {
    clearInterval(offTick); offTick = 0;
    if (!offOpen || offHappy) return;
    offTick = setInterval(() => { const n = document.querySelector?.('#wxOffline [data-wxoffnext]'); if (!offOpen || !n) { clearInterval(offTick); offTick = 0; return; } n.textContent = nextText(); }, 1000);
  }
  function calmCard(c, happy) {
    const offlineDevice = deviceOffline() || c?.internet?.state === 'bad';
    const title = happy ? 'Back online' : offlineDevice ? 'You’re offline' : 'Can’t reach your Wizard';
    const step = ([key, label]) => {
      const st = happy ? 'ok' : c?.[key]?.state || 'run';
      const name = key === 'tailscale' && c && !c.tailnet ? 'Network' : label;
      const word = STATE_WORD[st] || '';
      return `<li class="wx-step ${st}" data-wxck="${key}" title="${esc(happy ? 'Working' : c?.[key]?.detail || word)}"><i aria-hidden="true"></i><span>${esc(name)}</span><span class="wx-sr"> · ${esc(word)}</span></li>`;
    };
    const [fix, more] = happy ? ['', ''] : calmFix(c);
    const canHelp = !happy && c && c.tailscale?.state !== 'bad' && c.internet?.state !== 'bad' && c.tailscale?.state !== 'wait';
    return `<div class="wz-card wx-off-card wx-calm" tabindex="-1"><button type="button" class="wz-icon-button ghost wx-off-x" data-wxoffx aria-label="Hide. Keep using saved chats">×</button>`
      + `<h2 id="wxOffT">${esc(title)}</h2>`
      + `<ol class="wx-path" aria-label="Connection checks">${ROWS.map(step).join('')}</ol>`
      + (fix ? `<p class="wx-fix" role="status">${esc(fix)}${more ? `<small>${esc(more)}</small>` : ''}</p>` : '')
      + (happy ? '' : `<div class="wx-calm-act"><button type="button" class="wx-link" data-wxoffcheck${offBusy ? ' disabled' : ''}>Check again</button>${canHelp ? '<button type="button" class="wx-link" data-wxoffhelp>More help</button>' : ''}<span class="wx-next" data-wxoffnext aria-live="off">${esc(nextText())}</span></div>`)
      + (happy ? '' : `<p class="wx-calm-note">Messages wait here and send when you’re back.</p>`)
      + `</div>`;
  }
  function renderOffline() {
    const el = offEl(); if (!offOpen) { el.hidden = true; return; }
    // A re-check re-renders the card: keep keyboard focus on the same control (or the card if it went).
    const inside = el.contains?.(document.activeElement);
    const cardFocused = inside && document.activeElement?.classList?.contains?.('wx-calm');
    const had = inside ? [...(document.activeElement?.attributes || [])].map(a => a.name).find(n => n.startsWith('data-wxoff')) : '';
    el.innerHTML = calmCard(offChecks, !!offHappy); el.hidden = false;
    if (cardFocused || had) ((had && el.querySelector?.(`[${had}]:not([disabled])`)) || el.querySelector?.('.wx-calm'))?.focus?.();
    tickNext();
  }
  async function runChecks() {
    if (offBusy || !offOpen || !window.WizReach?.checks) return;
    offBusy = true; clearTimeout(offT); renderOffline();
    try { const c = await window.WizReach.checks(); if (!c.stale) offChecks = c; log('off:checked'); } catch (_) {}
    offBusy = false;
    if (!offOpen) return;
    const ok = offChecks && ['internet', 'tailscale', 'wizard'].every(k => ['ok', 'slow', 'skip'].includes(offChecks[k]?.state));
    if (ok) { verifyWizard(true); LIVE()?.refresh(); }
    renderOffline();
    // Re-check while it stays open and in front, backing off: 5 s, 8 s, 13 s … up to 30 s.
    const wait = Math.min(30000, 5000 * 1.6 ** offN++); offNextAt = Date.now() + wait;
    offT = setTimeout(() => { if (!document.hidden) runChecks(); else offT = setTimeout(runChecks, 5000); }, wait);
    renderOffline();
  }
  function openOffline() {
    if (captureBusy()) { captureChanged(); return; }
    offDismissed = false;
    if (offOpen) return;
    offOpen = true; offN = 0; offHappy = 0; log('off:open');
    renderOffline(); runChecks(); render();
    // Focus moves into the dialog on a control that is always enabled ("Check again" is busy while checks run).
    offReturn = document.activeElement || null;
    setTimeout(() => { if (offOpen && !captureBusy()) (document.querySelector?.('#wxOffline .wx-calm') || document.querySelector?.('#wxOffline [data-wxoffx]'))?.focus?.(); }, 0);
  }
  function dismissOffline(restoreFocus = true) {
    if (!offOpen) return false;
    offOpen = false; offDismissed = !!downSince; clearTimeout(offT); log('off:hide');
    renderOffline(); render();
    try { if (restoreFocus) offReturn?.focus?.(); } catch (_) {} offReturn = null; // back to where the owner was
    return true;
  }
  // Recovery: every row turns green for a moment, then the pop-up goes by itself.
  function recovered() {
    if (!offOpen || offHappy) return;
    offHappy = setTimeout(() => { offHappy = 0; offOpen = false; offChecks = null; clearTimeout(offT); renderOffline(); }, 1200);
    clearTimeout(offT); renderOffline();
  }

  /* ---------- fatal card ---------- */
  function fatal(message) {
    fatalMsg = String(message || 'Something went wrong.'); fatalOpen = true; log('fatal');
    let el = document.getElementById('wxFatal');
    if (!el) {
      el = document.createElement('div'); el.id = 'wxFatal'; el.className = 'wx-fatal'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'wxFatalT');
      (document.body || document.documentElement).appendChild(el);
      el.addEventListener('click', e => {
        if (e.target.closest('[data-wxreload]')) { log('fatal:reload'); location.reload(); }
        if (e.target.closest('[data-wxfatal-x]')) closeFatal();
      });
    }
    el.innerHTML = `<div class="wx-fcard"><div class="wx-fi" aria-hidden="true">!</div><b id="wxFatalT">${esc(agent())} needs attention</b><p>${esc(fatalMsg)}</p><p class="wx-fnote">Your drafts and unsent messages are saved on this device.</p><button class="wx-reload" data-wxreload>Reload</button><button class="wx-fx" data-wxfatal-x>Not now</button></div>`;
    el.hidden = false; setTimeout(() => el.querySelector('[data-wxreload]')?.focus(), 0);
  }
  function closeFatal() { const el = document.getElementById('wxFatal'); if (!el || el.hidden) return false; el.hidden = true; fatalOpen = false; log('fatal:close'); return true; }

  C.status = {
    attach(h) { bootAttached = true; clearTimeout(bootTimer); clearTimeout(bootLimit); if (bootFatal) { closeFatal(); bootFatal = false; } H = Object.assign({}, H, h || {}); fromLive(); render(); if (net === 'offline' || net === 'reconnecting') verifyWizard(); const L = LIVE(); if (L && !L.__wxStatus) { L.__wxStatus = true; L.onChange(() => { fromLive(); render(); }); } const O = window.WosOutbox; if (O && !O.__wxStatus) { O.__wxStatus = true; O.onChange(render); } },
    refresh() { fromLive(); render(); },
    fatal, back: () => (closeFatal() ? 'fatal' : dismissOffline() ? 'offline' : rnDismiss() ? 'restart-back' : ''),
    // The chat the owner is looking at: the thread in front, unless the phone's Inbox sheet is drawn over it ('' for none).
    get front() { try { return H.inboxOpen?.() ? '' : String(H.current?.() || ''); } catch (_) { return ''; } },
    get state() { return { net, offline: offOpen ? 'open' : alerted() ? 'pill' : '', critical: criticals().map(s => s.id), fatal: fatalOpen ? fatalMsg : '', back: rnPill() }; },
  };
  // Cheap catch-all for things with no event (the thread in front changed, the inbox opened or closed).
  addEventListener('wizreachchange', render);
  // Troubleshoot from any button while nothing of the Wizard answers (outside the phone app): unfold what to check.
  addEventListener('wizreachexplain', () => window.WizReach?.open());
  addEventListener('resize', () => { lastHtml = ''; render(); });
  // On the shell's shared 1 s tick (wizard-ux issue 2331; was its own 1.2 s timer).
  (window.WizCore?.tick?.every || ((ms, fn) => setInterval(fn, ms)))(1200, () => {
    if (document.hidden || !document.getElementById('wxBanners')) return;
    render();
    if ((net === 'offline' || net === 'reconnecting') && Date.now() - verifiedAt >= 5000) verifyWizard();
  });
})();
