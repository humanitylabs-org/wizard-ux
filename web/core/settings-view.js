/* Wizard UX core: Settings › the Settings view itself (mount: the page list, rendering a page, Back, focus and
 * dispatch), deep links into a page (route, with the one deferred System link and cancelWait) and the shared focus
 * trap. Moved verbatim out of core/settings.js (wizard-ux issue 1665: split the giant front-end files, no behaviour
 * change). settings.js calls this once, where the code used to be, with the closure names it reads, and keeps the
 * functions it returns under their old names. Loaded before settings.js everywhere that loads it.
 * The body below keeps settings.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.settingsParts = window.WizCore.settingsParts || {};
window.WizCore.settingsParts.view = function ({ aboutOn, attention, cardHtml, chatsHost, chatsName, compactOn, esc, featurePages, features, filled, mounts, pageOf, PAGES, subtitle }) {
  /* Compact Settings (switch wizard/compact-settings, wizard-ux issue 3183, off by default): the category list in the
   * Apps and AI Chats menus' style (an icon per row under Preferences, System and Other, About & updates last with one
   * small dot while an update needs you; the update card itself moves onto About & updates) and Appearance in three tabs
   * (Skins, Background, Window). Off: every line below takes the old path. */
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const ICONS = {
    appearance: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.5" cy="10.5" r="1"/><path d="M12 20.5c-1.5 0-2-1-2-2s1-2 2-2"/>',
    chats: '<path d="M4.5 5.5h15v10.5H10l-5.5 4z"/>',
    notifications: '<path d="M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.5 1.5h-14z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    voice: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
    overview: '<circle cx="12" cy="5.5" r="2"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="18.5" r="2"/><path d="M12 7.5v4.5l-5 5M12 12l5 5"/>',
    ai: '<path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z"/><path d="M18.5 16.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
    network: '<path d="M12 3.5l7.5 3v5.5c0 4.5-3.3 7.5-7.5 8.5-4.2-1-7.5-4-7.5-8.5V6.5z"/>',
    storage: '<rect x="3.5" y="6.5" width="17" height="11" rx="2"/><path d="M7.5 13.5h.01M11 13.5h5.5"/>',
    phones: '<rect x="2.5" y="5" width="13" height="9.5" rx="1.5"/><path d="M6 18h6"/><rect x="16.5" y="8.5" width="5" height="10" rx="1.2"/>',
    connections: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    privacy: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"/>',
    schedules: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    usage: '<path d="M6 19.5v-7M12 19.5v-14M18 19.5v-9"/>',
    'try-features': '<path d="M9 3.5h6M10 3.5v5.5l-5 8.5a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3L14 9V3.5"/><path d="M7.5 15h9"/>',
    recovery: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/>',
    about: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5h.01"/>',
  };
  const GROUPS = [['Preferences', ['appearance', 'chats', 'notifications', 'voice', 'phone']], ['System', ['overview', 'ai', 'network', 'storage', 'phones', 'connections', 'privacy']]];
  const groupOf = id => GROUPS.find(([, ids]) => ids.includes(id))?.[0] || 'Other';
  const ORDER = ['Preferences', 'System', 'Other'];
  // The category list, compact: rows keep data-st-page, aria-current and the quiet value, so keys, search and deep links act as before.
  function compactNav(pages, selected, ctx, dot) {
    const row = p => `<button class="st-category cs-cat" data-st-page="${p.id}" aria-current="${p.id === selected ? 'page' : 'false'}"><span class="cs-ic">${svg(ICONS[p.id] || ICONS.about)}</span><span class="st-tx"><b>${p.title}</b></span><span class="st-val" data-st-subtitle="${p.id}">${esc(subtitle(p.id, ctx))}</span>${p.id === 'about' && dot ? '<span class="cs-dot" role="img" aria-label="Update available"></span>' : ''}<span class="st-go" aria-hidden="true">›</span></button>`;
    const about = pages.find(p => p.id === 'about');
    const groups = ORDER.map(g => [g, pages.filter(p => p.id !== 'about' && groupOf(p.id) === g)]).filter(([, l]) => l.length);
    return groups.map(([g, l]) => `<h4 class="st-navgroup">${g}</h4>${l.map(row).join('')}`).join('') + (about ? `<div class="cs-foot">${row(about)}</div>` : '');
  }
  // Appearance's tabs: the shared Look feature draws Skins and Background; every other Appearance feature is on Window.
  const TABS = [['skins', 'Skins'], ['background', 'Background'], ['window', 'Window']];
  const tabsHtml = (tab, tabs = TABS, cls = 'cs-tabs', name = 'Appearance') => `<div class="${cls}" role="tablist" aria-label="${name}">${tabs.map(([id, name]) => `<button type="button" role="tab" data-st-tab="${id}" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}">${name}</button>`).join('')}</div>`;
  /* About & updates in rows (switch wizard/about-updates-rows, wizard-ux issue 3252, off by default): three tabs. System
   * and Apps are the updates feature's two halves (core/os-updates.js reads ctx.aboutTab); System also holds the owner's
   * update settings and Wizard for Mac; every other About feature is on About & help. Off: the one long page. */
  const ABOUT_TABS = [['system', 'System'], ['apps', 'Apps'], ['help', 'About & help']];
  const ABOUT_SYSTEM = ['updates', 'owner-settings-about', 'mac-app-updates'];
  const aboutHas = (f, tab) => tab === 'apps' ? f.id === 'updates' : ABOUT_SYSTEM.includes(f.id) === (tab === 'system');
  const TAB_IDS = tab => (ABOUT_TABS.some(([id]) => id === tab) ? ABOUT_TABS : TABS).map(([id]) => id);
  function mount(root, adapter) {
    root.classList.add('st-root'); root.dataset.settingsRoot = '';
    const ctx = { ...adapter, root }, api = { render, focus, back, destroy, dispatch, context: ctx, get page() { return page; } };
    let skinImportMessage = '', page = '', confirm = null, wanted = '';
    // Search box (try-wizard issue 94, on for everyone): `query` filters the category list to the pages
    // that mention it and marks every place it appears on the open page; `searchScrolled` keeps background repaints
    // from scrolling again once the first hit was brought into view.
    let query = '', searchScrolled = '', searchPage = '', aboutSearched = '';
    // Typing must never wait on building every page (wizard-ux issue 2311: a phone froze on the first letter): each
    // page's words are read a page at a time in idle time once Settings opens, and read again the same way (the old words
    // serve meanwhile) when a search starts on words older than WORDS_FRESH, so a keystroke only filters text it has.
    const pageWords = new Map(), WORDS_FRESH = 10000, READ_BUDGET = 8; let wordsGen = 0, wordsAt = 0, wordsQueue = null, rendering = false, again = null;
    const desktop = adapter.shell === 'desktop';
    const effectivePage = () => page || (desktop ? (filled('overview')() ? 'overview' : 'appearance') : '');
    // A search pick (below) shows a page beside the list without opening it, so a narrow window keeps the list.
    const openPage = () => (!page && searchPage) || effectivePage();
    ctx.render = () => render(true);
    ctx.paintUsage = () => { const g = root.querySelector('[data-usage]'); if (g) g.outerHTML = window.WosUsage.html(); paintSubtitles(); };
    function paintSubtitles() {
      root.querySelectorAll?.('[data-st-subtitle]').forEach(el => { el.textContent = subtitle(el.dataset.stSubtitle, ctx); });
    }
    function render(force = false) {
      // One paint at a time (wizard-ux issue 2311): a repaint asked for while one is being built (a feature whose html()
      // calls ctx.render or sends wos:prefs) gets one more paint right after; what that paint asks for is dropped, so a
      // feature that asks on every build can never keep Settings repainting for ever.
      if (rendering) { if (again !== 'done') again = again === true || force === true ? true : 'soft'; return; }
      rendering = true;
      try {
        paintNow(force);
        if (again) { const f = again === true; again = 'done'; paintNow(f); }
      } finally { rendering = false; again = null; }
    }
    function paintNow(force) {
      // Background polls must not replace an active form under a keystroke.
      // Explicit feature actions render via ctx.render; skin changes use tokens.
      if (force !== true && [...features.values()].some(f => pageOf(f) === openPage() && f.deferRefresh?.(ctx))) return;
      if (adapter.visible && !adapter.visible()) return;
      // Scroll positions are read only where a repaint replaces the scroller: reading one after a keystroke costs a full
      // layout, and the kept list (paintKeepingBox) keeps its own.
      const keeping = !!boxIn(root), paneWas = root.querySelector('.st-page'), paneTop = paneWas && !paneWas.hidden ? paneWas.scrollTop : 0;
      const top = keeping ? 0 : root.scrollTop, indexTop = keeping ? 0 : root.querySelector('.st-index')?.scrollTop || 0, active = root.contains(document.activeElement) ? document.activeElement : null;
      const attrs = active ? [...active.attributes].filter(a => a.name.startsWith('data-')) : [];
      const record = active?.closest('[data-ubid]')?.dataset.ubid;
      const selection = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
      const shown = PAGES.filter(p => !p.available || p.available(ctx));
      // A page whose availability is still being checked (a cold deep link) opens once it turns out available.
      if (wanted && !page && shown.some(p => p.id === wanted)) page = wanted;
      if (wanted && (page === wanted || !PAGES.find(p => p.id === wanted)?.pending?.())) wanted = '';
      if (page && !shown.some(p => p.id === page)) { if (PAGES.find(p => p.id === page)?.pending?.()) wanted = page; page = ''; }
      if (searchPage && !shown.some(p => p.id === searchPage)) searchPage = '';
      const q = query.trim();
      const hits = q ? searchHits(shown, q) : null;
      const pages = hits ? shown.filter(p => hits.has(p.id)) : shown;
      const selected = openPage();
      const heading = PAGES.find(p => p.id === selected)?.title || '';
      const items = attention(ctx);
      const attentionHtml = items.length ? `<div class="st-attention" aria-label="Needs attention">${items.map(i => `<button data-st-attention="${esc(i.feature)}">${esc(i.title)}<span aria-hidden="true">›</span></button>`).join('')}</div>` : '';
      // Desktop shows About & updates beside the list with the card on it, so the list does not repeat it.
      const compact = !!compactOn?.(), update = compact ? !!cardHtml() : false;
      const card = hits || (desktop && selected === 'about') || compact ? '' : cardHtml();
      const nav = compact ? compactNav(pages, selected, ctx, update) : pages.map((p, i) => (p.group && p.group !== pages[i - 1]?.group && pages.some(q => q.group && q.group !== p.group) ? `<h4 class="st-navgroup">${esc(p.group)}</h4>` : '') + `<button class="st-category" data-st-page="${p.id}" aria-current="${p.id === selected ? 'page' : 'false'}"><span class="st-tx"><b>${p.title}</b></span><span class="st-val" data-st-subtitle="${p.id}">${esc(subtitle(p.id, ctx))}</span><span class="st-go" aria-hidden="true">›</span></button>`).join('');
      let fs = [...features.values()].filter(f => pageOf(f) === selected && (!ctx.skinDraft || f.id === 'look') && (!f.available || f.available(ctx)));
      // Compact: the page that holds the skins gets its tabs (not while searching, so every hit stays in view).
      const tabbed = compact && !hits && !ctx.skinDraft && fs.some(f => f.id === 'look');
      ctx.lookTabbed = tabbed;
      // About & updates keeps its tabs while searching: a new search opens the first tab that has the words, and any tab
      // can still be picked by hand.
      const about = selected === 'about' && !!aboutOn?.();
      if (about) {
        if (!ABOUT_TABS.some(([id]) => id === ctx.aboutTab)) ctx.aboutTab = 'system';
        if (hits && aboutSearched !== q) { aboutSearched = q; ctx.aboutTab = aboutTabWith(fs, q) || ctx.aboutTab; }
        fs = fs.filter(f => aboutHas(f, ctx.aboutTab));
      }
      ctx.aboutTabbed = about;
      if (tabbed) { ctx.lookTab = TABS.some(([id]) => id === ctx.lookTab) ? ctx.lookTab : 'skins'; fs = fs.filter(f => f.id === 'look' || ctx.lookTab === 'window'); }
      // About & updates leads with the update card and its choices; the connection rows follow.
      // Wizard for Mac's own updates (wizard-ux issue 1624) sit right under the WizardOS group.
      // About & updates ends with Try new features; mac-app-updates sits right above it.
      // Owner settings about updates (owner-settings-about, wizard-ux issue 2051) sit right under the update card.
      const lead = f => f.id === 'updates' ? 3 : f.id === 'owner-settings-about' ? 2 : f.id === 'mac-app-updates' ? 1 : f.id === 'try-features' ? -1 : 0;
      if (selected === 'about') fs.sort((x, y) => lead(y) - lead(x));
      // Looks (core/looks.js, switch wizard/looks; wizard-ux issue 3044) sit first on Look, above the skins.
      if (selected === 'appearance') fs.sort((x, y) => (y.id === 'looks') - (x.id === 'looks'));
      // One feature that fails to build leaves its own place empty, never the whole of Settings (wizard-ux issue 2311).
      const built = f => { try { return f.html(ctx); } catch (e) { console.error(e); return ''; } };
      const content = (tabbed ? tabsHtml(ctx.lookTab) : about ? tabsHtml(ctx.aboutTab, ABOUT_TABS, 'sta-tabs', 'About &amp; updates') : '') + fs.map(f => `<section data-settings-feature="${esc(f.id)}">${built(f)}</section>`).join('');
      root.dataset.settingsPage = page;
      root.dataset.settingsNested = ctx.skinDraft ? 'true' : 'false';
      const html = `<div class="st-inner ${desktop ? 'st-desktop' : 'st-phone'} ${page ? 'st-in-page' : ''}${compact ? ' st-compact' : ''}${about ? ' st-about' : ''}"><div class="st-index"><h3 class="st-title" tabindex="-1">Settings</h3>${searchBox()}${card}${hits ? '' : attentionHtml}<nav aria-label="Settings categories">${nav}${hits && !pages.length ? `<p class="st-search-none" role="status">No settings mention “${esc(q)}”</p>` : ''}</nav></div><div class="st-page" ${selected ? '' : 'hidden'}><header class="st-page-head"><button data-st-back aria-label="${ctx.skinDraft ? 'Back to Look' : 'Back to Settings'}">‹${about ? '<span class="sta-back" aria-hidden="true">Settings</span>' : ''}</button><h3 tabindex="-1">${ctx.skinDraft ? 'New skin' : heading}</h3></header>${content}</div></div>${confirm ? `<div class="st-confirm-scrim"><section class="st-confirm" role="alertdialog" aria-modal="true" aria-labelledby="st-confirm-title"><h3 id="st-confirm-title">Use ${esc(chatsName(confirm.id))} for all your chats?</h3><p>You can switch back here any time.</p><div class="st-actions"><button data-chats-cancel ${ctx.chatsBusy ? 'disabled' : ''}>Cancel</button><button data-chats-confirm ${ctx.chatsBusy ? 'disabled' : ''}>${ctx.chatsBusy ? 'Switching…' : 'Use ' + esc(chatsName(confirm.id))}</button></div></section></div>` : ''}`;
      // A background refresh that changes nothing leaves the page alone: rewriting identical markup made Settings blink
      // and sent the desktop's own-scrolling category list back to the top (several modules refresh on timers).
      // The skin-import status line lives outside the markup, so it is written on the skip path too.
      if (force !== true && html === root.__stHtml && root.firstElementChild) { const s = root.querySelector('[data-skinimport-status]'); if (s) s.textContent = skinImportMessage; return; }
      root.__stHtml = html;
      const folds = foldsBefore();
      const kept = paintKeepingBox(html);
      foldsAfter(folds);
      for (const f of fs) if (f.painted) { try { f.painted(ctx, root.querySelector(`[data-settings-feature="${CSS.escape(f.id)}"]`)); } catch (e) { console.error(e); } }
      if (!kept) { root.scrollTop = top; const index = root.querySelector('.st-index'); if (index) index.scrollTop = indexTop; }
      const pane = root.querySelector('.st-page'); if (pane && paneTop) pane.scrollTop = paneTop;
      const importStatus = root.querySelector('[data-skinimport-status]'); if (importStatus) importStatus.textContent = skinImportMessage;
      // After the scroll positions are put back, so the jump to the first hit isn't undone.
      if (hits) markHits(q, selected);
      if (attrs.length && !(active && active.isConnected)) { const scope = record ? root.querySelector(`[data-ubid="${CSS.escape(record)}"]`) : root; const sel = attrs.map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join(''); const target = scope?.querySelector(sel); target?.focus({ preventScroll: true }); if (target && selection) target.setSelectionRange(...selection); }
      const U = window.WosUsage;
      if (U && !U.loading && (!U.snap || Date.now() - U.at > 60000)) U.load().then(ctx.paintUsage);
    }
    // A disclosure (<details>) someone opened or closed keeps that state across repaints (wizard-ux issue 2462: the
    // Unsent help snapped shut every few seconds while messages retried). Each one is matched by its feature section,
    // its id or title, and its place among same-named ones; the person's choice wins only while the page's own markup
    // still gives that disclosure the same default, so a feature that opens or closes one on purpose still can.
    function foldKey(d, seen) {
      const own = d.id || d.dataset?.fold || [...d.children].find(n => n.tagName === 'SUMMARY')?.textContent.replace(/\s+/g, ' ').trim() || '';
      const base = (d.closest('[data-settings-feature]')?.dataset.settingsFeature || '') + '|' + own;
      const n = seen.get(base) || 0; seen.set(base, n + 1);
      return base + '|' + n;
    }
    function foldsBefore() {
      const out = new Map(), seen = new Map();
      for (const d of root.querySelectorAll?.('details') || []) {
        const key = foldKey(d, seen);
        if (typeof d.__stDefault === 'boolean' && d.open !== d.__stDefault) out.set(key, { open: d.open, markup: d.__stDefault });
      }
      return out;
    }
    function foldsAfter(folds) {
      const seen = new Map();
      for (const d of root.querySelectorAll?.('details') || []) {
        const key = foldKey(d, seen), markup = d.hasAttribute('open'), was = folds.get(key);
        // A kept element (nothing rebuilt it) already shows the person's choice; its default stays the markup's.
        if (typeof d.__stDefault !== 'boolean') d.__stDefault = markup;
        if (was && was.markup === d.__stDefault && d.open !== was.open) d.open = was.open;
      }
    }
    // Repaint everything except the search box: the box someone is typing into (an IME may be composing a word in it)
    // stays the same element, so it keeps its letters, focus, caret and keyboard (wizard-ux issue 2311).
    // Returns false when it had to replace everything (the first paint, or markup without a box).
    function boxIn(parent) {
      const index = [...(parent?.children || [])].find(n => n.classList?.contains('st-inner'))?.querySelector('.st-index');
      return index && index.parentNode.parentNode === parent ? [...index.children].find(n => n.classList.contains('st-search')) || null : null;
    }
    function paintKeepingBox(html) {
      const box = boxIn(root);
      if (!box) { root.innerHTML = html; return false; }
      const t = document.createElement('template'); t.innerHTML = html;
      const nextBox = boxIn(t.content);
      if (!nextBox) { root.innerHTML = html; return false; }
      const index = box.parentNode, inner = index.parentNode, nextIndex = nextBox.parentNode, nextInner = nextIndex.parentNode;
      const swap = (keep, next) => {
        for (const a of [...keep.attributes]) if (!next.hasAttribute(a.name)) keep.removeAttribute(a.name);
        for (const a of [...next.attributes]) if (keep.getAttribute(a.name) !== a.value) keep.setAttribute(a.name, a.value);
        const nodes = [...next.parentNode.childNodes], at = nodes.indexOf(next);
        while (keep.previousSibling) keep.previousSibling.remove();
        while (keep.nextSibling) keep.nextSibling.remove();
        keep.before(...nodes.slice(0, at)); keep.after(...nodes.slice(at + 1));
      };
      swap(box, nextBox); swap(index, nextIndex); swap(inner, nextInner);
      const input = box.querySelector('[data-st-search]');
      if (input && input.value !== query) input.value = query;
      return true;
    }
    // Each page's words (pageWords above); a page whose features fail to build counts as its title.
    function readWords(p) {
      let text = p.title || ''; try { text = pageText(p); } catch (_) {}
      pageWords.set(p.id, { text: text.toLowerCase(), gen: wordsGen });
    }
    // What a search matches a page on: its words once read, its title until then.
    const wordsOf = p => pageWords.get(p.id)?.text ?? String(p.title || '').toLowerCase();
    function forgetWords() { pageWords.clear(); if (wordsQueue && typeof clearTimeout === 'function') clearTimeout(wordsQueue); wordsQueue = null; }
    // Read (fresh: read again) the pages' words ahead, one page per idle slot, so no single task holds the page up.
    function readAhead(fresh) {
      if (fresh) { wordsGen++; wordsAt = Date.now(); } else if (!wordsAt) wordsAt = Date.now();
      if (wordsQueue || typeof setTimeout !== 'function') return;
      const next = () => {
        wordsQueue = null;
        if (root.isConnected === false || !mounts.has(api)) return;
        const p = PAGES.find(p => (pageWords.get(p.id)?.gen ?? -1) < wordsGen && (!p.available || p.available(ctx)));
        if (!p) return;
        // A page read while a search runs joins (or leaves) the results as soon as its words are in.
        const needle = query.trim().toLowerCase(), was = needle && wordsOf(p).includes(needle);
        readWords(p);
        if (needle && wordsOf(p).includes(needle) !== was) render();
        wordsQueue = setTimeout(next, 16);
      };
      wordsQueue = setTimeout(next, 0);
    }
    function searchBox() {
      return `<div class="st-search" role="search"><input type="search" data-st-search="" placeholder="Search settings" aria-label="Search settings" autocomplete="off" spellcheck="false" value="${esc(query)}"></div>`;
    }
    // The words a page shows: its title, its subtitle and every feature on it, as plain text (inert template, so
    // nothing in the markup loads or runs).
    function pageText(p) {
      const fs = [...features.values()].filter(f => pageOf(f) === p.id && (!f.available || f.available(ctx)));
      // Search reads every Appearance tab (compact Settings draws one at a time), never only the one on screen.
      const about = p.id === 'about' && !!aboutOn?.();
      if (about) return `${p.title} ${ABOUT_TABS.map(([id, name]) => name + ' ' + aboutText(fs, id)).join(' ')}`;
      let html = ''; const tabbed = ctx.lookTabbed; ctx.lookTabbed = false;
      try { for (const f of fs) { try { html += ' ' + f.html(ctx); } catch (_) {} } } finally { ctx.lookTabbed = tabbed; }
      const t = document.createElement('template'); t.innerHTML = html;
      t.content.querySelectorAll('script, style, template').forEach(n => n.remove());
      return `${p.title} ${p.words?.() || ''} ${subtitle(p.id, ctx)} ${t.content.textContent}`;
    }
    // The words on one About & updates tab, folded Details included, and the first tab that has the words searched for.
    function aboutText(fs, tab) {
      const was = [ctx.aboutTabbed, ctx.aboutTab]; let html = ''; ctx.aboutTabbed = true; ctx.aboutTab = tab;
      try { for (const f of fs) if (aboutHas(f, tab)) { try { html += ' ' + f.html(ctx); } catch (_) {} } } finally { [ctx.aboutTabbed, ctx.aboutTab] = was; }
      const t = document.createElement('template'); t.innerHTML = html;
      return t.content.textContent;
    }
    const aboutTabWith = (fs, q) => ABOUT_TABS.find(([id, name]) => `${name} ${aboutText(fs, id)}`.toLowerCase().includes(q.toLowerCase()))?.[0] || '';
    function searchHits(pages, q) {
      // Pages not read yet are read here for at most READ_BUDGET ms; the rest follow from readAhead and repaint as they
      // arrive, so a search started the moment Settings opens never builds every page inside one keystroke. Without a
      // screen (no frames to keep) every page is read at once.
      const needle = q.toLowerCase(), out = new Set(), until = typeof requestAnimationFrame === 'function' ? Date.now() + READ_BUDGET : Infinity;
      let unread = false;
      for (const p of pages) {
        if (!pageWords.has(p.id)) { if (Date.now() < until) readWords(p); else unread = true; }
        if (wordsOf(p).includes(needle)) out.add(p.id);
      }
      if (unread) readAhead();
      return out;
    }
    // Wrap each case-insensitive match in the category titles and on the open page in <mark class="st-hit">, then
    // bring the page's first one into view (once per page and query).
    function markHits(q, selected) {
      const needle = q.toLowerCase(), first = [];
      const wrap = scope => {
        if (!scope) return;
        const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement?.closest('script, style, textarea, select, option, mark, [data-st-search]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
        const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
        for (const node of nodes) {
          const text = node.nodeValue, low = text.toLowerCase();
          let at = low.indexOf(needle); if (at < 0) continue;
          const frag = document.createDocumentFragment(); let from = 0;
          while (at >= 0) {
            if (at > from) frag.append(text.slice(from, at));
            const m = document.createElement('mark'); m.className = 'st-hit'; m.textContent = text.slice(at, at + needle.length); frag.append(m);
            if (scope.classList.contains('st-page')) first.push(m);
            from = at + needle.length; at = low.indexOf(needle, from);
          }
          if (from < text.length) frag.append(text.slice(from));
          node.replaceWith(frag);
        }
      };
      root.querySelectorAll('.st-category .st-tx').forEach(wrap);
      const pane = root.querySelector('.st-page:not([hidden])'); wrap(pane);
      const key = selected + '\n' + needle;
      // The first mark someone can see (words inside a closed or hidden part are marked but not scrolled to).
      const lead = first.find(m => m.getClientRects?.().length) || first[0];
      // Words only inside a folded Details row on About & updates: open that row once, so the search shows them.
      if (lead && searchScrolled !== key && !lead.getClientRects?.().length) { const fold = lead.closest('.st-about .osr-fold'); if (fold) fold.open = true; }
      if (lead) lead.classList.add('st-hit-first');
      if (lead && searchScrolled !== key) { searchScrolled = key; lead.scrollIntoView?.({ block: 'center' }); }
    }
    function search(value) {
      const before = openPage();
      query = String(value || ''); searchScrolled = ''; aboutSearched = '';
      const q = query.trim();
      searchPage = '';
      // Desktop shows a page beside the list: when that page doesn't mention the words, show the first one that does.
      // Without a page picked yet the pick stays a search pick, so a narrow window keeps its list (and the box) open.
      if (q && desktop) {
        const shown = PAGES.filter(p => !p.available || p.available(ctx)), hits = searchHits(shown, q);
        const next = shown.find(p => hits.has(p.id))?.id;
        // Compare with the page that shows without a search pick: an earlier pick never counts as "already open".
        if (next && !hits.has(effectivePage())) { if (page) page = next; else searchPage = next; }
      }
      if (openPage() !== before) {
        for (const f of features.values()) if (pageOf(f) === before) f.leave?.(ctx);
        for (const f of features.values()) if (pageOf(f) === openPage()) f.enter?.(ctx);
      }
      render(true);
    }
    function focus(id) {
      for (const f of features.values()) if (pageOf(f) === openPage()) f.leave?.(ctx);
      const f = features.get(id) || [...features.values()].find(f => f.aliases?.includes(id));
      wanted = ''; searchPage = '';
      page = (f && pageOf(f)) || featurePages[id] || (id === 'updates' ? 'about' : PAGES.some(p => p.id === id) ? id : '');
      // A link to a feature on Appearance's tabs (compact Settings) opens the tab that holds it: Skins for the skins, Window for the rest.
      const look = features.get('look'); if (f && look && pageOf(look) === page) ctx.lookTab = f.id === 'look' ? 'skins' : 'window';
      // About & updates opens on System, or on the tab that holds the linked feature; a search picks its own (above).
      ctx.aboutTab = f && !aboutHas(f, 'system') ? 'help' : 'system'; aboutSearched = '';
      for (const f of features.values()) if (pageOf(f) === openPage()) f.enter?.(ctx);
      confirm = null; render(); root.scrollTop = 0;
      const pane = root.querySelector('.st-page'); if (pane) pane.scrollTop = 0;
      // Searching: a page opened from the filtered list starts at its first hit, not at the top.
      if (!id || !f) root.querySelector('.st-page mark.st-hit-first')?.scrollIntoView?.({ block: 'center' });
      const g = id ? root.querySelector(`[data-settings-feature="${CSS.escape(f?.id || id)}"]`) : null;
      g?.scrollIntoView?.({ block: 'nearest' });
      (g?.querySelector(ctx.aboutTabbed ? 'summary, button:not(:disabled)' : 'button:not(:disabled)') || root.querySelector(page ? '.st-page-head h3' : '.st-title'))?.focus({ preventScroll: true });
    }
    function back() {
      settleTyped();
      const inBox = document.activeElement?.matches?.('[data-st-search]') && root.contains(document.activeElement);
      // Search: Esc/Back in the box, or at the list, clears the words first (a page goes back to the list, words kept).
      if (query && inBox) { search(''); root.querySelector('[data-st-search]')?.focus({ preventScroll: true }); return true; }
      for (const f of features.values()) if (pageOf(f) === openPage() && f.back?.(ctx)) return true;
      if (confirm) { if (!ctx.chatsBusy) { confirm = null; render(); root.querySelector('[data-chats-choice][aria-checked="true"]')?.focus(); } return true; }
      if (query && !page) { search(''); root.querySelector('[data-st-search]')?.focus({ preventScroll: true }); return true; }
      if (!page) return false;
      const previous = page; focus(); root.querySelector(`[data-st-page="${previous}"]`)?.focus({ preventScroll: true }); return true;
    }
    function openStore(id) { ctx.openStore?.(id); }
    function askChats(id) {
      if (ctx.chatsBusy || id === chatsHost()?.defaultId() || !chatsHost()?.installed().some(a => a.id === id)) return;
      confirm = { id }; render(); root.querySelector('[data-chats-cancel]')?.focus();
    }
    async function useChats() {
      if (!confirm || ctx.chatsBusy) return;
      const id = confirm.id; ctx.chatsBusy = true; render();
      try {
        const url = '/wizard-os-home/store-install/_slots/chats';
        const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Wizard-Store': '1' }, body: JSON.stringify({ default: id }) });
        if (!response.ok) { let message = 'Could not change Chats'; try { message = (await response.json()).error || message; } catch (_) {} throw Error(message); }
        const check = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
        if (!check.ok || (await check.json()).default !== id) throw Error('The App Manager has not confirmed this Chats choice. Try again.');
        await window.WizCore.refreshApps();
        if (chatsHost()?.defaultId() !== id) throw Error('The app list has not confirmed this Chats choice. Try again.');
        ctx.chatsChanged?.(id);
        ctx.toast?.('✓', 'Using ' + chatsName(id), 2200);
      } catch (error) { ctx.toast?.('!', String(error.message || error), 3200); }
      finally { ctx.chatsBusy = false; confirm = null; render(); root.querySelector('[data-chats-choice][aria-checked="true"]')?.focus({ preventScroll: true }); }
    }
    function dispatch(el, event) {
      if (el.classList?.contains('st-confirm-scrim')) return back();
      if (el.closest('[data-chats-confirm]')) { useChats(); return true; }
      if (el.closest('[data-chats-cancel]')) { back(); return true; }
      if (confirm) return false;
      const nav = el.closest('[data-st-page]'), att = el.closest('[data-st-attention]');
      if (nav || att) { focus(nav ? nav.dataset.stPage : att.dataset.stAttention); return true; }
      if (el.closest('[data-st-back]')) return back();
      const tab = el.closest('[data-st-tab]'); if (tab) { pickTab(tab.dataset.stTab); return true; }
      const choose = el.closest('[data-chats-choice]'); if (choose) { askChats(choose.dataset.chatsChoice); return true; }
      if (el.closest('[data-chats-store]')) { openStore(); return true; }
      const id = el.closest('[data-settings-feature]')?.dataset.settingsFeature, f = features.get(id);
      return !!f?.act?.(ctx, el, event);
    }
    const click = e => dispatch(e.target, e);
    function pickTab(id, focusIt = false) { if (ABOUT_TABS.some(([t]) => t === id)) ctx.aboutTab = id; else ctx.lookTab = id; render(true); if (focusIt) root.querySelector(`[data-st-tab="${id}"]`)?.focus(); }
    // A feature's own right-click menu (compact Settings: Edit skin / Delete skin on an own skin); nothing else changes.
    const contextMenu = e => { const id = e.target.closest?.('[data-settings-feature]')?.dataset.settingsFeature; if (features.get(id)?.context?.(ctx, e.target, e)) e.preventDefault(); };
    // An IME composing a word in the box (Gboard composes whole words) narrows the list as it goes: repaints keep the
    // box itself (paintKeepingBox), so the word being composed is never touched. compositionend catches a last change.
    // The list follows the box once per frame, never inside the keystroke itself: the letter shows at once and quick typing
    // costs one repaint per frame. Without frames (a test without a screen) it follows at once.
    let typed = null, typedFrame = 0;
    const flushTyped = () => { typedFrame = 0; if (typed === null) return; const v = typed; typed = null; if (v !== query) search(v); };
    const searchInput = e => {
      if (!e.target.matches?.('[data-st-search]')) return;
      typed = String(e.target.value || '');
      if (typeof requestAnimationFrame !== 'function') return flushTyped();
      if (!typedFrame) typedFrame = requestAnimationFrame(flushTyped);
    };
    const searchComposed = searchInput;
    // Enter, Esc and Back act on what is in the box now.
    function settleTyped() { if (typedFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(typedFrame); flushTyped(); }
    // A new search reads the pages afresh (switches may have changed them since), ahead of the first letter.
    const searchFocus = e => { if (e.target.matches?.('[data-st-search]')) { readAhead(!query.trim() && Date.now() - wordsAt > WORDS_FRESH); } };
    const featureInput = e => { const id = e.target.closest('[data-settings-feature]')?.dataset.settingsFeature; features.get(id)?.input?.(ctx, e.target); };
    const change = async e => {
      featureInput(e);
      const input = e.target.closest('[data-skinfile]'); if (!input) return;
      const file = input.files?.[0]; if (!file) return;
      try {
        if (file.size > 8192) throw new Error('Skin JSON must be 8 KB or smaller');
        const definition = JSON.parse(await file.text());
        if (!root.isConnected) return;
        window.WosSkin.compose(definition);
        skinImportMessage = 'Skin composition applied on this device.'; render();
      } catch (error) {
        skinImportMessage = `Not applied: ${error.message}`;
        const status = root.querySelector('[data-skinimport-status]'); if (status) status.textContent = skinImportMessage;
      } finally { input.value = ''; }
    };
    const key = e => {
      if (e.target.matches?.('[data-st-search]')) {
        if (e.key === 'Enter' || e.key === 'Escape') settleTyped();
        if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); search(''); return; }
        if (e.key === 'Enter') { const first = root.querySelector('[data-st-page]'); if (first && query.trim()) { e.preventDefault(); focus(first.dataset.stPage); } return; }
        return;
      }
      const tabKey = e.target.closest?.('[data-st-tab]');
      if (tabKey && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation(); /* the phone steps screens on arrow keys */ const ids = TAB_IDS(tabKey.dataset.stTab), at = ids.indexOf(tabKey.dataset.stTab);
        const n = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length;
        pickTab(ids[n], true); return;
      }
      const choice = e.target.closest?.('[data-chat-after]');
      if (choice && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        const choices = [...choice.closest('[role="radiogroup"]').querySelectorAll('[data-chat-after]')];
        const at = choices.indexOf(choice), next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : (at + (['ArrowRight','ArrowDown'].includes(e.key) ? 1 : -1) + choices.length) % choices.length;
        choices[next].focus(); choices[next].click(); return;
      }
      const dialog = root.querySelector('[data-settings-feature] [aria-modal="true"]');
      if (dialog) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } else trap(e, dialog); return; }
      if (confirm) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } else trap(e, root.querySelector('.st-confirm')); return; }
      const category = e.target.closest('[data-st-page]');
      if (category && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault(); const buttons = [...root.querySelectorAll('[data-st-page]')], at = buttons.indexOf(category), n = (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        const id = buttons[n].dataset.stPage; focus(id); root.querySelector(`[data-st-page="${id}"]`)?.focus(); return;
      }
      const radio = e.target.closest('[data-chats-choice]');
      if (radio && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault(); const buttons = [...root.querySelectorAll('[data-chats-choice]')], at = buttons.indexOf(radio), delta = ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1;
        buttons[(at + delta + buttons.length) % buttons.length].focus(); return;
      }
      const b = e.target.closest('[data-skinpick], [data-skinfamily], [data-ownskin], [data-newskin]');
      if (!b || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const grid = b.closest('[role="group"]'); if (!grid) return;
      e.preventDefault(); const buttons = [...grid.querySelectorAll('button')], at = buttons.indexOf(b);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[n].focus();
    };
    const unsubscribe = ctx.live?.onChange?.(() => render());
    const appsChanged = () => render();
    window.addEventListener?.('wos:prefs', appsChanged); window.addEventListener?.('wizard:apps', appsChanged); window.addEventListener?.('wizard:notify-route', appsChanged); window.addEventListener?.('wizard:notify-phone', appsChanged); window.addEventListener?.('wizard:notify-attention', appsChanged);
    function destroy() { for (const f of features.values()) f.leave?.(ctx); root.removeEventListener('input', featureInput); if (typeof unsubscribe === 'function') unsubscribe(); window.removeEventListener?.('wos:prefs', appsChanged); window.removeEventListener?.('wizard:apps', appsChanged); window.removeEventListener?.('wizard:notify-route', appsChanged); window.removeEventListener?.('wizard:notify-phone', appsChanged); window.removeEventListener?.('wizard:notify-attention', appsChanged); root.removeEventListener('input', searchInput); root.removeEventListener('compositionend', searchComposed); root.removeEventListener('focusin', searchFocus); forgetWords(); if (typedFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(typedFrame); typed = null; mounts.delete(api); root.removeEventListener('click', click); root.removeEventListener('contextmenu', contextMenu); root.removeEventListener('keydown', key); root.removeEventListener('change', change); }
    root.addEventListener('input', searchInput); root.addEventListener('compositionend', searchComposed); root.addEventListener('focusin', searchFocus); root.addEventListener('input', featureInput); root.addEventListener('click', click); root.addEventListener('contextmenu', contextMenu); root.addEventListener('keydown', key); root.addEventListener('change', change); mounts.add(api); render(); readAhead(); return api;
  }
  // One deferred System link at a time: a newer link, Back, or anything the user does first cancels the wait.
  let waiting = null;
  const STOPS = ['popstate', 'hashchange', 'pointerdown', 'keydown'];
  function cancelWait() { if (!waiting) return; clearInterval(waiting); waiting = null; for (const t of STOPS) window.removeEventListener?.(t, cancelWait, true); }
  function route(view, open) {
    cancelWait();
    if (view === 'settings') { open(); return true; }
    const f = [...features.values()].find(f => f.aliases?.includes(view));
    // System pages filled by a package (?view=network etc.) open once something is on them.
    if (!f && !features.has(view)) {
      const sys = PAGES.find(p => p.group === 'System' && p.id === view); if (!sys) return false;
      // A link can arrive before the package fills the page: wait for it (up to 10 s), then open.
      if (sys.available()) open(view);
      else { let n = 0; waiting = setInterval(() => { if (sys.available()) { cancelWait(); open(view); } else if (++n >= 40) cancelWait(); }, 250);
        for (const t of STOPS) window.addEventListener?.(t, cancelWait, true); }
      return true;
    }
    open(f?.id || view); return true;
  }
  // Shared focus containment. Existing shell Back guards own history; never add a second guard here.
  function trap(event, panel) {
    if (event.key !== 'Tab') return;
    const controls = [...panel.querySelectorAll('button:not(:disabled), input, textarea, select, a[href], [tabindex="0"]')].filter(e => e.getClientRects().length);
    if (!controls.length) return;
    const at = controls.indexOf(document.activeElement);
    if (at < 0 || (!event.shiftKey && at === controls.length - 1) || (event.shiftKey && at === 0)) { event.preventDefault(); controls[event.shiftKey ? controls.length - 1 : 0].focus(); }
  }
  return { cancelWait, mount, route, trap };
};
