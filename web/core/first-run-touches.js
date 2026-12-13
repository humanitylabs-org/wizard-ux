/* Small first-run touches (team feedback, #development 11 Dec 2026), kept calm:
 *  1. A finished long run gets a brief celebration (Jan): one subtle sparkle and one honest line, e.g. "Done: about
 *     12 min of work handled for you. Keep on wizarding." Only for runs this page saw going for at least 3 minutes, or
 *     helper (background) work; once per run; at most once an hour on this device. The minutes are the run's own
 *     measured time, rounded and worded as "about"; a helper run whose start this page didn't see gets no number.
 *     Settings › Chats & app screens › "Celebrate long tasks" turns it off (on by default; a device setting).
 *  2. First-time tips (James, Miguel): at most three, one at a time, each shown once per box (a ui-preferences
 *     migrations marker, the box-wide once-only record core/launcher seeds use, claimed before it shows, so one client
 *     shows it), dismissable, and only after the chat
 *     onboarding finished or was set aside (WosChatOnboarding: done or paused), never over it or its docked pane:
 *     "Tap the orb to talk" (the orb), "Your apps live here" (the desktop's left app rail), "Your running chats wait
 *     here" (the Sent tab, the first time a chat is running there). A box that never had the chat onboarding (every
 *     box set up before it) never sees a tip.
 *  3. Long-task done note (James, wizard-ux#2866; switch wizard/long-task-done-note, off by default): with it on the
 *     celebration above becomes "<chat title> is done · Open" at the bottom, clear of the page header; tapping it opens
 *     that chat the shell's usual way (WizCore.deeplink ?session=, phone: the chat view, desktop: the chat pane), ×
 *     only dismisses. No minutes, no sparkle, no hourly limit (the newest replaces the one showing; still one per run),
 *     and nothing while that chat is the one in front (WizCore.status.front). The same runs count. Off: as before.
 * Pure parts (celebrateLine, shouldCelebrate, doneLine, shouldNote, nextTip) are tested in tests/first-run-touches.test.mjs. */
(() => {
  'use strict';
  if (window.WosFirstRun || typeof document === 'undefined') return;
  const LONG_MS = 3 * 60e3, GAP_MS = 60 * 60e3;
  const OFF_KEY = 'wos.celebrate.off', LAST_KEY = 'wos.celebrate.last';
  const NOTE_ID = 'wizard/long-task-done-note', TITLE_MAX = 80;
  const PREFS = '/wizard/v1/ui-preferences', SEED = '/wizard/v1/ui-preferences/seed';
  const TIPS = [
    { id: 'orb', marker: 'tip-orb-v1', text: 'Tap the orb to talk', at: ['.aad-orbbtn', '#orb'] },
    { id: 'rail', marker: 'tip-rail-v1', text: 'Your apps live here', at: ['.aad-vtl .aad-vti', '.aad-vtl'], side: 'right' },
    { id: 'sent', marker: 'tip-sent-v1', text: 'Your running chats wait here', at: ['[data-chpill="sent"]'], when: f => f.running > 0 },
  ];

  /* ---------- pure ---------- */
  /** The line for a finished run: measured minutes (rounded, "about"), or none when the start wasn't seen. */
  function celebrateLine(ms) {
    const min = Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60e3) : 0;
    return min >= 1 ? `Done: about ${min} min of work handled for you. Keep on wizarding.` : 'Done. That was a long one. Keep on wizarding.';
  }
  /** Whether a finished run gets the celebration. run: { ms (seen duration, or NaN), helper }, now, last (ms), off. */
  function shouldCelebrate(run, now, last, off) {
    if (off || !run) return false;
    if (!(run.helper || (Number.isFinite(run.ms) && run.ms >= LONG_MS))) return false;
    return !(Number.isFinite(last) && last > 0 && now - last < GAP_MS);
  }
  /** The done note's text: the chat's title (one line of it, cut with an ellipsis past TITLE_MAX) and "is done". */
  function doneLine(title) {
    let t = String(title || '').replace(/\s+/g, ' ').trim() || 'New chat';
    if (t.length > TITLE_MAX) t = t.slice(0, TITLE_MAX - 1).trimEnd() + '\u2026';
    return `${t} is done`;
  }
  /** Whether a finished run gets the done note: the same runs as the celebration, no hourly limit, and never for the
   * chat the owner is looking at. run: { id, ms, helper }, front: the chat in front ('' for none), off. */
  function shouldNote(run, front, off) {
    if (!shouldCelebrate(run, 0, 0, off)) return false;
    return !(front && run.id === front);
  }
  /** The next tip to show: the first not yet seen whose target is on screen and whose condition holds; null while the
   * onboarding is on (or was never there). f: { onboarding: 'none'|'on'|'over', seen: Set, visible(tip), running }. */
  function nextTip(f) {
    if (f.onboarding !== 'over') return null;
    return TIPS.find(t => !f.seen.has(t.marker) && (!t.when || t.when(f)) && f.visible(t)) || null;
  }

  /* ---------- the celebration ---------- */
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };
  const off = () => store.get(OFF_KEY) === '1';
  const still = () => { try { return !!matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
  const noteOn = () => { try { return String(document.documentElement.dataset.tweaks || '').split(' ').includes(NOTE_ID); } catch (_) { return false; } };
  const front = () => { try { return String(window.WizCore?.status?.front || ''); } catch (_) { return ''; } };
  const runs = new Map();   // session id -> { since (ms, the moment this page first saw it working), helper, seenStart }
  let first = true;
  function celebrate(line) {
    document.querySelector('.wfr-cele')?.remove();
    const el = document.createElement('div');
    el.className = 'wfr-cele' + (still() ? ' is-still' : ''); el.setAttribute('role', 'status');
    el.innerHTML = '<i class="wfr-spark" aria-hidden="true"></i><span></span><button type="button" class="wfr-x" aria-label="Close">\u00d7</button>';
    el.querySelector('span').textContent = line;
    el.querySelector('button').onclick = () => el.remove();
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 400); }, 7000);
  }
  /** The done note (switch on): the whole note opens the chat, × only closes it. */
  function openChat(id) {
    try { return !!window.WizCore?.deeplink?.route?.(location.pathname + '?session=' + encodeURIComponent(id)); } catch (_) { return false; }
  }
  function noteDone(id, title) {
    document.querySelector('.wfr-cele')?.remove();
    const el = document.createElement('div');
    el.className = 'wfr-cele wfr-done' + (still() ? ' is-still' : ''); el.setAttribute('role', 'status'); el.dataset.session = id;
    el.innerHTML = '<button type="button" class="wfr-open"><span></span><b>Open</b></button><button type="button" class="wfr-x" aria-label="Close">\u00d7</button>';
    el.querySelector('span').textContent = doneLine(title);
    el.querySelector('.wfr-open').onclick = () => { el.remove(); openChat(id); };
    el.querySelector('.wfr-x').onclick = () => el.remove();
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 400); }, 7000);
  }
  function watchRuns(L) {
    const M = window.WizChatsListModel; if (!M?.isRunWorking) return;
    const now = Date.now(), rows = (L.sessionsFor ? L.sessionsFor('') : L.sessions) || [], live = new Set();
    for (const s of rows) {
      if (!s?.id || !M.isRunWorking(s)) continue;
      live.add(s.id);
      const r = runs.get(s.id);
      if (!r) runs.set(s.id, { since: now, helper: !!s.background, seenStart: !first });
      else if (s.background) r.helper = true;
    }
    for (const [id, r] of runs) {
      if (live.has(id)) continue;
      runs.delete(id);
      // Only a run that affirmatively completed: failed, interrupted, stopped, archived or unknown get nothing.
      const s = L.session?.(id);
      if (!s || s.archived || String(s.lastRunStatus || '') !== 'completed') continue;
      const run = { id, ms: r.seenStart ? now - r.since : NaN, helper: r.helper };
      if (noteOn()) { if (shouldNote(run, front(), off())) noteDone(id, s.title); continue; }
      const last = Number(store.get(LAST_KEY)) || 0;
      if (!shouldCelebrate(run, now, last, off())) continue;
      store.set(LAST_KEY, String(now)); celebrate(celebrateLine(run.ms));
    }
    first = false;
  }

  /* ---------- the tips ---------- */
  let seen = null, seenAt = 0, tipOpen = null, reading = false, claiming = false;
  async function readSeen() {
    if (reading) return; reading = true;
    try {
      const r = await fetch(PREFS, { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) { const p = await r.json(); const m = Object.keys(p?.migrations || {}); seen = new Set([...(seen || []), ...m]); seenAt = Date.now(); }
    } catch (_) {} finally { reading = false; }
  }
  /** Claim a tip box-wide before showing it: the seed endpoint writes the marker atomically and says seeded: true to
   * exactly one client; another device (or tab) that already showed it makes this one skip it. */
  async function claim(t) {
    try {
      const r = await fetch(SEED, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marker: t.marker, launcher: {} }) });
      if (!r.ok) return false;
      const j = await r.json(); return j?.seeded === true;
    } catch (_) { return false; }
  }
  function onboarding() {
    const O = window.WosChatOnboarding;
    if (!O || !O.loaded) return 'on';
    const st = O.state; if (!st) return 'none';
    if (O.phoneOpen) return 'on';
    return st.at === 'done' || st.paused ? 'over' : 'on';
  }
  const target = t => { for (const q of t.at) { const n = document.querySelector(q); if (n && n.getClientRects().length) { const b = n.getBoundingClientRect(); if (b.width && b.height && b.bottom > 0 && b.top < innerHeight) return n; } } return null; };
  function placeTip(el, n, want) {
    const b = n.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 10;
    let side = 'above', x = b.left + b.width / 2 - w / 2, y = b.top - h - gap;
    // beside a tall thing (the app rail), level with its first icons
    if (want === 'right' || y < 8) { side = 'right'; x = b.right + gap; y = b.top + b.height / 2 - h / 2; }
    if (x + w > innerWidth - 8) { side = 'above'; x = innerWidth - 8 - w; y = Math.max(8, b.top - h - gap); }
    el.dataset.side = side; el.style.left = Math.max(8, x) + 'px'; el.style.top = Math.max(8, y) + 'px';
  }
  function showTip(t, n) {
    const el = document.createElement('div');
    el.className = 'wfr-tip'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', t.text); el.dataset.tip = t.id;
    el.innerHTML = '<span></span><button type="button" class="wfr-ok">Got it</button>';
    el.querySelector('span').textContent = t.text;
    const done = () => { if (tipOpen?.el !== el) return; tipOpen = null; el.remove(); };
    el.querySelector('button').onclick = done;
    document.body.appendChild(el); placeTip(el, n, t.side);
    tipOpen = { t, el, n };
  }
  function tick() {
    if (tipOpen) {
      if (onboarding() !== 'over' || !tipOpen.n.isConnected) { tipOpen.el.remove(); tipOpen = null; }
      else placeTip(tipOpen.el, tipOpen.n, tipOpen.t.side);
      return;
    }
    if (claiming) return;
    // (read again every minute: another device may have shown a tip since)
    if (!seen || Date.now() - seenAt > 60e3) { readSeen(); if (!seen) return; }
    // (Sent's running count as drawn: core/chats-sent.js topTabs.running, its badge on the Sent pill)
    const running = parseInt(document.querySelector('[data-pbadge="sent"]')?.textContent || '0', 10) || 0;
    const t = nextTip({ onboarding: onboarding(), seen, visible: target, running });
    if (!t) return;
    claiming = true; seen.add(t.marker);
    claim(t).then(won => { claiming = false; const n = won && onboarding() === 'over' && !tipOpen && target(t); if (n) showTip(t, n); }, () => { claiming = false; });
  }

  /* ---------- the setting ---------- */
  window.WosSettings?.register({ id: 'celebrate-long', page: 'chats',
    html: () => `<div class="st-group"><h4>When a long task finishes</h4><button type="button" class="st-row" data-celebrate-long role="switch" aria-checked="${!off()}"><span class="st-tx">${noteOn() ? '<b>Long-task done note</b><small>A short note saying which chat is done when a task that ran a few minutes or more finishes. Tap it to open that chat.</small>' : '<b>Celebrate long tasks</b><small>A short note when a task that ran a few minutes or more is done. At most once an hour.</small>'}</span><i class="st-switch" aria-hidden="true"></i></button></div>`,
    act(ctx, el) {
      if (!el.closest('[data-celebrate-long]')) return false;
      store.set(OFF_KEY, off() ? '0' : '1'); ctx.render?.(); return true;
    } });

  function start() {
    // (a pinned app's own window, app-session.html, keeps to its app: the main window celebrates and teaches)
    try { if (/[?&]app-session=/.test(location.search)) return; } catch (_) {}
    const L = window.WizLive;
    if (L?.onChange) { L.onChange(() => { try { watchRuns(L); } catch (_) {} }); }
    setTimeout(() => setInterval(() => { try { tick(); } catch (_) {} }, 1500), 4000);
    addEventListener('keydown', e => { if (e.key === 'Escape' && tipOpen) { tipOpen.el.remove(); tipOpen = null; } });
  }
  window.WosFirstRun = Object.freeze({ celebrateLine, shouldCelebrate, doneLine, shouldNote, nextTip, TIPS, LONG_MS, GAP_MS, NOTE_ID, _celebrate: celebrate, _noteDone: noteDone });
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
