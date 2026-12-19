/* Small first-run touches (team feedback, #development 11 Dec 2026), kept calm:
 *  1. A finished long run gets a done note at the bottom: the chat's title and "is done" (e.g. "Thai learning app
 *     spec is done"), tappable to open that chat (phone: the chat view; desktop: the chat pane); × only dismisses,
 *     and so does a sideways swipe (the shared WizCore.swipeAway, wizard-ux issue 3159); a finger on it pauses its fade.
 *     Only for runs this page saw going for at least 3 minutes, or helper (background) work; once per run; never
 *     while that chat is the one in front (WizCore.status.front), and never over the page header. No hourly limit:
 *     the newest finish replaces the one showing. Settings › Chats & app screens › "Long-task done note" turns it
 *     off (on by default; a device setting). On for everyone since James's own yes, show-and-tell, 13 Dec 2026
 *     (humanitylabs-org/wizard-ux#2866; the earlier top-of-screen "Done: about N min... Keep on wizarding." line
 *     and its once-an-hour gap are gone).
 *  2. The first-time tips (orb, app rail, Sent) are no longer a second system after the chat onboarding: their words
 *     live in its Finish line (core/chat-onboarding.js lineText 'finish'; Miguel, 15 Dec 2026: one onboarding, not
 *     two).
 *  3. One small tip beside Feedback on the desktop's left rail, "Check the status of your feedback here" (Miguel,
 *     16 Dec 2026; on a phone or the phone bar, which hide the rail: above the Apps tile, "... in Apps > Feedback")
 *     feedback is told to the agent in chat; the Feedback app is where its status shows). Only on a box
 *     whose chat onboarding reached Finish (or is done), never during a step; once per box (a ui-preferences migrations
 *     marker claimed through /ui-preferences/seed before it shows, so one device shows it); Got it, Esc or a tap on
 *     Feedback closes it. It never opens Feedback.
 * Pure parts (doneLine, shouldNote, feedbackTipDue) are tested in tests/first-run-touches.test.mjs. */
(() => {
  'use strict';
  if (window.WosFirstRun || typeof document === 'undefined') return;
  const LONG_MS = 3 * 60e3;
  const DONE_MS = 7000;   // the done note fades after this, unless a finger rests on it
  const SWIPE = window.WizCore?.swipeAway || null;   // core/swipe-away.js (loads first in every shell page)
  const OFF_KEY = 'wos.celebrate.off';
  const TITLE_MAX = 80;
  const PREFS = '/wizard/v1/ui-preferences', SEED = '/wizard/v1/ui-preferences/seed';
  // Desktop: beside Feedback on the left rail. Phone (and a narrow desktop window's phone bar, which hides the rail):
  // above the bar's Apps tile, where Feedback lives, saying so.
  const FEEDBACK_TIP = Object.freeze({ id: 'feedback', marker: 'tip-feedback-status-v1', text: 'Check the status of your feedback here', at: '.aad-vtl [data-app="feedback"]',
    phoneText: 'Check the status of your feedback in Apps \u203a Feedback', phoneAt: '.sec-tile[data-sec="apps"]' });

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
  /** Whether the Feedback rail tip may show now: the chat onboarding reached Finish or is done (a box that never had it,
   * one still on a step, a paused one: no), the box has not shown it, and Feedback is on the rail.
   * f: { onboarding (WosChatOnboarding.state or null), seen: Set of markers, onRail }. */
  function feedbackTipDue(f) {
    const st = f?.onboarding;
    if (!st || typeof st !== 'object' || !['finish', 'done'].includes(st.at) || (st.at === 'finish' && st.paused)) return false;
    return !!f.onRail && !(f.seen && f.seen.has(FEEDBACK_TIP.marker));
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
    const hide = SWIPE?.timer() || (() => { let t = 0; return { set: (f, ms) => { clearTimeout(t); t = setTimeout(f, ms); }, clear: () => clearTimeout(t), hold() {} }; })();
    const close = () => { hide.clear(); el.remove(); };
    el.querySelector('.wfr-open').onclick = () => { close(); openChat(id); };
    el.querySelector('.wfr-x').onclick = close;
    // A sideways swipe puts it away like × (wizard-ux issue 3159, the shared gesture of issue 2596, on for everyone): only
    // closes, never opens the chat; a finger resting on it pauses the auto-hide. Never up or down (dock, composer).
    SWIPE?.(el, { x: true, y: 'none', onHold: on => hide.hold(on),
      onDismiss: () => { hide.clear(); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 180); } });
    document.body.appendChild(el);
    hide.set(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 400); }, DONE_MS);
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

  /* ---------- the Feedback rail tip ---------- */
  let seen = null, seenAt = 0, tipOpen = null, reading = false, claiming = false;
  async function readSeen() {
    if (reading) return; reading = true;
    try {
      const r = await fetch(PREFS, { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) { const p = await r.json(); seen = new Set([...(seen || []), ...Object.keys(p?.migrations || {})]); seenAt = Date.now(); }
    } catch (_) {} finally { reading = false; }
  }
  /** Claim the tip box-wide before showing it: the seed endpoint writes the marker and says seeded: true to one client. */
  async function claim() {
    try {
      const r = await fetch(SEED, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marker: FEEDBACK_TIP.marker, launcher: {} }) });
      return r.ok && (await r.json())?.seeded === true;
    } catch (_) { return false; }
  }
  const shown = sel => [...document.querySelectorAll(sel)].find(n => { if (!n.getClientRects().length) return false; const b = n.getBoundingClientRect(); return b.width && b.height && b.bottom > 0 && b.top < innerHeight; }) || null;
  /** Where the tip points: { n, phone } (Feedback on the rail, else the phone bar's Apps tile) or null. */
  const railNode = () => { const n = shown(FEEDBACK_TIP.at); if (n) return { n, phone: false }; const t = shown(FEEDBACK_TIP.phoneAt); return t ? { n: t, phone: true } : null; };
  function placeTip(el, a) {
    const b = a.n.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    if (!a.phone) { el.style.left = Math.round(b.right + 10) + 'px'; el.style.top = Math.round(Math.max(8, b.top + b.height / 2 - h / 2)) + 'px'; return; }
    const left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), innerWidth - w - 8);
    el.style.left = Math.round(left) + 'px'; el.style.top = Math.round(Math.max(8, b.top - h - 10)) + 'px';
    el.style.setProperty('--wfr-arrow-x', Math.round(b.left + b.width / 2 - left - 5) + 'px');
  }
  function closeTip() { if (!tipOpen) return; tipOpen.el.remove(); tipOpen = null; }
  function showTip(a) {
    const el = document.createElement('div');
    el.className = 'wfr-tip' + (a.phone ? ' wfr-up' : ''); el.setAttribute('role', 'status'); el.dataset.tip = FEEDBACK_TIP.id;
    el.innerHTML = '<span></span><button type="button" class="wfr-ok">Got it</button>';
    el.querySelector('span').textContent = a.phone ? FEEDBACK_TIP.phoneText : FEEDBACK_TIP.text;
    el.querySelector('button').onclick = closeTip;
    document.body.appendChild(el); placeTip(el, a);
    tipOpen = { el, ...a };
    a.n.addEventListener('click', closeTip, { once: true });
  }
  function tick() {
    if (tipOpen) { const a = railNode(); if (!tipOpen.n.isConnected || !a || a.n !== tipOpen.n) closeTip(); else placeTip(tipOpen.el, a); return; }
    if (claiming) return;
    const O = window.WosChatOnboarding; if (!O?.loaded || !O.state || O.phoneOpen) return;
    if (!['finish', 'done'].includes(O.state.at)) return;
    if (!seen || Date.now() - seenAt > 60e3) { readSeen(); if (!seen) return; }
    const n = railNode();
    if (!feedbackTipDue({ onboarding: O.state, seen, onRail: !!n })) return;
    claiming = true; seen.add(FEEDBACK_TIP.marker);
    claim().then(won => { claiming = false; const m = won && !tipOpen && railNode(); if (m) showTip(m); }, () => { claiming = false; });
  }

  /* ---------- the setting ---------- */
  window.WosSettings?.register({ id: 'celebrate-long', page: 'chats',
    html: () => `<div class="st-group"><h4>When a long task finishes</h4><button type="button" class="st-row" data-celebrate-long role="switch" aria-checked="${!off()}"><span class="st-tx"><b>Long-task done note</b><small>A short note saying which chat is done when a task that ran a few minutes or more finishes. Tap it to open that chat.</small></span><i class="st-switch" aria-hidden="true"></i></button></div>`,
    act(ctx, el) {
      if (!el.closest('[data-celebrate-long]')) return false;
      store.set(OFF_KEY, off() ? '0' : '1'); ctx.render?.(); return true;
    } });

  function start() {
    // (a pinned app's own window, app-session.html, keeps to its app: the main window celebrates)
    try { if (/[?&]app-session=/.test(location.search)) return; } catch (_) {}
    const L = window.WizLive;
    if (L?.onChange) { L.onChange(() => { try { watchRuns(L); } catch (_) {} }); }
    setTimeout(() => setInterval(() => { try { tick(); } catch (_) {} }, 1500), 3000);
    addEventListener('keydown', e => { if (e.key === 'Escape' && tipOpen) closeTip(); });
  }
  window.WosFirstRun = Object.freeze({ doneLine, shouldNote, feedbackTipDue, FEEDBACK_TIP, LONG_MS, _noteDone: noteDone });
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
