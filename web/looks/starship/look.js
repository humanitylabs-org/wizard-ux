/* Starship (built-in Look, wizard-ux issue 3096): an original sci-fi bridge. Each chat is a ship on the star map:
 * in flight with blinking lights and an engine trail while it works, hailing the bridge (rings and "HAIL") when it
 * needs you, docked at the station when it's ready (a light on while the reply is unread, dark when snoozed). Apps
 * are consoles along the front. Tap a ship: Wizard opens that chat; a console: that app; Open channel: Wizard's
 * composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const fleets = { hail: $('f-hail'), flight: $('f-flight'), dock: $('f-dock') };
  const HULLS = ['#c9d6ea', '#9fb3d1', '#e4d3b3', '#b7c9b0', '#d6b8c8'], STRIPES = ['#38e1c6', '#ffb547', '#ff5c7a', '#7aa7ff', '#b98cff'];
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const px = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const sectorOf = r => r.status === 'needs-you' ? 'hail' : r.status === 'working' ? 'flight' : 'dock';
  // One 24 x 24 ship, nose to the right: hull, stripe, cockpit, wings, engine; lights and trail by state and frame.
  function draw(cv, row, frame) {
    const c = cv.getContext('2d'), h = hash(row.id), hull = HULLS[h % HULLS.length], stripe = STRIPES[(h >> 3) % STRIPES.length], big = (h >> 6) % 2;
    c.clearRect(0, 0, 24, 24);
    const st = row.status, fly = st === 'working';
    if (fly) { const n = 3 + (frame % 3); px(c, 6 - n, 11, n, 2, '#ffb547'); px(c, 6 - n - 2, 11, 2, 2, '#ff5c7a88'); } // engine trail
    px(c, 6, 10 - big, 12, 4 + 2 * big, hull); px(c, 18, 11, 3, 2, hull); px(c, 21, 11.5, 1, 1, hull);   // body and nose
    px(c, 8, 12, 9, 1, stripe);                                                                        // stripe
    px(c, 14, 10 - big, 3, 2, '#1b2a5a'); px(c, 15, 10 - big, 1, 1, '#7ad7ff');                          // cockpit
    px(c, 8, 6 - big, 4, 4, hull); px(c, 9, 4 - big, 2, 2, hull); px(c, 8, 14 + big, 4, 4, hull); px(c, 9, 18 + big, 2, 2, hull); // wings
    px(c, 5, 10, 1, 4, '#4b5875');                                                                      // engine
    const on = frame % 2 === 0;
    if (fly) { px(c, 9, 4 - big, 1, 1, on ? '#ff5c7a' : '#40202a'); px(c, 9, 19 + big, 1, 1, on ? '#40ff9a' : '#1d3a2a'); }
    else if (st === 'needs-you') { px(c, 21, 10, 2, 1, on ? '#ff5c7a' : '#ffd0da'); px(c, 21, 13, 2, 1, on ? '#ffd0da' : '#ff5c7a'); }
    else { // docked: clamps on the hull; a light when the reply is unread, dark when snoozed
      px(c, 11, 7 - big, 2, 1, '#ffb547'); px(c, 11, 16 + big, 2, 1, '#ffb547');
      if (row.unread) px(c, 15, 11, 1, 1, '#38e1c6');
      if (st === 'snoozed') { c.globalCompositeOperation = 'source-atop'; c.fillStyle = '#070b18aa'; c.fillRect(0, 0, 24, 24); c.globalCompositeOperation = 'source-over'; }
    }
  }
  let rows = [], frame = 0;
  function ship(r) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'ship'; el.dataset.id = r.id;
    el.innerHTML = '<span class="ring" aria-hidden="true"></span><canvas width="24" height="24"></canvas><span class="nm"></span>';
    return el;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), old = new Map([...document.querySelectorAll('.ship')].map(n => [n.dataset.id, n]));
    const groups = { hail: [], flight: [], dock: [] };
    for (const r of list) {
      const el = old.get(r.id) || ship(r); old.delete(r.id);
      el.dataset.status = r.status; el.dataset.unread = String(!!r.unread); el.row = r;
      el.querySelector('.nm').textContent = r.title;
      el.setAttribute('aria-label', `${r.title}: ${r.status === 'needs-you' ? 'needs you' : r.status}`);
      draw(el.querySelector('canvas'), r, frame);
      groups[sectorOf(r)].push(el);
    }
    for (const n of old.values()) n.remove();
    for (const [k, els] of Object.entries(groups)) {
      if (!els.length) { const p = document.createElement('p'); p.className = 'none'; p.textContent = k === 'hail' ? 'No hails. All quiet.' : k === 'flight' ? 'No ships in flight.' : 'The dock is empty.'; fleets[k].replaceChildren(p); }
      else { const now = [...fleets[k].children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) fleets[k].replaceChildren(...els); } // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    $('count').textContent = list.length ? `${list.length} ship${list.length === 1 ? '' : 's'} · ${groups.flight.length} in flight · ${groups.hail.length} hailing` : '';
    sent.empty($('empty'), rows);
  }
  setInterval(() => { frame++; for (const el of document.querySelectorAll('.ship')) if (el.row && el.row.status !== 'ready' && el.row.status !== 'snoozed') draw(el.querySelector('canvas'), el.row, frame); }, 450);
  function paintConsoles(apps) {
    $('consoles').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'console'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.name); return b;
    }));
  }
  $('map').addEventListener('click', e => { const s = e.target.closest('.ship'); if (s) L.chats.open(s.dataset.id, s).catch(() => {}); });
  $('consoles').addEventListener('click', e => { const d = e.target.closest('.console'); if (d) L.apps.open(d.dataset.app, d).catch(() => {}); });
  $('channel').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.alert = o.alert || 'cruise'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintConsoles).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
