/* Wizard UX core: Chats › the Sent tab and the bottom tabs Inbox · Tags · Sent (wizard-ux issue 1778, on for
 * everyone; the shell half of wizard-agent-service issue 607). createChats
 * (core/chats.js) calls this once with the closure names it reads. Loaded before chats.js by both shells. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
/* The pill bar (wizard-ux issue 2235): one floating bar of plain-word pills in one opaque rounded container, the selected
 * pill flush with its left edge (Telegram's look), over a short fade of the list it sits on. One component for the phone
 * and the desktop lists (AI chats' Inbox · Sent · Archived today). html({ items: [[key, label]], cur, label, key }) is its
 * markup; each pill is a data-chpill tab, so a list's own click handler and its swipe (core/thread-swipe-back.js) read it.
 * On for everyone (its switch wizard/ai-chats-pill-bar went); the look is in core/phone-sections.css and, for the
 * desktop's AI apps view, layouts/ai-apps/desktop.css. */
window.WizCore.pillBar = window.WizCore.pillBar || (() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function html({ items = [], cur = '', label = '', key = 'pdock' } = {}) {
    if (!items.some(([k]) => k === cur)) return '';
    // A pill's third item is a small count badge (Sent's running chats, Jan, 11 Dec 2026): drawn only above 0.
    const badge = (n, text, word) => n > 0 ? ` aria-label="${esc(text)}, ${n} ${word}"` : '';
    const pill = ([k, text, n = 0, word = 'running']) => `<button type="button" role="tab" class="ch-ppill${k === cur ? ' on' : ''}" data-chpill="${esc(k)}" aria-selected="${k === cur}"${badge(n, text, word)}>${esc(text)}${n > 0 ? `<i class="ch-pbadge" data-pbadge="${esc(k)}" aria-hidden="true">${n > 99 ? '99+' : n}</i>` : ''}</button>`;
    return `<div class="ch-pdock" data-morph-key="${esc(key)}"><nav class="ch-pbar" role="tablist" aria-label="${esc(label)}" data-pbar-view="${esc(cur)}">${items.map(pill).join('')}</nav></div>`;
  }
  /* Centred between the left edge and the + (wizard-ux issue 2348; the phone only): the gap from the screen's left edge
   * to the bar equals the gap from the bar to the list's +. Written as --ch-pbar-right on the dock (core/phone-sections.css
   * keeps the bar right-anchored there): a whole pixel, so the bar's own pixels are exactly as before, only shifted (the
   * gaps differ by at most 1 px). Too wide to centre: today's place, 8 px left of the +. Measured from layout offsets (a
   * pressed +'s scale doesn't count), after each paint and whenever the +, the bar or the list changes size; written only
   * when it changes. */
  let ro = null;
  const seen = new WeakSet(), owners = new WeakMap();
  // The one placement both bars use: `end` is the + spot's distance from the dock's right edge. Re-placed whenever a
  // watched node changes size (`again` says how).
  function fit(dock, bar, end, watch, again) {
    const st = dock.style, dw = dock.offsetWidth, bw = bar.getBoundingClientRect().width || bar.offsetWidth;
    if (!dw) return null;
    const right = Math.max(Math.round(end + 8), Math.round((dw + end - bw) / 2));
    if (st.getPropertyValue('--ch-pbar-right') !== right + 'px') st.setProperty('--ch-pbar-right', right + 'px');
    for (const n of watch) if (!seen.has(n) && typeof ResizeObserver === 'function') {
      seen.add(n); owners.set(n, again);
      ro = ro || new ResizeObserver(es => { new Set(es.map(e => owners.get(e.target))).forEach(f => f?.()); });
      ro.observe(n);
    }
    return right;
  }
  function place(el) {
    const list = el?.matches?.('.ch-list') ? el : el?.querySelector?.('.ch-list.ch-pills');
    const dock = list?.querySelector?.(':scope > .ch-pdock'), bar = dock?.querySelector?.(':scope > .ch-pbar'), fab = list?.querySelector?.(':scope > .ch-fab');
    // (data-shell: the desktop pane's bar sits at a fixed 16 px beside the sidebar's own +, not the list's: desktop.css)
    if (!dock || !bar || document.documentElement.dataset.shell === 'desktop') return null;
    if (!fab || !fab.offsetWidth || !dock.offsetWidth || fab.offsetParent !== dock.offsetParent) { if (dock.style.getPropertyValue('--ch-pbar-right')) dock.style.removeProperty('--ch-pbar-right'); return null; }
    return fit(dock, bar, dock.offsetLeft + dock.offsetWidth - fab.offsetLeft, [fab, bar, list], () => { if (list.isConnected) place(list); });
  }
  /* An app's own tabs in the one app frame (wizard-ux issue 2544): the same bar, centred in the app's window (issue 3004:
   * no + sits beside it, so no room is kept for one), placed again whenever it or its words change size. The tabs keep
   * their words' width (app-title-frame.css); when they can't all fit, only the widest is shortened (an ellipsis on its
   * words, the full name still in the button), or, when that alone can't make room, the widest share one cap. */
  const MIN_TAB = 64;
  function placeLike(dock) {
    const bar = dock?.querySelector?.(':scope > .ch-pbar');
    // (data-shell: as in place, the desktop places its bars in CSS)
    if (!bar || !dock.isConnected || document.documentElement.dataset.shell === 'desktop') return null;
    // measured from the widest place (16 px in, app-title-frame.css), so a bar placed narrower before can grow again
    const tabs = [...bar.children];
    dock.style.removeProperty('--ch-pbar-right');
    for (const t of tabs) if (t.style.maxWidth) t.style.removeProperty('max-width');
    if (bar.scrollWidth > bar.clientWidth && tabs.length) {
      // the widest tab alone gives up the overflow while it keeps MIN_TAB (a few letters, its chevron); otherwise the
      // widest tabs share one cap, as high as the bar allows, and tabs under it stay whole (five long tabs: all capped)
      const ws = tabs.map(t => t.offsetWidth), by = [...ws].sort((a, b) => b - a), room = bar.clientWidth;
      let cap = by[0] - (bar.scrollWidth - room);
      const one = cap >= MIN_TAB ? ws.indexOf(by[0]) : -1;
      if (one < 0) for (let k = 1, rest = ws.reduce((n, w) => n + w, 0); k <= by.length; k++) {
        rest -= by[k - 1]; cap = (room - rest) / k;
        if (k === by.length || cap >= by[k]) break;
      }
      tabs.forEach((t, i) => { if (one >= 0 ? i === one : ws[i] > cap) t.style.maxWidth = Math.max(0, Math.floor(cap)) + 'px'; });
    }
    return fit(dock, bar, 0, [dock, bar], () => { if (dock.isConnected) placeLike(dock); });
  }
  // After a list paint: in the frame that shows it, not in the middle of the paint (issue 3459: measuring there laid the
  // whole page out once more).
  let soonEl = null;
  function placeSoon(el) {
    if (typeof requestAnimationFrame !== 'function' || document.hidden) return place(el);
    if (!soonEl) { soonEl = new Set(); requestAnimationFrame(() => { const all = soonEl; soonEl = null; for (const e of all) if (e?.isConnected !== false) place(e); }); }
    soonEl.add(el);
  }
  return Object.freeze({ html, place, placeLike, placeSoon });
})();
window.WizCore.chatsParts.sent = function ({ actUndo, agentName, agentRec, ago, AGS, ch, CH, CHAN_AGENT, CHAN_VIEW_KEY, chanAgentsList, chanAt, chanElsewhere, chanFace, chanNeeds, channelsFor, chanOpen, chanSide, chanUnreadN, chatsBack, chatVars, clip, closeRowSheet, elOf, esc, H, ibMark, ibRecRow, ibRow, ibTagFace, ibThreadRow, inChannel, LIVE, openChannel, openChat, owner, paintListsNow, projects, renderChatList, rerenderList, rowAgent, setFocus, toast, W, winAgent }) {
  /* The main agent's Chats list gets three tabs at the bottom: Inbox, Tags (the Channels view) and Sent. Sent lists the
   * threads the owner sent into, one row per thread (Sent as threads below), from the box's Sent log (LIVE.sentLog:
   * GET /wizard/v1/sent). A tap opens the thread; the row's actions sheet holds his sends and the two routing
   * corrections (POST /wizard/v1/sent/<id>/correct). Back from Sent returns to Inbox (channelBack). */
  // The tabs: the main agent's own Chats list (phone, Classic desktop and the AI apps sidebar pane, its id::side window
  // whose channels open elsewhere: wizard-ux issue 1807), never a routed agent's list or the main column's feed window.
  // (an agent's list, humanitylabs-org/wizard-ux#2786: the main list with that agent's Focus, so its Inbox and Sent too)
  function sentTabsOn(w) { return !!w && (!winAgent(w) || !!agentFeedOf(w)) && !!LIVE.sentLog && !(typeof chanSide === 'function' && chanSide(w) && !(typeof chanElsewhere === 'function' && chanElsewhere(w))); }
  function sentOpen(w) { return !!w && !!ch(w.id).sent && sentTabsOn(w); }
  /* An agent's list (humanitylabs-org/wizard-ux#2786; James, 10 Dec 2026: "keep it the same as the inbox view, it's just a
   * filter"): an agent opened from the AI chats menu, the Folders page's Agents row or search is this list's Inbox and
   * Sent over that agent's chats (core/chats-listpaint.js agL). agentOpen: the open agent ({ id, agent }) or null.
   * ch().agentArch: the agent's id ('@agent:<id>') while its Archived, opened from its Sent, shows. */
  function agentFeedOf(w) { if (!w || typeof chanOpen !== 'function' || typeof owner !== 'function') return null; const o = W?.[owner(w.id)] || w, f = !o.agent ? chanOpen(w) : null; return f && f.agentFeed && !f.archivedFeed ? f : null; }
  function agentOpen(w) { const f = agentFeedOf(w); return f && sentTabsOn(w) ? f : null; }
  function agentArchOf(w) { const id = w ? ch(w.id).agentArch : ''; return id && chanOpen?.(w)?.archivedFeed ? id : ''; }
  // Its Inbox or Sent pill (and Back from its Archived): stays on the agent. False when no agent's list is open.
  function agentTab(w, k) {
    if (!w || (k !== 'inbox' && k !== 'sent')) return false;
    const arch = agentArchOf(w);
    if (arch) { ch(w.id).agentArch = ''; if (!openChannel(w, arch)) return false; }
    else if (!agentOpen(w)) return false;
    return sentGo(w, k);
  }
  function sentTab(w) { return sentOpen(w) ? 'sent' : chatVars.chanView === 'channels' ? 'tags' : 'inbox'; }
  const TAB_SVG = {
    inbox: '<path d="M4 13h4l2 3h4l2-3h4M5 13l2-8h10l2 8v6H5z"/>',
    tags: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
    sent: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  };
  /* Tags only once you add one (wizard-os issue 1145; James said yes, on for everyone, 9 Dec 2026). The Tags tab of
   * the bottom tabs, the top tabs and the AI chats row is drawn `hidden` (the phone bar's fit skips it) until the main
   * list has a tag besides General; the box's own Daily and Alerts channels are not tags the owner added. While the
   * Tags view is the one showing, its tab stays. Tags stay one tap away in a chat's menu (Add tag), and the tab comes
   * with the first one (the tag list's change repaints the list). */
  const BOX_TAG_KINDS = new Set(['daily', 'alerts']);
  function tagsHidden(w) {
    if (!w || sentTab(w) === 'tags' || (typeof projects !== 'undefined' && projects?.on()) || typeof channelsFor !== 'function') return false;
    try {
      const o = W[owner(w.id)] || w, base = { id: '__tags-when-added__', focus: o.chan ? o.chan.prev || null : o.focus || null };
      const st = LIVE.chanStore?.state?.(), kind = id => (st?.channels || []).find(c => c && c.id === id)?.kind || '';
      return !channelsFor(base).some(c => c && !c.general && !BOX_TAG_KINDS.has(kind(c.id)));
    } catch (_) { return false; }
  }
  // A tab's button with `hidden` added while tagsHidden says so (only ever the Tags tab).
  // The Tags tab's name is "Folders" (wizard-ux issue 2585, on for everyone); "Projects" with wizard/projects on (issue 3201).
  const tagsWord = () => { try { return window.WizCore?.projectsOn?.() ? 'Projects' : 'Folders'; } catch (_) { return 'Folders'; } };
  const tagsHide = (k, html, hide) => k === 'tags' && hide ? html.replace('<button ', '<button hidden ') : html;
  function sentBar(w) {
    const cur = sentTab(w), noTags = tagsHidden(w), tab = (k, label) => tagsHide(k, `<button type="button" role="tab" data-chtab="${k}" aria-selected="${cur === k}"${cur === k ? ' class="on"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${TAB_SVG[k]}</svg><span>${label}</span></button>`, noTags);
    return `<nav class="ch-tabbar" role="tablist" aria-label="Chats" data-morph-key="tabbar">${tab('inbox', 'Inbox')}${tab('tags', tagsWord())}${tab('sent', 'Sent')}</nav>`;
  }
  /* Tabs across the top (wizard-ux issue 2081, switch wizard/top-tabs, off by default; Miguel: "Chats should show Inbox /
   * Sent / Tags the same way [as TG style's folders]: plain word plus count, no icon, same size and position"). The same
   * three tabs (same data-chtab taps, same views) as one row of words under the title bar, each with its count when it
   * has one: Inbox its count (the title's pill, the Chats badge's number), Sent its running count, Tags the tags with
   * something new. The bottom bar goes; on the phone the Tags page is a tab again. Off: nothing here is drawn. */
  const TOP_TABS = 'wizard/top-tabs';
  function topTabsOn() { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(TOP_TABS); } catch (_) { return false; } }
  function topCounts(w, inboxN) {
    const cur = sentTab(w), n = { inbox: 0, sent: 0, tags: 0 };
    try { n.inbox = cur === 'inbox' ? inboxN || 0 : window.WizCore?.workspaceNav?.chatsCount?.(LIVE) || 0; } catch (_) {} // the badge's number, alerts included (wizard-ux#3046)
    n.sent = topTabs.running();
    try { n.tags = csViews(w).grid.filter(x => x.kind === 'tag' && x.unread).length; } catch (_) {}
    return n;
  }
  // The row, or '' (switch off, or not the main agent's tabbed list).
  function topTabs(w, inboxN = 0) {
    if (!topTabsOn() || !sentTabsOn(w)) return '';
    const cur = sentTab(w), n = topCounts(w, inboxN), noTags = tagsHidden(w);
    const tab = (k, label) => tagsHide(k, `<button type="button" role="tab" class="ch-ttab" data-chtab="${k}" aria-selected="${cur === k}"${n[k] ? ` aria-label="${label}, ${n[k]}"` : ''}><span>${label}</span>${n[k] ? `<i aria-hidden="true">${n[k]}</i>` : ''}</button>`, noTags);
    return `<nav class="ch-toptabs" role="tablist" aria-label="Chats" data-morph-key="toptabs">${tab('inbox', 'Inbox')}${tab('sent', 'Sent')}${tab('tags', tagsWord())}</nav>`;
  }
  topTabs.on = topTabsOn;
  /* Inbox once (wizard-ux issue 2121, switch wizard/inbox-once, off by default, in no bundle): with the top tabs on, the
   * tab is where Inbox and its count show. The title bar says "Chats", smaller and without a count (its ▾ still opens
   * the view switcher), and Inbox's section row is not drawn (core/chats-inboxrows.js reads c.tbOnce). Off, or the top
   * tabs off: nothing changes. */
  const INBOX_ONCE = 'wizard/inbox-once';
  topTabs.once = () => { try { return topTabsOn() && (document.documentElement.dataset.tweaks || '').split(' ').includes(INBOX_ONCE); } catch (_) { return false; } };
  /* AI chats pill bar (wizard-ux issue 2235, on for everyone since its switch wizard/ai-chats-pill-bar went; James, 1 Dec
   * 2026: switching Inbox and Sent "must be reachable with the thumb of the hand holding the phone ... if there's no
   * visible tabs, then the swipe gesture exists but isn't intuitive"). The main agent's Inbox, Sent and Archived draw
   * one floating bar of three plain words at the bottom left, on the new-chat button's row (core/chats-listpaint.js), in
   * one opaque rounded container; a tap is the switcher's own step (sentClick [data-chpill] -> csGo), a sideways swipe on
   * the list steps along the same three (core/thread-swipe-back.js reads the bar). The title names the list without its
   * ▾, Working chats wait in Sent (Working, then Done). A routed agent's list: nothing.
   * The desktop too (James, 1 Dec 2026: "on desktop also, these categories are hidden and require an extra tap and they
   * should just be prominently displayed"): the AI apps view's chats pane draws the same bar at its foot, beside the
   * sidebar's own + (core/chats-listpaint.js `pane`, layouts/ai-apps/desktop.js). The Desks view keeps today's list. */
  const PILLS = [['inbox', 'Inbox'], ['sent', 'Sent'], ['archived', 'Archived']];
  // (data-shell: the desktop's Classic Desks view is a window manager with no list foot to hold the bar; it keeps its
  // bottom tabs. Every desktop view that draws the AI chats pane, AI apps, draws the bar like the phone.)
  topTabs.pillOn = () => { try { const r = document.documentElement; return r.dataset.shell !== 'desktop' || r.dataset.layout === 'ai-apps'; } catch (_) { return false; } };
  /* Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars, off by default; the desktop's AI apps view
   * only): the chats pane's bar at its foot reads Inbox · Folders · Working · Sent. Folders is the folders list (chanView
   * 'channels'), Working the Sent list's Working section alone (ch().sentWorking), Sent the whole Sent list. Archived
   * stays in the title's ▾ and the filter menu. Off, or the phone: Inbox · Sent · Archived as before. */
  const TWO_SIDES = 'wizard/two-sidebars', PILLS_TWO = [['inbox', 'Inbox'], ['tags', 'Folders'], ['working', 'Working'], ['sent', 'Sent']];
  // (the wide window only: below 1100 px, or with the bottom app bar, the view is the app bar layout, html[data-aad-tabs="bar"])
  topTabs.two = () => { try { const r = document.documentElement; return r.dataset.shell === 'desktop' && r.dataset.layout === 'ai-apps' && r.dataset.aadTabs !== 'bar' && (r.dataset.tweaks || '').split(' ').includes(TWO_SIDES); } catch (_) { return false; } };
  // Sent showing its Working section alone (the Working pill)
  topTabs.working = w => !!w && !!ch(w.id).sentWorking && sentOpen(w) && topTabs.two();
  // The bar for `view` ('inbox' | 'sent' | 'archived'; with the switch also 'tags' | 'working'), or '' (the Desks view, another view).
  topTabs.pills = function (view, w) {
    if (!topTabs.pillOn()) return '';
    // (Inbox and Sent, wizard-ux issue 2483: two tabs. The Archived list is under Sent: Sent stays lit there but is not the
    // selected tab, so a tap on it or a swipe back (core/thread-swipe-back.js: no selected pill = the feed's Back) is Sent.)
    // (the Chat view, humanitylabs-org/wizard-ux#3087: a third pill, Chat, while its switch is on and the list has a Daily)
    // (Projects first while its switch is on, wizard-ux issue 3317: Inbox then says how many wait there)
    const pj = typeof projects !== 'undefined' && !!projects?.on(), ibN = pj ? Number(window.WizCore?.workspaceNav?.chatsCount?.(LIVE)) || 0 : 0;
    if (topTabs.ist?.()) { const run = topTabs.running(); const h = window.WizCore.pillBar.html({ items: (pj ? [['tags', 'Projects']] : []).concat(PILLS_IST.map(([k, l]) => k === 'sent' ? [k, l, run] : pj ? [k, l, ibN, 'waiting'] : [k, l])).concat(chatTab(w) ? [['chat', 'Chat']] : []), cur: view === 'archived' ? 'sent' : view, label: 'AI Chats lists' });
      return view === 'archived' ? h.replace('aria-selected="true"', 'aria-selected="false"') : h; }
    return window.WizCore.pillBar.html({ items: topTabs.two() ? (pj ? [PILLS_TWO[1], PILLS_TWO[0], ...PILLS_TWO.slice(2)] : PILLS_TWO).map(([k, l]) => [k, k === 'tags' ? tagsWord() : l]) : PILLS, cur: view, label: 'AI Chats lists' });
  };
  /* Sent's running count (Jan, #development 11 Dec 2026: "a small count badge on Sent with how many chats are running
   * right now"): the main list's Sent groups drawn with the arc (stWorkMark; one that only waits on a follow-up shows the
   * clock and is not counted, humanitylabs-org/wizard-ux#3388), on the
   * Sent pill of the Inbox · Sent bar; none at 0. The bar is part of the list's paint, so it follows every live change
   * (LIVE.onChange -> sentRepaint and the list's own repaint). */
  topTabs.running = () => {
    try { const st = LIVE.sentLog?.state?.(); if (!st?.ok || st.gone) return 0; return stGroups(st).filter(g => g.working && stWorkMark(g) === 'working').length; } catch (_) { return 0; }
  };
  // (on for everyone: its switch wizard/sent-running-count went, DECISIONS 119, humanitylabs-org/wizard-os#1663)
  // (the first-time tips' Sent tip waits for a running chat: core/first-run-touches.js reads the count here, badge or not)
  window.WizCore.sentRunning = topTabs.running;
  /* Inbox and Sent (wizard-ux issue 2483, on for everyone since its switch wizard/inbox-sent-tabs went; the main AI
   * chats list wherever it draws the pill bar, the phone and the desktop alike, wizard-ux issue 2725, James: "Desktop and
   * mobile UXes should update together"): the pill bar holds two equal tabs, Inbox and Sent; a chat Inbox holds
   * is not in Sent too; Sent is one flat list (working chats first) ending in a folded "Archived N" row, the only way
   * to the Archived list; the title bar has search and filter on both tabs; an urgent alert waiting shows as one thin
   * strip under it (alertStrip). The look is core/inbox-sent-tabs.css. */
  const PILLS_IST = [['inbox', 'Inbox'], ['sent', 'Sent']];
  // (Chats left, Apps right keeps its own four-pill bar while it is switched on: topTabs.two)
  topTabs.ist = () => topTabs.pillOn() && !topTabs.two();
  /* The Chat view (switch wizard/chat-tab, off by default; humanitylabs-org/wizard-ux#3087, a real chat since #3113;
   * James, 18 Dec 2026: "like Claude, Grok, ChatGPT ... a chat-like experience with the agent"). Inbox · Sent · Chat:
   * Chat opens this list's agent's own chat thread (the newest, LIVE.chatIds in live.js), or a fresh one that
   * becomes it on the first send (core/chats-send.js). Chat threads are never rows or counts (live.js unified /
   * sessionsFor; Sent's groups and the agent inbox here and in core/chats-inboxrows.js through hidesThread) and draw as a
   * chat (core/chats-threadpaint.js). New chat starts another; Earlier chats lists the ones before. Daily stays as it is.
   * Off: nothing here draws or hides anything. */
  const chatStore = () => { const c = LIVE.chatIds; return c?.on?.() ? c : null; };
  const chatTabOn = () => !!chatStore();
  const chatAgentOf = w => (typeof winAgent === 'function' && winAgent(w)) || 'hermes';
  // Chat is offered: the switch is on, on the main agent's tabbed list or an agent's list.
  function chatTab(w) { return chatTabOn() && !!w && sentTabsOn(w); }
  // `fresh`: New chat; `id`: an earlier chat from the list.
  function chatGo(w, { fresh = false, id = '' } = {}) {
    const c = chatStore(); if (!c || !w) return false;
    const ag = (w.thread === '__new__' && w.chat?.agent) || c.agentFor(w.thread) || chatAgentOf(w), sid = id || (fresh ? '' : c.list(ag)[0] || '');
    // (a list beside the thread, the AI apps sidebar: its thread opens in the window it belongs to, as a link's does)
    openChat(owner(w.id), sid || '__new__', sid ? {} : { chat: { agent: ag } });
    return true;
  }
  // The open thread is a chat: its agent ('hermes' = the main one), else ''.
  function chatOf(w) {
    const c = chatStore(); if (!c || !w || !w.thread) return '';
    if (w.thread === '__new__') return w.chat?.agent || '';
    return c.agentFor(w.thread);
  }
  // A chat thread (a row or an id) while the switch is on. The agent's id is not needed: a chat id is minted here.
  const chatHides = x => { const c = chatStore(), id = x && typeof x === 'object' ? x.id : x; return !!c && typeof id === 'string' && c.is(id); };
  const chatHidesThread = thread => chatHides(thread);
  topTabs.chat = chatTab;
  try { window.WizCore.chatTab = Object.freeze({ on: chatTabOn, hides: chatHides, hidesThread: chatHidesThread, of: chatOf, go: chatGo, list: ag => chatStore()?.list(ag) || [],
    // a window resting on a fresh chat (the AI apps view docks it as a chat, not Home: layouts/ai-apps/desktop-keys.js)
    fresh: wid => { const w = H.win?.(wid); return !!w && w.thread === '__new__' && !!chatOf(w); } }); } catch (_) {}
  // The main list's archived chats: the box's title index (every row, its archived mark) under the live rows.
  // (an agent's Sent, humanitylabs-org/wizard-ux#2786: that agent's archived chats only)
  function istArchived() {
    const m = new Map(), ag = typeof stAgent !== 'undefined' && stAgent, mine = s => !ag || rowAgent(s) === ag;
    try {
      for (const s of (LIVE.searchRows ? LIVE.searchRows('') : []) || []) if (s && !s.hidden && s.archived && mine(s)) m.set(s.id, s);
      for (const s of (LIVE.sessionsFor ? LIVE.sessionsFor('') : LIVE.sessions) || []) if (s && !s.hidden && mine(s)) { if (s.archived || window.WizCore?.autoArchived?.(s)) m.set(s.id, s); else m.delete(s.id); }
    } catch (_) {}
    return [...m.values()];
  }
  /* Archived expands inside Sent (humanitylabs-org/wizard-ux#3112, on for everyone since show-and-tell 17 Dec 2026,
   * switch wizard/archived-in-sent removed): the row below is a fold like Inbox's Snoozed, so Sent's title, its
   * selected tab and its rows stay where they are and the archived chats open right under it, newest first, as the
   * Archived view's own rows on the same card as Sent's; a second tap folds them away (the shared section toggle,
   * chatVars.secOpen.sentArchived). The title's menus still open the Archived view. */
  // Sent's last row: "Archived N", a fold like Inbox's Snoozed. None at zero.
  function istArchFold() {
    // (an app's chats list, wizard-ux issue 2584: unfolded in its Sent, that app's archived chats only, like its Sent)
    const app = typeof stApp !== 'undefined' && stApp, list = istArchived().filter(s => !app || window.WosAppChats?.appOf(s.id) === app);
    const n = list.length; if (!n) return '';
    const label = `Archived, ${n} ${n === 1 ? 'chat' : 'chats'}`;
    const open = !!chatVars.secOpen?.sentArchived;
    const rows = open ? list.sort((a, b) => (chanAt(b) || 0) - (chanAt(a) || 0)).map(s => ibThreadRow(s, 0)).join('') : '';
    return `<section class="ch-sec ch-act ch-ib ch-ist-fold${open ? ' open' : ''}" data-sec="sentArchived"><button type="button" class="ch-sec-h" data-sectoggle="sentArchived" aria-expanded="${open}" aria-label="${label}"><span>Archived</span><small>${n}</small><i aria-hidden="true"></i></button>${open ? `<div class="ch-sec-b">${rows}</div>` : ''}</section>`;
  }
  /* The urgent alert strip: the box's alert records still waiting for the main agent (LIVE.agentInbox.alerts, the same
   * ones the Alerts tag's "Alerts now" card lists), newest first. '' while none waits. Its two buttons work with and
   * without an Alerts list (wizard-os#2046): a tap opens the alert (stripOpen), the × dismisses the one it names
   * (alertDismiss) and the next one shows. Both name the record that was drawn. */
  const IST_WARN = '<svg class="ch-alstrip-i" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
  const IST_CHEV = '<svg class="ch-alstrip-c" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  const IST_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  // (the main agent's, and a private default agent's when the box has one: its records keep that agent's id, issue 631)
  function istAlerts() {
    try { const ai = LIVE.agentInbox, pd = ai?.privateDefault?.() || ''; return (ai?.alerts?.('hermes') || []).concat(pd && pd !== 'hermes' ? ai.alerts(pd) || [] : []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); } catch (_) { return []; }
  }
  topTabs.alertStrip = function () {
    const list = istAlerts(); if (!list.length) return '';
    const r = list[0], n = list.reduce((a, r) => a + 1 + (r.collapsed ? r.extra || 0 : 0), 0), t = r.title || 'Urgent alert';
    const text = n > 1 ? `${n} urgent alerts · ${t}` : t;
    return `<div class="ch-alstrip" role="group" aria-label="Urgent alert" data-morph-key="alstrip"><button type="button" class="ch-alstrip-o" data-chalstrip="${esc(r.id)}"${list.length > 1 ? ' data-many' : ''} aria-label="${esc(`Urgent alert: ${text}. Open`)}">${IST_WARN}<span class="ch-alstrip-t">${esc(clip(text, 120))}</span>${IST_CHEV}</button>`
      + `<button type="button" class="ch-alstrip-x" data-chaldismiss="${esc(r.id)}" aria-label="${esc(`Dismiss alert: ${t}`)}" title="Dismiss">${IST_X}</button></div>`;
  };
  // (any agent's: another agent's Alerts list has its own records)
  const alertOf = id => LIVE.agentInbox?.alertState?.().records.find(r => r.id === id);
  // An alert's source: its link (an app's page, a chat, a web page), else its chat. canOpen: it has one.
  const alertCanOpen = r => !!r && !!(r.link || (r.thread && LIVE.session?.(r.thread)));
  function alertGo(w, r, src) {
    if (!alertCanOpen(r)) return false;
    if (r.link) return window.WizLinks?.follow?.(src, r.link) === true;
    openChat(w.id, r.thread); return true;
  }
  // Open on one alert: a title in an Alerts list, or the sheet.
  function alertOpen(w, id) {
    const r = alertOf(id); closeRowSheet?.();
    if (!alertGo(w, r, elOf(w.id))) toast('!', 'Couldn’t open it', 2400);
  }
  // The strip's tap: the one waiting alert at its source; several, or one with no source, in the Alerts list, else
  // (a box without that list) in a sheet with each alert in full.
  function stripOpen(w, b) {
    const r = alertOf(b.dataset.chalstrip);
    if (!r) { paintListsNow(); return; } // (cleared on another device meanwhile)
    if (!b.hasAttribute('data-many') && alertGo(w, r, b)) return;
    const a = istAlertsChan(); if (a) csGo(w, '#' + a.id); else alertSheet(w.id, b);
  }
  function alertSheet(wid, trigger) {
    const el = elOf(wid), list = istAlerts(); if (!el || !list.length) return;
    closeRowSheet?.();
    el.insertAdjacentHTML('beforeend', `<div class="ch-sheet" role="dialog" aria-label="Urgent alerts"><div class="ch-sheet-b ch-alsheet">${list.map(r => `<section><div class="ch-sheet-t">${esc(r.title || 'Urgent alert')}</div>${r.ask && r.ask !== r.title ? `<p class="ch-sheet-n ch-sr-why">${esc(r.ask)}</p>` : ''}`
      + `${alertCanOpen(r) ? `<button type="button" data-chalopen="${esc(r.id)}">${SR_OPEN_SVG}Open</button>` : ''}<button type="button" data-chaldismiss="${esc(r.id)}">${IST_X}Dismiss</button></section>`).join('')}</div></div>`);
    chatVars.rowSheet = { wid, alerts: true, trigger };
    el.querySelector('.ch-alsheet button')?.focus({ preventScroll: true });
  }
  async function alertDismiss(wid, id) {
    closeRowSheet?.();
    const r = alertOf(id); if (!r) { paintListsNow(); return; }
    const going = LIVE.agentInbox.dismiss(id); paintListsNow(); // (gone on the tap frame)
    // (place: when the box refuses, the alert is back in the strip and this Undo goes, core/chats-undo.js undoPainted)
    const undo = actUndo('Dismissed', () => { void going.then(() => LIVE.agentInbox.undismiss(r)).catch(() => toast('!', 'Couldn’t undo · still dismissed', 3200)).then(paintListsNow); }, { place: { sel: `[data-chaldismiss="${id}"]`, wid }, title: r.title || '' });
    try { await going; if (!undo) toast('✓', 'Dismissed', 1800); }
    catch (_) { toast('!', 'Couldn’t dismiss it · try again', 3200); }
    paintListsNow();
  }
  // The Alerts tag of the main agent (the box's channel of kind alerts), or null.
  function istAlertsChan() {
    try { const pd = LIVE.agentInbox?.privateDefault?.() || ''; return (LIVE.chanStore?.state?.()?.channels || []).find(c => c && c.kind === 'alerts' && !c.archived && (!c.agent || c.agent === 'hermes' || c.agent === pd)) || null; } catch (_) { return null; }
  }
  const SENT_BUSY = new Set(); // rows with a correction on its way
  /* How a send is described (wizard-ux issue 1814): where it went and what happened, in plain words, for the actions
   * sheet and a thread row whose thread isn't loaded yet. */
  const SR_WHERE = { dump: 'Ran quietly', agent: 'Replied in chat', command: 'Ran as a command', reminder: 'Set a reminder' };
  // The Inbox rows' mark: the spinner while it runs, the amber dot when it needs him or failed (as Inbox marks a failure).
  const SR_MARK = { routing: 'working', running: 'working', needs_you: 'needs', failed: 'needs' };
  const srFirst = r => (r.text.split('\n').find(x => x.trim()) || r.text || '').trim();
  // Where it went, in his words: a reply in a thread he had stays in that chat.
  function srWhere(r) { return r.route === 'thread' ? (r.quiet ? 'Noted in its chat' : 'Replied in its chat') : SR_WHERE[r.route] || 'Just sent'; }
  // Why it went where it went, one plain sentence for the actions sheet.
  const SR_FALLBACK = { router_not_configured: 'deciding isn’t set up on this Wizard', router_timeout: 'deciding took too long', router_error: 'deciding failed', capture_failed: 'it couldn’t start in the background', unsure: 'Wizard wasn’t sure', no_answer: 'no answer came' };
  function srWhy(r) {
    const where = srWhere(r);
    if (r.route === 'thread') return r.quiet && smartOn() ? `${where}: nothing was needed from you, so it stayed out of Inbox.` : r.wantsReply ? `${where} because you asked.` : `${where}.`;
    const first = r.rules[0] || '';
    let why = '';
    if (r.decidedBy === 'owner_words') {
      const said = /^(?:no_reply|wants_reply):(.+)$/.exec(first);
      why = said ? `you said “${said[1]}”` : first === 'typed' ? 'you typed it in a chat' : first === 'new_chat' ? 'you started a new chat' : first === 'greeting' ? 'it was a greeting' : first === 'reminder' ? 'it was a reminder' : first === 'task_verb' ? 'it was a task' : first === 'short_question' ? 'it was a short question' : 'of how you put it';
    } else if (r.decidedBy === 'model') why = 'Wizard judged it from your words';
    else if (r.decidedBy === 'correction') why = 'you corrected one like it before';
    else if (r.decidedBy === 'fallback') { const k = r.rules.find(x => SR_FALLBACK[x]); why = `Wizard couldn’t decide (${k ? SR_FALLBACK[k] : 'no answer came'}), so it took the safe way`; }
    return why ? `${where} because ${why}.` : `${where}.`;
  }
  const SR_OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const SR_REPLY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H8l-4 4z"/></svg>';
  const SR_QUIET_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13h4l2 3h4l2-3h4M5 13l2-8h10l2 8v6H5z"/></svg>';
  // The row's actions sheet (the thread rows' `.ch-sheet` markup): why, Open, and the two corrections.
  function sentSheet(wid, id) {
    const r = LIVE.sentLog?.state()?.rows.find(x => x.id === id), el = elOf(wid);
    if (!r || !el) return false;
    closeRowSheet?.();
    const trigger = Array.from(el.querySelectorAll('[data-chsent]')).find(b => b.dataset.chsent === id) || null;
    const fixed = r.corrected ? (r.corrected.shouldReply ? 'reply' : 'quiet') : '', busy = SENT_BUSY.has(r.id);
    const fix = (k, svg, label) => `<button type="button" data-rssentfix="${k}" aria-pressed="${fixed === k}"${busy ? ' disabled' : ''}>${svg}${label}${fixed === k ? ' · your correction' : ''}</button>`;
    el.insertAdjacentHTML('beforeend', `<div class="ch-sheet" role="dialog" aria-label="Sent actions"><div class="ch-sheet-b"><div class="ch-sheet-t">${esc(clip(srFirst(r), 120))}</div>`
      + `<p class="ch-sheet-n ch-sr-why">${esc(srWhy(r))}</p><button type="button" data-rssentopen>${SR_OPEN_SVG}Open chat</button>`
      // A reply stays in the thread it was typed in: nothing to move, so no correction. The corrections teach the triage,
      // so they are there only with Smart inbox on (wizard-ux issue 1962).
      + (r.route === 'thread' || !smartOn() ? '' : fix('reply', SR_REPLY_SVG, 'Should have replied') + fix('quiet', SR_QUIET_SVG, 'Didn’t need a reply'))
      + stSendsHtml(stKeyOf(r), false) + '</div></div>');
    chatVars.rowSheet = { wid, sent: id, trigger };
    el.querySelector('.ch-sheet button')?.focus?.({ preventScroll: true });
    return true;
  }
  /* Sent as threads (wizard-ux issue 1880, on for everyone since James's yes, 27 Nov 2026; James, 26 Nov 2026: "The
   * sent box should have the same threads as the inbox. This should look like email, where I can identify the same
   * thread between my inbox and my sent box."). Sent lists threads, not sends: the Sent log grouped by the thread each
   * send ran in (WizChatsListModel.sentThreads), one row per thread drawn by Inbox's own thread row (ibThreadRow: the
   * thread's avatar or tag, its title, its last message, its time, Archive), under Working (it still runs) then
   * Processed. With Smart inbox on, a thread Inbox shows is not here (the one-place rule, placeOf), so it moves between
   * the two and is never in both; off (everyone's default, issue 1962) nothing leaves Inbox and a thread can be in both. A send whose thread isn't loaded yet (a background task's hidden worker, or one still being routed) gets
   * the same row with its task's title, else its words. His sends stay in the thread and in the row's actions sheet
   * ("Sent from you", with the two corrections), never as list rows. Which threads are kept out of Inbox at all is the
   * triage, and that stays behind Smart inbox (below). */
  /* Smart inbox (wizard-ux issue 1883, switch wizard/smart-inbox, off by default): Inbox holds only what blocks him, so
   * every other thread is here, also one with no Sent row (a watch, a schedule, a helper result, a thread older than
   * the log): WizChatsListModel.sentRest adds those, under Working while they run and Processed when done. */
  const SMART_SWITCH = 'wizard/smart-inbox';
  function smartOn() { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(SMART_SWITCH); } catch (_) { return false; } }
  // The send's state in plain words, without "in Inbox": a row here is not in Inbox.
  const ST_STATE = { routing: 'Working', running: 'Working', done: 'Done', needs_you: 'Needs you', failed: 'Failed' };
  function stLine(r) {
    const st = ST_STATE[r.state] || '';
    return `${srWhere(r)}${st ? ' · ' + st : ''}${r.urgent ? ' · Urgent' : ''}${r.corrected ? ' · Corrected' : ''}`;
  }
  const stKeyOf = r => window.WizChatsListModel?.sentKey?.(r) || r.thread || (r.record ? 'rec:' + r.record : 'send:' + r.id);
  /* The chat onboarding's Meet chat stays in Inbox all through setup (core/chat-onboarding.js listsChat;
   * humanitylabs-org/wizard-ux#2823): Sent never lists it, nor counts it as running, in any Smart inbox mode or layout,
   * also where Sent otherwise keeps a thread Inbox shows (Smart inbox off without the Inbox · Sent bar). */
  const onbHeld = g => { try { return !!g?.thread && !g.agent && !!window.WosChatOnboarding?.listsChat?.(g.thread) && !(g.session && LIVE.ownerOf?.(g.session)); } catch (_) { return false; } };
  function stGroups(st) { return stGroupsAll(st).filter(g => !onbHeld(g) && !chatHidesThread(g.thread, g.agent || '')); }
  /* A Sent row is Working whenever its chat says Working (wizard-ux#2904; Robert, 14 Dec 2026: "The mark should appear as
   * soon as the conversation shows Working"). A send whose own row isn't here (a routed agent's row not loaded yet, or
   * a chat still on its way to the box) reads what the open chat reads (core/chats-threadpaint.js renderThread): the
   * thread's row (core/chats.js rowOf falls back to LIVE.session) when there is one, else this device's sends for it
   * from the tap until the box lists its run (the same PEND_ON states). */
  const ST_LIVE_SENDS = ['preparing', 'queued', 'sending', 'sent'];
  function stLive(id) {
    let s = null; try { s = LIVE.session?.(id) || null; } catch (_) {}
    if (s) return !s.archived && !!window.WizChatsListModel?.isListWorking?.(s);
    try { return (window.WosOutbox?.forThread?.(id, '') || []).some(it => ST_LIVE_SENDS.includes(it.state)); } catch (_) { return false; }
  }
  function stGroupsAll(st) {
    const M = window.WizChatsListModel; if (!M?.sentThreads) return [];
    // Smart inbox off (wizard-ux issue 1962): nothing is routed out of Inbox, so Sent keeps every thread he sent into,
    // also one Inbox shows (a thread can be in both). On: a thread Inbox shows is not here.
    let ids = smartOn() || topTabs.ist?.() ? window.WizCore?.inboxIds?.(LIVE) || null : null;
    // (Inbox and Sent, wizard-ux issue 2483: one list per chat. A chat still working is in Sent: Inbox draws no
    // Working section, wizard-ux issue 2123, so its Working rows leave the Inbox ids here.)
    // (the open chat staying in Inbox, core/chats-ready.js chatStay, keeps its Inbox id: it is not here as well)
    if (ids && !smartOn()) ids = new Set([...ids].filter(id => { const s = LIVE.session?.(id); return !(s && M.isListWorking?.(s) && !window.WizCore?.chatStay?.(s)); }));
    const facts = { session: (id, agent) => (agent ? LIVE.sessionFor?.(id, agent) : LIVE.session?.(id)) || null, working: s => !!M.isListWorking?.(s), live: stLive, at: s => Date.parse(LIVE.cardAt?.(s) || '') || 0, main: s => !LIVE.ownerOf?.(s), owner: s => LIVE.ownerOf?.(s) || '', aged: s => !!window.WizCore?.autoArchived?.(s) };
    const groups = M.sentThreads(st.rows, ids, facts);
    // Working chats wait in Sent (wizard-ux issue 2123, on for everyone): Inbox draws no Working section
    // (core/chats-inboxrows.js workInSent), so a running chat he didn't send into (no Sent row: one the agent started)
    // is under Sent › Working too, until its run ends and it is back in Inbox.
    const restOf = ids => { const rows = (LIVE.sessionsFor ? LIVE.sessionsFor('') : LIVE.unified?.() || []).filter(x => x && !x.hidden); return M.sentRest(rows, ids, new Set(groups.map(g => g.thread).filter(Boolean)), { ...facts, held: x => !!globalThis.WizReach?.restartHeld?.(x) }); };
    const sort = list => list.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
    if (!smartOn() || !M.sentRest || !ids) return M.sentRest ? sort([...groups, ...restOf(ids).filter(g => g.working)]) : groups;
    // Wizard-ux issue 2200: a waiting task whose thread (a hidden worker, no row of its own) the owner voted Didn't need
    // me is here instead of Inbox, drawn as its task row, until the vote is taken back or the agent replies again.
    const taken = new Set(groups.map(g => g.thread).filter(Boolean)), voted = [];
    try {
      const rows = (LIVE.sessionsFor ? LIVE.sessionsFor('') : LIVE.unified?.() || []).filter(x => x && !x.hidden);
      for (const r of window.WizCore.inboxRowsFacts?.()?.sentRecs?.(rows) || []) if (!taken.has(r.thread)) { taken.add(r.thread); voted.push({ key: r.thread, thread: r.thread, record: r.id, rec: r, sends: [], session: null, at: Number(r.updatedAt) || 0, working: false }); }
    } catch (_) {}
    return sort([...groups, ...restOf(ids), ...voted]);
  }
  // A thread's title when its row isn't loaded: its hidden worker's, else its task record's, else his words.
  function stTitle(g) {
    const rec = g.record ? (LIVE.agentInbox?.records?.('hermes') || []).find(x => x?.id === g.record) : null;
    return globalThis.WizCore?.projectTitle?.(g.session?.id) || g.session?.title || rec?.title || srFirst(g.sends[0]) || 'New chat';
  }
  // A working group's mark: the arc, or the clock while it only waits (humanitylabs-org/wizard-ux#3278, on for everyone).
  function stWorkMark(g) {
    try { return window.WizChatsListModel?.followUpWaiting?.(g.session) ? 'waiting' : 'working'; } catch (_) { return 'working'; }
  }
  function stRow(g) {
    if (g.rec && typeof ibRecRow === 'function') return ibRecRow(g.rec, true);
    const s = g.session;
    if (s && !s.hidden && typeof ibThreadRow === 'function') return ibThreadRow(s, 0, { key: g.key, working: g.working });
    // A thread with no Sent row (Smart inbox, issue 1883) opens itself.
    if (!g.sends.length) return s ? ibRow({ key: `sent:${esc(g.key)}`, wrap: ' ch-st-wrap', cls: ' ch-st-row', open: `data-chopen="${esc(s.id)}" data-chsentthread="${esc(g.key)}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`,
      tip: 'Open thread · hold or open the context menu for actions', av: ibTagFace('', undefined, { id: s.id, title: s.title, subject: s.attention?.subject, preview: s.preview }).av, from: esc(ibTagFace('').from), time: esc(g.at ? ago(g.at) : ''), title: esc(clip(s.title || 'New chat', 120)), mark: ibMark(g.working ? stWorkMark(g) : ''), line: esc(clip(s.preview || '', 160)) }) : '';
    const r = g.sends[0], m = g.working ? stWorkMark(g) : SR_MARK[r.state] || '', f = ibTagFace(r.tags[0] || '', r.agent || undefined, { id: g.thread || g.key, title: stTitle(g), subject: s?.attention?.subject, preview: s?.preview || stLine(r) });
    return ibRow({ key: `sent:${esc(g.key)}`, wrap: ' ch-st-wrap', cls: ` ch-st-row st-${esc(r.state)}${m === 'needs' ? ' needs' : ''}`, open: `data-chsent="${esc(r.id)}" data-chsentthread="${esc(g.key)}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`,
      tip: 'Open thread · hold or open the context menu for actions', av: f.av, from: esc(f.from), time: esc(g.at ? ago(g.at) : ''), title: esc(clip(stTitle(g), 120)), mark: ibMark(m), line: esc(clip(s?.preview || stLine(r), 160)) , ti: f.ti || '' });
  }
  /* Sent leaves archived chats out (a thread is in one list), so it says where they are, with the way there (wizard-ux
   * issue 2179; James, 30 Nov 2026: "now I can't find that thread in my inbox or sent box"). sentClick's
   * [data-chtgarch] opens the Archived list. */
  const ST_ARCH = '<p class="ch-st-arch" data-part="sent-archived">Archived chats aren’t listed here. <button type="button" class="ch-st-arch-b" data-chtgarch>Open Archived</button></p>';
  let stWorkOnly = false; // (the Working pill, wizard-os issue 1341: sentBody sets it while Working is the view)
  let stApp = ''; // (an app's chats list, wizard-ux issue 2584: sentBody sets it, Sent shows only that app's chats)
  let stAgent = ''; // (an agent's list, humanitylabs-org/wizard-ux#2786: sentBody sets it, Sent shows only that agent's chats)
  // A Sent group's agent: its loaded row's own agent, else the agent its sends went to ('' = the main agent).
  const stAgentOf = g => g.session ? rowAgent(g.session) : (g.agent || AGS?.()?.defaultId?.() || 'hermes');
  function stBody(st) {
    const app = typeof stApp !== 'undefined' && stApp, ag = typeof stAgent !== 'undefined' && stAgent;
    const groups = stGroups(st).filter(g => (!app || (!!g.thread && window.WosAppChats?.appOf(g.thread) === app)) && (!ag || stAgentOf(g) === ag));
    // (the Working pill, wizard-os issue 1341: only what is still being worked on)
    if (typeof stWorkOnly !== 'undefined' && stWorkOnly) { const wk = groups.filter(g => g.working); return wk.length ? `<section class="ch-sec ch-act ch-ib ch-sr ch-st open" data-sec="sentWorking"><div class="ch-sec-b">${wk.map(stRow).join('')}</div></section>` : '<div class="ch-empty">Nothing is being worked on right now. What you sent that is done is in Sent.</div>'; }
    const more = '<button type="button" class="ch-more" data-chsentmore>Show older</button>';
    if (!groups.length) return (st.rows.length ? '<div class="ch-empty">Nothing here now. What you sent that needs you is in Inbox.</div>' : '<div class="ch-empty">Nothing sent yet. What you say to the orb, start in a new chat or reply in a thread shows here.</div>') + (olderShows(st, groups) ? more : '') + (!!topTabs.ist?.() ? istArchFold() : ST_ARCH);
    const sec = (k, label, list) => {
      if (!list.length) return '';
      const open = chatVars.secOpen?.[k] !== false;
      return `<section class="ch-sec ch-act ch-ib ch-sr ch-st${open ? ' open' : ''}" data-sec="${k}"><button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span><small>${list.length}</small><i aria-hidden="true"></i></button>${open ? `<div class="ch-sec-b">${list.map(stRow).join('')}</div>` : ''}</section>`;
    };
    // Inbox and Sent (wizard-ux issue 2483): one flat card, the working chats first, then the folded Archived row.
    if (topTabs.ist?.()) { const flat = groups.filter(g => g.working).concat(groups.filter(g => !g.working));
      return `<section class="ch-sec ch-act ch-ib ch-sr ch-st ch-tb-main ch-ist-flat open" data-sec="sentAll"><div class="ch-sec-b">${flat.map(stRow).join('')}</div></section>` + (olderShows(st, groups) ? more : '') + istArchFold(); }
    // No typed-routing line above the lists (wizard-ux issue 2266; James, 1 Dec 2026: "Remove this block of paragraph
    // text at the top of Sent. I don't know what this is."): the box keeps learning, Sent starts with its sections.
    return sec('sentWorking', 'Working', groups.filter(g => g.working)) + sec('sentProcessed', topTabs.pillOn() ? 'Done' : 'Processed', groups.filter(g => !g.working))
      + (olderShows(st, groups) ? more : '') + ST_ARCH;
  }
  /* Show older only while a tap would add a row (wizard-ux issue 2298; James, 2 Dec 2026: "Make sure 'Show Older' doesn't
   * appear if there's no older threads to display."). The box pages sends, Sent lists threads, and older sends mostly
   * went into threads already listed, so the next page is read ahead (sentLog.peek): one that adds no row here is
   * taken in quietly (its sends join their threads) and the one after it is checked, until a page adds a row (the
   * button shows) or nothing older is left (it never does). A page that couldn't be read keeps the button. */
  let olderBusy = false;
  function olderShows(st, groups) {
    const log = LIVE.sentLog;
    if (!st.next || typeof log?.peek !== 'function') return !!st.next;
    const a = st.ahead && st.ahead.after === st.next ? st.ahead : null;
    if (a?.failed) return true;
    if (a) {
      const have = new Set(groups.map(g => g.key)), ids = new Set(st.rows.map(r => r.id));
      if (stGroups({ ...st, rows: st.rows.concat(a.rows.filter(r => !ids.has(r.id))) }).some(g => !have.has(g.key))) return true;
    }
    if (!olderBusy) {
      olderBusy = true;
      setTimeout(() => (a ? log.more() : log.peek()).then(() => {}, () => {}).finally(() => { olderBusy = false; sentRepaint(); }), 0);
    }
    return false;
  }
  // "Sent from you": the thread's sends, newest first, and the corrections for the newest one that went somewhere.
  function stSendsHtml(key, fixes = true) {
    const st = LIVE.sentLog?.state?.(), rows = (st?.ok ? st.rows : []).filter(r => stKeyOf(r) === key).sort((a, b) => b.at - a.at);
    if (!rows.length) return '';
    const fixable = fixes && smartOn() ? rows.find(r => r.route !== 'thread') : null, busy = fixable && SENT_BUSY.has(fixable.id);
    const fixed = fixable?.corrected ? (fixable.corrected.shouldReply ? 'reply' : 'quiet') : '';
    const fix = (k, svg, label) => `<button type="button" data-rssentfix="${k}" data-id="${esc(fixable.id)}" aria-pressed="${fixed === k}"${busy ? ' disabled' : ''}>${svg}${label}${fixed === k ? ' · your correction' : ''}</button>`;
    return `<div class="ch-st-sends" data-part="sent-sends"><p class="ch-sheet-n">Sent from you · ${rows.length}</p><ul>`
      + rows.slice(0, 20).map(r => `<li data-sentid="${esc(r.id)}"><b>${esc(clip(srFirst(r), 120))}</b><small>${esc(r.at ? ago(r.at) : '')} · ${esc(stLine(r))}</small></li>`).join('') + '</ul>'
      + (fixable ? `<p class="ch-sheet-n ch-sr-why">${esc(srWhy(fixable))}</p>` + fix('reply', SR_REPLY_SVG, 'Should have replied') + fix('quiet', SR_QUIET_SVG, 'Didn’t need a reply') : '') + '</div>';
  }
  // A Sent thread row's actions sheet is the thread's own (rowMenu opens it); this adds its sends under the title.
  function sentSends(wid, key) {
    if (!key) return false;
    const b = elOf(wid)?.querySelector?.('.ch-sheet .ch-sheet-b'), html = stSendsHtml(key);
    if (!b || !html) return false;
    const t = b.querySelector('.ch-sheet-t');
    if (t) t.insertAdjacentHTML('afterend', html); else b.insertAdjacentHTML('afterbegin', html);
    return true;
  }
  // The bottom tabs are the navigation: Sent has no back row and no filter (issues 1814, 1880).
  function sentBody(w) {
    const st = LIVE.sentLog?.state();
    if (!st?.ok) return '<div class="ch-empty">Checking what you sent…</div>';
    if (st.gone) return '<div class="ch-empty">Your Wizard keeps no Sent log yet.</div>';
    stWorkOnly = topTabs.working(w); stApp = ch(w.id).appList || ''; stAgent = agentOpen(w)?.agent || '';
    try { return stBody(st); } finally { stWorkOnly = false; stApp = ''; stAgent = ''; }
  }
  /* Working at the bottom of Inbox (humanitylabs-org/wizard-ux#2799, switch wizard/working-in-inbox, off by default; Miguel:
   * "the ability to put the working category inside of inbox at the bottom... not default"). The rows Sent draws under
   * Working (the same groups, the same rows with the arc) that `keep(g)` says this Inbox lists, for Inbox to draw as its
   * last section (core/chats-inboxrows.js workTail). [] when the switch is off or Sent can't say (no Sent log). */
  const WORK_TAIL = 'wizard/working-in-inbox';
  function sentWorkRows(w, keep) {
    try {
      if (!(document.documentElement.dataset.tweaks || '').split(' ').includes(WORK_TAIL)) return [];
      const st = LIVE.sentLog?.state?.(); if (!st?.ok || st.gone || !sentTabsOn(w)) return [];
      return stGroups(st).filter(g => g.working && keep(g)).map(stRow);
    } catch (_) { return []; }
  }
  function sentGo(w, tab) {
    if (!w) return false;
    projects?.chosen();
    if (tab === 'sent') { ch(w.id).sent = true; LIVE.sentLog?.fresh?.(); LIVE.sentLog?.read?.()?.then?.(sentRepaint, () => {}); }
    else {
      ch(w.id).sent = false;
      chatVars.chanView = tab === 'tags' ? 'channels' : 'activity';
      try { localStorage.setItem(CHAN_VIEW_KEY, chatVars.chanView); } catch (_) {}
    }
    rerenderList(w); return true;
  }
  // Back from Sent: Inbox (channelBack calls this first, so phone Back and desktop Esc both land there).
  function sentBack(w) {
    // (Inbox and Sent, wizard-ux issue 2483: the Archived list is opened from Sent's last row, so Back returns to Sent)
    if (w && !w.thread && !ch(w.id).sent && agentArchOf(w)) return agentTab(w, 'sent'); // (an agent's Archived → its Sent, humanitylabs-org/wizard-ux#2786)
    if (w && !w.thread && !ch(w.id).sent && topTabs.ist?.() && csView(w) === 'archived') return csGo(w, 'sent');
    if (!w || w.thread || !ch(w.id).sent) return false;
    const was = sentOpen(w); ch(w.id).sent = false;
    if (!was) return false;
    chatVars.chanView = 'activity';
    try { localStorage.setItem(CHAN_VIEW_KEY, chatVars.chanView); } catch (_) {}
    rerenderList(w); return true;
  }
  // New rows, a state change or a correction repaint every open Sent view in place (scroll kept). The shells' own live
  // repaint skips a list that holds focus, and a tapped tab or button keeps it, so Sent repaints itself.
  function sentRepaint() { for (const id of Object.keys(CH)) { const x = H.win(id), el = x && !x.thread && ch(id).sent && sentOpen(x) ? elOf(id) : null; if (el) renderChatList(x, el); } }
  try { LIVE.onChange?.(() => sentRepaint()); } catch (_) {}
  async function sentFix(id, shouldReply) {
    if (SENT_BUSY.has(id) || !LIVE.sentLog) return;
    SENT_BUSY.add(id); sentRepaint();
    try {
      const { changed } = await LIVE.sentLog.correct(id, shouldReply);
      toast(shouldReply ? '↥' : '↧', !changed ? 'Noted' : shouldReply ? 'In Chats now · it replies there' : 'Sent to the background', 2200);
      if (changed) { LIVE.agentInbox?.fresh?.(); LIVE.refresh?.(); }
    } catch (e) {
      toast('!', e?.status === 409 ? 'Still on its way · try again in a moment' : 'Couldn’t correct it · try again', 3200);
    } finally { SENT_BUSY.delete(id); sentRepaint(); }
  }
  // A row's thread: its own, else (a background task) the one its agent inbox record names.
  async function sentOpenRow(wid, id) {
    const r = LIVE.sentLog?.state().rows.find(x => x.id === id);
    if (!r) return;
    let thread = r.thread;
    if (!thread && r.record) {
      try { const res = await fetch(`/wizard/v1/agent-inbox/${encodeURIComponent(r.record)}`, { cache: 'no-store', credentials: 'same-origin' }); if (res.ok) { const j = await res.json(); thread = (j?.record || j)?.thread_id || null; } } catch (_) {}
    }
    if (typeof thread !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(thread)) { toast('·', 'No thread for this one yet', 2200); return; }
    const w = W[wid]; if (!w || !ch(wid).sent) return; // the owner moved on while it was read
    openChat(wid, thread);
  }
  // The Archived view, from the list `w` shows (an agent's: its own archived chats, Back to its Sent).
  function archGo(w) { const a = agentOpen(w), ok = csGo(w, 'archived'); if (a && agentOpen(w) === null) ch(w.id).agentArch = a.id; return ok; }
  /* Archive on the Sent pill (wizard-ux issue 3260, on for everyone since its switch wizard/sent-archive-shortcut went,
   * Robert's own UX change, approved via show-and-tell, 25 Dec 2026): holding Sent (a right-click or the Menu key on
   * the desktop) opens one menu item over it, Archive, which opens the Archived view. The hold and its lift are the
   * app tabs' own (WizAppServices.bindHold). */
  function sentHold(root, idOf) {
    window.WizAppServices?.bindHold?.(root, '.ch-list .ch-pbar > [data-chpill="sent"]', pill => {
      const id = idOf(pill);
      window.WosContextMenu?.open({ anchor: pill, label: 'Sent', stay: true, shade: true, above: true, items: [{ label: 'Archive', icon: 'archive', action: () => { const w = W[id]; if (w) archGo(w); } }] });
    }, { mouse: true });
  }
  // The Sent taps; false = not a Sent control.
  function sentClick(e, id, w) {
    if (!w || w.thread) return false;
    // The AI chats pill bar (wizard-ux issue 2235): Inbox, Sent or Archived, the switcher's own step (a tag or Archived
    // left open closes first).
    // (an agent's list, humanitylabs-org/wizard-ux#2786: its Inbox and Sent pills switch inside that agent)
    const pl = e.target.closest('[data-chpill]'); if (pl && window.WizAppServices?.tookHold?.(pl)) return true; // (the lift after a hold: sentHold)
    if (pl) { if (pl.getAttribute('aria-selected') !== 'true' && !agentTab(w, pl.dataset.chpill)) csGo(w, pl.dataset.chpill); return true; }
    // The urgent alert strip and its sheet (wizard-ux issue 2483, wizard-os#2046); Open is on the Alerts list's titles too.
    const as = e.target.closest('[data-chalstrip]'); if (as) { stripOpen(w, as); return true; }
    const ad = e.target.closest('[data-chaldismiss]'); if (ad) { void alertDismiss(id, ad.dataset.chaldismiss); return true; }
    const ao = e.target.closest('[data-chalopen]'); if (ao) { alertOpen(w, ao.dataset.chalopen); return true; }
    const t = e.target.closest('[data-chtab]'); if (t) { sentGo(w, t.dataset.chtab); return true; }
    // The title's ▾ (wizard-ux#1957): the shell's switcher sheet (on the desktop a popover under this title, for this
    // window: wizard-ux#2097).
    const pk = e.target.closest('[data-chswitch]'); if (pk) { window.WizCore?.chatsSwitcher?.open?.('title', { w, sw: switcher, anchor: pk }); return true; }
    // TG style list header (wizard-ux issue 2082): the Archived chats button opens the Archived view (Back: Inbox).
    // (from an agent's Sent: that agent's archived chats, Back returns to its Sent, humanitylabs-org/wizard-ux#2786)
    if (e.target.closest('[data-chtgarch]')) { archGo(w); return true; }
    if (e.target.closest('[data-chsentmore]')) { LIVE.sentLog?.more?.().then(sentRepaint, () => toast('!', 'Couldn’t read older ones', 2400)); return true; }
    // A Sent row whose thread isn't loaded yet opens its chat; its actions sheet's Open and corrections.
    const so = e.target.closest('[data-chsent]'); if (so) { sentOpenRow(id, so.dataset.chsent); return true; }
    // A thread's actions sheet in Sent (issue 1880) names the send it corrects on the button.
    const sf = e.target.closest('[data-rssentfix]'); if (sf && (chatVars.rowSheet?.sent || sf.dataset.id)) { const sid = sf.dataset.id || chatVars.rowSheet.sent; if (!sf.disabled) { closeRowSheet?.(); sentFix(sid, sf.dataset.rssentfix === 'reply'); } return true; }
    if (e.target.closest('[data-rssentopen]') && chatVars.rowSheet?.sent) { const { wid, sent } = chatVars.rowSheet; closeRowSheet?.(); sentOpenRow(wid, sent); return true; }
    return false;
  }
  /* The title bar (wizard-ux issue 1836, on for everyone; James, 25 Nov 2026: "Also remove these, collapse into bar
   * above, change \"all chats\" to Inbox"). The list's own header (.ch-top, the one every shell draws: phone, the Classic
   * desktop panel, a full Chats window) is a title bar naming the bottom tab, Inbox (with its count pill), Tags or Sent,
   * then the search and filter icons; the search field opens under it only while searching or filtering. Inbox has no
   * section row (fold + sort): the sort is in the filter sheet. */
  const TB_TITLE = { inbox: 'Inbox', tags: 'Folders', sent: 'Sent', working: 'Working' };
  // The tab this list's title bar names, or '' (not the main agent's tabbed list).
  function titleBarTab(w) {
    return sentTabsOn(w) ? (topTabs.working(w) ? 'working' : sentTab(w)) : ''; // the AI apps sidebar pane too (wizard-ux issue 1966), as its tabs; Working: wizard-os issue 1341
  }
  const TB_FIND_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  const TB_FILT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';
  // `n` the Inbox count (its pill), `tools` false on Sent (its log has no search), `searching` the field is open,
  // `filtered` a filter is set, `sheet` the filter sheet is open.
  // `pick`: the title is the Chats switcher's button (wizard-ux#1957, csTitle below).
  /* TG style list header (wizard-ux issue 2082, switch wizard/tg-list-header, off by default): `tg` puts Catch me up
   * (`catchup`, Inbox only) and the Archived chats button (`archive`, when the Archived view exists) on the right of the
   * title, like TG style; the search and filter icons leave the bar, because the list draws its search field always,
   * full width under it, with the filter button beside it (core/chats-listpaint.js). Clicks: core/chats-bind.js
   * [data-chtgcatchup] and sentClick [data-chtgarch]. */
  const TB_SPARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  const TB_ARCH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v3H4z"/><path d="M5 10v9h14v-9"/><path d="M10 14h4"/></svg>';
  // `once`: Inbox once (wizard-ux issue 2121): the title is "Chats" with no count, the tab row under it names the view.
  function titleBar(tab, { n = 0, tools = true, searching = false, filtered = false, sheet = false, pick = false, tg = false, catchup = false, archive = false, once = false, find = false, field = '' } = {}) {
    const t = once ? 'Chats' : (tab === 'tags' ? tagsWord() : TB_TITLE[tab]) || 'Inbox', count = !once && tab === 'inbox' && n ? `<small class="ch-tbar-n" aria-label="${n} in ${t}">${n}</small>` : '';
    const head = `<div class="ch-top ch-tbar${tg ? ' ch-tgh' : ''}${once ? ' ch-tbar-once' : ''}" data-morph-key="tbar"><h2 class="ch-tbar-t">${pick ? csTitle(`<span>${t}</span>`, t, count) : `<span>${t}</span>${count}`}</h2>`;
    // Search behind a small icon (wizard-os issue 1113, `field`): the open search field takes the header's right side,
    // in place of its buttons, with the filter button beside it.
    if (field) return head + field
      + `<button type="button" class="ch-tbar-b ch-fbtn${filtered ? ' on' : ''}" data-chfbtn aria-label="Filter and sort" aria-expanded="${sheet ? 'true' : 'false'}">${TB_FILT_SVG}</button>`
      + '</div>';
    if (tg) return head
      + (catchup ? `<button type="button" class="ch-tgh-cu" data-chtgcatchup title="Everything waiting on you across your apps, fresh each time">${TB_SPARK_SVG}<span>Catch me up</span></button>` : '')
      + (archive ? `<button type="button" class="ch-tbar-b ch-tgh-arch" data-chtgarch aria-label="Archived chats" title="Archived chats">${TB_ARCH_SVG}</button>` : '')
      // Search behind a small icon (wizard-os issue 1113, `find`): the header's search icon opens the field in place.
      + (find ? `<button type="button" class="ch-tbar-b ch-tgh-find-b${searching ? ' on' : ''}" data-chtbsearch aria-label="Search chats" aria-pressed="${searching}">${TB_FIND_SVG}</button>` : '')
      + '</div>';
    return head
      + (tools ? `<button type="button" class="ch-tbar-b${searching ? ' on' : ''}" data-chtbsearch aria-label="Search chats" aria-pressed="${searching}">${TB_FIND_SVG}</button>`
        + `<button type="button" class="ch-tbar-b ch-fbtn${filtered ? ' on' : ''}" data-chfbtn aria-label="Filter and sort" aria-expanded="${sheet ? 'true' : 'false'}">${TB_FILT_SVG}</button>` : '')
      + '</div>';
  }
  /* The Chats switcher (wizard-ux#1957, on for everyone; James, 27 Nov 2026: "I don't like
   * how you're displaying like a second line below chats... it can just be clear from the top of the screen what they're
   * looking at... the arrow drop down on the inbox at the top"). On the phone (the shell's part, app-chatsswitch.js, is
   * loaded and on) the main agent's list draws no bottom tabs: its title names the view it shows (Inbox, Sent, Archived,
   * a tag's emoji and name, another agent) with a ▾, and a tap on it opens the shell's switcher sheet. The sheet lists
   * csViews and switches with csGo. The Tags page is no destination there: its tags and agents are in the sheet, a tag
   * opens its own list (today's Tags › tag feed), and Back from it goes to Inbox. The desktop has it too (wizard-ux#2097,
   * James: "the same UX as mobile"): app-chatsswitch.js's desktop part opens the same sheet as a popover. */
  function csOn(w) {
    try { if (!window.WizCore?.chatsSwitcher?.on?.()) return false; } catch (_) { return false; }
    // The main agent's own list (an agent's list opened from the sheet focuses that agent, but is still this window).
    const o = w ? (W[owner(w.id)] || w) : null;
    return !w || (!o?.agent && !!LIVE.sentLog && !(typeof chanSide === 'function' && chanSide(w) && !(typeof chanElsewhere === 'function' && chanElsewhere(w))));
  }
  const CS_CHEV = '<svg class="ch-tbar-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
  // The title as the switcher's button: the view's name (html), its count, the ▾.
  const csTitle = (html, name, count = '') => `<button type="button" class="ch-tbar-pick" data-chswitch aria-haspopup="dialog" aria-label="${esc(name)}. Switch view">${html}${count}${CS_CHEV}</button>`;
  // A view's key: 'inbox', 'sent', 'archived', or '#' + the channel id of a tag or an agent's list (CHAN_AGENT + id).
  function csView(w) {
    if (!w) return 'inbox';
    const ag = agentOpen(w); if (ag) return '#' + ag.id; // (an agent's list, its Sent too: humanitylabs-org/wizard-ux#2786)
    if (sentOpen(w)) return 'sent';
    const f = typeof chanOpen === 'function' ? chanOpen(w) : null;
    return f ? (f.archivedFeed ? 'archived' : '#' + f.id) : projects?.homeOn(w) ? 'tags' : 'inbox';
  }
  // The title bar over a tag's, an agent's or Archived's list (in place of the feed's back row).
  function csFeedTitle(w, open, back) {
    let html, name;
    if (open.archivedFeed) { name = 'Archived'; html = '<span>Archived</span>'; }
    else if (open.agentFeed) { name = open.name; html = `<span class="ch-chan-sig" aria-hidden="true">${AGS?.()?.sigil?.(agentRec(open.agent)) || ''}</span><span>${esc(open.name)}</span>`; }
    else { const f = chanFace(open); name = f.label || f.emoji; html = `<span class="ch-tbar-emo" aria-hidden="true">${esc(f.emoji)}</span><span>${esc(f.label || '')}</span>`; }
    // (the AI chats pill bar, wizard-ux issue 2235: on the phone Archived's title is a plain name, the bar switches; the
    // desktop's titles keep their ▾, its only way to a tag)
    let desk = false; try { desk = document.documentElement.dataset.shell === 'desktop'; } catch (_) {}
    const plain = open.archivedFeed && topTabs.pillOn() && !desk;
    // (a tag's list: the back chevron leads its one title row, wizard-ux issue 2349; same tap as the old "‹ Tag" row. Inside
    // the h2, so a repaint never patches the Wizard switcher the phone puts at the row's start into it: core/workspaces.js)
    const bk = back ? '<button type="button" class="ch-chan-back ch-tbar-back" data-chchanback aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>' : '';
    return `<div class="ch-top ch-tbar ch-tbar-feed${back ? ' has-back' : ''}" data-morph-key="tbar" data-chfeedtitle><h2 class="ch-tbar-t">${bk}${plain ? html : csTitle(html, name)}</h2></div>`;
  }
  // A tag's dot: new posts since it was read (the Tags list's own mark) or a chat in it that needs him.
  const csNeeds = list => typeof chanNeeds === 'function' && list.some(s => { try { return !!chanNeeds(s); } catch (_) { return false; } });
  // Every row of the main list, archived ones too (a tag's unread dot and how recently it was active).
  const csRows = () => { try { return (LIVE.sessionsFor ? LIVE.sessionsFor('') : LIVE.sessions || []).filter(s => s && !s.hidden); } catch (_) { return []; } };
  /* The sheet's lists: `base` Inbox · Sent · Archived (bottom row), `grid` the other agents and then the tags, each most
   * recently active first, each { key, kind, emoji | sigil, label, unread }, `cur` the view showing. The agents lead
   * (wizard-ux#2170: sorted in with busy tags they fell to a third row nobody saw), so each is in the first rows. */
  function csViews(w) {
    const o = w ? (W[owner(w.id)] || w) : null, rows = csRows(), grid = [];
    // The tags of the list as it was before a tag or an agent took its Focus.
    const base = { id: '__chats-switcher__', focus: o?.chan ? o.chan.prev || null : o?.focus || null };
    const latest = list => list.reduce((m, s) => Math.max(m, chanAt(s) || 0), 0);
    if (typeof channelsFor === 'function') for (const c of channelsFor(base)) {
      const mine = rows.filter(s => !s.archived && inChannel(c, s)), f = chanFace(c);
      // Tags open as chat lists (wizard-ux issue 2236): a tag shows its chats, not its feed, so its dot is a chat in it
      // that is unread or needs him (as an agent's), not posts past the feed's read mark.
      const unread = (chanUnreadN?.(mine) || 0) > 0 || csNeeds(mine);
      // (with Projects on, only projects are under its heading: Other, Daily and Alerts are lists of their own)
      const kind = projects?.on() && !projects.rec(c.id) ? 'list' : 'tag';
      grid.push({ key: '#' + c.id, kind, emoji: f.emoji, label: f.label || f.title || c.name, unread, at: latest(mine) });
    }
    const main = AGS?.()?.defaultId?.() || 'hermes';
    for (const a of (typeof chanAgentsList === 'function' ? chanAgentsList() : [])) {
      if (a.id === main || a.is_default) continue;
      const mine = rows.filter(s => !s.archived && rowAgent(s) === a.id);
      grid.push({ key: '#' + CHAN_AGENT + a.id, kind: 'agent', sigil: AGS?.()?.sigil?.(agentRec(a.id)) || '', label: typeof agentName === 'function' ? agentName(a.id) : a.label || a.id, unread: (chanUnreadN?.(mine) || 0) > 0 || csNeeds(mine), at: latest(mine) });
    }
    grid.sort((a, b) => Number(b.kind === 'agent') - Number(a.kind === 'agent') || b.at - a.at || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    // (Inbox and Sent, wizard-ux issue 2483: Archived is only Sent's last row)
    return { cur: csView(w), base: (projects?.on() ? [{ key: 'tags', label: 'Projects' }] : []).concat([{ key: 'inbox', label: 'Inbox' }, { key: 'sent', label: 'Sent' }], topTabs.ist?.() ? [] : [{ key: 'archived', label: 'Archived' }], chatTab(w) ? [{ key: 'chat', label: 'Chat' }] : []), grid };
  }
  // Show a view in the main list; false when it is gone (a tag deleted on another device).
  function csGo(w, key) {
    if (!w || typeof key !== 'string') return false;
    if (key === 'chat') return chatTab(w) && chatGo(w); // (the Chat view, humanitylabs-org/wizard-ux#3113: the list stays as it was, so Back is that view)
    const o = W[owner(w.id)] || w; ch(w.id).agentArch = '';
    if (w.thread && typeof chatsBack === 'function') chatsBack(w);
    // (Tags and Working: the pills of Chats left, Apps right, wizard-os issue 1341)
    const two = ((key === 'tags' || key === 'working') && topTabs.two()) || (key === 'tags' && !!projects?.on());
    if (key === 'inbox' || key === 'sent' || two) {
      if (o.chan) { const prev = o.chan.prev || null; o.chan = null; setFocus(w, prev); }
      ch(w.id).sentWorking = key === 'working';
      if (key === 'sent' || key === 'working') return sentGo(w, 'sent');
      ch(w.id).sent = false; return sentGo(w, key === 'tags' ? 'tags' : 'inbox');
    }
    const id = key === 'archived' ? '__archived__' : key.startsWith('#') ? key.slice(1) : '';
    if (!id) return false;
    // Archived has no search field or filter (wizard-ux issue 1998): a search or filter left from Inbox must not narrow it.
    if (key === 'archived') { const c = ch(w.id); c.q = ''; c.filter = ''; c.tsearch = false; c.sheet = false; window.WizCore?.chatSearch?.cancel?.(w.id); }
    // (with Projects on: a project opens as its conversation; Back from one of the other lists is the Projects home)
    if (projects?.open(w, id)) { projects.chosen(); if (ch(w.id).sent || chatVars.chanView !== 'channels') { ch(w.id).sent = false; chatVars.chanView = 'channels'; rerenderList(w); } return true; }
    ch(w.id).sent = false; chatVars.chanView = projects?.on() && key !== 'archived' && !id.startsWith(CHAN_AGENT) ? 'channels' : 'activity'; // Back from it goes to Inbox
    try { localStorage.setItem(CHAN_VIEW_KEY, chatVars.chanView); } catch (_) {}
    return !!openChannel(w, id);
  }
  const switcher = { on: csOn, view: csView, views: csViews, go: csGo, feedTitle: csFeedTitle };
  return { sentBack, sentBar, sentBody, sentClick, sentHold, sentOpen, sentSends, sentSheet, sentTabsOn, sentWorkRows, switcher, titleBar, titleBarTab, topTabs };
};
