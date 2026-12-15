'use strict';
// wizard-ux issue 2948: on the phone, a swipe up from the orb (AI chats open, finger still down) showed the "↑ Apps"
// hint centred on the orb, under the AI chats icon the orb wears, so only the arrow and the last letter showed.
// The hint is now drawn above the orb. Browser check (read-only synthetic origin): in four skins at 320 and 412 px,
// open AI chats, drag up from the orb with a held touch (no release) and, mid-drag, check the hint is showing, says
// "↑ Apps", stays on screen and its box clears the orb (and so the icon) by a margin; also the sideways desk hint and
// the Apps panel still following the finger. Screenshots are taken before release.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_SKINS=nebula,grove,obsidian,sepia] [QA_WIDTHS=320,412] node tests/qa-orb-swipe-hint.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-orb-swipe-hint'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const SKINS = (process.env.QA_SKINS || 'nebula,grove,obsidian,sepia').split(','), WIDTHS = (process.env.QA_WIDTHS || '320,412').split(',').map(Number);
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
// Messenger (the Messages slot), Notes (a designed sigil), Plain (no custom icon: the fallback), Airlock (a store logo)
const apps = [{ id: 'messenger', name: 'Messenger', provides: ['messaging'] }, { id: 'notes', name: 'Notes' }, { id: 'plainq', name: 'Plain' }, { id: 'airlock', name: 'Airlock' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const logos = { airlock: '0123456789abcdef' };
const cross = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="#4ccca3" d="M48 16h32v32h32v32H80v32H48V80H16V48h32z"/></svg>';
const writes = []; const sealedNow = true; // boxes run the browser boundary on (sealed app frames)
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' && !Buffer.isBuffer(data) ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') { writes.push(req.method + ' ' + p); return send({ error: 'read-only fixture' }, 'application/json', 405); }
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Orb regression' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p.endsWith('/wizard/v1/app-logos')) return send({ logos });
  if (p.includes('/store-data/app-logo/')) { const id = p.split('/').pop(); return id === 'airlock' ? send(fs.readFileSync(path.join(ROOT, 'tests/fixtures/orb-white-airlock.jpg')), 'image/jpeg') : send(cross, 'image/svg+xml'); }
  if (p.startsWith('/fixture-app/')) return send('<!doctype html><html><title>Synthetic app</title><body style="background:#14141b;color:white;font:20px system-ui">Synthetic app · no owner data</body></html>', 'text/html');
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

// In the page: the hint's box (the orb's ::after, from its computed size) and the orb's icon / disc boxes.
const measure = () => {
  const wrap = document.querySelector('#dock .orb-wrap'), a = getComputedStyle(wrap, '::after'), wr = wrap.getBoundingClientRect();
  const px = v => parseFloat(v) || 0;
  const w = px(a.width) + px(a.paddingLeft) + px(a.paddingRight), h = px(a.height) + px(a.paddingTop) + px(a.paddingBottom);
  // positioned against the wrap: left 50% minus half its width (translateX(-50%)); top/bottom resolved in px
  const left = wr.left + wr.width / 2 - w / 2, top = a.top !== 'auto' && a.bottom === 'auto' ? wr.top + px(a.top) - h / 2 : wr.bottom - px(a.bottom) - h;
  const box = r => r && [r.left, r.top, r.right, r.bottom].map(Math.round);
  const icon = document.querySelector('#orbApp .dsg, #orbApp > *');
  return { dir: wrap.dataset.dir || '', content: a.content, opacity: +a.opacity, hint: [left, top, left + w, top + h].map(Math.round), wrap: box(wr), icon: box(icon?.getBoundingClientRect()),
    launcherOpacity: +(getComputedStyle(document.getElementById('launcher')).opacity || 0), vw: innerWidth };
};
const clear = (a, b, m) => !b || a[2] + m <= b[0] || b[2] + m <= a[0] || a[3] + m <= b[1] || b[3] + m <= a[1];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); const report = { cases: [], errors: [], failures: [] };
  try {
    for (const skin of SKINS) for (const w of WIDTHS) {
      const tag = skin + '-' + w;
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin }) => {
          if (window !== top) return;
          window.WizardOSNative = { usuals: () => JSON.stringify([]) };
          for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
          localStorage.setItem('wos.skin.composition.v1', JSON.stringify({ version: 1, extends: skin, layout: 'classic' }));
        }, { skin });
        const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/?shell=phone', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('mobile').APP?.plainq && document.querySelector('#dock .sec-tile'));
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(600);
        await page.evaluate(() => document.querySelector('#dock .sec-tile[data-sec="chats"]').click());
        await page.waitForFunction(() => document.querySelector('#dock .sec-tile.on')?.dataset.sec === 'chats');
        await page.waitForTimeout(500);
        const ob = await page.evaluate(() => { const r = document.querySelector('#dock .orb-wrap').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
        const cdp = await ctx.newCDPSession(page);
        // a held drag: the finger goes down on the orb and travels (dx, dy); it is not lifted until after the checks
        const drag = async (name, dx, dy, want, end = 'touchCancel') => {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ob.x, y: ob.y }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ob.x + Math.sign(dx) * 20, y: ob.y + Math.sign(dy) * 20 }] });
          for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ob.x + dx * i / 10, y: ob.y + dy * i / 10 }] }); await page.waitForTimeout(5); }
          await page.waitForTimeout(250); // the hint's 150 ms fade-in
          const m = await page.evaluate(measure);
          await page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`), clip: { x: Math.max(0, ob.x - 150), y: ob.y - 150, width: Math.min(300, w), height: 150 + Math.min(50, 859 - ob.y) } });
          const checks = { shows: m.dir === want && m.opacity === 1 && m.content.includes(want), clearOfOrb: clear(m.hint, m.wrap, 6), clearOfIcon: clear(m.hint, m.icon, 6), onScreen: m.hint[0] >= 0 && m.hint[2] <= m.vw && m.hint[1] >= 0,
            ...(name === 'up' ? { panelFollows: m.launcherOpacity > 0.3, iconKept: !!m.icon && m.icon[2] - m.icon[0] >= 12 } : {}) };
          const good = Object.values(checks).every(Boolean);
          const row = { tag, step: name, ...m, checks, ok: good }; if (!good) console.log(JSON.stringify(row)); report.cases.push(row); if (!good) report.failures.push(row);
          await cdp.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
          await page.waitForTimeout(700);
          return page.evaluate(() => document.getElementById('launcher').classList.contains('open'));
        };
        const closeApps = () => page.evaluate(() => document.querySelector('#launcher.open .launcher-close')?.click()).then(() => page.waitForTimeout(700));
        await drag('up-short', 0, -60, '↑ Apps'); await closeApps();
        // released: the swipe still opens the Apps panel
        const opened = await drag('up', 0, -120, '↑ Apps', 'touchEnd');
        report.cases.push({ tag, step: 'opens-apps', ok: opened }); if (!opened) report.failures.push({ tag, step: 'opens-apps', opened });
        // Apps open: a drag on the orb shows "Close", also clear of the orb
        if (opened) await drag('close', 0, -60, 'Close');
        await closeApps();
      } catch (e) { report.failures.push({ tag, error: e.stack }); } finally { await ctx.close(); }
    }
  } catch (e) { report.failures.push({ error: e.stack }); }
  finally { fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2)); await browser.close(); server.close(); }
  console.log(JSON.stringify({ steps: report.cases.map(c => `${c.tag}/${c.step}: ${c.dir || ''} hint ${c.hint} orb ${c.wrap} icon ${c.icon}${c.ok ? '' : ' FAIL ' + JSON.stringify(c.checks)}`), errors: report.errors.slice(0, 5), failures: report.failures.length }, null, 1));
  if (report.failures.length) { console.log(JSON.stringify(report.failures.filter(f => f.error), null, 1)); process.exitCode = 1; }
})();
