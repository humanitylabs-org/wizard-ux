'use strict';
// wizard-ux issue 2801 in a real browser: a voice note recorded in the Android app sat unsent for 26 minutes after
// the phone locked. Its upload reached the box, then nothing happened until Wizard was opened again, because the app
// stopped keeping itself awake as soon as the page said the take was saved on the phone (recDone), long before the
// transcription and the run. Real Chromium at phone size, the real served shell (web/), a stand-in for the Android
// bridge (WizardOSDevice, same names and JSON shapes) that records every call, every request answered here.
//   1. Record in a chat with the phone recorder, tap send. The upload takes 1.5 s, the transcription waits until the
//      test lets it go (a long note): the page asks the app to keep sending (sendHold true) before it hands back the
//      saved take (recDone), and keeps asking through the upload and the transcription.
//   2. While it is not sent, its bubble in the chat says it is still on its way (never looks delivered).
//   3. Once the run is admitted (POST /runs answered) the page lets the app go (sendHold false). One run, under the
//      take's own Idempotency-Key, so a later retry from the phone is a no-op.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-voice-send-hold.cjs
//   QA_WEB=<another checkout>/web runs it against that tree (main before the fix: checks 1 and 3 fail).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://send-hold-2801.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(process.env.TMPDIR || require('os').tmpdir(), 'qa-voice-send-hold-2801');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const THREADS = { 'qa-new': { title: 'Philosophy of mind', at: now - 20 * M, msgs: [['user', 'What is a mind?', 0], ['assistant', 'Let us start with what it does.', 30]] } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), model: 'claude-qa', provider: 'anthropic' });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const T = []; // node-side timeline: [ms, event]
const mark = e => T.push([Date.now(), e]);
let letTranscribe;
const transcribeGate = new Promise(r => { letTranscribe = r; });
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const entry = { errors: [], refused: [], runs: [] };
  try {
    const context = await browser.newContext({ permissions: ['microphone'], viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
      userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
    });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url() }); return r.abort(); }
      if (/\/api\/transcribe$/.test(p) || /transcribe/.test(p) && method === 'POST') { mark('transcribe:start'); await transcribeGate; mark('transcribe:done'); return r.fulfill({ json: { text: 'Here is my long thought about minds and machines.' } }).catch(() => {}); }
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { provider: 'anthropic', model: 'claude-qa', providers: [{ slug: 'anthropic', authenticated: true, models: ['claude-qa'] }] } });
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
        if ((method === 'PATCH' || method === 'PUT') && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        if (method === 'POST' && p === '/wizard/files/upload') { mark('upload:start'); await nap(1500); mark('upload:done'); return r.fulfill({ json: { file: { id: 'file-qa-voice', filename: q.headers()['x-wizard-filename'] || '', mime: q.headers()['x-wizard-mime'] || '', bytes: (q.postDataBuffer() || []).length } } }); }
        if (method === 'POST' && p === '/wizard/hermes/v1/runs') { mark('runs:post'); entry.runs.push({ key: q.headers()['idempotency-key'], body: q.postDataJSON() }); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length, status: 'queued' } }); }
        entry.refused.push({ method, path: p }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const s = THREADS[decodeURIComponent(m[1])]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        const t0 = s.at / 1000 - 600;
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(decodeURIComponent(m[1]), s) } });
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(() => __wos.openSheet('inbox'));
    const vis = sel => page.locator(sel).filter({ visible: true }).first();
    await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 }); await nap(900);
    await vis('.ch-list [data-chopen="qa-new"]').click();
    await vis('.ch-thread .ch-compose').waitFor({ timeout: 8000 }); await nap(900);
    // The Android recorder bridge, recording every call with its time (RecorderService keeps the app awake while held).
    await page.evaluate(() => {
      const S = window.__qaDev = { takes: {}, active: null, calls: [], hold: false }, bytes = n => Array.from({ length: n }, (_, i) => (i * 7) & 255);
      const call = c => S.calls.push([Date.now(), c]);
      const b64 = a => btoa(String.fromCharCode(...a)), chunk = (arr, off) => { if (!arr) return 'null'; const end = Math.min(off + 3000, arr.length); return JSON.stringify({ b64: b64(arr.slice(off, end)), next: end >= arr.length ? -1 : end, size: arr.length }); };
      const meta = t => ({ id: t.id, kind: t.kind, state: t.state, ms: t.ms, via: t.via, bytes: t.data.length, mime: 'audio/aac' });
      window.WizardOSDevice = {
        version: () => 1, recLevel: () => 35, recPause(on) { call('recPause:' + on); },
        recStart(kind) { call('recStart'); const id = 'rec-qa-' + Date.now(); S.takes[id] = { id, kind, state: 'recording', startedAt: Date.now(), data: bytes(60000) }; S.active = id; return id; },
        recActive() { return S.active ? JSON.stringify({ id: S.active, kind: S.takes[S.active].kind, ms: Date.now() - S.takes[S.active].startedAt, paused: false, source: 'qa' }) : 'null'; },
        recStop(id) { call('recStop'); const t = S.takes[id]; if (!t) return 'null'; if (S.active === id) { Object.assign(t, { state: 'stopped', via: 'app', ms: Date.now() - t.startedAt }); S.active = null; } t.claimed = true; return JSON.stringify(meta(t)); },
        recCancel(id) { call('recCancel'); if (S.active === id) { delete S.takes[id]; S.active = null; } },
        recClaim(id) { const t = S.takes[id]; if (!t) return 'null'; t.claimed = true; return JSON.stringify(meta(t)); },
        recRead(id, off) { return chunk(S.takes[id]?.data, off); },
        recDone(id) { call('recDone'); delete S.takes[id]; },
        recPending() { return JSON.stringify(Object.values(S.takes).filter(t => t.id !== S.active && !t.claimed).map(meta)); },
        sendHold(on) { call('sendHold:' + !!on); S.hold = !!on; },
      };
    });
    await vis('.ch-thread .ch-compose [data-chmic]').click();
    await page.waitForFunction(() => document.getElementById('device').dataset.voice === 'listen' && window.__wos.V.native, null, { timeout: 8000 }); await nap(2500);
    mark('send:tap');
    await vis('.ch-thread .ch-compose [data-chmic]').click();
    // The upload is done and the transcription runs (the issue's moment: the phone locks here).
    for (let i = 0; i < 80 && !T.some(([, e]) => e === 'transcribe:start'); i++) await nap(100);
    await nap(1500);
    const mid = await page.evaluate(() => {
      const it = [...window.WosOutbox._items.values()].find(x => x.nativeId);
      const mine = [...document.querySelectorAll('.ch-thread .fchip, .ch-thread .pst')].filter(n => n.getClientRects().length).map(n => n.textContent.replace(/\s+/g, ' ').trim());
      return { state: it?.state, hold: window.__qaDev.hold, calls: window.__qaDev.calls.map(c => c[1]), bubbles: mine };
    });
    await page.screenshot({ path: path.join(out, '1-sending.png') });
    entry.mid = mid;
    letTranscribe(); mark('transcribe:let-go');
    for (let i = 0; i < 80 && !entry.runs.length; i++) await nap(100);
    await page.waitForFunction(() => [...window.WosOutbox._items.values()].some(x => x.nativeId && x.state === 'sent'), null, { timeout: 10000 }).catch(() => {});
    await nap(1500);
    const end = await page.evaluate(() => ({ items: [...window.WosOutbox._items.values()].filter(x => x.nativeId).map(x => ({ id: x.id, state: x.state })), hold: window.__qaDev.hold, calls: window.__qaDev.calls }));
    await page.screenshot({ path: path.join(out, '2-sent.png') });
    const tl = [...T, ...end.calls].sort((a, b) => a[0] - b[0]).map(([t, e]) => `${String(t - T[0][0]).padStart(6)} ${e}`);
    entry.timeline = tl; entry.end = { items: end.items, hold: end.hold };
    const at = e => { const c = end.calls.find(x => x[1] === e); return c ? c[0] : Infinity; };
    const recDoneAt = at('recDone'), holdOnAt = at('sendHold:true');
    const runAt = (T.find(([, e]) => e === 'runs:post') || [Infinity])[0];
    const offAfterRun = end.calls.find(([t, c]) => c === 'sendHold:false' && t >= runAt);
    const offBeforeRun = end.calls.find(([t, c]) => c === 'sendHold:false' && t < runAt && t > holdOnAt);
    const checks = [
      ['1. the page asks the app to keep sending before it hands back the saved take', holdOnAt <= recDoneAt && holdOnAt < Infinity],
      ['1. still held through the upload and while it is being transcribed', mid.hold === true && !offBeforeRun],
      ['2. while not sent, its bubble says it is still sending', mid.state !== 'sent' && mid.bubbles.some(t => /^Sending…$/.test(t)) && mid.bubbles.some(t => /Voice note · words come when it sends/.test(t))],
      ['3. once the run is admitted the app is let go', !!offAfterRun && end.hold === false],
      ['3. exactly one run, under the take\'s own Idempotency-Key', entry.runs.length === 1 && /^wos-native-/.test(entry.runs[0].key || '')],
    ];
    for (const [name, okay] of checks) console.log((okay ? 'PASS ' : 'FAIL ') + name);
    console.log(tl.join('\n'));
    console.log('mid', JSON.stringify(mid));
    if (entry.errors.length) console.log('page errors', entry.errors.slice(0, 5));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(entry, null, 1));
    assert.ok(checks.every(c => c[1]), 'every check passes');
    console.log('shots in ' + out);
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).split('\n').slice(0, 3).join('\n')); process.exit(1); });
