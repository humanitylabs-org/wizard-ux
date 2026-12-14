'use strict';
// Fixed desktop orb (wizard-ux issue 2938, switch wizard/desktop-fixed-orb). Browser QA on a read-only synthetic origin:
// the AI apps desktop at 1440 and 900 px, a dark and a light skin, WebGL and the picture fallback, the full app and the
// chat + app split: Calendar -> Mail -> Calendar keeps the orb's spot and size, below the app's controls (both stay
// clickable), with the app's white glyph at 48-50% of the orb's painted body; in Chats the composer has one flat mic
// (no orb), a draft swaps it for Send, a recording take shows one arrow. QA_SWITCH=off checks nothing moves the old way.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_SWITCH=on|off] [QA_SKINS=nebula,sepia] node tests/qa-desktop-fixed-orb.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-orb-focused-app'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const SKINS = (process.env.QA_SKINS || 'nebula,sepia').split(','), ON = (process.env.QA_SWITCH || 'on') !== 'off';
// boxes run the browser boundary on (sealed app frames)
const SEALED = (process.env.QA_SEALED || 'on') === 'on', DESK_W = (process.env.QA_DESK_W || '1440,900').split(',').map(Number);
const GL = (process.env.QA_GL || 'on,off').split(',');
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'wizard-calendar', name: 'Calendar' }, { id: 'wizard-mail', name: 'Mail' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const ROW = { id: 'qa-a', title: 'Synthetic chat', runtime: 'direct', status: 'completed', updated_at: new Date(Date.now() - 36e5).toISOString(), last_active: Date.now() / 1000 - 3600, message_count: 2, archived: false, preview: 'Done.' };
const writes = []; let sealedNow = false;
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') { writes.push(req.method + ' ' + p); return send({ error: 'read-only fixture' }, 'application/json', 405); }
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Orb regression' } }, capabilities: { voice: true }, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p === '/wizard/v1/ui-preferences') return send({ migrations: { 'launcher-seed-v1': true } });
  if (p === '/wizard/hermes/api/sessions') return send({ data: [ROW], sessions: [ROW], has_more: false });
  if (p === '/wizard/hermes/api/sessions/qa-a') return send({ session: ROW });
  if (p === '/wizard/hermes/api/sessions/qa-a/messages') return send({ messages: [{ role: 'user', content: 'Hello', timestamp: ROW.last_active - 10 }, { role: 'assistant', content: 'Done.', timestamp: ROW.last_active }] });
  // Calendar: a bottom tab bar across the window; Mail: a footer with its buttons at the right end (the two shapes the
  // old orb moved differently for)
  if (p.startsWith('/fixture-app/')) { const cal = p.endsWith('calendar'); return send('<!doctype html><html><title>Synthetic app</title><body style="margin:0;height:100vh;background:#14141b;color:white;font:16px system-ui"><main style="height:calc(100vh - 56px);overflow:auto;padding:12px">' + (cal ? 'Synthetic calendar' : 'Synthetic mail') + ' · no owner data</main>' + (cal ? '<nav style="position:fixed;bottom:0;left:0;right:0;height:56px;display:flex;justify-content:space-around;align-items:center;background:#222"><button id=c1>Day</button><button>Week</button><button id=c2>Month</button><button>Today</button></nav>' : '<footer style="position:fixed;bottom:0;left:0;right:0;height:48px;display:flex;justify-content:flex-end;gap:8px;align-items:center;padding:0 12px;background:#222"><button>Archive</button><button id=c2>Compose</button></footer>') + '<script>addEventListener("click",e=>{if(e.target.tagName==="BUTTON")document.title="clicked "+e.target.textContent})</script></body></html>', 'text/html'); }
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send(MODEL_OPTIONS);
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (p.endsWith('/config')) return send({ settings: { agent: { name: 'Orb regression' } } });
    if (/\/agents\/?$/.test(p)) return send({ agents: [] });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({});
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    let body = fs.readFileSync(file);
    // the box's nginx writes the shell-only token into the page when the boundary is on
    if (sealedNow && /(index|desktop)\.html$/.test(file)) body = String(body).replace('name="wizard-shell-token" content="off"', `name="wizard-shell-token" content="${'ab'.repeat(32)}"`);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); return res.end(body);
  } catch { return send({}, 'application/json', 404); }
});


// Where the orb is and what it shows, read from the page.
const orbNow = () => {
  const o = document.querySelector('.aad-orb'), r = o.getBoundingClientRect(), c = getComputedStyle(o), mic = o.querySelector('.aad-mic');
  const f = [...document.querySelectorAll('#stage iframe')].filter(f => f.getClientRects().length && f.getBoundingClientRect().width > 100 && getComputedStyle(f.closest('.win')).visibility !== 'hidden').sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  const fr = f?.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2, hit = document.elementFromPoint(cx, cy);
  const shown = c.visibility !== 'hidden' && +c.opacity > .5;
  const fb = o.querySelector('.aad-orbfb');
  return { x: Math.round(cx * 2) / 2, y: Math.round(cy * 2) / 2, d: Math.round(r.width * 2) / 2, shown, app: mic?.dataset.orbApp || '', vc: document.documentElement.dataset.vcOrb || '', gl: !!fb?.hidden,
    frame: fr ? { top: Math.round(fr.top), bottom: Math.round(fr.bottom), left: Math.round(fr.left), right: Math.round(fr.right), src: f.src.split('/').pop() } : null,
    orbHit: !!hit?.closest?.('.aad-orb'), split: document.documentElement.hasAttribute('data-aad-split') };
};
// The white glyph's painted ink and the orb's painted body (px) in a screenshot of the orb: the glyph = pixels that
// change when it is hidden; the body = the sphere's sharp edge (WebGL: R .64 of the canvas half; picture: its circle).
async function ink(page) {
  const box = await page.evaluate(() => { const r = document.querySelector('.aad-orb').getBoundingClientRect(); return { x: Math.floor(r.left - 12), y: Math.floor(r.top - 12), width: Math.ceil(r.width + 24), height: Math.ceil(r.height + 24) }; });
  await page.evaluate(() => { document.querySelector('.aad-orb .aad-mic').style.transition = 'none'; });
  const shot = async () => page.screenshot({ clip: box });
  // freeze the shader between the two shots: same frame, so only the glyph differs
  const a = await shot(); await page.evaluate(() => { document.querySelector('.aad-orb .aad-mic').style.visibility = 'hidden'; }); await page.waitForTimeout(60); const b = await shot();
  await page.evaluate(() => { document.querySelector('.aad-orb .aad-mic').style.visibility = ''; });
  // decode both shots in the page itself (no PNG library needed)
  const dec = buf => page.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return { width: im.width, height: im.height, data: [...x.getImageData(0, 0, im.width, im.height).data] }; }, buf.toString('base64'));
  // a pixel is ink where the glyph covers at least half of it: its change is at least half the largest change
  const A = await dec(a), B = await dec(b); let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, top = 0;
  const diff = i => Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]);
  for (let i = 0; i < A.data.length; i += 4) top = Math.max(top, diff(i));
  for (let y = 0; y < A.height; y++) for (let x = 0; x < A.width; x++) {
    if (diff((y * A.width + x) * 4) >= top / 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const body = await page.evaluate(() => { const o = document.querySelector('.aad-orb'), cv = o.querySelector('.aad-orbc'), fb = o.querySelector('.aad-orbfb'); return fb.hidden ? cv.getBoundingClientRect().width * .64 : fb.getBoundingClientRect().width; });
  return x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, body: Math.round(body * 10) / 10 };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const report = { on: ON, cases: [], errors: [], failures: [] };
  const fail = (row, why) => { report.failures.push({ ...row, why }); };
  sealedNow = SEALED;
  for (const gl of GL) {
    const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(gl === 'off' ? ['--disable-webgl', '--disable-3d-apis'] : [])] });
    try {
      for (const skin of SKINS) for (const w of DESK_W) for (const layout of w >= 1100 ? ['full', 'split'] : ['full']) {   // (the narrower window shows one app at a time: no split)
        const tag = [gl === 'on' ? 'webgl' : 'picture', skin, w, layout].join('-');
        const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
        try {
          await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
          await ctx.addInitScript(({ skin, on }) => {
            if (window !== top) return;
            for (const [k, v] of Object.entries({ 'wux.shell': 'desktop', 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
            if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-fixed-orb': true } }));
          }, { skin, on: ON });
          const page = await ctx.newPage(); page.setDefaultTimeout(15000);
                    if (process.env.QA_DEBUG) page.on('console', m => console.error('console', m.type(), m.text().slice(0, 200)));
          page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
          await page.goto(origin + '/wizard-os-home/desktop.html', { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active && !window.WosExperience?.state.busy && document.querySelector('.ch-compose'), null, { timeout: 30000 });
          await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('desktop').APP?.['wizard-mail'] && window.WizSigil && window.WosSkin && window.__wux);
          await page.evaluate(() => window.WizCore.appsLoaded());
                    if (ON) await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/desktop-fixed-orb'));
          await page.waitForTimeout(700); await page.mouse.move(w / 2, 300);
          // the composer in front: Home / the chat alone
          const comp = async step => {
            const c = await page.evaluate(() => {
              const f = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose')].find(x => x.getClientRects().length); if (!f) return null;
              const vis = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
              const mic = f.querySelector('.ch-mic'), send = f.querySelector('.ch-send'), r = mic?.getBoundingClientRect();
              const ico = mic ? getComputedStyle(mic, '::before') : null;
              return { mic: vis(mic), send: vis(send), stop: vis(f.querySelector('.ch-stop')), micW: r ? Math.round(r.width) : 0, micH: r ? Math.round(r.height) : 0, micColour: mic ? getComputedStyle(mic).color : '', icon: ico?.content !== 'none' ? ico?.backgroundColor : '' };
            });
            const o = await page.evaluate(orbNow); const row = { tag, step, ...c, orbShown: o.shown, vc: o.vc };
            await page.screenshot({ path: path.join(OUT, `${tag}-${step}.png`) }); report.cases.push(row); return row;
          };
          if (layout === 'full' && w === 1440) {
            const r = await comp('home-composer');
            if (ON) { if (!r.mic || r.send || r.orbShown || r.micW < 40 || r.micH < 40) fail(r, 'empty composer: one flat 40 px mic, no Send, no orb'); }
            else if (r.mic || !r.orbShown) fail(r, 'switch off: the orb in the composer, no mic (as before)');
            if (ON) {
              await page.locator('.win .dchats .pane-main .ch-compose textarea').first().fill('Synthetic draft');
              await page.waitForTimeout(250);
              const d = await comp('home-draft'); if (d.mic || !d.send || d.orbShown) fail(d, 'a draft: Send replaces the mic');
              await page.locator('.win .dchats .pane-main .ch-compose textarea').first().fill(''); await page.waitForTimeout(250);
              // a take from the composer's own mic (a fake microphone): it records, the mic turns into the take's one send
              // arrow, no orb shows in or over the composer; its tap sends the take
              await page.locator('.win .dchats .pane-main .ch-compose .ch-mic').first().click(); await page.waitForTimeout(1200);
              if (process.env.QA_DEBUG) console.error('voice', await page.evaluate(() => JSON.stringify({ toast: [...document.querySelectorAll('.aad-toast, .toast, [role=status]')].map(n => n.textContent).join('|').slice(0, 300), v: document.documentElement.dataset.aadVoice, m: document.querySelector('.aad-orb').dataset.mode, has: WizConfig.has('voice') })));
              const t = await comp('home-recording');
              const takeNow = () => page.evaluate(() => ['listen', 'paused', 'command'].includes(document.documentElement.dataset.aadVoice || ''));
              t.arrows = await page.evaluate(() => { const f = [...document.querySelectorAll('.win .dchats .pane-main .ch-compose')].find(x => x.getClientRects().length); return [...f.querySelectorAll('.ch-mic, .ch-send')].filter(n => getComputedStyle(n).display !== 'none' && (n.classList.contains('ch-send') || /M12 19V5/.test(getComputedStyle(n, '::before').maskImage || getComputedStyle(n, '::before').webkitMaskImage || ''))).length; });
              t.on = await takeNow();
              if (!t.on || t.arrows !== 1 || t.orbShown) fail(t, 'recording: the mic turns into the one send arrow, no orb');
              if (t.on) { await page.locator('.win .dchats .pane-main .ch-compose .ch-mic').first().click(); await page.waitForTimeout(1500); t.after = await takeNow(); if (t.after) fail(t, 'the take ends on its send tap');  await page.getByRole('button', { name: 'Discard' }).first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300); }
            }
          }
          // full: one app at a time, Calendar -> Mail -> Calendar; split: the wide window's split view (Calendar | Mail side
          // by side, layouts/ai-apps desktop-apprail), the focus going Calendar -> Mail -> Calendar
          if (layout === 'split') {
            await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-mail'])); await page.waitForTimeout(700);
            await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-calendar']));
            await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.src.includes('wizard-calendar') && f.getClientRects().length));
            await page.evaluate(() => { const m = window.WizCore.panes.get(); window.WizCore.panes.set({ ...m, slots: ['chats', 'app', 'app2'], app2: 'wizard-mail' }); });
            await page.waitForFunction(() => [...document.querySelectorAll('iframe')].filter(f => /wizard-(calendar|mail)/.test(f.src) && f.getBoundingClientRect().width > 100).length === 2, null, { timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(900);
          }
          for (const id of ['wizard-calendar', 'wizard-mail', 'wizard-calendar']) {
            if (layout === 'split') {
              const fr = page.frames().find(f => f.url().includes(id)), b = await fr.locator('main').boundingBox();
              await page.mouse.click(b.x + b.width / 2, b.y + 40);
            } else {
              await page.evaluate(id => window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), id);
              await page.waitForFunction(id => [...document.querySelectorAll('iframe')].some(f => f.src.includes(id) && f.getClientRects().length), id);
            }
            await page.waitForTimeout(1600);
            const o = await page.evaluate(orbNow), g = await ink(page);
            // the app's own controls (its bottom row) and the orb: both answer a click where they show
            let ctrl = null;
            const fr = page.frames().find(f => f.url().includes(id)), b = await fr?.locator('#c2').boundingBox().catch(() => null);
            if (b) { await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(150); ctrl = await fr.title().catch(() => null); }
            const row = { tag, step: 'open-' + id, ...o, ink: g, ctrl };
            await page.mouse.move(w / 2, 300);
            await page.screenshot({ path: path.join(OUT, `${tag}-${id}.png`) }); report.cases.push(row);
            if (ON) {
              if (!o.shown || !o.orbHit) fail(row, 'the orb shows and takes a click');
              if (layout === 'full' && o.app !== id) fail(row, 'the orb wears the app in front');
              if (o.frame && o.y - o.d / 2 < o.frame.bottom - 0.5) fail(row, 'the orb sits below the app, not over it');
              if (o.vc && o.vc !== '') fail(row, 'no app moved the orb');
              if (!/^clicked /.test(ctrl || '')) fail(row, "the app's bottom control takes a click");
              if (g && gl === 'on') { const k = (o.app === 'wizard-calendar' ? g.h : g.w) / g.body; row.k = Math.round(k * 1000) / 1000; if (k < .475 || k > .505) fail(row, 'glyph 48-50% of the painted body'); }
            }
          }
          const seen = report.cases.filter(c => c.tag === tag && c.step?.startsWith('open-'));
          if (ON && seen.some(c => c.x !== seen[0].x || c.y !== seen[0].y || c.d !== seen[0].d)) fail({ tag, spots: seen.map(c => [c.step, c.x, c.y, c.d]) }, 'Calendar -> Mail -> Calendar keeps the orb in one spot and size');
        } catch (e) { fail({ tag }, e.stack); } finally { await ctx.close(); }
      }
    } finally { await browser.close(); }
  }
  server.close();
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ on: ON, cases: report.cases.map(c => `${c.tag}/${c.step}: ${c.x != null ? `orb ${c.x},${c.y} d${c.d} ${c.shown ? 'shown' : 'hidden'} app=${c.app} vc=${c.vc} frameBottom=${c.frame?.bottom} ctrl=${c.ctrl} ink=${c.ink ? c.ink.w + 'x' + c.ink.h + '/' + c.ink.body : '-'} k=${c.k ?? '-'}` : `mic=${c.mic} send=${c.send} stop=${c.stop} orb=${c.orbShown} ${c.micW}x${c.micH} ${c.icon || ''} ${c.arrows != null ? 'arrows=' + c.arrows : ''}`}`), errors: report.errors.slice(0, 5), failures: report.failures }, null, 1));
  if (report.failures.length) process.exitCode = 1;
})();
