'use strict';
// wizard-ux issue 3000: inside the resting phone orb, Home's hat, AI Chats' robot and the Messages bubbles are drawn a
// little smaller, so they sit at the optical size of the app glyphs (Morning Report, Tasks, Calendar), which stay as
// they are. The unit test is tests/orb-glyph-scale.test.mjs.
// Browser check (read-only synthetic origin): at 320, 393 and 412 px in a dark and a light skin, tap Home -> AI Chats
// -> Messages, then open Morning Report, Tasks and Calendar; for each the orb's glyph is shot alone (everything else
// hidden, black behind it) and its painted ink measured (height, width). Also: the shapes' paths are the bar's own
// (canonical artwork), Messenger in front gets the bubbles at the rest size, and a recording
// hides the glyph and gives back the right one afterwards.
// wizard-ux issue 3067 (Robert's final approved crop): the resting AI Chats robot sits 1 px higher in the orb, and the
// bar's own Home hat (not the orb's) has its painted base 2 px lower and is 1 px taller (about 23 px), still centred; its
// tile, label and the orb do not move. The hat is shot alone too ("dock-hat"). With QA_BASE every mark and box must
// measure as on main; QA_NUDGE=1 says QA_BASE is from before issue 3067, so those three offsets are expected instead.
// wizard-ux issue 3076 (Robert): the resting orb's Home hat is 80% of its old size (scale .93 -> .744) and 2 px lower,
// with no move across; QA_HAT=1 says QA_BASE is from before issue 3076, so Home is expected at 0.8x its h and w
// instead, its 2 px drop having gone in issue 3274 (the other marks, the dock hat and the boxes still as on main).
// wizard-ux issue 3274: that hat is back up 2 px, same size and place across, also after a voice take; QA_LIFT=1 says
// QA_BASE is from before issue 3274, so Home is expected 2 px higher and everything else as on main.
// wizard-ux issue 3273: Morning Report's mug (ids morning-report and morning; in front, pinned in the Messages slot, and
// worn by the resting orb while that tile's menu is open) is painted 5.6% right and 3.5% down of the orb body; another app
// with the same cup (news), the pinned tile's own mug and every other mark stay put, and it is back after a cancelled
// recording. QA_MUG=1 says QA_BASE is from before issue 3273, so that shift is expected against it.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_WEB=<web dir>] [QA_SKINS=nebula,obsidian-light]
//   [QA_WIDTHS=320,393,412] [QA_BASE=<result.json of a run on main with QA_LIMITS=0>] [QA_NUDGE=1] [QA_HAT=1] [QA_LIFT=1] [QA_MUG=1]
//   node tests/qa-orb-glyph-scale.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-orb-glyph-scale'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), WIDTHS = (process.env.QA_WIDTHS || '320,393,412').split(',').map(Number);
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'messenger', name: 'Messenger', provides: ['messaging'] }, { id: 'morning-report', name: 'Morning Report' }, { id: 'tasks', name: 'Tasks' }, { id: 'wizard-calendar', name: 'Calendar' }, { id: 'morning', name: 'Morning Report' }, { id: 'daily-news', name: 'Daily News' }]
  .map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') return send({ error: 'read-only fixture' }, 'application/json', 405);
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Orb glyphs' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p.startsWith('/fixture-app/')) return send('<!doctype html><html><body style="background:#14141b;color:white">Synthetic app</body></html>', 'text/html');
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send({ provider: 'qa', providers: [{ slug: 'qa', authenticated: true }] });
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({ apps: [], agents: [], items: [], entries: [], sessions: [], settings: {}, ok: true });
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); return send(fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream'); }
  catch { return send({}, 'application/json', 404); }
});

// In the page: the ink box of a PNG (white glyph on black), in CSS px at scale `k`.
const inkOf = async ([b64, k]) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data; let l = 1e9, t = 1e9, r = -1, bm = -1, ink = 0;
  for (let y = 0; y < c.height; y++) for (let i = 0; i < c.width; i++) { const o = (y * c.width + i) * 4, v = Math.min(d[o], d[o + 1], d[o + 2]); if (v > 128) { ink++; l = Math.min(l, i); r = Math.max(r, i); t = Math.min(t, y); bm = Math.max(bm, y); } }
  return r < 0 ? { w: 0, h: 0, ink: 0 } : { w: +((r - l + 1) / k).toFixed(1), h: +((bm - t + 1) / k).toFixed(1), ink: +(ink / k / k).toFixed(0), cx: +(((l + r + 1) / 2) / k).toFixed(1), cy: +(((t + bm + 1) / 2) / k).toFixed(1), W: c.width / k, H: c.height / k };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); const report = { rows: [], errors: [], failures: [] };
  const K = 3;
  try {
    for (const skin of SKINS) for (const w of WIDTHS) {
      const tag = skin + '-' + w;
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, deviceScaleFactor: K, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
          localStorage.setItem('wos.skin.composition.v1', JSON.stringify({ version: 1, extends: skin, layout: 'classic' }));
        }, { skin });
        const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/?shell=phone', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('mobile').APP?.tasks && window.WizSigil && document.querySelector('#dock .sec-tile'));
        await page.evaluate(() => window.WizCore.appsLoaded());
        await page.waitForTimeout(600);
        const measure = async name => {
          await page.waitForTimeout(400);
          const info = await page.evaluate(() => {
            const o = document.getElementById('orbApp'), g = o?.querySelector('[data-orb-glyph]'), wrap = document.getElementById('orbWrap');
            const r = (wrap || o).getBoundingClientRect();
            return { pbf: o?.querySelector('[data-pbf]')?.dataset.pbf || '', sigil: [...(o?.querySelector('.sgi')?.classList || [])].find(c => c.startsWith('sg-') && c !== 'sgi') || '',
              d: [...(o?.querySelectorAll('[data-pbf] path, [data-pbf] rect') || [])].map(x => x.getAttribute('d') || x.outerHTML).join('|'), orb: Math.round(r.width), has: !!g,
              box: { x: r.left, y: r.top, width: r.width, height: r.height } };
          });
          await page.screenshot({ path: path.join(OUT, `${tag}-${name}-full.png`) });
          await page.addStyleTag({ content: 'html,body{background:#000!important}body *{visibility:hidden!important}#orbApp,#orbApp *{visibility:visible!important}', }).then(h => h.evaluate(n => n.id = 'qa-iso'));
          const png = await page.screenshot({ clip: info.box });
          fs.writeFileSync(path.join(OUT, `${tag}-${name}-glyph.png`), png);
          await page.evaluate(() => document.getElementById('qa-iso')?.remove());
          const ink = await page.evaluate(inkOf, [png.toString('base64'), K]);
          const row = { tag, step: name, pbf: info.pbf, sigil: info.sigil, orb: info.orb, ...ink, d: info.d.slice(0, 24) };
          report.rows.push(row); if (!info.has || !ink.ink) report.failures.push({ ...row, why: 'no glyph' });
          return { ...row, dFull: info.d };
        };
        const tap = n => page.evaluate(n => document.querySelector(`#dock .sec-tile[data-sec="${n}"]`).click(), n);
        const open = id => page.evaluate(id => window.__wos.openApp(window.WizCore.apps('mobile').APP[id]), id);
        const barD = n => page.evaluate(n => [...document.querySelectorAll(`#dock .sec-tile[data-sec="${n}"] [data-pbf] path, #dock .sec-tile[data-sec="${n}"] [data-pbf] rect`)].map(x => x.getAttribute('d') || x.outerHTML).join('|'), n);
        await tap('home'); const home = await measure('home');
        await page.waitForTimeout(300);
        { // the bar's Home hat alone (white on black), in page px; its tile, its label and the orb's box beside it
          const info = await page.evaluate(() => {
            const t = [...document.querySelectorAll('#dock .sec-tile[data-sec="home"]')].find(n => n.getClientRects().length), q = n => n ? (r => ({ x: +r.left.toFixed(2), y: +r.top.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }))(n.getBoundingClientRect()) : null;
            const svg = t?.querySelector('[data-pbf="home"] svg'); if (svg) svg.id = 'qa-hat';
            return { svg: q(svg), tile: q(t), label: q(t?.querySelector('.sec-nm')), orb: q(document.getElementById('orbWrap') || document.getElementById('orbApp')) };
          });
          const clip = { x: Math.floor(info.svg.x) - 6, y: Math.floor(info.svg.y) - 6, width: Math.ceil(info.svg.w) + 12, height: Math.ceil(info.svg.h) + 12 };
          await page.addStyleTag({ content: 'html,body{background:#000!important}body *{visibility:hidden!important}#qa-hat,#qa-hat *{visibility:visible!important}#qa-hat{color:#fff!important;filter:none!important;opacity:1!important}#qa-hat *{fill:#fff!important}' }).then(h => h.evaluate(n => n.id = 'qa-iso'));
          await page.waitForTimeout(150);
          const png = await page.screenshot({ clip }); fs.writeFileSync(path.join(OUT, `${tag}-dock-hat.png`), png);
          await page.evaluate(() => document.getElementById('qa-iso')?.remove());
          const ink = await page.evaluate(inkOf, [png.toString('base64'), K]);
          const row = { tag, step: 'dock-hat', pbf: 'home', h: ink.h, w: ink.w, ink: ink.ink, cx: +(clip.x + ink.cx).toFixed(1), cy: +(clip.y + ink.cy).toFixed(1), bottom: +(clip.y + ink.cy + ink.h / 2 - info.svg.y).toFixed(1), tile: info.tile, label: info.label, orbBox: info.orb };
          report.rows.push(row);
          // the approved hat: about 23 px tall, its painted base 23.7 px down its 24 px icon box (main: 22 px, 21.7)
          if (process.env.QA_LIMITS !== '0' && (Math.abs(ink.h - 23.1) > .5 || Math.abs(row.bottom - 23.7) > .5)) report.failures.push({ ...row, why: 'dock hat not the approved size or base' });
        }
        await tap('chats'); const chats = await measure('ai-chats');
        await tap('slot'); const msgs = await measure('messages');
        for (const [n, m] of [['home', home], ['chats', chats], ['slot', msgs]]) { const bd = await barD(n); if (bd && bd !== m.dFull) report.failures.push({ tag, step: n, why: 'orb path differs from the bar tile' }); }
        await open('morning-report'); await measure('morning-report');
        await open('tasks'); await measure('tasks');
        await open('wizard-calendar'); await measure('calendar');
        // Messenger in front (not pinned): the orb draws the Messages bubbles for it, at the same size as at rest
        await open('messenger'); const front = await measure('messenger-front');
        if (front.pbf !== 'slot' || Math.abs(front.w - msgs.w) > .7 || Math.abs(front.h - msgs.h) > .7) report.failures.push({ tag, step: 'messenger-front', why: 'not the Messages bubbles at the rest size', front: [front.w, front.h], rest: [msgs.w, msgs.h] });
        // issue 3273: the other places Morning Report's mug shows, and another app wearing the same cup
        await open('morning'); await measure('morning');
        await open('daily-news'); { const m = await measure('news-cup'); if (m.sigil !== 'sg-coffee') report.failures.push({ tag, step: 'news-cup', why: 'fixture no longer wears the cup', sigil: m.sigil }); }
        await page.evaluate(() => { localStorage.setItem('wos.phone.slot.v1', 'morning-report'); });
        await tap('home'); await page.waitForTimeout(300); await tap('slot'); await measure('mug-pinned');
        const pinnedMug = () => page.evaluate(() => { const g = document.querySelector('#dock .sec-tile[data-sec="slot"] .sg-coffee'), t = g?.closest('.sec-tile'); if (!g) return null; const a = g.getBoundingClientRect(), b = t.getBoundingClientRect(); return [a.left - b.left, a.top - b.top, a.width, a.height].map(n => +n.toFixed(2)); });
        report.rows.push({ tag, step: 'pinned-tile', mug: await pinnedMug() });
        // the tile's menu open: the orb wears that tile's mark itself (app-desks.js, the resting path)
        await tap('slot'); await page.waitForTimeout(300);
        if (await page.evaluate(() => document.getElementById('orbApp').getAttribute('data-orb-rest')) !== 'slot') report.failures.push({ tag, step: 'mug-menu', why: 'the menu did not open' });
        await measure('mug-menu'); await tap('slot'); await page.waitForTimeout(300);
        await page.evaluate(() => { document.querySelector('.device').dataset.voice = 'listen'; }); await page.waitForTimeout(400);
        const mugHidden = await page.evaluate(() => getComputedStyle(document.getElementById('orbApp')).opacity);
        await page.evaluate(() => { delete document.querySelector('.device').dataset.voice; }); await measure('mug-after-voice');
        if (+mugHidden > .05) report.failures.push({ tag, step: 'mug-after-voice', why: 'mug visible while recording', mugHidden });
        await page.evaluate(() => { localStorage.removeItem('wos.phone.slot.v1'); });
        // sizes (QA_LIMITS=0 to just print, e.g. on main), relative to the app glyphs beside them, since each skin sizes
        // its orb its own way: each bar shape's larger side at most 1.37x the largest app glyph's, plus one 1/3 px shot pixel
        // (issue 3067's 1 px lift of the robot lands its ink edge on the next pixel in Obsidian: 23 vs 22.7 px) (on main they were
        // 1.40-1.57x), at least 1.15x (still the bar's bold marks), and Messages no larger than AI Chats. With
        // QA_BASE=<main's result.json> the app glyphs must also measure as they did on main (+-0.5 px).
        if (process.env.QA_LIMITS !== '0') {
          const rows = Object.fromEntries(report.rows.filter(r => r.tag === tag).map(r => [r.step, r])), big = r => Math.max(r?.h || 0, r?.w || 0);
          const ref = Math.max(...['tasks', 'calendar'].map(s => big(rows[s]))); // (not Morning Report: its mug is wider since issue 3117)
          for (const step of ['ai-chats', 'messages']) { const k = big(rows[step]) / ref; if (!(k >= 1.15 && k <= 1.385)) report.failures.push({ tag, step, why: 'size off', ratio: +k.toFixed(2) }); }
          // issue 3076: Home's hat is 80% of its old 1.30-1.36x, so about 1.05-1.09x the largest app glyph
          { const k = big(rows.home) / ref; if (!(k >= .98 && k <= 1.15)) report.failures.push({ tag, step: 'home', why: 'size off', ratio: +k.toFixed(2) }); }
          if (big(rows.messages) > big(rows['ai-chats']) + .4) report.failures.push({ tag, step: 'messages', why: 'Messages larger than AI Chats' });
          if (process.env.QA_BASE) {
            const base = JSON.parse(fs.readFileSync(process.env.QA_BASE, 'utf8')).rows.filter(r => r.tag === tag);
            const mugs = ['morning-report', 'morning', 'mug-pinned', 'mug-menu', 'mug-after-voice'];
            for (const step of [...mugs, 'news-cup']) { // issue 3273: the painted shift, in CSS px of an orb body 2/3 of the orb box
              const r = rows[step], b = base.find(x => x.step === step); if (!r || !b) { report.failures.push({ tag, step, why: 'missing from this run or QA_BASE' }); continue; }
              const body = r.orb * 2 / 3, on = process.env.QA_MUG === '1' && step !== 'news-cup', want = { cx: on ? body * 8 / 144 : 0, cy: on ? body * 5 / 144 : 0, w: 0, h: 0 };
              r.moved = [+(r.cx - b.cx).toFixed(2), +(r.cy - b.cy).toFixed(2)]; r.wanted = [+want.cx.toFixed(2), +want.cy.toFixed(2)];
              for (const k of Object.keys(want)) if (Math.abs(r[k] - b[k] - want[k]) > .4) report.failures.push({ tag, step, why: `${k} moved ${(r[k] - b[k]).toFixed(2)} px, expected ${want[k].toFixed(2)}` });
            }
            { const r = rows['pinned-tile'], b = base.find(x => x.step === 'pinned-tile'); if (!r?.mug || JSON.stringify(r.mug) !== JSON.stringify(b?.mug)) report.failures.push({ tag, step: 'pinned-tile', why: 'the pinned tile\'s mug moved', now: r?.mug, was: b?.mug }); }
            for (const b of base) if (['tasks', 'calendar'].includes(b.step)) { const r = rows[b.step]; if (!r || Math.abs(r.h - b.h) > .5 || Math.abs(r.w - b.w) > .5 || Math.abs(r.cx - b.cx) > .5 || Math.abs(r.cy - b.cy) > .5) report.failures.push({ tag, step: b.step, why: 'app glyph changed', was: [b.w, b.h, b.cx, b.cy], now: r && [r.w, r.h, r.cx, r.cy] }); }
          }
          if (process.env.QA_BASE) { // issue 3067: only the robot and the bar's hat move, by exactly the approved offsets
            const base = Object.fromEntries(JSON.parse(fs.readFileSync(process.env.QA_BASE, 'utf8')).rows.filter(r => r.tag === tag).map(r => [r.step, r])), nudge = process.env.QA_NUDGE === '1', hat = process.env.QA_HAT === '1', lift = process.env.QA_LIFT === '1';
            const want = { 'ai-chats': { cy: nudge ? -1 : 0 }, 'dock-hat': { bottom: nudge ? 2 : 0, h: nudge ? 1 : 0 } };
            // issue 3076: the orb's Home hat at 0.8x about its centre (its ink centre stays); its 2 px drop went in issue 3274
            if (hat && base.home) want.home = { h: -.2 * base.home.h, w: -.2 * base.home.w };
            else if (lift) want.home = { cy: -2 };
            for (const step of ['home', 'ai-chats', 'messages', 'dock-hat']) {
              const r = rows[step], b = base[step]; if (!r || !b) { report.failures.push({ tag, step, why: 'missing from this run or QA_BASE' }); continue; }
              for (const k of step === 'dock-hat' ? ['h', 'cx', 'bottom'] : ['h', 'w', 'cx', 'cy']) {
                const d = r[k] - b[k], e = (want[step] || {})[k] || 0;
                if (Math.abs(d - e) > .5) report.failures.push({ tag, step, why: `${k} moved ${d.toFixed(1)} px, expected ${e}` });
              }
              if (step === 'dock-hat' && nudge && !(r.w > b.w)) report.failures.push({ tag, step, why: 'hat not wider in proportion', w: [b.w, r.w] });
              if (step === 'dock-hat') for (const k of ['tile', 'label', 'orbBox']) if (JSON.stringify(r[k]) !== JSON.stringify(b[k])) report.failures.push({ tag, step, why: `${k} moved`, now: r[k], was: b[k] });
            }
          }
          // centred: the ink's middle within 1.5 px of the orb's middle across, 2.5 px up or down (the hat's peak)
          for (const step of ['home', 'ai-chats', 'messages']) { const r = rows[step]; if (r && (Math.abs(r.cx - r.W / 2) > 1.5 || Math.abs(r.cy - r.H / 2) > 2.5)) report.failures.push({ tag, step, why: 'not centred', cx: r.cx, cy: r.cy }); }
        }
        await tap('home'); await page.waitForTimeout(300);
        // a recording hides the glyph; afterwards the current one is back
        await page.evaluate(() => { document.querySelector('.device').dataset.voice = 'listen'; });
        await page.waitForFunction(() => getComputedStyle(document.getElementById('orbApp')).opacity === '0', null, { timeout: 4000 }).catch(() => {});
        const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('orbApp')).opacity);
        await page.evaluate(() => { delete document.querySelector('.device').dataset.voice; });
        await page.waitForTimeout(400);
        const back = await page.evaluate(() => document.getElementById('orbApp')?.querySelector('[data-pbf]')?.dataset.pbf || document.getElementById('orbApp')?.dataset.orbApp || '');
        report.rows.push({ tag, step: 'voice', hiddenOpacity: hidden, back });
        if (hidden !== '0') report.failures.push({ tag, step: 'voice', why: 'glyph visible while recording', hidden });
        const again = await measure('home-after-voice');
        for (const k of ['h', 'w', 'cx', 'cy']) if (Math.abs(again[k] - home[k]) > .4) report.failures.push({ tag, step: 'home-after-voice', why: `${k} not the resting hat's`, was: home[k], now: again[k] });
      } catch (e) { report.failures.push({ tag, error: e.stack }); } finally { await ctx.close(); }
    }
  } catch (e) { report.failures.push({ error: e.stack }); }
  finally { fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2)); await browser.close(); server.close(); }
  for (const r of report.rows) console.log(r.step === 'dock-hat' ? `${r.tag} dock-hat ink h ${r.h} w ${r.w} centre ${r.cx},${r.cy} base ${r.bottom} of its 24 px box; tile ${JSON.stringify(r.tile)} label ${JSON.stringify(r.label)}` : r.step === 'pinned-tile' ? `${r.tag} pinned tile mug ${JSON.stringify(r.mug)}` : r.step === 'voice' ? `${r.tag} voice: opacity ${r.hiddenOpacity} then ${r.back}` : `${r.tag} ${r.step.padEnd(15)} ${(r.pbf || r.sigil).padEnd(12)} orb ${r.orb} ink h ${r.h} w ${r.w} area ${r.ink} centre ${r.cx},${r.cy} of ${r.W}x${r.H}${r.moved ? ` moved ${r.moved} wanted ${r.wanted}` : ''}`);
  console.log(JSON.stringify({ errors: report.errors.slice(0, 5), failures: report.failures }, null, 1));
  if (report.failures.length) process.exitCode = 1;
})();
