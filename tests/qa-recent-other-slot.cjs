'use strict';
// A bar slot's app menu never lists, in Recent, the app showing in the other bar slot (wizard-ux issue 2463), in a real
// browser on a disposable synthetic box (every write is refused or answered by the fixture). Phone 412x844 with touch.
// The issue's acceptance: Messenger in the Messenger slot, Notes in the Apps slot → the Apps menu has no Messenger row
// in Recent, the Messenger slot's menu no Notes row; pick Notes into the Messenger slot (Messenger leaves the bar) →
// the Apps menu ends Recent with Messenger (no ×), and a tap on it opens Messenger. Pinned, search, All apps unchanged.
// QA_STAGE=baseline: for a QA_WEB of origin/main before the change, it records the menus and asserts the old rows.
// Usage: QA_PLAYWRIGHT=<module> [QA_STAGE=candidate|baseline] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_WIDTH=412]
//        node tests/qa-recent-other-slot.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://recent-other-slot-2463.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'recent-other-slot-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 412), ON = process.env.QA_STAGE !== 'baseline';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${WIDTH}-${ON ? 'candidate' : 'baseline'}`;
const report = { origin, web, skin: SKIN, width: WIDTH, stage: ON ? 'candidate' : 'baseline', steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page, failed = null;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: {}, skin: SKIN, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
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
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const cdp = await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); const f = path.join(out, `${tag}-${name}.png`); await page.screenshot({ path: f }); return f; };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    // The open menu's sections top to bottom: Pinned rows, then Recent rows, each with its marks.
    const menu = () => page.evaluate(() => {
      const ap = document.getElementById('appsPanel'); if (!ap || ap.hidden || !ap.getClientRects().length) return null;
      const out = { target: ap.dataset.target, recent: [], heads: [...ap.querySelectorAll('.ap-ht')].map(h => h.textContent.trim()) };
      let sec = '';
      for (const el of ap.querySelectorAll('.ap-ht, .ap-row')) {
        if (el.classList.contains('ap-ht')) { sec = el.textContent.trim(); continue; }
        if (sec !== 'Recent') continue;
        out.recent.push({ id: el.dataset.aprow, x: !!el.querySelector('[data-apx]'), cur: el.classList.contains('ap-cur'), base: el.classList.contains('ap-home') });
      }
      return out;
    });
    const P = () => page.evaluate(() => ({ slotId: window.WizCore.phoneSections.slotId(), current: window.WizCore.phoneSections.current() }));
    const step = async name => { const m = await menu(), p = await P(); report.steps[name] = { menu: m, ...p }; return { m, p }; };
    const openSlotMenu = async () => { for (let k = 0; k < 3 && (await P()).current !== 'slot'; k++) await tap(tile('slot')); await tap(tile('slot')); if (!(await menu())) await tap(tile('slot')); };
    const last = m => m && m.recent[m.recent.length - 1];

    const ids = m => (m ? m.recent : []).map(r => r.id);
    const openMenu = async sec => { await page.evaluate(() => window.WizCore.appsPanel.close()); await nap(300); for (let k = 0; k < 3 && (await P()).current !== sec; k++) await tap(tile(sec)); await tap(tile(sec)); if (!(await menu())) await tap(tile(sec)); };
    const pickAll = async name => { await page.locator('#appsPanel [data-apall]').click(); await nap(400); await page.locator(`#appsPanel button[data-apopen]:has(.ap-nm:text-is("${name}"))`).click(); await nap(1400); };
    const front = () => page.evaluate(() => window.WizCore.appsPanel.front());
    // Notes in the Apps slot (All apps in the Apps menu), Messenger in the Messenger slot (its default).
    await tap(tile('apps')); if (!(await menu())) await tap(tile('apps'));
    await pickAll('Notes');
    assert.equal(await front(), 'notes', 'Notes shows in the Apps slot');
    await tap(tile('slot')); let p = await P(); assert.equal(p.slotId, 'messenger', 'Messenger in its slot ' + JSON.stringify(p));
    // 1. The Apps menu: no Messenger row in Recent; its own Notes stays, marked current (3).
    await openMenu('apps'); let { m } = await step('1-apps-menu');
    report.shots = { apps: await shot('1-apps-menu') };
    if (ON) {
      assert.ok(!ids(m).includes('messenger'), '1. no Messenger row in the Apps menu\'s Recent ' + JSON.stringify(m));
      assert.ok(m.recent.some(r => r.id === 'notes' && r.cur), '3. the Apps slot\'s Notes is marked current ' + JSON.stringify(m));
    } else assert.ok(ids(m).includes('messenger'), 'baseline: Messenger listed ' + JSON.stringify(m));
    // 4. Pinned, search and All apps unchanged: search still finds Messenger, All apps lists it.
    await page.locator('#appsPanel [data-apq]').fill('Mess'); await nap(300);
    const hits = await page.evaluate(() => [...document.querySelectorAll('#appsPanel [data-aprow]')].map(e => e.dataset.aprow));
    report.steps.search = hits; assert.deepEqual(hits, ['messenger'], '4. search finds Messenger');
    await page.locator('#appsPanel [data-apq]').fill(''); await nap(300);
    await page.locator('#appsPanel [data-apall]').click(); await nap(400);
    const all = await page.evaluate(() => [...document.querySelectorAll('#appsPanel [data-aprow]')].map(e => e.dataset.aprow));
    report.steps.all = all; assert.ok(all.includes('messenger') && all.includes('notes'), '4. All apps lists both ' + JSON.stringify(all));
    // 1. The Messenger slot's menu: no Notes row; Messenger marked current (3).
    await openMenu('slot'); ({ m } = await step('2-slot-menu'));
    report.shots.slot = await shot('2-slot-menu');
    if (ON) {
      assert.ok(!ids(m).includes('notes'), '1. no Notes row in the Messenger slot\'s Recent ' + JSON.stringify(m));
      assert.ok(m.recent.some(r => r.id === 'messenger' && r.cur), '3. Messenger marked current ' + JSON.stringify(m));
    } else assert.ok(ids(m).includes('notes'), 'baseline: Notes listed ' + JSON.stringify(m));
    // 2. Pick Notes into the Messenger slot: Messenger leaves the bar, so the Apps menu ends Recent with it again.
    await pickAll('Notes'); p = await P(); report.steps['3-picked'] = p; assert.equal(p.slotId, 'notes', 'Notes is in the slot ' + JSON.stringify(p));
    await openMenu('apps'); ({ m } = await step('4-apps-menu-messenger-off-bar'));
    report.shots.appsOff = await shot('4-apps-menu-messenger-off-bar');
    const end = last(m);
    assert.equal(end?.id, 'messenger', '2. Messenger is Recent\'s last row ' + JSON.stringify(m));
    assert.equal(end.x, false, '2. with no ×');
    assert.equal(ids(m).filter(id => id === 'messenger').length, 1, 'listed once');
    if (ON) assert.ok(!ids(m).includes((await P()).slotId), '1. the Messenger slot\'s app (Notes) is not listed ' + JSON.stringify(m));
    await page.locator('#appsPanel .ap-row[data-aprow="messenger"] button[data-apopen]').last().click(); await nap(1400);
    const shown = { ...(await P()), front: await front() }; report.steps['5-tap-messenger'] = shown;
    assert.ok(shown.front === 'messenger' || (shown.slotId === 'messenger' && shown.current === 'slot'), '2. a tap opens Messenger ' + JSON.stringify(shown));
    report.errors = entry.errors; report.refused = entry.refused.filter(r => r.reason === 'write');
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { failed = e; report.ok = false; report.error = String(e && e.stack || e); }
  fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ tag, ok: report.ok, error: report.error, steps: Object.fromEntries(Object.entries(report.steps).map(([k, v]) => [k, v && v.menu ? v.menu.recent.map(r => r.id + (r.x ? '×' : '') + (r.cur ? '*' : '')).join(',') : JSON.stringify(v)])) }, null, 1));
  if (failed) process.exit(1);
})();
