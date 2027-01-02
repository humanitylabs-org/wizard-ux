/* Wizard share sheet v3 (docs/SHARE-SHEET.md). Share opens Wizard's own sheet first: People → Agents → Apps →
 * Other apps… (the Android tray / browser share). Entered only from WosChat.sharePayload. Apps receive through
 * WizardApp.share.receive (app-client.js → app-services.js → here). The sheet never sends: an agent opens a new chat
 * with the item staged in its composer (WizOpenAgentChats + the Chats composer's own insertText/addFiles), an app
 * opens with the item pending and places it in its own composer; the owner makes the final tap either way.
 * James's latest correction, 31 Oct 2026: People first, recent shares/chats first, without loading the receiving app;
 * 1 Jan 2027: the people he really shares to first, and one picker with every Messenger chat (wizard-ux#3440). */
(() => {
  'use strict';
  if (window.WosShareSheet) return;
  const RECV = 'wos.share.receivers.v1', RECENT = 'wos.share.recent.v1', USED = 'wos.share.used.v1';
  const KINDS = new Set(['text', 'url', 'image', 'file']), TTL = 30 * 60 * 1000, MAX_PEOPLE = 8;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (store, key, dflt) => { try { const v = JSON.parse(store.getItem(key) || 'null'); return v ?? dflt; } catch (_) { return dflt; } };
  const write = (store, key, v) => { try { store.setItem(key, JSON.stringify(v)); } catch (_) {} };
  const clean = (v, n) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
  const okId = v => typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\x00-\x1f\x7f]/.test(v);
  let receivers = read(localStorage, RECV, {}); if (!receivers || typeof receivers !== 'object') receivers = {};
  let recent = read(localStorage, RECENT, []); if (!Array.isArray(recent)) recent = [];
  // Pending items live in this closure only (never storage, never a global): app-services reads them per verified app id.
  let pendingItems = [];
  let open = null; // { el, resolve, native }

  function appMeta(appId) {
    for (const k of ['mobile', 'desktop']) { try { const a = window.WizCore?.apps?.(k)?.APP?.[appId]; if (a) return a; } catch (_) {} }
    return null;
  }
  const installed = appId => { const a = appMeta(appId); return !!a && a.kind === 'wizard'; };
  function cleanTargets(list) {
    if (!Array.isArray(list)) return [];
    const out = [], seen = new Set();
    for (const t of list) {
      if (out.length >= 24) break;
      if (!t || !okId(t.id) || seen.has(t.id)) continue;
      const name = clean(t.name, 80); if (!name) continue;
      seen.add(t.id); out.push({ id: t.id, name, detail: clean(t.detail, 60), ...(Number.isFinite(t.lastActivity) && t.lastActivity > 0 ? { lastActivity: t.lastActivity } : {}), ...(usedTimes(t.used).length ? { used: usedTimes(t.used) } : {}) });
    }
    return out;
  }
  // Times (ms) the owner sent or forwarded to a chat: newest first, 12 at most, the last 60 days.
  const DAY = 864e5, usedTimes = v => (Array.isArray(v) ? [...new Set(v)].filter(t => Number.isFinite(t) && t > Date.now() - 60 * DAY && t < Date.now() + DAY).sort((a, b) => b - a).slice(0, 12) : []);
  // Called by app-services for a verified same-origin app frame only.
  function register(appId, { accepts, targets } = {}) {
    if (!okId(appId)) return false;
    const kinds = (Array.isArray(accepts) ? accepts : []).filter(k => KINDS.has(k));
    if (!kinds.length) { delete receivers[appId]; write(localStorage, RECV, receivers); return false; }
    const prev = receivers[appId];
    receivers[appId] = { accepts: [...new Set(kinds)], targets: targets === undefined ? (prev?.targets || []) : cleanTargets(targets), at: Date.now() };
    write(localStorage, RECV, receivers); if (targets !== undefined) keepOnBox(appId); return true;
  }
  function setTargets(appId, targets) {
    if (!receivers[appId]) return false;
    receivers[appId].targets = cleanTargets(targets); receivers[appId].at = Date.now();
    write(localStorage, RECV, receivers); keepOnBox(appId); return true;
  }
  const isBlob = f => f && ['[object Blob]', '[object File]'].includes(Object.prototype.toString.call(f));
  const kindOf = p => isBlob(p.file) ? (p.file.type.startsWith('image/') ? 'image' : 'file') : (p.text ? 'text' : 'url');
  function itemPayload(p) {
    if (!p || typeof p !== 'object') return null;
    if (p.file != null && (!isBlob(p.file) || p.file.size > 32 * 1024 * 1024)) return null;
    const kind = kindOf(p);
    return { ...p, kind, ...(isBlob(p.file) ? { name: clean(p.file.name || 'wizard-file', 255), mime: p.file.type || 'application/octet-stream', size: p.file.size } : {}) };
  }
  // Reviewed receivers offered before the app has ever been opened on this device (fresh install, new phone,
  // cleared storage). Until the catalog carries a manifest share declaration, this list is the only default; the
  // app's own WizardApp.share.receive registration replaces it (and adds its people) the first time it runs.
  // Messenger takes every kind, on for everyone (wizard-messenger issue 314), so a PDF or photo from a chat lists it in
  // a window that has never opened it (wizard-os issue 1855).
  const DEFAULTS = Object.freeze({ messenger: Object.freeze({ accepts: Object.freeze(['text', 'url', 'image', 'file']), targets: Object.freeze([]) }) });
  /* People on the box (wizard-ux issue 1627, on for everyone). The targets an app publishes
   * (id, name, detail only, in the app's own order: no activity times, never shared content) are also kept in one small
   * file in the owner's Files, Pages/wizard-share/people.json, through the Agent Service Pages file API that Look sync
   * uses (owner only, versioned, a stale save is a 409 carrying the newer text; no page.json, so it is never listed as a
   * page). A window that has never run Messenger then still shows Messenger's people: this browser's own copy wins when
   * it has one, else the box's. Read ahead (load, a file opened in the viewer, every share; cached 60 s, never waited on,
   * so Share stays inside its tap); written a moment after a changed list, at most every 30 s.
   *   { version: 1, apps: { '<app id>': { targets: [{ id, name, detail? }] } }, updated } */
  // One small versioned file in that folder. `mine` is what this browser still has to save: merged into the newest copy
  // on every try, replaced and never edited, so a write in flight keeps its own.
  function boxFile(url, { parse, merge, body, gap }) {
    const f = { data: {}, version: null, known: false, gone: false, mine: null, read, keep };
    let at = 0, reading = null, timer = null, put = 0, busy = false;
    function read(force = false) {
      if (f.gone || typeof window.fetch !== 'function') return Promise.resolve();
      if (reading) return reading;
      if (!force && Date.now() - at < 60000) return Promise.resolve();
      const ac = typeof AbortController === 'function' ? new AbortController() : null, stop = setTimeout(() => ac?.abort(), 8000);
      reading = window.fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, ...(ac ? { signal: ac.signal } : {}) })
        .then(async r => {
          const j = await r.json().catch(() => null);
          if (r.status === 200 && typeof j?.text === 'string') { f.data = parse(j.text); f.version = typeof j.version === 'string' ? j.version : null; f.known = true; }
          else if (r.status === 404 && j?.error === 'file_not_found') { f.data = {}; f.version = null; f.known = true; }
          else if (r.status === 404 || r.status === 403) f.gone = true; // no Pages on this box, or not the owner: this browser only
        }, () => {}).finally(() => { clearTimeout(stop); reading = null; at = Date.now(); });
      return reading;
    }
    function keep(mine) {
      if (f.gone) return;
      f.mine = mine;
      clearTimeout(timer); timer = setTimeout(save, Math.max(2000, put + gap - Date.now()));
    }
    async function save() {
      if (busy) { timer = setTimeout(save, 2000); return; }
      busy = true;
      try {
        // A fresh read first; a 409 hands back the newer file, which is merged and saved again.
        for (let i = 0; i < 4 && f.mine; i++) {
          if (f.gone) { f.mine = null; return; }
          if (i === 0 || !f.known) await read(true);
          if (!f.known) return; // offline or failing: kept, sent with the next change
          const mine = f.mine, next = merge(f.data, mine);
          if (JSON.stringify(next) === JSON.stringify(f.data)) { if (f.mine === mine) f.mine = null; return; }
          const text = JSON.stringify({ version: 1, ...body(next), updated: new Date().toISOString() }, null, 1) + '\n';
          put = Date.now();
          const r = await window.fetch(url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, version: f.version }) });
          const j = await r.json().catch(() => null);
          if (r.ok && typeof j?.version === 'string') { f.data = next; f.version = j.version; at = Date.now(); if (f.mine === mine) f.mine = null; return; }
          if (r.status === 409 && j?.current && typeof j.current === 'object') { f.data = j.current.exists ? parse(j.current.text) : {}; f.version = typeof j.current.version === 'string' ? j.current.version : null; continue; }
          if (r.status === 404 || r.status === 403) f.gone = true;
          return;
        }
      } catch (_) { /* offline: kept, sent with the next change */ } finally { busy = false; }
    }
    return f;
  }
  const entriesOf = (text, key) => { try { const v = JSON.parse(text)?.[key]; return v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : []; } catch (_) { return []; } };
  const slim = list => cleanTargets(list).map(({ id, name, detail, used }) => ({ id, name, ...(detail ? { detail } : {}), ...(used ? { used } : {}) }));
  const peopleBox = boxFile('/wizard/v1/pages/wizard-share/people.json', { gap: 30000,
    parse: text => Object.fromEntries(entriesOf(text, 'apps').filter(([id, a]) => okId(id) && a && typeof a === 'object').map(([id, a]) => [id, slim(a.targets)])),
    merge: (box, mine) => ({ ...box, ...mine }),
    body: apps => ({ apps: Object.fromEntries(Object.entries(apps).map(([id, targets]) => [id, { targets }])) }) });
  function keepOnBox(appId) { if (receivers[appId]) peopleBox.keep({ ...peopleBox.mine, [appId]: slim(receivers[appId].targets) }); }
  /* Who the owner really shares to (wizard-ux#3440, on for everyone): each real share to a person or group is one time
   * under '<app id>|<chat id>', on the box in Pages/wizard-share/used.json so every device suggests the same people.
   * Copies only ever grow and are merged as a union (newest 12 times a chat, 60 days, 100 chats), so two devices sharing
   * at once, or one that was offline, lose nothing. Never the shared words.
   *   { version: 1, used: { 'messenger|<chat id>': { name, detail?, at: [ms, …] } }, updated } */
  function mergeUsed(...maps) {
    const all = new Map();
    for (const map of maps) for (const [key, u] of Object.entries(map && typeof map === 'object' ? map : {})) {
      const at = usedTimes(u?.at), name = clean(u?.name, 80), detail = clean(u?.detail, 60); if (!okId(key) || !name || !at.length) continue;
      const had = all.get(key), fresh = !had || at[0] > had.at[0] ? { name, ...(detail ? { detail } : {}) } : had;
      all.set(key, { ...fresh, at: usedTimes([...at, ...(had?.at || [])]) });
    }
    return Object.fromEntries([...all].sort(([a, x], [b, y]) => y.at[0] - x.at[0] || (a < b ? -1 : 1)).slice(0, 100));
  }
  const usedBox = boxFile('/wizard/v1/pages/wizard-share/used.json', { gap: 2000, parse: text => mergeUsed(Object.fromEntries(entriesOf(text, 'used'))), merge: mergeUsed, body: used => ({ used }) });
  let used = mergeUsed(read(localStorage, USED, {})); // this browser's copy: works offline, and is offered to the box at load
  const usedNow = () => mergeUsed(usedBox.data, used);
  // A share that really went out (or was handed to the app for that chat): never a pick the owner cancelled.
  function countShare(appId, person) {
    remember(appId + '|' + person.id, appId);
    used = mergeUsed(usedNow(), { [appId + '|' + person.id]: { name: person.name, detail: person.detail, at: [Date.now()] } });
    write(localStorage, USED, used); usedBox.keep(used);
  }
  // Often and lately: each share counts 1 and halves every 14 days.
  const score = times => usedTimes(times).reduce((n, t) => n + 0.5 ** (Math.max(0, Date.now() - t) / (14 * DAY)), 0);
  // This browser's own copy when the app has published one here, else the box's.
  function targetsOf(appId, r) {
    const own = cleanTargets(r?.targets);
    return own.length ? own : cleanTargets(peopleBox.data[appId]);
  }
  const readBox = () => Promise.all([peopleBox.read(), usedBox.read()]);
  // Load: read the box, and offer it the people this browser already has for an app the box holds nothing for yet
  // (an app publishes only when its list changes, so a list cached earlier would otherwise wait for the next change).
  // A list the box already holds is left alone: this browser's cached copy may be older than another device's.
  function boxStart() {
    return readBox().then(() => {
      if (Object.keys(used).length && usedBox.known) usedBox.keep(used); // shares counted while the box was away
      if (!peopleBox.known || peopleBox.gone) return;
      for (const [id, r] of Object.entries(receivers)) if (r?.targets?.length && !Object.hasOwn(peopleBox.data, id)) keepOnBox(id);
    });
  }
  if (typeof setTimeout === 'function') setTimeout(boxStart, 0);
  const live = kind => Object.entries({ ...DEFAULTS, ...receivers }).filter(([id, r]) => r?.accepts?.includes(kind) && installed(id));
  const rank = key => { const i = recent.indexOf(key); return i < 0 ? 1e6 : i; };
  // An app's chats, the ones the owner shares to most first, then recent activity, then the app's own order. A chat he
  // shares to is there even when the app's short published list has no room for it; one Messenger no longer has is not.
  function chatsOf(appId, r) {
    const list = targetsOf(appId, r), mine = usedNow(), have = new Set(list.map(t => t.id)), all = appId === SEND_APP && allChats ? new Map(allChats.map(c => [c.id, c])) : null;
    const add = t => { if (!have.has(t.id)) { have.add(t.id); list.push(t); } };
    if (list.length || all) for (const [key, u] of Object.entries(mine)) {
      const id = key.slice(appId.length + 1);
      if (key.startsWith(appId + '|') && (!all || all.has(id))) add({ id, name: u.name, detail: u.detail || '' });
    }
    if (all) for (const c of all.values()) if (usedTimes(c.used).length) add(c); // forwards Messenger counted
    return list.map((t, order) => ({ appId, ...t, nets: all?.get(t.id)?.nets || '', order, score: Math.max(score(mine[appId + '|' + t.id]?.at), score(t.used), score(all?.get(t.id)?.used)) })).sort(byUse);
  }
  const byUse = (a, b) => (b.score - a.score) || (rank(a.appId + '|' + a.id) - rank(b.appId + '|' + b.id)) || ((b.lastActivity || 0) - (a.lastActivity || 0)) || (a.order - b.order);
  // Cached metadata from every registered receiver; never open/unlock an app to choose a person.
  const people = kind => live(kind).flatMap(([appId, r]) => chatsOf(appId, r)).sort(byUse).slice(0, MAX_PEOPLE);
  const apps = kind => live(kind).map(([appId]) => appId).sort((a, b) => rank(a) - rank(b));
  const wants = kind => live(kind).length > 0;

  /* ---- Agents row ---- */
  const host = () => window.__wos || window.__wux || null;
  // Where the share started: the tapped control, else the live selection, else the window in front. A Share pressed
  // inside a Chats window carries that window's agent; anything else (an app frame, Home) is not agent content.
  let lastPress = null;
  if (document.addEventListener) document.addEventListener('pointerdown', e => { if (!e.target?.closest?.('.wos-share')) lastPress = { el: e.target, at: Date.now() }; }, true);
  function frontWin(h) {
    try {
      if (Array.isArray(h?.desks)) return h.wins?.[h.desks[h.idx]?.focus] || null; // phone
      if (Array.isArray(h?.ws)) return h.wins?.[h.ws[h.cur]?.focus] || null; // desktop
    } catch (_) {}
    return null;
  }
  function chatOrigin(h, wid, box) {
    const AG = window.WosAgents, C = h?.chats, w = h?.wins?.[wid] || h?.wins?.[String(wid).replace(/::list$/, '')] || null;
    const thread = w?.thread && w.thread !== '__new__' ? w.thread : '';
    const agent = (thread && h?.live?.agentOf?.(thread)) || (w && C?.winAgent?.(w)) || '';
    const incognito = !!(box?.querySelector?.('[data-incog-thread]') || C?.incognitoActive?.(wid));
    const priv = incognito || !!(agent && AG?.isPrivate?.(AG.get(agent)));
    return { chat: true, agent: agent || AG?.defaultId?.() || '', private: priv, incognito, wid: String(wid || '') };
  }
  function origin() {
    const h = host(), nodes = [];
    if (lastPress && Date.now() - lastPress.at < 8000) nodes.push(lastPress.el);
    try { const a = getSelection?.()?.anchorNode; if (a) nodes.push(a.nodeType === 1 ? a : a.parentElement); } catch (_) {}
    nodes.push(document.activeElement);
    for (const n of nodes) { const box = n?.closest?.('[data-chats]'); if (box) return chatOrigin(h, box.dataset.chats, box); }
    const w = frontWin(h); // the media viewer and other overlays sit over the window they came from
    if (w?.app === 'chats') { const box = document.querySelector(`[data-chats="${CSS.escape(String(w.id))}"]`); return chatOrigin(h, w.id, box); }
    return { chat: false, agent: '', private: false, incognito: false };
  }
  // Agents James can chat with (WosAgents, hidden ones excluded), most recently shared-to first, the main agent first
  // by default. Privacy (docs/SHARE-SHEET.md): content from a private agent's chat is offered only to that same agent,
  // and Incognito content never leaves its RAM-only chat, so the row is hidden there.
  function agentsFor(kind, from) {
    const AG = window.WosAgents; if (!AG || !window.WizOpenAgentChats) return [];
    if (from.incognito) return [];
    // Only the registry may declare a recipient. An empty/unavailable registry is not an agent.
    let list = (AG.visible?.() || []).filter(a => a.status !== 'stopped');
    if (from.private) list = list.filter(a => a.id === from.agent);
    if (kind === 'image' || kind === 'file') list = list.filter(a => a.permissions?.files !== 'none');
    const order = new Map(list.map((a, i) => [a.id, i]));
    return [...list].sort((a, b) => (rank('agent:' + a.id) - rank('agent:' + b.id)) || ((b.is_default ? 1 : 0) - (a.is_default ? 1 : 0)) || (order.get(a.id) - order.get(b.id)));
  }
  // Text and links arrive as a Markdown quote under the unchanged attribution line ("From Archimedes:"), with an
  // empty line after it for his own note; files go through the composer's paperclip path (addFiles).
  function quoteOf(p) {
    let text = String(p.text || '').replace(/\r\n?/g, '\n'), head = '';
    const m = /^(From [^\n]{1,80}:)\n\n/.exec(text); if (m) { head = m[1]; text = text.slice(m[0].length); }
    const link = p.url && !text.includes(p.url) ? (p.title && !text ? `[${String(p.title).replace(/[[\]]/g, '')}](${p.url})` : p.url) : '';
    const body = [text.trim(), link].filter(Boolean).join('\n');
    if (!body) return '';
    return (head ? head + '\n' : '') + body.split('\n').map(l => (l ? '> ' + l : '>')).join('\n') + '\n\n';
  }
  const nextFrame = () => new Promise(r => (window.requestAnimationFrame || setTimeout)(() => r(), 16));
  async function composerOf(h, wid) {
    for (let i = 0; i < 60; i++) {
      const ta = document.querySelector(`[data-chats="${CSS.escape(String(wid))}"] .ch-compose textarea`);
      if (ta && ta.offsetParent !== null) return ta;
      await nextFrame();
    }
    return null;
  }
  async function toAgent(id, payload) {
    const h = host(), C = h?.chats; if (!C?.insertText) return false;
    const V = window.WosChat?.viewer; for (let i = 0; i < 3 && V?.isOpen?.(); i++) V.close(); // a photo shared from the viewer
    const w = await window.WizOpenAgentChats(id, { thread: '__new__', share: true });
    const wid = w && typeof w === 'object' ? w.id : ''; if (!wid) return false;
    const ta = await composerOf(h, wid); if (!ta) return false;
    const quote = quoteOf(payload);
    if (quote) {
      // After any unsent words already in that agent's new-chat draft; never over them.
      const had = ta.value.replace(/\s+$/, '');
      ta.setSelectionRange(ta.value.length, ta.value.length);
      if (!C.insertText(wid, (had ? (ta.value.endsWith('\n\n') ? '' : ta.value.endsWith('\n') ? '\n' : '\n\n') : '') + quote)) return false;
      window.WizComposerInput?.showEnd?.(ta); // the quote's last line and the caret in view, not its top (wizard-ux#3085)
    }
    if (isBlob(payload.file)) { C.addFiles(wid, [payload.file]); ta.focus({ preventScroll: true }); }
    return true;
  }
  function remember(...keys) { recent = [...keys, ...recent.filter(k => !keys.includes(k))].slice(0, 40); write(localStorage, RECENT, recent); }

  function prune() { const now = Date.now(); pendingItems = pendingItems.filter(x => now - x.at < TTL); }
  // One frame per item: the first live frame of that app to pull claims it, and only a closed claimant releases it,
  // so two open windows of one app never both place the same share.
  function pending(appId, claimant) {
    prune();
    const mine = x => x.appId === appId && (!x.claim || x.claim.owner === claimant?.owner || !x.claim.alive());
    return pendingItems.filter(mine).map(x => { if (claimant) x.claim = claimant; return { id: x.id, ...x.payload, target: x.target }; });
  }
  function ack(appId, id) { const n = pendingItems.length; pendingItems = pendingItems.filter(x => !(x.appId === appId && x.id === id)); return pendingItems.length < n; }
  let handoffs = 0;
  function queue(appId, payload, target, claim) {
    prune();
    const id = 'sh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    pendingItems.push({ id, appId, payload, target: target || null, at: Date.now(), ...(claim ? { claim } : {}) });
    return id;
  }
  // An app already open pulls now; a fresh frame pulls when it registers.
  const announce = appId => window.dispatchEvent(new CustomEvent('wizard:share-pending', { detail: { appId } }));
  function deliver(appId, payload, target) {
    payload = itemPayload(payload);
    if (!payload || !window.WizOpenApp) return false;
    const id = queue(appId, payload, target);
    // The app shows its own picker (Messenger's Send to…): an overlay the share came from (the media viewer) steps
    // aside first, so the picker is where the owner is looking, never behind the file (ux#1630).
    if (!window.WizCanOpen || window.WizCanOpen(appId)) { const V = window.WosChat?.viewer; for (let i = 0; i < 3 && V?.isOpen?.(); i++) V.close(); }
    if (window.WizOpenApp(appId) === false) { ack(appId, id); return false; }
    handoffs++; // 'shared' is the receipt, but nothing is placed until the owner picks: callers must not toast Shared
    announce(appId);
    return true;
  }
  // A file the owner picked for the app that asked (WizardApp.share.pick, core/files.js): it waits for that very window
  // (its claim), which is already in front, so nothing opens or moves.
  function place(appId, payload, target, claimant) {
    payload = itemPayload(payload); if (!payload) return false;
    queue(appId, payload, target, claimant); announce(appId);
    return true;
  }

  // Same 31/code-point hash as Messenger; retain the share sheet's original 360-hue identity.
  const hue = n => { let h = 0; for (const ch of String(n).trim()) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h % 360; };
  const initials = n => (String(n).trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('') || '?').toUpperCase();
  function appTile(appId) {
    const a = appMeta(appId) || { id: appId, name: appId };
    const icon = window.WizSigil ? window.WizSigil.box('span', 'shs-ic', a) : `<span class="shs-ic">${esc(initials(a.name))}</span>`;
    return { name: a.name || appId, icon };
  }
  function dismiss(o) { if (o.thumbnail) { URL.revokeObjectURL(o.thumbnail); o.el.querySelector('.shs-thumb')?.removeAttribute('src'); } o.el.classList.remove('on'); o.el.style.pointerEvents = 'none'; setTimeout(() => o.el.remove(), 160); }
  function close(outcome) {
    if (!open) return false;
    dropLayer();
    const o = open; open = null; dismiss(o);
    o.resolve(outcome); return true;
  }
  function agentTile(a) {
    const AG = window.WosAgents, off = ['stopped', 'error'].includes(a.status);
    const icon = AG?.sigil ? AG.sigil(a, 'shs-ic') : `<span class="shs-ic">${esc(initials(a.label))}</span>`;
    return `<button type="button" class="shs-agent${AG?.isPrivate?.(a) ? ' private' : ''}" data-shs-agent="${esc(a.id)}"${off ? ' disabled' : ''} aria-label="${esc(`New chat with ${a.label}${off ? ' (stopped)' : ''}`)}">${icon}<span class="shs-nm">${esc(a.label)}</span></button>`;
  }
  function render(payload, kind, thumbnail, agents, ppl) {
    const list = apps(kind);
    const preview = clean([payload.name, payload.title, payload.text, payload.url].filter(Boolean).join(' · '), 160);
    const el = document.createElement('div');
    el.className = 'wos-share'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Share');
    el.innerHTML = `<div class="shs-b">
      <div class="shs-t">Share</div>
      ${preview ? `<div class="shs-preview">${thumbnail ? `<img class="shs-thumb" src="${esc(thumbnail)}" alt="Image to share">` : ''}<div class="shs-prev">${esc(preview)}</div></div>` : ''}
      ${ppl.length ? `<div class="shs-sub">People</div><div class="shs-row" data-shs-people>${ppl.map(p => { const t = appTile(p.appId); return `<button type="button" class="shs-person" data-shs-app="${esc(p.appId)}" data-shs-target="${esc(p.id)}" aria-label="${esc(p.name)} in ${esc(t.name)}"><span class="shs-av" style="--h:${hue(p.name)}">${esc(initials(p.name))}<span class="shs-badge" aria-hidden="true">${t.icon}</span></span><span class="shs-nm">${esc(p.name)}</span></button>`; }).join('')}</div>` : ''}
      ${agents.length ? `<div class="shs-sub">Agents</div><div class="shs-row" data-shs-agents>${agents.map(agentTile).join('')}</div>` : ''}
      ${list.length ? `<div class="shs-sub">Apps</div><div class="shs-row" data-shs-apps>${list.map(id => { const t = appTile(id); return `<button type="button" class="shs-app" data-shs-app="${esc(id)}">${t.icon}<span class="shs-nm">${esc(t.name)}</span></button>`; }).join('')}</div>` : ''}
      <button type="button" class="shs-other" data-shs-other><span class="shs-oi" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg></span>Other apps…</button>
    </div>`;
    return el;
  }
  /* ---- Send from the share sheet (wizard-ux#3074, on for everyone) ----
   * Text and links shared to a Messenger person open a send sheet over the share sheet instead of leaving for
   * Messenger: the person and network, the exact text that goes out (Messenger's `From <agent>` line for a bridged
   * chat shown above the editable words), Cancel and Send. Send hands it to Messenger's owner route
   * (POST <messenger>/api/agent-send, wizard-messenger#877), which sends in the background, and a slim bar says
   * Sent / Couldn't send / Messenger is locked. Only the owner's own tap on Send (a trusted click) sends: the preview
   * call carries no request id, so it can never send. A Messenger without the route (404) gets today's handoff.
   * Pictures and files keep today's path. Same sheet and code path in every layout. */
  const SEND_APP = 'messenger', SENT_MS = 6000;
  let allChats = null; // every Messenger chat, once its picker has loaded them: memory only
  const canSend = (appId, kind) => appId === SEND_APP && (kind === 'text' || kind === 'url') && typeof window.fetch === 'function';
  let layer = null; // { el, kind: 'send' | 'pick', st? }: above the share sheet, or alone when the Sent bar reopens it
  let bar = null; // { el, timer }
  function appBase(appId) {
    const u = appMeta(appId)?.url, raw = typeof u === 'string' && u && !u.includes('app-getting-ready') ? u : `/${appId}/`;
    try { const x = new URL(raw, location.href); return x.origin === location.origin ? x.pathname.replace(/\/?$/, '/') : `/${appId}/`; } catch (_) { return `/${appId}/`; }
  }
  // The words to send and who they go out as. An agent's reply arrives as "From <name>:\n\n<text>"
  // (WosChat.shareAssistantText); the agent is the one whose chat it came from, else that line's name.
  function sendPlan(payload, from) {
    let text = String(payload.text || '').replace(/\r\n?/g, '\n'), as = null;
    const m = /^From ([^\n]{1,80}):\n\n/.exec(text);
    if (m) {
      text = text.slice(m[0].length);
      let label = ''; try { label = from?.agent ? window.WosAgents?.get?.(from.agent)?.label || '' : ''; } catch (_) {}
      let owner = ''; try { owner = window.WizConfig?.owner?.() || ''; } catch (_) {}
      as = { name: clean(label, 80) || clean(m[1], 80), owner: clean(owner, 80) };
    }
    if (payload.url && !text.includes(payload.url)) text = [text.trim(), payload.url].filter(Boolean).join('\n');
    return { text: text.trim(), as };
  }
  // When Messenger can't say (no preview, locked, offline): the guess follows the network the chat replies on, the
  // first one in its detail (a merged contact "Wizard · Telegram · Slack" replies on Wizard, issue 3099). Every chat
  // but a Wizard (Messenger) one gets the From line, and the sheet then sends exactly those words as the owner's text,
  // so what the owner saw is what arrives; a Wizard chat gets the agent field instead.
  const replyNet = detail => String(detail || '').toLowerCase().split(/\s*·\s*/).find(Boolean) || '';
  const guessPre = (detail, as) => (as && !['messenger', 'wizard', 'marmot', 'private'].includes(replyNet(detail)) ? `From ${as.name}\n\n` : '');
  async function callMessenger(path, opts, ms) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null, timer = setTimeout(() => ac?.abort(), ms);
    try {
      const r = await window.fetch(appBase(SEND_APP) + path, { credentials: 'same-origin', cache: 'no-store', ...opts, headers: { Accept: 'application/json', ...opts.headers }, ...(ac ? { signal: ac.signal } : {}) });
      const j = await r.json().catch(() => null);
      return { status: r.status, ok: r.ok, j: j && typeof j === 'object' ? j : {} };
    } catch (e) { return { status: 0, ok: false, j: {}, timeout: e?.name === 'AbortError' }; } finally { clearTimeout(timer); }
  }
  const callSend = (body, ms) => callMessenger('api/agent-send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wizard-Send': '1' }, body: JSON.stringify(body) }, ms);
  // Every person and group Messenger has (its New chat directory). A browser with no Messenger session yet asks for one
  // the way Messenger's own page does at start. Answers '' once loaded, else 'locked' (Messenger must be opened) or 'failed'.
  async function loadChats() {
    let r = await callMessenger('api/unified/directory', {}, 15000);
    if (r.status === 401 && (await callMessenger('api/view/session', {}, 15000)).ok) r = await callMessenger('api/unified/directory', {}, 15000);
    const d = r.j.result;
    if (!r.ok || !Array.isArray(d?.people)) return r.status === 403 || lockedRes(r) ? 'locked' : 'failed';
    const row = (p, group) => {
      const nets = [...new Set((Array.isArray(p?.identities) ? p.identities : []).map(i => clean(i?.network, 20)).filter(Boolean))].map(n => n[0].toUpperCase() + n.slice(1)).join(' · ');
      return { id: p?.id, name: clean(p?.display_name, 80), detail: group ? 'Group' : nets, nets, used: p?.used };
    };
    const rows = [...d.people.map(p => row(p, false)), ...(Array.isArray(d.groups) ? d.groups : []).map(g => row(g, true))];
    allChats = rows.filter(c => okId(c.id) && c.name).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return '';
  }
  const lockedRes = r => r.j.error === 'locked' || ['locked', 'vault_locked', 'owner_unlock_required', 'unauthorized'].includes(r.j.code) || r.status === 401;
  const noRoute = r => (r.status === 404 || r.status === 405) && r.j.state !== 'failed'; // a chat Messenger can't find answers state: failed
  const rid = () => 'ws' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  function dropLayer() {
    if (!layer) return false;
    const l = layer; layer = null; l.stop?.(); dismiss({ el: l.el }); return true;
  }
  // A layer acts only on a fresh press, like the share sheet (a quick tap's release never hits the new layer).
  function layerEl(cls, label, html, onClick) {
    const el = document.createElement('div');
    el.className = 'wos-share ' + cls; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', label);
    el.innerHTML = html;
    let armed = false;
    el.addEventListener('pointerdown', () => { armed = true; });
    el.addEventListener('pointercancel', () => { armed = false; });
    el.addEventListener('click', e => {
      if (layer?.el !== el || (!armed && e.detail !== 0)) return;
      armed = false;
      if (!e.target.closest('.shs-b')) { dropLayer(); return; } // outside: back to the share sheet, nothing sent
      onClick(e);
    });
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('on'));
    return el;
  }
  // The phone keyboard: the sheet's bottom follows the visual viewport, so Send stays above the keys.
  function keyboardSafe(el) {
    const vv = window.visualViewport; if (!vv?.addEventListener) return () => {};
    const fit = () => { el.style.bottom = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) + 'px'; };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }
  function avatar(name) { return `<span class="shs-av shsn-av" style="--h:${hue(name)}">${esc(initials(name))}</span>`; }
  const fold = v => String(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const pickRow = p => `<button type="button" class="shsn-row" data-shsn-pick="${esc(p.id)}">${avatar(p.name)}<span class="shsn-who"><span class="shsn-nm">${esc(p.name)}</span>${p.detail ? `<span class="shsn-dt">${esc(p.detail)}</span>` : ''}</span></button>`;
  const OPEN_IT = '<button type="button" class="shsn-row shsn-more" data-shsn-unlock>Open Messenger</button>';
  const MORE = {
    loading: '<div class="shsn-note" role="status">Loading all chats…</div>',
    failed: '<div class="shsn-note" role="status">Couldn’t load all chats</div><button type="button" class="shsn-row shsn-more" data-shsn-retry>Try again</button>' + OPEN_IT,
    locked: '<div class="shsn-note" role="status">Open Messenger once to see everyone</div>' + OPEN_IT,
  };
  const PICK_ROWS = 200; // drawn at once; search reaches the rest
  // Messenger in the Apps row (wizard-ux#3440): one picker with all its people and groups, the ones the owner shares to
  // on top and search over everyone, so nobody has to go on to Messenger's own picker.
  function openPick(share, payload, from) {
    if (!sendPlan(payload, from).text) return false;
    dropLayer();
    const known = () => chatsOf(SEND_APP, { ...DEFAULTS[SEND_APP], ...receivers[SEND_APP] });
    let first = known(), state = 'loading'; // ranked once, not on every keystroke
    const chats = () => {
      const all = allChats || [], ids = new Set(all.map(c => c.id)), top = first.slice(0, MAX_PEOPLE), on = new Set(top.map(c => c.id));
      return { top, rest: [...all, ...first.filter(c => !ids.has(c.id))].filter(c => !on.has(c.id)) };
    };
    const el = layerEl('wos-share-pick', 'Send to', `<div class="shs-b"><div class="shs-t">Send to…</div>
      <input type="search" class="shsn-find" data-shsn-find placeholder="Search people and groups" aria-label="Search people and groups" autocomplete="off" enterkeyhint="search">
      <div class="shsn-list" data-shsn-list></div></div>`, e => {
      if (e.target.closest('[data-shsn-retry]')) { void load(); return; }
      if (e.target.closest('[data-shsn-unlock]')) {
        dropLayer(); if (share && open === share) close('cancelled');
        window.WizOpenApp?.(SEND_APP); showBar({ app: SEND_APP, payload, from }, 'choose'); return;
      }
      const b = e.target.closest('[data-shsn-pick]'); if (!b) return;
      const { top, rest } = chats(), p = [...top, ...rest].find(x => x.id === b.dataset.shsnPick);
      if (p) openSend(share, payload, from, p);
    });
    const me = layer = { el, kind: 'pick', stop: keyboardSafe(el) }, find = el.querySelector?.('[data-shsn-find]'), list = el.querySelector?.('[data-shsn-list]');
    function paint() {
      if (layer !== me || !list) return;
      const words = fold(find?.value || '').split(/\s+/).filter(Boolean), { top, rest } = chats();
      const hit = c => { const n = fold(c.name); return words.every(w => n.includes(w)); };
      const a = top.filter(hit), b = rest.filter(hit), shown = b.slice(0, PICK_ROWS);
      const head = !words.length && a.length && b.length ? ['<div class="shs-sub">Suggested</div>', '<div class="shs-sub">All chats</div>'] : ['', ''];
      list.innerHTML = head[0] + a.map(pickRow).join('') + head[1] + shown.map(pickRow).join('')
        + (b.length > shown.length ? '<div class="shsn-note">Search to find more</div>' : '') + (!state && !a.length && !b.length ? `<div class="shsn-note">${words.length ? 'No one matches' : 'No chats in Messenger yet'}</div>` : '') + (MORE[state] || '');
    }
    async function load() {
      state = 'loading'; paint();
      state = await loadChats();
      first = known(); // the same order, unless Messenger's list brought forwards it counted or chats we did not know
      paint();
    }
    find?.addEventListener('input', () => { paint(); if (list) list.scrollTop = 0; });
    if (document.documentElement?.dataset?.shell === 'desktop') find?.focus({ preventScroll: true });
    void load();
    return true;
  }
  // Today's path: Messenger opens with the item waiting for that chat (or its own picker).
  function handoff(share, payload, target) {
    const ok = deliver(SEND_APP, payload, target);
    dropLayer(); if (share && open === share) close(ok ? 'shared' : 'unsupported');
  }
  function sendHtml(st) {
    return `<div class="shs-b">
      <div class="shs-t">Send to ${esc(st.name)}</div>
      <div class="shsn-net" data-shsn-net>${esc(st.net)}</div>
      ${st.as ? `<div class="shsn-as" data-shsn-as>Sends as ${esc(st.as.name)} · ${esc(st.as.owner ? st.as.owner + '’s agent' : 'your agent')}</div>` : ''}
      <div class="shsn-msg"><div class="shsn-pre" data-shsn-pre${st.pre ? '' : ' hidden'}>${esc(st.pre.trim())}</div><textarea class="shsn-text" data-shsn-text rows="6" aria-label="${esc('Message to ' + st.name)}">${esc(st.text)}</textarea></div>
      <div class="shsn-acts"><button type="button" class="shsn-cancel" data-shsn-cancel>Cancel</button><button type="button" class="shsn-send" data-shsn-send${st.ready ? '' : ' disabled'}>Send</button></div>
    </div>`;
  }
  // st: { app, target, name, detail, net, text, as, pre, told (Messenger's preview set pre), ready, rid, from }
  function openSend(share, payload, from, person, words) {
    const plan = sendPlan(payload, from);
    const st = { app: SEND_APP, target: person.id, name: person.name, detail: person.detail || '', net: person.detail || 'Messenger',
      text: words ?? plan.text, as: plan.as, pre: guessPre(person.nets || person.detail, plan.as), ready: false, rid: rid(), from, payload };
    if (!st.text) return false;
    dropLayer();
    const el = layerEl('wos-share-send', 'Send to ' + st.name, sendHtml(st), e => {
      if (e.target.closest('[data-shsn-cancel]')) { dropLayer(); return; }
      const b = e.target.closest('[data-shsn-send]');
      if (b && !b.disabled && e.isTrusted) send(st, share); // only the owner's own tap: never a script's click
    });
    const me = layer = { el, kind: 'send', st, stop: keyboardSafe(el) };
    if (document.documentElement?.dataset?.shell === 'desktop') el.querySelector?.('[data-shsn-text]')?.focus({ preventScroll: true });
    // Messenger says which network this chat is on and exactly what goes out; it sends nothing (no request id).
    void callSend({ chat_id: st.target, text: st.text, preview: true, ...(st.as ? { as_agent: st.as } : {}) }, 8000).then(r => {
      // A Messenger that ignored `preview` (wizard-messenger#889) has already sent it: say Sent, never send a second
      // copy (even after Cancel: it went). Any other answer but a preview leaves the sheet's own guess, below.
      if (r.ok && (r.j.state === 'sent' || r.j.state === 'queued')) {
        try { console.warn('[share] Messenger sent on the preview call (it ignored preview); not sending again'); } catch (_) {}
        if (layer === me) { dropLayer(); if (share && open === share) close('shared'); }
        sentTo(st); return;
      }
      if (layer !== me) return;
      if (noRoute(r)) { // an older Messenger: today's handoff, with any words the owner already edited here
        const head = /^From [^\n]{1,80}:\n\n/.exec(String(payload.text || ''))?.[0] || '', words = typed(me);
        countShare(SEND_APP, { id: st.target, name: st.name, detail: st.detail });
        handoff(share, words && words !== st.text ? { text: head + words, ...(payload.title ? { title: payload.title } : {}) } : payload, st.target); return;
      }
      if (r.ok && r.j.state === 'preview' && typeof r.j.text === 'string') {
        const out = r.j.text.replace(/\r\n?/g, '\n');
        st.pre = out.endsWith(st.text) ? out.slice(0, out.length - st.text.length) : ''; st.told = true; // Messenger adds it
        if (typeof r.j.network_label === 'string' && r.j.network_label) st.net = clean(r.j.network_label, 40);
      }
      st.ready = true; paintSend(me);
    });
    return true;
  }
  function paintSend(l) {
    const st = l.st, q = s => l.el.querySelector?.(s);
    const pre = q('[data-shsn-pre]'); if (pre) { pre.textContent = st.pre.trim(); pre.hidden = !st.pre; }
    const net = q('[data-shsn-net]'); if (net) net.textContent = st.net;
    const b = q('[data-shsn-send]'); if (b) b.disabled = !st.ready;
  }
  const typed = l => String(l?.el?.querySelector?.('[data-shsn-text]')?.value ?? l?.st?.text ?? '').replace(/\r\n?/g, '\n').trim();
  function send(st, share) {
    const words = typed(layer);
    if (!words) return;
    st.text = words;
    dropLayer(); if (share && open === share) close('shared'); // the owner stays on his chat
    void post(st);
  }
  // Messenger sends in the background; the request id makes a repeated tap one message.
  async function post(st) {
    showBar(st, 'sending');
    // Messenger's own preview: it adds the From line itself. Otherwise the From line the sheet showed is part of the
    // words and the agent field goes only where no line was shown (a Wizard chat, labelled by Messenger).
    const own = !st.told && !!st.pre;
    const r = await callSend({ chat_id: st.target, text: own ? st.pre + st.text : st.text, request_id: st.rid, ...(st.as && !own ? { as_agent: st.as } : {}) }, 30000);
    if (r.ok && (r.j.state === 'sent' || r.j.state === 'queued')) sentTo(st);
    else if (lockedRes(r)) showBar(st, 'locked');
    else showBar(st, r.timeout ? 'unsure' : 'failed');
  }
  function sentTo(st) { countShare(SEND_APP, { id: st.target, name: st.name, detail: st.detail }); showBar(st, 'sent'); }
  const BAR = {
    sending: n => [`Sending to ${n}…`, []],
    sent: n => [`Sent to ${n}`, [['open', 'Open chat'], ['dismiss', 'Dismiss']]],
    failed: n => [`Couldn’t send to ${n}`, [['stage', 'Open chat'], ['dismiss', 'Dismiss']]],
    unsure: n => [`Couldn’t confirm it reached ${n}`, [['open', 'Open chat'], ['dismiss', 'Dismiss']]],
    locked: () => ['Messenger is locked', [['unlock', 'Unlock'], ['dismiss', 'Dismiss']]],
    unlocked: n => [`Unlocked Messenger? Send to ${n}`, [['again', 'Send'], ['dismiss', 'Dismiss']]],
    choose: () => ['Messenger open? Choose who to send to', [['choose', 'Choose'], ['dismiss', 'Dismiss']]],
  };
  function dropBar() { if (!bar) return; const b = bar; bar = null; b.timer?.clear?.(); clearTimeout(b.t); b.el.classList.remove('on'); setTimeout(() => b.el.remove(), 160); }
  function chatPath(st) { return appBase(st.app) + (/^[A-Za-z0-9_-]{1,64}$/.test(st.target) ? '#chat=' + st.target : ''); }
  function showBar(st, state) {
    dropBar();
    const [msg, acts] = BAR[state](esc(st.name));
    const el = document.createElement('div');
    el.className = 'wos-sent-bar'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.dataset.state = state;
    el.innerHTML = `<span class="wsb-t">${msg}</span>${acts.map(([a, t]) => `<button type="button" class="wsb-b${a === 'dismiss' ? ' wsb-x' : ''}" data-wsb="${a}">${t}</button>`).join('')}`;
    // Above the chat's composer when one shows, else the bottom of the screen; no scrim, nothing else is blocked.
    try {
      const box = st.from?.wid ? document.querySelector(`[data-chats="${CSS.escape(st.from.wid)}"] .ch-compose`) : null, r = box?.getBoundingClientRect?.();
      if (r && r.height > 0 && r.top > 80) el.style.bottom = Math.round(innerHeight - r.top + 8) + 'px';
    } catch (_) {}
    const me = bar = { el };
    let drag = null;
    el.addEventListener('click', e => {
      const b = e.target.closest?.('[data-wsb]'); if (!b || bar !== me || drag?.()) return;
      const a = b.dataset.wsb;
      if (a === 'dismiss') return dropBar();
      if (a === 'open') { dropBar(); if (!window.WizOpenApp?.(st.app, chatPath(st))) window.WizOpenApp?.(st.app); return; }
      if (a === 'stage') { dropBar(); deliver(st.app, { text: st.pre + st.text }, st.target); return; } // nothing lost: in that chat's composer
      if (a === 'unlock') { window.WizOpenApp?.(st.app); showBar(st, 'unlocked'); return; }
      if (a === 'choose') { dropBar(); openPick(null, st.payload, st.from); return; }
      if (a === 'again' && e.isTrusted) void post(st); // after unlocking: his one more tap of Send, same approved words
    });
    document.body.appendChild(el);
    const swipe = window.WizCore?.swipeAway;
    if (typeof swipe === 'function') drag = swipe(el, { y: 'down', onDismiss: dropBar, onHold: on => me.timer?.hold?.(on) });
    if (state === 'sent') {
      if (typeof swipe?.timer === 'function') { me.timer = swipe.timer(); me.timer.set(() => bar === me && dropBar(), SENT_MS); }
      else me.t = setTimeout(() => bar === me && dropBar(), SENT_MS);
    }
    requestAnimationFrame(() => el.classList.add('on'));
  }
  // Resolves with the receipt contract: shared | copied | cancelled | unsupported.
  function show(payload, native) {
    payload = itemPayload(payload);
    if (!payload) return Promise.resolve('unsupported');
    void readBox();
    const kind = payload.kind, from = origin(), agents = agentsFor(kind, from);
    if (!wants(kind) && !agents.length) return native();
    if (open) close('cancelled');
    dropLayer();
    return new Promise(resolve => {
      const thumbnail = kind === 'image' ? URL.createObjectURL(payload.file) : null;
      const drawn = people(kind); // a tap means the person drawn here, however the ranking moves while the sheet is open
      const el = render(payload, kind, thumbnail, agents, drawn);
      const me = open = { el, resolve, native, thumbnail };
      // Only a fresh gesture may act on a just-opened sheet. A timeout both let
      // slow long-press releases through and discarded quick intentional taps.
      let armed = false;
      el.addEventListener('pointerdown', () => { armed = true; });
      el.addEventListener('pointercancel', () => { armed = false; });
      el.addEventListener('click', e => {
        if (open !== me || (!armed && e.detail !== 0)) return; // a fading sheet never acts on a newer one
        armed = false;
        if (!e.target.closest('.shs-b')) return close('cancelled');
        if (e.target.closest('[data-shs-other]')) { open = null; dismiss(me); Promise.resolve().then(() => me.native()).then(me.resolve, () => me.resolve('unsupported')); return; }
        const ag = e.target.closest('[data-shs-agent]');
        if (ag) {
          if (ag.disabled) return;
          const id = ag.dataset.shsAgent; remember('agent:' + id);
          open = null; dismiss(me);
          toAgent(id, payload).then(done => me.resolve(done ? 'shared' : 'unsupported'), () => me.resolve('unsupported'));
          return;
        }
        const b = e.target.closest('[data-shs-app]'); if (!b) return;
        const appId = b.dataset.shsApp, target = b.dataset.shsTarget || null;
        // Text and links to a Messenger person go through the send sheet, over this one.
        const person = target && drawn.find(p => p.appId === appId && p.id === target);
        if (canSend(appId, kind)) {
          if (person ? openSend(me, payload, from, person) : !target && openPick(me, payload, from)) return;
        }
        if (person) countShare(appId, person); else remember(appId);
        close(deliver(appId, payload, target) ? 'shared' : 'unsupported');
      });
      document.body.appendChild(el);
      requestAnimationFrame(() => el.classList.add('on'));
      el.querySelector('button')?.focus({ preventScroll: true });
    });
  }
  // Back / Escape: the sheet sits above everything it was opened from.
  // The send sheet unwinds first (one layer per Back), then the share sheet.
  const back = () => (dropLayer() ? 'share-send' : close('cancelled') ? 'share-sheet' : null);
  const claimed = !!window.WizAppServices?.claimShare?.(Object.freeze({ register, setTargets, pending, ack, deliver, place }));
  if (!claimed) console.warn('WosShareSheet: app services already claimed; apps cannot receive shares');
  window.WosShareSheet = Object.freeze({ show, wants: kind => wants(kind), prime: () => { void readBox(); }, back, isOpen: () => !!open || !!layer, handoffs: () => handoffs,
    _state: () => ({ receivers, recent, pending: pendingItems.map(x => ({ id: x.id, appId: x.appId, target: x.target })) }),
    _people: kind => people(kind).map(p => p.id),
    _agents: (kind, from) => agentsFor(kind, { chat: false, agent: '', private: false, incognito: false, ...(from || {}) }).map(a => a.id), _quote: p => quoteOf(p),
    _sendPlan: (p, from) => sendPlan(p, from), _layer: () => layer?.kind || '' });
})();
