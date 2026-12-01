// Browser proof for wizard-os issue 1197 (switch wizard/phone-notify-choice, off by default): the real shell at phone
// size, Settings › Notifications, against a synthetic Notifications box (routes + phone levels kept like notifications
// mcp/tools.py) and synthetic apps. Nothing private, every write stays in this page.
// Run: node tools/fake-setup-api.cjs 41197 & QA_ORIGIN=http://127.0.0.1:41197 QA_OUT=<dir> node tests/qa-phone-notify-choice.cjs
const { chromium } = require('../tools/qa-playwright.cjs'), assert = require('node:assert/strict'), path = require('node:path');
const origin = process.env.QA_ORIGIN, out = process.env.QA_OUT || '';
if (!origin) throw Error('QA_ORIGIN must be an isolated fake-setup-api origin');
const ID = 'wizard/phone-notify-choice';
const APPS = [
  { id: 'notifications', name: 'Notifications', url: '/notifications/', source: 'apps.json' },
  { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' },
  { id: 'wizard-calendar', name: 'Calendar', url: '/wizard-calendar/', source: 'apps.json' },
];
(async () => {
  const b = await chromium.launch();
  try {
    const box = { routes: {}, phone: {}, posts: [] };
    const c = await b.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36' });
    await c.addInitScript(() => { localStorage.setItem('wux.shell', 'phone'); localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); });
    const send = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await c.route('**/wizard/v1/bootstrap', r => send(r, { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } }));
    await c.route('**/wizard/v1/apps', r => send(r, { apps: APPS }));
    await c.route('**/notifications/api/**', async r => {
      const u = new URL(r.request().url()), m = r.request().method();
      if (u.pathname.endsWith('/api/routes')) {
        if (m === 'POST') { const d = JSON.parse(r.request().postData()); box.posts.push(d); Object.assign(box.routes, d.routes || {}); Object.assign(box.phone, d.phone || {}); }
        return send(r, { routes: box.routes, saved: true, phone: box.phone, phone_levels: ['all', 'needs', 'none'] });
      }
      if (u.pathname.endsWith('/api/items')) return send(r, { items: [] });
      if (u.pathname.endsWith('/api/marks')) return send(r, { marks: {} });
      return send(r, { unread: 0, needs: 0 });
    });
    await c.route('**/messenger/api/inbox', r => send(r, { inbox: 1, items: [{ key: 'chat:1', title: 'Ana', text: 'Lunch?', time: Math.floor(Date.now() / 1000) }] }));
    await c.route('**/wizard-calendar/api/inbox', r => send(r, { inbox: 1, items: [] }));
    const p = await c.newPage(), errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await c.request.post(origin + '/__fake/state', { data: { firstRun: false } });
    await p.goto(origin + '/wizard-os-home/?shell=phone');
    await p.waitForFunction(() => window.__wos && window.WosExperience && window.WosBell && window.WosSettings);
    await p.waitForFunction(() => (window.WosBell.routes() || []).length >= 1, null, { timeout: 15000 });
    await p.evaluate(() => window.WosBell.discover());
    await p.waitForFunction(() => window.WosBell.routes().some(r => r.id === 'messenger'), null, { timeout: 15000 });
    const open = async () => {
      await p.evaluate(() => window.__wos.openSettings ? window.__wos.openSettings('notifications') : window.WosSettings);
      await p.waitForTimeout(800);
    };
    const shot = async name => { if (out) { const el = p.locator('.st-page:has([data-notify-app])').filter({ visible: true }).first(); await p.screenshot({ path: path.join(out, name), fullPage: false }); return el; } };
    await open();
    await p.locator('[data-notify-app="messenger"]').filter({ visible: true }).first().waitFor({ timeout: 10000 });
    // Switch off: Settings › Notifications exactly as before, nothing written.
    console.log('tweaks:', await p.evaluate(() => document.documentElement.dataset.tweaks));
    assert.equal(await p.locator('.st-phone-buzz').count(), 0, 'switch off: no On your phone group');
    assert.equal(box.posts.filter(d => d.phone).length, 0);
    await p.locator('[data-notify-app="notifications"]').filter({ visible: true }).first().scrollIntoViewIfNeeded();
    await shot('before.png');
    // Switch on (the Tracker card's Try it does this): the group appears with the defaults and the hint.
    await p.evaluate(id => window.WosExperience.toggle(id), ID);
    await p.waitForTimeout(1200);
    const group = p.locator('.st-phone-buzz').filter({ visible: true }).first();
    await group.waitFor({ timeout: 10000 });
    const hint = (await group.locator('[data-phone-hint]').textContent()).trim();
    console.log('hint on:', hint);
    assert.equal(hint, 'Reaches your Android phone: every chat reply, Notifications that need you, everything from Messenger and important items from Calendar.');
    const level = id => group.locator(`[data-phone-src="${id}"][aria-checked="true"]`).getAttribute('data-phone-to');
    assert.deepEqual([await level('chats'), await level('notifications'), await level('messenger'), await level('wizard-calendar')], ['all', 'needs', 'all', 'needs']);
    await group.scrollIntoViewIfNeeded();
    await shot('after.png');
    // A tap saves one source on the box and the hint follows.
    await group.locator('[data-phone-src="messenger"][data-phone-to="needs"]').tap();
    await group.locator('[data-phone-src="chats"][data-phone-to="none"]').tap();
    await p.waitForTimeout(1000);
    assert.deepEqual(box.phone, { messenger: 'needs', chats: 'none' }, 'saved on the box');
    assert.ok(box.posts.every(d => !d.routes || !d.phone), 'phone levels and routes are never mixed in one write');
    const hint2 = (await p.locator('.st-phone-buzz [data-phone-hint]').filter({ visible: true }).first().textContent()).trim();
    console.log('hint after taps:', hint2);
    assert.equal(hint2, 'Reaches your Android phone: Notifications that need you and important items from Calendar and Messenger.');
    // Another device changed Calendar: this one shows it after its next sync.
    box.phone['wizard-calendar'] = 'none';
    await p.evaluate(() => window.WosBell.phone.sync(true)); await p.waitForTimeout(800);
    assert.equal(await p.locator('.st-phone-buzz [data-phone-src="wizard-calendar"][aria-checked="true"]').filter({ visible: true }).first().getAttribute('data-phone-to'), 'none');
    // Switch off again: the group goes, the routing rows stay.
    await p.evaluate(id => window.WosExperience.toggle(id), ID); await p.waitForTimeout(1200);
    assert.equal(await p.locator('.st-phone-buzz').filter({ visible: true }).count(), 0);
    assert.ok(await p.locator('[data-notify-app="messenger"]').filter({ visible: true }).count());
    assert.deepEqual(errors, []);
    console.log('PASS phone notify choice: off = unchanged, on = per-source levels saved on the box with the hint');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
