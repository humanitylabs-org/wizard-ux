/* Wizard UX core: Chats › painting a Chats list and folding its sections.
 * Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Values chats.js changes over time (its
 * reassigned lets) stay in chats.js; this code reads and writes them as chatVars.<name>, chats.js's get/set
 * accessors on the same variables, so every read and write is live. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.listpaint = function ({ actAllAgents, rowAgent, activityBody, archivedRowsBody, ibPlaceWord, tagRowsBody, agentName, chanTags, agentRec, agoText, AGS, anchorListPlace, androidDocument, archSel, attOf, bindFocusStrip, byStatus, ch, chanComposer, chanElsewhere, chanFeedRows, chanHead, chanHold, channelFeed, channelsBody, chanOpen, chanSide, chatRow, chatVars, clip, compactOn, deferredOf, draftRow, esc, filterSheet, focusedAgent, focusLabel, focusMatches, focusOf, focusStrip, growTa, H, holdListPlace, isWorking, jumpPillsHtml, listPlace, LIVE, matchFilters, newDrafts, norm, notes, OUTBOX, owner, PIN, projects, reachLabel, readyBody, readyOrdered, restoreListPlace, runningBody, runningHead, runningOpen, runningRow, SEC_OPEN_KEY, SEC_PAGE, SECTIONS_DAY, SECTIONS_STATUS, sendPill, sentBar, sentBody, sentOpen, sentTabsOn, skelRows, snoozeLast, SPACE, spaceAgent, spaces, STALE_LIST, STATUS, storedListPlace, switcher, syncDocumentThread, syncListTitle, titleBar, titleBarTab, topTabs, track, W, winAgent, workingOrderBar, workingOrdered }) {
  let clearReading, closeStream, elOf, holdList, keptSheet, PW, restoreSheet; // late-bound: chats.js declares these after the call, see bindLate
  function renderChatList(w, el) {
    if (globalThis.WosThreadTracker?.on()) globalThis.WosThreadTracker.loadCounts();
    // A layout which owns the list supplies its own sidebar. Do not paint a
    // second, CSS-covered list underneath it (including a thread returning Back).
    // The AI apps sidebar's Channels pane (wizard-ux issue 1256) is this same list for the main Chats window, drawn
    // into the sidebar as the id::side window: tabs, the channel list, a feed and its box.
    // The sidebar's Chats pane itself (its channels open in the main column) draws the phone's list (wizard-ux issue 1966:
    // one design on phone and desktop): the same title bar, rows, folds, tabs and filter sheet. Only the main column's
    // feed window (an id::side whose channels open in it) keeps the side drawing.
    const pane = typeof chanSide === 'function' && chanSide(w) && typeof chanElsewhere === 'function' && chanElsewhere(w);
    const side = typeof chanSide === 'function' && chanSide(w) && !pane;
    if (!side && !pane) {
      if (H.ownsChatList?.(w)) { el?.replaceChildren(); return; }   // (a layout that owns the chat list paints its own)
    }
    if (!side && typeof projects !== 'undefined') projects?.settle(w); // (tests slice this renderer without it)
    syncListTitle(w);
    closeStream(ch(w.id));
    if (!el) return;
    if (el.dataset) delete el.dataset.draftFor; // a list holds no thread's box: the next thread paint reads its own draft (issue 1444)
    if (H.renderView?.(w, el, () => renderChatList(w, el), 'list')) return;
    // A reload's first moments (live.js quietBoot, issue 3459): this same stored list is already drawn; the next repaint brings
    // everything at once.
    if (!side && ch(w.id).listRoot && ch(w.id).listRoot === el.firstElementChild && LIVE.quiet?.(true)) return;
    ch(w.id).heldList = false;
    H.threadShown?.(w.id, null); // the list is showing: nothing is bound to this window
    if (typeof actAllAgents === 'function') actAllAgents(w, side); // Activity shows every agent (issue 1336)
    const c = ch(w.id), n = norm(c.q);
    const AGID = winAgent(w), LST = LIVE.statusFor ? LIVE.statusFor(AGID) : { ok: LIVE.ok, error: LIVE.error };
    chatVars.rowListAgent = AGID;
    // (the AI apps sidebar's pane opens its channels in the main column: it never draws a feed, wizard-ux issue 1256)
    // Channels are on for everyone (wizard-ux issue 1258); chanOn is false only where tests slice this renderer without
    // the Channels block.
    // (Archived is the one view it draws itself: a folder like Inbox and Sent, its list on the left, wizard-ux#2177)
    const chanOn = typeof chanHead === 'function', elsewhere = typeof chanElsewhere === 'function' && chanElsewhere(w), open0 = chanOn ? chanOpen(w) : null;
    // An agent's list (humanitylabs-org/wizard-ux#2786, James, 10 Dec 2026: "They should display the normal inbox list. And I
    // feel like we should have an inbox and sent for each agent. So keep it the same as the inbox view, it's just a
    // filter."): an open agent is this list's own Inbox and Sent, the pill bar and the rows, over that agent's chats only,
    // never the old Channels post feed. It draws in place like Archived (the AI apps pane too), so phone and desktop match.
    const agentL0 = !!open0 && !!open0.agentFeed && !open0.archivedFeed;
    const feed = open0 && (!elsewhere || open0.archivedFeed || agentL0) ? open0 : null;
    const agL = agentL0 && !!feed && !side ? feed : null, ofAgent = s => !agL || rowAgent(s) === agL.agent;
    // (Archived opened from an agent's Sent lists that agent's archived chats: core/chats-sent.js agentArch)
    const agArch = !!feed?.archivedFeed && !!ch(w.id).agentArch && !!feed.agent ? feed.agent : '';
    // The main column's feed window draws a feed or nothing (never the tabs or the channel list: those stay in the sidebar).
    if (side && !feed && typeof chanElsewhere === 'function' && typeof H.channelsElsewhere === 'function' && !chanElsewhere(w)) { el.replaceChildren(); return; }
    chatVars.rowChan = chanOn && !feed;
    // The Chats switcher (wizard-ux#1957, the phone): no bottom tabs; the title names the view and
    // opens the switcher sheet. The Tags page is no destination there, so a list left on it shows Inbox.
    const pjOn = typeof projects !== 'undefined' && !!projects?.on(); // the Projects home takes the Folders page's place (issue 3317)
    const csw = !side && typeof switcher !== 'undefined' && !!switcher?.on?.(w); // (tests slice this renderer without it)
    // Tabs across the top (wizard-ux issue 2081, switch wizard/top-tabs): the row replaces the bottom tabs, and Tags is a tab
    // on the phone again.
    const topOn = typeof topTabs === 'function' && !!topTabs.on?.();
    const TOP_AT = '<!--wz-toptabs-->';
    // The AI chats pill bar (wizard-ux issue 2235, on for everyone): on the desktop only the AI apps view's chats pane
    // draws it, at its foot beside the sidebar's own +. (data-shell: where the bar is drawn, the phone's list or the
    // desktop's pane, is the one device difference; what it holds is the same, wizard-ux issue 2725.)
    let deskShell = false; try { deskShell = document.documentElement.dataset.shell === 'desktop'; } catch (_) {}
    const pillOn = !side && (deskShell ? pane : !pane) && csw && typeof topTabs === 'function' && !!topTabs.pillOn?.();
    // Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars): the desktop pane's bar is Inbox · Tags ·
    // Working · Sent, so the Tags page is a destination there again.
    const pillTwo = pillOn && deskShell && !!topTabs.two?.();
    // Inbox and Sent (wizard-ux issue 2483, on for everyone; the main list on the phone and the desktop alike, wizard-ux
    // issue 2725): two tabs, search and filter on Sent too, the urgent alert strip (core/chats-sent.js topTabs.ist).
    const ist = pillOn && !!topTabs.ist?.();
    // (also over a tag's list: the phone's own list, or the desktop's main column where the AI apps pane opens a tag)
    const ist0 = !pane && (side ? !!feed : csw) && !!topTabs.ist?.();
    // (the AI chats pill bar has no Tags tab either, whichever other tab switches are on: wizard-ux issue 2235)
    if (csw && !pillTwo && !pjOn && (pillOn || !topOn) && !feed && chatVars.chanView === 'channels') chatVars.chanView = 'activity';
    // Its Archived view is a list of archived chats (wizard-ux issue 1998), not the Archived tag's message feed.
    // TG style list header (wizard-ux issue 2082, switch wizard/tg-list-header, off by default): Catch me up and the
    // Archived chats button sit in the title bar, the search field is always there under it, full width, with the filter
    // button beside it. Archived opens the same list of archived chats as the phone switcher's (no fold at the bottom).
    // (The AI apps sidebar opens Archived in its main column, the id::side feed window: it shows the same list there.)
    let tgOn = false; try { tgOn = (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/tg-list-header'); } catch (_) {}
    const tgh = tgOn && !side, tgArch = tgOn && typeof chanTags === 'function' && !!chanTags();
    // Sort and Archived in the filter menu (wizard-ux issue 2124, switch wizard/filter-menu, off by default): Catch me up is
    // the header's only button; Archived chats is an entry in the filter button's menu (beside the Sort it already holds
    // there), and Inbox's own row draws no sort (core/chats-inboxrows.js). Same tap as the old button (sentClick
    // [data-chtgarch]: the Archived view, Back returns to Inbox).
    let fmOn = false; try { fmOn = (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/filter-menu'); } catch (_) {}
    const fmArch = fmOn && (tgArch || (csw && typeof chanTags === 'function' && !!chanTags()));
    // Search behind a small icon (wizard-os issue 1113, switch wizard/search-icon, off, in no bundle): the title bar's
    // magnifier opens the search field in place, inside the header (core/chats-sent.js titleBar `field`), never as a row
    // under it; leaving it empty puts it back (core/chats-bind.js focusout). No pull to search while it is on.
    let siOn = false; try { siOn = !side && (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/search-icon'); } catch (_) {}
    const arcList = (csw || tgArch) && !!feed?.archivedFeed && typeof archivedRowsBody === 'function';
    // Tags open as chat lists (wizard-ux issue 2236, on for everyone): a tag's feed is drawn as the list of its chats
    // (core/chats-inboxrows.js tagRowsBody), never an agent's feed or Archived; search and filters work as before.
    const tagList = !!feed && !feed.archivedFeed && !feed.agentFeed && typeof tagRowsBody === 'function';
    // The bottom tabs Inbox · Tags · Sent (wizard-ux issue 1778): the Sent view, and no Running row
    // (Working is Sent's filter). The AI apps sidebar pane has them too (wizard-ux issue 1807).
    const sentTabs = (!feed || !!agL) && typeof sentTabsOn === 'function' && sentTabsOn(w), sentView = sentTabs && sentOpen(w);
    const runView = !sentView && typeof runningOpen === 'function' && runningOpen(w), runRow = !side && !runView && !feed && !sentTabs && typeof runningRow === 'function' ? runningRow(w) : ''; // wizard-ux issue 1569
    // AI chats pill bar (wizard-ux issue 2235, on for everyone; the phone, the desktop's AI apps pane): the main agent's Inbox,
    // Sent and Archived draw the floating bar of the three on the new-chat button's row (core/chats-sent.js topTabs.pills).
    // (On the desktop the title keeps its ▾: it is the desktop's only way to a tag; the phone has the Chats slot menu.)
    const pillView = !pillOn || runView ? '' : sentView ? (pillTwo && topTabs.working?.(w) ? 'working' : 'sent') : feed && !agL ? (feed.archivedFeed ? 'archived' : '') : sentTabs && chatVars.chanView !== 'channels' ? 'inbox' : (pillTwo || pjOn) && sentTabs ? 'tags' : '';
    // The title bar (wizard-ux issue 1836): the tab's name over the list, search and
    // filter as icons; the bodies read c.tbar (no Inbox section row) and leave the Inbox count in c.inboxN.
    const tbTab = !runView && sentTabs && !agL && typeof titleBarTab === 'function' ? titleBarTab(w) : '';
    c.tbar = tbTab || (agL && !sentView ? 'inbox' : ''); c.inboxN = 0; // (an agent's list: its title names the agent, Inbox draws as under the title bar)
    // Inbox once (wizard-ux issue 2121, switch wizard/inbox-once): with the top row drawn, the title says Chats and the
    // Inbox body draws no section row (c.tbOnce); the tab keeps Inbox and its count.
    const tbOnce = !side && !!tbTab && topOn && sentTabs && !runView && !!topTabs.once?.(); c.tbOnce = tbOnce;
    if (!AGID) window.WizAppExtensions?.poll();
    const F = c.filter && STATUS[c.filter] ? STATUS[c.filter] : null, focus = focusOf(w);
    const fids = F?.ids ? F.ids(AGID) : null;
    const space = focus?.kind === 'space' ? spaces().find(s => s.id === focus.key) : null;
    const members = space && LST.ok ? LIVE.spaceSessions?.(space.threads, { agent: spaceAgent(space) }) : null;
    // An app's chats list (wizard-ux issue 2584): this list over the app, only its chats.
    const appL = c.appList && window.WosAppChats ? c.appList : '', ofApp = s => !appL || window.WosAppChats.appOf(s.id) === appL;
    const all = (LST.ok ? (members ? members.rows : n && LIVE.searchRows ? LIVE.searchRows(AGID) : LIVE.sessionsFor ? LIVE.sessionsFor(AGID) : LIVE.sessions).filter(s => !s.hidden) : []).filter(s => (!F || (fids ? fids.has(s.id) : F.test(s))) && focusMatches(w, s) && ofApp(s));
    const filtered = !!(F || focus);
    // The default main-agent Focus is still the owner's inbox. Spaces and other agents are not.
    // Subscribe before the empty-list branch: notifications can be the only Ready rows.
    const listNotes = !n && !F && !AGID && !(typeof appL !== 'undefined' && appL) && focus?.kind !== 'space' ? notes() : null; // (tests slice this line alone)
    const listNotesN = listNotes ? listNotes.awake.length + listNotes.later.length : 0;
    const titleHit = n ? all.filter(s => window.WizCore.chatSearch.relevance(s, n).coverage) : all;
    // Message bodies: searched lazily in the background (core/chat-search.js); hits stream in with a snippet.
    // Search is scoped to this window's agent, including routed agents and indexed body-only rows.
    const BS = window.WizCore.chatSearch, queryAt = c.q, searchNav = c.readNav;
    const bs = n && BS ? BS.query(w.id, queryAt, () => {
      const current = W[w.id], e2 = elOf(w.id); if (current && !current.thread && winAgent(current) === AGID && c.readNav === searchNav && e2 && ch(w.id).q === queryAt && e2.querySelector('.ch-list') && !holdList(w.id)) renderChatList(w, e2);
    }, AGID) : null;
    if (!n && BS) BS.cancel(w.id);
    const snips = bs ? bs.hits : new Map();
    const seen = new Set(titleHit.map(s => s.id));
    const hit = titleHit.concat(all.filter(s => !seen.has(s.id) && snips.has(s.id)));
    const hitIds = new Set(hit.map(s=>s.id));
    for (const s of bs?.rows?.values() || []) if (!hitIds.has(s.id) && !s.hidden && (!F || (fids ? fids.has(s.id) : F.test(s))) && focusMatches(w, s) && ofApp(s)) { hit.push(s); hitIds.add(s.id); }
    // Pinned live chats get one fixed section at the top (archived pins stay in Archive); search and filters still
    // decide which rows are eligible first.
    const split = n ? { pinned: [], rest: hit } : PIN.partition(hit, s => !s.archived && !(snoozeLast() && deferredOf(s))), pinnedRows = split.pinned;
    const groups = LIVE.workGroups(split.rest);
    // Sends a graceful restart or a WizardOS update (issue 3393) holds get their own Saved heading, never counted as Working (wizard-ux issue 1362).
    const heldRow = s => !!globalThis.WizReach?.restartHeld?.(s) || !!globalThis.WizChatsListModel?.updateHeld?.(s);
    if (groups.working?.some(heldRow)) { groups.saved = groups.working.filter(heldRow); groups.working = groups.working.filter(s => !heldRow(s)); }
    // Search hits list newest first by the row's card clock (chat-search.js rank, wizard-ux issue 2446); Archive/pins are neutral.
    const ranked = n ? BS.rank(hit, n, LIVE.cardAt, snips) : [];
    // Where each hit is, Inbox, Sent or Archived, as the tag lists say it (wizard-ux issue 2236; the Inbox's own rule).
    const tlIds = n && typeof ibPlaceWord === 'function' ? (window.WizCore?.inboxIds?.() || new Set()) : null;
    const searchStatus = new Map(tlIds ? hit.map(s => [s.id, ibPlaceWord(s, tlIds)]) : []);
    const hitCount = () => hit.length;
    // A chat sent to the inbox (hidden on the box) is found too, under the hits with its Open (humanitylabs-org/wizard-ux#2816).
    const bgHits = n && !filtered && !appL && !agL && typeof window.WizCore?.chatsInbox?.searchHtml === 'function' ? window.WizCore.chatsInbox.searchHtml(w, n, hitIds) : '';
    const coachLine = () => c.coach ? '<span class="ch-coach">Filtered. Tap ✕ to see all chats.</span>' : '';
    const ownerId = owner(w.id), curThread = W[ownerId]?.thread;
    // The pane sits beside the open thread: its row is marked current (as the sidebar's rows were). The Desks window's
    // list pane (id::list) sits beside its thread too, so it marks it the same way (wizard-ux issue 2126).
    chatVars.rowCur = (pane || /::list$/.test(String(w.id || ''))) && curThread ? String(curThread) : '';
    const drafts = focus || appL ? [] : newDrafts().filter(d => !n || norm(d.text).includes(n));
    c.more = c.more || {};
    const chip = (k, label) => `<span class="ch-chip ${k}" data-chchip="${k}"><i class="ch-fdot ${k === 'status' ? c.filter : 'subject'}"></i>${esc(label)}<button type="button" data-chchipx="${k}" aria-label="Remove filter ${esc(label)}">✕</button></span>`;
    const chips = (F ? chip('status', F.label) : '');
    const siTb = siOn && !!tbTab && tbTab !== 'sent' && tbTab !== 'working';
    const ph = filtered ? 'Search within' : (tgh || siTb) && tbTab ? 'Search' : 'Search chats and messages'; // (TG style's own word, wizard-ux issue 2082)
    // With the title bar the search field opens under it only while searching or filtering, without its own filter button.
    const tbFind = !!tbTab && (tbTab !== 'sent' || ist) && tbTab !== 'working' && (siTb ? !!(c.tsearch || c.q || c.focus || F || c.sheet) : (tgh || !!(c.tsearch || c.q || c.focus || F)));
    const searchIn = `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>${chips}<input data-chsearch placeholder="${ph}" aria-label="Search chats and messages" value="${esc(c.q)}" enterkeyhint="search" spellcheck="false">${c.q ? '<button type="button" class="ch-sclear" data-chsclear aria-label="Clear search">×</button>' : ''}`;
    const fbtn = `<button type="button" class="ch-fbtn${F ? ' on' : ''}" data-chfbtn aria-label="Filter chats" aria-expanded="${c.sheet ? 'true' : 'false'}"><svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg></button>`;
    // headMenu: the part of the list's top menu under its title bar or AI chats row (the search field while it is open,
    // and the top tabs' spot); headRest: what the list shows over its rows (a tag's header, the filter count).
    const headMenu = side ? (runView ? runningHead() : sentView ? '' : chanHead(w, feed)) : csw && feed ? '' : ((tbTab && (!tbFind || siTb)) || (arcList && !csw) ? '' : `<div class="ch-top${tbTab ? ' ch-tbar-find' : ''}${tgh && tbTab ? ' ch-tgh-find' : ''}"><label class="ch-search${filtered ? ' has-chips' : ''}">${searchIn}${tbTab ? '' : fbtn}</label>${tgh && tbTab ? fbtn : ''}${AGID ? '' : (window.WosBell?.html?.() || '')}</div>`)
      + (topOn && sentTabs && !runView ? TOP_AT : ''); // the top tabs go under the search field, over the Tags sort (wizard-ux issue 2081)
    // A tag's list names the tag once (wizard-ux issue 2349): its title row carries the back chevron, no "‹ Tag" row under it.
    const tagOne = (tagList || !!agL) && !side && csw; // (an agent's list too: its title row carries the back chevron)
    const feedT = !side && csw && feed ? switcher.feedTitle(w, feed, tagOne) : ''; // (a tag's own title: not the menu, it stays put)
    // (with the pill bar Archived is a sibling of Inbox and Sent, not a deeper feed: its title is the only header, no
    // "‹ Archived" back row under it; wizard-ux issue 2235, James, 2 Dec 2026)
    const headRest = (chanOn && pillView !== 'archived' && !tagOne && !(pjOn && !feed) ? chanHead(w, feed) : '')
      // Switching Focus (agent/Space) never pushes the list down with a count line (James, 25 Oct 2026); only a status filter says how many matched.
      + (F && LIVE.ok ? `<div class="ch-count">${hitCount()} ${hitCount() === 1 ? 'chat' : 'chats'}${coachLine()}</div>` : '');
    const head = feedT + headMenu + headRest;
    // Suggestions while typing (or focused on an empty field): filters that match the words, then a new chat.
    const sug = !c.sugOff && (c.q || c.focus) ? matchFilters(c.q, 3).filter(f => !(f.kind === 'status' && f.key === c.filter) && !(f.kind === focus?.kind && f.key === focus.key)) : [];
    // Filter suggestions only. New chat lives in one place, the bottom-right button (James, 24 Oct 2026: no second New chat in search).
    const sugHtml = sug.length ? `<div class="ch-sug">${sug.map(f => `<button type="button" class="ch-sugrow" data-chsug="${f.kind}:${esc(f.key)}"><span class="ch-sugic">⌯</span><span>Filter: <b>${esc(f.label)}</b></span></button>`).join('')}</div>` : '';
    let body;
    const draftSec = drafts.length ? `<section class="ch-sec open" data-sec="drafts"><div class="ch-sec-h static"><span>Drafts</span><small>${drafts.length}</small></div><div class="ch-sec-b">${drafts.map(d => draftRow(d, d.key === 'new' && curThread === '__new__')).join('')}</div></section>` : '';
    // Messages still on the phone (the window went back to the list on send), new chats and replies: shown until
    // Wizard takes them. Local recovery is independent of list/search/server availability.
    const outNew = OUTBOX ? OUTBOX.unsent().filter(it => OUTBOX.isMessage(it) && (it.agent || '') === AGID && (it.kind === 'new' || it.kind === 'reply') && (typeof appL === 'undefined' || !appL || window.WosAppChats.appOf(it.sessionId) === appL)) : [];
    // A message still leaving the phone already shows as its thread's "Sending…" row in Working; the pill is only
    // for trouble (offline / not sent), a thread that isn't in the list, or a send held while WizardOS updates (issue 3393).
    const pill = sendPill(outNew.filter(it => ['failed', 'waiting', 'unconfirmed'].includes(it.state) || (it.state === 'held' && it.lateHeld) || OUTBOX?.quarantined(it.id) || OUTBOX?.updateHold?.(it) || !LIVE.session(it.sessionId)), w);
    // Everything else still on the phone (orb commands and dictation, held takes, side-button takes): one row at the
    // top, the only Chats-side sign of something that could be lost. It replaces the old notifications panel's Unsent.
    const others = !AGID && !appL && H.openUnsent && window.WosSettings?.unsentAll ? window.WosSettings.unsentAll({ outbox: OUTBOX }).filter(it => !(it.origin === 'app' && (it.kind === 'new' || it.kind === 'reply'))) : [];
    const otherFail = others.filter(it => ['failed', 'empty', 'unconfirmed'].includes(it.state)).length;
    const unsentRow = others.length ? `<button type="button" class="ch-unsent${otherFail ? ' fail' : ''}" data-chunsent><span class="pip"></span><span class="tx"><b>${others.length === 1 ? '1 voice take' : others.length + ' voice takes'} ${otherFail ? 'not sent' : 'waiting to send'}</b><small>${esc(clip(others[others.length - 1].recoveryText || others[others.length - 1].text || 'Voice note', 60))}</small></span><span class="go">View</span></button>` : '';
    if (false) {}
    else if (!LST.ok && !LST.error) body = draftSec + skelRows(AGID ? `Connecting to ${agentName(AGID)}` : 'Connecting to Wizard');
    else if (!LST.ok) body = draftSec + `<div class="ch-empty">${esc(window.WizReach?.failure().message || 'Checking the connection to Wizard…')}</div>`;
    // Channels: the live window only (James, 9 Nov 2026: older chats are reached by asking the agent).
    // The switcher's Archived (wizard-ux issue 1998): the archived chats as thread rows, never a feed of their messages.
    // Every archived chat, not only the newest 50 the list window carries: the box's title index (WizLive.searchRows,
    // every row with its archived mark) under the live rows.
    // (an index row has no status line, so auto-archive, issue 3395, is asked of the list's own rows only)
    else if (arcList) { const m = new Map(); for (const s of (LIVE.searchRows ? LIVE.searchRows(AGID) : [])) if (s && !s.hidden && s.archived && ofApp(s)) m.set(s.id, s); for (const s of all) m.set(s.id, s); body = archivedRowsBody(w, [...m.values()].filter(s => !agArch || rowAgent(s) === agArch)); }
    // (the tag's own list from the box, chanFeedRows, asks for it the first time and adds the chats this device's window
    // doesn't hold; once it answered, older and archived members of the title index are known to be in the tag too)
    else if (tagList && !n && !F) { const m = new Map(); for (const s of (LIVE.searchRows ? LIVE.searchRows(AGID) : [])) if (s && !s.hidden && ofApp(s)) m.set(s.id, s); for (const s of all) m.set(s.id, s); const rows = [...m.values()]; body = tagRowsBody(w, feed, (typeof chanFeedRows === 'function' ? chanFeedRows(feed, rows) : rows).filter(ofApp));
      // (Inbox and Sent, wizard-ux issue 2483: the urgent alert strip opens the Alerts tag; its list starts with the alerts
      // still waiting, the "Alerts now" card, and says nothing about chats when it holds none)
      const alNow = ist0 && typeof window.WizCore?.alertsNowHtml === 'function' ? window.WizCore.alertsNowHtml(feed) : '';
      if (alNow) body = `<div class="ch-ist-alerts">${alNow}</div>` + (body.startsWith('<div class="ch-empty') ? '' : body); }
    else if (feed && !agL && !n && !F) { const live = new Set((LIVE.sessionsFor ? LIVE.sessionsFor(AGID) : LIVE.sessions).map(s => s.id)), mine = all.filter(s => live.has(s.id)); body = channelFeed(w, feed, (typeof chanFeedRows === 'function' ? chanFeedRows(feed, mine) : mine).filter(ofApp)); }
    else if (chanOn && chatVars.chanView === 'channels' && !n && !F) body = pjOn ? projects.homeBody(w) : channelsBody(w, all);
    // (Projects on: the pinned ones stand on top, over Drafts, wizard-ux issue 3368)
    // Activity as a short what-needs-me list (issue 1336): Working, Ready, Recent, then folded Snoozed and Archived.
    else if (chanOn && !side && (!feed || agL) && !n && !F && typeof activityBody === 'function') body = (pjOn && !agL && !appL && !sentView && !runView ? projects.inboxPins(w) : '') + (agL ? '' : draftSec) + activityBody(w, agL ? all.filter(ofAgent) : all, agL ? null : listNotes, agL ? 0 : drafts.length, { noArchive: csw || (tgh && tgArch) });
    else if (focus?.kind === 'space' && !hit.length && !n && !F) body = `<div class="ch-empty">${esc(agentRec(focusedAgent(focus)).label)} is filling this ${SPACE.ch ? 'channel' : 'Space'}…</div>`;
    else if (AGID && !all.length && !n && !F) body = `<div class="ch-empty"><b>No chats with ${esc(agentName(AGID))} yet</b><br><button type="button" class="ch-fclear" data-chnew data-chemptynew>Start a new chat</button><br> ${agentRec(AGID).privacy === 'private' ? 'They stay with this agent: the main agent can’t search or read them.' : 'They stay in this agent’s chats.'}</div>`;
    else if (filtered && !hit.length && !listNotesN) body = `<div class="ch-empty">${n ? 'No chats match' : F ? F.empty : `No chats in ${esc(focusLabel(w))}`}<br><button type="button" class="ch-fclear" ${n || F ? 'data-chfclear' : 'data-chfocusopt="all:"'}>${n || F ? 'Clear filter' : 'Show all chats'}</button></div>`;
    else if (!hit.length && !drafts.length && !listNotesN && !bgHits) body = `<div class="ch-empty">${bs && (bs.busy || bs.scanned < Math.min(bs.want, bs.total || 0)) ? `No titles match “${esc(c.q)}” · searching messages…` : `No threads match “${esc(c.q)}”.`}</div>`;
    else if (n) {
      const shown = c.more.search ? ranked : ranked.slice(0, SEC_PAGE);
      body = `<div class="ch-search-results" data-search-results="flat">${filtered ? '' : drafts.map(d => draftRow(d, d.key === 'new' && curThread === '__new__')).join('')}${shown.map(s => chatRow(s, snips.get(s.id), searchStatus.get(s.id))).join('')}${ranked.length > shown.length ? `<button class="ch-more" data-secmore="search">Show all ${ranked.length}</button>` : ''}${bgHits}</div>`;
    }
    else body = (filtered ? '' : draftSec)
      + (pinnedRows.length ? `<section class="ch-sec ch-pinned open" data-sec="pinned"><div class="ch-sec-h static"><span>Pinned</span><small>${pinnedRows.length}</small></div><div class="ch-sec-b">${pinnedRows.map(s => chatRow(s, n ? snips.get(s.id) : null)).join('')}</div></section>` : '')
      + (byStatus() ? SECTIONS_STATUS : SECTIONS_DAY).map(([k, label]) => {
      const list0 = PW && k === 'errors' ? PW.errorsFilter(groups[k]) : groups[k] || [];
      // Ready's order is chosen before paging, so Priority never pages a needs-you row out of the first page.
      const dayOrdered = !n && (k === 'ready' || (!byStatus() && (k === 'yesterday' || k === 'pastWeek')));
      const list = k === 'working' ? workingOrdered(list0) : dayOrdered ? readyOrdered(list0) : k === 'archive' && !n && !filtered && Object.keys(LIVE.windows || {}).length ? list0.slice(0,50) : list0;
      // Errors also holds failed background work and voice notes that didn't send (chat-power.js #12).
      const extra = PW && k === 'errors' && !n ? PW.errorsExtra() : { n: 0, html: '' };
      const nt = k === 'ready' ? listNotes : null, notesN = nt ? nt.awake.length + nt.later.length : 0;
      // An empty section is drawn only where it carries a slot another part fills (Ready's and Archive's tops on the
      // main list); never a header over a bare "None" (wizard-ux issue 1731).
      const slots = (k === 'ready' || k === 'archive') && !n && !filtered && !AGID;
      if (!list.length && !extra.n && !notesN && !slots) return '';
      // While searching, every section with a hit opens so nothing is buried.
      const open = n ? true : chatVars.secOpen[k];
      // Counts are unread only (James, 8 Nov 2026): a finished thread already read adds nothing, so Ready is never an inventory.
      // Working, Snoozed and Archive keep their place counts; they are not messages waiting.
      const unreadSec = k === 'errors' || k === 'ready' || k === 'yesterday' || k === 'pastWeek';
      const secN = unreadSec ? window.WizChatsListModel.unreadThreads(list, s => LIVE.isNew(s) && !(snoozeLast() && deferredOf(s) && !isWorking(s)), nt?.awake) : list.length + extra.n + notesN;
      const waitN = !byStatus() && (k === 'ready' || k === 'yesterday' || k === 'pastWeek') ? list.filter(s => !window.WizChatsListModel.isListWorking(s) && !(snoozeLast() && deferredOf(s) && !isWorking(s)) && (['waiting_for_approval', 'unknown'].includes(s.status) || (!deferredOf(s) && attOf(s)?.state === 'needs_you'))).length : 0;
      const windowMeta = AGID ? LIVE.windows?.[AGID] : Object.values(LIVE.windows || {}).length ? {archiveTotal:Object.values(LIVE.windows).reduce((n,x)=>n+(x.archiveTotal||0),0)} : null;
      const archiveNote = k === 'archive' && !n && !filtered && windowMeta ? `<span class="ch-none">Newest ${list.length} of ${windowMeta.archiveTotal} · search to find older chats</span>` : '';
      const shown = c.more[k] ? list : list.slice(0, SEC_PAGE);
      return `<section class="ch-sec${open ? ' open' : ''}" data-sec="${k}"><button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span>${secN ? `<small>${secN}</small>` : ''}${waitN ? `<b class="wait">${waitN} need you</b>` : ''}<i aria-hidden="true"></i></button>
        ${open ? `<div class="ch-sec-b">${k === 'working' && list.length ? workingOrderBar() : ''}${k === 'archive' && !n && !filtered && !AGID ? '<div data-slot="archive-top"></div>' : ''}${k === 'archive' && !n && !filtered ? archSel() : ''}${archiveNote}${k === 'ready' && !n && !filtered && !AGID ? '<div data-slot="ready-top"></div>' + (window.WizAppExtensions?.html() || '') : ''}${list.length || extra.n || notesN ? (k === 'errors' && PW ? shown.map(s => PW.errorRow(s, chatRow(s, n ? snips.get(s.id) : null))).join('') + extra.html : dayOrdered ? readyBody(shown, s => chatRow(s, null), nt, k) : shown.map(s => chatRow(s, n ? snips.get(s.id) : null)).join('')) : ''}${list.length > shown.length ? `<button class="ch-more" data-secmore="${k}">Show all ${list.length}</button>` : ''}${k === 'ready' && !n && !filtered && !AGID ? '<div data-slot="ready-end"></div>' : ''}</div>` : ''}</section>`;
    }).join('');
    if (runView) body = runningBody();
    if (sentView && !(ist && (n || F))) body = sentBody(w); // (Inbox and Sent, issue 2483: Sent's search and filter list the matches)
    // Progress sits above the results (James, 25 Oct 2026: it was hidden below a long Archive); the final line stays under them.
    if (bs && LST.ok) body = BS.scanning(bs) || bs.busy ? BS.footer(bs) + body : body + BS.footer(bs);
    if (side && !feed && !sentView && !runView && chatVars.chanView !== 'channels') body = ''; // Activity: the tabs only; the sidebar draws its own rows
    // An unlanded return bookmark outranks the scroller's own reading: that reading is the 0 it fell to.
    // A fresh page has no scroller yet: fall back to the place this list last saved (once per page per window).
    const fresh = !el.querySelector('.ch-scroll') && !c.listPlace && !c.listPending && !c.storedTried;
    if (!el.querySelector('.ch-scroll')) c.storedTried = true;
    const place = c.listPending || listPlace(el) || c.listPlace || (fresh ? storedListPlace(w) : null);
    // Results stream in while typing: keep the search box focused with the caret where it was.
    const inp0 = el.querySelector('[data-chsearch]'), had = inp0 && document.activeElement === inp0, sel = had ? [inp0.selectionStart, inp0.selectionEnd] : null;
    // New chat: a thumb-reach button bottom-right of the list (James: never make the thumb reach the top).
    // A channel's feed has its message box instead (wizard-ux issue 1258); an archived one takes no new posts (Restore
    // first), as its sheet offers no New post.
    // On the Channels list (none open) it starts a new chat too, as on Activity; only the list's + New channel row makes a
    // channel (James, 17 Nov 2026, wizard-ux issue 1489).
    const fab = feed && !agL ? (typeof chanComposer === 'function' ? chanComposer(w, feed) : '') : `<button type="button" class="ch-fab" data-chnew data-chfab aria-label="${AGID ? esc(`New chat with ${agentName(AGID)}`) : 'New chat'}"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`;
    // The AI chats pill bar (wizard-ux issue 2235): Archived keeps the main list's New chat beside the bar.
    const fabAt0 = pillView && feed && !agL ? '<button type="button" class="ch-fab" data-chnew data-chfab aria-label="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>' : fab;
    // (Inbox and Sent, wizard-ux issue 2483: the new-chat button draws the phone bar's Agents bubble (core/phone-bar.js) with a
    // pen in it, never a plus)
    // Plain plus on New chat (wizard-ux issue 2502): the button keeps its plain plus on every list, on for everyone.
    const fabAt = fabAt0;
    // A tag's list on the phone (wizard-ux issue 2494) keeps Inbox's new-chat button too, right above the tag's message
    // box (only where the tag takes new chats). Its tap is the list's New chat: the list's Focus is the tag, so the new
    // chat is filed in it on its first message (core/chats-send.js spaceKey).
    const tagFab = ist0 && tagList && fab ? `<div class="ch-tagfab">${`<button type="button" class="ch-fab" data-chnew data-chfab aria-label="${esc(`New chat in ${pjOn && feed.general ? 'Other' : feed.name || 'this folder'}`)}"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`}</div>` : '';
    // Opened on the stored snapshot: say so, with a spinner, until the first fresh read lands (live.js SNAP_KEY).
    // Never let an old list pass for the latest (James, 21 Oct 2026): a failed or hung read, or a list older than a
    // minute, says when it was last updated; a pull-to-refresh shows its own progress and an "Up to date" flash.
    const lastAt = LST.at || LST.cachedAt || 0, age = lastAt ? Date.now() - lastAt : 0, since = lastAt ? `last updated ${agoText(lastAt)}` : '';
    const spin = '<i class="ch-spin" aria-hidden="true"></i>';
    // One quiet row, never a pill pushing the list down (James, 7 Nov 2026): a status dot, the line (ellipsis when long;
    // the whole line stays in the row's title) and a compact "Troubleshoot" text action at its right end, which opens
    // the Troubleshooter exactly like every other data-chtroubleshoot control.
    const dot = '<i class="ch-sync-dot" aria-hidden="true"></i>';
    const act = '<button type="button" class="ch-sync-act" data-chtroubleshoot aria-label="Open Troubleshooter">Troubleshoot</button>';
    // The text's title carries the whole line as plain text (its parts are already escaped); the visible labels stay
    // literal markup so app-parity-gate sees them.
    const syncBar = (cls, lead, inner, extra = '', title = inner) => `<div class="ch-sync${cls ? ' ' + cls : ''}" role="status">${lead}<span title="${title}">${inner}</span>${extra}</div>`;
    const notUp = (cls, lead, rest) => syncBar(cls, lead, `<b>Not up to date</b>${rest}`, act, `Not up to date${rest}`);
    const sync = c.ptrState === 'busy' ? syncBar('', spin, `Refreshing…${LST.error || age > STALE_LIST ? ` · ${esc(since)}` : ''}`)
      // The phone has no network (issue 3140): the saved list says so calmly; nothing to troubleshoot until it is back.
      : LST.error && globalThis.WizReach?.offline?.() ? syncBar('off', dot, `<b>${esc(reachLabel('read'))}</b> · showing saved chats${since ? ` · ${esc(since)}` : ''}`)
      : LST.error ? notUp('off', dot, ` · ${esc(reachLabel('read'))}${since ? ` · ${esc(since)}` : ''}`)
      : LST.cached ? syncBar('', spin, `Updating…${LST.cachedAt && Date.now() - LST.cachedAt > 120000 ? ` · from ${esc(agoText(LST.cachedAt))}` : ''}`)
      // A read in flight or a failed one being retried says nothing (wizard-os issue 1337: a phone waking or switching
      // network lit this up although nothing was wrong); live.js calmStatus raises LST.error once reads really fail.
      : LST.ok && age > STALE_LIST && !LST.loading && !LST.retrying ? notUp('stale', dot, ` · ${esc(since)}`)
      : c.ptrState === 'done' ? syncBar('ok', '', '<span>Up to date</span>', '', 'Up to date') : '';
    // The Inbox sort, in the filter sheet while the title bar is on (it left Inbox's section row): Chats' own Ready order.
    const tbSort = () => { const L = window.WizChatsListModel, o = L.activitySortOf(chatVars.readyOrder);
      return `<h5>Sort</h5><div class="ch-fopts ch-fsort">${L.ACTIVITY_SORTS.map(([v, l]) => `<button type="button" class="ch-fopt${o === v ? ' on' : ''}" data-chfsort="${v}" aria-pressed="${o === v}">${esc(l)}${o === v ? '<b>✓</b>' : ''}</button>`).join('')}</div>`; };
    // Smart inbox draws no Archive section, so its Auto-archive after is here (humanitylabs-org/wizard-ux#3395).
    const smartArch = () => window.WizChatsListModel?.smartInboxOn?.(document.documentElement.dataset.tweaks) ? `<h5>Archive</h5>${archSel()}` : '';
    const fmArchive = () => fmArch ? '<h5>Archived</h5><div class="ch-fopts"><button type="button" class="ch-fopt ch-farch" data-chtgarch><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v3H4z"/><path d="M5 10v9h14v-9"/><path d="M10 14h4"/></svg>Archived chats</button></div>' : ''; // wizard-ux issue 2124
    const topRow = topOn && sentTabs && !runView ? topTabs(w, c.inboxN) : ''; // wizard-ux issue 2081
    // The list's top menu: the title bar, then the
    // search field while it is open and the top tabs.
    const menu = tbTab ? titleBar(tbTab, { n: c.inboxN, tools: (tbTab !== 'sent' || ist) && tbTab !== 'working', searching: tbFind, filtered: !!F, sheet: !!c.sheet, pick: csw && (!pillView || deskShell), tg: tgh, catchup: tgh && tbTab === 'inbox' && !n, archive: tgh && tgArch && !fmOn, once: tbOnce, find: siTb && tgh, field: siTb && tbFind ? `<label class="ch-search ch-tbar-field${filtered ? ' has-chips' : ''}">${searchIn}</label>` : '' }) : '';
    // The urgent alert strip right under the top bar, on Inbox and Sent (wizard-ux issue 2483).
    const istStrip = ist && !agL && (pillView === 'inbox' || pillView === 'sent') ? topTabs.alertStrip() : ''; // (the main agent's alerts: not over another agent's list)
    const html = side ? `<div data-part="list" class="ch-list ch-side${feed ? ' ch-side-feed' : runView ? ' ch-side-run' : chatVars.chanView === 'channels' ? ' ch-side-chan' : ''}">${topRow}${head}<div class="ch-scroll">${body}</div>${feed && !tagList && typeof jumpPillsHtml === 'function' ? jumpPillsHtml() : ''}${feed ? fab : ''}${sentTabs && !topRow ? sentBar(w) : ''}</div>`
      : `<div data-part="list" class="ch-list${AGID ? ' agent' : ''}${pillView ? ' ch-pills' : ''}${ist && pillView ? ' ch-ist' : ''}${compactOn() ? ' compact' : ''}${byStatus() ? ' by-status' : ''}"${focusedAgent(focus) ? ` style="--agc:${AGS()?.colour(agentRec(focusedAgent(focus))) || ''};--ch-agent-hue:${AGS()?.distinctHues().get(focusedAgent(focus)) ?? AGS()?.hue(agentRec(focusedAgent(focus)))}"` : ''}><div data-slot="list-top"></div>${menu}${runView ? runningHead() : sentView ? (agL ? feedT : '') + (ist ? headMenu.replace(TOP_AT, () => topRow) : topRow) : head.replace(TOP_AT, () => topRow)}${istStrip}${sync}<div class="ch-ptr" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg><span>Pull to refresh</span></div><div class="ch-scroll">${runView || sentView ? '' : sugHtml + unsentRow}${runRow}${body}</div>${feed && !agL && !arcList && !tagList && typeof jumpPillsHtml === 'function' ? jumpPillsHtml() : ''}${pill}${runView || pane ? '' : tagFab + fabAt /* (the pane's New chat is the sidebar's own + under it) */}${pillView ? topTabs.pills(pillView, w) : ''}${sentTabs && !csw && !topRow ? sentBar(w) : ''}${feed || chanOn ? '' : focusStrip(w)}${c.sheet ? filterSheet(w, c, (tbTab === 'inbox' ? tbSort() : '') + fmArchive(), smartArch()) : ''}</div>`;
    // Unchanged list reads keep the same nodes, caret, scroll and text selection.
    // A thread/list remount invalidates the identity guard even when its HTML matches.
    if (c.listHTML === html && c.listRoot === el.firstElementChild) { PW?.paint(w.id, el); return; }
    // A live tick (a timer, a relative time, one Working row) patches only what changed: rows, spinners, scroll
    // and any open sheet stay put (James, 23 Oct 2026: whole-list rebuilds flickered on every update).
    const root = el.firstElementChild;
    if (c.listRoot === root && root?.classList.contains('ch-list') && window.WosMorph?.morph(root, html)) {
      clearReading(w.id); c.listHTML = html;
      // The morph keeps a typed field's live value; a cleared search (×, Back, a chip) must empty the box too.
      const box = root.querySelector('[data-chsearch]'); if (box && !c.q && box.value) box.value = '';
      const cta = feed && root.querySelector('[data-chchanform] textarea'); if (cta && typeof growTa === 'function') growTa(cta); // the morph drops its measured height
      // The auto-archive picker is a saved setting, not a draft: show the saved value after every repaint, or a
      // window painted before the choice changed (another desk, another device, first paint) keeps saying "1 week".
      const arch = root.querySelector('[data-archafter]'); if (arch && arch.value !== String(LIVE.archiveAfterDays)) arch.value = String(LIVE.archiveAfterDays);
      const aso = root.querySelector('[data-chactorder]'), asv = aso && window.WizChatsListModel?.activitySortOf(chatVars.readyOrder); if (aso && aso.value !== asv) aso.value = asv;
      if (c.listPending) { if (restoreListPlace(el.querySelector('.ch-scroll'), place)) c.listPending = null; }
      else anchorListPlace(el.querySelector('.ch-scroll'), place);
    } else {
      const keepSheet = keptSheet(el);
      clearReading(w.id); el.innerHTML = html; c.listHTML = html; c.listRoot = el.firstElementChild;
      // Back from the Android app's document-scrolled thread: leave document scroll now, in this paint, so the list is
      // never drawn (or its place restored) at the thread's page offset first (wizard-ux issue 1564).
      // (typeof: tests run this function cut out of the file, without the document-scroll adapter around it.)
      if (typeof chatVars.docOwner !== 'undefined' && chatVars.docOwner && androidDocument && (chatVars.docOwner === el || chatVars.docOwner.contains(el))) syncDocumentThread();
      restoreSheet(el, keepSheet);
      if (restoreListPlace(el.querySelector('.ch-scroll'), place, true)) c.listPending = null;
      // After a reload the rows come from the snapshot or the first read, which can take a few seconds.
      else if (c.listPending !== place) holdListPlace(w, el, place, fresh ? 8000 : 3000);
    }
    PW?.paint(w.id, el);
    window.WizCore?.chatsUndo?.painted?.(w.id, el); // an archive's Undo stays docked above this window's tabs (wizard-ux issue 2625)
    (window.WizCore?.pillBar?.placeSoon || window.WizCore?.pillBar?.place)?.(el); // the AI chats pill bar centred between the left edge and the + (wizard-ux issue 2348)
    if (chanOn && typeof chanHold === 'function') chanHold(w.id); // a channel's feed holds its place (issue 1263)
    bindFocusStrip(el);
    window.WosSkinHost?.rendered('list', el);
    if (had) { const inp = el.querySelector('[data-chsearch]'); inp.focus(); try { inp.setSelectionRange(sel[0], sel[1]); } catch (e) {} }
  }
  function toggleSection(w, k) {
    chatVars.secOpen = { ...chatVars.secOpen, [k]: !chatVars.secOpen[k] };
    try { localStorage.setItem(SEC_OPEN_KEY, JSON.stringify(chatVars.secOpen)); } catch (e) {}
    const el = track.querySelector(`[data-chats="${w.id}"]`); if (el) renderChatList(w, el);
  }
  return { renderChatList, toggleSection, bindLate: v => { if ('clearReading' in v) clearReading = v.clearReading; if ('closeStream' in v) closeStream = v.closeStream; if ('elOf' in v) elOf = v.elOf; if ('holdList' in v) holdList = v.holdList; if ('keptSheet' in v) keptSheet = v.keptSheet; if ('PW' in v) PW = v.PW; if ('restoreSheet' in v) restoreSheet = v.restoreSheet; } };
};
