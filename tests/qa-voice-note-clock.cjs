'use strict';
// wizard-ux issue 3034 in a real browser: a ~4-minute orb voice note (createdAt = when recording began) in its own
// new chat. While it is still uploading / being transcribed, the row under the bubble must show no Working clock and no
// "may be stuck"; once the box takes it, the clock counts from the send. Phone (412 px) and desktop (1440 and 900 wide).
// Synthetic transport only: the voice upload is held until the script releases it, every write is answered in memory.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the bug instead. Shots go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://voice-note-clock.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'voice-note-clock-evidence');
const broken = process.env.QA_EXPECT === 'broken';
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,desktop-900').split(',');
const VIEW = { phone: [412, 915], desktop: [1440, 900], 'desktop-900': [900, 800] };
const nap = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

async function run(browser, shell) {
  const phone = shell === 'phone', [width, height] = VIEW[shell];
  const context = await browser.newContext(phone
    ? { viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width, height }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ phone }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const shell = phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : { 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps' };
    for (const [k, v] of Object.entries({ ...shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
  }, { phone });
  let release = null; const held = new Promise(r => { release = r; });
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (process.env.QA_DEBUG) console.error(method, p);
    if (!['GET', 'HEAD'].includes(method)) {
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/files/upload') { await held; return r.fulfill({ json: { file: { id: 'f-voice', filename: 'voice.webm', mime: 'audio/webm', bytes: 4 } } }); }
      if (p.endsWith('/api/transcribe')) return r.fulfill({ json: { text: 'Plan the week from this long voice note' } });
      if (/\/sessions$/.test(p) || /\/chat/.test(p) || /\/runs?$/.test(p)) return r.fulfill({ json: { ok: true, run_id: 'run-voice', runId: 'run-voice', status: 'running' } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    if (/^\/wizard\/hermes\/api\/sessions\//.test(p)) return r.fulfill({ status: 404, json: {} });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && window.WosOutbox && !window.WosWelcome?.active);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  // The orb's take: recorded for 4 m 22 s, so createdAt is that long ago (device-recording.js sendTake).
  const sid = await page.evaluate(async () => {
    const it = await window.WosOutbox.enqueue({ kind: 'new', sessionId: '', text: '', source: 'orb', how: 'floating-orb', model: 'qa-model', provider: 'qa',
      createdAt: Date.now() - 262e3, audio: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }) });
    const sh = window.__wos || window.__wux; (sh.openWizardThread || sh.openThread)(it.sessionId);
    return it.sessionId;
  });
  const rowText = () => page.evaluate(() => {
    const shown = el => !!el && el.getClientRects().length > 0;
    return [...document.querySelectorAll('.ch-msgs .steps.live summary')].filter(shown).map(s => s.textContent.replace(/\s+/g, ' ').trim());
  });
  const state = () => page.evaluate(id => window.WosOutbox.forThread(id, '').map(p => p.state + (p.error ? ':' + p.error : '')).join(), sid);
  await page.waitForFunction(id => window.WosOutbox.forThread(id, '').some(p => p.state === 'sending'), sid, { timeout: 15000 });
  await nap(1500);
  const sending = await rowText(), sendingState = await state();
  await page.screenshot({ path: path.join(out, `${shell}-sending.png`) });
  release();
  await page.waitForFunction(id => window.WosOutbox.forThread(id, '').some(p => p.state === 'sent'), sid, { timeout: 15000 }).catch(() => {});
  await nap(2500);
  const sent = await rowText(), sentState = await state();
  await page.screenshot({ path: path.join(out, `${shell}-sent.png`) });
  await context.close();
  const res = { shell, sendingState, sending, sentState, sent, errors };
  console.log(JSON.stringify(res));
  const all = [...sending, ...sent].join(' | ');
  if (broken) { assert.match(all, /may be stuck|4m/, shell); return; }
  assert.ok(sending.length, `${shell}: a row while sending`);
  assert.doesNotMatch(sending.join(), /Working|stuck|\d+s/, `${shell} while sending: ${sending}`);
  assert.doesNotMatch(sent.join(), /stuck|\dm /, `${shell} after send: ${sent}`);
}

(async () => {
  const browser = await chromium.launch();
  try { for (const shell of SHELLS) await run(browser, shell); } finally { await browser.close(); }
  console.log('qa-voice-note-clock: ok', out);
})().catch(e => { console.error(e); process.exit(1); });
