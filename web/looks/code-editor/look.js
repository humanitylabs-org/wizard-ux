/* Code Editor (built-in Look, wizard-os issue 1743): the owner's chats as files in a dark code editor. The Explorer
 * has needs-you/, working/ and ready/ folders; each chat is a file (a slug of its title plus .todo, .wip or .md) with
 * its real title under it. welcome.md sums the chats up in coloured code (counts per state only, never message text),
 * the status bar repeats the counts and the activity bar holds the apps as icons. Tap a file: Wizard opens that chat;
 * an icon: that app; New file: Wizard's composer. Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent'), { label: 'sent', back: 'back to inbox' }); // finished chats: one button, never rows on this screen (issue 3271)
  const DIRS = [['needs', 'needs-you/', 'todo'], ['working', 'working/', 'wip'], ['done', 'ready/', 'md']];
  const WORD = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const MARK = { 'needs-you': '!', working: '', ready: '✓', snoozed: 'z' };
  const NONE = { needs: 'empty: nothing needs you', working: 'empty: nothing running', done: 'empty: nothing new to read' };
  const groupOf = r => r.status === 'needs-you' ? 'needs' : r.status === 'working' ? 'working' : 'done';
  const slug = t => (String(t).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'untitled');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const made = new Map(), folders = {};
  let rows = [];
  for (const [k, name] of DIRS) {
    const d = el('section', 'fold'); d.dataset.group = k; d.setAttribute('aria-label', name);
    const h = el('p', 'dir'); h.append(el('i'), name, el('span', 'n'));
    d.append(h, el('div', 'files')); folders[k] = d; $('tree').append(d);
  }
  function file(r) {
    let b = made.get(r.id);
    if (!b) {
      b = el('button', 'f'); b.type = 'button'; b.dataset.id = r.id;
      const ic = el('i', 'fi'); ic.setAttribute('aria-hidden', 'true');
      const mk = el('span', 'mk'); mk.setAttribute('aria-hidden', 'true');
      b.append(ic, el('span', 'fn'), mk, el('span', 'tt')); made.set(r.id, b);
    }
    const ext = r.status === 'snoozed' ? 'md' : DIRS.find(d => d[0] === groupOf(r))[2];
    b.querySelector('.fi').className = 'fi ' + (r.status === 'snoozed' ? 'zz' : ext);
    b.querySelector('.fn').textContent = `${slug(r.title)}.${ext}`;
    b.querySelector('.tt').textContent = r.title;
    b.querySelector('.mk').textContent = MARK[r.status] || '';
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.setAttribute('aria-label', `${r.title}: ${WORD[r.status] || 'ready'}`);
    return b;
  }
  // welcome.md: one array per line of [class, text] pieces; counts only
  function code(n) {
    const lines = [
      [['c', '// welcome.md: what your chats are doing right now']],
      [],
      [['k', 'const '], ['x', 'chats'], ['', ' = {']],
      [['p', '  needsYou'], ['', ': '], ['u', String(n.needs)], ['', ','], ['c', n.needs ? '   // waiting for your answer' : '   // all clear']],
      [['p', '  working'], ['', ': '], ['u', String(n.working)], ['', ',']],
      [['p', '  ready'], ['', ': '], ['u', String(n.done)], ['', ','], ['c', n.snoozed ? `      // ${n.snoozed} snoozed` : '']],
      [['', '};']],
      [],
      n.needs ? [['k', 'if '], ['', '(chats.needsYou) '], ['x', 'open'], ['', '('], ['s', '"needs-you/"'], ['', ');']] : [['k', 'return '], ['s', '"nothing needs you"'], ['', ';']],
      [['c', '// New file starts a chat']],
    ];
    $('code').replaceChildren(...lines.map((parts, i) => {
      const li = el('li', i === lines.length - 1 ? 'cur' : '');
      for (const [c, t] of parts) if (t) li.append(c ? el('span', c, t) : t);
      if (i === lines.length - 1) { const k = el('span', 'caret'); k.setAttribute('aria-hidden', 'true'); li.append(' ', k); }
      return li;
    }));
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), by = { needs: [], working: [], done: [] }, keep = new Set();
    for (const r of list) { by[groupOf(r)].push(file(r)); keep.add(r.id); }
    for (const [id, b] of made) if (!keep.has(id)) { b.remove(); made.delete(id); }
    for (const [k] of DIRS) {
      folders[k].querySelector('.n').textContent = String(by[k].length);
      const box = folders[k].querySelector('.files'), want = by[k].length ? by[k] : null, now = [...box.children];
      if (!want) { if (!box.querySelector('.none')) box.replaceChildren(el('p', 'none', NONE[k])); }
      else if (now.length !== want.length || now.some((c, i) => c !== want[i])) box.replaceChildren(...want); // same order: leave the nodes (and focus) alone
    }
    if (had && had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); // moved to another group: keep a keyboard user's place
    const n = { needs: by.needs.length, working: by.working.length, done: by.done.length, snoozed: list.filter(r => r.status === 'snoozed').length };
    code(n);
    $('st').replaceChildren(el('span', '', '⎇ main'), el('span', '', `! ${n.needs} needs you`), el('span', '', `↻ ${n.working} working`), el('span', '', `✓ ${n.done} ready`), el('span', 'r', 'welcome.md · UTF-8 · Wizard'));
    sent.empty($('empty'), rows);
  }
  function paintApps(apps) {
    $('act').replaceChildren(...apps.map(a => {
      const b = el('button', 'ap'); b.type = 'button'; b.dataset.app = a.id; b.title = a.name;
      const img = el('img'); img.alt = ''; img.addEventListener('error', () => { img.style.visibility = 'hidden'; }); if (a.icon) img.src = a.icon;
      b.append(img); if (a.badge) b.append(el('b', '', a.badge));
      b.setAttribute('aria-label', a.badge ? `${a.name} (${a.badge})` : a.name); return b;
    }));
  }
  $('tree').addEventListener('click', e => { const f = e.target.closest('.f'); if (f) L.chats.open(f.dataset.id, f).catch(() => {}); });
  $('act').addEventListener('click', e => { const a = e.target.closest('.ap'); if (a) L.apps.open(a.dataset.app, a).catch(() => {}); });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  const opts = o => { document.body.dataset.theme = (o && o.theme) || 'midnight'; };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); }).catch(() => {});
})();
// Alerts and drafts, as Classic's Inbox shows them (wizard-ux issue 3217).
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'));
