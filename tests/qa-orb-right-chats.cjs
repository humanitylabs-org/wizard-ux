'use strict';
// The orb beside AI chats on the right (wizard-ux issue 3247; a bug, on for everyone) in a real browser, on the AI apps
// desktop with a synthetic box (no owner data, every write answered locally), at 1440x900 and 1100x900:
//   - an app | AI chats in Split View, AI chats on the right, the list open and folded to its icons: the middle of every
//     button at the foot of the list reaches that button, New chat's click lands on New chat; the orb still shows, can be
//     clicked and overlaps neither the list nor the message box;
//     So too with the folded list slid open over the page and after New chat, whose box ends before the orb;
//   - AI chats on the left: the orb where it always was, 16 px in from the window's bottom right corner.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_WEB=<web dir>] [QA_EXPECT=broken] node tests/qa-orb-right-chats.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://orb-right-chats.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-orb-right-chats');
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
  const seen = n => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const hits = n => { const b = n.getBoundingClientRect(), h = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!h && n.contains(h); };
  const side = document.querySelector('.aad-side'), orb = document.querySelector('.aad-orb');
  const foot = [...side.querySelectorAll('button')].filter(n => { const b = n.getBoundingClientRect(); return seen(n) && b.top < innerHeight && b.bottom > innerHeight - 90; });
  const row = [...document.querySelectorAll('.pane-main .ch-compose')].find(seen);
  const label = row?.querySelector('.ch-mlabel'), plus = row?.querySelector('.ch-row2 > button');
  return { label: label && box(label), plus: plus && box(plus), chats: document.documentElement.dataset.appRailChats, mode: document.documentElement.dataset.aadSide, side: box(side), orb: box(orb), orbHit: seen(orb) && hits(orb), box: row && box(row),
    foot: foot.map(n => ({ name: n.getAttribute('aria-label') || n.textContent.trim(), ok: hits(n) })) };
};
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

async function run(browser, width) {
  const { ctx, page, errors } = await open(browser, { width, height: 900 }), c = { errors };
  const thread = async () => { await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200); };
  await thread();
  await page.evaluate(() => window.WosAppRail.openSplit('wizard-messenger')); await nap(1500);
  for (const at of ['left', 'right']) {
    await page.evaluate(at => window.WosAppRail.openSide('wizard', at), at); await nap(1200); await thread();
    const fold = async () => { await page.keyboard.press(at === 'right' ? 'Alt+KeyR' : 'Alt+KeyL'); await nap(1000); };
    for (const state of ['open', 'folded']) {
      if (state === 'folded') await fold();
      await page.mouse.move(width / 2, 300); await nap(500);
      c[`${at} ${state}`] = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, `desktop-${width}-${at}-${state}.png`) });
    }
    if (at === 'right') {   // the folded list slid open over the page (the chat's own Back)
      await page.locator('.aad-ctop button').filter({ hasText: 'Inbox', visible: true }).first().click(); await nap(1000);
      c['right over'] = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, `desktop-${width}-right-over.png`) });
      await page.keyboard.press('Escape'); await nap(800);
    }
    await fold();   // open again
  }
  // a real click in the middle of New chat
  const b = await page.locator('.aad-side .aad-new').filter({ visible: true }).first().boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await nap(1500);
  c.clicked = await page.evaluate(() => ({ voice: document.documentElement.dataset.aadVoice || '', isNew: document.documentElement.dataset.aadNew }));
  c['right new chat'] = await page.evaluate(read);
  await page.screenshot({ path: path.join(out, `desktop-${width}-new-chat.png`) });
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
        check(s.chats === at && s.mode === mode, `${n}: AI chats on the ${at}, the list ${state} (${s.chats} ${s.mode})`);
        check(s.foot.some(f => f.name === (state === 'open' ? 'New chat' : 'Settings')), `${n}: the foot's own button is there (${s.foot.map(f => f.name)})`);
        for (const f of s.foot) check(f.ok, `${n}: a click on ${f.name} reaches it`);
        check(s.orbHit, `${n}: the orb shows and can be clicked`);
        check(apart(s.orb, s.side), `${n}: the orb is clear of the list (${JSON.stringify(s.orb)} ${JSON.stringify(s.side)})`);
        check(s.box && apart(s.orb, s.box), `${n}: the orb is clear of the message box (${JSON.stringify(s.orb)} ${JSON.stringify(s.box)})`);
        const edge = at === 'left' ? +width : s.side.x;
        check(s.orb.x + s.orb.w === edge - 16 && s.orb.y + s.orb.h === 884, `${n}: the orb 16 px in from its corner (${JSON.stringify(s.orb)})`);
      }
      check(!c.clicked.voice || c.clicked.voice === 'idle', `${width}: the click on New chat starts no voice take (${c.clicked.voice})`);
      check(c.clicked.isNew === 'true', `${width}: the click on New chat opens a new chat (${JSON.stringify(c.clicked)})`);
      check(c['right over'].mode === 'open', `${width}: Back shows the folded list docked beside the chat (wizard-ux issue 3306) (${c['right over'].mode})`);
      for (const f of c['right over'].foot) check(f.ok, `${width} right over: a click on ${f.name} reaches it`);
      const h = c['right new chat'];
      for (const [k, s] of Object.entries({ 'right open': c['right open'], 'new chat': h })) check(s.label && s.plus && apart(s.label, s.plus), `${width} ${k}: the model name is clear of the box's + (${JSON.stringify(s.label)} ${JSON.stringify(s.plus)})`);
      check(h.orbHit && h.box && h.box.x >= 0 && apart(h.orb, h.box) && apart(h.orb, h.side), `${width} new chat: the orb is clear of the message box and the list (${JSON.stringify(h.orb)} ${JSON.stringify(h.box)})`);
      for (const f of c['right new chat'].foot) check(f.ok, `${width} new chat: a click on ${f.name} reaches it`);
      check(!c.errors.length, `${width}: no page errors (${c.errors.join('; ')})`);
    }
    if (broken) { assert.ok(fails.length, 'expected the broken behaviour'); console.log('broken as expected:\n- ' + fails.join('\n- ')); return; }
    assert.deepEqual(fails, [], fails.join('\n'));
    console.log('ok: the orb and the chats list on the right never overlap');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
