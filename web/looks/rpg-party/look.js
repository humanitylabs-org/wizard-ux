/* RPG Party (built-in Look, wizard-os issue 1743): the owner's chats as a pixel adventuring party on a dusk overworld.
 * Each chat is a hero (class picked from a hash of its id) with a name plate and an HP/energy bar: marching "on a quest"
 * while it works, a bobbing "!" and a flashing bar when it needs you, resting at camp with a full green bar when it's
 * ready, dim and asleep when snoozed. Apps are inventory slots; Recruit opens Wizard's composer. Tap a hero: Wizard opens
 * that chat; a slot: that app. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const bands = { need: $('b-need'), quest: $('b-quest'), camp: $('b-camp') };
  const zoneOf = r => r.status === 'needs-you' ? 'need' : r.status === 'working' ? 'quest' : 'camp';
  const WHAT = { 'needs-you': 'needs you!', working: 'on a quest', ready: 'resting', snoozed: 'asleep' };
  const WORD = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const NONE = { need: 'Nobody is calling for you.', quest: 'Nobody is out questing.', camp: 'The camp is empty.' };
  const SKIN = ['#f3c9a0', '#d9a074', '#a8704a', '#6e4630'];
  // class: [name, body colour, trim colour]
  const CLASSES = [['knight', '#aab3c5', '#e04848'], ['mage', '#7a4fd0', '#ffd23f'], ['ranger', '#3f8f4a', '#a0703a'], ['rogue', '#4a4458', '#c03a5a'], ['cleric', '#ece6d6', '#e8b830'], ['bard', '#2f8f9a', '#e05a2a']];
  const hash = s => { let h = 11; for (const c of String(s)) h = (h * 37 + c.charCodeAt(0)) >>> 0; return h; };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function sprite(cv, r, f) {
    const c = cv.getContext('2d'), h = hash(r.id), [cls, body, trim] = CLASSES[h % CLASSES.length], skin = SKIN[(h >> 4) % SKIN.length];
    const p = (x, y, w, hh, col) => { c.fillStyle = col; c.fillRect(x, y, w, hh); };
    const sit = r.status === 'ready' || r.status === 'snoozed', d = sit ? 2 : 0, step = r.status === 'working' ? f % 2 : 0;
    c.clearRect(0, 0, 16, 16);
    p(3, 15, 10, 1, '#0000004d');                                                   // shadow
    if (sit) p(4, 13, 8, 2, '#3a2a40');                                             // legs folded
    else { p(5, 12 - step, 2, 3 + step, '#3a2a40'); p(8, 12 - (1 - step), 2, 3 + (1 - step), '#3a2a40'); }
    p(5, 8 + d, 5, 4, body); p(4, 8 + d, 1, 3, body); p(10, 8 + d, 1, 3, body);   // torso, arms
    p(4, 11 + d, 1, 1, skin); p(10, 11 + d, 1, 1, skin);                          // hands
    p(5, 4 + d, 5, 4, skin);                                                        // head
    if (r.status === 'snoozed') { p(6, 6 + d, 1, 1, '#5a3a3a'); p(8, 6 + d, 1, 1, '#5a3a3a'); }
    else { p(6, 5 + d, 1, 2, '#1a1030'); p(8, 5 + d, 1, 2, '#1a1030'); }
    if (cls === 'knight') { p(5, 2 + d, 5, 3, body); p(7, 1 + d, 1, 1, trim); p(5, 8 + d, 5, 1, '#7a8296'); p(11, 4 + d, 1, 7, '#eef2f8'); p(10, 10 + d, 3, 1, '#c99a3a'); }
    else if (cls === 'mage') { p(6, 1 + d, 3, 1, body); p(5, 2 + d, 5, 1, body); p(4, 3 + d, 7, 1, body); p(7, 0 + d, 1, 1, trim); p(5, 12, 5, sit ? 1 : 2, body); p(12, 3 + d, 1, 11 - d, '#8a5a2b'); p(11, 2 + d, 3, 2, '#7ff0ff'); }
    else if (cls === 'ranger') { p(4, 3 + d, 7, 2, body); p(4, 5 + d, 1, 3, body); p(10, 5 + d, 1, 3, body); p(12, 5 + d, 1, 7, trim); p(11, 4 + d, 1, 1, trim); p(11, 12 + d, 1, 1, trim); p(13, 5 + d, 1, 7, '#e8e0c8'); }
    else if (cls === 'rogue') { p(4, 3 + d, 7, 2, body); p(4, 5 + d, 1, 2, body); p(5, 7 + d, 5, 1, trim); p(11, 9 + d, 1, 3, '#eef2f8'); p(11, 12 + d, 1, 1, '#7a5a2a'); }
    else if (cls === 'cleric') { p(5, 3 + d, 5, 1, trim); p(7, 8 + d, 1, 4, trim); p(12, 6 + d, 1, 6, '#8a5a2b'); p(11, 5 + d, 3, 2, '#c8ccd6'); }
    else { p(4, 3 + d, 7, 1, trim); p(5, 2 + d, 4, 1, trim); p(10, 0 + d, 1, 2, '#ffe060'); p(9, 9 + d, 3, 3, '#c07a30'); p(10, 10 + d, 1, 1, '#3a2010'); }
  }
  function fire(f) {
    const c = $('fire').getContext('2d'), p = (x, y, w, hh, col) => { c.fillStyle = col; c.fillRect(x, y, w, hh); };
    c.clearRect(0, 0, 16, 16);
    p(2, 13, 12, 2, '#6a4024'); p(4, 12, 8, 1, '#8a5a30');
    const t = f % 3; p(5, 7 + t % 2, 6, 5 - t % 2, '#ff6a2a'); p(6, 5 + t, 4, 7 - t, '#ff9a3d'); p(7, 8, 2, 4, '#ffe060'); p(7 + (t === 1 ? 1 : 0), 3 + t, 1, 2, '#ff9a3d');
  }
  // the overworld: one low-res canvas, redrawn on resize
  function world() {
    const cv = $('world'), W = Math.ceil(innerWidth / 4), H = Math.ceil(innerHeight / 4), c = cv.getContext('2d'), night = document.body.dataset.hour === 'night';
    cv.width = W; cv.height = H;
    const stops = night ? [[12, 8, 32], [28, 18, 64], [51, 32, 90], [74, 44, 106]] : [[42, 22, 80], [90, 36, 112], [168, 64, 106], [255, 138, 61]];
    const top = Math.round(H * 0.7), n = Math.max(8, Math.round(top / 4));
    for (let i = 0; i < n; i++) { // stepped pixel gradient
      const t = i / (n - 1) * (stops.length - 1), a = stops[Math.floor(t)], b = stops[Math.min(stops.length - 1, Math.floor(t) + 1)], u = t % 1;
      c.fillStyle = `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * u)).join()})`; c.fillRect(0, Math.floor(i * top / n), W, Math.ceil(top / n) + 1);
    }
    c.fillStyle = `rgb(${stops[stops.length - 1].join()})`; c.fillRect(0, top, W, H - top);
    c.fillStyle = night ? '#f4f0d8' : '#ffd27a';
    const sx = Math.round(W * 0.7), sy = Math.round(H * 0.6), R = Math.max(7, Math.round(W / 20));
    for (let y = -R; y <= R; y++) { const w = Math.round(Math.sqrt(R * R - y * y)); c.fillRect(sx - w, sy + y, w * 2, 1); }
    c.fillStyle = '#fff6d8';
    for (let i = 1; i < W / 9; i++) { const h = Math.imul(i, 2654435761) >>> 0, k = Math.imul(i, 40503) >>> 0; c.fillRect(h % W, k % Math.round(H * 0.28), 1, 1); }
    const hills = [['#7a3062', 0.62, 7, 19], ['#4a2152', 0.72, 6, 13], ['#2a1634', 0.82, 4, 9]];
    hills.forEach(([col, base, amp, wl], k) => {
      c.fillStyle = col;
      for (let x = 0; x < W; x += 2) {
        const y = Math.round(H * base - amp * (1 + Math.sin(x / wl + k * 2)) - 2 * Math.sin(x / 4.3 + k));
        c.fillRect(x, y, 2, H - y);
      }
    });
    c.fillStyle = '#1d3a2a'; // a few pixel pines on the near hill
    for (let i = 1; i < W / 24; i++) { const x = (Math.imul(i, 2246822519) >>> 0) % W, y = Math.round(H * 0.82 - 4 * (1 + Math.sin(x / 9 + 4))) - 1; c.fillRect(x, y - 6, 1, 7); c.fillRect(x - 1, y - 4, 3, 3); c.fillRect(x - 2, y - 1, 5, 2); }
    c.fillStyle = '#5a3a3a';
    for (let x = 0; x < W; x += 2) { const y = Math.round(H * 0.9 + 3 * Math.sin(x / 11)); c.fillRect(x, y, 2, 2); }
  }
  const made = new Map();
  let rows = [], frame = 0;
  function hero(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'hero'; b.dataset.id = r.id;
      b.innerHTML = '<span class="ex" aria-hidden="true">!</span><span class="zz" aria-hidden="true">z z</span><canvas width="16" height="16"></canvas><span class="plate"><span class="nm"></span><span class="what"></span><span class="bar" aria-hidden="true"><i></i></span></span>';
      made.set(r.id, b);
    }
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread); b.row = r;
    b.querySelector('.nm').textContent = r.title;
    b.querySelector('.what').textContent = WHAT[r.status] || 'resting';
    const fill = r.status === 'needs-you' ? 28 : r.status === 'working' ? 55 + hash(r.id) % 40 : r.status === 'snoozed' ? 60 : 100;
    b.querySelector('.bar i').style.setProperty('--fill', fill + '%');
    b.setAttribute('aria-label', `${r.title}: ${WORD[r.status] || 'ready'}`);
    sprite(b.querySelector('canvas'), r, frame);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), by = { need: [], quest: [], camp: [] }, keep = new Set();
    for (const r of list) { by[zoneOf(r)].push(hero(r)); keep.add(r.id); }
    for (const [id, b] of made) if (!keep.has(id)) { b.remove(); made.delete(id); }
    for (const [k, els] of Object.entries(by)) {
      if (els.length) { const now = [...bands[k].children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) bands[k].replaceChildren(...els); } // same order: leave the nodes (and focus) alone
      else { const p = document.createElement('p'); p.className = 'none'; p.textContent = NONE[k]; bands[k].replaceChildren(p); }
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    $('count').textContent = list.length ? `${list.length} hero${list.length === 1 ? '' : 'es'} · ${by.quest.length} questing · ${by.need.length} calling` : '';
    sent.empty($('empty'), rows);
  }
  function paintInv(apps) {
    $('inv').replaceChildren(...apps.map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'slot'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name} (${a.badge})` : a.name); return b;
    }));
  }
  if (!reduce) setInterval(() => { frame++; fire(frame); for (const b of made.values()) if (b.row.status === 'working') sprite(b.querySelector('canvas'), b.row, frame); }, 260);
  fire(0); world(); addEventListener('resize', world);
  $('map').addEventListener('click', e => { const h = e.target.closest('.hero'); if (h) L.chats.open(h.dataset.id, h).catch(() => {}); });
  $('inv').addEventListener('click', e => { const s = e.target.closest('.slot'); if (s) L.apps.open(s.dataset.app, s).catch(() => {}); });
  $('recruit').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.hour = (o && o.hour) || 'dusk'; world(); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintInv).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
