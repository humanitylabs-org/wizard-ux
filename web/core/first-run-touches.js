/* Small first-run touches (team feedback, #development 11 Dec 2026), kept calm:
 *  1. A finished long run gets a done note at the bottom: the chat's title and "is done" (e.g. "Thai learning app
 *     spec is done"), tappable to open that chat (phone: the chat view; desktop: the chat pane); × only dismisses.
 *     Only for runs this page saw going for at least 3 minutes, or helper (background) work; once per run; never
 *     while that chat is the one in front (WizCore.status.front), and never over the page header. No hourly limit:
 *     the newest finish replaces the one showing. Settings › Chats & app screens › "Long-task done note" turns it
 *     off (on by default; a device setting). On for everyone since James's own yes, show-and-tell, 13 Dec 2026
 *     (humanitylabs-org/wizard-ux#2866; the earlier top-of-screen "Done: about N min... Keep on wizarding." line
 *     and its once-an-hour gap are gone).
 *  2. The first-time tips (orb, app rail, Sent) are no longer a second system after the chat onboarding: their words
 *     live in its Finish line (core/chat-onboarding.js lineText 'finish'; Miguel, 15 Dec 2026: one onboarding, not
 *     two). Nothing here floats a tip any more.
 * Pure parts (doneLine, shouldNote) are tested in tests/first-run-touches.test.mjs. */
(() => {
  'use strict';
  if (window.WosFirstRun || typeof document === 'undefined') return;
  const LONG_MS = 3 * 60e3;
  const OFF_KEY = 'wos.celebrate.off';
  const TITLE_MAX = 80;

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
  }
  window.WosFirstRun = Object.freeze({ doneLine, shouldNote, LONG_MS, _noteDone: noteDone });
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
