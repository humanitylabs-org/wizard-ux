'use strict';
// A new chat's suggestion chips beside an app (wizard-ux issue 3249; a bug, on for everyone) in a real browser, on the AI
// apps desktop with a synthetic box (no owner data, every write answered locally), at 1440x900 and 1100x900: an app and
// AI chats in Split View, AI chats on the right and on the left, the chats list open and folded to its icons. After New
// chat every chip is whole, beside the app, right above the message box, and its middle reaches it;
// a real click on one sends it.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_WEB=<web dir>] [QA_EXPECT=broken] node tests/qa-split-chips.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://split-chips.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-split-chips');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-calendar', name: 'Calendar', type: 'service', url: '/fixture-app/wizard-calendar', colors: ['#4ccca3', '#62baf0'] },
  { id: 'wizard-messenger', name: 'Messages', type: 'service', url: '/fixture-app/wizard-messenger', colors: ['#4c8ccc', '#62baf0'] }];

async function open(browser, { width, height, phone = false, skin = 'nebula', mac = false }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-bar', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ phone, skin, mac }) => {
    if (window !== top) return;
    if (mac) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {}, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { phone, skin, mac });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith('/fixture-app/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic app</title><body style="margin:0;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px"><button>Synthetic app action</button><input aria-label="Synthetic field"></main></body>' });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Nebula' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Help me reply to the synthetic email', timestamp: now / 1000 - 60 }, { role: 'assistant', content: 'Here is a short synthetic reply.', timestamp: now / 1000 - 50 }] } : { session: row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && (window.__wux || window.__wos), null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}

const broken = process.env.QA_EXPECT === 'broken';
const read = () => {
  const box = n => { const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  // the middle and a point near each end: nothing lies over any part of the chip
  const at = (n, f) => { const b = n.getBoundingClientRect(), h = document.elementFromPoint(b.x + b.width * f, b.y + b.height / 2); return !!h && n.contains(h); };
  const d = document.documentElement.dataset, row = [...document.querySelectorAll('.pane-main .ch-quick')].find(seen);
  const compose = [...document.querySelectorAll('.pane-main .ch-compose')].find(seen);
  const app = [...document.querySelectorAll('#stage > .wsp[data-aad-role="app"]')].find(seen), orb = document.querySelector('.aad-orb');
  return { chats: d.appRailChats || '', mode: d.aadSide, isNew: d.aadNew, app: app && box(app), side: box(document.querySelector('.aad-side')), orb: seen(orb) ? box(orb) : null,
    box: compose && box(compose), fit: row?.dataset.fit, chips: row ? [...row.querySelectorAll('button')].map(n => ({ name: n.textContent.trim(), ...box(n), cut: n.scrollWidth > n.clientWidth + 1, hit: at(n, .5), ends: at(n, .08) && at(n, .92) })) : [] };
};
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

async function run(browser, width) {
  const { ctx, page, errors } = await open(browser, { width, height: 900 }), c = { errors };
  const shot = async name => { await page.mouse.move(width / 2, 200); await nap(500); c[name] = await page.evaluate(read); await page.screenshot({ path: path.join(out, `desktop-${width}-${name.replace(/ /g, '-')}.png`) }); };
  await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
  await page.evaluate(() => window.WosAppRail.openSplit('wizard-messenger')); await nap(1500);
  for (const at of ['left', 'right']) {
    await page.evaluate(at => window.WosAppRail.openSide('wizard', at), at); await nap(1200);
    await page.locator('.aad-side .aad-new').filter({ visible: true }).first().evaluate(n => n.click()); await nap(1500);   // (the orb may cover it: issue 3247)
    const fold = async () => { await page.keyboard.press(at === 'right' ? 'Alt+KeyR' : 'Alt+KeyL'); await nap(1000); };
    await shot(`${at} open`); await fold(); await shot(`${at} folded`); await fold();
  }
  // a real click in the middle of the last chip sends it
  const b = await page.locator('.pane-main .ch-quick button').filter({ visible: true }).last().boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await nap(1500);
  c.sent = await page.evaluate(() => [...document.querySelectorAll('.pane-main .ch-msgs')].some(n => n.getClientRects().length && /Plan my day/.test(n.textContent)));
  await ctx.close();
  return c;
}

(async () => {
  const browser = await chromium.launch(), report = {};
  try {
    for (const width of [1440, 1100]) report[width] = await run(browser, width);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    const fails = [], check = (ok, msg) => { if (!ok) fails.push(msg); };
    for (const [width, c] of Object.entries(report)) {
      for (const at of ['left', 'right']) for (const [state, mode] of [['open', 'open'], ['folded', 'rail']]) {
        const s = c[`${at} ${state}`], n = `${width} ${at} ${state}`;
        check(s.chats === at && s.mode === mode && s.isNew === 'true' && s.app, `${n}: a new chat, an app beside it, AI chats on the ${at}, the list ${state} (${s.chats} ${s.mode} ${s.isNew})`);
        check(s.chips.length === 3, `${n}: the three chips are drawn (${s.chips.map(k => k.name)})`);
        check(s.box && s.chips.length && Math.abs(Math.min(...s.chips.map(k => k.x)) - s.box.x) <= 1, `${n}: the chips start at the message box's left edge`);
        for (const k of s.chips) {
          check(k.hit && k.ends, `${n}: a click on ${k.name} reaches it, end to end`);
          check(!k.cut, `${n}: ${k.name} is not cut off`);
          check(s.app && apart(k, s.app) && apart(k, s.side) && k.x >= 0 && k.x + k.w <= +width, `${n}: ${k.name} is beside the app and the list (${JSON.stringify(k)} ${JSON.stringify(s.app)})`);
          check(!s.orb || apart(k, s.orb), `${n}: ${k.name} is clear of the orb`);
          check(s.box && k.y + k.h <= s.box.y && s.box.y - k.y - k.h < 120 && k.x >= s.box.x, `${n}: ${k.name} is above the message box, never left of its edge (${JSON.stringify(k)} ${JSON.stringify(s.box)})`);
        }
      }
      check(c.sent, `${width}: a real click on Plan my day sends it`);
      check(!c.errors.length, `${width}: no page errors (${c.errors.join('; ')})`);
    }
    if (broken) { assert.ok(fails.length, 'expected the broken behaviour'); console.log('broken as expected:\n- ' + fails.join('\n- ')); return; }
    assert.deepEqual(fails, [], fails.join('\n'));
    console.log('ok: a new chat\'s chips stand beside the app, above the message box');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
