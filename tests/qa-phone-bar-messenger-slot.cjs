'use strict';
// The phone bar's Messenger slot on a fresh box without Messenger (wizard-ux issue 2366, a bug against issue 1929), in a
// real browser on a disposable synthetic box (every write is refused or answered by the fixture). A 412 px phone whose
// box has the default AI connection apps (ChatGPT, Claude, Tinfoil: type external, provides ai-connection) and Notes, as
// a stock install does, and no Messenger. The issue's asks:
// 1. AI connection apps and Chats never fill the slot: it reads Home · Chats · (orb) · Messenger · Apps;
// 2. with no Messenger and no real messaging app, tapping the Messenger tile offers to install Messenger (a Get row),
//    and Get installs it: the slot is Messenger from then on;
// 3. a real messaging app (one that provides messaging) still fills the slot when Messenger isn't installed (QA_CASE=other);
// (the desktop's ⌥M takes the same rule, core/phone-bar.js slotApp: tests/phone-bar-messenger-slot.test.mjs)
// Usage: QA_PLAYWRIGHT=<module> [QA_CASE=fresh|other] [QA_SKIN=nebula] [QA_W=412] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-phone-bar-messenger-slot.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-slot-2366.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-slot-evidence');
const CASE = process.env.QA_CASE || 'fresh', SKIN = process.env.QA_SKIN || 'nebula', W = +(process.env.QA_W || 412), H = 892;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const AI = (id, name, extra) => ({ id, name, type: 'external', category: 'system', provides: ['ai-connection', extra] });
// What /wizard/v1/apps lists on a stock install (the connection apps have a page of their own).
const BOX = [AI('wizard-chatgpt', 'ChatGPT', 'chatgpt-subscription'), AI('wizard-claude', 'Claude', 'claude-subscription'), AI('wizard-tinfoil', 'Tinfoil', 'tinfoil-api-key'),
  { id: 'notes', name: 'Notes', type: 'view', category: 'app', provides: [] },
  ...(CASE === 'other' ? [{ id: 'wizard-whatsapp', name: 'WhatsApp', type: 'service', category: 'app', provides: ['messaging'] }] : [])];
const installed = BOX.map(a => ({ ...a }));
// The App Store's listing: Messenger (not installed) and the installed apps.
const INDEX = [{ id: 'messenger', name: 'Messenger', type: 'service', category: 'app', has_view: true, provides: ['messaging'] }, ...BOX.filter(a => a.type !== 'external')]
  .map(a => ({ ...a, repo: `humanitylabs-org/${a.id === 'messenger' ? 'wizard-messenger' : a.id}`, commit: 'a'.repeat(40), source: 'index', version: '1.0.0', summary: a.name + ' app' }));
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const report = { origin, web, case: CASE, width: W, steps: {} };
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [], installs: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  const jobs = {};
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
    }, { skin: SKIN });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = installed.find(a => p.startsWith(`/${a.id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app.name) });
      }
      // The App Manager's install job (the Store's own Get): 202 installing, then installed after a read.
      const inst = p.match(/^\/wizard-os-home\/store-install\/([a-z0-9-]+)$/);
      if (inst && method === 'POST') {
        const b = q.postDataJSON(); entry.installs.push({ id: inst[1], body: b });
        jobs[inst[1]] = { reads: 0, selection: { source: b.source, repo: b.repo, commit: b.commit, operation: b.operation } };
        return r.fulfill({ status: 202, json: { state: 'installing', started: Date.now() / 1000 } });
      }
      if (inst && method === 'GET' && jobs[inst[1]]) {
        const j = jobs[inst[1]];
        if (++j.reads < 2) return r.fulfill({ json: { state: 'installing', selection: j.selection } });
        const row = INDEX.find(x => x.id === inst[1]); if (!installed.some(a => a.id === row.id)) installed.push({ id: row.id, name: row.name, type: row.type, category: row.category, provides: row.provides });
        return r.fulfill({ json: { state: 'installed', selection: j.selection } });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: installed.map(a => ({ ...a, url: `/${a.id}/`, source: 'apps.json', repo: `humanitylabs-org/${a.id === 'messenger' ? 'wizard-messenger' : a.id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix + 'store-data/wizard/v1/index/search') {
        const off = +(u.searchParams.get('offset') || 0);
        return r.fulfill({ json: { apps: INDEX.slice(off, off + 100), next_offset: null } });
      }
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    // the box's own list read (provides and type trusted)
    await page.waitForFunction(() => !!window.WizCore.apps('mobile').APP['wizard-chatgpt']?.provides?.length, null, { timeout: 15000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(800);
    const labels = () => page.evaluate(() => [...document.querySelectorAll('#dock .sec-tile .sec-nm')].map(n => n.textContent.trim()));
    const shot = async name => { await nap(300); await page.screenshot({ path: path.join(out, `${CASE}-${W}-${name}.png`) }); };
    const slotOf = () => page.evaluate(() => ({ phone: WizCore.phoneSections?.slotId?.() ?? null, def: WizCore.phoneBar.defaultSlot(WizCore.apps('mobile').APP, WizCore.apps('mobile').APPS, 'wizard') }));
    // 1 / 3. The bar.
    const bar = await labels(), slot = await slotOf();
    report.steps.bar = { labels: bar, slot };
    await shot('bar');
    if (CASE === 'other') {
      assert.deepEqual(bar, ['Home', 'AI Chats', 'Messages', 'Apps'], '3. a real messaging app fills the slot, unpinned so it still reads Messages ' + JSON.stringify(bar));
      assert.equal(slot.def, 'wizard-whatsapp');
    } else {
      assert.deepEqual(bar, ['Home', 'AI Chats', 'Messages', 'Apps'], '1. the slot reads Messages, not an AI connection app ' + JSON.stringify(bar));
      assert.equal(slot.def, '', '1. no app fills the slot');
      // 2. A tap on Messenger offers to install it.
      await page.locator('#dock .sec-tile[data-sec="slot"]').click();
      await page.waitForSelector('#appsPanel:not([hidden]) [data-apget-app="messenger"]', { timeout: 15000 });
      const offer = await page.evaluate(() => { const b = document.querySelector('#appsPanel [data-apget-app="messenger"]'); const row = b.closest('.ap-row'); return { text: row.textContent.trim(), btn: b.textContent.trim(), state: b.dataset.state, firstInBody: !!row.closest('[data-apbody]') && [...document.querySelectorAll('#appsPanel [data-apbody] .ap-row')][0] === row }; });
      report.steps.offer = offer;
      await shot('offer');
      assert.equal(offer.state, 'get', '2. a Get button for Messenger ' + JSON.stringify(offer));
      assert.ok(offer.firstInBody, '2. the offer is the first row of the slot\'s menu');
      await page.locator('#appsPanel [data-apget-app="messenger"]').click();
      await page.waitForFunction(() => document.querySelector('#appsPanel [data-apget-app="messenger"]')?.dataset.state === 'open', null, { timeout: 60000 });
      report.steps.installs = entry.installs.map(x => x.id);
      assert.deepEqual(entry.installs.map(x => x.id), ['messenger'], '2. Get installs Messenger');
      await page.locator('#appsPanel [data-apget-app="messenger"]').click(); await nap(1500);
      const after = await labels(), s2 = await slotOf();
      report.steps.after = { labels: after, slot: s2 };
      await shot('after');
      assert.equal(s2.def, 'messenger', '2. Messenger fills the slot once installed');
      assert.equal(after[2], 'Messages', 'unpinned: still the generic Messages label');
    }
    report.steps.errors = entry.errors;
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) {
    report.ok = false; report.error = String(e && e.stack || e);
    try { if (page) await page.screenshot({ path: path.join(out, `${CASE}-${W}-fail.png`) }); } catch (_) {}
  } finally {
    fs.writeFileSync(path.join(out, `${CASE}-${W}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }
})();
