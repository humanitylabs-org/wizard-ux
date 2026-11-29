/* Wizard UX desktop shell › twin panels (switch wizard/twin-panels, off by default; wizard-ux issue 2087, Miguel 29 Nov
 * 2026: "on phone the two main buttons are AI chats and human chats. On desktop those two should get the same equal
 * treatment").
 *
 * With the switch on, Chats slides out as a panel on the LEFT and the phone's Messenger slot app (the app the owner
 * pinned there, else Messenger, else the first chat app: app-sections.js secSlotId) as a panel on the RIGHT, each at
 * phone width (412 px), both at once, over whichever desk, Home or layout (Desks, AI apps) is in front, the desktop
 * showing between them. Each panel is one real window living outside the desks, like the heads-up chat (never tiled,
 * never synced): the Chats window at that width is the narrow Chats (the list, a chat opened in the same panel, Back
 * to the list) and the app frame shows the app's own narrow layout. Opening a chat (any row, a link, New chat) lands in
 * the left panel and opening the slot app in the right one. A tab on each edge slides a hidden panel out; each panel's
 * title bar has Full screen (it fills the desktop; again, or Esc, puts it back) and Hide (the window stays alive, so a
 * draft or a playing app keeps going). In Desks the desk's windows tile in the space between the open panels.
 *
 * Switch off: the layer is never shown, nothing is routed here, and turning it off closes both windows.
 * desktop.js calls this once with the names it reads; desktop.js declares the late-bound ones further down. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.desktopParts = window.WizCore.desktopParts || {};
window.WizCore.desktopParts.twin = function ({ $$, APP, APPS, appOf, CHATS, desktopVars, esc, ico, mountWin, render, save, stage, toast, twin, twinOn, uid, winTitle }) {
  let focusInside, framePage, openApp, syncChatsPane; // late-bound: desktop.js declares these after the call, see bindLate
  const TWIN_SIDES = ['left', 'right'];
  /* The right panel's app: the phone's Messenger slot (pinned there, else Messenger, else the first chat app). */
  const TWIN_SLOT_KEY = 'wos.phone.slot.v1', TWIN_CHATTY = /messeng|messag|chat|signal|telegram|whatsapp|imessage|sms/i;
  function twinSlot() {
    let pinned = ''; try { pinned = localStorage.getItem(TWIN_SLOT_KEY) || ''; } catch (_) {}
    if (pinned && APP[pinned]?.url && APP[pinned].kind !== 'chats') return APP[pinned];
    if (APP.messenger?.url) return APP.messenger;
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
    if (!twinOn() || !TWIN_SIDES.includes(side)) return null;
    const w = twinWinFor(side, path);
    if (!w) { toast('💬', 'Install Messenger to dock it here', 2200); return null; }
    twin.open[side] = true; save(); render();
    if (w.app === 'chats') CHATS.markVisibleThreadsSeen();
    if (focus) setTimeout(() => focusInside(w.id), 30);
    return w;
  }
  function twinHide(which) {
    const side = TWIN_SIDES.includes(which) ? which : twinSideOf(which);
    if (!TWIN_SIDES.includes(side) || !twin.open[side]) return false;
    twin.open[side] = false; if (twin.full === side) twin.full = '';
    if (document.getElementById('twinLayer')?.contains(document.activeElement)) document.activeElement.blur?.();
    save(); render(); return true;
  }
  function twinFull(side) {
    if (!twinOn() || !TWIN_SIDES.includes(side) || !desktopVars.W[twin[side]]) return false;
    twin.full = twin.full === side ? '' : side; twin.open[side] = true;
    save(); render(); setTimeout(() => focusInside(twin[side]), 30); return true;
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
    if (a.kind === 'chats' && !a.agent && !a.chatsProvider) return !!twinOpen('left');
    const slot = twinSlot();
    if (!slot || a.id !== slot.id) return false;
    if (!opts.setupChecked && again && window.WosAppSetup) { window.WosAppSetup.gate(a, () => again({ ...opts, setupChecked: true })); return true; }
    twinOpen('right', { path: opts.path || '' }); return true;
  }
  function twinFocus(id) {
    const side = twinSideOf(id); if (!side) return false;
    if (!twin.open[side]) { twin.open[side] = true; save(); render(); }
    focusInside(id); return true;
  }
  // Esc / Back with the keyboard in a panel: the open chat goes back to its list, then full screen ends.
  function twinBack() {
    if (!twinOn()) return '';
    const el = document.activeElement?.closest?.('#twinLayer > .win'), side = el ? twinSideOf(el.dataset.win) : '';
    if (!side) return '';
    const w = desktopVars.W[twin[side]];
    if (w?.app === 'chats' && w.thread) { const r = CHATS.threadBack(w); syncChatsPane(w.id); focusInside(w.id); return r || 'twin'; }
    if (twin.full === side) { twinFull(side); return 'twin-full'; }
    return '';
  }
  // The panel's title bar: its name, Full screen and Hide.
  const TWIN_FULL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const TWIN_SHRINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function twinBar(w, a) {
    const side = twinSideOf(w.id), full = twin.full === side;
    return `<div class="wbar twin-bar">${w.app === 'chats' ? window.WosAgents.titlebar(w.agent || '', 'ic', 't') : `${ico('span', 'ic', a)}<span class="t">${esc(winTitle(w))}</span>`}
      <button data-wact="twin-full" title="${full ? 'Exit full screen' : 'Full screen'}" aria-label="${full ? 'Exit full screen' : 'Full screen'}" aria-pressed="${full}">${full ? TWIN_SHRINK_ICON : TWIN_FULL_ICON}</button>
      <button data-wact="close" title="Hide (${side === 'left' ? 'Chats' : esc(a?.name || 'app')} stays open)" aria-label="Hide panel">✕</button></div>`;
  }
  function twinTabHtml(side) {
    const a = side === 'left' ? APP.wizard : twinSlot(); if (!a) return '';
    const name = side === 'left' ? 'Chats' : a.name;
    return `<button type="button" class="twin-tab" data-twintab="${side}" title="${esc(name)}" aria-label="Show ${esc(name)}">${ico('span', 'ic', a)}<span class="twin-tab-t">${esc(name)}</span></button>`;
  }
  let twinPainted = '';
  // Called by render(): the layer, its two windows and the edge tabs, and the room the desks leave for them.
  function twinMount() {
    const on = twinOn(), layer = document.getElementById('twinLayer') || (on ? twinLayerEl() : null);
    document.documentElement.toggleAttribute('data-twin-panels', on);
    if (!on) {
      if (layer) layer.hidden = true;
      stage.style.removeProperty('--twin-l'); stage.style.removeProperty('--twin-r');
      return;
    }
    if (layer.nextSibling) stage.appendChild(layer);   // above every desk, Home, the HUD and a layout's own chrome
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
      el.hidden = !shown[side]; el.inert = !shown[side];
      const bar = el.querySelector(':scope > .wbar'), html = twinBar(w, appOf(w));
      if (bar?.dataset.twinKey !== html) { bar?.remove(); el.insertAdjacentHTML('afterbegin', html); el.querySelector(':scope > .wbar').dataset.twinKey = html; }
    }
    const tabs = TWIN_SIDES.map(s => shown[s] ? '' : twinTabHtml(s)).join('');
    if (tabs !== twinPainted) { for (const t of $$(':scope > .twin-tab', layer)) t.remove(); layer.insertAdjacentHTML('beforeend', tabs); twinPainted = tabs; }
    // Desks: the desk tiles between the panels (a full-screen panel covers it all anyway).
    const room = s => shown[s] && !twin.full ? `calc(var(--twin-w) + ${2 * 8}px)` : '0px';
    stage.style.setProperty('--twin-l', room('left')); stage.style.setProperty('--twin-r', room('right'));
  }
  // The switch went on or off (Settings, Try new features, another device): off closes both windows.
  let twinWas = twinOn();
  new MutationObserver(() => {
    const on = twinOn(); if (on === twinWas) return; twinWas = on;
    if (!on) { twinDrop('left'); twinDrop('right'); twin.open = { left: false, right: false }; twin.full = ''; twinPainted = ''; document.getElementById('twinLayer')?.replaceChildren(); }
    save(); render();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] });
  stage.addEventListener('click', e => {
    if (!twinOn()) return;
    // the right tab opens the app the way every open does (its setup sheet first) until its window exists
    const tab = e.target.closest?.('#twinLayer > [data-twintab]'); if (tab) { const s = tab.dataset.twintab, a = s === 'right' && !desktopVars.W[twin.right] && twinSlot(); if (a) openApp(a); else twinOpen(s); return; }
    const act = e.target.closest?.('#twinLayer > .win > .wbar [data-wact="twin-full"]');
    if (act) twinFull(twinSideOf(act.closest('.win').dataset.win));
  });
  stage.addEventListener('dblclick', e => {
    const bar = twinOn() && !e.target.closest?.('[data-wact]') && e.target.closest?.('#twinLayer > .win > .wbar');
    if (bar) twinFull(twinSideOf(bar.closest('.win').dataset.win));
  });
  return { twinBack, twinBar, twinFocus, twinFull, twinHide, twinMount, twinNew, twinOpen, twinOpenApp, twinSlot, twinThread, bindLate: v => { if ('focusInside' in v) focusInside = v.focusInside; if ('framePage' in v) framePage = v.framePage; if ('openApp' in v) openApp = v.openApp; if ('syncChatsPane' in v) syncChatsPane = v.syncChatsPane; } };
};
