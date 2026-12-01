/* Wizard UX desktop shell › the app rail (wizard-ux issue 2237, switch wizard/app-rail, off by default).
 * While it is on (html[data-app-rail], set by core/experience.js, which also makes the desktop wear Desks) a collapsed
 * column of app icons sits on the left edge: AI chats first, then the pinned apps, the open ones and the rest in the
 * apps column's order. Hovering it slides it out over the content with the names (it never moves the app); a click
 * switches the main area to that app, one app at a time: every app lives on a desk of its own (the stock desks, so its
 * window, frame and Chats are the shell's own). Split view is a desk holding two windows: right-click an app (in the
 * rail or the open app's header) › Open in split view; Open on left / right replace that side; plain clicks replace
 * the side last used; Lock left / Lock right (also the lock in each pane's header) keeps a side while every click opens
 * in the other. ✕ on a pane closes it and leaves one app. Reads and writes the desks only through window.__wux
 * (desktop/desktop-boot.js). With the switch off nothing here draws or listens to anything that changes the desktop. */
(() => {
  'use strict';
  const SWITCH = 'wizard/app-rail', KEY = 'wos.app-rail.state.v1', CHATS = 'wizard';
  // The AI apps view's pins (layouts/ai-apps: api.storage 'pins'), shared, and its first-run pins.
  const PINS_KEY = 'wos.skin.ai-apps.pins', DEFAULT_PINS = ['music', 'mail', 'messenger', 'calendar', 'money'];
  const doc = document, root = doc.documentElement;
  const X = () => window.__wux || null;
  const on = () => { try { return root.dataset.shell === 'desktop' && 'appRail' in root.dataset && (root.dataset.tweaks || '').split(' ').includes(SWITCH) && !!X()?.arrange; } catch (_) { return false; } };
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
  function openSplit(id) {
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
  function pick(id) {
    const d = splitDesk(); if (!d) return single(id);
    const lock = lockOf(d), w = winOf(id);
    if (w && d.wins.includes(w.id)) { X().focusWin(w.id); if (!lock) used(d, d.wins.indexOf(w.id) === 0 ? 'left' : 'right'); return true; }
    return place(id, d, lock ? other(lock) : lastSide(d));
  }
  function setLock(side) {
    const d = splitDesk(); if (!d) return false;
    if (lockOf(d) === side) keep({ lock: null }); else keep({ lock: { desk: d.id, side } });
    paint(); return true;
  }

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
    const x = X();
    if (!rail) {
      rail = doc.createElement('nav'); rail.id = 'appRail'; rail.className = 'app-rail'; rail.setAttribute('aria-label', 'Apps');
      rail.addEventListener('click', onClick); rail.addEventListener('contextmenu', onMenu); rail.addEventListener('keydown', onKey);
      doc.body.appendChild(rail);
    }
    const d = x.ws[x.cur], shown = new Set(x.homeOpen ? [] : (d?.wins || []).map(k => idOf(x.wins[k])));
    const running = new Set(); for (const e of x.ws) for (const k of e.wins) running.add(idOf(x.wins[k]));
    const sd = splitDesk(), lock = lockOf(sd), sideOfId = id => { if (!sd) return ''; const i = sd.wins.findIndex(k => isOf(x.wins[k], id)); return i < 0 ? '' : i === 0 ? 'left' : 'right'; };
    let prev = '', html = '';
    for (const it of items()) {
      if (prev && it.group !== prev && (prev === 'chats' || prev === 'pin')) html += '<i class="ar-sep" aria-hidden="true"></i>';
      prev = it.group;
      const cur = shown.has(it.id), side = sideOfId(it.id), locked = side && side === lock;
      html += `<button type="button" class="ar-app${cur ? ' is-on' : ''}${running.has(it.id) ? ' is-run' : ''}${it.group === 'pin' ? ' is-pin' : ''}" data-rail-app="${esc(it.id)}" title="${esc(it.name)}" aria-label="${esc(it.name)}${side ? `, open on the ${side}${locked ? ', locked' : ''}` : ''}"${cur ? ' aria-current="true"' : ''}>${icon(appFor(it.id), it.id)}<span class="ar-name">${esc(it.name)}</span>${side ? `<span class="ar-side" aria-hidden="true">${side === 'left' ? 'L' : 'R'}${locked ? ' 🔒' : ''}</span>` : ''}</button>`;
    }
    if (rail.dataset.html !== html) { rail.innerHTML = html; rail.dataset.html = html; }
    bars();
  }
  // The lock in each split pane's header (a stand-in button in the title bar the shell drew).
  function bars() {
    const x = X(), sd = splitDesk(), lock = lockOf(sd);
    for (const b of doc.querySelectorAll('#stage .wbar > [data-rail-lock]')) {
      const wid = b.closest('.win')?.dataset.win; if (!sd || !sd.wins.includes(wid)) b.remove();
    }
    if (!sd) return;
    sd.wins.forEach((wid, i) => {
      const bar = doc.querySelector(`#stage .win[data-win="${CSS.escape(wid)}"] > .wbar`); if (!bar) return;
      const side = i === 0 ? 'left' : 'right', locked = lock === side, word = `${locked ? 'Unlock' : 'Lock'} ${side}`;
      let b = bar.querySelector(':scope > [data-rail-lock]');
      if (!b) { b = doc.createElement('button'); b.type = 'button'; b.className = 'ar-lock'; bar.insertBefore(b, bar.querySelector(':scope > [data-wact="mono"], :scope > [data-wact="close"]')); }
      if (b.dataset.railLock !== side || b.getAttribute('aria-pressed') !== String(locked)) {
        b.dataset.railLock = side; b.setAttribute('aria-pressed', String(locked)); b.setAttribute('aria-label', word); b.title = locked ? `Locked: rail clicks open on the ${other(side)}. Click to unlock` : `${word}: keep this side while rail clicks open on the ${other(side)}`;
        b.innerHTML = locked ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';
      }
    });
  }
  function unmount() {
    if (rail) { rail.remove(); rail = null; }
    for (const b of doc.querySelectorAll('[data-rail-lock]')) b.remove();
  }

  /* ---------- menus and input ---------- */
  function menu(anchor, x0, y0, id, from) {
    const x = X(), d = splitDesk(), lock = lockOf(d), a = appFor(id), name = id === CHATS ? 'AI chats' : a?.name || id, acts = [];
    if (from === 'rail') {
      if (!d) acts.push({ label: 'Open', action: () => pick(id) }, { label: 'Open in split view', action: () => openSplit(id) });
      else acts.push({ label: 'Open on left', action: () => { if (lock === 'left') keep({ lock: null }); place(id, d, 'left'); paint(); } }, { label: 'Open on right', action: () => { if (lock === 'right') keep({ lock: null }); place(id, d, 'right'); paint(); } });
    } else if (!d) {
      // the open app's header: show another app beside it (the apps open on other desks, the last used first)
      const front = x.ws[x.cur]?.focus, seen = new Set([idOf(x.wins[front])]), others = [];
      for (const e of [x.ws[x.cur], ...x.ws.slice().reverse()]) for (const k of e?.wins || []) { const o = idOf(x.wins[k]); if (o && !seen.has(o)) { seen.add(o); others.push(o); } }
      for (const o of others.slice(0, 6)) acts.push({ label: `Open in split view with ${o === CHATS ? 'AI chats' : appFor(o)?.name || o}`, action: () => openSplit(o) });
      if (!others.length) acts.push({ label: 'Open in split view: right-click an app in the rail', action: () => { rail?.querySelector('.ar-app')?.focus(); } });
    }
    if (d) for (const side of ['left', 'right']) acts.push({ label: lock === side ? `Unlock ${side}` : `Lock ${side}`, action: () => setLock(side) });
    if (from === 'rail' && id !== CHATS && a) {
      const ids = (x.apps?.() || []).map(z => z.id), P = pins(ids);
      acts.push(P.includes(id) ? { label: 'Unpin', action: () => setPins(P.filter(z => z !== id)) } : { label: 'Pin', action: () => setPins([...P, id]) });
    }
    const w = winOf(id);
    if (w && from === 'rail') acts.push({ label: 'Close', action: () => x.closeWin(w.id) });
    window.WosContextMenu?.open({ anchor, x: x0, y: y0, label: name, items: acts });
  }
  function onClick(e) {
    const b = e.target.closest?.('[data-rail-app]'); if (!b) return;
    e.preventDefault(); pick(b.dataset.railApp); paint();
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
  // Headers: the lock, and right-click › split view / lock. Panes: the side a person used last.
  doc.addEventListener('click', e => {
    const b = on() && e.target.closest?.('#stage .wbar > [data-rail-lock]'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); setLock(b.dataset.railLock);
  }, true);
  doc.addEventListener('contextmenu', e => {
    if (!on()) return;
    const bar = e.target.closest?.('#stage .win > .wbar'); if (!bar || e.target.closest('button')) return;
    const w = X().wins[bar.parentElement.dataset.win]; if (!w || deskOf(w.id) !== X().cur) return;
    e.preventDefault(); menu(bar, e.clientX, e.clientY, idOf(w), 'header');
  }, true);
  const usedPane = e => {
    if (!on()) return; const d = splitDesk(); if (!d) return;
    const wid = e.target.closest?.('#stage .win[data-win]')?.dataset.win, i = d.wins.indexOf(wid);
    if (i >= 0 && lockOf(d) == null) used(d, i === 0 ? 'left' : 'right');
  };
  doc.addEventListener('pointerdown', usedPane, true); doc.addEventListener('focusin', usedPane, true);

  /* ---------- wiring ---------- */
  window.WosAppRail = Object.freeze({
    // desktop/desktop-windows.js newWin: with the rail on an open with no desk named gets a desk of its own
    ownDesk: () => on(),
    get state() { return on() ? { lock: lockOf(splitDesk()), last: splitDesk() ? lastSide(splitDesk()) : null, split: !!splitDesk(), tip: !!state.tip } : null; },
    pick: id => on() && pick(id), openSplit: id => on() && openSplit(id),
    openSide: (id, side) => { const d = on() && splitDesk(); return !!d && ['left', 'right'].includes(side) && place(id, d, side); },
    lock: side => on() && ['left', 'right'].includes(side) && setLock(side),
  });
  let queued = false;
  const soon = () => { if (queued) return; queued = true; (globalThis.requestAnimationFrame || setTimeout)(() => { queued = false; paint(); }); };
  let unsub = null;
  function wire() {
    if (on() && !unsub && window.WizDesktop?.host?.onChange) unsub = window.WizDesktop.host.onChange(soon);
    soon();
  }
  new MutationObserver(wire).observe(root, { attributes: true, attributeFilter: ['data-tweaks', 'data-app-rail', 'data-shell'] });
  addEventListener('wizard:apps', soon);
  addEventListener('wos:tweak-choice', soon);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', wire, { once: true }); else wire();
})();
