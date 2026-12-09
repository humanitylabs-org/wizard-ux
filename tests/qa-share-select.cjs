'use strict';
// The text selection menu (Copy · Share · Search · Select all) never outlives its words (wizard-ux issue 2658).
// The real desktop shell on a disposable synthetic box (every write refused, service workers blocked), 1440 x 900: a
// Chats window with a thread beside a synthetic app window. Words in a message are selected with a real mouse double
// click, so the menu opens; then each of these closes it:
//   1. the selected words are hidden (display: none): closed within 300 ms;
//   2. an outside click on the shell;
//   3. a click into the app's frame (it never reaches the shell's document);
//   4. Esc;
//   5. the selected words are removed from the page: closed within 300 ms.
// QA_ENGINES=chromium,webkit (QA_WEBKIT=<pw_run.sh> for a WebKit without system libraries). QA_WEB=<checkout>/web
// points at another build; QA_EXPECT=broken prints the failures instead of failing (run it against main).
//   QA_PLAYWRIGHT=<playwright> node tests/qa-share-select.cjs
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://share-select-2658.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const BROKEN = process.env.QA_EXPECT === 'broken';
const ENGINES = (process.env.QA_ENGINES || 'chromium').split(',');
const nap = ms => new Promise(r => setTimeout(r, ms)), now = Math.floor(Date.now() / 1000);
const fails = [];
const row = { id: 'qa-t', title: 'Garden plan', source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 700, last_active: now - 600, preview: 'Tomatoes by the wall.' };
const MSGS = [{ role: 'user', content: 'Where do the tomatoes go?', timestamp: now - 700 }, { role: 'assistant', content: 'Tomatoes by the south wall, where the sun stays longest in the afternoon.', timestamp: now - 600 }];
(async () => {
  for (const engine of ENGINES) {
    const browser = await pw[engine].launch({ headless: true, ...(engine === 'webkit' && process.env.QA_WEBKIT ? { executablePath: process.env.QA_WEBKIT } : {}) });
    try {
      const check = (c, what, extra) => { const line = `${engine}: ${what}${extra === undefined ? '' : ' ' + JSON.stringify(extra)}`; console.log((c ? 'ok   ' : 'FAIL ') + line); if (!c) { fails.push(line); if (!BROKEN) assert.ok(c, line); } };
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      await ctx.routeWebSocket('**/*', ws => ws.close());
      await ctx.addInitScript(() => {
        if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        if (localStorage.getItem('wux.desk.ws') === null) {
          const wins = { wc: { id: 'wc', app: 'chats', thread: 'qa-t' }, wf: { id: 'wf', app: 'frame', url: '/qa-desktop-frame/', title: 'Synthetic app' } };
          for (const [k, v] of Object.entries({ wins, ws: [{ id: 'd0', wins: ['wc', 'wf'], focus: 'wc', mono: false }], cur: 0, homeOpen: false })) localStorage.setItem('wux.desk.' + k, JSON.stringify(v));
        }
      });
      await ctx.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url()), p = u.pathname; if (u.origin !== origin) return r.abort();
        if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 403, json: { error: 'refused by test' } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
        const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
        if (m) return r.fulfill({ json: m[2] ? { messages: MSGS } : { session: row } });
        if (p.startsWith('/qa-desktop-frame')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic app</title><body style="margin:0;height:100vh;background:#223;color:#fff;font:20px system-ui">Synthetic app · no owner data</body>' });
        if (p.startsWith(prefix)) { const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html'); if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f }); return r.fulfill({ status: 404, body: 'none' }); }
        if (p.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(p) });
        return r.fulfill({ json: {} });
      });
      const pg = await ctx.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message));
      await pg.goto(origin + prefix + 'desktop.html');
      await pg.waitForFunction(() => window.__wux && document.documentElement.dataset.shell === 'desktop' && window.WosSelMenu && !window.WosExperience?.state?.busy, null, { timeout: 30000 });
      await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      const BUB = '.msg .bub';
      await pg.waitForFunction(s => [...document.querySelectorAll(s)].some(n => n.getClientRects().length && /south wall/.test(n.textContent)), BUB, { timeout: 15000 });
      await nap(600);
      const open = () => pg.evaluate(() => window.WosSelMenu.state.open);
      const sel = () => pg.evaluate(() => { const s = getSelection(); return { text: String(s), collapsed: s.isCollapsed }; });
      const bub = () => pg.evaluate(s => { const n = [...document.querySelectorAll(s)].find(n => n.getClientRects().length && /south wall/.test(n.textContent)); if (!n) return null; const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { const i = t.data.indexOf('south'); if (i >= 0) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 5); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; } } return null; }, BUB);
      // Words picked as a person does: a double click on "south" (the menu shows once the selection settles).
      const select = async what => {
        const b = await bub(); if (!b) { check(false, `${what}: found the message's words`); return false; }
        await pg.mouse.dblclick(b.x, b.y);
        const t0 = Date.now(); while (Date.now() - t0 < 2000 && !(await open())) await nap(40);
        const ok = await open(); check(ok, `${what}: selecting words in a message opens the menu`, await sel()); return ok;
      };
      // How long the menu stays up after `act` (ms), polled every 20 ms; Infinity if still open after `limit`.
      const closesIn = async (act, limit = 1500) => { const t0 = Date.now(); await act(); while (Date.now() - t0 < limit) { if (!(await open())) return Date.now() - t0; await nap(20); } return Infinity; };
      const shot = async n => { if (out) await pg.screenshot({ path: path.join(out, `${engine}-${n}.png`) }); };

      // 1. the words are hidden
      if (await select('hidden')) {
        await shot('menu-open');
        const ms = await closesIn(() => pg.evaluate(s => { const n = [...document.querySelectorAll(s)].find(n => /south wall/.test(n.textContent)); n.dataset.qaWas = n.style.display; n.style.display = 'none'; }, BUB));
        check(ms <= 300, 'the menu closes within 300 ms once its words are hidden', { ms }); await shot('after-hidden');
        await pg.evaluate(s => { const n = [...document.querySelectorAll(s)].find(n => /south wall/.test(n.textContent)); n.style.display = n.dataset.qaWas || ''; }, BUB);
        await pg.mouse.click(5, 5); await nap(300);
      }
      // 2. an outside click on the shell (a spot of the Chats window that is not the message: the empty thread area)
      if (await select('outside click')) {
        const spot = await pg.evaluate(() => {
          const b = [...document.querySelectorAll('.msg .bub')].find(n => /south wall/.test(n.textContent)).getBoundingClientRect();
          for (let y = b.bottom + 30; y < innerHeight - 140; y += 20) for (const x of [b.left + 20, b.left + b.width / 2]) { const e = document.elementFromPoint(x, y); if (e && !e.closest('.msg, iframe, input, textarea, button, a, [contenteditable], .selmenu')) return { x, y, el: e.className || e.tagName }; }
          return null;
        });
        if (!spot) check(false, 'found an empty spot of the shell to click');
        else { const ms = await closesIn(() => pg.mouse.click(spot.x, spot.y)); check(ms < 600 && (await sel()).collapsed, 'an outside click on the shell closes it', { ms, spot }); }
      }
      // 3. a click into the app's frame
      if (await select('frame click')) {
        const f = await pg.evaluate(() => { const n = [...document.querySelectorAll('iframe')].find(n => n.getClientRects().length && n.getBoundingClientRect().width > 100); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        if (!f) check(false, 'found the app frame on screen');
        else { const ms = await closesIn(() => pg.mouse.click(f.x, f.y)); check(ms < 600, 'a click into an app frame closes it', { ms }); }
        await pg.mouse.click(5, 5); await nap(300);
      }
      // 4. Esc
      if (await select('Esc')) { const ms = await closesIn(() => pg.keyboard.press('Escape')); check(ms < 600, 'Esc closes it', { ms }); }
      // 5. the words are removed from the page
      if (await select('removed')) {
        const ms = await closesIn(() => pg.evaluate(s => [...document.querySelectorAll(s)].find(n => /south wall/.test(n.textContent)).remove(), BUB));
        check(ms <= 300, 'the menu closes within 300 ms once its words are removed', { ms });
      }
      check(!errors.length, 'no page errors', errors);
      await ctx.close();
    } finally { await browser.close(); }
  }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  if (fails.length && !BROKEN) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
