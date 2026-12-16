/* Looks (wizard-ux issue 3044, switch wizard/looks, off by default): whole-window Looks in a sandboxed frame.
 *
 * Classic is the shell itself, never a frame. Any other Look is one full-window iframe, sandbox="allow-scripts" only (no
 * allow-same-origin: an opaque origin, no cookies, no storage, no reach into the shell, its app frames or the agent APIs)
 * over the shell. Its files are served with the Look CSP (no network, no frames): built-in Looks from web/looks/<id>/
 * (nginx, packaging/look-static.conf), the owner's and his agent's from Files Look/looks/<id>/ (the Agent Service,
 * GET /wizard/v1/looks and /wizard/v1/looks/<id>/<file>). A Look reaches Wizard only through postMessage
 * { api: 'wizard.look/1', id, op, args }; the shell answers { api, id, ok, result | error } and pushes { api, event, data }.
 * Every op is checked against the Look's look.json `permissions` (OPS below is the one table: the gate, the plain words
 * Settings shows before an owner's own Look runs, and docs/LOOKS.md, written by tools/build-looks-doc.mjs).
 * Opening a chat, an app, the composer or voice is the shell's own path: the Look steps aside (the shell shows the real
 * thread or app over it) and the corner door brings it back. The Look never sees message text without chats.read.
 *
 * Way out: the corner door (Settings, Back to Classic) is always over a Look; a long press on it, or ?look=classic,
 * shows Classic for this load. No `ready` within 5 s, 3 errors in 60 s, or the frame navigating away: Classic for this
 * load with a one-line notice naming the Look; the choice is kept, so a fixed Look comes back on the next load.
 * The choice (and the Look's options) syncs per owner through core/look-sync.js (`look` in Pages/wizard-look/look.json).
 * Built-in Looks need no tap. An owner's Look needs one Turn on tap per device for its exact folder hash.
 *
 * With the switch off nothing here mounts, registers or fetches: Settings and boot are as they were.
 *   WosLooks: { API, SWITCH, OPS, PERMS, on, list(), chosen, active, choose(id, options?), adopt(v), consent(look),
 *               handle(op, args, ctx), chatRows(sessions, live, perms), words(perms), settle() } */
(() => {
  'use strict';
  const API = 'wizard.look/1', SWITCH = 'wizard/looks', CLASSIC = 'classic';
  const STORE = 'wos.look.v1', CONSENT = 'wos.look.consent.v1', OWN_URL = '/wizard/v1/looks';
  const READY_MS = 5000, ERRORS = 3, ERROR_WINDOW = 60000, LONG_PRESS = 650;
  const LOOK_ID = /^[a-z0-9][a-z0-9-]{0,47}$/, OPT_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isDoc = typeof document !== 'undefined';

  /* The Look API, version 1. perm: the look.json permission the op needs (null: every Look may). */
  const OPS = Object.freeze([
    { op: 'ready', perm: null, args: '', returns: '{ look, shell }', does: 'Say the Look has drawn. Send it within 5 seconds of loading, or Wizard shows Classic for this load.' },
    { op: 'error', perm: null, args: '{ message }', returns: 'true', does: 'Report an uncaught error (look-api.js sends them for you). Three in a minute and Wizard shows Classic for this load.' },
    { op: 'chats.list', perm: 'chats.list', args: '', returns: '[{ id, title, status, unread, time }]', does: 'The owner\'s chats, newest first: status is ready, working, needs-you or snoozed; time is ms since 1970. No message text (with chats.read each row also has `last`).' },
    { op: 'chats.watch', perm: 'chats.watch', args: '', returns: 'true', does: 'From now on the shell pushes { event: "chats", data: rows } whenever the chats change (rows as chats.list).' },
    { op: 'chats.open', perm: 'chats.open', args: '{ id }', returns: 'true', does: 'The shell opens the real thread in its own window over the Look. The Look does not see it.' },
    { op: 'compose.open', perm: 'compose.open', args: '{ text? }', returns: 'true', does: 'The shell opens its composer with the text as an unsent draft. The Look never sends.' },
    { op: 'apps.list', perm: 'apps.list', args: '', returns: '[{ id, name, icon, badge }]', does: 'The owner\'s apps; icon is a URL on this Wizard, badge a short count or empty.' },
    { op: 'apps.open', perm: 'apps.open', args: '{ id }', returns: 'true', does: 'The shell opens the real app window over the Look. The Look never gets the app frame.' },
    { op: 'voice.start', perm: 'voice.start', args: '', returns: 'true', does: 'Starts the shell\'s own talk / command path (the orb), over the Look.' },
    { op: 'options.get', perm: null, args: '', returns: '{ <option id>: value }', does: 'This Look\'s options as the owner set them in Settings › Look (defaults filled in). Pushed again as { event: "options" } on change.' },
    { op: 'theme.get', perm: null, args: '', returns: '{ skin, mode, colors: { bg, ink, accent, line } }', does: 'The owner\'s skin and colours, to match them if the Look wants to.' },
    { op: 'look.exit', perm: null, args: '', returns: 'true', does: 'Back to Classic (the owner\'s choice becomes Classic).' },
  ].map(Object.freeze));
  // Permissions a look.json may ask for, in the plain words Settings shows before an owner's own Look runs.
  const PERMS = Object.freeze({
    'chats.list': 'See your chat titles and whether each is working, ready or needs you',
    'chats.watch': 'Notice when your chats change',
    'chats.read': 'Can read your chats',
    'chats.open': 'Open a chat for you',
    'compose.open': 'Start a message for you to check and send',
    'apps.list': 'See which apps you have',
    'apps.open': 'Open your apps',
    'voice.start': 'Start talking to Wizard',
  });
  const words = perms => (Array.isArray(perms) ? perms : []).filter(p => Object.hasOwn(PERMS, p)).map(p => PERMS[p]);

  // A look.json read from the shell (built in) or the Agent Service (the owner's): anything malformed is no Look.
  const relPath = p => typeof p === 'string' && p.length <= 200 && /^[A-Za-z0-9._/-]+$/.test(p) && !p.startsWith('/') && !p.split('/').some(x => x === '..' || x === '' || x.startsWith('.'));
  function manifest(j, { id, base, own = false, hash = '' } = {}) {
    if (!isObj(j) || j.look !== 1 || j.api !== API || typeof j.id !== 'string' || !LOOK_ID.test(j.id) || j.id === CLASSIC || (id && j.id !== id)) return null;
    const entry = j.entry === undefined ? 'index.html' : j.entry;
    if (!relPath(entry) || (j.preview !== undefined && !relPath(j.preview))) return null;
    const text = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
    const options = (Array.isArray(j.options) ? j.options : []).filter(o => isObj(o) && OPT_ID.test(o.id || '') && (o.type === 'toggle' || (o.type === 'choice' && Array.isArray(o.values) && o.values.length && o.values.every(v => typeof v === 'string' && v.length <= 64)))).slice(0, 24)
      .map(o => Object.freeze({ id: o.id, label: text(o.label, 60) || o.id, type: o.type, ...(o.type === 'choice' ? { values: o.values.slice(0, 12) } : {}), default: o.type === 'toggle' ? o.default === true : (o.values.includes(o.default) ? o.default : o.values[0]) }));
    const shells = (Array.isArray(j.shells) ? j.shells : ['desktop', 'phone']).filter(s => s === 'desktop' || s === 'phone');
    return Object.freeze({ id: j.id, name: text(j.name, 40) || j.id, author: text(j.author, 40), description: text(j.description, 300), own, hash: String(hash || '').slice(0, 128),
      permissions: Object.freeze([...new Set((Array.isArray(j.permissions) ? j.permissions : []).filter(p => Object.hasOwn(PERMS, p)))]),
      options: Object.freeze(options), shells: Object.freeze(shells), entry: base + entry, preview: j.preview ? base + j.preview : '' });
  }
  const optionsOf = (look, saved = {}) => Object.fromEntries((look?.options || []).map(o => {
    const v = saved?.[o.id];
    return [o.id, o.type === 'toggle' ? (typeof v === 'boolean' ? v : o.default) : (o.values.includes(v) ? v : o.default)];
  }));

  /* chats.list rows from the shell's live list: titles and states only. `last` (the newest message preview) only with
   * chats.read. Archived and hidden threads are not on the owner's list, so they are not on a Look's either. */
  const NEEDS = ['waiting_for_approval', 'unknown', 'failed', 'interrupted'];
  function chatRows(sessions, live, perms) {
    const read = (perms || []).includes('chats.read'), M = globalThis.WizChatsListModel;
    const rows = [];
    for (const s of Array.isArray(sessions) ? sessions : []) {
      if (!isObj(s) || typeof s.id !== 'string' || !s.id || s.hidden || s.archived) continue;
      let status = 'ready';
      try { if (M?.isListWorking?.(s)) status = 'working'; else if (NEEDS.includes(s.status) || s.critical || s.attention?.state === 'needs_you') status = 'needs-you'; else if (s.deferred || live?.dispositionOf?.(s)?.deferred) status = 'snoozed'; } catch (_) {}
      let unread = false; try { unread = !!live?.isNew?.(s); } catch (_) {}
      const time = Date.parse(s.activityAt || s.updatedAt || s.createdAt || '') || 0;
      const row = { id: s.id, title: String(s.title || 'New chat').slice(0, 120), status, unread, time };
      if (read) row.last = String(s.preview || '').slice(0, 400);
      rows.push(row);
    }
    return rows.sort((a, b) => b.time - a.time).slice(0, 200);
  }

  /* One op, answered for one Look. ctx: { look, options, shell, live, theme, away(), exit(), watch() }. */
  async function handle(op, args, ctx) {
    const def = OPS.find(o => o.op === op);
    if (!def) return { ok: false, error: 'unknown-op' };
    if (def.perm && !ctx.look.permissions.includes(def.perm)) return { ok: false, error: 'permission', permission: def.perm };
    const sh = ctx.shell?.();
    const id = isObj(args) && typeof args.id === 'string' ? args.id.slice(0, 200) : '';
    switch (op) {
      case 'ready': return { ok: true, result: { look: ctx.look.id, shell: ctx.shellType || '' } };
      case 'error': return { ok: true, result: true };
      case 'chats.list': return { ok: true, result: chatRows(ctx.live?.()?.sessions, ctx.live?.(), ctx.look.permissions) };
      case 'chats.watch': ctx.watch?.(); return { ok: true, result: true };
      case 'options.get': return { ok: true, result: ctx.options() };
      case 'theme.get': return { ok: true, result: ctx.theme?.() || {} };
      case 'look.exit': ctx.exit?.(); return { ok: true, result: true };
    }
    if ((op === 'chats.open' || op === 'apps.open') && !id) return { ok: false, error: 'bad-args' };
    // Only a chat chats.list could have named (not hidden or archived).
    if (op === 'chats.open' && !(ctx.live?.()?.sessions || []).some(s => s?.id === id && !s.hidden && !s.archived)) return { ok: false, error: 'not-found' };
    if (!sh) return { ok: false, error: 'not-ready' };
    if (op === 'apps.list') {
      const label = x => { try { return String(globalThis.WizCore?.workspaceNav?.label?.(x) || ''); } catch (_) { return ''; } };
      const list = (() => { try { return sh.apps() || []; } catch (_) { return []; } })();
      return { ok: true, result: list.filter(a => isObj(a) && typeof a.id === 'string').slice(0, 200).map(a => ({ id: a.id, name: String(globalThis.WizCore?.listName?.(a) || a.name || a.id).slice(0, 60), icon: appIcon(a), badge: label(a.id).slice(0, 8) })) };
    }
    ctx.away?.();
    let done = false;
    try {
      if (op === 'chats.open') { sh.openThread(id); done = true; }
      else if (op === 'apps.open') done = !!sh.openApp(id);
      else if (op === 'compose.open') { const text = isObj(args) && typeof args.text === 'string' ? args.text.slice(0, 2000) : ''; done = text ? !!sh.draft(ctx.look, text) : !!sh.newChat(); }
      else if (op === 'voice.start') { sh.talk(); done = true; }
    } catch (_) { done = false; }
    if (!done) ctx.back?.();
    return done ? { ok: true, result: true } : { ok: false, error: 'failed' };
  }
  /* An app's picture as an image URL a Look's <img> may load: its logo or own icon file on this Wizard, else its sigil's
   * mask as a data: SVG (the shell's own rows carry icon markup, never a URL). '' when there is none. */
  function appIcon(a) {
    try {
      const s = globalThis.WizSigil?.of?.({ id: a.id, name: a.name }) || {};
      if (s.logo || s.img) return iconUrl(s.logo || s.img);
      if (s.glyph && isDoc && /^[a-z0-9-]{1,40}$/.test(s.glyph)) {
        const i = document.createElement('i'); i.className = 'sgi sg-' + s.glyph; i.hidden = true; document.body.append(i);
        const v = getComputedStyle(i).getPropertyValue('--sg'); i.remove();
        const m = /url\(\s*['"]?(data:image\/svg\+xml[^'")]+)['"]?\s*\)/.exec(v || '');
        return m ? m[1] : '';
      }
    } catch (_) {}
    return '';
  }
  // App icons are files on this Wizard: an absolute URL the Look's img may load ('self'); anything else is dropped.
  function iconUrl(v) {
    if (typeof v !== 'string' || !v || !isDoc) return '';
    try { const u = new URL(v, document.baseURI); return u.origin === location.origin ? u.href : (u.protocol === 'data:' ? v : ''); } catch (_) { return ''; }
  }

  /* ---- state: the choice, the installed Looks, consent ---- */
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (_) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const on = () => isDoc && (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH);
  const forcedClassic = (() => { try { return new URLSearchParams(location.search).get('look') === CLASSIC; } catch (_) { return false; } })();
  const shellType = () => { try { return /desktop\.html$/.test(location.pathname) || window.__wux ? 'desktop' : 'phone'; } catch (_) { return 'phone'; } };
  const subs = new Set();
  const state = { chosen: (() => { const v = read(STORE, null); return isObj(v) && typeof v.id === 'string' && (v.id === CLASSIC || LOOK_ID.test(v.id)) ? { id: v.id, at: +v.at || 0, options: isObj(v.options) ? v.options : {} } : { id: CLASSIC, at: 0, options: {} }; })(),
    looks: null, loading: null, error: '', skipped: forcedClassic ? 'link' : '', notice: '', active: null };
  const emit = () => { for (const f of subs) try { f(state); } catch (_) {} try { window.WosSettings?.refresh?.(); } catch (_) {} };

  async function list(force = false) {
    if (state.looks && !force) return state.looks;
    if (state.loading) return state.loading;
    state.loading = (async () => {
      const out = [];
      const base = new URL('looks/', document.baseURI).href;
      try {
        const idx = await (await fetch(base + 'index.json', { cache: 'no-cache' })).json();
        for (const id of (Array.isArray(idx?.looks) ? idx.looks : []).filter(x => typeof x === 'string' && LOOK_ID.test(x)).slice(0, 40)) {
          try { const m = manifest(await (await fetch(`${base}${id}/look.json`, { cache: 'no-cache' })).json(), { id, base: `${base}${id}/` }); if (m) out.push(m); } catch (_) {}
        }
      } catch (_) {}
      // The owner's and his agent's Looks (Files Look/looks/<id>/), when this Wizard's Agent Service serves them.
      try {
        const r = await fetch(OWN_URL, { cache: 'no-store', credentials: 'same-origin' });
        const j = r.ok ? await r.json() : null;
        for (const x of (Array.isArray(j?.looks) ? j.looks : []).slice(0, 60)) {
          const m = isObj(x) && typeof x.hash === 'string' && x.hash && LOOK_ID.test(x.id || '') ? manifest(x, { id: x.id, base: new URL(`${OWN_URL}/${x.id}/`, location.origin).href, own: true, hash: x.hash }) : null;
          if (m && !out.some(l => l.id === m.id)) out.push(m);
        }
      } catch (_) {}
      state.looks = out; state.loading = null; return out;
    })();
    return state.loading;
  }
  const consented = look => !look.own || read(CONSENT, {})?.[look.id] === look.hash;
  function consent(look) {
    if (!look?.own || !look.hash) return;
    write(CONSENT, { ...read(CONSENT, {}), [look.id]: look.hash });
    state.notice = ''; emit(); void settle();
  }
  // The owner picked a Look (Settings): saved here, sent to his other devices, worn now.
  function choose(id, options) {
    if (typeof id !== 'string' || !(id === CLASSIC || LOOK_ID.test(id))) return;
    const keep = id === state.chosen.id ? state.chosen.options : {};
    state.chosen = { id, at: Date.now(), options: isObj(options) ? options : keep };
    write(STORE, state.chosen);
    state.skipped = ''; state.notice = '';
    try { window.dispatchEvent(new CustomEvent('wos:look-choice', { detail: { id, options: state.chosen.options } })); } catch (_) {}
    emit(); void settle();
  }
  function setOption(key, value) {
    if (!OPT_ID.test(key)) return;
    state.chosen = { ...state.chosen, at: Date.now(), options: { ...state.chosen.options, [key]: value } };
    write(STORE, state.chosen);
    try { window.dispatchEvent(new CustomEvent('wos:look-choice', { detail: { id: state.chosen.id, options: state.chosen.options } })); } catch (_) {}
    if (cur) post({ event: 'options', data: optionsOf(cur.look, state.chosen.options) });
    emit();
  }
  // Another device's choice (core/look-sync.js): worn here without being sent back.
  function adopt(v) {
    if (!isObj(v) || typeof v.id !== 'string' || !(v.id === CLASSIC || LOOK_ID.test(v.id))) return;
    const next = { id: v.id, at: +v.at || 0, options: isObj(v.options) ? v.options : {} };
    if (JSON.stringify(next.options) === JSON.stringify(state.chosen.options) && next.id === state.chosen.id) return;
    const was = state.chosen.id;
    state.chosen = next; write(STORE, next);
    if (cur && was === next.id) post({ event: 'options', data: optionsOf(cur.look, next.options) });
    emit(); void settle();
  }

  /* ---- the frame ---- */
  let cur = null, watching = false, lastRows = '', liveOff = null;
  const post = m => { try { cur?.frame.contentWindow?.postMessage({ api: API, ...m }, '*'); } catch (_) {} };
  const shellAdapter = () => {
    const s = window.WosSkinHost?.looksShell;
    return s || null;
  };
  function theme() {
    const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
    let mode = 'dark'; try { mode = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (_) {}
    return { skin: String(window.WosSkin?.current || ''), mode: document.documentElement.dataset.mode || mode, colors: { bg: v('--bg'), ink: v('--ink'), accent: v('--violet'), line: v('--line') } };
  }
  function notice(text) {
    state.notice = text; emit();
    if (!isDoc) return;
    let n = document.querySelector('.wos-look-notice');
    if (!n) { n = document.createElement('div'); n.className = 'wos-look-notice'; n.setAttribute('role', 'status'); document.body.append(n); }
    n.textContent = text; n.hidden = false;
    clearTimeout(notice.t); notice.t = setTimeout(() => { n.hidden = true; }, 8000);
  }
  function fail(look, why) {
    unmount();
    state.skipped = 'failed';
    notice(`${look.name} ${why}, so Wizard is showing Classic for now.`);
  }
  function away() { if (!cur) return; cur.away = true; cur.root.dataset.away = 'true'; paintDoor(); }
  function back() { if (!cur) return; cur.away = false; delete cur.root.dataset.away; closeMenu(); paintDoor(); try { cur.frame.focus(); } catch (_) {} }
  function closeMenu() { cur?.root.querySelector('.wos-look-menu')?.remove(); const off = cur?.menuOff; if (cur) cur.menuOff = null; off?.(); }
  function paintDoor() {
    const d = cur?.root.querySelector('.wos-look-door'); if (!d) return;
    d.querySelector('.wos-look-back').textContent = cur.away ? `‹ ${cur.look.name}` : '';
    d.setAttribute('aria-label', cur.away ? `Back to ${cur.look.name}` : 'Wizard: Settings or Back to Classic');
  }
  function openMenu() {
    if (!cur || cur.root.querySelector('.wos-look-menu')) return closeMenu();
    const m = document.createElement('div'); m.className = 'wos-look-menu'; m.setAttribute('role', 'menu');
    m.innerHTML = '<button type="button" role="menuitem" data-look-menu="settings">Settings</button><button type="button" role="menuitem" data-look-menu="classic">Back to Classic</button>';
    m.addEventListener('click', e => {
      const b = e.target.closest('[data-look-menu]'); if (!b) return;
      closeMenu();
      if (b.dataset.lookMenu === 'classic') choose(CLASSIC);
      else { away(); try { shellAdapter()?.settings('appearance'); } catch (_) {} }
    });
    cur.root.append(m); m.querySelector('button')?.focus();
    // Phone/browser Back and desktop Esc close the menu first (the shell's shared overlay order).
    try { cur.menuOff = shellAdapter()?.back?.(() => { closeMenu(); return true; }) || null; } catch (_) {}
  }
  function mount(look) {
    if (!isDoc || cur?.look.id === look.id) return;
    unmount();
    const root = document.createElement('div'); root.className = 'wos-look'; root.dataset.look = look.id;
    const frame = document.createElement('iframe');
    frame.className = 'wos-look-frame';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('allow', "geolocation 'none'; camera 'none'; microphone 'none'");
    frame.title = look.name;
    const door = document.createElement('button');
    door.type = 'button'; door.className = 'wos-look-door';
    door.innerHTML = '<span class="wos-look-mark" aria-hidden="true"></span><span class="wos-look-back"></span>';
    let press = 0, long = false;
    door.addEventListener('pointerdown', () => { long = false; clearTimeout(press); press = setTimeout(() => { long = true; state.skipped = 'door'; unmount(); notice(`Classic for now. ${look.name} comes back next time.`); }, LONG_PRESS); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) door.addEventListener(t, () => clearTimeout(press));
    door.addEventListener('click', () => { if (long) return; if (cur?.away) back(); else openMenu(); });
    door.addEventListener('contextmenu', e => e.preventDefault());
    root.append(frame, door);
    cur = { look, root, frame, ready: false, errors: [], loads: 0, away: false, timer: 0 };
    const mine = cur;
    frame.addEventListener('load', () => { if (++mine.loads > 1 && cur === mine) fail(look, 'tried to leave its page'); });
    mine.timer = setTimeout(() => { if (cur === mine && !mine.ready) fail(look, 'did not start'); }, READY_MS);
    frame.src = look.entry;
    document.body.append(root);
    document.documentElement.dataset.look = look.id;
    paintDoor();
    state.active = look.id; emit();
  }
  function unmount() {
    if (!cur) return;
    clearTimeout(cur.timer); cur.root.remove(); cur = null; watching = false; lastRows = '';
    if (liveOff) { try { liveOff(); } catch (_) {} liveOff = null; }
    if (isDoc) delete document.documentElement.dataset.look;
    state.active = null; emit();
  }
  function watch() {
    if (watching) return; watching = true;
    const L = window.WizLive; if (!L?.onChange) return;
    let t = 0;
    const push = () => { if (!cur || !watching) return; const rows = chatRows(L.sessions, L, cur.look.permissions), key = JSON.stringify(rows); if (key === lastRows) return; lastRows = key; post({ event: 'chats', data: rows }); };
    liveOff = L.onChange(() => { clearTimeout(t); t = setTimeout(push, 400); });
  }
  if (isDoc) window.addEventListener('message', async e => {
    const c = cur; if (!c || e.source !== c.frame.contentWindow) return;
    const m = e.data; if (!isObj(m) || m.api !== API || typeof m.op !== 'string') return;
    const msgId = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
    if (m.op === 'ready') { c.ready = true; clearTimeout(c.timer); }
    if (m.op === 'error') {
      const now = Date.now(); c.errors = c.errors.filter(t => now - t < ERROR_WINDOW); c.errors.push(now);
      if (c.errors.length >= ERRORS) return fail(c.look, 'kept failing');
    }
    const r = await handle(m.op, m.args, { look: c.look, shellType: shellType(), options: () => optionsOf(c.look, state.chosen.options), shell: shellAdapter, live: () => window.WizLive, theme, away, back, exit: () => choose(CLASSIC), watch });
    if (cur === c && msgId !== null) post({ id: msgId, ...r });
  });

  /* What this load should wear: the chosen Look when the switch is on, it is installed, allowed here and consented. */
  let settling = false;
  async function settle() {
    if (!on() || pinnedSession()) { unmount(); return; }
    const id = state.chosen.id;
    if (id === CLASSIC || state.skipped) { unmount(); return; }
    if (settling) return; settling = true;
    try {
      const looks = await list();
      const look = looks.find(l => l.id === state.chosen.id);
      if (!on() || state.skipped || !look || !look.shells.includes(shellType()) || !consented(look)) { unmount(); return; }
      mount(look);
    } finally { settling = false; }
  }

  /* ---- Settings › Look: the Looks grid first (Classic, then each installed Look), then the picked Look's options ---- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function card(id, name, by, preview, pressed) {
    const img = preview ? `<img src="${esc(preview)}" alt="" loading="lazy">` : '<span class="lk-classic" aria-hidden="true"></span>';
    return `<button type="button" class="skp-card lk-card" data-look-pick="${esc(id)}" aria-pressed="${pressed}" aria-label="${esc(name)}${by ? ' by ' + esc(by) : ''}"><span class="skp-mini lk-mini" aria-hidden="true">${img}</span><span class="skp-nm">${esc(name)}</span>${by ? `<small class="lk-by">by ${esc(by)}</small>` : ''}</button>`;
  }
  function settingsHtml() {
    if (!state.looks) { void list().then(emit); return '<div class="lk-looks"><h4>Looks</h4><p class="st-note">Loading Looks…</p></div>'; }
    const chosen = state.chosen.id, look = state.looks.find(l => l.id === chosen);
    const cards = [card(CLASSIC, 'Classic', '', new URL('looks/classic-preview.png', document.baseURI).href, chosen === CLASSIC || !look),
      ...state.looks.filter(l => l.shells.includes(shellType())).map(l => card(l.id, l.name, l.author, l.preview, l.id === chosen))].join('');
    let below = '';
    if (look && !consented(look)) {
      const can = words(look.permissions);
      below += `<div class="lk-consent st-group" data-look-consent="${esc(look.id)}"><h4>Turn on ${esc(look.name)}?</h4><p class="st-note">${esc(look.name)}${look.author ? ' by ' + esc(look.author) : ''} is your own Look. It runs walled off from Wizard${can.length ? ' and can only:' : ' and can do nothing beyond drawing itself.'}</p>${can.length ? `<ul class="lk-can">${can.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}<button type="button" class="st-wide wz-button secondary" data-look-consent-go="${esc(look.id)}">Turn on on this device</button></div>`;
    }
    if (look && look.options.length) {
      const vals = optionsOf(look, state.chosen.options);
      below += `<div class="st-group lk-options"><h4>${esc(look.name)}</h4>${look.options.map(o => o.type === 'toggle'
        ? `<button type="button" class="st-row tw-row" role="switch" aria-checked="${vals[o.id]}" data-look-toggle="${esc(o.id)}"><span class="st-tx"><b>${esc(o.label)}</b></span></button>`
        : `<label class="st-row wz-row"><span class="st-tx"><b>${esc(o.label)}</b></span><select data-look-option="${esc(o.id)}" aria-label="${esc(o.label)}">${o.values.map(v => `<option value="${esc(v)}"${v === vals[o.id] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`).join('')}</div>`;
    }
    if (state.skipped === 'failed' && state.notice) below += `<p class="st-note lk-notice">${esc(state.notice)}</p>`;
    return `<div class="lk-looks"><h4>Looks</h4><div class="skp lk-grid" role="group" aria-label="Looks">${cards}</div>${below}<p class="st-note lk-foot">Skins and colours below change Classic.</p></div>`;
  }
  // Registered only while the switch is on, so with it off Settings is exactly as it was (no entry, no search words).
  let unregister = null;
  function register() {
    if (!on()) { if (unregister) { const u = unregister; unregister = null; u(); } return; }
    if (unregister || !window.WosSettings?.register) return;
    unregister = window.WosSettings.register({ id: 'looks', page: 'appearance', aliases: ['looks', 'look-picker'], available: () => on(),
      html: () => settingsHtml(),
      enter() { void list(true).then(emit); },
      act(ctx, el) {
        const pick = el.closest('[data-look-pick]'); if (pick) { choose(pick.dataset.lookPick); return true; }
        const go = el.closest('[data-look-consent-go]'); if (go) { consent(state.looks?.find(l => l.id === go.dataset.lookConsentGo)); return true; }
        const t = el.closest('[data-look-toggle]'); if (t) { setOption(t.dataset.lookToggle, t.getAttribute('aria-checked') !== 'true'); return true; }
        return false;
      },
      input(ctx, el) { if (el.matches?.('[data-look-option]')) setOption(el.dataset.lookOption, el.value); },
    });
  }

  window.WosLooks = { API, SWITCH, CLASSIC, OPS, PERMS, words, manifest, optionsOf, chatRows, handle,
    get on() { return on(); }, get chosen() { return { ...state.chosen }; }, get active() { return state.active; }, get state() { return { chosen: { ...state.chosen }, active: state.active, skipped: state.skipped, notice: state.notice, looks: state.looks?.map(l => l.id) || null }; },
    list, choose, adopt, consent, settle, setOption, subscribe: fn => { subs.add(fn); return () => subs.delete(fn); } };
  // A pinned app session (core/pin-doc.js) is one app, never a Look: no boot here, and settle() (also reached through
  // look-sync's adopt() or a choose()) never mounts one.
  function pinnedSession() {
    return window.WizPinDoc?.active === true || /[?&]app-session=/.test(location.search || '') || /app-session\.html$/.test(location.pathname || '');
  }
  if (!isDoc || pinnedSession()) return;
  // The switch lives on <html data-tweaks> (core/skin-host.js): settle whenever it changes, and once the page is up.
  const boot = () => { register(); void settle(); };
  try { new MutationObserver(() => { register(); void settle(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
