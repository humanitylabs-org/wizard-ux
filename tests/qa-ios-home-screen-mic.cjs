'use strict';
// QA (wizard-ux#2274): the iPhone home-screen app asks for the microphone at most once per launch.
// iOS asks again on every getUserMedia() of a home-screen web app once the last capture has ended (WebKit bugs
// 215884 and 327237), so every getUserMedia() call below counts as one permission prompt. The whole phone shell runs
// in Chromium against a fake box, as an iPhone (UA + navigator.standalone), and the orb is tapped three times
// (tap to talk, tap to send). Env: WEB_ROOT (the web/ folder, default ./web), QA_PLAYWRIGHT or NODE_PATH (playwright),
// QA_EXPECT=broken (assert the old behaviour, for a baseline), OUT (screenshot dir), QA_SAFARI=1 (a Safari tab
// instead: no home-screen app, must keep the old one-call-per-take behaviour).
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const root = path.resolve(process.env.WEB_ROOT || path.join(__dirname, '..', 'web')), origin = 'https://box.example', prefix = '/wizard-os-home/';
const out = process.env.OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const broken = process.env.QA_EXPECT === 'broken', safari = process.env.QA_SAFARI === '1';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const fails = []; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails.push(m); };
const type = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
async function launch(browser, { relaunchNoted = false, grantedBefore = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: UA });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ safari, grantedBefore, relaunchNoted }) => {
    if (window !== window.top) return;
    const set = { 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.voiceTipSeen': 'true' };
    for (const [k, v] of Object.entries(set)) localStorage.setItem(k, v);
    if (grantedBefore) localStorage.setItem('wos.mic.homeScreenGranted', '1');
    if (relaunchNoted) localStorage.setItem('wos.mic.homeScreenNoted', '1');
    if (!safari) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
    // iOS: no Permissions API answer for the microphone in a home-screen app; every getUserMedia is a prompt.
    try { Object.defineProperty(navigator, 'permissions', { get: () => undefined, configurable: true }); } catch (_) {}
    window.__prompts = 0; window.__tracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      window.__prompts++;
      const ac = new AudioContext(), o = ac.createOscillator(), dst = ac.createMediaStreamDestination(); o.connect(dst); o.start();
      window.__tracks.push(...dst.stream.getAudioTracks());
      return dst.stream;
    };
  }, { safari, grantedBefore, relaunchNoted });
  const writes = [];
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) { writes.push(q.method() + ' ' + p); return r.fulfill({ json: { ok: true } }); }
    if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: type(f), body: fs.readFileSync(f) }); }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Synthetic fixture route', authenticated: true, is_current: true, models: ['fixture-model'] }] } });
    if (p.endsWith('/v1/setup')) return r.fulfill({ json: { first_run: false } });
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const pg = await ctx.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message));
  await pg.goto(origin + prefix);
  await pg.waitForFunction(() => window.__wos || window.__wux, null, { timeout: 30000 });
  await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await pg.waitForTimeout(2000);
  return { ctx, pg, errors, writes };
}
const state = pg => pg.evaluate(() => ({ voice: document.querySelector('[data-voice]')?.dataset.voice || '', prompts: window.__prompts, live: window.__tracks.filter(t => t.readyState === 'live').length, enabled: window.__tracks.filter(t => t.readyState === 'live' && t.enabled).length, toasts: [...document.querySelectorAll('.toast, #toast, [class*="toast"]')].map(t => t.textContent.trim()).filter(Boolean).join(' | ') }));
async function tapOrb(pg) { const b = await pg.locator('#orbWrap').boundingBox(); await pg.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
async function take(pg, n) {
  await tapOrb(pg); await pg.waitForTimeout(1500);
  const rec = await pg.evaluate(() => document.querySelector('[data-voice]')?.dataset.voice || '');
  const mid = await state(pg);
  await tapOrb(pg); await pg.waitForTimeout(1800);
  const after = await state(pg);
  console.log(`  take ${n}: voice ${mid.voice}->${after.voice} prompts=${after.prompts} recording-mid=${rec} enabled-mid=${mid.enabled} live-after=${after.live} enabled-after=${after.enabled}`);
  return { mid, after };
}
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  // 1. Three takes in one launch.
  const a = await launch(browser, { grantedBefore: false });
  const takes = []; for (let i = 1; i <= 3; i++) takes.push(await take(a.pg, i));
  if (out) await a.pg.screenshot({ path: path.join(out, (safari ? 'safari' : broken ? 'before' : 'after') + '-three-taps.png') });
  const prompts = takes[2].after.prompts;
  ok(takes.every(t => t.mid.enabled >= 1), 'every take recorded from a live, enabled microphone');
  if (safari) ok(prompts === 3 && takes[2].after.live === 0, `Safari tab: unchanged, the mic is released after each take (${prompts} opens, ${takes[2].after.live} live after)`);
  else if (broken) ok(prompts === 3, `baseline: three taps ask three times (${prompts})`);
  else {
    ok(prompts === 1, `home-screen app: three taps ask once (${prompts})`);
    ok(takes.every(t => t.after.enabled === 0), 'between takes the kept microphone is switched off (track disabled, nothing recorded)');
    ok(!/again each time Wizard opens/.test(takes.map(t => t.after.toasts).join(' ')), 'first launch ever: no relaunch note');
    // A track iOS ended (app sent to the background) is not reused: the next take asks once more and records.
    await a.pg.evaluate(() => window.__tracks.forEach(t => t.stop()));
    const t4 = await take(a.pg, 4);
    ok(t4.after.prompts === 2 && t4.mid.enabled >= 1, `a microphone iOS took away is opened again on the next take (${t4.after.prompts} prompts)`);
  }
  const sends = a.writes.filter(w => /transcribe|voice|upload|messages|runs/.test(w));
  console.log('  writes:', a.writes.join(', '));
  ok(sends.length >= 3, `each take was sent to the box (${sends.length} sends)`);
  ok(a.errors.length === 0, 'no page errors: ' + a.errors.join(' / '));
  await a.ctx.close();
  if (!safari && !broken) {
    // 2. A later launch: iOS asks again once; Wizard says so in plain words, once ever.
    const b = await launch(browser, { grantedBefore: true });
    await tapOrb(b.pg); await b.pg.waitForTimeout(1200);
    const note = await b.pg.evaluate(() => document.body.innerText);
    ok(/iPhone asks for the microphone again each time Wizard opens/.test(note), 'relaunch: one plain note that iPhone asks once per launch');
    if (out) await b.pg.screenshot({ path: path.join(out, 'after-relaunch-note.png') });
    await tapOrb(b.pg); await b.pg.waitForTimeout(1500);
    const n2 = await b.pg.evaluate(() => localStorage.getItem('wos.mic.homeScreenNoted'));
    ok(n2 === '1', 'the note is remembered as shown');
    await b.ctx.close();
    const c = await launch(browser, { grantedBefore: true, relaunchNoted: true });
    await tapOrb(c.pg); await c.pg.waitForTimeout(1200);
    const note3 = await c.pg.evaluate(() => document.body.innerText);
    ok(!/iPhone asks for the microphone again each time Wizard opens/.test(note3), 'the note never shows a second time');
    await tapOrb(c.pg); await c.pg.waitForTimeout(1200);
    await c.ctx.close();
  }
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
