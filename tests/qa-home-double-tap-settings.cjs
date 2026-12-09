'use strict';
// wizard-ux#2647, switch wizard/home-double-tap-settings (off by default): on the phone, two taps on Home within the
// bar's double-tap window (450 ms, finger-down to finger-down) open the same Settings sheet as Home's gear. The unit
// test is tests/home-double-tap-settings.test.mjs.
// Browser check (read-only synthetic origin), real touch events with their own time stamps, at 320 and 393 px in two
// skins: a double tap on Home from Home, AI chats, an open AI chat, Messages, Apps (its menu open) and an app in the
// app slot lands on Home with Settings open and no bar menu left; Settings already open on a page, scrolled: a double
// tap keeps that page and scroll; one tap and two slow taps on Home do what they do today; a double tap on AI chats
// still lands on Inbox; holding Home opens nothing. QA_SWITCH=0: the switch off, a double tap on Home opens nothing.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright QA_OUT=<dir> [QA_SKINS=nebula,obsidian] [QA_WIDTHS=320,393] [QA_SWITCH=0|1] [QA_WEB=<web dir>] node tests/qa-home-double-tap-settings.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const ROOT = path.resolve(__dirname, '..'), OUT = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'qa-home-double-tap-settings'), WEB = process.env.QA_WEB || path.join(ROOT, 'web');
const ON = process.env.QA_SWITCH !== '0', ID = 'wizard/home-double-tap-settings';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian').split(','), WIDTHS = (process.env.QA_WIDTHS || '320,393').split(',').map(Number);
const MIME = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const apps = [{ id: 'messenger', name: 'Messenger', provides: ['messaging'] }, { id: 'notes', name: 'Notes' }].map(a => ({ ...a, type: 'service', url: '/fixture-app/' + a.id, colors: ['#4ccca3', '#62baf0'] }));
const now = Date.now(), iso = t => new Date(t).toISOString();
const session = { id: 'qa-chat', title: 'Garden plan', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, preview: 'Tomatoes by the wall.', tags: [], archived: false, last_assistant_at: iso(now - 6e5) };
const nap = ms => new Promise(r => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' && !Buffer.isBuffer(data) ? JSON.stringify(data) : data); };
  if (req.method !== 'GET') return send({ error: 'read-only fixture' }, 'application/json', 405);
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Home double tap' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p.startsWith('/fixture-app/')) return send('<!doctype html><html><title>Synthetic app</title><body style="background:#14141b;color:white;font:20px system-ui">Synthetic app · no owner data</body></html>', 'text/html');
  if (p === '/wizard/hermes/api/sessions') return send({ data: [session], has_more: false });
  if (/^\/wizard\/hermes\/api\/sessions\/qa-chat\/messages$/.test(p)) return send({ messages: [{ role: 'user', content: 'Plan the garden beds', timestamp: (now - 7e5) / 1000 }, { role: 'assistant', content: 'Tomatoes by the wall.', timestamp: (now - 6e5) / 1000 }] });
  if (/^\/wizard\/hermes\/api\/sessions\/qa-chat$/.test(p)) return send({ session });
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send({ provider: 'qa', providers: [{ slug: 'qa', authenticated: true }] });
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (/\/agents\/?$/.test(p)) return send({ agents: [] });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], data: [], has_more: false });
    return send({ apps: [], agents: [], items: [], entries: [], sessions: [], settings: {}, ok: true });
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let file = path.resolve(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!file.startsWith(path.resolve(WEB) + path.sep)) return send({}, 'application/json', 403);
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); return send(fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream'); }
  catch { return send({}, 'application/json', 404); }
});

// What a person sees: the section lit, Settings up (and on which page, how far down), any bar menu open.
const look = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
  const st = document.getElementById('settings'), body = document.getElementById('settingsBody'), r = st?.getBoundingClientRect();
  const stUp = !!st && st.classList.contains('open') && document.querySelector('.device')?.dataset.sheet === 'settings' && r.top < innerHeight / 2 && r.bottom > 0 && !st.inert;
  const C = window.WizCore, pane = body?.querySelector('.st-page:not([hidden])');
  const lists = [...document.querySelectorAll('.ch-list')].filter(seen), thread = [...document.querySelectorAll('.ch-thread, [data-chthread]')].some(seen);
  return { lit: document.querySelector('#dock .sec-tile.on')?.dataset.sec || '', section: C.phoneSections.current(), settings: stUp,
    page: body?.dataset.settingsPage || '', scroll: Math.round((pane && pane.scrollTop) || body?.scrollTop || 0),
    chatsMenu: !!C.chatsSwitcher?.isOpen?.(), appsMenu: !!C.appsPanel?.isOpen?.(), sheet: document.querySelector('.device')?.dataset.sheet || '',
    view: C.chatsSwitcher?.view?.() || '', thread, list: lists.length };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); const report = { on: ON, cases: [], errors: [], failures: [] };
  try {
    for (const skin of SKINS) for (const w of WIDTHS) {
      const tag = `${ON ? 'on' : 'off'}-${skin}-${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
      try {
        await ctx.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        await ctx.addInitScript(({ skin, on, id }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.skin': skin, 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1' })) localStorage.setItem(k, v);
          if (on) for (const [k, v] of Object.entries({ 'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [id]: true } }), 'wos.tweaks.expect': JSON.stringify([id]) })) localStorage.setItem(k, v);
          localStorage.setItem('wos.skin.composition.v1', JSON.stringify({ version: 1, extends: skin, layout: 'classic' }));
        }, { skin, on: ON, id: ID });
        const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => { if (!/serviceWorker|sandboxed/.test(e.message)) report.errors.push({ tag, error: e.message }); });
        await page.goto(origin + '/wizard-os-home/?shell=phone', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.WizConfig?.live && window.WizCore?.apps?.('mobile').APP?.notes && window.WosSkin && document.querySelector('#dock .sec-tile') && window.WizCore.phoneSections);
        await page.evaluate(() => window.WizCore.appsLoaded?.());
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(([on, id]) => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(id) === on, [ON, ID]);
        await nap(600);
        const cdp = await ctx.newCDPSession(page);
        const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const tile = n => `#dock .sec-tile[data-sec="${n}"]`;
        // Taps with their own time stamps, as a phone's are: `downs` the finger-down times (ms), each up 60 ms later.
        const taps = async (sel, downs, hold = 60) => {
          const p = await center(sel), t0 = Date.now() / 1000;
          for (const [i, d] of downs.entries()) {
            const at = (type, t) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }], timestamp: t0 + t / 1000 });
            if (i) await nap(Math.max(0, d - downs[i - 1] - hold));
            await at('touchStart', d); if (hold > 200) await nap(hold); await at('touchEnd', d + hold);
          }
          await nap(700);
        };
        const dbl = (n, gap = 300) => taps(tile(n), [0, gap]);
        const record = async (name, want) => {
          const p = await page.evaluate(look), bad = Object.entries(want).filter(([k, v]) => p[k] !== v);
          const row = { tag, step: name, ...p, ok: !bad.length, bad: bad.map(([k, v]) => `${k}=${JSON.stringify(p[k])}, want ${JSON.stringify(v)}`) };
          report.cases.push(row); if (bad.length) report.failures.push(row);
          await page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
          return p;
        };
        const reset = async () => { await page.evaluate(() => { const C = window.WizCore; C.chatsSwitcher?.close?.(); if (C.appsPanel?.isOpen?.()) C.appsPanel.close(); }); await taps(tile('home'), [0]); await nap(300); if ((await page.evaluate(look)).settings) { await taps(tile('home'), [0]); await nap(300); } };
        const S = ON; // what a double tap on Home must give
        const home = { lit: 'home', section: 'home', settings: S, chatsMenu: false, appsMenu: false };

        // 1. From Home.
        await dbl('home'); await record('from-home', home); await reset();
        // 2. From AI chats (its menu opened by the first tap is gone after the second).
        await taps(tile('chats'), [0]); await nap(600);
        await dbl('home'); await record('from-ai-chats', ON ? home : { lit: 'home', settings: false }); await reset();
        // 3. From an open AI chat.
        await taps(tile('chats'), [0]); await nap(600);
        await page.waitForSelector('[data-chopen="qa-chat"]', { timeout: 10000 }).catch(() => {});
        await page.evaluate(() => document.querySelector('[data-chopen="qa-chat"]')?.click()); await nap(900);
        const inChat = await page.evaluate(look);
        await dbl('home'); await record('from-open-chat', ON ? home : { lit: 'home', settings: false });
        report.cases.push({ tag, step: 'open-chat-was-open', ok: inChat.thread, thread: inChat.thread }); if (!inChat.thread) report.failures.push({ tag, step: 'open-chat-was-open', inChat });
        await reset();
        // 4. From Messages.
        await taps(tile('slot'), [0]); await nap(900);
        await dbl('home'); await record('from-messages', ON ? home : { lit: 'home', settings: false }); await reset();
        // 5. From an app in the app slot.
        await page.evaluate(() => window.__wos.openApp(window.WizCore.apps('mobile').APP.notes)); await nap(900);
        const inApp = await page.evaluate(look);
        await dbl('home'); await record('from-app-slot', ON ? home : { lit: 'home', settings: false });
        report.cases.push({ tag, step: 'app-slot-was-front', ok: inApp.lit === 'apps', lit: inApp.lit }); if (inApp.lit !== 'apps') report.failures.push({ tag, step: 'app-slot-was-front', inApp });
        await reset();
        // 6. From Apps with its menu open.
        await taps(tile('apps'), [0]); await nap(700);
        await taps(tile('apps'), [0]); await nap(700);
        const appsOpen = await page.evaluate(look);
        await dbl('home'); await record('from-apps-menu', ON ? home : { lit: 'home', settings: false, appsMenu: false });
        report.cases.push({ tag, step: 'apps-menu-was-open', ok: appsOpen.appsMenu || appsOpen.sheet === 'launcher', appsOpen });
        await reset();
        // 7. Settings already open on a page, scrolled down: a double tap keeps that page and scroll.
        await taps('#dock .sec-tile[data-sec="home"]', [0]); await nap(300);
        await page.evaluate(() => document.querySelector('.home-tools [data-act="settings"]')?.click()); await nap(700);
        // (a page long enough to scroll: Appearance first, else the next page that is)
        for (const id of await page.evaluate(() => { const ids = [...document.querySelectorAll('#settingsBody [data-st-page]')].map(b => b.dataset.stPage); return ['appearance', ...ids.filter(x => x !== 'appearance')]; })) {
          if (!(await page.evaluate(id => { const b = document.querySelector(`#settingsBody [data-st-page="${id}"]`); if (!b) return false; b.click(); return true; }, id))) continue;
          await nap(500);
          const s = await page.evaluate(() => { const b = document.getElementById('settingsBody'), pane = b.querySelector('.st-page:not([hidden])'); const el = pane && pane.scrollHeight > pane.clientHeight + 50 ? pane : b; el.scrollTop = 120; return el.scrollTop; });
          if (s > 0) break;
          await page.evaluate(() => document.querySelector('#settingsBody [data-st-back]')?.click()); await nap(400);
        }
        await nap(300);
        const before = await page.evaluate(look);
        await dbl('home');
        const after = await record('already-open-keeps-page', ON ? { lit: 'home', settings: true, page: before.page, scroll: before.scroll } : { lit: 'home', settings: false });
        report.cases.push({ tag, step: 'already-open-before', page: before.page, scroll: before.scroll, ok: before.settings && !!before.page && before.scroll > 0 });
        if (!(before.settings && before.page && before.scroll > 0)) report.failures.push({ tag, step: 'already-open-before', before });
        // 7b. Settings open on AI chats' desk, then a double tap on Home: the same Settings, its page kept, on Home.
        if (ON) {
          await taps(tile('chats'), [0]); await nap(600);
          await dbl('home'); await record('parked-on-chats-comes-home', { lit: 'home', settings: true, page: after.page, chatsMenu: false });
        }
        await reset(); await reset();
        // 8. One tap on Home: today's (from AI chats: Home, no Settings; on Home with Settings open: it closes).
        await taps(tile('chats'), [0]); await nap(600); await taps(tile('home'), [0]); await nap(500);
        await record('single-tap-from-chats', { lit: 'home', settings: false });
        await page.evaluate(() => document.querySelector('.home-tools [data-act="settings"]')?.click()); await nap(600);
        await taps(tile('home'), [0]); await nap(600);
        await record('single-tap-closes-settings', { lit: 'home', settings: false });
        // 9. Two slow taps (700 ms apart): two single taps, no Settings.
        await taps(tile('chats'), [0]); await nap(600);
        await taps(tile('home'), [0, 700]); await record('two-slow-taps', { lit: 'home', settings: false });
        // 10. Holding Home: no card, nothing opens.
        await taps(tile('home'), [0], 800); await record('hold-home', { lit: 'home', settings: false, chatsMenu: false, appsMenu: false, sheet: '' });
        // 11. AI chats' double tap still lands on Inbox (and opens no Settings).
        await dbl('chats'); await record('chats-double-tap-inbox', { lit: 'chats', view: 'inbox', settings: false, chatsMenu: false });
        await reset();
      } catch (e) { report.failures.push({ tag, error: e.stack }); } finally { await ctx.close(); }
    }
  } catch (e) { report.failures.push({ error: e.stack }); }
  finally { fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(report, null, 2)); await browser.close(); server.close(); }
  console.log(report.cases.map(c => `${c.tag}/${c.step}: ${c.ok ? 'ok' : 'FAIL ' + (c.bad || []).join('; ')}`).join('\n'));
  if (report.errors.length) console.log('page errors', JSON.stringify(report.errors.slice(0, 5)));
  if (report.failures.length) { console.log(JSON.stringify(report.failures.filter(f => f.error), null, 1)); process.exitCode = 1; }
})();
