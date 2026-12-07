// Browser QA for ux#2548: the media viewer (web/core/chat-kit.js) stops at the first and last item. Before, a swipe,
// the › / ‹ buttons or the arrow keys on the last photo wrapped round to the first (and back from the first to the last).
// Real Chromium at phone size, the real chat-kit.js + chats.css, a real pointer drag on the stage.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-viewer-ends.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there.
//   QA_SHOTS=<dir>: save a screenshot of the viewer on the last photo.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const svg = (fill, word) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${fill}"/><text x="40" y="220" font-size="64" fill="white">${word}</text></svg>`;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/core/chats.css"><style>body{margin:0;background:#111}</style></head><body><div id="device"></div>
<script src="/core/chat-kit.js"></script></body></html>`;
const fetched = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  if (u.pathname.startsWith('/pic/')) {
    const name = u.pathname.slice(5); fetched.push(name);
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
    return res.end(svg({ one: '#2a9d8f', two: '#e76f51', three: '#264653' }[name] || '#555', name));
  }
  const file = path.join(WEB, u.pathname);
  if (!file.startsWith(WEB) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 860 } });
  const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
  await page.goto(base); await page.waitForFunction(() => !!window.WosChat?.viewer);
  const ITEMS = ['one', 'two', 'three'].map(n => ({ url: '/pic/' + n, kind: 'image', name: n }));
  const open = i => page.evaluate(([items, i]) => { WosChat.viewer.close(); WosChat.viewer.open(items, i); }, [ITEMS, i]);
  const st = () => page.evaluate(() => { const el = document.querySelector('.mviewer'), img = el?.querySelector('.mv-stage img');
    return { open: WosChat.viewer.isOpen(), i: WosChat.viewer.state.i, count: el?.querySelector('.mv-ti small')?.textContent || '',
      prev: el?.querySelector('[data-mv="prev"]')?.disabled, next: el?.querySelector('[data-mv="next"]')?.disabled,
      tx: img ? new DOMMatrix(getComputedStyle(img).transform === 'none' ? '' : getComputedStyle(img).transform).m41 : 0 }; });
  // A finger drag across the stage: dx < 0 is a swipe to the next item.
  const swipe = async (dx, dy = 0, peek) => {
    const box = await page.locator('.mv-stage').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let k = 1; k <= 8; k++) await page.mouse.move(x + dx * k / 8, y + dy * k / 8);
    if (peek) await peek();
    await page.mouse.up(); await page.waitForTimeout(350);
  };
  // 1. On the last photo a next swipe stays there (a short give under the finger, then it springs back).
  await open(2); await page.waitForTimeout(300);
  let s = await st();
  ok(s.i === 2 && s.count === '3 of 3', `opens on the last photo (${s.count})`);
  ok(s.next === true && s.prev === false, `on the last photo › is disabled and ‹ is not (next=${s.next}, prev=${s.prev})`);
  let give = 0;
  await swipe(-200, 0, async () => { give = (await st()).tx; });
  s = await st();
  ok(s.open && s.i === 2, `a next swipe on the last photo stays on it (i=${s.i})`);
  ok(give < -10 && give > -100, `the photo gives a little under the finger, less than the drag (${Math.round(give)} px of -200)`);
  ok(Math.abs(s.tx) < 1, `after letting go it springs back into place (x=${s.tx})`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'last.png') });
  // 2. Each other way forward on the last photo, and back on the first, does nothing (each tried on its own).
  const tries = { '›': () => page.locator('[data-mv="next"]').click({ force: true, timeout: 1000 }).catch(() => {}), ArrowRight: () => page.keyboard.press('ArrowRight') };
  for (const [name, act] of Object.entries(tries)) {
    await open(2); await page.waitForTimeout(200); await act(); await page.waitForTimeout(150);
    s = await st(); ok(s.i === 2 && s.open, `${name} on the last photo stays on it (i=${s.i})`);
  }
  // 3. The same at the first photo for previous.
  await open(0); await page.waitForTimeout(300);
  s = await st();
  ok(s.prev === true && s.next === false, `on the first photo ‹ is disabled and › is not (prev=${s.prev}, next=${s.next})`);
  const back = { swipe: () => swipe(200), '‹': () => page.locator('[data-mv="prev"]').click({ force: true, timeout: 1000 }).catch(() => {}), ArrowLeft: () => page.keyboard.press('ArrowLeft') };
  for (const [name, act] of Object.entries(back)) {
    await open(0); await page.waitForTimeout(200); await act(); await page.waitForTimeout(150);
    s = await st(); ok(s.i === 0 && s.open, `previous by ${name} on the first photo stays on it (i=${s.i})`);
  }
  // 4. Neighbour preload does not cross the ends: on the last photo the first one is not fetched.
  fetched.length = 0; await open(2); await page.waitForTimeout(400);
  ok(!fetched.includes('one') && fetched.includes('two'), `on the last photo only its real neighbour is preloaded (fetched ${fetched.join(',')})`);
  // 5. The middle is unchanged: swipes, buttons and keys move one step; a swipe down closes.
  await open(1); await page.waitForTimeout(300);
  s = await st(); ok(s.prev === false && s.next === false, 'in the middle both ‹ and › are enabled');
  await swipe(-200); s = await st(); ok(s.i === 2, `a next swipe in the middle goes to the next photo (i=${s.i})`);
  await swipe(200); s = await st(); ok(s.i === 1, `a previous swipe goes back (i=${s.i})`);
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150); s = await st(); ok(s.i === 0, `ArrowLeft goes back (i=${s.i})`);
  await page.locator('[data-mv="next"]').click(); await page.waitForTimeout(150); s = await st(); ok(s.i === 1, `› goes forward (i=${s.i})`);
  await swipe(0, 220); s = await st(); ok(!s.open, 'a swipe down still closes the viewer');
  await browser.close(); server.close();
  const broken = process.env.QA_EXPECT === 'broken';
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(broken ? (fails.length ? 0 : 1) : (fails.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(2); });
