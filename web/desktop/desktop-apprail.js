/* Wizard UX desktop shell › the Apps column on the left and its split view (wizard-ux issues 2237, 2257 and 2265,
 * switch wizard/app-rail, off by default).
 * While it is on (html[data-app-rail], set by core/experience.js) the AI apps view keeps its own Apps column exactly as
 * it is (the same heading, icons, names, favourites, order, pin/unpin, reorder, Add an app and Tidy) and only places
 * it on the left edge, with the chats sidebar to its right (layouts/ai-apps/desktop-panes.js lays it out at the dock's
 * start edge). James, 1 Dec 2026 (issue 2265): "Move the app rail to the left, but make it look exactly like the icons
 * looked when they were on the right … I didn't ask for any functionality changes to the app rail." So nothing here
 * draws a column of its own. It is collapsed to its icon strip until hovered (issue 2282: "collapsed by default and to
 * open when hovered over"): layouts/ai-apps/desktop-panes.js gives it only the strip's room and the switch's tweak.css
 * slides the same column out over the content. What it adds is a menu, never a look:
 *   - the column's own right-click menu gains Open in split view (not split), or Open on left / Open on right and
 *     Lock left / Lock right (split);
 *   - the open app's header: right-click › Open in split view with … / Lock left / Lock right, and a lock in each
 *     split pane's header (a ✕ on the second app's);
 *   - while a split shows, a click on an app in the column opens it on the side last used, or on the side that isn't
 *     locked; with no split the column's click is the view's own.
 * Split view is the view's own second-app slot (core/pane-layout.js app2): the app panel on the left, the second app on
 * the right; ✕ / the hide button on a side leaves the other app. Desks has no Apps column to move: the switch changes
 * nothing there. Reads the desks only through window.__wux (desktop/desktop-boot.js) and the panes through
 * WizCore.panes. With the switch off nothing here draws or listens to anything that changes the desktop. */
(() => {
  'use strict';
  const SWITCH = 'wizard/app-rail', KEY = 'wos.app-rail.state.v1', CHATS = 'wizard';
  const doc = document, root = doc.documentElement;
  const X = () => window.__wux || null;
  // on: the switch, the desktop shell, and the AI apps view (the one view with an Apps column)
  const on = () => { try { return root.dataset.shell === 'desktop' && 'appRail' in root.dataset && root.dataset.layout === 'ai-apps' && (root.dataset.tweaks || '').split(' ').includes(SWITCH) && !!X()?.arrange; } catch (_) { return false; } };
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) {} };
  let state = read();   // { alock: 'left' | 'right' | null, alast: 'left' | 'right', aad2: a split was made here, tip: true once shown }
  const keep = patch => { state = { ...state, ...patch }; write(state); };
  const REG = () => window.WizCore?.apps?.('desktop') || { APP: {}, APPS: [] };
  const appFor = id => REG().APP[id] || null;
  const isOf = (w, id) => !!w && (id === CHATS ? w.app === 'chats' && !w.agent : id === 'pages' ? w.app === 'pages' : w.app === 'frame' && w.appId === id);
  const idOf = w => !w ? '' : w.app === 'chats' && !w.agent ? CHATS : w.app === 'pages' ? 'pages' : w.app === 'frame' ? w.appId || '' : '';
  const deskOf = wid => X().ws.findIndex(d => d.wins.includes(wid));
  function winOf(id) {
    const x = X(), here = x.ws[x.cur]?.wins.map(w => x.wins[w]).find(w => isOf(w, id));
    return here || Object.values(x.wins).find(w => isOf(w, id) && deskOf(w.id) >= 0) || null;
  }
  const other = side => side === 'left' ? 'right' : 'left';

  /* ---------- the split, in the AI apps view (wizard-ux issue 2257) ----------
   * Its app panel is the left side and its second app (WizCore.panes app2) the right; both are desks the view shows
   * (their placements carry data-aad-role app / app2). The lock and the side last used are this module's own. */
  const P = () => window.WizCore?.panes || null;
  const roleNode = role => doc.querySelector(`#stage > .wsp[data-aad-role="${role}"]`);
  const roleId = role => { const n = roleNode(role), x = X(), d = n && x?.ws[Number(n.dataset.ws)]; return d ? idOf(x.wins[d.focus] || x.wins[d.wins[0]]) : ''; };
  const aSides = () => { const left = roleId('app'), right = left ? roleId('app2') : ''; return { left, right }; };
  const aSplit = () => { const s0 = aSides(); return s0.left && s0.right ? s0 : null; };
  const aLock = () => aSplit() && ['left', 'right'].includes(state.alock) ? state.alock : null;
  const aLast = () => ['left', 'right'].includes(state.alast) ? state.alast : 'right';
  const toast = (t, ms = 1800) => X()?.toast?.('◫', t, ms);
  // the second app: id (its desk must be open), or none
  function setSecond(id) {
    const p = P(); if (!p) return;
    const m = p.get();
    if (id) { p.set({ slots: m.slots.includes('app2') ? m.slots : [...m.slots, 'app2'], app2: id }); keep({ aad2: true }); }
    else if (m.app2 || m.slots.includes('app2')) { p.set({ app2: null, slots: m.slots.filter(s0 => s0 !== 'app2') }); keep({ aad2: false, alock: null }); }
  }
  // id as the app panel (the stock opener: the view shows it as its panel, its desk opened when it isn't)
  // (the view moves the keyboard into the app it shows: that focus is not the person using a side, so for a moment
  // only a pointer counts as using one)
  let quiet = 0;
  function aShow(id) { const a = appFor(id); if (!a) return false; quiet = Date.now() + 1500; return X().openApp(a) !== false; }
  // when the app's desk is open (an app's first run may take a moment), then fn
  function whenOpen(id, fn, tries = 0) { if (winOf(id)) fn(); else if (tries < 150) setTimeout(() => whenOpen(id, fn, tries + 1), 200); }
  // AI chats: the chat in the main area, the app panels hidden (they keep running)
  function aChats() {
    setSecond(null);
    const hide = roleNode('app')?.querySelector('.aad-px') || doc.querySelector('.aad-ptop:not([hidden]) .aad-px');
    hide?.click(); return true;
  }
  function place(id, side) {
    if (id === CHATS) return aChats();
    const { left, right } = aSides();
    if (side === 'left') {
      if (id === left) return true;
      if (id === right) setSecond(left);   // (swap)
      aShow(id);
    } else {
      if (id === right) return true;
      if (!left) return aShow(id);
      if (id === left) { if (right) { setSecond(left); aShow(right); } return true; }
      setSecond(id);
      if (!winOf(id)) { aShow(id); whenOpen(id, () => setTimeout(() => aShow(left), 120)); }
      else { X().arrange?.(() => {}); }
    }
    keep({ alast: side }); return true;
  }
  function openSplit(id) {
    const { left } = aSides();
    if (!left) return aShow(id);
    if (id === left || id === CHATS) { toast('Pick another app to show beside it'); return false; }
    const ok = place(id, 'right');
    if (ok && !state.tip) { keep({ tip: true }); toast('Tip: right-click an app › Open in split view; lock a side to keep it while you switch the other.', 6000); }
    return ok;
  }
  // a click on an app in the Apps column while a split shows
  function pick(id) {
    const sp = aSplit();
    if (!sp || id === CHATS) return id === CHATS ? aChats() : aShow(id);
    const lock = aLock();
    if (id === sp.left || id === sp.right) { if (!lock) keep({ alast: id === sp.left ? 'left' : 'right' }); return true; }
    return place(id, lock ? other(lock) : aLast());
  }
  function setLock(side) { if (!aSplit()) return false; keep({ alock: aLock() === side ? null : side }); return true; }
  // ✕ on a side: the other app stays, alone
  function close(side) {
    const sp = aSplit(); if (!sp) return false;
    setSecond(null); if (side === 'left') aShow(sp.right);
    return true;
  }
  const split = () => { const sp = aSplit(); return sp ? { ...sp, lock: aLock(), last: aLast() } : null; };
  // the two panes' headers: the app panel's (its hide button closes that side) and the second app's
  const heads = () => aSplit() ? [['left', roleNode('app')?.querySelector(':scope > .aad-ptop')], ['right', roleNode('app2')?.querySelector(':scope > .aad-stop')]] : [];
  const sideOfNode = n => { const r = n?.closest?.('#stage > .wsp[data-aad-role]')?.dataset.aadRole; return r === 'app' ? 'left' : r === 'app2' ? 'right' : null; };
  const after = fn => (...a) => { const r = fn(...a); paint(); return r; };

  /* ---------- the pane headers' locks ---------- */
  const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';
  const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  // The lock in each split pane's header (a stand-in button in the header the view drew); the second app's header
  // gets a ✕ too (the app panel's own hide button closes the left side).
  function paint() {
    if (!on()) { unmount(); return; }
    const sp = split(), keepNodes = new Set();
    for (const [side, bar] of heads().filter(h => h[1])) {
      const locked = sp?.lock === side, word = `${locked ? 'Unlock' : 'Lock'} ${side}`;
      let b = bar.querySelector(':scope > [data-rail-lock]');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'ar-lock'; bar.insertBefore(b, bar.querySelector(':scope > .aad-px')); }
      keepNodes.add(b);
      if (b.dataset.railLock !== side || b.getAttribute('aria-pressed') !== String(locked)) {
        b.dataset.railLock = side; b.setAttribute('aria-pressed', String(locked)); b.setAttribute('aria-label', word); b.title = locked ? `Locked: app clicks open on the ${other(side)}. Click to unlock` : `${word}: keep this side while app clicks open on the ${other(side)}`;
        b.innerHTML = locked ? LOCK_SVG : OPEN_SVG;
      }
      if (side === 'right') {
        let c = bar.querySelector(':scope > [data-rail-close]');
        if (!c) { c = doc.createElement('button'); c.type = 'button'; c.className = 'ar-lock ar-close'; c.dataset.railClose = 'right'; c.setAttribute('aria-label', 'Close this side'); c.title = 'Close this side: one app again'; c.innerHTML = X_SVG; bar.appendChild(c); }
        keepNodes.add(c);
      }
    }
    for (const b of doc.querySelectorAll('#stage [data-rail-lock], #stage [data-rail-close]')) if (!keepNodes.has(b)) b.remove();
  }
  function unmount() {
    for (const b of doc.querySelectorAll('[data-rail-lock], [data-rail-close]')) b.remove();
    // a split made here goes with the switch (the view keeps one app panel, as before)
    if (state.aad2) setSecond(null);
  }

  /* ---------- menus ---------- */
  // The split-view entries the Apps column's own right-click menu adds for app id (layouts/ai-apps/desktop-appmenu.js
  // openAppMenu), as { key, label, icon, run }; none while the switch is off or for AI chats.
  // (the narrower window's one-app layout, where the column is the bottom app bar, shows no split: none there)
  const oneApp = () => root.dataset.aadTabs === 'bar';
  function columnActs(id) {
    if (!on() || oneApp() || !id || id === CHATS || !appFor(id)) return [];
    const sp = split(), acts = [];
    if (!sp) { const { left } = aSides(); if (left && left !== id) acts.push({ key: 'split', label: 'Open in split view', icon: 'side', run: () => openSplit(id) }); }
    else {
      acts.push({ key: 'split-left', label: 'Open on left', icon: 'side', run: () => { if (sp.lock === 'left') setLock('left'); place(id, 'left'); } },
        { key: 'split-right', label: 'Open on right', icon: 'side', run: () => { if (sp.lock === 'right') setLock('right'); place(id, 'right'); } });
      for (const side of ['left', 'right']) acts.push({ key: 'lock-' + side, label: sp.lock === side ? `Unlock ${side}` : `Lock ${side}`, icon: 'lock', run: () => setLock(side) });
    }
    return acts.map(a => ({ ...a, run: after(a.run) }));
  }
  // the open app's header: show another app beside it (the open apps, the last used first), and the locks
  function headerMenu(anchor, x0, y0, id) {
    const x = X(), sp = split(), lock = sp?.lock || null, a = appFor(id), name = id === CHATS ? 'AI chats' : a?.name || id, acts = [];
    if (!sp) {
      const here = aSides().left, seen = new Set([here, CHATS]), others = [];
      for (const e of x.ws.slice().reverse()) for (const k of e?.wins || []) { const o = idOf(x.wins[k]); if (o && !seen.has(o)) { seen.add(o); others.push(o); } }
      for (const o of others.slice(0, 6)) acts.push({ label: `Open in split view with ${appFor(o)?.name || o}`, action: after(() => openSplit(o)) });
      if (!others.length) acts.push({ label: 'Open in split view: right-click an app in the Apps column', action: () => { doc.querySelector('.aad-vt .aad-vtab')?.focus(); } });
    }
    if (sp) for (const side of ['left', 'right']) acts.push({ label: lock === side ? `Unlock ${side}` : `Lock ${side}`, action: after(() => setLock(side)) });
    window.WosContextMenu?.open({ anchor, x: x0, y: y0, label: name, items: acts });
  }

  /* ---------- input ---------- */
  // A click (or Enter / Space) on an app in the Apps column while a split shows opens it on the unlocked or last-used
  // side; with no split the column's own click runs, unchanged. (A press that moved is the column's drag to reorder.)
  let down = null;
  doc.addEventListener('pointerdown', e => { down = e.target.closest?.('.aad-vt .aad-vtab') ? { x: e.clientX, y: e.clientY } : null; }, true);
  function columnPick(e, tab) {
    if (!on() || !aSplit() || e.target.closest?.('.aad-vtx, .aad-np')) return;
    const id = tab.dataset.app; if (!id) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
    pick(id); paint();
  }
  doc.addEventListener('click', e => {
    if (!on()) return;
    const tab = e.target.closest?.('.aad-vt .aad-vtab');
    if (tab) { const moved = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6; down = null; if (!moved) columnPick(e, tab); return; }
    const b = e.target.closest?.('#stage [data-rail-lock]');
    if (b) { e.preventDefault(); e.stopPropagation(); setLock(b.dataset.railLock); paint(); return; }
    const c = e.target.closest?.('#stage [data-rail-close]');
    if (c) { e.preventDefault(); e.stopPropagation(); close(c.dataset.railClose); paint(); return; }
    // the view's hide button on the left side of a split: that side closes, the right app stays, alone
    const hide = e.target.closest?.('#stage > .wsp[data-aad-role="app"] .aad-px');
    if (hide && aSplit()) { e.preventDefault(); e.stopPropagation(); close('left'); paint(); }
  }, true);
  doc.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tab = e.target.closest?.('.aad-vt .aad-vtab'); if (tab && e.target === tab) columnPick(e, tab);
  }, true);
  doc.addEventListener('contextmenu', e => {
    if (!on()) return;
    const head = !oneApp() && e.target.closest?.('#stage > .wsp[data-aad-role] :is(.aad-ptop, .aad-stop)'); if (!head || e.target.closest('button')) return;
    const side = sideOfNode(head), s0 = aSides(), id = side === 'right' ? s0.right : s0.left; if (!id) return;
    e.preventDefault(); headerMenu(head, e.clientX, e.clientY, id);
  }, true);
  const usedPane = e => {
    if (!on() || (e.type === 'focusin' && Date.now() < quiet)) return; const sp = split(); if (!sp || sp.lock) return;
    const side = sideOfNode(e.target); if (side && state.alast !== side) keep({ alast: side });
  };
  doc.addEventListener('pointerdown', usedPane, true); doc.addEventListener('focusin', usedPane, true);
  /* An app's own page is a frame: a click in it reaches this page only as the keyboard moving into that frame, and from
   * one frame into another not even as an event. So while a split shows, the frame holding the keyboard is looked at
   * now and then, and when the Apps column is pressed (before it takes the keyboard). */
  let seen = null;
  function heldSide() {
    if (!on()) return;
    // (the frame whose page has the keyboard: a same-origin app's own answer first, the page's active frame otherwise)
    let n = null;
    for (const f of doc.querySelectorAll('#stage iframe')) { try { if (f.contentDocument?.hasFocus?.()) { n = f; break; } } catch (_) {} }
    n = n || doc.activeElement;
    if (n === seen) return; seen = n;
    if (n?.tagName === 'IFRAME' && Date.now() >= quiet) usedPane({ target: n, type: 'frame' });
  }
  doc.addEventListener('pointerdown', e => { if (e.target.closest?.('.aad-vt')) heldSide(); }, true);
  let watch = 0;
  /* The column slides out over the chats on hover (wizard-ux issue 2282, web/tweaks/wizard/app-rail/tweak.css). In a
   * skin whose column is see-through (Obsidian light) it would show the chats through it: it keeps the colour it has
   * over the page's own background instead, as one solid colour (--ar-panel). An opaque column needs nothing. */
  const colourOf = c => { const m = String(c).match(/^rgba?\(([^)]+)\)$/) || String(c).match(/^color\(srgb ([^)]+)\)$/); if (!m) return null;
    const v = m[1].replace('/', ' ').split(/[\s,]+/).filter(Boolean).map(Number), srgb = !String(c).startsWith('rgb');
    const [r, g, b] = v.slice(0, 3).map(x => srgb ? x * 255 : x); return v.some(Number.isNaN) ? null : [r, g, b, v[3] ?? 1]; };
  function under() {
    if (!on()) { if (root.style.getPropertyValue('--ar-panel')) root.style.removeProperty('--ar-panel'); return; }
    const probe = doc.createElement('i'); probe.style.cssText = 'position:fixed;width:0;height:0;visibility:hidden;background:var(--aad-panel)';
    (doc.querySelector('.aad-vt') || doc.body).appendChild(probe);
    const p = colourOf(getComputedStyle(probe).backgroundColor), u = colourOf(getComputedStyle(doc.body).backgroundColor) || [0, 0, 0, 1]; probe.remove();
    const want = !p || p[3] >= 1 ? '' : `color(srgb ${[0, 1, 2].map(i => (Math.round(p[i] * p[3] + u[i] * (1 - p[3])) / 255).toFixed(6)).join(' ')})`;
    if (root.style.getPropertyValue('--ar-panel') !== want) { if (want) root.style.setProperty('--ar-panel', want); else root.style.removeProperty('--ar-panel'); }
  }
  doc.addEventListener('pointerover', e => { if (e.target.closest?.('.aad-vt')) under(); }, true);
  doc.addEventListener('focusin', e => { if (e.target.closest?.('.aad-vt')) under(); }, true);

  /* ---------- wiring ---------- */
  window.WosAppRail = Object.freeze({
    get state() { if (!on()) return null; const sp = split(); return { view: 'ai-apps', lock: sp?.lock || null, last: sp?.last || null, split: !!sp, left: sp?.left || null, right: sp?.right || null, tip: !!state.tip }; },
    columnActs,
    pick: id => on() && after(pick)(id), openSplit: id => on() && after(openSplit)(id),
    openSide: (id, side) => on() && ['left', 'right'].includes(side) && !!aSplit() && after(place)(id, side),
    lock: side => on() && ['left', 'right'].includes(side) && after(setLock)(side),
  });
  let queued = false;
  const soon = () => { if (queued) return; queued = true; (globalThis.requestAnimationFrame || setTimeout)(() => { queued = false; paint(); }); };
  let unsub = null, laid = '';
  function wire() {
    if (on() && !unsub && window.WizDesktop?.host?.onChange) unsub = window.WizDesktop.host.onChange(soon);
    if (on() && !watch) watch = setInterval(heldSide, 400); else if (!on() && watch) { clearInterval(watch); watch = 0; }
    // the AI apps view lays its panes out again when the switch comes or goes (its Apps column changes edge)
    const sig = `${on()}|${root.dataset.layout || ''}`;
    if (sig !== laid) { const first = !laid; laid = sig; if (!first && root.dataset.layout === 'ai-apps') setTimeout(() => dispatchEvent(new Event('resize')), 0); }
    under(); soon();
  }
  new MutationObserver(wire).observe(root, { attributes: true, attributeFilter: ['data-tweaks', 'data-app-rail', 'data-shell', 'data-layout', 'data-skin'] });
  try { window.WizCore?.panes?.subscribe?.(soon); } catch (_) {}
  addEventListener('wizard:apps', soon);
  addEventListener('wos:tweak-choice', soon);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', wire, { once: true }); else wire();
})();
