/* Wizard UX live data › list constants, row normalising (normalize, status, attention) and thread-seen read state
 * (exact port of wizard-mobile threadSeen.ts: fingerprints, merge, resend, local copy). Moved verbatim out of live.js (wizard-ux issue 1665: split the giant front-end
 * files, no behaviour change). live.js calls this once, where the code used to be, with the closure names it reads,
 * and keeps the names it returns under their old names. Loaded just before live.js everywhere that loads it. The
 * body below keeps live.js's indentation so `git log -L` and patches port over. */
'use strict';
window.WizCore = window.WizCore || {};
window.WizCore.liveParts = window.WizCore.liveParts || {};
window.WizCore.liveParts.seen = function ({  }) {
  let otherAgent, putSeen; // late-bound: live.js declares these after the call, see bindLate
  const SEEN_BASE = 'wizard.thread-seen.v1';
  const SCOPE = 'wizard-account-local';
  const SEEN_KEY = `${SEEN_BASE}:${SCOPE}`;
  const MAX = 500;
  const READY_OR_ATTENTION = new Set(['completed', 'failed', 'interrupted', 'waiting_for_approval', 'unknown']);
  const WORKING = new Set(['submitting', 'queued', 'running', 'stopping']);
  const ALIASES = { started: 'running', accepted: 'queued', pending: 'queued', waiting: 'waiting_for_approval' };
  const WEEK = 7 * 864e5;

  const iso = v => {
    if (typeof v === 'number' && isFinite(v)) return new Date(Math.abs(v) < 1e12 ? v * 1000 : v).toISOString();
    const p = Date.parse(String(v ?? '')); return isFinite(p) ? new Date(p).toISOString() : new Date(0).toISOString();
  };
  const optIso = v => { if (v == null || v === '') return undefined; const s = iso(v); return s === new Date(0).toISOString() ? undefined : s; };
  const text = v => {
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(p => typeof p === 'string' ? p : p?.text || '').join(' ');
    if (v && typeof v === 'object') return text(v.content ?? v.text ?? '');
    return '';
  };
  const chipLabel = raw => {
    try {
      const files = JSON.parse(raw);
      if (!Array.isArray(files) || !files.length) return ' ';
      const voice = files.every(f => /^audio\//.test(f.mime || '') || /^wizard-voice-/.test(f.filename || ''));
      if (voice) return ' 🎙 Voice note ';
      const img = files.every(f => /^image\//.test(f.mime || ''));
      return img ? ` 🖼 ${files.length === 1 ? 'Photo' : files.length + ' photos'} ` : ` 📎 ${files.length === 1 ? (files[0].filename || 'File') : files.length + ' files'} `;
    } catch (e) { return ' '; }
  };
  const clean = s => String(s || '')
    .replace(/\n*^\[WIZARD_REPLY_V1\]\n[\s\S]*?\n^\[\/WIZARD_REPLY_V1\][ \t]*$/m, ' ') // a Notifications Reply's framed item (quoted lines can't close it)
    .replace(/\n*\[WIZARD_REPLY_TO_V1\]\{[^\n]*?\}(?:\n[\s\S]*?)?\[\/WIZARD_REPLY_TO_V1\]/g, ' ') // a Thread tracker quote
    .replace(/\[WIZARD_FILES_V1\]\s*([\s\S]*?)\s*\[\/WIZARD_FILES_V1\]/g, (_, j) => chipLabel(j))
    .replace(/\[WIZARD_FILE_CHIPS_V1\]\s*([\s\S]*?)\s*\[\/WIZARD_FILE_CHIPS_V1\]/g, (_, j) => chipLabel(j))
    .replace(/\[WIZARD_IMAGE_INTENT_V1\][\s\S]*?\[\/WIZARD_IMAGE_INTENT_V1\]/g, ' ')
    .replace(/\[WIZARD_TWEAK_V1\](?:[\s\S]*?\[\/WIZARD_TWEAK_V1\]|[\s\S]*$)/g, ' ') // a tweak card (core/chat-kit.js tweakIds); unterminated: to the end
    .replace(/\[WIZARD_ACTION_V1\](?:[\s\S]*?\[\/WIZARD_ACTION_V1\]|[\s\S]*$)/g, ' ') // an action card (core/chat-kit.js actionIds)
    .replace(/\[WIZARD_BUTTONS_V1\]\s*([\s\S]*?)\s*\[\/WIZARD_BUTTONS_V1\]/g, '\n') // reply buttons: drawn in the thread, not in the one-line preview (wizard-os issue 974)
    .replace(/\[WIZARD_(?:BUTTONS|TAPS)_V1\](?:[\s\S]*?\[\/WIZARD_(?:BUTTONS|TAPS)_V1\]|[\s\S]*$)/g, ' ') // the owner's taps (their Tapped lines stay); unterminated: to the end
    .replace(/\[WIZARD_CHOICES_V1\](?:[\s\S]*?\[\/WIZARD_CHOICES_V1\]|[\s\S]*$)/g, ' ') // reply buttons (core/chat-kit.js choiceList)
    .replace(/^Please use the attached files?\.\s*/, '')
    .replace(/<memory-context>[\s\S]*?<\/memory-context>/g, ' ')
    .replace(/\[(?:Browser dogfooding|System note)[^\]]*\][\s\S]*$/m, ' ')
    // One plain line (wizard-os issue 974; same steps as wizard-agent-service server/session-list-view.mjs): Markdown
    // links and images show their words, a line's heading, quote, bullet and rule marks go, and separate lines join with
    // " · " (a space after a line that already ends a sentence).
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"\n]*")?\)/g, '$1').replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1').replace(/~~/g, '')
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]*)+/gm, '').replace(/^[ \t]*(?:[-*+•]|\d{1,3}[.)])[ \t]+/gm, '').replace(/^[ \t]*[-*_`~=]+[ \t]*$/gm, '')
    .trim().replace(/([.!?:;,…·]["')\]*_`]*)?[ \t]*\n\s*/g, (_, end) => end ? end + ' ' : ' · ')
    .replace(/[#*_`>]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Only the two connection apps Wizard knows; anything else in the field is ignored.
  const RECONNECT = { claude: ['wizard-claude', 'Claude'], chatgpt: ['wizard-chatgpt', 'ChatGPT'] };
  function reconnectOf(v) {
    const app = v && typeof v === 'object' && v.kind === 'provider_signed_out' ? RECONNECT[v.provider] : null;
    if (!app || v.app_id !== app[0]) return null;
    // app_status: what the connection app reads now (Agent Service decorateReconnect); core/chat-models.js reconnect.
    return { provider: v.provider, appId: app[0], name: app[1], runId: String(v.run_id || ''), installed: v.installed !== false,
      appStatus: ['connected', 'signed_out', 'expired'].includes(v.app_status) ? v.app_status : 'unknown' };
  }
  const ATTN = new Set(['needs_you', 'check', 'done', 'fyi']);
  function attentionOf(v) {
    if (!v || typeof v !== 'object' || !ATTN.has(v.state)) return null;
    const ask = String(v.ask || '').replace(/\s+/g, ' ').trim().slice(0, 140); if (!ask) return null;
    // Mark done (wizard-ux issue 2166): the open needs_you items the status line lists, so the shell can tell the only
    // ask from one of several. Ids, titles and asks only; at most 8.
    const items = Array.isArray(v.items) ? v.items.filter(i => i && typeof i === 'object' && (i.state ?? 'needs_you') === 'needs_you' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(String(i.id || ''))).slice(0, 8)
      .map(i => ({ id: i.id, title: String(i.title || '').replace(/\s+/g, ' ').trim().slice(0, 40), ...(i.ask ? { ask: String(i.ask).replace(/\s+/g, ' ').trim().slice(0, 280) } : {}) })) : [];
    // wizard-ux issue 2377: the producer's stamp on an automatic transcription result (Smart inbox brings it to Inbox).
    return { state: v.state, ask, subject: String(v.subject || '').replace(/\s+/g, ' ').trim().slice(0, 40), ...(items.length ? { items } : {}), ...(v.origin === 'transcription' ? { origin: 'transcription' } : {}),
      // wizard-agent-service issue 962: the agent marked a done / fyi reply as the answer to his own question.
      ...(v.answer === true && (v.state === 'done' || v.state === 'fyi') ? { answer: true } : {}) };
  }
  function followUpOf(v) {
    if (!v || typeof v !== 'object' || v.active !== true || !Number.isSafeInteger(v.count) || v.count < 1) return null;
    const names = Array.isArray(v.names) ? v.names.map(name => String(name).replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 3) : [];
    const nextRun = optIso(v.nextRun);
    return { active: true, count: v.count, names, ...(nextRun ? { nextRun } : {}) };
  }
  // Why the last run failed (Agent Service wizard_last_run_error, wizard-ux#166): a known code plus the provider.
  // On for everyone (core/chat-models.js runError).
  const RUN_ERROR_CODES = new Set(['provider_auth', 'provider_billing', 'provider_quota', 'provider_refusal', 'network', 'unknown']);
  function runErrorOf(v) {
    if (!v || typeof v !== 'object' || !RUN_ERROR_CODES.has(v.code)) return null;
    const one = (x, n) => (typeof x === 'string' ? x : '').replace(/\s+/g, ' ').trim().slice(0, n);
    return { code: v.code, provider: one(v.provider, 60), message: one(v.message, 200) };
  }
  // The model a failed run was made on: its card names that one, whatever the thread is on now (claude-connection issue 51).
  const failedModelOf = v => typeof v?.model === 'string' && v.model ? { model: v.model, provider: typeof v.provider === 'string' ? v.provider : '' } : null;
  // A scheduled report's own request (WizCore.isAutomaticPrompt) is never a row's line; Retry still sends it.
  const autoAsk = s => !!globalThis.WizCore?.isAutomaticPrompt?.(s, true);
  function normalize(item) {
    if (item.listVersion === 1) {
      const s = { safeError:'', reconnect:null, runError:null, critical:false, waitingOn:'', helperStatus:null, attention:null, ...item, runError: runErrorOf(item.runError), failedModel: failedModelOf(item.failedModel), status: globalThis.WizChatsListModel.executionStatus(item.status, item.runId, item.lastRunStatus), runtime: 'direct', request: '', renames: [], detailNeeded: true };
      // Chats channels (wizard-ux issue 1261): the row's channel id and first owner request, checked after the spread.
      if (!(typeof s.channel === 'string' && /^[a-z0-9-]{1,48}$/.test(s.channel))) delete s.channel;
      // Tags (wizard-agent-service issue 608, on for everyone): every channel the chat carries, primary first.
      if (Array.isArray(s.tags)) s.tags = s.tags.filter(t => typeof t === 'string' && /^[a-z0-9-]{1,48}$/.test(t)).slice(0, 200); else delete s.tags;
      if (typeof s.firstRequest === 'string') s.firstRequest = s.firstRequest.slice(0, 400); else delete s.firstRequest;
      if (s.previewRole === 'user' && autoAsk(s.preview)) { s.preview = ''; s.previewRole = undefined; }
      // wizard-ux issue 1808: the box's quiet-reply mark (live.js quietReply), only ever true.
      if (s.quietReply !== true) delete s.quietReply;
      // wizard-ux issue 3349: a project chat's reply that only recaps the threads it opened (core/chats-projects.js), only ever true.
      if (s.recap !== true) delete s.recap;
      // A box still serving the older list keeps Markdown links in the line: show their words (wizard-os issue 974).
      if (typeof s.preview === 'string') s.preview = s.preview.replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"\n]*")?\)/g, '$1');
      return s;
    }
    const id = item.id || item.session_id; if (!id) return null;
    const raw = String(item.status || item.run_status || '');
    const status = globalThis.WizChatsListModel.executionStatus(ALIASES[raw] || raw || undefined, item.wizard_run_id, ALIASES[item.wizard_last_run_status] || item.wizard_last_run_status);
    const lastUserAt = optIso(item.wizard_last_user_at ?? item.last_user_at);
    const lastAssistantAt = optIso(item.wizard_last_assistant_at ?? item.last_assistant_at);
    const latest = item.latest_message && typeof item.latest_message === 'object' ? item.latest_message : null;
    const lastUser = item.last_user_message && typeof item.last_user_message === 'object' ? item.last_user_message : null;
    const working = WORKING.has(status) || status === 'waiting_for_approval';
    const shown = s => autoAsk(s) ? '' : s;
    const latestAuto = latest?.role === 'user' && autoAsk(text(latest.content ?? latest.text));
    const latestText = latestAuto ? '' : clean(text(latest?.content ?? latest?.text));
    const request = clean(text(lastUser?.content ?? lastUser?.text) || text(item.wizard_request_preview)), userText = shown(request);
    const lineText = latest?.role === 'assistant' ? clean(text(item.preview)) : shown(clean(text(item.preview)));
    const preview = working ? (item.wizard_helper_status ? (latestText || lineText || userText) : (userText || latestText)) : (latestText || userText || lineText);
    const latestAt = optIso(latest?.timestamp ?? latest?.created_at);
    const userAt = optIso(lastUser?.timestamp ?? lastUser?.created_at);
    return {
      id, runtime: 'direct',
      title: String(item.title || item.name || 'Untitled chat'),
      source: item.source || '',
      // wizard-ux issue 2377: the producer's stamp on an automatic transcription result (Smart inbox brings it to Inbox).
      ...(item.origin === 'transcription' || item.wizard_origin === 'transcription' ? { origin: 'transcription' } : {}),
      // wizard-ux issue 1927: Hermes' own pinned flag, as the Agent Service's list rows carry it (Smart inbox reads it).
      ...(item.pinned === true || item.pinned === 1 ? { hermesPinned: true } : {}),
      status,
      // other_chat (wizard-os issue 1514): the agent holds this message until another chat's turn finishes.
      queueReason: ['provider_access', 'other_chat'].includes(item.queue_reason) ? item.queue_reason : '',
      safeError: typeof item.wizard_safe_error === 'string' ? item.wizard_safe_error : '',
      // The AI provider's sign-in expired (Agent Service provider-reconnect.mjs): the connection app that fixes it.
      reconnect: reconnectOf(item.wizard_reconnect),
      runError: runErrorOf(item.wizard_last_run_error),
      failedModel: failedModelOf(item.wizard_failed_model),
      archived: !!item.archived, hidden: !!item.hidden,
      // A Chat view thread (humanitylabs-org/wizard-ux#3113): the box's own mark, so every device knows it
      // (wizard-agent-service#1000 keeps the `wizard_chat` its runs carry on the session).
      ...(item.wizard_chat === true ? { chat: true } : {}),
      messageCount: Number.isSafeInteger(item.message_count) ? item.message_count : undefined,
      lastUserAt, lastAssistantAt,
      updatedAt: lastUserAt ?? iso(item.wizard_started_at ?? item.updated_at ?? item.last_active ?? item.started_at),
      activityAt: optIso(item.wizard_activity_at) || optIso(item.last_active),
      // When the thread was started (never moves): a channel feed keeps its posts in this order (issue 1289).
      startedAt: optIso(item.wizard_started_at ?? item.started_at),
      runId: String(item.wizard_run_id || ''),
      // The idempotency key of the newest run Wizard knows for this thread (= the outbox item id for our sends).
      lastRunKey: String(item.wizard_last_run_idempotency_key || ''),
      lastRunStatus: ALIASES[item.wizard_last_run_status] || String(item.wizard_last_run_status || ''),
      preview, previewRole: latestAuto ? undefined : latest?.role === 'assistant' ? 'assistant' : latest?.role === 'user' ? 'user' : undefined,
      previewAt: latestAt,
      requestAt: userAt || lastUserAt,
      assignedAt: optIso(item.wizard_assigned_at),
      critical: (item.wizard_attention_level || item.attention_level) === 'critical',
      waitingOn: item.wizard_waiting_on === 'helper' ? 'helper' : '',
      helperStatus: item.wizard_helper_status && typeof item.wizard_helper_status === 'object' ? item.wizard_helper_status : null,
      background: ['helper', 'heavy'].includes(item.wizard_background) ? item.wizard_background : '',
      // A saved background result waiting for one-tap Continue (Agent Service background-results.mjs), shown by
      // chat-power.js (on for everyone since wizard-agent-service #14).
      // The Service adds its plain reason (wizard-agent-service issue 469).
      backgroundResult: /^bg_[0-9a-f]{32}$/.test(item.wizard_background_result?.id || '') && item.wizard_background_result?.session_id === id
        ? { id: item.wizard_background_result.id, ...(typeof item.wizard_background_result.reason === 'string' && item.wizard_background_result.reason ? { reason: item.wizard_background_result.reason.slice(0, 160) } : {}) } : null,
      // What the finished thread asks of James (the agent's hidden status line): needs_you / check / done / fyi.
      attention: attentionOf(item.wizard_attention),
      // A durable quiet one-shot checker bound to this thread. The prompt never reaches the list.
      followUp: followUpOf(item.wizard_follow_up),
      // Thread titles (Agent Service thread-titles.mjs): every rename with its time, so the thread shows
      // "Renamed from …" right after the reply that renamed it. The list shows only the current title.
      renames: Array.isArray(item.wizard_title_renames) ? item.wizard_title_renames.filter(r => r && typeof r.from === 'string' && isFinite(r.at)).slice(-6).map(r => ({ from: r.from.slice(0, 120), to: String(r.to || '').slice(0, 120), at: Number(r.at), by: r.by === 'you' ? 'you' : 'agent' })) : [],
      // The thread's model route (chat-models.js shows and changes it).
      model: typeof item.model === 'string' ? item.model : '', provider: typeof item.provider === 'string' ? item.provider : '',
      modelLockAt: Number(item.wizard_model_lock_updated_at) || 0,
      // The last thing asked (Retry on a failed thread sends it again: controller.ts retryServerFailedSession).
      retryRunId: typeof item.wizard_retry_run_id === 'string' ? item.wizard_retry_run_id : '',
      request: typeof item.wizard_retry_input === 'string' ? item.wizard_retry_input : request,
      // Agents MVP: the agent this thread is pinned to (server metadata). '' = the main agent.
      agent: typeof item.agent === 'string' ? item.agent : item.agent && typeof item.agent === 'object' && typeof item.agent.id === 'string' ? item.agent.id : '',
      ...(typeof item.channel === 'string' && /^[a-z0-9-]{1,48}$/.test(item.channel) ? { channel: item.channel } : {}),
      ...(typeof item.firstRequest === 'string' ? { firstRequest: item.firstRequest.slice(0, 400) } : {}),
      // wizard-ux issue 1808: the newest answer was to the owner's reply that asked for none (live.js quietReply).
      ...(item.wizard_quiet_reply === true || item.quietReply === true ? { quietReply: true } : {}),
      ...(item.wizard_recap === true || item.recap === true ? { recap: true } : {}),
    };
  }

  /* ---- thread-seen: exact port of wizard-mobile semantics ---- */
  const vis = v => (typeof v === 'string' ? v : '').replace(/\s+/gu, ' ').trim().slice(0, 80).toLocaleLowerCase();
  function fingerprint(v) { let h = 2166136261; for (const c of vis(v)) { h ^= c.codePointAt(0) ?? 0; h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const keyOf = s => `${s.runtime}:${s.id}`;
  // Side state (seen, snoozed) for another agent's thread is keyed agent/<id>/<runtime>:<id> on the server; the
  // dispositions route takes agent_id in the body and refuses any query string (so agent snoozes used to fail).
  const seenKeyOf = s => s.agent && s.agent !== 'hermes' ? `agent/${s.agent}/${keyOf(s)}` : keyOf(s);
  // The newest assistant message the list knows. lastAssistantAt counts model replies only; reports that apps and
  // scheduled jobs append (Topics roundup, daily moves, audits) arrive as the latest message (previewAt) without moving
  // it, so those threads came in already read (James, 23 Oct 2026). Take whichever is newer.
  function assistantAt(s) {
    const c = [s.lastAssistantAt, s.previewRole === 'assistant' ? s.previewAt : undefined].filter(v => isFinite(Date.parse(v ?? '')));
    return c.length > 1 && Date.parse(c[1]) > Date.parse(c[0]) ? c[1] : c[0];
  }
  function recordFor(s, seenAt) {
    const a = assistantAt(s);
    return { ...(typeof s.messageCount === 'number' ? { messageCount: s.messageCount } : {}), ...(s.status && s.status !== 'submitting' ? { status: s.status } : {}),
      updatedAt: s.updatedAt, previewFingerprint: s.agent && otherAgent(s.agent) ? 'private' : fingerprint(s.preview), ...(a ? { assistantActivityAt: a } : {}), seenAt };
  }
  // wizard-ux issue 2711: replying means the owner is caught up. A thread whose newest reply is older than the owner's
  // own latest message has nothing unread, even when that reply was never on screen here (answered by voice, from a
  // notification, the Inbox or another device). Mark unread still wins.
  const answered = s => { const own = Date.parse(s.lastUserAt ?? ''), cur = Date.parse(assistantAt(s) ?? ''); return isFinite(own) && isFinite(cur) && own >= cur; };
  function hasNew(s, state) {
    if (!state) return false;
    const r = state.threads[seenKeyOf(s)]; if (!r) return !answered(s);
    if ((r.unreadAt ?? -1) > r.seenAt) return true;
    if (answered(s)) return false;
    const cur = Date.parse(assistantAt(s) ?? ''), seenA = Date.parse(r.assistantActivityAt ?? '');
    const comparable = typeof s.messageCount === 'number' && typeof r.messageCount === 'number';
    // A row read from a thread's detail alone (a hidden thread opened by link) has no preview: no evidence of a change,
    // and treating it as one kept it unread however often it was marked (a thread-seen write storm, agent-service 631).
    // A row older than the record (the record was read at a newer revision: another device, or the thread's detail)
    // has nothing the owner has not seen; its older preview or count never matched, so it stayed unread however often
    // the open thread was marked read: a thread-seen write on every repaint (wizard-os issue 1020).
    const u = Date.parse(s.updatedAt), su = Date.parse(r.updatedAt), older = isFinite(u) && isFinite(su) && u < su;
    const previewChanged = !older && !otherAgent(s.agent) && !comparable && !!vis(s.preview) && fingerprint(s.preview) !== r.previewFingerprint;
    const countUp = !older && comparable && s.messageCount > r.messageCount;
    const becameReady = !older && !!s.status && s.status !== r.status && READY_OR_ATTENTION.has(s.status) && (!r.status || !READY_OR_ATTENTION.has(r.status));
    if (isFinite(cur)) return isFinite(seenA) ? cur > seenA : cur > r.seenAt;
    if (previewChanged || countUp || becameReady) return true;
    if (s.preview || typeof s.messageCount === 'number') return false;
    return isFinite(u) && (!isFinite(su) || u > su);
  }
  function later(l, r) {
    if (!l) return r;
    const lu = Date.parse(l.updatedAt), ru = Date.parse(r.updatedAt);
    let pick;
    if (lu !== ru) pick = ru > lu ? r : l;
    else { const lc = l.messageCount ?? -1, rc = r.messageCount ?? -1; pick = lc !== rc ? (rc > lc ? r : l) : (r.seenAt > l.seenAt ? r : l); }
    const seenAt = Math.max(l.seenAt, r.seenAt);
    const unreadAt = Math.max(l.unreadAt ?? -1, r.unreadAt ?? -1);
    const la = Date.parse(l.assistantActivityAt ?? ''), ra = Date.parse(r.assistantActivityAt ?? '');
    const aa = !isFinite(la) ? r.assistantActivityAt : !isFinite(ra) ? l.assistantActivityAt : ra > la ? r.assistantActivityAt : l.assistantActivityAt;
    // Mark done (wizard-ux issue 1317): the newer "handled through" of the two is kept, whichever record wins.
    const lh = Date.parse(l.handledThrough ?? ''), rh = Date.parse(r.handledThrough ?? '');
    const ht = !isFinite(lh) ? (isFinite(rh) ? r.handledThrough : '') : !isFinite(rh) ? l.handledThrough : rh > lh ? r.handledThrough : l.handledThrough;
    return { ...pick, ...(aa ? { assistantActivityAt: aa } : {}), ...(ht ? { handledThrough: ht } : {}), seenAt, ...(unreadAt >= 0 ? { unreadAt } : {}) };
  }
  /* Marking a row read never forgets a newer revision this device already knows was read (wizard-ux issue 1266):
   * the Channels feed can mark a row from a list read older than the record (a stale refresh, another device's
   * write). The record keeps the newer of the two revisions, read as of now; replies newer than both stay unread. */
  function seenRecord(prior, s, seenAt) {
    const fresh = recordFor(s, seenAt); if (!prior) return fresh;
    const { unreadAt, ...kept } = later(prior, fresh);
    // Read lands past any unread mark, as markUnread lands past the last read: a mark made on a device whose clock
    // runs ahead otherwise outlived this read on the box and kept the open thread unread (wizard-os issue 1020).
    return { ...kept, seenAt: Math.max(seenAt, prior.seenAt || 0, (prior.unreadAt ?? -1) + 1) };
  }
  /* Mark done (wizard-ux issue 1317): the revision a thread was handled through is its own newest reply time (else
   * updatedAt), a server time, so device clocks never matter. A later reply moves past it and the markers come back. */
  const handledRev = s => assistantAt(s) || s.updatedAt || '';
  function handledOf(s, state) {
    const r = state?.threads?.[seenKeyOf(s)], h = Date.parse(r?.handledThrough ?? ''), cur = Date.parse(handledRev(s));
    return isFinite(h) && isFinite(cur) && cur <= h;
  }
  function merge(a, b) {
    if (!a) return b; if (!b) return a;
    const threads = { ...a.threads };
    for (const [k, r] of Object.entries(b.threads)) threads[k] = later(threads[k], r);
    // Same order as the box keeps its 500 (Agent Service thread-seen.mjs: the later of seenAt and unreadAt, then key), so
    // both sides drop the same record at the cap. Ordering by seenAt alone kept a record here that the box had dropped,
    // and the re-send below then never caught up (wizard-ux issue 1428).
    const at = r => Math.max(r.seenAt, r.unreadAt ?? -1);
    const entries = Object.entries(threads).sort((x, y) => at(y[1]) - at(x[1]) || x[0].localeCompare(y[0])).slice(0, MAX);
    return { initializedAt: Math.min(a.initializedAt, b.initializedAt), threads: Object.fromEntries(entries) };
  }
  /* Re-sending reads the box does not have yet (after a reconnect or reload; a failed write must not strand a read).
   * wizard-ux issue 1428: a record the box never keeps (past its cap, a private thread it withholds) made every list
   * read PUT the whole 138 KB state again and repaint, about 6 times a second on a phone, and Chats never loaded.
   * Now each record version is re-sent once, one write at a time; a failed write lets it try again on a later read.
   * A reply that changes nothing here does not repaint.
   * wizard-ux issue 2278: that later read came on the very next repaint, so under the box's rate limiter (429) every
   * retry failed too: 17,590 PUTs in ten minutes on a Mac, and Safari froze. A failed re-send now waits SEEN_WAIT
   * (doubling on each further failure, at most SEEN_WAIT_MAX) before the next try; a successful one clears the wait. */
  const SEEN_SENT = new Map(); // seen key -> the seenAt already re-sent
  const SEEN_WAIT = 30e3, SEEN_WAIT_MAX = 5 * 60e3;
  let seenSending = false, seenFails = 0, seenRetryAt = 0;
  function sameRecord(a, b) {
    if (a === b) return true; if (!a || !b) return false;
    const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]);
  }
  function sameSeen(a, b) {
    if (a === b) return true; if (!a || !b || a.initializedAt !== b.initializedAt) return false;
    const ka = Object.keys(a.threads); return ka.length === Object.keys(b.threads).length && ka.every(k => sameRecord(a.threads[k], b.threads[k]));
  }
  function seenBehind(state, remote) {
    return Object.entries(state?.threads || {}).filter(([k, r]) => r.seenAt > (remote?.threads?.[k]?.seenAt || 0) && SEEN_SENT.get(k) !== r.seenAt);
  }
  /* Saving a read (wizard-os issue 1806). Marking a thread read shows at once here, but every mark used to PUT the whole
   * state at once too: a desktop marks the open thread on each Live repaint that brings a new reply, and with the change
   * feed the list is re-read about every 2 s while a run works in steps, so one run wrote ~30 times a minute and the
   * write guard paused thread-seen. Now the first save goes out at once and the marks within SEEN_SAVE_GAP after it are
   * folded into one save of the newest state (at most ~12 a minute, whatever asks). A save waiting or in flight holds
   * resendSeen back, and what it sends counts as sent, so the list read that follows sends no second copy. */
  const SEEN_SAVE_GAP = 5e3;
  let seenSaveAt = 0, seenSaveT = 0, seenSaveWant = null, seenSaving = false;
  function saveSeen(store) {
    seenSaveWant = store;
    if (seenSaveT || seenSaving) return; // the save waiting or in flight sends the newest state
    const wait = seenSaveAt + SEEN_SAVE_GAP - Date.now();
    if (wait > 0) seenSaveT = setTimeout(() => { seenSaveT = 0; flushSeen(); }, wait); else flushSeen();
  }
  function flushSeen(e) {
    if (seenSaveT) { clearTimeout(seenSaveT); seenSaveT = 0; }
    const store = seenSaveWant, leaving = !!e?.type; if (!store || (seenSaving && !leaving)) return; // leaving: send now, even beside a save in flight
    seenSaveWant = null; seenSaving = true; seenSaveAt = Date.now();
    const state = merge(readLocal(), store.seen); if (!state) { seenSaving = false; return; }
    const sent = Object.entries(state.threads).map(([k, r]) => [k, r.seenAt]);
    for (const [k, at] of sent) SEEN_SENT.set(k, at);
    putSeen(state, { keepalive: leaving }).then(r => { store.seen = merge(store.seen, r); writeLocal(store.seen); store.emit(); },
      () => { for (const [k, at] of sent) if (SEEN_SENT.get(k) === at) SEEN_SENT.delete(k); }) // a later list read re-sends it
      .finally(() => { seenSaving = false; if (seenSaveWant) saveSeen(seenSaveWant); });
  }
  // A save still waiting goes out when the page is hidden or left (keepalive, so closing the page does not cancel it).
  if (typeof addEventListener === 'function') addEventListener('pagehide', flushSeen);
  if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', e => { if (document.hidden) flushSeen(e); });
  function resendSeen(store, state, remote) {
    if (seenSending || seenSaving || seenSaveT || Date.now() < seenRetryAt) return null;
    const behind = seenBehind(state, remote); if (!behind.length) return null;
    for (const [k, r] of behind) SEEN_SENT.set(k, r.seenAt);
    if (SEEN_SENT.size > MAX * 4) for (const k of [...SEEN_SENT.keys()]) if (!state.threads[k]) SEEN_SENT.delete(k);
    seenSending = true;
    return putSeen(state).then(r => {
      seenFails = 0; seenRetryAt = 0;
      const next = merge(store.seen, r); if (sameSeen(next, store.seen)) return;
      store.seen = next; writeLocal(next); store.emit();
    }, () => {
      seenRetryAt = Date.now() + Math.min(SEEN_WAIT * 2 ** seenFails, SEEN_WAIT_MAX); seenFails++;
      for (const [k, r] of behind) if (SEEN_SENT.get(k) === r.seenAt) SEEN_SENT.delete(k);
    }).finally(() => { seenSending = false; });
  }
  function readLocal() {
    try {
      const raw = localStorage.getItem(SEEN_KEY) ?? localStorage.getItem(SEEN_BASE); if (!raw) return null;
      const v = JSON.parse(raw); return isFinite(v.initializedAt) && v.threads && typeof v.threads === 'object' ? v : null;
    } catch (e) { return null; }
  }
  function writeLocal(state) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(state)); } catch (e) {} }

  return { assistantAt, fingerprint, handledOf, handledRev, hasNew, iso, keyOf, later, MAX, merge, normalize, readLocal, recordFor, resendSeen, saveSeen, SCOPE, SEEN_BASE, SEEN_KEY, seenKeyOf, seenRecord, WEEK, WORKING, writeLocal, bindLate: v => { if ('otherAgent' in v) otherAgent = v.otherAgent; if ('putSeen' in v) putSeen = v.putSeen; } };
};
