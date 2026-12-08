// Browser QA for wizard-ux#2577 (James, 8 Dec 2026): a recording the owner cancels before 20 s is thrown away for good;
// nothing shows in Settings → Recovered & cancelled recordings, not even after a reload. A cancel at 20 s or more is
// still kept once. Real Chromium (fake microphone), the real served shell (web/), every request answered here.
//   Web orb take:            cancel at ~5 s → nothing kept; cancel at ~25 s → exactly one kept.
//   Web dictation:           cancelled while it is still being transcribed at ~5 s → nothing kept; at ~25 s → kept.
//   Phone (fake Android bridge): a take Android already closed (mic lost) cancelled at ~5 s → the app is told to
//                             discard it (recCancel), so its recorder never moves it to Cancelled recordings.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-short-cancel-discard.cjs
//   QA_WEB_DIR=<another checkout> runs the same checks against that tree (main: the short-cancel checks fail).
const QA_ROOT = require('node:path').resolve(__dirname, '..');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path');
const ORIGIN = require('../tools/qa-paths.cjs').origin();
const URL_ = ORIGIN + '/wizard-os-home/';
const WEB = process.env.QA_WEB_DIR || QA_ROOT;
const SHOTS = process.env.QA_SHOTS || path.join(process.env.TMPDIR || require('os').tmpdir(), 'qa-short-cancel-2577');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function boot(b, { native = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['microphone'] });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.hostname !== new URL(ORIGIN).hostname) return r.abort();
    const json = (o, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const m = u.pathname.match(/^\/wizard-os-home\/(.*)$/);
    if (m && q.method() === 'GET' && !m[1].startsWith('api/')) {
      const f = m[1] || 'index.html', p = path.join(WEB, 'web', f);
      if (f === 'ux-changes.json' || f === 'ux-version.txt') return r.fulfill({ status: 404, body: '' });
      if (!fs.existsSync(p) || /^(data|summaries)\.js$/.test(f)) return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      const ct = f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/javascript';
      return r.fulfill({ status: 200, contentType: ct, body: fs.readFileSync(p) });
    }
    // Transcription never answers: the dictation is still "transcribing" when the owner cancels it.
    if (/transcribe/.test(u.pathname)) return new Promise(() => {});
    if (u.pathname === '/wizard/hermes/api/sessions' && q.method() === 'GET') return json({ data: [], has_more: false });
    if (u.pathname === '/wizard/thread-seen') return json({ state: { initializedAt: Date.now(), threads: {} } });
    if (u.pathname === '/wizard/thread-dispositions') return json({ state: {} });
    return json({});
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(({ native }) => {
    try { localStorage.setItem('wos.coached', 'true'); } catch (e) {}
    if (!native || location.protocol === 'about:') return;
    // Stand-in for the Android WizardOSDevice bridge (same names and JSON shapes as qa/scripts/qa-device.cjs).
    const S = window.__dev = JSON.parse(sessionStorage.getItem('qa.dev') || 'null') || { calls: [], takes: {}, active: null, kept: [] };
    const persist = () => sessionStorage.setItem('qa.dev', JSON.stringify(S));
    const bytes = n => Array.from({ length: n }, (_, i) => (i * 7) & 255);
    const call = (...a) => { S.calls.push(a.join(':')); persist(); };
    // Android's RecordingStore.delete (recDone) keeps any take it was not told to discard in Cancelled recordings.
    const keepIfReal = id => { const t = S.takes[id]; if (t && !t.discarded && t.data.length >= 2048) S.kept.push({ id, at: Date.now(), ms: t.ms || 0, source: 'app', mime: 'audio/aac', bytes: t.data.length }); };
    window.WizardOSNative = { platform: () => 'android:qa', unsent: () => '[]', everywhere: () => '{}', appUnsent() {}, haptic() {}, keepAwake() {} };
    window.WizardOSDevice = {
      version: () => 1,
      recStart(kind) { call('recStart', kind); const id = 'rec-qa-' + Date.now(); S.takes[id] = { id, kind, state: 'recording', startedAt: Date.now(), data: bytes(40000) }; S.active = id; persist(); return id; },
      recPause(on) { call('recPause', on); },
      recLevel: () => 35,
      recActive() { return S.active ? JSON.stringify({ id: S.active, ms: Date.now() - S.takes[S.active].startedAt, paused: false, source: 'qa' }) : 'null'; },
      recStop(id) { call('recStop', id); const t = S.takes[id]; if (!t) return 'null'; if (S.active === id) { t.state = 'stopped'; t.ms = Date.now() - t.startedAt; S.active = null; } t.claimed = true; persist(); return JSON.stringify({ id, state: t.state, ms: t.ms, kind: t.kind, bytes: t.data.length, mime: 'audio/aac' }); },
      // The app's recorder applies the cancel rule (CancelPolicy): a short take is discarded, a long one kept.
      recCancel(id) { call('recCancel', id); const t = S.takes[id]; if (t) { const ms = S.active === id ? Date.now() - t.startedAt : (t.ms || 0); if (ms >= 20000) keepIfReal(id); delete S.takes[id]; } if (S.active === id) S.active = null; persist(); },
      recClaim(id) { const t = S.takes[id]; if (!t) return 'null'; t.claimed = true; persist(); return JSON.stringify({ id, state: t.state, ms: t.ms, kind: t.kind, bytes: t.data.length, mime: 'audio/aac' }); },
      recRead(id, off) { const a = S.takes[id]?.data; if (!a) return 'null'; const end = Math.min(off + 3000, a.length); return JSON.stringify({ b64: btoa(String.fromCharCode(...a.slice(off, end))), next: end >= a.length ? -1 : end, size: a.length }); },
      recDone(id) { call('recDone', id); keepIfReal(id); delete S.takes[id]; persist(); },
      recPending() { return JSON.stringify(Object.values(S.takes).filter(t => t.id !== S.active && !t.claimed).map(t => ({ id: t.id, kind: t.kind, state: t.state === 'recording' ? 'interrupted' : t.state, ms: t.ms || 4000, bytes: t.data.length }))); },
      cancelledList() { return JSON.stringify(S.kept); },
      cancelledRead() { return 'null'; },
      cancelledDelete(id) { S.kept = S.kept.filter(t => t.id !== id); persist(); },
      notifications() { return JSON.stringify({ allowed: true, watching: 0 }); },
      updateState() { return JSON.stringify({ state: 'idle', installed: '0.5.1' }); },
    };
  }, { native }).catch(() => {});
  return { ctx, p, errs };
}
async function open(p) {
  await p.goto(URL_, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__wos && window.__wos.live && window.WosCancelled && window.__wos.outbox, null, { timeout: 30000 });
  await p.waitForFunction(() => window.__wos.outbox.recoveryComplete !== false, null, { timeout: 10000 }).catch(() => {});
  await sleep(800);
}
// Everything Settings → Recovered & cancelled recordings would list (WosCancelled.list() is that group's own list).
const listed = p => p.evaluate(async () => { window.WosCancelled.repaint?.(); await new Promise(r => setTimeout(r, 400)); return window.WosCancelled.list().map(t => ({ id: t.id, ms: t.ms, custody: !!t.custody, native: !!t.native })); });
async function record(p, kind, ms) {
  // Dictation types into the focused text field: a plain field on the page stands in for any app's.
  if (kind === 'dictation') await p.evaluate(() => { const t = document.createElement('textarea'); t.id = 'qaField'; t.style.cssText = 'position:fixed;top:80px;left:10px;z-index:99999'; document.body.append(t); t.focus(); });
  await p.evaluate(k => window.__wos.startVoice(k), kind);
  await p.waitForFunction(() => ['listen', 'command'].includes(window.__wos.voice), null, { timeout: 8000 });
  await sleep(1500); // real audio from the fake microphone
  // Pretend the owner spoke for `ms` in all (the timer reads V.acc + the live stretch).
  await p.evaluate(ms => { const V = window.__wos.V; V.acc = Math.max(0, ms - (performance.now() - (V.t0 || performance.now()))); }, ms);
}

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    /* ---- web orb take (browser / PWA) ---- */
    for (const [ms, want] of [[5000, 0], [25000, 1]]) {
      const { ctx, p, errs } = await boot(b);
      await open(p);
      await record(p, 'auto', ms);
      await p.evaluate(() => window.__wos.cancelVoice());
      await sleep(2500);
      const now = await listed(p);
      await p.reload(); await open(p);
      const after = await listed(p);
      ok(now.length === want && after.length === want, `web orb: cancel at ${ms / 1000} s keeps ${want}`, JSON.stringify({ now, after, errs: errs.slice(0, 3) }));
      if (ms === 5000) { await p.evaluate(() => window.__wos.openSettings?.()); await sleep(800); fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, 'web-short-cancel.png') }); }
      await ctx.close();
    }
    /* ---- web dictation cancelled while it is being transcribed ---- */
    for (const [ms, want] of [[5000, 0], [25000, 1]]) {
      const { ctx, p, errs } = await boot(b);
      await open(p);
      await record(p, 'dictation', ms);
      await p.evaluate(() => window.__wos.finishVoice());
      const busy = await p.waitForFunction(() => !!window.__wos.V.dictationOp, null, { timeout: 8000 }).then(() => true, () => false);
      await p.evaluate(() => window.__wos.cancelVoice());
      await sleep(2500);
      const now = await listed(p);
      await p.reload(); await open(p);
      const after = await listed(p);
      ok(busy && now.length === want && after.length === want, `web dictation: cancel while transcribing at ${ms / 1000} s keeps ${want}`, JSON.stringify({ busy, now, after, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
    /* ---- a dictation that borrowed a running meeting's mic: its original belongs to the meeting, kept at any length ---- */
    {
      const { ctx, p, errs } = await boot(b);
      await open(p);
      await record(p, 'dictation', 5000);
      const ended = await p.evaluate(() => { window.__qaEnded = []; window.WosOrbHandoff = { ...(window.WosOrbHandoff || {}), end: async (loan, d) => { window.__qaEnded.push(d); } }; window.__wos.V.meetingLoan = { id: 'qa-meeting-loan' }; return true; });
      await p.evaluate(() => window.__wos.finishVoice());
      const busy = await p.waitForFunction(() => !!window.__wos.V.dictationOp, null, { timeout: 8000 }).then(() => true, () => false);
      await p.evaluate(() => window.__wos.cancelVoice());
      await sleep(2500);
      const now = await listed(p);
      const returned = await p.evaluate(() => window.__qaEnded.length);
      ok(ended && busy && returned === 1 && now.length >= 1, 'meeting-loan dictation cancelled at 5 s keeps the meeting original', JSON.stringify({ busy, returned, now, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
    /* ---- phone: a take Android already closed (mic lost), then Cancel ---- */
    for (const [ms, want] of [[5000, 0], [25000, 1]]) {
      const { ctx, p, errs } = await boot(b, { native: true });
      await open(p);
      await record(p, 'auto', ms);
      // The recorder stopped on its own (device.js keepInterrupted): the take is closed and waits on the phone.
      await p.evaluate(ms => { const S = window.__dev, id = S.active; S.takes[id].state = 'stopped'; S.takes[id].ms = ms; S.active = null; sessionStorage.setItem('qa.dev', JSON.stringify(S)); window.WosDevice.event('rec', { type: 'stopped', id }); }, ms);
      await p.waitForFunction(() => window.__wos.V.nativeStopped && window.__wos.V.nativeStopped === window.__wos.V.native, null, { timeout: 8000 }).catch(() => {});
      const closed = await p.evaluate(() => !!window.__wos.V.native && window.__wos.V.nativeStopped === window.__wos.V.native);
      await p.evaluate(() => window.__wos.cancelVoice());
      await sleep(1500);
      const now = await listed(p);
      const calls = (await p.evaluate(() => window.__dev.calls)).filter(c => /^rec(Cancel|Done)/.test(c));
      // A long one stays on the phone as before (recording recovery offers it); a short one is nowhere.
      const onPhone = await p.evaluate(() => JSON.parse(window.WizardOSDevice.recPending()).length);
      await p.reload(); await open(p);
      const after = await listed(p);
      ok(closed && now.length + onPhone === want && after.length === now.length, `phone (mic lost, then Cancel) at ${ms / 1000} s keeps ${want}`, JSON.stringify({ closed, now, onPhone, after, calls, errs: errs.slice(0, 3) }));
      await ctx.close();
    }
  } finally { await b.close(); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
