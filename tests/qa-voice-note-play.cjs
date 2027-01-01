'use strict';
// The play button of a voice note the owner sent in Chats (humanitylabs-org/wizard-ux#3389), measured on what is painted:
// paused, the triangle is 38-42 % of the circle high, level with its centre and 0.5-1.5 px right of it; playing, the bars
// are centred; switching moves nothing. Real shells, a real 30 s recording (a slow machine must not reach its end) over real HTTP, every skin asked for.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-voice-note-play.cjs
//   QA_WEB=<another web/ dir, e.g. main's>; QA_OUT=<dir>: screenshots; QA_SHELLS=phone,desktop,narrow;
//   QA_SKINS=nebula,sepia,look-paper,... (look-<id> wears a Look); QA_ENGINE=webkit
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const engine = require('../tools/qa-playwright.cjs')[process.env.QA_ENGINE || 'chromium'];
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const prefix = '/wizard-os-home/', web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const SKINS = (process.env.QA_SKINS || 'nebula,signal,sepia,landscapes,landscapes-light,look-paper').split(',');
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
const SECONDS = 30, RATE = 8000, wav = Buffer.alloc(44 + SECONDS * RATE, 128); // silence, 8-bit mono
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(SECONDS * RATE, 40);
const now = Date.now(), iso = new Date(now - 36e5).toISOString(), NOTE = 'qa-voice';
const row = { id: 'qa-thread', title: 'Plan the week', runtime: 'direct', status: 'completed', updated_at: iso, updatedAt: iso, last_active: (now - 36e5) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Chat' };
const messages = [{ role: 'user', content: `Plan my week, please.\n[WIZARD_FILE_CHIPS_V1]${JSON.stringify([{ id: NOTE, filename: 'wizard-voice-qa.wav', mime: 'audio/wav', bytes: wav.length }])}[/WIZARD_FILE_CHIPS_V1]`, timestamp: (now - 361e4) / 1000 },
  { role: 'assistant', content: 'Here is a plan for the week.', timestamp: (now - 36e5) / 1000 }];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, json = (b, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(b)); };
  if (p.startsWith('/wizard/files/' + NOTE)) {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), from = m ? +m[1] : 0, to = m && m[2] ? Math.min(+m[2], wav.length - 1) : wav.length - 1;
    r.writeHead(m ? 206 : 200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${wav.length}` } : {}) });
    return r.end(wav.subarray(from, to + 1));
  }
  if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': true } });
  if (!['GET', 'HEAD'].includes(q.method)) return json({ error: 'Synthetic fixture refuses this write' }, 405);
  if (p === prefix + 'installed-apps.json' || p === '/wizard/v1/apps') return json({ apps: [] });
  if (p.startsWith(prefix)) {
    const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
    if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(abs)] || 'application/octet-stream' }); return r.end(fs.readFileSync(abs));
  }
  if (/\/sessions$/.test(p)) return json({ sessions: [row], total: 1 });
  const m = p.match(/\/sessions\/qa-thread(\/messages)?$/);
  if (m) return json(m[1] ? { messages } : { session: row });
  return json(ownerRead(p));
});
// What is painted inside the circle: the box of every pixel nearer the glyph's colour than the circle's, in CSS px.
const painted = async (page, circle) => {
  const box = await circle.evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, size: r.width }; });
  const clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.size) + 1, height: Math.ceil(box.size) + 1 }; // whole px; the circle may sit between them
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async ({ png, size, dx, dy, scale }) => {
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0)), img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = document.createElement('canvas'), W = cv.width = img.width, H = cv.height = img.height, g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, W, H).data, at = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), R = size * scale / 2, cx = dx * scale + R, cy = dy * scale + R, face = at(Math.round(cx), Math.round(cy - R * .84));
    const inside = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x + .5 - cx, y + .5 - cy) < R * .88) inside.push([x, y, far(at(x, y), face)]);
    const most = Math.max(...inside.map(p => p[2])), ink = inside.filter(p => p[2] > most / 2), xs = ink.map(p => p[0]), ys = ink.map(p => p[1]);
    const l = Math.min(...xs), r = Math.max(...xs) + 1, t = Math.min(...ys), b = Math.max(...ys) + 1, px = n => Math.round(n / scale * 100) / 100;
    return { w: px(r - l), h: px(b - t), right: px((l + r) / 2 - cx), down: px((t + b) / 2 - cy), tall: Math.round((b - t) / scale / size * 1000) / 10 };
  }, { png, size: box.size, dx: box.x - clip.x, dy: box.y - clip.y, scale: 2 });
};
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await engine.launch(); let failed = 0;
  for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',')) for (const skin of SKINS) {
    const phone = shell === 'phone', look = skin.startsWith('look-') ? skin.slice(5) : '', context = await browser.newContext({ viewport: SIZES[shell], deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
    await context.addInitScript(({ shell, skin, look }) => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': look ? 'nebula' : skin })) localStorage.setItem(k, v);
      if (!look) return;
      localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/looks': true } })); localStorage.setItem('wos.look.v1', JSON.stringify({ id: look, at: 1, options: {} }));
    }, { shell: phone ? 'phone' : 'desktop', skin, look });
    const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
    try {
      await page.goto(`${base}${prefix}index.html?${phone ? 'phone&' : ''}${look ? '' : 'session=' + row.id}`);
      if (look) { // a Look covers the shell until the owner opens a chat from it
        await page.frameLocator('iframe[src*="/looks/"]').getByText(row.title).first()[phone ? 'tap' : 'click']({ timeout: 30000 });
        await page.waitForFunction(() => 'lookAway' in document.documentElement.dataset, null, { timeout: 10000 });
      }
      const note = page.locator('.msg.u .vnote').filter({ visible: true }).last(), circle = note.locator('.vp'); await note.waitFor({ timeout: 30000 }); await page.waitForTimeout(1200);
      const tap = () => (phone ? note.tap() : note.click()), place = () => circle.evaluate(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
      // The phone slides a chat in (late in headless WebKit): measure once the bubble is at rest inside the window.
      await page.waitForFunction(() => { const b = [...document.querySelectorAll('.msg.u .bub')].findLast(e => e.getClientRects().length)?.getBoundingClientRect(), at = b && b.left; const still = at === window.__at && b.right <= document.documentElement.clientWidth; window.__at = at; return still; }, null, { polling: 400, timeout: 20000 });
      const shot = n => out ? page.screenshot({ path: path.join(out, `${shell}-${skin}-${n}.png`) }) : null;
      const seen = { skin: await page.evaluate(() => { const d = document.documentElement.dataset; return d.look || d.skin || ''; }), play: await painted(page, circle) }, before = await place(); await shot('play');
      await tap(); await page.locator('.vnote.playing').first().waitFor({ timeout: 5000 }); await page.waitForTimeout(600);
      seen.pause = await painted(page, circle); const during = await place(); await shot('pause');
      await tap(); await page.waitForFunction(() => !document.querySelector('.vnote.playing')); await page.waitForTimeout(200);
      seen.again = await painted(page, circle); console.log(`${shell} ${skin}: ${JSON.stringify(seen)}`);
      assert.ok(Math.abs(seen.play.down) <= 1, 'the triangle is level with the circle'); assert.ok(seen.play.right >= 0.5 && seen.play.right <= 1.5, 'the triangle sits 0.5-1.5 px right');
      assert.ok(seen.play.tall >= 38 && seen.play.tall <= 42, 'the triangle is 38-42 % of the circle');
      assert.ok(Math.abs(seen.pause.down) <= 0.5 && Math.abs(seen.pause.right) <= 0.5, 'the bars are centred');
      assert.deepEqual(seen.again, seen.play, 'the triangle comes back to its place'); assert.deepEqual(during, before, `the circle stays put: ${before} then ${during}`); assert.deepEqual(errors, []);
    } catch (e) { if (out) await page.screenshot({ path: path.join(out, `${shell}-${skin}-fail.png`) }).catch(() => {}); failed++; console.log(`FAIL ${shell} ${skin}: ${String(e.message).split('\n')[0]}`); } finally { await context.close(); }
  }
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'all checks passed'); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
