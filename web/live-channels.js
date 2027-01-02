/* Wizard UX live data › the channel store, channel reads, channel daily and the agent inbox
 * stores (wizard-ux issues 1261, 1469, 1569; wizard-agent-service issue 471). Moved verbatim out of live.js (wizard-ux issue 1665: split the giant front-end
 * files, no behaviour change). live.js calls this once, where the code used to be, with the closure names it reads,
 * and keeps the names it returns under their old names. Loaded just before live.js everywhere that loads it. The
 * body below keeps live.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.liveParts = window.WizCore.liveParts || {};
window.WizCore.liveParts.channels = function () {
  /* ---- channel store (wizard-ux issue 1261) ----
   * Chats channels on the Agent Service's own store (wizard-agent-service docs/chats-channels.md, its
   * WIZARD_CHANNEL_STORE switch, issue 440 phase 2): the channel list with the shared sort, pins and archive, the
   * atomic thread move, and one channel's own feed (view=list&channel=). Channels are on for everyone (wizard-ux
   * issue 1258). A 404 (store off, or an older service) means Spaces: Chats stays on
   * ui-preferences as in phase 1 and asks again every few minutes. The last list read is kept on this device, so an
   * offline reload stays on the store. Edits show at once (applied to the kept list), are sent one at a time, and are
   * followed by a fresh read; a read that started before a later edit is dropped, so a slow answer never undoes a tap.
   * Membership is keyed by the thread's agent plus its id ('hermes' = main), as the store keys it. */
  const CHANNELS_URL = '/wizard/v1/channels', CHANNEL_MEMBERSHIP_URL = '/wizard/v1/channels/membership', CHANNELS_CACHE = 'wos.chats.channels.v1';
  // Automatic tags (wizard-agent-service issue 702, on for everyone; switch wizard/auto-tags removed): on a box with them
  // (`autoTags: true` on the list) each channel has a covers list, read and replaced through GET/PUT covers.
  const CHANNEL_COVERS_URL = '/wizard/v1/channels/covers';
  function channelStore({ req, emit, normalize = r => r, onRow = r => r, onError = () => {}, now = () => Date.now(), storage = null, every = 30e3, offEvery = 5 * 60e3, feedMax = 200, moveKeep = 120e3 } = {}) {
    const span = ms => (globalThis.WosPoll?.changes?.live?.() ? Math.max(ms, 300e3) : ms); // wizard-ux issue 2332
    const ID = /^[a-z0-9-]{1,48}$/, AGENT = /^[a-z0-9][a-z0-9-]{0,47}$/, SID = /^[A-Za-z0-9._:-]{1,180}$/;
    const agentKey = a => a && AGENT.test(a) ? a : 'hermes';
    const valid = c => !!c && typeof c.id === 'string' && ID.test(c.id) && typeof c.name === 'string' && typeof c.agent === 'string' && AGENT.test(c.agent);
    const one = c => ({ id: c.id, agent: c.agent, name: c.name.slice(0, 60), order: Number(c.order) || 0, createdAt: typeof c.createdAt === 'string' ? c.createdAt : '', archived: !!c.archived,
      ...(c.archived ? { archivedAt: typeof c.archivedAt === 'string' ? c.archivedAt : '' } : {}), pinned: !!c.pinned, ...(c.pinned ? { pinOrder: Number.isFinite(c.pinOrder) ? c.pinOrder : 0 } : {}),
      ...(c.kind === 'alerts' ? { kind: 'alerts' } : c.kind === 'daily' ? { kind: 'daily', dayStartsAt: typeof c.dayStartsAt === 'string' ? c.dayStartsAt.slice(0, 5) : '05:00' } : {}), count: Number(c.count) || 0,
      // Projects (wizard-ux issue 3201): the project's note and its coordinator chat, when the box has them.
      ...(typeof c.note === 'string' && c.note ? { note: c.note.slice(0, 4000) } : {}), ...(typeof c.coordinator === 'string' && SID.test(c.coordinator) ? { coordinator: c.coordinator } : {}) });
    const clean = d => d && typeof d === 'object' && Array.isArray(d.channels) ? { sort: d.sort === 'za' ? 'za' : 'az', channels: d.channels.filter(valid).map(one), ...(d.tags === true ? { tags: true } : {}), ...(d.autoTags === true ? { autoTags: true } : {}) } : null;
    const store = storage || (() => { try { return globalThis.localStorage || null; } catch (_) { return null; } })();
    let doc = null; try { doc = clean(JSON.parse(store?.getItem(CHANNELS_CACHE) || 'null')); } catch (_) {}
    let rev = doc ? 1 : 0, off = false, readAt = 0, reading = null, edits = 0, pending = 0, writes = Promise.resolve();
    const MOVES = new Map(), FEEDS = new Map();
    const bump = () => { rev++; try { emit(); } catch (_) {} };
    const keep = d => { doc = d; try { if (d) store?.setItem(CHANNELS_CACHE, JSON.stringify(d)); else store?.removeItem?.(CHANNELS_CACHE); } catch (_) {} bump(); };
    function pull() {
      if (reading) return reading;
      const at = edits; readAt = now();
      reading = (async () => {
        try {
          const d = clean(await (await req(CHANNELS_URL, { cache: 'no-store' })).json());
          off = false;
          if (!d || pending || at !== edits) return; // an edit made since this read began is newer than its answer
          if (JSON.stringify(d) !== JSON.stringify(doc)) keep(d);
        } catch (e) {
          if (e?.status === 404) { const had = !!doc || !off; off = true; MOVES.clear(); FEEDS.clear(); if (had) keep(null); }
          // Offline or busy: the list this device last read stays.
        } finally { reading = null; }
      })();
      return reading;
    }
    // The store as Chats shows it, or null (unknown yet, store off, older service). Reading it keeps it fresh.
    function state() {
      if (!reading && now() - readAt >= span(off ? offEvery : every)) pull();
      return off || !doc ? null : { rev, sort: doc.sort, channels: doc.channels, ...(doc.tags ? { tags: true } : {}), ...(doc.autoTags ? { autoTags: true } : {}) };
    }
    // Sent in order; after the last one settles the list is read again (also after a refusal, to show the box's own).
    function send(url, method, body, { quiet = false } = {}) {
      pending++; edits++;
      const p = writes.then(async () => {
        try { const r = await req(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch (_) {} return { ok: true, body: j }; }
        catch (e) { return { ok: false, status: e?.status || 0 }; }
        finally { pending--; }
      });
      writes = p.then(() => {}, () => {});
      // A read already running began before this edit: read again once it is done.
      p.then(r => { if (!r.ok && !quiet) onError(r); if (pending) return; const again = () => { readAt = 0; pull(); }; if (reading) reading.then(again); else again(); });
      return p;
    }
    // (the list's own flags, tags and autoTags, stay: an edit dropped them until the next read, issue 3201)
    function edit(fn) { if (!doc) return false; const d = { ...doc, channels: doc.channels.map(c => ({ ...c })) }; fn(d); doc = d; edits++; bump(); return true; }
    const nowIso = () => new Date(now()).toISOString();
    // Same rules as the store (channel-store.mjs update/reorder/setSort): one of {sort} | {id, name?, archived?, pinned?}
    // | {order:[ids]} | {pinOrder:[ids]}. Pinning appends to that agent's pin order.
    function patch(body, opts) {
      if (!doc || !body || typeof body !== 'object') return Promise.resolve({ ok: false, status: 0 });
      edit(d => {
        if (body.sort === 'az' || body.sort === 'za') { d.sort = body.sort; return; }
        const ids = Array.isArray(body.order) ? body.order : Array.isArray(body.pinOrder) ? body.pinOrder : null;
        if (ids) {
          const pin = Array.isArray(body.pinOrder), mine = d.channels.filter(c => ids.includes(c.id)), agent = mine[0]?.agent;
          const rest = d.channels.filter(c => c.agent === agent && !ids.includes(c.id) && (!pin || c.pinned)).sort((a, b) => pin ? a.pinOrder - b.pinOrder : a.order - b.order);
          ids.map(id => mine.find(c => c.id === id)).filter(Boolean).concat(rest).forEach((c, i) => { if (pin) { c.pinned = true; c.pinOrder = i; } else c.order = i; });
          return;
        }
        const c = d.channels.find(x => x.id === body.id); if (!c) return;
        if (typeof body.name === 'string') c.name = body.name.trim();
        if (typeof body.archived === 'boolean' && body.archived !== c.archived) { c.archived = body.archived; if (body.archived) c.archivedAt = nowIso(); else delete c.archivedAt; }
        if (body.pinned === true && !c.pinned) { c.pinned = true; c.pinOrder = d.channels.filter(x => x.agent === c.agent && x.pinned && x !== c).reduce((m, x) => Math.max(m, x.pinOrder), -1) + 1; }
        if (body.pinned === false && c.pinned) { c.pinned = false; delete c.pinOrder; }
        if (typeof body.note === 'string') { if (body.note.trim()) c.note = body.note.trim(); else delete c.note; }
      });
      return send(CHANNELS_URL, 'PATCH', body, opts);
    }
    // A project's note changed from the box's current text (`change(note)` -> the new one, null = leave it), so an edit
    // another device saved is kept (wizard-ux issue 3317): the box refuses an edit of a text changed since (409) and this
    // reads it and tries again. Shown once the box has it, never before: offline nothing is changed here either. An older
    // box does not know `noteWas` (400): it gets the plain edit.
    async function editNote(id, change) {
      let r = { ok: false, status: 0 };
      for (let i = 0, plain = false; i < 6; i++) {
        await writes;
        let c = null; try { c = clean(await (await req(CHANNELS_URL, { cache: 'no-store' })).json())?.channels.find(x => x.id === id); } catch (e) { return { ok: false, status: e?.status || 0 }; }
        if (!c) return { ok: false, status: 404 };
        const was = c.note || '', note = change(was); if (note === null) return { ok: false, status: 409, changed: true };
        r = await send(CHANNELS_URL, 'PATCH', { id, note, ...(plain ? {} : { noteWas: was }) }, { quiet: true });
        if (r.ok) edit(d => { const x = d.channels.find(y => y.id === id); if (x) { if (note) x.note = note; else delete x.note; } });
        if (r.status === 400 && !plain) plain = true; else if (r.status !== 409) break;
      }
      return r;
    }
    /* Projects (wizard-ux issue 3201, switch wizard/projects): the project's coordinator chat. The first open claims a
     * new id on the box, which keeps the first claim when two devices open the project at once (both then open the
     * same chat); the winner then makes that empty chat of the project's agent and files it. '' when it can't be made (offline, older box).
     * Filing is the last step: a claimed chat the box says is not in the project was cut off on the way (wizard-ux issue
     * 3317), so its making is finished here, with the same id. Asked once per page and project. */
    const MADE = new Set();
    async function makeCoordinator(id, ag, sid) {
      if (!await makeChat(id, ag, sid)) return '';
      MADE.add(id); return sid;
    }
    // An empty chat of the channel's agent, filed in that channel; its id, or '' when it can't be made.
    async function makeChat(id, ag, sid, route = null) {
      try { await req('/wizard/hermes/api/sessions' + (ag !== 'hermes' ? `?agent=${encodeURIComponent(ag)}` : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'wizard-mobile', id: sid, ...(route || {}), ...(ag !== 'hermes' ? { agent: ag } : {}) }) }); } catch (e) { if (e?.status !== 409) return ''; } // (409: it is there already)
      return (await move(sid, id, ag)).ok ? sid : '';
    }
    const newId = () => { const uuid = globalThis.crypto?.randomUUID?.(); return uuid ? `wizard_${now()}_${uuid.replaceAll('-', '').slice(0, 12)}` : ''; };
    // A new chat of project `id` (wizard-ux issue 3317): `sid` = one made before and never written in, made sure of again.
    async function chat(id, sid = '', route = null) {
      const c = doc?.channels.find(x => x.id === id), to = c && !c.kind ? sid || newId() : '';
      return to ? makeChat(id, agentKey(c.agent), to, route) : '';
    }
    async function coordinator(id) {
      const c = doc?.channels.find(x => x.id === id); if (!c || c.kind) return '';
      const ag = agentKey(c.agent);
      if (c.coordinator) {
        if (MADE.has(id)) return c.coordinator;
        let at = null; try { at = await (await req(`/wizard/v1/channels/tags?sessionId=${encodeURIComponent(c.coordinator)}&agent=${encodeURIComponent(ag)}`, { cache: 'no-store' })).json(); } catch (_) { return c.coordinator; } // (offline or an older box: as it is)
        if (!Array.isArray(at?.tags) || at.channel === id || at.tags.includes(id)) { MADE.add(id); return c.coordinator; }
        return makeCoordinator(id, ag, c.coordinator);
      }
      const sid = newId(); if (!sid) return '';
      // Claim first: a device that loses the race (or a box that keeps no coordinator) makes no empty chat of its own.
      const r = await send(CHANNELS_URL, 'PATCH', { id, claimCoordinator: sid });
      const got = r.ok && typeof r.body?.coordinator === 'string' && SID.test(r.body.coordinator) ? r.body.coordinator : '';
      if (!got) return '';
      edit(d => { const x = d.channels.find(y => y.id === id); if (x) x.coordinator = got; });
      if (got !== sid) return got;
      return makeCoordinator(id, ag, sid);
    }
    // A new channel needs the box's id: it shows once the box answers (null = not made).
    async function create(name, agent = '') {
      const r = await send(CHANNELS_URL, 'POST', { name, ...(agentKey(agent) !== 'hermes' ? { agent: agentKey(agent) } : {}) });
      const c = r.ok && valid(r.body) ? one(r.body) : null;
      if (c && doc && !doc.channels.some(x => x.id === c.id)) edit(d => { d.channels.push(c); });
      return c;
    }
    // The atomic move (PUT membership): into channelId, out of that agent's other channel; null unfiles. Shown at once
    // and kept over list reads for a while, so a list read before the move landed never moves the chat back.
    function move(sessionId, channelId, agent = '') {
      const k = agentKey(agent) + '|' + sessionId, mark = { to: channelId || '', at: now() };
      MOVES.set(k, mark); bump();
      return send(CHANNEL_MEMBERSHIP_URL, 'PUT', { sessionId, channelId: channelId || null, agent: agentKey(agent) }).then(r => {
        if (!r.ok && MOVES.get(k) === mark) { MOVES.delete(k); bump(); }
        return r;
      });
    }
    function moves() { const t = now(), out = []; for (const [k, m] of MOVES) { if (t - m.at > moveKeep) MOVES.delete(k); else out.push([k, m.to]); } return out; }
    // Auto tags on: a channel's covers ({covers, learned, not}) or null (switch off, older box, offline).
    async function covers(id) {
      if (off || !doc?.autoTags || !ID.test(id)) return null;
      try { const d = await (await req(`${CHANNEL_COVERS_URL}?id=${encodeURIComponent(id)}`, { cache: 'no-store' })).json(); return d && Array.isArray(d.covers) ? { covers: d.covers.filter(x => typeof x === 'string'), learned: Array.isArray(d.learned) ? d.learned.filter(x => typeof x === 'string') : [], not: Array.isArray(d.not) ? d.not.filter(x => typeof x === 'string') : [] } : null; }
      catch (_) { return null; }
    }
    // The owner's edit as one entry at a time (removals, then additions), from the list this device showed to the list
    // he saved, so another device's edit made meanwhile is kept (an item operation, never this device's whole list).
    // -> {ok, body}: ok when every entry landed; body is the box's list after the last one.
    async function editCovers(id, before, after) {
      if (!ID.test(id) || !Array.isArray(before) || !Array.isArray(after)) return { ok: false, status: 400 };
      const k = x => String(x).toLowerCase(), had = new Set(before.map(k)), keep = new Set(after.map(k));
      const ops = [...before.filter(x => !keep.has(k(x))).map(x => ({ remove: x })), ...after.filter(x => !had.has(k(x))).map(x => ({ add: x }))];
      let last = { ok: true, body: null };
      for (const op of ops) { const r = await send(CHANNEL_COVERS_URL, 'PUT', { id, ...op }); if (!r.ok) return r; last = r; }
      return last;
    }
    /* One channel's threads (view=list&channel=<id>, oldest first) on its agent's route: the newest feedMax of them,
     * read once per open and every `every` while shown. A 404 means the channel is gone: the list is read again. */
    function feed(id, agent = '') {
      if (off || !doc || !ID.test(id)) return null;
      let f = FEEDS.get(id);
      if (!f || f.agent !== agentKey(agent)) { f = { id, agent: agentKey(agent), rows: [], at: 0, busy: false, gone: false, ok: false }; FEEDS.set(id, f); while (FEEDS.size > 8) FEEDS.delete(FEEDS.keys().next().value); }
      if (!f.busy && now() - f.at >= span(every)) readFeed(f);
      return f;
    }
    async function readFeed(f) {
      f.busy = true; f.at = now();
      const a = f.agent !== 'hermes' ? `&agent=${encodeURIComponent(f.agent)}` : '';
      const page = async (offset, snapshot) => (await req(`/wizard/hermes/api/sessions?view=list&channel=${encodeURIComponent(f.id)}&limit=100&offset=${offset}&include_children=false${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ''}${a}`, { cache: 'no-store' })).json();
      try {
        for (let tries = 0; ; tries++) {
          try {
            const first = await page(0, ''), total = Number(first.channel_total ?? 0), snapshot = typeof first.snapshot === 'string' ? first.snapshot : '';
            let raw = (first.data || []).slice(), offset = raw.length, more = first.has_more === true;
            if (more && total > feedMax) { raw = []; offset = total - feedMax; }
            for (let n = 0; more && n < Math.ceil(feedMax / 100) + 1; n++) {
              const p = await page(offset, snapshot), rows = p.data || [];
              raw.push(...rows); offset += rows.length; more = p.has_more === true && rows.length > 0;
            }
            // Tags on: a tag's feed also lists chats whose primary tag is another one (`tags` holds every tag).
            f.rows = raw.map(r => { const s = normalize(r); if (!s) return null; if (f.agent !== 'hermes') s.agent = f.agent; if (!s.channel) s.channel = f.id; return onRow(s, f.agent === 'hermes' ? '' : f.agent); }).filter(s => s && (s.channel === f.id || (Array.isArray(s.tags) && s.tags.includes(f.id)))).slice(-feedMax);
            f.ok = true; f.gone = false;
            break;
          } catch (e) { if (e?.status === 409 && tries < 1) continue; throw e; }
        }
      } catch (e) {
        if (e?.status === 404) { f.gone = true; f.rows = []; readAt = 0; pull(); }
        // Offline: the rows last read stay.
      } finally { f.busy = false; bump(); }
    }
    const rows = () => [...FEEDS.values()].flatMap(f => f.rows);
    // A feed row by id ('' = any agent, main first), for a post opened from the feed outside the live list.
    function find(id, agent) {
      const list = rows().filter(s => s.id === id);
      if (agent === undefined) return list.find(s => !s.agent) || list[0] || null;
      return list.find(s => agentKey(s.agent) === agentKey(agent)) || null;
    }
    // A window coming back to the front reads again at once (another device may have pinned or sorted meanwhile).
    const fresh = () => { readAt = 0; for (const f of FEEDS.values()) f.at = 0; };
    return { state, pull, patch, create, move, moves, covers, editCovers, editNote, coordinator, chat, feed, rows, find, fresh, get off() { return off; } };
  }
  /* ---- end channel store ---- */
  /* ---- channel reads (wizard-agent-service issue 471) ----
   * Each channel's read watermark on the box (GET/PUT /wizard/v1/channels/read, the Agent Service's
   * WIZARD_CHANNEL_READ_SYNC switch), so reading a channel to the bottom on one device clears it on the owner's others.
   * Channels are on for everyone (wizard-ux issue 1258). marks() is the box's marks (key -> ms) or
   * null (unknown yet, turned off on the box, older service: the device's own marks stay the only ones; asked again
   * every few minutes). The box keeps every mark forward only, and so does this copy: a read that answers late never
   * moves a mark back. */
  const CHANNEL_READS_URL = '/wizard/v1/channels/read';
  function channelReads({ req, emit, now = () => Date.now(), every = 30e3, offEvery = 5 * 60e3 } = {}) {
    const span = ms => (globalThis.WosPoll?.changes?.live?.() ? Math.max(ms, 300e3) : ms); // wizard-ux issue 2332
    const KEY = /^(?:general(?:\|[a-z0-9][a-z0-9-]{0,47})?|[a-z0-9][a-z0-9-]{0,47}\|[a-z0-9-]{1,48})$/;
    let doc = null, off = false, readAt = 0, reading = null;
    // Newer of each mark; true when something moved.
    function merge(at) {
      if (!at || typeof at !== 'object') return false;
      let moved = false; doc = doc || {};
      for (const [k, t] of Object.entries(at)) if (KEY.test(k) && Number.isFinite(t) && !(doc[k] >= t)) { doc[k] = t; moved = true; }
      return moved;
    }
    const tell = moved => { if (moved) { try { emit(); } catch (_) {} } };
    function pull() {
      if (reading) return reading;
      readAt = now();
      reading = (async () => {
        try { const j = await (await req(CHANNEL_READS_URL, { cache: 'no-store' })).json(); const was = !doc; off = false; tell(merge(j && j.at) || was); }
        catch (e) { if (e?.status === 404) { const had = !!doc; off = true; doc = null; tell(had); } }
        finally { reading = null; }
      })();
      return reading;
    }
    function marks() {
      if (!reading && now() - readAt >= span(off ? offEvery : every)) pull();
      return off ? null : doc;
    }
    // Sends this device's newer marks (the caller already waits a couple of seconds between writes).
    async function push(at) {
      const body = {}; for (const [k, t] of Object.entries(at || {})) if (KEY.test(k) && Number.isFinite(t)) body[k] = Math.floor(t);
      const keys = Object.keys(body).slice(0, 300); if (!keys.length || off) return false;
      try {
        const r = await req(CHANNEL_READS_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at: Object.fromEntries(keys.map(k => [k, body[k]])) }) });
        let j = null; try { j = await r.json(); } catch (_) {}
        tell(merge(j && j.at)); return true;
      } catch (e) { if (e?.status === 404) { off = true; doc = null; } return false; }
    }
    const fresh = () => { readAt = 0; };
    return { marks, pull, push, fresh, get off() { return off; } };
  }
  /* ---- end channel reads ---- */
  /* ---- channel daily (wizard-ux issue 1469) ----
   * The Daily channel's days (wizard-agent-service issue 527, docs/chats-channels.md, Daily channel): one real thread
   * per day in a channel of kind 'daily'. read(id) is GET /wizard/v1/channels/<id>/days (newest first, 14 a page;
   * `today` = today's thread id or null before the first post after the day boundary); more(id) reads the next older
   * page; today(id) is POST /wizard/v1/channels/<id>/today, which names today's thread and makes it at the first send of
   * the day (racing sends get the same one), so the box alone decides where the day starts. state(id) is the days this
   * device knows (kept on the device, so an offline reload still opens Daily) and reads again every `every`. */
  const CHANNEL_DAILY_CACHE = 'wos.chats.daily.v1';
  function channelDaily({ req, emit, ticks = () => 0, now = () => Date.now(), storage = null, every = 60e3, keepMax = 60 } = {}) {
    // A poll that read what the store already holds emits nothing (wizard-ux issue 2331: every 15-30 s these reads
    // repainted the whole shell and woke the orb). True when the store's own fields moved during the read, or anything
    // else repainted meanwhile (ticks: the live list's emit count), so a repaint is never skipped for a change.
    const quietRead = (fields, ticks) => { const sig = () => { try { return JSON.stringify(fields()); } catch (_) { return null; } }, was = sig(), t = ticks(); return () => { const now = sig(); return was === null || now === null || now !== was || ticks() !== t; }; };
    const span = ms => (globalThis.WosPoll?.changes?.live?.() ? Math.max(ms, 300e3) : ms); // wizard-ux issue 2332
    const ID = /^[a-z0-9-]{1,48}$/, DAYRX = /^\d{4}-\d{2}-\d{2}$/, SID = /^[A-Za-z0-9_.:-]{1,200}$/;
    const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    const day = d => d && typeof d === 'object' && DAYRX.test(d.day) && typeof d.sessionId === 'string' && SID.test(d.sessionId)
      ? { day: d.day, sessionId: d.sessionId, title: str(d.title, 200), opener: str(d.opener, 200), count: Math.max(0, Number(d.count) || 0), lastAt: str(d.lastAt, 40) } : null;
    const store = storage || (() => { try { return globalThis.localStorage || null; } catch (_) { return null; } })();
    const S = new Map();
    let kept = {}; try { const v = JSON.parse(store?.getItem(CHANNEL_DAILY_CACHE) || 'null'); if (v && typeof v === 'object' && !Array.isArray(v)) kept = v; } catch (_) {}
    const tell = () => { try { emit(); } catch (_) {} };
    const save = () => {
      const out = {}; for (const [id, s] of S) if (s.days.length) out[id] = { today: s.today, days: s.days.slice(0, keepMax), end: s.end && s.days.length <= keepMax };
      try { store?.setItem(CHANNEL_DAILY_CACHE, JSON.stringify(out)); } catch (_) {}
    };
    function entry(id) {
      let s = S.get(id); if (s) return s;
      const k = kept[id] && typeof kept[id] === 'object' ? kept[id] : null, days = Array.isArray(k?.days) ? k.days.map(day).filter(Boolean) : [];
      s = { id, today: typeof k?.today === 'string' && SID.test(k.today) ? k.today : null, days, end: k?.end === true, next: null, at: 0, ok: false, busy: null, more: null, gone: false };
      s.next = !s.end && days.length ? days[days.length - 1].day : null;
      S.set(id, s); return s;
    }
    // A first page replaces those days (older days already read stay below it, unless the box says there are none);
    // an older page joins below. next = the cursor of the next older page: the oldest day held, while the box has more.
    function merge(s, page, older) {
      const got = (Array.isArray(page.days) ? page.days : []).map(day).filter(Boolean), have = new Set(got.map(d => d.day));
      const more = typeof page.next === 'string' && DAYRX.test(page.next);
      const byDay = (a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0;
      if (older) { s.days = s.days.filter(d => !have.has(d.day)).concat(got).sort(byDay); s.end = !more; }
      else {
        const last = got.length ? got[got.length - 1].day : '', below = more && last ? s.days.filter(d => !have.has(d.day) && d.day < last) : [];
        s.days = got.concat(below).sort(byDay);
        if (!below.length) s.end = !more;
        s.today = typeof page.today === 'string' && SID.test(page.today) ? page.today : null;
      }
      s.next = !s.end && s.days.length ? s.days[s.days.length - 1].day : null;
    }
    function read(id) {
      if (!ID.test(id)) return Promise.resolve(null);
      const s = entry(id); if (s.busy) return s.busy;
      s.at = now();
      const changed = quietRead(() => [s.days, s.today, s.next, s.end, s.ok, s.gone], ticks);
      s.busy = (async () => {
        try { const j = await (await req(`/wizard/v1/channels/${encodeURIComponent(id)}/days`, { cache: 'no-store' })).json(); merge(s, j || {}, false); s.ok = true; s.gone = false; save(); }
        catch (e) { if (e?.status === 404) { s.gone = true; s.days = []; s.today = null; s.next = null; save(); } }
        finally { s.busy = null; if (changed()) tell(); }
        return s;
      })();
      return s.busy;
    }
    function more(id) {
      const s = ID.test(id) ? entry(id) : null; if (!s || !s.next) return Promise.resolve(null);
      if (s.more) return s.more;
      const cursor = s.next;
      s.more = (async () => {
        try { const j = await (await req(`/wizard/v1/channels/${encodeURIComponent(id)}/days?cursor=${encodeURIComponent(cursor)}`, { cache: 'no-store' })).json(); merge(s, j || {}, true); save(); }
        catch (_) { /* offline: the button stays */ }
        finally { s.more = null; tell(); }
        return s;
      })();
      tell();
      return s.more;
    }
    // Today's thread, made by the box if this is the day's first send: { day, sessionId, created } (throws when unreachable).
    async function today(id) {
      if (!ID.test(id)) throw new Error('bad channel');
      const r = await req(`/wizard/v1/channels/${encodeURIComponent(id)}/today`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json(), d = day({ day: j?.day, sessionId: j?.sessionId });
      if (!d) throw new Error('bad answer');
      const s = entry(id), at = s.days.findIndex(x => x.day === d.day);
      if (at >= 0) s.days[at] = { ...s.days[at], sessionId: d.sessionId };
      else s.days = [d].concat(s.days.filter(x => x.day < d.day)).concat(s.days.filter(x => x.day > d.day)).sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0);
      if (s.days[0]?.day === d.day) s.today = d.sessionId;
      save(); tell();
      return { day: d.day, sessionId: d.sessionId, created: j.created === true };
    }
    // What this device knows of a channel's days; reading it keeps it fresh.
    function state(id) {
      if (!ID.test(id)) return null;
      const s = entry(id);
      if (!s.busy && now() - s.at >= span(every)) read(id);
      return s;
    }
    const fresh = () => { for (const s of S.values()) s.at = 0; };
    return { state, read, more, today, fresh };
  }
  /* ---- end channel daily ---- */
  /* ---- agent inbox (wizard-ux issue 1569) ----
   * The box's agent inbox (wizard-agent-service issue 549, docs/agent-inbox.md): one record per background task.
   * state().records are the tasks still working (state running) or gone quiet for 6 h (stale), newest news first, as
   * GET /wizard/v1/agent-inbox?state=running,stale answers; reading state() keeps it fresh every `every`. A 404 (a box with
   * WIZARD_AGENT_INBOX=0, or an older box) is an empty list, asked again after `every`. Chats reads it for the Running
   * view. */
  function agentInbox({ req, emit, ticks = () => 0, now = () => Date.now(), every = 30e3 } = {}) {
    // A poll that read what the store already holds emits nothing (wizard-ux issue 2331: every 15-30 s these reads
    // repainted the whole shell and woke the orb). True when the store's own fields moved during the read, or anything
    // else repainted meanwhile (ticks: the live list's emit count), so a repaint is never skipped for a change.
    const quietRead = (fields, ticks) => { const sig = () => { try { return JSON.stringify(fields()); } catch (_) { return null; } }, was = sig(), t = ticks(); return () => { const now = sig(); return was === null || now === null || now !== was || ticks() !== t; }; };
    const span = ms => (globalThis.WosPoll?.changes?.live?.() ? Math.max(ms, 300e3) : ms); // wizard-ux issue 2332
    const SID = /^[A-Za-z0-9_.:-]{1,200}$/, RID = /^inbox_[a-f0-9]{24}$/, AID = /^[a-z][a-z0-9-]{0,40}$/;
    const str = (v, n) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';
    const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const rec = r => r && typeof r === 'object' && RID.test(r.id) && typeof r.thread_id === 'string' && SID.test(r.thread_id) && (r.state === 'running' || r.state === 'stale')
      ? { id: r.id, agent: typeof r.agent === 'string' && AID.test(r.agent) ? r.agent : 'hermes', thread: r.thread_id, title: str(r.title, 120), update: str(r.last_update, 200), state: r.state, createdAt: num(r.created_at), updatedAt: num(r.updated_at) || num(r.created_at) } : null;
    // privateDefault: the box's private default agent (wizard-agent-service
    // issue 631): its threads move too. '' otherwise (no private default agent, an older box): only main-agent threads, as before.
    const s = { records: [], placed: new Map(), stay: new Set(), privateDefault: '', ok: false, gone: false, at: 0, busy: null };
    const tell = () => { try { emit(); } catch (_) {} };
    let placeSeq = 0; const placeKey = (agent, thread) => `${agent || 'hermes'} ${thread}`;
    function read() {
      if (s.busy) return s.busy;
      s.at = now();
      const changed = quietRead(() => [s.records, [...s.placed], [...s.stay], s.privateDefault, s.ok, s.gone], ticks), started = placeSeq;
      s.busy = (async () => {
        try {
          const j = await (await req('/wizard/v1/agent-inbox?state=running,stale&limit=200', { cache: 'no-store' })).json();
          s.records = (Array.isArray(j?.records) ? j.records : []).map(rec).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
          // Chats he put in Inbox from Sent (humanitylabs-org/wizard-ux#3383). A read that went out before his newest tap keeps the tap.
          if (started === placeSeq) s.placed = new Map((Array.isArray(j?.placed) ? j.placed : []).filter(p => p && SID.test(String(p.thread_id || ''))).map(p => [placeKey(p.agent, p.thread_id), num(p.at)]));
          // The main agent's Daily and Alerts threads (issue 1569 review): Send to inbox is never offered for them.
          s.stay = new Set((Array.isArray(j?.stay) ? j.stay : []).filter(id => typeof id === 'string' && SID.test(id)).slice(0, 1000));
          s.privateDefault = typeof j?.private_default === 'string' && AID.test(j.private_default) && j.private_default !== 'hermes' ? j.private_default : '';
          s.ok = true; s.gone = false;
        } catch (e) { if (e?.status === 404) { s.records = []; s.stay = new Set(); s.privateDefault = ''; s.ok = true; s.gone = true; } }
        finally { s.busy = null; if (changed()) tell(); }
        return s;
      })();
      return s.busy;
    }
    function state() { if (!s.busy && now() - s.at >= span(every)) read(); return s; }
    // One agent's records ('hermes' = the main agent): a view opens a record's thread only in that agent's own Chats.
    const records = agent => state().records.filter(r => r.agent === (agent || 'hermes'));
    const fresh = () => { s.at = 0; al.at = 0; nd.at = 0; bg.at = 0; };
    // Open (wizard-ux issue 1570): POST /wizard/v1/agent-inbox/open lists one main-agent thread an earlier version left
    // hidden; the box answers with its record. The list is asked again right after.
    async function move(kind, thread, extra = {}) {
      if (kind !== 'open' || !SID.test(String(thread || ''))) throw Object.assign(new Error('invalid'), { status: 400 });
      const body = { thread_id: thread };
      // Issue 631: a private default agent's thread names its agent (the box shows it in that agent's own Hermes).
      if (typeof extra.agent === 'string' && extra.agent && extra.agent === s.privateDefault) body.agent = extra.agent;
      const title = str(extra.title, 120), utterance = str(extra.utterance, 600);
      if (title) body.title = title;
      if (utterance) body.utterance = utterance;
      bg.rows = bg.rows.filter(r => r.thread !== thread); // (no longer in the background: search drops it)
      // Each tap is its own write (humanitylabs-org/wizard-ux#2816): the same write again within 10 s would otherwise be
      // answered by core/write-guard.js from the first one, with nothing sent.
      const key = `inbox-${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      try { return await (await req('/wizard/v1/agent-inbox/open', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body) })).json(); }
      finally { fresh(); read(); }
    }
    /* Send to inbox from Sent (humanitylabs-org/wizard-ux#3383): the box keeps that he put this chat in Inbox (POST
     * /wizard/v1/agent-inbox/place { thread_id, agent?, on? }); no turn, no read mark, no write to the chat. Shown on the
     * tap frame, taken back when the box refuses. placedAt(agent, thread): when he did, in ms, 0 when he did not. */
    const placedAt = (agent, thread) => state().placed.get(placeKey(agent, thread)) || 0;
    async function place(thread, on = true, agent = '') {
      if (!SID.test(String(thread || ''))) throw Object.assign(new Error('invalid'), { status: 400 });
      const key = placeKey(agent, thread), was = s.placed.get(key), seq = ++placeSeq;
      const put = at => { const m = new Map(s.placed); if (at) m.set(key, at); else m.delete(key); s.placed = m; tell(); };
      put(on ? Infinity : 0); // (the box's own time once it answers)
      try {
        const body = { thread_id: thread, ...(agent && agent !== 'hermes' ? { agent } : {}), ...(on ? {} : { on: false }) };
        const j = await (await req('/wizard/v1/agent-inbox/place', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `inbox-place-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }, body: JSON.stringify(body) })).json();
        if (on && s.placed.get(key) === Infinity) put(num(j?.placed?.at) || now());
      } catch (e) { if (seq === placeSeq) put(was || 0); throw e; }
      finally { placeSeq++; s.at = 0; read(); }
    }
    // True for a main-agent Daily or Alerts thread, which always stays in Chats.
    const stays = id => state().stay.has(id);
    /* Signal sweep card (wizard-ux issue 1586; box half wizard-agent-service issue 550, docs/agent-inbox.md). card()
     * keeps only the fields the shell draws, checked: the history row's `agent_sweep` and GET .../sweep's `card` go
     * through it alike. answer(): one tap on a token (PATCH <id> {action:'answer', option}; `later` snoozes).
     * yesToAll(): POST <card id>/yes-to-all. sweep(): the newest card with each item's current state. */
    const CID = /^sweep_[a-f0-9]{24}$/, TOK = /^[a-z][a-z0-9-]{0,19}$/, ISTATE = new Set(['running', 'new', 'surfaced', 'answered', 'parked', 'archived', 'stale']);
    const href = v => typeof v === 'string' && /^\/(?![\/\\])\S{0,600}$/.test(v) ? v : '';
    const cnt = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 1e6) : 0; };
    function card(v) {
      if (!v || typeof v !== 'object' || !CID.test(v.id)) return null;
      const w = v.waiting && typeof v.waiting === 'object' ? v.waiting : {}, d = v.done && typeof v.done === 'object' ? v.done : {};
      const box = (x, link) => ({ count: cnt(x?.count), link: href(x?.link) || link });
      const items = (Array.isArray(w.items) ? w.items : []).slice(0, 7).map(i => {
        if (!i || typeof i !== 'object' || !RID.test(i.id)) return null;
        const options = [...new Set((Array.isArray(i.options) ? i.options : []).map(o => typeof o === 'string' ? o : o?.token).filter(t => typeof t === 'string' && TOK.test(t)))].slice(0, 8);
        return { id: i.id, agent: typeof i.agent === 'string' && AID.test(i.agent) ? i.agent : 'hermes', thread: typeof i.thread_id === 'string' && SID.test(i.thread_id) ? i.thread_id : '',
          title: str(i.title, 120), ask: str(i.ask, 300), recommendation: str(i.recommendation, 300), options,
          def: typeof i.default_option === 'string' && options.includes(i.default_option) ? i.default_option : '', confirm: i.confirm === true,
          seen: cnt(i.seen) || 1, state: ISTATE.has(i.state) ? i.state : 'surfaced', answer: typeof i.answer === 'string' && TOK.test(i.answer) ? i.answer : '', link: href(i.link) };
      }).filter(Boolean);
      const rf = v.rules_flag && typeof v.rules_flag === 'object' ? { day: str(v.rules_flag.day, 10), alerts: cnt(v.rules_flag.alerts), cap: cnt(v.rules_flag.cap), link: href(v.rules_flag.link) } : null;
      return { id: v.id, at: num(v.at), thread: typeof v.thread_id === 'string' && SID.test(v.thread_id) ? v.thread_id : '',
        waiting: { items, more: cnt(w.more), link: href(w.link) || '/wizard-os-home/?inbox=waiting' },
        done: { items: (Array.isArray(d.items) ? d.items : []).slice(0, 10).map(i => i && RID.test(i.id) ? { id: i.id, title: str(i.title, 120), link: href(i.link) } : null).filter(Boolean), more: cnt(d.more), link: href(d.link) || '/wizard-os-home/?inbox=done' },
        running: { ...box(v.running, '/wizard-os-home/?inbox=running'), stale: cnt(v.running?.stale) }, later: box(v.later, '/wizard-os-home/?inbox=later'), parked: box(v.parked, '/wizard-os-home/?inbox=parked'),
        missing: cnt(v.missing), rules: rf && rf.alerts ? rf : null,
        yes: { count: cnt(v.yes_to_all?.count), skipped: cnt(v.yes_to_all?.skipped) } };
    }
    const JSON_POST = body => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    async function answer(id, option) {
      if (!RID.test(String(id || '')) || !TOK.test(String(option || ''))) throw Object.assign(new Error('invalid'), { status: 400 });
      return (await req(`/wizard/v1/agent-inbox/${id}`, { method: 'PATCH', ...JSON_POST({ action: 'answer', option }) })).json();
    }
    async function yesToAll(cardId) {
      if (!CID.test(String(cardId || ''))) throw Object.assign(new Error('invalid'), { status: 400 });
      const j = await (await req(`/wizard/v1/agent-inbox/${cardId}/yes-to-all`, { method: 'POST', ...JSON_POST({}) })).json();
      return { answered: Array.isArray(j?.answered) ? j.answered.filter(a => a && RID.test(a.id)).map(a => ({ id: a.id, option: TOK.test(a.option) ? a.option : '' })) : [], card: card(j?.card) };
    }
    async function sweep() { return card((await (await req('/wizard/v1/agent-inbox/sweep', { cache: 'no-store' })).json())?.card); }
    /* Alert rules feedback (wizard-ux issue 1589; box half wizard-agent-service issue 552, docs/agent-inbox.md).
     * alerts(agent): the alert records still new or surfaced (GET ...?kind=alert&state=new,surfaced), kept fresh like
     * the Running list; the day's collapsed "More alerts today" alert carries how many it holds (`extra`). later():
     * the Later and FYI records (kinds fyi and note, new or surfaced) for the sweep card's Later list, read on demand.
     * feedback(id, action): PATCH <id> {action: not_urgent | should_alert}; the box answers with the record and how many
     * examples each kind now has. A 404 (WIZARD_AGENT_INBOX=0, an older box) is an empty list. */
    const FB = new Set(['not_urgent', 'should_alert']), LATER = new Set(['fyi', 'note']);
    // Where an alert came from (wizard-os#2046): a page of this box or an https page. The Alerts and Later list links
    // (?inbox=) are no source: they say only where the record itself is listed.
    const source = v => { const l = href(v) || (typeof v === 'string' && /^https:\/\/\S{1,600}$/i.test(v) ? v : ''); return /\/wizard-os-home\/\?inbox=/.test(l) ? '' : l; };
    const alertRec = r => r && typeof r === 'object' && RID.test(r.id) && typeof r.kind === 'string'
      ? { id: r.id, kind: r.kind, agent: typeof r.agent === 'string' && AID.test(r.agent) ? r.agent : 'hermes', thread: typeof r.thread_id === 'string' && SID.test(r.thread_id) ? r.thread_id : '',
        title: str(r.title, 120), ask: str(r.ask || r.last_update, 300), severity: str(r.severity, 12), collapsed: r.alert_collapsed === true, extra: cnt(r.alert_extra),
        feedback: FB.has(r.feedback) ? r.feedback : '', link: source(r.link), state: str(r.state, 12), updatedAt: num(r.updated_at) || num(r.created_at), ...(r.failed === true ? { failed: true } : {}) } : null;
    const al = { records: [], ok: false, gone: false, at: 0, busy: null }, leaving = new Set(); // leaving: dismissals on their way
    function readAlerts() {
      if (al.busy) return al.busy;
      al.at = now();
      const changed = quietRead(() => [al.records, al.ok, al.gone], ticks);
      al.busy = (async () => {
        try {
          const j = await (await req('/wizard/v1/agent-inbox?kind=alert&state=new,surfaced&limit=50', { cache: 'no-store' })).json();
          al.records = (Array.isArray(j?.records) ? j.records : []).map(alertRec).filter(r => r && r.kind === 'alert' && !leaving.has(r.id)).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
          al.ok = true; al.gone = false;
        } catch (e) { if (e?.status === 404) { al.records = []; al.ok = true; al.gone = true; } }
        finally { al.busy = null; if (changed()) tell(); }
        return al;
      })();
      return al.busy;
    }
    function alertState() { if (!al.busy && now() - al.at >= span(every)) readAlerts(); return al; }
    /* Dismiss on the urgent alert strip (wizard-os#2046): PATCH <id> {action: archive}. The alert leaves on the tap frame
     * and a read that went out earlier can't bring it back; a 404 (cleared on another device) is done too, any other
     * error puts it back. It teaches the alert rules nothing (Not urgent does). undismiss(record), its Undo: `snooze` is
     * the box's way back to waiting, as in restoreThread. Each tap is its own write (core/write-guard.js). */
    const alertPatch = (id, action) => req(`/wizard/v1/agent-inbox/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `inbox-alert-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }, body: JSON.stringify({ action }) });
    const alertPut = r => { al.records = al.records.filter(x => x.id !== r.id).concat(r).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1)); };
    async function alertSettled() { while (al.busy) await al.busy; al.at = 0; }
    async function dismiss(id) {
      const was = al.records.find(r => r.id === id); if (!was) return;
      let failed = null;
      leaving.add(id); al.records = al.records.filter(r => r.id !== id); tell();
      try { await alertPatch(id, 'archive'); } catch (e) { if (e?.status !== 404) failed = e; }
      await alertSettled(); leaving.delete(id);
      if (failed) { alertPut(was); tell(); }
      readAlerts();
      if (failed) throw failed;
    }
    async function undismiss(r) {
      alertPut(r); tell();
      try { await alertPatch(r.id, 'snooze'); }
      catch (e) { al.records = al.records.filter(x => x.id !== r.id); tell(); throw e; }
      finally { await alertSettled(); readAlerts(); }
    }
    const alerts = agent => alertState().records.filter(r => r.agent === (agent || 'hermes'));
    async function later() {
      const j = await (await req('/wizard/v1/agent-inbox?state=new,surfaced&limit=200', { cache: 'no-store' })).json();
      return (Array.isArray(j?.records) ? j.records : []).map(alertRec).filter(r => r && LATER.has(r.kind)).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1)).slice(0, 30);
    }
    /* Inbox rows (wizard-ux issue 1779): the records waiting on the owner (kind needs_you, state new; `failed` when
     * the task failed or stalled), read only while the Inbox asks for them, kept fresh like
     * the Running list. archive(id): PATCH <id> {action: archive}, gone from the list on this frame. A 404 is none. */
    const nd = { records: [], ok: false, gone: false, at: 0, busy: null };
    function readNeeds() {
      if (nd.busy) return nd.busy;
      nd.at = now();
      const changed = quietRead(() => [nd.records, nd.ok, nd.gone], ticks);
      nd.busy = (async () => {
        try {
          const j = await (await req('/wizard/v1/agent-inbox?state=new&kind=needs_you&limit=50', { cache: 'no-store' })).json();
          nd.records = (Array.isArray(j?.records) ? j.records : []).map(alertRec).filter(r => r && r.kind === 'needs_you' && r.thread && (!r.state || r.state === 'new')).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
          nd.ok = true; nd.gone = false;
        } catch (e) { if (e?.status === 404) { nd.records = []; nd.ok = true; nd.gone = true; } }
        finally { nd.busy = null; if (changed()) tell(); }
        return nd;
      })();
      return nd.busy;
    }
    function needsState() { if (!nd.busy && now() - nd.at >= span(every)) readNeeds(); return nd; }
    const needs = agent => needsState().records.filter(r => r.agent === (agent || 'hermes'));
    async function archive(id) {
      if (!RID.test(String(id || ''))) throw Object.assign(new Error('invalid'), { status: 400 });
      const was = nd.records; nd.records = nd.records.filter(r => r.id !== id); tell();
      try { return await (await req(`/wizard/v1/agent-inbox/${id}`, { method: 'PATCH', ...JSON_POST({ action: 'archive' }) })).json(); }
      catch (e) { nd.records = was; tell(); throw e; }
      finally { nd.at = 0; readNeeds(); }
    }
    /* A thread archived from anywhere (its own Archive, a link trail, a row, a swipe: LIVE.archive) takes its waiting
     * records with it (wizard-ux issue 1928), so a background task's Inbox row goes with its thread. restoreThread(thread)
     * (LIVE.restore: Undo, Restore) puts back the records this device archived for it: the box has no un-archive, and
     * its `snooze` action is the one that sets a record back to waiting (state new). Errors are swallowed: the Inbox
     * rule already leaves out a record whose thread is archived. */
    const byThread = new Map();
    function archiveThread(thread) {
      const mine = nd.records.filter(r => r.thread === thread); if (!mine.length) return Promise.resolve([]);
      const job = Promise.all(mine.map(r => archive(r.id).then(() => r, () => null))).then(done => done.filter(Boolean));
      byThread.set(thread, job);
      return job;
    }
    async function restoreThread(thread) {
      const job = byThread.get(thread); if (!job) return [];
      byThread.delete(thread);
      const done = await job.catch(() => []); if (!done.length) return [];
      const have = new Set(nd.records.map(r => r.id));
      nd.records = nd.records.concat(done.filter(r => !have.has(r.id))).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1)); tell();
      try { await Promise.all(done.map(r => req(`/wizard/v1/agent-inbox/${r.id}`, { method: 'PATCH', ...JSON_POST({ action: 'snooze' }) }))); }
      catch (_) {}
      finally { await Promise.resolve(nd.busy).catch(() => {}); nd.at = 0; readNeeds(); }
      return done;
    }
    async function feedback(id, action) {
      if (!RID.test(String(id || '')) || !FB.has(action)) throw Object.assign(new Error('invalid'), { status: 400 });
      try {
        const j = await (await req(`/wizard/v1/agent-inbox/${id}`, { method: 'PATCH', ...JSON_POST({ action }) })).json();
        // The alert left Alerts (it waits for the sweep now, or the collapsed one is cleared): gone on this frame.
        if (action === 'not_urgent') al.records = al.records.filter(r => r.id !== id);
        return { record: alertRec(j?.record), examples: { not_urgent: cnt(j?.examples?.not_urgent), should_alert: cnt(j?.examples?.should_alert) } };
      } finally { al.at = 0; readAlerts(); }
    }
    /* The threads the box keeps hidden in the background (humanitylabs-org/wizard-ux#2816): a chat sent to the inbox, or a
     * worker thread, never lists in Chats, and a finished one waits only in a sweep. Chats search lists them with Open.
     * Read only while something asks (search), every record in any state; a thread is hidden by the Service's own rule
     * (AgentInboxStore.mayHide): one of its records is a worker (or an orb dump) and none carries owner_turn_at.
     * background(agent): [{ thread, agent, title, update, updatedAt }], newest first. A 404 is none. */
    const bg = { rows: [], ok: false, at: 0, busy: null };
    function readBackground() {
      if (bg.busy) return bg.busy;
      bg.at = now();
      const changed = quietRead(() => [bg.rows, bg.ok], ticks);
      bg.busy = (async () => {
        try {
          const j = await (await req('/wizard/v1/agent-inbox?limit=1000', { cache: 'no-store' })).json(), by = new Map();
          for (const r of Array.isArray(j?.records) ? j.records : []) {
            if (!r || typeof r !== 'object' || typeof r.thread_id !== 'string' || !SID.test(r.thread_id)) continue;
            const agent = typeof r.agent === 'string' && AID.test(r.agent) ? r.agent : 'hermes', key = agent + ' ' + r.thread_id;
            const t = by.get(key) || { thread: r.thread_id, agent, worker: false, owned: false, title: '', update: '', updatedAt: 0 };
            if (r.worker === true || r.source === 'orb:dump') t.worker = true;
            if (r.owner_turn_at || r.listed_at) t.owned = true; // (listed_at: the chat is in the lists again, wizard-ux#3383)
            const at = num(r.updated_at) || num(r.created_at);
            if (at >= t.updatedAt) { t.updatedAt = at; t.title = str(r.title, 120) || t.title; t.update = str(r.last_update, 200) || t.update; }
            else if (!t.title) t.title = str(r.title, 120);
            by.set(key, t);
          }
          bg.rows = [...by.values()].filter(t => t.worker && !t.owned).map(({ thread, agent, title, update, updatedAt }) => ({ thread, agent, title, update, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
          bg.ok = true;
        } catch (e) { if (e?.status === 404) { bg.rows = []; bg.ok = true; } }
        finally { bg.busy = null; if (changed()) tell(); }
        return bg;
      })();
      return bg.busy;
    }
    const background = agent => { if (!bg.busy && now() - bg.at >= span(every)) readBackground(); return bg.rows.filter(r => r.agent === (agent || 'hermes')); };
    const privateDefault = () => state().privateDefault;
    return { state, records, read, fresh, move, place, placedAt, stays, privateDefault, background, readBackground, card, answer, yesToAll, sweep, alerts, alertState, readAlerts, dismiss, undismiss, later, feedback, needs, needsState, readNeeds, archive, archiveThread, restoreThread };
  }
  /* ---- sent log (wizard-ux issue 1778) ----
   * The box's Sent log (wizard-agent-service issue 607, same switch as the agent inbox): one row per capture the owner
   * sent, newest first, with where it went (route), why (decided_by + rules) and its live state. state() reads
   * GET /wizard/v1/sent every `every` while something asks for it; a 404 (WIZARD_AGENT_INBOX=0 on the box, or an older box) is an
   * empty log with `gone`. correct(id, should_reply) posts the owner's correction and puts the row the box answers with
   * in place, so the row changes on that frame. Chats reads it for the Sent tab. */
  function sentLog({ req, emit, ticks = () => 0, now = () => Date.now(), every = 15e3 } = {}) {
    // A poll that read what the store already holds emits nothing (wizard-ux issue 2331: every 15-30 s these reads
    // repainted the whole shell and woke the orb). True when the store's own fields moved during the read, or anything
    // else repainted meanwhile (ticks: the live list's emit count), so a repaint is never skipped for a change.
    const quietRead = (fields, ticks) => { const sig = () => { try { return JSON.stringify(fields()); } catch (_) { return null; } }, was = sig(), t = ticks(); return () => { const now = sig(); return was === null || now === null || now !== was || ticks() !== t; }; };
    const span = ms => (globalThis.WosPoll?.changes?.live?.() ? Math.max(ms, 300e3) : ms); // wizard-ux issue 2332
    const ID = /^sent_[a-f0-9]{24}$/, SID = /^[A-Za-z0-9_.:-]{1,200}$/, RID = /^inbox_[a-f0-9]{24}$/;
    const ROUTES = new Set(['dump', 'agent', 'command', 'reminder', 'thread']), BY = new Set(['owner_words', 'model', 'correction', 'fallback']);
    const STATES = new Set(['routing', 'running', 'done', 'needs_you', 'failed', 'unknown']);
    const str = (v, n) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';
    const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const list = (v, n) => (Array.isArray(v) ? v : []).map(x => str(x, 80)).filter(Boolean).slice(0, n);
    const row = r => r && typeof r === 'object' && ID.test(r.id) ? {
      id: r.id, at: num(r.at), source: str(r.source, 20), text: typeof r.text === 'string' ? r.text.slice(0, 2000) : '',
      route: ROUTES.has(r.route) ? r.route : null, decidedBy: BY.has(r.decided_by) ? r.decided_by : null, rules: list(r.rules_matched, 12),
      state: STATES.has(r.state) ? r.state : 'unknown', thread: typeof r.thread_id === 'string' && SID.test(r.thread_id) ? r.thread_id : null,
      record: typeof r.record_id === 'string' && RID.test(r.record_id) ? r.record_id : null, tags: list(r.tags, 8), urgent: r.urgent === true,
      wouldRoute: ROUTES.has(r.would_route) ? r.would_route : null, corrected: r.corrected && typeof r.corrected.should_reply === 'boolean' ? { shouldReply: r.corrected.should_reply, at: num(r.corrected.at) } : null,
      error: str(r.error, 80),
      // A reply inside a thread (wizard-ux issue 1808): did his words ask for an answer, the agent's one-line answer,
      // and quiet (it needed nothing from him, so it stayed out of Inbox).
      wantsReply: r.wants_reply !== false, answer: str(r.answer, 200), quiet: r.quiet === true,
      // What the thread is now (wizard-ux issue 2187): the box says so, because the list holds only the newest 50
      // archived threads and no hidden one. Sent leaves those out (WizChatsListModel.sentThreads).
      ...(r.thread_archived === true ? { threadArchived: true } : {}), ...(r.thread_hidden === true ? { threadHidden: true } : {}),
      // The agent a privately routed send went to (wizard-ux issue 2254), '' for the main agent: the shell's own row of
      // that thread wins over the box's mark only when it is that agent's.
      ...(typeof r.agent_id === 'string' && SID.test(r.agent_id) && r.agent_id !== 'hermes' ? { agent: r.agent_id } : {}),
    } : null;
    // Typed messages (wizard-agent-service issue 669, Smart inbox): how often the box's guess for a typed task matched
    // what he did, and whether typed tasks now run in the background (`on`). A box without it: null.
    const count = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; };
    const typedOf = t => t && typeof t === 'object' && t.background && typeof t.background === 'object' ? {
      on: t.on === true, graduated: t.graduated === true, judged: count(t.background.judged), matched: count(t.background.matched),
      rate: Number.isFinite(Number(t.background.rate)) && t.background.rate !== null ? Number(t.background.rate) : null,
      min: count(t.gate?.min) || 50, need: Number.isFinite(Number(t.gate?.rate)) ? Number(t.gate.rate) : 0.9,
    } : null;
    const s = { rows: [], next: null, ok: false, gone: false, at: 0, busy: null, deep: false, typed: null, ahead: null };
    const tell = () => { try { emit(); } catch (_) {} };
    // Threads the owner archived here (wizard-ux issue 2254): thread id → when. Sent leaves them out at once, also once
    // the owning agent's list no longer holds the row, until a page read after the archive says what the box knows.
    const archivedHere = new Map();
    function read() {
      if (s.busy) return s.busy;
      s.at = now();
      const started = s.at;
      const changed = quietRead(() => [s.rows, s.next, s.deep, s.typed, s.ahead, s.ok, s.gone], ticks);
      s.busy = (async () => {
        try {
          const j = await (await req('/wizard/v1/sent?limit=100', { cache: 'no-store' })).json();
          const page = (Array.isArray(j?.rows) ? j.rows : []).map(row).filter(Boolean), next = typeof j?.next === 'string' && ID.test(j.next) ? j.next : null;
          // A read that started before an archive here can't know it yet: that thread stays marked until the next one.
          for (const r of page) if (r.thread && (archivedHere.get(hereKey(r.thread, r.agent)) || 0) >= started) r.threadArchived = true;
          for (const [t, at] of archivedHere) if (at < started) archivedHere.delete(t);
          // Older pages read with Show older stay: the fresh first page, then the loaded rows after its last one.
          const k = s.deep && page.length ? s.rows.findIndex(r => r.id === page.at(-1).id) : -1;
          if (k >= 0 && k < s.rows.length - 1) { const have = new Set(page.map(r => r.id)); s.rows = page.concat(s.rows.slice(k + 1).filter(r => !have.has(r.id))); }
          else { s.rows = page; s.next = next; s.deep = false; }
          s.typed = typedOf(j?.typed_routing);
          s.ok = true; s.gone = false;
        } catch (e) { if (e?.status === 404) { s.rows = []; s.next = null; s.deep = false; s.ok = true; s.gone = true; s.typed = null; s.ahead = null; } }
        finally { s.busy = null; if (changed()) tell(); }
        return s;
      })();
      return s.busy;
    }
    function state() { if (!s.busy && now() - s.at >= span(every)) read(); return s; }
    const fresh = () => { s.at = 0; };
    // The page after `after` (older rows): { after, rows, next }.
    async function pageAfter(after) {
      const j = await (await req(`/wizard/v1/sent?limit=100&before=${encodeURIComponent(after)}`, { cache: 'no-store' })).json();
      return { after, rows: (Array.isArray(j?.rows) ? j.rows : []).map(row).filter(Boolean), next: typeof j?.next === 'string' && ID.test(j.next) ? j.next : null };
    }
    /* The next page read ahead without showing it (wizard-ux issue 2298: Show older showed while the older sends only went
     * into threads already listed). state().ahead holds it while s.next is still the page it follows; a failed read is
     * { after, failed: true }, so Sent offers Show older as before. Chats reads it to show the button only when a tap
     * would add a row. */
    let peeking = null;
    function peek() {
      const after = s.next;
      if (!after) return Promise.resolve(null);
      if (s.ahead?.after === after) return Promise.resolve(s.ahead);
      if (peeking?.after === after) return peeking.job;
      const job = pageAfter(after).catch(() => ({ after, rows: [], next: after, failed: true }))
        .then(a => { if (peeking?.job === job) peeking = null; if (s.next === after) { s.ahead = a; tell(); } return a; });
      peeking = { after, job };
      return job;
    }
    // The next page (older rows) after the last one shown: the one read ahead, else read now.
    async function more() {
      if (!s.next) return s;
      const a = s.ahead?.after === s.next && !s.ahead.failed ? s.ahead : await pageAfter(s.next);
      const have = new Set(s.rows.map(r => r.id));
      s.rows = s.rows.concat(a.rows.filter(r => !have.has(r.id)));
      s.next = a.next; s.ahead = null;
      s.deep = true; tell(); return s;
    }
    // Should have replied (true) / Didn't need a reply (false): the box moves the thread and keeps the example.
    async function correct(id, shouldReply) {
      if (!ID.test(String(id || '')) || typeof shouldReply !== 'boolean') throw Object.assign(new Error('invalid'), { status: 400 });
      const j = await (await req(`/wizard/v1/sent/${id}/correct`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ should_reply: shouldReply }) })).json();
      const r = row(j?.row);
      if (r) { s.rows = s.rows.map(x => x.id === r.id ? r : x); tell(); }
      return { row: r, changed: j?.changed === true };
    }
    // The owner archived a thread here (LIVE.archive): `agent` its owner ('' main). Its sends leave Sent now, and the box
    // is asked again. Another agent's thread with the same id is untouched.
    const hereKey = (thread, agent) => thread + '\u0000' + (agent || '');
    function archived(thread, agent = '') {
      if (typeof thread !== 'string' || !SID.test(thread)) return;
      archivedHere.set(hereKey(thread, agent), now());
      s.rows = s.rows.map(r => r.thread === thread && (r.agent || '') === (agent || '') && !r.threadArchived ? { ...r, threadArchived: true } : r);
      s.at = 0; tell();
    }
    return { state, read, fresh, more, peek, correct, archived };
  }
  /* ---- end sent log ---- */
  return { agentInbox, channelDaily, channelReads, channelStore, sentLog };
};
