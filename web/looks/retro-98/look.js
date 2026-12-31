/* Retro 98 (built-in Look, humanitylabs-org/morning-report#48): a late-90s desktop homage drawn fresh in CSS. Three
 * bevelled grey windows (Needs you, Working, Ready) list the owner's chats as rows with small drawn icons: an alert
 * for needs you, a turning hourglass while working, a page when ready. Apps are desktop icons and Start menu items.
 * Tap a row: Wizard opens that chat; an app: that app; New chat: Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent')); // finished chats: one button, never rows on this screen (issue 3271)
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'now'; if (m < 60) return `${m} min`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h`;
    const d = Math.round(h / 24); return `${d} d`;
  };
  const say = r => r.status === 'needs-you' ? 'Waiting for your answer' : r.status === 'working' ? 'Working on it' : r.status === 'snoozed' ? 'Snoozed' : r.unread ? 'New reply' : 'Ready';
  const icon = r => r.status === 'needs-you' ? 'alert' : r.status === 'working' ? 'glass' : r.status === 'snoozed' ? 'zz' : 'doc';
  let rows = [];
  const made = new Map(); // one row per chat, kept between paints so a focused row keeps its focus
  function row(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'row'; b.dataset.id = r.id;
      const ic = document.createElement('span'); ic.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span'); t.className = 't';
      const s = document.createElement('span'); s.className = 's';
      b.append(ic, t, s); made.set(r.id, b);
    }
    b.firstChild.className = `ic ${icon(r)}`;
    b.querySelector('.t').textContent = r.title; b.querySelector('.s').textContent = r.status === 'snoozed' ? 'Snoozed' : ago(r.time);
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${[say(r), ago(r.time)].filter(Boolean).join(', ')}`);
    return b;
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 60), groups = { needs: [], working: [], done: [] };
    for (const r of list) groups[groupOf(r)].push(row(r));
    const keep = new Set(list.map(r => r.id)); for (const id of made.keys()) if (!keep.has(id)) made.delete(id);
    for (const w of document.querySelectorAll('.win[data-group]')) {
      const els = groups[w.dataset.group], unread = els.filter(b => b.dataset.unread === 'true').length;
      w.querySelector('.n').textContent = `${els.length} chat${els.length === 1 ? '' : 's'}${unread ? ` · ${unread} unread` : ''}`;
      w.querySelector('.empty').hidden = els.length > 0;
      const box = w.querySelector('.list'), now = [...box.children];
      if (now.length !== els.length || now.some((c, i) => c !== els[i])) box.replaceChildren(...els); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true });
    sent.empty($('empty'), rows);
    const need = groups.needs.length;
    $('count').textContent = `${list.length} chat${list.length === 1 ? '' : 's'}${need ? ` · ${need} need${need === 1 ? 's' : ''} you` : ''}`;
  }
  const TILES = ['#ffe28a', '#a8e0ff', '#c6f0b0', '#ffc2b8', '#e0c8ff', '#ffd6a0'];
  function app(a, i, cls) {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls === 'mi' ? 'mi' : `app ${cls}`; b.dataset.app = a.id; // Start menu items are .mi (the desktop icons are the .app row)
    if (cls === 'mi') b.setAttribute('role', 'menuitem');
    const tile = document.createElement('span'); tile.className = 'tile'; tile.setAttribute('aria-hidden', 'true');
    tile.textContent = (a.name || '?').trim().charAt(0).toUpperCase(); tile.style.background = TILES[i % TILES.length];
    const img = document.createElement('img'); img.alt = '';
    img.addEventListener('error', () => { img.hidden = true; img.style.visibility = 'hidden'; });
    if (a.icon) img.src = a.icon; else img.hidden = true;
    tile.append(img);
    const n = document.createElement('span'); n.className = 'nm'; n.textContent = a.name;
    b.append(tile, n);
    if (a.badge) { const k = document.createElement('b'); k.className = 'badge'; k.textContent = a.badge; b.append(k); }
    b.setAttribute('aria-label', a.badge ? `${a.name}, ${a.badge} new` : a.name);
    return b;
  }
  function paintApps(apps) {
    const list = apps.slice(0, 24);
    $('icons').replaceChildren(...list.map((a, i) => app(a, i, 'icon')));
    $('menu-apps').replaceChildren(...list.map((a, i) => app(a, i, 'mi')));
  }
  // Start menu: toggles from Start; Escape or a click outside closes it.
  const menu = $('menu'), start = $('start');
  // Back closes the open Start menu first (wizard-ux AGENTS.md: Back closes the top overlay): a CloseWatcher in the
  // Look's own page takes Android / browser Back and Esc while the menu is open; tapping away from the Look closes it too.
  let watcher = null;
  const openMenu = on => {
    menu.hidden = !on; start.setAttribute('aria-expanded', String(on)); start.classList.toggle('down', on);
    if (on) {
      $('new-menu').focus({ preventScroll: true });
      if (!watcher && 'CloseWatcher' in window) try { watcher = new window.CloseWatcher(); watcher.onclose = () => { watcher = null; openMenu(false); start.focus({ preventScroll: true }); }; } catch (_) { watcher = null; }
    } else if (watcher) { const w = watcher; watcher = null; try { w.destroy(); } catch (_) {} }
  };
  window.addEventListener('blur', () => { if (!menu.hidden) openMenu(false); });
  start.addEventListener('click', e => { e.stopPropagation(); openMenu(menu.hidden); });
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) openMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { openMenu(false); start.focus(); } });
  menu.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  });
  const compose = () => L.compose.open().catch(() => {});
  $('new').addEventListener('click', compose);
  $('new-menu').addEventListener('click', () => { openMenu(false); compose(); });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-app]'); if (a) { if (!menu.hidden) openMenu(false); L.apps.open(a.dataset.app, a).catch(() => {}); return; }
    const r = e.target.closest('.row'); if (r) L.chats.open(r.dataset.id, r).catch(() => {});
  });
  const tick = () => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  tick(); setInterval(() => { tick(); }, 15000);
  const opts = o => { document.body.dataset.text = o.text || 'normal'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => {}), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
  setInterval(paint, 60000); // keeps "5 min" right
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
