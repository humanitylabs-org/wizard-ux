/* Pasture (built-in Look, wizard-ux issue 3044): each chat is a sheep. Working ones wander, ones that need you jump,
 * finished ones sleep, unread ones graze awake. Tap a sheep: Wizard opens that chat. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, field = document.getElementById('field'), count = document.getElementById('count');
  const SHEEP = '<svg viewBox="0 0 76 56" aria-hidden="true"><g class="legs" fill="#3b2f2a"><rect x="24" y="40" width="5" height="12" rx="2"/><rect x="34" y="41" width="5" height="12" rx="2"/><rect x="46" y="41" width="5" height="12" rx="2"/><rect x="55" y="40" width="5" height="12" rx="2"/></g>'
    + '<g class="body"><ellipse cx="42" cy="32" rx="26" ry="15" fill="#fbfaf4"/><circle cx="26" cy="26" r="9" fill="#fbfaf4"/><circle cx="38" cy="20" r="10" fill="#fbfaf4"/><circle cx="52" cy="21" r="9" fill="#fbfaf4"/><circle cx="62" cy="29" r="8" fill="#fbfaf4"/><circle cx="46" cy="42" r="9" fill="#f0eee4"/>'
    + '<g class="head"><ellipse cx="16" cy="30" rx="9" ry="8" fill="#3b2f2a"/><ellipse cx="11" cy="25" rx="4" ry="2.4" fill="#3b2f2a" transform="rotate(-30 11 25)"/><circle class="eye" cx="13" cy="29" r="1.6" fill="#fff"/></g></g>'
    + '<text class="bang" x="40" y="4" font-size="16" font-weight="900" fill="#e0453a" text-anchor="middle">!</text><text class="zz" x="20" y="10" font-size="12" font-weight="700" fill="currentColor">z z</text></svg>';
  const spots = new Map(); // id -> { x, y } in % of the field, kept so a sheep doesn't jump around on every update
  const rnd = (a, b) => a + Math.random() * (b - a);
  const shown = row => row.status === 'working' ? 'working' : row.status === 'needs-you' ? 'needs-you' : row.status === 'snoozed' || !row.unread ? 'sleeping' : 'grazing';
  // A loose grid with a little jitter, so sheep rarely stand on each other; each keeps its spot for the session.
  function place(id) {
    if (!spots.has(id)) {
      const i = spots.size, cols = Math.max(3, Math.floor(field.clientWidth / 96)), row = Math.floor(i / cols), rows = Math.max(3, Math.floor(field.clientHeight / 84));
      spots.set(id, { x: Math.min(86, Math.max(14, ((i % cols) + 0.5 + (row % 2 ? 0.25 : -0.15)) / cols * 100 + rnd(-3, 3))), y: (row % rows) / rows * 82 + rnd(0, 6) });
    }
    return spots.get(id);
  }
  let rows = [];
  function paint() {
    const list = rows.slice(0, 30), keep = new Set(list.map(r => r.id));
    for (const el of [...field.children]) if (!keep.has(el.dataset.id)) el.remove();
    for (const r of list) {
      let el = [...field.children].find(n => n.dataset.id === r.id);
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.className = 'sheep'; el.dataset.id = r.id; el.innerHTML = SHEEP + '<span class="name"></span>'; field.append(el); }
      const p = place(r.id), st = shown(r);
      el.dataset.status = st; el.dataset.unread = String(!!r.unread);
      el.querySelector('.name').textContent = r.title;
      el.setAttribute('aria-label', `${r.title}: ${st === 'needs-you' ? 'needs you' : st === 'working' ? 'working' : st === 'grazing' ? 'new reply' : 'done'}`);
      el.style.left = p.x + '%'; el.style.top = p.y + '%'; el.style.zIndex = String(Math.round(p.y));
    }
    const n = k => rows.filter(r => r.status === k).length;
    count.textContent = rows.length ? [`${rows.length} ${rows.length === 1 ? 'sheep' : 'sheep'}`, n('working') && `${n('working')} working`, n('needs-you') && `${n('needs-you')} need you`].filter(Boolean).join(' · ') : '';
    document.getElementById('empty').hidden = rows.length > 0;
  }
  // Working sheep wander a little every few seconds.
  setInterval(() => {
    for (const el of field.children) {
      if (el.dataset.status !== 'working') continue;
      const p = place(el.dataset.id), nx = Math.min(94, Math.max(6, p.x + rnd(-14, 14)));
      el.dataset.flip = String(nx > p.x); p.x = nx; p.y = Math.min(80, Math.max(2, p.y + rnd(-8, 8)));
      el.style.left = p.x + '%'; el.style.top = p.y + '%'; el.style.zIndex = String(Math.round(p.y));
    }
  }, 2800);
  field.addEventListener('click', e => { const s = e.target.closest('.sheep'); if (s) L.chats.open(s.dataset.id).catch(() => {}); });
  document.getElementById('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.sky = o.sky || 'day'; document.body.dataset.names = String(o.names !== false); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = r; paint(); })])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = r; paint(); }).catch(() => {});
})();
