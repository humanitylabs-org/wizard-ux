/* Terminal (built-in Look, wizard-os issue 1743): the owner's chats as the output of `chats --status` in a green-on-black
 * terminal. Each chat is one text line under "# needs you", "# working" or "# ready" with a [WAIT], [RUN ] or [READ]
 * tag; apps are "[mail] [calendar]" words, the open ones after `$ apps --open` and the rest after `$ apps --all`
 * (wizard-ux issue 3206); `$ new` opens Wizard's composer. Text only, no icons.
 * Tap a line: Wizard opens that chat; a bracketed word: that app. Keyboard: ↑ / ↓ walk the lines and brackets, ← / →
 * the brackets, Enter opens; ⌥1-9 and ⌥0 open the chats waiting on you (as numbered while ⌥ is held), every other ⌥ key
 * is Wizard's own (look-api.js sends it). Uses only the Look API. */
(() => {
  'use strict';
  const L = window.WizardLook, $ = id => document.getElementById(id);
  const sent = L.sent.mount(document.getElementById('wl-sent'), { label: 'sent', back: 'back to inbox' }); // finished chats: one button, never rows on this screen (issue 3271)
  const lists = { wait: $('l-wait'), run: $('l-run'), done: $('l-done') };
  const groupOf = r => r.status === 'needs-you' ? 'wait' : r.status === 'working' ? 'run' : 'done';
  const TAG = { wait: '[WAIT]', run: '[RUN ]', done: '[READ]' };
  const WORD = { 'needs-you': 'needs you', working: 'working', ready: 'ready', snoozed: 'snoozed' };
  const NONE = { wait: 'nothing waiting on you.', run: 'no jobs running.', done: 'nothing new to read.' };
  const ago = t => {
    const m = Math.round((Date.now() - (+t || 0)) / 6e4);
    if (!t || m < 0) return ''; if (m < 1) return 'now'; if (m < 60) return m + 'm';
    const h = Math.round(m / 60); return h < 24 ? h + 'h' : Math.round(h / 24) + 'd';
  };
  const made = new Map();
  let rows = [];
  function line(r) {
    let b = made.get(r.id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'ln'; b.dataset.id = r.id;
      for (const c of ['tag', 't', 'ago']) { const s = document.createElement('span'); s.className = c; b.append(s); }
      made.set(r.id, b);
    }
    const g = groupOf(r);
    b.dataset.status = r.status; b.dataset.unread = String(!!r.unread);
    b.querySelector('.tag').textContent = r.status === 'snoozed' ? '[ZZZ ]' : TAG[g];
    b.querySelector('.t').textContent = r.title;
    b.querySelector('.ago').textContent = ago(r.time);
    b.setAttribute('aria-label', `${r.title}: ${WORD[r.status] || 'ready'}`);
    return b;
  }
  function heading(id, label, n) {
    const h = $(id); h.textContent = label + ' ';
    const s = document.createElement('span'); s.className = 'n'; s.textContent = `(${n})`; h.append(s);
  }
  function paint() {
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('button[data-id]');
    const list = rows.slice(0, 48), groups = { wait: [], run: [], done: [] }, keep = new Set();
    for (const r of list) { groups[groupOf(r)].push(line(r)); keep.add(r.id); }
    for (const [id, b] of made) if (!keep.has(id)) { b.remove(); made.delete(id); }
    for (const [k, els] of Object.entries(groups)) {
      if (els.length) { const now = [...lists[k].children]; if (now.length !== els.length || now.some((c, i) => c !== els[i])) lists[k].replaceChildren(...els); } // same order: leave the nodes (and focus) alone
      else { const p = document.createElement('p'); p.className = 'none'; p.textContent = NONE[k]; lists[k].replaceChildren(p); }
    }
    // moved to another group: keep a keyboard user's place, only while Terminal has the keyboard (never pull it back from an app beside it)
    if (had && had.isConnected && document.activeElement !== had && keyboardHere()) had.focus({ preventScroll: true });
    heading('h-wait', '# needs you', groups.wait.length); heading('h-run', '# working', groups.run.length); heading('h-done', '# ready', groups.done.length);
    $('count').textContent = list.length ? `${list.length} chat${list.length === 1 ? '' : 's'}: ${groups.wait.length} waiting, ${groups.run.length} running, ${groups.done.length} ready` : '';
    sent.empty($('empty'), rows);
  }
  // Does Terminal have the keyboard now (not an app the owner opened beside it)?
  const keyboardHere = () => typeof document.hasFocus !== 'function' || document.hasFocus();
  const nameOf = a => String(a.name || a.id).toLowerCase();
  function paintApps(rows) {
    const list = (Array.isArray(rows) ? rows : []).slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    // a keyboard user's place survives the repaint, only while Terminal has the keyboard (an app opened beside it keeps it)
    const had = keyboardHere() ? document.activeElement?.closest?.('button[data-app]')?.dataset.app : '';
    const open = list.filter(a => a.open === true);
    if (open.length) $('apps-open').replaceChildren(...open.map(bracket));
    else { const p = document.createElement('p'); p.className = 'none'; p.textContent = 'no apps open.'; $('apps-open').replaceChildren(p); }
    $('apps').replaceChildren(...list.filter(a => a.open !== true).map(bracket));
    if (had) [...document.querySelectorAll('button[data-app]')].find(b => b.dataset.app === had)?.focus({ preventScroll: true });
  }
  function bracket(a) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.app = a.id;
    b.append('[' + nameOf(a));
    if (a.badge) { const k = document.createElement('b'); k.textContent = ' ' + a.badge; b.append(k); }
    b.append(']');
    b.setAttribute('aria-label', a.badge ? `${a.name} (${a.badge})` : a.name); return b;
  }
  // ⌥ held: the chats waiting on you are numbered 1-9 then 0 (Wizard's own numbering), `new` shows N.
  const waiting = () => [...lists.wait.querySelectorAll('button[data-id]')].slice(0, 10);
  function keys(on) {
    clearTimeout(keys.t);
    for (const b of lists.wait.querySelectorAll('button[data-id]')) delete b.dataset.key;
    if (on) waiting().forEach((b, i) => { b.dataset.key = String((i + 1) % 10); });
    if (on) document.body.dataset.keys = 'true'; else delete document.body.dataset.keys;
  }
  const items = () => [...$('tty').querySelectorAll('button')].filter(b => b.getClientRects().length);
  document.addEventListener('keydown', e => {
    if (e.key === 'Alt') { if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.shiftKey) { clearTimeout(keys.t); keys.t = setTimeout(() => keys(true), 300); } return; }
    keys(false);
    const d = /^Digit(\d)$/.exec(e.code || '');
    if (d && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const b = waiting()[(+d[1] + 9) % 10];
      if (b) { e.preventDefault(); if (!e.repeat) L.chats.open(b.dataset.id, b).catch(() => {}); }
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const inApps = !!document.activeElement?.closest?.('.apps');
    const step = e.key === 'ArrowDown' || (inApps && e.key === 'ArrowRight') ? 1 : e.key === 'ArrowUp' || (inApps && e.key === 'ArrowLeft') ? -1 : 0;
    if (!step) return;
    const all = items(); if (!all.length) return;
    e.preventDefault();
    const i = all.indexOf(document.activeElement);
    const to = all[i < 0 ? (step > 0 ? 0 : all.length - 1) : Math.min(all.length - 1, Math.max(0, i + step))];
    to.focus(); to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  document.addEventListener('keyup', e => { if (e.key === 'Alt' || !e.altKey) keys(false); });
  window.addEventListener('blur', () => keys(false));
  $('tty').addEventListener('click', e => {
    const c = e.target.closest('button[data-id]'); if (c) { L.chats.open(c.dataset.id, c).catch(() => {}); return; }
    const a = e.target.closest('button[data-app]'); if (a) L.apps.open(a.dataset.app, a).catch(() => {});
  });
  $('new').addEventListener('click', () => L.compose.open().catch(() => {}));
  /* `$ status` (wizard-ux issue 3204): one line of Home's Server and AI cards, from system.get and ai.usage.
   * "cpu 12% · mem 40% · disk 63% (82 GB free) · claude 34% · chatgpt 8%"; what Home flags goes on the line under it. */
  let sys = null, ai = [], showSys = true;
  const val = (name, v, hot) => { const b = document.createElement('b'); b.textContent = v == null ? '--' : v + '%'; if (v != null && v >= hot) b.className = 'hot'; return [name + ' ', b]; };
  function paintSys() {
    $('sys').hidden = !showSys || (!sys && !ai.length);
    if ($('sys').hidden) return;
    const parts = [];
    if (sys) {
      parts.push(val('cpu', sys.cpu, 90), val('mem', sys.memory, 90), val('disk', sys.disk && sys.disk.usedPct, 90));
      if (sys.disk && sys.disk.freeGB != null) parts[parts.length - 1].push(` (${sys.disk.freeGB}\u00a0GB free)`);
    }
    for (const a of ai) {
      const name = String(a.provider || a.service || 'ai').toLowerCase();
      parts.push(a.state === 'signed-out' ? [name + ' signed out'] : a.unlimited ? [name + ' no limit'] : val(name, a.used_pct, 85));
    }
    $('sys-line').replaceChildren(...parts.flatMap((p, i) => i ? [' · ', ...p] : p));
    const warn = sys && sys.warnings || [];
    $('sys-warn').hidden = !warn.length;
    $('sys-warn').textContent = warn.map(w => '! ' + w.text).join('  ');
  }
  const opts = o => { document.body.dataset.phosphor = (o && o.phosphor) || 'green'; showSys = !o || o.status !== false; paintSys(); };
  L.options.watch(opts);
  Promise.all([L.options.get().then(opts).catch(() => {}), L.chats.list().then(r => { rows = sent.keep(r); paint(); }).catch(() => paint()), L.apps.list().then(paintApps).catch(() => {})])
    .finally(() => L.ready());
  L.chats.watch(r => { rows = sent.keep(r); paint(); if (document.body.dataset.keys) keys(true); }).catch(() => {});
  L.apps.watch(paintApps).catch(() => {}); // an older Wizard without apps.watch: the list as it was at load
  L.system.get().then(d => { sys = d; paintSys(); }).catch(() => {});
  L.ai.usage().then(d => { ai = d || []; paintSys(); }).catch(() => {});
  L.system.watch(d => { sys = d; paintSys(); }).catch(() => {});
  L.ai.watch(d => { ai = d || []; paintSys(); }).catch(() => {});
})();
// # alerts and # drafts (wizard-ux issue 3217): what Classic's Inbox shows besides chats, as [WAIT] and [EDIT] lines.
window.WizardLook.inbox?.mount(document.getElementById('wl-inbox'), { alerts: '# alerts', drafts: '# drafts', tag: { alert: '[WAIT]', draft: '[EDIT]' },
  cls: { row: 'ln', tag: 'tag', title: 't', meta: 'ago', count: 'n', list: 'list' } });
