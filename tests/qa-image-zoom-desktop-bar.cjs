// Browser QA for wizard-ux issue 3143: on the desktop the image viewer's − / Fit / + group sits in the middle of the
// bottom bar (same row as ‹ and Share / Save / ›), never at the top right; the phone and PDFs keep it at the top.
// Real Chromium, the real chat-kit.js + chats.css + desktop.css, a detailed 2400×1600 picture.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-image-zoom-desktop-bar.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there (a build without the change).
//   QA_SHOTS=<dir>: wide-fit.png, wide-zoomed.png, narrow.png, single.png, phone.png.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const cells = Array.from({ length: 48 }, (_, i) => `<rect x="${(i % 8) * 300 + 20}" y="${Math.floor(i / 8) * 266 + 30}" width="260" height="210" rx="18" fill="hsl(${i * 37 % 360} 55% 42%)"/>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="#1d3557"/>${cells}</svg>`;
const page = shell => `<!doctype html><html data-shell="${shell}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
${shell === 'desktop' ? '<link rel="stylesheet" href="/desktop/desktop.css">' : ''}<link rel="stylesheet" href="/core/chats.css"><style>body{margin:0;background:#111}#device{position:fixed;inset:0}</style></head><body>${shell === 'desktop' ? '' : '<div id="device"></div>'}
<script src="/core/chat-kit.js"></script></body></html>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/desktop' || u.pathname === '/phone') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname.slice(1))); }
  if (u.pathname === '/plan.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(svg); }
  const file = path.join(WEB, u.pathname);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
});
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const pics = n => Array.from({ length: n }, (_, i) => ({ url: '/plan.svg?' + i, kind: 'image', name: 'Floor plan ' + (i + 1) }));
async function open(p, url, items) {
  await p.goto(url); await p.waitForFunction(() => !!window.WosChat?.viewer);
  await p.evaluate(list => WosChat.viewer.open(list, 0), items);
  await p.waitForFunction(() => document.querySelector('.mv-stage img')?.naturalWidth > 0); await p.waitForTimeout(350);
}
// Where everything sits: the zoom group, the bar, its buttons, the stage, the header.
const geo = p => p.evaluate(() => {
  const box = el => { if (!el || el.closest('[hidden]')) return null; const r = el.getBoundingClientRect(); return r.width ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } : null; };
  const v = document.querySelector('.mviewer'), z = document.querySelector('.mv-zoom');
  return { vw: v.getBoundingClientRect().width, zoom: box(z), inBar: !!z?.closest('.mv-bar'), inTop: !!z?.closest('.mv-top'), label: z?.querySelector('[data-mv="zfit"]')?.textContent || '',
    bar: box(document.querySelector('.mv-bar')), stage: box(document.querySelector('.mv-stage')), title: box(document.querySelector('.mv-ti')), close: box(document.querySelector('.mv-x')),
    btns: ['prev', 'share', 'save', 'next'].map(k => [k, box(document.querySelector(`.mv-bar [data-mv="${k}"]`))]),
    barOpacity: +getComputedStyle(document.querySelector('.mv-bar')).opacity, s: WosChat.viewer.state.scale, i: WosChat.viewer.state.i };
});
const overlaps = (a, b) => a && b && a.l < b.r - .5 && b.l < a.r - .5 && a.t < b.b - .5 && b.t < a.b - .5;
function placed(g, where) {
  ok(g.zoom && g.inBar && !g.inTop, `${where}: the zoom group is in the bottom bar, not the header (${JSON.stringify(g.zoom)})`);
  if (!g.zoom) return;
  ok(Math.abs((g.zoom.l + g.zoom.r) / 2 - g.vw / 2) <= 2, `${where}: centred in the viewer (centre ${((g.zoom.l + g.zoom.r) / 2).toFixed(1)} of ${g.vw})`);
  ok(g.zoom.t >= g.stage.b - .5, `${where}: below the picture, never over it (group top ${g.zoom.t}, stage bottom ${g.stage.b})`);
  const row = g.btns.filter(([, b]) => b);
  ok(row.every(([, b]) => Math.abs((b.t + b.b) / 2 - (g.zoom.t + g.zoom.b) / 2) <= 3), `${where}: same row as ${row.map(([k]) => k).join('/')}`);
  ok(row.every(([, b]) => !overlaps(b, g.zoom)), `${where}: nothing overlaps the group`);
  ok(g.zoom.l >= 0 && g.zoom.r <= g.vw && row.every(([, b]) => b.l >= 0 && b.r <= g.vw), `${where}: everything fits the window`);
}
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [w, h, name] of [[1440, 900, 'wide desktop'], [900, 800, 'narrow desktop'], [720, 700, 'small desktop window']]) {
      const d = await browser.newPage({ viewport: { width: w, height: h } });
      await open(d, base + '/desktop', pics(3));
      let g = await geo(d);
      placed(g, name);
      ok(g.label === 'Fit', `${name}: the middle button says Fit at the fitted size (${g.label})`);
      ok(g.title && g.close, `${name}: the header keeps the filename, count and Close`);
      if (SHOTS && w === 1440) await d.screenshot({ path: path.join(SHOTS, 'wide-fit.png') });
      if (SHOTS && w === 900) await d.screenshot({ path: path.join(SHOTS, 'narrow.png') });
      await d.click('.mv-zoom [data-mv="zin"]'); await d.waitForTimeout(300); g = await geo(d);
      ok(Math.abs(g.s - 1.5) < .001 && g.label === '150%', `${name}: + zooms in to 150% (scale ${g.s}, label ${g.label})`);
      placed(g, name + ' zoomed');
      ok(g.barOpacity === 1, `${name}: the bar stays at full strength while zoomed (opacity ${g.barOpacity})`);
      await d.keyboard.press('+'); await d.waitForTimeout(250); g = await geo(d); ok(Math.abs(g.s - 2.25) < .001, `${name}: + key still zooms (scale ${g.s})`);
      await d.mouse.move(w / 2, h / 2); await d.mouse.down(); await d.mouse.move(w / 2 + 120, h / 2 + 60, { steps: 5 }); await d.mouse.up(); await d.waitForTimeout(200);
      ok(await d.evaluate(() => WosChat.viewer.state.x !== 0 || WosChat.viewer.state.y !== 0), `${name}: a zoomed picture still pans`);
      if (SHOTS && w === 1440) await d.screenshot({ path: path.join(SHOTS, 'wide-zoomed.png') });
      await d.click('.mv-zoom [data-mv="zfit"]'); await d.waitForTimeout(300); g = await geo(d);
      ok(g.s === 1 && g.label === 'Fit', `${name}: clicking the middle button fits again (scale ${g.s}, ${g.label})`);
      await d.mouse.move(w / 2, h / 2); await d.keyboard.down('Control'); for (let i = 0; i < 4; i++) await d.mouse.wheel(0, -40); await d.keyboard.up('Control'); await d.waitForTimeout(250);
      g = await geo(d); ok(g.s > 1.5 && /%$/.test(g.label), `${name}: Ctrl+wheel / pinch zooms and shows the percentage (${g.label})`);
      await d.keyboard.press('0'); await d.waitForTimeout(250);
      await d.click('.mv-bar [data-mv="next"]'); await d.waitForTimeout(300); g = await geo(d);
      ok(g.i === 1 && g.inBar && g.label === 'Fit', `${name}: › still moves to the next picture, the group stays in the bar (i ${g.i})`);
      await d.keyboard.press('ArrowLeft'); await d.waitForTimeout(300); ok((await geo(d)).i === 0, `${name}: arrow keys still move between pictures`);
      await d.close();
    }
    // A window too narrow for one row (390 px, or browser zoom): the group gets its own centred row, nothing is cut off.
    {
      const n = await browser.newPage({ viewport: { width: 390, height: 700 } });
      await open(n, base + '/desktop', pics(3)); const g = await geo(n);
      const row = g.btns.filter(([, b]) => b);
      ok(g.inBar && g.zoom && Math.abs((g.zoom.l + g.zoom.r) / 2 - g.vw / 2) <= 2 && g.zoom.t >= g.stage.b - .5, 'very narrow window: the group is still centred under the picture');
      ok(row.length === 4 && row.every(([, b]) => b.l >= 0 && b.r <= g.vw && !overlaps(b, g.zoom)), `very narrow window: ‹ Share Save › all fit, nothing overlaps (${JSON.stringify(row.map(([k, b]) => [k, Math.round(b.l), Math.round(b.r)]))})`);
      await n.close();
    }
    // A single picture (no gallery arrows), then a video and a PDF-like file: no zoom group in the bar.
    const d = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await open(d, base + '/desktop', pics(1));
    let g = await geo(d); placed(g, 'single picture'); ok(!g.btns[0][1] && !g.btns[3][1], 'single picture: no gallery arrows');
    ok(await d.evaluate(() => !!document.querySelector('.mv-bar [data-mv="share"]') && !!document.querySelector('.mv-bar [data-mv="save"]')), 'single picture: Share and Save are still in the bar');
    if (SHOTS) await d.screenshot({ path: path.join(SHOTS, 'single.png') });
    await d.evaluate(() => WosChat.viewer.open([{ url: '/plan.svg', kind: 'image', name: 'a' }, { url: '/clip.mp4', kind: 'video', name: 'clip' }], 1)); await d.waitForTimeout(200);
    g = await geo(d); ok(!g.zoom && !g.inBar, 'a video: no zoom group anywhere (and none left in the bar)');
    ok(g.barOpacity === 1 && await d.evaluate(() => !document.querySelector('.mviewer').classList.contains('zoom-low')), 'a video: the bar is laid out as before');
    await d.close();
    // Phone: unchanged, the group stays at the top right and says 100%.
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); await open(p, base + '/phone', pics(2));
    g = await geo(p);
    ok(g.inTop && !g.inBar && g.label === '100%', `phone: the group stays at the top and says 100% (${g.label})`);
    ok(g.zoom && g.zoom.r <= 412 && g.zoom.l >= g.title.r, 'phone: it fits the top bar beside the title');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'phone.png') });
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  if (broken) { console.log(fails.length ? `expected failures on this build: ${fails.length}` : 'UNEXPECTED: all checks passed'); process.exit(fails.length ? 0 : 1); }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(process.env.QA_EXPECT === 'broken' && fails.length ? 0 : 1); });
