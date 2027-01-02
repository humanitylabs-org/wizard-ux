/* Nord (built-in Look, wizard-os issue 1743): frosty blues, very calm. Chats are quiet rows on a polar-night blue,
 * grouped Needs you (soft amber), Working (frost blue, the only motion: a slow gentle pulse) and Done (muted green).
 * The apps sit in a frosted row; Write opens Wizard's own composer. Our own colours, only inspired by the idea of an
 * arctic palette. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const SAY = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'now'; if (m < 60) return `${m} min`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h`; return `${Math.round(h / 24)} d`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for you' : r.status === 'working' ? 'Working' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  let rows = [];
  const made = new Map(); // one row per chat, kept between paints so focus stays put
  function row(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'chat'; b.dataset.id = r.id;
      for (const c of ['mark', 't', 's', 'tm']) { const s = document.createElement('span'); s.className = c; b.append(s); }
      b.firstChild.setAttribute('aria-hidden', 'true'); made.set(r.id, b);
    }
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.s').textContent = say(r);
    b.querySelector('.tm').textContent = ago(r.time);
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${SAY[r.status] || 'ready'}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(row(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const sec of document.querySelectorAll('.group')) {
      const els = groups[sec.dataset.group], box = sec.querySelector('.rows');
      sec.hidden = !els.length;
      sec.querySelector('.n').textContent = els.length ? String(els.length) : '';
      const now = [...box.children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    $('count').textContent = list.length ? (groups.needs.length ? `${groups.needs.length} waiting for you` : 'Nothing waiting for you') : '';
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge}` : a.name); return b;
    }));
  }
  document.querySelector('.groups').addEventListener('click', e => { const c = e.target.closest('.chat'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('write').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.aurora = o.aurora === false ? 'off' : 'on'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps the times right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
