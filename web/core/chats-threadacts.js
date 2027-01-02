/* Wizard UX core: Chats › thread actions: Snooze / Archive on a thread (settled or still working) and the shared action icons.
 * Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
/* One Stop (wizard-os issue 1381, on for everyone, switch wizard/one-stop removed): while an open chat runs (its run,
 * or a follow-up watcher keeping it Working), the row under the last reply drops its Stop (Stop watching) and the red
 * square in the message box is the one Stop. It stops the run and the watcher (chats-threadpaint.js, chats-bind.js). */
/* Open chat header like the Chats title bar (wizard-ux issue 2330, on for everyone since James's yes, 4 Dec 2026; he
 * picked option A, 2 Dec 2026): the header has no coloured status tile and shows the chat's status the way its row
 * does, right after the title: the spinner while it works, the amber dot and Needs you (Your call for a check) while it
 * waits on the owner, nothing otherwise. Its title bar look is in core/chats-title-bar.css. */
// m: 'working' | 'waiting' (humanitylabs-org/wizard-ux#3278, on for everyone) | 'needs' | 'check' | '' (the row's mark, chats-inboxrows.js ibMark, for an open chat)
window.WizCore.headMarkHtml = m => m === 'working' ? '<span class="ch-head-mk"><i class="ch-spin" role="img" aria-label="Working"></i></span>'
  : m === 'waiting' ? `<span class="ch-head-mk">${window.WizCore.waitMarkHtml}</span>`
  : m === 'needs' || m === 'check' ? `<span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot" aria-hidden="true"></i>${m === 'check' ? 'Your call' : 'Needs you'}</span>` : '';
/* Chat actions that fit the moment (wizard-ux issue 2719, on for everyone since Robert's own yes, 14 Dec 2026,
 * humanitylabs-org/wizard-ux#2719; switch wizard/context-chat-actions removed). A chat whose work is still
 * underway and owes a result (its run, a background helper, or an active follow-up watcher) is never offered
 * Mark done (it tells the agent the ask is done): its Archive reads "Archive for now", archives without the
 * "Archive anyway?" stop and never cancels the work, and the result brings the chat back (live.js archive
 * { forNow }). The attention vote follows the conversation: none while the work is underway (it belongs on the
 * result), and no Didn't need me on a reply that answers a question he asked. */
window.WizCore.contextActions = (() => {
  const watching = s => s?.followUp?.active === true && Number(s.followUp.count) > 0;
  // Work underway with a result to come (the list's own Working rule, plus a watcher that waits on him meanwhile).
  function underway(s) {
    if (!s || s.archived || ['waiting_for_approval', 'unknown'].includes(s.status)) return false;
    try { if (globalThis.WizChatsListModel?.isListWorking?.(s)) return true; } catch (_) {}
    return watching(s);
  }
  // A direct question: a "?" in his words (links set aside), or words that open like one ("What time…", "Is it…").
  // A polite request ("Can you book…") without a "?" is a request, not a question.
  const OPENS = /^(?:what|what's|whats|when|where|who|whom|whose|why|how|which|is|are|was|were|does|did)\b/i;
  function asked(text) {
    const t = String(text ?? '').replace(/\bhttps?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim();
    return !!t && (/\?/.test(t) || OPENS.test(t.replace(/^[^\p{L}]+/u, '')));
  }
  // The thread's last agent reply answers his own direct question (the turn he started, not an agent note's).
  function answered(turns) {
    const tn = Array.isArray(turns) && turns.length ? turns[turns.length - 1] : null;
    return !!tn?.u && !tn.note && typeof tn.u.text === 'string' && asked(tn.u.text);
  }
  return { underway, asked, answered };
})();
/* Attention votes (wizard-ux issue 2112, on for everyone since James's yes, 1 Dec 2026; the Service half is
 * wizard-agent-service issue 746). James, 29 Nov 2026: "this didn't need my attention" in Inbox and "this did need my
 * attention" in Sent, "not an action like archive, its more of a thumbs up thumbs down", "no second tap". One quiet text
 * button under an idle thread's last agent message: Didn't need me while the lists put it in Inbox, Should've notified me
 * while they put it in Sent (WizChatsListModel.placeOf through WizCore.inboxPlace; Smart inbox off = Inbox). One tap is
 * ✓ Noted, a second takes it back. It only ever calls /wizard/v1/attention-votes/<thread>: never LIVE, a session PATCH or
 * the outbox, so archived, attention, Ready, the Inbox/Sent place, read state, counts and runs cannot move. The vote is
 * the Service's (GET on open), so every device shows ✓ Noted for the same agent turn; a new turn starts fresh.
 * The vote moves the thread (wizard-ux issue 2182; James, 30 Nov 2026: "When I mark a thread didn't need
 * me, it should automatically move it. Likewise, when I mark a thread needed me ... it should move it to the inbox"):
 * with Smart inbox on, placeVote(s) gives the lists (WizChatsListModel.placeOf's `vote` fact, from inboxPlace) Sent for
 * a Didn't need me and Inbox for a Should've notified me while the voted turn is still the thread's last agent reply
 * (no agent reply newer than the vote: the archive hold's own test). Every thread's newest vote comes from the box's
 * GET /wizard/v1/attention-votes (wizard-agent-service, read every 15 s while the lists ask, like the Sent log), this
 * device's own tap at once; a box without that route still moves what this device voted or opened. The words after the
 * tap say where it went (✓ Moved to Sent / Inbox) from the vote itself, never from the tab it is in now. Nothing else is
 * written: the stored attention state, archive, snooze, read state and Ready stay as they were. */
window.WizCore.attentionVotes = (() => {
  const PATH = '/wizard/v1/attention-votes/', FRESH_MS = 30e3, ERR_MS = 3000, LIST_MS = 15e3;
  const LABEL = { not_needed: 'Didn’t need me', needed: 'Should’ve notified me' };
  // Issue 2182's words after the tap; the chip's check icon stands in for the ✓ (wizard-ux issue 2183).
  const MOVED = { not_needed: 'Moved to Sent', needed: 'Moved to Inbox' };
  /* The chip's icons (wizard-ux issue 2183): crossed-out bell for Didn't need me, ringing bell for Should've notified me,
   * a check once voted. All three are drawn; core/attention-votes.css shows the one that fits the button's data-chvote / .noted, so the
   * in-place repaint (paint) only flips attributes and the label's text. */
  const ICON = '<svg class="ch-avote-ic ic-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.2A6 6 0 0 1 18 11v4"/><path d="M6 11v5l-1.5 2H16"/><path d="M10 20.5a2 2 0 0 0 4 0"/><path d="M3 3l18 18"/></svg>'
    + '<svg class="ch-avote-ic ic-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/><path d="M3 8.5a8 8 0 0 1 2.2-4M21 8.5a8 8 0 0 0-2.2-4"/></svg>'
    + '<svg class="ch-avote-ic ic-ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17 19 7"/></svg>';
  const smartOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(/\s+/).includes('wizard/smart-inbox'); } catch (_) { return false; } };
  const tell = () => { try { window.WizLive?.emit?.(); } catch (_) {} }; // the lists re-place every thread
  const DESC = ', tells Wizard to learn from this';
  const TURN = /^[A-Za-z0-9._:-]{1,128}$/; // the Service's turn id rule (wizard-agent-service issue 746)
  /* Attention triage (wizard-ux issue 2195, switch wizard/attention-triage): the votes are its learning. There Didn't
   * need me moves the chat to the quiet feed and Should've notified me into the top 3 (the box re-ranks on the vote; the
   * list is read again once it is saved). */
  const triageOn = () => { try { return !!window.WizCore?.attentionTriage?.on?.(); } catch (_) { return false; } };
  // On for everyone (issue 2112's switch is gone); kept so callers that ask still get an answer.
  const on = () => true;
  const MOVED_TRIAGE = { not_needed: 'Moved to the feed', needed: 'Moved to your top 3' };
  // thread -> { at, read, votes: Map(turn -> vote), when: Map(turn -> the box's vote time, ms), busy: Set(turn),
  //   err: Map(turn -> until), mine: Map(turn -> { vote, seq }) }
  // `mine` is this device's own taps by sequence number: a read that started before a tap can't undo it when it lands.
  const T = new Map();
  let SEQ = 0;
  // Issue 2340: thread -> { title, said } from the box's vote list, and a version the learning's cache follows.
  const META = new Map();
  let VER = 0;
  const of = sid => { let t = T.get(sid); if (!t) { T.set(sid, t = { at: 0, read: null, votes: new Map(), when: new Map(), busy: new Set(), err: new Map(), mine: new Map() }); if (T.size > 500) T.delete(T.keys().next().value); } return t; };
  const atOf = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  // The vote's time from the box; a vote saved without one (a box older than wizard-agent-service issue 746's `at`) is
  // dated by its turn when the turn is a time (at:<ms>), so it still holds until the agent writes after that turn.
  const voteAt = (v, turn) => atOf(v?.at) || atOf(/^at:([0-9.]+)$/.exec(String(turn))?.[1]);
  // One read's answer for a thread (turn -> { vote, at }), with this device's taps made after the read started on top.
  function settle(t, got, seq) {
    const votes = new Map(), when = new Map();
    for (const [turn, v] of got) { votes.set(turn, v.vote); when.set(turn, v.at); }
    // A tap made after this read started (on its way, or saved since) keeps this device's answer over the older read.
    for (const [turn, m] of t.mine) { if (m.seq < seq && !t.busy.has(turn)) continue; if (m.vote) { votes.set(turn, m.vote); when.set(turn, t.when.get(turn) ?? Infinity); } else { votes.delete(turn); when.delete(turn); } }
    const same = votes.size === t.votes.size && [...votes].every(([k, v]) => t.votes.get(k) === v);
    t.votes = votes; t.when = when;
    if (!same) VER++; // issue 2340: the learning reads every thread's votes again
    return !same;
  }
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // A routed agent's thread names its agent (?agent=), the way the Service scopes it; the main agent's names none.
  const agentOf = sid => { try { const a = String(window.WizLive?.agentOf?.(sid) || ''); return a === 'hermes' ? '' : a; } catch (_) { return ''; } };
  const url = (sid, turn) => { const q = [turn ? `turn=${encodeURIComponent(turn)}` : '', agentOf(sid) ? `agent=${encodeURIComponent(agentOf(sid))}` : ''].filter(Boolean).join('&'); return PATH + encodeURIComponent(sid) + (q ? '?' + q : ''); };
  // The last agent turn's id: the agent message's own id, else its time. '' when the thread doesn't end on an agent message.
  function turnOf(turns) {
    const tn = Array.isArray(turns) && turns.length ? turns[turns.length - 1] : null;
    if (!tn) return ''; // a steer sent mid-run is drawn above the final answer, so it never ends the thread
    const a = tn.a;
    let id = '';
    if (a && !a.failed && a.final !== false) id = a.id != null && TURN.test(String(a.id)) ? String(a.id) : Number.isFinite(a.at) ? `at:${a.at}` : '';
    else if (!a && tn.media?.length && Number.isFinite(tn.mediaAt)) id = `at:${tn.mediaAt}`;
    return TURN.test(id) ? id : '';
  }
  // Where the lists put the thread right now: the Inbox's own ids with Smart inbox on, else Inbox (no triage then).
  function placeOf(s) {
    try {
      const W = window.WizCore, M = window.WizChatsListModel, p = W.inboxPlace?.();
      // Attention triage: in the ranked list (Inbox) or not (the feed).
      if (W.attentionTriage?.active?.() && !s.archived && !s.deferred) return W.inboxIds?.()?.has(s.id) ? 'inbox' : 'sent';
      if (!p?.smart) return 'inbox';
      if (W.inboxIds?.()?.has(s.id)) return 'inbox';
      // Archived or snoozed threads are in no tab: the rule itself says where it would be.
      if ((s.archived || s.deferred || W.autoArchived?.(s)) && M?.placeOf) return M.placeOf(s, p.sent?.get?.(s.id), { needs: x => x?.attention?.state === 'needs_you', smart: true, answers: p.answers === true, pinned: p.pinned, vote: p.vote, learned: p.learned, kept: p.kept }) === 'inbox' ? 'inbox' : 'sent';
      return 'sent';
    } catch (_) { return 'inbox'; }
  }
  const voteFor = place => (place === 'sent' ? 'needed' : 'not_needed');
  function read(sid, force) {
    const t = of(sid);
    if (!sid || t.read || typeof window.fetch !== 'function' || (!force && t.at && Date.now() - t.at < FRESH_MS)) return t.read;
    t.at = Date.now();
    const seq = ++SEQ;
    t.read = window.fetch(url(sid), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : r.status === 404 ? { votes: [] } : null)).then(d => {
        const list = Array.isArray(d) ? d : Array.isArray(d?.votes) ? d.votes : null;
        if (!list) return;
        const got = new Map();
        for (const v of list) { const turn = v?.turn ?? v?.turn_id, vote = v?.vote; if (turn != null && LABEL[vote]) got.set(String(turn), { vote, at: voteAt(v, turn) }); }
        if (settle(t, got, seq) && smartOn()) tell();
      }, () => {}).finally(() => { t.read = null; t.at = Date.now(); paint(sid); });
    return t.read;
  }
  /* Every thread's newest vote (issue 2182): GET /wizard/v1/attention-votes, every LIST_MS while the lists ask. A box
   * without the route (404/405) is `gone`: votes this device made or read on open still move their threads. */
  const LS = { at: 0, busy: null, gone: false };
  function readList(force) {
    if (LS.busy || typeof window.fetch !== 'function' || (!force && (LS.gone || Date.now() - LS.at < LIST_MS))) return LS.busy;
    LS.at = Date.now();
    const seq = ++SEQ;
    LS.busy = window.fetch(PATH.slice(0, -1), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(r => { if (r.status === 404 || r.status === 405) { LS.gone = true; return null; } return r.ok ? r.json() : null; }).then(d => {
        const list = Array.isArray(d?.votes) ? d.votes : null;
        if (!list) return;
        LS.gone = false;
        const by = new Map();
        for (const v of list) {
          const sid = typeof v?.thread_id === 'string' ? v.thread_id : '', turn = v?.turn ?? v?.turn_id;
          if (!sid || turn == null || !LABEL[v?.vote] || by.has(sid)) continue;
          if (String(v.agent || '') !== agentOf(sid)) continue; // another agent's thread of the same id
          by.set(sid, new Map([[String(turn), { vote: v.vote, at: voteAt(v, turn) }]]));
          // Issue 2340: what the voted thread was (the box's title and his words in it), for the learning below; issue
          // 2524: and the reply he voted on (the status line's ask when he voted).
          const meta = { agent: String(v.agent || ''), title: typeof v.title === 'string' ? v.title : '', said: typeof v.said === 'string' ? v.said : '', ask: typeof v.ask === 'string' ? v.ask : '' };
          const had = META.get(sid); if (!had || had.agent !== meta.agent || had.title !== meta.title || had.said !== meta.said || had.ask !== meta.ask) { META.set(sid, meta); if (META.size > 600) META.delete(META.keys().next().value); VER++; }
        }
        let moved = false;
        // A thread the box lists gets its newest vote; one it no longer lists (taken back anywhere) gets none.
        for (const sid of new Set([...T.keys(), ...by.keys()])) {
          const t = of(sid); if (t.read) continue; // its own read is on its way and answers in full
          if (settle(t, by.get(sid) || new Map(), seq)) { moved = true; paint(sid); }
        }
        if (moved) tell();
      }, () => {}).finally(() => { LS.busy = null; });
    return LS.busy;
  }
  // When the thread's agent last wrote, in ms (the list row's last reply; else its preview when that is the agent's).
  const ms = v => { if (typeof v === 'number') return v > 1e12 ? v : v * 1000; const n = Date.parse(v ?? ''); return Number.isFinite(n) ? n : 0; };
  const agentAt = s => ms(s?.lastAssistantAt) || (s?.previewRole === 'assistant' ? ms(s?.previewAt) : 0);
  /* Where the thread's vote puts it (issue 2182): 'sent' (Didn't need me), 'inbox' (Should've notified me), or '' when
   * there is none, Smart inbox is off, or the agent replied after the vote (a new turn: the rule decides). */
  function placeVote(s) {
    if (!s?.id || !smartOn()) return '';
    void readList(false);
    const t = T.get(s.id); if (!t?.votes.size) return '';
    let best = null, at = -1;
    for (const [turn, vote] of t.votes) { const w = t.when.get(turn) ?? Infinity; if (w > at) { at = w; best = vote; } }
    if (!best || agentAt(s) > at) return '';
    return best === 'not_needed' ? 'sent' : 'inbox';
  }
  /* His own vote on this thread that holds over later replies (wizard-ux issue 2377): 'sent' (Didn't need me), 'inbox'
   * (Should've notified me) or ''. Unlike placeVote it does not lapse when the agent writes again; the Smart inbox rule
   * reads it only for a result he wants (a routed agent's reply, a transcription result: WizChatsListModel's `kept` fact). */
  function keptVote(s) {
    if (!s?.id || !smartOn()) return '';
    void readList(false);
    const t = T.get(s.id); if (!t?.votes.size) return '';
    let best = null, at = -1;
    for (const [turn, vote] of t.votes) { const w = t.when.get(turn) ?? Infinity; if (w > at) { at = w; best = vote; } }
    return best === 'not_needed' ? 'sent' : best === 'needed' ? 'inbox' : '';
  }
  // When he last said Didn't need me on this thread, in ms (0: never, or his newest vote says otherwise): it takes back an
  // earlier Send to inbox (issue 3383).
  function votedOutAt(s) {
    if (keptVote(s) !== 'sent') return 0;
    return Math.max(0, ...[...T.get(s.id).votes.keys()].map(turn => T.get(s.id).when.get(turn) ?? Infinity));
  }
  /* Learned from his votes (wizard-ux issue 2340): where his votes on OTHER threads of the same kind put this one, for
   * the Smart inbox rule (WizChatsListModel.placeOf's `learned` fact, from inboxPlace; it asks only for a finished
   * done / fyi reply). Every thread's newest vote is an example (the box's list, this device's taps at once); what that
   * thread was comes from the box (title and his words when he voted, wizard-agent-service), else the shell's own list
   * row and Sent log. 'sent', 'inbox' or ''. */
  const learnCache = { key: '', votes: [], memo: new Map() };
  // The reply a list row shows (issue 2524): its status line's ask, else the agent's preview.
  const replyOf = r => String(r?.attention?.ask || (r?.previewRole === 'assistant' ? r?.preview || '' : ''));
  function learnVotes() {
    const sentState = (() => { try { return window.WizLive?.sentLog?.state?.(); } catch (_) { return null; } })();
    const sentRows = sentState?.ok && Array.isArray(sentState.rows) ? sentState.rows : [];
    const key = `${VER}|${sentRows.length}|${sentRows[0]?.id || ''}|${window.WizLive?.sessions?.length || 0}`;
    if (learnCache.key === key) return learnCache;
    const M = window.WizChatsListModel, said = new Map();
    // By agent and thread: a privately routed send names its agent (issue 2254), '' the main agent's.
    for (const r of sentRows) { const k = `${r?.agent || ''}\n${r?.thread}`; if (r?.thread && (Number(r.at) || 0) >= (said.get(k)?.at || 0)) said.set(k, { at: Number(r.at) || 0, text: r.text || '' }); }
    const votes = [];
    for (const [sid, t] of T) {
      if (!t.votes.size) continue;
      let best = null, at = -1;
      for (const [turn, v] of t.votes) { const w = t.when.get(turn) ?? Infinity; if (w > at) { at = w; best = v; } }
      if (!best || !M?.learnKind) continue;
      // The voted thread's agent: the box's list names it (a vote read on open is this id's own agent).
      const meta = META.get(sid) || {}, agent = typeof meta.agent === 'string' ? meta.agent : agentOf(sid);
      let row = null; try { row = window.WizLive?.sessionFor?.(sid, agent) || window.WizLive?.session?.(sid) || null; } catch (_) {}
      votes.push({ thread: sid, vote: best, kind: M.learnKind({ id: sid, agent, source: row?.source || '', said: meta.said || said.get(`${agent}\n${sid}`)?.text || '', title: meta.title || row?.title || '', reply: meta.ask || replyOf(row) }) });
    }
    learnCache.key = key; learnCache.votes = votes; learnCache.memo = new Map();
    return learnCache;
  }
  function learned(s, last) {
    if (!s?.id || !smartOn()) return '';
    const M = window.WizChatsListModel; if (!M?.learnedPlace) return '';
    void readList(false);
    const c = learnVotes(); if (!c.votes.length) return '';
    // The row's own agent (a main and a routed thread may share an id: WizLive.ownerOf reads the row, not the id).
    let agent = ''; try { agent = typeof window.WizLive?.ownerOf === 'function' ? String(window.WizLive.ownerOf(s) || '') : agentOf(s.id); } catch (_) { agent = agentOf(s.id); }
    if (agent === 'hermes') agent = '';
    const said = last?.text || '', reply = replyOf(s), mk = `${agent}\n${s.id}\n${s.title || ''}\n${said}\n${reply}`;
    if (c.memo.has(mk)) return c.memo.get(mk);
    const out = M.learnedPlace(M.learnKind({ id: s.id, agent, source: s.source || '', said, title: s.title || '', reply }), c.votes.filter(v => !(v.thread === s.id && v.kind.agent === agent)), '');
    if (c.memo.size > 2000) c.memo.clear();
    c.memo.set(mk, out);
    return out;
  }
  function inner(sid, turn, place) {
    const t = of(sid), noted = t.votes.has(turn), err = (t.err.get(turn) || 0) > Date.now();
    const vote = noted ? t.votes.get(turn) : voteFor(place);
    // Issue 2182: with Smart inbox on the tap moved it, and the words say where (from the vote, not the tab it is in now).
    const label = err ? 'Couldn’t save' : noted ? (triageOn() ? MOVED_TRIAGE[vote] : smartOn() ? MOVED[vote] : 'Noted') : LABEL[vote];
    return { noted, err, vote, label };
  }
  const did = (sid, turn) => 'avd-' + [...`${sid}\n${turn}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
  /* The vote for an idle thread whose last message is the agent's; '' otherwise. Since wizard-ux
   * issue 2183 it is a chip at the left end of the thread's actions row (core/chats-threadpaint.js puts it there), never a
   * line of its own: the button and its hidden description, both direct children of the row. */
  function html({ s, turns, working, pending } = {}) {
    if (!s?.id || working || pending) return '';
    const turn = turnOf(turns); if (!turn) return '';
    const CA = window.WizCore?.contextActions; // issue 2719: the vote follows the conversation
    if (CA?.underway(s)) return '';
    void read(s.id, false);
    const place = placeOf(s), st = inner(s.id, turn, place), d = did(s.id, turn);
    if (!st.noted && st.vote === 'not_needed' && CA?.answered(turns)) return '';
    return `<button type="button" class="ch-avote-b${st.noted ? ' noted' : ''}${st.err ? ' err' : ''}" data-part="attention-vote" data-morph-key="avote:${esc(turn)}" data-chvote="${esc(st.vote)}" data-chvote-sid="${esc(s.id)}" data-chvote-turn="${esc(turn)}" data-chvote-in="${place}" aria-pressed="${st.noted}" aria-describedby="${d}">${ICON}<span class="ch-avote-t">${esc(st.label)}</span></button><span class="ch-avote-d" id="${d}" hidden>${esc(DESC)}</span>`;
  }
  /* The row never wraps or scrolls sideways (wizard-ux issue 2183): when the chip's words would be cut, or the row
   * would overflow, the chip drops its icon first (.no-ic); only then may its words clip. Measured on the drawn row,
   * again when the row changes width (a phone turned, a window resized) and once the fonts are in. */
  const RO = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) fitRow(e.target); }) : null;
  const WATCHED = typeof WeakSet === 'function' ? new WeakSet() : null;
  // The words' laid-out width against their box, to the sub-pixel (an ellipsis shows for a fraction of a pixel too).
  function cut(t) {
    if (!t) return false;
    try { const r = document.createRange(); r.selectNodeContents(t); return r.getBoundingClientRect().width > t.getBoundingClientRect().width + 0.25; }
    catch (_) { return t.scrollWidth > t.clientWidth; }
  }
  function fitRow(row) {
    const b = row?.querySelector?.(':scope > .ch-avote-b'); if (!b) return;
    const t = b.querySelector('.ch-avote-t');
    if (b.classList.contains('no-ic')) b.classList.remove('no-ic'); // no same-value class write (wizard-ux issue 2331)
    if (row.scrollWidth > row.clientWidth + 1 || cut(t)) b.classList.add('no-ic');
  }
  function fit(root) {
    let rows = []; try { rows = [...(root || document).querySelectorAll('.ch-tacts.has-avote')]; } catch (_) { return; }
    for (const row of rows) { fitRow(row); if (RO && WATCHED && !WATCHED.has(row)) { WATCHED.add(row); RO.observe(row); } }
  }
  try { document.fonts?.ready?.then(() => fit(document)); document.fonts?.addEventListener?.('loadingdone', () => fit(document)); } catch (_) {} // a skin's font (Signal's mono) arrives late
  // Every copy on screen of one thread's footer repaints in place (no thread repaint, no scroll jump).
  function paint(sid) {
    let nodes = []; try { nodes = [...(document.querySelectorAll?.('[data-chvote-sid]') || [])]; } catch (_) {}
    // Issue 2182: the vote moves the thread, so an unvoted label follows where the lists put it now (a take-back after
    // a move reads Didn't need me again in Inbox, never the Sent words it was drawn with while moved).
    let place = ''; try { const s = window.WizLive?.session?.(sid); if (s) place = placeOf(s); } catch (_) {}
    for (const b of nodes) {
      if (b.dataset.chvoteSid !== sid) continue;
      if (place && b.dataset.chvoteIn !== place) b.dataset.chvoteIn = place; // same-value writes are DOM changes too (issue 2331)
      const st = inner(sid, b.dataset.chvoteTurn, b.dataset.chvoteIn);
      const t = b.querySelector?.('.ch-avote-t') || b; // the label only: the icons stay
      if (t.textContent !== st.label) t.textContent = st.label;
      if (b.getAttribute?.('aria-pressed') !== String(st.noted)) b.setAttribute('aria-pressed', String(st.noted)); if (b.dataset.chvote !== st.vote) b.dataset.chvote = st.vote;
      b.classList.toggle('noted', st.noted); b.classList.toggle('err', st.err);
      fitRow(b.parentElement); // new words: the icon may fit again, or have to go
    }
  }
  async function tap(btn) {
    const sid = btn?.dataset?.chvoteSid, turn = btn?.dataset?.chvoteTurn, place = btn?.dataset?.chvoteIn === 'sent' ? 'sent' : 'inbox';
    if (!sid || !turn) return false;
    const t = of(sid); if (t.busy.has(turn)) return true;
    const had = t.votes.has(turn) ? t.votes.get(turn) : null, vote = voteFor(place);
    t.busy.add(turn); t.err.delete(turn);
    const hadAt = t.when.get(turn);
    if (had) { t.votes.delete(turn); t.when.delete(turn); } else { t.votes.set(turn, vote); t.when.set(turn, Infinity); } // the box's time once saved
    VER++;
    t.mine.set(turn, { vote: had ? null : vote, seq: ++SEQ });
    paint(sid); if (smartOn()) tell(); // issue 2182: the lists move it on the tap
    let ok = false;
    try {
      // One key per tap: vote, take back, vote again within 10 s is three writes, never the write guard's copy of the first.
      const key = (() => { try { return crypto.randomUUID(); } catch (_) { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; } })();
      const r = had
        ? await window.fetch(url(sid, turn), { method: 'DELETE', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Idempotency-Key': key } })
        : await window.fetch(url(sid), { method: 'PUT', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ turn, vote, shown_in: place }) });
      ok = !!r?.ok || (had && r?.status === 404); // a vote already gone is taken back
      if (ok && !had) { let saved = 0; try { saved = atOf((await r.json())?.vote?.at); } catch (_) {} if (saved && t.votes.get(turn) === vote) t.when.set(turn, saved); }
    } catch (_) {}
    t.busy.delete(turn);
    // Issue 2182 (tester, desktop): a read that went out while this write was on its way answers with the box as it was
    // before the write, so only a read started after the write landed may overrule this tap: its sequence moves to now.
    { const m = t.mine.get(turn); if (m) m.seq = ++SEQ; }
    if (!ok) {
      if (had) { t.votes.set(turn, had); t.when.set(turn, hadAt ?? Infinity); } else { t.votes.delete(turn); t.when.delete(turn); }
      VER++;
      if (smartOn()) tell();
      t.mine.delete(turn); // the box still holds what it held: the next read is the truth again
      t.err.set(turn, Date.now() + ERR_MS);
      setTimeout(() => { if ((t.err.get(turn) || 0) <= Date.now()) { t.err.delete(turn); paint(sid); } }, ERR_MS + 20);
    }
    // Attention triage (issue 2195): the box re-ranked on the saved vote; read its list now so the chat moves.
    if (ok && triageOn()) { try { void Promise.resolve(window.WizCore.attentionTriage.read(false)).then(() => paint(sid)); } catch (_) {} }
    paint(sid);
    return true;
  }
  /* Whether a tap on this chip is a new Didn't need me that moves the thread out of Inbox (Smart inbox or Attention
   * triage on): the one vote that leaves the thread on the tap (wizard-ux issue 2246). A take-back, Should've notified
   * me, a save already on its way or a vote that moves nothing (Smart inbox off: Noted) stays in the thread. */
  function leaves(btn) {
    const sid = btn?.dataset?.chvoteSid, turn = btn?.dataset?.chvoteTurn;
    if (!sid || !turn || !(smartOn() || triageOn())) return false;
    const t = T.get(sid);
    if (t?.busy.has(turn) || t?.votes.has(turn)) return false;
    return voteFor(btn.dataset.chvoteIn === 'sent' ? 'sent' : 'inbox') === 'not_needed';
  }
  const voted = (sid, turn) => !!T.get(sid)?.votes.has(turn);
  return { on, html, tap, leaves, voted, read, readList, placeVote, keptVote, votedOutAt, learned, paint, fit, turnOf, placeOf, LABEL, MOVED, _state: T, _list: LS };
})();
window.WizCore.chatsParts.threadacts = function ({ isWorking, LIVE, WORKING_ST }) {
  /* Thread actions: Snooze / Archive on a settled thread with an answer (Close & file retired with Helm).
   * A durable follow-up adds an explicit Stop action; Archive becomes "Archive for now" and never cancels it. */
  const followUpActive = s => s?.followUp?.active === true && Number(s.followUp.count) > 0;
  const workingNow = s => isWorking(s) || !!globalThis.WizChatsListModel?.isListWorking?.(s);
  function threadActions(s, turns) {
    if (!s || LIVE.busy(s.id)) return [];
    const watching = followUpActive(s);
    // A watcher check really running (quiet, so its thread may stay archived): Stop watching is the only action.
    if (watching && (WORKING_ST.has(s.status) || ['waiting_for_approval', 'unknown'].includes(s.status))) return ['stop_watch'];
    // Restore only on a thread that really is archived (wizard-ux issue 2291). Since Inbox until archived (issue 1810)
    // age alone ("archive after") archives nothing: Inbox and Sent keep an old thread until he archives it, so an old
    // thread offered Restore and no Archive here while Sent still listed it, and he had no way to get it out.
    // (Smart inbox's auto-archive does put it in Archived, humanitylabs-org/wizard-ux#3395: Restore there too.)
    if (s.archived || globalThis.WizCore?.autoArchived?.(s)) return watching ? ['restore', 'snooze', 'stop_watch'] : ['restore', 'snooze'];
    // An approval wait keeps its approval card as the only control (Archive there could lose the pending approval).
    if (['waiting_for_approval', 'unknown'].includes(s.status)) return [];
    if (s.deferred) return watching ? ['restore', 'snooze', 'stop_watch', 'done'] : ['restore', 'snooze', 'done'];
    // Still working (its run, or a helper finishing it): Snooze and Archive too, beside Stop (wizard-ux issue 1997).
    // Archive never cancels the run; Archive holds it (issue 2063, on for everyone), so its own reply never brings
    // it back to Inbox on its own.
    if (workingNow(s)) return watching ? ['snooze', 'stop_watch', 'done'] : ['snooze', 'done'];
    // A run James stopped (or one that died) before any answer still needs a way out: Done files it.
    if (turns && !turns.some(t => t.a || t.media.length)) return ['cancelled', 'failed', 'interrupted'].includes(s.status) ? (watching ? ['stop_watch', 'done'] : ['done']) : [];
    return watching ? ['snooze', 'stop_watch', 'done'] : ['snooze', 'done'];
  }
  const ACT = {
    unread: { label: 'Mark unread', icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m5 7 7 5 7-5"/></svg>', hint: 'Mark unread' },
    done: { label: 'Archive', icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="4" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/></svg>', hint: 'Archive' },
    file: { label: 'Close & file', icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="4" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/></svg>', hint: 'Close and file thread' },
    snooze: { label: 'Snooze', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>', hint: 'Snooze: bring this thread back later' },
    stop_watch: { label: 'Stop watching', icon: '<svg viewBox="0 0 24 24"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z"/><path d="m4 4 16 16"/></svg>', hint: 'Stop watching this follow-up' },
    restore: { label: 'Restore', icon: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/></svg>', hint: 'Restore to Work' },
  };
  return { ACT, followUpActive, threadActions, workingNow };
};
