/* Wizard UX core: Chats › the durable outbox and reading a thread: every message is saved on the device before it is
 * sent, the transcript is matched against what is still waiting, and a thread's history is read, cached and retried.
 * Moved verbatim out of core/chats.js (wizard-ux issue 1665: split the giant front-end files, no behaviour change).
 * createChats (core/chats.js) calls this once, where the code used to be, with the closure names it reads, and keeps
 * the functions it returns under their old names. Loaded before chats.js by both shells. The body below keeps
 * chats.js's indentation so `git log -L` and patches port over. */
window.WizCore = window.WizCore || {};
window.WizCore.chatsParts = window.WizCore.chatsParts || {};
window.WizCore.chatsParts.outbox = function ({ ch, CH, CHECK_SVG, elOf, esc, H, INC, isWorking, KIT, LIVE, loadApproval, md, MIC_SVG, needsLand, OUTBOX, PEND, reach, reachLabel, renderChatList, renderLive, renderThread, renderThreadLive, replyCard, rowOf, syncListTitle, toTurns, track, troubleshoot, userMedia, W }) {
  /* ---- durable outbox: every message is saved on the phone before it is sent ---- */
  /* New chat always opens blank (James, 20 Oct 2026: "New chat should always go to a brand new chat. It should
   * never go to some existing thread that's trying to get sent"). A new chat shows only the sends made from THIS
   * open of it: each fresh open stamps c.newAt, and an older unsent new-chat message stays in the Chats list's
   * send pill (with its Retry/Edit) instead of reappearing here. qa-new-chat-blank.cjs guards this. */
  function pendingFor(w) {
    if (!OUTBOX || !w.thread) return [];
    if (w.thread !== '__new__') return OUTBOX.forThread(w.thread, '');
    const c = ch(w.id); if (!c.newAt) c.newAt = Date.now(); // a restored window: everything older is not this chat's
    return OUTBOX.forThread('', w.id).filter(it => (it.createdAt || 0) >= c.newAt);
  }
  /* Has the transcript already got this outbox message? A sent one matches a recent user turn (or steer) by file or
   * by its opening words. One whose send was attempted but whose receipt was lost (attempts > 0) matches
   * the same file IDs, or the exact same words in a user turn made after it was written. A queued one that never left
   * the phone never matches: sending the same words twice on purpose keeps both (Codex P2 on #418). */
  function echoed(turns, p) { // p.inHistory: only its own row counts, not a newer answer
    const us = turns.filter(t => t.u && !t.u.localId).map(t => t.u).concat(turns.flatMap(t => t.steers || []).filter(u => !u.localId));
    const files = (p.files || []).filter(f => f && f.id);
    const sameFiles = u => files.length && files.every(f => (u.files || []).some(x => x.id === f.id));
    // A steer the agent took in mid-run is not always a user row in the transcript: a context compaction during the
    // run folds it into its summary (James, 1 Nov 2026: the voice note sat below the reply that answered it). Once a
    // final answer newer than the send is on screen, an accepted steer has been read; queued steers still wait for
    // their own run and keep matching by words.
    if (!p.inHistory && p.state === 'sent' && p.steered && !p.steerQueued && isFinite(p.sentAt)
        && turns.some(t => t.a && t.a.final && !t.a.failed && isFinite(t.a.at) && t.a.at > p.sentAt + 10e3)) return true;
    // A steer is read when the run gets to it, minutes later behind a long step, and may share Hermes' row with the next
    // one; the Agent Service's replay of an unread one comes later still (issue 3461). Its words decide, not the clock.
    if (p.state === 'sent') return us.some(u => sentMatch(u, p) || (p.steered && isFinite(u.at) && u.at >= (p.createdAt || p.sentAt) - 10e3
      && (files.length ? sameFiles(u) : typeof KIT !== 'undefined' && !!KIT.steerHas?.(u.text, KIT.tapsOf ? KIT.tapsOf(p.text).text : p.text))));
    if (!['queued', 'sending', 'waiting', 'unconfirmed'].includes(p.state) || !(p.attempts > 0) || p.steerRunId) return false;
    const t = String(typeof KIT !== 'undefined' && KIT.tapsOf ? KIT.tapsOf(p.text).text : p.text || '').trim(), after = u => isFinite(u.at) && u.at >= (p.createdAt || 0) - 10e3; // made after this message was written (10 s for clock skew)
    return us.some(u => after(u) && (files.length ? sameFiles(u) && (!t || String(u.text || '').trim().includes(t)) : !!t && String(u.text || '').trim() === t));
  }
  // A sent Retry of a saved request is that request again: Wizard's copy of it (Not sent, then Sending, then
  // Hermes' own row) is already on screen, so this device's copy never draws twice. Drawing only: a retry is retired
  // from the outbox (retireLanded) only once a transcript row really carries it (echoed), never on a guess.
  function retryShown(turns, p) {
    return p.state === 'sent' && !!p.retryRunId && turns.some(t => t.u?.queue && [p.retryRunId, p.runId].includes(t.u.queue.runId));
  }
  // Match stable receipt identity first; legacy history gets bounded, exact content
  // matching. A shared attachment or forty-character prefix is not message identity.
  function sentMatch(u, p) {
    if ((p.userMessageId && String(u.id || '') === String(p.userMessageId)) || (p.id && u.clientMessageId === p.id)) return true;
    if (p.runId && String(u.id || '') === `queue-${p.runId}`) return true; // Wizard's own copy of this run (not yet in Hermes)
    const at = p.sentAt || p.createdAt, began = p.createdAt || at;
    if (!isFinite(u.at) || !isFinite(at) || u.at < began - 10e3 || u.at > at + 120e3) return false;
    const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
    const text = norm(typeof KIT !== 'undefined' && KIT.tapsOf ? KIT.tapsOf(p.text).text : p.text), files = (p.files || []).filter(f => f?.id); // a tap message's history copy has no marker (issue 1889)
    const sameFiles = files.length && files.every(f => (u.files || []).some(x => x.id === f.id));
    return files.length ? !!sameFiles && (!text || norm(u.text) === text) : !!text && norm(u.text) === text;
  }
  // sent-message-reconcile: accepted local words belong on the timeline, never
  // beneath the answer as a permanent Sent/Dismiss row. Keep original outbox custody
  // until canonical history arrives; this display copy is never a delivery receipt.
  function localSent(turns, p) { return turns.some(t => t.u?.localId === p.id || t.steers?.some(u => u.localId === p.id)); }
  function reconcileSent(turns, pending, session) {
    const out = turns.slice(), start = t => t.at ?? t.later?.at ?? t.work?.[0]?.at ?? t.a?.at;
    for (const p of pending) {
      if (p.state !== 'sent' || p.steerQueued || (p.runId && (session?.reconnect?.runId === p.runId || session?.lastRunKey === `wizard-saved-retry-${p.runId}`)) || echoed(turns, { ...p, inHistory: true }) || retryShown(turns, p)) continue;
      const at = p.sentAt || p.createdAt;
      if (!isFinite(at) || (!p.text && !p.files?.length)) continue;
      // A Thread tracker quote rides with the local copy so its header shows at once (canonical history carries it as the marker).
      const quote = p.reply?.quote ? KIT.reply.clean(p.reply) : null;
      const u = { text: p.text || '', files: p.files || [], images: [], at, localId: p.id, ...(p.steered ? { waiting: true } : {}), ...(quote ? { reply: quote } : {}) };
      if (p.steered) {
        const target = out.findLastIndex(t => start(t) <= at + 10e3 && (!t.a || t.a.at >= at - 10e3));
        if (target >= 0) { out[target] = { ...out[target], steers: [...(out[target].steers || []), u] }; continue; }
      }
      const i = out.findIndex(t => !t.u && !t.note && !t.later?.context && isFinite(start(t))
        && ((start(t) >= (p.createdAt || at) - 10e3 && start(t) <= at + 120e3)
          || (isFinite(t.later?.after) && t.later.after < (p.createdAt || at) && start(t) >= at - 10e3)));
      if (i >= 0) { const { later, ...turn } = out[i]; out[i] = { ...turn, u, at }; }
      else {
        const index = out.findIndex(t => isFinite(start(t)) && start(t) > at);
        const turn = { u, a: null, notes: [], steps: 0, media: [], work: [], steers: [], at };
        out.splice(index < 0 ? out.length : index, 0, turn);
      }
    }
    return out;
  }
  function retireLanded(sid, turns) {
    let gone = false;
    // The Agent Service's copy of a waiting steer goes when the run ends, read or not: only Hermes' row retires ours.
    turns = turns.map(t => t.steers?.some(u => u.waiting) ? { ...t, steers: t.steers.filter(u => !u.waiting) } : t);
    if (OUTBOX && turns.length) for (const p of OUTBOX.forThread(sid)) if (p.state === 'sent' && echoed(turns, { ...p, inHistory: true })) { OUTBOX.landed(p.id); gone = true; }
    return gone;
  }
  function pendingState(p, s) {
    if (OUTBOX?.quarantined(p.id)) return '<span class="pst wait">Waiting for device storage verification · not sending</span>';
    const recover = H.recoverUnsent ? `<button type="button" class="pbtn" data-obrecover="${esc(p.id)}">Recover</button>` : '';
    if (p.state === 'unconfirmed') return `<span class="pst fail">${esc(p.error)}</span>${recover}`;
    if (p.state === 'empty') return `<span class="pst fail">No speech detected · recording kept</span><button type="button" class="pbtn" data-obretry="${esc(p.id)}">Retry transcription</button><button type="button" class="pbtn ghost" data-obdismiss="${esc(p.id)}">Dismiss</button>`;
    if (p.state === 'held' && p.lateHeld) return `<span class="pst">${esc(OUTBOX.lateLabel(p))}</span>${OUTBOX.canRetry(p) ? `<button type="button" class="pbtn" data-obretry="${esc(p.id)}">Send</button>` : recover}<button type="button" class="pbtn ghost" data-obdiscard="${esc(p.id)}">Discard</button>`;
    if (p.state === 'held') return `<span class="pst">Kept on this device · not queued</span>${recover}<button type="button" class="pbtn ghost" data-obdismiss="${esc(p.id)}">Dismiss</button>`;
    // Offline replies (humanitylabs-org/wizard-ux#3133, switch wizard/offline-replies, off by default): a reply waiting
    // for the connection says "Waiting to send" with a clock, and can be edited or deleted before it goes.
    const offline = OUTBOX?.offlineReplies?.() ? offlineState(p, s) : '';
    if (offline) return offline;
    // Held while WizardOS updates (issue 3393): it goes by itself afterwards, so no Retry.
    const updateHold = OUTBOX?.updateHold?.(p);
    if (updateHold) return `<span class="pst wait ob-waiting">${CLOCK_SVG}${esc(updateHold)}</span>`;
    // The phone has no network (issue 3140): a message on its way waits calmly, with no retry or Troubleshooter; it
    // sends by itself the moment the device is back online (outbox.js holds it meanwhile).
    if (['waiting', 'queued'].includes(p.state) && !OUTBOX?.voiceWait?.(p) && window.WizReach?.offline?.()) return `<span class="pst wait ob-waiting">${CLOCK_SVG}${esc(window.WizReach.savedOffline)}</span>`;
    if (p.state === 'failed') return `<span class="pst fail">Not sent · ${esc(p.error || 'Wizard didn’t take it')}</span>${OUTBOX.canRetry(p) && !window.WosModels?.foreignApp?.(s) ? `<button type="button" class="pbtn" data-obretry="${esc(p.id)}">Retry</button>` : ''}${p.audio || p.audioFile || p.body ? recover : `<button type="button" class="pbtn ghost" data-obedit="${esc(p.id)}">Edit</button>`}<button type="button" class="pbtn ghost" data-obdismissfailed="${esc(p.id)}">Dismiss</button>`;
    // The box's voice is down, Wizard is up (issue 2592): the note waits for voice, not for the connection.
    const voiceWait = OUTBOX?.voiceWait?.(p);
    if (voiceWait) return `<span class="pst wait">${esc(voiceWait)}</span><button type="button" class="pbtn" data-obretry="${esc(p.id)}">Retry now</button>`;
    if (p.state === 'waiting') return `<span class="pst wait">${esc(p.steerWaitSince ? (/^(Queued|Waiting) · /.test(p.error || '') ? p.error : 'Queued · sends when the current reply can take it') : OUTBOX?.routeWait?.(p) || reachLabel('send'))}</span><button type="button" class="pbtn" data-obretry="${esc(p.id)}">Retry now</button>${troubleshoot}`;
    const agent = esc(window.WizConfig.agent());
    if (p.state === 'sent') {
      // Admission is not delivery: keep the saved request held through its automatic resend.
      const held = p.runId && (s?.reconnect?.runId === p.runId
        || (s?.lastRunKey === `wizard-saved-retry-${p.runId}` && s.lastRunStatus !== 'completed'));
      if (held) {
        // Issue 1799: signed back in, the saved send waits for Retry (or its automatic resend), not for a sign-in.
        const live = s?.reconnect && (window.WosModels?.reconnect ? window.WosModels.reconnect(s) : s.reconnect);
        if (!live && ['failed', 'interrupted', 'cancelled'].includes(s?.lastRunStatus)) return '<span class="pst fail">Not sent · message saved</span>';
        return '<span class="pst wait">Waiting for sign-in</span>';
      }
      const label = p.steered ? `${CHECK_SVG}${p.steerQueued ? 'Added to the queued request' : `Delivered · ${agent} sees it next step`}` : 'Sent';
      return `<span class="pst ok">${label}</span><button type="button" class="pbtn ghost" data-obdismiss="${esc(p.id)}">Dismiss</button>`;
    }
    const upl = (p.files || []).filter(f => PEND?.isPending(f.id)).length;
    if (upl && OUTBOX.uploadStuck?.(p)) return `<span class="pst wait">Upload isn’t getting through · still trying</span><button type="button" class="pbtn" data-obretry="${esc(p.id)}">Retry</button><button type="button" class="pbtn ghost" data-obdiscard="${esc(p.id)}">Discard</button>`;
    if (upl) return `<span class="pst">${upl === 1 ? 'Uploading attachment…' : `Uploading ${upl} attachments…`}</span>`;
    return `<span class="pst">${p.steerRunId && !p.attempts ? 'Steering…' : 'Sending…'}</span>`;
  }
  const CLOCK_SVG = '<svg class="ob-clock" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
  function offlineState(p, s) {
    const id = esc(p.id), text = !p.audio && !p.audioFile && !p.audioType && !p.postLeft && !p.steerRunId;
    const edit = text ? `<button type="button" class="pbtn ghost" data-obqedit="${id}">Edit</button>` : '';
    // A reply whose run request may have reached Wizard (postLeft) is neither edited nor deleted here: its retry, under
    // the same Idempotency-Key, settles it without posting twice.
    const del = p.postLeft ? '' : `<button type="button" class="pbtn ghost" data-obqdelete="${id}">Delete</button>`;
    // A reply that waited offline and then kept failing; a recording keeps its Recover too.
    const recover = H.recoverUnsent && (p.audio || p.audioFile || p.body) ? `<button type="button" class="pbtn ghost" data-obrecover="${id}">Recover</button>` : '';
    if (p.state === 'failed') return p.offlineQueued ? `<span class="pst fail">Couldn’t send · ${esc(p.error || 'Wizard didn’t take it')}</span>${OUTBOX.canRetry(p) && !window.WosModels?.foreignApp?.(s) ? `<button type="button" class="pbtn" data-obretry="${id}">Retry</button>` : ''}${edit}${recover}${del || `<button type="button" class="pbtn ghost" data-obdismissfailed="${id}">Dismiss</button>`}` : '';
    if (!OUTBOX.offlineWaiting(p)) return '';
    const label = `<span class="pst wait ob-waiting">${CLOCK_SVG}${esc(OUTBOX.updateHold?.(p) || 'Waiting to send')}</span>`;
    return p.state === 'waiting' ? label + edit + del : label;
  }
  function pendingHtml(p, c, s) {
    const files = (p.files || []).filter(f => f !== p.audioFile);
    const voice = p.audio || p.audioFile ? `<div class="fchips"><span class="fchip">${MIC_SVG} Voice note${p.text || ['empty', 'held', 'failed'].includes(p.state) ? '' : OUTBOX?.voiceWait?.(p) ? ' · words come when voice is ready' : ' · words come when it sends'}</span></div>` : '';
    const words = p.text || p.typed || ''; // a voice note not yet transcribed shows the typed words riding with it
    // Reply-button taps on their way (wizard-ux issue 1889): the same quiet machine line as once they land.
    const RB = globalThis.WosActionCards?.tapLinesHtml ? globalThis.WosActionCards : null, taps = RB && p.text ? KIT.tapsOf?.(p.text)?.taps || [] : [];
    // Words typed beside waiting picks (issue 2334) show under the Tapped line, in the same pending message.
    const tapWords = taps.length && KIT.tapWords ? KIT.tapWords(p.text) : '';
    if (taps.length) return `<div class="msg u pending ${p.state} ch-taps-pending" data-ob="${esc(p.id)}"><div class="ch-renamed ch-taps" data-rb-taps>${RB.tapLinesHtml(taps)}</div>${tapWords || files.length ? `<div class="bub">${userMedia(c || { media: [] }, files, [])}${tapWords ? md(tapWords) : ''}</div>` : ''}<div class="pmeta">${pendingState(p, s)}</div></div>`;
    return `<div class="msg u pending ${p.state}${p.steered ? ' steer' : ''}${p.reply ? ' has-rq' : ''}" data-ob="${esc(p.id)}"><div class="bub">${replyCard(KIT.reply.clean(p.reply))}${voice}${userMedia(c || { media: [] }, files, [])}${words ? md(words) : ''}</div><div class="pmeta">${pendingState(p, s)}</div></div>`;
  }
  // A thread that is still on its way: this device has an unsent/unconfirmed message for it, or the list shows its
  // run queued, launching or running. Hermes answers 404 for its history until the first message is admitted.
  function threadAlive(w, sid) {
    if (pendingFor(w).length) return true;
    const s = rowOf(w.id, sid); // the routed window's own row, not a same-id main-agent row
    return !!s && (isWorking(s) || ['queued', 'launching', 'running'].includes(s.status));
  }
  // Failed thread reads retry by themselves: 1 s, 2 s, 4 s, 8 s, then every 15 s while the thread stays open.
  function retryRead(w, sid, nav, n) {
    const c = ch(w.id); clearTimeout(c.retryT);
    // A copy kept on screen after a failed read carries the saved-copy label: it retries too (wizard-ux issue 3221).
    c.retryT = setTimeout(() => { if (CH[w.id] === c && W[w.id] === w && w.thread === sid && c.readNav === nav && (c.loadedFor !== sid || c.savedFor === sid) && !c.loading) loadThread(w, true); }, Math.min(15000, 1000 * 2 ** (n - 1)));
  }
  /* Wizard answers again (wizard-ux issue 3221: after a 34 s drop James's thread kept its saved copy, without the reply
   * already in his Inbox, while reads of that thread were answering). A read of the thread that landed anywhere (the
   * Inbox preload, another window), or a list read that answered, re-reads at once every window still showing a saved
   * copy or a dropped-read error. A read of its own still out on the dead path is dropped: it held the label for up to
   * 12 s and then waited out the retry backoff. LIVE calls this after the read's own continuation, so a window whose
   * read just landed is already unlabelled and is left alone. A recovery read this started is never dropped: the
   * answer of the read it replaced lands later and calls this again, which would otherwise restart it forever. */
  function answered(sid) {
    for (const id of Object.keys(CH)) { // W is a lookup by id, not a list: the open windows are the ones with state here
      const w = W[id], t = w?.thread, c = t && CH[id];
      if (!c || t === '__new__' || (sid && t !== sid) || INC?.active(w.id)) continue;
      if (c.savedFor !== t && c.noSavedFor !== t && !(c.err && !c.errStatus && c.failFor === t)) continue;
      if (c.loading && c.loading.sid === t) { if (c.loading.recovery) continue; c.loading = false; }
      clearTimeout(c.retryT); c.recovering = true; loadThread(w, true);
    }
  }
  LIVE?.onAnswer?.(answered);
  function threadErrHtml(c) {
    if (c.err !== 'Couldn’t load this thread') return `<div class="ch-empty">${esc(c.err)}</div>`;
    const r = c.errStatus ? null : reach();
    // The phone has no network (issue 3140): no saved copy to show, nothing to retry or troubleshoot until it is back.
    if (r?.layer === 'offline') return `<div class="ch-empty ch-readerr offline" role="status"><b>${esc(r.short)}</b><br>This chat isn’t saved on this device yet. It opens when you’re back online.</div>`;
    const why = c.errStatus ? `Wizard answered with an error (HTTP ${c.errStatus}).` : !r || ['checking', 'send'].includes(r.layer) ? 'The connection to Wizard dropped while reading it.' : r.message;
    return `<div class="ch-empty ch-readerr" role="status"><b>Couldn’t load this thread</b><br>${esc(why)} Retrying automatically.<br><button type="button" class="pbtn" data-chretry>Retry now</button>${r && !['checking', 'send'].includes(r.layer) ? ' ' + troubleshoot : ''}</div>`;
  }
  function renderChats(w) {
    if (INC?.render(w.id, elOf(w.id))) return;
    syncListTitle(w);
    const el = track.querySelector(`[data-chats="${w.id}"]`); if (!el) return;

    if (w.thread) { renderThread(w, el); loadThread(w); } else renderChatList(w, el);
  }
  // Turns kept from an earlier open may only paint a new open when the live list says the thread still holds the
  // same messages; otherwise the previous reply showed until the read landed (James, 24 Oct 2026). Within one open
  // (this open's own read or cached paint) the turns on screen stay put while the next read runs, so polls never blank it.
  function turnsCurrent(c, s) {
    if (c.loadedNav === c.readNav || c.cachedNav === c.readNav || !s || !LIVE.contentKey) return true;
    return !!LIVE.listTrusted?.() && c.readCk === LIVE.contentKey(s);
  }
  /* Offline saved copy first (wizard-ux issue 3139: in airplane mode with a VPN up, reads hung and a thread James had
   * read showed grey bars for up to a minute, because the saved copy painted only once the read failed). When Wizard
   * is known to be out of reach (the device is offline, the last list read failed, also before a relaunch, or a probe
   * got no answer) the saved copy paints at once, labelled. When that isn't known yet, a thread read still out after
   * SLOW_READ_MS asks whether Wizard answers at all (LIVE.answers, one tiny read); no answer settles it the same way.
   * A thread with no saved copy says so in one line (noSavedFor) instead of grey bars. The read still runs and its
   * answer replaces the copy. Online reads that answer, and boxes that answer the probe, change nothing. Returns true
   * when a copy already on screen was relabelled: that open must read again (and retry) so the label goes once Wizard
   * answers. A thread with no copy says it can't open only when Wizard is known to be offline (the device is offline,
   * or list reads fail): a missed probe alone keeps the loading state while the read and its retries run (wizard-ux
   * issue 3185: on 5G with a VPN, or during an Agent Service stall, one slow probe hid every agent thread behind that
   * line until a reopen). */
  const SLOW_READ_MS = 300, PROBE_MS = 600;
  const netDown = () => globalThis.navigator?.onLine === false || ['offline', 'reconnecting'].includes(globalThis.WizCore?.status?.state?.net);
  const unreachable = () => netDown() || (LIVE.downKnown ? LIVE.downKnown() : LIVE.error === 'offline');
  const offline = () => netDown() || (LIVE.offlineKnown ? LIVE.offlineKnown() : LIVE.error === 'offline');
  function savedFirst(w, sid, nav) {
    const c = ch(w.id), down = unreachable();
    const here = () => CH[w.id] === c && W[w.id] === w && w.thread === sid && c.readNav === nav;
    const answered = () => c.loadedFor === sid && c.loadedNav === nav; // this open's own read landed: live, never relabelled
    const onScreen = () => (c.loadedFor === sid || c.cachedFor === sid) && c.turns;
    const label = () => Object.assign(c, { savedFor: sid, savedNav: nav, savedAt: c.at || 0, savedPartial: false, cachedFor: sid, cachedNav: nav, loadedFor: '' });
    const paint = () => { const el = elOf(w.id); if (el) renderLive(w, el); };
    const settle = async () => {
      await LIVE.savedLoaded;
      if (!here() || answered() || (c.savedFor === sid && c.savedNav === nav)) return;
      if (onScreen()) label();
      else {
        const saved = LIVE.savedMessages(sid);
        if (saved?.rows?.length) { try { Object.assign(c, { turns: toTurns(saved.rows), cachedFor: sid, cachedNav: nav, loadedFor: '', savedFor: sid, savedNav: nav, savedAt: saved.at, savedPartial: !!saved.partial }); } catch (_) { return; } }
        else if (offline()) Object.assign(c, { noSavedFor: sid, noSavedNav: nav });
        else return; // online but slow: the loading state stays while the read runs
      }
      paint();
    };
    if (down && onScreen()) {
      if ((c.savedFor === sid && c.savedNav === nav) || answered()) return false;
      label(); paint(); return true;
    }
    if (!LIVE.savedMessages || (c.savedWaitFor === sid && c.savedWaitNav === nav)) return false;
    Object.assign(c, { savedWaitFor: sid, savedWaitNav: nav });
    if (down) { void settle(); return false; }
    if (LIVE.answers) setTimeout(() => {
      if (!here() || answered() || !(c.loading && c.loading.sid === sid && c.loading.nav === nav)) return;
      void LIVE.answers(PROBE_MS).then(ok => { if (!ok) void settle(); });
    }, SLOW_READ_MS);
    return false;
  }
  async function loadThread(w, force) {
    if (INC?.active(w.id)) return;
    const c = ch(w.id), sid = w.thread, nav = c.readNav, recovery = !!c.recovering; c.recovering = false;
    if (!sid || sid === '__new__' || (c.loading && c.loading.sid === sid && c.loading.nav === nav)) return;
    if (c.goneFor === sid && c.goneNav === nav) { if (!threadAlive(w, sid)) return; c.goneFor = ''; } // answered 404 in this open: gone, not worth polling, unless a send for it has since appeared
    const s = LIVE.session(sid);
    // Cache finished history while its session revision is unchanged. Its existing session poll remains live;
    // any new message/activity/status immediately invalidates this cache, with a 60 s safety re-read.
    // Working, approvals, failed reads and pending send/steer receipts keep their existing cadence.
    const revision = s ? JSON.stringify([s.id, s.messageCount, s.status, s.runId, s.updatedAt, s.activityAt,
      s.lastUserAt, s.lastAssistantAt, s.previewAt, s.preview]) : '';
    // The Agent Service omits status for settled historical sessions. A local in-flight override is live.
    const quiet = s && (!s.status || ['completed', 'cancelled', 'failed', 'interrupted'].includes(s.status))
      && Number.isSafeInteger(s.messageCount) && !LIVE.busy(w.thread) && !c.err && !pendingFor(w).length;
    // wizard-ux issue 2332: a quiet thread's safety re-read leaves on the shell's shared beat (core/poll-clock.js) with the
    // other slow reads, every 5 min when the box answers the change number (any change re-reads at once, above).
    const P = globalThis.WosPoll;
    const age = isWorking(s) ? 3500 : quiet ? (P?.changes.live() ? 300e3 : 60000) : 15000;
    const aged = Date.now() - c.at >= age && (!quiet || !P || P.beat());
    const fresh = c.loadedFor === w.thread && c.savedFor !== sid && !aged && c.readRevision === revision && turnsCurrent(c, s); // a labelled saved copy is never fresh
    // Status changes (Stopping…, Deferred, Archived) re-render the header even between message reads.
    // What the header and live work line show from the list row (hk2 below compares the same); queueReason: a message
    // the box holds behind another chat says so at once (wizard-os issue 1514).
    const headKey = r => r ? [r.status, !!r.archived, !!r.deferred, r.runId, r.backgroundResult?.id || '', r.backgroundResult?.reason || '', r.queueReason || ''].join('|') : '';
    const hk = headKey(s);
    // Speed: a thread not yet read this page paints its last on-device copy at once (no skeleton);
    // the read below still runs and replaces it.
    // A stored copy also replaces turns from an earlier open that the list says are out of date (preload often has the newer one).
    if (!((c.loadedFor === sid || c.cachedFor === sid) && turnsCurrent(c, s)) && LIVE.cachedMessages) {
      const cached = LIVE.cachedMessages(sid);
      if (cached && cached.length) {
        try {
          // These turns now belong to sid alone. loadedFor named the previous thread's read; keeping it let Back to
          // that thread treat sid's cached body as its own fresh copy (James, 23 Oct 2026: Morning projects → linked
          // thread → Back showed the linked thread under the Morning header until the 60 s re-read). The server read
          // below still runs and sets loadedFor.
          Object.assign(c, { turns: toTurns(cached), cachedFor: sid, cachedNav: nav, loadedFor: '', err: '' });
          const el = track.querySelector(`[data-chats="${w.id}"]`); if (el) renderLive(w, el);
        } catch (e) {}
      } else if (LIVE.verifiedCopy && !LIVE.listTrusted?.() && !(c.verifyFor === sid && c.verifyNav === nav)) {
        // The list can't vouch yet (the phone just came back to the front): this thread's own detail read can, in
        // ~0.1 s, so its saved copy paints long before the list or the history read lands (wizard-ux issue 2055).
        // Once per open: every repaint calls loadThread, and a copy the detail contradicts stays unpainted.
        Object.assign(c, { verifyFor: sid, verifyNav: nav });
        void LIVE.verifiedCopy(sid).then(rows => {
          if (!rows || !rows.length || CH[w.id] !== c || W[w.id] !== w || w.thread !== sid || c.readNav !== nav || (c.loadedFor === sid && c.loadedNav === nav) || (c.cachedFor === sid && c.cachedNav === nav && c.savedFor !== sid)) return;
          try {
            Object.assign(c, { turns: toTurns(rows), cachedFor: sid, cachedNav: nav, loadedFor: '', err: '', savedFor: '' });
            const el = track.querySelector(`[data-chats="${w.id}"]`); if (el) renderLive(w, el);
          } catch (e) {}
        });
      }
    }
    // Offline (wizard-ux issue 3139): a thread this device opened before shows its saved copy at once, labelled, and a
    // copy already on screen gets the label and a read that retries until Wizard answers again.
    const relabelled = typeof savedFirst === 'function' && savedFirst(w, sid, nav);
    if (fresh && !force && !relabelled) {
      c.loadedNav = nav; // still current for this open: the reading place can trust it
      if (typeof needsLand === 'function') needsLand(w, nav); // issue 1331: a cached reopen lands on the Needs you message too
      // Reopening inside the cache window skips the read, so retire sends this transcript already shows here too.
      if (c.loadedFor === sid && retireLanded(sid, c.turns || [])) { const el = elOf(w.id); if (el) renderLive(w, el); }
      // Reopening a cached quiet transcript still refreshes rename/retry metadata,
      // once per navigation, without throwing away its 60-second history cache.
      if (s?.listVersion === 1 && c.detailNav !== nav && c.detailLoadingNav !== nav) {
        c.detailLoadingNav=nav;
        try {
          await LIVE.sessionInfo(sid);
          if (W[w.id] === w && w.thread === sid && c.readNav === nav) { c.detailNav=nav; const el=elOf(w.id); if(el) renderLive(w,el); }
        } catch (_) { /* retry itself fails closed until full detail can be fetched */ }
        finally { if(c.detailLoadingNav===nav) c.detailLoadingNav=null; }
      }
      if (c.loadedFor === w.thread && hk !== c.hk) { c.hk = hk; const el = track.querySelector(`[data-chats="${w.id}"]`); if (el) renderLive(w, el); }
      return;
    }
    // Every read owns a captured thread AND navigation generation. A -> B -> A is a new read;
    // an old completion must neither publish into it nor release its loading lock.
    const read = { sid, nav, recovery }, readCk = LIVE.contentKey ? LIVE.contentKey(s) : ''; c.loading = read;
    // A host can dispose Chats before dropping its window record. A pending
    // transcript read must not paint (or retry) after forget(), even in that gap.
    const current = () => CH[w.id] === c && W[w.id] === w && w.thread === sid && c.readNav === nav && c.loading === read;
    try {
      const rows = await LIVE.messages(sid);
      if (!current()) return;
      const turns = toTurns(rows);
      const sig = JSON.stringify(turns.slice(-3));
      // A new open may be showing a skeleton because its old list revision was stale. Even identical
      // history must repaint that open so the one position restore can run on real rows.
      let changed = c.loadedFor !== w.thread || c.loadedNav !== nav || sig !== c.sig;
      if (globalThis.WosThreadTracker?.on()) { globalThis.WosThreadTracker.shown?.(sid, LIVE.agentOf ? LIVE.agentOf(sid) : '', turns); globalThis.WosThreadTracker.load(sid, LIVE.agentOf ? LIVE.agentOf(sid) : ''); } // the asks of this thread (read right after the history that carries them; its owner bubbles answer older asks)
      Object.assign(c, { turns, cachedFor: '', savedFor: '', noSavedFor: '', loadedFor: w.thread, loadedNav: nav, readCk, at: Date.now(), err: '', sig, readRevision: revision, failN: 0, errStatus: 0 }); clearTimeout(c.retryT);
      // A sent message has landed once a recent user turn in the thread matches it.
      // Transcript absence is not a rejection receipt. Never replay accepted steering.
      if (retireLanded(w.thread, turns)) changed = true;
      // Current answers paint before optional detail and approval metadata.
      if (changed) { const el = elOf(w.id); if (el && current()) renderLive(w, el); }
      if (typeof needsLand === 'function' && current()) needsLand(w, nav); // issue 1331: land on the Needs you message
      changed = false;
      const detail = LIVE.session(sid)?.detailNeeded ? LIVE.sessionInfo(sid).then(() => {
        if (current()) { c.detailNav = nav; changed = true; }
      }).catch(() => {}) : Promise.resolve();
      if (await loadApproval(w, LIVE.session(sid))) changed = true;
      await detail;
      if (!current()) return;
      const s2 = LIVE.session(w.thread), hk2 = headKey(s2);
      if (hk2 !== c.hk) { c.hk = hk2; changed = true; }
      if (changed) { const el = track.querySelector(`[data-chats="${w.id}"]`); if (el && current()) renderLive(w, el); }
    } catch (e) {
      if (current()) {
        // A failed read is a moment, not a verdict (James, 21 Oct 2026: a 130-message thread showed a bare
        // "Couldn’t load this thread" after one dropped read). Retry on our own with a short backoff, name the
        // broken link in plain words, and give a Retry now tap. Sign-in (403) still needs the owner.
        c.failN = (c.failFor === sid ? c.failN || 0 : 0) + 1; c.failFor = sid; c.errStatus = e.status || 0;
        // A 404 is a verdict, not a blip: the thread is gone (deleted, or a window restored from an earlier install
        // on the same address). Say so once and stop; retrying a missing thread forever reads as a broken Wizard.
        // ...unless the thread is brand new: Hermes has no history for it until its first message is admitted, so a
        // 404 while a send is pending (or the list already shows it queued/running) is "not yet", not "gone" (James, 7 Nov 2026).
        const early = e.status === 404 && threadAlive(w, sid), gone = e.status === 404 && !early;
        // A gone thread drops any cached or earlier-loaded transcript, so the "no longer here" message renders
        // instead of a stale, still-editable copy of a deleted thread.
        if (gone) { Object.assign(c, { goneFor: sid, goneNav: nav, turns: null, loadedFor: '', cachedFor: '' }); LIVE.forgetMessages?.(sid); }
        // No answer at all (offline): paint this device's saved copy, labelled, instead of an empty error. Turns already
        // on screen from an earlier read stay, but now carry the same label, so they never pass for a fresh copy.
        else if (!e.status && (c.loadedFor === sid || c.cachedFor === sid) && c.turns) { if (c.savedFor !== sid || c.savedNav !== nav) Object.assign(c, { savedFor: sid, savedNav: nav, savedAt: c.at || 0 }); }
        else if (!e.status) {
          const saved = LIVE.savedMessages?.(sid);
          if (saved?.rows?.length) try { Object.assign(c, { turns: toTurns(saved.rows), cachedFor: sid, cachedNav: nav, loadedFor: '', savedFor: sid, savedNav: nav, savedAt: saved.at, savedPartial: !!saved.partial }); } catch (_) {}
          // No copy here and Wizard out of reach: say so, not grey bars (issue 3139). A one-off dropped read online keeps
          // the usual retry and error card.
          else if (typeof offline === 'function' && offline()) Object.assign(c, { noSavedFor: sid, noSavedNav: nav });
        }
        c.err = early ? '' : e.status === 403 ? 'Wizard sign-in needed' : gone ? 'This thread is no longer here. It may have been deleted, or it came from an earlier install. Go back to Chats to start a new one.' : 'Couldn’t load this thread'; c.at = Date.now();
        if (e.status !== 403 && !gone) { if (!e.status) window.WizReach?.failure(); retryRead(w, sid, nav, early ? Math.min(c.failN, 3) : c.failN); }
        renderThreadLive(w);
      }
    }
    finally { if (c.loading === read) c.loading = false; }
  }
  return { echoed, loadThread, localSent, pendingFor, pendingHtml, reconcileSent, renderChats, retryShown, threadAlive, threadErrHtml, turnsCurrent };
};
