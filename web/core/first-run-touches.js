/* Small first-run touches (team feedback, #development 11 Dec 2026), kept calm:
 *  1. A finished long run gets a done note at the bottom: the chat's title and "is done" (e.g. "Thai learning app
 *     spec is done"), tappable to open that chat (phone: the chat view; desktop: the chat pane); × only dismisses.
 *     Only for runs this page saw going for at least 3 minutes, or helper (background) work; once per run; never
 *     while that chat is the one in front (WizCore.status.front), and never over the page header. No hourly limit:
 *     the newest finish replaces the one showing. Settings › Chats & app screens › "Long-task done note" turns it
 *     off (on by default; a device setting). On for everyone since James's own yes, show-and-tell, 13 Dec 2026
 *     (humanitylabs-org/wizard-ux#2866; the earlier top-of-screen "Done: about N min... Keep on wizarding." line
 *     and its once-an-hour gap are gone).
 *  2. First-time tips (James, Miguel): at most three, one at a time, each shown once per box (a ui-preferences
 *     migrations marker, the box-wide once-only record core/launcher seeds use, claimed before it shows, so one client
 *     shows it), dismissable, and only after the chat
 *     onboarding finished or was set aside (WosChatOnboarding: done or paused), never over it or its docked pane:
 *     "Tap the orb to talk" (the orb), "Your apps live here" (the desktop's left app rail), "Your running chats wait
 *     here" (the Sent tab, the first time a chat is running there). A box that never had the chat onboarding (every
 *     box set up before it) never sees a tip. Behind the switch wizard/first-time-tips, off by default (James,
 *     humanitylabs-org/wizard-ux#2824: no tip shows until his show-and-tell yes).
 * Pure parts (doneLine, shouldNote, nextTip) are tested in tests/first-run-touches.test.mjs. */
(() => {
  'use strict';
  if (window.WosFirstRun || typeof document === 'undefined') return;
  const LONG_MS = 3 * 60e3;
  const OFF_KEY = 'wos.celebrate.off';
  const TITLE_MAX = 80;
  const TIPS_ID = 'wizard/first-time-tips';
  const PREFS = '/wizard/v1/ui-preferences', SEED = '/wizard/v1/ui-preferences/seed';
  const TIPS = [
    { id: 'orb', marker: 'tip-orb-v1', text: 'Tap the orb to talk', at: ['.aad-orbbtn', '#orb'] },
    { id: 'rail', marker: 'tip-rail-v1', text: 'Your apps live here', at: ['.aad-vtl .aad-vti', '.aad-vtl'], side: 'right' },
    { id: 'sent', marker: 'tip-sent-v1', text: 'Your running chats wait here', at: ['[data-chpill="sent"]'], when: f => f.running > 0 },
  ];

  /* ---------- pure ---------- */
  /** The done note's text: the chat's title (one line of it, cut with an ellipsis past TITLE_MAX) and "is done". */
  function doneLine(title) {
    let t = String(title || '').replace(/\s+/g, ' ').trim() || 'New chat';
    if (t.length > TITLE_MAX) t = t.slice(0, TITLE_MAX - 1).trimEnd() + '\u2026';
    return `${t} is done`;
  }
  /** Whether a finished run gets the done note: a run this page saw going 3+ minutes, or helper work; never for the
   * chat the owner is looking at; honours the Settings off switch. run: { id, ms, helper }, front: the chat in
   * front ('' for none), off. */
  function shouldNote(run, front, off) {
    if (off || !run) return false;
    if (!(run.helper || (Number.isFinite(run.ms) && run.ms >= LONG_MS))) return false;
    return !(front && run.id === front);
  }
  /** The next tip to show: the first not yet seen whose target is on screen and whose condition holds; null while the
   * onboarding is on (or was never there). f: { onboarding: 'none'|'on'|'over', seen: Set, visible(tip), running }. */
  function nextTip(f) {
    if (f.onboarding !== 'over') return null;
    return TIPS.find(t => !f.seen.has(t.marker) && (!t.when || t.when(f)) && f.visible(t)) || null;
  }

  /* ---------- the done note ---------- */
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };
  const off = () => store.get(OFF_KEY) === '1';
  const still = () => { try { return !!matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
  const front = () => { try { return String(window.WizCore?.status?.front || ''); } catch (_) { return ''; } };
  const runs = new Map();   // session id -> { since (ms, the moment this page first saw it working), helper, seenStart }
  let first = true;
  /** The whole note opens the chat, × only closes it. */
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
      if (shouldNote(run, front(), off())) noteDone(id, s.title);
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
  const tipsOn = () => { try { return String(document.documentElement.dataset.tweaks || '').split(' ').includes(TIPS_ID); } catch (_) { return false; } };
  function tick() {
    if (tipOpen) {
      if (!tipsOn() || onboarding() !== 'over' || !tipOpen.n.isConnected) { tipOpen.el.remove(); tipOpen = null; }
      else placeTip(tipOpen.el, tipOpen.n, tipOpen.t.side);
      return;
    }
    if (claiming || !tipsOn()) return;
    // (read again every minute: another device may have shown a tip since)
    if (!seen || Date.now() - seenAt > 60e3) { readSeen(); if (!seen) return; }
    // (Sent's running chats: core/chats-sent.js topTabs.running, with or without its badge's own switch)
    let running = 0; try { running = Number(window.WizCore?.sentRunning?.()) || 0; } catch (_) {}
    const t = nextTip({ onboarding: onboarding(), seen, visible: target, running });
    if (!t) return;
    claiming = true; seen.add(t.marker);
    claim(t).then(won => { claiming = false; const n = won && onboarding() === 'over' && !tipOpen && target(t); if (n) showTip(t, n); }, () => { claiming = false; });
  }

  /* ---------- the setting ---------- */
  window.WosSettings?.register({ id: 'celebrate-long', page: 'chats',
    html: () => `<div class="st-group"><h4>When a long task finishes</h4><button type="button" class="st-row" data-celebrate-long role="switch" aria-checked="${!off()}"><span class="st-tx"><b>Long-task done note</b><small>A short note saying which chat is done when a task that ran a few minutes or more finishes. Tap it to open that chat.</small></span><i class="st-switch" aria-hidden="true"></i></button></div>`,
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
  window.WosFirstRun = Object.freeze({ doneLine, shouldNote, nextTip, TIPS, TIPS_ID, LONG_MS, _noteDone: noteDone });
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
