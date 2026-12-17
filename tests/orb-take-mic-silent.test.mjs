// wizard-ux#3072: the phone orb said "Didn't catch that" on every take after the first couple. The iPhone home-screen
// app keeps one mic for the launch (ux#2274); a kept track iOS muted still says 'live' and records only silence. Runs
// the real app-mic.js code (kept mic, openRec) in a vm with a fake MediaRecorder. Browser QA: tests/qa-orb-repeat-takes.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const mic = readFileSync(new URL('../web/app-mic.js', import.meta.url), 'utf8');
const between = (a, b) => { const i = mic.indexOf(a), j = mic.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return mic.slice(i, j); };
const track = (o = {}) => ({ readyState: 'live', muted: false, enabled: true, stopped: false, stop() { this.stopped = true; this.readyState = 'ended'; }, addEventListener() {}, ...o });
const stream = t => ({ getTracks: () => [t], getAudioTracks: () => [t] });

function keptWorld() {
  const ctx = vm.createContext({ DEV: () => null, window: {}, navigator: { userAgent: 'iPhone', standalone: true }, String });
  vm.runInContext(between('  let keptMic = null;', '  // A later launch') + '\nthis.api = { releaseMic, reuseMic, get kept() { return keptMic; } };', ctx);
  return ctx.api;
}

test('iPhone home screen: a kept mic is switched off between takes and reused by the next take', () => {
  const m = keptWorld(), t = track(), s = stream(t);
  m.releaseMic(s);
  assert.equal(t.enabled, false, 'silent between takes'); assert.equal(t.stopped, false);
  assert.equal(m.reuseMic(), s); assert.equal(t.enabled, true);
});

test('a kept mic iOS muted (still live) is never reused: the next take opens a fresh mic', () => {
  const m = keptWorld(), t = track(), s = stream(t);
  m.releaseMic(s);
  t.muted = true; // a call, Siri, audio played, the app sent to the background
  assert.equal(m.reuseMic(), null, 'no reuse'); assert.equal(t.stopped, true, 'the dead mic is closed');
  const t2 = track({ muted: true }); m.releaseMic(stream(t2));
  assert.equal(m.kept, null, 'a muted mic is never kept'); assert.equal(t2.stopped, true);
});

test('a take whose mic gave no sound closes its mic instead of keeping it', () => {
  const m = keptWorld(), t = track(), s = stream(t);
  m.releaseMic(s, true);
  assert.equal(t.stopped, true); assert.equal(m.kept, null); assert.equal(m.reuseMic(), null);
});

function recWorld() {
  const recs = [], stops = [];
  class MR {
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; recs.push(this); }
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  }
  const V = { captureEpoch: 1, cancelled: false, state: 'listen', parts: [], chunks: [], snap: null, meetingLoan: null };
  const ctx = vm.createContext({
    V, window: { MediaRecorder: MR, AudioContext: class { createMediaStreamSource() { return { connect() {} }; } createAnalyser() { return {}; } } },
    MediaRecorder: MR, navigator: { mediaDevices: { getUserMedia() {} } }, crypto: { randomUUID: () => 'u' }, Blob: class { constructor(p) { this.size = p.reduce((n, b) => n + (b.size || 0), 0); } },
    OUTBOX: { capture() {} }, takeWarm: () => Promise.resolve(stream(track())), openMic() {}, releaseMic() {}, pauseCommandCapture() {},
    onRecStop: () => stops.push(V.chunks.reduce((n, c) => n + c.size, 0)), onRecInterrupted() {}, setTimeout, clearTimeout,
  });
  vm.runInContext('const MIC_WARM_MS = 90, LATE_CHUNK_MS = 600;\n' + between('  async function openRec(', '  function onRecInterrupted(') + '\nthis.openRec = openRec;', ctx);
  return { ctx, V, recs, stops };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('the last chunk handed over after the stop event still belongs to the take (WebKit order)', async () => {
  const w = recWorld();
  assert.equal(await w.ctx.openRec(1), true);
  const rec = w.recs[0];
  rec.ondataavailable({ data: { size: 900 } });
  w.V.state = 'think'; rec.stop();
  rec.onstop();
  assert.deepEqual(w.stops, [], 'waits for the last chunk');
  rec.ondataavailable({ data: { size: 4000 } });
  assert.deepEqual(w.stops, [4900], 'read once, with the last chunk');
});

test('a stop with its last chunk first is read at once; no last chunk at all is read after a short wait', async () => {
  const a = recWorld(); await a.ctx.openRec(1);
  a.V.state = 'think'; a.recs[0].stop(); a.recs[0].ondataavailable({ data: { size: 3000 } }); a.recs[0].onstop();
  assert.deepEqual(a.stops, [3000]);
  const b = recWorld(); await b.ctx.openRec(1);
  b.recs[0].ondataavailable({ data: { size: 2000 } });
  b.V.state = 'think'; b.recs[0].stop(); b.recs[0].onstop();
  assert.deepEqual(b.stops, []);
  await sleep(650);
  assert.deepEqual(b.stops, [2000], 'read after LATE_CHUNK_MS');
});

test('a chunk from a recorder that is no longer the take’s never joins the next take', async () => {
  const w = recWorld(); await w.ctx.openRec(1);
  const old = w.recs[0];
  w.V.rec = null; w.V.chunks = []; // onRecStop done; the next take has its own recorder
  old.ondataavailable({ data: { size: 5000 } });
  assert.equal(w.V.chunks.length, 0);
});
