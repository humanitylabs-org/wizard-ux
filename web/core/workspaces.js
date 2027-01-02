/* Saved Wizards, not shell desktops. Native owns its registry; web entries never
 * confer access. Target auth remains authoritative. No polling or idle timers. */
(() => {
  'use strict';
  const KEY = 'wos.workspaces.v1', MAX = 100;
  // The owner's list lives on the box (Agent Service ui-preferences `savedWizards`, wizard-ux issue 1237), so every
  // device signed into this Wizard shows the same switcher. live.js keeps the box list cached in BOX (offline cache)
  // and edits it by item operation (WizLive.prefOps). KEY is only the list from before: uploaded once (MOVED), then
  // left alone. A service without the field never fills BOX, so this device keeps its own list as before.
  const BOX = 'wos.workspaces.box.v1', MOVED = 'wos.workspaces.moved.v1', AUTO = 'wos.workspaces.auto.v1';
  // When this device last reached each saved Wizard, and when it last failed to (wizard-ux#1670): the page can't probe
  // another origin (CSP), so this is what we know: arriving here from it, or the Android app switching to it or not.
  const REACH = 'wos.workspaces.reach.v1', DAY = 864e5, STALE = 30 * DAY, GONE = 7 * DAY;
  const text = (v, n = 120) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  const native = () => window.wizardUX?.native?.workspaces === true;
  function address(value) {
    try {
      const u = new URL(text(value, 2048));
      return ['http:', 'https:'].includes(u.protocol) && u.hostname && !u.username && !u.password ? u.href : '';
    } catch (_) { return ''; }
  }
  function normalize(items) {
    const ids = new Set();
    return (Array.isArray(items) ? items : []).slice(0, MAX).flatMap(v => {
      if (!v || typeof v !== 'object') return [];
      const id = text(v.id); if (!id || ids.has(id)) return []; ids.add(id);
      return [{ id, name: text(v.name) || 'Wizard', url: address(v.url),
        kind: ['this-mac', 'remote', 'company', 'managed'].includes(v.kind) ? v.kind : 'remote',
        status: ['ready', 'starting', 'offline', 'unknown'].includes(v.status) ? v.status : 'unknown',
        subtitle: text(v.subtitle), role: text(v.role), org: text(v.org), source: text(v.source) }];
    });
  }
  let state = { active: 'this', items: [] }, registry = {}, pending = '', handoff = '', handoffTo = '', loading = null, api = null, overlay = null;
  const subscribers = new Set();
  const snapshot = () => ({ active: state.active, items: state.items.map(v => ({ ...v })), pending });
  function accept(value) {
    const items = normalize(value?.items);
    if (!items.length) throw new Error('Couldn’t read your Wizards.');
    state = { active: items.some(i => i.id === value.active) ? value.active : items[0].id, items };
  }
  function notify() {
    for (const fn of subscribers) { try { fn(snapshot()); } catch (_) {} }
    if (overlay?.menu && overlay.signature !== JSON.stringify(state)) openMenu(overlay.anchor, true);
    else if (overlay?.picker && overlay.signature !== JSON.stringify(state)) openPicker(overlay.anchor, true);
  }
  function publish() { notify(); window.dispatchEvent(new CustomEvent('wizard:workspaces', { detail: snapshot() })); }
  function saved() {
    try {
      const raw = localStorage.getItem(KEY) || '[]'; if (raw.length > 250000) return [];
      return normalize(JSON.parse(raw)).filter(v => v.url).map(v => ({ ...v, kind: 'remote', source: 'local' }));
    } catch (_) { return []; }
  }
  const origin = url => { try { return new URL(url).origin; } catch (_) { return ''; } };
  const hostName = url => { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } };
  function reaches() {
    try { const v = JSON.parse(localStorage.getItem(REACH) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; }
  }
  function stamp(url, ok) {
    const at = origin(url); if (!at) return;
    const all = reaches(), cur = all[at] && typeof all[at] === 'object' ? all[at] : {};
    // down: the first failure since it last answered ("Offline since …"); an answer clears it.
    // The newest result always wins: one in the same millisecond as the other kind is stamped just after it.
    const now = Math.max(Date.now(), (Number(cur[ok ? 'fail' : 'ok']) || 0) + 1), next = { ...cur, [ok ? 'ok' : 'fail']: now };
    if (ok) delete next.down; else if (!cur.down || (Number(cur.ok) || 0) > (Number(cur.fail) || 0)) next.down = now;
    all[at] = next;
    const keep = Object.entries(all).sort((a, b) => Math.max(b[1]?.ok || 0, b[1]?.fail || 0) - Math.max(a[1]?.ok || 0, a[1]?.fail || 0)).slice(0, MAX);
    try { localStorage.setItem(REACH, JSON.stringify(Object.fromEntries(keep))); } catch (_) {}
  }
  const live = () => typeof window.WizLive?.prefOps === 'function' ? window.WizLive : null;
  // The box's copy of the checks (ui-preferences wizardReach, wizard-ux issue 3118): the Android app checks the Wizards
  // and shares each result there, so a desktop (whose page can't check another Wizard) folds a dead one too. null until
  // this box has answered with it.
  const BOXREACH = 'wos.workspaces.boxreach.v1';
  function boxReach() {
    if (native() || !live()) return null;
    try { const raw = localStorage.getItem(BOXREACH); if (raw == null) return null; const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (_) { return null; }
  }
  // What is known about reaching an origin: this device's own record and the box's, the newest of each.
  function reachOf(at) {
    const mine = reaches()[at] || {}, box = boxReach()?.[at] || {}, n = v => Number(v) || 0;
    const ok = Math.max(n(mine.ok), n(box.ok)), fail = Math.max(n(mine.fail), n(box.fail));
    const downs = [n(mine.down), n(box.down)].filter(d => d > ok);
    return { ok, fail, down: fail > ok ? (downs.length ? Math.min(...downs) : fail) : 0 };
  }
  // A check's result goes to the box when it says something new: another answer, or the last one shared is 6 h old.
  // A check that came back before the box answered is shared once it has (shareMine, on every settle).
  function share(at, ok, when) {
    const box = boxReach(); if (box === null || !(when > 0)) return;
    const r = box[at] || {}, last = Number(ok ? r.ok : r.fail) || 0, other = Number(ok ? r.fail : r.ok) || 0;
    if (last >= when || (last > other && when - last < 6 * 36e5)) return;
    void Promise.resolve(live().prefOps([{ op: 'set', key: 'wizardReach', item: { origin: at, ok, at: when } }])).catch(() => {});
  }
  function shareMine() {
    if (boxReach() === null) return;
    const all = reaches();
    for (const v of state.items) {
      const at = v.url && v.id !== 'this' ? origin(v.url) : '', r = all[at]; if (!r) continue;
      const ok = Number(r.ok) || 0, fail = Number(r.fail) || 0;
      share(at, ok >= fail, Math.max(ok, fail));
    }
  }
  // null until this box has answered with a savedWizards list (an older Agent Service never does).
  function boxSaved() {
    if (native() || !live()) return null;
    try {
      const raw = localStorage.getItem(BOX); if (raw == null || raw.length > 250000) return null;
      const list = JSON.parse(raw); if (!Array.isArray(list)) return null;
      return normalize(list).filter(v => v.url).map(v => ({ ...v, kind: 'remote', source: 'box' }));
    } catch (_) { return null; }
  }
  const moved = () => { try { return localStorage.getItem(MOVED) === '1'; } catch (_) { return false; } };
  const op = (o, item) => ({ op: o, key: 'savedWizards', item });
  const boxEntry = v => ({ id: v.id, name: v.name, url: v.url });
  // One-time upload of this device's saved Wizards. Adding is a no-op on the box for an id or address it already has,
  // so two devices uploading the same Wizard keep one entry. Marked done only once the box took it (wizard-ux issue
  // 3043); until then the device list keeps showing next to the box's. Tried once per page load.
  let moving = false;
  function moveLocal() {
    if (moving || moved() || boxSaved() === null) return;
    // Never a Wizard the owner removed (wizard-ux issue 3118): a first load can save one here before the box answered.
    const gone = new Set(forgotten()), items = saved().filter(v => !gone.has(origin(v.url))); moving = true;
    const done = () => { try { localStorage.setItem(MOVED, '1'); } catch (_) {} };
    if (!items.length) { done(); return; }
    void Promise.resolve(live().prefOps(items.map(v => op('add', boxEntry(v))))).then(ok => { if (ok) done(); }, () => {});
  }
  // Removed Wizards (by origin) stay out of the switcher, whatever remembered them, until added again (wizard-ux issue
  // 3043). The list lives on the box (ui-preferences `forgottenWizards`, wizard-ux issue 3118), so a Remove here, on
  // another device or by the owner's agent reaches every device and the Android app; FORGOT is this device's own copy,
  // the only list on a box without the field.
  const FORGOT = 'wos.workspaces.forgot.v1', BOXGONE = 'wos.workspaces.boxforgot.v1';
  const strings = raw => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch (_) { return []; } };
  // null until this box has answered with a forgottenWizards list (an older Agent Service never does).
  function boxForgot() {
    if (native() || !live()) return null;
    try { const raw = localStorage.getItem(BOXGONE); return raw == null ? null : strings(raw); } catch (_) { return null; }
  }
  const mineGone = () => { try { return strings(localStorage.getItem(FORGOT)); } catch (_) { return []; } };
  const keepMine = list => { try { localStorage.setItem(FORGOT, JSON.stringify(list.slice(-MAX))); } catch (_) {} };
  // With a box list, this device's older removals are uploaded to it once (each an add), then the box's list alone
  // decides, so adding a Wizard again on any device brings it back here too.
  let movingGone = false;
  function moveGone() {
    const mine = mineGone(); if (movingGone || !mine.length || boxForgot() === null) return;
    movingGone = true;
    void Promise.resolve(live().prefOps(mine.map(item => ({ op: 'add', key: 'forgottenWizards', item }))))
      .then(ok => { if (ok) keepMine(mineGone().filter(x => !mine.includes(x))); }, () => {}).finally(() => { movingGone = false; });
  }
  function forgotten() {
    const box = boxForgot();
    return box === null ? mineGone() : [...new Set([...box, ...mineGone()])];
  }
  function forget(url, on = true) {
    const at = origin(url); if (!at || at === location.origin) return;
    const now = mineGone().filter(x => x !== at), box = boxForgot();
    if (box === null) { if (on) now.push(at); keepMine(now); return; }
    keepMine(now);
    if (box.includes(at) !== on) void Promise.resolve(live().prefOps([{ op: on ? 'add' : 'remove', key: 'forgottenWizards', item: at }])).catch(() => {});
  }
  // The Android app forgets them too (WizardOSNative.forgetWizards), so a removed Wizard never comes back from the
  // phone's own list. Told once per page load for each version of the list.
  let toldApp = '';
  function tellApp() {
    const app = droid(), gone = forgotten(), sig = JSON.stringify(gone);
    if (native() || !gone.length || sig === toldApp || typeof app?.forgetWizards !== 'function') return;
    toldApp = sig; try { app.forgetWizards(sig); } catch (_) {}
  }
  // The Wizards the Android app has been connected to (wizard-ux issue 3043): read live on every list and every open,
  // so the way back to the Wizard you came from never depends on a save to this box having landed. The app answers []
  // while its WebView is not on the shell (Welcome, a moment mid-load): the last list it gave is used then.
  const APP = 'wos.workspaces.app.v1', appId = url => 'from-' + new URL(url).host.replace(/[^a-z0-9.-]/gi, '-').slice(0, 60);
  function appKnown() {
    const app = droid(); if (native() || typeof app?.knownWizards !== 'function') return [];
    let raw = null; try { raw = JSON.parse(app.knownWizards() || '[]'); } catch (_) {}
    let list = (Array.isArray(raw) ? raw : []).slice(0, 20).flatMap(k => {
      const url = address(k?.url); if (!url || origin(url) === location.origin) return [];
      return [{ url, name: text(k?.name, 60) || new URL(url).hostname.split('.')[0] || 'Wizard' }];
    });
    try {
      if (list.length) localStorage.setItem(APP, JSON.stringify(list));
      else { const v = JSON.parse(localStorage.getItem(APP) || '[]'); list = (Array.isArray(v) ? v : []).flatMap(k => { const url = address(k?.url); return url && origin(url) !== location.origin ? [{ url, name: text(k?.name, 60) || 'Wizard' }] : []; }); }
    } catch (_) {}
    return list;
  }
  function persist(items) {
    localStorage.setItem(KEY, JSON.stringify(items.map(({ id, name, url }) => ({ id, name, url, kind: 'remote' }))));
  }
  function merge() {
    const own = { id: 'this', name: text(registry.this?.wizard) || 'This Wizard', url: location.origin, kind: 'remote', status: 'ready', source: 'registry' };
    const managed = (Array.isArray(registry.managed) ? registry.managed : []).slice(0, MAX - 1).map(v => ({ ...v, kind: v.kind === 'company' ? 'company' : v.kind === 'remote' ? 'remote' : 'managed', source: 'registry' }));
    // A removed Wizard (wizard-ux issue 3118) is left out whichever list holds it: managed, saved, local or the app's.
    const gone = new Set(forgotten()), kept = v => v.id === 'this' || !v.url || !gone.has(origin(v.url));
    const entries = normalize([own, ...managed]).filter(kept);
    const urls = new Set(entries.filter(v => v.url).map(v => v.url));
    const origins = new Set(entries.filter(v => v.url).map(v => new URL(v.url).origin));
    // One Wizard is one row: the same address, or the same machine (host) under the same name on another port or scheme.
    const same = v => { const h = hostName(v.url), n = v.name.toLowerCase(); return entries.some(i => i.url && hostName(i.url) === h && i.name.toLowerCase() === n); };
    const box = boxSaved();
    // Then every Wizard the Android app knows and nobody removed, whatever the box's list holds.
    const app = appKnown().filter(k => !gone.has(origin(k.url))).reverse()
      .map(k => ({ id: appId(k.url), name: k.name, url: k.url, kind: 'remote', status: 'unknown', source: 'app' }));
    for (const v of [...(box === null ? saved() : moved() ? box : [...box, ...saved()]).filter(kept), ...app]) if (!entries.some(i => i.id === v.id) && !urls.has(v.url) && !origins.has(new URL(v.url).origin) && !same(v) && entries.length < MAX) { entries.push(v); urls.add(v.url); origins.add(new URL(v.url).origin); }
    accept({ active: 'this', items: entries });
  }
  function ingest(devices) { if (!native() && devices && typeof devices === 'object') { registry = devices; nameForApp(); if (!pending) { merge(); publish(); } } }
  async function list() {
    if (loading) return loading;
    loading = (async () => {
      if (native()) { const result = await window.WizCore.bridge.call('workspaces.list', {}); if (!pending) { accept(result); notify(); } }
      else {
        const cached = window.WosResources?.state?.devices;
        if (cached) registry = cached;
        else {
          try {
            const r = await fetch('/api/system/devices', { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) });
            if (r.ok) { const j = await r.json(); if (j && typeof j === 'object') registry = j; }
          } catch (_) { /* local entries and this Wizard remain usable offline */ }
        }
        nameForApp(); settle();
        if (!pending) { merge(); publish(); }
      }
      return snapshot();
    })().finally(() => { loading = null; });
    return loading;
  }
  function subscribe(fn) {
    if (typeof fn !== 'function' || subscribers.size >= MAX) throw new Error('Too many workspace viewers.');
    subscribers.add(fn); fn(snapshot()); return () => subscribers.delete(fn);
  }
  const subtitle = v => [v.org, v.role === 'technical-admin' ? 'Technical Admin' : v.role === 'owner' ? 'Owner' : v.role === 'member' ? 'Member' : '', v.subtitle || (v.kind === 'this-mac' ? 'This Mac' : v.kind === 'company' ? 'Company Wizard' : '')].filter(Boolean).join(' · ');
  function groups(items = state.items) {
    const mine = items.filter(v => v.kind !== 'managed'), managed = items.filter(v => v.kind === 'managed');
    if (!mine.length || !managed.length) return [{ label: '', items }];
    const out = [{ label: 'My Wizards', items: mine }];
    for (const item of managed) {
      const label = item.org ? `Managed · ${item.org}` : 'Managed';
      let g = out.find(v => v.label === label); if (!g) out.push(g = { label, items: [] }); g.items.push(item);
    }
    return out;
  }
  // Only origin URLs inherit the shell path. An explicitly supplied path stays at
  // its own root, never receives a chat id/query from the current Wizard.
  function destination(value) {
    const u = new URL(address(value) || (() => { throw new Error('Use an http:// or https:// address.'); })());
    if (u.pathname === '/' && !u.search && !u.hash) u.pathname = location.pathname;
    return u.href;
  }
  // A saved Wizard lives in one origin's localStorage, so the Wizard we navigate to cannot see it. Carry a
  // safe way back in the URL hash (name + address only, no access); the target saves it once and strips it.
  const FROM = 'wzfrom=';
  function withReturn(url) {
    if (native()) return url;
    const u = new URL(url); if (u.hash) return url;
    const here = text(registry.this?.wizard) || location.hostname.split('.')[0] || 'Wizard';
    u.hash = FROM + encodeURIComponent(JSON.stringify({ name: text(here, 60), url: location.origin + location.pathname }));
    return u.href;
  }
  function adoptReturn() {
    try {
      if (native() || !location.hash.startsWith('#' + FROM)) return;
      const r = JSON.parse(decodeURIComponent(location.hash.slice(1 + FROM.length)));
      history.replaceState(history.state, '', location.pathname + location.search);
      const url = address(r?.url), name = text(r?.name, 60) || 'Wizard';
      if (!url || new URL(url).origin === location.origin) return;
      arrived = { name, url }; stamp(url, true);
    } catch (_) { /* a malformed hash is ignored */ }
  }
  // Save a Wizard this device has been on (the one we came from, or one the Android app connected to) once, without
  // asking: the owner never has to know or type its address. In the shared list when this box has one.
  function remember(url, name) {
    url = address(url); name = text(name, 60) || 'Wizard';
    if (!url || origin(url) === location.origin) return false;
    const box = boxSaved(), mine = box === null ? saved() : [...box, ...(moved() ? [] : saved())];
    // Wizards shown only because the Android app knows them still go into the saved list.
    if (mine.some(v => origin(v.url) === origin(url)) || state.items.some(v => v.source !== 'app' && v.url && origin(v.url) === origin(url))) return false;
    const id = appId(url);
    if (box === null) { persist([...saved(), { id, name, url, kind: 'remote' }].slice(-MAX)); return true; }
    return Promise.resolve(live().prefOps([op('add', { id, name, url })])).catch(() => false);
  }
  let arrived = null;
  adoptReturn();
  // The Android app remembers the Wizards it was connected to through Change Wizard (address and name). Each one is
  // added once per device; a Wizard the owner forgets afterwards stays forgotten.
  const droid = () => window.WizardOSNative;
  // Each is saved to the list once; marked done only when it is there (wizard-ux issue 3043), tried once per page load.
  const trying = new Set();
  function fromApp() {
    if (native()) return;
    let done = [];
    try { done = JSON.parse(localStorage.getItem(AUTO) || '[]'); if (!Array.isArray(done)) done = []; } catch (_) { done = []; }
    const gone = new Set(forgotten()), mark = at => {
      try { const now = JSON.parse(localStorage.getItem(AUTO) || '[]'); const list = Array.isArray(now) ? now : []; if (!list.includes(at)) localStorage.setItem(AUTO, JSON.stringify([...list, at].slice(-MAX))); } catch (_) {}
    };
    // An app that checks its Wizards (wizard-ux issue 3118): only one that answered from this phone is saved to the
    // shared list, so a dead one never lands on every device's switcher. An older app saves each, as before.
    const checks = typeof droid()?.checkWizards === 'function';
    for (const k of appKnown()) {
      const at = origin(k.url); if (done.includes(at) || gone.has(at) || trying.has(at) || (checks && !reachOf(at).ok)) continue;
      trying.add(at);
      const r = remember(k.url, k.name);
      if (r && typeof r.then === 'function') void r.then(ok => { if (ok) mark(at); });
      else mark(at);
    }
  }
  // Tell the app this Wizard's name, so another Wizard can list it by name after a Change Wizard.
  function nameForApp() {
    const name = text(registry.this?.wizard, 60), app = droid();
    if (name && !native() && typeof app?.nameThisWizard === 'function') try { app.nameThisWizard(name); } catch (_) {}
  }
  // Runs whenever the lists may have changed (load, box answer, resources): upload once, add arrivals, then show.
  let settling = false;
  function settle() {
    if (settling) return; settling = true;
    try { moveLocal(); if (arrived) { forget(arrived.url, false); remember(arrived.url, arrived.name); arrived = null; } moveGone(); fromApp(); tellApp(); shareMine(); } finally { settling = false; }
  }
  const toast = message => api?.toast(message);
  // The Android app could not switch (it says why itself): show the Wizard that is still open as the active one.
  function switchFailed() { if (!handoff) return; stamp(handoffTo, false); state.active = handoff; handoff = handoffTo = ''; notify(); }
  // The app checked the other Wizard answers before it reopens on it: this page going away mid-switch means it did.
  window.addEventListener('pagehide', () => { if (handoff && handoffTo) stamp(handoffTo, true); });
  function close() {
    if (!overlay) return false;
    const old = overlay; overlay = null; old.release?.(); old.abort.abort(); old.root.remove();
    old.anchor?.setAttribute('aria-expanded', 'false'); old.anchor?.focus?.({ preventScroll: true }); return true;
  }
  async function switchTo(id) {
    if (pending) throw new Error('A Wizard is already opening.');
    const item = state.items.find(v => v.id === id); if (!item) throw new Error('Wizard not found.');
    if (!native() && !item.url) throw new Error(`${item.name} isn’t running Wizard yet, so there’s nothing to switch to.`);
    if (state.active === id) { close(); return { ok: true }; }
    const previous = state.active;
    // Same click task, before any bridge call/await: retained row is busy+active,
    // control answers, overlay is gone. Rollback preserves the original Wizard.
    pending = id; state.active = id;
    const row = overlay?.root.querySelector('[data-workspace-id="' + CSS.escape(id) + '"]');
    row?.setAttribute('aria-busy', 'true'); row?.setAttribute('aria-checked', 'true');
    close(); notify();
    try {
      if (native()) {
        const result = await window.WizCore.bridge.call('workspaces.switch', { id });
        if (result?.ok !== true) throw new Error('Couldn’t open that Wizard.');
      } else {
        const dest = destination(item.url), droid = window.WizardOSNative;
        // The Android app owns one Wizard at a time: ask it to switch inside the app. Navigating its WebView to
        // another origin would be handed to the phone's browser. It answers "refused" for anything it won't switch to.
        if (typeof droid?.switchWizard === 'function' && droid.switchWizard(new URL(dest).origin) === 'started') { handoff = previous; handoffTo = dest; }
        else location.assign(withReturn(dest));
      }
      return { ok: true };
    } catch (error) { state.active = previous; toast('Couldn’t open that Wizard. Please try again.'); throw error; }
    finally { pending = ''; notify(); }
  }
  // A new address for a saved Wizard: a valid one that no other entry already uses.
  function moveTo(params) {
    const url = address(params.url);
    if (!url) throw new Error('Use an http:// or https:// address, without a password.');
    if (state.items.some(v => v.id !== params.id && v.url && origin(v.url) === origin(url))) throw new Error('That Wizard is already in your list.');
    return url;
  }
  // Undo of a remove puts the same entry back, unless it (or its address) came back meanwhile.
  function restorable(params, list) {
    const url = address(params.url), name = text(params.name) || 'Wizard', id = text(params.id);
    if (!url || !id) throw new Error('Couldn’t put that Wizard back.');
    if (list.some(v => v.id === id) || state.items.some(v => v.source !== 'app' && v.url && origin(v.url) === origin(url))) return null;
    return { id, name, url };
  }
  async function mutate(action, params) {
    if (pending) throw new Error('Please wait for your Wizard to open.');
    if (native()) {
      if (action === 'address' || action === 'restore') throw new Error('Change this Wizard in the app that owns the list.');
      const result = await window.WizCore.bridge.call('workspaces.' + action, params);
      if (result?.ok !== true) throw new Error('Couldn’t save that change.');
      await list(); return result;
    }
    // A Wizard shown only because the Android app knows it (wizard-ux issue 3043): Remove hides it on this device;
    // Rename and Change address save it to the list with the change.
    const appOnly = state.items.find(v => v.id === params?.id && v.source === 'app');
    if (appOnly && action === 'remove') { forget(appOnly.url); merge(); publish(); return { ok: true }; }
    if (appOnly && (action === 'rename' || action === 'address')) {
      const name = action === 'rename' ? text(params.name) : appOnly.name, url = action === 'address' ? moveTo(params) : appOnly.url;
      if (!name) throw new Error('Give this Wizard a name.');
      if (url !== appOnly.url) forget(appOnly.url);
      return mutate('restore', { id: appOnly.id, name, url });
    }
    // Read before forgetting: on the box, forgetting a Wizard also drops its saved entry (wizard-ux issue 3118).
    const was = state.items.find(v => v.id === params?.id), box = boxSaved();
    // A new address is checked before the old one is forgotten: a refused edit must leave the Wizard where it was.
    if (action === 'address') moveTo(params);
    if (action === 'remove' && was?.url) forget(was.url);
    if (action === 'address' && was?.url && origin(was.url) !== origin(params.url)) forget(was.url);
    if (action === 'add' || action === 'restore' || action === 'address') forget(params?.url, false);
    if (box !== null) {
      moveLocal();
      const all = moved() ? box : [...box, ...saved()];
      let ops;
      if (action === 'add') {
        const url = address(params.url), name = text(params.name);
        if (!url) throw new Error('Use an http:// or https:// address, without a password.');
        if (!name) throw new Error('Give this Wizard a name.');
        if (state.items.length >= MAX) throw new Error('Your Wizard list is full. Remove one first.');
        if (state.items.some(v => v.url === url) || all.some(v => origin(v.url) === origin(url))) throw new Error('That Wizard is already in your list.');
        ops = [op('add', { id: 'remote-' + crypto.randomUUID(), name, url })];
      } else if (action === 'restore') {
        const back = restorable(params, all); if (!back) return { ok: true };
        ops = [op('add', back)];
      } else {
        if (!all.some(v => v.id === params.id)) throw new Error('Manage this entry on the computer that owns the list.');
        if (action === 'rename') { const name = text(params.name); if (!name) throw new Error('Give this Wizard a name.'); ops = [{ op: 'set', key: 'savedWizards/' + params.id + '/name', item: name }]; }
        else if (action === 'address') {
          const url = moveTo(params), was = all.find(v => v.id === params.id);
          // The box has no per-field address edit: the same entry (id and name) goes out and back in with the new address.
          ops = [op('remove', params.id), op('add', { id: params.id, name: was.name, url })];
        } else ops = [op('remove', params.id)];
      }
      // Shown at once from the cached list; the box applies the same operation (queued while offline).
      void live().prefOps(ops).catch(() => {});
      // Until this device's older list is uploaded it still shows next to the box's: edit it the same way.
      if (!moved() && action !== 'add' && action !== 'restore') {
        const items = saved(), i = items.findIndex(v => v.id === params.id);
        if (i >= 0) {
          if (action === 'remove') items.splice(i, 1);
          else if (action === 'rename') items[i].name = text(params.name);
          else if (action === 'address') items[i].url = address(params.url);
          persist(items);
        }
      }
      merge(); publish(); return { ok: true };
    }
    const items = saved();
    if (action === 'add') {
      const url = address(params.url), name = text(params.name);
      if (!url) throw new Error('Use an http:// or https:// address, without a password.');
      if (!name) throw new Error('Give this Wizard a name.');
      if (state.items.length >= MAX) throw new Error('Your Wizard list is full. Remove one first.');
      if (state.items.some(v => v.url === url)) throw new Error('That Wizard is already in your list.');
      items.push({ id: 'remote-' + crypto.randomUUID(), name, url, kind: 'remote' });
    } else if (action === 'restore') {
      const back = restorable(params, items); if (!back) return { ok: true };
      items.push({ ...back, kind: 'remote' });
    } else {
      const i = items.findIndex(v => v.id === params.id);
      if (i < 0) throw new Error('Manage this entry on the computer that owns the list.');
      if (action === 'rename') { const name = text(params.name); if (!name) throw new Error('Give this Wizard a name.'); items[i].name = name; }
      if (action === 'address') items[i].url = moveTo(params);
      if (action === 'remove') items.splice(i, 1);
    }
    persist(items); merge(); publish(); return { ok: true };
  }
  function remove(id) {
    if (state.items.length <= 1) return Promise.reject(new Error('Keep at least one Wizard.'));
    if (!state.items.some(v => v.id === id)) return Promise.reject(new Error('Wizard not found.'));
    return mutate('remove', { id });
  }
  const el = (tag, cls, value) => { const n = document.createElement(tag); if (cls) n.className = cls; if (value) n.textContent = value; return n; };
  function layer(anchor, label, sheet = false) {
    close();
    const root = el('div', 'wz-workspaces-layer'), panel = el('section', 'wz-workspaces-panel' + (sheet ? ' is-sheet' : ''));
    panel.setAttribute('role', sheet ? 'dialog' : 'menu'); panel.setAttribute('aria-label', label);
    if (sheet) panel.setAttribute('aria-modal', 'true');
    const abort = new AbortController();
    root.append(panel); document.body.append(root);
    overlay = { root, panel, abort, anchor, release: api?.back.push(close) };
    anchor?.setAttribute('aria-expanded', 'true');
    let outside = false;
    root.addEventListener('pointerdown', e => { outside = e.target === root; }, { signal: abort.signal });
    root.addEventListener('click', e => { if (e.target === root && (outside || e.detail === 0)) { e.stopPropagation(); close(); } }, { signal: abort.signal });
    // Only the anchored menu goes stale on resize. The centred sheet stays: on a phone, focusing its
    // address field raises the keyboard, which resizes the WebView (wizard-ux#1640).
    if (!sheet) {
      window.addEventListener('resize', close, { signal: abort.signal });
      const r = anchor?.getBoundingClientRect();
      panel.style.top = Math.max(8, r ? r.bottom + 6 : 56) + 'px';
      panel.style.left = Math.max(8, Math.min(r?.left || 8, window.innerWidth - Math.min(340, window.innerWidth - 16) - 8)) + 'px';
    }
    panel.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        const controls = [...panel.querySelectorAll('button,input')].filter(n => !n.disabled && !n.closest('[hidden]'));
        const first = controls[0], last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || sheet) return;
      e.preventDefault(); const bs = [...panel.querySelectorAll('button')].filter(n => !n.closest('[hidden]')), at = bs.indexOf(document.activeElement);
      bs[e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : (at + (e.key === 'ArrowUp' ? -1 : 1) + bs.length) % bs.length]?.focus();
    }, { signal: abort.signal });
    return panel;
  }
  // Every open reads the Android app's Wizards again (wizard-ux issue 3043), so the one you came from is always there.
  function fresh() { if (native() || pending) return; settle(); merge(); for (const fn of subscribers) { try { fn(snapshot()); } catch (_) {} } }
  // Each row's small line (wizard-ux issue 3118): its address host, role, and whether it answers, so two Wizards with
  // the same name can be told apart.
  const rowLine = (v, unavailable) => [hostOf(v.url), subtitle(v), unavailable ? 'Not connected' : reach(v).text].filter(Boolean).join(' · ');
  // The Wizards that don't answer, folded under "Not reachable (N)" at the end of the list; one tap shows them.
  let foldOpen = false;
  function fold(panel, gone, row) {
    if (!gone.length) return;
    const t = el('button', 'wz-workspaces-add wz-workspaces-fold', `Not reachable (${gone.length})`); t.type = 'button';
    t.setAttribute('aria-expanded', String(foldOpen)); if (overlay?.menu) t.setAttribute('role', 'menuitem');
    const box = el('div', 'wz-workspaces-gone'); box.hidden = !foldOpen; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Not reachable');
    for (const v of gone) box.append(row(v));
    t.addEventListener('click', () => { foldOpen = !foldOpen; box.hidden = !foldOpen; t.setAttribute('aria-expanded', String(foldOpen)); });
    panel.append(t, box);
  }
  function openMenu(anchor, refresh = false) {
    if (!refresh && overlay?.anchor === anchor) { close(); return; }
    if (!refresh) fresh();
    if (!refresh) { foldOpen = false; check(); }
    const panel = layer(anchor, 'Wizards'); overlay.menu = true; overlay.signature = JSON.stringify(state);
    const rows = split(), row = v => {
      const b = el('button', 'wz-workspaces-item'); b.type = 'button'; b.dataset.workspaceId = v.id;
      b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(v.id === state.active));
      const unavailable = !native() && !v.url;
      if (unavailable) { b.classList.add('is-off'); b.setAttribute('aria-disabled', 'true'); }
      const dot = el('i', 'wz-workspaces-dot'); dot.dataset.status = v.status; dot.title = v.status;
      const words = el('span', 'wz-workspaces-words'); words.append(el('b', '', v.name), el('small', '', rowLine(v, unavailable)));
      b.append(dot, words, el('span', 'wz-workspaces-check', v.id === state.active ? '✓' : ''));
      b.addEventListener('click', () => {
        if (unavailable) {
          let why = panel.querySelector('.wz-workspaces-why'); if (!why) { why = el('p', 'wz-workspaces-why'); panel.append(why); }
          why.textContent = `${v.name} isn’t running Wizard yet, so there’s nothing to switch to. Once it is, switching swaps everything (apps, chats, agents) for that workspace’s own. The apps will switch in place; a browser opens its address.`;
        } else void switchTo(v.id).catch(() => {});
      }); return b;
    };
    for (const group of groups(rows.live)) {
      if (group.label) panel.append(el('h3', 'wz-workspaces-heading', group.label));
      for (const v of group.items) panel.append(row(v));
    }
    fold(panel, rows.gone, row);
    const add = el('button', 'wz-workspaces-add', '+ Add a Wizard'); add.type = 'button'; add.setAttribute('role', 'menuitem');
    add.addEventListener('click', () => { close(); void addWizard().catch(e => toast(e.message)); }); panel.append(add);
    const man = el('button', 'wz-workspaces-add wz-workspaces-manage', 'Manage Wizards'); man.type = 'button'; man.setAttribute('role', 'menuitem');
    man.addEventListener('click', manage); panel.append(man);
    // A menu opened from a button that carries more items (the desktop AI apps view's box name adds Settings, wizard-ux
    // issue 2359): { label, hint, count, run } each, after Manage Wizards.
    let more = []; try { more = typeof anchor?.wizMenuMore === 'function' ? anchor.wizMenuMore() || [] : []; } catch (_) {}
    for (const m of more) {
      if (!m || typeof m.run !== 'function') continue;
      const b = el('button', 'wz-workspaces-add wz-workspaces-more', String(m.label || '')); b.type = 'button'; b.setAttribute('role', 'menuitem');
      if (m.count) b.append(el('b', 'wz-workspaces-count', String(m.count).slice(0, 4)));
      if (m.hint) b.append(el('kbd', 'wz-workspaces-kbd', String(m.hint)));
      b.addEventListener('click', () => { close(); m.run(); }); panel.append(b);
    }
    panel.querySelector('button')?.focus({ preventScroll: true });
  }
  // The phone switcher sheet (wizard-ux#2690, on for everyone): rises from the bottom, every Wizard
  // with a check on the current one (a tap switches, as in the menu), then Add a Wizard: in the Android app it opens
  // the camera at once and a scanned Wizard opens straight away; elsewhere it is the usual Add a Wizard sheet.
  // Under its button (wizard-ux issue 3434, on for everyone): in the phone's AI Chats
  // header the same picker is a menu right below the button (.is-drop), in the Apps menu's panel (.ap-panel, its look and
  // its pointer from phoneBar.point). Home's button keeps the sheet.
  const DROP_ICONS = { add: ['M12 5v14M5 12h14'], scan: ['M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 12h8'],
    typed: ['M4 20l1-4L16 5l3 3L8 19l-4 1Z'], manage: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 5v4M9 15v4'] };
  const dropsFrom = anchor => !!anchor?.classList?.contains?.('in-chats');
  function dropIcon(kind) {
    const tile = el('i', 'wz-workspaces-avatar'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); tile.setAttribute('aria-hidden', 'true');
    for (const d of DROP_ICONS[kind]) { const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', d); svg.append(path); }
    tile.append(svg); return tile;
  }
  // Where the button is now; a turned phone moves it, and the menu follows.
  function dropPlace(panel, anchor) {
    const r = anchor.getBoundingClientRect(); if (!r.width) { close(); return false; }
    panel.style.setProperty('--drop-x', r.left + 'px'); panel.style.setProperty('--drop-y', r.bottom + 'px');
    window.WizCore?.phoneBar?.point?.(panel, anchor); return true;
  }
  const initial = name => (text(name).match(/[\p{L}\p{N}]/u)?.[0] || 'W').toUpperCase();
  function openPicker(anchor, refresh = false) {
    if (!refresh && overlay?.anchor === anchor) { close(); return; }
    if (!refresh) fresh();
    if (!refresh) { foldOpen = false; check(); }
    const drop = dropsFrom(anchor), scrolled = (refresh && overlay?.body?.scrollTop) || 0;
    const shown = layer(anchor, 'Wizards', true); overlay.picker = true; overlay.signature = JSON.stringify(state);
    overlay.root.classList.add('is-picker'); shown.classList.add('is-picker');
    shown.append(el('h2', 'wz-workspaces-title', 'Wizards'));
    const panel = drop ? overlay.body = el('div', 'ap-body') : shown; // the rows' box: under its button only they scroll
    if (drop) {
      overlay.root.classList.add('is-drop'); shown.className = 'wz-workspaces-panel is-picker is-drop ap-panel' + (refresh ? ' is-still' : '');
      shown.append(panel);
    }
    const error = el('p', 'wz-workspaces-error'); error.setAttribute('role', 'alert');
    const rows = split(), row = v => {
      const b = el('button', 'wz-workspaces-item'); b.type = 'button'; b.dataset.workspaceId = v.id;
      b.setAttribute('aria-checked', String(v.id === state.active)); b.setAttribute('role', 'radio');
      const unavailable = !native() && !v.url;
      if (unavailable) { b.classList.add('is-off'); b.setAttribute('aria-disabled', 'true'); }
      const words = el('span', 'wz-workspaces-words');
      words.append(el('b', '', v.name), el('small', '', v.id === state.active ? 'You’re on this Wizard' : rowLine(v, unavailable)));
      b.append(el('i', 'wz-workspaces-avatar', initial(v.name)), words, el('span', 'wz-workspaces-check', v.id === state.active ? '✓' : ''));
      b.addEventListener('click', () => {
        if (unavailable) error.textContent = `${v.name} isn’t running Wizard yet, so there’s nothing to switch to.`;
        else void switchTo(v.id).catch(() => {});
      }); return b;
    };
    for (const v of rows.live) panel.append(row(v));
    fold(panel, rows.gone, row);
    const cam = scanner(), add = el('button', 'wz-workspaces-scan wz-workspaces-pickadd'); add.type = 'button'; add.dataset.workspacesPickAdd = '';
    const words = el('span', 'wz-workspaces-words'); words.append(el('b', '', 'Add a Wizard'), el('small', '', cam ? 'Scan its QR code: on that computer, open Setup › Use Wizard on your phone' : 'Connect to a Wizard on another computer'));
    add.append(drop ? dropIcon(cam ? 'scan' : 'add') : el('i', 'wz-workspaces-scan-icon', cam ? '▦' : '+'), words); panel.append(add);
    add.addEventListener('click', () => {
      error.textContent = '';
      if (!cam) { close(); void addWizard().catch(e => toast(e.message)); return; }
      let started = 'refused'; try { started = droid().scanWizardQr(); } catch (_) {}
      if (started !== 'started') error.textContent = 'Couldn’t open the camera here. Use Enter an address instead.';
    });
    if (cam) {
      const typed = el('button', 'wz-workspaces-add wz-workspaces-typed', 'Enter an address instead'); typed.type = 'button';
      if (drop) typed.prepend(dropIcon('typed'));
      typed.addEventListener('click', () => { close(); typedSheet(); }); panel.append(typed);
      window.addEventListener('wos-wizard-scan', e => { void scanned(e.detail, error, true).catch(x => { error.textContent = x.message; }); }, { signal: overlay.abort.signal });
    }
    if (state.items.length >= 2) {
      const man = el('button', 'wz-workspaces-add wz-workspaces-manage', 'Manage Wizards'); man.type = 'button';
      if (drop) man.prepend(dropIcon('manage'));
      man.addEventListener('click', manage); panel.append(man);
    }
    shown.append(error);
    if (drop) {
      const { signal } = overlay.abort; if (!dropPlace(shown, anchor)) return; // (the button is gone: closed)
      panel.scrollTop = scrolled; window.addEventListener('resize', () => dropPlace(shown, anchor), { signal });
    }
    (panel.querySelector('[aria-checked="true"]') || add).focus?.({ preventScroll: true });
  }
  // One small form sheet for Add a Wizard, Rename and Change address: the same layer, fields, error line and footer.
  function formSheet({ title, intro, fields, button, run, focus = fields[0]?.name, cancel = null }) {
    const panel = layer(null, title, true), form = el('form'); form.noValidate = true;
    panel.append(el('h2', '', title), el('p', '', intro));
    const inputs = {};
    for (const f of fields) {
      const l = el('label', '', f.label), input = el('input'); input.name = f.name; input.type = f.type; input.required = true; input.maxLength = f.name === 'url' ? 2048 : 120;
      if (f.value) input.value = f.value;
      l.append(input); form.append(l); inputs[f.name] = input;
    }
    const error = el('p', 'wz-workspaces-error'); error.setAttribute('role', 'alert'); form.append(error);
    const footer = el('div', 'wz-workspaces-footer'), back = el('button', '', cancel?.label || 'Cancel'), save = el('button', '', button);
    const values = () => Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]));
    back.type = 'button'; save.type = 'submit'; footer.append(back, save); form.append(footer); panel.append(form);
    // The left button closes; a sheet may give it its own work first (Done in Wizard added saves a changed name).
    back.addEventListener('click', async () => {
      if (!cancel?.run) { close(); return; }
      error.textContent = '';
      try { await cancel.run(values()); close(); } catch (e) { error.textContent = e.message; }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault(); error.textContent = ''; save.disabled = true; save.setAttribute('aria-busy', 'true');
      try { await run(values()); close(); }
      catch (e) { error.textContent = e.message; save.disabled = false; save.removeAttribute('aria-busy'); }
    }); inputs[focus]?.focus();
    return panel;
  }
  function addSheet() {
    if (scanner()) { scanSheet(); return; }
    typedSheet();
  }
  function typedSheet() {
    formSheet({ title: 'Add a Wizard', intro: 'Connect to a Wizard on another computer. Use its address on your private network, including http:// or https://. Keep Tailscale connected if that computer uses it.',
      fields: [{ label: 'Wizard address', name: 'url', type: 'url' }, { label: 'Name', name: 'name', type: 'text' }], button: 'Add a Wizard', run: v => mutate('add', v) });
  }
  // Add a Wizard › Scan QR code (wizard-ux#2599): in the Android app, the sheet leads with the app's own camera
  // scanner (WizardOSNative.scanWizardQr, the one Connect uses); the typed address is the second way. The app hands
  // back only a checked Wizard address ({ok, origin}) or why not ({why}). A browser without that scanner (desktop,
  // an older app) keeps the typed sheet above.
  const scanner = () => !native() && typeof droid()?.scanWizardQr === 'function';
  const NOT_A_WIZARD = 'That QR isn’t a Wizard address. Scan the QR in Setup › Use Wizard on your phone.';
  // The Wizard's own name when this phone has been on it (it named itself to the app), else its host name.
  function scannedName(url) {
    try {
      const known = JSON.parse(droid()?.knownWizards?.() || '[]');
      const hit = (Array.isArray(known) ? known : []).find(k => origin(address(k?.url)) === origin(url));
      if (text(hit?.name, 60)) return text(hit.name, 60);
    } catch (_) {}
    return new URL(url).hostname.split('.')[0] || 'Wizard';
  }
  function scanSheet() {
    const panel = formSheet({ title: 'Add a Wizard', intro: 'Add another of your Wizards to this phone. The one you’re on stays connected.',
      fields: [{ label: 'Wizard address', name: 'url', type: 'url' }, { label: 'Name', name: 'name', type: 'text' }], button: 'Add a Wizard', run: v => mutate('add', v), focus: '' });
    const form = panel.querySelector('form'), error = panel.querySelector('.wz-workspaces-error'), signal = overlay.abort.signal;
    const scan = el('button', 'wz-workspaces-scan'); scan.type = 'button'; scan.dataset.workspacesScan = '';
    const words = el('span', 'wz-workspaces-words'); words.append(el('b', '', 'Scan QR code'), el('small', '', 'On your other computer, open Setup › Use Wizard on your phone'));
    scan.append(el('i', 'wz-workspaces-scan-icon', '▦'), words);
    form.prepend(scan, el('h3', 'wz-workspaces-heading wz-workspaces-or', 'Or enter its address'));
    scan.addEventListener('click', () => {
      error.textContent = '';
      let started = 'refused'; try { started = droid().scanWizardQr(); } catch (_) {}
      if (started !== 'started') error.textContent = 'Couldn’t open the camera here. Enter its address below.';
    }, { signal });
    window.addEventListener('wos-wizard-scan', e => { void scanned(e.detail, error).catch(x => { error.textContent = x.message; }); }, { signal });
    scan.focus({ preventScroll: true });
  }
  // go: the scan came from the switcher sheet (wizard-ux#2690), so the Wizard opens at once, no Wizard added step.
  async function scanned(r, error, go = false) {
    if (!r || r.ok !== true) { if (r?.why !== 'cancelled') error.textContent = NOT_A_WIZARD; return; }
    const url = address(r.origin);
    if (!url) { error.textContent = NOT_A_WIZARD; return; }
    if (origin(url) === location.origin) { error.textContent = 'That’s the Wizard you’re on now.'; return; }
    const had = state.items.find(v => v.url && origin(v.url) === origin(url));
    if (!had) await mutate('add', { url, name: scannedName(url) });
    const v = had || state.items.find(x => x.url && origin(x.url) === origin(url));
    if (!v) throw new Error('Couldn’t add that Wizard. Please try again.');
    if (go) { await switchTo(v.id); return; }
    addedSheet(v, !!had);
  }
  // Added (or already there): the name stays editable, and one tap switches to it.
  function addedSheet(v, already) {
    const here = state.items.find(x => x.id === state.active)?.name || 'This Wizard', named = editable(v);
    const keep = async x => { const name = text(x.name); if (named && name && name !== v.name) await mutate('rename', { id: v.id, name }); };
    formSheet({ title: already ? 'Already in your Wizards' : 'Wizard added',
      intro: already ? `${v.name} is already in your switcher.` : `${v.name} is in your switcher now. ${here} stays connected.`,
      fields: named ? [{ label: 'Name', name: 'name', type: 'text', value: v.name }] : [], focus: '',
      button: 'Switch to it', cancel: { label: 'Done', run: keep },
      run: async x => { await keep(x); await switchTo(v.id); } });
    overlay?.panel.querySelector('button[type="submit"]')?.focus({ preventScroll: true });
  }
  // Settings › Connections › Wizards (wizard-ux#1670): every saved Wizard, with Rename, Change address and Remove.
  const find = id => state.items.find(v => v.id === id);
  function renameWizard(id) {
    const v = find(id); if (!v) return;
    formSheet({ title: 'Rename', intro: 'The name this Wizard shows in your switcher and here.', fields: [{ label: 'Name', name: 'name', type: 'text', value: v.name }], button: 'Save', run: x => mutate('rename', { id, name: x.name }) });
  }
  function moveWizard(id) {
    const v = find(id); if (!v) return;
    formSheet({ title: `Change address of ${v.name}`, intro: 'Its new address on your private network, including http:// or https://. Use this when that Wizard was reinstalled or moved and now answers somewhere else.',
      fields: [{ label: 'Wizard address', name: 'url', type: 'url', value: v.url }], button: 'Save', run: x => mutate('address', { id, url: x.url }) });
  }
  // One tap removes; Undo (about six seconds) puts the same entry back.
  let undoEl = null;
  function dropUndo() { undoEl?.remove(); undoEl = null; }
  async function removeWizard(id) {
    const v = find(id); if (!v) return;
    const back = { id: v.id, name: v.name, url: v.url };
    await remove(id);
    dropUndo(); if (native()) { toast(`Removed ${v.name}`); return; }
    const bar = undoEl = el('div', 'wz-workspaces-undo'); bar.setAttribute('role', 'status');
    const undo = el('button', '', 'Undo'); undo.type = 'button';
    bar.append(el('span', '', `Removed ${v.name}`), undo); document.body.append(bar);
    undo.addEventListener('click', () => { dropUndo(); void mutate('restore', back).catch(e => toast(e.message)); });
    setTimeout(() => { if (undoEl === bar) dropUndo(); }, 6000);
    undo.focus?.({ preventScroll: true });
  }
  const editable = v => v.id !== 'this' && v.id !== state.active && (native() ? v.kind !== 'managed' : ['box', 'local', 'app'].includes(v.source));
  function when(t) {
    const days = Math.floor((Date.now() - t) / DAY);
    return days < 1 ? 'today' : days < 2 ? 'yesterday' : days < 30 ? `${days} days ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  // What this device knows about reaching it (wizard-ux issue 3118): Online, Offline since …, or Not reachable (gone:
  // no answer for GONE, or it failed and never answered here), which folds it under "Not reachable (N)".
  // stale = it failed last, or was last reached over 30 days ago.
  function reach(v) {
    if (v.id === 'this') return { text: 'You’re on this Wizard', stale: false };
    if (!native() && !v.url) return { text: 'Not connected', stale: true };
    if (v.source === 'registry' || native()) return { text: v.status === 'unknown' ? '' : v.status === 'ready' ? 'Online' : v.status === 'offline' ? 'Offline' : 'Starting', stale: v.status === 'offline' };
    const r = reachOf(origin(v.url)), ok = r.ok, fail = r.fail, now = Date.now();
    if (fail > ok && (!ok || now - ok >= GONE)) return { text: `Not reachable${ok ? ` · last reached ${when(ok)}` : ''}`, stale: true, gone: true };
    if (fail > ok) return { text: `Offline since ${when(Number(r.down) || fail)}`, stale: true };
    if (ok && now - ok > STALE) return { text: `Unreachable for a long time · last reached ${when(ok)}`, stale: true, gone: true };
    if (ok) return { text: now - ok < DAY ? 'Online' : `Last reached ${when(ok)}`, stale: false };
    return { text: 'Not reached from this device yet', stale: false };
  }
  // The switcher's rows: the ones that answer (or haven't been checked), then the folded Not reachable ones. The Wizard
  // you're on is never folded.
  function split(items = state.items) {
    const gone = v => v.id !== state.active && v.id !== 'this' && !!reach(v).gone;
    return { live: items.filter(v => !gone(v)), gone: items.filter(gone) };
  }
  // The Android app checks the listed Wizards in the background (WizardOSNative.checkWizards, wizard-ux issue 3118): this
  // page can't reach another Wizard itself (its CSP). Each one at most once a minute, when the switcher or the list opens.
  const checkedAt = new Map();
  function check() {
    const app = droid(), now = Date.now();
    if (native() || typeof app?.checkWizards !== 'function') return;
    const list = state.items.filter(v => v.id !== 'this' && v.source !== 'registry' && v.url).map(v => origin(v.url)).filter(at => !(now - (checkedAt.get(at) || 0) < 60e3));
    if (!list.length) return;
    for (const at of list) checkedAt.set(at, now);
    try { app.checkWizards(JSON.stringify(list)); } catch (_) {}
  }
  window.addEventListener('wos-wizard-reach', e => {
    const results = e?.detail?.results; if (!results || typeof results !== 'object') return;
    const now = Date.now();
    for (const [at, ok] of Object.entries(results)) if (typeof ok === 'boolean' && state.items.some(v => v.url && origin(v.url) === at)) { stamp(at, ok); share(at, ok, now); }
    // A Wizard the app knows goes into the saved list only once it answered (fromApp).
    if (!pending) { settle(); merge(); }
    reachChanged();
  });
  function reachChanged() {
    for (const fn of subscribers) { try { fn(snapshot()); } catch (_) {} }
    if (overlay?.menu) openMenu(overlay.anchor, true); else if (overlay?.picker) openPicker(overlay.anchor, true);
  }
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const hostOf = url => { try { return new URL(url).host; } catch (_) { return ''; } };
  function settingsHtml() {
    check();
    const rows = state.items.map(v => {
      const r = reach(v), small = [hostOf(v.url), subtitle(v), r.text].filter(Boolean).join(' · '), id = esc(v.id);
      const acts = editable(v) ? `<div class="ub-a wz-saved-acts"><button type="button" data-wizard-rename="${id}">Rename</button>${native() ? '' : `<button type="button" data-wizard-address="${id}">Change address</button>`}<button type="button" class="ghost" data-wizard-remove="${id}">Remove</button></div>` : '';
      return `<div class="st-row static wz-saved${r.stale ? ' is-stale' : ''}" data-saved-wizard="${id}"><span class="st-tx"><b>${esc(v.name)}</b><small>${esc(small)}</small>${acts}</span></div>`;
    }).join('');
    return `<div class="st-group"><h4>Wizards</h4>${state.items.length > 1 ? rows : ''}<button class="st-row" type="button" data-workspaces-add><span class="st-tx"><b>Add a Wizard</b><small>Connect to a Wizard on another computer.</small></span></button></div>`;
  }
  function settingsAct(el) {
    const add = el.closest('[data-workspaces-add]'), ren = el.closest('[data-wizard-rename]'), mv = el.closest('[data-wizard-address]'), rm = el.closest('[data-wizard-remove]');
    if (add) void addWizard().catch(e => toast(e.message));
    else if (ren) renameWizard(ren.dataset.wizardRename);
    else if (mv) moveWizard(mv.dataset.wizardAddress);
    else if (rm) void removeWizard(rm.dataset.wizardRemove).catch(e => toast(e.message));
    else return false;
    return true;
  }
  // The switcher's Manage Wizards: the Settings section above, through the shell's own deep link (both shells).
  function manage() {
    close();
    const href = location.origin + location.pathname + '?view=saved-wizards';
    if (!window.WizCore?.deeplink?.route?.(href)) toast('Open Settings › Connections to manage your Wizards.');
  }
  function addWizard(params) {
    if (params) return mutate('add', params);
    close(); if (native()) return mutate('add', {});
    addSheet(); return Promise.resolve({ ok: true });
  }
  const W = window.WizWorkspaces = { list, snapshot, subscribe, switch: switchTo, add: addWizard,
    rename: (id, name) => mutate('rename', { id, name }), move: (id, url) => mutate('address', { id, url }), restore: item => mutate('restore', item), remove, switchFailed, manage, groups, subtitle, address, destination, openMenu, close, ingest,
    get visible() { return state.items.length >= 2; } };
  settle(); merge();
  // live.js announces every change to the cached box preferences (a pull from the box, or an edit on this device).
  window.addEventListener('wos:prefs', () => { if (!native() && !pending) { settle(); merge(); publish(); } });
  window.addEventListener('wizard:workspaces', e => { if (native()) { try { accept(e.detail); notify(); } catch (_) {} } });
  // Another tab of this Wizard changed the device list or the cached box list.
  window.addEventListener('storage', e => { if (!native() && [KEY, BOX, BOXGONE, BOXREACH].includes(e.key) && !pending) { settle(); merge(); publish(); } });
  window.addEventListener('wos:resources', () => ingest(window.WosResources?.state?.devices));
  window.WosSkinHost?.builtin('workspaces', host => {
    api = host;
    const button = el('button', 'wz-workspaces-control'); button.type = 'button'; button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');
    // Stacked layers; one compact icon, never a name label.
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    for (const d of ['M12 3 3 7.5l9 4.5 9-4.5L12 3Z', 'm3 12 9 4.5 9-4.5', 'm3 16.5 9 4.5 9-4.5']) { const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', d); svg.append(p); } button.append(svg);
    const desktop = host.env.shell === 'desktop';
    if (desktop) document.querySelector('[data-slot="bar-start"]')?.append(button); else host.mount(button);
    // On the phone shell, the button is the current Wizard's initial and name, shown with one too
    // (wizard-ux#2690, on for everyone). Desktop keeps the stacked-layers icon and the anchored menu.
    const always = () => !desktop;
    let face = null;
    const paintFace = (on, name) => {
      if (!on) { if (face) { face.avatar.remove(); face.name.remove(); face = null; svg.removeAttribute('hidden'); button.classList.toggle('has-face', false); } return; }
      if (!face) { face = { avatar: el('i', 'wz-workspaces-avatar'), name: el('span', 'wz-workspaces-name') }; button.append(face.avatar, face.name); svg.setAttribute('hidden', ''); button.classList.toggle('has-face', true); }
      if (face.name.textContent !== name) { face.name.textContent = name; face.avatar.textContent = initial(name); }
    };
    const paint = () => {
      const route = host.route(), current = state.items.find(v => v.id === state.active), on = always();
      // Each value only when it changes: this runs on every shell repaint (wizard-ux issue 2331).
      const hide = !(W.visible || on) || (!desktop && !(route.view === 'list' || (route.view === 'desk' && route.desk === 0)));
      if (button.hidden !== hide) button.hidden = hide;
      if (!desktop) {
        const head = route.view === 'list' ? [...document.querySelectorAll('[data-part="list"] .ch-top')].find(n => n.getClientRects().length) : null;
        button.classList.toggle('in-chats', !!head);
        if (head && button.parentNode !== head) head.prepend(button);
        else if (!head && button.parentNode !== document.getElementById('device')) host.mount(button);
      }
      document.documentElement.toggleAttribute('data-workspace-control', !button.hidden && !desktop);
      const attr = (k, v) => { if (button.getAttribute?.(k) !== v) button.setAttribute(k, v); };
      attr('title', `Wizard: ${current?.name || 'This Wizard'}`);
      attr('aria-label', `Wizard: ${current?.name || 'This Wizard'}. Switch Wizard`);
      attr('aria-busy', String(!!pending));
      attr('aria-haspopup', on ? 'dialog' : 'menu');
      paintFace(on, current?.name || 'This Wizard');
      // One Wizard hides the switcher, so its menu goes; the Add a Wizard sheet stays (that is how a second one is added).
      if (!W.visible && overlay?.menu) close();
    };
    // It measures which list is in front, and a start repaints several times before its first frame: once, right before
    // that frame is drawn (wizard-ux issue 3459).
    let soon = 0, gone = false; const paintSoon = () => { if (desktop || typeof requestAnimationFrame !== 'function') return paint(); if (!soon) soon = requestAnimationFrame(() => { soon = 0; if (!gone) paint(); }); };
    const off = subscribe(paintSoon); host.listen(button, 'click', () => always() ? openPicker(button) : openMenu(button));
    host.on('route', paintSoon); host.on('home', paintSoon); host.on('render', paintSoon);
    void list().catch(e => toast(e.message));
    return () => { gone = true; off(); close(); button.remove(); api = null; document.documentElement.removeAttribute('data-workspace-control'); };
  }, { when: 'always', label: 'Wizard switcher', capabilities: ['layout'] });
  window.WosSettings?.register({ id: 'saved-wizards', page: 'connections', order: 90, aliases: ['saved-wizards', 'wizards'],
    html: settingsHtml, act: (_ctx, el) => settingsAct(el) });
  // The list changed (an edit here, another device, the box): repaint this section in place. Settings › Connections
  // holds back whole-page repaints while its embedded Connections frame is open, so a refresh alone would not show it.
  const painted = new WeakMap();
  subscribe(() => {
    const html = settingsHtml();
    for (const n of globalThis.document?.querySelectorAll?.('[data-settings-feature="saved-wizards"]') || []) if (painted.get(n) !== html) { n.innerHTML = html; painted.set(n, html); }
  });
})();
