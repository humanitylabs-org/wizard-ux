// wizard-ux issue 3372: a photo sent with a message is never a permanent "Uploading attachment…" bubble. The real Agent
// Service (its own resumable uploads and Hermes fixture), the served shell, phone and desktop sizes. The photo is a
// real file on disk, so taking it away gives the browser the same failed read Android gives for a revoked pick.
// Parts (QA_PART, comma separated): ok, gone (the photo disappears after it was picked), lost (too big to keep a copy of, and
// it disappears), blocked (Wizard answers status
// reads, the bytes never get through), discard, restart (Retry while it is stuck), away (no
// upload request gets an answer, then Wizard is back), hang (the bytes' request never ends; then reopened, Edit, sent again),
// newchat (the first message of a chat, discarded).
// Usage: QA_AGENT_SERVICE=/path/to/wizard-agent-service [QA_WEB=<main's web/>] [QA_OUT=dir] node tests/qa-upload-stuck.cjs
const path = require('node:path'), fs = require('node:fs'), { tmpdir } = require('node:os'), { pathToFileURL } = require('node:url');
const UX = path.resolve(__dirname, '..');
const { chromium } = require(path.join(UX, 'tools/qa-playwright.cjs'));
const SERVICE = process.env.QA_AGENT_SERVICE; if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-upload-stuck'); fs.mkdirSync(OUT, { recursive: true });
const PARTS = (process.env.QA_PART || 'ok,gone,lost,blocked,discard,restart,away,hang,newchat').split(','), SIZES = { phone: [390, 844], desktop: [1440, 900], narrow: [900, 800] };
const SHELLS = (process.env.QA_SHELLS || 'phone').split(',');
const sleep = ms => new Promise(r => setTimeout(r, ms)), THREAD = 'chat-recent';
let pass = 0, fail = 0;
const ok = (c, n, d = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, JSON.stringify(d)); } };
const ownerProof = 'fixture-owner-proof-with-at-least-32-characters';
async function until(fn, ms) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(250); } }
async function scene(browser, fx, sv, shell, part) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'qa-upload-stuck-'));
  const fixture = fx.createHermesFixture({ expectedKey: 'local-fixture-only' }), fa = await sv.listen(fixture, '127.0.0.1', 0), up = `http://127.0.0.1:${fa.port}`;
  const app = sv.createWizardServer({ upstreamOrigin: up, helmOrigin: up, hermesKey: 'local-fixture-only', ownerProof, requireAccess: false,
    requireJoinedDelegationCapability: false, followThrough: false, uxDir: process.env.QA_WEB || path.join(UX, 'web'), mediaRoot: path.join(root, 'media'), wizardOsHome: path.join(root, 'wizard-os'),
    settingsPath: path.join(root, 'settings.json'), uploadStatePath: path.join(root, 'uploads', 'uploads.sqlite3'), uploadStagingDir: path.join(root, 'uploads', 'staging'), runQueueStatePath: path.join(root, 'run-queue.sqlite3'), runQueuePollIntervalMs: 40,
    agentRuntime: { apply: async () => ({ ok: true }), start: async () => ({ ok: true }), stop: async () => ({ ok: true }) }, agentBasePort: 47820 });
  const aa = await sv.listen(app, '127.0.0.1', 0), origin = `http://127.0.0.1:${aa.port}`;
  const [width, height] = SIZES[shell], phone = shell === 'phone';
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, extraHTTPHeaders: { 'X-Wizard-Owner-Proof': ownerProof } });
  const net = { log: [], block: '', runs: [] };
  await ctx.route('**/wizard/v1/uploads**', async r => {
    const q = r.request(), m = q.method(); net.log.push(m + (q.url().endsWith('/complete') ? ' complete' : ''));
    if (net.block === 'hang' && m === 'PATCH') return; // never answered
    if (net.block === 'all' || (net.block === 'patch' && m === 'PATCH')) return r.abort();
    if (net.onCreate && m === 'POST') { const f = net.onCreate; net.onCreate = null; await f(); }
    return r.continue();
  });
  await ctx.route('**/wizard/hermes/v1/runs', r => { if (r.request().method() === 'POST') net.runs.push(r.request().postDataJSON()); return r.continue(); });
  await ctx.route('**/wizard/hermes/api/model/options', r => r.fulfill({ json: { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Fixture', authenticated: true, is_current: true, models: ['fixture-model'] }] } }));
  await ctx.route('**/wizard/v1/setup', r => r.fulfill({ json: { first_run: false } }));
  await ctx.route('**/wizard-os-home/{data.js,summaries.js}', r => r.fulfill({ contentType: 'application/javascript', body: '//\n' }));
  await ctx.addInitScript(() => { try { for (const [k, v] of [['wos.coached', 'true'], ['wos.voiceTipSeen', 'true'], ['wos.welcome.v1', 'done'], ['wos.onboarded', '1'], ['wos.tour.v1', 'true'], ['wos.tour.done', '1']]) localStorage.setItem(k, v); } catch (_) {} });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
  const open = async () => {
    await page.goto(`${origin}/wizard-os-home/${phone ? '' : 'desktop.html'}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(id => (window.__wos?.live || window.WizLive)?.session?.(id), THREAD, { timeout: 30000 });
    await sleep(1200);
    await page.evaluate(id => (window.__wos?.openWizardThread || window.__wux.openThread)(id), THREAD); await sleep(1200);
  };
  await open();
  const photo = path.join(root, '1000195788.jpg'); fs.copyFileSync(path.join(UX, 'tests/fixtures/orb-white-airlock.jpg'), photo);
  const bubble = () => page.evaluate(() => { const m = [...document.querySelectorAll('.msg.pending')].filter(x => x.offsetParent).pop(); return m ? { text: m.querySelector('.pmeta').innerText.replace(/\s+/g, ' ').trim(), buttons: [...m.querySelectorAll('.pmeta button')].map(b => b.innerText.trim()) } : null; });
  const shot = n => page.screenshot({ path: path.join(OUT, `${shell}-${part}-${n}.png`) });
  const attach = async () => {
    const pick = page.waitForEvent('filechooser', { timeout: 8000 });
    await page.locator('.ch-compose [data-chattach]:visible').last().click();
    const item = page.locator('[role=menuitem]:visible', { hasText: /photo or video|file/i }).first();
    if (await item.waitFor({ timeout: 1500 }).then(() => true, () => false)) await item.click();
    await (await pick).setFiles(photo);
  };
  const composer = () => page.evaluate(() => { const f = [...document.querySelectorAll('.ch-compose')].filter(x => x.offsetParent).pop(); return { text: f.querySelector('textarea').value, chips: f.querySelectorAll('.ch-tray .ch-att').length }; });
  const send = async text => { await page.locator('.ch-compose textarea:visible').last().fill(text); await page.locator('.ch-compose .ch-send:visible').last().click(); };
  const tap = async name => { await page.locator('.msg.pending .pmeta button:visible', { hasText: name }).last().click(); };
  return { page, net, photo, bubble, composer, shot, attach, send, tap, open, errors, root, close: async () => { await ctx.close(); app.close?.(); fixture.close?.(); } };
}
const PARTS_RUN = {
  // The photo uploads and the message goes with it.
  async ok(s) {
    await s.attach(); await s.send('Do these tickets work twice?');
    const run = await until(() => s.net.runs[0], 15000);
    ok(run?.wizard_file_ids?.length === 1, 'a healthy photo message goes out with its photo', run); ok(s.net.log.includes('PATCH'), 'over the resumable uploads', s.net.log);
  },
  // The upload session exists, then the phone takes the photo away: not one byte can be read.
  async gone(s) {
    s.net.onCreate = async () => fs.rmSync(s.photo);
    await s.attach(); await s.send('Do these tickets work twice?');
    await sleep(3000); await s.shot('3s');
    const at = Date.now(), b = await until(async () => { const x = await s.bubble(); return x && /^Not sent/.test(x.text) ? x : null; }, 75000);
    console.log('SEEN', JSON.stringify({ bubble: b || await s.bubble(), after: Math.round((Date.now() - at) / 1000) + 3, net: s.net.log.join(' '), runs: s.net.runs.length })); await s.shot('end');
    ok(s.net.runs[0]?.wizard_file_ids?.length === 1 || /no longer on this device · attach it again/.test(b?.text || ''), 'the photo is sent, or the bubble says it is no longer on this device', b);
  },
  async lost(s) {
    fs.appendFileSync(s.photo, Buffer.alloc(26 * 1048576));
    let sent; const tapped = new Promise(r => { sent = r; });
    s.net.onCreate = async () => { fs.rmSync(s.photo); await tapped; }; // sent while it uploads
    await s.attach(); await s.send('Do these tickets work twice?'); await sleep(500); sent();
    const gone = /^Not sent · Photo is no longer on this device · attach it again Retry Edit Dismiss$/;
    const b = await until(async () => { const x = await s.bubble(); return x && gone.test(x.text) ? x : null; }, 20000);
    console.log('SEEN', JSON.stringify({ bubble: b || await s.bubble(), net: s.net.log.join(' ') })); await s.shot('gone');
    ok(b, 'the bubble says the photo is no longer on this device', await s.bubble());
    const n = s.net.log.length; await sleep(5000); ok(s.net.log.length === n, 'no status reads after that', s.net.log);
    await s.open(); await sleep(3000); ok(gone.test((await s.bubble())?.text || '') && s.net.log.length === n, 'the same after reopening', [await s.bubble(), s.net.log]);
    await s.tap('Edit'); await sleep(1500); await s.shot('edit');
    const c = await s.composer(); ok(c.text === 'Do these tickets work twice?' && c.chips === 0 && !await s.bubble(), 'Edit gives the words back without the dead photo', c);
    fs.copyFileSync(path.join(UX, 'tests/fixtures/orb-white-airlock.jpg'), s.photo);
    await s.attach(); await s.send(c.text);
    const run = await until(() => s.net.runs[0], 15000); ok(run?.wizard_file_ids?.length === 1, 'attached again, it goes out', s.net.runs);
  },
  async discard(s) {
    s.net.block = 'patch'; await s.attach(); await s.send('Do these tickets work twice?');
    const b = await until(async () => { const x = await s.bubble(); return x?.buttons.includes('Discard') ? x : null; }, 20000);
    ok(b && b.buttons.join() === 'Retry,Discard', 'a stuck upload offers Retry and Discard', b || await s.bubble()); await s.shot('stuck');
    await s.tap('Discard'); await sleep(2500); await s.shot('discarded');
    const n = s.net.log.length; await sleep(4000);
    ok(!await s.bubble() && s.net.log.length === n && !s.net.runs.length, 'Discard removes it and stops the upload', [await s.bubble(), s.net.log.slice(n)]);
    ok(!await s.page.evaluate(() => document.querySelector('.ch-compose [data-chstop]')?.offsetParent), 'the chat is not running any more');
    await s.open(); await sleep(2000); ok(!await s.bubble() && !await s.page.evaluate(() => window.WosOutbox.unsent().length), 'still gone after reopening');
  },
  async restart(s) {
    s.net.block = 'patch'; await s.attach(); await s.send('Do these tickets work twice?');
    await until(async () => (await s.bubble())?.buttons.includes('Retry'), 20000);
    s.net.block = ''; const posts = s.net.log.filter(x => x === 'POST').length; await s.tap('Retry');
    const run = await until(() => s.net.runs[0], 10000);
    ok(run?.wizard_file_ids?.length === 1 && s.net.log.filter(x => x === 'POST').length === posts + 1, 'Retry starts a new upload and the message goes out', s.net.log);
    await sleep(3000); ok(s.net.runs.length === 1, 'once', s.net.runs.length);
  },
  async away(s) {
    s.net.block = 'all'; await s.attach(); await s.send('Do these tickets work twice?');
    const b = await until(async () => { const x = await s.bubble(); return x?.buttons.includes('Discard') ? x : null; }, 20000);
    ok(b, 'Wizard not answering: Retry and Discard too', await s.bubble()); await sleep(70000);
    ok((await s.bubble())?.buttons.includes('Retry'), 'it keeps trying while Wizard is away', await s.bubble());
    s.net.block = ''; const run = await until(() => s.net.runs[0], 45000);
    ok(run?.wizard_file_ids?.length === 1, 'Wizard is back: it goes out by itself', s.net.log);
  },
  async hang(s) {
    s.net.block = 'hang'; await s.attach(); await s.send('Do these tickets work twice?'); const at = Date.now();
    const b = await until(async () => { const x = await s.bubble(); return /^Not sent · The photo stopped uploading/.test(x?.text || '') ? x : null; }, 90000);
    const secs = Math.round((Date.now() - at) / 1000); ok(b && secs <= 80, 'a request that never ends: Not sent within about a minute', { b, secs, net: s.net.log });
    await s.open(); s.net.block = ''; await s.tap('Edit'); await sleep(1500); await s.shot('edit');
    const c = await s.composer(); ok(c.text === 'Do these tickets work twice?' && c.chips === 1 && !await s.bubble(), 'Edit after reopening gives back the words and the photo', c);
    ok(await s.page.evaluate(() => [...document.querySelectorAll('.ch-tray .ch-att img')].some(i => i.naturalWidth > 1)), 'with its picture');
    await s.send('Do these tickets work three times?'); const run = await until(() => s.net.runs[0], 15000);
    ok(run?.wizard_file_ids?.length === 1, 'and both go out', s.net.runs);
  },
  async newchat(s) {
    await s.page.evaluate(() => { const w = Object.values((window.__wos || window.__wux).wins || {}).find(x => x.app === 'chats' && !x.agent); return window.__wos ? window.__wos.openChat(w.id, '__new__') : window.__wux.newChat?.(); }); await sleep(1000);
    s.net.block = 'patch'; await s.attach(); await s.send('A new chat with a photo');
    await until(async () => (await s.bubble())?.buttons.includes('Discard'), 20000); await s.shot('stuck');
    await s.tap('Discard'); await sleep(2500); await s.shot('discarded');
    ok(!await s.bubble() && !s.net.runs.length && !await s.page.evaluate(() => window.WosOutbox.unsent().length), 'the new chat is discarded', await s.bubble());
    ok(!await s.page.getByText('This thread is no longer here').isVisible(), 'back to an empty new chat');
  },
  // Status reads answer, the bytes never arrive.
  async blocked(s) {
    s.net.block = 'patch';
    await s.attach(); await s.send('Do these tickets work twice?'); const at = Date.now();
    await sleep(13000); console.log('EARLY', JSON.stringify(await s.bubble())); await s.shot('13s');
    const b = await until(async () => { const x = await s.bubble(); return x && /^Not sent/.test(x.text) ? x : null; }, 90000);
    const secs = Math.round((Date.now() - at) / 1000);
    console.log('SEEN', JSON.stringify({ bubble: b || await s.bubble(), secs, net: s.net.log.join(' ') })); await s.shot('end');
    ok(b && secs <= 80, 'a stuck upload becomes Not sent within about a minute', { b, secs });
    const n = s.net.log.length; await sleep(8000);
    ok(s.net.log.length === n, 'nothing keeps asking about the dead upload', s.net.log.slice(n));
    await s.open(); await sleep(6000);
    const again = await s.bubble(); ok(/^Not sent/.test(again?.text || '') && s.net.log.length === n, 'reopened: still Not sent, still quiet', { again, more: s.net.log.slice(n) });
    if (!b) return;
    s.net.block = ''; await s.tap('Retry');
    const run = await until(() => s.net.runs[0], 15000);
    ok(run?.wizard_file_ids?.length === 1, 'Retry sends the message with its photo, once', s.net.runs);
  },
};
(async () => {
  const fx = await import(pathToFileURL(path.join(SERVICE, 'server/fixture.mjs')).href), sv = await import(pathToFileURL(path.join(SERVICE, 'server/service.mjs')).href);
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const shell of SHELLS) for (const part of PARTS) {
      if (!PARTS_RUN[part]) continue;
      console.log(`--- ${shell} ${part}`); const s = await scene(browser, fx, sv, shell, part);
      try { await PARTS_RUN[part](s); ok(!s.errors.length, 'no page errors', s.errors); } catch (e) { ok(false, part, String(e.stack || e)); await s.shot('error'); } finally { await s.close(); }
    }
  } finally { await browser.close(); }
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
