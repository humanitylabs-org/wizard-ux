/* WizardOS updates on a Mac: ask first, show one "Updating" panel, say how it ended.
 *
 * Only on a Wizard whose App Manager says `by_host` (Wizard for Mac: the Mac backs up WizardOS before every
 * update, starts it, and puts the copy back if it fails; try-wizard next/mac/Host/OSUpdates.swift). Jan, 9 Nov 2026:
 * nothing updates WizardOS without the owner unless Settings says Automatic; Automatic only at night, after a 5-minute
 * heads-up. Built from the shell's existing pieces (APP-DESIGN-RULES rule 4: one pop-up, the sheet):
 *
 *   ready     the update banner (.dv-update, like "Wizard update ready"): top bar on desktop, under the status bar on
 *             the phone. "WizardOS 0.3.x is ready" · Later / Update now. Later hides it for that release. Ask me on an
 *             App Manager that sends `night` (wizard-os#1672): Skip · Tonight · Update now, at most once a day; Off: none.
 *   confirm   a sheet (.wz-sheet + kit/wizard-sheet.js): "Update WizardOS to 0.3.x?" · Cancel / Update now.
 *             Closing it any of the five ways is Cancel.
 *   heads-up  Automatic: a sheet "WizardOS updates in 5 minutes" · Not tonight / Update now, and the banner counts down
 *             with Not tonight while it is closed. For testers (channel `latest`) the Mac updates at any hour as soon as
 *             Wizard is free (Jan, 17 Nov 2026: the team stays on the newest build), so the answer is Not now (3 hours)
 *             and Automatic "installs soon" instead of "tonight".
 *   updating  one opaque panel, no buttons: the steps (Backing up · Restarting · Installing · Verifying), how long it
 *             has run, that chats and files are safe. Sending pauses (the draft stays), and the expected outage
 *             notices (Can't reach Wizard, Saved copy, Wizard update ready) stay hidden until it ends.
 *   result    the banner: "WizardOS updated to 0.3.x" (×), or "The update didn't finish · Wizard went back to how it
 *             was" with Details (a sheet: why, Try again). A device that watched it reloads into the new interface.
 *
 * State comes from the App Manager (core/os-updates.js): host_pending (Update now asked), host_headsup (Automatic's
 * 5 minutes), host_update {id, phase, target, result, reason} (the Mac's progress and result) and installing. While
 * WizardOS restarts nothing answers, so the device that asked keeps its own note (localStorage wos.osu.flow.v1) and
 * the last step it saw.
 *   WosUpdateFlow.card()     the Settings card (core/os-updates.js asks on a Mac)
 *   WosUpdateFlow.confirm()  the confirm sheet (Settings' Update now)
 *   WosUpdateFlow.updating   {target, phase} while updating, else null
 *   WosUpdateFlow.paused     true while sending is paused (the Updating panel is up); WosOutbox holds delivery
 *
 * Waiting for running work (on every box since wizard-app-manager#696): the "Wizard is still working on …" sheet
 * (Update when it finishes / Update anyway) and the 6-hour ask work on every box. Everything else here (the banner, heads-up, Updating panel,
 * backup step) stays Mac only; elsewhere Install and Update anyway go through core/os-updates.js as before.
 *   WosUpdateFlow.waiting(target, answer)  the sheet for an apply that answered `waiting`
 *   WosUpdateFlow.options()                 the waiting update's options (Update now / Stop reminding me / Cancel)
 */
(() => {
  'use strict';
  if (window.WosUpdateFlow) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const U = () => window.WosUpdates;
  const st = () => U()?.state || null;
  const mac = () => st()?.by_host === true;
  const OS = 'WizardOS';
  const TAKES = 'Usually 5–15 minutes';
  const FLOW = 'wos.osu.flow.v1', LATER = 'wos.osu.later.v1', SEEN = 'wos.osu.result.v1', HEADS = 'wos.osu.heads.v1', ASKED = 'wos.osu.asked.v1', WAITING = 'wos.osu.waiting.v1', MIN = 'wos.osu.min.v1';
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };
  const ACTIVE = ['stopping', 'updating', 'verifying', 'restoring'];
  const WHY = {
    installer: 'The installer stopped with an error.', interrupted: 'The installer stopped before it finished.',
    version: 'The new version didn’t install completely.', drift: 'Part of the update didn’t install, so Wizard kept the version you had.', window: 'Wizard didn’t answer after the update.',
    timeout: 'It took much longer than it should.', stopped: 'WizardOS stopped during the update.',
    noanswer: 'WizardOS stopped answering during the update.', shutdown: 'WizardOS didn’t shut down cleanly, so nothing was changed.',
    space: 'Your Mac doesn’t have enough free space to keep a copy during the update.',
    copy: 'Your Mac couldn’t save a copy first, so nothing was changed.', current: 'WizardOS is already up to date.',
    running: 'An update was already running.', notstarted: 'The update didn’t start.',
    quit: 'Wizard was quit before the update started, so nothing changed.', other: 'Something went wrong.',
  };
  const toast = (icon, text, ms = 2600) => { const H = window.__wux || window.__wos; try { H?.toast?.(icon, text, ms); } catch (_) {} };
  const desktop = () => !!document.querySelector('#bar .bar-r');

  // ---- state ----
  function flow() {
    const f = ls.get(FLOW);
    if (f && (!f.target || Date.now() - (f.since || 0) > 3 * 3600e3)) { ls.set(FLOW, null); return null; }
    return f;
  }
  const STALE_FLOW = 16 * 60e3;   // HOST_REQUEST_TTL (15 min) + the Mac's minute
  const hu = () => st()?.host_update || null;
  const headsUp = () => { const h = st()?.host_headsup; return h && typeof h.at === 'number' && h.at * 1000 > Date.now() - 90e3 ? h : null; };
  let maxStep = 0, stepFor = '';
  // An update waiting for Wizard to finish (when_idle) starts later, from the Mac, on no device's tap. Every device
  // remembers it, so when it starts (the Mac reports a phase, or Wizard goes away for the Mac's copy) the device
  // shows the same Updating panel as an update it started itself, never "Can't reach Wizard".
  function waitingTurnsIntoFlow(s, h) {
    const away = !!U()?.issue, live = h && ACTIVE.includes(h.phase);
    const w = s.when_idle || (s.host_pending?.when_idle ? s.host_pending : null);
    const kept = ls.get(WAITING);
    if (w && !away && !live) { if (kept?.target !== w.target) ls.set(WAITING, { target: w.target, since: Date.now() }); return; }
    if (!kept) return;
    if (away || live) { ls.set(WAITING, null); if (!flow()) ls.set(FLOW, { target: kept.target, since: kept.since, waited: true }); return; }
    ls.set(WAITING, null);                                     // reachable, no longer waiting, not started: cancelled
  }
  function updating() {
    const s = st(); if (!s || !mac()) return null;
    const h = hu();
    waitingTurnsIntoFlow(s, h);
    let f = flow();
    // Wizard went away while an update was still waiting, then came back still waiting: a blip, not the update.
    if (f?.waited && !U()?.issue && s.when_idle && !(h && ACTIVE.includes(h.phase))) {
      ls.set(FLOW, null); ls.set(WAITING, { target: f.target, since: f.since }); f = null;
    }
    let u = null;
    if (h && ACTIVE.includes(h.phase)) {
      u = { target: h.target, phase: h.phase, since: h.at * 1000 };
      // Started on another device (or by Automatic, or a waiting request): remember it here too, so this device
      // lands (reloads into the new interface) when it ends, like the device that tapped.
      if (!f || f.target !== h.target) { f = { target: h.target, since: h.at * 1000, id: h.id || '', reload: reloads(s) }; ls.set(FLOW, f); }
      else if (h.id && !f.id) { f = { ...f, id: h.id }; ls.set(FLOW, f); }
    }
    // A request that waits for Wizard to finish (when_idle) isn't an update yet: Wizard stays usable meanwhile.
    else if (s.host_pending && !s.host_pending.when_idle) u = { target: s.host_pending.target || s.latest, phase: 'pending' };
    else if (s.installing) u = { target: s.latest, phase: 'updating' };
    if (f) {
      const ended = h && h.phase === 'done' && (f.id && h.id ? h.id === f.id : h.target === f.target && h.at * 1000 >= f.since - 120e3);
      if (ended) { ls.set(FLOW, null); landed(h, f); return null; }
      if (!U()?.issue && s.installed === f.target && !s.installing && !u) { ls.set(FLOW, null); return null; }
      // Nothing behind it any more: no request (the App Manager drops one the Mac never took after 15 minutes,
      // updates.HOST_REQUEST_TTL), no step from the Mac, Wizard reachable. Stop showing Updating and holding sends.
      if (!u && !U()?.issue && !s.installing && Date.now() - (f.since || 0) > STALE_FLOW) { ls.set(FLOW, null); return null; }
      u = u || { target: f.target, phase: 'pending' };
      u.since = Math.min(u.since || Infinity, f.since);
    }
    if (u && stepFor !== u.target) { stepFor = u.target; maxStep = 0; }
    return u;
  }
  // 0 Backing up · 1 Restarting · 2 Installing · 3 Verifying
  function step(u) {
    const away = !!U()?.issue;
    let n = u.phase === 'verifying' ? 3 : u.phase === 'updating' || st()?.installing ? 2 : away ? 1 : 0;
    if (u.phase === 'restoring') n = maxStep;
    maxStep = Math.max(maxStep, n);
    return maxStep;
  }
  function result() {
    const h = hu();
    if (!h || h.phase !== 'done' || !h.result || ls.get(SEEN) === h.id) return null;
    if (Date.now() - h.at * 1000 > 24 * 3600e3) return null;
    return h;
  }
  // Every device that watched the update reloads into the new interface; the result banner greets it there. Only when
  // the interface changed: the App Manager's impact says `reload: false` for a release that leaves it as it was.
  const reloads = s => s?.impact?.reload !== false;
  let reloading = false;
  function landed(h, f) {
    if (h.result !== 'ok' || reloading || f?.reload === false) return;
    reloading = true;
    setTimeout(() => { try { location.reload(); } catch (_) {} }, 1200);
  }

  // ---- the sheets ----
  let sheet = null;
  function ask({ title, body, yes, no, alt, onYes, onNo, onAlt }) {
    if (sheet) { try { sheet.close(); } catch (_) {} }
    const d = document.createElement('dialog');
    d.className = 'wz-sheet osu-sheet';
    const id = 'osu-' + Math.random().toString(36).slice(2, 8);
    d.setAttribute('aria-labelledby', id);
    d.innerHTML = `<h2 id="${id}">${esc(title)}</h2>${body}<div class="osu-sheet-act">${alt ? `<button type="button" class="wz-button quiet osu-alt" data-osu-alt>${esc(alt)}</button>` : ''}<button type="button" class="wz-button dismiss" data-osu-no>${esc(no)}</button><button type="button" class="wz-button" data-osu-yes>${esc(yes)}</button></div>`;
    document.body.appendChild(d);
    let chose = '';
    d.addEventListener('click', e => {
      if (e.target.closest('[data-osu-yes]')) chose = 'yes'; else if (e.target.closest('[data-osu-no]')) chose = 'no';
      else if (e.target.closest('[data-osu-alt]')) chose = 'alt'; else return;
      d.close();
    });
    d.addEventListener('close', () => {
      if (sheet === d) sheet = null;
      d.remove();
      if (chose === 'yes') onYes?.(); else if (chose === 'alt') onAlt?.(); else onNo?.(chose === 'no' ? 'no' : 'dismissed');
    });
    sheet = d;
    if (window.WzSheet?.open) window.WzSheet.open(d); else d.showModal();
    return d;
  }
  const p = (t, small) => `<p class="osu-sheet-p">${esc(t)}</p>${small ? `<p class="osu-sheet-note">${esc(small)}</p>` : ''}`;

  // What Wizard is working on that the update would stop (App Manager waiting_for), as words.
  const work = s => (Array.isArray(s?.waiting_for) ? s.waiting_for : []).map(w => String(w?.name || 'Something')).filter(Boolean);
  const workList = names => `<ul class="osu-sheet-work">${names.slice(0, 3).map(n => `<li>${esc(n)}</li>`).join('')}${
    names.length > 3 ? `<li>and ${names.length - 3} more</li>` : ''}</ul>`;
  const them = n => n === 1 ? 'it' : 'them';
  function busySheet(t, names) {
    ask({ title: names.length === 1 ? 'Wizard is still working on something' : `Wizard is still working on ${names.length} things`,
      body: workList(names) + p(`Updating now would stop ${them(names.length)}.`,
        `${names.length === 1 ? 'Update when it finishes' : 'Update when they finish'} starts the update by itself as soon as Wizard is done. You can also update any time in Settings.`),
      yes: names.length === 1 ? 'Update when it finishes' : 'Update when they finish', alt: 'Update anyway', no: 'Cancel',
      onYes: () => whenIdle(t), onAlt: () => start(t, { anyway: true }) });
  }
  async function whenIdle(t) {
    try {
      const d = await U().post({ action: 'apply', when_idle: true });
      if (d && typeof d === 'object' && 'update_available' in d) U().state = d;
      if (d?.host_pending || d?.when_idle) toast('✓', `${OS} ${t} updates when Wizard has finished`);
      else if (!mac() && (d?.started || d?.waiting)) U().applied?.(d);     // it finished meanwhile: the update started
      else if (mac() && d?.host_pending === null && !d?.waiting) start(t);  // it finished meanwhile
      else toast('!', d?.note || d?.error || 'Couldn’t ask for the update');
    } catch (e) { toast('!', e?.message || 'Couldn’t reach the App Manager'); }
    render(); U()?.changed?.();
  }
  function answerWait(action, text) {
    U().post({ action }).then(d => { if (d && 'update_available' in d) U().state = d; toast('✓', text); })
      .catch(e => toast('!', e?.message || 'Couldn’t reach the App Manager')).finally(() => { render(); U()?.changed?.(); });
  }
  // Asked again after 6 hours of waiting (once per request): the owner's three answers.
  function askAgainSheet(force = false) {
    const s = st(), w = s?.when_idle;
    if (!w || s.installing || updating() || (!force && (!w.asked || ls.get(ASKED) === w.requested_at))) return;
    ls.set(ASKED, w.requested_at);
    const names = work(s);
    ask({ title: `Wizard is still busy`,
      body: (names.length ? workList(names) : '') + p(`${OS} ${w.target} has been waiting since ${new Date(w.requested_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} for Wizard to finish.`,
        'Stop reminding me keeps waiting without asking again. Cancel keeps the update ready in Settings.'),
      yes: 'Update now', alt: 'Stop reminding me', no: 'Cancel',
      onYes: () => start(w.target, { anyway: true }),
      onAlt: () => answerWait('when_idle_quiet', `${OS} updates when Wizard has finished`),
      onNo: why => { if (why === 'no') answerWait('when_idle_cancel', 'Cancelled · You can update any time in Settings'); } });
  }

  function confirm() {
    const s = st(); if (!s || !mac() || updating()) return;
    if (!s.update_available || s.unpinned || !s.latest) { toast('✓', `${OS} is up to date`); return; }
    const t = s.latest;
    const names = work(s);
    if (names.length) { busySheet(t, names); return; }
    ask({ title: `Update ${OS} to ${t}?`,
      body: p(`Wizard restarts and is away for a while (${TAKES.toLowerCase()}). Your chats and files stay as they are, and your Mac backs up WizardOS first, to go back to if anything goes wrong.`,
              'Sending messages pauses until it’s done. You can also update any time in Settings.'),
      yes: 'Update now', no: 'Cancel', onYes: () => start(t) });
  }
  async function start(target, extra = {}) {
    if (!mac()) { U().apply?.(extra); return; }        // not a Mac: os-updates.js installs as before (Update anyway)
    ls.set(FLOW, { target, since: Date.now(), reload: reloads(st()) }); ls.set(LATER, null);
    maxStep = 0; stepFor = target; render();
    try {
      const d = await U().post({ action: 'apply', ...extra });
      if (d && typeof d === 'object' && 'update_available' in d) U().state = d;
      if (d?.waiting) { ls.set(FLOW, null); render(); busySheet(target, work(d)); return; }   // work started meanwhile
      if (!d?.host_pending && !d?.started) { ls.set(FLOW, null); toast('!', d?.note || d?.error || `${OS} is up to date`); }
    } catch (e) { ls.set(FLOW, null); toast('!', e?.message || 'Couldn’t reach the App Manager'); }
    render(); fastPoll();
  }
  // For testers on an older App Manager (no `night`) the Mac updates at any hour: Not now waits 3 hours. With `night`
  // every channel waits for the night (wizard-os#1672), and Ask me can answer Tonight (saved on the box for every device).
  const night = () => (st()?.night && typeof st().night === 'object' ? st().night : null);
  const testers = () => !night() && st()?.channel === 'latest';
  const notNow = () => testers() ? 'Not now' : 'Not tonight';
  const autoWhen = () => testers() ? 'installs soon' : 'installs tonight';
  function postpone() {
    const words = testers() ? 'Not now · Tries again in 3 hours; you can update any time in Settings' : 'Not tonight · You can update any time in Settings';
    U().post({ action: 'postpone' }).then(d => { if (d && 'update_available' in d) U().state = d; toast('✓', words); })
      .catch(e => toast('!', e?.message || 'Couldn’t reach the App Manager')).finally(render);
  }
  function details(h) {
    ask({ title: `The ${OS} update didn’t finish`,
      body: p(`${WHY[h.reason] || WHY.other} Wizard went back to how it was before the update; your chats and files are unchanged.`,
              'You can try again now or later from Settings.'),
      yes: 'Try again', no: 'Close', onYes: () => { ls.set(SEEN, h.id); U().load(true).then(() => confirm()); } });
  }

  // ---- the banner (same component as "Wizard update ready") ----
  function banner() {
    const u = updating();
    if (u) {
      if (!minimized(u)) return null;
      // Minimized: the same pill says what it's doing, with a progress bar; a tap opens the panel again.
      const back = u.phase === 'restoring', n = step(u);
      return { key: 'up' + u.target, text: back ? `Putting ${OS} back…` : `Updating ${OS} · ${STEPS[n]}…`, busy: true,
        bar: back ? -1 : Math.round((n + 0.5) / STEPS.length * 100), open: true };
    }
    const r = result(), s0 = st();
    // A newer release is ready: the last update's news is old; say the new one instead.
    if (r && !(s0?.update_available && s0.latest && s0.latest !== r.target)) {
      if (r.result === 'ok') return { key: 'ok' + r.id, text: `${OS} updated to ${r.target}`, x: true };
      if (r.result === 'skipped') return { key: 'sk' + r.id, text: `${OS} wasn’t updated · ${WHY[r.reason] || WHY.other}`, x: true };
      return { key: 'bad' + r.id, text: `${OS} update didn’t finish · Wizard went back to how it was`, go: 'Details', act: 'details', x: true };
    }
    const h = headsUp();
    if (h) {
      const mins = Math.max(1, Math.ceil((h.at * 1000 - Date.now()) / 60e3));
      return { key: 'hu' + h.at, text: `${OS} updates in ${mins} min`, later: notNow(), laterAct: 'postpone', go: 'Update now', act: 'now' };
    }
    const s = st();
    const w = s?.when_idle;
    const hold = U()?.held === true && `${OS} update on hold · it couldn’t check what your agent is doing`;   // wizard-app-manager#2034
    if (w && s?.update_available && !s.installing)
      return { key: 'wi' + w.requested_at, text: hold || `${OS} updates when Wizard finishes`, go: 'Options', act: 'waitopts' };
    if (!s?.update_available || s.unpinned || !s.latest || s.installing || ls.get(LATER) === s.latest) return null;
    const n = night();
    if (s.mode === 'off') return null;   // Off never asks (wizard-os#1672): Settings shows what Check for updates found
    if (n && s.mode !== 'auto') {   // Ask me: Update now · Tonight · Skip; at most once a day, the newest release
      if (n.tonight) return { key: 'tn' + s.latest, text: hold || `${OS} ${s.latest} installs tonight`, go: 'Update now', act: 'confirm' };
      if (s.prompt && typeof s.prompt === 'object' ? s.prompt.show !== true : n.later) return null;
      const skip = Number.isFinite(n.quiet_minutes);   // an App Manager with Skip; older ones keep Later
      return { key: 'rd' + s.latest, text: `${OS} ${s.latest} is ready`, later: skip ? 'Skip' : 'Later', laterAct: skip ? 'skip' : 'later', mid: 'Tonight', midAct: 'tonight', go: 'Update now', act: 'confirm' };
    }
    return { key: 'rd' + s.latest, text: s.mode === 'auto' ? hold || `${OS} ${s.latest} ${autoWhen()}` : `${OS} ${s.latest} is ready`,
      later: 'Later', laterAct: 'later', go: 'Update now', act: 'confirm' };
  }
  function renderBanner() {
    const b = mac() ? banner() : null;
    let el = document.getElementById('dvOsu');
    if (!b) { el?.remove(); return; }
    const shell = desktop() ? 'desktop' : 'phone';
    if (!el || el.dataset.shell !== shell) {
      el?.remove();
      el = document.createElement('div'); el.id = 'dvOsu'; el.className = 'dv-update'; el.setAttribute('role', 'status');
      el.dataset.shell = shell;
      // In the notification stack (core/notify.js); appended here only on a page without it.
      const at = shell === 'desktop' ? document.querySelector('#bar .bar-r') : document.body;
      if (!window.WosNotify?.place?.(el)) { if (shell === 'desktop') at.prepend(el); else at.appendChild(el); }
      el.addEventListener('click', onBanner);
    }
    const bar = b.bar == null ? '' : `<span class="wdl-bar osu-bar${b.bar < 0 ? ' indet' : ''}" role="progressbar" aria-label="Update progress" aria-valuemin="0" aria-valuemax="100"${b.bar >= 0 ? ` aria-valuenow="${b.bar}"` : ''}><i style="width:${b.bar < 0 ? 40 : b.bar}%"></i></span>`;
    el.classList.toggle('osu-pill-busy', !!b.busy);
    if (b.open) { el.setAttribute('role', 'button'); el.tabIndex = 0; el.title = 'Show the update'; }
    else { el.setAttribute('role', 'status'); el.removeAttribute('tabindex'); el.removeAttribute('title'); }
    const html = (b.busy ? '<i class="osu-ring" aria-hidden="true"></i>' : '') + `<span class="dv-um">${esc(b.text)}</span>` + bar
      + (b.later ? `<button type="button" class="later" data-osuf="${b.laterAct}">${esc(b.later)}</button>` : '')
      + (b.mid ? `<button type="button" class="later" data-osuf="${b.midAct}">${esc(b.mid)}</button>` : '')
      + (b.go ? `<button type="button" data-osuf="${b.act}">${esc(b.go)}</button>` : '')
      + (b.x ? `<button type="button" class="later" data-osuf="x" aria-label="Dismiss">×</button>` : '');
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  function onBanner(e) {
    const u = updating();
    if (u && minimized(u)) { minimize(u, false); render(); document.querySelector('#wosUpdating .osu-min')?.focus(); return; }
    const a = e.target.closest('[data-osuf]')?.dataset.osuf; if (!a) return;
    const s = st(), r = result();
    if ((a === 'later' || a === 'skip') && night() && s?.mode !== 'auto') U().answer(a, { toast });
    else if (a === 'later') { ls.set(LATER, s?.latest || ''); toast('✓', 'Later · You can update any time in Settings'); }
    else if (a === 'tonight') U().answer('tonight', { toast });
    else if (a === 'confirm') confirm();
    else if (a === 'now') { const h = headsUp(); if (h) start(h.target || s?.latest); }
    else if (a === 'postpone') postpone();
    else if (a === 'waitopts') askAgainSheet(true);
    else if (a === 'details' && r) details(r);
    else if (a === 'x' && r) ls.set(SEEN, r.id);
    render();
  }

  // ---- the heads-up sheet (once per heads-up) ----
  function headsUpSheet() {
    const h = headsUp(); if (!h || updating() || ls.get(HEADS) === h.at) return;
    ls.set(HEADS, h.at);
    const t = h.target || st()?.latest;
    ask({ title: `${OS} updates in 5 minutes`,
      body: p(`Automatic update to ${t}. Wizard restarts and is away for a while (${TAKES.toLowerCase()}); your chats and files stay as they are.`,
              `Sending messages pauses while it updates. ${testers() ? 'Not now waits 3 hours' : 'Not tonight skips tonight'}; you can update any time in Settings.`),
      yes: 'Update now', no: notNow(), onYes: () => start(t), onNo: why => { if (why === 'no') postpone(); } });
  }

  // ---- the panel while updating ----
  const STEPS = ['Backing up', 'Restarting', 'Installing', 'Verifying'];
  // Minimized per update: the panel steps aside for the pill in the top bar (phone: the strip), on this device only.
  const minKey = u => String(u.target || '');   // cleared once nothing updates, so a later run starts open
  const minimized = u => !!u && ls.get(MIN) === minKey(u);
  function minimize(u, on) { ls.set(MIN, on ? minKey(u) : null); }
  function renderPanel(u) {
    let el = document.getElementById('wosUpdating');
    const root = document.documentElement;
    if (!u) {
      el?.remove();
      if (ls.get(MIN)) ls.set(MIN, null);
      if (root.dataset.wosUpdating) { delete root.dataset.wosUpdating; placeholders(false); tellPaused(false); }
      return;
    }
    if (!root.dataset.wosUpdating) { root.dataset.wosUpdating = '1'; tellPaused(true); }
    placeholders(true);
    // A ready / confirm / heads-up / waiting / details sheet left open is stale now (Automatic or another device
    // started the update): close it, so no button on it can send another request. Its callbacks only act on a tap.
    if (sheet && !reloading) { const d = sheet; sheet = null; try { d.close(); } catch (_) {} }
    if (!el) {
      el = document.createElement('div'); el.id = 'wosUpdating'; el.className = 'osu-busy';
      el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
      el.addEventListener('click', e => { if (e.target.closest('.osu-min')) { const v = updating(); if (v) { minimize(v, true); render(); } } });
    }
    el.hidden = minimized(u);
    el.dataset.shell = desktop() ? 'desktop' : 'phone';
    const n = step(u), back = u.phase === 'restoring';
    const mins = u.since && isFinite(u.since) ? Math.max(0, Math.round((Date.now() - u.since) / 60e3)) : null;
    const ran = mins == null ? '' : mins < 1 ? 'Started just now' : `Started ${mins} min ago`;
    const title = back ? `Putting ${OS} back how it was` : `Updating ${OS} to ${u.target}`;
    const line = back ? 'The update didn’t finish. Your Mac is restoring the backup it made first; your chats and files are safe.'
      : `${TAKES} · Your chats and files are safe`;
    const leave = desktop() ? 'Minimize to keep using Wizard: messages you send wait and go out when it’s done.' : 'Minimize to keep reading; messages you send go out when it’s done.';
    const steps = back ? '' : `<ol class="osu-steps">${STEPS.map((s, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : 'next'}"><i aria-hidden="true"></i><span>${esc(s)}${i === n ? '…' : ''}</span></li>`).join('')}</ol>`;
    const min = `<button type="button" class="osu-min" aria-label="Minimize" title="Minimize"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 8h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
    const html = `${min}<b class="osu-busy-t">${esc(title)}</b>${steps}<p class="osu-busy-l">${esc(line)}</p><p class="osu-busy-n">${esc([ran, leave].filter(Boolean).join(' · '))}</p>`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  // The composer says why it won't send (the draft stays).
  const PAUSED = `Paused while ${OS} updates`;
  function placeholders(on) {
    for (const f of document.querySelectorAll('form[data-chform] textarea, [data-compose]')) {
      if (!('placeholder' in f)) continue;
      if (on) { if (f.dataset.osuPh == null) f.dataset.osuPh = f.placeholder || ''; f.placeholder = PAUSED; }
      else if (f.dataset.osuPh != null) { f.placeholder = f.dataset.osuPh; delete f.dataset.osuPh; }
    }
  }
  const paused = () => document.documentElement.dataset.wosUpdating === '1';
  // Sends that skip the composer (a voice take finishing, Welcome, Share) are held where every message goes: WosOutbox
  // reads WosUpdateFlow.paused and keeps them queued, then sends them when this event says the pause is over.
  const tellPaused = on => { try { window.dispatchEvent(new CustomEvent('wos:sending-paused', { detail: { paused: on } })); } catch (_) {} };
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); toast('◌', `${PAUSED} · your draft is kept`); }
  // Incognito's form too: a tap on Send submits on the touch itself (chats-bind.js, wizard-ux#3211), not by a click.
  window.addEventListener('submit', e => { if (paused() && e.target.closest?.('form[data-chform], form[data-incog-form], [data-part="composer"]')) stop(e); }, true);
  window.addEventListener('keydown', e => {
    if (!paused() || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    if (e.target.closest?.('form[data-chform], [data-compose]')) stop(e);
  }, true);
  window.addEventListener('click', e => { if (paused() && e.target.closest?.('.ch-send, form[data-chform] button[type="submit"]')) stop(e); }, true);

  // Esc / Back on the open Updating panel minimizes it and does nothing else: the panel is an owner in the shared
  // Back catalog (core/escape-back.js 'os-update'), so the same press never also closes an app or a view behind it.
  window.addEventListener('keydown', e => {
    const u = updating(); if (!u) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target?.id === 'dvOsu' && minimized(u)) { e.preventDefault(); minimize(u, false); render(); }
  });

  // ---- loop ----
  let fastT = 0;
  function fastPoll() { clearTimeout(fastT); fastT = setTimeout(() => { if (updating() || flow()) U()?.load(true).finally(() => { render(); fastPoll(); }); }, 4000); }
  function render() {
    if (!U() || !st()) return;
    if (!mac()) { renderPanel(null); renderBanner(); askAgainSheet(); return; }
    const u = updating();
    renderPanel(u); renderBanner(); headsUpSheet(); askAgainSheet();
    if (u && !fastT) fastPoll();
    if (!u) fastT = 0;
  }
  // While an update waits for Wizard to finish, the Mac can start it any minute and power WizardOS off within
  // seconds: look every 15 s (not the minute the status normally waits), and look at once when the connection check
  // reports a change, so the device shows the Updating panel instead of "Can't reach Wizard".
  const waitingNow = () => !!(ls.get(WAITING) || st()?.when_idle);
  let lookT = 0;
  function lookNow() {
    if (!mac() || !waitingNow() || lookT) return;
    lookT = 1;
    Promise.resolve(U()?.load(true)).catch(() => {}).finally(() => { lookT = 0; render(); });
  }
  if (typeof setInterval === 'function') setInterval(() => { if (!document.hidden) lookNow(); }, 15e3);
  window.addEventListener('wizreachchange', lookNow);
  window.addEventListener('online', lookNow);
  window.WosUpdateFlow = {
    confirm, render,
    get updating() { return updating(); },
    get paused() { return paused(); },
    // An update sheet is open: Esc / Back closes exactly that sheet (core/escape-back.js 'os-update-sheet'; desktop
    // Esc never reaches the dialog's own cancel). Closing is the same as dismissing it: nothing is sent.
    get sheetOpen() { return !!sheet?.open; },
    closeSheet() { const d = sheet; if (!d?.open) return ''; try { d.close(); } catch (_) {} return 'os-update-sheet'; },
    // The full Updating panel is showing (not minimized, no sheet over it): Esc / Back minimizes it (back()).
    get panelOpen() { const u = updating(); return !!u && !minimized(u) && !document.querySelector('dialog[open]'); },
    back() { const u = updating(); if (!u || minimized(u)) return ''; minimize(u, true); render(); return 'os-update'; },
    // An apply answered `waiting` (core/os-updates.js): name the work, or say it plainly if the answer named nothing.
    waiting(target, d) {
      const names = work(d), t = target || st()?.latest || '';
      if (names.length) busySheet(t, names); else toast('!', 'Wizard is still working · update when it’s done');
    },
    options() { askAgainSheet(true); },
    card() {
      const s = st(); if (!s) return null;
      // Nothing to tap while it runs: no button, so the words get the card's width.
      // Settings is narrow: a short title, the version on its own line, no duration (the confirm sheet says it).
      // The step is the panel's and the pill's own (wizard-ux#3391).
      const u = updating();
      if (u?.phase === 'restoring') return { state: 'building', title: `Putting ${OS} back`, line: 'The update didn’t finish', action: '' };
      if (u) return { state: 'building', title: `Updating ${OS}`, line: [u.target, `${STEPS[step(u)]}…`].filter(Boolean).join(' · '), action: '' };
      if (!s.update_available || s.unpinned || !s.latest) return null;
      const n = night(), ask = n && s.mode === 'ask', skip = Number.isFinite(n?.quiet_minutes);
      return { state: 'behind', title: `${OS} update ready`, line: s.mode === 'auto' || ask && n.tonight ? `${s.latest} · ${autoWhen()}` : ask && skip && n.skip === s.latest ? `${s.latest} · skipped` : s.latest, action: 'apply', label: 'Update now', disabled: false,
        ...(ask && !n.tonight && !(skip && n.skip === s.latest) ? { more: [['tonight', 'Tonight'], skip ? ['skip', 'Skip'] : ['later', 'Later']] } : {}) };
    },
  };
  (window.WizCore?.tick?.every || ((ms, fn) => setInterval(fn, ms)))(1000, render); // the shared 1 s tick, visible only (wizard-ux issue 2331); visibilitychange repaints on return
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (updating() || flow())) U()?.load(true).finally(render); });
})();
