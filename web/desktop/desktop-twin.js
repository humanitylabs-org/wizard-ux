/* Wizard UX desktop shell › the Chats + Messenger view (switch wizard/chats-messenger-view, off by default; wizard-ux
 * issue 2119, Miguel 29 Nov 2026: "revert back AI apps view and desktops exactly how it was and now introduce a third
 * ... Chats and messenger view"). It replaced the floating twin panels of issue 2087 (switch wizard/twin-panels).
 *
 * A third desktop view, picked next to AI apps and Desks (Settings › Shell view; core/experience.js marks it as
 * html[data-desk-view="chats-messenger"]). It is Desks with two columns built into the layout: Chats fixed on the LEFT
 * and the phone's Messenger slot app (the app the owner pinned there, else Messenger, else the first chat app:
 * app-sections.js secSlotId) fixed on the RIGHT, both always open, each at phone width (412 px) to start. Each column is
 * one real window living outside the desks, like the heads-up chat (never tiled, never synced): the Chats window at
 * that width is the narrow Chats (the list, a chat opened in the same column, Back to the list) and the app frame shows
 * the app's own narrow layout. The desk (Home, one app or the desk's tiling) sits in the room between them and is never
 * covered; an app opened from anywhere (a link in a reply included) opens there. Opening a chat (any row, a link, New
 * chat) lands in the left column and opening the slot app in the right one. Each column widens by dragging its inner
 * edge (kept per device); its title bar's ⤢ makes it full width, and ⤢ again or Esc puts it back. No edge tabs, no
 * Hide: there is nothing to find or toggle.
 *
 * Outside that view (AI apps, Desks) or with the switch off: nothing is shown or routed here, and leaving the view
 * closes both windows (drafts kept). desktop.js calls this once with the names it reads; desktop.js declares the
 * late-bound ones further down. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.desktopParts = window.WizCore.desktopParts || {};
window.WizCore.desktopParts.twin = function ({ $$, APP, APPS, appOf, CHATS, desktopVars, esc, ico, mountWin, render, save, stage, toast, twin, twinOn, twinSides, uid, winTitle, keysV2 = () => false }) {
  let focusInside, framePage, openApp, syncChatsPane; // late-bound: desktop.js declares these after the call, see bindLate
  const TWIN_SIDES = ['left', 'right'];
  /* The two dials (wizard-ux issue 2147, switch wizard/desktop-dials; core/experience.js marks html[data-pinned]): the
   * pinned-chats dial pins the left side, the right side or both; a pinned side folds to a thin rail (⌥L / ⌥R, kept),
   * and folds itself while the window is too narrow for it and the centre. Without the dials both sides are pinned and
   * nothing folds, as in the Chats + Messenger view. */
  const dials = () => !!document.documentElement.dataset.pinned;
  const pinnedSide = side => (typeof twinSides === 'function' ? twinSides() : TWIN_SIDES).includes(side);
  /* The right panel's app: the phone's Messenger slot (pinned there, else Messenger, else the first chat app). */
  const TWIN_SLOT_KEY = 'wos.phone.slot.v1', TWIN_CHATTY = /messeng|messag|chat|signal|telegram|whatsapp|imessage|sms/i;
  function twinSlot() {
    let pinned = ''; try { pinned = localStorage.getItem(TWIN_SLOT_KEY) || ''; } catch (_) {}
    if (pinned && APP[pinned]?.url && APP[pinned].kind !== 'chats') return APP[pinned];
    if (APP.messenger?.url) return APP.messenger;
    // The phone bar's own rule (core/phone-bar.js defaultSlot: never an AI connection app, wizard-ux issue 2366).
    const P = window.WizCore?.phoneBar;
    if (P?.defaultSlot) { const id = P.defaultSlot(APP, APPS, APP.wizard?.id || 'wizard'); return id ? APP[id] || null : null; }
    return APPS.find(a => a && a.url && a.kind === 'wizard' && !a.agent && (TWIN_CHATTY.test(a.id) || TWIN_CHATTY.test(a.name || ''))) || null;
  }
  const twinEl = id => id ? stage.querySelector(`.win[data-win="${id}"]`) : null;
  const twinLayerEl = () => document.getElementById('twinLayer') || stage.appendChild(Object.assign(document.createElement('div'), { id: 'twinLayer', className: 'twin-layer' }));
  const twinSideOf = id => TWIN_SIDES.find(s => !!id && twin[s] === id) || '';
  // Take a window out for good (its draft kept, its frame let go), e.g. the slot app changed or the switch went off.
  function twinDrop(side) {
    const id = twin[side]; twin[side] = null; if (!id) return;
    const w = desktopVars.W[id];
    if (w?.app === 'chats') { CHATS.saveDraft(id); CHATS.forget(id); }
    delete desktopVars.W[id];
    const el = twinEl(id); if (el) { el.querySelector('iframe')?._appDetach?.(); el.remove(); }
  }
  // The panel's window, made when there is none (left: a Chats window; right: the slot app's frame).
  function twinWinFor(side, path = '') {
    if (side === 'left') {
      if (desktopVars.W[twin.left]?.app !== 'chats') { const id = uid(); desktopVars.W[id] = { id, app: 'chats', thread: null }; twin.left = id; }
      return desktopVars.W[twin.left];
    }
    const a = twinSlot(); if (!a) return null;
    if (desktopVars.W[twin.right]?.appId !== a.id) { twinDrop('right'); const id = uid(); desktopVars.W[id] = { id, app: 'frame', appId: a.id, ...(path ? { url: path } : {}) }; twin.right = id; }
    else if (path) framePage(desktopVars.W[twin.right], path);   // already open: to that page, as a desk window would
    return desktopVars.W[twin.right];
  }
  function twinOpen(side, { focus = true, path = '' } = {}) {
    if (!twinOn() || !TWIN_SIDES.includes(side) || !pinnedSide(side)) return null;
    if (dials() && twin.fold?.[side]) twin.fold[side] = false;   // opening something on a folded side unfolds it
    const w = twinWinFor(side, path);
    if (!w) { toast('💬', 'Install Messenger to dock it here', 2200); return null; }
    twin.open[side] = true; save(); render();
    if (w.app === 'chats') CHATS.markVisibleThreadsSeen();
    if (focus) setTimeout(() => focusInside(w.id), 30);
    return w;
  }
  // A docked column is part of the layout: it is never hidden (⌘W / close on it only ends its full width).
  function twinHide(which) {
    const side = TWIN_SIDES.includes(which) ? which : twinSideOf(which);
    if (!TWIN_SIDES.includes(side) || twin.full !== side) return false;
    twinFull(side); return true;
  }
  function twinFull(side) {
    if (!twinOn() || !TWIN_SIDES.includes(side) || !desktopVars.W[twin[side]]) return false;
    twin.full = twin.full === side ? '' : side; twin.open[side] = true;
    save(); render(); setTimeout(() => focusInside(twin[side]), 30); return true;
  }
  // ⌥L / ⌥R (⌥⇧I / ⌥⇧M with wizard/desktop-keys-refresh) and the rail's button: fold a pinned side to its rail, or open it again at its kept width (true when it did).
  function twinFold(side) {
    if (!twinOn() || !dials() || !TWIN_SIDES.includes(side) || !pinnedSide(side) || !desktopVars.W[twin[side]]) return false;
    twin.fold = twin.fold || { left: false, right: false };
    const folded = twinFolds()[side];
    if (folded && !twin.fold[side]) return twinFull(side);   // folded only for a narrow window: over the centre, Esc folds it back
    twin.fold[side] = !folded;
    if (!folded && twin.full === side) twin.full = '';
    save(); render();
    if (folded) setTimeout(() => focusInside(twin[side]), 30);
    else if (twinEl(twin[side])?.contains(document.activeElement)) document.activeElement.blur?.();
    return true;
  }
  // A chat opened anywhere (a row, a link, a notification) opens in the left panel, in its own narrow Chats.
  function twinThread(sid) {
    const w = twinOpen('left', { focus: false }); if (!w) return null;
    CHATS.openChat(w.id, sid); syncChatsPane(w.id); setTimeout(() => focusInside(w.id), 30);
    return w;
  }
  function twinNew() {
    const w = twinOpen('left', { focus: false }); if (!w) return null;
    CHATS.openNewDraft(w.id, ''); syncChatsPane(w.id); setTimeout(() => focusInside(w.id), 30);
    return w;
  }
  // openApp: the main Chats goes left, the slot app goes right (through the app's setup sheet first, like any open:
  // `again` is openApp itself, called back once admitted); anything else is not ours (false).
  function twinOpenApp(a, opts = {}, again = null) {
    if (!twinOn() || !a || opts.fresh || opts.ws != null) return false;
    if (a.kind === 'chats' && !a.agent && !a.chatsProvider) return pinnedSide('left') && !!twinOpen('left');
    const slot = pinnedSide('right') && twinSlot();
    if (!slot || a.id !== slot.id) return false;
    if (!opts.setupChecked && again && window.WosAppSetup) { window.WosAppSetup.gate(a, () => again({ ...opts, setupChecked: true })); return true; }
    twinOpen('right', { path: opts.path || '' }); return true;
  }
  // { frame: true }: a press inside the column's own app frame (desktop-frames.js, desktop-boundarykeys.js) marks it
  // focused without taking the keyboard out of the frame; moving it blurred the frame and closed the app's open menu
  // (wizard-messenger issue 645). Every other press still moves the keyboard into the column.
  function twinFocus(id, { frame = false } = {}) {
    const side = twinSideOf(id); if (!side) return false;
    if (!twin.open[side] || (dials() && twin.fold?.[side])) { twin.open[side] = true; if (twin.fold) twin.fold[side] = false; save(); render(); }
    if (!frame) focusInside(id); return true;
  }
  // Esc / Back with the keyboard in a column: full width ends first (back to the columns, the chat still open), then
  // the open chat goes back to its list.
  function twinBack() {
    if (!twinOn()) return '';
    const el = document.activeElement?.closest?.('#twinLayer > .win'), side = el ? twinSideOf(el.dataset.win) : '';
    if (!side) return '';
    if (twin.full === side) { twinFull(side); return 'twin-full'; }
    const w = desktopVars.W[twin[side]];
    if (w?.app === 'chats' && w.thread) { const r = CHATS.threadBack(w); syncChatsPane(w.id); focusInside(w.id); return r || 'twin'; }
    return '';
  }
  // The column's title bar: its name and Full width (no ✕: the column is part of the view).
  const TWIN_FULL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const TWIN_SHRINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  const TWIN_FOLD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16M20 4v16M9 12h6"/></svg>';
  function twinBar(w, a) {
    // Keys refresh (wizard-ux issue 2227, switch wizard/desktop-keys-refresh): fold is ⌥⇧I / ⌥⇧M, full width ⌥F.
    const v2 = (typeof keysV2 === 'function' && !!keysV2()), side = twinSideOf(w.id), full = twin.full === side, key = v2 ? (side === 'left' ? '⇧I' : '⇧M') : side === 'left' ? 'L' : 'R';
    const fold = dials() ? `<button data-wact="twin-fold" title="${twinFolds()[side] ? 'Open' : 'Fold'} (⌥${key})" aria-label="${twinFolds()[side] ? 'Open the column' : 'Fold to a rail'}" aria-keyshortcuts="Alt+${key.replace('⇧', 'Shift+')}" aria-pressed="${!!twinFolds()[side]}">${TWIN_FOLD_ICON}</button>` : '';
    const fk = v2 ? ' (⌥F)' : '', fka = v2 ? ' aria-keyshortcuts="Alt+F"' : '';
    return `<div class="wbar twin-bar"${v2 ? ` title="${side === 'left' ? 'AI chats (⌥I)' : 'Human chats (⌥M)'}"` : ''}>${w.app === 'chats' ? window.WosAgents.titlebar(w.agent || '', 'ic', 't') : `${ico('span', 'ic', a)}<span class="t">${esc(winTitle(w))}</span>`}${fold}
      <button data-wact="twin-full" title="${full ? 'Back to the column (Esc)' : 'Full width'}${fk}" aria-label="${full ? 'Back to the column' : 'Full width'}"${fka} aria-pressed="${full}">${full ? TWIN_SHRINK_ICON : TWIN_FULL_ICON}</button></div>`;
  }
  /* Column widths: phone width to start, each widened by dragging its inner edge, kept on this device. The desk between
   * keeps at least TWIN_MID px; on a narrower desktop (a split screen, a small window) both columns shrink together, to
   * no less than TWIN_FLOOR px each, before the desk gives up its room. */
  const TWIN_W_KEY = 'wos.desktop.cm-widths.v1', TWIN_DEF = 412, TWIN_MIN = 320, TWIN_FLOOR = 240, TWIN_MID = 360, TWIN_GAP = 8;
  // Dials: a folded side is a rail; AI chats pinned alone starts wide enough for its list beside the open chat.
  const TWIN_RAIL = 48, TWIN_WIDE = 760;
  const twinKept = (() => { try { const v = JSON.parse(localStorage.getItem(TWIN_W_KEY)) || {}; return Object.fromEntries(TWIN_SIDES.filter(s => Number.isFinite(v[s])).map(s => [s, v[s]])); } catch (_) { return {}; } })();
  const twinW = side => Number.isFinite(twinKept[side]) ? twinKept[side] : dials() && side === 'left' && !pinnedSide('right') ? TWIN_WIDE : TWIN_DEF;
  const twinSaveW = () => { try { localStorage.setItem(TWIN_W_KEY, JSON.stringify(twinKept)); } catch (_) {} };
  const twinShownNow = () => ({ left: !!desktopVars.W[twin.left] && !!twin.open.left, right: !!desktopVars.W[twin.right] && !!twin.open.right });
  // Folded sides: folded by the owner (kept), or by the shell while the window is too narrow (twinAuto, not kept).
  const twinAuto = { left: false, right: false };
  const twinFolds = () => Object.fromEntries(TWIN_SIDES.map(s => [s, dials() && (!!twin.fold?.[s] || twinAuto[s])]));
  const twinCols = (shown = twinShownNow()) => { const f = twinFolds(); return { left: shown.left && !f.left, right: shown.right && !f.right }; };
  const twinRails = () => { const shown = twinShownNow(), f = twinFolds(); return TWIN_SIDES.filter(s => shown[s] && f[s]).length; };
  // Narrow window: fold the right side, then the left, until the open columns and the centre fit.
  function twinAutoFold() {
    twinAuto.left = twinAuto.right = false;
    const room = stage.clientWidth || 0; if (!dials() || !room) return;
    const shown = twinShownNow();
    const need = () => { const f = twinFolds(); return TWIN_SIDES.reduce((n, s) => n + (!shown[s] ? 0 : f[s] ? TWIN_RAIL + 2 * TWIN_GAP : TWIN_MIN + 2 * TWIN_GAP), TWIN_MID); };
    for (const s of ['right', 'left']) if (shown[s] && !twinFolds()[s] && room < need() && twin.full !== s) twinAuto[s] = true;
  }
  // The room both columns may share on this desktop, and the least one column gets (shown = the open, unfolded ones).
  function twinRoom(shown) {
    const both = TWIN_SIDES.every(s => shown[s]), avail = Math.max(0, (stage.clientWidth || 0) - TWIN_MID - (both ? 4 : 2) * TWIN_GAP - twinRails() * (TWIN_RAIL + 2 * TWIN_GAP));
    return { both, avail, lower: Math.max(TWIN_FLOOR, Math.min(TWIN_MIN, both ? avail / 2 : avail)) };
  }
  // The width a column gets now: its kept width; when the two kept widths do not fit, both shrink in proportion.
  function twinWidth(side, shown) {
    const { both, avail, lower } = twinRoom(shown), other = TWIN_SIDES.find(s => s !== side);
    const a = Math.max(lower, twinW(side)), b = both ? Math.max(lower, twinW(other)) : 0;
    return Math.round(a + b <= avail ? a : Math.max(lower, a * avail / (a + b)));
  }
  let twinAsked = '';   // the slot app the right column has already asked to open (its setup sheet once, not each paint)
  // Called by render(): the layer, its two columns and their edges, and the room the desk leaves for them.
  function twinMount() {
    const on = twinOn(), layer = document.getElementById('twinLayer') || (on ? twinLayerEl() : null);
    document.documentElement.toggleAttribute('data-twin-panels', on);
    if (!on) {
      if (layer) layer.hidden = true;
      for (const v of ['--twin-l', '--twin-r', '--twin-wl', '--twin-wr']) stage.style.removeProperty(v);
      return;
    }
    // Both columns are always there: Chats on the left, the slot app on the right (through the app's setup sheet once,
    // like any open; with no chat app installed the desk takes that room). With the dials, only the pinned sides.
    for (const side of TWIN_SIDES) if (!pinnedSide(side) && twin[side]) { twinDrop(side); if (twin.full === side) twin.full = ''; }
    if (pinnedSide('left') && desktopVars.W[twin.left]?.app !== 'chats') twinWinFor('left');
    const slot = pinnedSide('right') && twinSlot();
    if (slot && desktopVars.W[twin.right]?.appId !== slot.id && twinAsked !== slot.id && openApp) { twinAsked = slot.id; setTimeout(() => openApp(slot), 0); }
    twin.open = { left: !!desktopVars.W[twin.left], right: !!desktopVars.W[twin.right] };
    twinAutoFold();
    const folds = twinFolds();
    layer.toggleAttribute('data-twin-dials', dials());
    // Above every desk, Home and the HUD by its z-index, never by moving it: moving the layer reloads the Messenger
    // frame inside it, and the HUD layer moves itself last on each render, so the two used to swap every frame (wizard-ux issue 2148).
    if (layer.parentNode !== stage) stage.appendChild(layer);
    layer.hidden = false; layer.dataset.full = twin.full;
    const shown = {};
    for (const side of TWIN_SIDES) {
      const w = desktopVars.W[twin[side]];
      if (!w) { twin[side] = null; twin.open[side] = false; if (twin.full === side) twin.full = ''; }
      shown[side] = !!w && twin.open[side];
      if (!w) continue;
      let el = twinEl(w.id);
      if (!el) el = mountWin(w, layer); else if (el.parentNode !== layer) layer.appendChild(el);
      el.classList.add('twin'); el.classList.remove('gone', 'full', 'hud', 'drag'); el.dataset.twin = side;
      el.classList.toggle('twin-full', twin.full === side);
      el.classList.toggle('twin-fold', !!folds[side] && twin.full !== side);
      el.hidden = !shown[side]; el.inert = !shown[side];
      const bar = el.querySelector(':scope > .wbar'), html = twinBar(w, appOf(w));
      if (bar?.dataset.twinKey !== html) { bar?.remove(); el.insertAdjacentHTML('afterbegin', html); el.querySelector(':scope > .wbar').dataset.twinKey = html; }
    }
    // The inner edge of each shown column: drag it (or ← → with it focused) to widen; a double click goes back to 412.
    for (const side of TWIN_SIDES) {
      let grip = layer.querySelector(`:scope > .twin-grip[data-twingrip="${side}"]`);
      if (!grip) { grip = Object.assign(document.createElement('div'), { className: 'twin-grip', tabIndex: 0, title: 'Drag to resize' }); grip.dataset.twingrip = side; grip.setAttribute('role', 'separator'); grip.setAttribute('aria-orientation', 'vertical'); grip.setAttribute('aria-label', side === 'left' ? 'Resize Chats' : 'Resize Messenger'); layer.appendChild(grip); }
      grip.hidden = !shown[side] || !!twin.full || !!folds[side];
    }
    twinPlace(shown);
  }
  // Widths and the desk's room, from the kept widths (the drag calls this each frame, render() once at the end).
  function twinPlace(shown = twinShownNow()) {
    const folds = twinFolds(), cols = twinCols(shown);
    for (const side of TWIN_SIDES) {
      const w = shown[side] && folds[side] ? TWIN_RAIL : twinWidth(side, cols), key = side === 'left' ? 'l' : 'r';
      // Dials: AI chats wide enough shows its list beside the open chat (the AI apps shape).
      const el = twinEl(twin[side]); if (el) el.classList.toggle('twin-wide', dials() && !folds[side] && w >= 640);
      stage.style.setProperty(`--twin-w${key}`, w + 'px');
      // Desks: the desk tiles between the columns (a full-width column covers it all anyway).
      stage.style.setProperty(`--twin-${key}`, shown[side] && !twin.full ? `${w + 2 * TWIN_GAP}px` : '0px');
      const grip = document.querySelector(`#twinLayer > .twin-grip[data-twingrip="${side}"]`);
      if (grip) { grip.setAttribute('aria-valuenow', String(w)); grip.setAttribute('aria-valuemin', String(TWIN_MIN)); }
    }
  }
  let twinDrag = null, twinFrame = 0;
  const twinRelayout = () => { if (twinFrame) return; twinFrame = requestAnimationFrame(() => { twinFrame = 0; twinPlace(); render(); }); };
  // A drag widens one column up to what leaves the desk its room beside the other column as it is now.
  function twinResize(side, width) {
    const shown = twinCols(), { both, avail, lower } = twinRoom(shown), other = TWIN_SIDES.find(s => s !== side);
    const most = Math.max(lower, avail - (both ? twinWidth(other, shown) : 0));
    twinKept[side] = Math.round(Math.max(lower, Math.min(width, most))); twinRelayout();
  }
  globalThis.addEventListener?.('resize', () => { if (twinOn()) twinRelayout(); });   // a narrower window shrinks both columns
  stage.addEventListener('pointerdown', e => {
    const grip = twinOn() && e.button === 0 && e.target.closest?.('#twinLayer > .twin-grip'); if (!grip) return;
    e.preventDefault(); grip.setPointerCapture?.(e.pointerId);
    twinDrag = { side: grip.dataset.twingrip, id: e.pointerId }; document.documentElement.toggleAttribute('data-twin-dragging', true);
  });
  stage.addEventListener('pointermove', e => {
    if (!twinDrag || e.pointerId !== twinDrag.id) return;
    const r = stage.getBoundingClientRect();
    twinResize(twinDrag.side, twinDrag.side === 'left' ? e.clientX - r.left - TWIN_GAP : r.right - e.clientX - TWIN_GAP);
  });
  const twinDragEnd = e => { if (!twinDrag || e.pointerId !== twinDrag.id) return; twinDrag = null; document.documentElement.removeAttribute('data-twin-dragging'); twinSaveW(); twinRelayout(); };
  stage.addEventListener('pointerup', twinDragEnd); stage.addEventListener('pointercancel', twinDragEnd);
  stage.addEventListener('keydown', e => {
    const grip = twinOn() && e.target.closest?.('#twinLayer > .twin-grip'); if (!grip || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const side = grip.dataset.twingrip, wider = (e.key === 'ArrowRight') === (side === 'left');
    twinResize(side, twinWidth(side, twinCols()) + (wider ? 24 : -24)); twinSaveW();
  });
  // The view was picked or left, or the switch went on or off (Settings, Try new features, another device): leaving
  // closes both windows (drafts kept); coming in opens both.
  let twinWas = twinOn();
  new MutationObserver(() => {
    const on = twinOn(); if (on === twinWas) return; twinWas = on;
    if (!on) { twinDrop('left'); twinDrop('right'); twin.open = { left: false, right: false }; twin.full = ''; twinAsked = ''; document.getElementById('twinLayer')?.replaceChildren(); }
    save(); render();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks', 'data-desk-view'] });
  // The keys switch (wizard/desktop-keys-refresh) went on or off: the title bars show the keys that now apply.
  let twinKeys = (typeof keysV2 === 'function' && !!keysV2());
  new MutationObserver(() => { const k = (typeof keysV2 === 'function' && !!keysV2()); if (k === twinKeys) return; twinKeys = k; if (twinOn()) render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
  // The pinned-chats dial moved while columns stay on (AI chats ⇄ Messenger ⇄ both): the layout follows at once.
  let twinPins = document.documentElement.dataset.pinned || '';
  new MutationObserver(() => {
    const p = document.documentElement.dataset.pinned || ''; if (p === twinPins) return; twinPins = p;
    if (twinOn()) { save(); render(); }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-pinned'] });
  stage.addEventListener('dblclick', e => {
    const grip = twinOn() && e.target.closest?.('#twinLayer > .twin-grip'); if (!grip) return;
    delete twinKept[grip.dataset.twingrip]; twinSaveW(); twinRelayout();
  });
  stage.addEventListener('click', e => {
    if (!twinOn()) return;
    const act = e.target.closest?.('#twinLayer > .win > .wbar [data-wact="twin-full"]');
    if (act) return twinFull(twinSideOf(act.closest('.win').dataset.win));
    // A folded side's rail: its button, or anywhere on the rail, opens it again.
    const fold = e.target.closest?.('#twinLayer > .win > .wbar [data-wact="twin-fold"]') || e.target.closest?.('#twinLayer > .win.twin-fold');
    if (fold) twinFold(twinSideOf(fold.closest('.win').dataset.win));
  });
  stage.addEventListener('dblclick', e => {
    const bar = twinOn() && !e.target.closest?.('[data-wact]') && e.target.closest?.('#twinLayer > .win > .wbar');
    if (bar) twinFull(twinSideOf(bar.closest('.win').dataset.win));
  });
  return { twinBack, twinBar, twinFocus, twinFold, twinFull, twinHide, twinMount, twinNew, twinOpen, twinOpenApp, twinSlot, twinThread, bindLate: v => { if ('focusInside' in v) focusInside = v.focusInside; if ('framePage' in v) framePage = v.framePage; if ('openApp' in v) openApp = v.openApp; if ('syncChatsPane' in v) syncChatsPane = v.syncChatsPane; } };
};
