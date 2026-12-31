/* Wizard UX desktop shell › the Apps column on the left, one app at a time, and its split view (wizard-ux issues 2237,
 * 2257, 2265, 2282, 2293 and 2297; on for everyone, was the switch wizard/app-rail).
 * The AI apps view keeps its own Apps column exactly as it is (the same heading, icons, names, favourites, order,
 * pin/unpin, reorder, Add an app and Tidy) and places it on the left edge, collapsed to its icon strip until hovered
 * (layouts/ai-apps/desktop-panes.js, layouts/ai-apps/desktop.css).
 * James, 1 Dec 2026 (issue 2297): "We make chats just another icon in the list ... App switcher. Opens one at a time ...
 * I guess it's just right click and add to right split." So in a wide window the view shows one thing at a time
 * (layouts/ai-apps/desktop.js railOne: its own one-app layout, AI chats the column's top item) and a click in the column
 * replaces it. What this module adds is the split view and its menus, never a look:
 *   - the column's right-click menu (AI chats' too) gains Open in split view for anything not on screen, or, while
 *     split, Open on left / Open on right and Lock left / Lock right;
 *   - the open app's header: right-click › Open in split view with … / Lock left / Lock right (that app moves to that
 *     side and is locked there), and a lock in each side's header (a ✕ on a side without a hide button of its own);
 *   - while a split shows, a click in the column opens that app (or AI chats) on the right side, the left staying put
 *     (James, 9 Dec 2026, issue 2661: "default to just swapping the right app, not the left app"); with Lock right
 *     on, on the left. Open on left / Open on right in its right-click menu pick a side outright.
 * A side is an app or AI chats. Two apps: the view's app panel on the left and its second-app slot (core/pane-layout.js
 * app2) on the right. AI chats and an app: the view's own chats-plus-app layout, the chats on their side
 * (html[data-app-rail-chats]). Desks has no Apps column to move: nothing here runs there. Reads the desks only
 * through window.__wux (desktop/desktop-boot.js) and the panes through WizCore.panes. */
(() => {
  'use strict';
  const KEY = 'wos.app-rail.state.v1', CHATS = 'wizard';
  const doc = document, root = doc.documentElement;
  const X = () => window.__wux || null;
  // on: the desktop shell and the AI apps view (the one view with an Apps column)
  // (Chats left, Apps right, wizard-os issue 1341, switch wizard/two-sidebars: the view's wide layout of before, no rail)
  // (a Look other than Classic worn, html[data-look] (core/looks.js): the split is Classic's, try-wizard issue 449: it
  // rests, kept for Classic, and what the Look opens shows alone)
  const looked = () => !!root.dataset.look;
  const on = () => { try { return root.dataset.shell === 'desktop' && root.dataset.layout === 'ai-apps' && !(root.dataset.tweaks || '').split(' ').includes('wizard/two-sidebars') && !looked() && !!X()?.arrange; } catch (_) { return false; } };
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) {} };
  let state = read();   // { alock: 'left' | 'right' | null, aad2: a split was made here, chats: AI chats' side of a split, tip: true once shown, rest: a split put away for a look at AI Chats or Home }
  const keep = patch => { state = { ...state, ...patch }; write(state); };
  // (the side last used no longer picks where a new app goes, issue 2661: its old record goes)
  if ('alast' in state) { delete state.alast; write(state); }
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

  /* ---------- the split, in the AI apps view (wizard-ux issues 2257 and 2297) ----------
   * One app at a time (James, 1 Dec 2026: "it's one app at a time. And then I guess it's just right click and add to
   * right split"): in a wide window the view shows one thing, an app or AI chats (layouts/ai-apps/desktop.js railOne).
   * A split has two sides, each an app or AI chats:
   *   - two apps: the view's app panel on the left and its second app (WizCore.panes app2) on the right (their
   *     placements carry data-aad-role app / app2);
   *   - AI chats and an app: the view's own chats-plus-app layout, the chats on their side (html[data-app-rail-chats]
   *     left | right) and the app as its panel; AI chats locked on the left is the chats-plus-app layout of before.
   * The lock is this module's own. */
  const P = () => window.WizCore?.panes || null;
  const roleNode = role => doc.querySelector(`#stage > .wsp[data-aad-role="${role}"]`);
  const roleId = role => { const n = roleNode(role), x = X(), d = n && x?.ws[Number(n.dataset.ws)]; return d ? idOf(x.wins[d.focus] || x.wins[d.wins[0]]) : ''; };
  const chatsSide = () => { const v = root.dataset.appRailChats; return v === 'left' || v === 'right' ? v : null; };
  // what shows: { left, right } (right '' with one thing on screen; AI chats alone is { left: CHATS })
  // (the narrower window's app bar shows one thing and no split: an AI chats side kept from the wide window is not one)
  const barNow = () => root.dataset.aadTabs === 'bar';
  // two apps in the other order (Swap sides, wizard-ux issue 3245): the second app on the left, the panel on the right
  // (their slots' order in the pane model, so a reload keeps it)
  const mirrored = () => { const m = P()?.get(), at = m?.slots ? m.slots.indexOf('app2') : -1; return at >= 0 && at < m.slots.indexOf('app'); };
  function aSides() {
    const panel = roleId('app'), cs = barNow() ? null : chatsSide();
    if (cs && panel) return cs === 'left' ? { left: CHATS, right: panel } : { left: panel, right: CHATS };
    const second = panel ? roleId('app2') : '';
    return second && mirrored() ? { left: second, right: panel } : { left: panel || CHATS, right: second };
  }
  const aSplit = () => { const s0 = aSides(); return s0.left && s0.right ? s0 : null; };
  const aLock = () => aSplit() && ['left', 'right'].includes(state.alock) ? state.alock : null;
  // where a click in the Apps column puts a new app: the right side, the left when the right is locked (issue 2661)
  const aNext = () => aLock() === 'right' ? 'left' : 'right';
  const toast = (t, ms = 1800) => X()?.toast?.('◫', t, ms);
  // the view lays itself out again (its one-app layout comes or goes with AI chats as a side: desktop.js oneCheck)
  const relayout = () => dispatchEvent(new Event('resize'));
  // AI chats as a side of the split: 'left' | 'right' | null (kept, so a reload keeps it)
  let settling = 0;
  function setChats(side) {
    if ((chatsSide() || null) === (side || null)) return;
    if (side) root.dataset.appRailChats = side; else delete root.dataset.appRailChats;
    settling = Date.now() + 2500; keep({ chats: side || null }); relayout();
  }
  // the second app: id (its desk must be open), or none; first: on the left of the app panel
  function setSecond(id, first = false) {
    const p = P(); if (!p) return;
    const m = p.get();
    if (id) { p.set({ slots: m.slots.includes('app2') && mirrored() === first ? m.slots : ordered(m.slots, first), app2: id }); keep({ aad2: true }); }
    else if (m.app2 || m.slots.includes('app2')) { p.set({ app2: null, slots: m.slots.filter(s0 => s0 !== 'app2') }); keep({ aad2: false }); }
  }
  const ordered = (slots, first) => { const rest = slots.filter(s0 => s0 !== 'app2'), at = first ? rest.indexOf('app') : -1; return at < 0 ? [...rest, 'app2'] : [...rest.slice(0, at), 'app2', ...rest.slice(at)]; };
  // id as the app panel (the stock opener: the view shows it as its panel, its desk opened when it isn't)
  function aShow(id) { const a = appFor(id); if (!a) return false; return X().openApp(a) !== false; }
  // when the app's desk is open (an app's first run may take a moment), then fn
  function whenOpen(id, fn, tries = 0) { if (winOf(id)) fn(); else if (tries < 150) setTimeout(() => whenOpen(id, fn, tries + 1), 200); }
  // AI chats alone: the view's own AI chats row in the Apps column (its one-app layout hides the app, which keeps running)
  let selfClick = false;
  function chatsAlone() {
    const row = doc.querySelector('.aad-vt .aad-vchats');
    if (row) { selfClick = true; try { row.click(); } finally { selfClick = false; } return true; }
    (roleNode('app')?.querySelector('.aad-px') || doc.querySelector('.aad-ptop:not([hidden]) .aad-px'))?.click(); return true;
  }
  /* An app of the split was closed for good, whichever way (its right-click menu's Close, the column's ✕, a middle click,
   * ⌥W, a removed app): the side that is left shows alone, as after its Hide (wizard-ux issue 3311). seen: the split last
   * on screen, { left, right, live }; not live while something else shows (a worn Look, the narrow window's one app): a
   * close then only ends the split, and what shows stays. */
  let seen = null;
  function closedSide() {
    if (state.rest && [state.rest.app, state.rest.was.app2].some(id => id && !winOf(id))) keep({ rest: null });
    if (seen) {
      const stays = [seen.left, seen.right].filter(id => id === CHATS || winOf(id));
      if (stays.length < 2) {
        const { live } = seen; seen = null; dropWidth();
        if (live && stays.length) show(stays[0], ''); else { setSecond(null); setChats(null); if (state.alock) keep({ alock: null }); }
        return;
      }
    }
    const now = barNow() ? null : aSplit();
    if (now) seen = { ...now, live: true }; else if (seen) seen.live = false;
  }
  // show left and right (right '' = one thing on screen); either may be AI chats
  function show(left, right) {
    const now = aSides();
    if (state.rest) keep({ rest: null });
    if (!right) {
      seen = null;
      setSecond(null); setChats(null); if (state.alock) keep({ alock: null });   // (a new split starts unlocked)
      if (left === CHATS) return chatsAlone();
      return now.left === left && !now.right ? true : aShow(left);
    }
    if (left === CHATS || right === CHATS) {
      const app = left === CHATS ? right : left;
      setSecond(null); setChats(left === CHATS ? 'left' : 'right');
      if (roleId('app') !== app) aShow(app); else X().arrange?.(() => {});
      return true;
    }
    setChats(null); dropWidth();
    if (now.left === left && now.right === right) return true;
    // (sides swapped, issue 3245: the app that stays keeps its place in the view, only the other one changes)
    const flip = mirrored() && (now.left === left || now.right === right), [panel, second] = flip ? [right, left] : [left, right];
    setSecond(second, flip);
    if (!winOf(second)) { aShow(second); whenOpen(second, () => setTimeout(() => aShow(panel), 120)); }
    else if (roleId('app') !== panel) aShow(panel);
    else X().arrange?.(() => {});
    return true;
  }
  /* The app panel is hidden with nothing taking its place (Home, ⌥H; a hide in the narrow window, where the split rests):
   * the split goes too, or its second app is left on screen alone (wizard-ux issues 3323 and 3327). What it was is
   * handed back for bringBack (null: no split). */
  function putAway() {
    const m = P()?.get(), app2 = m?.slots.includes('app2') ? m.app2 : null, chats = chatsSide();
    if (!app2 && !chats) return null;
    const was = { app2, chats, first: mirrored(), alock: state.alock || null, width: state.width || null };
    seen = null; setSecond(null); setChats(null); keep({ alock: null, width: null });
    return was;
  }
  // that split again, around the app panel the view opens now; not when its second app was closed meanwhile
  function bringBack(was) {
    if (!was || (was.app2 && !winOf(was.app2))) return false;
    setSecond(was.app2, was.first); setChats(was.chats); keep({ alock: was.alock, width: was.width });
    return true;
  }
  /* A look at AI Chats or Home from the narrow window's bar does not end the split (wizard-ux issue 3332): what putAway
   * handed back rests here (kept, so a reload keeps it) and comes back with the next app opened in the narrow window, as
   * if he had never looked. Widened meanwhile, nothing sits in half a window (issue 3327) and only the app that was in
   * front brings it back. One of its apps closed (closedSide) or a new split (show) ends it. */
  function rest(app, was) { if (was && barNow()) keep({ rest: { app, was } }); }
  function opened(id) {
    const r = state.rest; if (!r) return false;
    keep({ rest: null });
    if (!(barNow() || id === r.app) || !bringBack(r.was)) return false;
    // (known again before it is on screen: one of the two closed in the narrow window still ends it, closedSide)
    const o = r.was.app2 || CHATS, first = r.was.app2 ? r.was.first : r.was.chats === 'left';
    seen = { left: first ? o : id, right: first ? id : o, live: false };
    return true;
  }
  // id on a side (the other side keeps what it shows; id already on the other side swaps them)
  function place(id, side) {
    const { left, right } = aSides();
    if (!right) { if (id === left) return true; if (side === 'left') show(id, left); else show(left, id); }
    else if (side === 'left') { if (id === left) return true; show(id, id === right ? left : right); }
    else { if (id === right) return true; show(id === left ? right : left, id); }
    return true;
  }
  function openSplit(id) {
    const { left } = aSides();
    if (id === left) { toast('Pick another app to show beside it'); return false; }
    const ok = place(id, 'right');
    if (ok && !state.tip) { keep({ tip: true }); toast('Tip: new apps open on the right. Lock right to keep it.', 6000); }
    return ok;
  }
  /* (wizard-ux issue 3341) An app picked in the column while AI chats is
   * the one thing showing keeps AI chats, on the left. Only the split is made ready here; the column then opens the app
   * by its own path (layouts/ai-apps/desktop.js keepChats), which lands on the right. false: nothing done, the app replaces AI chats. */
  function beside(id) {
    if (barNow() || !id || id === CHATS || !appFor(id) || roleNode('app')) return false;
    // (AI chats' own split with this app, resting since the narrow window, comes back as it was: opened, issue 3332)
    if (state.rest?.app === id && state.rest.was.chats) return false;
    if (state.rest || state.alock) keep({ rest: null, alock: null });
    dropWidth(); setSecond(null); setChats('left');
    return true;
  }
  // a click on an app (or AI chats) in the Apps column while a split shows: on screen already, its side gets the
  // keyboard and nothing moves; otherwise it goes on the right (the left with Lock right on)
  function pick(id) {
    const sp = aSplit();
    if (!sp) return id === CHATS ? chatsAlone() : aShow(id);
    if (id === sp.left || id === sp.right) { focusSide(id); return true; }
    return place(id, aNext());
  }
  // the keyboard into the side showing id: its app's frame, or AI chats' message box
  function focusSide(id) {
    const n = id === CHATS ? doc.querySelector('#stage > .wsp[data-aad-role="chat"]') || doc.querySelector('.aad-side')
      : roleNode(id === roleId('app') ? 'app' : 'app2');
    const f = n?.querySelector('iframe, textarea, [contenteditable="true"]');
    try { f?.focus({ preventScroll: true }); } catch (_) {}
  }
  function setLock(side) { if (!aSplit()) return false; keep({ alock: aLock() === side ? null : side }); return true; }
  // ✕ on a side: the other side stays, alone
  function close(side) {
    const sp = aSplit(); if (!sp) return false;
    keep({ alock: null }); show(side === 'left' ? sp.right : sp.left, '');
    return true;
  }
  // (the owner's own ✕: a new split starts with the usual widths; Full screen keeps them for its way back)
  const closeSide = side => { const ok = close(side); if (ok) dropWidth(); return ok; };

  /* ---------- Swap sides (wizard-ux issue 3245, on for everyone) ----------
   * The two open sides trade places and nothing is opened again, so each app keeps its page, scroll, draft and
   * keyboard and the one in front stays in front. Two apps: only their order in the pane model changes. AI chats and an
   * app: the chats take the other side and the two trade widths, so the divider stays where it is; that width is kept
   * here ({ side: AI chats' side, app: the app's width, was: its width before }) and the view reads it (width() below,
   * layouts/ai-apps/desktop-sizes.js). The lock goes with its app. */
  const dropWidth = () => { if (state.width) keep({ width: null }); };
  /** the app's width beside AI chats after a swap, or null (the view's own width) */
  const width = () => { const w = state.width; return w && Number(w.app) > 0 && on() && !barNow() && chatsSide() === w.side ? Number(w.app) : null; };
  const setWidth = px => { if (width() != null) keep({ width: px == null ? null : { ...state.width, app: Math.round(px), was: null } }); };
  const paneVar = name => parseFloat(root.style.getPropertyValue('--aad-pane-' + name)) || 0;
  /* The chat's words re-wrap at its new width: the line being read stays at its height (a thread at its end stays there,
   * core/chat-power.js). The first paragraph that starts in view is held; a swap back holds the same one. */
  let eye = null;
  function holdWords() {
    const box = [...doc.querySelectorAll('#stage > .wsp[data-aad-role="chat"] .ch-msgs')].find(n => n.getClientRects().length && n.scrollHeight > n.clientHeight);
    if (!box || box.closest('[data-incog-thread]') || box.scrollHeight - box.scrollTop - box.clientHeight < 80) return () => {};
    const top = n => n.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (!eye?.n.isConnected || !box.contains(eye.n) || Math.abs(top(eye.n) - eye.at) > 2) {
      let n = null;
      for (const e of box.querySelectorAll('[data-morph-key], [data-morph-key] :is(p, li, h1, h2, h3, h4, pre, tr)')) { if (!e.getClientRects().length) continue; n = e; if (top(e) >= 0) break; }
      eye = n && { n, at: top(n) };
    }
    return () => {
      if (!eye?.n.isConnected) return;
      const by = top(eye.n) - eye.at; if (Math.abs(by) >= 1) box.scrollTop += by;
      // (kept as his reading place, so the thread's own layout rule holds it from here)
      X().chats?.PW?.landAt?.(box.closest('[data-chats]')?.dataset.chats, eye.n.closest('[data-morph-key]'));
    };
  }
  function swap() {
    const sp = aSplit(); if (!sp) return false;
    const lock = aLock(); if (lock) keep({ alock: other(lock) });
    const cs = chatsSide();
    if (cs && !barNow()) {
      const now = paneVar('app-width'), next = Math.round((innerWidth || 0) - paneVar('dock-width') - now), side = other(cs), w = state.width;
      // (swapped back with nothing resized in between: the view's own width again; also when the app had given up room for
      // the docked chats list, wizard-ux issue 3306)
      if (width() != null && w.was != null && (Math.abs(w.was - next) <= 1 || now < w.app - 1)) dropWidth();
      else if (now > 0 && next > 0) keep({ width: { side, app: next, was: now } });
      const words = holdWords();
      setChats(side); X().arrange?.(() => {}); words();
      return true;
    }
    const p = P(), m = p.get();
    p.set({ slots: ordered(m.slots, !mirrored()) });
    return true;
  }
  // id, an app of the split, on a side and locked there (on the other side: the two trade places first, nothing reloads)
  function lockAt(id, side) {
    const sp = aSplit(); if (!sp || (sp.left !== id && sp.right !== id)) return false;
    if (sp[side] !== id) swap();
    keep({ alock: side }); return true;
  }
  const split = () => { const sp = aSplit(); return sp ? { ...sp, lock: aLock(), next: aNext() } : null; };
  // a side's header: AI chats' sidebar header, the app panel's (its hide button closes that side), the second app's
  function headOf(side) {
    const sp = aSplit(), id = sp?.[side]; if (!id) return null;
    if (id === CHATS) return doc.querySelector('.aad-side .aad-sh');
    return id === roleId('app') ? roleNode('app')?.querySelector(':scope > .aad-ptop') : roleNode('app2')?.querySelector(':scope > .aad-stop');
  }
  const heads = () => aSplit() ? [['left', headOf('left')], ['right', headOf('right')]] : [];
  function sideOfNode(n) {
    const sp = aSplit(); if (!sp || !n?.closest) return null;
    const at = id => sp.left === id ? 'left' : sp.right === id ? 'right' : null;
    if (n.closest('.aad-side, #stage > .wsp[data-aad-role="chat"]')) return at(CHATS);
    const r = n.closest('#stage > .wsp[data-aad-role]')?.dataset.aadRole;
    return r === 'app' ? at(roleId('app')) : r === 'app2' ? at(roleId('app2')) : null;
  }
  const after = fn => (...a) => { const r = fn(...a); paint(); return r; };

  /* ---------- the pane headers' locks ---------- */
  const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';
  const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  // The lock in each split side's header (a stand-in button in the header the view drew); a ✕ beside it on a side
  // that has no hide button of its own (the app panel's hide button closes its side).
  const HEADS = '#stage :is(.aad-ptop, .aad-stop), .aad-side .aad-sh';
  // (Chats left, Apps right, wizard-os issue 1341, switch wizard/two-sidebars: the AI apps view without the rail. Its
  // split, lock and AI chats side are left as they are, so the switch off brings them back; only the buttons go.)
  // (A Look worn rests the same way, try-wizard issue 449: AI chats' side comes off the page, not out of the saved state,
  // and comes back with Classic.)
  const resting = () => { try { return root.dataset.shell === 'desktop' && root.dataset.layout === 'ai-apps' && ((root.dataset.tweaks || '').split(' ').includes('wizard/two-sidebars') || looked()); } catch (_) { return false; } };
  function paint() {
    if (!on() && resting()) { if (seen) seen.live = false; for (const b of doc.querySelectorAll('[data-rail-lock], [data-rail-close]')) b.remove(); if (looked() && 'appRailChats' in root.dataset) { delete root.dataset.appRailChats; relayout(); } return; }
    if (!on()) { unmount(); return; }
    closedSide();
    const sp = split(), keepNodes = new Set();
    // (AI chats was a side, its app has gone: AI chats alone again, the view's one app at a time)
    if (chatsSide() && !barNow() && !roleId('app') && Date.now() > settling) { setChats(null); keep({ alock: null }); }
    for (const [side, bar] of heads().filter(h => h[1])) {
      const locked = sp?.lock === side, word = `${locked ? 'Unlock' : 'Lock'} ${side}`;
      const hide = bar.querySelector(':scope > .aad-px'), at = hide || bar.querySelector(':scope > .aad-tog');
      let b = bar.querySelector(':scope > [data-rail-lock]');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'ar-lock'; bar.insertBefore(b, at); }
      keepNodes.add(b);
      if (b.dataset.railLock !== side || b.getAttribute('aria-pressed') !== String(locked)) {
        b.dataset.railLock = side; b.setAttribute('aria-pressed', String(locked)); b.setAttribute('aria-label', word); b.title = locked ? `Locked: app clicks open on the ${other(side)}. Click to unlock` : `${word}: keep this side while app clicks open on the ${other(side)}`;
        b.innerHTML = locked ? LOCK_SVG : OPEN_SVG;
      }
      if (!hide) {
        let c = bar.querySelector(':scope > [data-rail-close]');
        if (!c) { c = doc.createElement('button'); c.type = 'button'; c.className = 'ar-lock ar-close'; c.setAttribute('aria-label', 'Close this side'); c.title = 'Close this side: one app again'; c.innerHTML = X_SVG; bar.insertBefore(c, at); }
        c.dataset.railClose = side;
        keepNodes.add(c);
      }
    }
    for (const b of doc.querySelectorAll('[data-rail-lock], [data-rail-close]')) if (!keepNodes.has(b)) b.remove();
  }
  function unmount() {
    for (const b of doc.querySelectorAll('[data-rail-lock], [data-rail-close]')) b.remove();
    seen = null;
    // a split made here goes when the AI apps view does (another view keeps one app panel)
    if (state.aad2) setSecond(null);
    if (state.alock) keep({ alock: null });
    if (state.rest) keep({ rest: null });
    if ('appRailChats' in root.dataset) { delete root.dataset.appRailChats; keep({ chats: null }); relayout(); }
  }

  /* ---------- menus ---------- */
  // The split-view entries the Apps column's own right-click menu adds for id, an app or AI chats
  // (layouts/ai-apps/desktop-appmenu.js openAppMenu), as { key, label, icon, run }: Open in split view whenever id is
  // not what shows; in a split, Open on left / right and the locks. None outside the AI apps view.
  // (the narrower window's one-app layout, where the column is the bottom app bar, shows no split: none there)
  const oneApp = barNow;
  function columnActs(id) {
    if (!on() || oneApp() || !id || (id !== CHATS && !appFor(id))) return [];
    const sp = split(), acts = [];
    if (!sp) { const { left } = aSides(); if (left !== id) acts.push({ key: 'split', label: 'Open in split view', icon: 'side', run: () => openSplit(id) }); }
    else {
      if (sp.left !== id) acts.push({ key: 'split-left', label: 'Open on left', icon: 'side', run: () => { if (sp.lock === 'left') setLock('left'); place(id, 'left'); } });
      if (sp.right !== id) acts.push({ key: 'split-right', label: 'Open on right', icon: 'side', run: () => { if (sp.lock === 'right') setLock('right'); place(id, 'right'); } });
      // Lock left / right: id on that side (moved over from the other side, if there) and that side locked, in one step
      // (wizard-ux issue 3236, Robert: "it should open this on the left and lock it to the left"); Unlock only unlocks.
      // (A side's own header lock keeps locking the side as it is: [data-rail-lock]; the header's menu: headerMenu.)
      for (const side of ['left', 'right']) acts.push(sp.lock === side
        ? { key: 'lock-' + side, label: `Unlock ${side}`, icon: 'lock', run: () => setLock(side) }
        : { key: 'lock-' + side, label: `Lock ${side}`, icon: 'lock', run: () => { place(id, side); keep({ alock: side }); return true; } });
    }
    return acts.map(a => ({ ...a, run: after(a.run) }));
  }
  // a side's header: show another app (or AI chats) beside it (the open apps, the last used first), and the locks
  function headerMenu(anchor, x0, y0, id) {
    const x = X(), sp = split(), lock = sp?.lock || null, a = appFor(id), name = id === CHATS ? 'AI Chats' : a?.name || id, acts = [];
    if (!sp) {
      const here = aSides().left, seen = new Set([here]), others = here === CHATS ? [] : [CHATS];
      seen.add(CHATS);
      for (const e of x.ws.slice().reverse()) for (const k of e?.wins || []) { const o = idOf(x.wins[k]); if (o && !seen.has(o)) { seen.add(o); others.push(o); } }
      for (const o of others.slice(0, 6)) acts.push({ label: `Open in split view with ${o === CHATS ? 'AI Chats' : appFor(o)?.name || o}`, action: after(() => openSplit(o)) });
      if (!others.length) acts.push({ label: 'Open in split view: right-click an app in the Apps column', action: () => { doc.querySelector('.aad-vt .aad-vtab')?.focus(); } });
    }
    // Lock left / right: the app this header belongs to on that side (the two trade places, as Swap sides does, when it is
    // on the other one) and locked there, in one step (wizard-ux issue 3283); Unlock only for the app that is locked.
    if (sp) for (const side of ['left', 'right']) acts.push(lock === side && sp[side] === id
      ? { label: `Unlock ${side}`, action: after(() => setLock(side)) }
      : { label: `Lock ${side}`, action: after(() => lockAt(id, side)) });
    window.WosContextMenu?.open({ anchor, x: x0, y: y0, label: name, items: acts });
  }

  /* ---------- input ---------- */
  // A click (or Enter / Space) on an app or AI chats in the Apps column while a split shows opens it on the right (the
  // left with Lock right on); with no split the column's own click runs, unchanged (one app at a time: it replaces what shows).
  // (A press that moved is the column's drag to reorder.)
  const ROWS = '.aad-vt :is(.aad-vtab, .aad-vchats)';
  let down = null;
  doc.addEventListener('pointerdown', e => { down = e.target.closest?.(ROWS) ? { x: e.clientX, y: e.clientY } : null; }, true);
  function columnPick(e, tab) {
    if (!on() || selfClick || !aSplit() || e.target.closest?.('.aad-vtx, .aad-np')) return;
    const id = tab.dataset.app; if (!id) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
    pick(id); paint();
  }
  doc.addEventListener('click', e => {
    if (!on()) return;
    const tab = e.target.closest?.(ROWS);
    if (tab) { const moved = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6; down = null; if (!moved) columnPick(e, tab); return; }
    const b = e.target.closest?.('[data-rail-lock]');
    if (b) { e.preventDefault(); e.stopPropagation(); setLock(b.dataset.railLock); paint(); return; }
    const c = e.target.closest?.('[data-rail-close]');
    if (c) { e.preventDefault(); e.stopPropagation(); closeSide(c.dataset.railClose); paint(); return; }
    // the view's hide button on the app panel's side of a split: that side closes, the other stays, alone
    const hide = e.target.closest?.('#stage > .wsp[data-aad-role="app"] .aad-px');
    const hs = hide && sideOfNode(hide);
    if (hs) { e.preventDefault(); e.stopPropagation(); closeSide(hs); paint(); }
  }, true);
  doc.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tab = e.target.closest?.(ROWS); if (tab && e.target === tab) columnPick(e, tab);
  }, true);
  doc.addEventListener('contextmenu', e => {
    if (!on()) return;
    const head = !oneApp() && e.target.closest?.('#stage > .wsp[data-aad-role] :is(.aad-ptop, .aad-stop)'); if (!head || e.target.closest('button')) return;
    const side = sideOfNode(head), s0 = aSides(), id = side === 'right' ? s0.right : side === 'left' ? s0.left : roleId('app'); if (!id) return;
    e.preventDefault(); headerMenu(head, e.clientX, e.clientY, id);
  }, true);
  /* The column slides out over the chats on hover (wizard-ux issue 2282, layouts/ai-apps/desktop.css). In a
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
    get state() { if (!on()) return null; const sp = split(); return { view: 'ai-apps', lock: sp?.lock || null, next: sp?.next || null, split: !!sp, front: aSides().left, left: sp?.left || null, right: sp?.right || null, chats: chatsSide(), tip: !!state.tip }; },
    columnActs,
    pick: id => on() && after(pick)(id), openSplit: id => on() && after(openSplit)(id),
    beside: id => on() && beside(id),
    // a chat the app id opened (its Reply), beside it; false in the narrow window (humanitylabs-org/tasks#9)
    withChats: id => on() && !barNow() && !!appFor(id) && after(show)(CHATS, id),
    openSide: (id, side) => on() && ['left', 'right'].includes(side) && !!aSplit() && after(place)(id, side),
    lock: side => on() && ['left', 'right'].includes(side) && after(setLock)(side),
    // the other side stays, alone (a side's ✕; the global title bar's one-app button, wizard-ux issue 3219)
    close: side => on() && ['left', 'right'].includes(side) && !!aSplit() && after(close)(side),
    // a side's app was closed for good (the header's ×, wizard-ux issue 3307): the side that is left, id, alone
    alone: id => on() && !!id && after(() => { dropWidth(); keep({ alock: null }); return show(id, ''); })(),
    // Home and back again, and the app panel hidden (wizard-ux issue 3323)
    putAway: () => on() ? after(putAway)() : null, bringBack: was => on() && after(bringBack)(was),
    // the split put away for a look at AI Chats or Home in the narrow window, and an app in front again (issue 3332)
    rest: (app, was) => { if (on()) rest(app, was); }, opened: id => on() && !!state.rest && after(opened)(id),
    // the title bar's Swap sides, and the app's width beside AI chats it leaves (null: the view's own; issue 3245)
    get swappable() { return on() && !!aSplit(); },
    swap: () => on() && after(swap)(),
    width, setWidth,
  });
  let queued = false;
  const soon = () => { if (queued) return; queued = true; (globalThis.requestAnimationFrame || setTimeout)(() => { queued = false; paint(); }); };
  let unsub = null, laid = '', restored = false, lookedWas = false;
  function wire() {
    if (on() && !unsub && window.WizDesktop?.host?.onChange) unsub = window.WizDesktop.host.onChange(soon);
    // the AI apps view lays its panes out again when it comes or goes
    const sig = `${on()}|${root.dataset.layout || ''}`;
    if (sig !== laid) { const first = !laid; laid = sig; if (!first && root.dataset.layout === 'ai-apps') setTimeout(() => dispatchEvent(new Event('resize')), 0); }
    // (AI chats was a side of the split before a reload: it is again, once the view shows the app beside it)
    // (and once a worn Look is gone: Classic's split as he left it, try-wizard issue 449)
    if (on() && (!restored || lookedWas)) { restored = true; if (['left', 'right'].includes(state.chats) && !chatsSide()) { root.dataset.appRailChats = state.chats; settling = Date.now() + 5000; relayout(); } }
    lookedWas = looked();
    under(); soon();
  }
  new MutationObserver(wire).observe(root, { attributes: true, attributeFilter: ['data-shell', 'data-layout', 'data-skin', 'data-tweaks', 'data-look'] });
  try { window.WizCore?.panes?.subscribe?.(soon); } catch (_) {}
  // (the desktop and the view come up after this file: the app list arriving and the view's first layout wire it up, so a
  // split kept from before a reload comes back once they are there)
  addEventListener('wizard:apps', wire);
  addEventListener('wos:tweak-choice', soon);
  addEventListener('resize', wire);   // (the window crossing the app bar's width: an AI chats side left without its app)
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', wire, { once: true }); else wire();
})();
