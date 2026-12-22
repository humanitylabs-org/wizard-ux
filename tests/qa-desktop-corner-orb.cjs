'use strict';
// Small corner orb on the desktop (wizard-ux issue 3038, on for everyone). Browser QA on a read-only synthetic origin:
// desktop 1440x900 and 1024x768, a dark and a light skin. Inside an app (on Home and in a chat none shows at rest since
// wizard-ux#3145: the message box's mic is the record control there) the orb is one round
// button in the bottom-right corner (16 px margin), painted no wider than 52 px glow included, above everything that
// shares the corner and covering nothing: the app's own controls, a sheet that runs to the bottom of the app (the
// Messenger "Catch me up" shape), the composer, the Chats list's buttons. A click on it starts a take; inside an app it
// wears that app's icon. QA_PHONE=1 adds the phone (390x844) and writes its orb box for a main-vs-branch compare.
// A narrow size (under 1100 px, e.g. QA_SIZES=400x860,800x900: the bottom bar, data-aad-tabs="bar") checks wizard-ux
// issue 3197 instead (James, 22 Dec 2026: "same layout as mobile, like we had it before"): the same one orb in the bar's
// centre slot (.aad-vtorb), 44 px, two tiles each side, on Home, in the chat and inside the apps, covering nothing; then
// a resize to 1440x900 (the corner orb again) and back (the centre again, no leftover gap).
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_WEB=<web>] [QA_SKINS=nebula,obsidian-light]
// [QA_SIZES=1440x900,1024x768] node tests/qa-desktop-corner-orb.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const ROOT = path.resolve(__dirname, '..'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-desktop-corner-orb');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SIZES = (process.env.QA_SIZES || '1440x900,1024x768').split(',').map(s => s.split('x').map(Number));
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'wizard-calendar', name: 'Calendar' }, { id: 'wizard-messenger', name: 'Messenger' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const now = Date.now() / 1000;
const ROW = { id: 'qa-a', title: 'Synthetic chat', runtime: 'direct', status: 'completed', updated_at: new Date(Date.now() - 36e5).toISOString(), last_active: now - 3600, message_count: 2, archived: false, preview: 'Done.' };
const MSGS = []; for (let i = 0; i < 6; i++) MSGS.push({ role: 'user', content: 'Synthetic question number ' + i + ' with enough words to wrap across the line of the chat.', timestamp: now - 3700 + i * 10 }, { role: 'assistant', content: 'Synthetic answer ' + i + '. '.repeat(1) + 'Nothing here is owner data; it only fills the transcript so it reaches the composer.', timestamp: now - 3695 + i * 10 });
// Calendar: a bottom tab bar across the app (Today at its right end). Messenger: a "Catch me up" sheet that runs to the
// bottom of the app, its Done button in the bottom-right corner (the shape the issue's screenshot shows).
const CAL = '<nav style="position:fixed;bottom:0;left:0;right:0;height:56px;display:flex;justify-content:space-around;align-items:center;background:#222"><button>Day</button><button>Week</button><button>Month</button><button id=c2>Today</button></nav>';
const MSG = '<section id=sheet style="position:fixed;left:0;right:0;bottom:0;height:70vh;background:#f4f1ff;color:#111;border-radius:16px 16px 0 0;padding:16px;box-sizing:border-box"><h2 style="margin:0 0 8px">Catch me up</h2><p>Synthetic summary · no owner data.</p><button id=c2 style="position:absolute;right:12px;bottom:12px;height:44px">Done</button></section>';
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') return send({ error: 'read-only fixture' }, 'application/json', 405);
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Corner orb' } }, capabilities: { voice: true }, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p === '/wizard/v1/ui-preferences') return send({ migrations: { 'launcher-seed-v1': true } });
  if (p === '/wizard/hermes/api/sessions') return send({ data: [ROW], sessions: [ROW], has_more: false });
  if (p === '/wizard/hermes/api/sessions/qa-a') return send({ session: ROW });
  if (p === '/wizard/hermes/api/sessions/qa-a/messages') return send({ messages: MSGS });
  if (p.startsWith('/fixture-app/')) return send('<!doctype html><html><title>Synthetic app</title><body style="margin:0;height:100vh;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px">Synthetic app · no owner data</main>' + (p.endsWith('calendar') ? CAL : MSG) + '<script>addEventListener("click",e=>{if(e.target.tagName==="BUTTON")document.title="clicked "+e.target.textContent})</script></body></html>', 'text/html');
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send(MODEL_OPTIONS);
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (p.endsWith('/config')) return send({ settings: { agent: { name: 'Corner orb' } } });
    if (/\/agents\/?$/.test(p)) return send({ agents: [] });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({});
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(file));
  } catch { return send({}, 'application/json', 404); }
});

// The orb's box, whether it shows and takes a click, and every other control or frame it would cover.
const orbNow = () => {
  const o = document.querySelector('.aad-orb'), r = o.getBoundingClientRect(), c = getComputedStyle(o);
  const shown = c.visibility !== 'hidden' && +c.opacity > .5 && r.width > 0;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2, hit = document.elementFromPoint(cx, cy);
  // the painted box (52 px at most, centred on the button) against anything a person reads or clicks
  const P = { l: cx - 26, r: cx + 26, t: cy - 26, b: cy + 26 };
  const vis = n => { const s = getComputedStyle(n); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .05 && n.getClientRects().length > 0; };
  const covered = [];
  for (const n of document.querySelectorAll('button, a[href], input, textarea, [role="button"], iframe, .ch-compose, .ch-chip, .msg .bub')) {
    if (n.closest('.aad-orb') || !vis(n)) continue;
    const b = n.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    if (!(b.right > P.l && b.left < P.r && b.bottom > P.t && b.top < P.b)) continue;
    // only what really shows there: the topmost thing under the overlap's middle (the orb itself left out) is it
    const mx = (Math.max(b.left, P.l) + Math.min(b.right, P.r)) / 2, my = (Math.max(b.top, P.t) + Math.min(b.bottom, P.b)) / 2;
    const top = document.elementsFromPoint(mx, my).find(e => !e.closest('.aad-orb'));
    if (top && (top === n || n.contains(top))) covered.push((n.tagName + '.' + String(n.className || '').split(' ')[0] + (n.id ? '#' + n.id : '')).slice(0, 60) + ` ${Math.round(b.left)},${Math.round(b.top)}-${Math.round(b.right)},${Math.round(b.bottom)}`);
  }
  // the narrow window's bar (issue 3197): its box, its centre slot and the tiles' sides
  const tabs = document.documentElement.dataset.aadTabs || '', vt = document.querySelector('.aad-vt'), slot = vt?.querySelector(':scope > .aad-vtorb');
  const box = n => { const b = n?.getBoundingClientRect(); return b && b.width && vis(n) ? { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), cx: Math.round(b.left + b.width / 2) } : null; };
  const tiles = tabs === 'bar' ? [...vt.querySelectorAll('.sec-tile')].map(box).filter(Boolean) : [];
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), shown, orbHit: !!hit?.closest?.('.aad-orb'), app: o.querySelector('.aad-mic')?.dataset.orbApp || '', covered,
    tabs, bar: tabs === 'bar' ? box(vt) : null, slot: tabs === 'bar' ? box(slot) : null, sides: [tiles.filter(t => t.r <= cx - 22).length, tiles.filter(t => t.l >= cx + 22).length], tiles: tiles.length };
};
// The painted extent (glow included) in CSS px: the pixels that change when the orb is hidden.
async function painted(page) {
  const box = await page.evaluate(() => { const r = document.querySelector('.aad-orb').getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.left - 40)), y: Math.max(0, Math.floor(r.top - 40)), width: Math.ceil(r.width + 80), height: Math.ceil(r.height + 80) }; });
  box.width = Math.min(box.width, page.viewportSize().width - box.x); box.height = Math.min(box.height, page.viewportSize().height - box.y);
  const a = await page.screenshot({ clip: box });
  await page.evaluate(() => { document.querySelector('.aad-orb').style.setProperty('visibility', 'hidden', 'important'); }); await page.waitForTimeout(80);
  const b = await page.screenshot({ clip: box });
  await page.evaluate(() => { document.querySelector('.aad-orb').style.removeProperty('visibility'); });
  const dec = buf => page.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return { width: im.width, height: im.height, data: [...x.getImageData(0, 0, im.width, im.height).data] }; }, buf.toString('base64'));
  const A = await dec(a), B = await dec(b); let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < A.height; y++) for (let x = 0; x < A.width; x++) {
    const i = (y * A.width + x) * 4, d = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]);
    if (d > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const px = A.width / box.width;
  return x1 < 0 ? null : { w: Math.round((x1 - x0 + 1) / px * 10) / 10, h: Math.round((y1 - y0 + 1) / px * 10) / 10 };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const report = { cases: [], errors: [], failures: [] };
  const fail = (row, why) => report.failures.push({ tag: row.tag, step: row.step, why });
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const skin of SKINS) for (const [w, h] of SIZES) {
      const tag = `${skin}-${w}x${h}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wux.shell': 'desktop', 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
        }, { skin });
        const page = await ctx.newPage(); page.setDefaultTimeout(15000);
        page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/desktop.html', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active && !window.WosExperience?.state.busy && document.querySelector('.ch-compose'), null, { timeout: 30000 });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('desktop').APP?.['wizard-messenger'] && window.WizSigil && window.__wux);
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(900); await page.mouse.move(w / 2, 200);
        const look = async (step, extra = {}) => {
          await page.mouse.move(w / 2, 200); await page.waitForTimeout(500);
          const o = await page.evaluate(orbNow), g = o.shown ? await painted(page) : null;
          const row = { tag, step, ...o, painted: g, ...extra };
          await page.screenshot({ path: path.join(OUT, `${tag}-${step}.png`) }); report.cases.push(row);
          if (w < 1100) {   // (issue 3197: the narrow bar's centre, every step, like the phone)
            const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
            if (o.tabs !== 'bar' || !o.bar) { fail(row, 'the narrow bar layout'); return row; }
            if (!o.shown || !o.orbHit) fail(row, 'the orb shows in the bar and takes a click');
            if (o.w !== 44 || o.h !== 44) fail(row, 'a 44 px orb');
            if (!o.slot || Math.abs(cx - o.slot.cx) > 2 || Math.abs(cx - o.bar.cx) > 2) fail(row, "in the bar's centre slot " + JSON.stringify({ cx, slot: o.slot, bar: o.bar }));
            if (cy < o.bar.t || cy > o.bar.b) fail(row, 'inside the bar');
            if (o.tiles !== 4 || o.sides[0] !== 2 || o.sides[1] !== 2) fail(row, 'two tiles each side ' + JSON.stringify(o.sides));
            if (o.covered.length) fail(row, 'covers nothing: ' + o.covered.join(' | '));
            return row;
          }
          // (wizard-ux#3145: Home and a chat, the message box in front, show no idle corner orb: its flat mic is the one
          // record control; tests/qa-desktop-listening-orb.cjs checks those)
          if (step === 'home' || step === 'chat') { if (o.shown) fail(row, 'no idle corner orb while the message box is in front'); return row; }
          if (!o.shown || !o.orbHit) fail(row, 'the orb shows and takes a click');
          if (o.w > 52 || o.h > 52 || o.w < 40) fail(row, 'a 40-52 px button');
          if (Math.abs(o.right - 16 - (o.w < 44 ? (44 - o.w) / 2 : 0)) > 4 || Math.abs(o.bottom - 16 - (o.h < 44 ? (44 - o.h) / 2 : 0)) > 4) fail(row, 'in the bottom-right corner, 16 px in');
          if (step !== 'talking' && (!g || g.w > 52.5 || g.h > 52.5)) fail(row, 'painted 52 px at most, glow included');   // (a take also lights the window's edge: not the orb)
          if (o.covered.length) fail(row, 'covers nothing: ' + o.covered.join(' | '));
          return row;
        };
        await look('home');
        await page.evaluate(() => window.__wux.openThread?.('qa-a')); await page.waitForTimeout(1200);
        await look('chat');
        for (const id of ['wizard-calendar', 'wizard-messenger']) {
          await page.evaluate(id => window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), id);
          await page.waitForFunction(id => [...document.querySelectorAll('iframe')].some(f => f.src.includes(id) && f.getClientRects().length), id);
          await page.waitForTimeout(1500);
          // the app's corner control still takes a click
          const fr = page.frames().find(f => f.url().includes(id)), b = await fr.locator('#c2').boundingBox();
          await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(150);
          const row = await look(id === 'wizard-messenger' ? 'messenger-catch-me-up' : id, { ctrl: await fr.title() });
          if (!/^clicked /.test(row.ctrl || '')) fail(row, "the app's corner control takes a click");
          if (row.app !== id) fail(row, "the orb wears the app's icon");
        }
        if (w < 1100) {   // (issue 3197: across the 1100 px point and back, no leftover gap or overlap)
          await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(1200);
          const wide = await page.evaluate(orbNow), row = { tag, step: 'resized-1440', ...wide }; report.cases.push(row);
          await page.screenshot({ path: path.join(OUT, `${tag}-resized-1440.png`) });
          if (wide.tabs === 'bar' || !wide.shown || wide.w !== 44 || Math.abs(wide.right - 16) > 2 || Math.abs(wide.bottom - 16) > 2) fail(row, 'wide again: the 44 px corner orb, 16 px in');
          if (wide.covered.length) fail(row, 'covers nothing: ' + wide.covered.join(' | '));
          await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(1200);
          await look('resized-back');
        }
        // a click on the corner orb starts a take, as before
        const o = await page.evaluate(() => { const r = document.querySelector('.aad-orb').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await page.mouse.click(o.x, o.y); await page.waitForTimeout(1500);
        const voice = await page.evaluate(() => ({ aad: document.documentElement.dataset.aadVoice || '', mode: document.querySelector('.aad-orb')?.dataset.mode || '' }));
        const t = await look('talking', { voice });
        if (!['listen', 'paused', 'command'].includes(voice.aad)) fail(t, 'a click on the corner orb starts a take');
      } catch (e) { report.failures.push({ tag, why: e.stack }); } finally { await ctx.close(); }
    }
    if (process.env.QA_PHONE) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(() => { if (window !== top) return; for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.skin': 'nebula', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v); });
        const page = await ctx.newPage(); page.setDefaultTimeout(15000);
        await page.goto(origin + '/wizard-os-home/index.html?phone', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && document.querySelector('#orbWrap'), null, { timeout: 30000 });
        await page.waitForTimeout(2500);
        const box = await page.evaluate(() => { const r = document.querySelector('#orbWrap').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        report.phone = box; await page.screenshot({ path: path.join(OUT, 'phone-390.png') });
      } catch (e) { report.failures.push({ tag: 'phone', why: e.stack }); } finally { await ctx.close(); }
    }
  } finally { await browser.close(); server.close(); }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ cases: report.cases.map(c => `${c.tag}/${c.step}: ${c.shown ? 'shown' : 'HIDDEN'} ${c.w}x${c.h} right=${c.right} bottom=${c.bottom} painted=${c.painted ? c.painted.w + 'x' + c.painted.h : '-'} app=${c.app} covers=${c.covered.length}${c.voice ? ' voice=' + c.voice.aad : ''}`), phone: report.phone, errors: report.errors, failures: report.failures }, null, 1));
  if (report.failures.length) process.exitCode = 1;
})();
