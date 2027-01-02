'use strict';
// A running download is visible in Wizard from its start (wizard-ux issue 3473). The real phone shell (390 x 844, touch) and desktop shell
// (1440 x 900, 900 x 800) with a FAKE Android downloads port (protocol v1) whose transfer the test moves along: banner "Downloading · name · n%" on `start`,
// live, tap opens the sheet, back after the sheet closes, away after a swipe or Hide, then "Downloaded · Open"; a start
// that fails says "Couldn't download". In a row: done, an Open no app takes, a new start; and two at once. Nothing is ever cancelled. ~90 s.
// QA_OUT=<dir> saves screenshots. QA_WEB=<checkout>/web points at another build (main before the fix fails at the first check).
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://download-progress.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
const NAME = 'WizardKeyboard-1.apk', LONG = 'Quarterly planning notes and budget for the whole family 2027.pdf';
function fakePort() {
  if (window !== window.top) return;
  const handlers = []; window.__dlItems = []; window.__dlCalls = [];
  const send = m => handlers.forEach(f => f({ data: JSON.stringify({ v: 1, ...m }) }));
  window.__dlPush = (type, id) => send({ event: { v: 1, type, item: { id } } });
  window.wizardDownloadsPort = { addEventListener(t, f) { if (t === 'message') handlers.push(f); }, postMessage(text) {
    const m = JSON.parse(text); let result = 'ok';
    if (m.method === 'list') result = { v: 1, items: window.__dlItems }; else { window.__dlCalls.push(m.method + ':' + m.params.id); if (m.method === 'open') result = 'none'; }
    setTimeout(() => send({ id: m.id, ok: true, result }), 5);
  } };
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [look, shell, width, height] of [['nebula', 'phone', 390, 844], ['grove', 'phone', 390, 844], ['nebula', 'desktop', 1440, 900], ['nebula', 'desktop', 900, 800]]) {
      const phone = shell === 'phone', skin = `${look}-${width}`;
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
      await ctx.routeWebSocket('**/*', ws => ws.close());
      await ctx.addInitScript(([skin, shell]) => { if (window === window.top) for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.skin': skin, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v); }, [look, shell]);
      await ctx.addInitScript(fakePort);
      await ctx.route('**/*', r => {
        const u = new URL(r.request().url()), p = u.pathname;
        if (u.origin !== origin) return r.abort();
        if (!['GET', 'HEAD'].includes(r.request().method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
        const f = path.resolve(root, p.slice(prefix.length) || 'index.html');
        if (p.startsWith(prefix) && f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
        return r.fulfill({ json: p.endsWith('/v1/setup') ? { first_run: false } : { sessions: [], agents: [], apps: [], connected: false } });
      });
      const pg = await ctx.newPage(), errors = []; pg.on('pageerror', e => errors.push(e.message));
      const shot = n => (out ? pg.screenshot({ path: path.join(out, `download-progress-${skin}-${n}.png`) }) : null);
      const set = (id, name, got, status) => pg.evaluate(([id, name, got, status]) => {
        const rest = window.__dlItems.filter(i => i.id !== id), old = window.__dlItems.find(i => i.id === id);
        window.__dlItems = [{ id, name, mime: '', size: 172e6, got, status, started: old?.started || Date.now(), finished: status === 'done' || status === 'failed' ? Date.now() : 0 }, ...rest];
      }, [id, name, got, status]);
      const push = (type, id) => pg.evaluate(([t, i]) => window.__dlPush(t, i), [type, id]);
      const banner = () => pg.evaluate(() => [...document.querySelectorAll('.wdl-banner.on')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
      const until = async (what, ok, ms = 4000) => { const end = Date.now() + ms; let b; do { b = await banner(); if (ok(b)) return b; await pg.waitForTimeout(100); } while (Date.now() < end); assert.fail(`${skin}: ${what}; the banner says ${JSON.stringify(b)}`); };
      await pg.goto(origin + prefix + (phone ? '' : 'desktop.html'));
      await pg.waitForFunction(() => window.WosDownloads?.available?.() && (window.__wos || window.__wux));
      await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await pg.waitForTimeout(800);

      // 1. It shows at the start, and the number moves.
      await set('21', NAME, 0, 'pending'); await push('start', '21');
      const t0 = Date.now(); await until('a started download is announced', b => b.includes(NAME) && /Downloading|Starting/.test(b)); const ms = Date.now() - t0;
      await set('21', NAME, 64e6, 'running'); await until('the number is live', b => b.includes('37%')); await shot('running');
      // 2. A tap opens the sheet, live too; closing it brings the banner back.
      await pg.locator('.wdl-banner.on .wdl-main').click();
      await set('21', NAME, 86e6, 'running');
      await pg.waitForFunction(() => /Downloading… 50%/.test(document.querySelector('.wdl-sheet.on .wdl-row')?.innerText || ''), null, { timeout: 4000 });
      assert.equal(await banner(), '', `${skin}: no banner over the sheet`); await shot('sheet');
      await pg.evaluate(() => window.WosDownloads.back()); await until('it is back after the sheet', b => b.includes('50%'));
      // 3. Done: the finished banner takes its place once, even when the number reached the page before the event.
      await set('21', NAME, 172e6, 'done'); await until('Downloaded · Open', b => /Downloaded/.test(b) && /Open/.test(b) && !/Downloading/.test(b)); await push('done', '21');
      await pg.waitForTimeout(300); assert.equal(await pg.locator('.wdl-banner.on').count(), 1); await shot('done');
      await until('the finished banner leaves by itself', b => b === '', 8000);
      // 4. A long name never pushes the number out of view. Hide puts it away; the finish is still announced.
      await set('22', LONG, 20e6, 'running'); await push('start', '22'); await until('a long name', b => b.includes('11%'));
      const fit = await pg.evaluate(() => { const b = document.querySelector('.wdl-banner.on'), n = b.querySelector('.wdl-pct').getBoundingClientRect(), t = b.querySelector('.wdl-tx').getBoundingClientRect(); return n.width > 10 && n.right <= t.right + 1; });
      assert.ok(fit, `${skin}: the number stays in view beside a long name`); await shot('long-name');
      await pg.locator('.wdl-banner.on .wdl-hide').click(); await pg.waitForTimeout(2200);
      assert.equal(await banner(), '', `${skin}: hidden stays hidden`);
      await set('22', LONG, 172e6, 'done'); await push('done', '22'); await until('a hidden download still says it finished', b => /Downloaded/.test(b));
      await pg.evaluate(() => { window.__dlItems = []; }); await until('gone', b => b === '', 8000);
      // 5. A refused start, and a download cut off half-way, say so.
      for (const [id, name, event] of [['23', 'Refused.zip', true], ['24', 'Cut off.zip', false]]) {
        if (!event) { await set(id, name, 9e6, 'running'); await push('start', id); await until('running', b => b.includes(name)); }
        await set(id, name, 0, 'failed'); if (event) await push('failed', id);
        await pg.waitForFunction(n => document.body.innerText.includes(`Couldn’t download ${n}`), name, { timeout: 4000 });
        assert.equal(await banner(), '', `${skin}: no running banner for a failed download`);
        if (event) await shot('failed');
      }
      // 6. The finished banner never holds the place: after a failed Open a new download shows at once, and its end again.
      await set('25', 'Small.bin', 172e6, 'done'); await push('done', '25'); await until('finished', b => /Downloaded.*Small/.test(b));
      await pg.locator('.wdl-banner.on .wdl-open').click();
      await pg.waitForFunction(() => document.body.innerText.includes('No app can open this file'), null, { timeout: 4000 }); await shot('open-failed');
      await set('26', NAME, 17.2e6, 'running'); await push('start', '26');
      await until('a new download after a failed Open', b => b.includes(NAME) && b.includes('10%') && !/Downloaded/.test(b), 1500); await shot('after-failed-open');
      // 7. Two at once: the newest shows; its end is said, leaves by itself (also after a failed Open) and the other one is back.
      await set('27', 'Second.zip', 86e6, 'running'); await push('start', '27'); await until('the newest of two', b => b.includes('Second.zip') && b.includes('50%'));
      await set('27', 'Second.zip', 172e6, 'done'); await push('done', '27'); await until('its end', b => /Downloaded.*Second/.test(b) && !b.includes(NAME));
      await pg.locator('.wdl-banner.on .wdl-open').click(); await until('the other one is back by itself', b => b.includes(NAME) && !/Downloaded/.test(b), 9000);
      await set('26', NAME, 172e6, 'done'); await push('done', '26'); await until('the last end', b => /Downloaded/.test(b) && b.includes(NAME));
      await until('nothing stays', b => b === '', 8000);
      assert.deepEqual(await pg.evaluate(() => window.__dlCalls), ['open:25', 'open:27'], `${skin}: nothing was cancelled or removed`);
      assert.deepEqual(errors, []); assert.equal(await pg.evaluate(() => document.documentElement.dataset.shell), shell);
      console.log(`ok ${skin}: announced ${ms} ms after the start`);
      await ctx.close();
    }
  } catch (e) { console.error('FAIL ' + e.message); process.exitCode = 1; } finally { await browser.close(); }
})();
