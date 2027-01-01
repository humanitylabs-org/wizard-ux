/* Wizard UX submission custody. Keep original bytes until an upload receipt and run receipt.
 * IndexedDB first; complete per-item localStorage backup second; RAM plus a persistent warning last.
 * IDs, destination and model/provider belong to the submission, never to the retrying screen.
 */
(() => {
  'use strict';
  if (document.documentElement.dataset.leaving) return;
  const DB = 'wos-outbox', STORE = 'items', LS = 'wos.outbox.fallback', PREFIX = LS + '.v2.';
  const BACKOFF = [2000, 5000, 15000, 30000, 60000, 120000], AUTO_TRIES = BACKOFF.length;
  // Agent Service allows 180 seconds of STT; leave time for upload/response transit.
  const TRANSCRIBE_TIMEOUT_MS = 195000;
  // Wizard refusing a take's transcription with the same named error this many tries in a row is a refusal, not a
  // blip (wizard-ux issue 2435: 502 transcript_seam_unresolved re-uploaded 6 MB every minute or two for 35+ minutes).
  const STT_REFUSED_TRIES = 3;
  const VOICE_WAIT_LABEL = 'Waiting for voice · sends when it’s ready'; // issue 2592: the box's voice is down, not the connection
  const UPDATE_WAIT_LABEL = 'Waiting while WizardOS updates · sends when it’s done'; // issue 3393: held on purpose, goes by itself
  const ROUTE_WAIT_LABEL = 'Waiting for your Wizard · sends by itself'; // issue 3281: the box hasn't given its model list yet
  const LATE_MESSAGE_MS = 6 * 60 * 60 * 1000;
  const COUNT_CAP = /^Too many attachments including the recording\b/;
  const countReadmits = new Set(); // re-admitted on this load; persisted before the first pump so it happens once
  // Consent belongs to this saved message, not the current screen or a bulk retry.
  const lateMessage = it => ['new', 'reply'].includes(it.kind) && it.intent !== 'command' &&
    !it.runId && !it.sentAt && !it.lateSendApproved && Number.isFinite(it.createdAt) && now() - it.createdAt > LATE_MESSAGE_MS;
  function lateLabel(it) {
    const at = new Date(it.createdAt);
    const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return `${it.audio || it.audioFile || it.audioType ? 'Recorded' : 'Written'} ${day}, ${time} · not sent yet`;
  }
  async function holdLate(it) {
    if (!lateMessage(it)) return false;
    it.lateHeld = true; it.threadHidden = false;
    await api.transition(it.id, 'held', lateLabel(it) + ' · Send when ready.');
    return true;
  }
  // 8 Nov 2026: a reply Hermes never started refused this phone's guidance 166 times (one try every 3 s). Back off
  // (3 s, doubling, at most a minute apart) and say plainly that the agent has not started on the current reply.
  const STEER_RETRY_MS = 3000, STEER_RETRY_MAX_MS = 60e3, STEER_WAIT_MS = 15 * 60e3;
  const STEER_WAIT_LABEL = 'Queued · sends when the current reply can take it';
  const STEER_STALLED_LABEL = 'Waiting · your agent hasn’t started the current reply yet. This sends when it does.';
  const steerRetryDelay = waits => Math.min(STEER_RETRY_MAX_MS, STEER_RETRY_MS * 2 ** Math.max(0, Math.min(10, waits - 1)));
  const J = { 'Content-Type': 'application/json' }, listeners = new Set(), sentHooks = new Set(), newHooks = new Set(), dumpHooks = new Set();
  const items = new Map(), writes = new Map(), encodings = new WeakMap();
  /* Offline replies (humanitylabs-org/wizard-ux#3133, switch wizard/offline-replies, off by default). With it on, a
   * reply written while this device has no connection is marked offlineQueued; once the connection is back those
   * replies go one at a time, in the order they were written, across every chat (each keeps its Idempotency-Key, it.id,
   * so a retry never posts twice). `editing` holds a queued reply out of delivery while its Edit moves it back to the
   * composer (in memory only). With the switch off nothing is marked or held, so delivery is as before. */
  const OFFLINE_REPLIES = 'wizard/offline-replies', editing = new Set();
  const offlineReplies = () => { try { return String(document.documentElement.dataset.tweaks || '').split(' ').includes(OFFLINE_REPLIES); } catch (_) { return false; } };
  // The phone's own network (core/poll-clock.js: the Android app's signal wins over navigator.onLine, issue 3140).
  const deviceOffline = () => { try { return window.WosPoll?.offline ? window.WosPoll.offline() : navigator.onLine === false; } catch (_) { return false; } };
  const conversationWork = new Map(), transcriptWork = new Map(), removeErrors = new Map();
  // One authority check for explicit retry and automatic delivery. Terminal/ambiguous
  // custody is not a queue. Empty speech requires a per-recording choice, never bulk.
  function eligible(it, states) {
    return !!it && !localCompletions.has(it.id) && !editing.has(it.id) && !it.localCompleted && !quarantine.has(it.id) && ['new', 'reply'].includes(it.kind) &&
      (it.intent !== 'command' || it.deliveryRequested === true) && it.steerDispatch !== 'started' && !it.cancelled && !it.cancelRequested && states.includes(it.state);
  }
  // An agent-bound message rides on one of that agent's own models: its allowed pick, otherwise its default.
  // A main-agent route that rode along on a staged take (Opus on a Private note) is never sent or rejected as-is.
  // An agent pick always carries the agent's own provider, so a listed model on another provider is the main
  // agent's route, not a pick: it falls back to the agent's default too.
  function fitAgentRoute(it) {
    const AG = window.WosAgents, a = it?.agent && AG?.get?.(it.agent);
    if (!a?.model || it.body || !AG.allows || !AG.route) return false;
    if (it.model && AG.allows(a, it.model) && (!it.provider || it.provider === a.model.provider)) return false;
    const r = AG.route(a, ''); if (!r?.model) return false;
    Object.assign(it, { model: r.model, provider: r.provider }); return true;
  }
  // A recording this device can no longer read, with no copy on Wizard, has nothing left to send: Delete only.
  const lostAudio = it => !!it?.audioUnreadable && !it.audioFile?.id;
  function queueRetry(it, states, ownerSend = false) {
    if (!eligible(it, states) || lostAudio(it) || (it.state === 'held' && !it.lateHeld)) return false;
    // A model-only saved reply can show a complete chip yet Retry used to bypass
    // the shared route owner forever. Only this explicit gesture may complete the
    // ORIGINAL model's verifiable provider, before a request is frozen. Never use
    // today's selected model, touch frozen bytes, or infer a routed agent's model.
    if (it.model && !it.provider && !it.agent && !it.body && !it.steerBody) {
      try {
        const route = window.WosModels?.snapshot(it.sessionId, { model: it.model, provider: '' });
        if (route?.model === it.model && route.provider && !route.agent) it.provider = route.provider;
      } catch (_) { /* Pending/ambiguous/unavailable selection stays visibly unsent. */ }
    }
    if (ownerSend && (it.lateHeld || lateMessage(it))) it.lateSendApproved = true;
    // Claim synchronously before the first persistence await: a double tap cannot
    // reset an in-flight attempt back to waiting and cause a second dispatch.
    // useServerCopy: the owner asked for this attempt, so unreadable device audio may use Wizard's saved copy.
    Object.assign(it, { state: 'queued', threadHidden: false, nextAt: 0, attempts: Math.min(it.attempts || 0, AUTO_TRIES - 1), useServerCopy: true });
    put(it).then(pump); return true;
  }
  function wake() {
    for (const it of items.values()) if (eligible(it, ['waiting'])) it.nextAt = 0;
    pump();
  }
  // Unreconciled fallback rows must not overwrite or replay an inaccessible primary receipt.
  const quarantine = new Set();
  const unconfirmed = 'Could not confirm steering · original kept. Not retried: the run may already have received it.';
  let db = null, opening = null, ready = null, recovered = false, timer = 0;
  const now = () => Date.now();
  const emit = () => { holdSend(); for (const fn of listeners) try { fn(api); } catch (e) { console.error(e); } paintNotice(); };
  /* A message on its way keeps the Android app awake (wizard-ux issue 2801: a voice note sat unsent for 26 minutes
   * after the phone locked; the upload reached the box, the transcription and the run waited for Wizard to be opened
   * again). The app shows "Sending to Wizard…" and keeps this page running until it says nothing is left to send. */
  const ON_ITS_WAY = new Set(['preparing', 'queued', 'waiting', 'transcribing', 'sending', 'processing']);
  let sendHeld = null; // unknown: a new page always tells the app once (a reloaded page's hold may still be on)
  function holdSend() {
    const d = window.WizardOSDevice;
    if (typeof d?.sendHold !== 'function') return;
    const on = [...items.values()].some(it => !it.compact && it.kind !== 'dictation' && ON_ITS_WAY.has(it.state));
    if (on === sendHeld) return;
    try { d.sendHold(on); sendHeld = on; } catch (_) { /* an older app: nothing to hold */ }
  }

  function open() {
    if (db) return Promise.resolve(db);
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      let settled = false, r;
      const finish = (error, value) => { if (settled) { value?.close(); return; } settled = true; clearTimeout(t); error ? reject(error) : resolve(value); };
      const t = setTimeout(() => finish(new Error('Device storage did not respond')), 3000);
      try { r = indexedDB.open(DB, 1); } catch (e) { finish(e); return; }
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => {
        const d = r.result;
        if (settled) { d.close(); return; }
        db = d; d.onversionchange = () => { d.close(); if (db === d) db = null; };
        finish(null, d);
      };
      r.onerror = () => finish(r.error || new Error('Device storage unavailable'));
      r.onblocked = () => finish(new Error('Device storage blocked'));
    }).finally(() => { opening = null; });
    return opening;
  }
  function tx(mode, fn) {
    if (!db) return Promise.reject(new Error('Device storage unavailable'));
    return new Promise((resolve, reject) => {
      let t, out, settled = false;
      const finish = error => { if (settled) return; settled = true; clearTimeout(deadline); error ? reject(error) : resolve(out?.result); };
      const deadline = setTimeout(() => { try { t?.abort(); } catch (_) {} finish(new Error('Device save timed out')); }, 3000);
      try {
        t = db.transaction(STORE, mode);
        t.oncomplete = () => finish();
        t.onerror = t.onabort = () => finish(t.error || new Error('Device save failed'));
        out = fn(t.objectStore(STORE));
      } catch (e) { try { t?.abort(); } catch (_) {} finish(e); }
    });
  }
  function serial(id, fn) {
    const p = (writes.get(id) || Promise.resolve()).catch(() => {}).then(fn);
    writes.set(id, p); p.finally(() => { if (writes.get(id) === p) writes.delete(id); }).catch(() => {});
    return p;
  }
  function encode(blob) {
    if (!encodings.has(blob)) encodings.set(blob, new Promise((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = () => reject(r.error); r.readAsDataURL(blob);
    }));
    return encodings.get(blob);
  }
  function decode(x) {
    const it = { ...x }; delete it.audio64;
    if(x.parkedDraft?.parts64){it.parkedDraft={...x.parkedDraft,parts:x.parkedDraft.parts64.map(part=>decode({audio64:part.data,audioType:part.type}).audio)};delete it.parkedDraft.parts64;}
    if (x.audio64) {
      const bin = atob(x.audio64), bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      it.audio = new Blob([bytes], { type: x.audioType || 'audio/webm' });
    }
    // An old text-only fallback must never send the text while silently abandoning its recording.
    if (it.audioType && !it.audio && !it.audioFile && it.state !== 'sent') {
      it.state = 'missing'; it.error = 'This older recording was not saved by the previous client. Its text is kept.';
    }
    return it;
  }
  async function persist(it) {
    if (quarantine.has(it.id)) return it;
    // A live recording rewrites its audio every second. Once it is safely stored, those rewrites change nothing
    // anyone shows, so they must not repaint every open chat (the screen looked like it kept refreshing).
    const quiet = it.state === 'capturing' && it.durable === true && !it.storageError;
    const copy = { ...it }; delete copy.durable; delete copy.storageError;
    try {
      await open(); await tx('readwrite', s => s.put(copy));
      it.durable = true; it.storageError = '';
      try { localStorage.removeItem(PREFIX + it.id); } catch (_) {}
    } catch (e) {
      it.storageError = String(e.message || 'Device storage unavailable'); it.durable = false;
      try {
        const { audio, pendingBlobs, ...x } = copy; // file bytes still uploading stay in RAM (the page's own upload)
        if (audio) x.audio64 = await encode(audio);
        if(copy.parkedDraft?.parts){x.parkedDraft={...copy.parkedDraft,parts:undefined,parts64:await Promise.all(copy.parkedDraft.parts.map(async part=>({type:part.type,data:await encode(part)})))};}
        localStorage.setItem(PREFIX + it.id, JSON.stringify(x));
        it.durable = true;
      } catch (_) { /* Keep the entire item and Blob in RAM; the notice stays until custody is durable. */ }
    }
    if (!(quiet && it.durable === true && !it.storageError)) emit();
    return it;
  }
  const localCompletions = new Set();
  function put(it) {
    const current = items.get(it.id);
    if (current?.completion === 'local' && current !== it) return Promise.resolve(current);
    if (!localCompletions.has(it.id)) items.set(it.id, it);
    it.updatedAt = now();
    return serial(it.id, () => {
      const owner = items.get(it.id);
      // A queued storage retry must never resurrect a locally completed take.
      if (owner !== it) return owner || it;
      return persist(it);
    });
  }
  async function del(id) {
    const it = items.get(id); if (!it) return;
    // A tombstone survives an interrupted delete, preventing stale IDB/fallback rows from replaying.
    // withdrawn: never sent (taken back to edit, discarded), so no list holds it as a sent chat (wizard-ux issue 1294).
    Object.assign(it, { ...(it.state !== 'sent' ? { withdrawn: true } : {}), state: 'sent', sentAt: now(), audio: null, error: '' });
    delete it.parkedDraft; delete it.pendingBlobs; // a deletion tombstone must not retain hidden audio parts
    await put(it);
    // Never erase the durable terminal marker: an inaccessible legacy/fallback store may
    // still contain an older sendable copy. A small marker wins on every future recovery.
    // Keep sealKey/nativeId too, so their independent owners cannot restore a duplicate.
    if (it.durable) {
      const marker = { id, state: 'sent', sentAt: it.sentAt, updatedAt: it.updatedAt,
        createdAt: it.createdAt, sealKey: it.sealKey, nativeId: it.nativeId, nativeIds: it.nativeIds, meetingEventId: it.meetingEventId, compact: true,
        ...(it.withdrawn ? { withdrawn: true } : {}) };
      items.set(id, marker); await put(marker);
    }
    emit();
  }
  // A successful on-device action is terminal custody, without an agent receipt
  // or onSent notification. Never consume a sealed message or unrelated draft.
  function localCompletable(it) {
    return !!it && !quarantine.has(it.id) && ['new', 'reply', 'dictation'].includes(it.kind) &&
      (['processing', 'held'].includes(it.state) || (it.state === 'empty' && it.intent === 'command')) && !it.deliveryRequested && !it.body && !it.steerBody &&
      !it.steerDispatch && !it.runId && !it.parkedDraft && !String(it.typed || '').trim() &&
      !(it.files || []).some(f => f.id !== it.audioFile?.id);
  }
  const transcriptionTimedOut = (it, error = null) => !!it?.audio && !!it.audioFile?.id && !it.text &&
    ((error?.status ?? it.errorStatus) === 408 || /(?:Request|Transcription) timed out|HTTP 408\b/.test(String(error?.message ?? it.error ?? '')));
  // A held-orb take is a command, never a message. Earlier builds parked routed commands here as
  // "Delivery not confirmed" or "completion unconfirmed" although nothing was ever due for delivery.
  // Unheard takes (STT failed) and interrupted captures keep their audio; fresh rows (<10 min) may still settle.
  const SETTLED_COMMAND = /^(Command accepted · completion unconfirmed|Delivery not confirmed · original recording kept; not queued for retry|Music didn’t confirm|Command completed · device cleanup failed)/;
  function settledCommand(it) { return it.intent === 'command' && SETTLED_COMMAND.test(String(it.error || '')) && !!String(it.recoveryText || it.text || '').trim() && now() - (it.updatedAt || it.createdAt || 0) > 10 * 60 * 1000; }
  // Silent held takes from earlier builds sat in Unsent as "No speech detected". A long press with no words is a
  // command that never happened: clear it, unless the owner's composer text or files rode along (localCompletable).
  function silentCommand(it) { return !!it && it.intent === 'command' && it.state === 'empty' && !String(it.text || it.recoveryText || '').trim(); }
  async function completeLocal(id) {
    const it = items.get(id);
    if (!localCompletable(it) || localCompletions.has(id)) return false;
    localCompletions.add(id);
    // Persist a terminal marker before releasing any bytes. A quota/IDB failure
    // keeps the original owner, and never authorizes native acknowledgement.
    const marker = { id, state: 'sent', completion: 'local', compact: true,
      sentAt: now(), updatedAt: now(), createdAt: it.createdAt, sealKey: it.sealKey,
      nativeId: it.nativeId, nativeIds: it.nativeIds, meetingEventId: it.meetingEventId };
    try {
      return await serial(id, async () => {
        if (items.get(id) !== it || !localCompletable(it)) return false;
        await persist(marker);
        if (marker.durable) { items.set(id, marker); emit(); schedule(); return true; }
        Object.assign(it, { state: 'held', localCompleted: true, error: 'Command completed · device cleanup failed; recording kept' });
        await persist(it); schedule(); return false;
      });
    } finally { localCompletions.delete(id); }
  }
  function recover(it, durable = true) {
    // Upgrade pre-flag explicit sends without granting held commands delivery intent.
    // Only enqueue could produce queued/waiting/sending; a sealed admission/steer
    // envelope also proves the old delivery path ran. Keep its exact key/body/route.
    if (it.intent === 'command' && it.deliveryRequested === undefined && ['new', 'reply'].includes(it.kind)) {
      let sealed = false;
      try {
        const body = JSON.parse(it.body || it.steerBody || 'null');
        sealed = !!body && !!it.model && !!it.provider && body.model === it.model && body.provider === it.provider &&
          (body.agent || '') === (it.agent || '') && body.require_model_lock === true &&
          (it.body ? body.session_id === it.sessionId : it.steerTarget === it.steerRunId && !!it.steerRunId);
      } catch (_) {}
      if (['queued', 'waiting', 'sending'].includes(it.state) || (it.state === 'failed' && sealed)) it.deliveryRequested = true;
    }
    if (it.kind === 'conversation' && it.state !== 'sent') { it.state = 'held'; it.error = 'App voice input recording kept · retry original or copy transcript; never sent to Chats'; }
    if (it.kind === 'dictation' && it.state === 'transcribing') it.state = 'held';
    if (it.state === 'capturing') { it.state = 'held'; it.error = 'Interrupted recording · original bytes kept'; }
    if (it.steerDispatch === 'started' && it.state !== 'sent') { it.state = 'unconfirmed'; it.error = unconfirmed; }
    // Stop pressed before this page could finish the send. A request still in flight at reload may have reached
    // Wizard; it is never replayed, and its thread shows the truth from Wizard's own list.
    if (it.cancelRequested && !['sent', 'held'].includes(it.state)) Object.assign(it, { state: 'held', cancelled: true, threadHidden: true, nextAt: 0, error: STOPPED });
    if (it.state === 'sending') it.state = 'waiting';
    // A timed-out transcription is not an admitted message. Replaying the same recovered audio forever makes its
    // thread look permanently Working; keep the recording and require an explicit retry instead.
    if ((it.attempts || 0) > 0 && ['waiting', 'failed'].includes(it.state) && transcriptionTimedOut(it)) {
      it.state = 'failed'; it.nextAt = 0; it.error = 'Transcription timed out · original recording kept. Retry when ready.';
    }
    // Older builds exhausted durable retries. Revive only identifiable transport
    // failures with delivery authority; an ambiguous steer remains unconfirmed.
    if (it.state === 'failed' && !transcriptionTimedOut(it) && !it.audioUnreadable && !it.sttRefused && eligible(it, ['failed']) &&
        (/Couldn[’']t reach Wizard|Wizard was unavailable|Request timed out|HTTP (408|425|429)\b/.test(it.error || '') ||
         [408, 425, 429].includes(it.errorStatus) || it.errorStatus >= 500)) {
      it.state = 'waiting'; it.nextAt = 0;
    }
    // James, 6 Nov 2026: "This message failed. This shouldn't have failed. Please allow it to go through." Older builds
    // refused more than eight attachments before any request left the device (no run, no body, no dispatch). That
    // cap is gone; a message whose only failure was it is re-admitted once, exactly as a Retry tap would (same item,
    // same Idempotency-Key, same frozen route), and its owner's explicit send stands even if it is now old. Every
    // other failure kind is left alone.
    if (it.state === 'failed' && COUNT_CAP.test(it.error || '') && !it.countCapReadmitted && !it.body && !it.steerBody &&
        !it.runId && !it.sentAt && eligible(it, ['failed']) && !lostAudio(it)) {
      Object.assign(it, { state: 'queued', threadHidden: false, nextAt: 0, attempts: Math.min(it.attempts || 0, AUTO_TRIES - 1),
        useServerCopy: true, lateSendApproved: true, countCapReadmitted: true, error: '' });
      delete it.errorStatus; countReadmits.add(it.id);
    }
    /* Reload during a voice send (James, 22 Oct 2026: "I have to wait like five, maybe even ten seconds before it lets me
     * reload"). A tap take whose destination and model route were fixed at stage time is handed to the outbox
     * (handOff): a reload no longer waits for upload + transcription, and the new page finishes the same send under
     * the same id (Idempotency-Key). Commands and unsealed routes keep the old interrupted-and-kept behaviour. */
    if (it.state === 'processing' && it.resumeOnReload && resumable(it)) {
      if (!it.text && it.recoveryText) it.text = [String(it.typed || '').trim(), it.recoveryText].filter(Boolean).join('\n\n').slice(0, 64000);
      Object.assign(it, { state: 'queued', deliveryRequested: true, nextAt: 0, resumedAfterReload: true }); delete it.resumeOnReload;
    }
    if (it.state === 'processing' || it.state === 'preparing') { it.state = it.intent === 'command' ? 'held' : 'failed'; it.error = it.intent === 'command' ? 'Interrupted command · original recording kept; not queued to an agent' : 'Interrupted before sending · recording kept. Retry sends to its original destination.'; }
    it.durable = durable;
    const old = items.get(it.id);
    if (!old || (old.state !== 'sent' && (it.state === 'sent' || (it.updatedAt || it.createdAt) > (old.updatedAt || old.createdAt) || (it.steerDispatch === 'started' && (it.updatedAt || it.createdAt) === (old.updatedAt || old.createdAt))))) items.set(it.id, it);
  }
  const resumable = it => !!it && ['new', 'reply'].includes(it.kind) && it.intent !== 'command' && !!it.model && !!it.provider &&
    !!it.audio && !it.parkedDraft && !it.meetingEventId && !it.steerDispatch && !it.body && !it.steerBody && !it.localCompleted;
  function load() {
    if (ready) return ready;
    ready = (async () => {
      const recoveredIds = new Set();
      try {
        await open(); for (const it of await tx('readonly', s => s.getAll()) || []) { if (leaseRow(it.id)) continue; recoveredIds.add(it.id); recover(it); }
        recovered = true;
      } catch (_) { db = null; recovered = false; }
      const fallback = x => {
        recoveredIds.add(x.id);
        if (!recovered && !items.has(x.id)) quarantine.add(x.id);
        recover(decode(x));
      };
      try {
        for (const it of JSON.parse(localStorage.getItem(LS) || '[]')) fallback(it);
        for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) fallback(JSON.parse(localStorage.getItem(key)));
        if (recovered) quarantine.clear();
        // Migrate the legacy array before removing it, including old missing-audio warnings.
        let migrated = true;
        for (const x of JSON.parse(localStorage.getItem(LS) || '[]')) { const it = items.get(x.id); if (it && (quarantine.has(it.id) || !(await put(it)).durable)) migrated = false; }
        if (migrated) { try { localStorage.removeItem(LS); } catch (_) {} }
      } catch (_) { recovered = false; for (const id of recoveredIds) quarantine.add(id); }
      for (const id of countReadmits) { const it = items.get(id); if (it && it.state === 'queued') await put(it); }
      countReadmits.clear();
      // Only this version's explicit completion receipt qualifies. Old generic
      // 'handled' labels also covered pending music/app work, so keep those.
      for (const it of [...items.values()]) {
        if (recovered && it.completion === 'local') await put(it); // move fallback receipts into the available primary store
        else if ((it.state === 'held' && (it.localCompleted || settledCommand(it))) || silentCommand(it)) await completeLocal(it.id);
      }
      emit(); schedule();
    })().finally(() => { if (!recovered) ready = null; });
    return ready;
  }
  class HttpError extends Error { constructor(status, msg, code = '') { super(msg || 'HTTP ' + status); this.status = status; this.code = code; } }
  async function call(path, init = {}) {
    let r;
    try { r = await fetch(path, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45000), ...init }); }
    catch (_) { throw new HttpError(0, 'Couldn’t reach Wizard'); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error || ''; } catch (_) {} throw new HttpError(r.status, typeof m === 'string' ? m : m.message || '', typeof m === 'object' ? m.code || '' : ''); }
    return r;
  }
  const transient = e => !e.status || [408, 425, 429].includes(e.status) || e.status >= 500;
  function reason(e) {
    if (e.localAudio || e.attachment || e.task) return e.message;
    if (!e.status) return 'Couldn’t reach Wizard';
    if (e.status === 403) return 'Wizard sign-in needed';
    if (e.status === 413) return 'Too large for Wizard';
    if (e.status >= 500) return `Wizard was unavailable (${e.status})`;
    return e.message || `Wizard refused it (${e.status})`;
  }
  /* fn(signal, alive): alive() says the work is still moving (a voice job the box answered "still transcribing" for,
   * wizard-agent-service#935), and the deadline starts again from then, so ms bounds a stall, not a long take. */
  async function bounded(fn, ms = 45000) {
    const controller = new AbortController(); let timer, fail;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { controller.abort(); fail(new HttpError(0, 'Request timed out · original kept')); }, ms); };
    const alive = () => { if (!controller.signal.aborted) arm(); };
    try { return await Promise.race([new Promise((_, reject) => { fail = reject; arm(); }), Promise.resolve().then(() => fn(controller.signal, alive))]); }
    finally { clearTimeout(timer); }
  }
  /* A recording restored from device storage can lose its bytes: the browser still lists the Blob, but reading it
   * fails (Robert's Mac Safari, 24 Oct 2026: every retry failed locally, Wizard saw no request, and the banner said
   * "Wizard reachable · retrying" for good). That is a fact about this device, not a network blip, so it must never
   * enter the transport retry loop. Read the bytes into memory first. When they are gone the take stops as an explicit
   * failure; an owner's Retry may then use the copy Wizard already saved for this same take (its upload receipt) and
   * repair the device copy with it. Automatic retries never resend an old take from the server copy by themselves. */
  const LOCAL_READ_MS = 15000;
  class LocalAudioError extends Error { constructor(msg) { super(msg); this.localAudio = true; this.status = 0; } }
  async function readAudio(it, serverCopy = !!it.useServerCopy) {
    const type = it.audioType || it.audio?.type || 'audio/webm';
    let timer, slow = false;
    try {
      const buf = await Promise.race([Promise.resolve().then(() => it.audio.arrayBuffer()),
        new Promise((_, reject) => { timer = setTimeout(() => { slow = true; reject(new Error('read timed out')); }, LOCAL_READ_MS); })]);
      if (buf.byteLength || !it.audio.size) { if (it.audioUnreadable) { delete it.audioUnreadable; await put(it); } return new Blob([buf], { type }); }
    } catch (_) { /* unreadable on this device: fall through */ }
    finally { clearTimeout(timer); }
    // A slow read (large take, busy storage) is not proof the bytes are gone: keep it in the normal retry loop.
    if (slow) throw new HttpError(0, 'Reading the recording took too long · original kept');
    const ref = it.audioFile;
    if (!ref?.id) throw new LocalAudioError('This recording can’t be read on this device and never reached Wizard · nothing to retry');
    if (!serverCopy) throw new LocalAudioError('This recording can’t be read on this device · Wizard has a saved copy. Retry to send it.');
    let r;
    try { r = await fetch(`/wizard/files/${encodeURIComponent(ref.id)}/content`, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45000) }); }
    catch (_) { throw new HttpError(0, 'Couldn’t reach Wizard'); }
    if (!r.ok) throw new HttpError(r.status, r.status === 404 ? 'Wizard no longer has a copy of this recording' : '');
    const buf = await r.arrayBuffer();
    if (!buf.byteLength || (Number(ref.bytes) > 0 && buf.byteLength !== Number(ref.bytes))) throw new LocalAudioError('Wizard’s copy of this recording doesn’t match');
    it.audio = new Blob([buf], { type }); delete it.audioUnreadable; await put(it); // the device copy is readable again
    return it.audio;
  }
  async function transcribe(it, serverCopy) {
    const audio = await readAudio(it, serverCopy);
    try { return (await bounded((signal, alive) => window.WizConfig.transcribe(audio, { prompt: window.WizConfig.voicePrompt(), signal, alive }), TRANSCRIBE_TIMEOUT_MS)).text; }
    catch (e) { throw Object.assign(new HttpError(e.status || 0, e.message), { stt: true }); }
  }
  /* A 5xx whose body names an error came from Wizard itself (the gateway answers a restart with no body, which
   * config.js shows as "HTTP 502"). The same named answer STT_REFUSED_TRIES times in a row, outside a known Agent
   * Service restart, stops the take as Not sent. A blip in between (a drop, a bare gateway 502, a write-guard 429)
   * neither counts nor resets; a different named answer starts the count again. */
  function sttRefused(it, e) {
    const named = !!e.stt && e.status >= 500 && !!e.message && !/^HTTP \d+$/.test(e.message);
    if (!named || window.WizReach?.restart?.()) return false;
    const key = `${e.status} ${e.message}`.slice(0, 200);
    it.sttRefusals = it.sttRefusal === key ? (it.sttRefusals || 0) + 1 : 1; it.sttRefusal = key;
    return it.sttRefusals >= STT_REFUSED_TRIES;
  }
  /* Voice is down on the box while Wizard itself answers (wizard-ux issue 2592: the Transcriber crash-looped,
   * /wizard/voice/status said ready:false, /wizard/health said ok). A voice note then waits for voice, not for the
   * connection: it never counts as a refusal (#2435), is not uploaded again until a status read says voice is back,
   * and goes by itself once it is. A status read that fails proves nothing and keeps the connection path. */
  let voiceHooked = false;
  async function voiceDown() {
    const vs = window.WizCore?.voiceStatus; if (!vs?.load) return false;
    if (!voiceHooked && vs.onChange) {
      voiceHooked = true;
      vs.onChange(st => {
        if (!st?.ready) return;
        let n = 0; for (const it of items.values()) if (it.waitingFor === 'voice' && eligible(it, ['waiting'])) { it.nextAt = 0; n++; }
        if (n) pump();
      });
    }
    let st = null; try { st = await bounded(() => vs.load(), 5000); } catch (_) {}
    return !!st && st.ready === false && !st.err;
  }
  async function uploadAudio(it) {
    const ext = /wav/.test(it.audioType) ? 'wav' : /mp4|m4a/.test(it.audioType) ? 'm4a' : /ogg/.test(it.audioType) ? 'ogg' : /aac/.test(it.audioType) ? 'aac' : 'webm';
    const name = `wizard-voice-${new Date(it.createdAt).toISOString().replace(/[:.]/g, '-')}${it.nativeVia ? `-${it.nativeVia}-${it.nativeMs || 0}ms` : ''}.${ext}`;
    const body = await (await readAudio(it)).arrayBuffer(); // finite in-memory bytes, never a device-backed Blob stream
    const r = await call('/wizard/files/upload', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Wizard-Filename': name, 'X-Wizard-Mime': it.audioType || 'audio/webm' }, body });
    const f = (await r.json()).file || {};
    if (!f.id) throw new HttpError(502, 'Wizard Files returned no id');
    return { id: String(f.id), name: String(f.filename || name), mime: String(f.mime || it.audioType || ''), bytes: Number(f.bytes) || it.audio.size };
  }
  async function keepAudio(it) {
    if (it.audio && !it.audioFile) {
      it.audioFile = await uploadAudio(it); it.files = [...(it.files || []).filter(f => f.id !== it.audioFile.id), it.audioFile]; await put(it);
    }
  }
  /* Attachments sent while still uploading (James, 19 Oct 2026: "Send the message and process it in the
   * background"). The message carries placeholders { id: 'pending:<key>' } (core/uploads.js WizUploads.pending);
   * their bytes are kept with the message (up to PENDING_KEEP_BYTES; bigger ones live with the page's running
   * upload), and delivery swaps each placeholder for its Wizard Files receipt first. A file that can never upload
   * (refused, too large) is dropped with a note to the agent, so the words still go. One whose bytes stopped getting
   * through, or that this device can't read any more, fails the message instead (issue 3372): its owner can act on it. */
  const PENDING_KEEP_BYTES = 25 * 1048576;
  const PEND = () => window.WizUploads?.pending || null;
  const isPendingId = id => typeof id === 'string' && id.startsWith('pending:');
  function keepPending(files) {
    const out = {}; let room = PENDING_KEEP_BYTES;
    for (const f of files || []) {
      if (!isPendingId(f?.id)) continue;
      const b = PEND()?.blobOf(f.id);
      if (b instanceof Blob && b.size <= room) { out[f.id] = b; room -= b.size; }
    }
    return out;
  }
  async function settlePending(it) {
    const list = (it.files || []).filter(f => isPendingId(f?.id));
    if (!list.length) return;
    const P = PEND(); if (!P) throw new HttpError(0, 'Attachments still uploading');
    const missing = [];
    for (const f of list) {
      let got = null;
      try { got = await P.settle(f, it.pendingBlobs?.[f.id]); }
      catch (e) {
        if (e.code === 'stopped') throw new StopRequested();
        if (e.code === 'gone') f.gone = true;
        if (e.code === 'gone' || e.code === 'stuck') throw Object.assign(new HttpError(0, e.message), { attachment: true });
        if (!e.permanent) throw new HttpError(Number(e.status) >= 500 ? Number(e.status) : 0, `Attachment still uploading · ${e.message || 'retrying'}`);
        missing.push(`${f.name || 'a file'} (${String(e.message || 'upload refused').replace(/\.$/, '')})`);
      }
      const ref = got?.id ? { id: String(got.id), name: got.name || f.name, mime: got.mime || f.mime, bytes: Number(got.bytes) || f.bytes } : null;
      it.files = (it.files || []).map(x => x.id === f.id ? ref : x).filter((x, i, all) => x && all.findIndex(y => y && y.id === x.id) === i);
      if (it.pendingBlobs) delete it.pendingBlobs[f.id];
      P.forget(f.id);
      await put(it);
    }
    if (missing.length) {
      it.instructions = [`Note from Wizard: ${missing.length === 1 ? 'an attachment' : `${missing.length} attachments`} sent with this message could not be uploaded from the device and ${missing.length === 1 ? 'is' : 'are'} missing: ${missing.join('; ')}. Tell the user so they can attach ${missing.length === 1 ? 'it' : 'them'} again.`, it.instructions].filter(Boolean).join('\n').slice(0, 2000);
      await put(it);
    }
  }
  /* Stop before the agent's run exists (Miguel, 28 Oct 2026: "when I send there is no way to stop it for a while").
   * Upload, transcription and attachment receipts are the phone's own work; the run starts only at POST /runs. A Stop
   * tapped before that point withdraws the send at the next step boundary, so Wizard never admits it. One tapped after
   * the run POST has left the phone cannot be withdrawn: the caller gets that run's id from the receipt and stops it. */
  const STOPPED = 'Stopped before sending · nothing reached the agent';
  class StopRequested extends Error { constructor() { super(STOPPED); this.stopRequested = true; this.status = 0; } }
  const halt = it => { if (it.cancelRequested || it.cancelled) throw new StopRequested(); };
  const cancelWaits = new Map(); // id -> [resolve] for callers awaiting the outcome of a Stop
  const admitting = new Set(); // ids whose run POST (or steer) has left this page: past the point of withdrawal
  function settleCancel(it, outcome) {
    const waits = cancelWaits.get(it.id) || []; cancelWaits.delete(it.id);
    for (const fn of waits) try { fn(outcome); } catch (e) { console.error(e); }
  }
  async function finishCancel(it) {
    Object.assign(it, { state: 'held', cancelled: true, threadHidden: true, nextAt: 0, error: STOPPED });
    delete it.cancelRequested;
    await put(it); schedule();
    settleCancel(it, { outcome: 'cancelled', item: it });
  }
  /* Orb dump (wizard-ux issue 1588, on for everyone since wizard-ux issue 1778; the shell half of wizard-agent-service
   * issue 551). A plain orb take to the main agent that the shell marked `dump: true` asks the router once, with
   * accept_dump, before any thread exists. The box answers {cmd: {route: 'dump', title, record_id, thread_id}} after it
   * has written the inbox record and started the hidden worker itself: the item is done here (no thread, no run POST,
   * no row in the list) and onDump says "Got it". Any other answer, an error or a slow router: the take goes on as
   * today's visible new thread, so nothing is lost. A replay after a reload asks again; the box keeps one task for the
   * same words the same day.
   * Typed new chats (wizard-agent-service issue 669, switch wizard/smart-inbox): chats-send marks a typed new main-agent
   * chat `dump` + `typedDump` only while the box says its typed guess has proved right (sent log typed_routing.on); the
   * ask names it `source: typed`, and the box answers dump only for a task with no reply phrase, question or "let me
   * know when". Anything else is today's visible thread. */
  const DUMP_ROUTE_MS = 6000;
  /* Private routing (wizard-ux issue 1804, on for everyone; the Agent Service half is
   * wizard-agent-service issue 629). In private mode the route's answer names the agent a take is for (agent_id, and a
   * model when one was named). That same one answer (asked here, or already asked by the phone for a
   * typed or short take: it.routed; it.routeOnly asks without accept_dump) puts the take on that agent and model, with the owner's exact words, before its
   * thread is announced; it.privateRoute says where it went and why (core/private-route.js paints it and opens it).
   * An answer that names no agent (any box without a private default agent), or an agent this Wizard doesn't list:
   * nothing here changes the take. */
  const AGENT_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
  function routeChoice(j) {
    const c = j?.cmd;
    if (!c || c.route !== 'agent' || typeof c.agent_id !== 'string' || !AGENT_ID.test(c.agent_id)) return null;
    const text = s => typeof s === 'string' ? s.slice(0, 80) : '';
    return { agent: c.agent_id, model: text(c.model), provider: text(c.provider), why: text(c.chosen_by === 'rules_only' ? c.rule || 'default' : c.chosen_by) || 'default',
      sent: typeof j.sent_id === 'string' && /^sent_[a-z0-9]{6,64}$/i.test(j.sent_id) ? j.sent_id : '' };
  }
  function applyChoice(it, choice) {
    const AG = window.WosAgents, a = AG?.get?.(choice.agent);
    if (!a || a.hidden) return false;
    const other = AG.isOther(a.id);
    // A named model rides only when its agent may use it (the main agent's models come from its own model list).
    const named = choice.model && choice.provider && (!other || a.id === 'hermes' || AG.allows(a, choice.model)) ? { model: choice.model, provider: choice.provider } : null;
    const route = named || (other ? AG.route(a, '') : null);
    if (other && !route?.model) return false;
    Object.assign(it, { agent: other ? a.id : '' }, route || {});
    it.privateRoute = { agent: a.id, model: it.model || '', provider: it.provider || '', why: choice.why, sent: choice.sent, words: it.text, at: now() };
    if (other) window.WizLive?.pinAgent?.(it.sessionId, a.id);
    return true;
  }
  async function dumped(it) {
    if (it.dump !== true) return false;
    const plain = it.kind === 'new' && !(it.agent && window.WosAgents?.isOther?.(it.agent)) && !it.steerRunId && !it.reply && !it.retryRunId && !String(it.typed || '').trim()
      && !(it.files || []).some(f => f?.id && f.id !== it.audioFile?.id);
    const routing = plain, asked = routing && it.routed?.cmd ? it.routed : null;
    let url = '';
    // A typed new chat (issue 669) is asked only when the box said it decides typed tasks (its Sent log's typed_routing),
    // which it does from his words alone, with no router configured too: the box's own route then.
    try { url = plain && it.text && !asked ? window.WizConfig?.endpoint?.('route') || (it.typedDump ? '/wizard/v1/route' : '') : ''; } catch (_) {}
    let cmd = null, choice = asked ? routeChoice(asked) : null;
    if (url) try {
      const r = await bounded(signal => fetch(url, { method: 'POST', cache: 'no-store', credentials: 'same-origin', signal, headers: J,
        body: JSON.stringify({ text: it.text, force: '', view: null, apps: [], ...(it.routeOnly ? {} : { accept_dump: true }), ...(it.typedDump ? { source: 'typed', idempotency_key: it.id } : {}) }) }), DUMP_ROUTE_MS);
      const j = r.ok ? await r.json() : null;
      cmd = !it.routeOnly && j?.cmd?.route === 'dump' && j.cmd.record_id ? j.cmd : null;
      if (!cmd && routing) choice = routeChoice(j);
    } catch (_) { /* router away or slow: a visible thread, as before */ }
    it.dump = false;
    if ('typedDump' in it) delete it.typedDump;
    if ('routed' in it) delete it.routed;
    if ('routeOnly' in it) delete it.routeOnly;
    if (!cmd) {
      if (choice) applyChoice(it, choice);
      await put(it);
      // Not a dump: it is an ordinary new thread from here, announced now (enqueue held the announcement back).
      if (it.kind === 'new' && it.sessionId) for (const fn of newHooks) try { fn(it, {}); } catch (e) { console.error(e); }
      return false;
    }
    it.dumped = { title: String(cmd.title || it.title || '').slice(0, 80), record_id: String(cmd.record_id), thread_id: String(cmd.thread_id || ''), deadline: typeof cmd.deadline === 'string' ? cmd.deadline : null };
    Object.assign(it, { state: 'sent', sentAt: now(), threadHidden: true, error: '' });
    delete it.audio; delete it.pendingBlobs;
    await put(it);
    admitting.delete(it.id);
    for (const fn of dumpHooks) try { fn(it); } catch (e) { console.error(e); }
    return true;
  }
  // A new chat saved without its model and provider, nothing frozen yet (issue 3281). An agent's own route is fitAgentRoute.
  const needsRoute = it => it.kind === 'new' && !it.agent && (!it.model || !it.provider) && !it.body && !it.steerBody;
  async function fillRoute(it) {
    let route;
    try { route = await bounded(() => window.WosModels.newChatRoute({ model: it.model, provider: it.provider }), 15000); }
    catch (e) {
      if (e.notLoaded || e instanceof HttpError) throw Object.assign(new HttpError(0, ROUTE_WAIT_LABEL), { routeWait: true }); // no answer yet, or none in time
      throw new HttpError(409, e.message);
    }
    halt(it);
    Object.assign(it, route); delete it.waitingFor; await put(it);
    if (it.agent) window.WizLive?.pinAgent?.(it.sessionId, it.agent);
  }
  // The message waits for the box's model list and is tried again by itself, at most 30 s apart.
  function waitForRoute(it) {
    const wait = BACKOFF[Math.min(Math.max(1, it.attempts || 0), 4) - 1];
    Object.assign(it, { state: 'waiting', waitingFor: 'route', error: ROUTE_WAIT_LABEL, errorStatus: 0, nextAt: now() + wait });
  }
  async function deliver(it) {
    halt(it);
    if (it.kind === 'conversation') throw new HttpError(409, 'App voice input messages use explicit conversation delivery only');
    if (fitAgentRoute(it)) await put(it);
    if (needsRoute(it) && window.WosModels?.newChatRoute) await fillRoute(it);
    // Retry works the route out again (wizard-ux issue 1973): a reply saved with its model but no provider (the phone's
    // model list was missing) takes the provider the thread's box has saved for that same model, before anything is frozen.
    if (it.kind === 'reply' && it.model && !it.provider && !it.agent && !it.body && !it.steerBody && window.WosModels?.savedProvider) {
      const provider = await window.WosModels.savedProvider(it.sessionId, it.model).catch(() => '');
      if (provider) { it.provider = provider; delete it.savedRoute; await put(it); }
    }
    // Still no provider for a reply: it goes on the thread's saved route (no model or provider on the wire). An older
    // saved reply only when its model is the thread's own (never a pick the box doesn't hold), and never while a model
    // change is still saving.
    const row = window.WizLive?.session?.(it.sessionId);
    const onSaved = it.kind === 'reply' && !it.agent && !it.provider && !window.WosModels?.pending?.has?.(it.sessionId)
      && (it.savedRoute === true || (!it.body && !it.steerBody && !!it.model && row?.model === it.model));
    if (onSaved && !it.savedRoute) { it.savedRoute = true; it.steerRunId = ''; await put(it); }
    if (!onSaved && (!it.model || !it.provider)) throw new HttpError(409, 'No confirmed model route · choose a model before retrying');
    const wire = onSaved ? { model: undefined, provider: undefined } : { model: it.model, provider: it.provider };
    if (it.body) {
      const frozen = JSON.parse(it.body);
      if (frozen.model !== wire.model || frozen.provider !== wire.provider || frozen.session_id !== it.sessionId || (frozen.agent || '') !== (it.agent || '') || frozen.require_model_lock !== true)
        throw new HttpError(409, 'Stored route does not match this message · original message kept');
    }
    // Upload, transcription and attachment receipts are this message's own slow work: while they run, the thread is
    // free for a message sent after it (issue 2438). From the lane turn below on, the thread admits in order.
    const slow = audioWork(it) || (it.files || []).some(f => isPendingId(f?.id));
    if (slow) preparing(it, true);
    // When local writes fail, server audio custody comes before slower transcription.
    await keepAudio(it); // protect the original bytes before any STT, even on a healthy device
    halt(it);
    if (!it.text && it.audio) {
      if (it.waitingFor === 'voice' && await voiceDown()) throw Object.assign(new HttpError(503, 'Voice isn’t ready'), { stt: true, voiceDown: true });
      const text = String(await transcribe(it) || '').trim(), typed = String(it.typed || '').trim();
      delete it.sttRefusal; delete it.sttRefusals; delete it.waitingFor;
      halt(it);
      if (!text && !typed) { it.state = 'empty'; it.error = 'No speech in that recording · original recording kept'; await put(it); return; }
      it.text = [typed, text].filter(Boolean).join('\n\n').slice(0, 64000); await put(it);
    }
    halt(it);
    if (await dumped(it)) return; // the orb's new task went to the agent inbox: no visible thread (issue 1588)
    await keepAudio(it);
    await settlePending(it); // attachments sent while still uploading: their receipts, before the run is admitted
    halt(it);
    if (slow) preparing(it, false);
    const release = await laneTurn(laneOf(it));
    try { return await admit(it, onSaved); } finally { release(); }
  }
  /* A message for one linked task (core/chats-tasklinks.js, wizard-ux issue 3378): the one check every sender passes, typed
   * or said, also a recording recovered later. Right before it leaves, Tasks is asked whether that task is still linked to
   * this chat. If not, the message stops here with its words and recording (Retry asks again) and never goes to the chat
   * instead; its quote of the task goes too. No answer yet: it waits and is tried again. */
  async function taskStillThere(it) {
    const id = taskIn(it.reply); if (!id) return;
    const agent = it.agent || window.WizLive?.agentOf?.(it.sessionId) || '';
    let tasks = null;
    try { tasks = (await (await call(`/tasks/api/tasks/links?chat=${encodeURIComponent(it.sessionId)}${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`)).json())?.tasks; }
    catch (e) { if (e.status === 401) throw Object.assign(new HttpError(401, 'Wizard sign-in needed · your message is kept'), { task: true }); if ([403, 404, 410].includes(e.status)) tasks = []; else if (!e.status && e instanceof HttpError) throw e; }
    if (!Array.isArray(tasks)) throw Object.assign(new HttpError(503, 'Waiting for Tasks to answer · your message is kept'), { task: true });
    if (tasks.some(t => t?.id === id)) return;
    it.reply = { ...it.reply, title: 'Task', message: `Task id: ${id}` };
    if (!it.taskPosted) it.body = ''; // (an earlier try may have arrived: its retry must be the same message)
    throw Object.assign(new HttpError(409, `This task is no longer available · ${it.taskPosted ? 'an earlier try may already have arrived' : 'your message is kept'}`), { task: true });
  }
  // Run admission (steer or POST /runs): one message per thread at a time, in the order they reached this point.
  async function admit(it, onSaved) {
    halt(it);
    await taskStillThere(it); halt(it); // before the body is built: nothing about a task that is gone is written down
    // An agent without file access still hears the voice note: its transcript is the message, and the recording
    // stays in the owner's custody instead of riding along as a file the agent may not open.
    const noFiles = !!it.agent && window.WosAgents?.get?.(it.agent)?.permissions?.files === 'none';
    const fileIds = [...new Set((it.files || []).filter(f => !(noFiles && f.id === it.audioFile?.id)).map(f => f.id).filter(Boolean))];
    // A run the service refused for files was never admitted: rebuild it without the recording.
    if (noFiles && it.body && /agent_files_disabled/.test(it.error || '')) it.body = '';
    const aq = it.agent ? `?agent=${encodeURIComponent(it.agent)}` : '';
    const words = it.text || `Please use the attached ${fileIds.length === 1 ? 'file' : 'files'}.`;
    const input = it.reply && window.WosChat?.reply ? window.WosChat.reply.attach(words, it.reply) : words;
    // Freeze an exact-run steer separately from new-run admission. This endpoint has NO
    // durable idempotency ledger: persist intent before dispatch and never replay ambiguity.
    if (it.steerRunId) {
      if (it.steerDispatch === 'started') { it.state = 'unconfirmed'; it.error = unconfirmed; await put(it); return; }
      if (!it.steerBody) {
        it.steerBody = JSON.stringify({ input, model: it.model, provider: it.provider, require_model_lock: true,
          ...(it.agent ? { agent: it.agent } : {}), ...(fileIds.length ? { wizard_file_ids: fileIds } : {}) });
        it.steerTarget = it.steerRunId;
      }
      const frozen = JSON.parse(it.steerBody);
      if (it.steerTarget !== it.steerRunId || frozen.model !== it.model || frozen.provider !== it.provider ||
          (frozen.agent || '') !== (it.agent || '') || frozen.require_model_lock !== true)
        throw new HttpError(409, 'Stored steer route changed · original kept');
      // Refuse to mutate without a durable dispatch journal, even if audio was uploaded.
      halt(it);
      if (await holdLate(it)) return;
      // Graceful restart (wizard-ux issue 1362): a steer has no idempotency ledger, so never dispatch one into a
      // restart that is about to happen (ready, or the owner chose Restart now) or is happening (service down). Nothing
      // left: it waits like any send and, once the service is back, the rejected-steer path below makes it a same-thread
      // turn under its own Idempotency-Key. While turns still run (waiting/overdue) a steer reaches them as usual.
      const restartNear = window.WizReach?.restart?.();
      if (restartNear && (restartNear.phase === 'restarting' || restartNear.phase === 'ready' || restartNear.now)) throw new HttpError(503, 'Saved · sends after Wizard restarts');
      it.steerDispatch = 'started'; admitting.add(it.id); await put(it);
      if (!it.durable) { delete it.steerDispatch; throw new HttpError(409, 'Device save failed · steering not dispatched; original kept'); }
      let receipt;
      try {
        const r = await call(`/wizard/hermes/v1/runs/${encodeURIComponent(it.steerTarget)}/steer` + aq,
          { method: 'POST', headers: { ...J, 'Idempotency-Key': it.id }, body: it.steerBody });
        receipt = await r.json();
        if (receipt?.accepted !== true || ('run_id' in receipt && receipt.run_id !== it.steerTarget)) throw new Error('Invalid steer receipt');
      } catch (e) {
        // A typed rejection proves this dispatch was NOT accepted. Only a matching
        // terminal run permits replacing the stale steer with a same-thread turn.
        // Status alone (or missing transcript text) never proves non-acceptance.
        const rejected = e.status >= 400 && e.status < 500 && e.status !== 408;
        it.steerDispatch = rejected ? 'rejected' : 'started';
        await put(it); // crash before reconciliation must never replay ambiguity
        let terminal = false, live = false, working = false;
        // Hermes forgets a finished run after a while and answers 404 run_not_found; the run lookup below
        // still proves it terminal in this thread, so the message becomes a same-thread turn instead of failing.
        // A run the Agent Service already began dispatching (a scheduled watch waiting its turn in this thread) refuses
        // queued guidance with 409 dispatch_already_attempted before changing anything (issue 1644): proven not accepted.
        const queuedDispatch = e.status === 409 && e.code === 'dispatch_already_attempted';
        if ((e.status === 409 && e.code === 'run_not_accepting_steer') || (e.status === 404 && e.code === 'run_not_found') || queuedDispatch) {
          try {
            const r = await call(`/wizard/hermes/v1/runs/${encodeURIComponent(it.steerTarget)}` + aq);
            const run = await r.json();
            const same = (run.run_id || run.id) === it.steerTarget && run.session_id === it.sessionId;
            terminal = same && ['completed', 'failed', 'cancelled', 'interrupted', 'expired'].includes(run.status);
            const typed409 = e.status === 409 && e.code === 'run_not_accepting_steer';
            // A run still queued/starting may yet become steerable: keep the message queued and re-steer until then.
            live = same && !terminal && typed409 && ['queued', 'starting'].includes(run.status);
            // Hermes answers 409 run_not_accepting_steer for a started run whose agent can't take steering even while it
            // still works (claude-sonnet-5-5, 7 Nov 2026). The typed 409 proves the steer was NOT accepted, and the
            // Agent Service holds a new turn for a session whose run is still working and launches it when that run
            // ends: send the frozen, idempotent same-thread turn now. A 404 run_not_found for a run that still reads
            // as working stays a failure.
            working = same && !terminal && typed409 && ['running', 'launching', 'stopping', 'waiting_for_approval'].includes(run.status);
            // That run will never take a steer, so re-steering is pointless: the reply becomes the next same-thread turn,
            // which the Agent Service holds until the waiting run is done (one run per thread at a time).
            if (same && !terminal && queuedDispatch) working = true;
          } catch (_) { /* unknown status: keep the rejected message for explicit Retry */ }
        }
        // Stop pressed while this steer was in flight: a rejected steer never becomes a new turn.
        if (it.cancelRequested) { await finishCancel(it); return; }
        if (terminal || working) {
          // Freeze from the dispatched envelope, not the current composer/route.
          // Persist the handoff BEFORE admission; a lost receipt now replays only
          // this byte-identical, idempotent new turn, never the rejected steer.
          it.body = JSON.stringify({ ...frozen, session_id: it.sessionId,
            ...(it.instructions ? { instructions: String(it.instructions).slice(0, 2000) } : {}), ...(it.chat ? { wizard_chat: true } : {}) });
          it.rejectedSteerRunId = it.steerTarget; delete it.steerWaitSince; delete it.steerWaits;
          it.steerRunId = ''; delete it.steerBody; delete it.steerTarget;
          await put(it);
        } else if (live && now() - (it.steerWaitSince ||= now()) < STEER_WAIT_MS) {
          // Not sent yet, not lost: the next attempt re-steers (rejection proved nothing was accepted).
          // The rejection proved the steer was not accepted: release ownership so Stop can withdraw it while it waits.
          admitting.delete(it.id); delete it.steerDispatch;
          it.steerWaits = (it.steerWaits || 0) + 1;
          // Never past the wait deadline: the 15-minute limit stays 15 minutes whatever the back-off reached.
          it.state = 'waiting'; it.error = it.steerWaits >= 3 ? STEER_STALLED_LABEL : STEER_WAIT_LABEL; it.nextAt = Math.min(now() + steerRetryDelay(it.steerWaits), it.steerWaitSince + STEER_WAIT_MS);
          admitting.delete(it.id); // parked with nothing in flight: a Stop now withdraws it instead of waiting on a request that is gone
          await put(it); return;
        } else {
          it.state = rejected ? 'failed' : 'unconfirmed'; it.error = rejected ? reason(e) : unconfirmed;
          it.attempts = (it.attempts || 0) + 1; it.lastAttemptAt = now();
          it.nextAt = 0; admitting.delete(it.id); await put(it); return;
        }
      }
      if (receipt) return done(it, { steered: true, steerQueued: receipt.status === 'queued', runId: it.steerTarget });
    }
    if (it.kind === 'new' && !it.sessionReady) {
      try { await call('/wizard/hermes/api/sessions' + aq, { method: 'POST', headers: J, body: JSON.stringify({ source: 'wizard-mobile', id: it.sessionId, model: it.model, provider: it.provider, ...(it.agent ? { agent: it.agent } : {}) }) }); }
      catch (e) { if (e.status !== 409) throw e; }
      it.sessionReady = true; await put(it);
    }
    if (!it.body) {
      const body = { session_id: it.sessionId, input, ...(it.retryRunId ? { wizard_retry_run_id: it.retryRunId } : {}) };
      if (it.instructions) body.instructions = String(it.instructions).slice(0, 2000);
      if (fileIds.length) body.wizard_file_ids = fileIds;
      Object.assign(body, onSaved ? { require_model_lock: true } : { model: it.model, provider: it.provider, require_model_lock: true });
      if (it.agent) body.agent = it.agent;
      if (it.chat) body.wizard_chat = true; // the Chat view's thread (wizard-agent-service#1000 reads it)
      it.body = JSON.stringify(body); await put(it);
    }
    halt(it); // the last point where a Stop withdraws the send: after this the run may exist on Wizard
    if (await holdLate(it)) return;
    // Offline replies (issue 3133): saved before the run request leaves, so a reload while it is in flight still knows
    // it may have reached Wizard (no Edit or Delete for it then; its retry reconciles by Idempotency-Key).
    if (offlineReplies() && !deviceOffline() && !it.postLeft) { it.postLeft = true; await put(it); }
    if (forTask(it.reply) && !it.taskPosted) { it.taskPosted = true; await put(it); }
    admitting.add(it.id);
    let r;
    try { r = await call('/wizard/hermes/v1/runs' + aq, { method: 'POST', headers: { ...J, 'Idempotency-Key': it.id }, body: it.body }); }
    catch (e) {
      if (e.status && !transient(e)) delete it.taskPosted; // refused: it did not arrive
      // The box has no saved route for this thread either: say what to do. Picking a model saves one, so Retry then works.
      if (onSaved && e.status === 400) throw new HttpError(409, 'Couldn’t tell which AI runs this chat · tap the model name, pick one, then Retry');
      throw e;
    }
    let run; try { run = await r.json(); } catch (_) { throw new HttpError(502, 'Wizard’s send receipt was lost'); }
    const runId = run.run_id || run.id;
    if (!runId) throw new HttpError(502, 'Wizard returned no send receipt');
    // A 202 the box holds for a graceful restart (queue_reason restart_pending, wizard-ux issue 1362): saved there,
    // not running yet. The thread then says so (live.js PEND -> s.restartPending), never Starting… or Working.
    return done(it, { steered: false, runId, userMessageId: run.user_message_id || null, restartPending: run.status === 'queued' && run.queue_reason === 'restart_pending' });
  }
  async function done(it, res) {
    if (it.audio && !it.audioFile?.id) throw new HttpError(502, 'No recording upload receipt · original kept');
    delete it.useServerCopy;
    Object.assign(it, { state: 'sent', sentAt: now(), runId: res.runId, userMessageId: res.userMessageId || null, steered: !!res.steered, steerQueued: !!res.steerQueued, error: '' });
    if (res.restartPending) it.restartPending = true; else delete it.restartPending;
    delete it.audio; delete it.pendingBlobs;
    await put(it);
    admitting.delete(it.id);
    for (const fn of sentHooks) try { fn(it, res); } catch (e) { console.error(e); }
    // Stop arrived while the run POST was already on its way: hand the caller the real run to stop.
    if (it.cancelRequested) { delete it.cancelRequested; await put(it); settleCancel(it, { outcome: 'started', runId: res.runId, steered: !!res.steered, item: it }); }
  }
  /* No head-of-line blocking (wizard-ux issue 2438: a typed message to Philosopher waited ~90 s behind a voice note
   * whose upload and transcription kept failing). Every due message whose thread is free starts at once; different
   * threads and agents never wait on each other. A thread runs one message at a time, oldest first, except that a
   * message still uploading its recording, being transcribed or settling attachments does not hold its thread: its
   * words are not known yet, so a message sent after it goes now, and it follows as the next turn (as it already did
   * while in back-off). At most AUDIO_AT_ONCE recordings do that slow work at once; typed messages never wait on it. */
  const AUDIO_AT_ONCE = 2;
  const running = new Map(); // id -> { lane, prep, audio }
  const laneTails = new Map();
  // A routed agent's chat may share a session id with a main-agent chat: they are still different threads.
  const laneOf = it => `${it.agent || ''}\n${it.sessionId || it.id}`;
  const audioWork = it => !!it.audio && (!it.audioFile?.id || !it.text);
  // Slow work done: its thread admits in order again, and its recording slot is free for the next voice note.
  function preparing(it, on) { const r = running.get(it.id); if (r && r.prep !== on) { r.prep = on; if (!on) r.audio = false; poke(); } }
  function laneTurn(lane) {
    const prev = laneTails.get(lane) || Promise.resolve();
    let release; const mine = new Promise(r => { release = r; });
    const tail = prev.then(() => mine); laneTails.set(lane, tail);
    tail.then(() => { if (laneTails.get(lane) === tail) laneTails.delete(lane); });
    return prev.then(() => release);
  }
  function laneBusy(it) { const lane = laneOf(it); for (const r of running.values()) if (r.lane === lane && !r.prep) return true; return false; }
  const audioCapped = it => audioWork(it) && [...running.values()].filter(r => r.audio).length >= AUDIO_AT_ONCE;
  // Offline replies (issue 3133): an older reply written offline still waiting, or another one sending, goes first.
  function offlineTurn(it) {
    if (!it.offlineQueued || !offlineReplies()) return false;
    for (const id of running.keys()) if (id !== it.id && items.get(id)?.offlineQueued) return true;
    // (a voice note waiting for the box's voice, issue 2592, or a steer waiting for its reply never holds the others)
    for (const x of items.values()) if (x !== it && x.offlineQueued && x.waitingFor !== 'voice' && !x.steerWaitSince && x.createdAt < it.createdAt && eligible(x, ['queued', 'waiting'])) return true;
    return false;
  }
  const free = it => !running.has(it.id) && !laneBusy(it) && !audioCapped(it) && !offlineTurn(it);
  // The attempt runs under this item's claim across open pages (claim(), issue 2437).
  function launch(it) {
    running.set(it.id, { lane: laneOf(it), prep: false, audio: audioWork(it) });
    claim(it.id, async () => {
      busyElsewhere.delete(it.id);
      await adopt(it, true);
      if (items.get(it.id) !== it || !eligible(it, ['queued', 'waiting']) || (it.nextAt || 0) > now()) return;
      if (await holdLate(it)) return;
      await attempt(it);
    }).then(async claimed => {
      // Another page is sending it right now: show what it wrote, and leave the attempt to that page.
      if (!claimed) { busyElsewhere.set(it.id, now() + BUSY_MS); await adopt(it, false); }
    }).catch(e => console.error(e)).finally(() => { running.delete(it.id); poke(); });
  }
  async function attempt(it) {
    // A new attempt drops the previous attempt's timeout evidence: recovery must never read a stale 408 as this
    // attempt's timeout after a reload mid-retry. Other rejections (agent_files_disabled) stay readable to deliver().
    if (transcriptionTimedOut(it)) it.error = '';
    it.state = 'sending'; it.errorStatus = 0; delete it.sttRefused; await put(it);
    try { await deliver(it); }
    catch (e) {
      admitting.delete(it.id);
      delete it.useServerCopy;
      if (e.stopRequested || it.cancelled) { if (it.cancelled) { delete it.cancelRequested; await put(it); } else await finishCancel(it); return; }
      // A Stop tapped while this attempt failed: never retried. A failed run POST can still have been admitted;
      // the item is held (not deleted) and the thread follows Wizard's own list.
      if (it.cancelRequested) { await finishCancel(it); return; } // one explicit Retry authorizes one attempt
      // Offline replies (issue 3133): Wizard answered this attempt with an error, so its run was not taken: Edit and
      // Delete are safe again.
      if (it.postLeft && e.status >= 400 && !e.task && offlineReplies()) delete it.postLeft;
      it.attempts = (it.attempts || 0) + 1; it.error = reason(e); it.errorStatus = e.status || 0; it.lastAttemptAt = now();
      const voiceWait = !!e.stt && !transcriptionTimedOut(it, e) && (e.voiceDown || await voiceDown());
      if (voiceWait) it.waitingFor = 'voice'; else delete it.waitingFor;
      // A finite STT deadline keeps the recording but releases the thread; automatic replay of the same body can
      // otherwise spend almost all its time in Sending. Other transport failures still retry from durable custody.
      if (transcriptionTimedOut(it, e)) { it.state = 'failed'; it.nextAt = 0; it.error = 'Transcription timed out · original recording kept. Retry when ready.'; }
      else if (e.routeWait) waitForRoute(it);
      // The device lost this recording's bytes: no network retry can fix that, so stop and say so plainly.
      else if (e.localAudio) { it.state = 'failed'; it.nextAt = 0; it.audioUnreadable = true; }
      else if (e.attachment) { it.state = 'failed'; it.nextAt = 0; }
      // The box's voice is down (issue 2592): wait for voice, with the same backoff, and say so.
      else if (voiceWait) { it.state = 'waiting'; it.error = VOICE_WAIT_LABEL; it.nextAt = now() + BACKOFF[Math.min(it.attempts - 1, BACKOFF.length - 1)]; }
      // Wizard keeps refusing this take's words the same way: stop uploading it and say why; Retry is one more try.
      else if (sttRefused(it, e)) {
        Object.assign(it, { state: 'failed', nextAt: 0, sttRefused: true, error: `Couldn’t get its words (${String(e.message).slice(0, 80)}, ${it.sttRefusals} tries) · recording kept. Retry when ready.` });
      }
      // During a known Agent Service restart (wizard-ux issue 1362) the outage lasts seconds: try again soon, with
      // the same Idempotency-Key (it.id), so the message lands once the service is back instead of minutes later.
      // Offline replies (issue 3133): a box that keeps answering with an error (not a missing connection, not a restart) is a
      // failure after the automatic tries: Couldn't send, with Retry and Delete.
      else if (transient(e) && e.status && it.offlineQueued && offlineReplies() && it.attempts >= AUTO_TRIES && !window.WizReach?.restart?.()) { it.state = 'failed'; it.nextAt = 0; }
      else if (transient(e)) { it.state = 'waiting'; if (offlineReplies() && ['new', 'reply'].includes(it.kind)) it.offlineQueued = true; const wait = BACKOFF[Math.min(it.attempts - 1, BACKOFF.length - 1)]; it.nextAt = now() + (window.WizReach?.restart?.() ? Math.min(3000, wait) : wait); }
      else { it.state = 'failed'; it.nextAt = 0; }
      await put(it);
    }
  }
  // WizardOS is updating (core/os-update-flow.js shows its Updating panel): every send waits here, whatever started
  // it (the composer, a voice take, Welcome, Share). The message stays saved and goes once the update is over.
  const osUpdating = () => { try { return !!window.WosUpdateFlow?.paused; } catch (_) { return false; } };
  const heldForUpdate = new Set();   // app voice input (retryConversation) held while WizardOS updates
  /* One attempt per item across every open page (wizard-ux issue 2437). Chats, Home and app pages each load this file
   * over the same device store; each used to pump its own copy, so one failing voice note went to transcription three
   * times within 40 ms. An attempt now claims its item with an exclusive Web Lock (released by the browser when its
   * page goes away, so another page takes over only then). Without Web Locks (an insecure origin) the claim is a lease
   * row taken inside one IndexedDB readwrite transaction, which the browser runs one at a time across pages; a lease
   * held by another page is taken over only when that page no longer answers on a BroadcastChannel (it closed or
   * reloaded). With none of these available (very old browsers) the page sends as before.
   * Under the claim the page first adopts the stored copy, so it follows what another page already did (sent, next
   * retry time) instead of replaying its own stale one. */
  const LOCKS = (() => { try { return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function' ? navigator.locks : null; } catch (_) { return null; } })();
  const BC = LOCKS ? null : (() => { try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel('wos-outbox-claims') : null; } catch (_) { return null; } })();
  // A lease row looks like a compact sent marker, so an older cached page that loads it leaves it alone.
  const LEASE_ROW = 'wos-lease:', ALIVE_MS = 400, BUSY_MS = 5000, pageId = 'p' + now().toString(36) + Math.random().toString(36).slice(2);
  const leaseRow = id => String(id || '').startsWith(LEASE_ROW);
  const busyElsewhere = new Map(), watching = new Set(), holding = new Set();
  const busy = it => (busyElsewhere.get(it.id) || 0) > now();
  BC?.addEventListener('message', e => { const m = e.data || {}; if (m.to === pageId && holding.has(m.ask)) BC.postMessage({ alive: m.ask, from: pageId, nonce: m.nonce }); });
  function alive(owner, id) {
    return new Promise(done => {
      const nonce = Math.random().toString(36).slice(2);
      const on = e => { const m = e.data || {}; if (m.alive === id && m.from === owner && m.nonce === nonce) finish(true); };
      const finish = v => { clearTimeout(t); BC.removeEventListener('message', on); done(v); };
      const t = setTimeout(() => finish(false), ALIVE_MS);
      BC.addEventListener('message', on); BC.postMessage({ ask: id, to: owner, nonce });
    });
  }
  async function adopt(it, owned) {
    await (writes.get(it.id) || Promise.resolve()).catch(() => {});
    if (!db || quarantine.has(it.id) || items.get(it.id) !== it) return;
    let x; try { x = await tx('readonly', s => s.get(it.id)); } catch (_) { return; }
    if (!x || (x.updatedAt || 0) <= (it.updatedAt || 0) || items.get(it.id) !== it) return;
    for (const k of Object.keys(it)) if (!(k in x) && k !== 'durable' && k !== 'storageError') delete it[k];
    Object.assign(it, x, { durable: true, storageError: '' });
    if (owned) { // whoever wrote it is gone (we hold the claim): the same recovery a reload does
      if (it.steerDispatch === 'started' && it.state !== 'sent') { it.state = 'unconfirmed'; it.error = unconfirmed; }
      else if (it.state === 'sending') it.state = 'waiting';
    }
    emit();
  }
  // take: claim it (free, ours, or held by `gone`, a page that stopped answering), else release ours. The check and
  // the write share one transaction. Returns { ours, owner } with the other holder when it is not ours.
  async function lease(id, take, gone = '') {
    let ours = false, owner = '';
    await tx('readwrite', s => {
      // getAll(key): one row in a real store; an in-memory stand-in may return them all, so pick ours by id.
      const key = LEASE_ROW + id, r = s.getAll(key);
      const settle = () => {
        const cur = (r.result || []).find(x => x?.id === key), t = now();
        if (!take) { if (cur?.owner === pageId) s.delete(key); return; }
        if (cur && cur.owner !== pageId && cur.owner !== gone) { owner = cur.owner; return; }
        s.put({ id: key, state: 'sent', compact: true, lease: true, owner: pageId, sentAt: t, createdAt: t, updatedAt: t });
        ours = true;
      };
      // A real request answers later; a store that answers at once (an in-memory stand-in) is settled now.
      if (r.readyState === 'pending' || !('result' in r)) r.onsuccess = settle; else settle();
    });
    return { ours, owner };
  }
  async function claim(id, fn) {
    if (LOCKS) {
      let ran = false;
      await LOCKS.request('wos-outbox:' + id, { mode: 'exclusive', ifAvailable: true }, async lock => { if (lock) { ran = true; await fn(); } });
      if (!ran && !watching.has(id)) { // wake the moment the other page lets go (finished, or closed mid-attempt)
        watching.add(id);
        Promise.resolve(LOCKS.request('wos-outbox:' + id, { mode: 'exclusive' }, () => {})).catch(() => {})
          .finally(() => { watching.delete(id); busyElsewhere.delete(id); schedule(0); });
      }
      return ran;
    }
    if (!BC || !db) { await fn(); return true; } // nothing to arbitrate with: this page sends as it always did
    let got = { ours: false, owner: '' };
    // Answer "alive" from before the lease commits: another page can read our lease before this page hears its own
    // transaction complete, and must not take a fresh claim for a dead one (pages retry the same item at once, 2438).
    holding.add(id);
    try {
      got = await lease(id, true);
      if (!got.ours && got.owner && !(await alive(got.owner, id))) got = await lease(id, true, got.owner);
    } catch (_) { got = { ours: false }; }
    if (!got.ours) { holding.delete(id); return false; } // held by a live page, or the claim could not be written: never send unclaimed
    try { await fn(); return true; }
    finally { holding.delete(id); await lease(id, false).catch(() => {}); }
  }
  let draining = null, poked = false, waiter = null;
  function poke() { poked = true; const w = waiter; waiter = null; w?.(); }
  // A retry waits while the phone has no network (issue 3140): no attempt is spent on it, and 'online' wakes it at once.
  const heldOffline = it => it.state === 'waiting' && deviceOffline();
  async function startDue() {
    for (;;) {
      if (osUpdating()) return;
      const due = [...items.values()].filter(it => eligible(it, ['queued', 'waiting']) && !heldOffline(it) && (it.nextAt || 0) <= now() && !busy(it) && free(it)).sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!due) return;
      launch(due);
    }
  }
  // Resolves once nothing is due or running; a call while it drains wakes it to start newly due messages.
  function pump() {
    if (draining) { poke(); return draining; }
    draining = (async () => {
      try {
        await load();
        for (const it of items.values()) if (it.storageError || !it.durable) await put(it);
        for (;;) {
          poked = false;
          await startDue();
          if (!running.size) break;
          if (!poked) await new Promise(r => { waiter = r; schedule(); });
        }
        // A send a graceful restart still holds is kept until the restart is over (live.js pendOver; wizard-ux issue 1362).
        for (const it of [...items.values()]) if (it.state === 'sent' && !it.compact && it.durable && now() - it.sentAt > 10 * 60e3 && !(it.restartPending && window.WizReach?.restart?.())) await del(it.id);
      } finally { draining = null; schedule(); }
    })();
    return draining;
  }
  function schedule(ms) {
    clearTimeout(timer);
    if (ms == null) {
      // An item another page is sending waits for that page (busyElsewhere), never a tight loop here. A message waiting
      // on its thread or the recording limit is started when that frees up (launch's poke).
      const next = [...items.values()].filter(it => eligible(it, ['waiting', 'queued']) && !heldOffline(it) && free(it))
        .map(it => Math.max(it.state === 'queued' ? now() : it.nextAt || 0, busyElsewhere.get(it.id) || 0));
      if (!recovered || [...items.values()].some(it => it.storageError || !it.durable)) next.push(now() + 5000);
      if (!next.length) return;
      ms = Math.max(0, Math.min(...next) - now());
      if (osUpdating()) ms = Math.max(ms, 5000);   // held while WizardOS updates; look again (and on wos:sending-paused)
    }
    timer = setTimeout(pump, ms);
  }
  const replyOf = o => window.WosChat?.reply?.clean(o?.reply) || null;
  // A reply to one linked task (core/chats-tasklinks.js, wizard-ux issue 3378) never steers the run going on, which may be
  // another task's: it is the chat's next turn, which the Agent Service holds until that run is done.
  const taskIn = r => /^task:([0-9a-f-]{36})$/.exec(r?.key || '')?.[1] || '', forTask = r => !!taskIn(r);
  const newSessionId = () => `wizard_${now()}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  function make(o) {
    return { id: o.nativeId ? 'wos-native-' + o.nativeId : 'wos-' + crypto.randomUUID(), createdAt: Number.isFinite(o.createdAt) && o.createdAt > 0 && o.createdAt <= now() ? o.createdAt : now(), attempts: 0, state: 'preparing',
      meetingEventId: o.meetingEventId || '', parkedDraft: o.parkedDraft || null, nativeIds: [...new Set([...(o.nativeIds || []), o.nativeId].filter(Boolean))],
      kind: o.kind === 'conversation' ? 'conversation' : o.kind === 'reply' ? 'reply' : 'new', conversation: o.conversation || null, sessionId: o.kind === 'conversation' ? '' : o.sessionId || newSessionId(), steerRunId: o.meetingEventId || forTask(o.reply) ? '' : o.steerRunId || '',
      text: String(o.text || '').trim(), typed: o.audio && !String(o.text || '').trim() ? String(o.typed || '').trim() : '', instructions: o.instructions || '', files: (o.files || []).map(f => ({ ...f })),
      retryRunId: typeof o.retryRunId === 'string' ? o.retryRunId : '',
      audio: o.audio || null, audioType: o.audio?.type || '', model: o.model || '', provider: o.provider || '',
      pendingBlobs: keepPending(o.files), sealKey: o.sealKey || '', nativeId: o.nativeId || '',
      // Why Android's recorder ended the take and how long it ran (wizard-ux issue 2175): carried in the voice file's name.
      ...(o.nativeId && /^[a-z][a-z-]{0,23}$/.test(o.nativeVia || '') ? { nativeVia: o.nativeVia, nativeMs: Math.max(0, Math.round(Number(o.nativeMs) || 0)) } : {}), agent: o.agent || '', wid: o.wid || '', how: o.how || '', intent: o.intent || 'message', deliveryRequested: false, source: o.source || 'chat', title: String(o.text || o.typed || '').slice(0, 60), durable: false,
      ...(o.dump === true ? { dump: true } : {}),
      // The route's answer the phone already has for this take (private routing, wizard-ux issue 1804): never asked twice.
      ...(o.dump === true && o.routed?.cmd ? { routed: { cmd: o.routed.cmd, sent_id: o.routed.sent_id || '' } } : {}),
      // Asked only for its agent (a typed take, private routing on): never offered as a background task.
      ...(o.dump === true && o.routeOnly === true ? { routeOnly: true } : {}),
      // A typed new chat the box may run in the background (wizard-agent-service issue 669, Smart inbox).
      ...(o.dump === true && o.typedDump === true ? { typedDump: true } : {}),
      // A Notifications Reply: the item, framed after his words only in the message that is delivered (deliver()).
      ...(replyOf(o) ? { reply: replyOf(o) } : {}),
      // A send in the Chat view's thread (humanitylabs-org/wizard-ux#3113): its run says `wizard_chat: true`.
      ...(o.chat === true ? { chat: true } : {}) };
  }
  function notice() {
    const troubled = [...items.values()].filter(it => !quarantine.has(it.id) && it.state !== 'sent' && (it.storageError || !it.durable));
    if (!troubled.length) return quarantine.size ? 'Saved items waiting for device storage verification · not sending these items.' : '';
    return troubled.some(it => !it.durable)
      ? 'Device save failed · kept in this tab. Retrying storage; keep Wizard open.'
      : 'Device save failed · complete backup kept. Retrying storage.';
  }
  function paintNotice() {
    if (!document.body) return;
    const text = notice();
    const hosts = [...document.querySelectorAll('.ch-compose')].filter(el => el.getClientRects().length && getComputedStyle(el).display !== 'none');
    // Send-and-go may already have left the composer. Keep the same calm notice beside the voice dock.
    const dock = document.querySelector('#voice') || document.querySelector('.dbar') || document.querySelector('#voicePill')?.parentElement;
    if (dock && !hosts.length) hosts.push(dock);
    for (const el of document.querySelectorAll('[data-custody-notice]')) if (!hosts.includes(el.parentElement)) el.remove();
    window.WizReach?.paintRestart?.(hosts); // graceful restart note (wizard-ux issue 1362), same hosts
    for (const host of hosts) {
      let el = host.querySelector('[data-custody-notice]');
      if (!text) { el?.remove(); continue; }
      if (!el) { el = document.createElement('small'); el.dataset.custodyNotice = ''; el.className = 'ch-custody-notice'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); host.appendChild(el); }
      el.textContent = text;
    }
  }
  /* How a take's send ended, told once (wizard-ux issue 3084; the phone orb's pill and the desktop's toast both use it):
   * 'sent' only on the box's own receipt for that take (onSent); 'quiet' for a take the box kept as a background task,
   * or one settled with nothing delivered (withdrawn, discarded, completed on the phone); 'late' on a real delay or
   * failure, or once `ms` passes. A reply waiting its turn behind a running answer (a short steer wait) is healthy,
   * not a delay. Returns stop(). */
  const NOT_SENT = ['failed', 'unconfirmed', 'held', 'empty', 'missing', 'waiting'];
  const watchSentOn = box => (id, done, ms = 5000) => {
    const offs = [];
    const stop = () => offs.splice(0).forEach(f => { try { typeof f === 'function' ? f() : clearTimeout(f); } catch (e) {} });
    const end = how => { if (!offs.length) return; stop(); done(how); };
    const check = () => {
      const it = box.get(id); if (!it) return;
      if (it.state === 'sent') { if (it.withdrawn || it.compact || it.localCompleted || it.completion === 'local') end('quiet'); }
      else if (it.state === 'waiting' && it.steerWaitSince && (it.steerWaits || 0) < 3) return;
      else if (NOT_SENT.includes(it.state)) end('late');
    };
    offs.push(box.onSent(it => { if (it?.id === id) end(it.dumped ? 'quiet' : 'sent'); }), box.onChange(check), setTimeout(() => end('late'), ms));
    return stop;
  }; // end watchSentOn
  const api = {
    async sendConversation(o) {
      await load();
      const existing = (o.captureId && items.get(o.captureId)) || (o.nativeId && api.nativeItem(o.nativeId));
      const it = existing?.kind === 'conversation' ? existing : await api.stage({ ...o, kind: 'conversation' });
      await api.transition(it.id, 'held', 'Sending to ' + (o.conversation?.label || 'App voice input'));
      return api.retryConversation(it.id);
    },
    retryConversation(id) {
      if (conversationWork.has(id)) return conversationWork.get(id);
      const work = (async () => {
        await load(); const it = items.get(id);
        if (!it || it.kind !== 'conversation' || quarantine.has(id) || it.state === 'sent') return it;
        it.state = 'transcribing'; it.error = ''; await put(it);
        try {
          if (it.files?.length) throw new Error('App voice input does not support attachments · audio and files kept; nothing sent');
          if (!it.text && it.audio) { it.text = String(await transcribe(it) || '').trim(); await put(it); }
          if (!it.text) throw new Error('No speech detected · App voice input recording kept');
          // A durable journal owns bytes, text, destination and the SAME request identity
          // before the app may mutate anything. No audio upload to an ordinary Chat.
          if (!it.durable || it.storageError) throw new Error('Device save failed · App voice input message not dispatched; keep this tab open');
          if (!window.WizAppServices?.conversation) throw new Error('App voice input conversation unavailable');
          // WizardOS is updating: this direct delivery waits like every send in pump(), and goes once it is over.
          if (osUpdating()) { heldForUpdate.add(id); it.state = 'held'; it.error = UPDATE_WAIT_LABEL; await put(it); return it; }
          it.state = 'sending'; await put(it);
          const receipt = await bounded(() => window.WizAppServices.conversation.deliver(it.conversation, { request_id: it.id, text: it.text, files: it.files }));
          if (receipt?.accepted !== true || receipt.request_id !== it.id) throw new Error('App voice input receipt uncertain');
          it.state = 'sent'; it.sentAt = now(); it.error = ''; await put(it);
          // Keep original bytes until the normal durable terminal-marker cleanup.
        } catch (e) { it.state = 'held'; it.error = String(e.message || e) + ' · retry original in Recordings'; await put(it); }
        return it;
      })().finally(() => conversationWork.delete(id));
      conversationWork.set(id, work); return work;
    },
    // Recovery transcription is a read of retained audio, NOT a delivery transition.
    // Keep frozen send text/body, state, receipts and reason unchanged (even unconfirmed).
    async keepTranscript(id, text) { const it = items.get(id); if (!it || it.state === 'sent' || quarantine.has(id)) return; it.recoveryText = String(text || '').trim(); await put(it); },
    transcribingRecording(id) { return transcriptWork.has(id); },
    transcribeRecording(id) {
      if (transcriptWork.has(id)) return transcriptWork.get(id);
      const it = items.get(id);
      if (!it?.audio || quarantine.has(id) || !['held', 'empty', 'failed', 'unconfirmed'].includes(it.state)) return Promise.resolve(null);
      const work = (async () => {
        try { it.recoveryText = String(await transcribe(it, true) || '').trim(); it.recoveryError = it.recoveryText ? '' : 'No speech detected · original kept'; }
        catch (e) { it.recoveryError = String(e.message || e); }
        await put(it); return it;
      })().finally(() => { transcriptWork.delete(id); emit(); });
      transcriptWork.set(id, work); emit(); return work;
    },
    // Dictation shares this store and transcriber, but NEVER enters message delivery.
    async retainDictation(audio, captureId = null) {
      await load();
      const it = captureId ? await api.stage({ audio, captureId }) : make({ audio });
      Object.assign(it, { kind: 'dictation', state: 'held', text: '', error: '' });
      await put(it); return it;
    },
    async transcribeDictation(id) {
      await load();
      const it = items.get(id);
      if (it?.kind === 'conversation' && it.text) return it; // copy/transcribe NEVER dispatches
      if (!it || !it.audio || ['sent', 'sending', 'processing', 'capturing', 'transcribing'].includes(it.state)) return null;
      it.state = 'transcribing'; it.error = ''; emit();
      // Even when storage is unavailable, the live Blob remains downloadable.
      if (!db) { try { db = await open(); } catch (e) {} }
      await put(it);
      try {
        it.text = String(await transcribe(it) || '').trim();
        if (!it.text) throw new Error('No speech detected · recording kept');
      } catch (e) { it.error = String(e.message || e); }
      it.state = 'held'; await put(it); return it;
    },
    // A voice send the owner stopped on purpose stays under Unsent, but never pops a recovery card over the composer.
    recordings() { return [...items.values()].filter(it => it.audio && it.state !== 'capturing' && !it.cancelled && (it.kind === 'dictation' || it.kind === 'capture' || it.storageError || ['empty', 'held', 'failed', 'unconfirmed'].includes(it.state))); },

    // Stage original audio before the phone's pre-send transcription/router, with its sealed route.
    async stage(o) {
      await load();
      const prior = o.captureId && items.get(o.captureId);
      if (prior?.captureWrite) await prior.captureWrite;
      const existing = o.nativeId && api.nativeItem(o.nativeId);
      if (existing && existing !== prior) return existing;
      if (prior && (localCompletions.has(prior.id) || prior.localCompleted || quarantine.has(prior.id) || prior.state === 'sent' || prior.body || prior.steerBody || prior.cancelled || prior.cancelRequested)) return prior;
      const it = make(o); if (prior) { it.id = prior.id; it.createdAt = prior.createdAt; it.nativeId ||= prior.nativeId; it.nativeIds = [...new Set([...(prior.nativeIds || []), prior.nativeId, ...it.nativeIds].filter(Boolean))]; }
      // Parking is held at its first durable boundary, even before transition.
      it.state = it.parkedDraft ? 'held' : 'processing'; await put(it); schedule(); return it;
    },
    capture(blob, id, parts) {
      let it = items.get(id);
      if (!it) { it = make({ audio: blob }); it.id = id; it.kind = 'capture'; it.state = 'capturing'; items.set(id, it); }
      if ((it.kind !== 'capture' && !it.parkedDraft) || it.state === 'sent') return Promise.resolve(it);
      if(it.parkedDraft && parts)it.parkedDraft.parts=parts;
      it.audio = blob;
      // One pending write per capture; the next flush takes the latest chunks, not an unbounded backlog.
      if (!it.captureWrite) {
        const work = put(it).then(() => { delete it.captureWrite; if (it.audio !== blob && (it.kind === 'capture'||it.parkedDraft)) return api.capture(it.audio, id); return it; });
        Object.defineProperty(it, 'captureWrite', { value: work, writable: true, configurable: true, enumerable: false });
      }
      return it.captureWrite;
    },
    // Hand a staged tap take to the outbox so a reload can finish it (see recover). True once that is on device storage.
    async handOff(id) {
      const it = items.get(id);
      if (!it || it.state !== 'processing' || quarantine.has(id) || localCompletions.has(id) || !resumable(it)) return false;
      if (it.resumeOnReload && it.durable) return true;
      it.resumeOnReload = true; await put(it);
      return !!it.durable && !it.storageError;
    },
    handedOff(id) { const it = items.get(id); return !!it && it.durable === true && !it.storageError && (it.state === 'processing' ? !!it.resumeOnReload : it.state !== 'capturing'); },
    async protect(id) { const it = items.get(id); if (it) await keepAudio(it); return it; },
    // Callers must await this instead of mutating a recovered item only in RAM.
    async transition(id, state, error = '') {
      const it = items.get(id); if (!it || localCompletions.has(id) || quarantine.has(id) || it.steerDispatch === 'started' || it.state === 'sent') return it;
      if (!['empty', 'held', 'failed'].includes(state)) throw new Error('Invalid custody transition');
      Object.assign(it, { state, error, nextAt: 0 }); await put(it); schedule(); return it;
    },
    completeLocal,
    get recoveryComplete() { return recovered; },
    quarantined(id) { return quarantine.has(id); },
    ownsSeal(key) { return [...items.values()].some(it => it.sealKey === key); },
    nativeItem(id) { return [...items.values()].find(it => it.nativeId === id || it.nativeIds?.includes(id)); },
    async enqueue(o) {
      if (o.conversation || o.kind === 'conversation') return api.sendConversation(o);
      if (o.captureId) { const staged = await api.stage(o); o = { ...o, custodyId: staged.id }; }
      const M = window.WosModels, AG = window.WosAgents;
      const agent0 = o.kind === 'reply' ? (o.agent || window.WizLive?.agentOf?.(o.sessionId) || '') : String(o.agent || '');
      const agent = agent0 && AG?.isOther(agent0) ? agent0 : '';
      // pickedFor: the agent the model was picked for (its picker, the Private group, a route resolved for it). Only then
      // is the model that agent's choice; a main-agent route riding along still gets the agent's default (issue 3060).
      let snapshot = o.model ? { model: o.model, provider: o.provider || '', ...(o.pickedFor ? { agent: String(o.pickedFor) } : {}) } : null, routeError;
      try { if (!snapshot && o.nativeId) throw new Error('Saved recording model route unavailable · original kept'); snapshot = M?.snapshot(o.kind === 'reply' ? o.sessionId : '', snapshot, agent) || snapshot; }
      catch (e) { routeError = e; }
      await load();
      const held = (o.custodyId && items.get(o.custodyId)) || (o.nativeId && api.nativeItem(o.nativeId));
      const it = held || make({ ...o, agent, ...(snapshot || {}) });
      if (held) {
        if (localCompletions.has(held.id) || held.localCompleted || held.state === 'sent' || held.body || held.steerBody || quarantine.has(held.id)) return held;
        // Stopped while the phone was still transcribing/routing this take: it stays a kept recording, never a send.
        if (held.cancelled || held.cancelRequested) { if (held.cancelRequested) await finishCancel(held); return held; }
        // The delivery caller names the agent (an orb pick); a staged take that lost it must not fall back to the main agent.
        if (agent && !it.agent) { it.agent = agent; if (snapshot) Object.assign(it, snapshot); }
        fitAgentRoute(it);
        // The orb's dump mark (issue 1588): given at Send (desktop), or taken back once the phone's quick router call answered.
        if (o.dump === true && it.kind === 'new') it.dump = true; else if (o.dump === false) delete it.dump;
        if (o.dump === true && it.kind === 'new' && o.routed?.cmd) it.routed = { cmd: o.routed.cmd, sent_id: o.routed.sent_id || '' };
        if (o.chat === true) it.chat = true; // (the Chat view's thread, humanitylabs-org/wizard-ux#3113)
        // Preserve the original route/destination/id. Routing is allowed to choose a local command;
        // message delivery always retains the send-time thread and selected provider.
        Object.assign(it, { text: String(o.text || '').trim(), typed: o.typed || it.typed, files: [...(it.files || []), ...(o.files || [])].filter((f, i, all) => all.findIndex(x => x.id === f.id) === i), instructions: o.instructions || it.instructions, wid: o.wid || it.wid, ...(replyOf(o) || it.reply ? { reply: replyOf(o) || it.reply } : {}),
          pendingBlobs: { ...(it.pendingBlobs || {}), ...keepPending(o.files) } });
      }
      // A follow-up in a chat whose last send a graceful restart holds (WizReach.restartHeld) is a new turn in the same
      // chat, saved like that send, never a steer of the saved run (its message box reads as idle; wizard-ux issue 1432).
      if (it.steerRunId && it.kind === 'reply' && (forTask(it.reply) || window.WizReach?.restartHeld?.(window.WizLive?.session?.(it.sessionId)))) it.steerRunId = '';
      // Only the delivery caller (including an explicit Send-to-agent choice) may
      // promote a command. Recovery and reconnect never create this authorization.
      it.deliveryRequested = true;
      await put(it); // own the entire submission even if route discovery fails
      // A new thread is announced once it is saved (Chats files it into the Space in front).
      if (it.kind === 'new' && it.sessionId && it.dump !== true) for (const fn of newHooks) try { fn(it, o); } catch (e) { console.error(e); }
      // The owner's own message, wherever it was typed or said (desktop/desktop-importer.js: the Importer once beside the
      // first chat). Not an orb take only being routed, nor a recording made elsewhere (a phone take, a meeting).
      if ((it.kind === 'new' || it.kind === 'reply') && it.sessionId && it.dump !== true && !o.routeOnly && !o.nativeId && !o.meetingEventId)
        try { document.dispatchEvent(new CustomEvent('wizard:owner-send', { detail: { kind: it.kind, sessionId: it.sessionId, agent: it.agent || '', source: String(o.source || '') } })); } catch (_) {}
      try {
        if (routeError) throw routeError;
        if (!M) throw new Error('Model selector unavailable · reload Wizard before sending');
        const route = await bounded(() => M.resolveRoute(held && it.model ? { model: it.model, provider: it.provider, ...(it.agent ? { agent: it.agent } : {}) } : snapshot, { thread: it.kind === 'reply' ? it.sessionId : '' }), 15000);
        if (it.model && (route.model !== it.model || (it.provider && route.provider !== it.provider))) throw new Error('Selected route changed · original message kept');
        if (it.cancelled || it.cancelRequested) throw new StopRequested(); // Stop tapped while the route was resolving
        // A reply on the thread's saved route (wizard-ux issue 1973): sent with no model or provider, the box decides.
        if (route.savedRoute && it.kind === 'reply' && !it.agent) { it.savedRoute = true; it.steerRunId = ''; } else delete it.savedRoute;
        const { savedRoute: _saved, ...picked } = route;
        Object.assign(it, picked, { state: 'queued' });
        if (it.agent) window.WizLive?.pinAgent?.(it.sessionId, it.agent);
      } catch (e) {
        if (it.cancelled || it.cancelRequested || e.stopRequested) { if (!it.cancelled) await finishCancel(it); return it; }
        // Sent while the box can't give its model list: it waits for the list instead of failing (issue 3281).
        if (!routeError && M?.newChatRoute && (!M.ready || M.error) && needsRoute(it)) waitForRoute(it);
        else { it.state = 'failed'; it.error = String(e.message || e); }
      }
      await put(it); pump(); return it;
    },
    /* Stop a send whose run doesn't exist yet. Resolves { outcome: 'cancelled', item } (nothing reached the agent;
     * the item is kept as a held, thread-hidden record so a recording is never lost), { outcome: 'started', runId }
     * (the run POST had already left: stop that run), or { outcome: 'none' } (nothing pending under this id). */
    cancel(id) {
      const it = items.get(id);
      if (!it || it.compact || quarantine.has(id) || !['new', 'reply'].includes(it.kind)) return Promise.resolve({ outcome: 'none' });
      if (it.state === 'sent') return Promise.resolve(it.runId ? { outcome: 'started', runId: it.runId, steered: !!it.steered, item: it } : { outcome: 'none' });
      if (it.cancelled) return Promise.resolve({ outcome: 'cancelled', item: it });
      // A steer whose dispatch outcome this page no longer knows (reload, unconfirmed) is past withdrawal.
      if ((it.steerDispatch === 'started' && !admitting.has(id)) || it.state === 'unconfirmed') return Promise.resolve({ outcome: 'none' });
      const wait = new Promise(resolve => { const list = cancelWaits.get(id) || []; list.push(resolve); cancelWaits.set(id, list); });
      if (!it.cancelRequested) {
        it.cancelRequested = true; // synchronous: an attempt already running sees it at its next step
        // Withdraw now unless the run POST already left: queued, offline-waiting, still being transcribed on the
        // phone, or mid-upload/transcription on Wizard (that work stops at its next step and never admits a run).
        if (!admitting.has(id)) finishCancel(it).catch(e => settleCancel(it, { outcome: 'error', error: e }));
        else put(it).catch(() => {});
      }
      return wait;
    },
    stopped: it => !!it?.cancelled,
    // An attachment of this message has stopped getting through (issue 3372): its bubble offers Retry and Discard.
    uploadStuck(it) { const x = typeof it === 'string' ? items.get(it) : it; return x?.state === 'sending' && !x.cancelRequested && (x.files || []).some(f => isPendingId(f?.id) && PEND()?.slow?.(f.id)); },
    // Discard it: withdrawn, its upload stopped, and gone from this device (a recording stays kept in Unsent).
    async discardUpload(id) {
      const it = items.get(id); if (!it) return false;
      const out = api.cancel(id);
      for (const f of it.files || []) if (isPendingId(f?.id)) PEND()?.stop(f.id, 'stopped');
      if ((await out).outcome !== 'cancelled') return false;
      for (let n = 0; running.has(id) && n < 100; n++) await new Promise(r => setTimeout(r, 50)); // the attempt's last write
      return it.audio || it.audioFile ? true : api.remove(id);
    },
    // Edit: the draft holds the same placeholders, so their bytes outlive this message.
    keepUploads(it) { for (const f of it?.files || []) if (isPendingId(f?.id)) PEND()?.keep(f.id, it.pendingBlobs?.[f.id]); },
    // Offline replies (issue 3133): is the switch on; does this reply wait for the connection (not for voice or a steer).
    offlineReplies,
    offlineWaiting(it) {
      const x = typeof it === 'string' ? items.get(it) : it;
      if (!x || !offlineReplies() || !['new', 'reply'].includes(x.kind) || quarantine.has(x.id) || x.cancelled || x.cancelRequested) return false;
      if (x.state === 'waiting') return x.waitingFor !== 'voice' && !(x.waitingFor === 'route' && !deviceOffline()) && !x.steerWaitSince;
      return ['queued', 'sending', 'preparing'].includes(x.state) && deviceOffline() && !admitting.has(x.id);
    },
    // Edit a queued reply (issue 3133): hold it out of delivery (false when it is already leaving), then resume() if the
    // composer could not take it back.
    pause(id) {
      const it = items.get(id);
      if (!it || !offlineReplies() || running.has(id) || admitting.has(id) || !['waiting', 'queued', 'failed'].includes(it.state)) return false;
      editing.add(id); return true;
    },
    resume(id) { if (editing.delete(id)) { emit(); pump(); } },
    canRetry(it) { const x = typeof it === 'string' ? items.get(it) : it; return eligible(x, ['failed', 'waiting', 'empty', 'held']) && (x.state !== 'held' || x.lateHeld === true) && !lostAudio(x); },
    retry(id) {
      if (api.uploadStuck(id)) { for (const f of items.get(id).files) if (isPendingId(f?.id) && PEND().slow(f.id)) PEND().stop(f.id, 'restart'); return true; }
      return queueRetry(items.get(id), ['failed', 'waiting', 'empty', 'held'], true);
    },
    lateLabel,
    // Issue 2436: one check for "Retry all would take this item", so a view offers Retry all only when it does something.
    bulkRetry(it) { const x = typeof it === 'string' ? items.get(it) : it; return eligible(x, ['failed', 'waiting']) && !lostAudio(x) && !lateMessage(x); }, // a >6h-old one needs its own Retry (owner consent)
    retryAll(agent) { let n = 0; for (const it of items.values()) if ((agent === undefined || (it.agent || '') === agent) && api.bulkRetry(it) && queueRetry(it, ['failed', 'waiting'])) n++; return n; },
    // Why a listed item gets no Retry now, in plain words ('' when it can be retried, or held/unconfirmed say it themselves).
    whyNoRetry(it) {
      if (typeof it === 'string') it = items.get(it);
      const hold = api.updateHold(it); if (hold) return hold;
      if (!it || api.canRetry(it) || ['held', 'unconfirmed', 'empty'].includes(it.state) || quarantine.has(it.id)) return '';
      const soon = t => { const s = Math.max(1, Math.round((t - now()) / 1000)); return s < 60 ? `in ${s} s` : `in ${Math.round(s / 60)} min`; };
      if (it.state === 'sending') return 'Already sending · awaiting receipt';
      if (it.state === 'queued') return (it.nextAt || 0) > now() ? `In line to send · next try ${soon(it.nextAt)}` : 'In line to send · awaiting receipt';
      if (it.cancelled || it.cancelRequested) return 'Stopping · not retried';
      if (it.steerDispatch === 'started') return 'May already have reached the run · not retried';
      if (lostAudio(it)) return 'Recording no longer readable on this device · not retried';
      if (it.intent === 'command' && it.deliveryRequested !== true) return 'Command kept · not queued';
      return 'Not retried from this device';
    },
    // Held while WizardOS updates, with no attempt running (issue 3393): its line, or ''. It sends by itself afterwards.
    updateHold(it) { const x = typeof it === 'string' ? items.get(it) : it; return x && osUpdating() && !running.has(x.id) && (eligible(x, ['queued', 'waiting']) || (x.state === 'held' && heldForUpdate.has(x.id))) ? UPDATE_WAIT_LABEL : ''; },
    // A waiting voice note whose transcription the box's voice can't take yet (issue 2592): its line, or ''.
    voiceWait(it) { const x = typeof it === 'string' ? items.get(it) : it; return x?.state === 'waiting' && x.waitingFor === 'voice' ? VOICE_WAIT_LABEL : ''; },
    // A new chat waiting for the box's model list (issue 3281): its line, or ''.
    routeWait(it) { return it?.state === 'waiting' && it.waitingFor === 'route' ? ROUTE_WAIT_LABEL : ''; },
    nextTry(it) { const t = it?.state === 'waiting' && (it.nextAt || 0) - now(); if (!(t > 0)) return ''; const s = Math.max(1, Math.round(t / 1000)); return s < 60 ? `next try in ${s} s` : `next try in ${Math.round(s / 60)} min`; },
    retryFeedback(n) { return n ? `Queued ${n === true || n === 1 ? 'retry' : n + ' retries'} · originals kept until confirmed` : 'Nothing eligible to retry · originals kept'; },
    unsent() { return [...items.values()].filter(it => !['dictation', 'capture'].includes(it.kind) && it.state !== 'sent').sort((a, b) => a.createdAt - b.createdAt); },
    // A held-orb take is a system command, never a chat message (James, 23 Oct 2026): it shows in no thread and in
    // no send pill until he explicitly picks "Send to …" (deliveryRequested). Its recording stays recoverable.
    isMessage: it => !!it && (it.intent !== 'command' || it.deliveryRequested === true),
    forThread(sessionId, wid) { return [...items.values()].filter(it => api.isMessage(it) && !it.compact && !(['empty', 'held', 'sent'].includes(it.state) && it.threadHidden) && !['dictation', 'conversation'].includes(it.kind) && (it.sessionId === sessionId || (wid && it.wid === wid && it.kind === 'new' && it.state !== 'sent'))).sort((a, b) => a.createdAt - b.createdAt); },
    dismissEmpty(id) { return this.get(id)?.state === 'sent' ? Promise.resolve(false) : this.dismissBubble(id); },
    async dismissFailed(id) {
      // Withdraw only this settled local failure. Never stop a run or erase recovery custody.
      const it = items.get(id);
      if (!it || it.state !== 'failed' || quarantine.has(id) || admitting.has(id) || transcriptWork.has(id) || conversationWork.has(id) || it.steerDispatch === 'started') return false;
      const before = { ...it };
      Object.assign(it, { state: 'held', cancelled: true, threadHidden: true, nextAt: 0 });
      await put(it);
      if (!it.durable) {
        for (const key of ['state', 'cancelled', 'threadHidden', 'nextAt']) {
          if (key in before) it[key] = before[key]; else delete it[key];
        }
        emit(); return false;
      }
      return true;
    },
    async dismissBubble(id) {
      // Hide only the local presentation; accepted work and original recovery custody stay untouched.
      const it = items.get(id); if (!it || !['empty', 'held', 'sent'].includes(it.state) || quarantine.has(id) || conversationWork.has(id)) return false;
      it.threadHidden = true; await put(it);
      if (!it.durable) { delete it.threadHidden; emit(); return false; }
      return true; // Presentation only: original audio and upload receipt remain recoverable.
    },
    get(id) { return items.get(id) || null; },
    landed(id) { const it = items.get(id); if (it?.state === 'sent') del(id); },
    async remove(id) {
      // Re-check device storage first: a recovery that clears quarantine makes this an ordinary delete.
      if (quarantine.has(id) && !recovered) await load().catch(() => {});
      const it = items.get(id); removeErrors.delete(id);
      if (!it) { removeErrors.set(id, 'not a recording this page holds'); return false; } // never claim an unknown id
      // A recording with nothing left to deliver: a sent message's leftover audio, or a take with no delivery intent.
      const inert = it.state === 'sent' || (['capture', 'dictation'].includes(it.kind) && !it.deliveryRequested && !it.body && !it.steerBody && !it.steerDispatch);
      // Busy states only block while work is really running in this page; a state left over from an interrupted
      // transcription or send (nothing running) must not make an inert take undeletable.
      const active = transcriptWork.has(id) || conversationWork.has(id);
      if (['sending', 'transcribing', 'processing'].includes(it.state) && (!inert || active)) { removeErrors.set(id, 'it is still being ' + (it.state === 'transcribing' ? 'transcribed' : 'sent')); return false; }
      if (quarantine.has(id) && !inert) { removeErrors.set(id, 'device storage isn’t answering yet'); return false; }
      if (quarantine.has(id)) {
        // Quarantine stops a fallback copy from replaying or overwriting an unreadable primary receipt. The owner's
        // explicit Delete of a recording that never had delivery intent (cancelled/interrupted take, dictation) can
        // do neither: it writes a terminal tombstone, which wins over every other copy on every future recovery.
        // Messages with delivery intent stay quarantined until storage is verified (James, 21 Oct 2026: ten
        // recovered takes refused Delete with "Deletion not saved" while the phone's IndexedDB was unavailable).
        quarantine.delete(id);
      }
      try { await del(id); } catch (e) { removeErrors.set(id, String(e?.message || e)); }
      if (items.get(id)?.durable && !items.get(id)?.storageError) return true;
      if (!inert) { removeErrors.set(id, items.get(id)?.storageError || removeErrors.get(id) || 'device storage refused the write'); return !!items.get(id)?.durable; }
      // Writes are failing (full or broken device storage, 21 Oct 2026: Delete still refused after the quarantine fix).
      // Erase every stored copy instead: deleting frees space where a write cannot. The in-memory tombstone keeps the
      // take from being re-imported this session; with no stored copy left, nothing can bring it back after a reload.
      let erased = false;
      try { await open(); await tx('readwrite', s => s.delete(id)); erased = true; } catch (e) { removeErrors.set(id, String(e?.message || e)); }
      let fallbackClear = true;
      try {
        localStorage.removeItem(PREFIX + id);
        const legacy = JSON.parse(localStorage.getItem(LS) || '[]');
        if (legacy.some(x => x?.id === id)) localStorage.setItem(LS, JSON.stringify(legacy.filter(x => x?.id !== id)));
      } catch (_) { fallbackClear = false; }
      const marker = items.get(id); if (marker) await put(marker).catch(() => {}); // space was just freed: retry the tombstone
      emit();
      if ((erased && fallbackClear) || (items.get(id)?.durable && !items.get(id)?.storageError)) { removeErrors.delete(id); return true; }
      if (!removeErrors.has(id)) removeErrors.set(id, items.get(id)?.storageError || 'device storage refused the delete');
      return false;
    },
    removeError(id) { return removeErrors.get(id) || ''; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onSent(fn) { sentHooks.add(fn); return () => sentHooks.delete(fn); },
    watchSent(id, done, ms) { return watchSentOn(api)(id, done, ms); },
    // fn(item, request) after a new-thread message is saved; request.space === false: file it nowhere.
    onNew(fn) { newHooks.add(fn); return () => newHooks.delete(fn); },
    // fn(item) once the box took an orb take as a background task (item.dumped: title, record_id, thread_id).
    onDump(fn) { dumpHooks.add(fn); return () => dumpHooks.delete(fn); },
    notice, paintNotice, pump, load, bounded, TRANSCRIBE_TIMEOUT_MS, _items: items, AUTO_TRIES, BACKOFF,
  };
  addEventListener('beforeunload', e => { if ([...items.values()].some(it => it.state !== 'sent' && !it.durable)) { e.preventDefault(); e.returnValue = ''; } });
  addEventListener('online', wake);
  addEventListener('wos:upload-slow', emit);
  addEventListener('wos:sending-paused', e => {
    emit(); // every screen switches between the update line and Sending now, not at the next outbox change
    if (e.detail?.paused) return;
    wake();
    for (const id of [...heldForUpdate]) { heldForUpdate.delete(id); api.retryConversation(id); }   // app voice input held above
  });
  // A graceful restart is over (WizReach dispatches wizreachchange): sends it held are ordinary sent receipts again, so
  // a later restart never reads them as held, and the cleanup that kept them for the hold runs now (issue 1362).
  addEventListener('wizreachchange', () => {
    if (window.WizReach?.restart?.()) return;
    const held = [...items.values()].filter(it => it.restartPending);
    if (!held.length) return;
    for (const it of held) delete it.restartPending;
    Promise.all(held.map(it => put(it).catch(() => {}))).then(() => { emit(); pump(); });
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  api.newSessionId = newSessionId; // (a thread id minted before its first send: the Chat view's, core/chats-send.js)
  window.WosOutbox = api;
  load().then(() => { holdSend(); schedule(0); });
})();
