// Browser QA for wizard-os issue 1222: zoom in and out on a picture in Wizard's media viewer (web/core/chat-kit.js),
// switch wizard/image-zoom. Real Chromium, the real chat-kit.js + chats.css, a detailed 2400×1600 picture.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-image-zoom.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the switch-on checks must fail there.
//   QA_SHOTS=<dir>: phone screenshots with the switch off (before.png) and on, zoomed in (after.png).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const cells = Array.from({ length: 48 }, (_, i) => { const x = (i % 8) * 300, y = Math.floor(i / 6.0001 / 1.3333) * 200;
  return `<rect x="${x + 20}" y="${(Math.floor(i / 8)) * 266 + 30}" width="260" height="210" rx="18" fill="hsl(${i * 37 % 360} 55% 42%)"/><text x="${x + 40}" y="${(Math.floor(i / 8)) * 266 + 140}" font-size="13" font-family="sans-serif" fill="white">detail ${i}: tiny print you zoom to read</text>`; }).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="#1d3557"/>${cells}</svg>`;
const page = tw => `<!doctype html><html${tw ? ' data-tweaks="wizard/image-zoom"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/core/chats.css"><style>body{margin:0;background:#111}#device{position:fixed;inset:0}</style></head><body><div id="device"></div>
<script src="/core/chat-kit.js"></script></body></html>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/' || u.pathname === '/on') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname === '/on')); }
  if (u.pathname === '/plan.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(svg); }
  const file = path.join(WEB, u.pathname);
  if (!file.startsWith(WEB) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
});
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
async function open(p, base, on) {
  await p.goto(base + (on ? 'on' : '')); await p.waitForFunction(() => !!window.WosChat?.viewer);
  await p.evaluate(() => WosChat.viewer.open([{ url: '/plan.svg', kind: 'image', name: 'Floor plan' }, { url: '/plan.svg?2', kind: 'image', name: 'Second' }], 0));
  await p.waitForFunction(() => document.querySelector('.mv-stage img')?.naturalWidth > 0); await p.waitForTimeout(350);
}
const state = p => p.evaluate(() => {
  const img = document.querySelector('.mv-stage img'), r = img.getBoundingClientRect(), st = document.querySelector('.mv-stage').getBoundingClientRect();
  const z = document.querySelector('.mv-zoom'), vis = b => !!b && !b.closest('[hidden]') && b.getBoundingClientRect().width > 0;
  const fit = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight), w = img.naturalWidth * fit, h = img.naturalHeight * fit;
  return { s: WosChat.viewer.state.scale, label: z?.querySelector('[data-mv="zfit"]')?.textContent || '', buttons: vis(z?.querySelector('[data-mv="zin"]')),
    pic: { l: r.left + (r.width - w) / 2, t: r.top + (r.height - h) / 2, w, h }, stage: { l: st.left, t: st.top, w: st.width, h: st.height },
    zoom: z && vis(z) ? (() => { const b = z.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; })() : null,
    title: document.querySelector('.mv-ti').getBoundingClientRect().right };
});
// The picture's own point (0..1 across, 0..1 down) under a screen point, and back.
const picAt = (s, x, y) => [(x - s.pic.l) / s.pic.w, (y - s.pic.t) / s.pic.h];
const near = (a, b, eps = .01) => Math.abs(a - b) <= eps;
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  try {
    // ---- Desktop, switch on ----
    const d = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await open(d, base, true);
    let s = await state(d);
    ok(s.buttons && s.label === '100%', `desktop: − / 100% / + buttons show for a picture (label ${s.label})`);
    await d.click('.mv-zoom [data-mv="zin"]'); await d.waitForTimeout(300); s = await state(d);
    ok(near(s.s, 1.5, .001) && s.label === '150%', `desktop: + zooms in to 150% (scale ${s.s}, label ${s.label})`);
    await d.click('.mv-zoom [data-mv="zout"]'); await d.waitForTimeout(300); s = await state(d);
    ok(s.s === 1 && s.label === '100%', `desktop: − zooms back out to the whole picture (scale ${s.s})`);
    const [px, py] = [900, 520]; s = await state(d); const want = picAt(s, px, py);
    await d.mouse.move(px, py); await d.keyboard.down('Control'); for (let i = 0; i < 4; i++) await d.mouse.wheel(0, -40); await d.keyboard.up('Control'); await d.waitForTimeout(250);
    s = await state(d); const got = picAt(s, px, py);
    ok(s.s > 2.5, `desktop: Ctrl+wheel / trackpad pinch zooms in (scale ${s.s.toFixed(2)})`);
    ok(near(got[0], want[0]) && near(got[1], want[1]), `desktop: the spot under the pointer stays under it (${want.map(v => v.toFixed(3))} -> ${got.map(v => v.toFixed(3))})`);
    await d.keyboard.down('Control'); for (let i = 0; i < 12; i++) await d.mouse.wheel(0, 40); await d.keyboard.up('Control'); await d.waitForTimeout(250);
    s = await state(d); ok(s.s === 1, `desktop: Ctrl+wheel the other way zooms back out to 1× (scale ${s.s})`);
    await d.keyboard.press('+'); await d.keyboard.press('+'); await d.waitForTimeout(300); s = await state(d);
    ok(near(s.s, 2.25, .001), `desktop: + key zooms in (scale ${s.s})`);
    await d.keyboard.press('-'); await d.waitForTimeout(300); s = await state(d); ok(near(s.s, 1.5, .001), `desktop: − key zooms out (scale ${s.s})`);
    for (let i = 0; i < 8; i++) await d.keyboard.press('='); await d.waitForTimeout(300); s = await state(d);
    ok(s.s === 8, `desktop: zoom goes up to 8× (scale ${s.s})`);
    ok(await d.evaluate(() => document.querySelector('[data-mv="zin"]').disabled), 'desktop: + is greyed out at 8×');
    // Drag far past the corner: the picture's edge stops at the screen's edge.
    for (let i = 0; i < 12; i++) { await d.mouse.move(100, 120); await d.mouse.down(); await d.mouse.move(1200, 780, { steps: 6 }); await d.mouse.up(); await d.waitForTimeout(40); }
    await d.waitForTimeout(300);
    s = await state(d);
    ok(near(s.pic.l, s.stage.l, 1) && near(s.pic.t, s.stage.t, 1), `desktop: a zoomed picture pans only to its own edge (picture top-left ${s.pic.l.toFixed(1)},${s.pic.t.toFixed(1)}; stage ${s.stage.l},${s.stage.t})`);
    await d.keyboard.press('0'); await d.waitForTimeout(300); s = await state(d); ok(s.s === 1 && s.label === '100%', `desktop: 0 key fits the whole picture again (scale ${s.s})`);
    await d.keyboard.press('ArrowRight'); await d.waitForTimeout(300);
    ok(await d.evaluate(() => WosChat.viewer.state.i === 1), 'desktop: arrows still move between pictures');
    // WebKit (Safari, the Mac app) sends a trackpad pinch as gesture events.
    await d.evaluate(() => { const st = document.querySelector('.mv-stage'); const ev = (t, scale) => { const e = new Event(t, { cancelable: true }); Object.assign(e, { scale, clientX: 640, clientY: 420 }); st.dispatchEvent(e); };
      ev('gesturestart', 1); ev('gesturechange', 2); ev('gesturechange', 3); ev('gestureend', 3); });
    s = await state(d); ok(near(s.s, 3, .001), `desktop: a Mac trackpad pinch (gesture events) zooms (scale ${s.s})`);
    await d.close();

    // ---- Phone (touch), switch on ----
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); await open(p, base, true);
    s = await state(p);
    ok(s.buttons && s.zoom && s.zoom.r <= 412 && s.zoom.l >= s.title, `phone: zoom buttons fit the top bar at 412 px (${JSON.stringify(s.zoom)})`);
    const cdp = await ctx.newCDPSession(p), tp = pts => pts.map((q, i) => ({ x: q[0], y: q[1], id: i }));
    const [mx, my] = [300, 470]; const wantP = picAt(s, mx, my);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[mx - 25, my], [mx + 25, my]]) });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[mx - 25 - k * 12, my], [mx + 25 + k * 12, my]]) });
    s = await state(p); const gotP = picAt(s, mx, my);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(250);
    ok(s.s > 2.5, `phone: pinch zooms in (scale ${s.s.toFixed(2)})`);
    ok(near(gotP[0], wantP[0]) && near(gotP[1], wantP[1], .02), `phone: the spot between the fingers stays under them (${wantP.map(v => v.toFixed(3))} -> ${gotP.map(v => v.toFixed(3))})`);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'after.png') });
    await p.tap('.mv-zoom [data-mv="zfit"]'); await p.waitForTimeout(300); s = await state(p);
    ok(s.s === 1, `phone: tapping the % button fits the whole picture again (scale ${s.s})`);
    // Double-tap zooms into the tapped spot.
    const [tx, ty] = [330, 430]; s = await state(p); const wantT = picAt(s, tx, ty);
    await p.touchscreen.tap(tx, ty); await p.waitForTimeout(60); await p.touchscreen.tap(tx, ty); await p.waitForTimeout(350);
    s = await state(p); const gotT = picAt(s, tx, ty);
    ok(near(s.s, 2.5, .001) && near(gotT[0], wantT[0]), `phone: double-tap zooms into the tapped spot (scale ${s.s}; ${wantT[0].toFixed(3)} -> ${gotT[0].toFixed(3)})`);
    await ctx.close();

    // ---- Switch off: as before ----
    const c0 = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const o = await c0.newPage(); await open(o, base, false);
    s = await state(o);
    ok(!s.buttons && !s.zoom, 'switch off: no zoom buttons');
    if (SHOTS) await o.screenshot({ path: path.join(SHOTS, 'before.png') });
    await c0.close();
    const od = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await open(od, base, false);
    await od.mouse.move(900, 520); await od.keyboard.down('Control'); await od.mouse.wheel(0, -200); await od.keyboard.up('Control'); await od.keyboard.press('+'); await od.waitForTimeout(250);
    s = await state(od); ok(s.s === 1, `switch off: Ctrl+wheel and + do nothing, as before (scale ${s.s})`);
    await od.mouse.dblclick(900, 520); await od.waitForTimeout(350); s = await state(od);
    const mid = await od.evaluate(() => WosChat.viewer.state);
    ok(mid.scale === 2.5 && mid.x === 0 && mid.y === 0, `switch off: double-click is still the fixed centred 2.5× (scale ${mid.scale}, x ${mid.x}, y ${mid.y})`);
    await od.close();
  } finally { await browser.close(); server.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  if (broken) { console.log(fails.length ? `expected failures on this build: ${fails.length}` : 'UNEXPECTED: all checks passed'); process.exit(fails.length ? 0 : 1); }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => {
  console.error(e);
  // On a build without the feature the first missing control already failed a check; that is the expected result there.
  if (process.env.QA_EXPECT === 'broken' && fails.length) { console.log(`expected failures on this build: ${fails.length}`); process.exit(0); }
  process.exit(1);
});
