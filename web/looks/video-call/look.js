/* Video Call (built-in Look, humanitylabs-org/morning-report#48): an original video-call gallery. Each chat is a
 * participant tile: a soft gradient and a big initial (colours from a hash of the id), the title as a name tag. Working
 * chats are speaking (green ring, sound bars), needs-you chats raise a waving hand, ready chats sit muted (a dot when
 * unread). Tap a tile: Wizard opens that chat; an app button: that app; New chat: Wizard's composer. A call timer counts
 * since load. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const boxes = { hands: $('g-hands'), talking: $('g-talking'), done: $('g-done') };
  const groupOf = r => r.status === 'needs-you' ? 'hands' : r.status === 'working' ? 'talking' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Raised hand, waiting for your answer' : r.status === 'working' ? 'Speaking, working on it' : r.status === 'snoozed' ? 'Muted, snoozed' : r.unread ? 'Muted, new reply' : 'Muted, ready';
  const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const mixh = s => { let h = hash(s); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ (h >>> 16)) >>> 0; };
  const HUES = [212, 262, 328, 16, 38, 158, 188, 292, 120, 236];
  const initial = s => (String(s || '?').trim()[0] || '?').toUpperCase();
  const svg = (box, html, cls) => { const e = document.createElementNS(NS, 'svg'); e.setAttribute('viewBox', box); e.setAttribute('aria-hidden', 'true'); if (cls) e.setAttribute('class', cls); e.innerHTML = html; return e; };
  const HAND = '<path d="M8 21c-2.2-1.4-3.6-3.6-4.3-6.2L3 12.2c-.2-.8.3-1.5 1-1.6.6-.1 1.1.2 1.4.8l1 2.1V5.2c0-.8.6-1.4 1.3-1.4s1.3.6 1.3 1.4V10V3.8c0-.8.6-1.4 1.3-1.4s1.3.6 1.3 1.4V10V4.6c0-.8.6-1.4 1.3-1.4s1.3.6 1.3 1.4V10.6V7c0-.8.6-1.3 1.3-1.3s1.3.5 1.3 1.3v7.4c0 2.9-1.4 5.3-3.5 6.6z"/>';
  const MIC = '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 5.2 2M15 10V6a3 3 0 0 0-3-3M5.5 11a6.5 6.5 0 0 0 10.6 5M18.5 11c0 .8-.1 1.5-.4 2.2M12 17.5V21M3 3l18 18"/>';
  const BARS = '<rect x="1" y="3" width="3" height="12" rx="1.5"/><rect x="6.5" y="3" width="3" height="12" rx="1.5"/><rect x="12" y="3" width="3" height="12" rx="1.5"/>';

  let rows = [];
  const made = new Map(); // one tile per chat, kept between paints so a focused tile keeps its focus
  function tile(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'tile'; b.dataset.id = r.id;
      const h = HUES[mixh(r.id) % HUES.length], av = document.createElement('span'); av.className = 'av'; av.setAttribute('aria-hidden', 'true');
      av.style.backgroundImage = `radial-gradient(circle at 30% 20%, hsl(${h} 45% 34%), transparent 70%), linear-gradient(145deg, hsl(${h} 38% 24%), hsl(${(h + 40) % 360} 42% 13%))`;
      const face = document.createElement('span'); face.className = 'face'; face.style.background = `linear-gradient(145deg, hsl(${h} 75% 80%), hsl(${(h + 25) % 360} 65% 64%))`; av.append(face);
      const when = document.createElement('span'); when.className = 'when';
      const hand = document.createElement('span'); hand.className = 'hand'; hand.append(svg('0 0 24 24', HAND), document.createTextNode('Raised hand'));
      const tag = document.createElement('span'); tag.className = 'tag';
      const t = document.createElement('span'); t.className = 't';
      const dot = document.createElement('span'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
      tag.append(svg('0 0 24 24', MIC, 'mic'), svg('0 0 16 16', BARS, 'bars'), t, dot);
      b.append(av, when, hand, tag); made.set(r.id, b);
    }
    b.querySelector('.face').textContent = initial(r.title);
    b.querySelector('.t').textContent = r.title || 'Untitled chat';
    const w = b.querySelector('.when'), a = ago(r.time); w.textContent = a; w.hidden = !a;
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${[say(r), a].filter(Boolean).join(' · ')}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { hands: [], talking: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(tile(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const k in boxes) {
      const box = boxes[k], els = groups[k], now = [...box.children];
      box.closest('.group').querySelector('.n').textContent = els.length ? `· ${els.length}` : '';
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
    $('count').textContent = `${list.length} participant${list.length === 1 ? '' : 's'}`;
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id; b.title = a.name;
      const ring = document.createElement('span'); ring.className = 'ring'; ring.setAttribute('aria-hidden', 'true'); ring.textContent = initial(a.name);
      if (a.icon) { const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.hidden = true; }); img.src = a.icon; ring.append(img); }
      const n = document.createElement('span'); n.className = 'lbl'; n.textContent = a.name;
      b.append(ring, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge}` : a.name); return b;
    }));
  }
  const t0 = Date.now(), pad = n => String(n).padStart(2, '0');
  const tick = () => { const s = Math.floor((Date.now() - t0) / 1000), h = Math.floor(s / 3600); $('timer').textContent = (h ? `${h}:` : '') + `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  setInterval(tick, 1000);
  document.querySelector('.gallery').addEventListener('click', e => { const c = e.target.closest('.tile'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  Promise.all([L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000);
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
