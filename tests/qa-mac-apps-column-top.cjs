'use strict';
// Wizard for Mac: the Apps column on the left starts right under the global title bar (wizard-ux issue 3375). The window
// buttons are in that bar, so the column under it keeps no room for them. Without the bar (a Look worn, or the narrower
// window) the page's top-left corner still belongs to the buttons. Real Chromium on a synthetic box (no owner data,
// every write answered locally), as the Mac app shows it (data-native-chrome="mac", the buttons ending at 80 x 34 and,
// moved down, at 80 x 42), in every arrangement: AI chats alone, beside an app on either side, an app alone, two apps,
// the column at rest and slid out, the chats sidebar folded, Chats left / Apps right, a Look worn, a narrower window.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright [QA_OUT=dir] [QA_WEB=<web dir>] [QA_EXPECT=broken] node tests/qa-mac-apps-column-top.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://mac-apps-column-top.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '', broken = process.env.QA_EXPECT === 'broken';
if (out) fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-calendar', name: 'Calendar', type: 'service', url: '/fixture-app/wizard-calendar', colors: ['#4ccca3', '#62baf0'] },
  { id: 'wizard-messenger', name: 'Messages', type: 'service', url: '/fixture-app/wizard-messenger', colors: ['#4c8ccc', '#62baf0'] }];

async function open(browser, { width, height, top = 34, tweaks = {}, skin = 'nebula' }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-bar', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ skin, top: reported, tweaks }) => {
    if (window !== top) return;
    window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
    // what the Mac app sets on <html>: where the window buttons end
    const set = () => { const s = document.documentElement.style; s.setProperty('--wz-titlebar-left', '80px'); s.setProperty('--wz-titlebar-top', reported + 'px'); };
    if (document.documentElement) set(); else document.addEventListener('readystatechange', set, { once: true });
    const shell = 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: tweaks, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { skin, top, tweaks });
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
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && window.__wux, null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}

// where the column, its heading and the chats sidebar start, and every control or text under the window buttons
const read = top => {
  const y = n => n && n.getClientRects().length ? Math.round(n.getBoundingClientRect().top) : null;
  const q = s => document.querySelector(s), bar = q('.aad-gbar'), shown = !!bar && !bar.hidden && bar.getClientRects().length > 0;
  const vis = n => { const c = getComputedStyle(n); return c.visibility === 'visible' && +c.opacity > 0; };
  const under = [];
  for (let x = 1; x < 80; x += 6) for (let v = 1; v < top; v += 4) {
    const n = document.elementFromPoint(x, v); if (!n) continue;
    const c = n.closest('button, a[href], input, textarea, iframe, [role="button"], [role="tab"]');
    const t = [...n.childNodes].some(k => { if (k.nodeType !== 3 || !k.textContent.trim()) return false; const g = document.createRange(); g.selectNodeContents(k); return [...g.getClientRects()].some(b => x >= b.left && x <= b.right && v >= b.top && v <= b.bottom); });
    if ((c && vis(c)) || t) { const w = (c || n).className || (c || n).tagName; if (!under.includes(w)) under.push(w); }
  }
  const d = document.documentElement.dataset, head = q('.aad-vth'), first = [...document.querySelectorAll('.aad-vone > *, .aad-vtl > *')].find(n => n.getClientRects().length);
  return { mac: d.nativeChrome, side: d.aadPaneSide, edge: d.aadDockEdge, tabs: d.aadTabs, look: d.look || '', bar: shown ? Math.round(bar.getBoundingClientRect().bottom) : null,
    column: y(q('.aad-vt')), folded: d.aadSide === 'rail', one: d.aadOne || '', columnW: Math.round(q('.aad-vt')?.getBoundingClientRect().width || 0), heading: y(head), margin: head ? getComputedStyle(head).marginTop : null, firstRow: y(first), chats: y(q('.aad-side')), under };
};

(async () => {
  const browser = await chromium.launch(), report = {}, errors = [];
  const step = async (page, top, name) => {
    await nap(1300); report[`${top} ${name}`] = await page.evaluate(read, top);
    if (!out) return;
    // (evidence only, after the check: where the Mac app draws its buttons)
    await page.evaluate(top => { const b = document.createElement('div'); b.id = 'qa-lights'; b.style.cssText = `position:fixed;left:13px;top:${top - 20}px;z-index:2147483647;display:flex;gap:8px;pointer-events:none`;
      for (const c of ['#ff5f57', '#febc2e', '#28c840']) { const i = document.createElement('i'); i.style.cssText = `width:12px;height:12px;border-radius:50%;background:${c}`; b.append(i); } document.body.append(b); }, top);
    await page.screenshot({ path: path.join(out, `${top}-${name.replace(/\W+/g, '-')}.png`) });
    await page.evaluate(() => document.getElementById('qa-lights')?.remove());
  };
  const fold = async page => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Alt+KeyL'); await nap(300); };
  const away = page => page.mouse.move(900, 600);   // (the column slides out under the pointer)
  try {
    for (const top of [34, 42]) {
      const { ctx, page, errors: e } = await open(browser, { width: 1440, height: 900, top }); errors.push(e);
      await page.evaluate(() => window.__wux.openThread('qa-bar')); await away(page); await step(page, top, 'chats');
      await page.mouse.move(24, 300); await step(page, top, 'chats, column slid out'); await away(page);
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-messenger')); await step(page, top, 'chats | app');
      await fold(page); await step(page, top, 'chats, folded | app'); await fold(page);
      await page.evaluate(() => window.WosAppRail.swap()); await step(page, top, 'app | chats');
      await page.evaluate(() => window.WosAppRail.close('right')); await step(page, top, 'app alone');
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-calendar')); await step(page, top, 'app | app');
      // without the bar: the page's top-left corner is the buttons' again (one app at a time there, never a split)
      await page.evaluate(() => { document.documentElement.dataset.look = 'qa'; dispatchEvent(new Event('resize')); window.__wux.openThread('qa-bar'); }); await step(page, top, 'no bar: Look worn');
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-messenger'])); await step(page, top, 'no bar: Look worn, app');
      await page.evaluate(() => { delete document.documentElement.dataset.look; dispatchEvent(new Event('resize')); });
      for (const width of [1000, 900, 700]) {
        await page.setViewportSize({ width, height: 800 }); await step(page, top, `no bar: ${width} wide, app`);
        await page.locator('.sec-tile[data-sec="chats"]').filter({ visible: true }).click(); await step(page, top, `no bar: ${width} wide, chats`);
        await page.evaluate(() => window.__wux.openThread('qa-bar')); await step(page, top, `no bar: ${width} wide, chat`);
        await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-messenger'])); await nap(600);
      }
      await ctx.close();
      const two = await open(browser, { width: 1440, height: 900, top, tweaks: { 'wizard/two-sidebars': true } }); errors.push(two.errors);
      await two.page.evaluate(() => window.__wux.openThread('qa-bar')); await away(two.page); await step(two.page, top, 'Chats left, Apps right'); await two.ctx.close();
    }
    if (out) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
    for (const [k, v] of Object.entries(report)) console.log(k.padEnd(34), JSON.stringify(v));
    const fails = [], check = (ok, msg) => { if (!ok) fails.push(msg); };
    for (const [k, c] of Object.entries(report)) {
      check(c.mac === 'mac', `${k}: as in the Mac app`);
      if (c.bar) check(c.margin === '0px' && c.column === c.bar && c.heading === c.bar && (c.chats ?? c.bar) === c.bar, `${k}: the Apps column starts right under the title bar (${c.bar}), level with the chats: column ${c.column}, heading ${c.heading}, chats ${c.chats}`);
      else if (c.edge === 'start') check(parseFloat(c.margin) === parseInt(k) && c.heading >= parseInt(k), `${k}: without the bar the column keeps clear of the buttons (${c.margin})`);
      check(!!c.bar === !k.includes('no bar'), `${k}: the title bar as named`);
      check(c.folded === k.includes('folded'), `${k}: the chats sidebar ${c.folded ? '' : 'not '}folded`);
      check(!c.under.length, `${k}: nothing under the window buttons (${c.under.join(', ')})`);
    }
    if (broken) { console.log('expected on main:\n- ' + fails.join('\n- ')); return; }
    assert.deepEqual(errors.flat(), []); assert.deepEqual(fails, [], fails.join('\n'));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
