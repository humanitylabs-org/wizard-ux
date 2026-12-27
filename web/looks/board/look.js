/* Board (built-in Look, humanitylabs-org/morning-report#48): a calm task board. Three columns (Needs you, Working,
 * Ready) hold the owner's chats as cards: the title, one line of state and time, a dot when unread, and a strong red
 * left edge when the chat needs him. Apps are small chips in the top bar. Tap a card: Wizard opens that chat; a chip:
 * that app; + New chat: Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for your answer' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  let rows = [];
  const made = new Map(); // one card per chat, kept between paints so a focused card keeps its focus
  function card(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.dataset.id = r.id;
      const t = document.createElement('span'); t.className = 't';
      const s = document.createElement('span'); s.className = 's';
      const st = document.createElement('span'); st.className = 'st';
      const tm = document.createElement('span'); tm.className = 'tm';
      s.append(st, tm);
      const u = document.createElement('span'); u.className = 'u'; u.setAttribute('aria-hidden', 'true');
      b.append(t, s, u); made.set(r.id, b);
    }
    const time = ago(r.time);
    b.querySelector('.t').textContent = r.title; b.querySelector('.st').textContent = say(r); b.querySelector('.tm').textContent = time;
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${[say(r), time, r.unread ? 'unread' : ''].filter(Boolean).join(', ')}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(card(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const col of document.querySelectorAll('.col')) {
      const els = groups[col.dataset.group];
      col.querySelector('.n').textContent = String(els.length);
      col.querySelector('.empty').hidden = els.length > 0;
      const box = col.querySelector('.cards'), now = [...box.children];
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
    const n = list.length, need = groups.needs.length, work = groups.working.length;
    $('count').textContent = n ? [`${n} chat${n === 1 ? '' : 's'}`, need && `${need} need${need === 1 ? 's' : ''} you`, work && `${work} working`].filter(Boolean).join(' · ') : sent.count ? 'All caught up' : 'No chats yet';
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id;
      const ic = document.createElement('span'); ic.className = 'ic'; ic.setAttribute('aria-hidden', 'true');
      ic.textContent = (a.name || '?').trim().charAt(0).toUpperCase();
      const img = document.createElement('img'); img.alt = '';
      img.addEventListener('error', () => { img.hidden = true; img.style.visibility = 'hidden'; });
      if (a.icon) img.src = a.icon; else img.hidden = true;
      ic.append(img);
      const n = document.createElement('span'); n.className = 'nm'; n.textContent = a.name;
      b.append(ic, n);
      if (a.badge) { const k = document.createElement('b'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge} new` : a.name);
      return b;
    }));
  }
  document.querySelector('.cols').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) L.chats.open(c.dataset.id, c).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.density = o.density || 'comfy'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
