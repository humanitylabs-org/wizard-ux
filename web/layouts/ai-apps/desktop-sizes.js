/* Wizard UX AI apps view (desktop) › each panel's width, dragging a grip and re-tiling. Moved verbatim out of layouts/ai-apps/desktop.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). desktop(api) (layouts/ai-apps/desktop.js)
 * calls this once, where the code used to be, with the names it reads, and keeps the names it returns under their old
 * names. Names desktop.js declares only further down are late-bound: it hands them over through bindLate right after it
 * declares them, before anything here can run. Values desktop.js changes over time (its reassigned lets, like the pane
 * in front and the pins) stay in desktop.js; this code reads and writes them as aadVars.<name>, its get/set accessors
 * on the same variables, so every read and write is live. desktop.js's own imports are imported here again from the
 * same modules. The body below keeps desktop.js's indentation so `git log -L` and patches port over. */
import { appsStrip } from './desktop-panes.js';
export function sizesPart({ aadVars, api, appWidth = () => null, COLS, el, FLIP_MS, host, paneWins, placePanes, RAIL, root, scene, SIDE, setAppWidth = () => {}, sideDefault, sideMin, SIZE_LIMITS }) {
  let syncOrb; // late-bound: desktop.js declares these after the call, see bindLate
  const GRIP_NAMES = { side: 'Resize the chats sidebar', tabs: 'Resize the open apps', app: 'Resize the app panel' };
  const SIZE_VARS = { side: '--aad-side-w', tabs: '--aad-tabs-px', app: '--aad-app-px' };
  const vw = () => globalThis.innerWidth || 1440;
  const SIDE_ROOM = 320; // the chat beside the sidebar never narrower than this (the composer and the orb)
  const clampTo = (v, lo, hi) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)));
  const CHAT_BESIDE = 360; // a chat beside an app never narrower than this (core/pane-layout.js chatMin's floor)
  /** what the chats list can be beside its chat after Swap sides (wizard-ux issue 3245): 'open', or its 'rail'
   * when the window has no room for the list, its chat and the app at its narrowest (wizard-ux issue 3306: a wide
   * window always has it); '' when the sides aren't swapped (the sidebar's own rules) */
  function fitSide() {
    if (appWidth() == null) return '';
    const lo = Math.max(SIZE_LIMITS.side[0], typeof sideMin === 'function' ? sideMin() || 0 : 0), room = vw() - COLS.tabsStrip;
    return room - SIZE_LIMITS.app[0] >= lo + CHAT_BESIDE ? 'open' : 'rail';
  }
  /** each panel's width now (the owner's, else the default) within its limits: [now, lo, hi]; the app panel always
   * leaves the middle 320 px (the composer and the orb) */
  function sizes() {
    const W = vw();
    // (the sidebar's default and narrowest can depend on a switch: the AI chats pill bar wants a phone's width and room
    // for its three words, wizard-ux issue 2235)
    const sideLo = Math.max(SIZE_LIMITS.side[0], typeof sideMin === 'function' ? sideMin() || 0 : 0);
    const tabs = clampTo(aadVars.sized.tabs ?? COLS.tabs, SIZE_LIMITS.tabs[0], Math.min(SIZE_LIMITS.tabs[1], W * .25));
    /* The owner's sidebar width wins at every window width (wizard-ux issue 2243, James: "don't force the user to use
     * your default if they can't read their chat list at that width"): no fraction-of-window cap, only a floor for what
     * sits beside it: the main area keeps SIDE_ROOM px, plus the open-apps column (none when it is the bottom app bar);
     * while the app panel shows, its own minimum and the chat's minimum beside it (core/pane-layout.js chatMin). */
    const dockBeside = root.dataset.aadTabs === 'bar' ? 0 : (appsStrip(root) ? COLS.tabsStrip : tabs);
    const beside = root.dataset.aadSplit ? SIZE_LIMITS.app[0] + (root.dataset.aadChat ? Math.min(Math.max(W * .30, 360), 480) : 0) : 0;
    const hi = Math.round(Math.max(sideLo, W - dockBeside - Math.max(SIDE_ROOM, beside)));
    // (only the default still shrinks with a narrow window, a third of it at most; a width the owner dragged is his)
    const fallback = clampTo(typeof sideDefault === 'function' ? sideDefault() : SIDE, sideLo, Math.min(SIZE_LIMITS.side[1], W * .32));
    /* Sides swapped with AI chats as one of them (Swap sides, wizard-ux issue 3245): the app's width is what holds the
     * divider in place. While the chats list is open it stays docked beside its chat (wizard-ux issue 3306): the app
     * gives up just the room the two need, and has it back once the list is folded. */
    const held = appWidth(), room = W - dockBeside;
    if (held != null) {
      const open = root.dataset.aadSide === 'open';
      const top = Math.max(SIZE_LIMITS.app[0], room - (open && fitSide() === 'open' ? sideLo + CHAT_BESIDE : CHAT_BESIDE)), now = clampTo(held, SIZE_LIMITS.app[0], top);
      const listHi = Math.max(sideLo, room - now - CHAT_BESIDE);
      return { side: [clampTo(aadVars.sized.side ?? fallback, sideLo, listHi), sideLo, listHi], tabs: [tabs, SIZE_LIMITS.tabs[0], Math.min(SIZE_LIMITS.tabs[1], W * .25)], app: [now, SIZE_LIMITS.app[0], top] };
    }
    const side = clampTo(aadVars.sized.side ?? fallback, sideLo, hi);
    const sideNow = root.dataset.aadSide === 'open' ? side : RAIL, tabsNow = (appsStrip(root) ? COLS.tabsStrip : tabs);
    const appHi = Math.min(SIZE_LIMITS.app[1], W - sideNow - tabsNow - 320);
    // an app shown with its companion pane (Video Editor's video + Feedback) needs room for both columns: wider by
    // default until the owner sizes the panel himself (James, 6 Nov 2026)
    // An app with its companion (Video Editor + Feedback) needs room for two columns: the panel opens at least
    // 900px / 62% wide while the companion shows, even over a narrower width the owner chose for single apps,
    // and returns to that chosen width when the companion closes (James, 6 Nov 2026).
    const app = clampTo(Math.round(paneWins() > 1 ? Math.max(aadVars.sized.app ?? 0, 900, W * .62) : aadVars.sized.app ?? Math.min(720, Math.max(420, W * .4))), SIZE_LIMITS.app[0], appHi);
    return { side: [side, sideLo, hi], tabs: [tabs, SIZE_LIMITS.tabs[0], Math.min(SIZE_LIMITS.tabs[1], W * .25)], app: [app, SIZE_LIMITS.app[0], appHi] };
  }
  /* round 10 (Miguel: dragging felt laggy): a drag writes only what changed, once a frame. While a grip is held
   * (data-aad-resizing) the shown desks' windows follow their desk by CSS (desktop.css), and the page's resize (the
   * desks tiled again, every app frame, the orb, the composer) waits for the release: once, at pointerup. */
  const shownVars = {}, shownAria = {};
  function applySizes() {
    const s = sizes();
    placePanes(s);
    for (const id of Object.keys(SIZE_VARS)) {
      const px = s[id][0] + 'px';
      if (shownVars[id] !== px) { shownVars[id] = px; root.style.setProperty(SIZE_VARS[id], px); }
      const g = grip[id]; if (!g) continue;
      const aria = `${s[id][0]},${s[id][1]},${Math.round(s[id][2])}`; if (shownAria[id] === aria) continue; shownAria[id] = aria;
      g.setAttribute('aria-valuenow', String(s[id][0])); g.setAttribute('aria-valuemin', String(s[id][1])); g.setAttribute('aria-valuemax', String(Math.round(s[id][2])));
    }
    // the desks' windows are laid out in pixels: again when a width changed (after the drag, while one is held)
    const sig = Object.keys(SIZE_VARS).map(id => s[id][0]).join(',');
    if (sig !== aadVars.laidOut) { aadVars.laidOut = sig; if (!aadVars.sizing || !root.dataset.aadResizing) relayoutSoon(); }
  }
  /* One re-tile (the shell's own: a page resize) once a change has settled, coalesced: the windows of the shown panels
   * follow their desks by CSS meanwhile (desktop.css), so nothing re-lays out per frame and the wallpaper is untouched
   * (core/skins.js ignores a resize that leaves the page its size). */
  let retileOff = null;
  /* round 14 (Miguel: the fold must feel instant): a shown desk's lone window follows it by CSS and the desks out of
   * sight keep the open sidebar's geometry (desktop.css), so a fold needs no re-tile; only a desk tiling two or more
   * windows side by side does. The shell's re-tile re-laid out every desk's app (~100 layouts) right after each fold. */
  const needsTile = () => { const groups = new Map(); for (const w of host?.windows() || []) if (w.tiled) { const n = (groups.get(w.deskId) || 0) + 1; if (n > 1) return true; groups.set(w.deskId, n); } return false; };
  function retileSoon(ms = FLIP_MS + 20) { retileOff?.(); retileOff = api.after(ms, () => { retileOff = null; if (needsTile()) globalThis.dispatchEvent?.(new Event('resize')); syncOrb(); }); }
  const relayoutSoon = () => retileSoon();
  function setSize(id, w, keep) {
    if (id === 'app' && appWidth() != null) { const s = sizes().app; setAppWidth(clampTo(w, s[1], s[2])); applySizes(); if (keep) sideAgain(); return; }
    aadVars.sized = { ...aadVars.sized, [id]: Math.round(w) }; applySizes();
    aadVars.sized = { ...aadVars.sized, [id]: sizes()[id][0] };   // what shows is what is kept
    if (keep) api.storage.set('widths', aadVars.sized);
  }
  // (the divider moved after Swap sides: the chats list may fit beside its chat again, or no longer: desktop.js syncSide)
  const sideAgain = () => globalThis.dispatchEvent?.(new Event('resize'));
  function resetSize(id) { if (id === 'app' && appWidth() != null) { setAppWidth(null); api.after(0, sideAgain); } const { [id]: _, ...rest } = aadVars.sized; aadVars.sized = rest; api.storage.set('widths', aadVars.sized); applySizes(); }
  /* (round 10) an app's page lays itself out again whenever its frame changes width, and the shown apps run in this
   * page's thread: while a grip is held their frames keep a fixed width (the window clips or shows its own background
   * at the moving edge), refitted a few times a second, and once more on release. */
  const FRAME_FIT_MS = 120;
  const shownFrames = () => (host?.windows() || []).filter(w => w.visible && w.tiled).map(w => host.frame(w.id)).filter(Boolean);
  function fitFrames(list) {
    for (const f of list) f.style.removeProperty('width');
    const ws = list.map(f => f.getBoundingClientRect().width);
    list.forEach((f, i) => { if (ws[i] > 0) f.style.setProperty('width', Math.round(ws[i]) + 'px'); });
  }
  const grips = el('div', 'aad-grips');
  const grip = {};
  for (const id of ['side', 'tabs', 'app']) {
    const g = el('div', 'aad-grip', { role: 'separator', 'aria-orientation': 'vertical', tabindex: '0', 'aria-label': GRIP_NAMES[id], title: GRIP_NAMES[id] + ' · double-click: back to default', 'data-grip': id });
    grips.append(g); grip[id] = g;
    // the sidebar grows to the right, the open-apps column and the app panel to the left; each the other way when it sits
    // on the other side (data-aad-app-side is the side the panel is on as seen, also with the sides swapped, issue 1526)
    const sign = () => id === 'tabs' ? (root.dataset.aadDockEdge === 'start' ? 1 : -1) : id === 'side' ? (root.dataset.aadPaneSide === 'end' ? -1 : 1) : (root.dataset.aadAppSide === 'start' ? 1 : -1);
    let drag = null, cancelFrame = null;
    // (the pointer's latest x, applied once a frame: a fast mouse sends several moves a frame)
    const step = t => {
      cancelFrame = null; if (!drag || drag.at === drag.done) return;
      drag.done = drag.at; setSize(id, drag.w + (drag.at - drag.x) * sign(), false);
      if (t && t - drag.fit > FRAME_FIT_MS) { drag.fit = t; fitFrames(drag.frames); }
    };
    api.listen(g, 'pointerdown', e => {
      if (e.button) return; e.preventDefault();
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
      drag = { x: e.clientX, at: e.clientX, done: e.clientX, w: sizes()[id][0], fit: 0, frames: shownFrames() }; aadVars.sizing = id; g.classList.add('is-drag'); root.dataset.aadResizing = id;
      fitFrames(drag.frames);
    });
    api.listen(g, 'pointermove', e => { if (!drag) return; drag.at = e.clientX; if (!cancelFrame) cancelFrame = api.frame(step); });
    const end = () => {
      if (!drag) return;
      cancelFrame?.(); cancelFrame = null; step(); const held = drag.frames; drag = null;
      for (const f of held) f.style.removeProperty('width');
      // the desks tiled for the final widths (and the orb placed) BEFORE the CSS follow is lifted: no jump on release
      aadVars.sizing = ''; g.classList.remove('is-drag'); globalThis.dispatchEvent?.(new Event('resize')); syncOrb();
      delete root.dataset.aadResizing; api.storage.set('widths', aadVars.sized);
    };
    api.listen(g, 'pointerup', end); api.listen(g, 'pointercancel', end); api.listen(g, 'lostpointercapture', end);
    api.listen(g, 'dblclick', () => resetSize(id));
    api.listen(g, 'keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); resetSize(id); return; }
      const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!dir) return;
      e.preventDefault(); aadVars.sizing = id; setSize(id, sizes()[id][0] + dir * sign() * (e.shiftKey ? 64 : 16), true); aadVars.sizing = '';
    });
  }
  api.listen(globalThis, 'resize', () => applySizes());
  scene.append(grips);
  return { applySizes, fitSide, grip, retileSoon, setSize, SIZE_VARS, sizes, vw, bindLate: v => { if ('syncOrb' in v) syncOrb = v.syncOrb; } };
}
