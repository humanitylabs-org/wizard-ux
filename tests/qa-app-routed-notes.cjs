'use strict';
// Notifications an app posts for itself follow that app's own choice (wizard-ux issue 2553) in a real browser,
// disposable synthetic box only. Messenger posts each new message to Notifications (`from: messenger`, tag
// `app:messenger`); Settings › Notifications has Messenger = Badge and Notifications = Chats (Miguel's box, 8 Dec 2026).
// Phone 412x915 and the desktop, Nebula: Chats lists none of Messenger's items (no "N alerts from <agent>" pile), the
// agent's own alerts stay in Chats, and Messenger's items count on Messenger instead. QA_SLOW=<ms> delays the box's app
// list (a slow box, or the first load of a device that never saw the list) so the notes arrive before it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://app-routed-notes-2553.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'app-routed-notes-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SLOW = Number(process.env.QA_SLOW || 0);
// QA_APPS=partial: the app list this device holds lacks Messenger (as on Miguel's device, 8 Dec 2026), so only the
// box's saved Messenger choice and the items' own `app:messenger` tag say whose they are.
const PARTIAL = process.env.QA_APPS === 'partial';
fs.mkdirSync(out, { recursive: true });
const sec = Math.floor(Date.now() / 1000), nap = ms => new Promise(r => setTimeout(r, ms));
const WHO = ['Edward Rushing', 'Kaew', 'Accelerator 3.0 Beta Testers'];
// What GET /notifications/api/items?view=all serves for them on a box (Notifications 2.29.0: `from` from the app tag).
const notes = () => [
  ...Array.from({ length: 45 }, (_, k) => ({ id: `qa-m${k}`, title: WHO[k % 3], message: `Message ${k + 1}`, time: sec - 600 - k * 60, priority: 3,
    tags: ['app:messenger'], from: 'messenger', link: '', read: false, archived: false })),
  { id: 'qa-o1', title: 'Backup verified', message: 'Nightly backup verified.', time: sec - 300, priority: 3, read: false, archived: false },
  { id: 'qa-o2', title: 'Disk check', message: 'Disk is 41% full.', time: sec - 400, priority: 3, read: false, archived: false },
];
// QA_ROUTE=chats: Messenger set to Chats instead; its items are then in Chats, under Messenger's name (never the agent's).
const MROUTE = process.env.QA_ROUTE || 'badge', ROUTES = { messenger: MROUTE, notifications: 'chats' };
const report = { origin, web, slow: SLOW, partial: PARTIAL, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', entry = { shell, errors: [], refused: [] }; report.cases.push(entry);
      const NOTES = notes();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone, shell, mix }) => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, shell, mix: { 'wizard/desktop-chats': true, ...Object.fromEntries((process.env.QA_MIX || '').split(',').filter(Boolean).map(t => [t, true])) } });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url() }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/notifications/api/routes') return r.fulfill({ json: { routes: ROUTES, saved: true } });
            entry.refused.push({ method, path: p }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p === '/notifications/api/routes') return r.fulfill({ json: { routes: ROUTES, defaults: {}, phone: {}, saved: true } });
          if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') {
            if (SLOW) await nap(SLOW);
            return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, ...(PARTIAL ? [] : [{ id: 'messenger', name: 'Messenger', type: 'app', source: 'apps.json', url: '/messenger/' }])] } });
          }
          if (p === '/messenger/api/inbox') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p.startsWith('/messenger/')) return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 1, null, { timeout: 15000 }).catch(() => {});
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        await nap(SLOW + 4000);
        const got = await page.evaluate(() => {
          const B = window.WosBell, items = B.items();
          const rows = [...document.querySelectorAll('.ch-list [data-chnotif-group], .ch-list [data-chnotif]')].filter(e => e.getClientRects().length)
            .map(e => e.textContent.replace(/\s+/g, ' ').trim().slice(0, 120));
          return { inChats: items.length, messengerInChats: items.filter(i => /^qa-m/.test(i.id)).length, ownInChats: items.filter(i => /^qa-o/.test(i.id)).length,
            from: items.filter(i => /^qa-m/.test(i.id)).map(i => i.from || '').slice(0, 1), route: B.route?.('messenger'), rows,
            badge: window.WizCore?.workspaceNav?.label?.('messenger') || '' };
        });
        entry.got = got;
        await page.screenshot({ path: path.join(out, `${shell}-chats.png`) });
        assert.equal(got.ownInChats, 2, `${shell}: the agent's own alerts stay in Chats`);
        if (MROUTE === 'badge') {
          assert.equal(got.messengerInChats, 0, `${shell}: Messenger is set to Badge, so none of its 45 items is in Chats`);
          assert.ok(!got.rows.some(t => /45 alerts/.test(t)), `${shell}: no "45 alerts from …" pile`);
          assert.equal(got.badge, '45', `${shell}: the 45 count on Messenger's badge`);
        } else {
          assert.equal(got.messengerInChats, 45, `${shell}: Messenger is set to Chats, so its 45 items are in Chats`);
          assert.ok(got.rows.some(t => /Messenger/.test(t)) && !got.rows.some(t => /4[57] alerts from (Wizard|Oscar)/.test(t)), `${shell}: their pile is named Messenger, never the agent`);
        }
        assert.deepEqual(entry.errors, [], `${shell}: no page errors`);
        entry.pass = true;
      } finally { await context.close(); }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.cases.map(c => ({ shell: c.shell, pass: !!c.pass, got: c.got, errors: c.errors.slice(0, 3) })), null, 1));
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
