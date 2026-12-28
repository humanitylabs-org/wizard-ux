'use strict';
// The interface's update notice is one slim line that covers no app (wizard-ux issue 3301), in a real browser on a disposable
// synthetic box: the real shell, two synthetic apps on the real core/app-client.js, every write refused. Phone (390 and 360 px),
// desktop wide (1440) and narrow (900). Notes is on screen and holds unsaved work while a new build waits.
// Every button and line must be readable in every skin (contrast measured on the pixels drawn), in every state.
// Usage: QA_PLAYWRIGHT=<module> [QA_SKINS=nebula,grove (all: every skin)] [QA_ONLY=phone390] [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-update-notice-slim.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://update-notice-3301.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'update-notice-slim-evidence');
const SKINS = process.env.QA_SKINS === 'all' ? ['nebula', 'grove', 'tide', 'ember', 'signal', 'novairecito', 'sepia', 'obsidian', 'obsidian-light', 'landscapes', 'landscapes-light'] : (process.env.QA_SKINS || 'nebula,obsidian,obsidian-light').split(',');
const WINDOWS = { phone390: [390, 844], phone360: [360, 740], desktop1440: [1440, 900], desktop900: [900, 800] };
const ONLY = Object.keys(WINDOWS).filter(w => !process.env.QA_ONLY || process.env.QA_ONLY.split(',').includes(w));
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const report = { origin, web, shells: {} };
const APPS = [{ id: 'wisdom', name: 'Wisdom', url: '/wisdom/', source: 'apps.json', kind: 'wizard' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', kind: 'wizard' }];
const appPage = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><h1 style="padding:16px;margin:0">${name}</h1><textarea id="draft" style="margin:16px">A draft only ${name} holds</textarea><script src="${prefix}core/app-client.js"></script></body>`;
let version = 'abc0001';

async function run(browser, win, SKIN) {
  const [width, height] = WINDOWS[win], shell = win.replace(/\d+/, ''), tag = `${win}-${SKIN}`, entry = { errors: [], refused: [], steps: {} };
  report.shells[tag] = entry;
  const phone = shell === 'phone';
  const context = await browser.newContext(phone
    ? { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width, height }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, shell, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: {}, skin: SKIN, shell, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(a => p.startsWith(a.url));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: appPage(app.name) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'ux-version.txt') return r.fulfill({ status: 200, contentType: 'text/plain', body: version + '\n' });
      if (p === prefix + 'ux-changes.json') return version === 'abc0003' ? r.fulfill({ json: { updates: [{ before: 'abc0001', changes: [{ thread: 't1', title: 'First change' }, { thread: 't2', title: 'Second change' }] }] } }) : r.fulfill({ status: 404, body: '' });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(a => ({ ...a, repo: 'humanitylabs-org/' + a.id })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    version = 'abc0001';
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html?shell=desktop'));
    await page.waitForFunction(phone => (phone ? window.__wos : window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizWebUpdate, phone);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(() => window.WizCore.appsLoaded?.());
    const open = async id => { await page.evaluate(id => window.WizOpenApp(id), id); await nap(1500); };
    await open('notes');
    await page.waitForFunction(() => window.WizAppServices.inspect().some(f => f.appId === 'notes' && f.ready), null, { timeout: 15000 });
    const notes = page.frames().find(f => f.url().startsWith(origin + '/notes/'));
    const hold = reason => notes.evaluate(reason => { window.h = window.WizardApp.update.hold(reason); return true; }, reason);
    const shot = name => page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
    // The words of each button and line against what is drawn behind them, from a screenshot: best contrast in the box.
    const readable = async what => {
      if (!phone) { await page.mouse.move(5, height - 5); await nap(200); }   // no tooltip or hover over the words
      const parts = await page.evaluate(() => [...document.querySelectorAll('#dvWeb button:not(.dv-wr), #dvWeb .dv-wr b, #dvWeb .dv-um, #dvWeb .wos-reload-reason')].map(n => {
        const g = document.createRange(); g.selectNodeContents(n); const b = g.getBoundingClientRect(), o = n.getBoundingClientRect();
        return { t: n.textContent.trim(), x: Math.max(b.x, o.x), y: Math.max(b.y, o.y), width: Math.min(b.width, o.width), height: Math.min(b.height, o.height) };
      }).filter(b => b.width > 2 && b.height > 2));
      assert.ok(parts.length, what + ': something to read'); const seen = {};
      for (const { t, ...clip } of parts) {
        const png = (await page.screenshot({ clip })).toString('base64');
        seen[t] = await page.evaluate(async png => {
          const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
          const d = x.getImageData(0, 0, c.width, c.height).data, L = [];
          for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); L.push(.2126 * r + .7152 * g + .0722 * b); }
          L.sort((a, b) => a - b); const mid = L[L.length >> 1], k = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
          return +Math.max(k(L[0], mid), k(L[L.length - 1], mid)).toFixed(1);
        }, png);
      }
      (entry.steps.contrast ||= {})[what] = seen;
      for (const [t, v] of Object.entries(seen)) assert.ok(v >= (t === '×' ? 3 : 4.5), `${what}: "${t}" is readable (${v}:1)`);
    };
    // Notes is the app on screen and holds unsaved work; the other app is behind it.
    await open('wisdom'); await open('notes');
    const top = () => page.evaluate(() => { const f = [...document.querySelectorAll('iframe')].find(f => f.src.includes('/notes/') && f.getClientRects().length); return Math.round(f.getBoundingClientRect().top + parseFloat(getComputedStyle(f).paddingTop || 0)); });
    if (phone) await page.evaluate(() => document.documentElement.style.setProperty('--nat-t', '24px'));   // Android's status bar
    await nap(400); const before = entry.steps.topBefore = await top();
    await shot('0-before');
    await hold('Draft');
    await page.evaluate(() => window.WizWebUpdate.check(true)); version = 'abc0002';
    await page.evaluate(() => window.WizWebUpdate.check(true)); await nap(600);
    const look = () => page.evaluate(() => {
      const el = document.getElementById('dvWeb'); if (!el) return null;
      const box = n => { const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.right), b: Math.round(b.bottom), h: Math.round(b.height) }; };
      const d = el.querySelector('.wos-reload-detail');
      return { ...box(el), text: el.querySelector('.dv-um').textContent, reason: el.querySelector('.wos-reload-reason')?.textContent || '', detail: d ? box(d) : null,
        buttons: [...el.querySelectorAll('button')].map(b => ({ t: b.textContent.trim(), ...box(b), hit: (() => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })() })) };
    });
    const fits = (m, what) => { const vw = page.viewportSize().width; for (const b of m.buttons) assert.ok(b.hit && b.x >= 0 && b.r <= vw, what + ': ' + b.t + ' is in reach ' + JSON.stringify(b)); };
    const names = m => m.buttons.map(b => b.t);
    // 1. One slim line, nothing covered.
    const A = entry.steps.slim = await look(); await shot('1-slim');
    assert.equal(A.text, 'Update ready'); assert.deepEqual(names(A), ['Update', '×']); assert.equal(A.reason, ''); fits(A, 'slim');
    assert.ok(A.h <= 36, 'one row high ' + JSON.stringify(A));
    entry.steps.topSlim = await top();
    assert.ok(A.b <= entry.steps.topSlim, 'no app content covered: notice ends ' + A.b + ', Notes starts ' + entry.steps.topSlim);
    if (phone) assert.ok(A.y >= 24, 'below the status bar'); else assert.equal(entry.steps.topSlim, before, 'desktop: nothing moves');
    await readable('slim');
    // 2. The tap: one short line and the choices; no Open Notes.
    await page.locator('#dvWeb [data-web="go"]').click(); await nap(500);
    const B = entry.steps.asked = await look(); await shot('2-asked');
    assert.equal(B.reason, 'Notes has unsaved work.'); assert.deepEqual(names(B), ['Update', '×', 'Once saved', 'Update anyway']); fits(B, 'asked');
    if (phone) assert.ok(B.b <= await top(), 'the reason covers no app content either');
    assert.equal(await page.locator('.toast.show').count(), 0, 'no second pop-up');
    await readable('asked');
    // 3. Once saved: one line, updates by itself after the save (cancelled here, then × hides it until the next build).
    await page.locator('[data-web-rescue="wait"]').click(); await nap(400);
    const C = entry.steps.armed = await look(); await shot('3-once-saved');
    assert.equal(C.text, 'Updates once saved'); assert.deepEqual(names(C), ['Cancel']); assert.ok(C.h <= 36); fits(C, 'armed'); await readable('armed');
    await page.locator('#dvWeb [data-web="go"]').click(); await nap(300);
    await page.locator('#dvWeb [data-web="go"]').click(); await nap(300); assert.ok((await look()).reason, 'open again after the cancel');
    await page.locator('#dvWeb [data-web="x"]').click(); await nap(400);
    assert.equal(await look(), null, '× hides it'); assert.equal(await top(), before, 'the room is given back');
    await page.evaluate(() => window.WizWebUpdate.check(true)); await nap(1300); assert.equal(await look(), null, 'still hidden for the same build');
    version = 'abc0003'; await page.evaluate(() => window.WizWebUpdate.check(true)); await nap(500);
    const D = entry.steps.next = await look(); assert.ok(D && !D.reason && D.h <= 36, 'the next build shows again, as one line ' + JSON.stringify(D));
    // Details: the changes in this update, each readable.
    await page.locator('#dvWeb [data-web="list"]').click(); await nap(300); await shot('4-details'); await readable('details');
    await page.locator('#dvWeb [data-web="list"]').click();
    // Another app in front: Open Notes is offered, readable, and goes once Notes is in front.
    await open('wisdom'); await page.locator('#dvWeb [data-web="go"]').click(); await nap(500); await shot('5-open'); await readable('open');
    assert.ok(names(await look()).includes('Open Notes'), 'Notes is behind: Open Notes');
    await page.locator('[data-web-rescue="open"]').click(); await nap(1500); assert.ok(!names(await look()).includes('Open Notes'));
    // 4. Update anyway: the page reloads past the hold, with no second question from the browser.
    await notes.evaluate(() => { addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = 'x'; }); }); await notes.locator('#draft').click();
    let asked = 0; page.on('dialog', d => { asked++; d.accept().catch(() => {}); });
    if (!await page.locator('[data-web-rescue="anyway"]').count()) await page.locator('#dvWeb [data-web="go"]').click(); await nap(400);
    const nav = page.waitForNavigation({ timeout: 10000 }).then(() => true, () => false);
    await page.locator('[data-web-rescue="anyway"]').click();
    assert.ok(entry.steps.reloaded = await nav, 'Update anyway updates'); assert.equal(asked, 0, 'no browser prompt');
    assert.deepEqual(entry.errors, [], 'no page errors');
    entry.ok = true;
  } catch (e) { entry.ok = false; entry.error = String(e.stack || e); }
  finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { for (const skin of SKINS) for (const w of ONLY) await run(browser, w, skin); }
  finally {
    await browser.close();
    report.ok = Object.values(report.shells).every(s => s.ok);
    fs.writeFileSync(path.join(out, `report.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ok: report.ok, shells: Object.fromEntries(Object.entries(report.shells).map(([k, v]) => [k, { ok: v.ok, error: v.error?.split('\n')[0], contrast: v.steps.contrast }])), out }, null, 1));
    process.exit(report.ok ? 0 : 1);
  }
})();
