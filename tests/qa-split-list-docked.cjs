'use strict';
// The chats list in desktop Split View (wizard-ux issue 3306; a bug, on for everyone) in a real browser, on the AI apps
// desktop with a synthetic box (no owner data, every write answered locally), Importer beside AI Chats, both sides:
//   - the list is docked beside the conversation: it never lies over the chat or the message box, after Swap sides,
//     another chat, another app and a reload too; swapped back the divider is where it was.
//   - folded by the owner (its button) it stays folded, through a chat, an app and a resize; unfolded it docks.
//   - the narrower window (under 1100 px) shows one thing; wide again, the list is docked again.
//   - the list's key with one app showing folds nothing; a chat's Back docks a folded list, never over the chat.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_WIDTHS=1440] [QA_OUT=dir] [QA_WEB=<web dir>] [QA_EXPECT=broken] node tests/qa-split-list-docked.cjs
const assert = require('node:assert/strict');
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://split-list.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-split-list-docked');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [['wizard-mail', 'Mail', '#4c8ccc'], ['importer', 'Importer', '#ccaa4c']].map(([id, name, c]) => ({ id, name, type: 'service', url: '/fixture-app/' + id, colors: [c, '#62baf0'] }));
const APP_PAGE = '<!doctype html><title>Synthetic app</title><body style="margin:0;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px;height:4000px"><p>Synthetic app</p><button onclick="location.hash=\'page-two\'">Open page two</button><p style="margin-top:900px"><input aria-label="Synthetic field"></p></main></body>';
const MESSAGES = Array.from({ length: 24 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Synthetic message ${i + 1}. ` + (i === 19 ? Array.from({ length: 16 }, (_, j) => `Paragraph ${j + 1}. ` + 'A few plain words to fill the line. '.repeat(9)).join('\n\n') : 'A few plain words to fill the line. '.repeat(i % 2 ? 12 : 2)), timestamp: Date.now() / 1000 - 6000 + i * 60 }));

async function open(browser, { width, height = 900 }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-one', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const rows = [row, { ...row, id: 'qa-two', title: 'Synthetic second chat' }];
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(() => {
    if (window !== top) return;
    const shell = 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {}, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith('/fixture-app/')) return r.fulfill({ contentType: 'text/html', body: APP_PAGE });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Nebula' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: rows.find(x => x.id === m[1]) || row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && (window.__wux || window.__wos), null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}

const IMP = 'importer', MAIL = 'wizard-mail', CHATS = 'wizard';
const read = () => {
  const r = q => { const n = [...document.querySelectorAll(q)].find(n => n.getClientRects().length && getComputedStyle(n).visibility === 'visible'); if (!n) return null; const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
  const st = window.WosAppRail?.state, chat = '#stage > .wsp[data-aad-role="chat"]';
  return { left: st?.left || null, right: st?.right || null, mode: document.documentElement.dataset.aadSide, thread: !!document.documentElement.dataset.aadChat, list: r('.aad-side'), chat: r(chat), box: r(chat + ' .ch-compose'), app: r('#stage > .wsp[data-aad-role="app"]') };
};
const apart = (a, b) => !!a && !!b && (a[1] <= b[0] + 1 || b[1] <= a[0] + 1);

async function run(browser, width, check) {
  const start = async () => {
    const { ctx, page, errors } = await open(browser, { width }), t = { ctx, page };
    t.see = async (k, want) => {
      const s = await page.evaluate(read); await page.screenshot({ path: path.join(out, `${width}-${k.replace(/\W+/g, '-')}.png`) });
      const ok = want === 'rail' ? s.mode === 'rail' : s.mode === 'open' && s.list[1] - s.list[0] >= 320 && [s.chat, s.box, s.app].every(b => apart(s.list, b)) && apart(s.box, s.app) && (!s.thread || apart(s.chat, s.app) && s.chat[1] - s.chat[0] >= 359);   // (a new chat's page runs on behind the app)
      check(ok, `${width} ${k}: the list is ${want === 'rail' ? 'folded' : 'docked beside the chat'} (${JSON.stringify(s)})`); return s;
    };
    t.app = id => page.evaluate(id => { window.__wux.openApp(window.WizCore.apps('desktop').APP[id]); }, id).then(() => nap(1500));
    t.chat = id => page.evaluate(id => window.__wux.openThread(id), id).then(() => nap(1500));
    t.rail = (fn, ...a) => page.evaluate(([fn, a]) => { window.WosAppRail[fn](...a); }, [fn, a]).then(() => nap(1500));
    t.click = async sel => { const b = page.locator(sel).filter({ visible: true }).first(); if (!await b.count()) { check(false, `${width}: ${sel} shows`); return; } await b.click(); await nap(900); };
    t.size = w => page.setViewportSize({ width: w, height: 900 }).then(() => nap(900));
    t.done = () => { check(!errors.length, `${width}: no page errors (${errors.join('; ')})`); return ctx.close(); };
    return t;
  };
  for (const at of ['right', 'left']) {
    const t = await start();
    await t.app(IMP); await t.rail('openSplit', CHATS); if (at === 'left') await t.rail('openSide', CHATS, 'left');
    await t.chat('qa-one'); const a = await t.see(`${at} chat`);
    await t.click('.aad-gswap'); const b = await t.see(`${at} swapped`); check(b.left === a.right && b.right === a.left, `${width} ${at}: the sides traded places`);
    await t.chat('qa-two'); await t.see(`${at} swapped, another chat`);
    await t.page.reload(); await nap(5000); await t.see(`${at} swapped, reloaded`);
    await t.click('.aad-tog'); await t.see(`${at} swapped, folded`, 'rail'); await t.click('.aad-rtog'); await t.see(`${at} swapped, unfolded`);
    await t.click('.aad-gswap'); const c = await t.see(`${at} swapped back`); check(String(c.app) === String(a.app), `${width} ${at}: swapped back, the app has its width again (${a.app}, then ${c.app})`);
    await t.size(1000); check((await t.page.evaluate(read)).list === null, `${width} ${at}: 1000 px wide shows one thing`); await t.size(width); await t.see(`${at} wide again`);
    await t.rail('pick', MAIL); if (![(await t.page.evaluate(read)).left, (await t.page.evaluate(read)).right].includes(CHATS)) await t.rail('pick', CHATS);
    await t.see(`${at} another app`);
    // folded by the owner: it stays folded until he unfolds it
    await t.click('.aad-tog'); await t.see(`${at} folded`, 'rail'); await t.chat('qa-one'); await t.see(`${at} folded, another chat`, 'rail');
    await t.size(1000); await t.size(width); await t.see(`${at} folded, wide again`, 'rail');
    await t.click('.aad-cback'); await nap(600); await t.see(`${at} folded, Back`); await t.done();
  }
  const t = await start(); await t.app(IMP); await t.page.evaluate(() => { document.activeElement?.blur(); window.focus(); });
  await t.page.keyboard.press('Alt+KeyL'); await nap(700); await t.rail('openSplit', CHATS); await t.chat('qa-one'); await t.see('key with one app showing'); await t.done();
}

(async () => {
  const browser = await pw.chromium.launch(), fails = [], check = (ok, msg) => { if (!ok) fails.push(msg); };
  try {
    for (const width of (process.env.QA_WIDTHS || '1440,1100,1920').split(',').map(Number)) await run(browser, width, check);
    if (process.env.QA_EXPECT === 'broken') { assert.ok(fails.length, 'expected the broken behaviour'); console.log('broken as expected:\n- ' + fails.join('\n- ')); return; }
    assert.deepEqual(fails, [], fails.join('\n'));
    console.log('ok: the chats list stays docked beside the conversation in Split View');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
