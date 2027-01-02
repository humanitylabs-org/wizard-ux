/* WizardOS · "Update ready" notice, shared by both shells (James, 14 Oct: "if I ask for a change on mobile,
 * the same change should reflect on desktop in a way that fits that form factor").
 *
 * Words (James, 1 Dec 2026, wizard-ux#2283: "very jargony … just have a more generic message"): one plain line,
 * "Update ready" · Update · ×, never the build thread's title, never "Interface" or "Reload". One slim row that covers
 * nothing (James, 28 Dec 2026, wizard-ux#3301): the phone's screen makes room for it (makeRoom); why Update has to wait,
 * and the choices, show only after a tap; × hides it until the next build. This update is already here; tapping Update (a page reload) is all it takes. The box's own 10–20 minute update is core/os-updates.js.
 * Owns everything about a web/ update: noticing it (ux-version.txt, the git tree id of web/), naming the
 * thread(s) that made it (ux-changes.json), the banner with Details beside Update, Back/Esc folding
 * the list, and the guarded reload. A shell supplies only the host: where the banner mounts, how to open a
 * thread, when a reload is unsafe, what to save first. Layout lives in each shell's CSS (#dvWeb):
 * phone = slim pill under the status bar, desktop = the same pill in the top bar. Reloads when tapped; a tap
 * made while a recording would be lost waits for that recording to end (see reload()). The desktop also reloads by
 * itself once its window is hidden or quiet (see quietReady()).
 * In safe mode the same line is the sign for it: "Safe mode" · Start normally (wizard-ux#3469, see readSafe()). */
(() => {
  'use strict';
  const BASE = new URL('../', document.currentScript.src);
  const url = p => new URL(p, BASE).href;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let H = null; // host
  /* Safe mode's sign (wizard-ux#3469, switch wizard/safe-mode-sign, off by default). Safe mode (core/shell.js WIZ_SAFE)
   * runs no switch code, so the owner's saved choice is read here. The sign has no ×: it stays as long as safe mode does.
   * Start normally is the guarded reload below (drafts, recordings and unsaved work are treated as for Update), and it
   * brings a waiting update too, so there is one line, never two. */
  const SAFE_SIGN = 'wizard/safe-mode-sign';
  let safeSign = false;
  function readSafe() {
    const on = window.WIZ_SAFE === true && !!window.WosExperience?.state.tweaks.some(t => t.id === SAFE_SIGN && t.on);
    if (on === safeSign) return;
    safeSign = on; if (on || pending) render(); else gone();
  }
  const shows = () => pending || safeSign;
  const WORDS = {
    update: { ready: 'Update ready', go: 'Update', busy: 'Updating', recording: 'Updates after your recording', saving: 'Updates once saved', cancelled: 'Update cancelled',
      failed: 'Couldn’t update. Try again.', waiting: 'The update is still waiting. ', again: 'Save your work, then tap Update again.', paused: 'Update paused: a recorder started. Stop and save it first. Nothing was discarded.',
      saved: 'Update once saved', anyway: 'Update anyway' },
    safe: { ready: 'Safe mode', go: 'Start normally', busy: 'Starting', recording: 'Starts after your recording', saving: 'Starts once saved', cancelled: 'Start cancelled',
      failed: 'Couldn’t start normally. Try again.', waiting: 'Wizard is still waiting to start normally. ', again: 'Save your work, then tap Start normally again.', paused: 'Not started yet: a recorder started. Stop and save it first. Nothing was discarded.',
      saved: 'Start normally once saved', anyway: 'Start anyway' },
  };
  const words = () => WORDS[safeSign ? 'safe' : 'update'];
  function burst(word = 'Updating') {
    if (document.querySelector('.wos-burst')) return;
    const el = document.createElement('div'); el.className = 'wos-burst'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    const sparks = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * 360 + (i * 7 % 5), d = 45 + (i * 37 % 40), w = 2 + (i % 4), h = 22 + (i * 13 % 40); return `<i style="--a:${a}deg;--d:${d}vmax;--t:${(i * 53 % 9) * 18}ms;--w:${w}px;--h:${h}px"></i>`; }).join('');
    el.innerHTML = `<b class="wb-flash"></b><b class="wb-ring"></b><b class="wb-ring two"></b><b class="wb-ring three"></b><span class="wb-sparks">${sparks}</span><span class="wb-core"></span><span class="wb-text">${word}<em>.</em><em>.</em><em>.</em></span>`;
    document.body.appendChild(el);
  }
  const log = (...a) => { try { H?.log?.(...a); } catch (_) {} };

  /* What changed is read from ux-version.txt: on a box the image writes it from the shipped files (Dockerfile), in a
   * dev checkout the repo's commit/merge/checkout hooks rewrite it (tools/write-ux-version.sh), so any web change
   * flips it. The Agent Service sends no ETag/Last-Modified, so without the version file fall back to headers over
   * every script and stylesheet the page had loaded at the first check (James, 11 Oct; wizard-ux#2804). */
  const assets = () => {
    const base = BASE.href, page = location.pathname.split('/').pop() || 'index.html', out = new Set([page]);
    document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(el => {
      const u = new URL(el.getAttribute('src') || el.getAttribute('href'), location.href);
      if (u.origin === location.origin && u.href.startsWith(base) && !/(^|\/)(data|summaries)\.js$/.test(u.pathname)) out.add(u.pathname.slice(BASE.pathname.length));
    });
    return [...out];
  };
  let print0 = '', printNow = '', pending = false, lastCheck = 0, changes = [], listOpen = false;
  /* The files the first header fingerprint covered (wizard-ux#2804): later checks look at these same files only. The
   * shell loads more of the same build on demand (core/unified-inbox.css, minutes in), and counting those made every
   * owner box without ux-version.txt show an update that came back after each Update. */
  let assets0 = null;
  const loadedAt = Date.now();
  async function fingerprint() {
    try {
      const r = await fetch(url('ux-version.txt'), { cache: 'no-store', credentials: 'same-origin' });
      if (r.status >= 500) return ''; // an outage (WizardOS restarting), not a new interface (wizard-ux#3391)
      const v = r.ok ? (await r.text()).trim() : '';
      if (/^[0-9a-f]{7,64}$/i.test(v)) return 'v:' + v;
    } catch (e) { return ''; }
    const list = assets0 || assets();
    const parts = await Promise.all(list.map(async a => {
      try {
        // GET (some proxies mishandle HEAD); only the headers are read, the body is dropped unread.
        const r = await fetch(url(a), { cache: 'no-store', credentials: 'same-origin' });
        try { r.body?.cancel(); } catch (e) {}
        if (r.status >= 500) return null;
        if (!r.ok) return a + ':' + r.status;
        const lm = r.headers.get('last-modified') || '', et = r.headers.get('etag') || '', len = r.headers.get('content-length') || '';
        return a + ':' + (et || lm + '/' + len);
      } catch (e) { return null; }
    }));
    if (parts.includes(null)) return '';
    if (!assets0) assets0 = list;
    return parts.join('|');
  }
  // Keeps checking while the banner is up, so a second deploy adds its thread to the banner too.
  async function check(force) {
    if ((!force && Date.now() - lastCheck < 60e3) || !navigator.onLine) return;
    lastCheck = Date.now();
    const p = await fingerprint(); if (!p) return;
    if (!print0) { print0 = printNow = p; window.WosSettings?.refresh(); return; }
    if (p === print0 || p === printNow) return;
    printNow = p;
    if (!document.getElementById?.('dvWeb')) asked = false; // a tap on an earlier build (Settings, the pop-up) doesn't open this one's notice
    if (!pending) { pending = true; log('web:changed'); }
    await loadChanges(); window.WizAppServices?.update.announce({ version: p, changes }); render();
    try { window.WosUpdates?.popup?.(); } catch (_) {}
  }
  /* Which threads made the update: ux-changes.json lists every web/ change newest first with the thread that
   * committed it. Take the ones since the version this page loaded; one row per thread. */
  async function loadChanges() {
    if (!print0.startsWith('v:')) { changes = []; return; }
    try {
      const r = await fetch(url('ux-changes.json'), { cache: 'no-store', credentials: 'same-origin' });
      const d = r.ok ? await r.json() : null; const ups = Array.isArray(d?.updates) ? d.updates : [];
      const mine = print0.slice(2); let since = [];
      const k = ups.findIndex(u => u.before === mine);
      if (k >= 0) since = ups.slice(0, k + 1);
      else since = ups.filter(u => u.at * 1000 > loadedAt - 60e3).slice(0, 8);
      if (!since.length && ups[0]) since = [ups[0]];
      const out = [], seen = new Map();
      for (const u of since) for (const c of u.changes || []) {
        const key = c.thread || 'c:' + c.sha;
        if (seen.has(key)) continue;
        const row = { thread: c.thread || null, title: c.title || '', what: c.what || '' }; seen.set(key, row); out.push(row);
      }
      changes = out.slice(0, 8);
    } catch (e) { changes = []; }
  }
  // "WizardOS · Bound views" → "Bound views": the banner already says what updated.
  const shortTitle = t => { const s = String(t || '').trim(); const i = s.indexOf(' · '); return (i > 0 && i < 24 ? s.slice(i + 3) : s) || ''; };
  const rowName = c => shortTitle(c.title) || c.what || 'A change';
  function goThread(id) {
    listOpen = false; render();
    if (!id) return;
    log('web:thread'); try { H?.openThread?.(id); } catch (_) {}
  }
  /* Reload safety (James, 18 Oct: "every time I try to reload it says please finish the recording first").
   * The host says when its own work is in flight (voice, a sheet, uploads); app services say which app holds
   * and recorders are in play. A native meeting (Android foreground service) keeps recording through a reload
   * and Mizel reattaches to it, so it no longer blocks. A recording that lives in this page (browser mic) or a
   * save in progress turns Update into Cancel ("Updates after your recording"): the reload then happens by itself, once,
   * right after the recording stops and saves. Otherwise only a quiet desktop (quietReady) reloads on its own. */
  function hostBusy() { try { return !!H?.busy?.(); } catch (_) { return true; } }
  function plan() {
    const svc = window.WizAppServices?.update;
    let p = null;
    try { p = svc?.reloadPlan?.() || null; } catch (_) { p = { ok: false, keeps: null, blocking: [{ kind: 'capture', reason: 'capture_custody_uncertain' }], recording: false }; }
    if (!p) { const b = !!svc?.busy?.(); p = { ok: !b, keeps: null, blocking: b ? [{ kind: 'work' }] : [], recording: false }; }
    return { ...p, host: hostBusy() };
  }
  function busy() { const p = plan(); return p.host || !p.ok; }
  function audioFreeReload(p) {
    // Never waive app-owned holds (including capture-labelled saves), native survival
    // preparation, or positive live-capture truth. Only durable-recovery uncertainty.
    if (p.host || p.keeps || !Array.isArray(p.blocking) || p.blocking.some(b =>
      b.source !== 'capture' || b.kind !== 'capture' ||
      !['capture_custody_uncertain', 'native_owner_uncertain'].includes(b.reason))) return false;
    try { return window.WizAppCapture?.pageAudioFree?.() === true; } catch (_) { return false; }
  }
  const reloadAllowed = p => !p.host && (p.ok || audioFreeReload(p));
  let armed = null, going = false, checking = false, armTimer = 0, notice = '', rescuing = false, discardId = '';
  // asked: Update was tapped and had to wait, so the notice says why. hiddenBuild: the build whose notice × closed.
  let asked = false, hiddenBuild = '';
  let noticeWhileBlocked = false, reasonTimer = 0, reasonSnapshot = '';
  let appCatalog = null;
  function appName(id) {
    // Cache before constructing registries: construction emits wizard:apps. Never recurse from a render.
    if (!appCatalog && window.WizCore?.apps) {
      appCatalog = [];
      appCatalog = ['mobile', 'desktop'].flatMap(kind => window.WizCore.apps(kind).APPS || []);
    }
    return appCatalog?.find(a => a.id === id)?.name || (id ? 'An app' : 'Recorder');
  }
  /* Open <app> on an app's unsaved-work hold (wizard-ux#2192, on for everyone): the banner names the app that holds
   * Reload AND offers a way to it, and says the hold's own reason when the app wrote plain words.
   * Nothing about the hold changes: only the app releases it; Open just brings its window to the front. */
  const GENERIC_HOLD = /^(unsaved( work| changes)?|draft|work|pending|busy|saving|lifecycle)$/i;
  // "Wisdom discussion draft or reply" → "discussion draft or reply"; '' for generic or technical text (ids, code, URLs).
  function holdWords(reason, name) {
    let s = String(reason || '').replace(/\s+/g, ' ').trim();
    if (name && s.toLowerCase().startsWith(name.toLowerCase() + ' ')) s = s.slice(name.length + 1);
    s = s.replace(/^[\s:·–-]+/, '').replace(/[\s.!]+$/, '');
    if (!s || s.length > 60 || GENERIC_HOLD.test(s) || !/^[\p{L}\p{N} ,'’&()/-]+$/u.test(s) || !/\p{L}{3}/u.test(s) ||
      /\p{Ll}\p{Lu}|\d{3}/u.test(s)) return '';
    return s;
  }
  const holdOpenable = id => { try { return !!id && typeof window.WizOpenApp === 'function' && window.WizCanOpen?.(id) === true; } catch (_) { return false; } };
  // Already on screen (wizard-ux#3301): offering to open it would do nothing.
  const onScreen = id => { try { return !!window.WizAppServices?.update.frames?.().some(f => f.appId === id && f.visible); } catch (_) { return false; } };
  /* The ways on from an app's unsaved work, offered after a tap on Update (wizard-ux#3301): update by itself once it is
   * saved, or update anyway. Only when unsaved app work is all that is in the way: never past a recording, a voice note,
   * a send or a save in flight, or the shell's own work. Returns the apps whose work it is, else null. */
  const IN_FLIGHT = /voice|audio|sending|saving|task save/i;
  function workApps(p) {
    if (p.ok || p.host || p.keeps || !p.blocking?.length || (p.capture && p.capture.safe !== true)) return null;
    if (p.blocking.some(b => b.source !== 'frame' || b.kind !== 'work' || !b.appId || IN_FLIGHT.test(b.reason || ''))) return null;
    return [...new Set(p.blocking.map(b => b.appId))];
  }
  function openHolder() {
    const id = reloadStatus().openApp; if (!id) return false;
    log('web:hold-open', id);
    let opened = false; try { opened = window.WizOpenApp(id) !== false; } catch (_) {}
    if (!opened) H?.toast?.('◌', 'Couldn’t open ' + appName(id) + '.', 2000);
    repaint(); return opened;
  }
  const severalApps = ids => appName(ids[0]) + (ids.length === 2 ? ' and ' + appName(ids[1]) : ` and ${ids.length - 1} other apps`) + ' have unsaved work.';
  function reloadStatus() {
    const p = plan(), takes = window.WizAppCapture?.staleTakes?.() || [];
    const take = !p.ok ? takes.find(t => p.blocking?.some(b => b.kind === 'capture' && (!b.appId || b.appId === t.appId))) : null;
    // A past blocked tap must not outlive its blocker. Keep genuine navigation errors
    // and active rescue/check feedback, but retire stale recording/save explanations.
    if (noticeWhileBlocked && reloadAllowed(p) && !rescuing && !checking) {
      notice = ''; noticeWhileBlocked = false; discardId = '';
    }
    let reason = notice;

    if (!reason && take) {
      const date = Number.isFinite(take.startedAt) ? new Date(take.startedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'an earlier session';
      reason = appName(take.appId) + ' has an unsent recording from ' + date + '.';
    }
    if (!reason && p.host) reason = 'Wizard is sending audio or saving your work.';
    if (!reason && !p.ok) {
      const b = p.blocking?.[0];
      reason = p.capture?.waitForEnd ? appName(b?.appId || p.capture?.appId) + ' is recording.' :
        /sending/i.test(b?.reason || '') ? appName(b.appId) + ' is sending.' :
        /saving|task save/i.test(b?.reason || '') ? appName(b.appId) + ' is saving.' :
        workApps(p)?.length > 1 ? severalApps(workApps(p)) :
        b?.kind === 'work' && !/voice|audio/i.test(b.reason || '') ? appName(b.appId) + ' has unsaved work' + (holdWords(b.reason, appName(b.appId)) ? ': ' + holdWords(b.reason, appName(b.appId)) : '') + '.' :
        appName(b?.appId || p.capture?.appId) + ' has a voice note that isn’t sent yet.';
    }
    // The first app-window work hold (never a recording or a save in flight) gets its Open <app> way out.
    // Only when that hold is the one the line names: a recording or the host's own work first is not this app's to clear.
    const first = p.blocking?.[0];
    const holder = !p.ok && !p.host && !take && !p.capture?.waitForEnd && first?.source === 'frame' && first.kind === 'work' &&
      !IN_FLIGHT.test(first.reason || '') && !onScreen(first.appId) && holdOpenable(first.appId) ? first : null;
    return { reason, take, hostWaiting: p.host && !take && !notice, rescuing, discardId, checking, going, armed: !!armed, openApp: holder?.appId || '', choices: asked && !armed && !notice && !!workApps(p) };
  }
  // Host uploads, finishing voice work and hand-off flags do not all emit events.
  // Watch only a displayed reason, repaint only changes, and stop as soon as it clears.
  const reasonKey = s => JSON.stringify([s.reason, s.take?.id, s.hostWaiting, s.rescuing, s.discardId, s.checking, s.going, s.armed, s.openApp, s.choices]);
  function watchReason(s) {
    reasonSnapshot = reasonKey(s);
    if (!shows() || !s.reason || going) {
      clearInterval(reasonTimer); reasonTimer = 0; return;
    }
    if (!reasonTimer) reasonTimer = setInterval(() => {
      if (armed) maybeFire();
      if (reasonKey(reloadStatus()) !== reasonSnapshot) repaint();
    }, 1000);
  }
  function refreshReason() { if (shows()) repaint(); }
  function rescueHtml(namespace = 'web') {
    const s = reloadStatus();
    const attr = namespace === 'osu' ? 'data-osu' : 'data-web-rescue';
    const prefix = namespace === 'osu' ? 'rescue-' : '';
    const w = namespace === 'osu' ? WORDS.update : words();
    // In the notice these are its outlined buttons (.later, as Details is): skins colour a filled notice button's words
    // for the fill, so a see-through button without it can end up unreadable (wizard-ux#3301).
    const cls = namespace === 'osu' ? '' : ' class="later"';
    const open = s.openApp ? `<div class="wos-reload-rescue wos-reload-open"><button type="button" ${attr}="${prefix}open"${cls} aria-label="Open ${esc(appName(s.openApp))} to see what it holds">Open ${esc(appName(s.openApp))}</button></div>` : '';
    const choices = s.choices ? `<div class="wos-reload-rescue wos-reload-choices"><button type="button" ${attr}="${prefix}wait"${cls} aria-label="${w.saved}">Once saved</button><button type="button" ${attr}="${prefix}anyway"${cls} title="What isn’t saved is lost">${w.anyway}</button></div>` : '';
    if (!s.take) return open + choices;
    return open + `<div class="wos-reload-rescue"><button type="button" ${attr}="${prefix}save" ${s.rescuing ? 'disabled' : ''}>Save to Files and clear</button><button type="button" ${attr}="${prefix}discard" ${s.rescuing ? 'disabled' : ''}>${s.discardId === s.take.id ? 'Confirm discard' : 'Discard'}</button></div>`;
  }
  function repaint() { render(); try { window.WosUpdates?.popup?.(); window.WosSettings?.refresh?.(); } catch (_) {} }
  function blocked(message) {
    notice = message || ''; asked = true;
    const p = plan(); noticeWhileBlocked = !!notice && (p.host || !p.ok);
    repaint();
  }
  async function rescue(action) {
    if (action === 'open') return openHolder();
    if (rescuing || going || checking) return;
    if (action === 'wait' || action === 'anyway') {
      const p = plan(), apps = workApps(p);
      if (!apps) return reload('tap');   // saved meanwhile, or something else is in the way now: judge it afresh
      log('web:hold-' + action, apps.join(','));
      if (action === 'wait') { arm(p, true); return; }
      return go('tap', p, apps);
    }
    const take = reloadStatus().take; if (!take) return;
    if (action === 'discard' && discardId !== take.id) {
      discardId = take.id; blocked('Discard this recording permanently? Tap Confirm discard. Save to Files keeps your audio.'); return;
    }
    rescuing = true; discardId = ''; notice = action === 'save' ? 'Saving every audio part to Files… The original is kept until Files confirms it.' : 'Clearing the recording you chose to discard…'; repaint();
    try {
      await window.WizAppCapture.rescueTake(take.id, action, action === 'discard');
      notice = ''; rescuing = false; repaint(); reload('tap');
    } catch (e) {
      rescuing = false;
      log('web:rescue-failed', e?.code || 'RECOVERY_SAVE');
      blocked(e?.code === 'empty_audio' ? 'Couldn’t read this recording. Nothing was cleared.' :
        e?.code === 'capture_active' || e?.code === 'native_owner_uncertain' ? 'Recorder has audio that isn’t saved yet.' :
        'Couldn’t save this recording. Your audio is still kept.');
    }
  }
  // A wait worth arming: a recording/save that will end on its own, or app work beside a meeting that survives.
  // Never armed while the meeting's microphone is lent to the orb: that voice message ends by itself, but its
  // send follows straight after, and a reload mid-send is exactly what this guard is for.
  const loan = p => (p.blocking || []).some(b => b.reason === 'microphone_loan');
  // Otherwise arm only for a recording, or for the kept meeting app's own quick save (its notes); another app's
  // unsaved work is never a reason to reload on its own later.
  const waitForEnd = p => !loan(p) && (p.capture?.waitForEnd === true ||
    (p.capture?.safe === true && !!p.keeps && (p.blocking || []).every(b => b.appId === p.keeps.appId)));
  const armable = p => !p.host && waitForEnd(p);
  // work: "Once saved" was chosen for an app's unsaved work. It waits as long as that takes (Cancel stays in reach).
  const SAVED_FOR_MS = 2000;
  function arm(p, work = false) {
    armed = { at: Date.now(), recording: p.recording, work, savedAt: 0 };
    log('web:reload-armed', p.recording ? 'recording' : 'saving'); asked = false;
    say(p.recording ? words().recording : words().saving, 2200);
    clearInterval(armTimer); armTimer = setInterval(maybeFire, 1000); // host busy (voice, uploads) has no event
    render();
  }
  // The notice says it itself; a toast only where it isn't on screen (Settings, or after its ×).
  function say(text, ms) { if (!document.getElementById('dvWeb')) H?.toast?.('◌', text, ms); }
  function disarm(why) { if (!armed) return; armed = null; clearInterval(armTimer); armTimer = 0; log('web:reload-disarmed', why || ''); render(); }
  function maybeFire() {
    if (!armed || going) return;
    const p = plan();
    if (!armed.work && Date.now() - armed.at >= 110000) { disarm('wait expired'); blocked(words().waiting + (reloadStatus().reason || words().again)); return; }
    if (loan(p) || (p.capture?.safe !== true && p.capture?.waitForEnd !== true)) { disarm('custody changed'); return; }
    if (p.host || !p.ok) { armed.savedAt = 0; if (!!p.recording !== armed.recording) { armed.recording = !!p.recording; render(); } return; }
    // An app that saves between keystrokes lets go for a moment while someone still types: only a lasting save counts.
    if (armed.work && (armed.savedAt ||= Date.now()) > Date.now() - SAVED_FOR_MS) return;
    disarm('ready'); void go('deferred', p);
  }
  /* Quiet update (James, 7 Nov 2026: his desktop sat on a build from the afternoon through ten releases because
   * Reload only happens on a tap). A host that opts in (autoApply: the desktop) reloads by itself into a pending
   * update, but only when nobody is using it: the window is hidden, or nothing was typed, clicked or moved for
   * QUIET_IDLE_MS. Never while typing into a field with text, and never past any hold a tap would wait on (voice,
   * sending, a recording, unsaved app work, a kept meeting). Drafts, windows and desks are saved as for a tap.
   * Once per build: a reload that lands on the same build again does not retry for QUIET_RETRY_MS. */
  const QUIET_IDLE_MS = 10 * 60e3, QUIET_RETRY_MS = 15 * 60e3, QUIET_KEY = 'wos.web.quiet';
  let lastInput = Date.now();
  const touched = () => { lastInput = Date.now(); };
  // An installed app's frame keeps its input to itself: a same-origin frame's focused field is looked into; a visible
  // window whose focus is inside any app frame is never quiet (its clicks and keys never reach this document).
  function focused() {
    let a = document.activeElement;
    for (let depth = 0; a && a.tagName === 'IFRAME' && depth < 4; depth++) {
      let inner = null; try { inner = a.contentDocument?.activeElement || null; } catch (_) {}
      if (!inner) break; a = inner;
    }
    return a;
  }
  function typing() {
    const a = focused();
    // A sandboxed app frame (browser boundary) can't be read from here: its own report (WizBrowserBoundary.fieldState,
    // the same one the orb's dictation reads) says whether a text field has focus there, and a focused field may hold
    // typed words, so it counts as typing (wizard-ux#2496: a reload on coming back emptied a sandboxed app's box).
    if (a?.tagName === 'IFRAME') {
      try { const B = window.WizBrowserBoundary; if (B?.enabled === true && B.owns?.(a)) return !!B.fieldState?.(a)?.focused; } catch (_) { return true; }
      return false;
    }
    if (!a || !(a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName || ''))) return false;
    return !!String((a.isContentEditable ? a.textContent : a.value) || '').trim();
  }
  const inAppFrame = () => document.activeElement?.tagName === 'IFRAME';
  /* Just brought back (wizard-ux#2496): a host that opts in (resume: an app's own window, core/single-app-session.js)
   * counts the first few seconds after it comes back to the front as quiet even with its app's frame focused: the
   * person has only just opened it, so the new build is what they see, not a page from before it. Still never while a
   * field has text in it, and never past a hold. */
  const RESUME_MS = 4000;
  let resumedAt = 0;
  const justResumed = () => !!H?.resume && !document.hidden && Date.now() - resumedAt < RESUME_MS && lastInput <= resumedAt;
  function quietReady() {
    if (!pending || !H?.autoApply || going || checking || rescuing || armed || !printNow) return false;
    // WizardOS is updating (core/os-update-flow.js): the interface may be mid-swap; it reloads itself when done.
    if (window.WosUpdateFlow?.updating) return false;
    if (!document.hidden && (typing() || (!justResumed() && (Date.now() - lastInput < QUIET_IDLE_MS || inAppFrame())))) return false;
    const p = plan(); if (p.host || !p.ok || p.keeps) return false;
    try { if (H.quietHold?.()) return false; } catch (_) { return false; }
    try { const last = JSON.parse(sessionStorage.getItem(QUIET_KEY) || 'null'); if (last?.v === printNow && Date.now() - last.at < QUIET_RETRY_MS) return false; } catch (_) {}
    return true;
  }
  function maybeQuiet() {
    if (!quietReady()) return false;
    log('web:quiet', document.hidden ? 'hidden' : 'idle'); void go('quiet', plan()); return true;
  }
  // anyway: the apps whose unsaved work the owner chose to leave behind (workApps); anything else still stops it.
  async function go(why, p, anyway = null) {
    if (going) return false; going = true; notice = ''; asked = false;
    const allowed = q => reloadAllowed(q) || (!!anyway && !!workApps(q)?.every(id => anyway.includes(id)));
    // A quiet reload that meets a hold just stands down: no toast, no notice; the banner stays as it was.
    if (why === 'quiet') {
      const ok = q => !q.host && q.ok && !q.keeps;
      try {
        if (!ok(plan())) { going = false; render(); return false; }
        try { H?.beforeReload?.(); } catch (_) {}
        window.WizAppReadingPosition?.flush();
        const committed = plan();
        if (!ok(committed) || typing() || (!document.hidden && inAppFrame() && !justResumed())) { going = false; render(); return false; }
        // The once-per-build cooldown starts only when the reload is committed: a stand-down above retries later.
        try { sessionStorage.setItem(QUIET_KEY, JSON.stringify({ v: printNow, at: Date.now() })); } catch (_) {}
        window.WizAppServices?.update.commitReload?.(committed);
        log('web:reload', why); window.__wosReloading = why; location.reload();
        setTimeout(() => { going = false; render(); }, 4500);
        return true;
      } catch (_) { going = false; render(); return false; }
    }
    try {
    // A tapped reload bursts across the screen and says "Reloading..." until the new build paints, so the
    // tap visibly worked instead of the banner looking frozen (every skin).
    if (why === 'tap') { burst(words().busy); await new Promise(r => setTimeout(r, 900)); }
    const current = plan();
    if (!allowed(current)) {
      going = false; document.querySelector('.wos-burst')?.remove(); render();
      blocked(''); say(reloadStatus().reason || words().failed, 2500); return false;
    }
    const sameKept = p => !!current.keeps === !!p.keeps && ['appId','id','meetingId'].every(k => current.keeps?.[k] === p.keeps?.[k]);
    if (current.keeps) {
      log('web:reload-keeps', current.keeps.appId);
      try { await deadline(Promise.resolve().then(() => window.WizAppServices?.update.prepareReload?.(current)), 3500); }
      catch (_) {
        going = false; document.querySelector('.wos-burst')?.remove(); render();
        log('web:reload-blocked', 'RELOAD_PREPARE');
        blocked('Recorder has audio that isn’t saved yet.'); return false;
      }
    }
    // Check after the animation AND asynchronous native backup flush, not merely at the original tap.
    const final = plan();
    if (!allowed(final) || !sameKept(final)) {
      going = false; document.querySelector('.wos-burst')?.remove(); render();
      blocked(''); say(reloadStatus().reason || words().failed, 2500); return false;
    }
    try { H?.beforeReload?.(); } catch (_) {}
    window.WizAppReadingPosition?.flush();
    // Host persistence hooks may synchronously expose work too. No frame was removed yet.
    const committed = plan();
    if (!allowed(committed) || !sameKept(committed)) {
      going = false; document.querySelector('.wos-burst')?.remove(); render();
      blocked(''); say(reloadStatus().reason || words().failed, 2500); return false;
    }
    if (audioFreeReload(committed) && window.WizAppCapture?.cancelReloadRecovery?.() !== true) {
      going = false; document.querySelector('.wos-burst')?.remove();
      blocked(words().paused); return false;
    }
    window.WizAppServices?.update.commitReload?.(committed, anyway || []);
    log('web:reload', why); window.__wosReloading = why; location.reload();
    setTimeout(() => { going = false; document.querySelector('.wos-burst')?.remove(); log('web:reload-blocked', 'RELOAD_NAVIGATION'); blocked(words().failed); }, 4500);
    return true;
    } catch (_) { going = false; document.querySelector('.wos-burst')?.remove(); log('web:reload-blocked', 'RELOAD_FAILED'); blocked(words().failed); return false; }
  }
  function deadline(work, ms) { let t; return Promise.race([work, new Promise((_, reject) => { t = setTimeout(() => reject(Error('Timed out')), ms); })]).finally(() => clearTimeout(t)); }
  function reload(why, checked = false, draftsChecked = false) {
    if (going || checking || rescuing) return false;
    notice = ''; discardId = ''; asked = false; listOpen = false; // the reason and the Details list never open together
    if (armed && why === 'tap') { disarm('tap'); H?.toast?.('◌', words().cancelled, 1400); return false; }
    const p = plan();
    if (!draftsChecked && why === 'tap' && p.blocking?.some(b => b.keepable) && window.WizAppServices?.update.keepDrafts) {
      checking = true; repaint();
      deadline(Promise.resolve().then(() => window.WizAppServices.update.keepDrafts()), 1700).catch(() => log('web:reload-blocked', 'DRAFT_KEEP_TIMEOUT')).finally(() => { checking = false; reload(why, checked, true); });
      return false;
    }
    // A reload cannot lose rows already in IndexedDB. Do not wait on that same
    // broken store when this page positively holds no audio and no app holds work.
    if (audioFreeReload(p)) { void go(why, p); return true; }
    // Only a user-requested reload refreshes abandoned ownership. Never stop a recorder or expire a hold.
    // Paint in the click task, then re-use capture's lock/recovery path and judge the whole plan again.
    if (!checked && why === 'tap' && !p.host && p.capture?.recheck && window.WizAppCapture?.reconcileReload) {
      checking = true; repaint();
      let timer;
      const failed = () => {
        clearTimeout(timer); checking = false;
        const current = plan();
        if (audioFreeReload(current)) { void go(why, current); return; }
        blocked(''); const reason = reloadStatus().reason;
        log('web:reload-blocked', 'RECOVERY_TIMEOUT');
        blocked(reason || 'Recorder has audio that isn’t saved yet.');
      };
      Promise.race([
        Promise.resolve().then(() => window.WizAppCapture.reconcileReload()),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Recorder check timed out')), 4500); })
      ]).then(check => {
        // Recovery can resolve with unknown custody instead of rejecting. That is not consent to wait
        // for some future recording to end, nor may a later native state event consume this failed tap.
        if (check?.safe !== true && check?.waitForEnd !== true) { failed(); return; }
        clearTimeout(timer); checking = false; render(); reload(why, true);
      }, failed);
      return false;
    }
    if (!p.host && p.ok) { void go(why, p); return true; }
    if (armable(p)) { arm(p); return false; }
    blocked('');
    say(reloadStatus().reason, 2000); return false;
  }
  /* The phone's screen makes room for the notice, so it covers no app (wizard-ux#3301): --upd-h is its height, which
   * core/update-banner.css adds to --safe-t, the top inset every phone surface already starts below. An open Details list
   * hangs over the screen. On desktop: no room taken. */
  let sized = null;
  function makeRoom() {
    const root = document.documentElement, el = document.getElementById('dvWeb');
    if (!root?.style || H?.shell !== 'phone') return;
    const h = el ? (el.offsetHeight || 0) - (el.querySelector?.('.dv-wl')?.offsetHeight || 0) : 0;
    if (h > 0) { root.style.setProperty('--upd-h', h + 6 + 'px'); root.dataset.updRow = ''; }
    else { root.style.removeProperty('--upd-h'); delete root.dataset.updRow; }
  }
  function gone() { document.getElementById('dvWeb')?.remove(); sized?.disconnect(); sized = null; listOpen = false; makeRoom(); }
  // × : hidden until the next build, the same memory as the Home pop-up's × (one dismissal covers both).
  function dismiss() { hiddenBuild = printNow; asked = false; notice = ''; log('web:dismiss'); try { window.WosUpdates?.dismissReload?.(); } catch (_) {} render(); }
  /* One plain line (James, 1 Dec 2026, wizard-ux#2283): "Update ready  [Details] [Update] ×". Details opens the
   * thread the update came from (James, 12 Oct: see what an update brings), or with several threads a short list;
   * Back/Esc closes the list. No change list: no Details. Armed: "Updates after your recording" · [Cancel].
   * A tap that has to wait adds the reason and the choices under it (wizard-ux#3301). */
  function render() {
    if (!shows() || !H) return;
    const status = reloadStatus(); if (!status.reason) asked = false;
    watchReason(status);
    // WizardOS itself is updating: this build is part of it, so nothing to tap until it ends (wizard-ux#3391).
    if (window.WosUpdates?.osBusy) { gone(); return; }
    // The Home update pop-up (core/os-updates.js) carries this reload while it shows, and after its ×: one, not two.
    // Never safe mode's sign: it is about this page, not the build.
    if (!safeSign)
    if (window.WosUpdates?.ownsReload?.() || hiddenBuild === printNow) { gone(); return; }
    let el = document.getElementById('dvWeb');
    if (!el) {
      el = document.createElement('div'); el.id = 'dvWeb'; el.className = 'dv-update web'; el.setAttribute('role', 'status');
      el.dataset.shell = H.shell || '';
      const at = H.mount?.() || document.body;
      if (H.prepend) at.prepend(el); else at.appendChild(el);
      el.addEventListener('click', e => {
        const rescueButton = e.target.closest('[data-web-rescue]'); if (rescueButton) { void rescue(rescueButton.dataset.webRescue); return; }
        if (e.target.closest('[data-web="x"]')) { dismiss(); return; }
        if (e.target.closest('[data-web="go"]')) { reload('tap'); return; }
        const t = e.target.closest('[data-web-thread]'); if (t) { goThread(t.dataset.webThread); return; }
        if (e.target.closest('[data-web="list"]')) { listOpen = !listOpen; if (listOpen) asked = false; log('web:list', listOpen ? 'open' : 'close'); render(); }
      });
    }
    const linked = changes.filter(c => c.thread), names = changes.map(rowName);
    // One line, with or without a change list; the thread's own title stays in Details. Armed = Update was tapped and
    // waits for a recording or a save to end: say it in place (desktop has no toast near the pill).
    const msg = armed ? (armed.recording ? words().recording : words().saving) : words().ready;
    // While armed the wait message needs the room; Details comes back with Update (wizard-ux#2283: fits at 360 px).
    const sec = !linked.length || armed || safeSign ? '' : changes.length === 1
      ? `<button class="later dv-wt" data-web-thread="${esc(linked[0].thread)}" aria-label="Open the thread: ${esc(names[0])}" title="Open the thread that made this update">Details</button>`
      : `<button class="later dv-wt" data-web="list" aria-expanded="${listOpen}" aria-label="Show the ${changes.length} threads in this update">Details</button>`;
    const list = listOpen && !armed && !safeSign && changes.length > 1 ? `<div class="dv-wl" role="list">${changes.map(c => c.thread
      ? `<button class="dv-wr" role="listitem" data-web-thread="${esc(c.thread)}"><b>${esc(rowName(c))}</b>${c.title && c.what ? `<small>${esc(c.what)}</small>` : ''}<span class="dv-wgo">›</span></button>`
      : `<div class="dv-wr static" role="listitem"><b>${esc(rowName(c))}</b><small>No thread</small></div>`).join('')}</div>` : '';
    el.classList.toggle('open', !!list);
    const go = checking ? '<button data-web="go" disabled aria-busy="true">Getting ready…</button>' : armed ? '<button data-web="go" class="armed" aria-pressed="true" title="Tap to cancel the wait">Cancel</button>' : `<button data-web="go">${words().go}</button>`;
    const x = checking || armed || rescuing || safeSign ? '' : '<button type="button" class="later dv-x" data-web="x" aria-label="Dismiss" title="Hide until the next update">×</button>';
    // While it waits (armed, checking) the line itself says so; the reason stands in only where that line has no room
    // (update-pill-fit.js "tight": the button alone).
    const quiet = !!armed || checking;
    const detail = status.reason && (asked || quiet) ? `<div class="wos-reload-detail${quiet ? ' quiet' : ''}"><p class="wos-reload-reason" title="${esc(status.reason)}">${status.hostWaiting ? '<span class="wos-reload-dot" aria-hidden="true"></span>' : ''}${esc(status.reason)}</p>${quiet ? '' : rescueHtml()}</div>` : '';
    el.innerHTML = `<div class="dv-wtop"><span class="dv-um">${esc(msg)}</span>${sec}${go}${x}</div>${detail}${list}`;
    if (!sized && window.ResizeObserver) { sized = new ResizeObserver(makeRoom); sized.observe(el); }
    makeRoom();
  }
  // Back (phone) / Esc (desktop): fold an open thread list first. Returns true when it took the press.
  function back() { if (listOpen && pending) { listOpen = false; render(); return true; } return false; }

  let polling = false;
  function init(host) {
    H = host || {};
    readSafe(); if (shows()) render();
    if (polling) return;
    polling = true;
    setTimeout(() => check(true), 1500);
    // One tiny text file every 2 minutes, on the shell's shared clock with the other slow reads (wizard-ux issue 2332).
    setInterval(() => { if (!document.hidden) check(false); }, 120e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { check(false); refreshReason(); } else maybeQuiet(); });
    if (H.autoApply) {
      for (const n of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'compositionstart'])
        document.addEventListener(n, touched, { capture: true, passive: true });
      // A hidden window keeps noticing releases (the same tiny file, at most once a minute) so it is current before anyone
      // comes back to it; a visible one is looked at every 30 s for having gone quiet.
      // The desktop shell only (autoApply): the one timer the shared clock (core/poll-clock.js) keeps running while hidden.
      const quiet = () => { if (document.hidden) check(false).then(maybeQuiet, () => {}); else maybeQuiet(); };
      setInterval(globalThis.WosPoll ? globalThis.WosPoll.awake(quiet) : quiet, 30e3);
    }
    addEventListener('wos-native-resume', () => { check(false); refreshReason(); });
    if (H.resume) {
      // Back in front (an Android window re-opened from its icon, or the tab shown again): look now, and a new build
      // found within RESUME_MS loads at once. Hidden: a pending build loads while nobody looks (maybeQuiet above).
      const back = () => { if (document.hidden) return; resumedAt = Date.now(); check(true).then(() => maybeQuiet(), () => {}); };
      addEventListener('wos-native-resume', back);
      document.addEventListener('visibilitychange', back);
    }
    addEventListener('wos:experience', readSafe);
    addEventListener('wizard-voice-state', refreshReason);
    window.WosOutbox?.onChange?.(() => { Promise.resolve().then(refreshReason); });
    addEventListener('wizard:app-holds', () => { if (armed) maybeFire(); if (shows()) render(); });
    addEventListener('wizard-app-capture-state', () => { if (armed) maybeFire(); if (shows()) repaint(); });
  }
  window.WizWebUpdate = Object.freeze({
    init, check, back, reload, busy, render, plan, reloadStatus, rescue, rescueHtml,
    // A host that opts into quiet updates: load a pending build now if nobody would lose anything (see quietReady).
    quiet: () => maybeQuiet(),
    get armed() { return !!armed; },
    get pending() { return pending; },
    get version() { return printNow; },
    // First successful version-file observation; not a stamp of the document's loaded code.
    get firstObservedVersion() { return print0.startsWith('v:') ? print0.slice(2) : ''; },
    _state: () => ({ pending, print0: !!print0, changes, listOpen }),
  });
  // Older name used by hosted-app QA and the app services layer.
  window.WizAppUpdates = Object.freeze({ check: () => check(true), busy });
})();
