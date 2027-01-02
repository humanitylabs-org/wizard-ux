/* Office (built-in Look, wizard-ux issue 3044): a pixel office. Each chat is a worker at a desk: typing while it
 * works, hand up with a "!" when it needs you, feet up when it's ready, asleep when snoozed. Apps are doors on the back
 * wall. Tap a worker: Wizard opens that chat; a door: that app; Talk: Wizard's own voice. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, floor = document.getElementById('floor'), doors = document.getElementById('doors');
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const SHIRTS = ['#3f7cc8', '#c8553f', '#4fa06b', '#9a5fc8', '#d39a2b', '#2fa3a3', '#c84f8a', '#6b7a8f'];
  const SKIN = ['#f1c7a0', '#d9a37b', '#a8714f', '#7a4e33'], HAIR = ['#2a1d14', '#6b3f1d', '#c99a4b', '#1b1b1b', '#8a8a8a'];
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const px = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  // One 32 x 32 sprite: the desk and monitor, the worker in their pose for this status and frame.
  function draw(cv, row, frame) {
    const c = cv.getContext('2d'), h = hash(row.id), shirt = SHIRTS[h % SHIRTS.length], skin = SKIN[(h >> 3) % SKIN.length], hair = HAIR[(h >> 5) % HAIR.length];
    c.clearRect(0, 0, 32, 32);
    const st = row.status, done = st === 'ready' && !row.unread;
    // chair back
    px(c, 10, 12, 12, 10, '#3a2c22');
    // worker
    const lean = done ? -2 : 0, nod = st === 'snoozed' ? 3 : 0;
    px(c, 12 + lean, 15 + nod, 8, 8, shirt);                         // body
    px(c, 12 + lean, 8 + nod, 8, 7, skin);                            // head
    px(c, 12 + lean, 7 + nod, 8, 3, hair);                            // hair
    if (st !== 'snoozed') { px(c, 14 + lean, 11 + nod, 1, 1, '#1b1b1b'); px(c, 17 + lean, 11 + nod, 1, 1, '#1b1b1b'); }
    else px(c, 14, 12 + nod, 4, 1, '#1b1b1b');
    // desk
    px(c, 3, 20, 26, 3, '#a8743f'); px(c, 3, 23, 26, 1, '#6e4a26'); px(c, 5, 24, 2, 7, '#6e4a26'); px(c, 25, 24, 2, 7, '#6e4a26');
    // monitor
    const glow = st === 'working' ? (frame % 2 ? '#7fe0ff' : '#4fc3f7') : '#2e3b47';
    px(c, 4, 12, 8, 7, '#222'); px(c, 5, 13, 6, 5, glow); px(c, 7, 19, 2, 1, '#222');
    if (st === 'working') { // arms typing
      px(c, 9, 18 - (frame % 2), 4, 2, skin); px(c, 19, 18 - ((frame + 1) % 2), 4, 2, skin);
    } else if (st === 'needs-you') { // hand up and a "!"
      px(c, 20, 4 - (frame % 2), 2, 8, skin); px(c, 20, 2 - (frame % 2), 3, 3, skin);
      px(c, 26, 1, 3, 6, '#e0453a'); px(c, 26, 8, 3, 2, '#e0453a');
    } else if (done) { // feet up on the desk, a mug
      px(c, 18, 17, 9, 3, '#2a2a3a'); px(c, 26, 16, 3, 3, '#1b1b1b'); px(c, 22, 17, 3, 3, '#f5f5f5'); px(c, 25, 18, 1, 1, '#f5f5f5');
    } else if (st === 'snoozed') { // asleep: z
      px(c, 22, 3 + (frame % 2), 4, 1, '#fbeed3'); px(c, 24, 4 + (frame % 2), 1, 1, '#fbeed3'); px(c, 23, 5 + (frame % 2), 1, 1, '#fbeed3'); px(c, 22, 6 + (frame % 2), 4, 1, '#fbeed3');
    } else { // unread reply: a paper on the desk
      px(c, 14, 18, 6, 2, '#ffffff'); px(c, 9, 18, 3, 2, skin); px(c, 20, 18, 3, 2, skin);
    }
  }
  let rows = [], frame = 0;
  function paint() {
    const list = rows.slice(0, 40), keep = new Set(list.map(r => r.id));
    for (const el of [...floor.children]) if (!keep.has(el.dataset.id)) el.remove();
    list.forEach((r, i) => {
      let el = floor.children[i];
      if (!el || el.dataset.id !== r.id) { const old = [...floor.children].find(n => n.dataset.id === r.id); el = old || Object.assign(document.createElement('button'), { type: 'button', className: 'desk', innerHTML: '<canvas width="32" height="32"></canvas><span class="nm"></span>' }); el.dataset.id = r.id; floor.insertBefore(el, floor.children[i] || null); }
      el.dataset.status = r.status; el.dataset.unread = String(!!r.unread); el.row = r;
      el.querySelector('.nm').textContent = r.title;
      el.setAttribute('aria-label', `${r.title}: ${r.status === 'needs-you' ? 'needs you' : r.status}`);
      draw(el.querySelector('canvas'), r, frame);
    });
    sent.empty(document.getElementById('empty'), rows);
  }
  setInterval(() => { frame++; for (const el of floor.children) if (el.row && el.row.status !== 'ready') draw(el.querySelector('canvas'), el.row, frame); }, 420);
  function paintDoors(apps) {
    doors.replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'door'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.name); return b;
    }));
  }
  floor.addEventListener('click', e => { const d = e.target.closest('.desk'); if (d) L.chats.open(d.dataset.id, d).catch(() => {}); });
  doors.addEventListener('click', e => { const d = e.target.closest('.door'); if (d) L.apps.open(d.dataset.app, d).catch(() => {}); });
  document.getElementById('talk').addEventListener('click', () => L.voice.start().catch(() => {}));
  const opts = o => { document.body.dataset.lights = o.lights || 'day'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }), L.apps.list().then(paintDoors).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
