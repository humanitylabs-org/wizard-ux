/* Orb in every app (wizard-ux issue 2273, on for everyone since James's show-and-tell yes, 2 Dec 2026; James's design
 * from the AXM weekly call, 30 Nov 2026, Robert agreed). Every app on the phone gets its own chats:
 *  - a plain tap on the orb in front of an app records a new chat for that app (the phone shell tags it here);
 *  - a long press opens a small row of targets above the orb (AI chats, other agents): slide onto one, let go, talk;
 *  - the app's chats, newest first, open in a panel over the app from a chats button in the app header's rightmost slot
 *    (the slot wizard-os#1205 keeps for it) or a swipe in from the right edge; swipe back, X or Back closes it. A row
 *    opens the real thread over the app (Chats' hosted thread), New chat a typed one; Back from either is this list again;
 *  - a chat of the app with an unread reply lights a badge on that button; a tap on it opens the newest such reply;
 *  - the first app opened shows a one-line tip for the swipe, once;
 *  - an app opened from its own home-screen icon gets the orb bottom right (core/single-app-session.js).
 * AI chats keeps every chat as before: an app's chat is an ordinary chat that is also listed in its app.
 * Which app a chat belongs to is kept on this device (localStorage, shared by the phone shell and the app's home-screen
 * page, which are one origin). The look is core/home-screen-apps.css.
 * Hosts: the phone shell (app-agentorb.js) and an app opened from its own icon (core/single-app-session.js) call
 * attach(host) with what only they know (their app windows, opening a thread over one, their Back). */
(() => {
  'use strict';
  if (window.WosAppChats) return;
  const KEY = 'wos.app-chats.v1', TIP_KEY = 'wos.app-chats.tip.v1', MAX = 400;
  const SID = /^[A-Za-z0-9._:-]{1,180}$/, APP = /^[A-Za-z0-9._-]{1,80}$/;
  const get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const read = () => { try { const v = JSON.parse(get(KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } };
  let host = null, panel = null, route = null, tipEl = null, paintT = 0;

  /* ---- which chat belongs to which app ---- */
  function tag(sid, app) {
    if (typeof sid !== 'string' || !SID.test(sid) || sid === '__new__' || typeof app !== 'string' || !APP.test(app)) return false;
    const m = read(); if (m[sid]?.app === app) return true;
    m[sid] = { app, at: Date.now() };
    const ids = Object.keys(m); if (ids.length > MAX) ids.sort((a, b) => (m[a].at || 0) - (m[b].at || 0)).slice(0, ids.length - MAX).forEach(id => delete m[id]);
    set(KEY, JSON.stringify(m)); schedule(); return true;
  }
  const appOf = sid => { const a = read()[sid]?.app; return typeof a === 'string' && APP.test(a) ? a : ''; };
  const atOf = s => Math.max(...[s?.activityAt, s?.updatedAt, s?.lastUserAt, s?.createdAt].map(v => Date.parse(v ?? '')).filter(Number.isFinite), 0);
  // The app's chats as AI chats knows them (WizLive's list), newest first. Hidden ones stay out, as in AI chats.
  function sessions(app) {
    const m = read(), L = window.WizLive, list = Array.isArray(L?.sessions) ? L.sessions : [];
    return list.filter(s => s && typeof s.id === 'string' && !s.hidden && m[s.id]?.app === app).sort((a, b) => (atOf(b) || m[b.id].at) - (atOf(a) || m[a.id].at));
  }
  // Chats of the app with a reply not read yet (AI chats' own unread rule), newest first.
  function unread(app) {
    const rows = sessions(app), L = window.WizLive; if (!rows.length || typeof L?.visibleUnread !== 'function') return [];
    let un = []; try { un = L.visibleUnread(rows) || []; } catch (_) { return []; }
    const ids = new Set(un.map(s => s?.id)); return rows.filter(s => ids.has(s.id));
  }

  /* ---- painting: the header button, its badge, the right edge ---- */
  const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}><path d="${d}"/></svg>`;
  const CHATS_ICON = 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 9h8M8 12h5';
  function paintWin(w) {
    const bar = w.bar, el = w.el; if (!el) return;
    let btn = bar?.querySelector(':scope > [data-wact="appchats"]'), edge = el.querySelector(':scope [data-app-chats-edge]');
    if (!w.app) { btn?.remove(); edge?.remove(); return; }
    if (bar && !btn) {
      btn = document.createElement('button'); btn.className = 'wb wapp-chats'; btn.dataset.wact = 'appchats'; btn.type = 'button';
      btn.innerHTML = svg(CHATS_ICON) + '<i class="wapp-chats-badge" hidden></i>';
      // Rightmost of the app's own buttons (wizard-os#1205's slot): before the window's own full screen / X, which the
      // one app header hides; the app's buttons (.wtools) go before the first .wb, so before this one.
      bar.insertBefore(btn, bar.querySelector(':scope > [data-wact="full"], :scope > [data-wact="close"]'));
    }
    if (btn) {
      const n = unread(w.app).length, badge = btn.querySelector('.wapp-chats-badge');
      btn.setAttribute('aria-label', `${w.name || 'App'} chats${n ? ` · ${n} new ${n === 1 ? 'reply' : 'replies'}` : ''}`); btn.title = `${w.name || 'App'} chats`;
      if (badge) { badge.hidden = !n; badge.textContent = n > 9 ? '9+' : n ? String(n) : ''; }
      btn.classList.toggle('has-new', !!n);
    }
    const body = w.body || el;
    if (!edge && body) {
      edge = document.createElement('div'); edge.dataset.appChatsEdge = ''; edge.className = 'wapp-chats-edge'; edge.setAttribute('aria-hidden', 'true');
      body.append(edge); bindEdge(edge);
    }
    if (edge) edge.dataset.win = w.wid;
  }
  function paint() {
    paintT = 0;
    const wins = (() => { try { return host?.wins?.() || []; } catch (_) { return []; } })();
    for (const w of wins) try { paintWin(w); } catch (e) { console.error(e); }
    if (panel) renderPanel();
    maybeTip(wins);
  }
  function schedule() { if (!paintT) paintT = requestAnimationFrame(paint); }

  /* ---- the right-edge swipe ---- */
  function bindEdge(edge) {
    let g = null;
    edge.addEventListener('pointerdown', e => {
      if (e.isPrimary === false) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { edge.setPointerCapture(e.pointerId); } catch (_) {}
    });
    edge.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) { g = null; return; } // a scroll, not a swipe
      if (dx < -36 && Math.abs(dx) > Math.abs(dy) * 1.3) { const wid = edge.dataset.win; g = null; seenTip(); open(wid); }
    });
    const end = e => { if (g && e.pointerId === g.id) g = null; };
    edge.addEventListener('pointerup', end); edge.addEventListener('pointercancel', end);
  }

  /* ---- the panel over the app ---- */
  const ago = t => { if (!t) return ''; const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };
  function winOf(wid) { try { return (host?.wins?.() || []).find(w => w.wid === wid) || null; } catch (_) { return null; } }
  // App chats list (wizard-ux issue 2584, switch wizard/app-chats-list, off by default): the app's chats are the AI chats
  // list itself over the app, filtered to this app (core/chats.js openHosted appList): the same rows, header, New chat
  // and skins; a row opens its thread there and Back returns to the list. Off: the panel below, as before.
  const listOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/app-chats-list'); } catch (_) { return false; } };
  const listShown = wid => { try { return !!host?.listOpen?.(wid); } catch (_) { return false; } };
  function open(wid, opts = {}) {
    if (!host) return false;
    const w = winOf(wid); if (!w?.app || !w.el) return false;
    if (listOn() && typeof host.openList === 'function') {
      close(true); seenTip();
      let ok = false; try { ok = !!host.openList(wid, w.app, opts.sid || null); } catch (e) { console.error(e); }
      if (ok) return true;
    }
    if (opts.sid) { close(true); return !!host.openThread?.(wid, opts.sid); }
    if (panel?.wid === wid) return true;
    close(true);
    const el = document.createElement('section'); el.className = 'wapp-chats-panel'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `${w.name} chats`);
    el.innerHTML = `<header class="wapp-chats-head"><span class="wapp-chats-title"></span><button type="button" class="wapp-chats-new" data-appchats="new">${svg('M12 5v14M5 12h14')}<span>New chat</span></button><button type="button" class="wapp-chats-x" data-appchats="close" aria-label="Close">${svg('M7 7l10 10M17 7 7 17')}</button></header><div class="wapp-chats-list" role="list"></div>`;
    el.querySelector('.wapp-chats-title').textContent = `${w.name} chats`;
    w.el.append(el);
    panel = { wid, app: w.app, name: w.name, el };
    bindPanel(panel);
    renderPanel();
    // Back out of a chat opened from this list (wizard-ux issue 2583): the list is just there again, no slide in.
    if (opts.back) el.classList.add('open'); else requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));
    seenTip();
    return true;
  }
  function close(now) {
    const p = panel; if (!p) return false; panel = null;
    if (now) p.el.remove(); else { p.el.classList.remove('open'); setTimeout(() => p.el.remove(), 260); }
    return true;
  }
  function renderPanel() {
    const p = panel; if (!p) return;
    const list = p.el.querySelector('.wapp-chats-list'), rows = sessions(p.app), un = new Set(unread(p.app).map(s => s.id));
    const key = JSON.stringify(rows.map(s => [s.id, s.title, s.preview, atOf(s), un.has(s.id)]));
    if (list.dataset.key === key) return; list.dataset.key = key;
    list.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('p'); empty.className = 'wapp-chats-empty';
      empty.textContent = `Tap the orb to ask about ${p.name}. Your chats with it show up here, newest first.`;
      list.append(empty); return;
    }
    for (const s of rows) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'wapp-chats-row' + (un.has(s.id) ? ' new' : ''); b.dataset.appchatsSid = s.id; b.setAttribute('role', 'listitem');
      const t = document.createElement('span'); t.className = 'wapp-chats-row-t'; t.textContent = String(s.title || s.preview || 'New chat').slice(0, 120);
      const pv = document.createElement('span'); pv.className = 'wapp-chats-row-p'; pv.textContent = String(s.preview || '').replace(/\s+/g, ' ').slice(0, 160);
      const tm = document.createElement('time'); tm.textContent = ago(atOf(s) || read()[s.id]?.at);
      b.append(t, tm, pv); if (un.has(s.id)) { const d = document.createElement('i'); d.className = 'wapp-chats-dot'; d.setAttribute('aria-label', 'New reply'); b.append(d); }
      list.append(b);
    }
  }
  function bindPanel(p) {
    p.el.addEventListener('click', e => {
      const act = e.target.closest('[data-appchats]')?.dataset.appchats;
      if (act === 'close') return close();
      // A chat opened from this list comes back to it: Back (or the chat's back arrow) unwinds one layer, chat → this
      // list → the app, never straight to the app (wizard-ux issue 2583).
      const wid = p.wid, onBack = () => { open(wid, { back: true }); };
      if (act === 'new') { close(true); host?.newChat?.(wid, { onBack }); return; }
      const sid = e.target.closest('[data-appchats-sid]')?.dataset.appchatsSid;
      if (sid) { close(true); host?.openThread?.(wid, sid, { onBack }); }
    });
    // Swipe back (left to right) closes it, as it came in.
    let g = null;
    p.el.addEventListener('pointerdown', e => { if (e.isPrimary !== false) g = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    p.el.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
      if (dx > 60 && dx > Math.abs(dy) * 1.3) { g = null; close(); }
    });
    const end = e => { if (g && e.pointerId === g.id) g = null; };
    p.el.addEventListener('pointerup', end); p.el.addEventListener('pointercancel', end);
  }
  // The header button: the newest unread reply straight away, else the panel.
  function tapButton(wid) {
    const w = winOf(wid); if (!w?.app) return false;
    if (listOn() && listShown(wid)) { try { return !!host.closeList?.(wid); } catch (_) { return false; } }
    const un = unread(w.app); if (un.length) return open(wid, { sid: un[0].id });
    return panel?.wid === wid ? close() : open(wid);
  }

  /* ---- the one-time tip ---- */
  function seenTip() { set(TIP_KEY, '1'); if (tipEl) { tipEl.remove(); tipEl = null; } }
  function maybeTip(wins) {
    if (get(TIP_KEY) || tipEl) return;
    const f = (() => { try { return host?.front?.(); } catch (_) { return null; } })(), w = f && wins.find(x => x.wid === f.wid);
    if (!w?.app || !w.el) return;
    tipEl = document.createElement('div'); tipEl.className = 'wapp-chats-tip'; tipEl.setAttribute('role', 'status');
    tipEl.textContent = `Swipe in from the right edge for ${w.name}'s chats`;
    tipEl.addEventListener('click', seenTip);
    w.el.append(tipEl); set(TIP_KEY, '1');
    setTimeout(() => { tipEl?.classList.add('gone'); setTimeout(() => { tipEl?.remove(); tipEl = null; }, 400); }, 6000);
  }

  /* ---- long press: where this take goes instead of the open app ---- */
  function routeTargets() {
    const out = [{ id: 'ai-chats', label: 'AI chats', agent: '' }];
    try { for (const a of host?.agents?.() || []) if (a?.id && a.label) out.push({ id: 'agent:' + a.id, label: a.label, agent: a.id }); } catch (_) {}
    return out.slice(0, 5);
  }
  // Only in front of an app: the hold is this picker (not the app switcher or a voice command).
  function holdHere() { if (!host) return false; try { return !!host.front?.()?.app; } catch (_) { return false; } }
  function routeOpen(anchor) {
    routeClose();
    const el = document.createElement('div'); el.className = 'wapp-route'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', 'Send this to');
    const f = host?.front?.();
    const head = document.createElement('span'); head.className = 'wapp-route-say'; head.textContent = `Instead of ${f?.name || 'this app'}, slide to send to`;
    el.append(head);
    for (const t of routeTargets()) { const b = document.createElement('button'); b.type = 'button'; b.className = 'wapp-route-t'; b.dataset.route = t.id; b.setAttribute('role', 'menuitem'); b.textContent = t.label; el.append(b); }
    document.body.append(el);
    const r = anchor || { left: innerWidth / 2, width: 0, top: innerHeight - 80 };
    el.style.bottom = Math.max(8, innerHeight - r.top + 14) + 'px';
    route = { el, pick: null, targets: routeTargets() };
    requestAnimationFrame(() => el.classList.add('open'));
    return true;
  }
  function routeMove(x, y) {
    if (!route) return null;
    let pick = null;
    for (const b of route.el.querySelectorAll('[data-route]')) { const r = b.getBoundingClientRect(); const hit = x >= r.left - 10 && x <= r.right + 10 && y >= r.top - 14 && y <= r.bottom + 14; b.classList.toggle('on', hit); if (hit) pick = b.dataset.route; }
    route.pick = pick; return pick;
  }
  function routeRelease(cancelled) {
    const r = route; routeClose(); if (!r || cancelled || !r.pick) return null;
    return r.targets.find(t => t.id === r.pick) || null;
  }
  function routeClose() { if (route) { route.el.remove(); route = null; } }

  /* ---- an app opened from its own home-screen icon: its orb (bottom right) records a new chat for the app ----
   * The page has no phone dock or orb recorder, so this take uses the shared microphone (WizAppCapture) and the
   * durable outbox like a voice reply there does (WizChatsHost.replyRecorder): tap to talk, tap again to send. The new
   * chat opens over the app, where its reply arrives. No microphone: a typed New chat for the app opens instead. */
  const ORB_OWNER = 'wizard-app-orb';
  let take = null;
  const orbState = () => take ? (take.busy ? 'busy' : take.paused ? 'paused' : 'listen') : 'idle';
  // Seconds recorded so far (paused time left out), for the recording bar's timer.
  const orbElapsed = () => take?.session ? Math.max(0, Math.floor((take.acc + (take.paused || take.busy ? 0 : Date.now() - take.t0)) / 1000)) : 0;
  async function orbTap(ctx) {
    if (!ctx?.app) return 'off';
    const cap = window.WizAppCapture, OB = window.WosOutbox, say = (i, t) => { try { ctx.toast?.(i, t); } catch (_) {} };
    if (take?.busy) return 'busy';
    if (!take) {
      if (!cap || !OB) { ctx.newChat?.(); return 'typed'; }
      take = { busy: true, ctx, paused: false, acc: 0, t0: 0 }; ctx.paint?.();
      // While Recorder records a meeting, this short take borrows its microphone (wizard-ux#2498).
      try { take.session = await cap.start(ORB_OWNER, { kind: 'audio', borrow: 'meeting', maxMs: 5 * 60000, meta: { appId: ctx.app, appChat: true } }); take.busy = false; take.t0 = Date.now(); ctx.paint?.(); return 'started'; }
      catch (e) { take = null; ctx.paint?.(); say('!', String(e?.message || 'The microphone didn’t start') + ' · type instead'); ctx.newChat?.(); return 'typed'; }
    }
    const t = take; if (!t.paused) t.acc += Date.now() - t.t0; t.busy = true; ctx.paint?.();
    let row = null;
    try {
      row = await t.session.stop();
      if (!row?.blob?.size) throw Error('Nothing was recorded');
      let route = null; try { route = window.WosModels?.snapshot?.('', null, '') || null; } catch (_) {}
      const it = await OB.enqueue({ kind: 'new', text: '', audio: row.blob, ...(route || {}), source: 'orb', wid: ctx.wid,
        instructions: `[WizardOS context] ${window.WizConfig?.owner?.() || 'The user'} sent this by voice from the ${ctx.name} app on their phone (opened from its own home-screen icon). When they say "this", "here" or "it", they likely mean what ${ctx.name} shows.` });
      if (it?.sessionId) tag(it.sessionId, ctx.app);
      // The capture store keeps the recording until the outbox holds it on this device (a full or failing store: kept).
      if (it?.durable && !it.storageError) { try { await cap.ack(ORB_OWNER, row.id); } catch (_) {} }
      else say('!', 'Recording kept on this device · it sends when storage is back');
      take = null; ctx.paint?.();
      if (it?.sessionId) ctx.openThread?.(it.sessionId);
      return 'sent';
    } catch (e) {
      take = null; ctx.paint?.(); say('!', String(e?.message || 'Recording kept · try again')); return 'failed';
    }
  }
  /* The recording bar's Pause and Cancel (wizard-podcasts#42: the main orb's bar has them; a take from an app's own
   * orb needs the same way out). Pause holds the microphone and a second tap carries on; the orb still sends, also
   * while paused. Cancel throws the take away: nothing is sent and nothing is kept on this device. */
  async function orbPause(ctx) {
    const t = take; if (!t?.session || t.busy) return orbState();
    const was = t.paused; t.busy = true; ctx?.paint?.();
    try {
      if (was) { await t.session.resume(); t.paused = false; t.t0 = Date.now(); }
      else { await t.session.pause(); t.acc += Date.now() - t.t0; t.paused = true; }
    } catch (e) { try { ctx?.toast?.('!', String(e?.message || 'Couldn’t pause · tap the orb to send')); } catch (_) {} }
    finally { t.busy = false; ctx?.paint?.(); }
    return orbState();
  }
  async function orbCancel(ctx) {
    const t = take; if (!t?.session || t.busy) return orbState();
    t.busy = true; ctx?.paint?.();
    try { await t.session.cancel(); } catch (_) {}
    take = null; ctx?.paint?.();
    try { ctx?.toast?.('✕', 'Recording cancelled · nothing sent'); } catch (_) {}
    return 'cancelled';
  }

  /* ---- attach a host; keep painted ---- */
  function attach(h) {
    host = h;
    try { h.watchBack?.(() => !!panel, () => { close(); return 'app-chats'; }, 'app-chats'); } catch (_) {}
    schedule();
    return api;
  }
  window.addEventListener('wos:app-chats', schedule);
  // A new chat started in an app's window (a typed one from the panel's New chat, or a hosted thread over the app) is
  // that app's chat; its sessionId is known when the outbox saves it.
  let hooked = false;
  function hook() {
    if (!hooked && window.WosOutbox?.onNew) { hooked = true; window.WosOutbox.onNew(it => { if (it?.kind !== 'new') return; const app = (() => { try { return host?.appOfWin?.(it.wid) || ''; } catch (_) { return ''; } })(); if (app) tag(it.sessionId, app); }); }
    if (window.WizLive?.onChange && !window.WizLive.__appChats) { window.WizLive.__appChats = true; window.WizLive.onChange(schedule); }
  }
  hook(); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook, { once: true }); setTimeout(hook, 0); setTimeout(hook, 2000);
  const api = Object.freeze({ tag, appOf, sessions, unread, attach, refresh: schedule, open, close: () => close(), isOpen: () => !!panel, openWid: () => panel?.wid || '', tapButton,
    holdHere, routeOpen, routeMove, routeRelease, routeClose, routeTargets, orbTap, orbState, orbPause, orbCancel, orbElapsed });
  window.WosAppChats = api;
  try { window.dispatchEvent(new Event('wos:app-chats-ready')); } catch (_) {}
})();
