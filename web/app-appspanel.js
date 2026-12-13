/* Wizard UX phone shell › the Apps menu, the one app menu of the bar's Messenger and Apps slots (wizard-ux#1955 and
 * issue 2232, both on for everyone; the phone's four-section bar, app-sections.js).
 *
 * Tap Apps: a slim panel above the tile instead of the full-screen Apps sheet. Top to bottom: \"Search apps\" alone,
 * Pinned (the owner's pinned apps, in order, with Edit), Recent (every app open on the phone, pinned ones too, then
 * every app used on this phone that is not pinned (issue 2878, newest right above the thumb); each with a pin and an × that closes an open app and takes
 * it off Recent, issue 2350), then a fixed bottom row: View all apps on the left, App Store on the right (issue 2631).
 * Search shows matching installed apps, best first; Enter opens the best. View all apps lists installed apps only
 * (A–Z, the App Store among them); App Store opens the full Store the normal way, in the slot whose menu this is (a
 * window on the desktop), never a slide-up panel. Edit: drag to reorder, minus to unpin, Pin apps (every app with its
 * pin), Done. Long-press a row: Add to home screen when the app can be pinned (ux#2001), then Pin or Unpin. Tap
 * outside, swipe the panel right or down, or Back closes it.
 * Hold either slot (350 ms, from any tab): the same panel; slide onto a row and let go to pick it, let go on nothing to
 * close it. In the Messenger slot's menu a pick puts that app in the slot; the Apps slot is left alone.
 * While Apps is the section in front, a sideways swipe anywhere on the bar steps one app through Recent (left = older,
 * right = newer), stopping at the ends; app-sections.js (the Apps tile) and app-scrub.js (the rest of the bar, the orb's
 * sideways drag) hand those swipes here.
 * Favorites and the apps taken off Recent are box preferences (ui-preferences appFavorites, appRecentHidden), so they
 * are the same on every device of the owner; opening an app again puts it back on Recent. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.appParts = window.WizCore.appParts || {};
window.WizCore.appParts.appspanel = function ({ $, APP, APPS, appVars, CHATS_APP, closeWin, device, esc, ico, LIVE, norm, openApp, phoneBack, sections, store, tapOpen, toast, vib }) {
  /* The bar this menu belongs to: the phone's (app-sections.js), or the desktop's same bar in a narrower window (core/
   * phone-bar.js, wizard-ux issue 2238, which hands its own `sections` in). */
  const apBar = () => (typeof sections === 'function' && sections()) || window.WizCore.phoneSections;
  const AP_FAV = 'wos.apps.favorites.v1', AP_HID = 'wos.apps.recentHidden.v1', AP_ID = /^[A-Za-z0-9._-]{1,80}$/;
  // var, not let: the shell's tests put this body back into app.js (tests/fixtures/app-parts.mjs), where its hoisted
  // functions may run before this body has; apReady is true only once all of it has.
  var apReady = false;
  // Up wherever the phone's four-section bar is (never on the desktop shell).
  function apOn() {
    try { return !!apBar()?.on?.(); } catch (_) { return false; }
  }
  /* View all apps and App Store (wizard-ux issue 2631, on for everyone): the menu ends in one fixed row, View all apps
   * on the left (installed apps only, no Available or Get) and an App Store text button on the right that opens the
   * Store the normal way, in the slot whose menu this is (a window on the desktop), never the panel (issue 2234); a
   * pick of the App Store's own row here does the same. */
  /* ---- the lists ---- */
  // An agent's chats are the tile `agent:<id>` (core/apps.js); the box's ui-preferences take app ids without a colon,
  // so the lists store it as `agent.<id>` and read it back (ux#1989: a starred agent never stuck).
  const apKey = id => String(id).replace(/^agent:/, 'agent.'), apUnkey = k => String(k).replace(/^agent\./, 'agent:');
  const apRead = k => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string' && AP_ID.test(x)).map(apUnkey) : []; } catch (_) { return []; } };
  // This device at once, then the box for every device (live-work.js prefsFields keeps the copy in step).
  // The box gets one item operation per edit (WizLive.prefOps add / remove / move one app id, wizard-ux#2047), never
  // this phone's whole cached list: a phone that had not pulled used to erase another phone's edit.
  const apWrite = (k, field, list, op) => {
    list = [...new Set(list.filter(x => typeof x === 'string').map(apKey).filter(x => AP_ID.test(x)))].slice(0, 100); try { localStorage.setItem(k, JSON.stringify(list)); } catch (_) {}
    const ids = l => [...new Set(l.map(apKey))].filter(x => AP_ID.test(x)).slice(0, 100);
    op = { ...op, key: field, item: apKey(op.item) }; if (op.items) op.items = ids(op.items); if (op.after) op.after = ids(op.after);
    if (AP_ID.test(op.item)) LIVE?.prefOps?.([op]);
  };
  // What the panel lists: things you open and use, sorted the launcher's way (WosAppKinds): Apps, In development and
  // each agent's chats; never Connectors or screenless agent apps (they stay in Get apps and Settings).
  function apOk() {
    const K = window.WosAppKinds?.kinds(APPS, APP); if (!K) return new Set();
    return new Set([...K.apps, ...K.dev, ...K.agents].filter(a => a && APP[a.id] === a && a.id !== 'agents' && a.kind !== 'native').map(a => a.id));
  }
  const apUsable = (a, ok = apOk()) => !!a && ok.has(a.id);
  const apAll = () => { const ok = apOk(); return APPS.filter(a => apUsable(a, ok)).sort((x, y) => (window.WizCore?.listName?.(x) || x.name || '').localeCompare(window.WizCore?.listName?.(y) || y.name || '', undefined, { sensitivity: 'base' })); };
  const apFavs = () => { const ok = apOk(); return [...new Set(apRead(AP_FAV).map(id => APP[id]?.id))].filter(id => id && apUsable(APP[id], ok)); };
  const apHidden = () => new Set(apRead(AP_HID));
  /* Recent (wizard-ux issue 2350; James, 2 Dec 2026: "Recents should show all of the recent apps that are open so the user
   * can close them and manage which apps are open on their phone"). The device keeps a long history (AP_KEEP apps, newest
   * first), written whenever an app comes to the front however it was opened (apFronted), and Recent filters it before it
   * limits, so pinned and taken-off apps never empty it. */
  const AP_KEEP = 40;
  const apHistory = () => [...new Set(store.get('recent', window.WizLauncher?.get('recents') || []).map(id => APP[id]?.id))].filter(Boolean);
  function apRecentAll() {
    const hid = apHidden(), ok = apOk();
    return apHistory().filter(id => id !== 'app-store' && !hid.has(id) && apUsable(APP[id], ok));
  }
  // The app a window shows (an agent's chats are the tile `agent:<id>`); '' for Chats, Settings, a plain page.
  const apWinApp = w => !w ? '' : w.app === 'chats' ? (w.agent ? 'agent:' + w.agent : '') : w.appId || '';
  // The apps open on this phone: a window of theirs is on a desk (the desktop's narrow bar has no desks here: none).
  function apOpenIds() {
    const out = new Set();
    for (const d of appVars?.desks || []) if (d && !d.home) for (const wid of d.wins || []) { const a = APP[apWinApp(appVars.W?.[wid])]; if (a) out.add(a.id); }
    out.delete(CHATS_APP.id); return out;
  }
  // Recent's rows, newest first: every open app (a pinned one too, so it can be closed), then every closed recent app the
  // phone remembers (AP_KEEP) that is neither pinned nor taken off (wizard-ux issue 2878: no limit of four).
  // `skip`: the Messenger slot's own app, which has its own last row (2325), and the app showing in the other bar slot
  // (issue 2463).
  function apRecentRows(...skip) {
    const open = apOpenIds(), hid = apHidden(), fav = new Set(apFavs()), ok = apOk(), list = apHistory();
    for (const id of open) if (!list.includes(id)) list.push(id); // open before this phone kept its history
    const out = [];
    for (const id of list) {
      if (skip.includes(id) || id === 'app-store' || !apUsable(APP[id], ok)) continue;
      if (open.has(id) || (!hid.has(id) && !fav.has(id))) out.push(id);
    }
    return out;
  }
  const apRecent = () => apRecentRows(apSlotHome());
  const apIsFav = id => apFavs().includes(id);
  function apSetFav(id, on) {
    const raw = apRead(AP_FAV).filter(x => x !== id);
    apWrite(AP_FAV, 'appFavorites', on ? [...raw, id] : raw, { op: on ? 'add' : 'remove', item: id }); apPaint();
  }
  // × on a Recent row: an app open on this phone closes (each of its windows, as their own X does: its desk goes, Back
  // never comes back to it, the Apps slot falls back), and the app is off Recent until it is opened again (apFronted).
  function apDropRecent(id) {
    vib(6);
    const wins = apOpenIds().has(id) && typeof closeWin === 'function' ? Object.keys(appVars.W || {}).filter(wid => APP[apWinApp(appVars.W[wid])]?.id === id) : [];
    // Closed first: closing one of several windows may bring another of them to the front (apFronted) for a moment.
    for (const wid of wins) closeWin(wid, true);
    apWrite(AP_HID, 'appRecentHidden', [...apRead(AP_HID), id], { op: 'add', item: id });
    store.set('recent', store.get('recent', []).filter(x => x !== id)); // this device's own list too
    apPaint(); // the row goes with this same tap
  }
  // Opened again (from here or any other tile): it is a recent app again on every device.
  function apOpened(id) {
    if (!apReady || !apOn()) return;
    const raw = apRead(AP_HID); if (raw.includes(id)) apWrite(AP_HID, 'appRecentHidden', raw.filter(x => x !== id), { op: 'remove', item: id });
  }
  window.WizCore.appsPanelOpened = apOpened;
  // An app came to the front, however it was opened (a link in a chat, Home, a Ready card, voice, Back, a bar slot or
  // section, this menu): the newest recent app, and back on Recent if it was taken off (wizard-ux issue 2350).
  function apFronted(id) {
    const a = APP[id]; if (!apReady || !a || a.id === CHATS_APP.id) return;
    const r = store.get('recent', []);
    if (r[0] !== a.id) store.set('recent', [a.id, ...r.filter(x => x !== a.id)].slice(0, AP_KEEP));
    apOpened(a.id);
  }
  window.WizCore.appsPanelFront = apFronted;

  /* ---- the panel ---- */
  const apSvg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const AP_I = {
    search: apSvg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
    pencil: apSvg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
    x: apSvg('<path d="M7 7l10 10M17 7 7 17"/>'),
    minus: apSvg('<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>'),
    back: apSvg('<path d="M15 5l-7 7 7 7"/>'),
    drag: apSvg('<path d="M5 9h14M5 15h14"/>'),
    pin: apSvg('<path d="M9 3.5h6l-1 6.5 3.5 3.5h-11L10 10z"/><path d="M12 13.5V21"/>'),
  };
  /* Apps menu contents (wizard-ux issue 2271, on for everyone since the switch wizard/apps-menu-list went; Robert's round
   * 28 layout, James and Robert, 30 Nov; superseded for the end of the list by issue 2631, also on for everyone): the
   * header is the search field only (no All apps or Get apps button), Favorites is Pinned (a pin mark), each Recent row
   * has a pin beside its X, the menu ends in a fixed row (View all apps, App Store), View all apps opens All apps in
   * this card (Back returns) with one list, Installed (the App Store a row among them, A–Z, no Available or Get here),
   * the panel is three quarters wide (core/phone-sections.css) and a long press offers Add to home screen first, then
   * Pin or Unpin. */
  // The App Store's own listing (the Store app's store-data route, as the Messenger slot's Get Messenger offer reads
  // it, apSlotOffer), apps with a screen that are not installed; one read per minute at most, again after an install.
  var apStore = { list: null, at: 0, busy: false }, apGets = {}, apS = null;
  const AP_SID = /^[a-z0-9][a-z0-9-]{0,63}$/, apNap = ms => new Promise(ok => setTimeout(ok, ms));
  const apBase = () => new URL('./', document.baseURI || location.href);
  async function apStoreRead() {
    let S = { isUserApp: a => !['wizard-shell', 'wizard-ux'].includes(a.id) && a.category !== 'interface', hostAppId: a => a.id,
      sameInstalled: (a, i) => !!i && String(a.repo || '').toLowerCase() === String(i.repo || '').toLowerCase(),
      storeKind: a => a.type === 'agent' || a.category === 'agent' ? 'agents' : a.type === 'external' || a.category === 'connector' ? 'connections' : a.type === 'view' || a.has_view === true ? 'apps' : 'agent-apps' };
    try { S = await import(new URL('store/store-status.js', apBase()).href); } catch (_) {}
    apS = S;
    // Every page, as the App Store reads it (up to 100 pages; a repeated offset ends it).
    const out = []; let offset = 0;
    for (let page = 0; page < 100; page++) {
      const r = await fetch(new URL(`store-data/wizard/v1/index/search?limit=100&offset=${offset}`, apBase()).href, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('store ' + r.status);
      const d = await r.json(); out.push(...(Array.isArray(d.apps) ? d.apps : []));
      if (!Number.isSafeInteger(d.next_offset) || d.next_offset <= offset) break; offset = d.next_offset;
    }
    // One row per app; two listings of one app (two sources) stay in the App Store, where the owner picks.
    const by = new Map();
    for (const x of out) if (x && AP_SID.test(x.id || '') && S.storeKind(x) === 'apps' && S.isUserApp(x)) by.set(x.id, by.has(x.id) || x.conflict ? null : x);
    return [...by.values()].filter(Boolean).map(x => ({ id: x.id, name: String(x.name || x.id).slice(0, 60), host: S.hostAppId(x) || x.id, raw: x }));
  }
  function apStoreLoad(force) {
    // Throttled on the last try, not on having a list: an unreachable store is tried again after a minute, not on every paint.
    if (apStore.busy || (!force && apStore.at && Date.now() - apStore.at < 60000) || typeof fetch !== 'function') return;
    apStore.busy = true;
    apStoreRead().then(l => { apStore = { list: l, at: Date.now(), busy: false }; }, () => { apStore = { ...apStore, busy: false, at: Date.now() }; }).then(apPaint);
  }
  // A listing against what is installed here: 'installed', 'other' (the same id installed from another repository: a
  // source conflict, left to the App Store where the owner picks, as store-status.js sameInstalled decides) or ''.
  // A box that does not say where an app came from counts it as installed, as before.
  function apMatch(x) {
    const id = APP[x.host]?.url ? x.host : APP[x.id]?.url ? x.id : ''; if (!id) return '';
    const r = window.WizCore?.appRepo?.(id) || '', want = x.raw?.repo || '';
    if (!r || !want || typeof apS?.sameInstalled !== 'function') return 'installed';
    return apS.sameInstalled({ id: x.id, repo: want }, { id: x.id, repo: r }) ? 'installed' : 'other';
  }
  const apInstalled = x => apMatch(x) === 'installed';
  // An app got from this card stays in Available (its ring, then Open) until the menu closes, so it never jumps.
  const apGetting = id => (apStore.list || []).some(x => apGets[x.id] && (x.host === id || x.id === id));
  // Get: the Store's own install transaction (store/store-install.js), then the app list again until the app is there.
  async function apGetApp(id) {
    const x = (apStore.list || []).find(r => r.id === id); if (!x || apGets[id] === 'busy') return;
    if (apGets[id] === 'open' || apInstalled(x)) { const a = APP[x.host] || APP[x.id]; if (a) apPick(a.id); return; }
    if (apMatch(x) === 'other') return;
    apGets[id] = 'busy'; vib(6); apPaint();
    try {
      // The shell's install tracker follows the job as for a Get in the App Store (store.js wizard:app-installing), so a
      // reload mid-install keeps its progress, ready or failure (a job that never starts drops out of it on its own).
      try { window.WizCore?.installs?.start?.({ id: x.host, job: x.id, name: x.name, view: true }); } catch (_) {}
      const m = await import(new URL('store/store-install.js', apBase()).href);
      await m.installRelease({ ...x.raw, operation: 'install' }, { base: apBase() });
      for (let i = 0; i < 30 && !apInstalled(x); i++) { try { await window.WizCore?.refreshApps?.({ afterPending: true }); } catch (_) {} if (!apInstalled(x)) await apNap(2000); }
      if (!apInstalled(x)) throw new Error('Installed. It is still starting; try again in a moment.');
      apGets[id] = 'open'; vib(8);
    } catch (e) {
      delete apGets[id]; toast('!', `${esc(x.name)}: ${esc(String(e?.message || 'Install failed.').slice(0, 160))}`, 4000);
    }
    apPaint();
  }
  function apGetBtn(x) {
    // A Get still running after a reload: the shell's install tracker says so (the ring, not Get again).
    const tracked = !apGets[x.id] && (window.WizCore?.installs?.list?.() || []).some(r => r.id === x.host && r.state === 'installing');
    const st = apGets[x.id] || (tracked ? 'busy' : apInstalled(x) ? 'open' : '');
    if (st === 'busy') return `<button class="ap-getb ap-ring" type="button" data-apget-app="${esc(x.id)}" data-state="busy" aria-label="Installing ${esc(x.name)}" disabled><span class="ap-spin" aria-hidden="true"></span></button>`;
    return st === 'open' ? `<button class="ap-getb ap-openb" type="button" data-apget-app="${esc(x.id)}" data-state="open" aria-label="Open ${esc(x.name)}">Open</button>`
      : `<button class="ap-getb" type="button" data-apget-app="${esc(x.id)}" data-state="get" aria-label="Get ${esc(x.name)}">Get</button>`;
  }
  const apEl = document.createElement('section'), apScrim = document.createElement('div');
  apScrim.className = 'ap-scrim'; apScrim.id = 'apScrim';
  apEl.className = 'ap-panel'; apEl.id = 'appsPanel'; apEl.setAttribute('role', 'dialog'); apEl.setAttribute('aria-label', 'Apps'); apEl.hidden = true;
  apEl.innerHTML = `<form class="ap-top" data-apform role="search">
      <label class="ap-q">${AP_I.search}<input type="search" data-apq placeholder="Search apps" aria-label="Search apps" autocomplete="off" spellcheck="false" enterkeyhint="go"></label>
    </form><div class="ap-body" data-apbody></div><div class="ap-foot" data-apfoot hidden></div>`;
  apScrim.hidden = true;
  device.append(apScrim, apEl);
  const apQ = apEl.querySelector('[data-apq]'), apBody = apEl.querySelector('[data-apbody]'), apFoot = apEl.querySelector('[data-apfoot]');
  // view: 'home' (Favorites + Recent) or 'all'; edit: Favorites edit mode; add: All apps with stars (Add favorites).
  // target: the slot it picks for ('apps', or 'slot' = the Messenger slot, issue 2232); hold: opened by a long
  // press whose finger is still down (letting go picks).
  var apState = { open: false, view: 'home', edit: false, add: false, closedAt: 0, target: 'apps', hold: false };
  /* One menu on the bar (wizard-ux issue 2232, on for everyone): this panel is the app menu of the Messenger slot as
   * well as of Apps. A long press on either tile opens it; sliding onto a row and letting go picks it, letting go on
   * nothing closes it. In the Messenger slot's menu a pick puts that app in the slot (app-sections.js pin), the Apps
   * slot is left alone. The app each slot holds now is marked. */
  function apHolds(target) {
    const P = apBar();
    return target === 'slot' ? P?.slotId?.() || '' : apFront();
  }
  const apRow = (a, tail = '', cls = '') => `<div class="ap-row${cls}${apState.cur && a.id === apState.cur ? ' ap-cur' : ''}" data-aprow="${esc(a.id)}"><button class="ap-open" type="button" data-apopen="${esc(a.id)}"${apState.cur && a.id === apState.cur ? ' aria-current="true"' : ''}>${ico('span', 'ap-ic', a)}<span class="ap-nm">${esc((window.WizCore?.listName?.(a) || a.name))}</span></button>${tail}</div>`;
  const apHead = (text, btn = '') => `<div class="ap-h"><span class="ap-ht">${text}</span>${btn}</div>`;
  const apStar = a => { const on = apIsFav(a.id); return `<button class="ap-star${on ? ' on' : ''} ap-starpin" type="button" data-apstar="${esc(a.id)}" aria-pressed="${on}" aria-label="${on ? 'Unpin ' : 'Pin '}${esc(a.name)}">${AP_I.pin}</button>`; };
  function apMatches(q) {
    const n = norm(q); if (!n) return [];
    return apAll().map(a => { const nm = norm(a.name || ''), ds = norm(a.desc || ''); return [nm.startsWith(n) ? 3 : nm.split(/\s+/).some(w => w.startsWith(n)) ? 2.5 : nm.includes(n) ? 2 : ds.includes(n) ? 1 : 0, a]; })
      .filter(x => x[0]).sort((x, y) => y[0] - x[0]).map(x => x[1]);
  }
  // The Messenger slot's menu lists only what the slot can hold: an app with a screen of its own (never Chats or an
  // agent's chats, which live in the Chats section), as Pin an app here did.
  const apFits = a => !!a && (apState.target !== 'slot' || (!!a.url && a.kind === 'wizard' && a.id !== CHATS_APP.id && !a.agent));
  /* Messenger always at the bottom of Recent (wizard-ux issue 2325, on for everyone; James, 2 Dec 2026:
   * "let's make it really easy for the user to switch back to Messenger"): the Messenger slot's own app (core/phone-bar.js
   * defaultSlot, Messenger on a normal install) is always Recent's last row in both slots' menus, with no × and outside
   * Recent's own rows (when it is also a recent app it moves there, once), unless Pinned shows it. A pick goes the usual
   * way (the slot's menu puts the default back). */
  // (never a row of its own in Recent, open or not: its last row, or Pinned when it is pinned)
  const apSlotHome = () => window.WizCore.phoneBar?.defaultSlot?.(APP, APPS, CHATS_APP.id) || '';
  function apHomeApp(favs, other = '') {
    const id = apSlotHome(), a = id && APP[id];
    return a && a.id !== other && apUsable(a) && apFits(a) && !favs.some(x => x && x.id === a.id) ? a : null;
  }
  /* The app showing in the other bar slot (wizard-ux issue 2463; James, 4 Dec 2026: "why would the user want to open
   * messenger here when it is already open in another tab?"): the Apps menu leaves out the Messenger slot's app, the
   * Messenger slot's menu the app in front in the Apps section; Recent never lists it (the Messenger row neither). The
   * menu's own slot keeps its app, marked current. */
  function apOtherSlot() {
    const id = apHolds(apState.target === 'slot' ? 'apps' : 'slot'), a = id && APP[id];
    return a && a.id !== apState.cur ? a.id : '';
  }
  /* The Messenger slot with no app for it (wizard-ux issue 2366: no Messenger and no messaging app installed; the tile
   * reads Messenger): its menu starts by offering Messenger, Get as in All apps' Available (the App Store's own
   * install). Once it is there it fills the slot by itself (defaultSlot); the row stays, as Open, until the menu closes. */
  function apSlotOffer() {
    if (apState.target !== 'slot' || apState.edit) return '';
    const x = (apStore.list || []).find(r => r.id === 'messenger' || r.host === 'messenger');
    if (apSlotHome() && !(x && apGets[x.id])) return '';
    apStoreLoad(false);
    if (!x || apMatch(x) === 'other') return '';
    return apHead('Get Messages') + `<div class="ap-list" role="list"><div class="ap-row ap-avail ap-offer" data-aprow="${esc(x.id)}"><span class="ap-open ap-still">${ico('span', 'ap-ic', { id: x.host, name: x.name })}<span class="ap-nm">${esc(x.name)}</span></span>${apGetBtn(x)}</div></div>`;
  }
  /* The slot app's own menu (wizard-ux issue 2854, on for everyone since issue 2860; James, 13 Dec 2026:
   * "put filters in that menu, instead of having it be an additional submenu. Similar to how with AI chats you can tap
   * that main bottom icon"). A tap on the Messages tile while its app is in front opens what that app handed Wizard
   * (WizardApp.menu.set, core/app-services.js: Messenger's All, Unread and Filter choices) in this same card, the way
   * the AI chats tile opens its views; one tap picks and goes back to the app, which applies it and sends its list
   * again. Holding the tile still opens the app menu below (another app for the slot), and the Apps tile is untouched.
   * An app with no menu: the app menu, as before. Issue 2860 (James: "make networks one row with just app icons,
   * multiselect or unselect"): a run of items with their own image (`img`) in one group is one sideways row of icons,
   * each named only for screen readers; a `toggle` item flips on a tap and the card stays open (the app sends its list
   * again, which repaints it); while any icon in a row is on, the others are dimmed. */
  function apAppMenu() {
    const P = apBar(), id = P?.slotId?.() || '';
    return id && P?.current?.() === 'slot' ? window.WizAppServices?.menu?.of?.(id) || null : null;
  }
  const AP_MI = {
    all: '<path d="M4 13h4l2 3h4l2-3h4M5 13l2-8h10l2 8v6H5z"/>',
    unread: '<path d="M20 12.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h8"/><circle cx="18.5" cy="6.5" r="2.5"/>',
    label: '<path d="M3.5 12.6V5a1.5 1.5 0 0 1 1.5-1.5h7.6L20.5 11.4a1.5 1.5 0 0 1 0 2.1l-7 7a1.5 1.5 0 0 1-2.1 0Z"/><circle cx="8" cy="8" r="1.2"/>',
    network: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5Z"/>',
    priority: '<path d="M5 9h14M5 15h9"/>',
    low: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.4-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    group: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.6-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15.5 6a3 3 0 0 1 0 5.6M17 14.6c2 .5 3.2 2 3.5 4.4"/>',
    merged: '<path d="M6 4v5a5 5 0 0 0 5 5h7M18 14l-3-3M18 14l-3 3M6 20v-5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/>',
  };
  // Issue 2874: whether a mark's own colour (#rrggbb) would vanish on the skin's background: its contrast with a dark
  // (or, on a light skin, a light) panel is under 1.5 (WCAG relative luminance). No colour: never.
  function apFaint(tint, light) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(tint || ''); if (!m) return false;
    const [r, g, b] = m.slice(1).map(h => { const c = parseInt(h, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b, bg = light ? 0.9 : 0.01;
    return (Math.max(L, bg) + 0.05) / (Math.min(L, bg) + 0.05) < 1.5;
  }
  // The skin's colour scheme, as the Appearance contract reads it (core/appearance-host.js): light only when it says so.
  function apLightSkin() {
    try { const v = getComputedStyle(document.documentElement).colorScheme || ''; return /\blight\b/.test(v) && !/\bdark\b/.test(v); } catch (_) { return false; }
  }
  function apMenuHtml(m) {
    const row = x => `<div class="ap-row${x.on ? ' ap-cur' : ''}"><button class="ap-open" type="button" role="${x.toggle ? 'menuitemcheckbox' : 'menuitemradio'}" aria-checked="${x.on}" data-apmenu="${esc(x.id)}"${x.on ? ' aria-current="true"' : ''} aria-label="${esc(x.label)}${x.count ? `, ${x.count}` : ''}">`
      + `<span class="ap-ic ap-mic" aria-hidden="true">${x.img ? `<img class="ap-mimg" src="${esc(x.img)}" alt="">` : AP_MI[x.icon] ? apSvg(AP_MI[x.icon]) : esc([...x.label][0] || '')}</span><span class="ap-nm">${esc(x.label)}</span>${x.count ? `<b class="ap-mn" aria-hidden="true">${x.count > 99 ? '99+' : x.count}</b>` : ''}</button></div>`;
    // An icon row (issue 2860): the item's own mark only, its label as the accessible name and tooltip. A mark whose own
    // colour would vanish on this skin (issue 2874: X's black on a dark skin) is drawn in the skin's text colour instead.
    const light = apLightSkin();
    const mark = x => !x.img ? `<span class="ap-mletter" aria-hidden="true">${esc([...x.label][0] || '')}</span>`
      : apFaint(x.tint, light) ? `<span class="ap-mmono" aria-hidden="true" style="--ap-mask:url(&quot;${esc(x.img)}&quot;)"></span>` : `<img src="${esc(x.img)}" alt="">`;
    const icon = (x, some) => `<button class="ap-micon${x.on ? ' on' : some ? ' dim' : ''}" type="button" role="${x.toggle ? 'menuitemcheckbox' : 'menuitemradio'}" aria-checked="${x.on}" data-apmenu="${esc(x.id)}" title="${esc(x.label)}" aria-label="${esc(x.label)}${x.count ? `, ${x.count}` : ''}">`
      + `${mark(x)}${x.count ? `<b class="ap-mn" aria-hidden="true">${x.count > 99 ? '99+' : x.count}</b>` : ''}</button>`;
    // One list per run of items in the same group, its name as the header (none for the first, ungrouped run).
    const runs = [];
    for (const x of m.items) { const last = runs[runs.length - 1]; if (last && last.group === x.group) last.items.push(x); else runs.push({ group: x.group, items: [x] }); }
    return runs.map(r => {
      const head = r.group ? apHead(esc(r.group)) : '', label = r.group ? ` aria-label="${esc(r.group)}"` : '';
      // (a toggle with no usable mark keeps its place in the row as its first letter)
      if (r.group && r.items.some(x => x.img) && r.items.every(x => x.img || x.toggle)) { const some = r.items.some(x => x.on); return head + `<div class="ap-icons" role="group"${label}>${r.items.map(x => icon(x, some)).join('')}</div>`; }
      return head + `<div class="ap-list" role="group"${label}>${r.items.map(row).join('')}</div>`;
    }).join('');
  }
  function apHtml() {
    if (apState.view === 'menu') { const m = apAppMenu(); return m ? apMenuHtml(m) : ''; }
    const q = apQ.value.trim();
    if (q) {
      const hits = apMatches(q).filter(apFits);
      return hits.length ? `<div class="ap-list" role="list">${hits.map((a, i) => apRow(a, apState.add ? apStar(a) : '', i ? '' : ' ap-best')).join('')}</div>` : '<p class="ap-none">No app matches</p>';
    }
    if (apState.view === 'all' && !apState.add) {
      return `${apHead(`<button class="ap-ib ap-back" type="button" data-apback aria-label="Back">${AP_I.back}</button>All apps`)}${apHead('Installed')}
        <div class="ap-list" role="list">${apAll().filter(a => apFits(a) && !apGetting(a.id)).map(a => apRow(a)).join('')}</div>`;
    }
    if (apState.view === 'all') { // Pin apps: every app with its pin
      return `${apHead(`<button class="ap-ib ap-back" type="button" data-apback aria-label="Back">${AP_I.back}</button>Pin apps`, '<button class="ap-tb" type="button" data-apdone>Done</button>')}
        <div class="ap-list" role="list">${apAll().map(a => apRow(a, apStar(a))).join('')}</div>`;
    }
    const other = apOtherSlot(), favs = apFavs().map(id => APP[id]).filter(a => apState.edit || apFits(a)), home = apHomeApp(favs, other);
    // On the phone the card opens on its end, right above the thumb (issue 2630), and Recent may be taller than the card
    // (issue 2878): the newest app is drawn last, right above the Messenger row, and older ones are a scroll up.
    const rec = apRecentRows(apSlotHome(), other).map(id => APP[id]).filter(apFits);
    if (window.WizCore.phoneBar?.thumb?.()) rec.reverse();
    const editBtn = apState.edit ? '<button class="ap-tb" type="button" data-apdone>Done</button>'
      : `<button class="ap-tb" type="button" data-apedit aria-label="Edit pinned apps">${AP_I.pencil}<span>Edit</span></button>`;
    const favRows = favs.map(a => apState.edit
      ? `<div class="ap-row ap-editing" data-aprow="${esc(a.id)}"><button class="ap-ib ap-minus" type="button" data-apminus="${esc(a.id)}" aria-label="Unpin ${esc(a.name)}">${AP_I.minus}</button><span class="ap-open ap-still">${ico('span', 'ap-ic', a)}<span class="ap-nm">${esc((window.WizCore?.listName?.(a) || a.name))}</span></span><span class="ap-ib ap-drag" data-apdrag="${esc(a.id)}" role="button" aria-label="Drag ${esc(a.name)} to reorder">${AP_I.drag}</span></div>`
      : apRow(a)).join('');
    const add = `<button class="ap-add" type="button" data-apadd>${AP_I.pin}<span>Pin apps</span></button>`;
    const favBody = favs.length ? `<div class="ap-list" role="list" data-apfavs>${favRows}</div>${apState.edit ? add : ''}`
      : `<p class="ap-empty">Pin apps to keep them here</p>${add}`;
    const pinB = a => `<button class="ap-ib ap-pin" type="button" data-appin="${esc(a.id)}" aria-label="Pin ${esc(a.name)}">${AP_I.pin}</button>`;
    // An open app's × closes it (wizard-ux issue 2350); a pinned open app has no pin of its own here (Pinned shows it).
    const open = apOpenIds(), favSet = new Set(apFavs());
    const xB = a => `<button class="ap-ib ap-x" type="button" data-apx="${esc(a.id)}" aria-label="${open.has(a.id) ? `Close ${esc(a.name)}` : `Remove ${esc(a.name)} from Recent`}">${AP_I.x}</button>`;
    const recBody = rec.length || home ? apHead('Recent') + `<div class="ap-list" role="list">${rec.map(a => apRow(a, `${favSet.has(a.id) ? '' : pinB(a)}${xB(a)}`)).join('')}${home ? apRow(home, pinB(home), ' ap-home') : ''}</div>` : '';
    return apSlotOffer() + apHead(`<span class="ap-pinmark">${AP_I.pin}</span>Pinned`, favs.length || apState.edit ? editBtn : '') + favBody + recBody;
  }
  // The fixed bottom row (issue 2631): not while editing Pinned or pinning apps.
  function apFootHtml() {
    if (apState.edit || apState.add || apState.view === 'menu') return '';
    const st = APP['app-store'] && apFits(APP['app-store']) ? '<button class="ap-storeb" type="button" data-apstore>App Store</button>' : '';
    return `<button class="ap-viewall" type="button" data-apall${apState.view === 'all' ? ' aria-current="page"' : ''}>View all apps</button>${st}`;
  }
  function apPaint() {
    if (!apState.open) return;
    apBody.innerHTML = apHtml();
    const foot = apFootHtml(); apFoot.innerHTML = foot; apFoot.hidden = !foot;
    apEl.classList.toggle('ap-tall', apState.view === 'all' && !apQ.value.trim());
    apEl.dataset.view = apState.view; apEl.classList.toggle('ap-editmode', apState.edit);
  }
  // Both sit just above the bar's tiles, wherever the skin and the phone put them; the panel (wide enough to reach over
  // the orb) also clears the orb's top.
  function apPlace(clearOrb) {
    const bar = $('#secR') || $('#dock'), dv = device.getBoundingClientRect(), r = bar?.getBoundingClientRect(); if (!r || !r.height) return;
    const o = clearOrb ? $('#orbWrap')?.getBoundingClientRect() : null, top = o && o.height ? Math.min(r.top, o.top) : r.top;
    device.style.setProperty('--ap-above', Math.round(dv.bottom - top + 4) + 'px');
  }
  // The menu's pointer (wizard-ux issue 2272): the open menu points at the slot it came from (core/phone-bar.js).
  function apPoint() { window.WizCore.phoneBar?.point?.(apEl, apState.open ? $('#dock')?.querySelector?.(`.sec-tile[data-sec="${apState.target === 'slot' ? 'slot' : 'apps'}"]`) : null); }
  function apOpen(target = 'apps', how = 'tap') {
    if (!apReady || !apOn()) return false;
    if (apState.open && apState.target !== target) apClose();
    apPlace(true);
    // (a tap, not a hold: the hold keeps picking another app for the slot, issue 2854)
    const menu = target === 'slot' && how !== 'hold' ? apAppMenu() : null;
    apState = { ...apState, open: true, view: menu ? 'menu' : 'home', edit: false, add: false, target, hold: how === 'hold', cur: apHolds(target) };
    apEl.dataset.target = target;
    apEl.setAttribute('aria-label', menu ? menu.name : 'Apps');
    apBar()?.menu?.(target, true);
    apStoreLoad(false); // the Messenger slot's Get offer, read ahead
    // Hold cards within thumb reach (wizard-ux issue 2630, on for everyone on the phone): the phone's card opens on
    // its end, Recent, right above the slot the thumb is on, also when Pinned and Recent are taller than the card.
    apQ.value = ''; apEl.hidden = false; apScrim.hidden = false; apPaint(); apBody.scrollTop = !menu && window.WizCore.phoneBar?.thumb?.() ? apBody.scrollHeight : 0;
    if (menu) apBody.querySelector('.ap-cur')?.scrollIntoView?.({ block: 'nearest' }); // (the app's menu: from its top, the chosen one in view)
    device.classList.add('ap-panel-up'); apPoint();
    requestAnimationFrame(() => { apEl.classList.add('open'); apScrim.classList.add('open'); });
    vib(6); return true;
  }
  function apClose() {
    if (!apState.open) return false;
    apState.open = false; apState.hold = false; apState.closedAt = Date.now(); apEl.classList.remove('open');
    for (const k of Object.keys(apGets)) if (apGets[k] === 'open') delete apGets[k]; // got: under Installed next time
    apBar()?.menu?.(apState.target, false); apScrim.classList.remove('open'); device.classList.remove('ap-panel-up');
    apQ.blur(); window.WosContextMenu?.isOpen && window.WosContextMenu.back?.();
    apEl.style.transform = ''; apEl.hidden = true; apScrim.hidden = true; return true;
  }
  function apPick(id) {
    const a = APP[id]; if (!a || !apFits(a)) return;
    const target = apState.target; apClose(); apOpened(a.id);
    // The Messenger slot's menu: the app goes in that slot.
    if (target === 'slot' && apBar()?.pin) { apBar().pin(a.id); return; }
    tapOpen(a, null, false, a.id === 'app-store'); // issue 2631: the App Store in this slot, not the panel
  }
  phoneBack?.watch?.(() => apState.open, () => { apClose(); return 'apps-panel'; }, 'apps-panel');
  apScrim.addEventListener('click', () => apClose());
  window.addEventListener?.('resize', () => { if (apState.open) apPoint(); }); // a turned phone: the tile moved
  window.addEventListener?.('wizard:installs', () => { if (apState.open && (apState.view === 'all' || apState.target === 'slot')) apPaint(); }); // a tracked Get moved on (All apps, or the slot's Messenger offer)
  // A tap on the bar while the panel is up closes it (the Apps tile itself toggles it, see appsPanelOpen).
  $('#dock').addEventListener('pointerdown', e => { if (apState.open && !e.target.closest?.(`.sec-tile[data-sec="${apState.target === 'slot' ? 'slot' : 'apps'}"]`)) apClose(); }, true);
  apEl.querySelector('[data-apform]').addEventListener('submit', e => {
    e.preventDefault(); const a = apMatches(apQ.value.trim()).filter(apFits)[0]; if (a) apPick(a.id);
  });
  apQ.addEventListener('input', () => { apPaint(); apBody.scrollTop = 0; });
  var apLong = null, apLongAt = 0;
  apEl.addEventListener('click', e => {
    const t = e.target.closest?.('button,[data-apdrag]'); if (!t) return;
    if (Date.now() - apLongAt < 600) return; // the long-press menu just opened from this finger
    const d = t.dataset;
    if (d.apmenu) { // the app applies it (issue 2854); a toggle keeps the card open, the app's new list repaints it (issue 2860)
      const m = apAppMenu(), x = m?.items.find(i => i.id === d.apmenu);
      if (x?.toggle) { vib(6); m.pick(d.apmenu); return; }
      apClose(); vib(6); m?.pick(d.apmenu); return;
    }
    if ('apstore' in d) { apPick('app-store'); return; }
    if ('apall' in d) { apState.view = 'all'; apState.add = false; apState.edit = false; apQ.value = ''; apPaint(); apBody.scrollTop = 0; return; } // (the bottom row stays up while searching)
    if ('apback' in d) { apState.view = 'home'; apState.add = false; apPaint(); return; }
    if ('apedit' in d) { apState.edit = true; apPaint(); return; }
    if ('apdone' in d) { if (apState.add) { apState.add = false; apState.view = 'home'; apState.edit = true; } else apState.edit = false; apQ.value = ''; apPaint(); return; }
    if ('apadd' in d) { apState.view = 'all'; apState.add = true; apQ.value = ''; apPaint(); apBody.scrollTop = 0; return; }
    if (d.apstar) { apSetFav(d.apstar, !apIsFav(d.apstar)); vib(6); return; }
    if (d.apminus) { apSetFav(d.apminus, false); vib(6); return; }
    if (d.apx) { apDropRecent(d.apx); return; }
    if (d.appin) { apSetFav(d.appin, true); vib(6); return; }
    if (d.apgetApp) { apGetApp(d.apgetApp); return; }
    if (d.apopen) { if (apState.add) { apSetFav(d.apopen, !apIsFav(d.apopen)); vib(6); return; } apPick(d.apopen); }
  });
  // Long-press a row: Add to / Remove from Favorites, and Add to Home Screen for every app the home-screen sheet can pin
  // (WizHomeScreenApps, as a hold on the Apps sheet or New desk grid; ux#2001). WosContextMenu, so Back and a tap
  // outside close it too.
  function apMenu(btn) {
    const id = btn.dataset.apopen, a = APP[id], M = window.WosContextMenu; if (!a || !M) return;
    apLongAt = Date.now(); vib(12);
    const r = btn.getBoundingClientRect(), fav = apIsFav(id), H = window.WizHomeScreenApps;
    // Add to home screen first (James: "maybe we want that to be the main action there"), then Pin.
    const items = [...(H?.canOffer?.(a) ? [{ label: 'Add to home screen', action: () => H.offer(a) }] : []), { label: fav ? 'Unpin' : 'Pin', action: () => apSetFav(id, !fav) }];
    M.open({ anchor: btn, x: Math.max(8, r.left + 12), y: r.bottom - 4, label: a.name, items });
  }
  apEl.addEventListener('contextmenu', e => { const b = e.target.closest?.('[data-apopen]'); if (!b) return; e.preventDefault(); if (Date.now() - apLongAt > 600) apMenu(b); });
  apEl.addEventListener('pointerdown', e => {
    const b = e.target.closest?.('button[data-apopen]'); clearTimeout(apLong?.t); apLong = null;
    if (b && !apState.add) apLong = { x: e.clientX, y: e.clientY, t: setTimeout(() => { apLong = null; apMenu(b); }, 500) };
  });
  apEl.addEventListener('pointermove', e => { if (apLong && Math.hypot(e.clientX - apLong.x, e.clientY - apLong.y) > 10) { clearTimeout(apLong.t); apLong = null; } });
  const apLongEnd = () => { if (apLong) { clearTimeout(apLong.t); apLong = null; } };
  apEl.addEventListener('pointerup', apLongEnd); apEl.addEventListener('pointercancel', apLongEnd);
  // Edit: drag a Favorite by its handle; the order is saved when the finger lifts.
  var apDrag = null;
  apEl.addEventListener('pointerdown', e => {
    const h = e.target.closest?.('[data-apdrag]'); if (!h) return;
    const row = h.closest('.ap-row'); e.preventDefault();
    apDrag = { id: e.pointerId, row, y: e.clientY }; row.classList.add('ap-dragging');
    try { h.setPointerCapture(e.pointerId); } catch (_) {}
  });
  apEl.addEventListener('pointermove', e => {
    if (!apDrag || e.pointerId !== apDrag.id) return;
    const list = apDrag.row.parentElement, rows = [...list.children].filter(r => r !== apDrag.row);
    const after = rows.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (after) { if (apDrag.row.nextElementSibling !== after) list.insertBefore(apDrag.row, after); } else if (list.lastElementChild !== apDrag.row) list.append(apDrag.row);
  });
  const apDragEnd = e => {
    if (!apDrag || e.pointerId !== apDrag.id) return;
    const list = apDrag.row.parentElement, order = [...list.children].map(r => r.dataset.aprow), id = apDrag.row.dataset.aprow; apDrag.row.classList.remove('ap-dragging'); apDrag = null;
    apMoveFav(id, order[order.indexOf(id) + 1] || '', order); vib(6); apPaint();
  };
  // Favorites: `id` now sits before `before` ('' = after the last one shown here). Favorites of apps not installed
  // here keep their place at the end. The box is told which apps follow it, so a gap left by another phone's edit
  // (one it removed meanwhile) still puts it in the right place.
  function apMoveFav(id, before, order = apFavs().filter(x => x !== id)) {
    const raw = apRead(AP_FAV); if (!raw.includes(id)) return;
    const shown = order.filter(x => x !== id), at = before ? shown.indexOf(before) : -1;
    shown.splice(at < 0 ? shown.length : at, 0, id);
    const mine = new Set(shown), rest = raw.filter(x => !mine.has(x)), all = [...shown, ...rest];
    // Both neighbours, so sending it twice (a lost answer) lands it in the same place.
    apWrite(AP_FAV, 'appFavorites', all, { op: 'move', item: id, items: all.slice(all.indexOf(id) + 1), after: all.slice(0, all.indexOf(id)).reverse() });
  }
  apEl.addEventListener('pointerup', apDragEnd); apEl.addEventListener('pointercancel', apDragEnd);
  // Swipe the panel right or down (from the top of its list) to close it.
  var apSw = null;
  apEl.addEventListener('touchstart', e => { const t = e.touches[0]; apSw = e.touches.length === 1 && !apDrag ? { x: t.clientX, y: t.clientY, top: apBody.scrollTop <= 0 } : null; }, { passive: true });
  apEl.addEventListener('touchmove', e => {
    if (!apSw || apDrag) return; const t = e.touches[0], dx = t.clientX - apSw.x, dy = t.clientY - apSw.y;
    const right = dx > 0 && dx > Math.abs(dy), down = apSw.top && dy > 0 && dy > Math.abs(dx) * 1.2;
    if (right || down) apEl.style.transform = right ? `translateX(${dx}px)` : `translateY(${dy}px)`; else apEl.style.transform = '';
    if (down && e.cancelable) e.preventDefault();
  }, { passive: false });
  const apSwEnd = e => {
    if (!apSw) return; const t = e.changedTouches?.[0], s = apSw; apSw = null; if (!t) { apEl.style.transform = ''; return; }
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if ((dx > 70 && dx > Math.abs(dy)) || (s.top && dy > 70 && dy > Math.abs(dx))) { vib(6); apClose(); } else apEl.style.transform = '';
  };
  apEl.addEventListener('touchend', apSwEnd); apEl.addEventListener('touchcancel', apSwEnd);

  /* ---- hold a slot's tile: its menu, let go picks ---- */
  var apHoldT = 0, apHoldFrom = null;
  // From app-sections.js: the finger went down on the Messenger or Apps tile (`target`: 'slot' or 'apps'). Held, the
  // slot's app menu opens (a tile held while its own menu is up keeps it, now held).
  function apHold(e, target = 'apps') {
    clearTimeout(apHoldT); apHoldT = 0;
    if (!apReady || !apOn()) return;
    apHoldT = setTimeout(() => { apHoldT = 0; if (apState.open && apState.target === target && apState.view !== 'menu') { apState.hold = true; vib(14); } else apOpen(target, 'hold'); }, 350); // (the app's own menu up: a hold swaps to the app menu, issue 2854)
    apHoldFrom = { x: e.clientX, y: e.clientY };
  }
  // The held menu's control under the finger (a row, All apps, a header button), or null.
  const apHot = (x, y) => { const el = document.elementFromPoint(x, y); return el && apEl.contains(el) ? el.closest('button, [data-apdrag], input') : null; };
  function apMark(el) { apEl.querySelectorAll('.hot').forEach(b => { if (b !== el) b.classList.remove('hot'); }); if (el && !el.classList.contains('hot')) { el.classList.add('hot'); vib(5); } }
  // Returns true while the held menu owns this finger.
  function apHoldMove(e) {
    if (apHoldT && apHoldFrom && Math.hypot(e.clientX - apHoldFrom.x, e.clientY - apHoldFrom.y) > 10) { clearTimeout(apHoldT); apHoldT = 0; }
    if (apState.open && apState.hold) { const h = apHot(e.clientX, e.clientY); apMark(h && h.tagName !== 'INPUT' ? h : null); return true; }
    return false;
  }
  // The finger lifted. True when the held menu had it.
  function apHoldEnd(e) {
    clearTimeout(apHoldT); apHoldT = 0; apHoldFrom = null;
    if (!apState.open || !apState.hold) return false;
    // Let go on a control: it acts as a tap (a row picks; All apps and the like leave the menu open, now waiting for a
    // tap); on the search field: it takes the typing; anywhere else: the menu stays, waiting for a tap. Within thumb
    // reach (wizard-ux issue 2630, on for everyone on the phone).
    apState.hold = false; apMark(null);
    const h = e.type === 'pointerup' ? apHot(e.clientX, e.clientY) : null;
    if (h?.tagName === 'INPUT') h.focus(); else if (h) h.click(); else if (!window.WizCore.phoneBar?.thumb?.()) apClose();
    return true;
  }

  /* ---- Apps in front: a bar swipe steps one app through Recent ---- */
  function apStepping() { return apReady && apOn() && !apState.open && !appVars.sheet && apBar()?.current?.() === 'apps'; }
  function apFront() {
    const P = apBar(); if (typeof P?.front === 'function') return P.front() || '';
    const did = P?.sections?.().apps, d = did ? appVars.desks.find(x => x.id === did) : null;
    const w = d ? appVars.W[d.focus] || appVars.W[d.wins[0]] : null; return w?.app === 'chats' && w.agent ? 'agent:' + w.agent : w?.appId || '';
  }
  function apStepList() {
    const P = apBar(), skip = new Set([P?.slotId?.() || '', CHATS_APP.id]);
    // An agent's chats step like any app: they open as their own window in the Apps section (ux#2007).
    return apRecentAll().filter(id => !skip.has(id) && ((APP[id]?.kind === 'wizard' && APP[id].url) || (APP[id]?.kind === 'chats' && APP[id].agent)));
  }
  // step +1: the next older recent app (a swipe to the left); -1: back toward the newest (a swipe to the right).
  function apStep(step) {
    const list = apStepList(), cur = apFront(), at = list.indexOf(cur);
    const to = at < 0 ? (step > 0 ? list.findIndex(id => id !== cur) : -1) : at + step;
    if (to < 0 || to >= list.length || list[to] === cur) { vib(4); return false; } // the ends: it stays (no wrap)
    const a = APP[list[to]]; openApp(a); vib(8);
    toast('⇄', `${esc(a.name)} · ${to + 1} of ${list.length}`, 1200);
    return true;
  }

  /* ---- staying in step ---- */
  addEventListener('wizard:apps', () => apPaint());
  addEventListener('wos:prefs', () => apPaint());
  // The slot app's menu changed (its list, the chosen one) or went (switch off, the app gone): repaint or close.
  const apMenuGone = () => apState.open && apState.view === 'menu' && !apAppMenu();
  addEventListener('wizard:app-menu', () => {
    if (apMenuGone()) { apClose(); return; }
    if (!(apState.open && apState.view === 'menu')) return;
    // (a toggle's new list, issue 2860: the card keeps where it was scrolled)
    const top = apBody.scrollTop;
    apPaint(); apBody.scrollTop = top;
  });
  new MutationObserver(() => { if (!apOn() || apMenuGone()) apClose(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-shell', 'data-tweaks'] });
  apReady = true;
  // Read-only view for tests and QA.
  window.WizCore.appsPanel = Object.freeze({ on: apOn, isOpen: () => apState.open, view: () => ({ ...apState }), target: () => apState.target, openFor: (target, how) => apOpen(target, how), favorites: apFavs, moveFav: (id, before) => { apMoveFav(id, before); apPaint(); }, recent: apRecent, stepList: apStepList, front: apFront, open: apOpen, close: apClose, step: apStep, stepping: apStepping });
  // appsPanelOpen: the Apps tile's selector; false only before this part is ready (the Apps sheet opens then).
  const appsPanelOpen = () => apOpen('apps');
  // The Apps tile tapped while the panel is up (or closed by this same finger): it goes away, nothing else happens.
  const appsPanelToggled = () => { if (apClose()) return true; return Date.now() - apState.closedAt < 500; };
  return { appsPanelHold: apHold, appsPanelHoldEnd: apHoldEnd, appsPanelHoldMove: apHoldMove, appsPanelOn: apOn, appsPanelOpen, appsPanelToggled, appsStep: apStep, appsStepping: apStepping };
};
