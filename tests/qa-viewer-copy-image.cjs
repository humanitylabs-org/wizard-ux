// Browser QA for wizard-ux issue 3077: the image viewer's own right-click / long-press menu had no Copy image, and it
// blocks the browser's menu that has one. Real Chromium, the real chat-kit.js and chats.css, a granted clipboard.
//  1. Wide (1440x900) and narrow (900x800) desktop windows: right-click the photo -> Copy image is the first item;
//     picking it puts a PNG on the clipboard that is the same picture (size and colour), and says Copied.
//  2. Phone (390x844, touch): long-press the photo -> the same item, the same result.
//  3. A JPEG and a WebP copy as a pastable PNG too.
//  4. Save image and Share are still there; Escape and a tap outside close the menu; a clipboard that refuses says
//     Couldn't copy and the viewer stays usable; where the clipboard can't take pictures the item is hidden.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-viewer-copy-image.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there.
//   QA_SHOTS=<dir>: screenshots (menu-<window>.png).
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
function png(w, h, rgb) {
  const crc = buf => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = t[(x ^ b) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}
const media = { png: { type: 'image/png', body: png(64, 40, [40, 157, 143]) } }; // jpeg/webp are made by the browser below
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/wizard-os-home/desktop/desktop.css"><link rel="stylesheet" href="/wizard-os-home/core/chats.css">
</head><body style="margin:0;background:#111;color:#eee;font:15px system-ui">
<script>window.WizCore = { apps: () => ({ APP: {} }) }; window.__toasts = [];</script>
<script src="/wizard-os-home/core/chat-kit.js"></script>
<script>WosChat.K.notify = (icon, text) => window.__toasts.push(text);
// The shell's back stack: Escape / Back closes the top overlay through viewer.close() (the menu first).
document.addEventListener('keydown', e => { if (e.key === 'Escape') WosChat.viewer.close(); });</script>
</body></html>`;
function serve() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/wizard-os-home/desktop.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const m = /^\/messenger\/api\/unified\/media\/(\w+)$/.exec(u.pathname);
    if (m && media[m[1]]) { res.writeHead(200, { 'content-type': media[m[1]].type, 'cache-control': 'private, max-age=86400' }); return res.end(media[m[1]].body); }
    const file = path.join(WEB, u.pathname.replace(/^\/wizard-os-home\//, '/'));
    if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); fs.createReadStream(file).pipe(res);
  });
}
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const shown = () => document.querySelector('.mviewer .mv-stage img')?.naturalWidth > 0;
const menuItems = () => [...document.querySelectorAll('.mviewer .mv-menu:not([hidden]) [data-mvm]')].filter(b => b.offsetParent).map(b => b.dataset.mvm);
// What a paste would get: the clipboard's types, the picture's size and its centre colour.
const readClip = async () => {
  const items = await navigator.clipboard.read(); const it = items[0]; if (!it) return null;
  if (!it.types.includes('image/png')) return { types: it.types };
  const bmp = await createImageBitmap(await it.getType('image/png'));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  return { types: it.types, w: bmp.width, h: bmp.height, rgb: [...g.getImageData(bmp.width >> 1, bmp.height >> 1, 1, 1).data].slice(0, 3) };
};
const near = (a, b) => a && a.every((v, i) => Math.abs(v - b[i]) <= 6);
(async () => {
  const browser = await chromium.launch();
  const server = serve(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  // A JPEG and a WebP, encoded by the browser itself, served like a chat photo.
  {
    const page = await browser.newPage(); await page.goto(base + 'wizard-os-home/desktop.html');
    for (const [k, type] of [['jpeg', 'image/jpeg'], ['webp', 'image/webp']]) {
      const b64 = await page.evaluate(async type => { const c = document.createElement('canvas'); c.width = 80; c.height = 50; const g = c.getContext('2d'); g.fillStyle = 'rgb(200, 60, 30)'; g.fillRect(0, 0, 80, 50); const b = await new Promise(r => c.toBlob(r, type, 0.95)); return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()))); }, type);
      media[k] = { type, body: Buffer.from(b64, 'base64') };
    }
    await page.close();
  }
  const open = async (page, k) => {
    await page.evaluate(k => { window.__toasts.length = 0; WosChat.viewer.open([{ url: `/messenger/api/unified/media/${k}`, kind: 'image', name: 'Photo from Miguel' }], 0); }, k);
    await page.waitForFunction(shown, null, { timeout: 5000 });
  };
  const centre = async page => { const b = await page.locator('.mviewer .mv-stage img').boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const openMenu = async (page, touch) => {
    const c = await centre(page);
    if (touch) { await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); }
    else await page.mouse.click(c.x, c.y, { button: 'right' });
    await page.waitForTimeout(150);
  };
  try {
    for (const [name, viewport, touch] of [['wide', { width: 1440, height: 900 }, false], ['narrow', { width: 900, height: 800 }, false], ['phone', { width: 390, height: 844 }, true]]) {
      const context = await browser.newContext({ viewport, hasTouch: touch, permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      await page.goto(base + 'wizard-os-home/desktop.html'); await page.waitForFunction(() => !!window.WosChat?.viewer);
      await open(page, 'png');
      const c = await centre(page);
      const blocked = await page.evaluate(({ x, y }) => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }); document.elementFromPoint(x, y).dispatchEvent(e); return e.defaultPrevented; }, c);
      await page.keyboard.press('Escape'); await page.waitForTimeout(100);
      if (!(await page.evaluate(() => WosChat.viewer.isOpen()))) await open(page, 'png');
      await openMenu(page, touch);
      const items = await page.evaluate(menuItems);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `menu-${name}.png`) });
      ok(items[0] === 'copy', `${name}: the photo's menu starts with Copy image (${JSON.stringify(items)}${blocked ? ', browser menu replaced' : ''})`);
      ok(items.includes('save') && items.includes('share'), `${name}: Save image and Share are still in the menu`);
      for (const k of ['png', 'jpeg', 'webp']) {
        if (k !== 'png') { await page.keyboard.press('Escape'); await page.waitForTimeout(100); await open(page, k); await openMenu(page, touch); }
        await page.evaluate(() => navigator.clipboard.writeText('old text'));
        const copy = page.locator('.mviewer [data-mvm="copy"]');
        if (!(await copy.isVisible())) { ok(false, `${name}: ${k}: Copy image is in the menu`); continue; }
        await copy.click(); await page.waitForTimeout(600);
        const clip = await page.evaluate(readClip).catch(e => ({ error: String(e) }));
        const want = k === 'png' ? { w: 64, h: 40, rgb: [40, 157, 143] } : { w: 80, h: 50, rgb: [200, 60, 30] };
        ok(clip && clip.types?.includes('image/png') && clip.w === want.w && clip.h === want.h && near(clip.rgb, want.rgb), `${name}: a ${k} pastes as the same picture (${JSON.stringify(clip)})`);
        const st = await page.evaluate(() => ({ toasts: window.__toasts.slice(), menu: WosChat.viewer.state.menu, open: WosChat.viewer.isOpen() }));
        ok(st.toasts.includes('Copied') && !st.menu && st.open, `${name}: ${k}: says Copied, the menu closes, the photo stays open (${JSON.stringify(st)})`);
      }
      // Escape and a tap outside still close the menu.
      await openMenu(page, touch); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
      const esc = await page.evaluate(() => WosChat.viewer.state);
      ok(!esc.menu && esc.open, `${name}: Escape closes the menu first, the photo stays open`);
      await openMenu(page, touch); await page.mouse.click(viewport.width / 2, 20); await page.waitForTimeout(150);
      ok(!(await page.evaluate(() => WosChat.viewer.state.menu)), `${name}: a tap outside the menu closes it`);
      if (!(await page.evaluate(() => WosChat.viewer.isOpen()))) await open(page, 'png');
      // A clipboard that refuses.
      await page.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new DOMException('Denied', 'NotAllowedError')); window.__toasts.length = 0; });
      await openMenu(page, touch);
      if (await page.locator('.mviewer [data-mvm="copy"]').isVisible()) await page.locator('.mviewer [data-mvm="copy"]').click();
      await page.waitForTimeout(400);
      const refused = await page.evaluate(() => ({ toasts: window.__toasts.slice(), open: WosChat.viewer.isOpen(), menu: WosChat.viewer.state.menu }));
      ok(refused.toasts.includes('Couldn’t copy') && refused.open && !refused.menu, `${name}: a refused clipboard says Couldn't copy and the viewer stays usable (${JSON.stringify(refused)})`);
      // No picture clipboard here: no dead button.
      await page.evaluate(() => { window.ClipboardItem = undefined; });
      await openMenu(page, touch);
      const plain = await page.evaluate(menuItems);
      ok(!plain.includes('copy') && plain.includes('save'), `${name}: where the clipboard can't take pictures Copy image is hidden (${JSON.stringify(plain)})`);
      await context.close();
    }
  } finally { await browser.close(); server.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  if (broken) { console.log(fails.length ? `expected failures on this build: ${fails.length}` : 'UNEXPECTED: all checks passed'); process.exit(fails.length ? 0 : 1); }
  console.log(fails.length ? `${fails.length} failed` : 'all checks passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(process.env.QA_EXPECT === 'broken' && fails.length ? 0 : 1); });
