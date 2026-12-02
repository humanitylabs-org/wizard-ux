/* Wizard UX AI apps view (desktop) › the app panel on the left and placing the panes. Moved verbatim out of layouts/ai-apps/desktop.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). desktop(api) (layouts/ai-apps/desktop.js)
 * calls this once, where the code used to be, with the names it reads, and keeps the names it returns under their old
 * names. Names desktop.js declares only further down are late-bound: it hands them over through bindLate right after it
 * declares them, before anything here can run. Values desktop.js changes over time (its reassigned lets, like the pane
 * in front and the pins) stay in desktop.js; this code reads and writes them as aadVars.<name>, its get/set accessors
 * on the same variables, so every read and write is live. desktop.js's own imports are imported here again from the
 * same modules. The body below keeps desktop.js's indentation so `git log -L` and patches port over. */
import { svgIcon } from './parts.js';
/** The Apps column on the left (switch wizard/app-rail, html[data-app-rail]; wizard-ux issues 2237, 2257 and 2265):
 * while it is on, the open-apps column keeps its look, width and behaviour and only moves to the left edge, with the
 * chats sidebar to its right (James, 1 Dec 2026: "Move the app rail to the left … I didn't ask for any change to any
 * icons"). */
export function appsLeft(root) {
  try { return 'appRail' in root.dataset && (root.dataset.tweaks || '').split(' ').includes('wizard/app-rail'); } catch (_) { return false; }
}
/** Collapsed by default (wizard-ux issue 2282, James, 1 Dec 2026: "I asked it to be collapsed by default and to open
 * when hovered over"): while the column is on the left and open (not folded to the 52 px rail, not the narrower
 * window's bar) only its icon strip takes room (COLS.tabsStrip); the chats sidebar sits right after it. Hovering slides
 * the whole column out over the content (web/tweaks/wizard/app-rail/tweak.css), so nothing is laid out again. */
export function appsStrip(root) {
  return appsLeft(root) && root.dataset.aadTabs === 'open';
}
export function panesPart({ aadVars, api, COLS, doc, flip, one, oneBar = one, ONE, panes, paneVars, RAIL, railChats = () => null, railOne = () => false, root }) {
  let vw; // late-bound: desktop.js declares these after the call, see bindLate
  const oneSplit = () => (globalThis.innerWidth || 1440) >= ONE.split;
  // (one app at a time: no split, no side by side, no second app; the saved arrangement is kept for the wide window)
  /* (the Apps column on the left in a wide window, wizard-ux issue 2297: one app at a time too, but its split view keeps
   * the second app (desktop/desktop-apprail.js); with AI chats as one side of the split, the chats sidebar sits on
   * that side, whatever Swap sides saved) */
  const paneModel = () => {
    const m = panes.get();
    if (railOne()) { const two = !!m.app2 && m.slots.includes('app2'); return { ...m, mode: 'tiled', ratio: null, weights: {}, slots: two ? ['chats', 'app', 'app2'] : ['chats', 'app'], app2: two ? m.app2 : null }; }
    if (one()) return { ...m, mode: 'tiled', ratio: null, weights: {}, slots: ['chats', 'app'], app2: null };
    const cs = railChats(); return cs ? { ...m, side: cs === 'right' ? 'end' : 'start', slots: m.slots.filter(s0 => s0 !== 'app2'), app2: null } : m;
  };
  /* Swap sides (wizard-ux issue 1526, on for everyone): one button in the chats sidebar's header (and ⌥⇧L) puts the
   * chats sidebar on the right and the open-apps column on the left, kept per device in the pane model (side 'end',
   * dock edge 'start'); the whole wide layout mirrors. In the narrower one-app window the chats sidebar stays on the
   * left whatever the model says. */
  const sideOf = m => !one() && m.side === 'end' ? 'end' : 'start';
  const swapped = () => sideOf(paneModel()) === 'end';
  function flipSides(nodes = []) {
    if (one()) return;
    const to = panes.get().side === 'end' ? 'start' : 'end';
    flip([...nodes, aadVars.dockEl, aadVars.pane?.el, aadVars.secondEl], () => panes.set({ side: to, dock: { edge: to === 'end' ? 'start' : 'end' } }));
  }
  function placePanes(s) {
    const m = paneModel(), focus = root.hasAttribute('data-aad-focus');
    // Horizontal dock interaction is not admitted yet: keep the saved model but render at end. The narrower window's
    // app bar (ONE) is that dock at ONE.bar, ONE.barH thick; the saved wide-window edge is left as it is.
    // (the dock's saved edge: the left one when the sides are swapped, wizard-ux issue 1526; otherwise the right edge)
    /* The Apps column on the left (switch wizard/app-rail, wizard-ux issue 2265): the same column at the start edge, the
     * chats sidebar after it; the saved edge is left as it is, so the switch off puts it back. */
    const bar = oneBar(), edge = bar ? ONE.bar : appsLeft(root) || m.dock.edge === 'start' ? 'start' : 'end';
    const sm = root.dataset.aadSide;
    const sideWidth = focus || sm === 'none' ? 0 : sm === 'open' ? s.side[0] : sm === 'full' ? vw() : RAIL;
    const dockWidth = focus ? 0 : bar ? ONE.barH : root.dataset.aadTabs === 'rail' ? COLS.tabsRail : appsStrip(root) ? COLS.tabsStrip : s.tabs[0];
    aadVars.paneGeometry = panes.geometry({ ...m, side: sideOf(m), dock: { ...m.dock, edge } }, { width: vw(), height: globalThis.innerHeight || 900 }, {
      sideWidth, dockWidth, appWidth: s.app[0], chatOn: !!root.dataset.aadChat, appOn: !!root.dataset.aadSplit, wide: root.hasAttribute('data-aad-wide'), app2On: !!aadVars.secondEl,
    });
    root.dataset.aadPaneSide = sideOf(m); root.dataset.aadDockEdge = edge;
    // (the side the app panel is on, as seen: with the sides swapped it sits at the start, next to the Apps column)
    root.dataset.aadAppSide = sideOf(m) === 'end' ? 'start' : 'end';
    root.dataset.aadPaneTiled = String(aadVars.paneGeometry.tiled);
    root.dataset.aadMode = m.mode;
    const put = (k, v) => { const key = '--aad-pane-' + k; paneVars.add(key); if (root.style.getPropertyValue(key) !== v + 'px') root.style.setProperty(key, v + 'px'); };
    for (const [id, b] of Object.entries({ side: aadVars.paneGeometry.sidebar, dock: aadVars.paneGeometry.dock, main: aadVars.paneGeometry.content, chat: aadVars.paneGeometry.panes.chats, app: aadVars.paneGeometry.panes.app, app2: aadVars.paneGeometry.panes.app2 || { x: 0, y: 0, width: 0, height: 0 } })) {
      for (const [k, v] of Object.entries(b)) put(id + '-' + k, v);
      put(id + '-right', vw() - b.x - b.width); put(id + '-bottom', (globalThis.innerHeight || 900) - b.y - b.height);
    }
    /* round 14 (wizard-ux issue 1742): desks out of sight keep the open sidebar's geometry, so a fold re-lays out only
     * what shows. The main area as it is with the sidebar and the tab column open (the same model, the fold left out). */
    const held = panes.geometry({ ...m, side: sideOf(m), dock: { ...m.dock, edge } }, { width: vw(), height: globalThis.innerHeight || 900 }, {
      sideWidth: s.side[0], dockWidth: bar ? ONE.barH : appsStrip(root) ? COLS.tabsStrip : s.tabs[0], appWidth: s.app[0],
    }).content;
    put('held-x', held.x); put('held-right', vw() - held.x - held.width);
    for (const [slot, n] of [['chats', aadVars.dockEl], ['app', aadVars.pane?.el], ['app2', aadVars.secondEl]]) if (n) {
      const b = aadVars.paneGeometry.panes[slot];
      n.toggleAttribute('data-aad-mode-hidden', m.mode !== 'tiled' && (!b?.width || !b?.height));
    }
  }
  const el = (tag, cls, attrs = {}) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) { if (v == null) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, v); } return n; };
  const icon = (name, cls = 'aad-ico') => svgIcon(doc, name, cls);
  const desks = () => api.desks.list();
  return { desks, el, flipSides, icon, oneSplit, paneModel, placePanes, swapped, bindLate: v => { if ('vw' in v) vw = v.vw; } };
}
