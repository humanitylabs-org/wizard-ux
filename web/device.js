/* WizardOS · device features (feature/native-parity)
 *
 * The web half of the Android-native features. Everything here is a no-op in a browser/PWA or an older shell
 * (no window.WizardOSDevice), except the web hot-reload, which works everywhere.
 *
 *  #14 Background recording: the orb records in Android's foreground-service recorder (app.js asks
 *      WizardOSDevice.recStart). Here: pick a still-running take back up after a reload, act on the
 *      notification's Stop/Send, and offer takes cut short by an app kill (Send → durable outbox / Delete).
 *  #20 Share to Wizard: other apps' share sheet → native copy → this sheet → upload to Wizard Files → send
 *      to a new chat or an existing thread (through the outbox like every send).
 *  #21 Reply notifications: every send the outbox delivers is handed to the native reply watcher, which posts
 *      "Archimedes replied" while WizardOS is in the background; a tap opens that thread.
 *  #22 Updates: newer signed APKs download + install by themselves (one "Update ready · tap to restart" banner while
 *      WizardOS is in front, nothing mid-recording), and a
 *      web hot-reload that keeps chat drafts.
 */
(() => {
  'use strict';
  if (window.WizHomeScreenPolicy?.mode) return; // session owner handles restore; never recover/send workspace voice takes
  const W$ = () => window.__wos;
  const DEV = () => { const d = window.WizardOSDevice; return d && typeof d.version === 'function' ? d : null; };
  const OUTBOX = window.WosOutbox || null;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Product name: WizardOS, always one word (James, 8 Nov 2026; wizard-os#436).
  const OS = () => 'WizardOS';
  const toast = (i, t, ms) => W$()?.toast?.(i, t, ms);
  const J = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const log = (...a) => { window.__devLog = (window.__devLog || []).concat(a.join(' ')).slice(-60); };
  const fmtMs = ms => { const s = Math.round((Number(ms) || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const fsize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B';

  /* ---------------- overlay sheet (registered with Back via app.js backStep → WosDevice.back) ---------------- */
  let sheet = null; // { kind, el, onBack }
  function openSheet(kind, html, onBack) {
    closeSheet();
    const el = document.createElement('div');
    el.className = 'dv-wrap'; el.dataset.dv = kind;
    el.innerHTML = `<div class="dv-scrim" data-dvclose></div><section class="dv-sheet" role="dialog" aria-label="${esc(kind)}">${html}</section>`;
    ($('#device') || document.body).appendChild(el);
    // The share sheet keeps the orb usable: dock + voice layer sit above its scrim so the note can be dictated.
    $('#device')?.classList.toggle('dv-share-open', kind === 'share');
    requestAnimationFrame(() => el.classList.add('open'));
    sheet = { kind, el, onBack };
    // All device sheets, including recorder recovery, use the same Back cleanup.
    el.addEventListener('click', e => {
      if (!e.target.closest('[data-dvclose]') && e.target !== el) return;
      e.preventDefault(); e.stopImmediatePropagation(); back();
    });
    return el;
  }
  function closeSheet() {
    if (!sheet) return false;
    const el = sheet.el; sheet = null;
    $('#device')?.classList.remove('dv-share-open');
    el.classList.remove('open'); setTimeout(() => el.remove(), 220);
    return true;
  }
  function back() {
    if (WEB()?.back()) return 'device-weblist';
    if (!sheet) return null;
    const k = sheet.kind, fn = sheet.onBack;
    closeSheet(); try { fn && fn(); } catch (e) {}
    return 'device-' + k;
  }

  /* ---------------- chunked native reads → Blob ---------------- */
  function readBlob(read, type, expected) {
    const parts = []; let off = 0, size = 0;
    if (expected !== undefined && (!Number.isSafeInteger(expected) || expected <= 0)) throw new Error('Native recording size unavailable · original kept on device');
    for (let k = 0; k < 4000 && off >= 0; k++) {
      const c = J(read(off));
      if (!c || typeof c.b64 !== 'string' || !Number.isInteger(c.next)) throw new Error('Incomplete native recording read · original kept on device');
      const bin = atob(c.b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      size += u.length;
      if (!u.length || (c.next !== -1 && c.next !== off + u.length) || (expected !== undefined && size > expected)) throw new Error('Invalid native recording chunk · original kept on device');
      parts.push(u); off = c.next;
    }
    if (off !== -1 || (expected !== undefined && size !== expected)) throw new Error('Incomplete native recording · original kept on device');
    return new Blob(parts, { type: type || 'application/octet-stream' });
  }
  const readRecording = (id, expected) => readBlob(off => DEV().recRead(id, off), 'audio/aac', Number(expected));

  /* ================= #14 background recording: resume, notification Stop/Send, recovery ================= */
  const handledTakes = new Set();
  const isDictation = take => take?.kind === 'dictation' || !!window.__wosDictationTake?.(take?.id);
  const voiceKind = take => {
    if (!take || (!['auto', 'command'].includes(take.kind) && !isDictation(take))) return false;
    try { const ids = window.WizAppCapture?.getState?.()?.nativeDeviceTakeIds; return !Array.isArray(ids) || !ids.includes(take.id); }
    catch (_) { return false; }
  };
  function nativeOwner(id) {
    const capture = window.WizAppCapture;
    if (!capture) return 'voice'; // legacy-only shell
    try {
      const state = capture.getState?.();
      if (Array.isArray(state?.nativeDeviceTakeIds) && state.nativeDeviceTakeIds.includes(id)) return 'app';
      const loan=window.WosOrbHandoff?.nativeTake(id);
      if(state?.nativeRegistryReady && loan && (!state.active || state.meetingId===loan.meetingId))return 'voice';
      if (state?.nativeOwnershipReady !== true || !Array.isArray(state.nativeDeviceTakeIds) || state.active || state.recording) return 'unknown';
      return 'voice';
    } catch (_) { return 'unknown'; }
  }
  function offerRecorderControls(a) {
    const state = window.WizAppCapture?.getState?.();
    if (sheet || a.kind || state?.nativeRegistryReady !== true || state.active || state.appId || state.nativeDeviceTakeIds.includes(a.id)) return;
    const id = a.id;
    const el = openSheet('recorder-controls', `<div class="dv-head"><span class="dv-ic">🎙</span><div><b>Wizard microphone still held</b><small>Older recorder · destination unknown · ${fmtMs(a.ms)}</small></div></div>
      <p class="dv-note">The recording survived reopening. Show its timer, Pause and Cancel controls. Nothing will be sent or discarded automatically.</p>
      <button class="dv-btn primary" data-rec-controls>Show recording controls</button>`);
    el.querySelector('[data-rec-controls]').addEventListener('click', () => {
      // Exact-id and shared ownership fencing at activation, not just when the card painted.
      const current = J(DEV()?.recActive?.()), shared = window.WizAppCapture?.getState?.();
      if (current?.id !== id || current.kind || shared?.nativeRegistryReady !== true || shared.active || shared.appId || shared.nativeDeviceTakeIds.includes(id)) { closeSheet(); return; }
      closeSheet(); W$()?.nativeResume(current);
    });
  }
  function syncRecorder(why) {
    const d = DEV(), w = W$(); if (!d || !w || typeof d.recActive !== 'function') return;
    const a = J(d.recActive());
    if (a && a.id && w.voice === 'idle') {
      const owner = nativeOwner(a.id);
      if (owner === 'voice') { if (w.nativeResume(a)) log('rec:resume', a.id, why); }
      else { log('rec:owner', a.id, owner); if (owner === 'unknown') offerRecorderControls(a); } // retain unknown/app takes; never adopt them into Chats
    }
    if (w.V.native && w.V.nativeStopped !== w.V.native && (!a || a.id !== w.V.native)) {
      // The take ended outside the page (notification Stop/Send, or the recorder failed) while we were away.
      const id = w.V.native; w.V.native = null; w.setVoice('idle'); w.txHide();
      const p = J(d.recPending()) || []; const t = p.find(x => x.id === id);
      if (t && t.send) return sendTake(t, 'notification');
    }
    offerPending(why);
  }
  function offerPending(why) {
    const d = DEV(); if (!d || sheet || W$()?.voice !== 'idle') return;
    if (!OUTBOX?.recoveryComplete) return; // native IDs cannot race durable custody hydration
    releaseNativeCustody();
    const native = J(d.recPending()) || [];
    const retained = [...(window.__wosDictationRecovery?.() || []), ...(window.__wosVoiceRecovery?.() || [])];
    const merged = new Map(native.map(t => [t.id, t]));
    for (const t of retained) if (!merged.has(t.id)) merged.set(t.id, t);
    const list = [...merged.values()].filter(t => voiceKind(t) && !handledTakes.has(t.id) && !OUTBOX.nativeItem(t.id));
    if (!list.length) return;
    // Send was already pressed in the notification: the owner said send, so send.
    const go = list.filter(t => t.send && !isDictation(t));
    for (const t of go) sendTake(t, 'notification');
    const ask = list.filter(t => !t.send || isDictation(t));
    if (!ask.length) return;
    log('rec:offer', ask.map(t => t.id + ':' + t.state).join(','), why);
    const el = openSheet('recording', `
      <div class="dv-head"><span class="dv-ic">◉</span><div><b>${ask.length > 1 ? `${ask.length} recordings saved` : 'Recording saved'}</b><small>${ask[0].state === 'interrupted' ? `${OS()} closed while you were recording. Nothing was lost.` : 'You stopped it from the notification.'}</small></div></div>
      ${ask.map(t => `<div class="dv-take" data-take="${esc(t.id)}"><span class="dv-tk">${fmtMs(t.ms)} · ${esc(fsize(t.bytes || 0))}</span>
        <button class="dv-btn" data-takeact="delete">Delete</button><button class="dv-btn primary" data-takeact="send">${isDictation(t) ? 'Transcribe &amp; copy' : 'Send'}</button></div>`).join('')}
      <p class="dv-note">Dictation is transcribed for copying only; it is never sent. Send on other recordings sends a new chat to ${window.WizConfig.agent()}.</p>`);
    el.addEventListener('click', e => {
      if (e.target.closest('[data-dvclose]')) return back();
      const b = e.target.closest('[data-takeact]'); if (!b) return;
      const row = b.closest('[data-take]'), t = ask.find(x => x.id === row.dataset.take); if (!t) return;
      row.remove();
      if (b.dataset.takeact === 'send') sendTake(t, 'recovered'); else { handledTakes.add(t.id); try { d.recClaim(t.id); W$().recDone(t.id); } catch (x) {} toast('✕', 'Recording deleted', 1400); }
      if (!el.querySelector('[data-take]')) closeSheet();
    });
  }
  /* A take that ended outside the page goes straight to the durable outbox (which transcribes and sends it),
   * then the native copy is deleted. Saved before anything goes over the network, so it can't be lost. */
  async function sendTake(t, how) {
    const d = DEV(), w = W$(); if (!d || !w || !voiceKind(t) || handledTakes.has(t.id)) return;
    if (isDictation(t)) {
      if (nativeOwner(t.id) !== 'voice') return;
      w.recoverDictation(t); // failures remain retryable through their exact-ID recovery marker
      return;
    }
    handledTakes.add(t.id);
    try {
    await OUTBOX.load();
    // Held parking and terminal tombstones own their native leftovers, never a second Send.
    if (OUTBOX.nativeItem(t.id)) { releaseNativeCustody(); return; }
    const pin = window.__wosReplyTake?.(t.id);
    if (pin?.custodyId) {
      if (!w.nativeResume({...t,paused:true})) throw Error('Original reply retained · restore it in Recordings');
      return await w.nativeFinish(t.id,true);
    }
    // Keep the native pending owner discoverable until durable handoff. recRead does not
    // require recClaim; claiming now hides it from recPending after a WebView reload.
    const blob = readRecording(t.id, t.bytes);
    if (blob.size < 600 || (Number(t.bytes) > 0 && blob.size !== Number(t.bytes))) throw new Error('Incomplete native recording · original kept on device');
    // A voice reply started from a thread's composer mic stays that thread's, even when it ended outside the page.
    const snap = window.WosOrbHandoff?.takeSnap(t.id), target = snap?.view;
    const route = snap?.route || window.WosModels.voiceRoute(t.id);
    const sid = target?.thread || pin?.sid || '', task = globalThis.WizCore?.taskLinks?.replyOf(target ? target.box : pin?.box) || null; // the linked task the take was started on (wizard-ux issue 3378)
    const it = await OUTBOX.enqueue({ nativeId: t.id, nativeVia: t.via || '', nativeMs: t.ms, ...(how === 'recovered' ? { space: false } : {}), ...(route || {}), pickedFor: route?.agent || '', meetingEventId:snap?.meetingEventId||'', agent:target?.agent||'', kind: sid && sid!=='__new__' ? 'reply' : 'new', sessionId: sid==='__new__'?'':sid, steerRunId: snap?.meetingEventId ? '' : pin?.steerRunId || '', text: '', audio: blob, ...(task ? { reply: task } : {}), source: pin ? 'chat' : 'orb', how,
      instructions: (window.WizConfig.owner() ? window.WizConfig.owner() + ' recorded' : 'The owner recorded') + ' this with the WizardOS orb on their Android phone' + (pin ? ' as a voice reply in this thread' : '') + (how === 'recovered' ? '; the recording was interrupted and recovered' : '') + '. The original recording is attached as a voice note.' });
    releaseNativeCustody();
    log('rec:sent', t.id, it.id, how);
    if(snap?.meetingEventId && it.durable)await window.WosOrbHandoff.end(window.WosOrbHandoff.forTake(t.id),{status:'captured',voiceTakeId:t.id,deliveryKey:it.id});
    toast('✦', it.durable ? 'Recording kept · waiting to send' : 'Device save failed · original kept by Android', 2400);
    try { w.openWizardThread(it.sessionId); } catch (e) {}
    } catch (e) { handledTakes.delete(t.id); toast('!', String(e.message || 'Recording kept on device · retry from recording recovery'), 4000); }
  }
  const releasedNative = new Set();
  function releaseNativeCustody() {
    const d = DEV(); if (!d) return;
    for (const it of OUTBOX?._items.values() || []) {
      if (OUTBOX.quarantined(it.id) || !it.durable) continue;
      for (const id of new Set([it.nativeId,...(it.nativeIds||[])].filter(Boolean))) {
      if (releasedNative.has(id)) continue;
      try {
        if (!W$()) continue;
        W$().recDone(id); releasedNative.add(id);
        const pin = window.__wosReplyTake?.(id); if (pin) window.__wosReplyTake(null);
      } catch (_) {} // native still owns its copy if the bridge is unavailable
      }
    }
  }
  OUTBOX?.onChange(releaseNativeCustody);
  /* The live take's recorder stopped without a Send, Pause or Cancel from the owner. Its file is closed and waits in
   * the phone's recordings (recPending), so the take stays on the orb, paused: tap the orb (or the chat's send arrow) to
   * send it, Cancel to drop it. Resume can't reopen a closed file, so it says so instead of pretending to record. */
  function keepInterrupted(w, id) {
    const V = w.V;
    if (V.native !== id || V.cancelled || V.kind === 'command' || (V.state !== 'listen' && V.state !== 'paused')) return false;
    if (V.state === 'listen') V.acc += performance.now() - V.t0;
    V.nativeStopped = id;
    w.setVoice('paused'); V.resumeBlocked = true;
    let via = ''; try { via = (J(DEV()?.recPending()) || []).find(x => x.id === id)?.via || ''; } catch (_) {}
    const why = via === 'notification-stop' ? 'Stopped from the notification' : 'Mic interrupted', t = document.getElementById('txRouteText');
    if (t) t.textContent = why + (V.kind === 'dictation' ? ' · kept · tap the orb to transcribe' : ' · kept · tap the orb to send');
    toast('⏸', why + ' · your recording is kept', 3200);
    log('rec:kept', id, via);
    return true;
  }
  function onRec(ev) {
    const w = W$(); if (!w) return;
    log('rec:' + ev.type, ev.id);
    if (ev.type === 'send' && w.V.native === ev.id) { w.setVoice('think'); return w.nativeFinish(ev.id, true); }
    if (ev.type === 'send') return syncRecorder('send-event');
    // Android ended the live take on its own (mic taken away, the notification's Stop): keep it paused and kept, like the
    // browser recorder's "Mic interrupted", never a silent jump to idle (wizard-ux issue 2175).
    if (ev.type === 'stopped' && w.V.native === ev.id && keepInterrupted(w, ev.id)) return;
    if ((ev.type === 'stopped' || ev.type === 'error') && w.V.native === ev.id) {
      w.V.native = null; w.setVoice('idle'); w.txHide();
      if (ev.type === 'error') toast('!', 'The microphone stopped · recording saved if anything was captured', 2600);
      return offerPending('stopped');
    }
  }

  /* ================= #20 share to Wizard ================= */
  async function onShare(id) {
    const d = DEV(), m = J(d?.shareMeta(id));
    if (!m) { toast('!', 'That share expired · share it again', 2400); return; }
    closeSheet();
    const port = window.WosDevicePort;
    const [cap] = await Promise.all([port?.capability('device.shares'), window.WizConfig?.ready]);
    if (!J(d?.shareMeta(id))) return; // Back during cold-start discovery already cancelled this import
    let queued = false;
    const finishNative = async () => {
      if (cap) await port.call('device.shares.finish', {shareId:id});
      else d.shareDone(id);
    };
    const resumable = cap && window.WizConfig?.has('resumable_uploads') && m.items?.length && m.items.every(f => /^[a-f0-9]{64}$/.test(f.sha256 || ''));
    // Wait for either the web receipt or native queue acknowledgement before releasing custody.
    // This also covers a resumable import whose owner removes every file and sends only a comment.
    const result = await window.WizShareWizard.open({durable:true,
      android:true, text:m.text || '', subject:m.subject || '', from:m.from || '', skipped:m.skipped || 0,
      onPresented:cap ? () => port.call('device.shares.present', {shareId:id}).catch(() => {}) : null,
      onCancelled:cap ? () => finishNative().catch(() => {}) : null,
      nativeQueue:resumable ? async job => {
        queued = true;
        const receipt = await port.call('device.shares.queue', {shareId:id, agent:job.agent, agentLabel:job.agentLabel,
          thread:job.target === '__new__' ? '' : job.target, note:job.note, keptItemIndexes:job.keptItemIndexes});
        if (!receipt?.queued) throw new Error('Share was not queued');
        await finishNative().catch(() => {}); // durable queue custody must not become a duplicate retry if closing loses its reply
      } : null,
      items:(m.items || []).map(f => ({...f, read:() => readBlob(off => d.shareRead(id, f.n, off), f.mime)}))
    });
    if ((result === 'sent' && !queued) || (!cap && result === 'cancelled')) {
      try { await finishNative(); } catch (_) {}
    }
    log('share:result', id, result);
  }

  /* ================= #21 reply notifications for chats sent from WizardOS ================= */
  /* Chat replies as Chats notifications (wizard-ux issue 1619, on for everyone; switch wizard/phone-chat-replies
   * removed). With the Android app reading Notifications per app (AppNotify), the send is handed to the box instead of the
   * native reply watcher: the Agent Service follows the run and posts the reply to Notifications under Chats, and the
   * phone's per-app reader shows it on the Chats channel (a tap opens the thread, reading it clears it), so the phone
   * never polls this run. Anything the box refuses (an older Service, no Notifications app) keeps the watcher. */
  function chatNotesOn(d) {
    try {
      return typeof d.appNotifyOn === 'function' && d.appNotifyOn() === true;
    } catch (e) { return false; }
  }
  // A box that takes the connection but never answers must not cost the reply: without a 202 within a few seconds the
  // hand-over is cancelled and the native watcher takes the run, as before.
  const BOX_WATCH_MS = 5000;
  async function boxWatch(it, runId, title) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = 0;
    const late = new Promise(res => { timer = setTimeout(() => { try { ctl?.abort(); } catch (e) {} res(false); }, BOX_WATCH_MS); });
    const ask = (async () => {
      try {
        const r = await fetch('/wizard/v1/phone/reply-notes', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json' }, ...(ctl ? { signal: ctl.signal } : {}),
          body: JSON.stringify({ session: it.sessionId, run: runId, title, ...(it.agent ? { agent: it.agent } : {}) }) });
        return r.status === 202;
      } catch (e) { return false; }
    })();
    try { return await Promise.race([ask, late]); } finally { clearTimeout(timer); }
  }
  // Chat replies on the phone (wizard-os issue 1197, on for everyone): None = neither the box nor the
  // native watcher follows the run. Needs me = only the box (the phone keeps only a chat waiting on the owner); the
  // native watcher posts every reply, so it never stands in for the box there.
  const replyLevel = () => { try { const P = window.WosBell?.phone; return P?.level ? P.level('chats') : 'all'; } catch (e) { return 'all'; } };
  OUTBOX?.onSent(async (it, res) => {
    const d = DEV(); if (!d || typeof d.watchRun !== 'function' || !res?.runId) return;
    const level = replyLevel();
    if (level === 'none') { log('watch:off', it.sessionId, res.runId); return; }
    const s = W$()?.live?.session?.(it.sessionId);
    const title = (s?.title && s.title !== 'Untitled chat' ? s.title : (it.text || 'Voice note')).slice(0, 60);
    if (chatNotesOn(d) && await boxWatch(it, res.runId, title)) { log('watch:box', it.sessionId, res.runId); return; }
    if (level === 'needs') { log('watch:needs-only', it.sessionId, res.runId); return; }
    try { d.watchRun(it.sessionId, res.runId, title); log('watch', it.sessionId, res.runId); } catch (e) {}
  });

  /* Reading a thread anywhere in Wizard (opening it from the list, having it on screen, or reading it on another
   * Wizard surface — seen state syncs) clears its reply notifications, not just a tap on the notification itself.
   * Rule: a notification goes once the thread's seen time is at or after the moment it was posted, so a fresh reply
   * that the session list hasn't caught up with yet is never swept away. */
  const seenAtOf = (L, id) => {
    const s = L.session?.(id); if (!s) return NaN;
    const r = L.seenRecord?.(s) || L.seen?.threads?.[`${s.runtime}:${s.id}`]; if (!r) return NaN;
    return typeof r.seenAt === 'number' ? r.seenAt : Date.parse(r.seenAt ?? '');
  };
  function sweepReadNotes(why) {
    const d = DEV(), L = W$()?.live; if (!d || typeof d.replyNotes !== 'function' || !L?.ok) return 0;
    const notes = J(d.replyNotes()) || []; let n = 0;
    for (const id of new Set(notes.filter(x => seenAtOf(L, x.s) >= x.at).map(x => x.s))) {
      try { n += Number(d.clearThread(id)) || 0; } catch (e) {}
    }
    if (n) log('notes:cleared', why, n);
    return n;
  }

  /* ================= #22 updates: native APK banner ================= */
  let upd = null, updHidden = 0;
  // Installation stays with the native updater, including older APKs without hold reasons.
  let updateAction = '', updateActionTimer = 0;
  const readyText = u => `${OS()} ${u.version || 'update'} is ready`;
  function knownTakeLive() {
    try {
      const w = W$(), c = window.WizAppCapture?.getState?.();
      // A processing/sent take, a deferred reason and an old APK's updateRecording() (which can report a stale or generic
      // mic claim) are not live recording evidence: native still fences genuine takes, and its refusal gets a recovery path.
      return !!J(DEV()?.recActive?.())?.id || ['listen', 'paused'].includes(w?.voice) || !!c?.recording;
    } catch (_) { return true; } // never bypass an unreadable recorder
  }
  const readyMessage = u => `${readyText(u)}${knownTakeLive() ? ' · Finish your recording first' : updateAction ? ' · ' + updateAction : ''}`;
  function refreshUpdate() { renderUpdate(); if (W$()?.sheet === 'settings') W$().renderSettings(); }
  function installUpdate() {
    const d = DEV(); if (!d) return;
    if (knownTakeLive()) {
      updateAction = 'Finish your recording first, then tap Install now'; refreshUpdate();
      return; // Never stop, cancel or send somebody’s take for an update.
    }
    clearTimeout(updateActionTimer);
    updateAction = 'Opening installer…'; refreshUpdate(); // feedback on this frame, not after native I/O
    try { d.updateInstall(); log('update:install'); }
    catch (_) { updateAction = 'Couldn’t open the installer · tap Install now to retry'; refreshUpdate(); return; }
    // Older APKs may refuse a stale in-process mic claim. Explain a real recovery path, never open an APK URL.
    updateActionTimer = setTimeout(() => {
      const latest = J(d.updateState?.());
      if (latest) upd = latest;
      updateAction = upd?.state === 'deferred' && !knownTakeLive()
        ? `If no recording is active, force stop ${OS()} in Android’s App info, reopen it, then tap Install now`
        : '';
      refreshUpdate();
    }, 2500);
  }
  const UPD_TEXT = {
    available: u => [`${OS()} ${u.version} is available`, 'Update'],
    // Ready/deferred share one owner action. Never promise an automatic restart.
    ready: u => [readyMessage(u), 'Install now'],
    downloading: u => [`Downloading ${u.version}… ${u.progress || 0}%`, ''],
    verifying: u => [`Checking ${u.version}…`, ''],
    installing: () => ['Restarting into the update…', ''],
    confirm: u => [`Finish installing ${u.version} in Android’s installer`, 'Again'],
    installer: u => [`Finish installing ${u.version} in Android’s installer`, 'Again'],
    deferred: u => [readyMessage(u), 'Install now'],
    permission: () => [`Allow ${OS()} to install updates, then come back`, 'Allow'],
    error: u => [u.message || 'Update failed', 'Retry'],
  };
  // The banner repaints when the WizardOS name tweak is toggled, without a reload. wos:experience fires after the
  // tweaks are applied to data-tweaks (wos:tweak-choice fires before), and also for recipe or other-device changes.
  window.addEventListener?.('wos:experience', () => { if (upd) { try { renderUpdate(); } catch (_) {} } });
  function renderUpdate() {
    let el = $('#dvUpdate');
    const u = upd, t = u && UPD_TEXT[u.state];
    if (!t || (updHidden && updHidden === u.versionCode && (u.state === 'available' || u.state === 'ready'))) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'dvUpdate'; el.className = 'dv-update'; el.setAttribute('role', 'status');
      // In the notification stack (core/notify.js); appended here only on a page without it.
      const at = $('#device') || document.body;
      if (!window.WosNotify?.place?.(el)) at.appendChild(el);
      el.addEventListener('click', e => {
        if (e.target.closest('[data-upd="later"]')) { updHidden = upd?.versionCode || 1; renderUpdate(); return; }
        // Only Install now starts installation; reading the banner is not consent.
        if (e.target.closest('[data-upd="go"]')) { installUpdate(); }
      });
    }
    const [msg, btn] = t(u);
    el.hidden = false; el.dataset.state = u.state;
    el.innerHTML = `<span class="dv-ui">↻</span><span class="dv-um">${esc(msg)}</span>${btn ? `<button data-upd="go">${esc(btn)}</button>` : ''}${u.state === 'available' || u.state === 'ready' ? '<button class="later" data-upd="later" aria-label="Later">×</button>' : ''}`;
  }
  function onUpdate(u) { if (u.state !== 'deferred' || u.versionCode !== upd?.versionCode) { updateAction = ''; clearTimeout(updateActionTimer); } upd = u; log('update:' + u.state, u.version || '', u.message || ''); renderUpdate(); if (W$()?.sheet === 'settings') W$().renderSettings(); }

  /* ================= #22 web hot-reload that keeps drafts =================
   * Detection, thread attribution, the banner and the guarded reload live in core/web-update.js, shared with
   * the desktop shell. This file supplies the phone host: mount, open thread, busy, save drafts first. */
  const DRAFTS = 'wos.drafts.v1';
  const WEB = () => window.WizWebUpdate;
  const checkWeb = force => WEB()?.check(force);
  // The phone's own work that a reload would lose: a voice take (device recorder or in-page), a sheet or share,
  // uploads. App recorders and holds are judged by core/web-update.js (a native Mizel meeting survives a reload).
  function webBusy() {
    try { if (J(DEV()?.recActive?.())?.id) return true; } catch (_) { return true; }
    const w = W$(); if (!w) return true;
    // Sending (think) a take the outbox already owns survives a reload: the new page finishes that send.
    if ((w.voice !== 'idle' && !(w.voice === 'think' && w.voiceHandedOff)) || sheet || window.WizShareWizard?.busy || w.voiceBorrowing) return true; // incl. an orb take parked on a meeting loan
    return !!window.WizCore?.draftUploads?.busy() || Object.keys(w.wins).some(k => (w.chatState(k).files || []).some(f => f.uploading));
  }
  function saveDrafts() {
    const w = W$(); if (!w) return;
    const out = {};
    for (const k of Object.keys(w.wins)) {
      if (w.wins[k].app !== 'chats') continue;
      const c = w.chatState(k); if (globalThis.WizCore?.taskLinks?.isBox(c.draftFor)) continue; // a linked task's words: kept under that task already (wizard-ux issue 3378)
      const ta = document.querySelector(`[data-win="${k}"] .ch-compose textarea`);
      const draft = ta ? ta.value : c.draft || '';
      const files = (c.files || []).filter(f => f.id && !f.uploading).map(({ id, name, mime, bytes }) => ({ id, name, mime, bytes }));
      if (draft || files.length) out[k] = { thread: w.wins[k].thread || null, draft, files };
    }
    try { Object.keys(out).length ? localStorage.setItem(DRAFTS, JSON.stringify({ at: Date.now(), out })) : localStorage.removeItem(DRAFTS); } catch (e) {}
  }
  function restoreDrafts() {
    const w = W$(); if (!w) return;
    const s = J(localStorage.getItem(DRAFTS)); if (!s?.out || Date.now() - s.at > 864e5) return;
    let n = 0;
    for (const [k, v] of Object.entries(s.out)) {
      const win = w.wins[k]; if (!win || win.app !== 'chats' || (win.thread || null) !== v.thread) continue;
      const c = w.chatState(k);
      if (!c.draft && v.draft) { c.draft = v.draft; n++; }
      if (!(c.files || []).length && v.files?.length) { c.files = v.files.map(f => ({ ...f, key: Math.random().toString(36).slice(2) })); n++; }
      w.renderChats(win);
    }
    if (n) log('drafts:restored', n);
  }
  // An app window playing sound (Wizard Music, Meditate…): a reload would cut it off, so never do that behind your back.
  function mediaPlaying() {
    if (window.WizBackgroundAudio?.lastState?.wantPlaying) return true;
    return [...document.querySelectorAll('iframe')].some(f => {
      try {
        const w = f.contentWindow, d = f.contentDocument; if (!w || !d) return false;
        if (w.navigator.mediaSession && w.navigator.mediaSession.playbackState === 'playing') return true;
        return [...d.querySelectorAll('audio,video')].some(m => !m.paused && !m.ended);
      } catch (e) { return false; }
    });
  }

  /* ================= wiring ================= */
  const api = window.WosDevice = {
    ready: false, back,
    get sheet() { return sheet ? sheet.kind : null; },
    /* Native → page: queued intents (share, recovery notification). Returns true when taken. */
    handle(h) {
      if (!h || !W$()) return false;
      if (h.action === 'share' && h.id) { onShare(String(h.id)); return true; }
      if (h.action === 'recover') { W$().closeSheets?.(); syncRecorder('notification'); return true; }
      return false;
    },
    /* Native → page events: rec (recorder), update (APK updater). */
    event(type, ev) {
      if (type === 'rec' && ev) onRec(ev);
      if (type === 'update' && ev) onUpdate(ev);
      return true;
    },
    // Native data only; the shared Settings registry owns all About markup.
    settingsState() {
      const d = DEV(); if (!d) return null;
      const n = J(d.notifications()) || {};
      const u = upd || J(d.updateState()) || {};
      const ver = u.installed || (J(d.updateState()) || {}).installed || '';
      const sub = u.distribution === 'play' ? 'Google Play updates WizardOS · tap to open' : u.state === 'ready' ? `${UPD_TEXT.ready(u)[0]} · Install now` : u.state === 'available' ? `${u.version} is available · tap to update` : u.state === 'error' ? `${u.message || 'Update failed'} · tap to retry` : u.state === 'deferred' ? `${UPD_TEXT.deferred(u)[0]} · Install now` : u.state === 'current' ? 'Up to date' : u.state === 'offline' ? 'Couldn’t check · tap to try again' : 'Tap to check for updates';
      return { notificationsAllowed: !!n.allowed, installed: ver, updateDescription: sub };
    },
    readRecording,
    recoverRecorder: () => syncRecorder('control'),
    // The Android app refused a Wizard switch for a recording not sent yet: show it with Send / Delete (wizard-ux issue 1220).
    showUnsent: () => { offerPending('switch'); return sheet?.kind === 'recording'; },
    saveDrafts, checkWeb, sweepReadNotes, mediaPlaying, _state: () => { const w = WEB()?._state() || {}; return { sheet: sheet?.kind || null, upd, webPending: !!w.pending, print0: !!w.print0, changes: w.changes || [], listOpen: !!w.listOpen }; },
  };
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-dvupd]')) return;
    const d = DEV(); if (!d) return;
    // The Google Play build: the row opens WizardOS in Google Play (no APK installer, nothing to check here).
    if (upd?.distribution === 'play') { try { d.updateInstall(); } catch (_) {} return; }
    if (upd && (upd.state === 'available' || upd.state === 'ready' || upd.state === 'error' || upd.state === 'installer' || upd.state === 'confirm' || upd.state === 'permission' || upd.state === 'deferred')) installUpdate(); else { d.updateCheck(); toast('↻', 'Checking for updates', 1400); }
  });

  function boot() {
    if (!W$()) return setTimeout(boot, 200);
    restoreDrafts();
    api.ready = true;
    const d = DEV();
    W$()?.live?.onChange?.(() => sweepReadNotes('seen'));
    if (d) {
      syncRecorder('boot');
      upd = J(d.updateState()); renderUpdate();
      setTimeout(() => { try { d.updateCheck(); } catch (e) {} }, 2500);
    }
    WEB()?.init({
      shell: 'phone', log,
      mount: () => $('#device') || document.body,
      openThread: id => W$()?.openWizardThread?.(id),
      busy: webBusy,
      beforeReload: saveDrafts,
      toast,
    });
  }
  addEventListener('wos-native-resume', () => { if (api.ready) { syncRecorder('resume'); sweepReadNotes('resume'); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveDrafts();
    else if (api.ready) syncRecorder('visible');
  });
  addEventListener('pagehide', saveDrafts);
  addEventListener('wizard-app-capture-state', () => { if (api.ready) syncRecorder('app-capture'); });
  boot();
})();
