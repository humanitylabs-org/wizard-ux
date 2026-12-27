/* Catppuccin (built-in Look, wizard-os issue 1743): soft pastels, dark or light. The chats are soft rounded cards in
 * three groups (Needs you, Working, Ready), each with its own pastel dot; the apps are pastel pills; Write opens
 * Wizard's own composer. One option, flavor (dark or light). Our own colours, only inspired by the idea of a soft pastel
 * palette. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const TINTS = ['rose', 'flamingo', 'mauve', 'peach', 'green', 'teal', 'sky', 'lavender'];
  const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const SAY = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return `${Math.round(h / 24)} d ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for you' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  let rows = [];
  const made = new Map(); // one card per chat, kept between paints so a focused card keeps its focus
  function card(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.dataset.id = r.id;
      b.dataset.tint = TINTS[hash(r.id) % TINTS.length];
      const dot = document.createElement('span'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span'); t.className = 't';
      const s = document.createElement('span'); s.className = 's';
      b.append(dot, t, s); made.set(r.id, b);
    }
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.s').textContent = [say(r), ago(r.time)].filter(Boolean).join(' · ');
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${SAY[r.status] || 'ready'}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(card(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const sec of document.querySelectorAll('.group')) {
      const els = groups[sec.dataset.group], box = sec.querySelector('.cards');
      sec.hidden = !els.length;
      sec.querySelector('.n').textContent = els.length ? String(els.length) : '';
      const now = [...box.children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    $('count').textContent = list.length ? `${groups.needs.length} waiting for you · ${groups.working.length} in progress` : '';
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pill'; b.dataset.app = a.id; b.dataset.tint = TINTS[hash(a.id) % TINTS.length];
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge}` : a.name); return b;
    }));
  }
  document.querySelector('.groups').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.pill'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('write').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.flavor = o.flavor === 'light' ? 'light' : 'dark'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
