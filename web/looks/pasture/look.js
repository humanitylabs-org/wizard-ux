/* Pasture (built-in Look, wizard-ux issue 3044): each chat is a sheep. Working ones wander, ones that need you jump,
 * ones ready to read rest, unread ones graze awake. Tap a sheep: Wizard opens that chat. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, field = document.getElementById('field'), count = document.getElementById('count');
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const SHEEP = '<svg viewBox="0 0 76 56" aria-hidden="true"><g class="legs" fill="#3b2f2a"><rect x="24" y="40" width="5" height="12" rx="2"/><rect x="34" y="41" width="5" height="12" rx="2"/><rect x="46" y="41" width="5" height="12" rx="2"/><rect x="55" y="40" width="5" height="12" rx="2"/></g>'
    + '<g class="body"><ellipse cx="42" cy="32" rx="26" ry="15" fill="#fbfaf4"/><circle cx="26" cy="26" r="9" fill="#fbfaf4"/><circle cx="38" cy="20" r="10" fill="#fbfaf4"/><circle cx="52" cy="21" r="9" fill="#fbfaf4"/><circle cx="62" cy="29" r="8" fill="#fbfaf4"/><circle cx="46" cy="42" r="9" fill="#f0eee4"/>'
    + '<g class="head"><ellipse cx="16" cy="30" rx="9" ry="8" fill="#3b2f2a"/><ellipse cx="11" cy="25" rx="4" ry="2.4" fill="#3b2f2a" transform="rotate(-30 11 25)"/><circle class="eye" cx="13" cy="29" r="1.6" fill="#fff"/></g></g>'
    + '<circle class="bang" cx="40" cy="-1" r="8.5" fill="#ffd23f" stroke="#15230f" stroke-width="1.5"/><text class="bang" x="40" y="4.5" font-size="14" font-weight="900" fill="#15230f" text-anchor="middle">!</text><text class="zz" x="20" y="10" font-size="12" font-weight="700" fill="currentColor">z z</text></svg>';
  const spots = new Map(); // id -> { x, y } in % of the field, kept so a sheep doesn't jump around on every update
  const rnd = (a, b) => a + Math.random() * (b - a);
  const shown = row => row.status === 'working' ? 'working' : row.status === 'needs-you' ? 'needs-you' : row.status === 'snoozed' || !row.unread ? 'sleeping' : 'grazing';
  // The flock spreads over the whole hillside: one cell per sheep in a grid shaped like the field (at least 110 x 90 px
  // per cell, so two sheep never share a tap target), a small fixed nudge per chat so it doesn't look ruled.
  const order = []; // ids in first-seen order, so a sheep keeps its cell while others come and go
  const jit = (id, k) => { let h = 7 + k * 131; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 1000) / 1000 - 0.5; };
  let cell = { w: 0, h: 0, cols: 1, rows: 1 };
  function layout(list) {
    for (const r of list) if (!order.includes(r.id)) order.push(r.id);
    const ids = order.filter(id => list.some(r => r.id === id));
    const W = field.clientWidth || innerWidth, H = field.clientHeight || innerHeight * 0.4, n = Math.max(1, ids.length);
    const maxCols = Math.max(1, Math.floor(W / 110)), maxRows = Math.max(1, Math.floor(H / 90));
    let cols = Math.min(maxCols, Math.max(1, Math.ceil(Math.sqrt(n * W / Math.max(1, H)))));
    if (Math.ceil(n / cols) > maxRows) cols = maxCols;
    const rows = Math.max(1, Math.ceil(n / cols));
    cell = { w: 100 / cols, h: 86 / rows, cols, rows };
    ids.forEach((id, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      spots.set(id, { hx: (c + 0.5 + jit(id, 0) * 0.3) * cell.w, hy: (r + 0.1 + jit(id, 1) * 0.2) * cell.h });
      const p = spots.get(id); p.x = p.hx; p.y = p.hy;
    });
  }
  function place(id) { return spots.get(id) || { x: 50, y: 40 }; }
  let rows = [];
  function paint() {
    const list = rows.slice(0, 30), keep = new Set(list.map(r => r.id));
    layout(list);
    for (const el of [...field.children]) if (!keep.has(el.dataset.id)) el.remove();
    for (const r of list) {
      let el = [...field.children].find(n => n.dataset.id === r.id);
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.className = 'sheep'; el.dataset.id = r.id; el.innerHTML = SHEEP + '<span class="name"></span>'; field.append(el); }
      const p = place(r.id), st = shown(r);
      el.dataset.status = st; el.dataset.unread = String(!!r.unread);
      el.querySelector('.name').textContent = r.title;
      el.setAttribute('aria-label', `${r.title}: ${st === 'needs-you' ? 'needs you' : st === 'working' ? 'working' : st === 'grazing' ? 'new reply' : 'ready'}`);
      el.style.left = p.x + '%'; el.style.top = p.y + '%'; el.style.zIndex = String(Math.round(p.y));
    }
    const n = k => rows.filter(r => r.status === k).length;
    count.textContent = rows.length ? [`${rows.length} ${rows.length === 1 ? 'sheep' : 'sheep'}`, n('working') && `${n('working')} working`, n('needs-you') && `${n('needs-you')} need you`].filter(Boolean).join(' · ') : '';
    sent.empty(document.getElementById('empty'), rows);
  }
  // Working sheep wander a little every few seconds.
  setInterval(() => {
    for (const el of field.children) {
      if (el.dataset.status !== 'working') continue;
      // A working sheep wanders, but only inside its own cell, so taps always find the right one.
      const p = place(el.dataset.id), nx = p.hx + rnd(-0.25, 0.25) * cell.w;
      el.dataset.flip = String(nx > p.x); p.x = nx; p.y = p.hy + rnd(0, 0.25) * cell.h;
      el.style.left = p.x + '%'; el.style.top = p.y + '%'; el.style.zIndex = String(Math.round(p.y));
    }
  }, 2800);
  window.addEventListener('resize', () => paint());
  field.addEventListener('click', e => { const s = e.target.closest('.sheep'); if (s) L.chats.open(s.dataset.id, s).catch(() => {}); });
  document.getElementById('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.sky = o.sky || 'day'; document.body.dataset.names = String(o.names !== false); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); })])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
