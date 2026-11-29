/* Wizard UX core: Chats › thread actions: Snooze / Archive on a thread (settled or still working) and the shared action icons.
 * Moved verbatim out of core/chats.js
 * (wizard-ux issue 1665: split the giant front-end files, no behaviour change). createChats (core/chats.js) calls
 * this once, where the code used to be, with the closure names it reads, and keeps the names it returns under
 * their old names. Names chats.js declares only further down are late-bound: chats.js hands them over through
 * bindLate right after it declares them, before anything here can run. Loaded before chats.js by both shells. The
 * body below keeps chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
/* Archive and Snooze in the open chat's header (wizard-ux issue 2080, switch wizard/header-actions, off by default):
 * Snooze, Archive and Restore leave the row under the last reply (and the list rows lose their Archive icon, tweak.css)
 * for icon buttons at the right end of the chat's header, one fixed spot like TG style. The same data-chact buttons, so
 * every tap, key and skin API keeps working. The AI apps desktop shows them in its own top row (desktop-keys.js). */
window.WizCore.HEAD_ACTS = ['snooze', 'done', 'restore'];
window.WizCore.headActsOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(/\s+/).includes('wizard/header-actions'); } catch (_) { return false; } };
// list: [{ a, icon, hint }] in the order drawn; '' when there is nothing to draw
window.WizCore.headActsHtml = (list, esc = String) => list.length ? `<span class="ch-hacts">${list.map(({ a, icon, hint }) => `<button type="button" class="ch-hact" data-chact="${esc(a)}" aria-label="${esc(hint)}" title="${esc(hint)}">${icon}</button>`).join('')}</span>` : '';
/* Attention votes (wizard-ux issue 2112, switch wizard/attention-votes, off by default; the Service half is
 * wizard-agent-service issue 746). James, 29 Nov 2026: "this didn't need my attention" in Inbox and "this did need my
 * attention" in Sent, "not an action like archive, its more of a thumbs up thumbs down", "no second tap". One quiet text
 * button under an idle thread's last agent message: Didn't need me while the lists put it in Inbox, Should've notified me
 * while they put it in Sent (WizChatsListModel.placeOf through WizCore.inboxPlace; Smart inbox off = Inbox). One tap is
 * ✓ Noted, a second takes it back. It only ever calls /wizard/v1/attention-votes/<thread>: never LIVE, a session PATCH or
 * the outbox, so archived, attention, Ready, the Inbox/Sent place, read state, counts and runs cannot move. The vote is
 * the Service's (GET on open), so every device shows ✓ Noted for the same agent turn; a new turn starts fresh. */
window.WizCore.attentionVotes = (() => {
  const ID = 'wizard/attention-votes', PATH = '/wizard/v1/attention-votes/', FRESH_MS = 30e3, ERR_MS = 3000;
  const LABEL = { not_needed: 'Didn’t need me', needed: 'Should’ve notified me' };
  const DESC = ', tells Wizard to learn from this';
  const TURN = /^[A-Za-z0-9._:-]{1,128}$/; // the Service's turn id rule (wizard-agent-service issue 746)
  const on = () => { try { return (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(ID); } catch (_) { return false; } };
  // thread -> { at, read, votes: Map(turn -> vote), busy: Set(turn), err: Map(turn -> until), mine: Map(turn -> { vote, seq }) }
  // `mine` is this device's own taps by sequence number: a read that started before a tap can't undo it when it lands.
  const T = new Map();
  let SEQ = 0;
  const of = sid => { let t = T.get(sid); if (!t) { T.set(sid, t = { at: 0, read: null, votes: new Map(), busy: new Set(), err: new Map(), mine: new Map() }); if (T.size > 200) T.delete(T.keys().next().value); } return t; };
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
      if (!p?.smart) return 'inbox';
      if (W.inboxIds?.()?.has(s.id)) return 'inbox';
      // Archived or snoozed threads are in no tab: the rule itself says where it would be.
      if ((s.archived || s.deferred) && M?.placeOf) return M.placeOf(s, p.sent?.get?.(s.id), { needs: x => x?.attention?.state === 'needs_you', smart: true, pinned: p.pinned }) === 'inbox' ? 'inbox' : 'sent';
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
        const next = new Map();
        for (const v of list) { const turn = v?.turn ?? v?.turn_id, vote = v?.vote; if (turn != null && LABEL[vote]) next.set(String(turn), vote); }
        // A tap made after this read started (on its way, or saved since) keeps this device's answer over the older read.
        for (const [turn, m] of t.mine) { if (m.seq < seq && !t.busy.has(turn)) continue; if (m.vote) next.set(turn, m.vote); else next.delete(turn); }
        t.votes = next;
      }, () => {}).finally(() => { t.read = null; t.at = Date.now(); paint(sid); });
    return t.read;
  }
  function inner(sid, turn, place) {
    const t = of(sid), noted = t.votes.has(turn), err = (t.err.get(turn) || 0) > Date.now();
    const vote = noted ? t.votes.get(turn) : voteFor(place);
    const label = err ? 'Couldn’t save' : noted ? '✓ Noted' : LABEL[vote];
    return { noted, err, vote, label };
  }
  const did = (sid, turn) => 'avd-' + [...`${sid}\n${turn}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
  // The footer for an idle thread whose last message is the agent's; '' otherwise (or with the switch off).
  function html({ s, turns, working, pending } = {}) {
    if (!on() || !s?.id || working || pending) return '';
    const turn = turnOf(turns); if (!turn) return '';
    void read(s.id, false);
    const place = placeOf(s), st = inner(s.id, turn, place), d = did(s.id, turn);
    return `<div class="ch-avote" data-part="attention-vote" data-morph-key="avote:${esc(turn)}"><button type="button" class="ch-avote-b${st.noted ? ' noted' : ''}${st.err ? ' err' : ''}" data-chvote="${esc(st.vote)}" data-chvote-sid="${esc(s.id)}" data-chvote-turn="${esc(turn)}" data-chvote-in="${place}" aria-pressed="${st.noted}" aria-describedby="${d}">${esc(st.label)}</button><span class="ch-avote-d" id="${d}" hidden>${esc(DESC)}</span></div>`;
  }
  // Every copy on screen of one thread's footer repaints in place (no thread repaint, no scroll jump).
  function paint(sid) {
    let nodes = []; try { nodes = [...(document.querySelectorAll?.('[data-chvote-sid]') || [])]; } catch (_) {}
    for (const b of nodes) {
      if (b.dataset.chvoteSid !== sid) continue;
      const st = inner(sid, b.dataset.chvoteTurn, b.dataset.chvoteIn);
      if (b.textContent !== st.label) b.textContent = st.label;
      b.setAttribute('aria-pressed', String(st.noted)); b.dataset.chvote = st.vote;
      b.classList.toggle('noted', st.noted); b.classList.toggle('err', st.err);
    }
  }
  async function tap(btn) {
    const sid = btn?.dataset?.chvoteSid, turn = btn?.dataset?.chvoteTurn, place = btn?.dataset?.chvoteIn === 'sent' ? 'sent' : 'inbox';
    if (!sid || !turn) return false;
    const t = of(sid); if (t.busy.has(turn)) return true;
    const had = t.votes.has(turn) ? t.votes.get(turn) : null, vote = voteFor(place);
    t.busy.add(turn); t.err.delete(turn);
    if (had) t.votes.delete(turn); else t.votes.set(turn, vote);
    t.mine.set(turn, { vote: had ? null : vote, seq: ++SEQ });
    paint(sid);
    let ok = false;
    try {
      // One key per tap: vote, take back, vote again within 10 s is three writes, never the write guard's copy of the first.
      const key = (() => { try { return crypto.randomUUID(); } catch (_) { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; } })();
      const r = had
        ? await window.fetch(url(sid, turn), { method: 'DELETE', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Idempotency-Key': key } })
        : await window.fetch(url(sid), { method: 'PUT', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ turn, vote, shown_in: place }) });
      ok = !!r?.ok || (had && r?.status === 404); // a vote already gone is taken back
    } catch (_) {}
    t.busy.delete(turn);
    if (!ok) {
      if (had) t.votes.set(turn, had); else t.votes.delete(turn);
      t.mine.delete(turn); // the box still holds what it held: the next read is the truth again
      t.err.set(turn, Date.now() + ERR_MS);
      setTimeout(() => { if ((t.err.get(turn) || 0) <= Date.now()) { t.err.delete(turn); paint(sid); } }, ERR_MS + 20);
    }
    paint(sid);
    return true;
  }
  return { ID, on, html, tap, read, paint, turnOf, placeOf, LABEL, _state: T };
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
    const inArchive = s.archived || LIVE.workGroups([s]).archive.length > 0;
    if (inArchive) return watching ? ['restore', 'snooze', 'stop_watch'] : ['restore', 'snooze'];
    // An approval wait keeps its approval card as the only control (Archive there could lose the pending approval).
    if (['waiting_for_approval', 'unknown'].includes(s.status)) return [];
    if (s.deferred) return watching ? ['restore', 'snooze', 'stop_watch', 'done'] : ['restore', 'snooze', 'done'];
    // Still working (its run, or a helper finishing it): Snooze and Archive too, beside Stop (wizard-ux issue 1997).
    // Archive never cancels the run; the Agent Service brings the thread back to Inbox with its visible reply.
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
