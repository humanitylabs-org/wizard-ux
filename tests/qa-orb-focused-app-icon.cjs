'use strict';
// James, 8 Dec 2026 (wizard-ux#2580): the focused app's icon in the orb's centre; the guarded unit test is in
// tests/our-skins-pill-dock.test.mjs.
// Browser regression (read-only synthetic origin): on the phone and the desktop, in two skins, open an app and the
// orb's centre shows that app's white glyph; open another app and it changes; go Home and it is the lit Home tile's
// icon on phone (mic on desktop, wizard-ux issue 2642).
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_SKINS=nebula,obsidian] [QA_SHELLS=phone,desktop] node tests/qa-orb-focused-app-icon.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-orb-focused-app'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian').split(','), SHELLS = (process.env.QA_SHELLS || 'phone,desktop,session').split(',');
// boxes run the browser boundary on (sealed app frames); the desktop also at 900 px, where the orb sits in the app bar
const SEALED = (process.env.QA_SEALED || 'on').split(',').map(x => x === 'on'), DESK_W = (process.env.QA_DESK_W || '1440,900').split(',').map(Number);
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'airlock', name: 'Airlock' }, { id: 'orb-cross', name: 'Cross app' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const logos = Object.fromEntries(apps.map(a => [a.id, '0123456789abcdef']));
const cross = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="#4ccca3" d="M48 16h32v32h32v32H80v32H48V80H16V48h32z"/></svg>';
const writes = []; let sealedNow = false;
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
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

// What the orb's centre shows to the eye: 'mic', 'app:<id>' (a white glyph naming that app), 'rest:<home|chats>'
// (the lit tile's own shape, wizard-ux issue 2642, on for everyone), 'none' or 'both'.
const centre = shell => {
  const host = document.querySelector(shell === 'phone' ? '#orbApp' : shell === 'session' ? '#singleApp > .wapp-orb > .wapp-orb-app' : '.aad-mic');
  if (!host) return { shows: 'none', why: 'no host' };
  const seen = e => { for (let n = e; n && n !== document.documentElement; n = n.parentElement) { const c = getComputedStyle(n); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < .05) return false; } return true; };
  const glyph = host.querySelector('[data-orb-glyph]');
  const r = glyph?.getBoundingClientRect();
  const appOn = !!glyph && seen(glyph) && r.width > 8 && r.height > 8;
  const after = getComputedStyle(host, '::after');
  const micOn = seen(host) && ((after.content && after.content !== 'none' && after.display !== 'none' && !appOn) || !!host.querySelector(':scope > svg') && seen(host.querySelector(':scope > svg')));
  const id = host.dataset.orbApp || '', rest = host.dataset.orbRest || '';
  const shows = appOn && micOn ? 'both' : appOn && id ? 'app:' + id : appOn && rest ? 'rest:' + rest : micOn ? 'mic' : 'none';
  let white = null;
  if (appOn) { const c = getComputedStyle(glyph); white = glyph.tagName === 'IMG' || glyph.classList.contains('sglogo') || c.backgroundColor === 'rgb(255, 255, 255)' || c.fill === 'rgb(255, 255, 255)' || glyph.querySelector('[fill="white"]'); }
  return { shows, white, size: r ? Math.round(r.width) : 0 };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); const report = { cases: [], errors: [], failures: [] };
  try {
    const runs = [];
    for (const shell of SHELLS) for (const skin of SKINS) for (const sealed of SEALED) for (const w of shell === 'desktop' ? DESK_W : [412]) runs.push([shell, skin, sealed, w]);
    for (const [shell, skin, sealed, w] of runs) {
      sealedNow = sealed; const tag = skin + (sealed ? '' : '-open') + (shell === 'desktop' && w !== 1440 ? '-' + w : '');
      const mobile = shell !== 'desktop';
      const ctx = await browser.newContext({ viewport: mobile ? { width: 412, height: 892 } : { width: w, height: 900 }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', ...(mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' } : {}) });
      const steps = [];
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ shell, skin, logos }) => {
          if (shell !== 'desktop') window.WizardOSNative = { usuals: () => JSON.stringify([]) };
          for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v === 'session' ? 'phone' : v);
          localStorage.setItem('wos.skin.composition.v1', JSON.stringify({ version: 1, extends: skin, layout: shell === 'desktop' ? 'ai-apps' : 'classic' }));
          localStorage.setItem('wux.applogos.v1', JSON.stringify(Object.fromEntries(Object.entries(logos).map(([id, h]) => [id, '/wizard-os-home/store-data/app-logo/' + id + '?v=' + h]))));
        }, { shell, skin, logos });
        const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ shell, tag, error: e.message }); });
        const look = async (step, want) => {
          let got;
          const t0 = Date.now();
          while (Date.now() - t0 < 4000) { got = await page.evaluate(centre, shell); if (got.shows === want && got.white !== false) break; await page.waitForTimeout(100); }
          const file = [shell, tag, step].join('-') + '.png'; await page.screenshot({ path: path.join(OUT, file) });
          const row = { shell, skin: tag, step, want, ...got, ms: Date.now() - t0, screenshot: file }; steps.push(row);
          if (got.shows !== want || got.white === false) report.failures.push(row);
        };
        if (shell === 'session') {
          // an app opened from its own home-screen icon: the in-app orb wears that app's icon at rest
          for (const app of apps) {
            await page.goto(origin + '/wizard-os-home/index.html?app-session=' + app.id, { waitUntil: 'commit' });
            await page.waitForSelector('#singleApp > .wapp-orb', { timeout: 30000 });
            await look('session-' + app.id, 'app:' + app.id);
          }
          // recording: the icon gives way to the live orb (the state syncAppOrb writes while a take runs)
          await page.evaluate(() => { document.querySelector('#singleApp > .wapp-orb').dataset.state = 'listen'; });
          await look('session-listening', 'none');
          continue;
        }
        await page.goto(origin + '/wizard-os-home/' + (shell === 'desktop' ? 'desktop.html' : '') + '?shell=' + shell, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(shell => document.documentElement.dataset.shell === shell && window.WizConfig?.live && window.WizCore?.apps?.(shell === 'phone' ? 'mobile' : 'desktop').APP?.airlock && window.WizSigil && window.WosSkin, shell);
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(600);
        await look('home', shell === 'phone' ? 'rest:home' : 'mic');
        for (const app of apps) {
          await page.evaluate(([shell, id]) => shell === 'phone' ? window.__wos.openApp(window.WizCore.apps('mobile').APP[id]) : window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), [shell, app.id]);
          await page.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url) && f.getClientRects().length), app.url);
          await look('open-' + app.id, 'app:' + app.id);
        }
        // recording: the icon gives way to the live orb (the marks the shells set while a take runs)
        const live = on => page.evaluate(([shell, on]) => { const el = shell === 'phone' ? document.querySelector('.device') : document.querySelector('.aad-orb'), k = shell === 'phone' ? 'voice' : 'mode'; if (on) { el.dataset.qaWas = el.dataset[k] || ''; el.dataset[k] = 'listen'; } else { if (el.dataset.qaWas) el.dataset[k] = el.dataset.qaWas; else delete el.dataset[k]; delete el.dataset.qaWas; } }, [shell, on]);
        await live(true); await page.waitForTimeout(250); await look('listening', 'none'); await live(false);
        if (shell === 'phone') {
          // a chat hosted over the app (its own chats): the take goes to that chat, so the mic
          await page.evaluate(() => { const d = window.__wos.desks[window.__wos.idx], fr = document.querySelector(`.win[data-win="${d.focus}"] iframe.appframe`); window.__wos.chats.openHosted(d.focus, fr, '__new__'); });
          await look('hosted-chat', 'mic');
          await page.evaluate(() => { const d = window.__wos.desks[window.__wos.idx]; window.__wos.chats.closeHosted?.(d.focus); });
          await look('hosted-closed', 'app:' + apps[apps.length - 1].id);
          // a chat in front (the main Chats): its lit tile is AI chats, so the orb now wears that icon (issue 2642)
          await page.evaluate(() => window.__wos.openWizardThread('__new__'));
          await look('chat', 'rest:chats');
          // the app's desk again: its icon
          await page.evaluate(id => window.__wos.goDesk(window.__wos.desks.findIndex(d => d.wins.some(w => window.__wos.wins[w]?.appId === id))), apps[0].id);
          await look('back-to-' + apps[0].id, 'app:' + apps[0].id);
        }
        // back Home: the lit Home tile's icon on phone (issue 2642), the mic again on desktop
        if (shell === 'phone') await page.evaluate(() => window.__wos.goDesk(0));
        else { await page.evaluate(() => { document.activeElement?.blur?.(); }); await page.keyboard.press('Alt+h'); }
        await look('home-again', shell === 'phone' ? 'rest:home' : 'mic');
      } catch (e) { report.failures.push({ shell, tag, error: e.stack }); } finally { report.cases.push(...steps); await ctx.close(); }
    }
  } catch (e) { report.failures.push({ error: e.stack }); }
  finally { fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2)); await browser.close(); server.close(); }
  console.log(JSON.stringify({ steps: report.cases.map(c => `${c.shell}/${c.skin}/${c.step}: ${c.shows}${c.white === false ? ' (not white)' : ''} want ${c.want}`), errors: report.errors.slice(0, 5), failures: report.failures.length }, null, 1));
  if (report.failures.length) { console.log(JSON.stringify(report.failures.filter(f => f.error), null, 1)); process.exitCode = 1; }
})();
