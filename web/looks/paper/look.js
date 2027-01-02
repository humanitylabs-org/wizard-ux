/* Paper (built-in Look, humanitylabs-org/morning-report#48): the owner's chats printed on one calm white sheet, like the
 * Morning Report. A masthead with today's date, an index line of his apps, then three sections in black ink: Needs your
 * answer (the lead stories), In progress, Ready. Each chat is a story: a serif headline and one italic line of state and
 * time. Tap a story: Wizard opens that chat; an app in the index: that app; Write a note: Wizard's composer. No
 * animation. Uses only the Look API. */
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
  const made = new Map(); // one story per chat, kept between paints so a focused story keeps its focus
  function story(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'story'; b.dataset.id = r.id;
      const h = document.createElement('span'); h.className = 'hl';
      const k = document.createElement('span'); k.className = 'dek';
      b.append(h, k); made.set(r.id, b);
    }
    const line = [say(r), ago(r.time)].filter(Boolean).join(' · ');
    b.querySelector('.hl').textContent = r.title; b.querySelector('.dek').textContent = line;
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${line}${r.unread ? ', unread' : ''}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(story(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const sec of document.querySelectorAll('.sec')) {
      const els = groups[sec.dataset.group];
      sec.querySelector('.none').hidden = els.length > 0;
      const box = sec.querySelector('.stories'), now = [...box.children];
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
    const n = list.length, need = groups.needs.length;
    $('date').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('edition').textContent = n ? `${n} chat${n === 1 ? '' : 's'}${need ? ` · ${need} for you` : ''}` : sent.count ? 'All caught up' : 'No chats yet';
  }
  function paintApps(apps) {
    $('apps').replaceChildren(...apps.slice(0, 24).map(a => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'app'; b.dataset.app = a.id;
      const img = document.createElement('img'); img.alt = ''; img.className = 'ic';
      img.addEventListener('error', () => { img.hidden = true; });
      if (a.icon) img.src = a.icon; else img.hidden = true;
      const n = document.createElement('span'); n.className = 'nm'; n.textContent = a.name; b.append(img, n);
      if (a.badge) { const k = document.createElement('sup'); k.textContent = a.badge; b.append(k); }
      b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge} new` : a.name);
      return b;
    }));
  }
  document.querySelector('.sheet').addEventListener('click', e => { const s = e.target.closest('.story'); if (s) L.chats.open(s.dataset.id, s).catch(() => {}); });
  $('apps').addEventListener('click', e => { const a = e.target.closest('.app'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.type = o.type === 'large' ? 'large' : 'regular'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => { paint(); L.ready(); });
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min ago" and the date right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
