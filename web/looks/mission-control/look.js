/* Mission Control (built-in Look, wizard-os issue 1743): a green control-room screen. Each chat is a status feed on
 * the console wall with a lamp and a ticking feed line: working feeds are LIVE (blinking lamp, the line keeps
 * ticking), ones that need you raise an amber ALERT, ready ones sit at steady green NOMINAL (STANDBY and dimmed when
 * snoozed). Apps are console buttons along the deck. Tap a feed: Wizard opens that chat; a button: that app;
 * Transmit: Wizard's own composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const bankOf = r => r.status === 'needs-you' ? 'alert' : r.status === 'working' ? 'live' : 'nominal';
  const WORD = { 'needs-you': 'ALERT', working: 'LIVE', ready: 'NOMINAL', snoozed: 'STANDBY' };
  const SAY = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const LINES = { 'needs-you': ['AWAITING GO / NO-GO', 'HOLDING FOR CREW INPUT'], working: ['DOWNLINK ACTIVE', 'TELEMETRY STREAMING', 'PROCESSING'],
    ready: ['ALL SYSTEMS NOMINAL', 'NEW REPORT ON FILE', 'READY FOR REVIEW'], snoozed: ['CHANNEL ON STANDBY'] };
  const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const ago = t => { const m = Math.max(0, Math.round((Date.now() - (+t || 0)) / 6e4)); return !t ? '' : m < 60 ? `T+${m}M` : m < 1440 ? `T+${Math.round(m / 60)}H` : `T+${Math.round(m / 1440)}D`; };
  let rows = [], tick = 0;
  const made = new Map(); // one feed per chat, kept between paints so focus stays put
  function line(r) {
    const set = LINES[r.status] || LINES.ready, h = hash(r.id);
    if (r.status === 'ready') return r.unread ? set[1] : set[h % 2 ? 0 : 2];
    if (r.status !== 'working') return set[h % set.length];
    const hex = (Math.imul(h ^ (tick * 40503), 2654435761) >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
    return `${set[(h + tick) % set.length]} · ${hex}`;
  }
  function feed(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'feed'; b.dataset.id = r.id;
      b.innerHTML = '<span class="lamp" aria-hidden="true"></span><span class="t"></span><span class="w"></span><span class="ln"></span><span class="tm"></span>';
      made.set(r.id, b);
    }
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread); b.row = r;
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.w').textContent = WORD[r.status] || 'NOMINAL';
    b.querySelector('.ln').textContent = line(r);
    b.querySelector('.tm').textContent = ago(r.time);
    b.setAttribute('aria-label', `${r.title}: ${SAY[r.status] || 'ready'}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), banks = { alert: [], live: [], nominal: [] };
    for (const r of list) banks[bankOf(r)].push(feed(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const sec of document.querySelectorAll('.bank')) {
      const els = banks[sec.dataset.group], box = sec.querySelector('.feeds');
      sec.querySelector('.n').textContent = String(els.length).padStart(2, '0');
      if (!els.length) { const p = document.createElement('p'); p.className = 'none'; p.textContent = sec.dataset.group === 'alert' ? 'No alerts. Board is green.' : sec.dataset.group === 'live' ? 'No live feeds.' : 'Nothing on file yet.'; box.replaceChildren(p); continue; }
      const now = [...box.children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    $('count').textContent = list.length ? `${list.length} FEEDS · ${banks.live.length} LIVE · ${banks.alert.length} ALERT` : 'NO SIGNAL';
    sent.empty($('empty'), rows);
  }
  function paintConsoles(apps) {
    $('consoles').replaceChildren(...apps.map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'console'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(img, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge}` : a.name); return b;
    }));
  }
  const clock = () => { const d = new Date(); $('clock').textContent = `MET ${[d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join(':')}`; };
  setInterval(() => { tick++; clock(); for (const b of made.values()) if (b.row.status === 'working') b.querySelector('.ln').textContent = line(b.row); }, 1000);
  setInterval(paint, 60000); // keeps the T+ times right
  clock();
  $('wall').addEventListener('click', e => { const f = e.target.closest('.feed'); if (f) L.chats.open(f.dataset.id, f).catch(() => {}); });
  $('consoles').addEventListener('click', e => { const c = e.target.closest('.console'); if (c) L.apps.open(c.dataset.app, c).catch(() => {}); });
  $('transmit').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.scanlines = o.scanlines === false ? 'off' : 'on'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintConsoles).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
