/* WizardOS · text selection menu (James, 12 Oct 2026)
 *
 * Long-press words in a chat and WizardOS shows its own small menu above them instead of Android's
 * Copy / Share / Select all toolbar. The items are chosen in Settings → Text selection menu:
 *   Copy · Share (Android's share sheet, "From the configured wizard:" over the words when they are his) · Quote (into this
 *   thread's reply box) · Look up (core/lookup-pop.js: a fast AI explains the words in their message) · Search (Wizard Search) · Select all (the whole message).
 *
 * Shared in-page browser selection actions; native Android suppression is an optional adapter.
 * The browser may still provide its own system selection toolbar. Editable fields and hosted apps
 * keep their own Paste/selection behavior. External-app text requires native accessibility.
 *
 *   WosSelMenu.back()      → 'selection' when Back closed the menu (and cleared the selection), else ''
 *   WosSelMenu.html()      → the Settings group;  WosSelMenu.act(el) → handles a tap inside it
 *   WosSelMenu.state       → QA probe { open, items, text, moved }
 *
 * Drag to move (James, 12 Oct): press anywhere on the menu (the ⋮⋮ grip shows it) and slide it off the words you
 * want to read. It stays where it was dropped, clamped on screen, through scrolls and handle drags, until that
 * selection ends; the next selection places it above the words again. A press that moves under 6 px is still a tap.
 *
 * Reply shortcuts (issue 2186, on for everyone): the menu is two rows in one opaque
 * panel. The top row keeps the tools that act at once (plus Save); under a thin divider a sideways-scrolling row of
 * pills writes into this thread's reply box: Quote (its icon, issue 2327), then the owner's shortcuts, then +. A shortcut quotes the words
 * (> …) with its own line under them and never sends, so several can be stacked and sent once; the toast's Undo takes
 * back exactly that insert. The list is the owner's, kept on the box (ui-preferences replyShortcuts, edited by item
 * operation through WizLive.prefOps) so every device shows the same one. Save sends the exact words, a link back to the
 * thread and the agent's name to the installed app the owner picked (ui-preferences saveTo) among those that answer
 * the saved-text contract (GET/POST <app>/api/saved-text, wizard.saved-text/1, docs/saved-text.md); none, no Save.
 *
 * Any word starts a selection (issue 1708): Chrome only selects on a long-press that lands on a glyph, so a short word
 * ("a", "it") or the space beside it selected nothing. A still touch hold on readable text that Chrome left alone
 * selects the word under the finger (or the nearest word on that line) here, and dragging before lifting extends it
 * word by word. Chrome's own selection always wins.
 */
(() => {
  'use strict';
  const KEY = 'wos.selmenu';
  const ITEMS = [
    { id: 'copy', label: 'Copy', icon: '<path d="M9 9h10v11H9zM5 15V4h10"/>', note: 'Puts the words on the clipboard' },
    { id: 'share', label: 'Share', icon: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>', note: 'Device share sheet when supported; otherwise Copy' },
    { id: 'quote', label: 'Quote', icon: '<path d="M5 18h14M5 6h4M5 12h8M15 6l4 6-4 6"/>', note: 'Into this thread’s reply box, as a quote' },
    { id: 'lookup', label: 'Ask AI', icon: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>', note: 'A fast AI explains the words in their message' },
    { id: 'search', label: 'Search', icon: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>', note: 'Wizard Search, with an AI overview' },
    { id: 'all', label: 'Select all', icon: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 9h8M8 12h8M8 15h5"/>', note: 'The whole message' },
  ];
  // Reply shortcuts' Save (issue 2186): a tool right after Share.
  // The Quote pill shows the icon the top-row Quote button had (wizard-ux#2327), no word.
  const QUOTE_ICON = ITEMS.find(i => i.id === 'quote').icon;
  const SAVE_ITEM = { id: 'save', label: 'Save', icon: '<path d="M7 4h10v16l-5-3.5L7 20z"/>', note: 'The exact words and a link back, into the app chosen below' };
  const DEFAULT = ['copy', 'share', 'save', 'quote', 'lookup', 'search', 'all'];
  const KNOWN0 = ['copy', 'share', 'quote', 'search', 'all']; // the items a list saved before Look up existed was choosing from
  const N = () => window.WizardOSNative || null;
  const own = () => { const n = N(); return typeof window.getSelection === 'function'; };
  const tell = s => { try { const n = N(); if (n && typeof n.selection === 'function') n.selection(s); } catch (e) {} };
  const host = () => window.__wos || window.__wux;
  const toast = (i, t, ms) => host()?.toast?.(i, t, ms);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Product name: WizardOS, always one word (James, 8 Nov 2026; wizard-os#436).
  const OS = () => 'WizardOS';
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const EDIT = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
  // Pop-ups and toasts (wizard-ux issue 2658): their words are not for selecting; a drag on one puts it away.
  const POPUP = '.ch-undo, #toast, .wz-nx, .aad-toast, .ah-toast';

  // A saved choice only decides the items it was choosing from: an item added later (Look up) starts on.
  function enabled() {
    const shown = items().map(i => i.id);
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (Array.isArray(v)) { let known = KNOWN0; try { const k = JSON.parse(localStorage.getItem(KEY + '.known') || 'null'); if (Array.isArray(k)) known = k; } catch (e) {} return shown.filter(id => v.includes(id) || !known.includes(id)); }
    } catch (e) {}
    return DEFAULT.filter(id => shown.includes(id));
  }
  // Known = the items this device's Settings offered, so an item added later (Save) still starts on.
  function setEnabled(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); localStorage.setItem(KEY + '.known', JSON.stringify(items().map(i => i.id))); } catch (e) {} }

  /* ---- Reply shortcuts (issue 2186) ---- */
  // The tools, in their order (Save sits after Share; in the menu Quote is the first pill of the second row).
  function items() { return [...ITEMS.slice(0, 2), SAVE_ITEM, ...ITEMS.slice(2)]; }
  const order = ids => { const at = id => DEFAULT.indexOf(id); return ids.slice().sort((a, b) => at(a) - at(b)); };
  const CHIPS_KEY = 'wos.selmenu.chips.v1', SAVE_KEY = 'wos.selmenu.saveTo.v1', SAVERS_KEY = 'wos.selmenu.savers.v1';
  // Each default is a short phrase saying its own word (James, 8 Dec 2026, wizard-ux#2545).
  const DEFAULT_CHIPS = Object.freeze([
    { id: 'expand', label: 'Expand', text: 'Expand on this.' },
    { id: 'clarify', label: 'Clarify', text: 'Please clarify.' },
    { id: 'explain', label: 'Explain', text: 'Explain this.' },
    { id: 'simplify', label: 'Simplify', text: 'Say this more simply.' },
    { id: 'example', label: 'Example', text: 'Give me an example.' },
  ].map(c => Object.freeze(c)));
  // Earlier defaults: the six (wizard-ux#2327) and the seven with Counter before it. A list still exactly one of them was
  // never edited, so it becomes the new defaults (shown at once here, and on the box by item operations after a pull,
  // live-work.js); any other list is the owner's and stays as it is.
  const OLD_SIX = [
    { id: 'expand', label: 'Expand', text: 'Expand on this.' },
    { id: 'clarify', label: 'Clarify', text: 'What do you mean here? Plain words, no internal references.' },
    { id: 'simplify', label: 'Simplify', text: 'Say this more simply.' },
    { id: 'evidence', label: 'Evidence', text: 'How solid is this? Strongest evidence, real numbers, and whether it has serious pedigree.' },
    { id: 'source', label: 'Source', text: 'Whose idea is this: a named thinker’s words, an existing framework, or your synthesis?' },
    { id: 'example', label: 'Example', text: 'Give me a concrete example.' },
  ];
  const OLD_LISTS = [OLD_SIX, [...OLD_SIX, { id: 'counter', label: 'Counter', text: 'What’s the strongest counterpoint?' }]];
  const sameList = (v, list) => v.length === list.length && list.every((c, i) => v[i] && v[i].id === c.id && v[i].label === c.label && v[i].text === c.text);
  const untouchedOld = v => Array.isArray(v) && OLD_LISTS.some(list => sameList(v, list));
  // The old list into the new one by item operations (sent together), so an edit another device makes meanwhile stays.
  const retiredChipOps = v => {
    if (!untouchedOld(v)) return [];
    const keep = new Set(DEFAULT_CHIPS.map(c => c.id)), ops = v.filter(c => !keep.has(c.id)).map(c => ({ op: 'remove', key: 'replyShortcuts', item: c.id }));
    DEFAULT_CHIPS.forEach((c, i) => {
      const had = v.find(o => o.id === c.id);
      if (!had) ops.push({ op: 'add', key: 'replyShortcuts', item: { ...c } }, { op: 'move', key: 'replyShortcuts', item: c.id, items: DEFAULT_CHIPS.slice(i + 1).map(n => n.id), after: DEFAULT_CHIPS.slice(0, i).reverse().map(n => n.id) });
      else if (had.label !== c.label || had.text !== c.text) ops.push({ op: 'set', key: chipKey(c.id), item: { label: c.label, text: c.text } });
    });
    return ops;
  };
  const CHIP_ID = /^[a-z0-9][a-z0-9-]{0,39}$/, CTRL = /[\u0000-\u001f\u007f]/;
  const okText = (v, n) => typeof v === 'string' && v.trim().length > 0 && v.length <= n && !CTRL.test(v);
  const okChip = c => !!c && typeof c === 'object' && typeof c.id === 'string' && CHIP_ID.test(c.id) && okText(c.label, 24) && okText(c.text, 500);
  // The owner's list as this device last saw it on the box (live.js keeps the cache); never stored: the defaults.
  function chips() {
    try {
      let v = JSON.parse(localStorage.getItem(CHIPS_KEY) || 'null');
      // An untouched old list: the cache itself becomes the new defaults, so the next edit (on a box without shared
      // preferences too) starts from them and the old ones never come back. A box's own list replaces it on the next pull.
      if (untouchedOld(v)) { v = DEFAULT_CHIPS.map(c => ({ ...c })); try { localStorage.setItem(CHIPS_KEY, JSON.stringify(v)); } catch (e) {} }
      if (Array.isArray(v)) return v.filter(okChip).map(c => ({ id: c.id, label: c.label, text: c.text }));
    } catch (e) {}
    return DEFAULT_CHIPS.map(c => ({ ...c }));
  }
  const plainChips = () => DEFAULT_CHIPS.map(c => ({ ...c }));
  // One item operation per edit (AGENTS.md: synced lists), each after a seed that stores the defaults only if the box
  // holds no list yet, so a device that never pulled cannot erase another device's edits.
  function chipOps(ops) {
    const all = [{ op: 'seed', key: 'replyShortcuts', items: plainChips() }, ...ops];
    const L = window.WizLive;
    if (typeof L?.prefOps === 'function') { void Promise.resolve(L.prefOps(all)).catch(() => {}); return; }
    // No box (a single app page): this device only.
    let list = chips();
    for (const o of ops) {
      if (o.op === 'reset') list = o.items.slice();
      else if (o.op === 'add' && !list.some(c => c.id === o.item.id)) list = list.concat(o.item);
      else if (o.op === 'remove') list = list.filter(c => c.id !== o.item);
      else if (o.op === 'set') { const id = o.key.split('/')[1]; list = list.map(c => c.id === id ? { id, ...o.item } : c); }
      else if (o.op === 'move') { const m = list.find(c => c.id === o.item); if (m) { const rest = list.filter(c => c !== m), f = (o.items || []).find(x => rest.some(c => c.id === x)), p = (o.after || []).find(x => rest.some(c => c.id === x)); const at = f ? rest.findIndex(c => c.id === f) : p ? rest.findIndex(c => c.id === p) + 1 : rest.length; list = [...rest.slice(0, at), m, ...rest.slice(at)]; } }
    }
    try { localStorage.setItem(CHIPS_KEY, JSON.stringify(list)); } catch (e) {}
  }
  const chipKey = id => ['replyShortcuts', id].join('/'); // one chip's own key (ui-preferences replyShortcuts/<id>)
  const newChipId = () => 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // Save: installed apps that answer GET <app>/api/saved-text with wizard.saved-text/1 (docs/saved-text.md). Asked when
  // Settings › Text selection menu shows and a few seconds after start (at most every 6 hours); this device's copy.
  const SAVE_SCHEMA = 'wizard.saved-text/1', APP_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
  function boxApps() {
    try { const r = window.WizCore?.apps?.('mobile'); return (r?.APPS || []).filter(a => a.source === 'apps.json' && APP_ID.test(a.id) && appBase(a)); } catch (e) { return []; }
  }
  // The app's own address on this origin (its original URL, not a shell view), ending in '/'.
  function appBase(a) {
    const u = String(a?.originalUrl || a?.url || '');
    if (!/^\/(?!\/)/.test(u) || /^\/wizard(?:\/|-os-home\/|$)/.test(u)) return ''; // never the box's own /wizard/ routes or the shell
    try { const p = new URL(u, location.origin).pathname; return p.endsWith('/') ? p : p.replace(/[^/]*$/, ''); } catch (e) { return ''; }
  }
  function savers() { try { const v = JSON.parse(localStorage.getItem(SAVERS_KEY) || 'null'); return Array.isArray(v?.apps) ? v.apps.filter(x => x && APP_ID.test(x.id)) : []; } catch (e) { return []; } }
  const savedAt = () => { try { return JSON.parse(localStorage.getItem(SAVERS_KEY) || 'null')?.at || 0; } catch (e) { return 0; } };
  // An installed app the last scan never asked (the registry grew after it, e.g. a stale cached list on start): ask again.
  const unasked = () => { try { const v = JSON.parse(localStorage.getItem(SAVERS_KEY) || 'null'); if (!Array.isArray(v?.asked)) return !!v; const seen = new Set(v.asked); return boxApps().slice(0, 60).some(a => !seen.has(a.id)); } catch (e) { return false; } };
  let probing = null;
  function findSavers(force = false) {
    if (probing) return probing;
    if (!force && Date.now() - savedAt() < 6 * 3600e3 && !unasked()) return Promise.resolve(savers());
    if (typeof window.fetch !== 'function') return Promise.resolve(savers());
    const list = boxApps().slice(0, 60);
    probing = Promise.all(list.map(async a => {
      const ac = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(() => ac?.abort(), 6000);
      try {
        const r = await window.fetch(appBase(a) + 'api/saved-text', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'X-Wizard-Save': '1' }, ...(ac ? { signal: ac.signal } : {}) });
        const j = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json().catch(() => null) : null;
        return j?.schema === SAVE_SCHEMA ? { id: a.id, name: String(a.name || a.id).slice(0, 60) } : null;
      } catch (e) { return null; } finally { clearTimeout(t); }
    })).then(found => {
      const apps = found.filter(Boolean);
      // An empty app list (not loaded yet on a cold start) is never cached: the probe runs again once the apps arrive.
      if (list.length) try { localStorage.setItem(SAVERS_KEY, JSON.stringify({ at: Date.now(), apps, asked: list.map(a => a.id) })); } catch (e) {}
      return apps;
    }).finally(() => { probing = null; });
    return probing;
  }
  function saveChoice() { try { const v = localStorage.getItem(SAVE_KEY); return v != null && (v === '' || APP_ID.test(v)) ? v : null; } catch (e) { return null; } }
  // Where Save goes now: the owner's pick when it is installed and takes saved words, else the first app that does.
  function saveTarget() {
    const ok = savers(), installed = new Map(boxApps().map(a => [a.id, a])), pick = saveChoice();
    const ready = ok.filter(x => installed.has(x.id));
    // The owner's pick (from any device) counts while it is installed, even before this device has asked it.
    const t = pick ? ready.find(x => x.id === pick) || (installed.has(pick) && !ok.length && !savedAt() ? { id: pick, name: '' } : null) : pick === '' ? null : ready[0];
    return t ? { id: t.id, name: installed.get(t.id).name || t.name, base: appBase(installed.get(t.id)) } : null;
  }
  function setSaveTo(id) {
    try { localStorage.setItem(SAVE_KEY, id); } catch (e) {}
    const L = window.WizLive; if (typeof L?.putPrefs === 'function') void Promise.resolve(L.putPrefs({ saveTo: id })).catch(() => {});
  }

  let el = null, cur = null, settleT = 0, down = false, scrolling = 0, selectionPress = null;
  let pos = null, drag = null, dragged = false; // pos: where the user dropped the menu for this selection
  const DRAG_PX = 6, TAP = '.selmenu :is([data-sm], [data-smchip], [data-smadd])';
  const tap = b => b.dataset.smchip ? runChip(b.dataset.smchip) : b.hasAttribute('data-smadd') ? addFromMenu() : b.classList.contains('sm-pill') ? runChip('', true) : run(b.dataset.sm);
  function mount() {
    if (el) return el;
    el = document.createElement('div'); el.className = 'selmenu'; el.setAttribute('role', 'menu'); el.hidden = true;
    // Keep the selection: a press on the menu must never move focus or collapse it.
    for (const t of ['pointerdown', 'mousedown', 'touchstart']) el.addEventListener(t, e => { e.stopPropagation(); if (e.cancelable && t !== 'touchstart') e.preventDefault(); }, { passive: t === 'touchstart' });
    // Drag to move: press anywhere on the menu and slide.
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      dragged = false; // a fresh press: its click is a real tap unless it turns into a drag
      const r = el.getBoundingClientRect();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, l: r.left, t: r.top, on: false, inRow: !!e.target.closest?.('.sm-chips'), row: false };
    });
    el.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on && Math.hypot(dx, dy) < DRAG_PX) return;
      // The shortcuts row scrolls sideways under the finger (touch scrolls it natively; a mouse drags it here).
      if (drag.inRow) { if (!drag.row) { drag.row = true; drag.sl = el.querySelector('.sm-chips')?.scrollLeft || 0; } if (e.pointerType === 'mouse') { const row = el.querySelector('.sm-chips'); if (row) row.scrollLeft = drag.sl - dx; } return; }
      if (!drag.on) { drag.on = true; el.classList.add('drag'); clearTimeout(settleT); try { el.setPointerCapture(e.pointerId); } catch (err) {} } // capture only once it is a drag: a tap keeps its button
      e.preventDefault();
      pos = clampPos(drag.l + dx, drag.t + dy); paint(pos);
    });
    // A press that never became a drag is a tap: run its button on release (the click that may follow is swallowed),
    // so taps work the same whether or not the WebView turns this press into a click.
    const end = (e, up) => {
      if (!drag || e.pointerId !== drag.id) return;
      const was = drag; drag = null;
      if (e.wosShareHeld) return; // the shared Share gesture already ran this action
      if (was.on) { dragged = true; el.classList.remove('drag'); return; } // the drop is not a tap
      if (was.row) return; // the shortcuts row scrolled or swiped: no tap
      const b = up && document.elementFromPoint(e.clientX, e.clientY)?.closest?.(TAP);
      if (b) { swallowClick(); tap(b); }
    };
    // The tap already ran on release, and the menu hides at once. The click that follows the same touch would land on
    // whatever the action just opened (Search's sheet scrim closed it at once: "it just refreshes"), so eat it anywhere.
    function swallowClick() {
      const eat = e => { off(); e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
      const off = () => { clearTimeout(t); document.removeEventListener('click', eat, true); };
      document.addEventListener('click', eat, true);
      const t = setTimeout(off, 700);
    }
    el.addEventListener('pointerup', e => end(e, true)); el.addEventListener('pointercancel', e => end(e, false));
    // A mouse wheel over the shortcuts row moves it sideways.
    el.addEventListener('wheel', e => { const row = e.target.closest?.('.sm-chips'); if (!row || row.scrollWidth <= row.clientWidth) return; e.preventDefault(); row.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; }, { passive: false });
    el.addEventListener('click', e => {
      if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); return; } // already handled on release
      const b = e.target.closest(TAP); if (b) { e.preventDefault(); e.stopPropagation(); tap(b); } // keyboard / a11y
    });
    document.body.appendChild(el);
    return el;
  }
  const safeTop = () => 8 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0);
  function clampPos(x, y) {
    const vw = window.innerWidth, vh = window.innerHeight, mw = el.offsetWidth, mh = el.offsetHeight;
    return { x: Math.round(Math.max(8, Math.min(vw - mw - 8, x))), y: Math.round(Math.max(safeTop(), Math.min(vh - mh - 8, y))) };
  }
  const paint = p => { el.style.transform = `translate(${p.x}px, ${p.y}px)`; };

  const elOfNode = n => n && (n.nodeType === 1 ? n : n.parentElement);
  function current() {
    const s = window.getSelection?.(); if (!s || s.isCollapsed || !s.rangeCount) return null;
    const text = String(s).replace(/\u00a0/g, ' ').trim(); if (!text) return null;
    const a = elOfNode(s.anchorNode), f = elOfNode(s.focusNode);
    if (!a || !f || a.closest(EDIT) || f.closest(EDIT) || a.closest('.selmenu') || a.closest(POPUP) || f.closest(POPUP)) return null;
    const range = s.getRangeAt(0);
    const thread = a.closest('.ch-thread') && a.closest('[data-chats]');
    const mine = !!a.closest('.msg.u') && !!f.closest('.msg.u'); // James's own words carry no "From Archimedes"
    const block = a.closest('.msg .bub, .note-line, .appr pre, .cx-text, .wk-steps li, .wk-plan li, p, li') || a;
    return { text, range, wid: thread ? thread.dataset.chats : '', mine, block, lk: !!window.WosLookup?.holds?.(range.commonAncestorContainer) };
  }

  function show() {
    if (!own()) return hide();
    const c = current(); if (!c) return hide(true);
    tell(3); cur = c; watch();
    if (window.WosLookup?.isOpen && !c.lk) return hide(); // the Look up popover owns the words; its Back brings this menu back
    const ids = enabled().filter(id => id !== 'quote' || c.wid).filter(id => id !== 'search' || (host()?.openSearch && host()?.canSearch?.())).filter(id => id !== 'lookup' || lookupOk(c)).filter(id => id !== 'save' || saveOk(c));
    const tools = order(ids.filter(id => id !== 'quote'));
    // The second row: only where Quote works (a thread with a reply box), Quote first when it is on, then the owner's list.
    const pills = c.wid ? [...(ids.includes('quote') ? [{ id: 'quote', label: 'Quote', quote: true }] : []), ...chips()] : [];
    if (!tools.length && !pills.length) return hide();
    const m = mount(), grip = `<span class="sm-grip" data-smgrip aria-label="Drag to move" title="Drag to move">${svg('<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>')}</span>`;
    const toolsHtml = ids => ''
      + ids.map(id => { const it = ITEMS.find(i => i.id === id) || SAVE_ITEM; return `<button type="button" role="menuitem" data-sm="${id}">${svg(it.icon)}<span>${esc(it.label)}</span></button>`; }).join('');
    m.innerHTML = `<div class="sm-top">${grip}${toolsHtml(tools)}</div>`
        + (pills.length ? `<div class="sm-div" aria-hidden="true"></div><div class="sm-chips" role="group" aria-label="Reply shortcuts: write into your reply">${pills.map(p => p.quote
          ? `<button type="button" role="menuitem" class="sm-pill sm-quote" data-sm="quote" aria-label="Quote" title="Quote">${svg(QUOTE_ICON)}</button>`
          : `<button type="button" role="menuitem" class="sm-pill" data-smchip="${esc(p.id)}" title="${esc(p.text)}">${esc(p.label)}</button>`).join('')}<button type="button" role="menuitem" class="sm-pill sm-add" data-smadd aria-label="Add a reply shortcut" title="Add a reply shortcut">+</button></div>` : '');
    m.hidden = false; m.classList.remove('on'); m.classList.add('two');
    m.classList.toggle('tight', tools.length > 5); // six or seven items need the narrower buttons on a phone
    const row = m.querySelector('.sm-chips'); if (row) row.scrollLeft = 0;
    place(); requestAnimationFrame(() => m.classList.add('on'));
  }
  // Save: words in a chat message of a thread that is not private or Incognito (privacy as Share: never out of a private
  // agent's chat), and an app to take them.
  function saveOk(c) {
    if (!c.wid || !c.block?.closest?.('.msg')) return false;
    try { const s = host()?.chats?.lookupScope?.(c.wid); if (!s || s.private) return false; } catch (e) { return false; }
    return !!saveTarget();
  }
  // Look up: words in a chat message (not in the popover itself), never in a private or Incognito thread.
  function lookupOk(c) {
    if (c.lk || !window.WosLookup?.open) return false;
    if (!c.wid && !c.block?.closest?.('.msg')) return false;
    // Fail closed: a chat selection whose thread scope cannot be resolved (or is private) never offers Look up.
    try { if (c.wid) { const s = host()?.chats?.lookupScope?.(c.wid); if (!s || s.private) return false; } } catch (e) { return false; }
    return true;
  }
  function place() {
    if (!el || el.hidden || !cur) return;
    if (pos) { el.classList.remove('off'); pos = clampPos(pos.x, pos.y); paint(pos); return; } // where the user put it
    const rects = [...cur.range.getClientRects()].filter(r => r.width || r.height);
    const r = rects.length ? rects.reduce((a, b) => ({ top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) })) : cur.range.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, mw = el.offsetWidth, mh = el.offsetHeight, gap = 12;
    if (r.bottom < 0 || r.top > vh) { el.classList.add('off'); return; }
    el.classList.remove('off');
    let top = r.top - mh - gap;
    const st = safeTop();
    if (top < st) top = Math.min(vh - mh - 8, r.bottom + 34); // below the selection, clear of the handles
    const left = Math.max(8, Math.min(vw - mw - 8, (r.left + r.right) / 2 - mw / 2));
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(st, top))}px)`;
  }
  // Its words left the screen (removed, or hidden with display: none) while it was up (wizard-ux issue 2658): no
  // selectionchange tells, and the browser keeps a selection of hidden words, so it is checked while it lives.
  let watchT = 0;
  const wordsGone = c => { try { const n = c.range.commonAncestorContainer; if (!n?.isConnected || c.range.collapsed) return true; const r = c.range.getBoundingClientRect(); return !r.width && !r.height; } catch (e) { return true; } };
  function watch() { clearInterval(watchT); watchT = setInterval(() => { if (!cur) { clearInterval(watchT); watchT = 0; return; } if (wordsGone(cur)) clear(); }, 120); }
  function hide(selectionGone) {
    if (selectionGone) tell(0);
    if (el && !el.hidden) { el.hidden = true; el.classList.remove('on'); }
    if (selectionGone) { cur = null; pos = null; drag = null; if (el) el.classList.remove('drag'); }
  }
  const clear = () => { try { window.getSelection().removeAllRanges(); } catch (e) {} hide(true); };

  // The selected words as the person sees them: list numbers and bullets kept (wizard-ux#2180; String(selection) drops them).
  function richOf(range, KIT) {
    try { const p = KIT?.selectionParts?.(range); return p && p.text ? p : null; } catch (e) { return null; }
  }
  async function run(id) {
    const c = cur || current(); if (!c) return hide(true);
    const KIT = window.WosChat || host()?.chat;
    const rich = id === 'copy' || id === 'share' || id === 'quote' || id === 'save' ? richOf(c.range, KIT) : null, words = rich?.text || c.text;
    if (id === 'copy') { const ok = await (rich && KIT.copyParts ? KIT.copyParts(rich) : KIT.copyText(c.text)); clear(); toast(ok ? '⧉' : '!', ok ? 'Copied' : 'Couldn’t copy', 1400); return; }
    if (id === 'share') {
      const r = await (c.mine ? KIT.shareText(words) : KIT.shareAssistantText(words)); clear();
      if (r === 'copied') toast('⧉', 'Copied · sharing isn’t available here', 1800); else if (r === 'failed') toast('!', 'Couldn’t share', 1800);
      return;
    }
    if (id === 'quote') {
      clear(); addToReply(c.wid, quoteOf(words) + '\n\n'); // at the bottom like the Quote pill (wizard-ux#2527)
      return;
    }
    if (id === 'lookup') {
      // Paint first: the popover opens on this tap's frame; the words stay selected under it, only the menu steps aside.
      const L = window.WosLookup, cx = L.contextOf(c.range); let sc = {};
      if (c.wid) { try { sc = host()?.chats?.lookupScope?.(c.wid); } catch (e) { sc = null; } if (!sc || sc.private) return hide(); } // re-checked at the tap, never sent unscoped
      hide(); L.open({ text: c.text, before: cx.before, after: cx.after, frame: sc.frame || '', agent: sc.agent || '', session: sc.session || '', range: c.range });
      return;
    }
    if (id === 'search') { const q = c.text.replace(/\s+/g, ' ').slice(0, 200); clear(); host().openSearch(q, 'all'); return; }
    if (id === 'save') { await saveWords(c, words); return; }
    if (id === 'all') {
      const b = c.block.closest('.bub') || c.block; const r = document.createRange(); r.selectNodeContents(b);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); hwStop(); hwLast = null; settle(0); return;
    }
  }

  /* ---- Reply shortcuts: write into the reply box, never send (issue 2186) ---- */
  const quoteOf = w => w.split('\n').map(l => (l.trim() ? '> ' + l : '>')).join('\n');
  // After whatever is already in the box (one empty line above it, wizard-ux#2783), never at the caret (wizard-ux#2527): the host
  // writes at the end of the reply box itself, so a phone keyboard holding its own caret can't move it.
  function addToReply(wid, block) {
    const u = wid ? host()?.chats?.appendText?.(wid, block) : null;
    if (!u) { toast('!', 'Open the thread to quote', 1600); return false; }
    undoToast({ wid, ...u });
    return true;
  }
  let lastAdd = null;
  // "Added to your reply · Undo": the shell's own toast with one button (the notif-bell movedToast pattern).
  function undoToast(u) {
    lastAdd = u;
    toast('✓', 'Added to your reply', 5000);
    const t = document.getElementById('toast'); if (!t) return;
    t.querySelector('.wos-undo[data-smundo]')?.remove();
    const b = document.createElement('button'); b.type = 'button'; b.className = 'wos-undo'; b.dataset.smundo = ''; b.textContent = 'Undo';
    b.addEventListener('pointerdown', e => e.preventDefault()); // keep the reply box's focus and caret
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); undo(u); t.classList.remove('show', 'on'); });
    t.append(b);
  }
  // Takes out exactly that insert: where it went, or (the owner typed above it since) its last copy; nothing else.
  function undo(u = lastAdd) {
    const ta = !u ? null : u.field?.isConnected ? u.field : document.querySelector(`[data-chats="${CSS.escape(String(u.wid))}"] .ch-compose textarea`); // redrawn since
    if (!ta) return false;
    const v = ta.value, i = v.slice(u.at, u.at + u.text.length) === u.text ? u.at : v.lastIndexOf(u.text);
    if (i < 0) return false;
    ta.setRangeText(u.removed || '', i, i + u.text.length, 'end'); // the draft's own trailing line breaks come back too
    ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' })); // draft, size and Send follow
    if (lastAdd === u) lastAdd = null;
    return true;
  }
  // A shortcut's block ends in a blank line like the Quote pill's, so the caret lands on a fresh line (issue 2520).
  const shortcutBlock = (w, text) => quoteOf(w) + '\n\n' + text + '\n\n';
  function chipBlock(c, chip) {
    const rich = richOf(c.range, window.WosChat || host()?.chat), w = rich?.text || c.text;
    return shortcutBlock(w, chip.text);
  }
  // A pill: the Quote pill is the plain quote (a blank line under it to type into), placed like every other pill.
  function runChip(id, quote = false) {
    const c = cur || current(); if (!c?.wid) return hide(true);
    const chip = quote ? null : chips().find(x => x.id === id); if (!quote && !chip) return hide();
    const block = quote ? quoteOf(richOf(c.range, window.WosChat || host()?.chat)?.text || c.text) + '\n\n' : chipBlock(c, chip);
    clear(); addToReply(c.wid, block);
  }
  // +: Settings opens on the add form; the words stay remembered, so the new shortcut is used on them once saved.
  let pending = null;
  function addFromMenu() {
    const c = cur || current();
    pending = c?.wid ? { wid: c.wid, words: richOf(c.range, window.WosChat || host()?.chat)?.text || c.text, at: Date.now() } : null;
    form = { id: '', label: '', text: '' };
    clear();
    const h = host(); if (typeof h?.openSettings === 'function') h.openSettings('selection');
  }
  // Save: the exact words (never reworded), the thread's link and the agent's name, to the chosen app.
  async function saveWords(c, w) {
    const t = saveTarget(); if (!t) return hide(true);
    let sc = null; try { sc = host()?.chats?.lookupScope?.(c.wid); } catch (e) {}
    if (!sc || sc.private) return hide(true); // re-checked at the tap
    const C = host()?.chats, L = window.WizLive, sid = sc.session || '';
    let agent = ''; try { agent = C?.agentRec?.(sc.agent)?.label || ''; } catch (e) {}
    let title = ''; try { title = String(L?.session?.(sid)?.title || '').slice(0, 200); } catch (e) {}
    // The shell's own thread link (as a notification's Open); a routed agent's thread also names its agent.
    let url = ''; try { if (sid) { const u = new URL(location.pathname, location.origin); u.searchParams.set('session', sid); if (sc.agent) u.searchParams.set('agent', sc.agent); url = u.href; } } catch (e) {}
    const body = { text: w, source: { app: 'chats', ...(url ? { url } : {}), ...(sid ? { thread: sid } : {}), ...(title ? { title } : {}), ...(agent ? { agent } : {}), ...(sc.agent ? { agentId: sc.agent } : {}) } };
    clear();
    let ok = false;
    try {
      const r = await window.fetch(t.base + 'api/saved-text', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Wizard-Save': '1' }, body: JSON.stringify(body) });
      ok = r.ok && (await r.json().catch(() => null))?.ok === true;
    } catch (e) { ok = false; }
    const nm = String(t.name).replace(/[<>&"']/g, ''); // the phone toast paints its text as markup
    toast(ok ? '✓' : '!', ok ? `Saved to ${nm}` : `Couldn’t save to ${nm}`, 2200);
  }

  function settle(ms) { clearTimeout(settleT); settleT = setTimeout(() => { if (!down && !scrolling && !lp?.on) show(); }, ms); }

  /* ---- Long-press on any word (issue 1708) ---- */
  const LP_MS = 600, LP_SLOP = 8, LP_NEAR = 28;
  const NOT_TEXT = EDIT + ', a[href], button, img, video, svg, canvas, [role="button"], .selmenu';
  const BLOCK = 'p, li, pre, td, th, h1, h2, h3, h4, h5, h6, blockquote, .bub, .an-body, .rc-body, .note-line, .lk-body, .lk-term, .mv-doc';
  let lp = null; // the touch hold being watched: { id, x, y, t, snap, on, a: anchor word, set: what we selected }
  function readable(e) {
    if (!e || e.closest(NOT_TEXT)) return false;
    const cs = getComputedStyle(e), us = cs.userSelect || cs.webkitUserSelect;
    return us === 'text' || us === 'all';
  }
  function caretAt(x, y) {
    const r = document.caretRangeFromPoint?.(x, y);
    if (r) return { node: r.startContainer, off: r.startOffset };
    const p = document.caretPositionFromPoint?.(x, y);
    return p ? { node: p.offsetNode, off: p.offset } : null;
  }
  let SEG = null;
  function words(t) {
    if (SEG === null) { try { SEG = new Intl.Segmenter(undefined, { granularity: 'word' }); } catch (e) { SEG = false; } }
    if (SEG) return [...SEG.segment(t)].filter(g => g.isWordLike).map(g => ({ i: g.index, j: g.index + g.segment.length }));
    return [...t.matchAll(/[\p{L}\p{N}\p{M}_'’]+/gu)].map(m => ({ i: m.index, j: m.index + m[0].length }));
  }
  // The word under (x, y), or the nearest word on that line within LP_NEAR px, in the readable block under the point.
  function wordAt(x, y) {
    const c = caretAt(x, y); if (!c) return null;
    const host = elOfNode(c.node); if (!readable(host)) return null;
    const block = host.closest(BLOCK) || host;
    const r = document.createRange(), onLine = q => y >= q.top - 2 && y <= q.bottom + 2;
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let best = null;
    for (let n; (n = walk.nextNode());) {
      if (!n.data.trim() || !readable(n.parentElement)) continue;
      r.selectNodeContents(n); if (![...r.getClientRects()].some(onLine)) continue;
      for (const w of words(n.data)) {
        r.setStart(n, w.i); r.setEnd(n, w.j);
        for (const q of r.getClientRects()) {
          if (!onLine(q)) continue;
          const d = x < q.left ? q.left - x : x > q.right ? x - q.right : 0;
          if (!best || d < best.d) best = { d, node: n, i: w.i, j: w.j };
        }
      }
    }
    return best && best.d <= LP_NEAR ? best : null;
  }
  const selSnap = () => { const s = window.getSelection?.(); return s && !s.isCollapsed ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset].join('\u0000') + String(s) : ''; };
  const sameSel = set => { const s = window.getSelection?.(); return !!s && s.anchorNode === set[0] && s.anchorOffset === set[1] && s.focusNode === set[2] && s.focusOffset === set[3]; };
  function lpSelect(set) {
    lp.set = set;
    try { window.getSelection().setBaseAndExtent(set[0], set[1], set[2], set[3]); } catch (e) {}
  }
  function lpFire() {
    const g = lp; if (!g || g.on) return;
    if (window.WosContextMenu?.isOpen) { lp = null; return; } // the hold opened a menu (a message's own, issue 2122)
    const now = selSnap(); if (now && now !== g.snap) { lp = null; return; } // Chrome started its own selection: leave it
    const w = wordAt(g.x, g.y); if (!w) { lp = null; return; }
    g.on = true; g.a = w; selectionPress = null; // our selection must survive the lift
    window.addEventListener('touchmove', lpDrag, { capture: true, passive: false });
    lpSelect([w.node, w.i, w.node, w.j]); tell(3);
  }
  function lpDrag(e) {
    const g = lp; if (!g?.on) return;
    const t = [...e.touches].find(t => t.identifier === g.id); if (!t) return;
    // The finger is selecting: no scroll, and no page gesture below (thread swipe-back would slide the thread away
    // on a drag right along the line and close it on lift).
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    // At the top or bottom of the thread it scrolls and keeps growing; past it (header, composer) it stays inside.
    g.edge ||= edgeOf(g.a.node, lpTo);
    const y = g.edge ? edgeMove(g.edge, t.clientX, t.clientY) : t.clientY;
    lpTo(t.clientX, y);
  }
  function lpTo(x, y) {
    const g = lp; if (!g?.on) return;
    const w = wordAt(x, y); if (!w) return;
    const a = g.a, before = w.node === a.node ? w.i < a.i : !!(a.node.compareDocumentPosition(w.node) & Node.DOCUMENT_POSITION_PRECEDING);
    const set = before ? [a.node, a.j, w.node, w.i] : [a.node, a.i, w.node, w.j];
    if (!sameSel(set)) lpSelect(set);
  }
  /* ---- Selecting past the edge (issue 3178) ----
   * A selection dragged to the top or bottom of what scrolls it (a thread's messages, or the whole page in the phone
   * app) scrolls it and keeps growing under the finger, like a native text view; a finger or mouse past that edge (on
   * the header, the composer, the dock) never moves the selection there. Chrome's own long-press drag in the phone app
   * gets the same from SelectionWebView, which reads the band from WosSelMenu.band(); Chrome's own handles follow
   * below (hwWatch). */
  const EDGE = 44, EDGE_MAX = 24;
  function scrollerOf(el) {
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const o = getComputedStyle(e).overflowY;
      if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 1) return e;
    }
    return document.scrollingElement || document.documentElement;
  }
  // The scroller of the words at node, and the band of it the owner sees: its box on screen, less what is drawn over it.
  function edgeOf(node, to) {
    const el = elOfNode(node); if (!el) return null;
    const sc = scrollerOf(el), doc = sc === document.scrollingElement || sc === document.documentElement;
    const area = el.closest('.ch-msgs') || (doc ? el.closest(BLOCK)?.parentElement || document.body : sc);
    const r = doc ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect(), a = area.getBoundingClientRect();
    const x = Math.min(innerWidth - 1, Math.max(0, (Math.max(a.left, 0) + Math.min(a.right, innerWidth)) / 2));
    const mine = y => { const e = document.elementFromPoint(x, y); return !e || area.contains(e) || !!e.closest('.selmenu'); };
    let top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    for (let k = 0; k < 80 && top < bottom - 2 * EDGE && !mine(top + 1); k++) top += 4;
    for (let k = 0; k < 80 && bottom > top + 2 * EDGE && !mine(bottom - 1); k++) bottom -= 4;
    return { sc, top, bottom, x: 0, y: 0, to, raf: 0 };
  }
  // The finger (or mouse) at x, y: starts or stops the edge scroll and returns the y to select at, inside the band.
  function edgeMove(g, x, y) {
    g.x = x; g.y = y;
    if (!g.raf && edgeSpeed(g)) g.raf = requestAnimationFrame(() => edgeTick(g));
    return Math.min(g.bottom - 2, Math.max(g.top + 2, y));
  }
  function edgeSpeed(g) {
    const d = g.y < g.top + EDGE ? g.y - g.top - EDGE : g.y > g.bottom - EDGE ? g.y - g.bottom + EDGE : 0;
    return d && Math.sign(d) * Math.min(EDGE_MAX, 2 + Math.abs(d) * 0.4);
  }
  function edgeTick(g) {
    g.raf = 0;
    const v = edgeSpeed(g); if (!v || g.done) return;
    const before = g.sc.scrollTop; g.sc.scrollTop = before + v;
    if (g.sc.scrollTop === before) return; // the end of the thread
    g.to(g.x, Math.min(g.bottom - 2, Math.max(g.top + 2, g.y)));
    g.raf = requestAnimationFrame(() => edgeTick(g));
  }
  function edgeStop(g) { if (!g) return; g.done = true; cancelAnimationFrame(g.raf); g.raf = 0; }
  // For the phone app: the band of the current selection's scroller in device px, and one step of scroll in it.
  function band() {
    const s = window.getSelection?.(); if (!s || s.isCollapsed || !s.focusNode) return null;
    const g = edgeOf(s.focusNode, () => {}); if (!g) return null;
    const d = window.devicePixelRatio || 1;
    return { top: Math.round(g.top * d), bottom: Math.round(g.bottom * d), edge: Math.round(EDGE * d), max: Math.round(EDGE_MAX * d) };
  }
  function edgeScroll(px) {
    const s = window.getSelection?.(); if (!s || s.isCollapsed || !s.focusNode) return 0;
    const el = elOfNode(s.focusNode); if (!el) return 0;
    const sc = scrollerOf(el), before = sc.scrollTop; sc.scrollTop = before + px / (window.devicePixelRatio || 1);
    return Math.round((sc.scrollTop - before) * (window.devicePixelRatio || 1));
  }
  // Chrome's own selection handles (the phone app) are drawn and dragged outside the page: no touch of theirs reaches
  // the page or the app's view, only the selection changing. A handle dragged onto the composer or the header puts the
  // selection's end there (Chrome lands it under the finger); with the start where it was and no finger on the page,
  // that is a handle at the edge: the end goes back on the thread's edge line and the thread scrolls with it, for as
  // long as the handle keeps moving (Chrome stops telling when the finger lifts).
  const HW_QUIET = 320;
  let hw = null, hwLast = null;
  function caretRect(n, o) {
    const r = document.createRange(); try { r.setStart(n, o); } catch (e) { return null; }
    r.collapse(true); return r.getClientRects()[0] || r.getBoundingClientRect();
  }
  function hwWatch() {
    const s = window.getSelection?.(), prev = hwLast; hwLast = null;
    if (!s || s.isCollapsed || !s.anchorNode || down || lp?.on || mdrag) return hwStop();
    const area = elOfNode(s.anchorNode)?.closest('.ch-msgs'); if (!area) return hwStop();
    if (hw && s.focusNode === hw.n && s.focusOffset === hw.o) { hwLast = { a: s.anchorNode, ao: s.anchorOffset, in: true, x: hw.x, y: 1 }; return; } // our own put
    const g = hw?.area === area ? hw.e : edgeOf(s.anchorNode, () => {}); if (!g) return;
    const q = caretRect(s.focusNode, s.focusOffset), f = elOfNode(s.focusNode), drawn = !!q && q.height > 0;
    // Out of the band: on something else (the composer, the header), or a line above or below what is seen.
    const out = !f || !area.contains(f) || (drawn && (q.top >= g.bottom - 1 || q.bottom <= g.top + 1));
    const same = prev && prev.a === s.anchorNode && prev.ao === s.anchorOffset;
    if (!out) {
      hwLast = { a: s.anchorNode, ao: s.anchorOffset, in: true, x: drawn ? q.left : 0, y: drawn ? (q.top + q.bottom) / 2 : 0 };
      if (hw && q && (q.top > g.top + EDGE && q.bottom < g.bottom - EDGE)) hwStop(); // the handle came back off the edge
      if (hw) hw.at = Date.now();
      return;
    }
    // Out of the band: only a handle that was inside it a moment ago, with its start unmoved (not Select all).
    // The way it went: the half of the band the handle was in a moment ago (the finger can't jump across the screen).
    if (!hw && !(same && prev.in && prev.y)) return;
    if (!hw) hw = { area, e: g, x: Math.min(innerWidth - 8, Math.max(8, prev.x)), dir: drawn && area.contains(f) ? (q.top >= g.bottom - 1 ? 1 : -1) : prev.y > (g.top + g.bottom) / 2 ? 1 : -1, raf: 0, at: 0, n: null, o: 0 };
    hw.at = Date.now();
    hwPut(hw, s);
    hwLast = { a: s.anchorNode, ao: s.anchorOffset, in: true, x: hw.x, y: 1 };
    if (!hw.raf) hw.raf = requestAnimationFrame(hwTick);
  }
  function hwPut(h, s) {
    const c = caretAt(h.x, h.dir > 0 ? h.e.bottom - 6 : h.e.top + 6);
    if (!c || !h.area.contains(c.node)) return;
    h.n = c.node; h.o = c.off;
    if (s.focusNode !== c.node || s.focusOffset !== c.off) { try { s.extend(c.node, c.off); } catch (e) {} }
  }
  function hwTick() {
    const h = hw; if (!h) return; h.raf = 0;
    const s = window.getSelection?.();
    if (!s || s.isCollapsed || Date.now() - h.at > HW_QUIET) return hwStop();
    const before = h.e.sc.scrollTop; h.e.sc.scrollTop = before + h.dir * EDGE_MAX * 0.75;
    hwPut(h, s);
    h.raf = requestAnimationFrame(hwTick);
  }
  function hwStop() { if (hw?.raf) cancelAnimationFrame(hw.raf); hw = null; }
  // A mouse drag that selects past the thread's top or bottom: Chrome scrolls the thread itself, but lands the
  // selection on whatever is under the pointer (the title, the composer); it is put back on the thread's edge line.
  let mdrag = null;
  function mouseFix() {
    const g = mdrag, s = window.getSelection?.(); if (!g?.out || !s || s.isCollapsed || !s.anchorNode) return;
    const y = Math.min(g.e.bottom - 4, Math.max(g.e.top + 4, g.y)), c = caretAt(g.x, y);
    if (!c || !g.area.contains(c.node) || (s.focusNode === c.node && s.focusOffset === c.off)) return;
    try { s.extend(c.node, c.off); } catch (e) {}
  }
  function bindMouseEdge() {
    document.addEventListener('pointerdown', e => {
      mdrag = null;
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey) return;
      const tg = e.target?.nodeType === 1 ? e.target : null, area = tg?.closest?.('.ch-msgs');
      if (!area || tg.closest(NOT_TEXT)) return;
      mdrag = { area, e: null, x: 0, y: 0, out: false };
    }, true);
    document.addEventListener('pointermove', e => {
      const g = mdrag; if (!g || e.pointerType !== 'mouse') return;
      if (!(e.buttons & 1)) { mdrag = null; return; }
      g.e ||= edgeOf(g.area.firstElementChild || g.area, () => {});
      if (!g.e) return;
      g.x = e.clientX; g.y = e.clientY; g.out = e.clientY < g.e.top || e.clientY > g.e.bottom;
      if (g.out) mouseFix();
    }, true);
    const done = () => { if (mdrag?.out) mouseFix(); mdrag = null; };
    document.addEventListener('pointerup', done, true);
    document.addEventListener('selectionchange', () => { if (mdrag?.out) mouseFix(); hwWatch(); });
  }
  function lpEnd(show) {
    const g = lp; lp = null; if (!g) return;
    edgeStop(g.edge);
    clearTimeout(g.t); window.removeEventListener('touchmove', lpDrag, true);
    if (g.on && show) settle(120);
  }
  function bindHold() {
    document.addEventListener('touchstart', e => {
      lpEnd(false);
      if (e.touches.length !== 1 || !own()) return;
      const t = e.touches[0], tg = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
      if (!tg || tg.closest(NOT_TEXT)) return;
      lp = { id: t.identifier, x: t.clientX, y: t.clientY, snap: selSnap(), on: false, a: null, set: null };
      lp.t = setTimeout(lpFire, LP_MS);
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', e => {
      const g = lp; if (!g || g.on) return;
      const t = [...e.touches].find(t => t.identifier === g.id);
      if (!t || e.touches.length > 1 || Math.hypot(t.clientX - g.x, t.clientY - g.y) > LP_SLOP) lpEnd(false);
    }, { capture: true, passive: true });
    document.addEventListener('touchend', () => lpEnd(true), true);
    document.addEventListener('touchcancel', () => lpEnd(true), true);
    document.addEventListener('scroll', () => { if (lp && !lp.on) lpEnd(false); }, true);
    // Chrome took the selection over (its own long-press arrived late): stop steering it.
    document.addEventListener('selectionchange', () => { if (lp?.on && lp.set && !sameSel(lp.set)) { window.removeEventListener('touchmove', lpDrag, true); edgeStop(lp.edge); lp.on = false; } });
  }

  function bind() {
    if (bind.done) return; bind.done = true;
    bindHold(); bindMouseEdge();
    document.addEventListener('pointerdown', e => {
      if (e.target.closest?.('.selmenu, .wos-lookup')) return; // the Look up popover keeps the words selected under it
      down = true;
      if (!own()) return;
      tell(e.target.closest?.(EDIT) ? 2 : 1);
      // Include the temporary hidden state while selectionchange settles. Otherwise
      // the menu can return after an outside tap. Keep handle drags on the block.
      selectionPress = cur ? { x: e.clientX, y: e.clientY } : null;
      if (cur) {
        if (!cur.block?.contains(e.target)) { clear(); selectionPress = null; }
        else hide();
      }
    }, true);
    const up = e => {
      if (!down) return;
      down = false;
      // A tap on the selected block is outside the menu too; an actual handle
      // drag keeps the selection and brings its menu back once it settles.
      if (selectionPress && e.type === 'pointerup' && Math.hypot(e.clientX - selectionPress.x, e.clientY - selectionPress.y) < DRAG_PX) clear();
      selectionPress = null; settle(180);
    };
    document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true);
    // Android's long-press ends in pointercancel only; touchend still arrives.
    document.addEventListener('touchend', up, true);
    document.addEventListener('selectionchange', () => {
      if (!own()) return;
      const s = window.getSelection?.();
      if (!s || s.isCollapsed) { hide(true); return; }
      if (el && !el.hidden && !down) hide();
      settle(down ? 400 : 160);
    });
    document.addEventListener('scroll', e => { if (!el || el.hidden && !cur) return; if (e.target?.closest?.('.selmenu')) return; /* the shortcuts row */ if (pos && !el.hidden) return; /* moved by hand: it stays put */ hide(); clearTimeout(scrolling); scrolling = setTimeout(() => { scrolling = 0; if (cur) show(); }, 220); }, true);
    // Cmd/Ctrl+C on words in a message: the same list-keeping pair as the menu's Copy (wizard-ux#2180). Any other
    // selection, and a copy someone already handled (the rich copy's own event), stays with the browser.
    document.addEventListener('copy', e => {
      if (e.defaultPrevented || !e.clipboardData) return;
      const s = window.getSelection?.(); if (!s || s.isCollapsed || !s.rangeCount) return;
      const a = elOfNode(s.anchorNode), f = elOfNode(s.focusNode), MSG = '.msg .bub, .msg .an-body, .msg .rc-body';
      if (!a || !f || !a.closest(MSG) || !f.closest(MSG) || a.closest(EDIT) || f.closest(EDIT)) return;
      const rich = richOf(s.getRangeAt(0), window.WosChat || host()?.chat); if (!rich) return;
      try { e.clipboardData.setData('text/html', rich.html); e.clipboardData.setData('text/plain', rich.text); e.preventDefault(); } catch (err) {}
    });
    window.addEventListener('resize', () => place());
    // Focus went into a hosted app (a click in its frame never reaches this document): its own menu applies, and this
    // one closes (wizard-ux issue 2658). Leaving the window altogether keeps the words selected.
    window.addEventListener('blur', () => { if (!cur) return; tell(0); setTimeout(() => { if (cur && document.activeElement?.tagName === 'IFRAME') clear(); }, 0); });
  }

  /* ---- Settings ---- */
  let form = null; // the shortcut being added ({id:''}) or edited, while its form is open
  function html() {
    const on = enabled(), n = N();
    const sub = own() ? 'Select words in a chat · choose what the menu offers' : n ? `Update the ${OS()} app (0.9.7) to use it` : `Works in the ${OS()} Android app`;
    const tools = `<div class="st-group" data-selmenu><h4>Text selection menu</h4><p class="st-note">${esc(sub)}</p>
      ${items().map(it => `<button class="st-row" data-smset="${it.id}"><span class="st-tx"><b>${esc(it.label)}</b><small>${esc(it.note)}</small></span><span class="sw ${on.includes(it.id) ? 'on' : ''}"><i></i></span></button>`).join('')}</div>`;
    void findSavers(Date.now() - savedAt() > 60e3).then(found => { const g = document.querySelector?.('[data-selsave]'); if (g && g.dataset.n !== String(found.length)) g.outerHTML = saveHtml(); });
    return `<div data-selmenu-all>${tools}${chipsHtml()}${saveHtml()}</div>`;
  }
  function chipsHtml() {
    const list = chips(), f = form;
    const formHtml = id => `<div class="sm-chipform" data-chipform="${esc(id)}"><label><span>Name on the button</span><input data-chiplabel maxlength="24" value="${esc(f.label)}" placeholder="Expand"></label>
      <label><span>Words it adds under the quote</span><textarea data-chiptext maxlength="500" rows="2" placeholder="Expand on this.">${esc(f.text)}</textarea></label>
      <span class="st-actions sm-chipacts"><button type="button" data-chipsave>${id ? 'Save' : 'Add'}</button><button type="button" class="ghost" data-chipcancel>Cancel</button></span></div>`;
    const row = (c, i) => f && f.id === c.id ? formHtml(c.id) : `<div class="st-row sm-chiprow" data-chiprow="${esc(c.id)}"><span class="st-tx"><b>${esc(c.label)}</b><small>${esc(c.text)}</small></span>
      <span class="sm-chipbtns"><button type="button" data-chipup="${esc(c.id)}" aria-label="Move ${esc(c.label)} up"${i ? '' : ' disabled'}>↑</button><button type="button" data-chipdown="${esc(c.id)}" aria-label="Move ${esc(c.label)} down"${i < list.length - 1 ? '' : ' disabled'}>↓</button><button type="button" data-chipedit="${esc(c.id)}" aria-label="Edit ${esc(c.label)}">Edit</button><button type="button" data-chipdel="${esc(c.id)}" aria-label="Remove ${esc(c.label)}">✕</button></span></div>`;
    return `<div class="st-group" data-selchips><h4>Reply shortcuts</h4><p class="st-note">The second row of the menu in a chat. A tap quotes the selected words in your reply box with this line under them; nothing is sent, so you can add several and send once.</p>
      ${list.map(row).join('')}${f && !f.id ? formHtml('') : `<button class="st-row" data-chipadd${list.length >= 30 ? ' disabled' : ''}><span class="st-tx"><b>Add a shortcut</b></span></button>`}
      <button class="st-row" data-chipreset><span class="st-tx"><b>Reset to defaults</b><small>${esc(DEFAULT_CHIPS.map(c => c.label).join(', '))}</small></span></button></div>`;
  }
  function saveHtml() {
    const ok = savers().filter(x => boxApps().some(a => a.id === x.id)), t = saveTarget(), pick = saveChoice();
    const opt = (id, name, note) => `<button class="st-row" role="radio" aria-checked="${(t?.id || '') === id}" data-savepick="${esc(id)}"><span class="st-tx"><b>${esc(name)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span><span class="sw ${(t?.id || '') === id ? 'on' : ''}"><i></i></span></button>`;
    return `<div class="st-group" data-selsave data-n="${ok.length}"><h4>Save selected words to</h4>${ok.length
      ? `<p class="st-note">Save in the menu sends the exact words, with a link back to the chat and the agent's name.</p><div role="radiogroup" aria-label="Save selected words to">${ok.map(x => opt(x.id, boxApps().find(a => a.id === x.id)?.name || x.name, '')).join('')}${opt('', 'Nowhere', 'Save stays out of the menu')}</div>`
      : `<p class="st-note">${pick ? 'The app you chose isn’t installed or no longer takes saved words.' : 'None of your apps takes saved words yet.'} Save stays out of the menu until one does.</p>`}</div>`;
  }
  const repaint = target => { const g = target.closest?.('[data-selmenu-all]') || document.querySelector('[data-selmenu-all]'); if (g) g.outerHTML = html(); else { const t = target.closest?.('[data-selmenu]'); if (t) t.outerHTML = html(); } };
  function act(target) {
    const b = target.closest?.('[data-smset]');
    if (b) {
      const id = b.dataset.smset, on = enabled();
      const next = on.includes(id) ? on.filter(x => x !== id) : on.concat(id);
      if (!next.length) { toast('!', 'Keep at least one item', 1400); return true; }
      setEnabled(next); repaint(b);
      return true;
    }
    const list = chips(), q = n => target.closest?.(`[${n}]`), at = id => list.findIndex(c => c.id === id);
    let x;
    if ((x = q('data-savepick'))) { setSaveTo(x.dataset.savepick); repaint(x); return true; }
    if ((x = q('data-chipadd'))) { if (x.disabled) return true; form = { id: '', label: '', text: '' }; repaint(x); focusForm(); return true; }
    if ((x = q('data-chipedit'))) { const c = list.find(c => c.id === x.dataset.chipedit); if (c) { form = { ...c }; repaint(x); focusForm(); } return true; }
    if ((x = q('data-chipcancel'))) { form = null; pending = null; repaint(x); return true; }
    if ((x = q('data-chipdel'))) { chipOps([{ op: 'remove', key: 'replyShortcuts', item: x.dataset.chipdel }]); if (form?.id === x.dataset.chipdel) form = null; repaint(x); return true; }
    if ((x = q('data-chipup')) || (x = q('data-chipdown'))) {
      const up = x.hasAttribute('data-chipup'), id = up ? x.dataset.chipup : x.dataset.chipdown, i = at(id);
      if (i < 0 || (up ? i === 0 : i === list.length - 1)) return true;
      // Before the one above it (or after the one below), naming both neighbours so a resent edit lands the same.
      chipOps([up ? { op: 'move', key: 'replyShortcuts', item: id, items: [list[i - 1].id], after: list.slice(0, i - 1).reverse().map(c => c.id) }
        : { op: 'move', key: 'replyShortcuts', item: id, items: list.slice(i + 2).map(c => c.id), after: [list[i + 1].id] }]);
      repaint(x); document.querySelector(`[${up ? 'data-chipup' : 'data-chipdown'}="${CSS.escape(id)}"]:not([disabled])`)?.focus();
      return true;
    }
    if ((x = q('data-chipreset'))) { form = null; chipOps([{ op: 'reset', key: 'replyShortcuts', items: plainChips() }]); repaint(x); toast('✓', 'Reply shortcuts reset', 1600); return true; }
    if ((x = q('data-chipsave'))) {
      const box = x.closest('[data-chipform]'), label = String(box?.querySelector('[data-chiplabel]')?.value || '').replace(/\s+/g, ' ').trim(), text = String(box?.querySelector('[data-chiptext]')?.value || '').replace(/\s+/g, ' ').trim();
      if (!okText(label, 24) || !okText(text, 500)) { toast('!', 'Give it a name and the words it adds', 1800); (label ? box?.querySelector('[data-chiptext]') : box?.querySelector('[data-chiplabel]'))?.focus(); return true; }
      const id = form?.id || '';
      if (id) chipOps([{ op: 'set', key: chipKey(id), item: { label, text } }]);
      else { const chip = { id: newChipId(), label, text }; chipOps([{ op: 'add', key: 'replyShortcuts', item: chip }]);
        // Opened from + over selected words: use it on them now.
        const p = pending; pending = null;
        if (p && Date.now() - p.at < 30 * 60e3) addToReply(p.wid, shortcutBlock(p.words, text)); }
      form = null; repaint(x);
      return true;
    }
    return false;
  }
  const focusForm = () => setTimeout(() => { const i = document.querySelector('[data-chipform] [data-chiplabel]'); try { i?.focus({ preventScroll: false }); i?.scrollIntoView?.({ block: 'nearest' }); } catch (e) {} }, 0);

  function back() { if (cur && el && !el.hidden || cur && !window.getSelection().isCollapsed) { clear(); return 'selection'; } return ''; }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
  // Settings › Text selection menu is the add form's place; the list of apps that take saved words is asked a few seconds
  // after start too, so Save can show before Settings was ever opened on this device.
  if (typeof setTimeout === 'function' && globalThis.document) setTimeout(() => { void findSavers(); }, 5000);
  // The app list loaded (or changed) and this device has never asked it: ask now, so Save shows without waiting 6 hours.
  window.addEventListener?.('wizard:apps', () => { if (!savedAt() || unasked()) void findSavers(); });
  window.WosSelMenu = { back, band, edgeScroll, html, act, ITEMS, enabled, setEnabled, show, hide, chips, undo, findSavers, saveTarget, DEFAULT_CHIPS, retiredChipOps, get state() { return { open: !!el && !el.hidden, items: el && !el.hidden ? [...el.querySelectorAll('[data-sm]')].map(b => b.dataset.sm) : [], text: cur?.text || '', own: own(), moved: pos ? { ...pos } : null, chips: el && !el.hidden ? [...el.querySelectorAll('.sm-chips .sm-pill')].map(b => b.dataset.smchip || (b.hasAttribute('data-smadd') ? '+' : b.dataset.sm)) : [] }; } };
})();
