'use strict';
// wizard-ux issue 3025 in a real browser: the mic in Quick Search records and runs the spoken query.
// Quick Search (the launcher's Search row, the "search …" spell, the selection menu's Search) opens the Search app
// over whatever is on screen. On the phone it opened as a plain page in the link sheet, which the shell's app services
// never verified, so WizardApp.capture.start threw "Shared capture needs the verified synchronous host connection".
// Real phone shell (412 px), real core/app-client.js, core/app-services.js and core/app-capture.js, Chromium's fake
// microphone, and the REAL Search app page (a wizard-search clone's web/, QA_SEARCH=<clone>) with its own
// search-mic.js. The box's speech-to-text is stubbed to answer "weather tomorrow".
//  1) Phone: openSearch('cats') shows Search over the current screen (not its own desk); tap the mic: it listens,
//     tap again: Search shows results for "weather tomorrow", still in the pop-up, and the mic is released.
//  2) Back closes the pop-up and lands where the owner was.
//  3) Desktop, wide (1440x900) and narrow (900x800): the same mic in the Search window works.
//   QA_PLAYWRIGHT=<path to playwright> QA_SEARCH=<wizard-search clone> node tests/qa-quick-search-mic.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the phone step must fail there.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/';
const web = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(repo, 'web');
const search = process.env.QA_SEARCH ? path.resolve(process.env.QA_SEARCH, 'web') : '';
const out = process.env.QA_OUT || path.join(repo, 'quick-search-mic-evidence'), EXPECT = process.env.QA_EXPECT || 'fixed';
if (!search || !fs.existsSync(path.join(search, 'search-mic.js'))) { console.error('QA_SEARCH=<wizard-search clone> is required'); process.exit(2); }
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const APPS = [['wizard-search', 'Search'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const SAID = 'weather tomorrow';
const CONFIG = { state: 'ready', capabilities: { web: true, images: true, overview: false } };

const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const file = (res, root, rel) => {
  const abs = path.resolve(root, decodeURIComponent(rel || 'index.html'));
  if (!abs.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(res, 404, 'none', 'text/plain');
  return send(res, 200, fs.readFileSync(abs), TYPES[path.extname(abs)] || 'application/octet-stream');
};
const asked = [];
const server = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, method = q.method;
  let data = ''; q.on('data', c => { data += c; }); q.on('end', () => {
    if (/transcribe/.test(p) && method === 'POST') return send(res, 200, { text: SAID });
    if (p.startsWith('/wizard-search/api/')) {
      const what = p.slice('/wizard-search/api/'.length); asked.push(`${what}?${u.searchParams.get('q') || ''}`);
      if (what === 'config') return send(res, 200, CONFIG);
      if (what === 'overview-provider') return send(res, 200, { provider: 'off' });
      if (what === 'web') return send(res, 200, { results: [{ title: `Result for ${u.searchParams.get('q')}`, url: 'https://example.com/', snippet: 'qa' }] });
      if (what === 'images') return send(res, 200, { results: [] });
      return send(res, 200, {});
    }
    if (p.startsWith('/wizard-search/')) return file(res, search, p.slice('/wizard-search/'.length));
    if (p.startsWith('/notes/')) return send(res, 200, '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#26324d;color:#fff;font:22px system-ui"><h1 style="margin:24px">Notes</h1></body>', 'text/html');
    if (p.startsWith(prefix)) return file(res, web, p.slice(prefix.length));
    if (p === '/wizard/v1/ui-preferences' && method === 'PUT') { Object.assign(prefs, JSON.parse(data || '{}')); return send(res, 200, prefs); }
    if (!['GET', 'HEAD'].includes(method)) return send(res, 200, { ok: true, state: { initializedAt: 1, threads: {} } });
    if (p.includes('/v1/runs')) return send(res, 404, { error: 'none' });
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

async function boot(browser, kind, viewport) {
  const phone = kind === 'phone';
  const context = await browser.newContext({ viewport, ...(phone ? { isMobile: true, hasTouch: true, userAgent: ANDROID } : {}), serviceWorkers: 'block', permissions: ['microphone'] });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ APPS, phone }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', ...(phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : {}) };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { APPS, phone });
  await context.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  if (phone) {
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.waitForFunction(() => document.querySelector('.sec-tile'));
  } else {
    await page.goto(origin + prefix + 'desktop.html');
    await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && !window.WosExperience?.state.busy && document.querySelector('.ch-compose'));
  }
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors };
}
const searchFrame = page => page.frames().find(f => f.url().includes('/wizard-search/')) || null;
// Tap the mic, check it listens, tap again, wait for the spoken query to run.
async function speak(page, r) {
  const sf = searchFrame(page); assert.ok(sf, 'Search page loaded');
  await sf.waitForFunction(() => { const b = document.getElementById('mic'); return b && !b.hidden; }, null, { timeout: 8000 });
  await sf.click('#mic');
  await sf.waitForFunction(() => document.getElementById('mic').dataset.phase !== 'starting', null, { timeout: 8000 }).catch(() => {});
  r.listening = await sf.evaluate(() => ({ phase: document.getElementById('mic').dataset.phase, status: document.getElementById('voice-status').textContent }));
  r.captureWhileListening = await page.evaluate(() => { const s = window.WizAppCapture?.getState?.(); return s ? { active: s.active, appId: s.appId } : null; });
  assert.equal(r.listening.phase, 'listening', `the mic listens (${JSON.stringify(r.listening)})`);
  await nap(1500);
  await sf.click('#mic');
  await sf.waitForFunction(said => document.getElementById('q').value === said && document.getElementById('mic').dataset.phase === 'idle', SAID, { timeout: 10000 });
  r.after = await sf.evaluate(() => ({ q: document.getElementById('q').value, status: document.getElementById('voice-status').textContent, web: document.getElementById('web').textContent.slice(0, 80) }));
  r.captureAfter = await page.evaluate(() => { const s = window.WizAppCapture?.getState?.(); return s ? { active: s.active } : null; });
  assert.ok(!r.captureAfter?.active, 'the mic is released after the take');
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), report = {};
  let failed = 0;
  const run = async (name, kind, viewport, fn) => {
    const { context, page, errors } = await boot(browser, kind, viewport);
    const shot = s => page.screenshot({ path: path.join(out, `${name}-${s}.png`) });
    const r = report[name] = {};
    try { await fn({ page, shot, r }); r.errors = errors.slice(); r.ok = true; }
    catch (e) { r.ok = false; r.error = e.message; r.errors = errors.slice(); failed++; console.error(`${name}: ${e.message}`); await shot('fail').catch(() => {}); }
    finally { await context.close(); }
  };
  try {
    await run('phone', 'phone', { width: 412, height: 915 }, async ({ page, shot, r }) => {
      const before = await page.evaluate(() => ({ idx: __wos.idx, desks: __wos.desks.length }));
      assert.ok(await page.evaluate(() => __wos.openSearch('cats', 'all')), 'Quick Search opens');
      for (let i = 0; i < 40 && !searchFrame(page); i++) await nap(250);
      await nap(1500); await shot('1-open');
      r.sheet = await page.evaluate(() => ({ open: !!__wos.links?.isOpen?.(), idx: __wos.idx, desks: __wos.desks.length }));
      assert.ok(r.sheet.open && r.sheet.idx === before.idx && r.sheet.desks === before.desks, `Search shows over the current screen (${JSON.stringify(r.sheet)})`);
      try { await speak(page, r); } finally { await shot('2-after-mic'); }
      assert.ok(await page.evaluate(() => __wos.links.isOpen()), 'still in Quick Search after the spoken query');
      await page.evaluate(() => __wos.links.back()); await nap(800);
      r.closed = await page.evaluate(() => ({ open: __wos.links.isOpen(), idx: __wos.idx }));
      assert.ok(!r.closed.open && r.closed.idx === before.idx, `Back closes Quick Search where the owner was (${JSON.stringify(r.closed)})`);
    });
    for (const [name, viewport] of [['desktop-wide', { width: 1440, height: 900 }], ['desktop-narrow', { width: 900, height: 800 }]]) {
      await run(name, 'desktop', viewport, async ({ page, shot, r }) => {
        r.opened = await page.evaluate(() => window.__wux.openSearch ? window.__wux.openSearch('cats', 'all') : null);
        if (r.opened == null) { await page.keyboard.press('Control+k').catch(() => {}); }
        await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => /\/wizard-search\//.test(f.src)), null, { timeout: 10000 });
        await nap(1500); await shot('1-open');
        try { await speak(page, r); } finally { await shot('2-after-mic'); }
      });
    }
  } finally { await browser.close(); server.close(); }
  report.searched = asked.filter(x => x.startsWith('web?'));
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1));
  if (EXPECT === 'broken') { if (report.phone?.ok) { console.error('expected the phone step to fail on this web/'); process.exit(1); } console.log('broken as expected'); process.exit(0); }
  process.exit(failed ? 1 : 0);
})();
