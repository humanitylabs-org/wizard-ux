/* Wizard UX phone shell › the Chats tile's switcher (wizard-ux#1957, on for everyone; the
 * phone's four-section bar, app-sections.js). James, 27 Nov 2026: one bottom bar, the view named at the top, and the
 * views one-handed from the Chats tile, the way the Apps tile opens the App selector.
 *
 * On the phone, Chats has no second bar (core/chats-sent.js draws no Inbox · Tags · Sent tabs and names the view in the
 * title, with a ▾). The views (Inbox, Sent, Archived, every tag, other agents) are in one menu that rises from the bar,
 * drawn as the Apps menu's panel (wizard-ux issue 2232: one menu on the bar):
 *   tap Chats while on Chats, or tap the title's ▾  the menu; Chats again, a tap outside or Back closes it;
 *   hold Chats and slide                           the menu under the finger, letting go on a view opens it,
 *                                                  anywhere else (or back on the tile) changes nothing;
 *   a sideways swipe on the Chats tile             flips between the last two views (nothing with only one so far);
 *                                                  while Apps is in front it is that bar's step through Recent
 *                                                  instead (app-appspanel.js, wizard-ux#1955: any tile steps there);
 *   a sideways swipe on the bar or the orb         while Chats is in front: one view along the sheet's order
 *                                                  (Inbox, Sent, Archived, then the tags and agents), stopping at
 *                                                  the ends (app-scrub.js asks `stepper`).
 * Tapping Chats from another section still goes to Chats in the view it was left in. The sheet's views and the switch
 * itself are Chats' own (CHATS.switcher: views, view, go), so the list and the sheet can't disagree.
 *
 * Desktop (wizard-ux#2097; James, 29 Nov 2026: "I asked to have the same UX as mobile"): desktop.html loads this file
 * too, and the desktop part at the end (chatsswitchDesk) is its WizCore.chatsSwitcher. Every desktop Chats list (the
 * Classic Chats window, a full Chats window, the AI apps sidebar pane) then has the phone's title ▾ and no bottom
 * Inbox · Tags · Sent bar. Desktop has no four-section bar, so the title is the way in: a sheet (csSheetHtml) opens as
 * a popover under it, Inbox · Sent · Archived on top, then the tags and agents; a click outside or Esc closes
 * it, the arrow keys move along the views and Enter picks one. The tile gestures stay phone-only. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
const CS_SVG = {
  inbox: '<path d="M4 13h4l2 3h4l2-3h4M5 13l2-8h10l2 8v6H5z"/>',
  sent: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  archived: '<path d="M4 5h16v4H4zM6 9v10h12V9M10 13h4"/>',
};
/* The desktop popover's markup: `S` Chats' switcher (views), `w` the Chats window, `n` the Inbox count's words, `top`
 * Inbox · Sent · Archived first (the popover drops from the title). */
function csSheetHtml(S, w, esc, n, top = false) {
  const v = S.views(w);
  const cur = k => k === v.cur ? ' cur' : '';
  const tile = t => `<button type="button" class="cs-tile${cur(t.key)}" role="menuitem" data-csview="${esc(t.key)}"${t.key === v.cur ? ' aria-current="true"' : ''} aria-label="${esc(t.label)}${t.unread ? ', unread' : ''}">`
    + `<span class="cs-ic" aria-hidden="true">${t.kind === 'agent' ? t.sigil : esc(t.emoji || '#')}</span><span class="cs-nm">${esc(t.label)}</span>${t.unread ? '<i class="cs-dot" aria-hidden="true"></i>' : ''}</button>`;
  const big = b => `<button type="button" class="cs-big${cur(b.key)}" role="menuitem" data-csview="${b.key}"${b.key === v.cur ? ' aria-current="true"' : ''} aria-label="${b.label}${b.key === 'inbox' && n ? `, ${esc(n)} waiting` : ''}">`
    + `<svg viewBox="0 0 24 24" aria-hidden="true">${CS_SVG[b.key]}</svg><span>${b.label}</span>${b.key === 'inbox' && n ? `<b class="cs-n">${esc(n)}</b>` : ''}</button>`;
  const grid = v.grid.length ? `<div class="cs-grid" role="group" aria-label="Folders and agents">${v.grid.map(tile).join('')}</div>` : '';
  const base = `<div class="cs-base" role="group" aria-label="Inbox, Sent and Archived">${v.base.map(big).join('')}</div>`;
  return top ? base + grid : grid + base;
}
/* The phone's Chats menu (wizard-ux issue 2232, one menu on the bar): the views in the Apps menu's panel (its rows,
 * header lines and look, core/phone-sections.css .ap-*): Inbox · Sent · Archived first, then the tags and the other
 * agents, each a row with its icon and name. Tap waits, hold and let go picks. */
/* `thumb` (wizard-ux issue 2630, switch wizard/hold-cards-thumb, off; WizCore.phoneBar.thumb): Folders and Agents on
 * top and Inbox · Sent · Archived last, as a block under the scrolling list that never scrolls away, right above the AI
 * chats icon the thumb is on. Off: the order above, unchanged. */
function csPanelHtml(S, w, esc, n, thumb = false) {
  const v = S.views(w);
  const row = (key, label, icon, tail = '') => `<div class="ap-row${key === v.cur ? ' ap-cur' : ''}"><button type="button" class="ap-open" role="menuitem" data-csview="${esc(key)}"${key === v.cur ? ' aria-current="true"' : ''} aria-label="${esc(label)}${key === 'inbox' && n ? `, ${esc(n)} waiting` : ''}">`
    + `<span class="ap-ic cs-api" aria-hidden="true">${icon}</span><span class="ap-nm">${esc(label)}</span>${tail}</button></div>`;
  const base = v.base.map(b => row(b.key, b.label, `<svg viewBox="0 0 24 24">${CS_SVG[b.key]}</svg>`, b.key === 'inbox' && n ? `<b class="cs-apn">${esc(n)}</b>` : ''));
  const list = (kind, head) => { const g = v.grid.filter(t => t.kind === kind); return g.length ? `<div class="ap-h"><span class="ap-ht">${head}</span></div><div class="ap-list" role="group" aria-label="${head}">${g.map(t => row(t.key, t.label, t.kind === 'agent' ? t.sigil : esc(t.emoji || '#'), t.unread ? '<i class="cs-apdot" aria-hidden="true"></i>' : '')).join('')}</div>` : ''; };
  const baseList = `<div class="ap-list" role="group" aria-label="Inbox, Sent and Archived">${base.join('')}</div>`, more = list('tag', 'Folders') + list('agent', 'Agents');
  if (thumb && more) return `<div class="ap-body" data-csbody>${more}</div><div class="cs-foot" data-csfoot>${baseList}</div>`;
  return `<div class="ap-body" data-csbody>${baseList}${more}</div>`;
}
window.WizCore.appParts.chatsswitch = function ({ $, appVars, CHATS, CHATS_APP, device, esc, mainChats, phoneBack, vib }) {
  const CS_KEY = 'wos.chats.switcher.v1';
  // var, not let: the shell's tests may put this body back into app.js, where its hoisted functions can run first.
  var csReady = false;
  const P = () => window.WizCore.phoneSections;
  function csOn() {
    try { return !!P()?.on?.(); } catch (_) { return false; }
  }
  // The main agent's Chats window (the Chats section's), or null before Chats was first opened.
  function csWin() {
    if (csState?.w) return csState.w; // (an app's chats list over its app, wizard-ux issue 2584: its own window)
    const d = appVars.desks.find(x => x.id === P()?.sections?.().chats), W = appVars.W;
    return (d && d.wins.map(id => W[id]).find(mainChats)) || Object.values(W).find(mainChats) || null;
  }
  const S = () => CHATS.switcher;

  /* ---- the last two views (for the tile's flip) ---- */
  function csRecent() { try { const v = JSON.parse(localStorage.getItem(CS_KEY) || '{}'); return Array.isArray(v.recent) ? v.recent.filter(k => typeof k === 'string' && k.length < 200).slice(0, 2) : []; } catch (_) { return []; } }
  function csNote(key) {
    if (!key) return; const r = csRecent(); if (r[0] === key) return;
    try { localStorage.setItem(CS_KEY, JSON.stringify({ recent: [key, ...r.filter(k => k !== key)].slice(0, 2) })); } catch (_) {}
  }
  const csNow = () => { const w = csWin(); return w ? S().view(w) : ''; };

  /* ---- the sheet ---- */
  const csEl = document.createElement('section'), csScrim = document.createElement('div');
  csScrim.className = 'cs-scrim'; csScrim.id = 'csScrim'; csScrim.hidden = true;
  csEl.className = 'ap-panel cs-ap'; csEl.id = 'chatsSwitch'; csEl.setAttribute('role', 'dialog'); csEl.setAttribute('aria-label', 'Chats views'); csEl.hidden = true;
  device.append(csScrim, csEl);
  var csState = { open: false, hold: null, hot: '', closedAt: 0 };
  function csHtml() { return csPanelHtml(S(), csWin(), esc, window.WizCore.workspaceNav?.label?.(CHATS_APP.id) || '', !!window.WizCore.phoneBar?.thumb?.()); }
  // The menu sits right above the bar (and clears the orb's top), wherever the skin and the phone put them.
  function csPlace() {
    const bar = $('#dock'), dv = device.getBoundingClientRect(), r = bar?.getBoundingClientRect(); if (!r || !r.height) return;
    const o = $('#orbWrap')?.getBoundingClientRect(), top = o && o.height ? Math.min(r.top, o.top) : r.top;
    csEl.style.setProperty('--ap-above', Math.round(dv.bottom - top + 4) + 'px');
  }
  function csPaint() { if (csState.open) { const t = csEl.querySelector('.ap-body')?.scrollTop || 0; csEl.innerHTML = csHtml(); csMark(csState.hot); const g = csEl.querySelector('.ap-body'); if (g) g.scrollTop = t; } }
  // ctx.w: the list whose title opened it (chats-sent.js); an app's chats list over its app (wizard-ux issue 2584)
  // switches its own views there, never the main Chats window's.
  function csOpen(how = 'tap', ctx = null) {
    if (!csReady || !csOn()) return false;
    const own = ctx?.w && !mainChats(ctx.w) && CHATS.isHosted?.(ctx.w.id) && CHATS.ch?.(ctx.w.id)?.appList ? ctx.w : null;
    csState = { ...csState, w: own };
    csNote(csNow());
    csState = { ...csState, open: true, hot: '' };
    csEl.className = 'ap-panel cs-ap'; csPlace();
    csEl.innerHTML = csHtml(); csEl.hidden = false; csScrim.hidden = false; csEl.dataset.how = how;
    // (thumb reach, issue 2630: the Folders list opens at its end, on the folders next to Inbox · Sent)
    const fb = csEl.querySelector('[data-csfoot]') ? csEl.querySelector('.ap-body') : null; if (fb) fb.scrollTop = fb.scrollHeight;
    P()?.menu?.('chats', true); // the Chats tile is the lit one while its menu is up
    device.classList.add('cs-up');
    csPoint();
    requestAnimationFrame(() => { csEl.classList.add('open'); csScrim.classList.add('open'); });
    vib(how === 'hold' ? 14 : 6); return true;
  }
  function csClose() {
    csState.w = null; // (an app's chats list's own window: only while its menu is up)
    if (!csState.open) return false;
    csState.open = false; csState.hot = ''; csState.closedAt = Date.now();
    csEl.classList.remove('open'); csScrim.classList.remove('open'); device.classList.remove('cs-up');
    csEl.hidden = true; csScrim.hidden = true; P()?.menu?.('chats', false); return true;
  }
  // Show a view: the Chats section first (from another section), then the view; the sheet closes in the same frame.
  function csPick(key) {
    const own = csState.w; csClose(); csState.w = null;
    if (!key) return false;
    if (!own && P()?.current?.() !== 'chats') P()?.go?.('chats');
    const w = own || csWin(); if (!w) return false;
    const was = S().view(w); csNote(was);
    if (key === was && !w.thread) return true;
    const ok = S().go(w, key);
    if (ok) csNote(key); else { try { localStorage.setItem(CS_KEY, JSON.stringify({ recent: csRecent().filter(k => k !== key) })); } catch (_) {} }
    return ok;
  }
  csEl.addEventListener('click', e => { const b = e.target.closest?.('[data-csview]'); if (b) { vib(6); csPick(b.dataset.csview); } });
  csScrim.addEventListener('click', () => csClose());
  // The menu's pointer (wizard-ux issue 2272): the panel points at the Chats tile (core/phone-bar.js).
  function csPoint() { window.WizCore.phoneBar?.point?.(csEl, $('#dock')?.querySelector?.('.sec-tile[data-sec="chats"]')); }
  window.addEventListener?.('resize', () => { if (csState.open) csPoint(); }); // a turned phone: the tile moved
  phoneBack?.watch?.(() => csState.open, () => { csClose(); return 'chats-switcher'; }, 'chats-switcher');

  /* ---- hold Chats and slide ---- */
  const csItemAt = (x, y) => { const el = document.elementFromPoint(x, y); return el?.closest?.('#chatsSwitch [data-csview]') || null; };
  function csMark(key) { csEl.querySelectorAll('[data-csview]').forEach(b => b.classList.toggle('hot', !!key && b.dataset.csview === key)); }
  var csFinger = null, csQuiet = 0;
  const CS_HOLD_MS = 350;
  // An event's own time (when the finger moved, not when a busy page got to it).
  const csTime = e => Number(e.timeStamp) || (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const csTile = e => e.target.closest?.('.sec-tile[data-sec="chats"]');
  $('#dock').addEventListener('pointerdown', e => {
    if (csState.open && !csTile(e)) csClose(); // a tap on the bar while the sheet is up closes it
    const b = csTile(e); if (!b || !csOn()) return;
    if (e.isPrimary !== false) csDownAt(e); // (the double tap's timing, wizard-ux issue 2373)
    // The Chats tile's own gestures (hold, flip): the bar scrub (app-scrub.js) never starts from it.
    e.stopPropagation(); clearTimeout(csFinger?.t);
    csFinger = { id: e.pointerId, x: e.clientX, y: e.clientY, at: Date.now(), ts: csTime(e), held: false, t: setTimeout(() => { if (!csFinger || csFinger.moved) return; csFinger.held = true; csQuiet = Date.now() + 900; if (!csState.open) csFinger.opened = csOpen('hold'); csState.hold = true; }, CS_HOLD_MS) };
    try { b.setPointerCapture(e.pointerId); } catch (_) {}
  }, true);
  $('#dock').addEventListener('pointermove', e => {
    if (!csFinger || e.pointerId !== csFinger.id) return;
    e.stopPropagation();
    if (!csFinger.held) { if (Math.hypot(e.clientX - csFinger.x, e.clientY - csFinger.y) > 10) { csFinger.moved = true; clearTimeout(csFinger.t); } return; }
    const it = csItemAt(e.clientX, e.clientY), key = it ? it.dataset.csview : '';
    if (key !== csState.hot) { csState.hot = key; csMark(key); if (key) vib(5); }
  }, true);
  const csFingerEnd = e => {
    if (!csFinger || e.pointerId !== csFinger.id) return;
    const f = csFinger; csFinger = null; clearTimeout(f.t); e.stopPropagation();
    const dx = e.clientX - f.x, dy = e.clientY - f.y, flick = e.type === 'pointerup' && Math.abs(dx) >= 20 && Math.abs(dx) > Math.abs(dy);
    // A quick tap whose finger-up came in after the hold timer ran (a phone busy drawing what the last tap opened,
    // wizard-ux issue 2564): by the touch's own times it was a tap, so the hold is undone and its click goes on.
    if (f.held && e.type === 'pointerup' && csTime(e) - f.ts < CS_HOLD_MS && Math.hypot(dx, dy) <= 10) {
      csState.hold = null; csQuiet = 0;
      if (f.opened) { csClose(); csState.closedAt = 0; }
      return;
    }
    if (f.held) {
      csQuiet = Date.now() + 700; csState.hold = null;
      const lit = csState.hot, it = e.type === 'pointerup' ? csItemAt(e.clientX, e.clientY) : null;
      if (it) { csPick(it.dataset.csview); return; }
      // Within thumb reach (wizard-ux issue 2630, switch wizard/hold-cards-thumb): let go on nothing, the card stays,
      // waiting for a tap (a tap outside or on the tile closes it); a flick is still the flip.
      if (!(flick && !lit) && f.opened && window.WizCore.phoneBar?.thumb?.()) { csEl.dataset.how = 'tap'; return; }
      csClose(); // let go on nothing, or back on the tile: no change
      // A quick sideways flick that a busy phone saw as a hold (its moves came in after the hold timer): still the flip.
      if (flick && !lit && Math.abs(dy) < 30 && Date.now() - f.at < 700) csSwipe(dx);
      return;
    }
    if (flick) { csQuiet = Date.now() + 500; csSwipe(dx); }
  };
  // The tile's sideways swipe: with Apps in front, one app through Recent like the rest of the bar (left = older,
  // wizard-ux#1955 "a sideways swipe on any tile"); everywhere else the flip between the last two Chats views.
  function csSwipe(dx) {
    const A = window.WizCore.appsPanel;
    if (P()?.current?.() === 'apps' && A?.stepping?.()) return A.step(dx < 0 ? 1 : -1);
    return csFlip();
  }
  $('#dock').addEventListener('pointerup', csFingerEnd, true); $('#dock').addEventListener('pointercancel', csFingerEnd, true);
  // A tap on Chats while Chats is in front: the sheet (again: it closes). From elsewhere: app-sections.js goes to Chats.
  $('#dock').addEventListener('click', e => {
    const b = csTile(e); if (!b || !csOn()) return;
    if (Date.now() < csQuiet) { e.stopPropagation(); return; }
    if (csDouble()) { e.stopPropagation(); csInbox(); return; } // the second tap of a double tap (wizard-ux issue 2373)
    if (csState.open || Date.now() - csState.closedAt < 400) { e.stopPropagation(); csClose(); return; }
    if (P()?.current?.() === 'chats') { e.stopPropagation(); csOpen('tap'); }
  }, true);

  /* ---- double-tap Chats: back to Inbox (wizard-ux issue 2373; James, 3 Dec 2026: "if I'm on chats and I have
   * selected another filter, can we make it so double tapping the chats button returns to the inbox?") ----
   * A second tap on the tile within CS_DBL_MS of the first: the menu the first tap opened closes and, in the same
   * handler, the list shows Inbox (a search or filter cleared) scrolled to the top; from another section the first tap
   * went to Chats as always and the second lands on Inbox. From an open chat it closes the chat as Back does and shows
   * Inbox (wizard-ux issue 2564: "wherever he is, a double tap on Chats should land on the Inbox list"). Single taps,
   * the hold and the flip are as before.
   * CS_DBL_MS, finger-down to finger-down: Android's double tap allows 300 ms from the first finger-up to the second
   * finger-down, so a relaxed phone double tap is 400-450 ms down to down (350 ms missed them, wizard-ux issue 2564). */
  const CS_DBL_MS = 450;
  // The two taps are timed by their finger-down times (the event's own time stamp), so a phone busy painting the menu
  // the first tap opened still sees a quick second tap as one.
  var csDown = { at: -1e9, gap: 1e9, pair: false };
  function csDownAt(e) {
    const t = csTime(e);
    csDown = csDown.pair ? { at: t, gap: 1e9, pair: false } : { at: t, gap: t - csDown.at, pair: false }; // (a third tap starts a new pair)
  }
  function csDouble() {
    if (csDown.pair || !(csDown.gap >= 0 && csDown.gap < CS_DBL_MS)) return false;
    csDown.pair = true; return true;
  }
  function csInbox() {
    csClose();
    if (P()?.current?.() !== 'chats') P()?.go?.('chats');
    const w = csWin(); if (!w) return false;
    if (w.thread && typeof CHATS.chatsBack === 'function') CHATS.chatsBack(w); // an open chat: closed as Back does
    if (w.thread) return false; // (a chat that can't be left now, e.g. Incognito asking first)
    const c = CHATS.ch?.(w.id), was = S().view(w);
    if (c && (c.q || c.filter || c.tsearch || c.sheet)) { c.tsearch = false; c.sheet = false; CHATS.clearAll?.(w); }
    if (was !== 'inbox') { csNote(was); if (S().go(w, 'inbox')) csNote('inbox'); }
    if (c) { c.listPlace = null; c.listPending = null; }
    const at = `.win[data-win="${String(w.id).replace(/["\\]/g, '\\$&')}"]`;
    const up = () => { const sc = document.querySelector(`${at} .ch-list > .ch-scroll`) || document.querySelector(`${at} .ch-scroll`); if (sc && sc.scrollTop) sc.scrollTop = 0; };
    up(); requestAnimationFrame(up); // (and once more after a repaint that would put the old place back)
    vib(8); return true;
  }

  /* ---- the tile's flip and the bar's steps ---- */
  function csFlip() {
    const now = csNow(), r = csRecent(), to = r[0] && r[0] !== now ? r[0] : r[1];
    if (!to || to === now) { vib(4); return false; } // only one view used so far: nothing to flip to
    return csPick(to);
  }
  function csOrder() { const v = S().views(csWin()); return [...v.base, ...v.grid].map(x => x.key); }
  // step +1: the next view along the sheet (a swipe to the left); -1: the one before. The ends stay.
  function csStep(step) {
    const list = csOrder(), at = list.indexOf(csNow()), to = (at < 0 ? 0 : at) + step;
    if (at >= 0 && (to < 0 || to >= list.length)) { vib(4); return false; }
    vib(8); return csPick(list[Math.max(0, Math.min(list.length - 1, to))]);
  }
  // app-scrub.js: while Chats is in front, the bar's and the orb's sideways swipes step views (null: scrub as before).
  function csStepper() { return csReady && csOn() && !csState.open && !appVars.sheet && P()?.current?.() === 'chats' && csWin() ? csStep : null; }

  /* ---- staying in step ---- */
  addEventListener('wizard:app-counts', () => csPaint());
  addEventListener('wos:prefs', () => csPaint());
  new MutationObserver(() => { if (!csOn()) csClose(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks', 'data-shell'] });
  csReady = true;
  // Chats' title ▾ opens the sheet through this; tests and QA read the rest.
  window.WizCore.chatsSwitcher = Object.freeze({ on: csOn, open: (how, ctx) => csOpen(how, ctx), close: csClose, isOpen: () => csState.open, recent: csRecent, view: csNow, order: csOrder, flip: csFlip, step: csStep, stepper: csStepper, pick: csPick });
  return { chatsStepper: csStepper };
};

/* ---- the desktop (wizard-ux#2097) ---- */
// The same sheet as a popover under the title that was clicked. `open(how, { w, sw, anchor })`: chats-sent.js hands
// over the Chats window, its switcher (views, go) and the title button, so every desktop Chats list (Classic window,
// full window, the AI apps sidebar pane's id::side window) switches itself.
// `on` (optional): when the popover applies; the desktop's by default. Chats on its own phone icon (wizard-os#1103,
// core/single-app-session.js) has no four-section bar, so it uses this popover for its title ▾ too.
window.WizCore.appParts.chatsswitchDesk = function ({ doc = document, win = window, on: isOn = null } = {}) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let pop = null, st = { open: false, w: null, sw: null, anchor: null, closedAt: 0, closedFrom: null };
  const on = typeof isOn === 'function' ? () => !!isOn() : () => doc.documentElement?.dataset?.shell === 'desktop';
  const items = () => pop ? [...pop.querySelectorAll('[data-csview]')] : [];
  function paint() { if (st.open && st.sw) pop.innerHTML = csSheetHtml(st.sw, st.w, esc, win.WizCore.workspaceNav?.label?.('wizard') || '', true); }
  // Under the title, inside the screen; above it when there is no room below.
  function place() {
    const r = st.anchor?.getBoundingClientRect?.(); if (!r) return;
    const vw = doc.documentElement.clientWidth || win.innerWidth, vh = doc.documentElement.clientHeight || win.innerHeight;
    const wd = Math.min(360, vw - 16), h = pop.offsetHeight || 0;
    let top = r.bottom + 4; if (top + h > vh - 8 && r.top - h - 4 >= 8) top = r.top - h - 4;
    pop.style.width = wd + 'px'; pop.style.left = Math.round(Math.max(8, Math.min(r.left, vw - wd - 8))) + 'px'; pop.style.top = Math.round(Math.max(8, top)) + 'px';
  }
  function open(how = 'title', ctx = {}) {
    if (!on() || !ctx.sw || !ctx.w) return false;
    // A click on the title that just closed it (its pointerdown) leaves it closed: the title toggles.
    if (ctx.anchor && ctx.anchor === st.closedFrom && Date.now() - st.closedAt < 500) { st.closedFrom = null; return false; }
    if (st.open) close();
    if (!pop) {
      pop = doc.createElement('section'); pop.className = 'cs-sheet cs-pop'; pop.id = 'chatsSwitch'; pop.hidden = true;
      pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Chats views');
      pop.addEventListener('click', e => { const b = e.target.closest?.('[data-csview]'); if (b) pick(b.dataset.csview); });
      doc.body.append(pop);
    }
    st = { ...st, open: true, w: ctx.w, sw: ctx.sw, anchor: ctx.anchor || null, closedFrom: null };
    paint(); pop.dataset.how = how; pop.hidden = false; place();
    st.anchor?.setAttribute?.('aria-expanded', 'true');
    win.requestAnimationFrame(() => pop?.classList.add('open'));
    (pop.querySelector('[aria-current="true"]') || items()[0])?.focus?.({ preventScroll: true });
    return true;
  }
  function close(refocus = false) {
    if (!st.open) return false;
    st.open = false; st.closedAt = Date.now();
    pop.classList.remove('open'); pop.hidden = true;
    const a = st.anchor; a?.setAttribute?.('aria-expanded', 'false');
    if (refocus && a?.isConnected) a.focus?.({ preventScroll: true });
    return true;
  }
  function pick(key) {
    const { w, sw } = st; close();
    if (!key || !sw || !w) return false;
    if (key === sw.view(w) && !w.thread) return true;
    return !!sw.go(w, key);
  }
  // A press outside closes it (and still does what it does there); on the title it only closes.
  doc.addEventListener('pointerdown', e => {
    if (!st.open || pop.contains(e.target)) return;
    const t = e.target.closest?.('[data-chswitch]'); close(); st.closedFrom = t || null;
  }, true);
  // Esc, the arrows and Enter while it is open, before the desktop's own keys (this file loads before them).
  win.addEventListener('keydown', e => {
    if (!st.open) return;
    const list = items(), at = list.indexOf(doc.activeElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (e.key === 'Escape') close(true);
    else if (step) list[at < 0 ? 0 : (at + step + list.length) % list.length]?.focus?.({ preventScroll: true });
    else if (e.key === 'Home' || e.key === 'End') list[e.key === 'Home' ? 0 : list.length - 1]?.focus?.({ preventScroll: true });
    else if (e.key === 'Enter' || e.key === ' ') { if (at >= 0) pick(list[at].dataset.csview); }
    else if (e.key === 'Tab') { close(); return; }
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  win.addEventListener('resize', () => close());
  addEventListener('wizard:app-counts', () => { if (st.open) { paint(); place(); } });
  // The desktop's phone bar (core/phone-bar.js, wizard-ux issue 2238): the open popover moves over its AI chats tile.
  function anchorTo(el) {
    if (!st.open || !el?.getBoundingClientRect) return false;
    if (st.anchor !== el) st.anchor?.setAttribute?.('aria-expanded', 'false');
    st.anchor = el; place(); el.setAttribute?.('aria-expanded', 'true'); return true;
  }
  return Object.freeze({ on, open, close: () => close(), isOpen: () => st.open, view: () => (st.w && st.sw ? st.sw.view(st.w) : ''), pick, anchorTo });
};
if (document.documentElement?.dataset?.shell === 'desktop' && !document.getElementById?.('dock')) window.WizCore.chatsSwitcher = window.WizCore.appParts.chatsswitchDesk();
