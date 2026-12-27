'use strict';
// wizard-ux#2635: the phone orb wears the lit bar tile's icon, from the same resolver (core/phone-bar.js orbIcon); the
// unit test is tests/phone-orb-bar-icon.test.mjs.
// Browser regression (read-only synthetic origin): at 320, 393 and 412 px in two skins, tap Home -> AI chats ->
// Messages -> two apps -> Apps; right after each switch, in the same task (before the next frame is painted), the orb
// shows the same icon as the lit tile (every tile, Home, AI chats and an empty Apps included). Rapid switching and a switch during
// a recording leave the icon of the item active at the end. Then with Reader pinned beside Apps: a plain page opened from a
// link (no app, titled like a task board) leaves the Apps tile plain, and the orb wears that same Apps grid.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_SKINS=nebula,obsidian] [QA_WIDTHS=320,393,412] node tests/qa-phone-orb-bar-icon.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-phone-orb-bar-icon'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian').split(','), WIDTHS = (process.env.QA_WIDTHS || '320,393,412').split(',').map(Number);
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
// Messenger (the Messages slot), Notes (a designed sigil), Plain (no custom icon: the fallback), Airlock (a store logo)
const apps = [{ id: 'messenger', name: 'Messenger', provides: ['messaging'] }, { id: 'notes', name: 'Notes' }, { id: 'plainq', name: 'Plain' }, { id: 'airlock', name: 'Airlock' }, { id: 'reader', name: 'Reader' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const logos = { airlock: '0123456789abcdef' };
const cross = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="#4ccca3" d="M48 16h32v32h32v32H80v32H48V80H16V48h32z"/></svg>';
const writes = []; const sealedNow = true; // boxes run the browser boundary on (sealed app frames)
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') { writes.push(req.method + ' ' + p); return send({ error: 'read-only fixture' }, 'application/json', 405); }
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Orb regression' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p.endsWith('/wizard/v1/app-logos')) return send({ logos });
  if (p.includes('/store-data/app-logo/')) { const id = p.split('/').pop(); return id === 'airlock' ? send(fs.readFileSync(path.join(ROOT, 'tests/fixtures/orb-white-airlock.jpg')), 'image/jpeg') : send(cross, 'image/svg+xml'); }
  if (p.startsWith('/fixture-app/') || p.startsWith('/project-board/')) return send('<!doctype html><html><title>Synthetic app</title><body style="background:#14141b;color:white;font:20px system-ui">Synthetic app · no owner data</body></html>', 'text/html');
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send({ provider: 'qa', providers: [{ slug: 'qa', authenticated: true }] });
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (p.endsWith('/config')) return send({ settings: { agent: { name: 'Orb regression' } } });
    if (/\/agents\/?$/.test(p)) return send({ agents: [] });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({ apps: [], agents: [], items: [], entries: [], sessions: [], settings: {}, ok: true });
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    let body = fs.readFileSync(file);
    // the box's nginx writes the shell-only token into the page when the boundary is on
    if (sealedNow && /(index|desktop)\.html$/.test(file)) body = String(body).replace('name="wizard-shell-token" content="off"', `name="wizard-shell-token" content="${'ab'.repeat(32)}"`);
    return send(body, MIME[path.extname(file)] || 'application/octet-stream');
  } catch { return send({}, 'application/json', 404); }
});

// In the page: the lit tile and the orb's icon, reduced to what the eye compares ('' = the mic).
const pair = () => {
  const on = document.querySelector('#dock .sec-tile.on'), o = document.getElementById('orbApp');
  const id = el => {
    if (!el) return '';
    const p = el.querySelector('[data-pbf] path'); if (p) return 'shape:' + [...el.querySelectorAll('[data-pbf] path, [data-pbf] rect')].map(x => x.getAttribute('d') || x.outerHTML).join('|');
    const g = el.querySelector('.sgi:not(.sg-orb-raster)'); if (g) return 'sigil:' + [...g.classList].filter(c => c.startsWith('sg-')).join(' ');
    if (el.querySelector('.sglogo, .sg-orb-raster')) return 'logo';
    return '';
  };
  const g = o?.querySelector('[data-orb-glyph]'), r = g?.getBoundingClientRect();
  let micShown = false; if (o && !o.innerHTML.trim()) { const a = getComputedStyle(o, '::after'); micShown = a.content !== 'none' && a.display !== 'none'; }
  return { lit: on?.dataset.sec || '', bar: id(on?.querySelector('.dsg')), orb: o && o.innerHTML.trim() ? id(o) : 'mic', orbApp: o?.dataset.orbApp || '', size: r ? Math.round(r.width) : 0, micShown };
};
// what the orb must show for a lit tile: the tile's own icon, every tile (Home and AI chats too: James chose it, 9 Dec
// 2026; a store logo: whitened)
const want = p => p.bar;
const ok = p => (want(p) === 'mic' ? p.orb === 'mic' && p.micShown : p.orb === want(p) || (p.bar === 'logo' && (p.orb === 'logo' || p.orb === 'sigil:sg-apps'))) && (p.orb === 'mic' || p.size >= 12);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); const report = { cases: [], errors: [], failures: [] };
  try {
    for (const skin of SKINS) for (const w of WIDTHS) {
      const tag = skin + '-' + w;
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin, logos }) => {
          if (window !== top) return;
          window.WizardOSNative = { usuals: () => JSON.stringify([]) };
          for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
          localStorage.setItem('wos.skin.composition.v1', JSON.stringify({ version: 1, extends: skin, layout: 'classic' }));
          localStorage.setItem('wux.applogos.v1', JSON.stringify(Object.fromEntries(Object.entries(logos).map(([id, h]) => [id, '/wizard-os-home/store-data/app-logo/' + id + '?v=' + h]))));
        }, { skin, logos });
        const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/?shell=phone', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('mobile').APP?.plainq && window.WizSigil && window.WosSkin && document.querySelector('#dock .sec-tile'));
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(600);
        // Every frame, just before it is painted, the orb must agree with the lit tile (a requestAnimationFrame watch;
        // the orb hidden by a live take is skipped): a frame showing the old icon beside the new tile is a failure.
        await page.evaluate(([pairSrc, okSrc, wantSrc]) => {
          const pairF = (0, eval)('(' + pairSrc + ')'), okF = (0, eval)('(' + okSrc + ')'), wantF = (0, eval)('(' + wantSrc + ')');
          window.wantF = wantF; window.__frames = 0; window.__stale = [];
          const watch = () => { requestAnimationFrame(watch); window.__frames++; if (!['listen', 'paused', 'command'].includes(document.querySelector('.device')?.dataset.voice)) { const p = pairF(); if (!okF(p)) window.__stale.push({ ...p, step: window.__step || '' }); } };
          requestAnimationFrame(watch);
        }, [String(pair), String(ok).replaceAll('want(', 'window.wantF('), String(want)]);
        // `act` runs in the page; the step waits until the tile it picks is lit, then reads the orb beside it
        const step = async (name, act, expect) => {
          await page.evaluate(([act, name]) => { window.__step = name; (0, eval)('(' + act + ')')(); }, [String(act), name]);
          await page.waitForFunction(n => document.querySelector('#dock .sec-tile.on')?.dataset.sec === n, expect).catch(() => {});
          await page.waitForTimeout(450);
          const p = await page.evaluate(pair);
          const good = ok(p) && p.lit === expect;
          const row = { tag, step: name, ...p, want: want(p), ok: good }; report.cases.push(row); if (!good) report.failures.push(row);
          await page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
        };
        const tap = n => `() => document.querySelector('#dock .sec-tile[data-sec="${n}"]').click()`;
        const open = id => `() => window.__wos.openApp(window.WizCore.apps('mobile').APP['${id}'])`;
        await step('home', '() => {}', 'home');
        await step('ai-chats', tap('chats'), 'chats');
        await step('messages', tap('slot'), 'slot');
        // no app yet: the Apps tile opens its menu over Messages and is the lit one; the orb wears the Apps grid
        await step('apps-empty', tap('apps'), 'apps');
        await step('apps-menu-closed', tap('apps'), 'slot');
        await step('app-notes', open('notes'), 'apps');
        await step('app-plain', open('plainq'), 'apps');
        await step('app-airlock', open('airlock'), 'apps');
        await step('messages-again', tap('slot'), 'slot');
        await step('apps', tap('apps'), 'apps');
        await step('home-again', tap('home'), 'home');
        // rapid: four taps in one task, the orb shows the last one's icon
        await step('rapid', `() => { for (const n of ['slot', 'apps', 'chats', 'slot', 'apps', 'slot']) document.querySelector('#dock .sec-tile[data-sec="' + n + '"]').click(); }`, 'slot');
        // a recording on Messages, a switch to the app in Apps meanwhile; when it ends the orb shows that app
        await page.evaluate(() => { const d = document.querySelector('.device'); d.dataset.qaWas = d.dataset.voice || ''; d.dataset.voice = 'listen'; });
        await page.evaluate(() => document.querySelector('#dock .sec-tile[data-sec="apps"]').click());
        await step('after-recording', `() => { const d = document.querySelector('.device'); if (d.dataset.qaWas) d.dataset.voice = d.dataset.qaWas; else delete d.dataset.voice; delete d.dataset.qaWas; }`, 'apps');
        // Reader pinned in the other app slot; a link to a page that is no installed app opens in Apps: the tile stays the
        // plain Apps grid, and so does the orb (it guessed a Projects icon from the page's title), through every way back
        await step('reader-pinned', `() => window.WizCore.phoneSections.pin('reader')`, 'slot');
        const grid = async (name, act) => { await step(name, act, 'apps'); const row = report.cases.at(-1); if (row.ok && !/^shape:<rect/.test(row.orb)) { row.ok = false; report.failures.push(row); } };
        await grid('page-in-apps', `() => window.__wos.openLinkDesk('/project-board/42')`);
        await grid('page-menu-open', tap('apps'));
        await grid('page-menu-closed', tap('apps'));
        await step('page-to-reader', tap('slot'), 'slot');
        await grid('page-back', tap('apps'));
        await step('page-to-notes', open('notes'), 'apps');
        await grid('page-from-notes', `() => window.WizCore.phoneSections.flip()`);
        await page.evaluate(() => { const d = document.querySelector('.device'); d.dataset.qaWas = d.dataset.voice || ''; d.dataset.voice = 'listen'; });
        await grid('page-after-recording', `() => { const d = document.querySelector('.device'); if (d.dataset.qaWas) d.dataset.voice = d.dataset.qaWas; else delete d.dataset.voice; delete d.dataset.qaWas; }`);
        const watch = await page.evaluate(() => ({ frames: window.__frames, stale: window.__stale.slice(0, 5), staleCount: window.__stale.length }));
        report.cases.push({ tag, step: 'every-frame', lit: '', bar: `${watch.frames} frames`, orb: `${watch.staleCount} stale`, ok: !watch.staleCount && watch.frames > 30 });
        if (watch.staleCount || watch.frames <= 30) report.failures.push({ tag, step: 'every-frame', ...watch });
      } catch (e) { report.failures.push({ tag, error: e.stack }); } finally { await ctx.close(); }
    }
  } catch (e) { report.failures.push({ error: e.stack }); }
  finally { fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2)); await browser.close(); server.close(); }
  console.log(JSON.stringify({ steps: report.cases.map(c => `${c.tag}/${c.step}: lit ${c.lit} bar ${c.bar.slice(0, 40)} orb ${c.orb.slice(0, 40)}${c.ok ? '' : ' FAIL'}`), errors: report.errors.slice(0, 5), failures: report.failures.length }, null, 1));
  if (report.failures.length) { console.log(JSON.stringify(report.failures.filter(f => f.error), null, 1)); process.exitCode = 1; }
})();
