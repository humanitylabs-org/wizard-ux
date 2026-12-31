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
  const wait = new Map(), on = { chats: new Set(), apps: new Set(), options: new Set(), theme: new Set(), home: new Set(), back: new Set(), system: new Set(), ai: new Set(), notifications: new Set(), drafts: new Set() };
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
  /* Sent (wizard-ux issue 3271): the main screen shows what is in the owner's Inbox and what is Working; every chat he
   * is done with waits behind ONE button with a count, as Classic keeps it behind its Sent tab. mount(button, opts)
   * turns the Look's own button into it and returns { keep, empty, open, close, count }: keep(rows) takes chats.list
   * rows, keeps the Sent ones (place 'sent', not working) for the list and gives back the rows the main screen draws.
   * A tap opens the list over the Look (the browser's own modal dialog: focus, Esc and Back close it); a tap on a row
   * opens that chat. No Sent row exists in the page until the list is open. Colours: --wl-bg, --wl-ink, --wl-accent. */
  const SENT_CSS = ':where(.wl-sent-btn){position:fixed;z-index:6;right:10px;bottom:max(8px,env(safe-area-inset-bottom));box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:52px;height:48px;padding:0;border:1px solid var(--wl-accent,#888);border-radius:12px;background:var(--wl-bg,#111);color:var(--wl-ink,#fff);font:inherit;font-size:12px;line-height:1.15;cursor:pointer}'
    + ':where(.wl-sent-btn) .wl-sent-n{font-weight:700;font-size:14px}@media(min-width:760px){:where(.wl-sent-btn){flex-direction:row;gap:8px;width:auto;height:44px;padding:0 16px;right:16px;bottom:12px;font-size:14px}}'
    + ':where(.wl-sent-btn,.wl-sent button):focus-visible{outline:2px solid var(--wl-accent,#888);outline-offset:2px}'
    + ':where(.wl-sent){position:fixed;inset:0;z-index:50;box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:var(--wl-bg,#111);color:var(--wl-ink,#fff);font:inherit;overflow:hidden}:where(.wl-sent[open]){display:flex;flex-direction:column}'
    + ':where(.wl-sent-h){flex:none;box-sizing:border-box;width:100%;max-width:760px;margin:0 auto;padding:18px 72px 10px 16px;font:inherit;font-size:22px;font-weight:700;color:inherit}'
    + ':where(.wl-sent-list){flex:1;min-height:0;box-sizing:border-box;width:100%;max-width:760px;margin:0 auto;padding:4px 16px 12px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px}'
    + ':where(.wl-sent-row){flex:none;box-sizing:border-box;display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:10px 12px;text-align:left;font:inherit;font-size:15px;color:inherit;background:transparent;border:1px solid var(--wl-accent,#888);border-radius:10px;cursor:pointer}'
    + ':where(.wl-sent-row) .wl-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}:where(.wl-sent-row) .wl-m{flex:none;font-size:13px}'
    + ':where(.wl-sent-none){margin:24px 0;text-align:center}:where(.wl-sent-foot){flex:none;display:flex;justify-content:center;padding:8px 72px max(10px,env(safe-area-inset-bottom))}'
    + ':where(.wl-sent-back){min-height:44px;padding:0 22px;border:1px solid var(--wl-accent,#888);border-radius:12px;background:transparent;color:inherit;font:inherit;font-size:15px;font-weight:600;cursor:pointer}';
  function mountSent(btn, opts) {
    const o = opts || {}, name = o.label || 'Sent', make = (t, c, text) => { const n = document.createElement(t); n.className = c; if (text != null) n.textContent = text; return n; };
    let rows = [], drawn = '';
    // (a stylesheet link, first in the page, so the Look's own look.css can restyle any of it; the Look CSP has no inline style)
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'data:text/css,' + encodeURIComponent(SENT_CSS); document.head.prepend(css);
    const n = make('span', 'wl-sent-n', '0');
    btn.classList.add('wl-sent-btn'); btn.replaceChildren(make('span', 'wl-sent-l', name), n);
    btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    const dlg = make('dialog', 'wl-sent'), head = make('h2', 'wl-sent-h'), list = make('div', 'wl-sent-list'), foot = make('div', 'wl-sent-foot'), done = make('button', 'wl-sent-back', o.back || 'Back to Inbox');
    done.type = 'button'; dlg.setAttribute('aria-label', name); foot.append(done); dlg.append(head, list, foot); document.body.append(dlg);
    const word = r => r.status === 'needs-you' ? 'needs you' : r.status === 'snoozed' ? 'snoozed' : r.unread ? 'new reply' : 'done';
    function row(r) {
      const b = make('button', 'wl-sent-row'); b.type = 'button'; b.dataset.sent = r.id;
      const meta = [word(r), ago(r.time)].filter(Boolean).join(' · ');
      b.append(make('span', 'wl-t', r.title), make('span', 'wl-m', meta)); b.setAttribute('aria-label', `${r.title}: ${meta}`);
      return b;
    }
    function paint() {
      n.textContent = String(rows.length); btn.setAttribute('aria-label', `${name}: ${rows.length} chat${rows.length === 1 ? '' : 's'}`);
      if (!dlg.open) { if (drawn) { list.replaceChildren(); drawn = ''; } return; }
      const key = JSON.stringify(rows); if (key === drawn) return; drawn = key;
      const had = list.contains(document.activeElement) ? document.activeElement.dataset.sent : '', at = list.scrollTop;
      head.textContent = `${name} (${rows.length})`;
      list.replaceChildren(...(rows.length ? rows.map(row) : [make('p', 'wl-sent-none', 'Nothing here yet. Chats you are done with land here.')]));
      list.scrollTop = at;
      if (had) ([...list.children].find(b => b.dataset.sent === had) || done).focus({ preventScroll: true });
    }
    function open() {
      if (dlg.open) return;
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.open = true; // (no <dialog>: the same list, plainly over the page)
      btn.setAttribute('aria-expanded', 'true'); paint(); (list.querySelector('button') || done).focus({ preventScroll: true });
    }
    function closed() { btn.setAttribute('aria-expanded', 'false'); paint(); btn.focus({ preventScroll: true }); }
    function close() { if (!dlg.open) return; if (typeof dlg.close === 'function') dlg.close(); else { dlg.open = false; closed(); } }
    btn.addEventListener('click', open); done.addEventListener('click', close);
    dlg.addEventListener('close', closed); // (Esc and the browser's Back close a <dialog> by themselves)
    list.addEventListener('click', e => { const b = e.target.closest('button[data-sent]'); if (b) call('chats.open', { id: b.dataset.sent, ...from(b) }).catch(() => {}); });
    dlg.addEventListener('keydown', e => {
      const step = e.altKey || e.ctrlKey || e.metaKey ? 0 : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (e.key !== 'Escape' && !step) return;
      e.preventDefault(); e.stopPropagation(); // this list's own keys: neither the Look's nor Wizard's
      if (!step) return close();
      const all = [...list.querySelectorAll('button'), done], i = all.indexOf(document.activeElement);
      all[Math.min(all.length - 1, Math.max(0, i + step))].focus();
    });
    sub('home', close); sub('back', close);
    const isSent = r => r.place === 'sent' && r.status !== 'working'; // (an older Wizard sends no place: everything stays on the main screen)
    paint();
    return Object.freeze({
      keep(all) { const l = Array.isArray(all) ? all : []; rows = l.filter(isSent); paint(); return l.filter(r => !isSent(r)); },
      // The Look's own "no chats yet" line: shown with no chat at all; with only Sent ones it says where they are.
      empty(el, main) { const first = el.dataset.none || (el.dataset.none = el.textContent); el.hidden = main.length > 0; const t = rows.length ? `Nothing needs you. Finished chats are in ${name}.` : first; if (el.textContent !== t) el.textContent = t; },
      open, close, get count() { return rows.length; },
    });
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
    sent: Object.freeze({ mount: mountSent }),
    updates: Object.freeze({ get: () => call('updates.get'), open: () => call('updates.open') }),
    settings: Object.freeze({ open: page => call('settings.open', page ? { page } : null) }),
    home: fn => sub('home', fn),
    exit: () => call('look.exit'),
  });
})();
