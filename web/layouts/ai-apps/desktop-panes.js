/* Wizard UX AI apps view (desktop) › the app panel on the left and placing the panes. Moved verbatim out of layouts/ai-apps/desktop.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). desktop(api) (layouts/ai-apps/desktop.js)
 * calls this once, where the code used to be, with the names it reads, and keeps the names it returns under their old
 * names. Names desktop.js declares only further down are late-bound: it hands them over through bindLate right after it
 * declares them, before anything here can run. Values desktop.js changes over time (its reassigned lets, like the pane
 * in front and the pins) stay in desktop.js; this code reads and writes them as aadVars.<name>, its get/set accessors
 * on the same variables, so every read and write is live. desktop.js's own imports are imported here again from the
 * same modules. The body below keeps desktop.js's indentation so `git log -L` and patches port over. */
import { svgIcon } from './parts.js';
/** The Apps column on the left, collapsed to its icons (wizard-ux issues 2237, 2265 and 2282, on for everyone): while
 * it is open (not the narrower window's bar) only its icon strip takes room (COLS.tabsStrip); the chats sidebar sits
 * right after it. Hovering slides the whole column out over the content (desktop.css › The Apps column on the left),
 * so nothing is laid out again. */
export function appsStrip(root) {
  return root.dataset.aadTabs === 'open' && !(twoSides(root) && root.dataset.aadAppsPinned !== undefined);
}
/** Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars, off by default): in a wide window the view
 * goes back to its layout from before the Apps column moved left (wizard-ux issue 2237): the chats sidebar on the left,
 * the open chat and the app panel side by side in the centre, and the Apps column on the right edge, collapsed to its
 * icon strip (it slides out over the content on hover; its header's pin keeps it open: html[data-aad-apps-pinned],
 * layouts/ai-apps/desktop-tabs.js). The narrower window's app bar and the phone are untouched. */
export const TWO_SIDES = 'wizard/two-sidebars';
/** A Look (core/looks.js, switch wizard/looks) has stepped aside for a chat or app it opened and brings its own chat list
 * ('chats') or app switcher ('apps'): the sidebar or the Apps column stays out (try-wizard issue 450: one of each). */
export function lookOwns(root, what) {
  try { return root.dataset.lookAway === 'true' && (root.dataset.lookOwn || '').split(' ').includes(what); } catch (_) { return false; }
}
export function twoSides(root) {
  try { return (root.dataset.tweaks || '').split(' ').includes(TWO_SIDES); } catch (_) { return false; }
}
export function panesPart({ aadVars, api, appWidth = () => null, COLS, doc, flip, one, oneBar = one, ONE, panes, paneVars, RAIL, railChats = () => null, railOne = () => false, root }) {
  let vw; // late-bound: desktop.js declares these after the call, see bindLate
  const oneSplit = () => (globalThis.innerWidth || 1440) >= ONE.split;
  // (one app at a time: no split, no side by side, no second app; the saved arrangement is kept for the wide window)
  /* (the Apps column on the left in a wide window, wizard-ux issue 2297: one app at a time too, but its split view keeps
   * the second app (desktop/desktop-apprail.js); with AI chats as one side of the split, the chats sidebar sits on
   * that side, whatever Swap sides saved) */
  const two = () => twoSides(root) && !oneBar();
  const paneModel = () => {
    const m = panes.get();
    // (Chats left, Apps right, wizard-os issue 1341: the chats on the left, the chat and one app panel in the centre)
    if (two()) return { ...m, side: 'start', slots: m.slots.filter(s0 => s0 !== 'app2'), app2: null };
    // (a Look worn, html[data-look]: no second app, the split is Classic's, try-wizard issue 449)
    // (two apps with their sides swapped: the second app first, wizard-ux issue 3245)
    if (railOne()) { const two = !!m.app2 && m.slots.includes('app2') && !root.dataset.look; return { ...m, mode: 'tiled', ratio: null, weights: {}, slots: two ? (m.slots.indexOf('app2') < m.slots.indexOf('app') ? ['chats', 'app2', 'app'] : ['chats', 'app', 'app2']) : ['chats', 'app'], app2: two ? m.app2 : null }; }
    if (one()) return { ...m, mode: 'tiled', ratio: null, weights: {}, slots: ['chats', 'app'], app2: null };
    // (its Full screen is the title bar's, the Apps column kept: a saved pane-model one never covers the column, wizard-ux issue 3237)
    const cs = railChats(); return cs ? { ...m, mode: m.mode === 'full' ? 'tiled' : m.mode, side: cs === 'right' ? 'end' : 'start', slots: m.slots.filter(s0 => s0 !== 'app2'), app2: null } : m;
  };
  /* The chats sidebar's side (side 'end': on the right, the layout mirrored; wizard-ux issue 1526): in a wide window the
   * side AI chats takes in a split (railChats); one app at a time and the narrower window keep it on the left. */
  const sideOf = m => !one() && m.side === 'end' ? 'end' : 'start';
  const swapped = () => sideOf(paneModel()) === 'end';
  function placePanes(s) {
    const m = paneModel(), focus = root.hasAttribute('data-aad-focus');
    // Horizontal dock interaction is not admitted yet: keep the saved model but render at end. The narrower window's
    // app bar (ONE) is that dock at ONE.bar, ONE.barH thick; the saved wide-window edge is left as it is.
    // (the dock's saved edge: the left one when the sides are swapped, wizard-ux issue 1526; otherwise the right edge)
    /* The Apps column on the left (wizard-ux issue 2265): always the start edge, the chats sidebar after it. */
    // (Chats left, Apps right, wizard-os issue 1341: the right edge again)
    const bar = oneBar(), edge = bar ? ONE.bar : two() ? 'end' : 'start';
    const sm = root.dataset.aadSide;
    // (a Look that brings its own chat list or app switcher, try-wizard issue 450: what it opened takes their room; the
    // narrower window's phone bar stays for Home and its orb, its app tiles hidden as on the phone)
    const sideWidth = focus || lookOwns(root, 'chats') || sm === 'none' ? 0 : sm === 'open' ? s.side[0] : sm === 'full' ? vw() : RAIL;
    const dockWidth = focus || (lookOwns(root, 'apps') && !bar) ? 0 : bar ? ONE.barH : appsStrip(root) ? COLS.tabsStrip : s.tabs[0];
    aadVars.paneGeometry = panes.geometry({ ...m, side: sideOf(m), dock: { ...m.dock, edge } }, { width: vw(), height: globalThis.innerHeight || 900 }, {
      sideWidth, dockWidth, appWidth: s.app[0], chatOn: !!root.dataset.aadChat, appOn: !!root.dataset.aadSplit, wide: root.hasAttribute('data-aad-wide'), app2On: !!aadVars.secondEl,
      ...(appWidth() == null ? {} : { chatMin: 0 }),   // (sides swapped: desktop-sizes.js already left the chat its room)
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
  return { desks, el, icon, oneSplit, paneModel, placePanes, swapped, bindLate: v => { if ('vw' in v) vw = v.vw; } };
}
