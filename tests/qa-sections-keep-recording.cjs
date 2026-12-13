'use strict';
// wizard-ux issue 2855 in a real browser: on the phone, opening a third app must not stop a meeting Recorder is
// recording. The Apps section keeps the last two app desks loaded and closes the oldest; a recording app is not
// closed by that (closing its window would stop the meeting, "closed means closed").
// Real phone shell (412 px), real core/app-capture.js and core/app-services.js, Chromium's fake microphone. A
// synthetic Recorder page loads the real core/app-client.js and starts a meeting with WizardApp.capture.start.
//  1) Recording: open Recorder, start a meeting, open Notes, Music, Calendar from the Apps menu (Recorder is pushed out
//     of the two-app history). The meeting keeps recording, the Recorder page is still the same loaded page (not
//     reloaded), no chunk loop stopped, and reopening Recorder shows the live meeting.
//  2) Not recording: the same steps with no meeting close the oldest app as before.
//  1b) The same while the meeting's microphone is lent to the orb: the meeting resumes when the voice take ends.
//  3) After the meeting stops, the next app picked closes the extra desk again (only two app desks stay).
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-sections-keep-recording.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: step 1 and the orb loan must fail there.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const http = require('node:http');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/';
const web = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(repo, 'web');
const out = process.env.QA_OUT || path.join(repo, 'keep-recording-evidence'), EXPECT = process.env.QA_EXPECT || 'fixed';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const APPS = [['messenger', 'Messenger'], ['wizard-recorder', 'Recorder'], ['notes', 'Notes'], ['wizard-music', 'Music'], ['wizard-calendar', 'Calendar']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const RECORDER = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script src="${prefix}core/app-client.js"></script>
<body style="margin:0;background:#3a2440;color:#fff;font:22px system-ui"><h1 style="margin:24px">Recorder</h1>
<button id="go" style="font:inherit;margin:24px">Start meeting</button> <button id="stop" style="font:inherit">Stop</button><p id="t" style="margin:24px">idle</p>
<script>
  window.__qaMark = Math.random(); window.out = { chunks: 0, states: [] };
  const say = s => { document.getElementById('t').textContent = s; };
  document.getElementById('go').onclick = async () => {
    try { const s = window.session = await WizardApp.capture.start({ kind: 'meeting', chunkMs: 1000, meta: { meetingId: 'mt_qa2855' } });
      s.onChunk(() => { out.chunks++; }); s.onState(v => out.states.push(v && v.phase)); say('recording mt_qa2855'); }
    catch (e) { say('error: ' + (e && e.message || e)); }
  };
  document.getElementById('stop').onclick = async () => { try { await window.session.stop(); say('stopped'); } catch (e) { say('stop error: ' + e.message); } };
</script></body>`;

// A real local server (an AudioWorklet module is fetched outside Playwright's request routing).
const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const server = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, method = q.method;
  let data = ''; q.on('data', c => { data += c; }); q.on('end', () => {
    if (p.includes('/v1/runs')) return send(res, 404, { error: 'none' });
    if (p.startsWith('/wizard-recorder/')) return send(res, 200, RECORDER, 'text/html');
    if (APPS.some(a => p.startsWith(a.url))) return send(res, 200, `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#26324d;color:#fff;font:22px system-ui"><h1 style="margin:24px">${p.split('/')[1]}</h1></body>`, 'text/html');
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(res, 404, 'none', 'text/plain');
      return send(res, 200, fs.readFileSync(abs), TYPES[path.extname(abs)] || 'application/octet-stream');
    }
    if (p === '/wizard/v1/ui-preferences' && method === 'PUT') { Object.assign(prefs, JSON.parse(data || '{}')); return send(res, 200, prefs); }
    if (!['GET', 'HEAD'].includes(method)) return send(res, 200, { ok: true, state: { initializedAt: 1, threads: {} } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return send(res, 404, { error: 'not_here' });
    if (p === '/wizard/v1/ui-preferences') return send(res, 200, prefs);
    if (p === '/wizard/v1/setup') return send(res, 200, { first_run: false, seen: true });
    if (p === '/wizard/hermes/api/sessions') return send(res, 200, { object: 'list', data: [], has_more: false, limit: 100, offset: 0, snapshot: 'qa' });
    if (p === '/wizard/thread-seen') return send(res, 200, { state: { initializedAt: 1, threads: {} } });
    if (p === '/wizard/v1/boomerangs') return send(res, 200, { reminders: [] });
    return send(res, 200, ownerRead(p));
  });
});
let origin = '';
const nap = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

async function boot(browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: ANDROID, permissions: ['microphone'] });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ APPS }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true' };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { APPS });
  await context.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => document.querySelector('.sec-tile'));
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors };
}

const front = page => page.evaluate(() => { const d = __wos.desks[__wos.idx], w = d && __wos.wins[d.focus]; return d?.home ? 'home' : w ? w.appId || w.app : ''; });
const capture = page => page.evaluate(() => { const s = WizAppCapture.getState(); return { active: s.active, recording: s.recording, appId: s.appId, phase: s.phase, meetingId: s.meetingId }; });
const recorderFrame = page => page.frames().find(f => f.url().includes('/wizard-recorder/')) || null;
const loaded = page => page.evaluate(() => [...document.querySelectorAll('iframe.appframe')].map(f => { try { return f.contentWindow.location.pathname; } catch (_) { return '?'; } }).sort());

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), report = {};
  let failed = 0;
  const run = async (name, fn) => {
    const { context, page, errors } = await boot(browser);
    const shot = s => page.screenshot({ path: path.join(out, `${name}-${s}.png`) });
    const tap = async sec => { const b = await page.evaluate(s => { const r = document.querySelector(`.sec-tile[data-sec="${s}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sec); await page.touchscreen.tap(b.x, b.y); await nap(800); };
    const pick = async id => {
      await tap('apps'); if (!(await page.evaluate(() => !!WizCore.appsPanel?.isOpen()))) await tap('apps');
      await page.click('#appsPanel [data-apall]'); await page.click(`#appsPanel [data-apopen="${id}"]`);
      await page.waitForFunction(id => { const d = __wos.desks[__wos.idx], w = d && __wos.wins[d.focus]; return w?.appId === id && !__wos.sheet; }, id, { timeout: 8000 }).catch(() => {});
      await nap(900);
    };
    const r = report[name] = {};
    try { await fn({ page, shot, pick, r }); r.errors = errors.slice(); r.ok = true; }
    catch (e) { r.ok = false; r.error = e.message; failed++; console.error(`${name}: ${e.message}`); await shot('fail').catch(() => {}); }
    finally { await context.close(); }
  };
  try {
    await run('recording', async ({ page, shot, pick, r }) => {
      await pick('wizard-recorder'); assert.equal(await front(page), 'wizard-recorder');
      const rf = recorderFrame(page); assert.ok(rf, 'Recorder page loaded');
      await rf.click('#go'); await rf.waitForFunction(() => /recording/.test(document.getElementById('t').textContent), null, { timeout: 8000 });
      const mark = await rf.evaluate(() => window.__qaMark);
      r.start = await capture(page); assert.ok(r.start.active && r.start.appId === 'wizard-recorder', `meeting recording (${JSON.stringify(r.start)})`);
      await shot('1-recording');
      await pick('notes'); await pick('wizard-music'); await pick('wizard-calendar');
      await nap(2500); // the sweep runs on a 0 ms timer; a stop would have settled long before this
      r.afterThird = await capture(page); r.loaded = await loaded(page); await shot('2-third-app');
      assert.equal(await front(page), 'wizard-calendar', 'the third app is in front');
      assert.ok(r.afterThird.active && r.afterThird.appId === 'wizard-recorder' && r.afterThird.meetingId === 'mt_qa2855', `meeting still recording after the third app (${JSON.stringify(r.afterThird)})`);
      assert.ok(r.loaded.includes('/wizard-recorder/'), `Recorder stays loaded (${r.loaded})`);
      assert.ok(!r.loaded.includes('/notes/'), `the oldest app that is not recording closed instead (${r.loaded})`);
      const rf2 = recorderFrame(page); assert.ok(rf2 && await rf2.evaluate(() => window.__qaMark) === mark, 'the same Recorder page (not reloaded)');
      const c1 = await rf2.evaluate(() => out.chunks); await nap(2500); r.chunks = [c1, await rf2.evaluate(() => out.chunks)];
      assert.ok(r.chunks[1] > r.chunks[0], `chunks keep arriving (${r.chunks})`);
      // Reopening Recorder shows the live meeting.
      await pick('wizard-recorder'); r.reopen = { front: await front(page), text: await recorderFrame(page).evaluate(() => document.getElementById('t').textContent) };
      await shot('3-reopened');
      assert.equal(r.reopen.front, 'wizard-recorder'); assert.match(r.reopen.text, /recording mt_qa2855/);
      // 3) After the owner stops it, the next app picked closes the extra desk: only two app desks stay loaded.
      await recorderFrame(page).click('#stop'); await page.waitForFunction(() => !WizAppCapture.getState().active, null, { timeout: 10000 });
      await pick('notes'); await pick('wizard-music'); await nap(800); r.afterStop = await loaded(page);
      assert.ok(!r.afterStop.includes('/wizard-recorder/'), `the stopped Recorder closes like any app (${r.afterStop})`);
    });
    // Variant B: Recorder is pushed out while the meeting's microphone is lent to the orb; when the voice take ends the
    // meeting resumes (it is not stopped at the loan's end).
    await run('orb-loan', async ({ page, pick, r }) => {
      await pick('wizard-recorder'); const rf = recorderFrame(page);
      await rf.click('#go'); await rf.waitForFunction(() => /recording/.test(document.getElementById('t').textContent), null, { timeout: 8000 });
      r.loan = await page.evaluate(async () => { const l = await WizAppCapture.beginVoiceBorrow('orb-qa2855', { meetingId: 'mt_qa2855' }); return !!l; });
      r.during = await capture(page);
      await pick('notes'); await pick('wizard-music'); await pick('wizard-calendar'); await nap(1500);
      r.loaded = await loaded(page);
      await page.evaluate(() => WizAppCapture.endVoiceBorrow('orb-qa2855', { status: 'cancelled' }).catch(e => String(e)));
      await nap(2500); r.after = await capture(page);
      assert.ok(r.loaded.includes('/wizard-recorder/'), `Recorder stays loaded during the loan (${r.loaded})`);
      assert.ok(r.after.active && r.after.phase === 'recording' && r.after.meetingId === 'mt_qa2855', `the meeting resumes after the loan (${JSON.stringify(r.after)})`);
      const c1 = await recorderFrame(page).evaluate(() => out.chunks); await nap(2500);
      assert.ok(await recorderFrame(page).evaluate(() => out.chunks) > c1, 'chunks arrive again after the loan');
    });
    await run('not-recording', async ({ page, pick, r }) => {
      await pick('wizard-recorder'); await pick('notes'); await pick('wizard-music'); await nap(800);
      r.loaded = await loaded(page);
      assert.ok(!r.loaded.includes('/wizard-recorder/'), `with no meeting the oldest app closes as before (${r.loaded})`);
    });
  } finally { await browser.close(); server.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1));
  if (EXPECT === 'broken') { if (report.recording?.ok || report['orb-loan']?.ok) { console.error('expected step 1 to fail on this web/'); process.exit(1); } console.log('broken as expected'); process.exit(0); }
  process.exit(failed ? 1 : 0);
})();
