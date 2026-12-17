'use strict';
// Browser QA for wizard-ux#3072: "In a new Chats thread on a phone, the orb accepted the first couple of recordings, then
// repeatedly said 'Didn't catch that' on subsequent takes in the same session." The real served shell (web/) at phone
// size in Chromium with a fake microphone; every request is answered here (nothing leaves the machine).
//   1. Android browser: 6 spoken takes in a row in a new Chats thread, each transcribed and sent once.
//   2. iPhone home-screen app (keeps one mic for the launch, ux#2274): iOS mutes the kept mic after take 2 (the track
//      stays 'live'); takes 3-5 still record and send (main: "Didn't catch that" on every one until a reload).
//   3. A mic that goes silent without saying so: that take says "The microphone gave no sound" (not "Didn't catch
//      that"), nothing is sent, and the next take records again without a reload.
//   4. A recorder that hands over its audio only after its stop event (as WebKit can), on a 0.9 s word: sent once.
//   5. An accidental tap (tap, tap at once) and a silent take send nothing; the thread's typed draft is put back.
//   6. The desktop's recorder (core/voice.js): the same late last chunk and silent mic.
//   QA_PLAYWRIGHT=<playwright> node tests/qa-orb-repeat-takes.cjs   (QA_WEB=<other web dir> tries another build)
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('fs'), path = require('path');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web'));
const ORIGIN = 'https://orb-takes-3072.test', PREFIX = '/wizard-os-home/';
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'openai-codex', model: 'synthetic-hotkeys' } }];
const UA = { android: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' };
async function context(b, entry, ua, standalone) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', permissions: ['microphone'], userAgent: UA[ua] });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(standalone => {
    if (window !== top) return;
    if (standalone) Object.defineProperty(navigator, 'standalone', { get: () => true });
    // Every microphone stream the page opens, so a test can mute one the way iOS does (track stays 'live').
    window.__streams = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { const s = await gum(c); window.__streams.push(s); if (window.__silentNext) { window.__silentNext = false; window.__deadLast(); } return s; };
    window.__muteLast = () => { const s = window.__streams.at(-1); for (const t of s.getAudioTracks()) { t.enabled = false; Object.defineProperty(t, 'enabled', { get: () => false, set() {}, configurable: true }); Object.defineProperty(t, 'muted', { get: () => true, configurable: true }); t.dispatchEvent(new Event('mute')); } };
    // A mic that goes silent with no 'muted' flag (the recorder writes silence).
    window.__deadLast = () => { const s = window.__streams.at(-1); for (const t of s.getAudioTracks()) { t.enabled = false; Object.defineProperty(t, 'enabled', { get: () => false, set() {}, configurable: true }); } };
    // A recorder that keeps its audio until it stops and hands it over after its stop event (as WebKit can).
    if (sessionStorage.getItem('qaLate')) {
      const MR = window.MediaRecorder;
      class LateRec extends MR {
        constructor(...a) { super(...a); this._d = null; this._s = null; this._stopping = false; const held = [];
          super.addEventListener('dataavailable', e => { held.push(e.data); if (!this._stopping) return; const all = new Blob(held, { type: e.data.type }); setTimeout(() => this._d?.({ data: all }), 200); });
          super.addEventListener('stop', e => this._s?.(e)); }
        get ondataavailable() { return this._d; } set ondataavailable(f) { this._d = f; }
        get onstop() { return this._s; } set onstop(f) { this._s = f; }
        stop() { this._stopping = true; return super.stop(); }
      }
      window.MediaRecorder = LateRec;
    }
    // Every toast the shell shows, in order.
    window.__toasts = [];
    // (the shell rewrites the toast's content on every call, so a repeated message counts again)
    new MutationObserver(ms => { if (ms.some(m => m.type === 'childList' && m.target.id === 'toast')) window.__toasts.push(document.querySelector('#toast').textContent.trim()); })
      .observe(document, { subtree: true, childList: true });
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', voiceTipSeen: 'true' })) localStorage.setItem(k, v);
  }, standalone);
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== ORIGIN) return r.abort();
    const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (!['GET', 'HEAD'].includes(method)) {
      const body = (() => { try { return q.postDataJSON() || {}; } catch (_) { return {}; } })();
      if (method === 'PUT' && p === '/wizard/thread-seen') return json({ ok: true, state: body });
      if (method === 'POST' && p === '/wizard/files/upload') { entry.uploads.push(q.postDataBuffer()?.length || 0); return json({ file: { id: 'qa-up-' + entry.uploads.length, filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } }); }
      if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) { entry.stt.push(q.postDataBuffer()?.length || 0); return json({ text: 'Take number ' + entry.stt.length, transcript: 'Take number ' + entry.stt.length, ms: 120 }); }
      if (method === 'POST' && p === '/wizard/v1/route') return json({ cmd: { route: 'agent', summary: body.text }, ms: 50 });
      if (method === 'POST' && p === '/wizard/hermes/api/sessions') { entry.created.push(body.id); return json({ session: { id: body.id } }); }
      if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs.push(body.input || body.message || ''); return json({ run_id: 'run-qa-' + entry.runs.length }); }
      return json({});
    }
    // The desktop's recorder (core/voice.js, what desktop.html's orb and mic use) on its own page.
    if (p === '/qa-desktop-voice') return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><script src="${PREFIX}core/voice.js"></script>` });
    if (p === PREFIX + 'installed-apps.json') return json({ apps: [] });
    if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps', transcribe: '/wizard/v1/transcribe', route: '/wizard/v1/route' } });
    if (p === '/wizard/v1/apps') return json({ apps: [] });
    if (p.includes('/store-data/')) return json({ results: [], installed: [], wam: [], shell: [], complete: true });
    if (p === '/wizard/v1/agent-inbox') return json({ records: [], check: null });
    if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': '2026-11-01T00:00:00Z' } });
    if (p === '/wizard/v1/agents') return json({ agents: AGENTS });
    if (p === '/wizard/hermes/api/sessions') return json({ object: 'list', data: [], has_more: false });
    if (p.startsWith(PREFIX)) {
      const rel = decodeURIComponent(p.slice(PREFIX.length)) || 'index.html', f = path.resolve(web, rel);
      if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      return r.fulfill({ status: 404, body: '' });
    }
    return json(ownerRead(p));
  });
  return ctx;
}
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const BLANKS = ['Didn’t catch that', 'microphone gave no sound', 'Hold, speak, release'];
async function shell(b, mode, { late = false } = {}) {
  const entry = { uploads: [], stt: [], created: [], runs: [] };
  const ctx = await context(b, entry, mode === 'android' ? 'android' : 'iphone', mode === 'homescreen');
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
  const ready = () => p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await ready();
  if (late) { await p.evaluate(() => sessionStorage.setItem('qaLate', '1')); await p.reload(); await ready(); }
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(1200);
  // A new Chats thread, as in the report.
  await p.evaluate(() => __wos.openWizardThread('__new__'));
  await nap(1200);
  return { ctx, p, entry, errors };
}
// One take on the orb: tap, `hold` ms of the fake microphone, tap again; what it did.
async function take(s, hold) {
  const { p, entry } = s, n0 = await p.evaluate(() => window.__toasts.length), stt0 = entry.stt.length, runs0 = entry.runs.length;
  await p.locator('#orbWrap').tap();
  await nap(hold);
  await p.locator('#orbWrap').tap();
  await p.waitForFunction(() => __wos.voice === 'idle', null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  const t = await p.evaluate(n => ({ voice: __wos.voice, toasts: window.__toasts.slice(n) }), n0);
  return { ...t, stt: entry.stt.length - stt0, runs: entry.runs.length - runs0, bytes: entry.stt.length > stt0 ? entry.stt.at(-1) : 0,
    blank: BLANKS.find(x => t.toasts.some(m => m.includes(x))) || '' };
}
const sentOnce = t => t.stt === 1 && t.runs === 1 && !t.blank && t.voice === 'idle';
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    { // 1. Android browser, 6 takes in a row.
      const s = await shell(b, 'android');
      const r = []; for (let i = 0; i < 6; i++) r.push(await take(s, 1600));
      ok(r.every(sentOnce), 'android browser: 6 spoken takes in a row in a new Chats thread, each sent once', JSON.stringify(r));
      await s.ctx.close();
    }
    { // 2. iPhone home-screen app: iOS mutes the kept mic after take 2.
      const s = await shell(b, 'homescreen');
      const r = [await take(s, 1600), await take(s, 1600)];
      const opened = await s.p.evaluate(() => { window.__muteLast(); return window.__streams.length; });
      for (let i = 0; i < 3; i++) r.push(await take(s, 1600));
      ok(r.every(sentOnce), 'iPhone home screen: mic muted by iOS after take 2, takes 3-5 still sent once each, no reload', JSON.stringify(r));
      ok(await s.p.evaluate(n => window.__streams.length > n, opened), 'iPhone home screen: the muted mic was replaced by a fresh one');
      await s.ctx.close();
    }
    { // 3. A mic that goes silent without a muted flag.
      const s = await shell(b, 'homescreen');
      const r = [await take(s, 1600)];
      await s.p.evaluate(() => window.__deadLast());
      r.push(await take(s, 1800)); r.push(await take(s, 1600)); r.push(await take(s, 1600));
      ok(r[0].stt === 1 && r[1].stt === 0 && r[1].runs === 0 && r[1].blank === 'microphone gave no sound', 'silent mic: told as "The microphone gave no sound", nothing sent', JSON.stringify(r.slice(0, 2)));
      ok(sentOnce(r[2]) && sentOnce(r[3]), 'silent mic: the next takes record and send again without a reload', JSON.stringify(r.slice(2)));
      await s.ctx.close();
    }
    { // 4. Audio handed over after the stop event, short word.
      const s = await shell(b, 'android', { late: true });
      const r = [await take(s, 900), await take(s, 1600), await take(s, 900)];
      ok(r.every(sentOnce) && r.every(t => t.bytes > 1200), 'late last chunk: a 0.9 s word and a 1.6 s take are each sent once with their audio', JSON.stringify(r));
      await s.ctx.close();
    }
    { // 5. Accidental tap and a silent take: nothing sent; the typed draft comes back.
      const s = await shell(b, 'android');
      const box = s.p.locator('.ch-compose:not(.ch-chan-compose) textarea').filter({ visible: true }).first();
      const typed = await box.waitFor({ timeout: 8000 }).then(async () => { await box.fill('draft kept 3072'); await box.dispatchEvent('input'); await box.blur(); return true; }, () => false); // typed, then the keyboard closed (a tap on the orb with the box focused is dictation)
      await nap(500);
      const tap = await take(s, 120);
      const draft = typed ? await box.inputValue().catch(() => '') : '';
      ok(tap.stt === 0 && tap.runs === 0 && tap.blank === 'Didn’t catch that', 'accidental tap: nothing sent, "Didn’t catch that"', JSON.stringify(tap));
      ok(!typed || draft.includes('draft kept 3072'), 'accidental tap: the typed draft is back in the thread composer', JSON.stringify({ typed, draft }));
      await s.p.evaluate(() => { window.__silentNext = true; }); // a take where the room (or the mic) is silent
      const silent = await take(s, 1500);
      ok(silent.stt === 0 && silent.runs === 0 && !!silent.blank, 'silent take: nothing sent (no blank message)', JSON.stringify(silent));
      const after = await take(s, 1600);
      ok(sentOnce(after), 'after the silent take the next spoken take is sent once', JSON.stringify(after));
      ok(!s.errors.length, 'no page errors', JSON.stringify(s.errors.slice(0, 3)));
      await s.ctx.close();
    }
    { // 6. Desktop recorder (core/voice.js), wide window: a late last chunk and a silent mic.
      const entry = { uploads: [], stt: [], created: [], runs: [] };
      const ctx = await context(b, entry, 'android', false);
      const p = await ctx.newPage(); await p.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
      await p.goto(`${ORIGIN}/qa-desktop-voice`); await p.evaluate(() => sessionStorage.setItem('qaLate', '1')); await p.reload();
      const run = (ms, silent) => p.evaluate(async ([ms, silent]) => { window.__silentNext = silent; const v = WizCore.voice({}); await v.start(); await new Promise(r => setTimeout(r, ms)); const r = await v.finish({ transcribe: false }); return { bytes: r?.blob?.size || 0, error: r?.error || '' }; }, [ms, silent]);
      const word = await run(900, false), long = await run(1600, false), silent = await run(1500, true), next = await run(1200, false);
      ok(word.bytes > 1200 && !word.error && long.bytes > 1200 && !long.error, 'desktop recorder: late last chunk, a 0.9 s word and a 1.6 s take keep their audio', JSON.stringify({ word, long }));
      ok(!silent.bytes && /microphone gave no sound/.test(silent.error) && next.bytes > 1200, 'desktop recorder: a silent mic says "The microphone gave no sound", the next take records', JSON.stringify({ silent, next }));
      await ctx.close();
    }
  } finally { await b.close(); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
