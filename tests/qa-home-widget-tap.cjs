'use strict';
// Tapping a Home card never freezes the shell (wizard-ux#2347, switch wizard/home-widgets with wizard/settings-home).
// The whole phone shell from WEB_ROOT on a fake box (ctx.route), 412 px wide, touch. Home holds every card kind:
// Settings cards (each page), an app's default card, an app's widget (header tap), an app with no feed. Each tap must
// open its target within 1 s, with no main-thread task over 1 s, and the page must keep answering after it.
// Env: WEB_ROOT (the web/ folder), NODE_PATH (holds playwright), MIX=widgets|machines|all (default: each), OUT (shots),
// TAP_HOLD=<ms> (a finger resting that long; 380 ms and more is a hold that picks the card up), CPU=<n> (CPU slowed n times, phone speed).
// Exit 0 = every check held, 1 = a check failed, 2 = the probe crashed.
const { createRequire } = require('node:module');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = createRequire(process.env.NODE_PATH.replace(/\/?$/, '/'))('playwright');
const root = path.resolve(process.env.WEB_ROOT), origin = 'https://box.example', prefix = '/wizard-os-home/';
const out = process.env.OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const fails = []; const ok = (c, m) => { if (!c) { fails.push(m); console.log('FAIL', m); } else console.log('ok  ', m); };
const type = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'tweaks/catalog.json'), 'utf8'));
const MIXES = {
  widgets: { 'wizard/home-widgets': true },
  // Home cards with Machines on Home (its AI meter is Home's AI card and Settings › AI's section).
  machines: { 'wizard/home-widgets': true, 'miguel/machines-home': true },
  // Everything a tester can turn on in Try new features (James runs many of them; his exact set lives on his box).
  all: Object.fromEntries(catalog.tweaks.map(id => [id, true])),
};
const APPS = [
  { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', colors: ['#3fe0ff', '#3f6bff'] },
  { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json', type: 'view', colors: ['#ffbe55', '#ff6b86'] },
];
const WIDGETS = { schema: 'wizard.app-widgets/1', widgets: [{ id: 'chat', name: 'Chat', sizes: ['wide', 'tall'], page: '/messenger/widget.html?w=chat', options: [{ id: 'chat', name: 'Chat with', choices: [{ id: 'bo', name: 'Bo' }] }] }] };
const WIDGET_PAGE = `<!doctype html><html><head><meta charset="utf-8"><script src="/wizard-os-home/core/app-client.js"></script></head><body><b id="w">Chat with Bo</b></body></html>`;
const PAGES = ['ai', 'storage', 'appearance', 'chats', 'notifications', 'agents', 'devices', 'network', 'backups', 'security', 'schedules', 'updates', 'voice', 'phone', 'try-features'];
const PINS = [...PAGES, 'app:messenger/card', 'app:messenger/chat:wide?chat=bo', 'app:calendar/card'];
async function device(browser, mix) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ mix }) => {
    if (window !== window.top) return;
    const set = { 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
    for (const [k, val] of Object.entries(set)) localStorage.setItem(k, val);
    // Main-thread tasks over 1 s, seen by the page itself.
    window.__long = []; window.__res = 0; addEventListener('wos:resources', () => window.__res++);
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); } catch (_) {}
  }, { mix });
  const errors = [], asked = {}, box = { text: JSON.stringify({ version: 1, pins: PINS, updated: new Date().toISOString() }) + '\n' };
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    asked[p] = (asked[p] || 0) + 1;
    if (p === '/wizard/v1/pages/wizard-home/cards.json') return q.method() === 'PUT' ? r.fulfill({ json: { version: '2' } }) : r.fulfill({ json: { text: box.text, version: '1' } });
    if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: type(f), body: fs.readFileSync(f) }); }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
    if (p === '/messenger/api/inbox') return r.fulfill({ json: { inbox: 1, items: [{ key: 'a', title: 'Ana: see you at 6', time: Date.now() - 60000 }] } });
    if (p === '/messenger/api/widgets') return r.fulfill({ json: WIDGETS });
    if (p === '/messenger/widget.html') return r.fulfill({ contentType: 'text/html', body: WIDGET_PAGE });
    if (p === '/messenger/' || p === '/calendar/') return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${p}</title><script src="/wizard-os-home/core/app-client.js"></script><h1>${p}</h1>` });
    if (/^\/(messenger|calendar)\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    // A healthy box: every reading answers, so the shell's readings are fresh between polls.
    if (p === '/api/system/load') return r.fulfill({ json: { cpuLoad: 12, percentUsedMemory: 40, percentUsed: 50, diskUsed: 100, diskSize: 400, memoryTotal: 8e9, netRxBps: 1000, netTxBps: 200 } });
    if (p === '/api/system/devices') return r.fulfill({ json: { devices: [{ id: 'box', name: 'Wizard', group: 'agent', online: true }] } });
    if (p === '/api/system/health') return r.fulfill({ json: { available: true, checks: [] } });
    if (p === '/wizard/ai-usage') return r.fulfill({ json: { accounts: [] } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
    if (p.endsWith('/v1/setup')) return r.fulfill({ json: { first_run: false } });
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
  if (process.env.CPU) await (await ctx.newCDPSession(pg)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU) });
  await pg.goto(origin + prefix);
  await pg.waitForFunction(() => window.WosSettings && window.__wos, null, { timeout: 30000 });
  await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await pg.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/home-widgets'), null, { timeout: 15000 });
  await pg.waitForTimeout(2500);
  return { ctx, pg, errors, asked };
}
// The page answers within ms, or it is frozen (a hung main thread never runs the evaluate).
async function alive(pg, ms = 3000) {
  return Promise.race([pg.evaluate(() => true).catch(() => false), new Promise(r => setTimeout(() => r(false), ms))]);
}
// Back to Home the way the phone's back gesture goes there: sheets close, app windows close, Home is in front.
const home = async pg => {
  for (let i = 0; i < 6; i++) {
    const at = await pg.evaluate(() => { const S = window.__wos; if (!S.sheet && S.idx === S.HOME && !S.desks[S.idx].focus) return true; S.onBack(); return false; });
    if (at) break; await pg.waitForTimeout(350);
  }
  await pg.waitForTimeout(500);
};
// What is open now: the Settings sheet's page, or the app in the front window.
const opened = pg => pg.evaluate(() => {
  const S = window.__wos, w = S.wins?.[S.desks?.[S.idx]?.focus];
  const page = S.sheet === 'settings' ? (document.querySelector('[data-st-cur]')?.dataset.stCur || 'settings') : '';
  return { page, app: w?.app === 'frame' ? w.appId : '' };
});
async function tapCard(d, id, sel) {
  const { pg } = d;
  await home(pg);
  const hit = pg.locator(`[data-hc-host] [data-hc-card="${id}"] ${sel}`).filter({ visible: true }).first();
  if (!(await hit.count())) return { missing: true };
  await hit.scrollIntoViewIfNeeded();
  // The time to open is measured in the page: from the finger's first touch to the first frame showing the target.
  await pg.evaluate(() => {
    window.__long.length = 0; window.__tap = null; window.__open = null;
    addEventListener('pointerdown', () => { window.__tap = performance.now(); }, { capture: true, once: true });
    const S = window.__wos, seen = () => { const w = S.wins?.[S.desks?.[S.idx]?.focus]; return S.sheet === 'settings' || w?.app === 'frame'; };
    const look = () => { if (window.__tap != null && seen()) window.__open = performance.now(); else requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  const t0 = Date.now();
  const hold = Number(process.env.TAP_HOLD || 0);
  if (hold) {
    // A finger resting on the card for a moment, as a person taps (CDP touch, so pointer, touch and click all fire).
    const b = await hit.boundingBox(), x = b.x + b.width / 2, y = b.y + Math.min(b.height / 2, 14), c = await pg.context().newCDPSession(pg);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await pg.waitForTimeout(hold);
    await Promise.race([c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }), new Promise(r => setTimeout(r, 5000))]); c.detach().catch(() => {});
  } else await Promise.race([hit.tap({ timeout: 5000 }).catch(e => e), new Promise(r => setTimeout(r, 6000))]);
  if (!(await alive(pg))) return { frozen: true };
  let o = await opened(pg);
  while (!o.page && !o.app && Date.now() - t0 < 3000) { await pg.waitForTimeout(50); o = await opened(pg); }
  await pg.waitForTimeout(1200);
  const at = await pg.evaluate(() => window.__open != null && window.__tap != null ? Math.round(window.__open - window.__tap) : null), ms = at ?? Date.now() - t0;
  if (!(await alive(pg))) return { frozen: true };
  const long = await pg.evaluate(() => Math.max(0, ...window.__long));
  return { ...o, ms, long };
}
// Press a widget's header, let a repaint replace it, let go over the widget frame; then tap the gear. What was under
// the finger and at the screen centre, and whether the next control answered, come back.
async function lostRelease(d) {
  const { pg } = d;
  await home(pg);
  const card = pg.locator('[data-hc-host] [data-hc-card^="app:messenger/chat"]').filter({ visible: true }).first();
  await card.evaluate(e => e.scrollIntoView({ block: 'center' })); await pg.waitForTimeout(400);
  const h = await card.locator('.hc-whead .hc-hit').boundingBox(), f = await card.locator('iframe[data-hc-wframe]').boundingBox();
  const c = await pg.context().newCDPSession(pg), x = h.x + h.width / 2, y = h.y + h.height - 4, fy = f.y + f.height / 2;
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await pg.waitForTimeout(60);
  await card.evaluate(e => { const b = e.querySelector('.hc-whead .hc-hit'); b.replaceWith(b.cloneNode(true)); });
  await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: fy }] });
  await pg.waitForTimeout(450);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pg.waitForTimeout(600);
  const seen = await pg.evaluate(([x, y]) => {
    const d = el => el ? el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : '-';
    return { under: d(document.elementFromPoint(x, y)), centre: d(document.elementFromPoint(innerWidth / 2, innerHeight / 2)), picked: document.querySelectorAll('[data-hc-host] .is-picked').length, sheet: String(window.__wos.sheet || '') };
  }, [x, fy]);
  const g = await pg.locator('.home-tools [data-act]:not(.home-agents)').filter({ visible: true }).first().boundingBox();
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g.x + g.width / 2, y: g.y + g.height / 2 }] });
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const t0 = Date.now(); let sheet = '';
  while (Date.now() - t0 < 2000 && sheet !== 'settings') { await pg.waitForTimeout(50); sheet = await pg.evaluate(() => String(window.__wos.sheet || '')); }
  c.detach().catch(() => {});
  return { ...seen, sheet, ms: Date.now() - t0 };
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const name of (process.env.MIX ? [process.env.MIX] : ['widgets', 'machines', 'all'])) {
      const d = await device(browser, MIXES[name]);
      const shown = await d.pg.evaluate(() => [...document.querySelectorAll('[data-hc-host] [data-hc-card]')].filter(c => c.getClientRects().length).map(c => c.dataset.hcCard));
      console.log(`${name}: Home shows ${shown.join(', ')}`);
      ok(shown.includes('app:messenger/card') && shown.some(x => x.startsWith('app:messenger/chat')) && shown.includes('ai'), `${name}: Home shows Settings cards, app cards and a widget`);
      if (out) await d.pg.screenshot({ path: path.join(out, `${name}-home.png`) });
      { // An idle Home with cards: readings stay fresh (a poll about every 15 s), and nothing repaints in a loop.
        const r0 = await d.pg.evaluate(() => window.__res), l0 = d.asked['/api/system/load'] || 0;
        await d.pg.waitForTimeout(31000);
        const polls = (await d.pg.evaluate(() => window.__res)) - r0, loads = (d.asked['/api/system/load'] || 0) - l0;
        ok(polls <= 4, `${name}: an idle Home finishes at most 4 reading polls in 31 s (${polls}; before the fix about 470)`);
        ok(loads >= 1 && loads <= 4, `${name}: an idle Home still reads the box about every 15 s (${loads} load reads in 31 s)`);
      }
      for (const id of shown) {
        const app = id.startsWith('app:'), sel = '.hc-hit';
        let r = await tapCard(d, id, sel);
        // A busy test machine can stall one tap; a slow open is tried once more before it counts.
        if (!r.frozen && !r.missing && (r.ms > 1000 || r.long > 1000)) { console.log(`${name}: ${id} slow once (${r.ms} ms), again`); r = await tapCard(d, id, sel); }
        const want = app ? id.slice(4).split('/')[0] : id;
        console.log(`${name}: tap ${id}`, JSON.stringify(r));
        if (r.frozen) { ok(false, `${name}: tapping ${id} froze the shell`); break; }
        if (r.missing) { ok(false, `${name}: ${id} has no tap target`); continue; }
        ok(app ? r.app === want : !!r.page, `${name}: tapping ${id} opens ${want} (${JSON.stringify(r)})`);
        ok(r.ms <= 1000, `${name}: ${id} opened within 1 s (${r.ms} ms)`);
        ok(r.long <= 1000, `${name}: ${id} no main-thread task over 1 s (${r.long} ms)`);
      }
      { // A press the shell never sees end (reopened 3 Dec): Home replaces the pressed widget header mid-press and the
        // finger is let go over the widget's own frame, so the release goes to the widget's page. Before the fix the
        // held card stayed picked and took every later tap in the shell (the gear did nothing) until the app was closed.
        const r = await lostRelease(d);
        console.log(`${name}: release over a widget frame`, JSON.stringify(r));
        ok(r.picked === 0, `${name}: no card stays held after a release over a widget frame (${r.picked})`);
        ok(r.sheet === 'settings', `${name}: the next tap (the gear) still opens Settings (${JSON.stringify(r)})`);
      }
      ok(d.errors.length === 0, `${name}: no page errors ${JSON.stringify(d.errors.slice(0, 5))}`);
      await d.ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `FAILED ${fails.length}` : 'ALL OK');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
