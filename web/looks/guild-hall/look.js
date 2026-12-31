/* Guild Hall (built-in Look, wizard-ux issue 3096): an original fantasy guild hall. Each chat is an adventurer:
 * out on a quest while it works (a blue glow and a quest bar), at the quest board with a yellow "!" over its head when
 * it needs you, resting by the fire when it's ready (holding a scroll while the reply is unread, asleep when snoozed).
 * Apps are market stalls under the rafters. Tap an adventurer: Wizard opens that chat; a stall: that app; Post a
 * quest: Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const zones = { needs: $('z-needs'), working: $('z-working'), done: $('z-done') };
  // Three kinds of adventurer, picked from the chat id so each keeps its look: a knight, a mage and a ranger.
  const KINDS = [
    { cloak: '#8e2b2b', hat: '#9aa3ad', trim: '#d8dde2', gear: 'sword' },
    { cloak: '#3a4fa8', hat: '#3a4fa8', trim: '#f2c14e', gear: 'staff' },
    { cloak: '#3f7a3a', hat: '#2e5a2b', trim: '#c9a46a', gear: 'bow' },
  ];
  const SKIN = ['#f1c7a0', '#d9a37b', '#a8714f', '#7a4e33'];
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const px = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const zoneOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  // One 24 x 24 sprite: the adventurer in the pose for its state and frame.
  function draw(cv, row, frame) {
    const c = cv.getContext('2d'), h = hash(row.id), k = KINDS[h % KINDS.length], skin = SKIN[(h >> 4) % SKIN.length];
    c.clearRect(0, 0, 24, 24);
    const st = row.status, sit = st === 'ready' || st === 'snoozed', step = st === 'working' ? frame % 2 : 0, y = sit ? 4 : 0;
    // hat or helm
    if (k.gear === 'staff') { px(c, 9, 1 + y, 6, 2, k.hat); px(c, 10, 0 + y, 4, 1, k.hat); px(c, 7, 3 + y, 10, 1, k.hat); }
    else if (k.gear === 'sword') { px(c, 8, 1 + y, 8, 3, k.hat); px(c, 11, 0 + y, 2, 1, k.trim); }
    else { px(c, 8, 2 + y, 8, 2, k.hat); px(c, 15, 1 + y, 2, 2, k.hat); }
    // head
    px(c, 9, 4 + y, 6, 5, skin);
    if (st === 'snoozed') px(c, 10, 6 + y, 4, 1, '#2a1c12');
    else { px(c, 10, 6 + y, 1, 1, '#2a1c12'); px(c, 13, 6 + y, 1, 1, '#2a1c12'); }
    // body and cloak
    px(c, 8, 9 + y, 8, 7, k.cloak); px(c, 8, 12 + y, 8, 1, k.trim);
    if (sit) { px(c, 6, 16 + y, 12, 3, k.cloak); px(c, 5, 19, 3, 2, '#3a2418'); px(c, 16, 19, 3, 2, '#3a2418'); px(c, 4, 21, 16, 2, '#6b4a2f'); }
    else { px(c, 9, 16, 2, 5 - step, '#3a2418'); px(c, 13, 16, 2, 4 + step, '#3a2418'); px(c, 8, 21 - step, 3, 2, '#2a1810'); px(c, 13, 20 + step, 3, 2, '#2a1810'); }
    // gear in the right hand
    if (k.gear === 'sword') { px(c, 17, 7 + y - step, 1, 8, '#d8dde2'); px(c, 16, 14 + y - step, 3, 1, k.trim); }
    else if (k.gear === 'staff') { px(c, 17, 4 + y, 1, 13, '#8a5a2b'); px(c, 16, 3 + y, 3, 2, st === 'working' && frame % 2 ? '#c6f0ff' : '#6fc3ff'); }
    else { px(c, 17, 8 + y, 1, 8, '#8a5a2b'); px(c, 18, 7 + y, 1, 1, '#8a5a2b'); px(c, 18, 16 + y, 1, 1, '#8a5a2b'); }
    px(c, 16, 11 + y, 2, 2, skin);
    if (st === 'needs-you') px(c, 5, 6 - (frame % 2), 2, 5, skin); // waving at the quest board
    else px(c, 6, 11 + y, 2, 2, skin);
    if (st === 'ready' && row.unread) { px(c, 4, 12 + y, 5, 4, '#f1e3c4'); px(c, 4, 12 + y, 5, 1, '#c9a46a'); } // a scroll to read
    if (st === 'snoozed') { const z = frame % 2; px(c, 18, 1 + z, 3, 1, '#f3e6c8'); px(c, 19, 2 + z, 1, 1, '#f3e6c8'); px(c, 18, 3 + z, 3, 1, '#f3e6c8'); }
  }
  let rows = [], frame = 0;
  function hero(r) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'hero'; el.dataset.id = r.id;
    el.innerHTML = '<span class="bang" aria-hidden="true">!</span><canvas width="24" height="24"></canvas><span class="quest" aria-hidden="true"><i></i></span><span class="nm"></span>';
    return el;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), old = new Map([...document.querySelectorAll('.hero')].map(n => [n.dataset.id, n]));
    const groups = { needs: [], working: [], done: [] };
    for (const r of list) {
      const el = old.get(r.id) || hero(r); old.delete(r.id);
      el.dataset.status = r.status; el.dataset.unread = String(!!r.unread); el.row = r;
      el.querySelector('.nm').textContent = r.title;
      el.setAttribute('aria-label', `${r.title}: ${r.status === 'needs-you' ? 'needs you' : r.status}`);
      draw(el.querySelector('canvas'), r, frame);
      groups[zoneOf(r)].push(el);
    }
    for (const n of old.values()) n.remove();
    for (const [k, els] of Object.entries(groups)) {
      if (!els.length) { const p = document.createElement('p'); p.className = 'none'; p.textContent = k === 'needs' ? 'No quests waiting on you.' : k === 'working' ? 'Nobody is out right now.' : 'The fire is free.'; zones[k].replaceChildren(p); }
      else { const now = [...zones[k].children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) zones[k].replaceChildren(...els); } // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    const n = groups.working.length, need = groups.needs.length;
    $('count').textContent = list.length ? `${list.length} adventurer${list.length === 1 ? '' : 's'} · ${n} on a quest · ${need} at the board` : '';
    sent.empty($('empty'), rows);
  }
  setInterval(() => { frame++; for (const el of document.querySelectorAll('.hero')) if (el.row && el.row.status !== 'ready') draw(el.querySelector('canvas'), el.row, frame); }, 500);
  function paintStalls(apps) {
    $('stalls').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'stall'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.name); return b;
    }));
  }
  $('hall').addEventListener('click', e => { const d = e.target.closest('.hero'); if (d) L.chats.open(d.dataset.id, d).catch(() => {}); });
  $('stalls').addEventListener('click', e => { const d = e.target.closest('.stall'); if (d) L.apps.open(d.dataset.app, d).catch(() => {}); });
  $('post').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.hour = o.hour || 'evening'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintStalls).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
