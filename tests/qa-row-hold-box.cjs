// A finger hold on a Chats row in the Android app always opens the row's menu with its peek card (wizard-ux issue 3181,
// kick-back 25 Dec 2026, "Not seeing it"), in the real phone shell served by a disposable local box (synthetic data in
// tests/fixtures/row-peek-box, also what the emulator's RowPeekShellTest serves; no owner's box is ever contacted).
//   early:   Android's long-press ends the hold at 250 and 310 ms (Touch and hold delay on Short or custom);
//   busy:    the page is busy for 350 ms as the finger lands, so it learns of the finger late;
//   timer:   a plain hold; tap: a quick tap still opens the chat; scroll: an early bare cancel opens nothing;
//   report:  in the Android app each hold sends one chats.hold record with no row text; a tap sends none.
// QA_EXPECT=broken (a build before the fix) asserts early and busy open nothing. QA_WEB: another build's web/ folder.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const repo = path.resolve(__dirname, '..'), web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'row-hold-evidence');
const broken = process.env.QA_EXPECT === 'broken', fixture = path.join(repo, 'tests/fixtures/row-peek-box');
const BOX = fs.readFileSync(path.join(fixture, 'row-peek-box.json'), 'utf8'), SEED = fs.readFileSync(path.join(fixture, 'row-peek-box-seed.js'), 'utf8');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' };
const nap = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

function box() {
  const t0 = Date.now(), data = JSON.parse(BOX.replace(/"@(iso|ms|sec):(-?\d+)"/g, (_, k, s) => { const t = t0 + s * 1000; return k === 'iso' ? JSON.stringify(new Date(t).toISOString()) : k === 'ms' ? t : Math.round(t / 1000); }));
  const reports = [], pre = '/wizard-os-home/';
  const server = http.createServer((q, r) => {
    let body = ''; q.on('data', d => { body += d; }); q.on('end', () => {
      const u = new URL(q.url, 'http://localhost'), p = u.pathname, send = (code, type, b) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(b); };
      if (p === pre + 'api/diagnostics/scroll-capture') { reports.push(JSON.parse(body)); return send(201, 'application/json', '{}'); }
      if (p.startsWith(pre) && p !== pre + 'installed-apps.json') {
        const abs = path.join(web, decodeURIComponent(p.slice(pre.length)) || 'index.html');
        if (p === pre + 'sw.js' || !abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(404, 'text/plain', '');
        const b = fs.readFileSync(abs); return send(200, TYPES[path.extname(abs)] || 'application/octet-stream', abs === path.join(web, 'index.html') ? String(b).replace(/<head[^>]*>/i, m => `${m}<script>${SEED}</script>`) : b);
      }
      if (p === '/wizard/v1/pages/wizard-look/look.json') return send(404, 'application/json', '{}');
      const hit = q.method === 'GET' && (data[p + '?kind=' + u.searchParams.get('kind')] || data[p]);
      return send(200, 'application/json', JSON.stringify(hit || {}));
    });
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ reports, origin: 'http://localhost:' + server.address().port, close: () => server.close() })));
}

(async () => {
  const b = await box(), browser = await chromium.launch(), report = { web, cases: {} };
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 17; SM-S938B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36' });
    // The app's bridge as far as a hold uses it.
    await context.addInitScript(() => { if (window === top) window.WizardOSNative = { platform: () => 'android:0.10.144', longPressMs: () => 300, haptic() {} }; });
    const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(b.origin + '/wizard-os-home/?phone');
    await page.waitForFunction(() => window.__qaPeek?.ready()); await page.evaluate(() => __qaPeek.chats());
    await page.waitForFunction(() => JSON.parse(__qaPeek.rows()).length > 5); await nap(1500);
    const cdp = await context.newCDPSession(page), touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
    const state = async () => JSON.parse(await page.evaluate(() => __qaPeek.state()));
    const pick = async n => JSON.parse(await page.evaluate(() => __qaPeek.rows())).filter(r => /^qa-row/.test(r.id))[n];
    const holds = () => b.reports.filter(r => r.events[0].method === 'chats.hold');
    // Android's own long-press: contextmenu on the row, then the WebView takes the finger back (pointercancel).
    const android = id => page.evaluate(id => { const n = [...document.querySelectorAll(`.ch-list [data-chopen="${id}"]`)].find(x => x.getClientRects().length); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); }, id).then(() => touch('touchCancel'));
    const back = async () => { if ((await state()).sheets) await page.goBack().catch(() => {}); await nap(900); assert.equal((await state()).sheets, 0, 'Back closed it'); };
    const expect = async (name, row, want) => {
      await nap(300); const s = await state(); report.cases[name] = { row: row.id, ...s }; await page.screenshot({ path: path.join(out, name + '.png') });
      assert.deepEqual([s.sheets, s.cards], want ? [1, 1] : [0, 0], `${name}: ${JSON.stringify(s)}`); if (want) assert.equal(s.peek, row.id, name + ': the held chat');
      await nap(1100); await back();
    };
    for (const ms of [250, 310]) { const r = await pick(0); await touch('touchStart', r); await nap(ms); await android(r.id); await expect('early-' + ms, r, !broken); }
    {
      const r = await pick(1); await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 350); }, 0); }); await nap(20);
      const t = touch('touchStart', r); await nap(400); await t; await android(r.id); await expect('busy-page', r, !broken);
    }
    { const r = await pick(2); await touch('touchStart', r); await nap(700); await touch('touchCancel'); await expect('timer', r, true); }
    { const r = await pick(0); await touch('touchStart', r); await nap(120); await touch('touchCancel'); await expect('scroll', r, false); }
    if (!broken) {
      await nap(300); const got = holds().map(r => r.events[0].data.result); report.reports = holds();
      assert.deepEqual(got.map(r => [r.decision, r.why, r.peek.code, r.seen]), [['opened', 'contextmenu', 'shown', true], ['opened', 'contextmenu', 'shown', true], ['opened', 'timer', 'shown', true]], 'the third early hold is one of a kind already told twice: ' + JSON.stringify(got));
      assert.ok(got.every(r => r.longPressMs === 300 && r.kind === 'thread' && r.sheet && r.card[1] > 60), JSON.stringify(got));
      assert.doesNotMatch(JSON.stringify(holds()), /qa-row|Chat number|Answer|Question/, 'never a row id, title or text');
      assert.deepEqual([holds()[0].session.model, holds()[0].session.appVersion], ['SM-S938B', '0.10.144']);
    }
    { const n = holds().length, r = await pick(0); await page.touchscreen.tap(r.x, r.y); await nap(1500); const s = await state(); assert.ok(s.thread > 0 && !s.sheets, 'a tap opens the chat: ' + JSON.stringify(s)); assert.equal(holds().length, n, 'a tap sends nothing'); report.cases.tap = s; }
    assert.deepEqual(errors, []); report.pass = true;
  } catch (e) { report.failure = e.stack; process.exitCode = 1; } finally { await browser.close(); b.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1));
})();
