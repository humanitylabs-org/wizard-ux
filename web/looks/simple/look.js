/* Simple (built-in Look, wizard-ux issue 3096): calm and minimal, the "easy for anyone" Look. One box to write in, the
 * apps in a plain row, and the chats as big readable cards in three groups: Needs you, Working, Done. No characters
 * and no animation. Tap a card: Wizard opens that chat; an app: that app; the writing box: Wizard's own composer, ready
 * to type in (the Look never sends). Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for your answer' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Done';
  let rows = [];
  function card(r) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.dataset.id = r.id;
    const dot = document.createElement('span'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
    const t = document.createElement('span'); t.className = 't'; t.textContent = r.title;
    const s = document.createElement('span'); s.className = 's'; s.textContent = [say(r), ago(r.time)].filter(Boolean).join(' · ');
    b.append(dot, t, s); b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${s.textContent}`);
    return b;
  }
  function paint() {
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(card(r));
    for (const sec of document.querySelectorAll('.group')) {
      const els = groups[sec.dataset.group];
      sec.hidden = !els.length;
      sec.querySelector('.n').textContent = els.length ? `· ${els.length}` : '';
      sec.querySelector('.cards').replaceChildren(...els);
    }
    $('empty').hidden = rows.length > 0;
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
  document.querySelector('.page').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) L.chats.open(c.dataset.id).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app).catch(() => {}); });
  $('write').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.text = o.text || 'large'; document.body.dataset.dark = String(!!o.dark); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = r; paint(); }), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = r; paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" right; nothing moves
})();
