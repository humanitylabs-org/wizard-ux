/* Team Chat (built-in Look, wizard-os issue 1743): the owner's chats as teammates in a team messaging app. Each chat
 * posts one status update ("needs your answer", "is working on it…", "finished: ready for you") in the #needs-you,
 * #working or #ready part of the feed; the sidebar lists those channels with counts and an unread dot, then the apps.
 * Tap an update: Wizard opens that chat; a channel: the feed scrolls to it; an app: that app; "Message Wizard…":
 * Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const CH = [['needs', 'needs-you'], ['working', 'working'], ['done', 'ready']];
  const SAY = { 'needs-you': 'needs your answer', working: 'is working on it…', ready: 'finished: ready for you', snoozed: 'snoozed this for later' };
  const WORD = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const NONE = { needs: 'Nobody is waiting on you.', working: 'Nobody is busy right now.', done: 'Nothing new to read.' };
  const HUES = ['#b4235a', '#7a3fc4', '#1f6fb8', '#16805c', '#a3501a', '#5a4fcf', '#0f7a86', '#9c2fa0'];
  const hash = s => { let h = 5; for (const c of String(s)) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h; };
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const initials = t => (String(t).match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return `${Math.round(h / 24)} d ago`;
  };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const made = new Map(), groups = {};
  let rows = [];
  for (const [k, name] of CH) {
    const g = el('section', 'grp'); g.id = 'g-' + k; g.setAttribute('aria-label', '#' + name);
    const d = el('h2', 'div'); d.append('# ' + name + ' ', el('span', 'c'));
    g.append(d, el('div', 'list')); groups[k] = g; $('feed').append(g);
    const b = el('button', 'ch'); b.type = 'button'; b.dataset.ch = k;
    b.append(el('span', 'h', '#'), el('span', 'nm', name), el('span', 'dot'), el('span', 'n'));
    $('chans').append(b);
  }
  function msg(r) {
    let b = made.get(r.id);
    if (!b) {
      b = el('button', 'msg'); b.type = 'button'; b.dataset.id = r.id;
      const av = el('span', 'av'); av.setAttribute('aria-hidden', 'true');
      const hd = el('span', 'hd'); hd.append(el('span', 'nm'), el('span', 'tm'));
      b.append(av, hd, el('span', 'tx')); made.set(r.id, b);
    }
    const av = b.querySelector('.av');
    av.textContent = initials(r.title); av.style.background = HUES[hash(r.id) % HUES.length];
    b.querySelector('.nm').textContent = r.title;
    b.querySelector('.tm').textContent = ago(r.time);
    b.querySelector('.tx').textContent = SAY[r.status] || SAY.ready;
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${WORD[r.status] || 'ready'}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), by = { needs: [], working: [], done: [] }, keep = new Set();
    for (const r of list) { by[groupOf(r)].push(r); keep.add(r.id); }
    for (const [id, b] of made) if (!keep.has(id)) { b.remove(); made.delete(id); }
    for (const [k] of CH) {
      const items = by[k].map(msg), els = items; // newest first, like every other chat list
      groups[k].querySelector('.c').textContent = `· ${items.length}`;
      const box = groups[k].querySelector('.list');
      if (!els.length) { if (!box.querySelector('.none')) box.replaceChildren(el('p', 'none', NONE[k])); }
      else { const now = [...box.children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els); } // same order: leave the nodes (and focus) alone
      const c = $('chans').querySelector(`[data-ch="${k}"]`);
      c.querySelector('.n').textContent = String(items.length);
      c.dataset.unread = String(by[k].some(r => r.unread));
      c.setAttribute('aria-label', `#${CH.find(x => x[0] === k)[1]}: ${items.length}${by[k].some(r => r.unread) ? ', unread' : ''}`);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.map(a => {
      const b = el('button', 'app'); b.type = 'button'; b.dataset.app = a.id;
      const img = el('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      b.append(img, el('span', 'nm', a.name)); if (a.badge) b.append(el('b', '', a.badge));
      b.setAttribute('aria-label', a.badge ? `${a.name} (${a.badge})` : a.name); return b;
    }));
  }
  $('feed').addEventListener('click', e => { const m = e.target.closest('.msg'); if (m) L.chats.open(m.dataset.id, m).catch(() => {}); });
  $('side').addEventListener('click', e => {
    const c = e.target.closest('.ch'); if (c) { groups[c.dataset.ch].scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {});
  });
  $('compose').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.sidebar = (o && o.sidebar) || 'dusk'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
