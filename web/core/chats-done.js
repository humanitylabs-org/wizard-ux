/* Wizard UX core: Chats › Mark done and Needs you: the post and row menu's Mark done, the one "waiting on the owner"
 * rule with Channels on, Needs you in the thread and Jump to Needs you. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the functions it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.done = function ({ attOf, ch, CH, CHAN_PREFS_KEY, chanSeenPaint, chanStore, chanStorePrefs, elOf, esc, isWorking, LIVE, owner, paintListsNow, renderThreadNow, rowOf, scrollBox, threadOnScreen, threadViewportTop, toast, vib, W }) {
  let chanUser, PW, threadAct, sendChat; // late-bound: chats.js declares these after the call, see bindLate
  /* Mark done (wizard-ux issue 1317, part of the Channels switch since issue 1358): the post and row menu clears a thread's
   * amber Needs you and green New reply in the feed, Activity and the Channels list, through the synced seen record
   * (LIVE.markHandled). It never archives or moves the thread; a later reply brings the markers back. An approval
   * gate is not a marker: it stays until it is answered. */
  const MARK_DONE_SVG = '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const handledNow = s => !!s && !!LIVE.handled?.(s);
  // Offered while there is a marker to clear: not handled through its newest reply yet, or marked unread again since.
  // Never while the work is still underway and owes a result (wizard-ux issue 2719, on for everyone):
  // there the chat offers Archive for now instead (core/chats-threadacts.js WizCore.contextActions).
  const forNow = s => !!globalThis.WizCore?.contextActions?.underway?.(s);
  const canMarkDone = s => !!s && !!LIVE.markHandled && !isWorking(s) && !s.archived && (!handledNow(s) || !!LIVE.isNew?.(s) || !!globalThis.WizCore?.backgroundLists?.waits?.(s)) && !forNow(s);
  // inThread: the thread's own Mark done beside its Needs you line, also while the agent works on a plain owner message.
  // archive (wizard-ux issue 2183): the actions row's Mark done that stands in for Archive; it always ends archived,
  // through Archive's own path, also when another ask still waits or the box has no done route.
  function markDone(wid, sid, inThread = false, archive = false) {
    const s = (wid && W[owner(wid)] ? rowOf(owner(wid), sid) : null) || LIVE.session(sid);
    if (!(inThread ? !!needsAsk(s) && !!LIVE.markHandled && !forNow(s) : canMarkDone(s))) return false;
    const fin = archive && typeof threadAct === 'function';
    if (needsAsk(s) && typeof LIVE.markDoneEvent === 'function') return finishDone(wid, sid, s, fin);
    vib(8);
    // The row the window shows (a routed post can share its id with a main thread), as openChat's markSeen does.
    void LIVE.markHandled(s);
    paintListsNow(); chanSeenPaint(); needsRepaint(wid, sid, s);
    if (fin) { void threadAct(wid, sid, 'done', { source: 'mark-done', sure: true }); return true; } // he just said done: no "Archive anyway?"
    toast('✓', 'Cleared', 1400);
    return true;
  }
  /* Mark done finishes it (wizard-ux issue 2166, on for everyone; James, 30 Nov 2026: "mark done should
   * probably archive the thread"). One tap: the ask's done event goes to the Agent Service (LIVE.markDoneEvent), which
   * tells the agent on the thread's next turn (no turn starts) and sets its tracker item done. When nothing else in the
   * thread waits on the owner (the row's status line lists no other open needs_you item) the thread is archived through
   * Archive's own path, and its Undo also withdraws the event, so the Needs you comes back; when another ask waits, it
   * takes this one's place and the thread stays. An approval ("Reply ship to send it") also starts the agent's turn: one
   * owner message through the thread's own send path, as a reply-button tap ("Tapped Mark done · <ask>"). On an older
   * Agent Service (no route) the synced handled mark keeps the ask cleared. */
  // An approval is a needs-you ask whose reply word approves work: "Reply ship to send it", "Reply go and I'll start it".
  const APPROVAL_WORD = /\b(?:reply|say|type|send|tap)\s+["'“‘]?[\p{L}\p{N}][\p{L}\p{N}-]{0,23}["'”’]?\s+(?:to|and)\s/iu;
  const APPROVAL_ASK = /\b(?:approve|approval|go[- ]ahead|green[- ]?light|sign[- ]off)\b/iu;
  // Never one that stops, cancels or drops work ("Reply cancel to abort the deployment"): Mark done on it only clears it.
  const NOT_APPROVAL = /\b(?:cancel\w*|abort\w*|stop\w*|halt|drop\w*|skip\w*|decline\w*|reject\w*|undo|revert\w*|roll ?back|delete\w*|remove\w*|no|don['’]?t|never|pause\w*|hold off)\b/iu;
  const isApproval = a => !!a && a.state === 'needs_you' && !NOT_APPROVAL.test(a.ask) && (APPROVAL_WORD.test(`${a.ask} `) || APPROVAL_ASK.test(a.ask));
  const askNorm = v => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const sameAsk = (a, b) => { const x = askNorm(a), y = askNorm(b); if (!x || !y) return false; if (x === y) return true;
    const cut = v => v.endsWith('…') ? v.slice(0, -1).trimEnd() : ''; if ((!!cut(x) && y.startsWith(cut(x))) || (!!cut(y) && x.startsWith(cut(y)))) return true;
    // the 140-character list clip of a long ask (no …) is the start of the item's full ask
    const [lo, hi] = x.length <= y.length ? [x, y] : [y, x]; return lo.length >= 120 && hi.startsWith(lo); };
  // The same request in other words: the same words (punctuation and small filler aside), or one only adds why ("Send the
  // updated email" and "Send the updated email so Buddy can sign up"). An ask that names anything else ("Approve release 2"
  // beside "Approve release 1", "Do not send the invoice" beside "Send the invoice") is another request.
  const ASK_FILL = new Set(['the', 'an', 'to', 'that', 'then', 'also', 'please']);
  // Only the punctuation around a word goes: "C#", "-5" and "1.2" stay themselves.
  const askWords = v => askNorm(v).replace(/’/g, "'").split(' ').map(w => w.replace(/^["'“‘(]+|["'”)\].,;:!?…]+$/g, '')).filter(w => w && !ASK_FILL.has(w));
  const ASK_WHY = new Set(['so', 'because']);
  const sameRequest = (a, b) => { if (sameAsk(a, b)) return true;
    const [lo, hi] = [askWords(a), askWords(b)].sort((x, y) => x.length - y.length);
    return lo.length >= 2 && lo.every((w, k) => w === hi[k]) && (hi.length === lo.length || ASK_WHY.has(hi[lo.length])); };
  /* The one answer to "which open items are this ask" (wizard-ux issue 3224), from the row's status line (Agent Service
   * attention.items): the line, "+N more", the reply card and Mark done all read it. mine: the ask's own item; copies: the
   * other items that ask the same (never listed, cleared by the same Mark done, as the Agent Service already takes every
   * item with the marked ask's words off the row); next: what still waits after it, or null; full: the ask in full (the
   * row's own ask is the list's 140-character clip, its item keeps more of it). */
  function askParts(a) {
    const items = Array.isArray(a?.items) ? a.items.filter(i => i && typeof i.id === 'string' && (i.ask || i.title)) : [], text = i => i.ask || i.title;
    const mine = items.find(i => sameAsk(text(i), a.ask)) || items.find(i => sameRequest(text(i), a.ask)) || (items.length === 1 ? items[0] : null);
    const full = mine?.ask && mine.ask.length > a.ask.length && sameAsk(mine.ask, a.ask) ? mine.ask : String(a?.ask ?? '');
    const copies = items.filter(i => i !== mine && sameRequest(text(i), full)), rest = items.filter(i => i !== mine && !copies.includes(i));
    const next = rest.length ? { state: 'needs_you', ask: String(text(rest[0])).slice(0, 140), items: rest, ...(a.subject ? { subject: a.subject } : {}) } : null;
    return { mine, copies, next, full };
  }
  function finishDone(wid, sid, s, archive = false) {
    const a = needsAsk(s), { mine, copies, next } = askParts(a), approval = isApproval(a), c = ch(wid);
    const message = c.needsFor === sid && isFinite(c.needsAt) ? String(c.needsAt) : String(Date.parse(s.lastAssistantAt ?? '') || 'reply');
    const id = `done-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    vib(8);
    // One event per item: each copy of the ask gets its own, so the box and the agent's tracker close them all.
    const also = copies.map((i, k) => ({ id: `${id}-${k + 1}`, ask: i.ask || i.title, message, item: i.id }));
    const posted = LIVE.markDoneEvent(s, { id, ask: a.ask, message, ...(mine ? { item: mine.id } : {}), ...(approval ? { approval: true } : {}) }, next, also);
    // An older box has no route, or the write failed: today's synced handled mark keeps the ask cleared (Undo then
    // restores the thread only) and a failure says the agent was not told.
    void Promise.resolve(posted).then(r => {
      if (r?.ok) return;
      if (!next) void LIVE.markHandled(s);
      if (!r?.missing) toast('!', 'Couldn’t tell the agent · Mark done kept here', 3200);
    }).catch(() => {});
    paintListsNow(); chanSeenPaint(); needsRepaint(wid, sid, s);
    if (approval && typeof sendChat === 'function') {
      const agent = LIVE.ownerOf?.(s) || '', group = String(a.ask).replace(/\s+/g, ' ').trim().slice(0, 60);
      const tap = { thread: sid, message, group, button: 'mark-done', label: 'Mark done' };
      const text = `Tapped Mark done · ${group}\n[WIZARD_TAPS_V1]${JSON.stringify({ taps: [tap] })}[/WIZARD_TAPS_V1]`;
      void sendChat(wid, text, 'marking an approval done', null, { sid, away: true, ...(agent ? { agent } : {}) });
    }
    if ((next && !archive) || typeof threadAct !== 'function') { toast('✓', next ? 'Cleared · one more waits' : 'Cleared', 1400); return true; }
    void threadAct(wid, sid, 'done', { undo: () => LIVE.doneRelease?.(s, [id, ...also.map(e => e.id)]), source: 'mark-done' });
    return true;
  }
  /* The one "waiting on the owner" rule with Channels on (wizard-ux issue 1360): Ready membership, the Activity row's
   * amber marker, the channel line and the feed post all read it. A status line of needs_you or check ("Your call":
   * the owner's judgment is the missing piece) waits on him until Mark done, Reply to it, or a newer status line;
   * opening the thread never clears it (only green, unread, clears on open). */
  // Smart inbox (wizard-ux issues 1883, 1928): a check waits for catch me up, so it is not Needs you (no amber dot, not
  // Inbox); only a blocker (needs_you, an approval, unknown) is. Switch off: check counts as before.
  const chanNeeds = s => !isWorking(s) && !s.archived && (['waiting_for_approval', 'unknown'].includes(s.status) || attOf(s)?.state === 'needs_you' || (attOf(s)?.state === 'check' && !(() => { try { return !!window.WizChatsListModel?.smartInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } })()));
  /* Needs you in the thread (wizard-ux issue 1331, part of the Channels switch since issue 1358). The agent's
   * reply whose status line said needs_you gets the feed's amber Needs you line right above its bubble, with the ask
   * and Mark done beside it. One marker state for every surface: attOf (the row's status line; Mark done's handled
   * mark clears it). It clears on Mark done, on Reply to that message, or when the agent's next status line no longer
   * lists the ask; a plain owner message never clears it. Channels also give Mark done (the menus), Reply on any
   * message in the main agent's threads, and retires the Thread tracker strip and dots (thread-tracker.js on()). */
  const needsAsk = s => { if (!s || s.archived || s.status === 'waiting_for_approval') return null; const a = attOf(s); return ['needs_you', 'check'].includes(a?.state) ? a : null; }; // the one rule above (issue 1360)
  // What the thread draws as Needs you (wizard-ux issue 2316): the same answer as the list (chanNeeds). With Smart inbox
  // on a check is not Needs you, so its thread shows no amber line, no "Your call" and no Mark done beside it (the list
  // row has no dot once read). needsAsk still names the ask, so a menu's Mark done keeps clearing it.
  const smartOn = () => { try { return !!window.WizChatsListModel?.smartInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } };
  const needsShown = s => { const a = needsAsk(s); return a && !(a.state === 'check' && smartOn()) ? a : null; };
  // Reply on any message (the quote above the composer) is standard for the main agent's threads with this switch.
  const replyStd = agent => (!agent || agent === 'hermes') || !!globalThis.WosChat?.reply?.any?.(); // every agent's with wizard/reply-any-message (issue 3475)
  /* One compact row (wizard-ux issue 3224, Miguel 23 Dec 2026: "so many words on the screen"; replaces the per-item title
   * and ask rows of issues 3058 and wizard-os 1688): the state chip, the ask on one line (its full text on hover, and a tap
   * unfolds it), Mark done, and the other open items only as a small "+N more" chip. Items whose ask is the main ask
   * reworded are not listed at all. Opened (data-needs-more, per window: c.needsMore holds the thread whose list is open,
   * so a live repaint keeps it), each other item shows on one line by its title, and a tap on it (data-needs-row,
   * c.needsRow) unfolds its whole ask, so touch and keyboard can read it too; a title the Agent Service cut at its 40
   * characters ("…") gives way to the item's own ask, unless that title is the only thing telling two items apart.
   * "From an earlier reply · <age>" (issue 3058) stays, a tap that goes to that reply (the quote's jump, chats-tracker.js). */
  const cutTitle = t => /…$/.test(t);
  function needsItems(a, more = false, row = '') {
    const rest = askParts(a).next?.items || [];
    const rows = !more ? '' : rest.map(i => { const ask = String(i.ask || i.title).trim(); let t = String(i.title || '').trim();
      if (t && cutTitle(t) && i.ask && !rest.some(o => o !== i && sameAsk(o.ask || '', i.ask))) t = '';
      const full = t && askNorm(t) !== askNorm(ask) ? `${t}: ${ask}` : ask;
      const on = row === i.id;
      return `<button type="button" class="ch-needs-also${on ? ' open' : ''}" data-needs-row="${esc(i.id)}" aria-expanded="${on}" title="${esc(full)}">${esc(on ? full : t || ask)}</button>`; }).join('');
    const chip = rest.length ? `<button type="button" class="ch-needs-more" data-needs-more aria-expanded="${more}">${more ? 'Show fewer' : `+${rest.length} more`}</button>` : '';
    return { chip, rows };
  }
  const markDoneBtn = s => LIVE.markHandled && !forNow(s) ? `<button type="button" class="ch-needs-done" data-chmarkdone>${MARK_DONE_SVG}Mark done</button>` : '';
  function needsLineHtml(s, from = null, more = false, row = '') {
    const a = needsShown(s); if (!a) return '';
    // A saved-result Needs you with its own reason panel (wizard-agent-service issue 469) is not drawn twice.
    if (s.backgroundResult) return '';
    const { chip, rows } = needsItems(a, more, row);
    const age = from && isFinite(from.at) ? window.WizCore?.ago?.(from.at) || '' : '';
    const src = !from ? '' : from.at != null && isFinite(from.at)
      ? `<button type="button" class="ch-needs-from" data-ttjump="${esc(from.id ?? '')}" data-ttjump-at="${from.at}" aria-label="Go to the reply that asked this">From an earlier reply${age ? ` · ${esc(/^\d+[mh]$/.test(age) ? `${age} ago` : age)}` : ''}</button>`
      : '<span class="ch-needs-from">From an earlier reply</span>';
    const { full } = askParts(a), ask = `<button type="button" class="ch-needs-ask" data-needs-more aria-expanded="${more}" title="${esc(full)}">${esc(full)}</button>`;
    return `<div class="ch-needs-line${src ? ' from-earlier' : ''}${more ? ' open' : ''}" data-needs-line role="status"><span class="ch-post-st needs"><i class="ch-chan-dot" aria-hidden="true"></i>${a.state === 'check' ? 'Your call' : 'Needs you'}</span>${ask}${chip}${markDoneBtn(s)}${rows}${src}</div>`;
  }
  // The reply that raised the ask (issue 3058): the newest one whose own status is needs_you / check with this ask (or
  // one of its items' asks). -1 when it is not in the loaded history.
  function needsSource(a, turns) {
    // The ask the line shows first (a reply that raised only another item is not its source), then its items' asks.
    const asking = (k, x) => { const r = turns[k].a; return !!r && ['needs_you', 'check'].includes(r.state) && sameAsk(r.ask, x); };
    for (const x of [a.ask, ...(Array.isArray(a.items) ? a.items.map(i => i?.ask) : [])].filter(Boolean))
      for (let k = turns.length - 1; k >= 0; k--) if (asking(k, x)) return k;
    return -1;
  }
  // Which reply carries the line: the agent's newest reply in the thread (its status line is the row's attention).
  // Remembered per window so Reply on that message (needsReplied) and the opening place (needsLand) find it.
  // Issue 3058: an ask an earlier reply raised stays on the newest reply (where Mark done is wanted) but says so, and the
  // newest reply's own card keeps its own state instead of turning into Needs you.
  function needsMark(wid, sid, s, turns) {
    const c = ch(wid), a = sid && sid !== '__new__' ? needsShown(s) : null;
    const k = a && !s.backgroundResult ? turns.map(tn => !!tn.a && isFinite(tn.a.at)).lastIndexOf(true) : -1;
    // The whole loaded history (renderThread's c.binTurns), not only the shown page: the tap loads the page it is on.
    const pool = Array.isArray(c.binTurns) && turns.every(t => c.binTurns.includes(t)) ? c.binTurns : turns;
    const src = k >= 0 ? needsSource(a, pool) : -1, raised = src >= 0 ? pool[src] : null, own = turns[k]?.a?.state;
    const earlier = k >= 0 && (raised ? raised !== turns[k] : !!own && !['needs_you', 'check'].includes(own));
    const more = c.needsMore === sid, row = more ? c.needsRow : '';
    const html = k >= 0 ? needsLineHtml(s, earlier ? (raised ? { id: raised.a.id, at: raised.a.at } : {}) : null, more, row) : '';
    if (k >= 0) { c.needsFor = sid; c.needsAt = turns[k].a.at; } else if (c.needsFor === sid) { c.needsFor = ''; c.needsAt = NaN; }
    // The one reply card (wizard-ux issue 2064) draws this line's state and Mark done itself (chats-attach.js turnHtml).
    // The card shows the reply's own ask as its summary; the other open items only behind "+N more" beside its state
    // chip (more), their rows under it once opened (what), never item titles by default (issue 3224).
    // Once that ask is marked done, the card names the one that still waits instead (ask): its Mark done is for that one.
    const items = k >= 0 && !earlier ? needsItems(a, more, row) : null, full = items ? askParts(a).full : '';
    const other = items && turns[k].a.ask && !sameRequest(turns[k].a.ask, full) ? full : '';
    c.needsCard = k >= 0 ? (earlier ? null : { state: a.state, ask: other, more: items.chip, what: items.rows ? `<div class="ch-rcard-needs">${items.rows}</div>` : '', done: markDoneBtn(s) }) : null;
    return { k, html };
  }
  // Reply on the needs-you message (3a): handled through the reply it shows, once the owner's message is saved.
  function needsReplied(wid, sid, reply) {
    const c = ch(wid), q = reply?.quote;
    if (!q || q.role !== 'assistant' || !sid || c.needsFor !== sid || !(Math.abs((+q.at || 0) - c.needsAt) < 1500)) return false;
    const s = rowOf(owner(wid), sid) || LIVE.session(sid); if (!needsAsk(s) || !LIVE.markHandled) return false;
    void LIVE.markHandled(s); paintListsNow(); chanSeenPaint(); needsRepaint(wid, sid, s);
    return true;
  }
  // The open thread repaints on the tap's frame too (AI review of 1331: the line and Mark done stayed until a reopen).
  // Only windows showing that same row: a routed thread sharing the id with a main one keeps its own state (Codex P2).
  function needsRepaint(wid, sid, s) {
    for (const id of Object.keys(CH)) { const x = W[id]; if (x && x.thread === sid && (id === wid || rowOf(owner(id), sid) === s)) renderThreadNow(x); }
  }
  // Opening a thread with an open Needs you lands on that message (once per open), its amber line at the top, unless the
  // open returns to a kept reading place (issue 2092).
  // `pick`: the message an app opened the chat at (humanitylabs-org/tasks#9) instead; it wins over a kept place.
  function needsLand(w, nav, pick = null) {
    const c = ch(w.id); if (c.needsLandNav === nav) return;
    c.needsLandNav = nav;
    // Summary or full reply (telegram issue 80): while its reply is open the card is hidden, so it lands on the reply.
    const cardOrMsg = n => n?.hidden && n.matches?.('.ch-rcard-swap') ? n.closest('.msg') || n : n;
    const find = () => pick ? (c.readNav === nav ? pick() : null) : c.readNav === nav && c.needsFor === w.thread ? cardOrMsg(elOf(w.id)?.querySelector('.ch-msgs [data-needs-line]')) : null;
    // Lands just under the thread's header, not under it (AI review of 1331: on a phone the document scrolls and the
    // fixed header hid the line; on desktop it clipped the ask). A few frames re-check it while the layout settles.
    const place = line => {
      const nb = line.closest('.ch-msgs'), sc = nb ? scrollBox(nb) : null, head = line.closest('.ch-thread')?.querySelector('.ch-head');
      if (!sc || typeof sc.scrollTo !== 'function') { line.scrollIntoView({ block: 'start' }); return 0; }
      const base = Math.max(sc === nb ? nb.getBoundingClientRect().top : 0, head ? head.getBoundingClientRect().bottom : 0);
      const off = line.getBoundingClientRect().top - threadViewportTop(nb, base) - 8;
      if (Math.abs(off) > 1) sc.scrollTo({ top: sc.scrollTop + off, behavior: 'auto' });
      if (typeof PW !== 'undefined') PW?.landAt?.(w.id, line); // the line is now the reading place: the opening restore keeps it (second AI review)
      return off;
    };
    const settle = (line, n) => { if (n > 0 && line.isConnected && find() === line && Math.abs(place(line)) > 1) requestAnimationFrame(() => settle(line, n - 1)); };
    // A return to a kept reading place (Archive or Back from a linked thread, a reopen) stays on the message he was
    // reading (issue 2092); only an open with no kept place lands on the Needs you line.
    const go = n => { if (!pick && typeof PW !== 'undefined' && PW?.keptPlace?.(w.id) === w.thread) return; const line = find();
      if (line) { place(line); requestAnimationFrame(() => settle(line, 6)); } else if (n > 0) requestAnimationFrame(() => go(n - 1)); };
    requestAnimationFrame(() => go(4));
  }
  /* Jump to Needs you (wizard-ux issue 1359, part of the Channels switch): the Thread tracker's dropdown is gone, so a
   * thread shows one pill at the top centre while an open Needs you (amber) or a reply that was unread when the thread
   * opened (green) sits above what the owner sees, and a matching pill at the bottom for ones below (unless ↓ Latest
   * already points at it). One tap scrolls to the closest one, amber first. Green counts only until it has been on
   * screen; amber stays until Mark done (which repaints the thread, so the pill follows on the same frame). */
  // Before openChat marks the thread read: replies newer than the read record are this open's green ones.
  function jumpOpened(wid, sid, r) {
    const c = ch(wid); c.jumpFor = sid; c.jumpSeen = new Set(); c.jumpSince = NaN; c.jumpTo = null;
    if (!sid || sid === '__new__') return;
    const s = r && typeof r === 'object' ? r : LIVE.session(sid);
    if (!s || !LIVE.isNew?.(s)) return;
    // No read record yet (a thread made after the synced seen state began): every reply is unread (Codex P2).
    const rec = LIVE.seenRecord?.(s), a = Date.parse(rec?.assistantActivityAt ?? '');
    c.jumpSince = !rec ? -Infinity : isFinite(a) ? a : isFinite(rec.seenAt) ? +rec.seenAt : NaN;
    // Issue 2711: replying means caught up, so a reply above the owner's own latest message is never New.
    const own = Date.parse(s.lastUserAt ?? ''); if (isFinite(own) && !Number.isNaN(c.jumpSince)) c.jumpSince = Math.max(c.jumpSince, own);
  }
  const jumpPillsHtml = () => '<button type="button" class="ch-jump up" data-chjump="up" hidden></button><button type="button" class="ch-jump down" data-chjump="down" hidden></button>';
  // The thread's visible band: under its header (the phone's document scroll has a fixed header and composer).
  // Issue 1440: a channel's feed (its list scroller, .ch-scroll) uses the same pills; its band is the scroller itself.
  const jumpFeed = nb => !!nb?.classList?.contains('ch-scroll');
  function jumpBand(nb) {
    if (jumpFeed(nb)) { const r = nb.getBoundingClientRect(); return { sc: nb, top: r.top, bottom: r.bottom }; }
    const sc = scrollBox(nb), doc = sc !== nb, th = nb.closest('.ch-thread'), head = th?.querySelector('.ch-head');
    const top = threadViewportTop(nb, Math.max(doc ? 0 : nb.getBoundingClientRect().top, head ? head.getBoundingClientRect().bottom : 0));
    let bottom = doc ? (window.visualViewport?.height || window.innerHeight) : nb.getBoundingClientRect().bottom;
    const comp = doc ? th?.querySelector('.ch-compose') : null, cr = comp?.getBoundingClientRect();
    if (cr && cr.height) bottom = Math.min(bottom, cr.top);
    return { sc, top, bottom };
  }
  // Every marker in the open thread, split into above / below the band. Green replies seen on screen drop out.
  function jumpMarks(wid, nb, band) {
    const c = ch(wid), w = W[wid], out = { up: [], down: [] }, now = Date.now(); c.jumpSeen = c.jumpSeen || new Set();
    const skip = c.jumpTo && now < c.jumpTo.until ? c.jumpTo.n : null, live = !jumpFeed(nb) && threadOnScreen(nb);
    const add = (n, kind, key, r = n.getBoundingClientRect()) => {
      if (!r.height) return;
      if (n === skip) { if (r.bottom > band.top + 1 && r.top < band.bottom - 1) c.jumpTo = null; else return; } // reached: counts normally again
      if (r.bottom <= band.top + 1) out.up.push({ n, kind, y: r.top });
      else if (r.top >= band.bottom - 1) out.down.push({ n, kind, y: r.top });
      else if (key && live) c.jumpSeen.add(key);
    };
    // A feed counts posts, never messages: each marked post once (amber over green), on screen = not counted.
    if (jumpFeed(nb)) { nb.querySelectorAll('.ch-post[data-chmark]').forEach(n => add(n, n.dataset.chmark === 'needs' ? 'needs' : 'new')); return out; }
    // a hidden reply card (Summary or full reply, telegram issue 80) counts as its open reply
    // Issue 2617: an amber marker is its whole message (the line and the reply under it, or the reply holding its card),
    // so it counts as above or below only once all of it is; while any part is on screen it is being read.
    nb.querySelectorAll('[data-needs-line]').forEach(n => {
      const at = n.hidden && n.matches?.('.ch-rcard-swap') ? n.closest('.msg') || n : n;
      const msg = at.closest?.('.msg') || (at.nextElementSibling?.matches?.('.msg') ? at.nextElementSibling : null);
      const a = at.getBoundingClientRect(), b = msg && msg !== at ? msg.getBoundingClientRect() : null;
      if (!a.height) return; // a line not drawn is not counted (as before)
      const top = b?.height ? Math.min(a.top, b.top) : a.top, bottom = b?.height ? Math.max(a.bottom, b.bottom) : a.bottom;
      add(at, 'needs', undefined, { top, bottom, height: bottom - top });
    });
    if (w && c.jumpFor === w.thread && !Number.isNaN(c.jumpSince ?? NaN)) {
      // Issue 2711: the owner's latest message the thread shows (one sent since it opened, or one the list row has not
      // caught up with) is the floor too: only replies after it can be New.
      const own = Math.max(c.jumpSince, ...[...nb.querySelectorAll('[data-morph-key^="u"]')].map(n => +n.dataset.morphKey.replace(/^uw?/, '')).filter(isFinite));
      nb.querySelectorAll('.msg.a[data-morph-key^="a"]').forEach(n => {
        const key = n.dataset.morphKey, at = +key.slice(1);
        // the message under an amber line counts once, as amber
        if (at > own && !c.jumpSeen.has(key) && !n.previousElementSibling?.matches?.('[data-needs-line]') && !n.querySelector('.ch-rcard[data-needs-line]')) add(n, 'new', key);
      });
    }
    return out;
  }
  // amber first, then the nearest one in that direction
  function jumpTarget(list, dir) {
    const pick = list.filter(m => m.kind === 'needs').length ? list.filter(m => m.kind === 'needs') : list;
    return pick.reduce((b, m) => !b || (dir === 'up' ? m.y > b.y : m.y < b.y) ? m : b, null);
  }
  function jumpLabel(dir, list) {
    const nn = list.filter(m => m.kind === 'needs').length, ng = list.length - nn;
    return `<span class="ch-jump-arr" aria-hidden="true">${dir === 'up' ? '↑' : '↓'}</span>${nn ? `<span class="ch-jump-k"><i class="ch-chan-dot" aria-hidden="true"></i>${nn} Needs you</span>` : ''}${ng ? `<span class="ch-jump-k"><i class="ch-chan-dot new" aria-hidden="true"></i>${ng} New</span>` : ''}`;
  }
  // Issue 2248: the thread's ↓ pill and ↓ Latest sit just above the message box whatever its height: the box's top edge,
  // measured from the thread's bottom, is --ch-over-compose (chats.css, chat-power.css), re-measured as the draft grows.
  const composeSeen = typeof WeakSet === 'function' ? new WeakSet() : null;
  function overCompose(el) {
    const th = el?.querySelector?.('.ch-thread'), f = th?.querySelector(':scope > .ch-compose');
    if (!f) return;
    const t = th.getBoundingClientRect(), r = f.getBoundingClientRect();
    const v = t.height && r.height ? `${Math.round(t.bottom - r.top + 12)}px` : '';
    if (th.style.getPropertyValue('--ch-over-compose') !== v) { if (v) th.style.setProperty('--ch-over-compose', v); else th.style.removeProperty('--ch-over-compose'); }
    if (!composeSeen || composeSeen.has(f) || typeof ResizeObserver !== 'function') return;
    composeSeen.add(f);
    const ro = new ResizeObserver(() => { if (!f.isConnected) { ro.disconnect(); return; } paintJump(el, el.querySelector('.ch-msgs')); });
    ro.observe(f);
  }
  // Placed with no transition on the pills and ↓ Latest: a moving one reads its old place (reduced motion still gives
  // every element a .01ms transition), so a pill stacked by a stale box sat on ↓ Latest after the draft shrank (issue 2248).
  function paintJump(el, nb) {
    // Only a pill on screen can slide; a hidden one gets no style writes on every repaint (wizard-ux issue 2331).
    const still = [...(el?.querySelectorAll?.('[data-chjump], [data-chlatest]') || [])].filter(n => !n.hidden);
    for (const n of still) n.style.setProperty('transition', 'none');
    try { paintJumpNow(el, nb); } finally { for (const n of still) { void n.offsetHeight; n.style.removeProperty('transition'); } }
  }
  function paintJumpNow(el, nb) {
    overCompose(el);
    liftLatest(el);
    const wid = el?.dataset.chats, up = el?.querySelector('[data-chjump="up"]'), dn = el?.querySelector('[data-chjump="down"]');
    const feed = jumpFeed(nb);
    if (!wid || !nb || (!up && !dn) || !(feed ? nb.isConnected && nb.clientHeight > 0 : threadOnScreen(nb))) return;
    const band = jumpBand(nb), m = jumpMarks(wid, nb, band);
    // ↓ Latest already covers a marker that its jump to the end would bring on screen.
    const latest = el.querySelector('[data-chlatest]'), sc = band.sc;
    const end = (sc === nb ? nb.getBoundingClientRect().top : 0) - sc.scrollTop + sc.scrollHeight;
    const covered = latest && !latest.hidden && m.down.every(x => end - x.y <= band.bottom - band.top);
    const set = (b, dir, list) => {
      if (!b) return;
      const show = !!list.length && !(dir === 'down' && covered), html = show ? jumpLabel(dir, list) : '';
      if (b.dataset.sig !== html || (html && !b.firstChild)) { b.innerHTML = html; b.dataset.sig = html; }
      if (b.hidden === show) b.hidden = !show; // shown first: a hidden pill has no offsetParent to place it by (issue 1440)
      if (show) {
        const n = list.filter(x => x.kind === 'needs').length, g = list.length - n;
        b.setAttribute('aria-label', `Jump ${dir} to ${[n ? `${n} Needs you` : '', g ? `${g} new ${g === 1 ? 'reply' : 'replies'}` : ''].filter(Boolean).join(' and ')}`);
        // the top pill sits just under the header (fixed on the phone's document scroll, else inside the thread)
        if (dir === 'up') { const p = b.offsetParent; b.style.top = `${Math.round(band.top + 8 - (p ? p.getBoundingClientRect().top : 0))}px`; }
      }
      // a feed's ↓ pill sits just above its message box (the scroller's bottom edge)
      if (dir === 'down' && feed) { const p = b.offsetParent; b.style.bottom = show && p ? `${Math.round(p.getBoundingClientRect().bottom - band.bottom + 12)}px` : ''; }
      else if (dir === 'down') jumpStack(b, show && latest && !latest.hidden ? latest : null);
    };
    set(up, 'up', m.up); set(dn, 'down', m.down);
  }
  // Issue 1380: the thread's own Mark done · Snooze · Archive buttons, on screen (both bottom controls keep off them).
  const actBoxes = el => [...(el?.querySelectorAll('.ch-tacts > button') || [])].map(n => n.getBoundingClientRect()).filter(r => r.width && r.height);
  const meets = (r, o, g) => !(r.left >= o.right + g || r.right <= o.left - g || r.bottom <= o.top - g || r.top >= o.bottom + g);
  // ↓ Latest in the AI apps column sits in the thread's flow just above the composer, over the sticky action row's band:
  // when it would cover one of those buttons it rises above the row (--ch-latest-lift, read by the layout's own rule).
  function liftLatest(el) {
    const l = el?.querySelector('[data-chlatest]'); if (!l) return;
    if (l.style.getPropertyValue('--ch-latest-lift')) l.style.removeProperty('--ch-latest-lift');
    if (l.hidden) return;
    const r = l.getBoundingClientRect(), hit = actBoxes(el).filter(o => meets(r, o, 0));
    if (r.height && hit.length) l.style.setProperty('--ch-latest-lift', `${Math.ceil(r.bottom - Math.min(...actBoxes(el).map(o => o.top)) + 8)}px`);
  }
  // Issue 1380: the ↓ pill never sits on ↓ Latest (a narrow column, or the phone's shared bottom row) or on the thread's
  // action row (Mark done beside a wide column's centre): it goes above whichever it would touch.
  function jumpStack(b, latest) {
    if (b.style.bottom) b.style.bottom = '';
    if (b.hidden) return;
    const keep = [...(latest ? [latest.getBoundingClientRect()] : []), ...actBoxes(b.closest('[data-chats]') || b.parentElement)].filter(o => o.width && o.height);
    for (let i = 0; i < 4; i++) {
      const r = b.getBoundingClientRect(), o = r.height && keep.find(x => meets(r, x, latest && x === keep[0] ? 8 : 4));
      if (!o) return;
      b.style.bottom = `${Math.round((parseFloat(getComputedStyle(b).bottom) || 0) + r.bottom - o.top + 8)}px`;
    }
  }
  // Issue 1380: with markers left above, the ↑ pill comes back at the top: land the target just under it, not behind it.
  function jumpLandGap(nb, m, t) {
    const above = [...m.up, ...m.down].some(x => x.n !== t.n && x.y < t.y) || [...nb.querySelectorAll('[data-needs-line], .ch-post[data-chmark="needs"]')].some(n => n !== t.n && n.getBoundingClientRect().top < t.y);
    if (!above) return 8;
    const up = nb.parentElement?.querySelector('[data-chjump="up"]'), h = up && !up.hidden ? up.getBoundingClientRect().height : 0;
    return 8 + (h || 32) + 8;
  }
  function jumpGo(wid, dir) {
    const el = elOf(wid), sc = !W[wid]?.thread ? el?.querySelector('.ch-list > .ch-scroll') : null, feed = !!sc?.querySelector(':scope > .ch-chan-feed');
    const nb = feed ? sc : el?.querySelector('.ch-msgs'); if (!nb) return false;
    const band = jumpBand(nb), m = jumpMarks(wid, nb, band), t = jumpTarget(m[dir === 'down' ? 'down' : 'up'], dir);
    if (!t) { paintJump(el, nb); return false; }
    vib(6);
    const c = ch(wid), gap = jumpLandGap(nb, m, t), off = t.n.getBoundingClientRect().top - band.top - gap;
    if (t.kind === 'new' && !feed) c.jumpSeen?.add(t.n.dataset.morphKey);
    // A feed holds its place (chanHold): the post landed on becomes it, and the scroll counts as the owner's own.
    if (feed) { const o = (W[owner(wid)] || W[wid])?.chan; if (o) o.at = { key: t.n.dataset.morphKey, y: gap, ...(t.n.dataset.chrow ? { row: t.n.dataset.chrow } : {}) }; chanUser(wid); }
    c.jumpTo = { n: t.n, until: Date.now() + 1500 }; // the pill counts it as reached on the tap's frame
    paintJump(el, nb);
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (typeof band.sc.scrollTo === 'function') band.sc.scrollTo({ top: band.sc.scrollTop + off, behavior: smooth ? 'smooth' : 'auto' });
    else t.n.scrollIntoView({ block: 'start' });
    return true;
  }
  // The open channel feed's pills follow every paint, place hold and scroll of the feed (issue 1440).
  function paintFeedJump(wid, sc) { if (sc?.querySelector?.(':scope > .ch-chan-feed')) paintJump(elOf(wid), sc); }
  function chanPrefs() {
    const st = typeof chanStore === 'function' ? chanStore() : null;
    if (st) return chanStorePrefs(st);
    let v = null; try { v = JSON.parse(localStorage.getItem(CHAN_PREFS_KEY) || 'null'); } catch (_) {}
    v = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const arch = v.archived && typeof v.archived === 'object' && !Array.isArray(v.archived) ? v.archived : {};
    return { sort: v.sort === 'za' ? 'za' : 'az', pins: Array.isArray(v.pins) ? [...new Set(v.pins.filter(x => typeof x === 'string'))] : [], archived: Object.fromEntries(Object.entries(arch).filter(([, t]) => typeof t === 'string')) };
  }
  const chanArchived = id => !!chanPrefs().archived[id];
  function setChanPrefs(p) { try { localStorage.setItem(CHAN_PREFS_KEY, JSON.stringify(p)); } catch (_) {} }
  return { canMarkDone, chanArchived, chanNeeds, chanPrefs, handledNow, jumpGo, jumpBand, jumpOpened, jumpPillsHtml, MARK_DONE_SVG, markDone, needsAsk, needsLand, needsShown, needsMark, needsReplied, paintFeedJump, paintJump, replyStd, setChanPrefs, bindLate: v => { if ('chanUser' in v) chanUser = v.chanUser; if ('PW' in v) PW = v.PW; if ('threadAct' in v) threadAct = v.threadAct; if ('sendChat' in v) sendChat = v.sendChat; } };
};
