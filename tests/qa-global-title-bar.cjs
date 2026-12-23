'use strict';
// One global desktop title bar across apps (wizard-ux issue 3219, switch wizard/global-title-bar, off by default) in a
// real browser, on the AI apps desktop with a synthetic box (no owner data, every write answered locally):
//   - switch on, wide (1440x900): one bar across the top; the Wizard's name as text (no hat), the active pane's app
//     name, then Search and the window arrangement buttons on the right. Alone and in Split View (a chat beside
//     Calendar) the controls keep their place; a click in the chat and a click inside Calendar's own frame change only
//     the app name; never a second bar. Search opens the shell's search & launch. Nothing is covered by the bar.
//   - switch on, wide, Split View of two apps (Calendar alone, then the Apps column's Open in split view with Mail): a
//     click and typing in each app's frame name that app; Full screen shows the active app alone, Half screen brings
//     the split back; Search and the buttons never move.
//   - switch on, narrow (900x800) and the phone (390x844): no bar, the phone's navigation as before.
//   - switch off (1440): no bar, the layout exactly as on main.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-global-title-bar.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://global-title-bar.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-global-title-bar');
const ID = 'wizard/global-title-bar';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-calendar', name: 'Calendar', type: 'service', url: '/fixture-app/wizard-calendar', colors: ['#4ccca3', '#62baf0'] },
  { id: 'wizard-mail', name: 'Mail', type: 'service', url: '/fixture-app/wizard-mail', colors: ['#4c8ccc', '#62baf0'] }];

async function open(browser, { width, height, on, phone = false }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-bar', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ mix, phone }) => {
    if (window !== top) return;
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { mix: on ? { [ID]: true } : {}, phone });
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

// what the top of the window shows
const read = () => {
  const r = n => { if (!n || !n.getClientRects().length) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const bar = document.querySelector('.aad-gbar'), shown = !!bar && !bar.hidden && !!bar.getClientRects().length;
  const modes = bar?.querySelector('.aad-modes');
  return {
    bars: [...document.querySelectorAll('.aad-gbar')].filter(b => !b.hidden && b.getClientRects().length).length,
    shown, bar: shown ? r(bar) : null,
    name: shown ? bar.querySelector('.aad-wsn')?.textContent : null,
    nameIcons: shown ? bar.querySelectorAll('.aad-ws img, .aad-ws .aad-wsd').length : null,
    app: shown ? bar.querySelector('.aad-gapp')?.textContent : null,
    ws: r(bar?.querySelector('.aad-ws')), find: r(bar?.querySelector('.aad-gfind')),
    modes: modes ? [...modes.querySelectorAll('[data-mode]')].map(b => ({ ...r(b), mode: b.dataset.mode, pressed: b.getAttribute('aria-pressed') })) : [],
    modesVisible: !!modes && getComputedStyle(modes).visibility === 'visible',
    sideTop: r(document.querySelector('.aad-side'))?.y ?? null, railTop: r(document.querySelector('.aad-vt'))?.y ?? null,
    stageTop: r(document.querySelector('#stage'))?.y ?? null,
    nameInSidebar: !!document.querySelector('.aad-sh > .aad-ws'),
    paneHeads: [...document.querySelectorAll('.aad-ctop, .aad-ptop')].filter(n => n.getClientRects().length && n.getBoundingClientRect().width > 0).map(n => ({ cls: n.className, y: Math.round(n.getBoundingClientRect().y), buttons: n.querySelectorAll('button').length })),
    phoneBar: !!document.querySelector('[data-aad-phone-bar]') || document.documentElement.hasAttribute('data-aad-phone-bar'),
  };
};

(async () => {
  const browser = await chromium.launch(), report = {};
  try {
    // switch off, wide: exactly as before
    {
      const { ctx, page, errors } = await open(browser, { width: 1440, height: 900, on: false });
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-calendar')); await nap(1500);
      await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
      report.off = await page.evaluate(read); report.off.errors = errors;
      await page.screenshot({ path: path.join(out, 'desktop-1440-split-off.png') });
      await ctx.close();
    }
    // switch on, wide
    {
      const { ctx, page, errors } = await open(browser, { width: 1440, height: 900, on: true });
      const c = report.on = { errors };
      c.home = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, 'desktop-1440-home-on.png') });
      await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
      c.thread = await page.evaluate(read);
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-calendar')); await nap(1500);
      await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
      c.split = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, 'desktop-1440-split-on.png') });
      // a stock bar notice (the Update ready pill, mounted in #bar .bar-r) shares the row: never over the bar's controls
      c.pill = await page.evaluate(() => {
        const b = document.createElement('button'); b.className = 'qa-pill'; b.textContent = 'Update ready · Thread · Reload now'; document.querySelector('#bar .bar-r').prepend(b);
        const box = n => n.getBoundingClientRect(), p = box(b), hit = n => { const r = box(n); return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
        const over = n => { const r = box(n); return r.width > 0 && p.left < r.right && p.right > r.left && p.top < r.bottom && p.bottom > r.top; };
        const ctl = [...document.querySelectorAll('.aad-gbar .aad-ws, .aad-gbar .aad-gapp, .aad-gbar .aad-gfind, .aad-gbar [data-mode]')];
        const res = { shown: p.width > 0, overlaps: ctl.filter(over).map(n => n.className), clickable: ctl.filter(n => n.matches('button') && getComputedStyle(n.closest('.aad-modes') || n).visibility === 'visible').every(hit) };
        b.remove(); return res;
      });
      // a click inside Calendar's own frame
      const frame = page.frames().find(f => f.url().includes('/fixture-app/wizard-calendar'));
      await frame.click('button'); await nap(600);
      c.appActive = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, 'desktop-1440-split-app-active.png') });
      // a click in the chat column
      const msg = page.locator('.ch-msgs').filter({ visible: true }).first();
      await msg.click({ position: { x: 40, y: 40 } }); await nap(600);
      c.chatActive = await page.evaluate(read);
      // the arrangement buttons still work from the bar: Full screen, then Half screen back
      await page.locator('.aad-gbar [data-mode="full"]').click(); await nap(700);
      c.full = await page.evaluate(read);
      await page.screenshot({ path: path.join(out, 'desktop-1440-full-on.png') });
      await page.locator('.aad-gbar [data-mode="half"]').click(); await nap(700);
      c.half = await page.evaluate(read);
      // Search: the shell's search & launch
      await page.locator('.aad-gbar .aad-gfind').click(); await nap(600);
      c.search = await page.evaluate(() => ({ open: !!document.querySelector('#palInput') && document.activeElement?.id === 'palInput', placeholder: document.querySelector('#palInput')?.placeholder }));
      await page.screenshot({ path: path.join(out, 'desktop-1440-search-on.png') });
      await page.keyboard.press('Escape'); await nap(300);
      // the name's menu still opens, under the bar
      await page.locator('.aad-gbar .aad-ws').click(); await nap(500);
      c.menu = await page.evaluate(() => { const m = document.querySelector('.aad-wspop, .wws-menu, [role="menu"]'); if (!m) return null; const b = m.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height) }; });
      await page.screenshot({ path: path.join(out, 'desktop-1440-menu-on.png') });
      await ctx.close();
    }
    // switch on, wide, Split View of two apps
    {
      const { ctx, page, errors } = await open(browser, { width: 1440, height: 900, on: true });
      const c = report.two = { errors };
      const st = () => page.evaluate(() => ({ ...(() => { const s = window.WosAppRail?.state; return { split: !!s?.split, left: s?.left || null, right: s?.right || null }; })(), pressed: [...document.querySelectorAll('.aad-gbar [data-mode]')].map(b => b.dataset.mode + '=' + b.getAttribute('aria-pressed')).join(' ') }));
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-calendar'])); await nap(1500);
      c.alone = { ...(await page.evaluate(read)), ...(await st()) };
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-mail')); await nap(2000);
      c.split = { ...(await page.evaluate(read)), ...(await st()) };
      await page.screenshot({ path: path.join(out, 'desktop-1440-two-apps-on.png') });
      const fr = id => page.frames().find(f => f.url().includes('/fixture-app/' + id));
      c.clicks = [];
      for (const id of ['wizard-mail', 'wizard-calendar', 'wizard-mail']) { await fr(id).click('input'); await page.keyboard.type('hi'); await nap(700); c.clicks.push([id, (await page.evaluate(read)).app]); }
      await page.screenshot({ path: path.join(out, 'desktop-1440-two-apps-mail-active.png') });
      await page.locator('.aad-gbar [data-mode="full"]').click(); await nap(1200);
      c.full = { ...(await page.evaluate(read)), ...(await st()) };
      await page.locator('.aad-gbar [data-mode="half"]').click(); await nap(1500);
      c.half = { ...(await page.evaluate(read)), ...(await st()) };
      await ctx.close();
    }
    // switch on, narrow window and phone: no bar
    for (const [width, height, phone] of [[900, 800, false], [390, 844, true]]) {
      const { ctx, page, errors } = await open(browser, { width, height, on: true, phone });
      report['on' + width] = { ...(await page.evaluate(read)), errors };
      await page.screenshot({ path: path.join(out, `${phone ? 'phone' : 'desktop'}-${width}-on.png`) });
      await ctx.close();
    }
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 1));

    const o = report.off;
    assert.equal(o.bars, 0, 'off: no bar'); assert.ok(o.nameInSidebar, 'off: the name stays in the sidebar'); assert.equal(o.stageTop, 44, 'off: the desks start where they did'); assert.equal(o.sideTop, 0);
    const c = report.on;
    for (const k of ['home', 'thread', 'split', 'appActive', 'chatActive', 'full', 'half']) {
      const s = c[k];
      assert.equal(s.bars, 1, `${k}: one bar`);
      assert.deepEqual({ x: s.bar.x, y: s.bar.y, w: s.bar.w }, { x: 0, y: 0, w: 1440 }, `${k}: across the whole window`);
      assert.equal(s.name, 'Nebula', `${k}: the Wizard's given name`); assert.equal(s.nameIcons, 0, `${k}: no icon by the name`);
      assert.ok(!s.nameInSidebar, `${k}: no second name in the sidebar`);
      assert.deepEqual(s.find, c.home.find, `${k}: Search keeps its place`); assert.deepEqual(s.ws, c.home.ws, `${k}: the name keeps its place`);
      assert.ok(s.find.x > 1300, `${k}: Search on the right`);
      for (const b of s.modes) assert.ok(b.x > s.find.x, `${k}: the arrangement after Search`);
      for (const h of s.paneHeads) assert.ok(h.y >= s.bar.h, `${k}: ${h.cls} sits under the bar, not under it`);
      assert.ok(s.sideTop === null || s.sideTop >= s.bar.h, `${k}: the sidebar starts under the bar`);
      assert.ok(s.railTop === null || s.railTop >= s.bar.h, `${k}: the Apps column starts under the bar`);
    }
    assert.ok(c.pill.shown && !c.pill.overlaps.length && c.pill.clickable, `an Update ready notice never covers the bar's controls (${JSON.stringify(c.pill)})`);
    assert.equal(c.home.app, 'Chats'); assert.equal(c.thread.app, 'Chats');
    assert.ok(c.split.modesVisible && c.split.modes.length === 2, 'Split View: the arrangement buttons show');
    assert.deepEqual(c.split.modes.map(b => [b.x, b.y]), c.half.modes.map(b => [b.x, b.y]), 'the arrangement buttons keep their place');
    assert.equal(c.appActive.app, 'Calendar', 'a click inside Calendar names Calendar');
    assert.equal(c.chatActive.app, 'Chats', 'a click in the chat names Chats');
    assert.ok(c.split.paneHeads.some(h => h.cls.includes('aad-ptop') && h.buttons >= 1), 'Calendar keeps its own header and actions');
    assert.equal(c.full.modes.find(b => b.mode === 'full').pressed, 'true', 'Full screen from the bar');
    assert.equal(c.half.modes.find(b => b.mode === 'half').pressed, 'true', 'Half screen from the bar');
    assert.ok(c.search.open, 'Search opens the search & launch field');
    assert.ok(c.menu && c.menu.y >= c.home.bar.h, 'the name\'s menu opens under the bar');
    const t = report.two;
    for (const k of ['alone', 'split', 'full', 'half']) {
      assert.equal(t[k].bars, 1, `two apps ${k}: one bar`); assert.deepEqual(t[k].find, c.home.find, `two apps ${k}: Search keeps its place`);
      assert.ok(t[k].modesVisible && t[k].modes.length === 2, `two apps ${k}: the arrangement buttons show`);
    }
    assert.ok(t.split.split && t.split.pressed === 'full=false half=true', 'two apps: Split View, Half screen pressed');
    assert.deepEqual(t.clicks, [['wizard-mail', 'Mail'], ['wizard-calendar', 'Calendar'], ['wizard-mail', 'Mail']], 'a click and typing in each app names it');
    assert.ok(!t.full.split && t.full.pressed === 'full=true half=false' && t.full.app === 'Mail', 'Full screen: the active app (Mail) alone');
    assert.ok(t.half.split && t.half.pressed === 'full=false half=true', 'Half screen: Split View again');
    for (const k of ['on900', 'on390']) { assert.equal(report[k].bars, 0, `${k}: no bar (the phone's navigation)`); assert.ok(report[k].stageTop === null || report[k].stageTop <= 44, `${k}: nothing moved down`); }
    for (const k of ['off', 'on', 'two', 'on900', 'on390']) assert.deepEqual(report[k].errors, [], `${k}: no page errors`);
    console.log('ok: one global title bar on the wide desktop; none on the phone, the narrow window or with the switch off');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
