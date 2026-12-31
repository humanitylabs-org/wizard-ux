/* Simple (built-in Look, wizard-ux issue 3096): calm and minimal, the "easy for anyone" Look. One box to write in, the
 * apps in a plain row, and the chats as big readable cards in three groups: Needs you, Working, Ready. No characters
 * and no animation. Tap a card: Wizard opens that chat; an app: that app; the writing box: Wizard's own composer, ready
 * to type in (the Look never sends). Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for your answer' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  let rows = [];
  const made = new Map(); // one card per chat, kept between paints so a focused card keeps its focus
  function card(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.dataset.id = r.id;
      const dot = document.createElement('span'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span'); t.className = 't';
      const s = document.createElement('span'); s.className = 's';
      b.append(dot, t, s); made.set(r.id, b);
    }
    const t = b.querySelector('.t'), s = b.querySelector('.s');
    t.textContent = r.title; s.textContent = [say(r), ago(r.time)].filter(Boolean).join(' · ');
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${s.textContent}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(card(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const sec of document.querySelectorAll('.group')) {
      const els = groups[sec.dataset.group];
      sec.hidden = !els.length;
      sec.querySelector('.n').textContent = els.length ? `· ${els.length}` : '';
      const box = sec.querySelector('.cards'), now = [...box.children];
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.name); return b;
    }));
  }
  document.querySelector('.page').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('write').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.text = o.text || 'large'; document.body.dataset.dark = String(!!o.dark); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" right; nothing moves
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
