/* Wizard Look API client, wizard.look/1 (wizard-ux issue 3044). A Look's index.html loads this with a relative
 * <script src>, then calls WizardLook.ready() once it has drawn. Everything goes through postMessage to the Wizard
 * shell, which checks each call against the Look's look.json permissions. Uncaught errors are reported for you.
 *   WizardLook.ready() · .chats.list() · .chats.watch(fn) · .chats.open(id, at?) · .compose.open(text) · .apps.list()
 *   .apps.watch(fn) · .apps.open(id, at?) · .voice.start() · .options.get() · .options.watch(fn) · .theme.get() · .home(fn) · .exit() · .call(op, args)
 *   .status.counts() · .system.get() · .system.watch(fn) · .ai.usage() · .ai.watch(fn) · .notifications.list()
 *   .notifications.watch(fn) · .notifications.open(key) · .updates.get() · .updates.open() · .settings.open(page?)
 *   .drafts.list() · .drafts.watch(fn) · .drafts.open(id) · .inbox.mount(el, opts?)
 * .inbox.mount (wizard-ux issue 3217) draws what Classic's Inbox shows besides chats, the alerts waiting (permission
 * notifications.read) and the unsent drafts (drafts.read), into el as `Alerts (n)` and `Drafts (n)` sections of tappable
 * rows, kept live, el hidden while both are empty. Style it in the Look's css: .wl-sec, .wl-h, .wl-n, .wl-list, .wl-row
 * [data-alert] / [data-draft] / .wl-more, .wl-tag, .wl-t, .wl-m (opts.cls adds the Look's own class to each part, e.g. { row: 'ln' }).
 * opts: { alerts: 'Alerts', drafts: 'Drafts', count: n => '(' + n + ')', tag: { alert, draft }, max: 20, cls }.
 * On a phone Wizard draws its own Home (bottom left) and Settings (bottom right) over the Look. Home scrolls the Look back
 * to the top for you; .home(fn) also runs fn, to show the Look's main view (close a menu, pick its first tab).
 * Wizard's ⌥ (Option / Alt) keys work in a Look as in Classic: every keydown / keyup with ⌥ held goes to the shell
 * (wizard-ux issue 3206). A Look that handles a ⌥ key itself calls event.preventDefault() and the key stays its own.
 * Every call returns a Promise; a refused call rejects with an Error whose .code is the shell's reason
 * ('permission', 'unknown-op', 'not-ready', 'not-found', 'bad-args', 'failed', 'timeout'). */
(() => {
  'use strict';
  const API = 'wizard.look/1', host = window.parent;
  let seq = 0;
  const wait = new Map(), on = { chats: new Set(), apps: new Set(), options: new Set(), theme: new Set(), home: new Set(), system: new Set(), ai: new Set(), notifications: new Set(), drafts: new Set() };
  function call(op, args) {
    return new Promise((resolve, reject) => {
      const id = 'c' + (++seq);
      const t = setTimeout(() => { if (wait.delete(id)) reject(Object.assign(new Error('timeout'), { code: 'timeout' })); }, 15000);
      wait.set(id, { resolve, reject, t });
      host.postMessage({ api: API, id, op, args: args === undefined ? null : args }, '*');
    });
  }
  window.addEventListener('message', e => {
    if (e.source !== host) return;
    const m = e.data;
    if (!m || typeof m !== 'object' || m.api !== API) return;
    if (m.id != null && wait.has(m.id)) {
      const w = wait.get(m.id); wait.delete(m.id); clearTimeout(w.t);
      if (m.ok) w.resolve(m.result); else w.reject(Object.assign(new Error(m.error || 'failed'), { code: m.error || 'failed', permission: m.permission }));
    } else if (typeof m.event === 'string' && on[m.event]) {
      if (m.event === 'home') top();
      for (const fn of on[m.event]) { try { fn(m.data); } catch (err) { report(err); } }
    }
  });
  // Home: the page and every scrolled part of it back to the top.
  function top() {
    try { window.scrollTo(0, 0); for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0; } catch (_) {}
  }
  function report(err) { call('error', { message: String((err && err.message) || err || 'error').slice(0, 300) }).catch(() => {}); }
  window.addEventListener('error', e => report(e.error || e.message));
  // Wizard's keys: ⌥ itself and ⌥ + a key, after the Look's own handlers (bubble phase on window); plain keys stay here.
  const key = e => {
    if (!e.isTrusted || e.defaultPrevented || e.isComposing || !(e.altKey || e.key === 'Alt' || e.key === 'Escape')) return;
    host.postMessage({ api: API, op: 'key', args: { type: e.type, key: String(e.key || '').slice(0, 32), code: String(e.code || '').slice(0, 32), alt: !!e.altKey, shift: !!e.shiftKey, ctrl: !!e.ctrlKey, meta: !!e.metaKey, repeat: !!e.repeat } }, '*');
  };
  window.addEventListener('keydown', key); window.addEventListener('keyup', key);
  window.addEventListener('unhandledrejection', e => report(e.reason));
  const sub = (kind, fn) => { on[kind].add(fn); return () => on[kind].delete(fn); };
  // Where a chat or an app was tapped (an element of the Look, or { x, y } in the Look's pixels): the window grows from there.
  const from = at => {
    try {
      if (at && typeof at.getBoundingClientRect === 'function') { const r = at.getBoundingClientRect(); return { anchor: { x: r.left + r.width / 2, y: r.top + r.height / 2 } }; }
      if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) return { anchor: { x: at.x, y: at.y } };
    } catch (_) {}
    return {};
  };
  const watcher = (kind, fn) => { const off = sub(kind, fn); return call(kind + '.watch').then(() => off); };
  /* Alerts and drafts as rows, the same information Classic's Inbox shows (wizard-ux issue 3217). textContent only. */
  const ago = t => {
    t = +t || 0; if (t > 0 && t < 1e11) t *= 1000; // an alert's time may be in seconds (as the Notifications app keeps it)
    const m = Math.round((Date.now() - t) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'now'; if (m < 60) return m + 'm';
    const h = Math.round(m / 60); return h < 24 ? h + 'h' : Math.round(h / 24) + 'd';
  };
  function mount(el, opts) {
    const o = opts || {}, cls = o.cls || {}, max = o.max || 20, count = typeof o.count === 'function' ? o.count : n => '(' + n + ')';
    const tag = o.tag || {}, groups = { alerts: [], drafts: [] }, all = { alerts: false, drafts: false };
    const make = (t, base, extra) => { const n = document.createElement(t); n.className = base + (extra ? ' ' + extra : ''); return n; };
    function row(kind, r) {
      const b = make('button', 'wl-row', cls.row); b.type = 'button';
      const alert = kind === 'alerts', what = alert ? (r.app || 'Wizard') : 'draft';
      if (alert) { b.dataset.alert = r.key; b.dataset.priority = String(r.priority || 3); } else { b.dataset.draft = r.id; if (r.chat_id) b.dataset.chat = r.chat_id; }
      if (tag[alert ? 'alert' : 'draft']) { const s = make('span', 'wl-tag', cls.tag); s.textContent = tag[alert ? 'alert' : 'draft']; b.append(s); }
      const t = make('span', 'wl-t', cls.title); t.textContent = r.title || (alert ? 'Alert' : 'New chat'); b.append(t);
      const m = make('span', 'wl-m', cls.meta); m.textContent = [what, ago(r.time)].filter(Boolean).join(' · '); b.append(m);
      b.setAttribute('aria-label', `${r.title || (alert ? 'Alert' : 'New chat')}: ${alert ? 'alert from ' + what : 'unsent draft'}`);
      return b;
    }
    function paint() {
      const secs = [];
      for (const [kind, label] of [['alerts', o.alerts || 'Alerts'], ['drafts', o.drafts || 'Drafts']]) {
        const rows = groups[kind]; if (!rows.length) continue;
        const sec = make('section', 'wl-sec', cls.sec); sec.dataset.inbox = kind;
        const h = make('h2', 'wl-h', cls.head); h.textContent = label + ' ';
        const n = make('span', 'wl-n', cls.count); n.textContent = count(rows.length); h.append(n);
        const list = make('div', 'wl-list', cls.list), cut = !all[kind] && rows.length > max;
        list.append(...(cut ? rows.slice(0, max) : rows).map(r => row(kind, r)));
        // More than max: the rest one tap away, never hidden behind the count.
        if (cut) { const m = make('button', 'wl-row wl-more', cls.row); m.type = 'button'; m.dataset.more = kind; m.textContent = `Show all ${rows.length}`; list.append(m); }
        sec.append(h, list); secs.push(sec);
      }
      el.replaceChildren(...secs); el.hidden = !secs.length;
      if (typeof o.painted === 'function') try { o.painted(groups); } catch (err) { report(err); }
    }
    el.hidden = true;
    el.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('button[data-alert]'); if (a) { call('notifications.open', { key: a.dataset.alert }).catch(() => {}); return; }
      const d = e.target.closest && e.target.closest('button[data-draft]'); if (d) { call('drafts.open', { id: d.dataset.draft }).catch(() => {}); return; }
      const m = e.target.closest && e.target.closest('button[data-more]'); if (m && Object.hasOwn(all, m.dataset.more)) { all[m.dataset.more] = true; paint(); }
    });
    const set = kind => rows => { groups[kind] = Array.isArray(rows) ? rows : []; paint(); };
    // An older Wizard (or a Look without the permission) answers with an error: that part stays empty.
    return Promise.all([
      call('notifications.list').then(set('alerts')).then(() => watcher('notifications', set('alerts'))).catch(() => {}),
      call('drafts.list').then(set('drafts')).then(() => watcher('drafts', set('drafts'))).catch(() => {}),
    ]).then(() => groups);
  }
  window.WizardLook = Object.freeze({
    api: API, call,
    ready: () => call('ready'),
    chats: Object.freeze({ list: () => call('chats.list'), watch: fn => { const off = sub('chats', fn); return call('chats.watch').then(() => off); }, open: (id, at) => call('chats.open', { id, ...from(at) }) }),
    compose: Object.freeze({ open: text => call('compose.open', text ? { text } : null) }),
    apps: Object.freeze({ list: () => call('apps.list'), watch: fn => { const off = sub('apps', fn); return call('apps.watch').then(() => off); }, open: (id, at) => call('apps.open', { id, ...from(at) }) }),
    voice: Object.freeze({ start: () => call('voice.start') }),
    options: Object.freeze({ get: () => call('options.get'), watch: fn => sub('options', fn) }),
    theme: Object.freeze({ get: () => call('theme.get') }),
    // Classic's Home cards (wizard-ux issue 3204): each needs its permission in look.json (see LOOKS.md).
    status: Object.freeze({ counts: () => call('status.counts') }),
    system: Object.freeze({ get: () => call('system.get'), watch: fn => { const off = sub('system', fn); return call('system.watch').then(() => off); } }),
    ai: Object.freeze({ usage: () => call('ai.usage'), watch: fn => { const off = sub('ai', fn); return call('ai.watch').then(() => off); } }),
    notifications: Object.freeze({ list: () => call('notifications.list'), watch: fn => { const off = sub('notifications', fn); return call('notifications.watch').then(() => off); }, open: key => call('notifications.open', { key }) }),
    drafts: Object.freeze({ list: () => call('drafts.list'), watch: fn => watcher('drafts', fn), open: id => call('drafts.open', { id }) }),
    inbox: Object.freeze({ mount }),
    updates: Object.freeze({ get: () => call('updates.get'), open: () => call('updates.open') }),
    settings: Object.freeze({ open: page => call('settings.open', page ? { page } : null) }),
    home: fn => sub('home', fn),
    exit: () => call('look.exit'),
  });
})();
