'use strict';
// App cards and widgets on Home (wizard-ux#2219, switch wizard/home-widgets, which wears wizard/settings-home) on a
// synthetic box, fully in Chromium: the whole shell from WEB_ROOT, a fake box (ctx.route) with two installed apps.
//   Messenger: an inbox feed (2 items) and one widget, `chat` (sizes wide, tall; option `chat` listed by the app).
//   Calendar:  no feed, no widgets (its card is its mark, name and badge only).
// Env: WEB_ROOT (the web/ folder), NODE_PATH (holds playwright), OUT (optional screenshot dir), ONLY=phone|desktop.
// Exit 0 = every check held, 1 = a check failed, 2 = the probe crashed.
const { createRequire } = require('node:module');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = createRequire(process.env.NODE_PATH.replace(/\/?$/, '/'))('playwright');
const root = path.resolve(process.env.WEB_ROOT), origin = 'https://box.example', prefix = '/wizard-os-home/';
const out = process.env.OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const SW = 'wizard/home-widgets', HOME = 'wizard/settings-home';
const fails = []; const ok = (c, m) => { if (!c) { fails.push(m); console.log('FAIL', m); } else console.log('ok  ', m); };
const type = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const box = { text: null, version: 0 };
const APPS = [
  { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', colors: ['#3fe0ff', '#3f6bff'] },
  { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json', type: 'view', colors: ['#ffbe55', '#ff6b86'] },
];
const WIDGETS = { schema: 'wizard.app-widgets/1', widgets: [
  { id: 'chat', name: 'Chat', sizes: ['wide', 'tall'], page: '/messenger/widget.html?w=chat', options: [{ id: 'chat', name: 'Chat with', from: '/messenger/api/widget-chats' }] },
  { id: 'evil', name: 'Elsewhere', sizes: ['small'], page: '/calendar/steal.html' },   // outside the app: never listed
] };
// The widget page: the app's own document, loading the app kit, transparent, painting what it was asked for.
const WIDGET_PAGE = `<!doctype html><html><head><meta charset="utf-8"><script src="/wizard-os-home/core/app-client.js"></script>
<style>html,body{margin:0;background:transparent;font:13px system-ui;color:var(--wz-text,#fff)}b{display:block;padding:8px 10px;border-radius:12px;background:color-mix(in srgb,var(--wz-accent,#888) 30%,transparent)}</style></head>
<body><b id="w"></b><script>const q=new URLSearchParams(location.search);window.__loads=(window.__loads||0)+1;document.getElementById('w').textContent='Chat with '+(q.get('chat')==='bo'?'Bo':'Ana')+' · '+q.get('size');</script></body></html>`;
async function device(browser, v, mix, extra = {}) {
  const phone = v.shell === 'phone';
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ shell, mix }) => {
    if (window !== window.top) return;
    const set = { 'wos.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.desktop-view.v1': 'ai-apps', 'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
    for (const [k, val] of Object.entries(set)) localStorage.setItem(k, val);
  }, { shell: v.shell, mix });
  const errors = [], asked = [];
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/pages/wizard-home/cards.json') {
      const cur = box.text == null ? null : String(box.version);
      if (q.method() === 'PUT') { const b = JSON.parse(q.postData() || '{}'); if ((b.version ?? null) !== cur) return r.fulfill({ status: 409, json: { error: 'version_conflict', current: { exists: box.text != null, text: box.text, version: cur } } }); box.text = b.text; box.version++; return r.fulfill({ json: { version: String(box.version) } }); }
      return box.text == null ? r.fulfill({ status: 404, json: { error: 'file_not_found' } }) : r.fulfill({ json: { text: box.text, version: cur } });
    }
    if (/^\/(messenger|calendar)\/api\/widget/.test(p)) asked.push(p);
    if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: type(f), body: fs.readFileSync(f) }); }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
    if (p === '/messenger/api/inbox') return r.fulfill({ json: { inbox: 1, items: [{ key: 'a', title: 'Ana: see you at 6', time: Date.now() - 60000 }, { key: 'b', title: 'Bo: thanks!', time: Date.now() - 3600000 }] } });
    if (p === '/messenger/api/widgets') return r.fulfill({ json: WIDGETS });
    if (p === '/messenger/api/widget-chats') return r.fulfill({ json: { choices: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo' }] } });
    if (p === '/messenger/widget.html') return r.fulfill({ contentType: 'text/html', body: WIDGET_PAGE });
    if (p === '/messenger/' || p === '/calendar/') return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${p}</title><script src="/wizard-os-home/core/app-client.js"></script><h1>${p}</h1>` });
    if (/^\/(messenger|calendar)\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
    if (p.endsWith('/v1/setup')) return r.fulfill({ json: { first_run: false } });
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
  await pg.goto(origin + prefix + (phone ? '' : 'desktop.html'));
  await pg.waitForFunction(() => window.WosSettings && (window.__wos || window.__wux), null, { timeout: 30000 });
  await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  if (mix[SW]) await pg.waitForFunction(sw => (document.documentElement.dataset.tweaks || '').split(' ').includes(sw), SW, { timeout: 15000 });
  await pg.waitForTimeout(2500);
  return { ctx, pg, errors, asked, phone };
}
const cards = pg => pg.evaluate(() => [...document.querySelectorAll('[data-hc-card]')].filter(c => c.getClientRects().length).map(c => c.dataset.hcCard));
const card = (pg, id) => pg.evaluate(id => { const c = [...document.querySelectorAll('[data-hc-card]')].find(x => x.dataset.hcCard === id && x.getClientRects().length); if (!c) return null; const r = c.getBoundingClientRect(); return { text: c.innerText.replace(/\s+/g, ' ').trim(), w: r.width, h: r.height, x: r.x, y: r.y, frame: c.querySelector('iframe')?.getAttribute('src') || null, mark: !!c.querySelector('.hc-mark') }; }, id);
const openSettings = async (pg, id) => { await pg.evaluate(id => (window.__wos?.openSettings || window.__wux?.openSettings)(id), id); await pg.waitForTimeout(900); };
const closeSettings = async d => { if (d.phone) await d.pg.evaluate(() => { for (let i = 0; i < 4; i++) window.__wos?.onBack?.(); }); else { await d.pg.keyboard.press('Escape'); await d.pg.keyboard.press('Escape'); } await d.pg.waitForTimeout(900); };
const appsGroup = pg => pg.evaluate(() => { const g = [...document.querySelectorAll('[data-hc-apps]')].find(x => x.getClientRects().length); return g ? g.innerText.replace(/\s+/g, ' ').trim() : null; });
const shot = (pg, n) => out ? pg.screenshot({ path: path.join(out, n + '.png') }) : null;
const pins = () => box.text == null ? null : JSON.parse(box.text).pins;
async function tapIn(pg, sel, text) { const b = pg.locator(sel, text ? { hasText: text } : undefined).filter({ visible: true }).first(); await b.scrollIntoViewIfNeeded(); await b.click(); await pg.waitForTimeout(1000); }
async function holdDrag(d, fromId, toId, frac) {
  const pg = d.pg, bb = async id => (await pg.locator(`[data-hc-card="${id}"]`).filter({ visible: true }).first().boundingBox());
  const a = await bb(fromId), b = await bb(toId);
  const x0 = a.x + a.width / 2, y0 = a.y + 12, x1 = b.x + b.width * frac, y1 = b.y + Math.min(20, b.height / 2);
  if (d.phone) {
    const c = await pg.context().newCDPSession(pg);
    const t = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await t('touchStart', x0, y0); await pg.waitForTimeout(700);
    for (let i = 1; i <= 10; i++) { await t('touchMove', x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); await pg.waitForTimeout(30); }
    await t('touchEnd'); await c.detach();
  } else {
    await pg.mouse.move(x0, y0); await pg.mouse.down(); await pg.waitForTimeout(700);
    for (let i = 1; i <= 10; i++) { await pg.mouse.move(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); await pg.waitForTimeout(30); }
    await pg.mouse.up();
  }
  await pg.waitForTimeout(1300);
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const v of [{ shell: 'phone', w: 412, h: 915 }, { shell: 'desktop', w: 1440, h: 900 }]) {
      if (process.env.ONLY && process.env.ONLY !== v.shell) continue;
      const L = v.shell;
      // An existing pins file from Home cards (#2174), with an app pin a device left in it while this switch was on.
      box.text = JSON.stringify({ version: 1, pins: ['ai', 'app:calendar/card', 'storage'], updated: new Date().toISOString() }); box.version = 1;
      { // switch off (Home cards on alone): exactly today's Home and Settings; the app pin waits in the file
        const d = await device(browser, v, { [HOME]: true });
        ok(JSON.stringify(await cards(d.pg)) === '["ai","storage"]', `${L} off: Home shows only the Settings cards (${await cards(d.pg)})`);
        await openSettings(d.pg, 'appearance');
        ok((await appsGroup(d.pg)) === null, `${L} off: no Apps on Home group in Settings`);
        const t = await d.pg.evaluate(() => [...document.querySelectorAll('[data-st-homecards]')].find(x => x.getClientRects().length)?.innerText || '');
        ok(!/Calendar/.test(t), `${L} off: Cards on Home lists no app`);
        await shot(d.pg, `${L}-off-settings`);
        await closeSettings(d);
        // pin Chats with the switch off: the app pin stays in the file
        await openSettings(d.pg, 'chats'); await tapIn(d.pg, '.st-page-head button', 'Pin to Home'); await closeSettings(d);
        ok(JSON.stringify(pins()) === '["ai","app:calendar/card","storage","chats"]', `${L} off: a change keeps the app pin in the file (${JSON.stringify(pins())})`);
        ok(!d.asked.length, `${L} off: no app is asked for widgets (${d.asked})`);
        await shot(d.pg, `${L}-off-home`);
        ok(d.errors.length === 0, `${L} off: no page errors ${JSON.stringify(d.errors)}`);
        await d.ctx.close();
      }
      { // nothing on at all: no cards
        const d = await device(browser, v, {});
        ok((await cards(d.pg)).length === 0, `${L} all off: Home has no cards`);
        await d.ctx.close();
      }
      // switch on (one tap: wizard/home-widgets wears settings-home)
      const d = await device(browser, v, { [SW]: true }), pg = d.pg;
      ok(await pg.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/settings-home')), `${L}: the switch turns Home cards on with it`);
      ok(JSON.stringify(await cards(pg)) === '["ai","app:calendar/card","storage","chats"]', `${L}: the old pins file works and the app card shows in its place (${await cards(pg)})`);
      { const c = await card(pg, 'app:calendar/card'); ok(c && c.mark && /Calendar/.test(c.text), `${L}: Calendar's card has its mark and name (${JSON.stringify(c)})`); }
      await openSettings(pg, 'appearance');
      const g = await appsGroup(pg);
      console.log(`${L} apps group:`, g);
      ok(g && /Calendar/.test(g) && /Messenger/.test(g) && /Chat/.test(g), `${L}: Settings › Appearance lists every installed app and Messenger's Chat widget`);
      ok(g && !/Elsewhere/.test(g), `${L}: a widget page outside the app's own address is never offered`);
      await shot(pg, `${L}-on-settings-apps`);
      // pin Messenger's card, and its Chat widget for Bo
      await tapIn(pg, '[data-hc-apps] [data-st-pin="app:messenger/card"]');
      await pg.locator('[data-hc-apps] [data-hc-widget="messenger/chat"] select').filter({ visible: true }).first().selectOption('bo');
      await tapIn(pg, '[data-hc-apps] [data-hc-add="messenger/chat"]');
      const g2 = await appsGroup(pg);
      ok(g2 && /Chat · Bo/.test(g2), `${L}: the pinned widget is listed with its choice (${g2})`);
      await shot(pg, `${L}-on-settings-pinned`);
      await closeSettings(d);
      await pg.waitForTimeout(1500);
      const list = await cards(pg);
      ok(JSON.stringify(list) === '["ai","app:calendar/card","storage","chats","app:messenger/card","app:messenger/chat?chat=bo"]', `${L}: Home shows the new cards at the end, in order (${list})`);
      { const c = await card(pg, 'app:messenger/card'); ok(c && /\b2\b/.test(c.text) && /Ana: see you at 6/.test(c.text) && /Messenger/.test(c.text), `${L}: Messenger's card shows its badge (2) and newest item (${JSON.stringify(c?.text)})`); }
      const w0 = await card(pg, 'app:messenger/chat?chat=bo'), small = await card(pg, 'storage');
      ok(w0 && w0.frame === '/messenger/widget.html?w=chat&chat=bo&size=wide', `${L}: the widget is the app's own page with its choice and size (${w0?.frame})`);
      ok(w0 && small && w0.w > small.w * 1.6, `${L}: a wide widget takes two cells (${w0?.w} vs ${small?.w})`);
      const inFrame = () => pg.evaluate(() => { const f = document.querySelector('iframe[data-hc-wframe]'); try { const w = f.contentWindow; return { text: w.document.body.innerText, loads: w.__loads, kit: !!w.WizardApp, accent: w.document.documentElement.style.getPropertyValue('--wz-accent'), services: !!window.WizAppServices?.authorized?.(f) }; } catch (e) { return { err: String(e) }; } });
      await pg.waitForTimeout(1500);
      const f1 = await inFrame();
      console.log(`${L} widget frame:`, JSON.stringify(f1));
      ok(f1.text === 'Chat with Bo · wide', `${L}: the widget shows what was chosen (${f1.text})`);
      ok(f1.kit && !!f1.accent, `${L}: the widget runs the app kit and gets the skin's tokens (accent ${f1.accent})`);
      ok(f1.services, `${L}: the widget is attached as its app's window (app services answer it)`);
      await shot(pg, `${L}-on-home-widgets`);
      // the Home repaints (a notification, live ticks): the widget frame is not reloaded
      await pg.evaluate(() => { const w = document.querySelector('iframe[data-hc-wframe]').contentWindow; w.__mark = 'kept'; for (let i = 0; i < 3; i++) window.dispatchEvent(new Event('wizard:notifications')); window.dispatchEvent(new Event('wos:home-cards')); });
      await pg.waitForTimeout(1500);
      ok(await pg.evaluate(() => { try { return document.querySelector('iframe[data-hc-wframe]').contentWindow.__mark === 'kept'; } catch (_) { return false; } }), `${L}: Home repaints keep the widget loaded`);
      // size: tall
      await openSettings(pg, 'appearance'); await tapIn(pg, '[data-hc-apps] [data-hc-size]'); await closeSettings(d);
      await pg.waitForTimeout(1200);
      const tallId = 'app:messenger/chat:tall?chat=bo', t1 = await card(pg, tallId);
      ok(t1 && small && t1.h > small.h * 1.6, `${L}: Size makes it tall (two rows: ${t1?.h} vs ${small?.h})`);
      ok(JSON.stringify(await cards(pg)) === '["ai","app:calendar/card","storage","chats","app:messenger/card","' + tallId + '"]', `${L}: a size change keeps its place (${await cards(pg)})`);
      await shot(pg, `${L}-on-home-tall`);
      // hold and drag: Messenger's card to the front, before AI
      await holdDrag(d, 'app:messenger/card', 'ai', 0.2);
      const after = await cards(pg);
      ok(after[0] === 'app:messenger/card' && after[1] === 'ai', `${L}: hold and drag moves an app card among the Settings cards (${after})`);
      ok(JSON.stringify(pins()) === JSON.stringify(after), `${L}: the order is saved in the owner's pins file (${JSON.stringify(pins())})`);
      // tap opens the app
      await pg.locator('[data-hc-card="app:calendar/card"] .hc-hit').filter({ visible: true }).first().click(); await pg.waitForTimeout(1500);
      ok(await pg.evaluate(() => [...document.querySelectorAll('iframe:not([data-hc-wframe])')].some(f => f.getClientRects().length && /\/calendar\//.test(f.getAttribute('src') || ''))), `${L}: tapping Calendar's card opens Calendar`);
      await shot(pg, `${L}-on-open-calendar`);
      if (d.phone) {
        // the app's long-press sheet: On Wizard Home
        await pg.evaluate(() => window.__wos?.home?.()); await pg.waitForTimeout(600);
        const a = await pg.evaluate(() => { const L = window.WizCore.apps('mobile').APP.calendar; return window.WizHomeScreenApps.offer(L); });
        await pg.waitForTimeout(800);
        const sheet = await pg.evaluate(() => document.querySelector('.home-pin-sheet')?.innerText.replace(/\s+/g, ' ') || '');
        ok(a && /On Wizard Home/.test(sheet) && /Unpin/.test(sheet), `${L}: holding an app offers On Wizard Home with its card (${sheet})`);
        await shot(pg, `${L}-on-app-sheet`);
        await pg.locator('.home-pin-wizard [data-hc-pin="app:calendar/card"]').click(); await pg.waitForTimeout(900);
        ok(!pins().includes('app:calendar/card'), `${L}: Unpin in the sheet takes the card off Home (${JSON.stringify(pins())})`);
        await pg.evaluate(() => window.WizHomeScreenApps.back());
      } else {
        await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
        const geo = await pg.evaluate(() => { const c = [...document.querySelectorAll('[data-hc-card]')].find(x => x.getClientRects().length); const inp = [...document.querySelectorAll('textarea')].find(x => x.getClientRects().length); return c && inp ? { input: inp.getBoundingClientRect().bottom, card: c.getBoundingClientRect().top } : null; });
        console.log('desktop geometry', JSON.stringify(geo));
      }
      ok(d.errors.length === 0, `${L}: no page errors ${JSON.stringify(d.errors)}`);
      await d.ctx.close();
      // a second device sees the same cards in the same order
      const d2 = await device(browser, v, { [SW]: true });
      ok(JSON.stringify(await cards(d2.pg)) === JSON.stringify(pins()), `${L}: a second device shows the same cards (${await cards(d2.pg)})`);
      await d2.ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `FAILED ${fails.length}` : 'ALL OK');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
