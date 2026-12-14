// Voice calls in apps (humanitylabs-org/wizard-thai#4, switch wizard/voice-call): the shell's core/voice-call.js owns
// the microphone, the WebRTC call, playback, barge-in and the mic bar; apps only answer the offer and trade events.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../web/core/voice-call.js', import.meta.url), 'utf8');

function world({ on = true, mic = true, offerFails = false } = {}) {
  const log = { gum: 0, stopped: 0, sent: [], remote: null, played: 0 };
  class El {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.textContent = ''; this.className = ''; this.parent = null; this.classList = { set: new Set(), toggle: (c, v) => (v ? this.classList.set.add(c) : this.classList.set.delete(c)) }; }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k]; }
    append(...n) { for (const c of n) { c.parent = this; this.children.push(c); } } appendChild(c) { this.append(c); return c; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
    querySelector(sel) { const cls = sel.slice(1); const walk = n => { for (const c of n.children) { if (c.className === cls) return c; const f = walk(c); if (f) return f; } return null; }; return walk(this); }
    play() { log.played++; return Promise.resolve(); } pause() {}
  }
  const body = new El('body');
  const track = () => ({ enabled: true, stop() { log.stopped++; } });
  const micStream = { tracks: [track()], getTracks() { return this.tracks; }, getAudioTracks() { return this.tracks; } };
  class MediaStream { constructor() { this.t = []; } getTracks() { return this.t; } addTrack(x) { this.t.push(x); } }
  class RTCPeerConnection {
    constructor() { log.pc = this; this.connectionState = 'new'; }
    addTrack() {}
    createDataChannel() { this.dc = { readyState: 'connecting', send: t => log.sent.push(JSON.parse(t)), close() { this.readyState = 'closed'; } }; return this.dc; }
    async createOffer() { if (offerFails) throw new Error('no offer'); return { type: 'offer', sdp: 'v=0 offer' }; }
    async setLocalDescription() {}
    async setRemoteDescription(d) { log.remote = d; }
    close() { this.connectionState = 'closed'; }
  }
  const document = { documentElement: { dataset: { tweaks: on ? 'wizard/other wizard/voice-call' : 'wizard/other' } }, body, createElement: t => new El(t) };
  const ctx = { document, navigator: { mediaDevices: { getUserMedia: async () => { log.gum++; if (!mic) throw new Error('denied'); return micStream; } } },
    MutationObserver: class { constructor(fn) { log.observe = fn; } observe() {} },
    RTCPeerConnection, MediaStream, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } }, dispatchEvent() {}, console };
  ctx.window = ctx;
  vm.runInNewContext(SRC, ctx);
  return { V: ctx.WizVoiceCall, log, body, micStream, document };
}
const bar = body => body.children.find(c => c.className === 'wz-voice-call');

test('switch off: no call, no microphone, nothing on screen', async () => {
  const { V, log, body } = world({ on: false });
  assert.deepEqual({ ...(await V.serve('thai', 'available', {})) }, { available: false });
  await assert.rejects(V.serve('thai', 'open', {}), e => e.code === 'unavailable');
  assert.equal(log.gum, 0); assert.equal(body.children.length, 0);
});

test('a call: offer, answer, live events, barge-in, send, mute and end', async () => {
  const { V, log, body, micStream } = world();
  assert.equal((await V.serve('thai', 'available', {})).available, true);
  const seen = [];
  const opened = await V.serve('thai', 'open', { label: 'Thai' }, (event, value, id) => seen.push([event, JSON.parse(JSON.stringify(value)), id]));
  assert.equal(opened.sdp, 'v=0 offer'); assert.match(opened.id, /^vc-/);
  assert.equal(log.gum, 1); assert.ok(log.played >= 1, 'playback is unlocked inside the tap');
  assert.equal(bar(body).querySelector('.wz-voice-call-text').textContent, 'Connecting · Thai');
  await assert.rejects(V.serve('thai', 'answer', { id: opened.id, sdp: 'nope' }), e => e.code === 'invalid');
  assert.equal(V.current(), null, 'a bad answer ends the call');
  assert.equal(micStream.tracks[0].enabled, true); assert.ok(log.stopped >= 1);

  const again = await V.serve('thai', 'open', { label: 'Thai' }, (event, value) => seen.push([event, JSON.parse(JSON.stringify(value))]));
  await assert.rejects(V.serve('music', 'send', { id: again.id, event: { type: 'x' } }), e => e.code === 'ended', 'another app cannot touch the call');
  assert.deepEqual({ ...(await V.serve('thai', 'answer', { id: again.id, sdp: 'v=0 answer' })) }, { ok: true });
  assert.equal(log.remote.sdp, 'v=0 answer');
  const dc = log.pc.dc; dc.readyState = 'open'; dc.onopen();
  assert.equal(V.current().state, 'live');
  assert.equal(bar(body).querySelector('.wz-voice-call-text').textContent, 'Mic on · Thai');
  dc.onmessage({ data: JSON.stringify({ type: 'response.function_call_arguments.done', name: 'new_word', arguments: '{}' }) });
  dc.onmessage({ data: JSON.stringify({ type: 'input_audio_buffer.speech_started' }) });
  dc.onmessage({ data: 'not json' });
  const events = seen.filter(s => s[0] === 'event').map(s => s[1].type);
  assert.deepEqual(events, ['response.function_call_arguments.done', 'input_audio_buffer.speech_started']);
  assert.deepEqual(log.sent, [{ type: 'output_audio_buffer.clear' }], 'talking over the model drops what it still had queued');
  assert.equal((await V.serve('thai', 'send', { id: again.id, event: { type: 'response.create' } })).sent, true);
  assert.deepEqual(log.sent.at(-1), { type: 'response.create' });
  assert.equal((await V.serve('thai', 'mute', { id: again.id, on: true })).muted, true);
  assert.equal(micStream.tracks[0].enabled, false);
  assert.equal(bar(body).querySelector('.wz-voice-call-text').textContent, 'Mic muted · Thai');
  assert.equal((await V.serve('thai', 'end', { id: again.id })).ended, true);
  assert.equal(bar(body), undefined, 'the mic bar goes with the call');
  assert.equal(body.children.filter(c => c.tag === 'audio').length, 0);
  assert.equal(seen.filter(s => s[0] === 'state').at(-1)[1].state, 'ended');
});

test('the mic bar End button, a closed window and a refused microphone all end the call', async () => {
  let w = world();
  let c = await w.V.serve('thai', 'open', {});
  bar(w.body).children.find(n => n.className === 'wz-voice-call-end').onclick();
  assert.equal(w.V.current(), null);
  c = await w.V.serve('thai', 'open', {});
  w.V.endFor('music'); assert.equal(w.V.current().id, c.id);
  w.V.endFor('thai'); assert.equal(w.V.current(), null);
  w = world({ mic: false });
  await assert.rejects(w.V.serve('thai', 'open', {}), e => e.code === 'mic');
  assert.equal(w.V.current(), null); assert.equal(bar(w.body), undefined);
});

test('turning the switch off ends a live call; a failed WebRTC setup never keeps the microphone', async () => {
  let w = world();
  const seen = [];
  await w.V.serve('thai', 'open', {}, (event, value) => seen.push(JSON.parse(JSON.stringify(value))));
  w.document.documentElement.dataset.tweaks = 'wizard/other';
  w.log.observe();
  assert.equal(w.V.current(), null);
  assert.equal(seen.at(-1).reason, 'off');
  assert.ok(w.log.stopped >= 1); assert.equal(bar(w.body), undefined);
  w = world({ offerFails: true });
  await assert.rejects(w.V.serve('thai', 'open', {}), e => e.code === 'failed');
  assert.equal(w.V.current(), null);
  assert.equal(w.log.stopped, 1, 'the microphone track is stopped');
  assert.equal(w.body.children.length, 0, 'no player or mic bar left behind');
});
