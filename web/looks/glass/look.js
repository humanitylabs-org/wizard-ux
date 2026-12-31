/* Glass (built-in Look, humanitylabs-org/morning-report#48): frosted glass over the owner's wallpaper. The wallpaper
 * comes from theme.get() (wallpaper, then Wizard's own wallpapers); Shuffle crossfades to the next one, and falls back
 * to four built-in gradient scenes when there are none or none load. Chats are frosted panes in three groups (Needs
 * you, Working, Done), apps are pills in a frosted dock, + New chat opens Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const boxes = { needs: $('g-needs'), working: $('g-working'), done: $('g-done') };
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for your answer' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  const TAG = { 'needs-you': 'Needs you', working: 'Working' };
  const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const HUES = [['#9ff3f0', '#5ee0e6'], ['#ffd9a8', '#ffb36b'], ['#d9c8ff', '#a98bff'], ['#c4f5b8', '#7fdc8a'], ['#ffc8dc', '#ff8fb5'], ['#bfe0ff', '#7ab8ff']];

  // Wallpaper: two layers crossfade. Pictures first (preloaded, skipped on error), then CSS scenes.
  const SCENES = ['aurora', 'dusk', 'sea', 'meadow'], layers = [$('wa'), $('wb')];
  let walls = [], pi = -1, si = -1, front = 0;
  const okUrl = u => typeof u === 'string' && /^(https?:|\/|data:image\/)/.test(u);
  function put(fn) {
    const next = layers[1 - front]; next.className = 'layer'; next.style.backgroundImage = ''; fn(next);
    requestAnimationFrame(() => { next.classList.add('on'); layers[front].classList.remove('on'); front = 1 - front; });
  }
  function scene() { si = (si + 1) % SCENES.length; put(el => el.classList.add(SCENES[si])); }
  function photo(start) {
    if (!walls.length) return scene();
    const i = (start) % walls.length, url = walls[i], img = new Image();
    img.onload = () => { pi = i; put(el => { el.style.backgroundImage = `url("${url.replace(/["\\]/g, '\\$&')}")`; }); };
    img.onerror = () => { walls.splice(i, 1); if (pi >= i) pi--; walls.length ? photo(i) : scene(); };
    img.src = url;
  }
  $('shuffle').addEventListener('click', () => walls.length ? photo(pi + 1) : scene());
  function wall(t) {
    const list = [t && t.wallpaper, ...((t && Array.isArray(t.wallpapers)) ? t.wallpapers : [])].filter(okUrl);
    walls = [...new Set(list)]; photo(0);
  }

  let rows = [];
  const made = new Map(); // one pane per chat, kept between paints so a focused pane keeps its focus
  function pane(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'pane glass'; b.dataset.id = r.id;
      const orb = document.createElement('span'); orb.className = 'orb'; orb.setAttribute('aria-hidden', 'true');
      const [a, c] = HUES[hash(r.id) % HUES.length]; orb.style.background = `linear-gradient(135deg, ${a}, ${c})`;
      const t = document.createElement('span'); t.className = 't';
      const s = document.createElement('span'); s.className = 's';
      const g = document.createElement('span'); g.className = 'tag';
      const w = document.createElement('span'); w.className = 'w'; w.append(g, s);
      b.append(orb, t, w); made.set(r.id, b);
    }
    b.querySelector('.orb').textContent = (String(r.title || '?').trim()[0] || '?').toUpperCase();
    b.querySelector('.t').textContent = r.title || 'Untitled chat';
    const s = b.querySelector('.s'), g = b.querySelector('.tag');
    s.textContent = [TAG[r.status] ? '' : say(r), ago(r.time)].filter(Boolean).join(' · ');
    g.textContent = TAG[r.status] || ''; g.hidden = !TAG[r.status];
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${[say(r), ago(r.time)].filter(Boolean).join(' · ')}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(pane(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const k in boxes) {
      const box = boxes[k], els = groups[k], now = [...box.children];
      box.closest('.group').querySelector('.n').textContent = els.length ? `· ${els.length}` : '';
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els);
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
    const n = groups.needs.length, w = groups.working.length;
    $('count').textContent = list.length ? `${list.length} chat${list.length === 1 ? '' : 's'} · ${n} need${n === 1 ? 's' : ''} you · ${w} working` : sent.count ? 'All caught up' : 'No chats yet';
  }
  function paintApps(apps) {
    $('dock').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id; b.title = a.name;
      const ic = document.createElement('span'); ic.className = 'ic'; ic.setAttribute('aria-hidden', 'true');
      ic.textContent = (String(a.name || '?').trim()[0] || '?').toUpperCase();
      if (a.icon) { const img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.hidden = true; }); img.src = a.icon; ic.append(img); }
      const n = document.createElement('span'); n.textContent = a.name;
      b.append(ic, n); if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge}` : a.name); return b;
    }));
  }
  document.querySelector('.page').addEventListener('click', e => { const c = e.target.closest('.pane'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('dock').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  Promise.all([L.theme.get().then(wall).catch(() => wall(null)), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000);
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
