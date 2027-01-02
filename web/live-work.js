/* Wizard UX live data › agents' own thread lists, the Work sections (port of
 * wizard-mobile workSections.ts), shared-list operations (Spaces, subject order), dispositions and the read-state
 * fetch/put. Moved verbatim out of live.js (wizard-ux issue 1665: split the giant front-end
 * files, no behaviour change). live.js calls this once, where the code used to be, with the closure names it reads,
 * and keeps the names it returns under their old names. Loaded just before live.js everywhere that loads it. The
 * body below keeps live.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.liveParts = window.WizCore.liveParts || {};
window.WizCore.liveParts.work = function ({ J, req }) {
  let L; // late-bound: live.js declares these after the call, see bindLate
  const AGENT_WAIT = 1200; // ms a snapshot reload waits for other agents' threads before its one repaint
  const STALE_AFTER = 60 * 1000; // the list polls every 15 s, so a minute without a fresh read is worth saying
  /* ---- agents (Agents MVP): each non-default agent's threads are read from its own list (agent=<id>), always
   * through the owner's own Agent Service. Every thread/run call for such a thread names its agent, so a private
   * agent's #59 seal still refuses id-only reads from anything else.
   * Unified Chats (wizard-os spec/AGENTS.md, 18 Oct 2026): the owner's main Chats list (and its Ready/unread counts)
   * merges every agent's threads by recency; `L.sessions` stays the main agent's own list (search, status, links). ---- */
  const AG = () => window.WosAgents || null;
  const otherAgent = id => { const a = AG(); return !!id && (a ? a.isOther(id) : id !== 'hermes'); };
  const AGENT_OF = new Map(); // sessionId -> agent id, for threads of non-default agents (incl. not yet listed)
  const AGENT_SEEN_KEY = 'wos.agentSeen.v1';
  const AGENT_SEEN = (() => { try { const v = JSON.parse(localStorage.getItem(AGENT_SEEN_KEY) || 'null'); if (v && v.threads) return v; } catch (e) {} return { initializedAt: Date.now(), threads: {} }; })();
  const aq = (sid, sep = '?') => { const a = L.agentOf(sid); return a ? `${sep}agent=${encodeURIComponent(a)}` : ''; };
  const runAgent = runId => { for (const list of [L.sessions, ...Object.values(L.agentSessions)]) { const s = list.find(x => x.runId === runId); if (s) return L.agentOf(s.id); } return ''; };
  const rq = (runId, sep = '?') => { const a = runAgent(runId); return a ? `${sep}agent=${encodeURIComponent(a)}` : ''; };

  /* ---- Work sections: exact port of wizard-mobile src/workSections.ts ---- */
  const DAY = 864e5;
  // The owner's day: their time zone and day_starts_at from WizardOS settings (WizConfig).
  const workDayStart = (now = Date.now()) => window.WizConfig.dayStart(now);
  const WORKING_SECTION = new Set(['submitting', 'queued', 'running', 'waiting_for_approval', 'stopping']);
  // A failure the owner dismissed on this device is no error any more (issue 1488; the Agent Service drops it too).
  const isErr = s => (s.status === 'failed' || s.status === 'interrupted' || (s.status === 'queued' && s.queueReason === 'provider_access')) && !globalThis.WosErrors?.dismissed?.(s);
  const needsApproval = s => ['waiting_for_approval', 'unknown'].includes(s.status);
  const inWorking = s => window.WizChatsListModel.isListWorking(s);
  const firstValid = (...v) => v.find(x => isFinite(Date.parse(x ?? ''))) ?? '';
  // A working or failed row is timed by its request; one with no request clock (a helper follow-through ran on machine
  // turns, no owner message: wizard-ux#1994) falls back to its latest activity, so every row with activity has a time.
  const activityAt = s => firstValid(s.previewAt, s.activityAt, s.lastUserAt, s.updatedAt);
  const cardAt = s => (WORKING_SECTION.has(s.status) && !needsApproval(s) && !isErr(s)) || isErr(s)
    ? firstValid(s.assignedAt, s.requestAt, s.lastUserAt, s.previewRole === 'user' ? s.previewAt : undefined) || activityAt(s)
    : activityAt(s);
  const newestFirst = (l, r) => {
    const a = Date.parse(cardAt(l)), b = Date.parse(cardAt(r));
    if (isFinite(a) !== isFinite(b)) return isFinite(a) ? -1 : 1;
    return (isFinite(a) ? b - a : 0) || l.title.localeCompare(r.title);
  };
  // Opinionated: auto-archive age is the owner's choice (Archive header selector); 0 = never. Default one week.
  const ARCH_KEY = 'wos.chats.archiveAfter.v1';
  // Chat-list layout: 'day' (Ready = today, then Yesterday, Past week; the default) or 'status' (Working / Ready / Archive).
  const LAYOUT_KEY = 'wos.chats.layout.v1';
  // A tweak asked the skin host for Snooze = lowest priority, bottom of Ready (api.nav.snoozeOrder('last'); docs/snooze-last.md).
  const snoozeLast = () => { try { return window.WosSkinHost?.snoozeOrder === 'last'; } catch (e) { return false; } };
  // A tweak can ask for one Group by day switch instead of the Layout picker: `html { --wos-chats-group-switch: on; }`.
  // It then works identically on every skin and keeps the stored By day/By status choice.
  const groupSwitch = () => { try { return getComputedStyle(document.documentElement).getPropertyValue('--wos-chats-group-switch').trim() === 'on'; } catch (e) { return false; } };
  const chatLayout = () => { try { return localStorage.getItem(LAYOUT_KEY) === 'status' ? 'status' : 'day'; } catch (e) { return 'day'; } };
  const archiveAfterDays = () => { try { const v = localStorage.getItem(ARCH_KEY); if (v != null && isFinite(+v)) return +v; } catch (e) {} return 7; };
  // Agent Service owns box-wide preferences. localStorage is only an offline cache.
  const PREFS_URL = '/wizard/v1/ui-preferences';
  let prefsWrites = Promise.resolve(), prefsPending = 0, prefsRevision = 0;
  const prefsFields = {
    archiveAfterDays: ['wos.chats.archiveAfter.v1', v => Number.isInteger(v) && [0, 1, 3, 7, 14, 30].includes(v), String],
    compact: ['wos.chats.compact.v1', v => typeof v === 'boolean', v => v ? '1' : '0'],
    chatLayout: ['wos.chats.layout.v1', v => v === 'day' || v === 'status', String],
    chatAfterAction: ['wos.chats.afterAction.v1', v => v === 'stay' || v === 'list', String],
    workingOrder: ['wos.chats.workingOrder.v1', v => ['alphabetical', 'newest', 'oldest'].includes(v), String],
    readyOrder: ['wos.chats.readyOrder.v1', v => ['newest', 'oldest', 'priority', 'subject'].includes(v), String],
    subjectOrder: ['wos.chats.subjectOrder.v1', v => Array.isArray(v) && v.every(x => typeof x === 'string'), JSON.stringify],
    // Pinned chats (core/chat-pins.js): the same pins on every device.
    pinnedChats: ['wos.chats.pinned.v2', v => Array.isArray(v) && v.every(x => typeof x === 'string'), JSON.stringify],
    // The owner's Unpin of a chat the Inbox pins by itself (core/chat-pins.js, wizard-ux issue 2326).
    unpinnedChats: ['wos.chats.unpinned.v1', v => Array.isArray(v) && v.every(x => typeof x === 'string'), JSON.stringify],
    spaces: ['wos.chats.spaces.v1', v => Array.isArray(v), JSON.stringify],
    // Short answer first (skin-host replySummary): on, how long replies start, and the short answer's length.
    replySummary: ['wos.chats.replySummary.v1', v => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.on === 'boolean', JSON.stringify],
    // The owner's other Wizards for the switcher (core/workspaces.js): the same list on every device of this box.
    savedWizards: ['wos.workspaces.box.v1', v => Array.isArray(v), JSON.stringify],
    // The Wizards the owner removed (wizard-ux issue 3118), by origin: left out of every device's switcher.
    forgottenWizards: ['wos.workspaces.boxforgot.v1', v => Array.isArray(v) && v.every(x => typeof x === 'string'), JSON.stringify],
    // Whether each of those Wizards answered when a device (the Android app) last checked it (wizard-ux issue 3118).
    wizardReach: ['wos.workspaces.boxreach.v1', v => !!v && typeof v === 'object' && !Array.isArray(v), JSON.stringify],
    // The phone bar's pinned slot (app-sections.js, wizard-ux#1929): an app id, '' = Messenger.
    phoneSlot: ['wos.phone.slot.v1', v => typeof v === 'string' && /^[A-Za-z0-9._-]{0,80}$/.test(v), String],
    // The phone Apps panel (app-appspanel.js, wizard-ux#1955): Favorites in order, and the apps taken off Recent.
    appFavorites: ['wos.apps.favorites.v1', v => Array.isArray(v) && v.every(x => typeof x === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x)), JSON.stringify],
    appRecentHidden: ['wos.apps.recentHidden.v1', v => Array.isArray(v) && v.every(x => typeof x === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x)), JSON.stringify],
    // Reply shortcuts under the text selection menu (core/sel-menu.js, wizard-ux#2186) and the app its Save goes to.
    replyShortcuts: ['wos.selmenu.chips.v1', v => Array.isArray(v) && v.length <= 30 && v.every(c => c && typeof c.id === 'string' && typeof c.label === 'string' && typeof c.text === 'string'), JSON.stringify],
    saveTo: ['wos.selmenu.saveTo.v1', v => typeof v === 'string' && /^(?:[a-z0-9][a-z0-9._-]{0,63})?$/.test(v), String],
  };
  let prefsOff = false;
  const putPrefs = (patch, { requireShared = false } = {}) => {
    if (prefsOff) return Promise.resolve(!requireShared);
    prefsPending++; prefsRevision++;
    prefsWrites = prefsWrites.then(async () => {
      try {
        const r = await req(PREFS_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
        if (r.status === 404) { prefsOff = true; return !requireShared; } // this Agent Service has no shared preferences yet: keep the choice on this device, quietly
        if (!r.ok) throw new Error('Preferences unavailable');
        return true;
      } catch (e) { window.dispatchEvent(new Event('wos:prefs-error')); return false; }
      finally { prefsPending--; }
    });
    return prefsWrites;
  };
  // The shared preferences as this device shows them: the service's values plus this device's queued list edits.
  const acceptPrefs = (j, only = null) => {
    if (!only) window.WizLauncher?.accept(j);
    const v = applyPrefOps(j, queuedOps());
    let changed = false;
    for (const [name, [key, valid, encode]] of Object.entries(prefsFields)) if ((!only || only.has(name)) && ['savedWizards', 'forgottenWizards', 'wizardReach'].includes(name) && !(name === 'wizardReach' ? !!j?.wizardReach && typeof j.wizardReach === 'object' && !Array.isArray(j.wizardReach) : Array.isArray(j?.[name]))) {
      // A box without saved Wizards (an older or rolled-back Agent Service): drop the cache, so the switcher keeps
      // this device's own list instead of showing edits the box never stored.
      if (localStorage.getItem(key) != null) { localStorage.removeItem(key); changed = true; }
    } else if ((!only || only.has(name)) && valid(v[name])) {
      const value = encode(v[name]);
      if (localStorage.getItem(key) !== value) { localStorage.setItem(key, value); changed = true; }
    }
    if (changed) window.dispatchEvent(new Event('wos:prefs'));
  };
  const pullPrefs = async () => {
    if (prefsPending || prefsOff) return;
    const rev = prefsRevision;
    try {
      const r = await req(PREFS_URL, { cache: 'no-store' });
      if (r.status === 404) { prefsOff = true; return; }
      if (!r.ok) return;
      const j = await r.json();
      if (!j || prefsPending || rev !== prefsRevision) return;
      acceptPrefs(j);
      // Reply shortcuts' retired defaults (wizard-ux issues 2327 and 2545): the box's list still an untouched old default list
      // becomes the new defaults by item operations on the box's own list, so an edit made on another device is kept.
      if (!queuedOps().some(o => opField(o) === 'replyShortcuts')) { const ops = window.WosSelMenu?.retiredChipOps?.(j.replyShortcuts) || []; if (ops.length) prefOps(ops); }
    } catch (e) { /* Older/offline service: retain this device's cached choice, never reset it. */ }
  };
  /* Shared lists (Spaces and their members, subject order) change by item operation, never by saving this device's
   * whole cached list: a device that hadn't pulled yet used to erase another device's or an agent's edit (same bug
   * as pins, wizard-ux #670). Each edit is queued here (kept across reloads and offline spells), shown at once, and
   * sent as Agent Service PATCH operations, applied atomically to the stored lists. An older service (405) gets the
   * same operations replayed onto a fresh read, written and read back (as does one whose PATCH predates the Apps panel's
   * lists, 400). Pins keep their own queue (core/chat-pins.js). */
  const OPS_KEY = 'wos.prefs.ops.v1', SPACE_OP = /^spaces\/([a-z0-9-]{1,48})\/(threads|name)$/, WIZARD_OP = /^savedWizards\/([A-Za-z0-9._:-]{1,120})\/name$/, CHIP_OP = /^replyShortcuts\/([a-z0-9][a-z0-9-]{0,39})$/;
  const opField = o => SPACE_OP.test(o.key) ? 'spaces' : WIZARD_OP.test(o.key) ? 'savedWizards' : CHIP_OP.test(o.key) ? 'replyShortcuts' : o.key;
  const originOf = u => { try { return new URL(u).origin; } catch (e) { return ''; } };
  // The lists a batch changes: forgetting a Wizard also drops its saved entry (wizard-ux issue 3118).
  const fieldsOf = ops => { const f = new Set(ops.map(opField)); if (f.has('forgottenWizards')) f.add('savedWizards'); return f; };
  // The same operations as Agent Service applies (server/ui-preferences.mjs applyUiPreferenceOps); each is idempotent.
  function applyPrefOps(prefs, ops) {
    const next = { ...prefs };
    for (const { op, key, item, items, after } of ops) {
      const sub = SPACE_OP.exec(key), list = Array.isArray(next[opField({ key })]) ? next[opField({ key })] : [];
      const wiz = WIZARD_OP.exec(key), chip = CHIP_OP.exec(key);
      // Reply shortcuts (wizard-ux#2186): seed fills only an absent list; reset replaces it on purpose; a chip another
      // device removed is a no-op to rename or move.
      if (key === 'replyShortcuts' || chip) { next.replyShortcuts = chipOp(next.replyShortcuts, { op, key, item, items, after }, chip); continue; }
      // Saved Wizards: adding is a no-op for an id or address already saved; renaming a forgotten one is a no-op.
      if (key === 'savedWizards') next.savedWizards = op === 'add' ? (list.some(w => w.id === item.id || (!!originOf(w.url) && originOf(w.url) === originOf(item.url))) ? list : list.concat(item)) : list.filter(w => w.id !== item);
      else if (wiz) next.savedWizards = list.map(w => w.id === wiz[1] ? { ...w, name: item } : w);
      // Forgetting a Wizard (wizard-ux issue 3118) also drops its saved entry; the oldest goes at 200.
      else if (key === 'forgottenWizards') {
        next.forgottenWizards = op === 'add' ? list.filter(x => x !== item).concat(item).slice(-200) : list.filter(x => x !== item);
        if (op === 'add' && Array.isArray(next.savedWizards)) next.savedWizards = next.savedWizards.filter(w => originOf(w.url) !== item);
      }
      // One check's result (wizard-ux issue 3118), merged in any order as the Agent Service does (mergeReach).
      else if (key === 'wizardReach') {
        const all = next.wizardReach && typeof next.wizardReach === 'object' && !Array.isArray(next.wizardReach) ? { ...next.wizardReach } : {}, cur = all[item.origin] || {}, e = { ...cur };
        if (item.ok) e.ok = Math.max(cur.ok || 0, item.at); else e.fail = Math.max(cur.fail || 0, item.at);
        const after = [cur.down, item.ok ? 0 : item.at, e.fail].filter(t => t > (e.ok || 0));
        if (after.length) e.down = Math.min(...after); else delete e.down;
        all[item.origin] = e;
        // At most 200, the oldest checks go, as the Agent Service keeps them.
        next.wizardReach = Object.fromEntries(Object.entries(all).sort((x, y) => Math.max(y[1].ok || 0, y[1].fail || 0) - Math.max(x[1].ok || 0, x[1].fail || 0)).slice(0, 200));
      }
      // The phone Apps panel's lists (wizard-ux#2047): add / remove one app id. Favorites also move one: it goes before the
      // first of `items` (the apps that followed it on that device) still listed, else right after the first of `after`
      // (those before it, nearest first), else last. Moving an app another device removed is a no-op.
      else if (key === 'appFavorites' || key === 'appRecentHidden') next[key] = op === 'move' ? (list.includes(item) ? appMove(list, item, items, after) : list)
        : op === 'add' ? (list.includes(item) ? list : list.length < 100 ? list.concat(item) : key === 'appRecentHidden' ? list.slice(1).concat(item) : list) : list.filter(x => x !== item);
      else if (key === 'pinnedChats' || key === 'unpinnedChats' || key === 'subjectOrder') next[key] = op === 'front' ? [...new Set(items)].concat(list.filter(x => !items.includes(x))).slice(0, 60)
        : op === 'add' ? (list.includes(item) ? list : list.concat(item)) : list.filter(x => x !== item);
      else if (key === 'spaces') next.spaces = op === 'add' ? (list.some(s => s.id === item.id) ? list : list.map(s => (s.agent || 'hermes') === (item.agent || 'hermes') && s.threads.some(t => item.threads.includes(t)) ? { ...s, threads: s.threads.filter(t => !item.threads.includes(t)) } : s).concat(item)) : list.filter(s => s.id !== item);
      // One Space per chat (James, 29 Oct 2026), as the Agent Service applies it: adding moves the chat out of that
      // agent's other Spaces in the same edit.
      else if (sub) { const to = list.find(s => s.id === sub[1]), mine = s => (s.agent || 'hermes') === (to?.agent || 'hermes');
        next.spaces = list.map(s => s.id !== sub[1] ? (to && sub[2] === 'threads' && op === 'add' && mine(s) && s.threads.includes(item) ? { ...s, threads: s.threads.filter(t => t !== item) } : s)
          : sub[2] === 'name' ? { ...s, name: item }
          : { ...s, threads: op === 'add' ? (s.threads.includes(item) ? s.threads : s.threads.concat(item)) : s.threads.filter(t => t !== item) }); }
    }
    return next;
  }
  function chipOp(cur, { op, item, items, after }, chip) {
    const list = Array.isArray(cur) ? cur : [];
    if (chip) return op === 'set' ? list.map(c => c.id === chip[1] ? { id: c.id, label: item.label, text: item.text } : c) : list;
    if (op === 'seed') return Array.isArray(cur) ? cur : items.map(c => ({ id: c.id, label: c.label, text: c.text }));
    if (op === 'reset') return items.map(c => ({ id: c.id, label: c.label, text: c.text }));
    if (op === 'add') return list.some(c => c.id === item.id) || list.length >= 30 ? list : list.concat({ id: item.id, label: item.label, text: item.text });
    if (op === 'remove') return list.filter(c => c.id !== item);
    if (op === 'move') { const ids = list.map(c => c.id); if (!ids.includes(item)) return list; const order = appMove(ids, item, items, after); return order.map(id => list.find(c => c.id === id)); }
    return list;
  }
  function appMove(list, item, items, after) {
    const rest = list.filter(x => x !== item), f = (items || []).find(x => rest.includes(x)), p = (after || []).find(x => rest.includes(x));
    const at = f ? rest.indexOf(f) : p ? rest.indexOf(p) + 1 : rest.length;
    return [...rest.slice(0, at), item, ...rest.slice(at)];
  }
  // An Agent Service from before these lists had item operations answers their PATCH with 400: replay them instead.
  const APP_LISTS = new Set(['appFavorites', 'appRecentHidden']);
  const queuedOps = () => { try { const v = JSON.parse(localStorage.getItem(OPS_KEY) || '[]'); return Array.isArray(v) ? v.filter(o => o && typeof o.op === 'string' && typeof o.key === 'string') : []; } catch (e) { return []; } };
  const setQueue = ops => { try { localStorage.setItem(OPS_KEY, JSON.stringify(ops.slice(-200))); } catch (e) {} };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let patchOff = false, opsRetry = 0, opsTimer = 0;
  // req() throws on any HTTP error; these answers decide what happens next, so read their status.
  const ask = (url, init) => req(url, init).catch(e => { if (e?.status) return { ok: false, status: e.status }; throw e; });
  async function sendOps(ops) {
    if (!patchOff) {
      const r = await ask(PREFS_URL, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops }) });
      if (r.status === 404) { prefsOff = true; return null; }
      if (r.ok) return await r.json();
      if (r.status === 400 && !ops.some(o => APP_LISTS.has(o.key))) return 'invalid';
      if (r.status !== 400 && r.status !== 405 && r.status !== 501) throw new Error('Preferences unavailable');
      if (r.status !== 400) patchOff = true;
    }
    const fields = [...fieldsOf(ops)], get = async () => { const g = await ask(PREFS_URL, { cache: 'no-store' }); if (g.status === 404) prefsOff = true; if (!g.ok) throw new Error('Preferences unavailable'); return g.json(); };
    // Two devices can both read before either writes: read back, and replay onto the newer list if ours didn't stick.
    // This narrows the loss window to one read-to-write round trip; only the service's PATCH makes it atomic.
    for (let pass = 0; pass < 6; pass++) {
      const fresh = await get(), next = applyPrefOps(fresh, ops), patch = {};
      for (const f of fields) if (!same(next[f], fresh[f])) patch[f] = next[f];
      if (!Object.keys(patch).length) return fresh;
      const w = await ask(PREFS_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      if (w.status === 400) return 'invalid';
      if (!w.ok) throw new Error('Preferences unavailable');
      const back = await get(), again = applyPrefOps(back, ops);
      if (fields.every(f => same(again[f], back[f]))) return back;
    }
    throw new Error('Preferences busy');
  }
  // direct: send these now without queueing (a new Space appears only once the box has it); else send the queue.
  const syncOps = (direct = null) => {
    prefsPending++; prefsRevision++;
    prefsWrites = prefsWrites.then(async () => {
      try {
        const ops = direct || queuedOps();
        if (!ops.length) return true; // an earlier pass already delivered this edit
        if (prefsOff) return !direct;
        const j = await sendOps(ops);
        if (j === null) return !direct; // no shared preferences on this service: the edit stays on this device
        // Drop only what this pass delivered; an edit made meanwhile stays queued.
        if (!direct) { const now = queuedOps(); setQueue(same(now.slice(0, ops.length), ops) ? now.slice(ops.length) : now); }
        opsRetry = 0;
        const lists = fieldsOf(ops.concat(queuedOps())); // only the lists: a newer scalar choice may still be on its way
        if (j === 'invalid') { // the box can never take these: show its lists again
          window.dispatchEvent(new Event('wos:prefs-error'));
          try { const g = await req(PREFS_URL, { cache: 'no-store' }); if (g.ok) acceptPrefs(await g.json(), lists); } catch (e) {}
          return false;
        }
        acceptPrefs(j, lists);
        return true;
      } catch (e) {
        if (direct) { window.dispatchEvent(new Event('wos:prefs-error')); return false; }
        opsRetry = Math.min(opsRetry + 1, 6); // offline or busy: the edit stays queued and shown; try again later
        if (typeof setTimeout === 'function') { clearTimeout(opsTimer); opsTimer = setTimeout(() => syncOps(), 2000 * 2 ** opsRetry); }
        return false;
      } finally { prefsPending--; }
    });
    return prefsWrites;
  };
  const prefOps = (ops, { requireShared = false } = {}) => {
    if (requireShared) return syncOps(ops);
    if (!prefsOff) setQueue(queuedOps().concat(ops));
    // Shown at once: this device's cached lists with the edit applied.
    const fields = [...fieldsOf(ops)], local = {};
    // A list this device never cached stays absent (not []): reply shortcuts' seed then fills in the defaults.
    for (const f of fields) try { const raw = localStorage.getItem(prefsFields[f][0]); local[f] = raw == null ? undefined : JSON.parse(raw); } catch (e) { local[f] = undefined; }
    const next = applyPrefOps(local, ops);
    for (const f of fields) try { if (next[f] !== undefined) localStorage.setItem(prefsFields[f][0], prefsFields[f][2](next[f])); } catch (e) {}
    window.dispatchEvent(new Event('wos:prefs'));
    return prefsOff ? Promise.resolve(true) : syncOps();
  };
  // wizard-ux issue 2332: shared choices are read when the box says they changed (its change number, core/poll-clock.js)
  // and every 5 min on the shared beat; a box without it every 2 min. Never while hidden; showing the page pulls (below).
  const PREFS_CLOCK = globalThis.WosPoll; let prefsPulledAt = Date.now();
  const pullPrefsNow = () => { prefsPulledAt = Date.now(); return pullPrefs(); };
  pullPrefs(); setInterval(() => { if (!PREFS_CLOCK?.changes.live()) pullPrefsNow(); }, 120e3);
  PREFS_CLOCK?.onTick(() => { if (!document.hidden && PREFS_CLOCK.changes.live() && Date.now() - prefsPulledAt >= 290e3) pullPrefsNow(); });
  PREFS_CLOCK?.changes.on('preferences', () => { if (!document.hidden) pullPrefsNow(); });
  if (queuedOps().length) syncOps();
  // A phone coming back to the foreground fires visibilitychange/pageshow, rarely focus: pull then too, so pins and
  // other shared choices made on another device show at once instead of up to 30s later.
  try {
    addEventListener('focus', pullPrefs); addEventListener('pageshow', pullPrefs); addEventListener('online', () => { if (queuedOps().length) syncOps(); pullPrefs(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pullPrefs(); });
  } catch (e) {}
  // Asked several times for every row of every repaint, so each written time is read once (issue 3459).
  const sectionTime = s => { const seen = sectionTime.read ||= new Map(); if (seen.size > 20000) seen.clear(); let at = -Infinity; for (const v of [s.restoredAt, s.assignedAt, s.previewAt, s.requestAt, s.activityAt, s.lastUserAt, s.updatedAt]) { let t = seen.get(v); if (t === undefined) seen.set(v, t = Date.parse(v ?? '')); if (isFinite(t) && t > at) at = t; } return at; };
  // Ready has two orders (James, 10 Oct 2026: "Newest … the newest appears at the top … another option, priority"):
  //   Newest   = approvals pinned, then pure recency, status labels ignored (groupWork's default).
  //   Priority = approvals, then needs you, then things to test, then everything else (newest first within each).
  // Status labels never move a thread between days (James, 11 Oct 2026: Ready, Yesterday and Past week stay
  // filtered by day in Newest and Priority); Priority reorders within each day: Ready, Yesterday and Past week
  // (James, 23 Oct 2026).
  // Snoozed (deferred) threads leave the list (James, 23 Oct 2026: "It doesn't remove the thread from my list,
  // which is the purpose of snoozing it"; supersedes 10 Oct "bottom of today"). They wait in the collapsed Snoozed
  // section until their return time, Restore or Done. A message James sends after snoozing brings the thread back.
  const isDeferred = s => window.WizChatsListModel.deferred(s);
  // Priority ranks every status line, so Done threads (nothing left to do) sink below FYI answers and unlabelled
  // threads come last: with only needs you / check ranked, most of Ready tied and Priority read like Newest.
  const readyRank = s => window.WizChatsListModel.sessionRank(s, { approval: needsApproval(s), snoozeLast: snoozeLast() });
  const byPriority = list => window.WizChatsListModel.orderSessions(list, 'priority', { at: cardAt, rank: readyRank });
  // Oldest (James, 23 Oct 2026: "oldest messages at the top … the newest one at the bottom"): Newest's pins kept
  // (approvals first, deferred last), only time reversed in between. The same order applies to Yesterday and Past week.
  // snoozeOrder('last'): Snooze is a lower place in Ready, ahead of no unsnoozed row (even approvals).
  const byOldest = list => window.WizChatsListModel.orderSessions(list, 'oldest', { at: cardAt, rank: readyRank });
  function groupWork(sessions, now = Date.now()) {
    const g = { errors: [], working: [], ready: [], yesterday: [], pastWeek: [], deferred: [], archive: [] };
    const readyB = workDayStart(now), yB = readyB - DAY, archDays = archiveAfterDays(), archB = archDays ? now - archDays * DAY : -Infinity;
    const layout = chatLayout();   // once per pass, not per thread
    for (const s of sessions) {
      if (s.hidden) continue;
      const t = sectionTime(s);
      if (s.archived) g.archive.push(s);
      else if (snoozeLast() && isDeferred(s) && !inWorking(s)) g.ready.push(s);
      else if (inWorking(s)) g.working.push(s);
      else if (needsApproval(s)) g.ready.push(s);
      else if (isDeferred(s)) g.deferred.push(s);
      else if (isErr(s)) g.errors.push(s);
      else if (isFinite(t) && t <= archB) g.archive.push(s);
      else if (layout === 'status') g.ready.push(s); // By status: everything not yet archived is Ready
      else if (!isFinite(t) || t < yB) g.pastWeek.push(s);
      else if (t < readyB) g.yesterday.push(s);
      else g.ready.push(s);
    }
    for (const list of Object.values(g)) list.sort(newestFirst);
    // Newest: approvals pinned, then recency; deferred threads always last (Priority re-sorts with readyRank).
    g.ready = window.WizChatsListModel.orderSessions(g.ready, 'newest', { at: cardAt, rank: readyRank });
    return g;
  }
  async function fetchDispositions() {
    try { return (await (await req('/wizard/thread-dispositions')).json()).state || {}; } catch (e) { return {}; }
  }
  async function fetchSeen() { return (await (await req('/wizard/thread-seen')).json()).state || null; }
  // { keepalive } (wizard-os issue 1806): a save sent while the page is closing outlives it; browsers cap keepalive
  // bodies at 64 KB, so a larger state goes as a plain PUT (the next visit re-sends what the box lacks).
  async function putSeen(state, { keepalive = false } = {}) {
    const body = JSON.stringify(state), ka = keepalive && body.length < 60000 ? { keepalive: true } : {};
    const p = await (await req('/wizard/thread-seen', { method: 'PUT', headers: J, body, ...ka })).json();
    return p.state || state;
  }

  return { AG, AGENT_OF, AGENT_SEEN, AGENT_SEEN_KEY, AGENT_WAIT, aq, ARCH_KEY, archiveAfterDays, byOldest, byPriority, cardAt, chatLayout, DAY, fetchDispositions, fetchSeen, groupSwitch, groupWork, inWorking, isDeferred, isErr, LAYOUT_KEY, needsApproval, otherAgent, prefOps, putPrefs, putSeen, readyRank, rq, sectionTime, snoozeLast, STALE_AFTER, bindLate: v => { if ('L' in v) L = v.L; } };
};
