/* Omarchy (built-in Look, wizard-os issue 1743): a tiling desktop. Three workspaces (1 needs you, 2 working, 3 ready),
 * each a grid of square-cornered panes with thin gaps; a chat is one pane (its title, its state, how long ago). The
 * slim top bar holds the workspace numbers with counts (a tap scrolls to that workspace) and a clock; the apps are a
 * row of square buttons under it (the app switcher). Tap a pane: Wizard opens that chat; an app: that app; "+ new":
 * Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent'), { label: 'sent', back: 'back to inbox' }); // finished chats: one button, never rows on this screen (issue 3271)
  const WS = [['needs', '1', 'needs you'], ['working', '2', 'working'], ['done', '3', 'ready']];
  const TAG = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'now'; if (m < 60) return m + 'm';
    const h = Math.round(m / 60); return h < 24 ? h + 'h' : Math.round(h / 24) + 'd';
  };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const made = new Map(), secs = {}, pills = {};
  let rows = [];
  for (const [k, n, name] of WS) {
    const s = el('section', 'space'); s.id = 'ws-' + k; s.dataset.ws = k; s.setAttribute('aria-label', `Workspace ${n}: ${name}`);
    const h = el('h2', 'label'); h.append(el('span', 'num', n), ' ' + name + ' ', el('span', 'c'));
    s.append(h, el('div', 'grid')); secs[k] = s; $('desk').append(s);
    const p = el('button', 'pill'); p.type = 'button'; p.dataset.ws = k; p.append(el('span', 'num', n), el('span', 'c'));
    p.setAttribute('aria-label', `Workspace ${n}: ${name}`); pills[k] = p; $('ws').append(p);
  }
  function pane(r) {
    let b = made.get(r.id);
    if (!b) {
      b = el('button', 'tile'); b.type = 'button'; b.dataset.id = r.id;
      b.append(el('span', 'k'), el('span', 't'), el('span', 's')); made.set(r.id, b);
    }
    b.querySelector('.k').textContent = '[' + (TAG[r.status] || 'ready') + ']' + (r.unread ? ' •' : '');
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.s').textContent = ago(r.time);
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${TAG[r.status] || 'ready'}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(pane(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const [k] of WS) {
      const els = groups[k], grid = secs[k].querySelector('.grid'), now = [...grid.children];
      secs[k].hidden = !els.length;
      secs[k].querySelector('.c').textContent = els.length ? '· ' + els.length : '';
      pills[k].querySelector('.c').textContent = String(els.length);
      pills[k].dataset.busy = String(els.length > 0);
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) grid.replaceChildren(...els); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.map(a => {
      const b = el('button', 'app'); b.type = 'button'; b.dataset.app = a.id;
      const img = el('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      b.append(img, el('span', 'n', a.name)); if (a.badge) b.append(el('b', '', a.badge));
      b.setAttribute('aria-label', a.name); return b;
    }));
  }
  const tick = () => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  tick(); setInterval(() => { tick(); paint(); }, 30000);
  $('desk').addEventListener('click', e => { const t = e.target.closest('.tile[data-id]'); if (t) L.chats.open(t.dataset.id, t).catch(() => {}); });
  $('ws').addEventListener('click', e => { const p = e.target.closest('.pill'); if (p && !secs[p.dataset.ws].hidden) secs[p.dataset.ws].scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.gaps = o.gaps === 'none' ? 'none' : 'thin'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
