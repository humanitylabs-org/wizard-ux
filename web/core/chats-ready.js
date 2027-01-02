/* Wizard UX core: Chats › list places kept on this device, and Activity's Ready and Needs you counts for the orb
 * badge, the desk marks and Home. Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.ready = function ({ actNeeds, actUnread, CH, chanAt, elOf, H, LIST_PLACE_KEY, LIST_PLACE_TTL, listPlace, listSig, LIVE, W }) {
  function readListPlaces() { try { return JSON.parse(localStorage.getItem(LIST_PLACE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function storeListPlace(wid) {
    const w = W[wid], c = CH[wid], el = elOf(wid), sc = el?.querySelector('.ch-list > .ch-scroll');
    // A list without layout (hidden, parked desk, mid-transition) reads 0: that is not where James is.
    if (!w || w.thread || !c || c.listPending || !sc || !sc.isConnected || !sc.clientHeight) return;
    const place = listPlace(el); if (!place) return;
    const all = readListPlaces(), now = Date.now();
    for (const k of Object.keys(all)) if (!(now - (all[k]?.at || 0) < LIST_PLACE_TTL)) delete all[k];
    all[wid] = { ...place, sig: listSig(w), at: now };
    try { localStorage.setItem(LIST_PLACE_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function storedListPlace(w) {
    const r = readListPlaces()[w.id];
    return r && Date.now() - (r.at || 0) < LIST_PLACE_TTL && r.sig === listSig(w) ? { top: r.top, rows: r.rows || [] } : null;
  }
  const listSaveT = {};
  function queueListPlace(wid) { clearTimeout(listSaveT[wid]); listSaveT[wid] = setTimeout(() => storeListPlace(wid), 200); }
  function flushListPlaces() { for (const wid of Object.keys(listSaveT)) { clearTimeout(listSaveT[wid]); delete listSaveT[wid]; } for (const el of H.root().querySelectorAll('[data-chats]')) storeListPlace(el.dataset.chats); }
  window.addEventListener('pagehide', flushListPlaces);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushListPlaces(); });
  /* Activity's Ready as one number for the orb badge, the desk marks and Home's Ready card (wizard-ux issue 1504): the
   * same rows and rule activityBody draws for the main list (needs you OR unread, never snoozed), so the badges can never
   * disagree with the list. Notifications set to Chats are added by the badge itself (WosBell.unreadCount). Null with
   * Channels off: the badges keep their unread tally there. */
  function activityReady(live) {
    const g = activityReadyGroups(live); if (!g) return null;
    // Unread chats count (humanitylabs-org/wizard-ux#2895, on for everyone): the one number is the distinct Inbox
    // chats that are unread (Chats' own unread rule: never a snoozed, working or read one, pinned or Needs you or
    // not); waiting tasks and read rows don't count. Chats alerts are added by the badge as before.
    // Only the chats Inbox draws (humanitylabs-org/wizard-ux#3366), as its title counts them: never inboxIds, which
    // also holds the chat behind a waiting task's row and a chat still Working in Sent.
    const drawn = window.WizCore.inboxRowsFacts?.()?.drawn;
    return window.WizChatsListModel.unreadThreads(drawn ? drawn(g.ready) : g.ready, actUnread);
  }
  function activityReadyRows(live) { return activityReadyGroups(live)?.ready || null; }
  // Once per repaint (live.js oneLook, issue 3459): every badge, Home and the Sent tab ask for these same groups.
  const once = (L, key, make) => { const seen = L?.look; if (!seen) return make(); if (!seen.has(key)) seen.set(key, make()); return seen.get(key); };
  function activityReadyGroups(live) { const L = live || LIVE; return once(L, 'ready', () => readyGroupsNow(L)); }
  function readyGroupsNow(L) {
    const M = window.WizChatsListModel;
    if (!L?.ok || !M?.activityGroups) return null;
    // (the Chat view, humanitylabs-org/wizard-ux#3113: with its switch on the chat threads live in Chat, not Inbox)
    const chat = window.WizCore.chatTab?.on?.() ? window.WizCore.chatTab : null;
    const rows = (L.sessionsFor ? L.sessionsFor('') : L.unified()).filter(s => !s.hidden && !(chat && chat.hides(s)));
    // Inbox rows (wizard-ux issue 1779): the Inbox's own rule, plus the waiting background tasks.
    const ib = window.WizCore.inboxRowsFacts?.() || null;
    return M.activityGroups(L.workGroups(rows), { needs: actNeeds, unread: actUnread, at: chanAt }, { inbox: ib, place: inboxPlace(L), stay: chatStay });
  }
  /* The open chat stays put (Jan and Miguel, 11 Dec 2026: "for new users the disappearing first chat each time I prompt
   * it feels like something is broken"). A chat the owner opens from Inbox never leaves Inbox while it is open: it keeps
   * its row and its place (the list time it had when he opened it), with the working spinner while the agent runs,
   * instead of jumping to Sent › Working and back. It takes its normal place once he opens another chat (or a New chat)
   * in that window or closes Chats; stepping back to the list keeps it. The onboarding Meet chat stays in Inbox all
   * through setup (core/chat-onboarding.js listsChat). WizChatsListModel.activityGroups reads it as its `stay` fact. */
  // Only the main agent's list splits Inbox and Sent, so only its chats are held; a routed agent may hold a chat with
  // the same id (LIVE.sessionFor), which is never held by it (`agent` the window's agent, '' main).
  const STAY = new Map();   // Chats window id -> { id, at }
  const mainRow = s => !!s && !(LIVE?.ownerOf?.(s) || '');
  function chatStayOpen(wid, sid, agent = '') {
    const h = STAY.get(wid);
    if (h && h.id === sid && !agent) return;   // the same chat opened again keeps its first place
    STAY.delete(wid);
    if (!wid || !sid || sid === '__new__' || agent) return;
    try {
      const s = LIVE?.session?.(sid);
      if (mainRow(s) && !s.hidden && !s.archived && inboxIds().has(sid)) STAY.set(wid, { id: sid, at: chanAt(s) || 0 });
    } catch (_) {}
  }
  // Smart inbox on (humanitylabs-org/wizard-ux#2818, James's rule from issues 1990 / 2123): a chat he replies to leaves
  // Inbox at once and waits in Sent › Working, so the open chat is not held there; only the onboarding Meet chat is.
  const smartOn = () => { try { return !!window.WizChatsListModel?.smartInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } };
  function chatStay(s) {
    if (!s || typeof s.id !== 'string' || !mainRow(s)) return false;
    if (!smartOn()) for (const [wid, h] of STAY) {
      if (!W[wid]) { STAY.delete(wid); continue; }   // Chats closed: it takes its normal place
      if (h.id === s.id) return s.archived || (window.WizChatsListModel?.deferred ? window.WizChatsListModel.deferred(s) : s.deferred) ? false : h.at || true;   // (the effective snooze: a reply wakes it)
    }
    try { if (window.WosChatOnboarding?.listsChat?.(s.id)) return true; } catch (_) {}
    return false;
  }
  window.WizCore.chatStay = chatStay;
  window.WizCore.chatStayOpen = chatStayOpen;
  /* Inbox or Sent (wizard-ux issue 1829): Inbox keeps threads until archived, so the list model's placeOf decides where
   * each thread is from the box's Sent log (which thread he sent into, how that ended), the quiet-reply mark and the
   * graceful-restart hold. */
  function inboxPlace(live) {
    const L = live || LIVE, M = window.WizChatsListModel;
    if (!M?.sentIndex) return null;
    const st = L?.sentLog?.state?.();
    // Smart inbox (wizard-ux issue 1883, switch wizard/smart-inbox): placeOf's smart rule (only what blocks him is Inbox).
    let smart = false; try { smart = !!M.smartInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) {}
    return { sent: M.sentIndex(st?.ok ? st.rows : []), quiet: s => !!L?.quietReply?.(s), held: s => !!globalThis.WizReach?.restartHeld?.(s), ...(window.WizCore.backgroundLists?.facts?.() || {}), ...(smart ? { smart, answers: (() => { try { return !!M.answersInboxOn?.(document.documentElement.dataset.tweaks); } catch (_) { return false; } })(), pinned: s => s?.hermesPinned === true || s?.pinned === true || !!window.WosChatPins?.has?.(s?.id), vote: s => window.WizCore.attentionVotes?.placeVote?.(s) || '', learned: (s, last) => window.WizCore.attentionVotes?.learned?.(s, last) || '', kept: s => window.WizCore.attentionVotes?.keptVote?.(s) || '', started: s => !!window.WizCore.projectStarted?.(s), recap: s => !!window.WizCore.projectRecap?.(s), aged: s => autoArchived(s, L) } : {}) }; // pinned: issue 1927; vote: issue 2182; learned: issue 2340; kept: issue 2377; started, recap: issue 3349
  }
  /* Auto-archive after, with Smart inbox on (humanitylabs-org/wizard-ux#3395): whether a finished chat is in Archived for
   * its age alone (the rule: WizChatsListModel.autoArchived). Inbox, Sent, the Archived lists, the place words and the
   * row actions all ask this one. False for every chat while Smart inbox is off. The place facts are read once per task. */
  let agedFacts = null;
  function autoArchived(s, live) {
    const L = live || LIVE, M = window.WizChatsListModel;
    if (!s || s.archived || !smartOn() || !M?.autoArchived || !L?.inArchive?.(s)) return false;
    if (!agedFacts) { agedFacts = { place: inboxPlace(L), pin: window.WizCore.inboxRowsFacts?.()?.pin, ranked: new Set(window.WizCore.attentionTriage?.active?.() ? window.WizCore.attentionTriage.listedIds() : []) }; queueMicrotask(() => { agedFacts = null; }); }
    const { place, pin, ranked } = agedFacts;
    if (!place) return false;
    return M.autoArchived(s, place.sent.get(s.id), { ...place, old: x => L.inArchive(x), needs: actNeeds, state: x => (L.handled?.(x) ? '' : x.attention?.state),
      keeps: x => !!L.markedUnread?.(x) || Number(pin?.(x)) > 0 || ranked.has(x.id) || !!chatStay(x) });
  }
  window.WizCore.autoArchived = s => autoArchived(s);
  /* What the Inbox shows right now: its thread ids plus, with Inbox rows, the waiting background tasks (thread and record
   * ids). The Sent tab leaves those out (WizChatsListModel.sentShown), so the two lists can't disagree. */
  function inboxIds(live) { const L = live || LIVE; return new Set(once(L, 'inboxIds', () => inboxIdsNow(L))); }
  function inboxIdsNow(L) {
    const g = activityReadyGroups(L);
    // Its Working rows too (issue 1810: a running thread no Sent row names is in Inbox › Working), never a held send.
    const out = new Set([...(g?.ready || []), ...(g?.working || []).filter(s => !globalThis.WizReach?.restartHeld?.(s))].map(s => s.id));
    // The same waiting records the Inbox draws (issue 1928: not one whose thread is archived, snoozed or a check).
    const ib = window.WizCore.inboxRowsFacts?.();
    if (ib) for (const r of (ib.recs ? ib.recs(((L?.sessionsFor ? L.sessionsFor('') : L?.unified?.()) || []).filter(s => !s.hidden)) : L?.agentInbox?.needs?.('hermes')) || []) { if (r?.id) out.add(r.id); if (r?.thread) out.add(r.thread); }
    // Attention triage (wizard-ux issue 2195, switch wizard/attention-triage): the box's ranked threads are Inbox, so
    // Sent leaves them out; a thread the box put in the quiet feed is not Inbox.
    const T = window.WizCore.attentionTriage;
    if (T?.active?.()) {
      const ranked = new Set(T.listedIds());
      for (const id of T.feedIds()) if (!ranked.has(id) && !window.WizCore.backgroundLists?.holds?.(L?.session?.(id))) out.delete(id);
      for (const id of ranked) { const s = L?.session?.(id); if (s && !s.archived && !s.hidden) out.add(id); }
    }
    return out;
  }
  /* Home's "N need you" and its Needs you · Unread card (wizard-ux issue 1517): with Channels on, the same split as
   * Activity's Ready (amber = actNeeds, the rest green), so an amber thread already opened still counts as needing you.
   * Null with Channels off: Home keeps LIVE.groups(). */
  function activityHome(live) {
    const r = activityReadyRows(live); if (!r) return null;
    return { needs: r.filter(actNeeds), ready: r.filter(s => !actNeeds(s)) };
  }
  /* Inbox keeps every row until it is archived (Inbox rows, wizard-ux issue 1779, and Inbox until archived, issue 1810,
   * both on for everyone): Ready, its count and the badges are the Inbox, and a thread is in Inbox or in Sent, never both
   * (issue 1829). */
  window.WizCore.inboxPlace = inboxPlace;
  /* Whether Smart inbox's own rule keeps this finished chat in Inbox (humanitylabs-org/wizard-ux#3286): the rule
   * activityGroups places it by, asked for one chat. live.js quietReply reads it, so a chat Inbox shows for a new reply
   * can't be drawn read (never by his own Send to inbox, issue 3383: that changes no read state). Never through inboxIds, which asks for unread itself. The place facts are read once per task. */
  let placeNow = null;
  window.WizCore.inboxHolds = s => {
    const T = window.WizCore.attentionTriage;
    if (T?.active?.()) { if (T.listedIds().includes(s.id)) return true; if (T.feedIds().includes(s.id)) return false; }
    if (!placeNow) { placeNow = inboxPlace(); queueMicrotask(() => { placeNow = null; }); }
    return !!placeNow?.smart && window.WizChatsListModel.placeOf(s, placeNow.sent.get(s.id), { ...placeNow, needs: actNeeds, placed: undefined }) === 'inbox';
  };
  window.WizCore.inboxIds = inboxIds;
  // A thread can move between Inbox and Sent with no session change (the Sent log landing, a send's outcome): layouts
  // that draw their own Inbox (the AI apps sidebar re-reads on a Chats paint) are told once whenever Inbox's ids change.
  let placeSig = '';
  try {
    LIVE?.onChange?.(() => {
      const ids = inboxIds(), sig = ids ? [...ids].sort().join('\n') : '';
      if (sig === placeSig) return; const had = placeSig; placeSig = sig;
      if (had || sig) window.WosSkinHost?.rendered?.('list', null);
    });
  } catch (_) {}
  window.WizCore.activityReady = activityReady;
  window.WizCore.activityHome = activityHome;
  /* Activity with Channels on (wizard-ux issue 1336; James, 12 Nov 2026: "I'm not really going to archive threads
   * anymore"): a short what-needs-me list. Working as today; Ready holds amber (waiting on the owner, until addressed)
   * and green (finished, unread, until opened) mixed in the one sort; Recent is everything else, newest first, about a
   * week back, then Show older within the live window; Snoozed and Archived fold at the very bottom. The one sort menu
   * sits on Ready (Newest first, Oldest first, Needs you first), stored as Chats' own Ready order. */
  return { inboxPlace, listSaveT, queueListPlace, storedListPlace };
};
