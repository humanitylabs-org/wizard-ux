/* Wizard UX desktop shell › the app rail (wizard-ux issues 2237 and 2257, switch wizard/app-rail, off by default).
 * While it is on (html[data-app-rail], set by core/experience.js) a collapsed column of app icons sits on the left edge:
 * AI chats first, then the pinned apps, the open ones and the rest in the apps column's order. Hovering it slides it
 * out over the content with the names (it never moves the app); a click switches the app in the main area. It never
 * changes the view the desktop wears (wizard-ux issue 2257, James: "it must only replace the apps column in the view
 * you already use"), so it drives whichever view is on:
 *   - AI apps (html[data-layout="ai-apps"]): it takes the open-apps column's place (layouts/ai-apps/desktop-panes.js
 *     reserves its strip on the left); a click shows the app as that view's app panel (the stock opener, __wux.openApp);
 *     split view is the view's own second-app slot (core/pane-layout.js app2): the app panel on the left, the second
 *     app on the right; ✕ / the hide button on a side leaves the other app.
 *   - Desks (and the views built on it): one app at a time, every app on a desk of its own (the stock desks, so its
 *     window, frame and Chats are the shell's own); split view is a desk holding two windows; ✕ on a pane closes it.
 * In both: right-click an app (in the rail or the open app's header) › Open in split view; Open on left / right replace
 * that side; plain clicks replace the side last used; Lock left / Lock right (also the lock in each pane's header) keeps
 * a side while every click opens in the other. Reads and writes the desks only through window.__wux
 * (desktop/desktop-boot.js) and the panes through WizCore.panes. With the switch off nothing here draws or listens to
 * anything that changes the desktop. */
(() => {
  'use strict';
  const SWITCH = 'wizard/app-rail', KEY = 'wos.app-rail.state.v1', CHATS = 'wizard';
  // The AI apps view's pins (layouts/ai-apps: api.storage 'pins'), shared, and its first-run pins.
  const PINS_KEY = 'wos.skin.ai-apps.pins', DEFAULT_PINS = ['music', 'mail', 'messenger', 'calendar', 'money'];
  const doc = document, root = doc.documentElement;
  const X = () => window.__wux || null;
  const on = () => { try { return root.dataset.shell === 'desktop' && 'appRail' in root.dataset && (root.dataset.tweaks || '').split(' ').includes(SWITCH) && !!X()?.arrange; } catch (_) { return false; } };
  // the AI apps view is on (its own app panel and second-app slot), else the desks are the rail's
  const aad = () => root.dataset.layout === 'ai-apps';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) {} };
  let state = read();   // { lock: { desk, side } | null, last: { desk, side } | null, tip: true once shown }
  const keep = patch => { state = { ...state, ...patch }; write(state); };
  const REG = () => window.WizCore?.apps?.('desktop') || { APP: {}, APPS: [] };
  const appFor = id => REG().APP[id] || null;

  /* ---------- the desks, as the rail sees them ---------- */
  // (Pages is the shell's own window, w.app 'pages', not a frame)
  const isOf = (w, id) => !!w && (id === CHATS ? w.app === 'chats' && !w.agent : id === 'pages' ? w.app === 'pages' : w.app === 'frame' && w.appId === id);
  const idOf = w => !w ? '' : w.app === 'chats' && !w.agent ? CHATS : w.app === 'pages' ? 'pages' : w.app === 'frame' ? w.appId || '' : '';
  const deskOf = wid => X().ws.findIndex(d => d.wins.includes(wid));
  function winOf(id) {
    const x = X(), here = x.ws[x.cur]?.wins.map(w => x.wins[w]).find(w => isOf(w, id));
    return here || Object.values(x.wins).find(w => isOf(w, id) && deskOf(w.id) >= 0) || null;
  }
  // The desk in front when it is split (exactly two windows) and shown (not Home).
  const splitDesk = () => { const x = X(), d = x.ws[x.cur]; return !x.homeOpen && d?.wins.length === 2 ? d : null; };
  const sideIndex = side => side === 'left' ? 0 : 1;
  const other = side => side === 'left' ? 'right' : 'left';
  const lockOf = d => d && state.lock?.desk === d.id && ['left', 'right'].includes(state.lock.side) ? state.lock.side : null;
  function lastSide(d) {
    if (state.last?.desk === d.id && ['left', 'right'].includes(state.last.side)) return state.last.side;
    const i = d.wins.indexOf(d.focus); return i === 0 ? 'left' : 'right';
  }
  const used = (d, side) => { if (d && side) keep({ last: { desk: d.id, side } }); };

  /* ---------- opening ---------- */
  // One app at a time: its own desk (the one it is on, or a fresh one).
  function single(id) {
    const x = X(), a = appFor(id); if (!a) return false;
    const w = winOf(id);
    if (w) {
      // a desk saved with three or more windows (from before the rail): the app stays, the others get desks of their own
      const e = x.ws[deskOf(w.id)];
      if (e && e.wins.length > 2) x.arrange(v => { for (const k of e.wins.filter(k => k !== w.id)) { const nd = x.freshDesk(); nd.wins = [k]; nd.focus = k; v.ws.push(nd); } e.wins = [w.id]; e.focus = w.id; e.mono = false; });
      x.focusWin(w.id); if (x.homeOpen) x.goWs(deskOf(w.id)); return true;
    }
    let t = x.cur;
    x.arrange(v => { if (v.ws[v.cur].wins.length) { v.ws.push(x.freshDesk()); t = v.ws.length - 1; } else t = v.cur; });
    const r = x.openApp(a, { ws: t });
    if (x.homeOpen) x.goWs(t);
    return r !== false;
  }
  // Put app id on one side of the split desk d (it opens there when it isn't open); the app that was there keeps
  // running on a desk of its own.
  function place(id, d, side) {
    const x = X(), a = appFor(id); if (!a || !d) return false;
    const si = sideIndex(side), w = winOf(id);
    if (w && d.wins.includes(w.id)) {
      if (d.wins.indexOf(w.id) !== si && !lockOf(d)) x.arrange(() => { d.wins.reverse(); d.focus = w.id; });   // Open on <the other side>: swap
      x.focusWin(w.id); used(d, d.wins.indexOf(w.id) === 0 ? 'left' : 'right'); return true;
    }
    if (w) { settle(d, w.id, si); used(d, side); x.focusWin(w.id); return true; }
    const before = new Set(Object.keys(x.wins));
    d.focus = d.wins[si === 0 ? 1 : 0];   // (newWin puts the new window beside the focused one; settle orders them)
    const r = x.openApp(a, { ws: X().ws.indexOf(d) });
    const fresh = () => Object.keys(X().wins).find(k => !before.has(k) && isOf(X().wins[k], id) && d.wins.includes(k));
    let tries = 0;
    (function fix() {
      const k = fresh();
      if (k) { settle(d, k, si); used(d, side); X().focusWin(k); return; }
      // (an app's first-run setup sheet opens it a moment later)
      if (++tries < 150 && X().ws.includes(d)) setTimeout(fix, 200);
    })();
    return r !== false;
  }
  // d keeps the window on the other side, takes wid at index si; whatever else was on d gets a desk of its own.
  function settle(d, wid, si) {
    const x = X();
    x.arrange(v => {
      const from = v.ws.findIndex(e => e !== d && e.wins.includes(wid));
      if (from >= 0) { const e = v.ws[from]; e.wins = e.wins.filter(k => k !== wid); if (e.focus === wid) e.focus = e.wins[0] || null; }
      const kept = d.wins.filter(k => k !== wid), stay = kept.length ? kept[si === 0 ? kept.length - 1 : 0] : null;
      const out = kept.filter(k => k !== stay);
      for (const k of out) { const nd = x.freshDesk(); nd.wins = [k]; nd.focus = k; v.ws.push(nd); }
      d.wins = stay ? (si === 0 ? [wid, stay] : [stay, wid]) : [wid]; d.focus = wid; d.mono = false;
      // an emptied desk (the moved app had it alone) goes, keeping the desk in front
      if (from >= 0 && !v.ws[from].wins.length && v.ws[from] !== d) { const front = v.ws[v.cur]; v.ws.splice(from, 1); v.cur = Math.max(0, v.ws.indexOf(front)); }
      v.cur = v.ws.indexOf(d);
    });
    if (x.homeOpen) x.goWs(x.ws.indexOf(d));
  }
  // Right-click › Open in split view: id beside the app in front, on the right.
  function dOpenSplit(id) {
    const x = X(), d = x.ws[x.cur];
    if (x.homeOpen || !d?.wins.length) return single(id);
    const front = d.wins.includes(d.focus) ? d.focus : d.wins[0];
    if (isOf(x.wins[front], id)) { x.toast('◫', 'Pick another app to show beside it', 1800); return false; }
    if (d.wins.length > 1) x.arrange(v => { for (const k of d.wins.filter(k => k !== front)) { const nd = x.freshDesk(); nd.wins = [k]; nd.focus = k; v.ws.push(nd); } d.wins = [front]; d.focus = front; v.cur = v.ws.indexOf(d); });
    const ok = place(id, d, 'right');
    if (ok && !state.tip) { keep({ tip: true }); x.toast('◫', 'Tip: right-click an app › Open in split view; lock a side to keep it while you switch the other.', 6000); }
    return ok;
  }
  // A plain rail click.
  function dPick(id) {
    const d = splitDesk(); if (!d) return single(id);
    const lock = lockOf(d), w = winOf(id);
    if (w && d.wins.includes(w.id)) { X().focusWin(w.id); if (!lock) used(d, d.wins.indexOf(w.id) === 0 ? 'left' : 'right'); return true; }
    return place(id, d, lock ? other(lock) : lastSide(d));
  }
  function dSetLock(side) {
    const d = splitDesk(); if (!d) return false;
    if (lockOf(d) === side) keep({ lock: null }); else keep({ lock: { desk: d.id, side } });
    return true;
  }

  /* ---------- the AI apps view (wizard-ux issue 2257) ----------
   * Its app panel is the left side and its second app (WizCore.panes app2) the right; both are desks the view shows
   * (their placements carry data-aad-role app / app2). The lock and the side last used are the rail's own. */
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
  function aPlace(id, side) {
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
  function aOpenSplit(id) {
    const { left } = aSides();
    if (!left) return aShow(id);
    if (id === left || id === CHATS) { toast('Pick another app to show beside it'); return false; }
    const ok = aPlace(id, 'right');
    if (ok && !state.tip) { keep({ tip: true }); toast('Tip: right-click an app › Open in split view; lock a side to keep it while you switch the other.', 6000); }
    return ok;
  }
  function aPick(id) {
    const sp = aSplit();
    if (!sp || id === CHATS) return id === CHATS ? aChats() : aShow(id);
    const lock = aLock();
    if (id === sp.left || id === sp.right) { if (!lock) keep({ alast: id === sp.left ? 'left' : 'right' }); return true; }
    return aPlace(id, lock ? other(lock) : aLast());
  }
  // ✕ on a side: the other app stays, alone
  function aClose(side) {
    const sp = aSplit(); if (!sp) return false;
    setSecond(null); if (side === 'left') aShow(sp.right);
    return true;
  }

  /* ---------- one face for both ---------- */
  const view = () => aad() ? {
    split: () => { const sp = aSplit(); return sp ? { ...sp, lock: aLock(), last: aLast() } : null; },
    shown: () => { const s0 = aSides(); return new Set(s0.left ? [s0.left, s0.right].filter(Boolean) : [CHATS]); },
    pick: aPick, openSplit: aOpenSplit, place: aPlace,
    setLock: side => { if (!aSplit()) return false; keep({ alock: aLock() === side ? null : side }); return true; },
    close: aClose,
    // the two panes' headers: the app panel's (its hide button closes that side) and the second app's
    heads: () => aSplit() ? [['left', roleNode('app')?.querySelector(':scope > .aad-ptop')], ['right', roleNode('app2')?.querySelector(':scope > .aad-stop')]] : [],
    sideOfNode: n => { const r = n?.closest?.('#stage > .wsp[data-aad-role]')?.dataset.aadRole; return r === 'app' ? 'left' : r === 'app2' ? 'right' : null; },
  } : {
    split: () => { const d = splitDesk(); if (!d) return null; const x = X(); return { left: idOf(x.wins[d.wins[0]]), right: idOf(x.wins[d.wins[1]]), lock: lockOf(d), last: lastSide(d) }; },
    shown: () => { const x = X(), d = x.ws[x.cur]; return new Set(x.homeOpen ? [] : (d?.wins || []).map(k => idOf(x.wins[k]))); },
    pick: dPick, openSplit: dOpenSplit, place: (id, side) => { const d = splitDesk(); return !!d && place(id, d, side); },
    setLock: dSetLock,
    close: side => { const d = splitDesk(); if (!d) return false; X().closeWin(d.wins[sideIndex(side)]); return true; },
    heads: () => { const d = splitDesk(); return d ? d.wins.map((wid, i) => [i === 0 ? 'left' : 'right', doc.querySelector(`#stage .win[data-win="${CSS.escape(wid)}"] > .wbar`)]) : []; },
    sideOfNode: n => { const d = splitDesk(), i = d ? d.wins.indexOf(n?.closest?.('#stage .win[data-win]')?.dataset.win) : -1; return i === 0 ? 'left' : i === 1 ? 'right' : null; },
  };
  const pick = id => { const r = view().pick(id); paint(); return r; };
  const openSplit = id => { const r = view().openSplit(id); paint(); return r; };
  const setLock = side => { const r = view().setLock(side); paint(); return r; };

  /* ---------- the rail ---------- */
  let rail = null;
  const icon = (a, id) => { try { if (window.WizSigil && a) return window.WizSigil.box('span', 'ar-ic', a); } catch (_) {} return `<span class="ar-ic">${esc(id === CHATS ? '◆' : (a?.name || id).slice(0, 1))}</span>`; };
  function pins(ids) {
    let v = null; try { v = JSON.parse(localStorage.getItem(PINS_KEY) || 'null'); } catch (_) {}
    const have = new Set(ids), seen = new Set();
    const list = Array.isArray(v) ? v : DEFAULT_PINS.map(n => have.has(n) ? n : 'wizard-' + n);
    return list.filter(id => typeof id === 'string' && have.has(id) && !seen.has(id) && seen.add(id));
  }
  function setPins(list) { try { localStorage.setItem(PINS_KEY, JSON.stringify(list)); } catch (_) {} paint(); }
  // AI chats, the pins, the open apps (desk order), then the rest in the picker's order.
  function items() {
    const x = X(), all = (x.apps?.() || []).filter(a => !a.agent && !a.connector && a.id !== CHATS), ids = all.map(a => a.id), P = pins(ids);
    const open = []; for (const d of x.ws) for (const k of d.wins) { const id = idOf(x.wins[k]); if (id && id !== CHATS && ids.includes(id) && !P.includes(id) && !open.includes(id)) open.push(id); }
    const rest = ids.filter(id => !P.includes(id) && !open.includes(id));
    return [{ id: CHATS, name: 'AI chats', group: 'chats' }, ...P.map(id => ({ id, group: 'pin' })), ...open.map(id => ({ id, group: 'open' })), ...rest.map(id => ({ id, group: 'rest' }))]
      .map(it => ({ ...it, name: it.name || all.find(a => a.id === it.id)?.name || appFor(it.id)?.name || it.id }));
  }
  function paint() {
    if (!on()) { unmount(); return; }
    const x = X(), V = view();
    if (!rail) {
      rail = doc.createElement('nav'); rail.id = 'appRail'; rail.className = 'app-rail'; rail.setAttribute('aria-label', 'Apps');
      rail.addEventListener('pointerdown', heldSide, true); rail.addEventListener('click', onClick); rail.addEventListener('contextmenu', onMenu); rail.addEventListener('keydown', onKey);
      doc.body.appendChild(rail);
    }
    const shown = V.shown(), sp = V.split(), lock = sp?.lock || null;
    const running = new Set(); for (const e of x.ws) for (const k of e.wins) running.add(idOf(x.wins[k]));
    const sideOfId = id => !sp ? '' : sp.left === id ? 'left' : sp.right === id ? 'right' : '';
    let prev = '', html = '';
    for (const it of items()) {
      if (prev && it.group !== prev && (prev === 'chats' || prev === 'pin')) html += '<i class="ar-sep" aria-hidden="true"></i>';
      prev = it.group;
      const cur = shown.has(it.id), side = sideOfId(it.id), locked = side && side === lock;
      html += `<button type="button" class="ar-app${cur ? ' is-on' : ''}${running.has(it.id) ? ' is-run' : ''}${it.group === 'pin' ? ' is-pin' : ''}" data-rail-app="${esc(it.id)}" title="${esc(it.name)}" aria-label="${esc(it.name)}${side ? `, open on the ${side}${locked ? ', locked' : ''}` : ''}"${cur ? ' aria-current="true"' : ''}>${icon(appFor(it.id), it.id)}<span class="ar-name">${esc(it.name)}</span>${side ? `<span class="ar-side" aria-hidden="true">${side === 'left' ? 'L' : 'R'}${locked ? ' 🔒' : ''}</span>` : ''}</button>`;
    }
    if (rail.dataset.html !== html) { rail.innerHTML = html; rail.dataset.html = html; }
    bars(V, sp);
  }
  const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';
  const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  // The lock in each split pane's header (a stand-in button in the header the shell or the view drew); in the AI apps
  // view the second app's header gets a ✕ too (the app panel's own hide button closes the left side).
  function bars(V = view(), sp = V.split()) {
    const heads = V.heads().filter(h => h[1]), keepNodes = new Set();
    for (const [side, bar] of heads) {
      const locked = sp?.lock === side, word = `${locked ? 'Unlock' : 'Lock'} ${side}`;
      let b = bar.querySelector(':scope > [data-rail-lock]');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'ar-lock'; bar.insertBefore(b, bar.querySelector(':scope > [data-wact="mono"], :scope > [data-wact="close"], :scope > .aad-px')); }
      keepNodes.add(b);
      if (b.dataset.railLock !== side || b.getAttribute('aria-pressed') !== String(locked)) {
        b.dataset.railLock = side; b.setAttribute('aria-pressed', String(locked)); b.setAttribute('aria-label', word); b.title = locked ? `Locked: rail clicks open on the ${other(side)}. Click to unlock` : `${word}: keep this side while rail clicks open on the ${other(side)}`;
        b.innerHTML = locked ? LOCK_SVG : OPEN_SVG;
      }
      if (aad() && side === 'right') {
        let c = bar.querySelector(':scope > [data-rail-close]');
        if (!c) { c = doc.createElement('button'); c.type = 'button'; c.className = 'ar-lock ar-close'; c.dataset.railClose = 'right'; c.setAttribute('aria-label', 'Close this side'); c.title = 'Close this side: one app again'; c.innerHTML = X_SVG; bar.appendChild(c); }
        keepNodes.add(c);
      }
    }
    for (const b of doc.querySelectorAll('#stage [data-rail-lock], #stage [data-rail-close]')) if (!keepNodes.has(b)) b.remove();
  }
  function unmount() {
    if (rail) { rail.remove(); rail = null; }
    for (const b of doc.querySelectorAll('[data-rail-lock], [data-rail-close]')) b.remove();
    // a split the rail made in the AI apps view goes with it (the view keeps one app panel, as before)
    if (state.aad2) setSecond(null);
  }

  /* ---------- menus and input ---------- */
  function menu(anchor, x0, y0, id, from) {
    const x = X(), V = view(), sp = V.split(), lock = sp?.lock || null, a = appFor(id), name = id === CHATS ? 'AI chats' : a?.name || id, acts = [];
    const canSide = !(aad() && id === CHATS);   // (AI chats is the AI apps view's own chat, never a side of its split)
    if (from === 'rail') {
      if (!sp) { acts.push({ label: 'Open', action: () => pick(id) }); if (canSide) acts.push({ label: 'Open in split view', action: () => openSplit(id) }); }
      else if (canSide) acts.push({ label: 'Open on left', action: () => { if (lock === 'left') V.setLock('left'); V.place(id, 'left'); paint(); } }, { label: 'Open on right', action: () => { if (lock === 'right') V.setLock('right'); V.place(id, 'right'); paint(); } });
      else acts.push({ label: 'Open', action: () => pick(id) });
    } else if (!sp) {
      // the open app's header: show another app beside it (the open apps, the last used first)
      const here = [...V.shown()][0], seen = new Set([here, ...(aad() ? [CHATS] : [])]), others = [];
      const d0 = x.ws[x.cur];
      for (const e of [...(aad() ? [] : [d0]), ...x.ws.slice().reverse()]) for (const k of e?.wins || []) { const o = idOf(x.wins[k]); if (o && !seen.has(o)) { seen.add(o); others.push(o); } }
      for (const o of others.slice(0, 6)) acts.push({ label: `Open in split view with ${o === CHATS ? 'AI chats' : appFor(o)?.name || o}`, action: () => openSplit(o) });
      if (!others.length) acts.push({ label: 'Open in split view: right-click an app in the rail', action: () => { rail?.querySelector('.ar-app')?.focus(); } });
    }
    if (sp) for (const side of ['left', 'right']) acts.push({ label: lock === side ? `Unlock ${side}` : `Lock ${side}`, action: () => setLock(side) });
    if (from === 'rail' && id !== CHATS && a) {
      const ids = (x.apps?.() || []).map(z => z.id), Pn = pins(ids);
      acts.push(Pn.includes(id) ? { label: 'Unpin', action: () => setPins(Pn.filter(z => z !== id)) } : { label: 'Pin', action: () => setPins([...Pn, id]) });
    }
    const w = winOf(id);
    if (w && from === 'rail' && id !== CHATS) acts.push({ label: 'Close', action: () => {
      // (a side of the AI apps view's split: the other app stays, alone, as the panel)
      const keepId = aad() && sp ? sp.left === id ? sp.right : sp.right === id ? sp.left : '' : '';
      if (keepId) setSecond(null);
      x.closeWin(w.id);
      if (keepId && keepId === sp.right) aShow(keepId);
      paint();
    } });
    window.WosContextMenu?.open({ anchor, x: x0, y: y0, label: name, items: acts });
  }
  function onClick(e) {
    const b = e.target.closest?.('[data-rail-app]'); if (!b) return;
    e.preventDefault(); pick(b.dataset.railApp);
  }
  function onMenu(e) {
    const b = e.target.closest?.('[data-rail-app]'); if (!b) return;
    e.preventDefault(); menu(b, e.clientX, e.clientY, b.dataset.railApp, 'rail');
  }
  function onKey(e) {
    const b = e.target.closest?.('[data-rail-app]'); if (!b) return;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = b.getBoundingClientRect(); menu(b, r.right, r.top, b.dataset.railApp, 'rail'); return; }
    const all = [...rail.querySelectorAll('[data-rail-app]')], i = all.indexOf(b), j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (j != null && all[j]) { e.preventDefault(); all[j].focus(); }
  }
  // Headers: the lock (and ✕), and right-click › split view / lock. Panes: the side a person used last.
  doc.addEventListener('click', e => {
    if (!on()) return;
    const b = e.target.closest?.('#stage [data-rail-lock]');
    if (b) { e.preventDefault(); e.stopPropagation(); setLock(b.dataset.railLock); return; }
    const c = e.target.closest?.('#stage [data-rail-close]');
    if (c) { e.preventDefault(); e.stopPropagation(); view().close(c.dataset.railClose); paint(); return; }
    // the AI apps view's hide button on the left side of a split: that side closes, the right app stays, alone
    const hide = aad() && e.target.closest?.('#stage > .wsp[data-aad-role="app"] .aad-px');
    if (hide && aSplit()) { e.preventDefault(); e.stopPropagation(); aClose('left'); paint(); }
  }, true);
  doc.addEventListener('contextmenu', e => {
    if (!on()) return;
    if (aad()) {
      const head = e.target.closest?.('#stage > .wsp[data-aad-role] :is(.aad-ptop, .aad-stop)'); if (!head || e.target.closest('button')) return;
      const side = view().sideOfNode(head), sp = aSides(), id = side === 'right' ? sp.right : sp.left; if (!id) return;
      e.preventDefault(); menu(head, e.clientX, e.clientY, id, 'header'); return;
    }
    const bar = e.target.closest?.('#stage .win > .wbar'); if (!bar || e.target.closest('button')) return;
    const w = X().wins[bar.parentElement.dataset.win]; if (!w || deskOf(w.id) !== X().cur) return;
    e.preventDefault(); menu(bar, e.clientX, e.clientY, idOf(w), 'header');
  }, true);
  const usedPane = e => {
    if (!on() || (e.type === 'focusin' && aad() && Date.now() < quiet)) return; const V = view(), sp = V.split(); if (!sp || sp.lock) return;
    const side = V.sideOfNode(e.target); if (!side) return;
    if (aad()) { if (state.alast !== side) keep({ alast: side }); } else used(splitDesk(), side);
  };
  doc.addEventListener('pointerdown', usedPane, true); doc.addEventListener('focusin', usedPane, true);
  /* An app's own page is a frame: a click in it reaches this page only as the keyboard moving into that frame, and from
   * one frame into another not even as an event. So while a split shows, the frame holding the keyboard is looked at
   * now and then, and when the rail is pressed (before the rail takes the keyboard). */
  let seen = null;
  function heldSide() {
    if (!on()) return;
    // (the frame whose page has the keyboard: a same-origin app's own answer first, the page's active frame otherwise)
    let n = null;
    for (const f of doc.querySelectorAll('#stage iframe')) { try { if (f.contentDocument?.hasFocus?.()) { n = f; break; } } catch (_) {} }
    n = n || doc.activeElement;
    if (n === seen) return; seen = n;
    if (n?.tagName === 'IFRAME' && !(aad() && Date.now() < quiet)) usedPane({ target: n, type: 'frame' });
  }
  let watch = 0;

  /* ---------- wiring ---------- */
  window.WosAppRail = Object.freeze({
    // desktop/desktop-windows.js newWin: with the rail on Desks an open with no desk named gets a desk of its own (the
    // AI apps view places its own apps)
    ownDesk: () => on() && !aad(),
    get state() { if (!on()) return null; const sp = view().split(); return { view: aad() ? 'ai-apps' : 'desks', lock: sp?.lock || null, last: sp?.last || null, split: !!sp, left: sp?.left || null, right: sp?.right || null, tip: !!state.tip }; },
    pick: id => on() && pick(id), openSplit: id => on() && openSplit(id),
    openSide: (id, side) => on() && ['left', 'right'].includes(side) && !!view().split() && view().place(id, side),
    lock: side => on() && ['left', 'right'].includes(side) && setLock(side),
  });
  let queued = false;
  const soon = () => { if (queued) return; queued = true; (globalThis.requestAnimationFrame || setTimeout)(() => { queued = false; paint(); }); };
  let unsub = null, laid = '';
  function wire() {
    if (on() && !unsub && window.WizDesktop?.host?.onChange) unsub = window.WizDesktop.host.onChange(soon);
    if (on() && !watch) watch = setInterval(heldSide, 400); else if (!on() && watch) { clearInterval(watch); watch = 0; }
    // the AI apps view lays its panes out again when the rail comes or goes (its strip in the apps column's place)
    const sig = `${on()}|${root.dataset.layout || ''}`;
    if (sig !== laid) { const first = !laid; laid = sig; if (!first && aad()) setTimeout(() => dispatchEvent(new Event('resize')), 0); }
    soon();
  }
  new MutationObserver(wire).observe(root, { attributes: true, attributeFilter: ['data-tweaks', 'data-app-rail', 'data-shell', 'data-layout'] });
  try { window.WizCore?.panes?.subscribe?.(soon); } catch (_) {}
  addEventListener('wizard:apps', soon);
  addEventListener('wos:tweak-choice', soon);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', wire, { once: true }); else wire();
})();
