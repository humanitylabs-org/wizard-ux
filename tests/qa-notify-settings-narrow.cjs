// Browser proof for wizard-ux issue 2898: on a phone, Settings › Notifications squeezed each app's name and its line
// into a one-letter column whenever the Chats | Badge | Morning report | Off choices just fitted beside it (iPhone
// Pro Max width, or a narrower font). Narrow rows must stack: the name gets the whole row, the choices sit full width
// below and stay inside it. Real phone shell against a synthetic Notifications box; nothing private.
// Run: node tools/fake-setup-api.cjs 42898 & QA_ORIGIN=http://127.0.0.1:42898 [QA_OUT=<dir>] node tests/qa-notify-settings-narrow.cjs
const { chromium } = require('../tools/qa-playwright.cjs'), assert = require('node:assert/strict'), path = require('node:path');
const origin = process.env.QA_ORIGIN, out = process.env.QA_OUT || '';
if (!origin) throw Error('QA_ORIGIN must be an isolated fake-setup-api origin');
const APPS = [
  { id: 'notifications', name: 'Notifications', url: '/notifications/', source: 'apps.json' },
  { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' },
  { id: 'wizard-calendar', name: 'Calendar', url: '/wizard-calendar/', source: 'apps.json' },
];
(async () => {
  const b = await chromium.launch();
  try {
    await (await b.newContext()).request.post(origin + '/__fake/state', { data: { firstRun: false } });
    for (const width of [360, 390, 430]) {
      const c = await b.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
      await c.addInitScript(() => { localStorage.setItem('wux.shell', 'phone'); localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); });
      const send = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      await c.route('**/wizard/v1/bootstrap', r => send(r, { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } }));
      await c.route('**/wizard/v1/apps', r => send(r, { apps: APPS }));
      await c.route('**/notifications/api/**', r => {
        const u = new URL(r.request().url());
        if (u.pathname.endsWith('/api/routes')) return send(r, { routes: {}, saved: true, phone: {}, phone_levels: ['all', 'needs', 'none'] });
        if (u.pathname.endsWith('/api/items')) return send(r, { items: [] });
        if (u.pathname.endsWith('/api/marks')) return send(r, { marks: {} });
        return send(r, { unread: 0, needs: 0 });
      });
      await c.route('**/messenger/api/inbox', r => send(r, { inbox: 1, items: [] }));
      await c.route('**/wizard-calendar/api/inbox', r => send(r, { inbox: 1, items: [] }));
      const p = await c.newPage(), errors = [];
      p.on('pageerror', e => errors.push(String(e)));
      await p.goto(origin + '/wizard-os-home/?shell=phone');
      await p.waitForFunction(() => window.__wos && window.WosBell && window.WosSettings);
      await p.evaluate(() => window.WosBell.discover());
      await p.waitForFunction(() => window.WosBell.routes().some(r => r.id === 'messenger'), null, { timeout: 15000 });
      await p.evaluate(() => window.__wos.openSettings('notifications'));
      await p.waitForTimeout(800);
      const row = p.locator('[data-notify-app="messenger"]').filter({ visible: true }).first();
      await row.waitFor({ timeout: 10000 });
      await row.scrollIntoViewIfNeeded();
      const rows = await p.evaluate(() => [...document.querySelectorAll('[data-notify-app], [data-phone-row]')].filter(e => e.offsetParent).map(e => {
        const r = e.getBoundingClientRect(), t = e.querySelector('.st-tx').getBoundingClientRect(), s = e.querySelector('.st-nr-seg').getBoundingClientRect();
        return { id: e.dataset.notifyApp || 'phone:' + e.dataset.phoneRow, row: Math.round(r.width), name: Math.round(t.width), seg: Math.round(s.width), segRight: s.right - r.right, below: s.top >= t.bottom - 1 };
      }));
      console.log(width, JSON.stringify(rows.slice(0, 2)));
      assert.ok(rows.length >= 4, 'routing and phone rows are on the page');
      for (const r of rows) {
        assert.ok(r.name >= r.row - 16, `${width}px ${r.id}: the name gets the whole row (${r.name} of ${r.row} px)`);
        assert.ok(r.below, `${width}px ${r.id}: the choices sit below the name`);
        assert.ok(r.segRight <= 1, `${width}px ${r.id}: the choices stay inside the row (${r.segRight.toFixed(1)} px over)`);
      }
      if (out) await p.screenshot({ path: path.join(out, `notify-settings-${width}.png`) });
      assert.deepEqual(errors, []);
      await c.close();
    }
    console.log('PASS notification settings rows stack on a phone (360/390/430 px)');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
