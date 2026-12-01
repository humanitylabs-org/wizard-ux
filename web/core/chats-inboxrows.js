/* Wizard UX core: Chats › Inbox rows (wizard-ux issue 1779; on for everyone since James's yes, 27 Nov 2026). The
 * Inbox tab holds only what needs the owner, drawn as Signal / Telegram chat rows: a round avatar (the first tag's
 * emoji, else the agent's icon), the sender line (the first tag, else the agent's name) with the time, the title with
 * the unread / needs-you mark (no working mark: a run he started is in Sent, issue 1829), and one line of the latest agent message. Each row keeps an Archive button;
 * rows stay until archived (nothing drops into Recent). Today's Daily and anything tagged #priority or said urgent are
 * pinned on top. The box's background tasks that wait on him or failed (agent inbox records, kind needs_you) are rows
 * too: their hidden worker thread opens by id, Archive archives the record. Who belongs here is one pure rule in the
 * list model (WizChatsListModel.inboxWants), so the header count, the badges and the AI apps sidebar agree.
 * createChats (core/chats.js) calls this once with the closure names it reads. Loaded before chats.js by both shells. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.inboxrows = function ({ actMark, actNeeds, actUnread, AGS, agentName, agentRec, ago, attOf, chanAt, chanFace, chanStore, chatVars, ch, clip, closeRowSheet, draftTag, elOf, esc, isWorking, LIVE, noteAt, noteIcon, notePlain, noteRowAct, noteSrcName, PIN, renderChatList, rowAgent, sentTabsOn, spacesOf, threadAct, toast, W, winAgent }) {
  // Sent's thread rows (wizard-ux issues 1880, 1883) carry the same Archive button (inboxRowsClick).
  const ibModel = () => window.WizChatsListModel;
  const ibQuiet = s => !!LIVE.quietReply?.(s);
  const ibBare = t => String(t || '').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
  // The thread's tags (its channels), first one first; General is no tag.
  const ibTags = s => { try { return (spacesOf(s.id) || []).filter(sp => sp && sp.name); } catch (_) { return []; } };
  // Today's Daily thread (the sweep card lives in it): the box's `today` of the Daily channel, null before its first post.
  function ibDailyToday() {
    const st = typeof chanStore === 'function' ? chanStore() : null, c = st?.channels?.find(x => x.kind === 'daily' && !x.archived);
    return c ? LIVE.chanDaily?.state?.(c.id)?.today || null : null;
  }
  // Said urgent: the Sent log's row for the thread says so (the box reads the owner's words).
  function ibUrgent() {
    const st = LIVE.sentLog?.state?.(); const out = new Set();
    for (const r of st?.ok ? st.rows : []) if (r.urgent && r.thread) out.add(r.thread);
    return out;
  }
  /* Pin to top (wizard-ux issue 1887, on for everyone): the threads in
   * the owner's pin list (core/chat-pins.js: the box's ui-preferences pinnedChats, the same on every device; the row
   * menu's Pin to top writes it, and an agent adds to it with PATCH /wizard/v1/ui-preferences
   * {"ops":[{"op":"add","key":"pinnedChats","item":"<thread id>"}]}) rank above today's Daily, in the order pinned.
   * Null while Pins are hidden in the Filter sheet. */
  function ibTops() {
    try {
      if (typeof PIN !== 'undefined' && PIN?.on?.() === false) return null;
      return new Map((window.WosChatPins?.ids?.() || []).map((id, i) => [id, (i + 1) / 1000]));
    } catch (_) { return null; }
  }
  // Pin rank: 1 today's Daily, 2 #priority / urgent / a critical ask, 0 not pinned; a pinned-to-top thread is a fraction
  // below 1 (its place in the pin list). Read once per paint (ibPins).
  function ibPinFacts() {
    const today = ibDailyToday(), urgent = ibUrgent(), tops = ibTops();
    const base = s => !s ? 0 : s.id === today ? 1 : (s.critical || urgent.has(s.id) || ibTags(s).some(sp => ibBare(chanFace(sp.name).label || sp.name) === 'priority')) ? 2 : 0;
    if (!tops) return { pin: base };
    return { pin: s => s && tops.has(s.id) ? tops.get(s.id) : base(s), top: s => !!s && tops.has(s.id), base };
  }
  function ibPins() { return ibPinFacts().pin; }
  const ibFacts = () => ({ quiet: ibQuiet, ...ibPinFacts() });
  /* A waiting record's own thread (wizard-ux issue 1928). A background task's worker thread is hidden, so the list never
   * carries it: the shell's row once it was opened here (LIVE.session, archived on the tap frame), else the thread read
   * by id (LIVE.peekSession), again at most once a minute so an archive on another device or by the agent shows up.
   * `undefined` while the first read is out, `null` when it failed (the record shows, as before). */
  const IB_PEEK_MS = 60e3, ibPeeked = new Map();
  function ibThreadOf(id) {
    const own = LIVE.session?.(id); if (own) return own;
    if (typeof LIVE.peekSession !== 'function') return null;
    let e = ibPeeked.get(id);
    if (!e || (!e.busy && Date.now() - e.at >= IB_PEEK_MS)) {
      e = { s: e ? e.s : undefined, at: Date.now(), busy: true }; ibPeeked.set(id, e);
      const mine = e;
      Promise.resolve().then(() => LIVE.peekSession(id)).then(s => { mine.s = s || null; }, () => { if (mine.s === undefined) mine.s = null; })
        .finally(() => { mine.busy = false; mine.at = Date.now(); try { LIVE.emit?.(); } catch (_) {} });
    }
    return e.s;
  }
  // Does this record still wait on him: its thread is not archived or snoozed (a check waits on him too, issue 1977).
  // Hidden while its thread's first read is out. 'sent': the owner's Didn't need me on the thread's last agent reply
  // (wizard-ux issue 2200, switch wizard/attention-votes with Smart inbox: placeVote, the rule the thread rows use) takes
  // it out of Inbox into Sent, until he takes the vote back or the agent replies again. The record itself is untouched.
  function ibRecPlace(r) {
    const s = ibThreadOf(r.thread);
    if (s === undefined) return '';
    if (s) {
      // Snoozed: the box's snooze record (this device or another) is newer than what this copy of the thread knows.
      const d = LIVE.dispositionOf?.(s), v = d ? { ...s, deferred: !!d.deferred, deferredAt: d.deferred ? d.updatedAt : s.deferredAt } : s;
      if (s.archived || window.WizChatsListModel?.deferred?.(v)) return '';
    }
    // Only the main agent's list has a Sent tab (sentTabsOn): a routed agent's task stays in its Inbox, never lost.
    if ((r.agent || 'hermes') !== 'hermes') return 'inbox';
    let voted = ''; try { voted = window.WizCore?.attentionVotes?.placeVote?.(s || { id: r.thread }) || ''; } catch (_) {}
    return voted === 'sent' ? 'sent' : 'inbox';
  }
  const ibRecWaits = r => ibRecPlace(r) === 'inbox';
  // The box's waiting background tasks for this list's agent whose thread is not a row already (`place` 'sent': the
  // ones a vote moved to Sent instead).
  function ibRecs(w, rows, place = 'inbox') {
    const listed = new Set((rows || []).filter(s => !s.hidden).map(s => s.id));
    return (LIVE.agentInbox?.needs?.(winAgent(w) || 'hermes') || []).filter(r => !listed.has(r.thread) && ibRecPlace(r) === place);
  }
  /* A task row whose thread was just archived or snoozed (from inside it, another device, the agent) leaves every drawn
   * Inbox at once, as the row's own Archive does. The row tapped to open the thread may still hold focus in a list that
   * holds its paint while focused (the desktop's list pane): it is a dead row now, so it lets go, then the lists repaint.
   * Only a row leaving does this, once per record; nothing new jumps in under a finger. */
  let ibDrawn = new Set(), ibGonePaint = 0;
  const ibKicked = new Set();
  function ibRepaintAll() { for (const x of Object.keys(W)) { const ww = W[x], el = ww && !ww.thread && elOf(x); if (el && el.querySelector?.('.ch-ib')) renderChatList(ww, el); } }
  try {
    LIVE.onChange?.(() => {
      if (!ibDrawn.size || ibGonePaint) return;
      const gone = (LIVE.agentInbox?.needs?.('hermes') || []).filter(r => ibDrawn.has(r.id) && !ibKicked.has(r.id) && !ibRecWaits(r));
      if (!gone.length) return;
      for (const r of gone) ibKicked.add(r.id);
      ibGonePaint = setTimeout(() => {
        ibGonePaint = 0;
        try { const a = document.activeElement; if (a && gone.some(r => a.closest?.(`[data-morph-key="ibrec:${r.id}"]`))) a.blur(); } catch (_) {}
        ibRepaintAll(); try { LIVE.emit?.(); } catch (_) {}
      }, 0);
    });
  } catch (_) {}
  // The shell's count and badges (core/chats-ready.js) read the same rule.
  // (Guarded: tests run slices of createChats in a bare vm without window.)
  try { window.WizCore.inboxRowsFacts = () => ({ ...ibFacts(), extra: rows => ibRecs({}, rows).length, recs: rows => ibRecs({}, rows), sentRecs: rows => ibRecs({}, rows, 'sent') }); } catch (_) {}
  const ibSig = ag => `<span class="ch-ib-av ch-ib-ag" aria-hidden="true">${AGS()?.sigil?.(agentRec(ag)) || ''}</span>`;
  /* One agent, no name on every row (wizard-ux issue 2079, switch wizard/single-agent-names, off by default): when the
   * owner has only one agent, a row's sender line would say that agent's name on every row, so it is left out and the
   * title is the top line with the time beside it, like TG style. A tag name stays (it says something); with two or more
   * agents every row names its agent as before. Until the agent list has loaded the names stay. */
  const SOLO_NAMES = 'wizard/single-agent-names';
  let soloWatch = false;
  function ibSoloNames() {
    try {
      if (!soloWatch) {
        soloWatch = true;
        // Repaint the rows when the switch flips or the agent list changes (a second agent added or removed).
        try { new MutationObserver(() => ibRepaintAll()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
        try { AGS()?.onChange?.(() => { if ((document.documentElement.dataset.tweaks || '').split(' ').includes(SOLO_NAMES)) ibRepaintAll(); }); } catch (_) {}
      }
      if (!(document.documentElement.dataset.tweaks || '').split(' ').includes(SOLO_NAMES)) return false;
      const A = AGS();
      return !!A?.ready && !(A.others?.() || []).length;
    } catch (_) { return false; }
  }
  // The sender line for an agent: its name, or '' (no line) for a one-agent owner with the switch on.
  const ibAgentFrom = ag => ibSoloNames() ? '' : agentName(ag === (AGS()?.defaultId?.() || 'hermes') ? '' : ag);
  /* Subject avatars (wizard-ux issue 2078, switch wizard/chat-avatars, off): like TG style, a chat with no tag emoji of
   * its own shows a tinted disc with an emoji for what it is about instead of the agent's icon, so the list is no
   * longer a wall of identical circles. Same mapping as the TG style app (telegram web/tg-view.js avatar and web/app.js
   * topicEmoji), except that an emoji the owner picked for the chat comes first: the title's own leading emoji, else the
   * first topic that matches the title (then the subject), else the shell's WosTopicEmoji guess, else a chat bubble. The disc's colour
   * (one of TG style's seven, in the switch's tweak.css) comes from a hash of the chat's id, so a chat keeps its colour. Every agent kind gets the same avatar. */
  const IB_AV_ID = 'wizard/chat-avatars';
  const ibAvOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(IB_AV_ID); } catch (_) { return false; } };
  const IB_AV_TINTS = 7;
  const IB_TOPICS = [
    [/telegram/, '📨'], [/messenger|whatsapp|\bline\b|chat/, '💬'], [/mail|inbox|email/, '✉️'],
    [/notes?\b|obsidian|wisdom/, '📝'], [/calendar|schedul|meeting/, '📅'], [/vespa|scooter|motorbike|mechanic/, '🛵'],
    [/car\b|car-rental|rental|drive/, '🚗'], [/apartment|condo|house|rent\b|viewing|home\b/, '🏢'],
    [/visa|passport|immigration|embassy/, '🛂'], [/trip|travel|flight|tokyo|japan/, '✈️'],
    [/money|bank|budget|finance|card|tax|invoice|pay|amex/, '💰'], [/health|whoop|oura|sleep|garmin|fitbit|workout|gym/, '❤️'],
    [/music|spotify|playlist/, '🎵'], [/podcast/, '🎙️'], [/video|defleur|movie|film|youtube/, '🎬'],
    [/news/, '📰'], [/backup|storage|disk/, '💾'], [/wingman|student|course|academy|teach/, '🎓'],
    [/sniper|kakao|scan/, '🎯'], [/marketplace|second.?hand|sell|buy|shop|lazada|grab/, '🛍️'],
    [/food|usuals|restaurant|meal/, '🍜'], [/smart home|home assistant|lights?\b/, '💡'],
    [/contact|crm|carlos|client|customer/, '👥'], [/tracker|board|builder|pipeline|release/, '📋'],
    [/phone|android|iphone|pixel/, '📱'], [/voice|transcri|dictation/, '🎤'], [/search|research/, '🔎'],
    [/browser|web\b|website|cloudflare|domain/, '🌐'], [/security|secret|password|key\b/, '🔐'],
    [/wizard|desktop|app\b|apps\b|skin|look/, '🧙'],
  ];
  const ibHash = v => { let h = 0; for (const c of String(v)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  // `x`: { id, title, subject, preview } of a chat, a send or a background task.
  // An emoji the owner picked for this chat (WosTopicEmoji's store): two different fallbacks agree only on a pick.
  function ibPicked(id) {
    try { const T = window.WosTopicEmoji, k = `thread:${id}`, a = T?.get?.(k, '', '💬'), b = T?.get?.(k, '', '😀'); return a && a === b ? a : ''; } catch (_) { return ''; }
  }
  function ibSubjectEmoji(x) {
    const own = ibPicked(x.id); if (own) return own;
    const lead = String(x.title || '').match(/^\s*(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/u);
    if (lead) return lead[1];
    for (const src of [x.title, x.subject]) {
      const t = String(src || '').toLowerCase(); if (!t) continue;
      for (const [re, e] of IB_TOPICS) if (re.test(t)) return e;
    }
    try { return window.WosTopicEmoji?.get?.(`thread:${x.id}`, [x.subject, x.title, x.preview].filter(Boolean).join(' ')) || '💬'; } catch (_) { return '💬'; }
  }
  function ibSubjectAv(x) {
    const tint = ibHash(x.id || x.title || '') % IB_AV_TINTS;
    return `<span class="ch-ib-av ch-ib-subj" data-tint="${tint}" aria-hidden="true" data-chat-avatar>${esc(ibSubjectEmoji(x))}</span>`;
  }
  const ibSubjOf = s => s ? { id: s.id, title: s.title, subject: s.attention?.subject, preview: s.preview } : null;
  // The list repaints when the switch flips (wos:experience fires once data-tweaks holds the new choice).
  try { let was = ibAvOn(); window.addEventListener?.('wos:experience', () => { const on = ibAvOn(); if (on !== was) { was = on; ibRepaintAll(); } }); } catch (_) {}
  // The avatar and sender line for a tag name, else the agent (Sent rows name their first tag the same way: issue 1814).
  // `subj` (switch wizard/chat-avatars on): the chat's subject avatar replaces the agent's icon.
  function ibTagFace(name, ag = AGS()?.defaultId?.() || 'hermes', subj = null) {
    const f = name ? chanFace(name) : null;
    return { av: f && f.own ? `<span class="ch-ib-av" aria-hidden="true">${esc(f.emoji)}</span>` : subj && ibAvOn() ? ibSubjectAv(subj) : ibSig(ag), from: f ? (f.label || name) : ibAgentFrom(ag) };
  }
  function ibFace(s) { return ibTagFace(ibTags(s)[0]?.name, rowAgent(s), ibSubjOf(s)); }
  function ibMark(m) {
    return m === 'working' ? '<span class="ch-ib-mk"><i class="ch-spin" role="img" aria-label="Working"></i></span>'
      : m === 'needs' ? '<span class="ch-ib-mk"><i class="ch-chan-dot" role="img" aria-label="Needs you"></i></span>'
      : m === 'new' ? '<span class="ch-ib-mk"><i class="ch-chan-dot new" role="img" aria-label="Unread"></i></span>' : '';
  }
  // One line of the latest agent message: the ask while it waits on him, the failure, else the newest agent words.
  function ibLine(s) {
    const a = attOf(s);
    if (a && ['needs_you', 'check'].includes(a.state) && a.ask) return a.ask;
    // Smart inbox (wizard-ux issue 1883): a failure in Inbox says why when the box knows (the named reason).
    if (['failed', 'interrupted'].includes(s.status)) return window.WosModels?.smartFail?.(s)?.line || window.WosModels?.runError?.(s)?.line || 'Didn’t finish · open it to retry';
    return s.previewRole === 'user' ? 'You: ' + (s.preview || '') : s.preview || '';
  }
  const IB_ARCH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v3H4zM6 10v9h12v-9M10 14h4"/></svg>';
  const IB_RESTORE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/></svg>';
  const IB_PIN_MARK = '<span class="ch-ib-pin" aria-label="Pinned">📌</span>';
  /* The one Signal-style row: Inbox's threads and waiting tasks, and Sent's sends (wizard-ux issue 1814, on
   * for everyone: James, 25 Nov 2026, "let's give the same design to sent"), so the two can't drift apart. Every
   * part comes in as HTML the caller escaped: `key` the morph key, `wrap` / `cls` extra classes, `open` the row button's
   * attributes, `tip` its title, `av` the avatar, `from` the sender, `time`, `title`, `mark`, `line` the one line under
   * the title, `after` what follows the row button (Archive). */
  // `cur`: the thread open beside this list (the AI apps sidebar pane, wizard-ux issue 1966).
  // An empty `from` (one agent, issue 2079) draws no sender line: the pin mark goes before the title, the time after it.
  /* TG style sizing (wizard-ux issue 2084, switch wizard/tg-sizing, off by default): every row is two lines like TG
   * style, the title with the time on its right and one preview line; a sender name (several agents, a tag) starts the
   * preview line, as a Telegram group names who wrote. The sizes are in the switch's tweak.css. */
  const IB_TG_ID = 'wizard/tg-sizing';
  const ibTgOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(IB_TG_ID); } catch (_) { return false; } };
  try { let was = ibTgOn(); window.addEventListener?.('wos:experience', () => { const on = ibTgOn(); if (on !== was) { was = on; ibRepaintAll(); } }); } catch (_) {}
  /* Slim Chats rows (wizard-ux issue 2225, switch wizard/slim-chat-rows, off by default; James, 1 Dec 2026: a smaller
   * circle, no Archive button, the dot right of the time, the title to the edge, no preview line). Two lines: the sender,
   * then the time and the dot at the right; the title alone under it (a row with no sender line: the title, then the time
   * and the dot). No Archive / Restore button (swipe and the hold menu still do both) and no preview line: what it said
   * (the ask, the failure, the last words) is the row's tooltip and screen-reader description. Sizes: its tweak.css. */
  const IB_SLIM_ID = 'wizard/slim-chat-rows';
  const ibSlimOn = () => { try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(IB_SLIM_ID); } catch (_) { return false; } };
  try { let was = ibSlimOn(); window.addEventListener?.('wos:experience', () => { const on = ibSlimOn(); if (on !== was) { was = on; ibRepaintAll(); } }); } catch (_) {}
  // The preview line's words as plain attribute text (it comes in as escaped HTML: drop the tags, keep the escapes).
  // (a walk, not a regex: no < or > ever reaches the attribute, so it can never carry markup)
  const ibPlain = h => { let o = '', tag = false; for (const c of String(h || '')) { if (c === '<') tag = true; else if (c === '>') tag = false; else if (!tag) o += c === '"' ? '&quot;' : c; } return o.replace(/\s+/g, ' ').trim(); };
  function ibSlimRow({ key, wrap, cls, open, tip, av, from, pin, time, title, mark, line, cur }) {
    const solo = from === '', desc = ibPlain(line), meta = `<span class="ch-ib-meta"><time>${time}</time>${mark}</span>`;
    return `<div class="ch-row-wrap ch-ib-wrap ch-ib-slim${wrap}${solo ? ' ch-ib-solo' : ''}${ibTgOn() ? ' ch-ib-tg' : ''}${cur ? ' cur' : ''}" data-morph-key="${key}"><button type="button" data-part="thread-row" class="ch-row ch-ib-row${cls}" ${open}${cur ? ' aria-current="page"' : ''} title="${desc ? `${desc} · ` : ''}${tip}"${desc ? ` aria-description="${desc}"` : ''}>${av}`
      + `<span class="ch-ib-bd">${solo ? '' : `<span class="ch-ib-l1"><span class="ch-ib-from">${pin ? IB_PIN_MARK : ''}${from}</span>${meta}</span>`}`
      + `<span class="ch-ib-l2">${solo && pin ? IB_PIN_MARK : ''}<b class="ch-ib-t">${title}</b>${solo ? meta : ''}</span></span></button></div>`;
  }
  // `inLine`: this row names its source at the start of its line, as TG sizing does for every row (an alert row in a
  // two-line list, wizard-ux issue 2221), so it keeps two lines.
  function ibRow({ key, wrap = '', cls = '', open, tip, av, from, pin = 0, time, title, mark, line, after = '', cur = false, extra = '', inLine = false }) {
    if (ibSlimOn()) return ibSlimRow({ key, wrap, cls, open, tip, av, from, pin, time, title, mark, line, cur });
    const tg = ibTgOn(), solo = from === '' || tg || inLine;
    const pvFrom = (tg || inLine) && from !== '' ? `<span class="ch-ib-from">${from}</span><span class="ch-ib-sep" aria-hidden="true"> · </span>` : '';
    return `<div class="ch-row-wrap ch-ib-wrap${wrap}${from === '' ? ' ch-ib-solo' : ''}${tg ? ' ch-ib-tg' : ''}${cur ? ' cur' : ''}" data-morph-key="${key}"><button type="button" data-part="thread-row" class="ch-row ch-ib-row${cls}" ${open}${cur ? ' aria-current="page"' : ''} title="${tip}">${av}`
      + `<span class="ch-ib-bd">${solo ? '' : `<span class="ch-ib-l1"><span class="ch-ib-from">${pin ? IB_PIN_MARK : ''}${from}</span><time>${time}</time></span>`}`
      + `<span class="ch-ib-l2">${solo && pin ? IB_PIN_MARK : ''}<b class="ch-ib-t">${title}</b>${mark}${solo ? `<time>${time}</time>` : ''}</span><span class="ch-ib-pv">${pvFrom}${line}</span>${extra}</span></button>`
      + `${after}</div>`;
  }
  // `sent`: the row as Sent draws it (wizard-ux issue 1880): the same row, with its Sent key
  // for the actions sheet's sends and the spinner while it runs.
  // `run`: the row in Inbox › Working (wizard-ux issue 1810), with its spinner.
  // `att` (Attention triage, wizard-ux issue 2195): { rank, why } of a row in the ranked Inbox: its place before the
  // title and the box's one-line why as its line.
  function ibThreadRow(s, pin, sent = null, run = false, att = null) {
    // An Inbox row has no working mark (wizard-ux issue 1829): a run he started is in Sent › Working, one the agent
    // started is in Inbox › Working (`run`).
    const m0 = actMark(s), m = sent?.working || run ? 'working' : m0 === 'working' ? (actNeeds(s) ? 'needs' : actUnread(s) ? 'new' : '') : m0, f = ibFace(s), unread = m === 'new';
    return ibRow({ key: `row:${esc(s.id)}`, wrap: `${pin ? ' pinned' : ''}${sent ? ' ch-st-wrap' : ''}${att ? ' ch-at-wrap' : ''}`, cls: `${unread ? ' unread' : ''}${m === 'needs' ? ' needs' : ''}${sent ? ' ch-st-row' : ''}`, open: `data-chopen="${esc(s.id)}"${sent ? ` data-chsentthread="${esc(sent.key)}"` : ''} aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`, tip: 'Open thread · hold or open the context menu for actions',
      av: f.av, from: esc(f.from), pin, time: esc(ago(LIVE.cardAt(s))), title: (att ? `<span class="ch-at-rk" aria-label="Number ${att.rank}:">${att.rank}</span>` : '') + esc(s.title || 'New chat'), mark: ibMark(m),
      // A saved, unsent draft says "✎ Draft" ahead of the line (wizard-ux issues 1445, 1604), as every Chats row does.
      // Archive like TG style (wizard-ux issue 2063, switch wizard/archive-hold): a chat the agent brought back from the
      // archive by writing in it says so until he opens it.
      line: (LIVE.archiveBack?.(s) ? `<em class="ch-ib-back" data-archive-back>Back: ${esc(f.from || agentName(rowAgent(s) === (AGS()?.defaultId?.() || 'hermes') ? '' : rowAgent(s)) || 'Wizard')} wrote</em> ` : '') + (typeof draftTag === 'function' ? draftTag(s) : '') + esc(clip((att?.why) || ibLine(s), 160)),
      after: `<button type="button" class="ch-ib-arch" data-chibarch="${esc(s.id)}" aria-label="Archive: ${esc(s.title || 'New chat')}" title="Archive">${IB_ARCH_SVG}</button>`, cur: !!chatVars.rowCur && chatVars.rowCur === s.id });
  }
  // `sent`: the row as Sent draws it (wizard-ux issue 2200: a vote moved its thread there), not marked as waiting.
  function ibRecRow(r, sent = false) {
    return ibRow({ key: sent ? `sent:${esc(r.thread)}` : `ibrec:${esc(r.id)}`, wrap: sent ? ' ch-st-wrap' : '', cls: sent ? ' ch-st-row' : ' needs', open: `data-chrunopen="${esc(r.thread)}"${!sent && ibSlimOn() ? ` data-chibrecrow="${esc(r.id)}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"` : ''}`, tip: !sent && ibSlimOn() ? 'Open thread · hold or open the context menu to archive' : 'Open thread', av: ibAvOn() ? ibSubjectAv({ id: r.thread, title: r.title, preview: r.ask }) : ibSig(r.agent),
      from: esc(ibAgentFrom(r.agent)), time: esc(r.updatedAt ? ago(new Date(r.updatedAt).toISOString()) : ''),
      title: esc(r.title || 'Background task'), mark: sent ? '' : ibMark('needs'), line: `${r.failed ? '<em class="att failed">Failed:</em> ' : ''}${esc(clip(r.ask || '', 160))}`,
      after: `<button type="button" class="ch-ib-arch" data-chibrec="${esc(r.id)}" aria-label="Archive: ${esc(r.title || 'Background task')}" title="Archive">${IB_ARCH_SVG}</button>` });
  }
  /* Plain alert rows (wizard-ux issue 1941, on for everyone since James's yes, 27 Nov 2026: "they
   * should be normal threads in the inbox that are marked alerts"): a Chats alert (a Notifications item routed to Chats)
   * is the same ibRow as the threads around it: the app's mark or the agent's as the avatar, a small bell before the
   * source name on the label line (the one alert marker), the title, the message as the preview line, the time, the
   * dot and an Archive button. The row button keeps the alert's own attributes, so open, the Alert actions sheet and
   * the folded count work as before. A snoozed (read) alert is a read row, still with the bell. */
  const IB_BELL = '<span class="ch-al-mk" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg></span>';
  // (the alert's title as Chats' own alert rows read it: core/chats-notes.js noteTitle)
  const ibNoteTitle = it => notePlain(it.title) || notePlain(String(it.message || '').split('\n').find(l => l.trim())) || 'Notification';
  function ibNoteRow(it) {
    const later = !!it.read, n = it.group ? it.items.length : 0, from = noteSrcName(it);
    // Alerts as equal cards (wizard-ux issue 2214, switch wizard/alert-cards): a group reads "5 alerts from Oscar".
    // It looks like every other row and says each thing once (issue 2221): the title holds the count and the source,
    // so no count badge and no source name before the line; the line is the newest title (bell first), then, for 3+
    // alerts, the other titles as small chips on that same line (each once, ×N; never the newest one again).
    const pile = n > 0 && !!globalThis.WizCore?.alertCards?.on?.();
    const title = pile ? `${n} alerts from ${from}` : n ? it.items.slice(0, 4).map(ibNoteTitle).join(' · ') : ibNoteTitle(it);
    const line = pile ? ibNoteTitle(it) : (it.source === 'cron' && !n ? 'Scheduled job · ' : '') + clip(notePlain(it.message), 160);
    const chips = pile && n > 2 ? (globalThis.WizCore.alertCards.chips?.(it.items.slice(1).map(ibNoteTitle)) || []).filter(c => c.t !== line).slice(0, 3) : [];
    const extra = chips.length ? `<span class="ch-acard-chips">${chips.map(c => `<span class="ch-acard-chip">${esc(clip(c.t, 40))}${c.n > 1 ? `<i> ×${c.n}</i>` : ''}</span>`).join('')}</span>` : '';
    const lbl = `Alert from ${n ? `${from}: ${n} waiting · newest ${ibNoteTitle(it)}` : `${from}: ${ibNoteTitle(it)}`}`;
    const needs = !later && window.WizChatsListModel?.notificationRow?.(it)?.rank === 1, m = later ? '' : needs ? 'needs' : 'new';
    const av = (it.app || it.from) ? `<span class="ch-ib-av ch-al-av" aria-hidden="true">${noteIcon(it)}</span>` : ibSig(AGS()?.defaultId?.() || 'hermes');
    const ids = n ? it.items.map(i => i.id) : [it.id];
    // A single alert in a two-line list (one agent, its name left out) names its source on its line, so it is as tall
    // as the rows around it (issue 2221).
    const inLine = !pile && !!globalThis.WizCore?.alertCards?.on?.() && ibSoloNames();
    return ibRow({ key: n ? `notifg:${esc(it.group)}:${later ? 'l' : 'a'}` : `notif:${esc(it.id)}`, wrap: ` ch-al-wrap${later ? ' later' : ''}${pile ? ` ch-acard-pile${n > 2 ? ' is-deep' : ''}` : ''}${inLine ? ' ch-al-inline' : ''}`, inLine, cls: ` ch-notif-row${m === 'new' ? ' unread' : ''}${m === 'needs' ? ' needs' : ''}`,
      open: `data-chnotif="${esc(it.id)}"${it.app ? ` data-chnotif-app="${esc(it.app)}"` : ''}${n ? ` data-chnotif-group="${esc(it.group)}"` : ''} aria-label="${esc(clip(lbl, 200))}" aria-haspopup="dialog" aria-keyshortcuts="Shift+F10"`,
      tip: `${n ? 'Open the newest · the rest are listed under it' : 'Open'} · hold or open the context menu for actions`, av, from: pile ? '' : `${IB_BELL}${esc(clip(from, 40))}`, time: esc(ago(new Date(noteAt(it)).toISOString())),
      title: esc(clip(title, 160)), mark: `${n && !pile ? `<span class="ch-al-n" aria-label="${n} alerts">${n > 99 ? '99+' : n}</span>` : ''}${ibMark(m)}`, line: pile ? `${IB_BELL}${esc(clip(line, 160))}${extra}` : esc(line),
      after: `<button type="button" class="ch-ib-arch" data-chibnote="${esc(ids.join(' '))}" aria-label="Archive: ${esc(clip(title, 120))}" title="Archive">${IB_ARCH_SVG}</button>` });
  }
  /* Working chats wait in Sent (wizard-ux issue 2123, switch wizard/working-in-sent, off by default; Miguel: "while the
   * agent is working, the chat lives in Sent (with its spinner), and it comes back to Inbox when the reply is done. No
   * Working section in Inbox."). Only where Sent can hold them: the main agent's tabbed list (sentTabsOn) once the box's
   * Sent log has answered. A routed agent's list or a box with no Sent log keeps its Working section, so a running chat
   * is always somewhere. Sent › Working lists them (core/chats-sent.js stGroups). Off: nothing changes. */
  const WORK_IN_SENT = 'wizard/working-in-sent';
  // The AI chats pill bar (wizard-ux issue 2235, switch wizard/ai-chats-pill-bar, the phone only) has Working in Sent too.
  function workInSentOn() { try { const r = document.documentElement, t = (r.dataset.tweaks || '').split(' '); return t.includes(WORK_IN_SENT) || (r.dataset.shell !== 'desktop' && t.includes('wizard/ai-chats-pill-bar')); } catch (_) { return false; } }
  function workInSent(w) {
    if (!workInSentOn() || typeof sentTabsOn !== 'function') return false;
    try { const st = LIVE.sentLog?.state?.(); return !!(st?.ok && !st.gone && sentTabsOn(w)); } catch (_) { return false; }
  }
  /* Attention triage (wizard-ux issue 2195, switch wizard/attention-triage, off by default, independent of Smart inbox;
   * James, 30 Nov 2026: "Just opening my phone and having the 3 most important things that need me, continuously
   * triaged"). The box ranks what waits on him (core/chats-attention.js reads it); Inbox shows the top 3 of that one
   * ranked list, with its place and the box's why, then one "N more waiting" row that opens the rest in rank order,
   * then the quiet feed (finished results that need nothing: one line each, newest first, tap opens the chat, no dot or
   * badge). Nothing drops: a row the box doesn't rank (a routed agent's chat, a waiting task, an alert) follows the
   * ranked ones in today's order. An archive or snooze leaves the drawn list at once, so #4 moves up before the box's
   * next read. Only the main agent's list: the box ranks the main agent's threads. Off, or no list from the box: null. */
  function ibAlive(id) {
    const s = LIVE.session?.(id);
    if (!s || s.hidden || s.archived || isWorking(s) || (rowAgent(s) && rowAgent(s) !== 'hermes')) return null;
    const d = LIVE.dispositionOf?.(s), v = d ? { ...s, deferred: !!d.deferred, deferredAt: d.deferred ? d.updatedAt : s.deferredAt } : s;
    if (d?.archived || window.WizChatsListModel?.deferred?.(v)) return null;
    return s;
  }
  function ibAttPlan(w, inbox) {
    try {
      const T = window.WizCore?.attentionTriage;
      if (!T?.on?.()) return null;
      return T.plan(inbox, { agent: winAgent(w) || '', alive: ibAlive }) || null;
    } catch (_) { return null; }
  }
  function attBody(c, att, row) {
    const T = window.WizCore.attentionTriage, top = T.TOP || 3, list = att.list, rest = list.slice(top);
    const drawn = (x, i) => x.s && !x.r && !x.n ? ibThreadRow(x.s, x.pin, null, false, { rank: i + 1, why: x.att?.why || '' }) : row(x);
    const more = !!c.attMore, fopen = !!c.attFeed;
    return `<div class="ch-at-top" data-att-top>${list.slice(0, top).map(drawn).join('')}</div>`
      + (rest.length ? `<button type="button" class="ch-at-more" data-chattmore aria-expanded="${more}"><span>${rest.length} more waiting</span><i aria-hidden="true"></i></button>`
        + (more ? `<div class="ch-at-rest" data-att-rest>${rest.map((x, i) => drawn(x, i + top)).join('')}</div>` : '') : '')
      + (att.feed.length ? `<button type="button" class="ch-at-feed-h" data-chattfeed aria-expanded="${fopen}"><span>Quiet feed</span><small>${att.feed.length}</small><i aria-hidden="true"></i></button>`
        + (fopen ? `<div class="ch-at-feed" data-att-feed>${att.feed.map(f => `<button type="button" class="ch-at-fl" data-chopen="${esc(f.thread)}" data-morph-key="attfeed:${esc(f.thread)}" title="Open the chat"><span class="ch-at-fl-t">${esc(clip(f.line || f.title || 'Result', 160))}</span><time>${esc(f.at ? ago(f.at) : '')}</time></button>`).join('')}</div>` : '') : '');
  }
  /* The Inbox tab's list body: Working on top (wizard-ux issue 1810: a running thread no Sent row names, one the agent
   * started), then Inbox (pinned first, then threads, waiting tasks and Chats alerts in the one sort), then Snoozed and
   * Archived folded at the bottom as before. A run he started is in Sent › Working (issue 1829). */
  // `noArchive`: the Chats switcher is on (wizard-ux issue 1998): Archived is its own view there, so Inbox draws no fold.
  function inboxRowsBody(w, rows, nt, drafts = 0, { noArchive = false } = {}) {
    const L = ibModel(), c = ch(w.id), order = L.activitySortOf(chatVars.readyOrder), fx = ibFacts();
    ibDrawn = new Set();
    const g = L.activityGroups(LIVE.workGroups(rows), { needs: actNeeds, unread: actUnread, at: chanAt }, { order, now: Date.now(), inbox: fx, place: window.WizCore.inboxPlace?.() || null });
    const items = g.ready.map(s => ({ id: s.id, s, at: chanAt(s), needs: actNeeds(s), pin: fx.pin(s) }))
      .concat(ibRecs(w, rows).map(r => (ibDrawn.add(r.id), ibKicked.delete(r.id), { id: 'ibrec:' + r.id, r, at: r.updatedAt, needs: true, pin: 0 })))
      .concat((nt?.awake || []).map(v => ({ id: 'notif:' + v.id, n: v, at: noteAt(v), needs: L.notificationRow(v).rank === 1, pin: 0 })));
    const sorted = L.activitySort(items.filter(x => !x.pin), order, { at: x => x.at, needs: x => x.needs });
    const inbox = items.filter(x => x.pin).sort((a, b) => a.pin - b.pin).concat(sorted);
    // Attention triage (wizard-ux issue 2195, switch wizard/attention-triage, off): the same rows as one list in the
    // box's rank order, drawn as the top 3, "N more waiting" and the quiet feed (attBody). Null: drawn as today.
    const att = ibAttPlan(w, inbox);
    const snoozed = L.activitySort(g.snoozed.map(v => ({ id: v.id, v, at: chanAt(v) })).concat((nt?.later || []).map(v => ({ id: 'notif:' + v.id, n: v, at: noteAt(v) }))), 'newest', { at: x => x.at });
    // Sends a graceful restart holds are not live work (wizard-ux issue 1362): not under Working.
    // Working chats wait in Sent (wizard-ux issue 2123, switch wizard/working-in-sent): no Working section here.
    const work = workInSent(w) ? [] : g.working.filter(s => !globalThis.WizReach?.restartHeld?.(s));
    const row = x => x.r ? ibRecRow(x.r) : x.n ? ibNoteRow(x.n) : ibThreadRow(x.s || x.v, x.pin);
    const SEC_PAGE = 50, page = (k, list) => { const shown = c.more?.[k] ? list : list.slice(0, SEC_PAGE); return shown.map(row).join('') + (list.length > shown.length ? `<button class="ch-more" data-secmore="${k}">Show all ${list.length}</button>` : ''); };
    // The title bar (wizard-ux issue 1836) names Inbox and carries its count, sort and search: no section row, no fold.
    const ibTitled = c.tbar === 'inbox';
    // Pin to top: a read thread that is here only because it is pinned is not counted (issue 1887).
    const ibSkip = g.counted ? new Set(g.ready.filter(s => !g.counted.includes(s)).map(s => s.id)) : null, inboxN = att ? att.list.length : ibSkip ? inbox.filter(x => !ibSkip.has(x.id)).length : inbox.length;
    if (ibTitled) c.inboxN = inboxN;
    // Inbox once (wizard-ux issue 2121): the top tab names Inbox and its count, so no section row even under Working.
    const ibOnce = ibTitled && !!c.tbOnce;
    const sec = (k, label, n, inner, open, main = k === 'ready') => ibTitled && main && (!work.length || ibOnce) ? `<section class="ch-sec ch-act ch-ib ch-tb-main open" data-sec="${k}"><div class="ch-sec-b">${inner()}</div></section>` : `<section class="ch-sec ch-act${main ? ' ch-ib' : ''}${open ? ' open' : ''}" data-sec="${k}">${main ? `<div class="ch-sec-hl"><button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span>${n ? `<small>${n}</small>` : ''}<i aria-hidden="true"></i></button>${sortSel}</div>` : `<button class="ch-sec-h" data-sectoggle="${k}" aria-expanded="${open}"><span>${label}</span>${n ? `<small>${n}</small>` : ''}<i aria-hidden="true"></i></button>`}${open ? `<div class="ch-sec-b">${inner()}</div>` : ''}</section>`;
    // Sort and Archived in the filter menu (wizard-ux issue 2124, switch wizard/filter-menu): under the title bar the sort is
    // only in the filter menu (its Sort), never on Inbox's own row (which still shows under Working).
    let fmOn = false; try { fmOn = ibTitled && (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/filter-menu'); } catch (_) {}
    const sortSel = fmOn ? '' : `<label class="ch-act-sort"><select data-chactorder aria-label="Sort Inbox">${L.ACTIVITY_SORTS.map(([v, l]) => `<option value="${v}"${order === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
    // A box with no chats at all (wizard-ux issue 1731): one deliberate empty state with a way to start a chat.
    const fresh = !(rows || []).length && !(nt?.awake || []).length && !(nt?.later || []).length;
    const empty = fresh ? '<div class="ch-empty ch-act-empty"><b>No chats yet</b><span>Tap + to start one, or tap the orb and talk.</span><button type="button" class="ch-fclear" data-chnew data-chemptynew>New chat</button></div>'
      : '<div class="ch-empty ch-ib-empty"><b>Nothing needs you</b><span>Replies and asks land here. What you sent is in Sent.</span></div>';
    const archived = noArchive ? [] : g.archive;
    if (att) return (work.length ? sec('working', 'Working', work.length, () => work.map(s => ibThreadRow(s, 0, null, true)).join(''), chatVars.secOpen.working !== false, false) : '')
      + (att.list.length || att.feed.length ? sec('ready', 'Inbox', inboxN, () => (att.list.length ? '' : empty) + attBody(c, att, row), chatVars.secOpen.ready !== false) : drafts ? '' : empty)
      + (snoozed.length ? sec('snoozed', 'Snoozed', snoozed.length, () => page('snoozed', snoozed), !!chatVars.secOpen.snoozed) : '')
      + (archived.length ? sec('archived', 'Archived', archived.length, () => archived.slice(0, 200).map(s => ibThreadRowPlain(s)).join(''), !!chatVars.secOpen.archived) : '');
    if (!work.length && !inbox.length && !snoozed.length && !archived.length) return drafts ? '' : empty;
    return (work.length ? sec('working', 'Working', work.length, () => work.map(s => ibThreadRow(s, 0, null, true)).join(''), chatVars.secOpen.working !== false, false) : '')
      + (inbox.length ? sec('ready', 'Inbox', inboxN, () => page('ready', inbox), chatVars.secOpen.ready !== false) : drafts ? '' : empty)
      + (snoozed.length ? sec('snoozed', 'Snoozed', snoozed.length, () => page('snoozed', snoozed), !!chatVars.secOpen.snoozed) : '')
      + (archived.length ? sec('archived', 'Archived', archived.length, () => archived.slice(0, 200).map(s => ibThreadRowPlain(s)).join(''), !!chatVars.secOpen.archived) : '');
  }
  /* The Chats switcher's Archived view (wizard-ux issue 1998): every archived chat of the list (`rows`, already the
   * list's agent) as the same thread rows as Inbox and Sent, newest first, all of them (the list scrolls), each with
   * Restore where an Inbox row has Archive. Tapping a row opens its chat. */
  function archivedRowsBody(w, rows) {
    const list = ibModel().activitySort((rows || []).filter(s => s && s.archived && !s.hidden), 'newest', { at: chanAt });
    if (!list.length) return '<div class="ch-empty ch-ib-empty"><b>Nothing archived</b><span>Chats you archive land here.</span></div>';
    return `<section class="ch-sec ch-act ch-ib ch-tb-main ch-ib-archived open" data-sec="archived-view"><div class="ch-sec-b">${list.map(ibThreadRowRestore).join('')}</div></section>`;
  }
  function ibThreadRowRestore(s) {
    const t = esc(s.title || 'New chat');
    return ibThreadRow(s, 0).replace(/<button type="button" class="ch-ib-arch"[^]*?<\/button><\/div>$/, `<button type="button" class="ch-ib-arch ch-ib-restore" data-chibrestore="${esc(s.id)}" aria-label="Restore: ${t}" title="Restore">${IB_RESTORE_SVG}</button></div>`);
  }
  // Archived rows: the same look without the Archive button.
  function ibThreadRowPlain(s) { return ibThreadRow(s, 0).replace(/<button type="button" class="ch-ib-arch"[^]*?<\/button><\/div>$/, '</div>'); }
  // The row's Archive: a thread archives as from its actions (Undo while it shows); a waiting task archives its record.
  function inboxRowsClick(e, w) {
    if (!w || w.thread) return false;
    // Attention triage (issue 2195): "N more waiting" opens / closes the rest of the ranked list, the feed row the feed.
    const am = e.target.closest('[data-chattmore], [data-chattfeed]');
    if (am) { const c = ch(w.id), k = am.hasAttribute('data-chattmore') ? 'attMore' : 'attFeed'; c[k] = !c[k]; renderChatList(w, elOf(w.id)); return true; }
    const a = e.target.closest('[data-chibarch]');
    if (a) { threadAct(w.id, a.dataset.chibarch, 'done', { source: 'row' }); return true; }
    // An Archived row's Restore (issue 1998): back to Inbox, as the thread's own Restore action.
    const rs = e.target.closest('[data-chibrestore]');
    if (rs) {
      // A chat older than the list's archive window is only in the title index: make it readable by id first.
      const id = rs.dataset.chibrestore;
      if (!LIVE.session?.(id)) { const r = LIVE.searchRows?.(winAgent(W[w.id] || w) || '')?.find(s => s.id === id); if (r) LIVE.rememberSearch?.(r); }
      threadAct(w.id, id, 'restore', { source: 'row' }); return true;
    }
    // An alert row's Archive (issue 1941): the alert, or every alert in its folded row, as the Alert actions' Archive.
    const nb = e.target.closest('[data-chibnote]');
    if (nb) { const ids = String(nb.dataset.chibnote || '').split(' ').filter(Boolean); if (ids.length && typeof noteRowAct === 'function') void noteRowAct(ids[0], 'done', ids); return true; }
    const r = e.target.closest('[data-chibrec]');
    if (r) { r.disabled = true; ibRecArchive(r.dataset.chibrec); return true; }
    // Slim rows (issue 2225): the waiting task's hold / swipe sheet (core/chats.js openRecSheet) archives its record.
    const rs2 = e.target.closest('[data-rsrec]');
    if (rs2 && chatVars.rowSheet?.rec) { const id = chatVars.rowSheet.rec; if (typeof closeRowSheet === 'function') closeRowSheet(); ibRecArchive(id); return true; }
    return false;
  }
  // A waiting task's Archive: its agent inbox record (the row's button, or with slim rows its hold / swipe sheet).
  function ibRecArchive(id) {
    Promise.resolve(LIVE.agentInbox?.archive?.(id)).then(() => toast('✓', 'Archived', 1600), () => toast('!', 'Couldn’t archive · it stays in Inbox', 3200))
      .finally(ibRepaintAll);
  }
  // The list model's inbox facts for a layout that draws its own list (CHATS.inboxRows).
  function inboxRowsFacts() { return ibFacts(); }
  // The row menu's word for a thread's pin (core/chats.js openRowSheet): Pin to top while the switch is on.
  function ibPinWord(pinned) { return pinned ? 'Unpin' : 'Pin to top'; }
  return { archivedRowsBody, ibMark, ibPinWord, ibRecArchive, ibRecRow, ibRow, ibTagFace, ibThreadRow, inboxRowsBody, inboxRowsClick, inboxRowsFacts };
};
