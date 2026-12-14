/* Wizard UX core: a live voice call for an app (WizardApp.voice.call; humanitylabs-org/wizard-thai#4, James 14 Dec
 * 2026: "Let's do A"). The shell owns the microphone, the WebRTC connection, playback (unlocked in the app's own tap:
 * Android WebView refuses play() outside a gesture), barge-in and the mic indicator. The app supplies the offer
 * exchange (its own server builds the model session and answers the SDP offer), gets every data-channel event
 * (transcripts, the model's function/tool calls) and can send events back (function results, session.update,
 * response.create). Nothing here knows about any one app or model, so a later voice assistant can use the same call.
 * One call at a time on this device: a new call ends the old one. Behind the switch wizard/voice-call (off).
 *
 * serve(appId, op, args, notify) is the one entry every transport uses (same-origin frames, sandboxed frames under the
 * browser boundary, a standalone app page): ops `available`, `open` (-> {id, sdp}), `answer` {id, sdp}, `send`
 * {id, event}, `mute` {id, on}, `end` {id}. notify(event, value, id) gets `state` ({state, reason}) and `event` (one
 * parsed data-channel event) for the call it opened. */
'use strict';
(() => {
  const SWITCH = 'wizard/voice-call', MAX_EVENT = 256 * 1024, MAX_SDP = 64 * 1024;
  const OPS = ['available', 'open', 'answer', 'send', 'mute', 'end'];
  let live = null, serial = 0, actx = null;
  const fault = (code, message) => Object.assign(new Error(message), { code });
  function switchedOn() {
    try { return (document.documentElement.dataset.tweaks || '').split(' ').includes(SWITCH); } catch (_) { return false; }
  }
  const supported = () => !!(navigator.mediaDevices?.getUserMedia && typeof RTCPeerConnection === 'function');
  const available = () => switchedOn() && supported();
  function tell(call, event, value) { try { call.notify(event, value, call.id); } catch (_) {} }
  function setState(call, state, reason) {
    if (call.state === 'ended' || call.state === state) return;
    call.state = state;
    tell(call, 'state', reason ? { state, reason } : { state });
    paint(call);
  }
  // The mic indicator: while a call holds the microphone, a small bar over every window names the app, with Mute and
  // End. It is the shell's own, so no app can hide that the microphone is open.
  function paint(call) {
    if (call.state === 'ended') { call.pill?.remove(); call.pill = null; return; }
    if (!call.pill) {
      const pill = document.createElement('div');
      pill.className = 'wz-voice-call'; pill.setAttribute('role', 'status'); pill.dataset.voiceCall = call.id;
      const dot = document.createElement('span'); dot.className = 'wz-voice-call-dot'; dot.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span'); text.className = 'wz-voice-call-text';
      const mute = document.createElement('button'); mute.type = 'button'; mute.className = 'wz-voice-call-mute';
      mute.onclick = () => setMuted(call, !call.muted);
      const end = document.createElement('button'); end.type = 'button'; end.className = 'wz-voice-call-end'; end.textContent = 'End';
      end.onclick = () => finish(call, 'owner');
      pill.append(dot, text, mute, end);
      (document.body || document.documentElement).appendChild(pill);
      call.pill = pill;
    }
    const words = call.state === 'live' ? (call.muted ? 'Mic muted' : 'Mic on') : 'Connecting';
    call.pill.querySelector('.wz-voice-call-text').textContent = words + ' · ' + call.label;
    const mute = call.pill.querySelector('.wz-voice-call-mute');
    mute.textContent = call.muted ? 'Unmute' : 'Mute'; mute.setAttribute('aria-pressed', call.muted ? 'true' : 'false');
    call.pill.dataset.state = call.state; call.pill.classList.toggle('is-muted', !!call.muted);
  }
  function setMuted(call, on) {
    call.muted = !!on;
    for (const t of call.mic?.getAudioTracks?.() || []) t.enabled = !call.muted;
    tell(call, 'state', { state: call.state, muted: call.muted });
    paint(call);
    return true;
  }
  function finish(call, reason) {
    if (!call || call.state === 'ended') return false;
    for (const t of call.mic?.getTracks?.() || []) { try { t.stop(); } catch (_) {} }
    try { call.dc?.close(); } catch (_) {}
    try { call.pc?.close(); } catch (_) {}
    try { call.audio?.pause(); call.audio.srcObject = null; call.audio.remove(); } catch (_) {}
    call.state = 'ended'; paint(call);
    if (live === call) live = null;
    tell(call, 'state', { state: 'ended', reason: String(reason || 'ended').slice(0, 40) });
    try { dispatchEvent(new CustomEvent('wizard-voice-call-state', { detail: { appId: call.appId, state: 'ended' } })); } catch (_) {}
    return true;
  }
  function owned(appId, id) {
    if (!live || live.appId !== appId || live.id !== id) throw fault('ended', 'No such call');
    return live;
  }
  // Playback unlocked inside the tap that started the call: play() on the one <audio> now (it plays the model as soon
  // as its track arrives) and resume one AudioContext, which some phones need before any sound plays.
  function unlock(call) {
    const audio = document.createElement('audio');
    audio.autoplay = true; audio.setAttribute('playsinline', ''); audio.hidden = true; audio.dataset.voiceCall = call.id;
    call.out = new MediaStream(); audio.srcObject = call.out;
    (document.body || document.documentElement).appendChild(audio);
    call.audio = audio;
    try { audio.play()?.catch?.(() => {}); } catch (_) {}
    try { const C = window.AudioContext || window.webkitAudioContext; if (C) { actx = actx || new C(); actx.resume?.()?.catch?.(() => {}); } } catch (_) {}
  }
  async function open(appId, args, notify) {
    if (!switchedOn()) throw fault('unavailable', 'Voice calls are off');
    if (!supported()) throw fault('unsupported', 'This device cannot make voice calls');
    if (live) finish(live, 'replaced');
    const call = { id: 'vc-' + (++serial) + '-' + Math.random().toString(36).slice(2, 10), appId, state: 'starting', muted: false,
      notify: typeof notify === 'function' ? notify : () => {}, bargeIn: args?.bargeIn !== false,
      label: (typeof args?.label === 'string' && args.label.trim() ? args.label.trim() : appId).slice(0, 48) };
    live = call;
    unlock(call);
    try { call.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (_) { finish(call, 'mic'); throw fault('mic', 'The microphone is not allowed'); }
    if (call.state === 'ended' || !switchedOn()) { for (const t of call.mic.getTracks()) t.stop(); finish(call, 'off'); throw fault('ended', 'The call ended'); }
    try { return await connect(call); }
    catch (e) { finish(call, 'failed'); throw e?.code ? e : fault('failed', 'The call could not start'); } // never keep the mic
  }
  async function connect(call) {
    const pc = new RTCPeerConnection(); call.pc = pc;
    pc.ontrack = e => {
      const tracks = e.streams?.[0]?.getTracks?.() || (e.track ? [e.track] : []);
      for (const t of tracks) if (!call.out.getTracks().includes(t)) call.out.addTrack(t);
      try { call.audio.play()?.catch?.(() => tell(call, 'state', { state: call.state, blocked: true })); } catch (_) {}
    };
    for (const t of call.mic.getTracks()) pc.addTrack(t, call.mic);
    const dc = pc.createDataChannel('oai-events'); call.dc = dc;
    dc.onopen = () => setState(call, 'live');
    dc.onclose = () => finish(call, 'closed');
    dc.onmessage = e => {
      if (typeof e.data !== 'string' || e.data.length > MAX_EVENT) return;
      let ev; try { ev = JSON.parse(e.data); } catch (_) { return; }
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return;
      // Barge-in: the person started talking over the model, so what is still queued to play is dropped at once.
      if (call.bargeIn && ev.type === 'input_audio_buffer.speech_started') sendNow(call, { type: 'output_audio_buffer.clear' });
      tell(call, 'event', ev);
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) finish(call, 'dropped'); };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (call.state === 'ended') throw fault('ended', 'The call ended');
    setState(call, 'connecting');
    try { dispatchEvent(new CustomEvent('wizard-voice-call-state', { detail: { appId: call.appId, state: 'connecting' } })); } catch (_) {}
    return { id: call.id, sdp: offer.sdp };
  }
  function sendNow(call, event) {
    if (call.dc?.readyState !== 'open') return false;
    let text; try { text = JSON.stringify(event); } catch (_) { return false; }
    if (typeof text !== 'string' || text.length > MAX_EVENT) return false;
    call.dc.send(text); return true;
  }
  async function serve(appId, op, args, notify) {
    if (typeof appId !== 'string' || !appId) throw fault('invalid', 'An app is required');
    if (!OPS.includes(op)) throw fault('invalid', 'Unknown voice call step');
    if (op === 'available') return { available: available() };
    if (op === 'open') return open(appId, args, notify);
    const call = owned(appId, args?.id);
    if (op === 'answer') {
      const sdp = args?.sdp;
      if (typeof sdp !== 'string' || !sdp.startsWith('v=') || sdp.length > MAX_SDP) { finish(call, 'answer'); throw fault('invalid', 'Not an SDP answer'); }
      try { await call.pc.setRemoteDescription({ type: 'answer', sdp }); } catch (_) { finish(call, 'answer'); throw fault('answer', 'The answer was refused'); }
      return { ok: true };
    }
    if (op === 'send') { if (!args?.event || typeof args.event !== 'object' || Array.isArray(args.event)) throw fault('invalid', 'An event object is required'); return { sent: sendNow(call, args.event) }; }
    if (op === 'mute') return { muted: setMuted(call, args?.on === true) && call.muted };
    return { ended: finish(call, 'app') };
  }
  // A window that closes, reloads or navigates ends its app's call (app-services.js calls this on reset).
  function endFor(appId) { if (live && live.appId === appId) finish(live, 'closed'); }
  // Turning the switch off ends a call at once, also one still waiting for the microphone (the tweak loader changes
  // data-tweaks without a reload).
  try { new MutationObserver(() => { if (live && !switchedOn()) finish(live, 'off'); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); } catch (_) {}
  window.WizVoiceCall = Object.freeze({ SWITCH, serve, endFor, available, current: () => (live ? { id: live.id, appId: live.appId, state: live.state, muted: live.muted } : null) });
})();
