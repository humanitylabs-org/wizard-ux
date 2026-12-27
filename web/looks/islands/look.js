/* Islands (built-in Look, wizard-os issue 1743): every part of the screen is its own rounded island floating over a
 * calm backdrop with generous gaps and soft shadows: a header island with New chat, an apps island, and one island per
 * group (Needs you, Working, Ready) with each chat a rounded row inside. Desktop lays the islands out in a grid; a phone
 * stacks them. Tap a row: Wizard opens that chat; an app: that app; New chat: Wizard's own composer. Uses only the
 * Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const SAY = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const CHIP = { 'needs-you': 'Your turn', working: 'Working', ready: 'Ready', snoozed: 'Snoozed' };
  const NONE = { needs: 'Nothing needs you. Calm seas.', working: 'Nothing in progress.', done: 'Nothing new to read.' };
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return `${Math.round(h / 24)} d ago`;
  };
  let rows = [];
  const made = new Map(); // one row per chat, kept between paints so focus stays put
  function row(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'chat'; b.dataset.id = r.id;
      for (const c of ['t', 'tm', 'chip']) { const s = document.createElement('span'); s.className = c; b.append(s); }
      made.set(r.id, b);
    }
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.tm').textContent = r.status === 'ready' && r.unread ? `New reply · ${ago(r.time)}` : ago(r.time);
    b.querySelector('.chip').textContent = CHIP[r.status] || 'Ready';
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
      const k = sec.dataset.group, els = groups[k], box = sec.querySelector('.rows');
      sec.querySelector('.n').textContent = String(els.length);
      if (!els.length) { const p = document.createElement('p'); p.className = 'none'; p.textContent = list.length || sent.count ? NONE[k] : k === 'needs' ? 'No chats yet. Tap New chat to start one.' : NONE[k]; box.replaceChildren(p); continue; }
      const now = [...box.children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    $('count').textContent = list.length ? `${list.length} chat${list.length === 1 ? '' : 's'} · ${groups.needs.length} need${groups.needs.length === 1 ? 's' : ''} you` : sent.count ? 'All caught up' : 'No chats yet';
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
  document.querySelector('.board').addEventListener('click', e => { const c = e.target.closest('.chat'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.backdrop = o.backdrop === 'sand' ? 'sand' : 'sea'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
