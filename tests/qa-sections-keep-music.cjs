'use strict';
// wizard-ux issue 2914 in a real browser: on the phone, opening other apps must not stop Music playing in the
// background. The Apps section keeps the last two app desks loaded and closes the oldest; that is not the owner
// closing Music, so it must neither pause the phone's player nor unload a Music page that is playing.
// Real phone shell (412 px), real core/background-audio.js and core/app-services.js. The phone app's native player
// port (window.wizardAudioPort) is faked in the page: it records every command and answers with its state. A
// synthetic Music page loads the real core/app-client.js and talks the background-audio envelope like Music does.
//  1) native: play, then open Notes, Calendar, MindFeed from the Apps menu. No pause reaches the player, it still
//     plays, Music stays the same loaded page, and reopening Music shows the live player. After the owner pauses,
//     the next apps picked close Music like any app.
//  2) paused: the same steps with Music paused close the oldest app as before.
//  3) explicit close: × on Music in the Apps menu still pauses it (as today).
//  4) browser: no native port, Music plays its own detached Audio() (as Music does) and sets
//     the Media Session to playing; opening three apps keeps it loaded and playing.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-sections-keep-music.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: steps 1 and 4 must fail there.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const http = require('node:http');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/';
const web = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(repo, 'web');
const out = process.env.QA_OUT || path.join(repo, 'keep-music-evidence'), EXPECT = process.env.QA_EXPECT || 'fixed';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const APPS = [['messenger', 'Messenger'], ['wizard-music', 'Music'], ['notes', 'Notes'], ['wizard-calendar', 'Calendar'], ['mindfeed', 'MindFeed']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const MUSIC = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script src="${prefix}core/app-client.js"></script>
<body style="margin:0;background:#2a2050;color:#fff;font:22px system-ui"><h1 style="margin:24px">Music</h1>
<button id="play" style="font:inherit;margin:24px">Play</button> <button id="pause" style="font:inherit">Pause</button><p id="t" style="margin:24px">idle</p>
<script>
  window.__qaMark = Math.random();
  const T = 'wizard:background-audio:v1', say = s => { document.getElementById('t').textContent = s; };
  const ask = (method, params = {}) => new Promise(res => { const id = 'm' + Math.random(); addEventListener('message', function h(e) { if (e.data && e.data.type === T && e.data.id === id) { removeEventListener('message', h); res(e.data); } }); parent.postMessage({ type: T, id, method, params }, location.origin); });
  // Without the phone's player (a browser), Music plays in its own page: a looping tone.
  let el = null; Object.defineProperty(window, 'el', { get: () => el });
  function tone() { const n = 8000, b = new DataView(new ArrayBuffer(44 + n * 2)), w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.sin(i / 4) * 3000, true); return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); }
  document.getElementById('play').onclick = async () => {
    if (!parent.wizardAudioPort) { el = el || Object.assign(new Audio(tone()), { loop: true }); await el.play(); navigator.mediaSession.playbackState = 'playing'; say('playing'); return; }
    const r = await ask('play', { sessionId: 's1' }); say(r.ok ? 'playing' : 'error ' + r.error);
  };
  document.getElementById('pause').onclick = async () => {
    if (el) { el.pause(); navigator.mediaSession.playbackState = 'paused'; say('paused'); return; }
    const r = await ask('pause', { sessionId: 's1' }); say(r.ok ? 'paused' : 'error ' + r.error);
  };
  // A player polls its state (position, the lock screen's play/pause).
  setInterval(() => { if (parent.wizardAudioPort) ask('state').then(r => r.ok && say(r.result.playing ? 'playing' : 'paused')); }, 1000);
</script></body>`;

// A real local server (an AudioWorklet module is fetched outside Playwright's request routing).
const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const server = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, method = q.method;
  let data = ''; q.on('data', c => { data += c; }); q.on('end', () => {
    if (p.includes('/v1/runs')) return send(res, 404, { error: 'none' });
    if (p.startsWith('/wizard-music/')) return send(res, 200, MUSIC, 'text/html');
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

async function boot(browser, native = true) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: ANDROID });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ APPS, native }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true' };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    // The phone app's native player (Android/iOS shell): records each command, answers with its state.
    if (!native) return;
    const st = window.__audio = { sessionId: 's1', playing: false, wantPlaying: false, positionMs: 0 }; window.__audioLog = [];
    window.wizardAudioPort = { postMessage(raw) { const m = JSON.parse(raw); window.__audioLog.push(m.method + ':' + m.appId);
      if (m.method === 'play') st.playing = st.wantPlaying = true; if (m.method === 'pause' || m.method === 'stop') st.playing = st.wantPlaying = false;
      const result = { ...st }; setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ id: m.id, ok: true, result }) }), 5); } };
  }, { APPS, native });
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
const musicFrame = page => page.frames().find(f => f.url().includes('/wizard-music/')) || null;
const loaded = page => page.evaluate(() => [...document.querySelectorAll('iframe.appframe')].map(f => { try { return f.contentWindow.location.pathname; } catch (_) { return '?'; } }).sort());
const player = page => page.evaluate(() => ({ playing: window.__audio?.playing, log: (window.__audioLog || []).filter(x => !x.startsWith('state:')) }));

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), report = {};
  let failed = 0;
  const run = async (name, fn, native = true) => {
    const { context, page, errors } = await boot(browser, native);
    const shot = s => page.screenshot({ path: path.join(out, `${name}-${s}.png`) });
    const tap = async sec => { const b = await page.evaluate(s => { const r = document.querySelector(`.sec-tile[data-sec="${s}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sec); await page.touchscreen.tap(b.x, b.y); await nap(800); };
    const panel = async () => { await tap('apps'); if (!(await page.evaluate(() => !!WizCore.appsPanel?.isOpen()))) await tap('apps'); };
    const pick = async id => {
      await panel(); await page.click('#appsPanel [data-apall]'); await page.click(`#appsPanel [data-apopen="${id}"]`);
      await page.waitForFunction(id => { const d = __wos.desks[__wos.idx], w = d && __wos.wins[d.focus]; return w?.appId === id && !__wos.sheet; }, id, { timeout: 8000 }).catch(() => {});
      await nap(900);
    };
    const play = async () => {
      await pick('wizard-music'); assert.equal(await front(page), 'wizard-music');
      const mf = musicFrame(page); assert.ok(mf, 'Music page loaded');
      await mf.click('#play'); await mf.waitForFunction(() => document.getElementById('t').textContent === 'playing', null, { timeout: 8000 });
      return mf.evaluate(() => window.__qaMark);
    };
    const r = report[name] = {};
    try { await fn({ page, shot, pick, play, panel, r }); r.errors = errors.slice(); r.ok = true; }
    catch (e) { r.ok = false; r.error = e.message; failed++; console.error(`${name}: ${e.message}`); await shot('fail').catch(() => {}); }
    finally { await context.close(); }
  };
  try {
    await run('native', async ({ page, shot, pick, play, r }) => {
      const mark = await play(); await shot('1-playing');
      await pick('notes'); await pick('wizard-calendar'); await pick('mindfeed');
      await nap(2000);
      r.after = await player(page); r.loaded = await loaded(page); await shot('2-three-apps');
      assert.equal(await front(page), 'mindfeed', 'MindFeed is in front');
      assert.deepEqual(r.after.log, ['play:wizard-music'], `no pause reached the phone's player (${r.after.log})`);
      assert.equal(r.after.playing, true, 'Music still plays');
      assert.ok(r.loaded.includes('/wizard-music/'), `Music stays loaded while it plays (${r.loaded})`);
      assert.ok(!r.loaded.includes('/notes/'), `the oldest app that is not playing closed instead (${r.loaded})`);
      await pick('wizard-music'); const mf = musicFrame(page);
      r.reopen = { front: await front(page), same: await mf.evaluate(() => window.__qaMark) === mark, text: await mf.evaluate(() => document.getElementById('t').textContent) };
      await shot('3-reopened');
      assert.equal(r.reopen.front, 'wizard-music'); assert.ok(r.reopen.same, 'the same Music page (not reloaded)'); assert.equal(r.reopen.text, 'playing');
      // The owner pauses: the next apps picked close Music like any app.
      await mf.click('#pause'); await nap(1500);
      await pick('notes'); await pick('wizard-calendar'); await pick('mindfeed'); await nap(800); r.afterPause = await loaded(page);
      assert.ok(!r.afterPause.includes('/wizard-music/'), `paused Music closes like any app (${r.afterPause})`);
    });
    await run('paused', async ({ page, pick, play, r }) => {
      const mf = (await play(), musicFrame(page)); await mf.click('#pause'); await nap(1500);
      await pick('notes'); await pick('wizard-calendar'); await pick('mindfeed'); await nap(800);
      r.loaded = await loaded(page);
      assert.ok(!r.loaded.includes('/wizard-music/'), `with Music paused the oldest app closes as before (${r.loaded})`);
    });
    await run('explicit-close', async ({ page, pick, play, panel, r }) => {
      await play(); await pick('notes');
      await panel(); await page.click('#appsPanel [data-apx="wizard-music"]'); await nap(1500);
      r.after = await player(page); r.loaded = await loaded(page);
      assert.ok(r.after.log.includes('pause:wizard-music') && r.after.playing === false, `closing Music still stops it (${JSON.stringify(r.after)})`);
      assert.ok(!r.loaded.includes('/wizard-music/'), `Music closed (${r.loaded})`);
    });
    await run('browser', async ({ page, shot, pick, play, r }) => {
      const mark = await play();
      await pick('notes'); await pick('wizard-calendar'); await pick('mindfeed'); await nap(1500);
      r.loaded = await loaded(page); await shot('three-apps');
      const mf = musicFrame(page);
      assert.ok(mf && r.loaded.includes('/wizard-music/'), `Music stays loaded while its page plays (${r.loaded})`);
      r.audio = await mf.evaluate(() => ({ paused: window.el?.paused, t: window.el?.currentTime }));
      assert.equal(r.audio.paused, false, 'its tone still plays');
      assert.equal(await mf.evaluate(() => window.__qaMark), mark, 'the same Music page');
      await pick('wizard-music'); await musicFrame(page).click('#pause'); await nap(500);
      await pick('notes'); await pick('wizard-calendar'); await pick('mindfeed'); await nap(800); r.afterPause = await loaded(page);
      assert.ok(!r.afterPause.includes('/wizard-music/'), `paused Music closes like any app (${r.afterPause})`);
    }, false);
  } finally { await browser.close(); server.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1));
  if (EXPECT === 'broken') { if (report.native?.ok || report.browser?.ok) { console.error('expected steps 1 and 4 to fail on this web/'); process.exit(1); } console.log('broken as expected'); process.exit(0); }
  process.exit(failed ? 1 : 0);
})();
