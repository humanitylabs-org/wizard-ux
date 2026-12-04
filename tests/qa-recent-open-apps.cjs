'use strict';
// The phone apps menu's Recent lists recently used and open apps; × closes an open one (wizard-ux issue 2350), in a real
// browser on a disposable synthetic box (every write is refused or answered by the fixture). Phone 412x844 with touch.
// The issue's acceptance, as a person does it:
//  1. an app opened from a link in a chat (Tasks, `/tasks/`), from a Home/Ready-style open (the shell's openApp) and by a
//     bar slot switch each goes to the top of Recent;
//  2. Recent lists every open app, a pinned one too;
//  3. × on an open app's row closes it (its window is gone, Back does not come back to it) and takes the row away;
//     opening it again puts it back on Recent;
//  4. the Apps menu has no Messenger row while Messenger is in its slot (wizard-ux issue 2463);
//  5. with 6 pinned and 6 taken-off apps, then 4 other apps used, Recent shows those 4, newest first;
//  6. an app taken off Recent and switched to through a bar slot is on Recent again and off appRecentHidden.
// QA_STAGE=baseline: record only (for a QA_WEB of origin/main before the change); the script exits 0 and prints the rows.
// Usage: QA_PLAYWRIGHT=<module> [QA_STAGE=candidate|baseline] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_WIDTH=412]
//        node tests/qa-recent-open-apps.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://recent-open-apps-2350.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'recent-open-apps-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 412), ON = process.env.QA_STAGE !== 'baseline';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${WIDTH}-${ON ? 'candidate' : 'baseline'}`;
const report = { origin, web, skin: SKIN, width: WIDTH, stage: ON ? 'candidate' : 'baseline', steps: {}, failures: [] };
const cap = s => s[0].toUpperCase() + s.slice(1);
const PINNED = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], HIDDEN = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], USED = ['u1', 'u2', 'u3', 'u4'];
const APPS = [['messenger', 'Messenger'], ['tasks', 'Tasks'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music'],
  ...[...PINNED, ...HIDDEN, ...USED].map(id => [id, 'App ' + cap(id)])];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page, failed = null;
  // Candidate: a failed check stops the run. Baseline: it is recorded and the run goes on (what main does).
  const check = (ok, msg) => { if (ok) return; report.failures.push(msg); if (ON) assert.fail(msg); };
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
    }, { skin: SKIN, apps: APPS });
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
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(700); };
    const menu = () => page.evaluate(() => {
      const ap = document.getElementById('appsPanel'); if (!ap || ap.hidden || !ap.getClientRects().length) return null;
      const o = { target: ap.dataset.target, pinned: [], recent: [] }; let sec = '';
      for (const el of ap.querySelectorAll('.ap-ht, .ap-row')) {
        if (el.classList.contains('ap-ht')) { sec = el.textContent.trim(); continue; }
        const row = { id: el.dataset.aprow, x: !!el.querySelector('[data-apx]'), base: el.classList.contains('ap-home') };
        if (sec === 'Recent') o.recent.push(row); else if (sec === 'Pinned') o.pinned.push(row);
      }
      return o;
    });
    const P = () => page.evaluate(() => ({ current: window.WizCore.phoneSections.current(), slotId: window.WizCore.phoneSections.slotId(),
      front: window.WizCore.appsPanel.front(), open: [...new Set(window.__wos.desks.filter(d => !d.home).flatMap(d => d.wins.map(w => window.__wos.wins[w]?.appId)).filter(Boolean))],
      hidden: JSON.parse(localStorage.getItem('wos.apps.recentHidden.v1') || '[]') }));
    const ids = m => (m?.recent || []).map(r => r.id);
    const closeMenu = () => page.evaluate(() => window.WizCore.appsPanel.close());
    // The Apps menu, opened from the Apps tile the way a person does it (a held tile opens it whatever is in front).
    const openMenu = async () => {
      await closeMenu();
      const c = await center(tile('apps'));
      await touch('touchStart', [c]); await nap(520); await touch('touchEnd', []); await nap(500);
      if (!(await menu())) { await page.evaluate(() => window.WizCore.appsPanel.openFor('apps', 'tap')); await nap(300); }
      return menu();
    };
    const step = async (name, extra = {}) => { const m = await openMenu(), p = await P(); report.steps[name] = { recent: ids(m), x: (m?.recent || []).filter(r => r.x).map(r => r.id), pinned: (m?.pinned || []).map(r => r.id), ...p, ...extra }; return { m, p }; };
    const goHome = async () => { await closeMenu(); await tap(tile('home')); };

    // 1. A link in a chat (/tasks/), the shell's openApp (a Home tile, a Ready card, a voice command) and a bar slot switch.
    await page.evaluate(() => window.__wos.openLinkDesk('/tasks/')); await nap(1200);
    let { m, p } = await step('1a-chat-link-tasks');
    report.shots = { link: await shot('1a-chat-link-tasks') };
    check(p.front === 'tasks', '1a. Tasks is the app in front ' + JSON.stringify(p));
    check(ids(m)[0] === 'tasks', '1a. a chat link puts Tasks at the top of Recent ' + JSON.stringify(ids(m)));
    await goHome();
    await page.evaluate(() => window.__wos.openApp(window.WizCore.apps('phone').APP.calendar)); await nap(1200);
    ({ m, p } = await step('1b-open-calendar'));
    check(ids(m)[0] === 'calendar', '1b. an open from Home puts Calendar at the top of Recent ' + JSON.stringify(ids(m)));
    // Pick Notes into the Messenger slot, go Home, then tap the slot: Notes comes to the front through the bar slot.
    await closeMenu(); await page.evaluate(() => window.WizCore.phoneSections.pin('notes')); await nap(900);
    await goHome(); await page.evaluate(() => localStorage.setItem('wos.recent', JSON.stringify(['calendar', 'tasks']))); // forget the pick
    await tap(tile('slot')); await nap(500);
    ({ m, p } = await step('1c-slot-notes'));
    check(p.front === 'notes' || p.current === 'slot', '1c. Notes is in front through its bar slot ' + JSON.stringify(p));
    // Notes shows in the Messenger slot, so the Apps menu leaves it out (wizard-ux issue 2463): it is on top of the history.
    const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('wos.recent') || '[]'));
    check(hist[0] === 'notes', '1c. a bar slot switch puts Notes at the top of Recent ' + JSON.stringify(hist));
    check(!ids(m).includes('notes'), '1c. and the Apps menu does not list the Messenger slot\'s Notes (2463) ' + JSON.stringify(ids(m)));
    await closeMenu(); await page.evaluate(() => window.WizCore.phoneSections.pin('')); await nap(900);

    // 2. Every open app is listed, a pinned one too.
    await goHome(); await page.evaluate(() => window.__wos.openLinkDesk('/tasks/')); await nap(1000);
    await page.evaluate(() => { localStorage.setItem('wos.apps.favorites.v1', JSON.stringify(['tasks'])); dispatchEvent(new Event('wos:prefs')); });
    ({ m, p } = await step('2-open-pinned-tasks'));
    report.shots.pinned = await shot('2-open-pinned-tasks');
    for (const id of p.open.filter(id => id !== 'messenger' && APPS.some(a => a[0] === id))) check(ids(m).includes(id), `2. open app ${id} is listed in Recent ` + JSON.stringify({ recent: ids(m), open: p.open }));
    check(ids(m).includes('tasks') && m.pinned.some(r => r.id === 'tasks'), '2. pinned, open Tasks is in Recent too ' + JSON.stringify(m));

    // 3. × on Tasks closes it: its window is gone, Back does not come back to it, the row is gone; opening it again lists it.
    const before = await P();
    await page.locator('#appsPanel .ap-row[data-aprow="tasks"] [data-apx]').first().click().catch(e => report.failures.push('3. no × on Tasks: ' + e.message)); await nap(700);
    const after = await P(), mx = await menu();
    report.steps['3-x-tasks'] = { before: before.open, after: after.open, recent: ids(mx), menuOpen: !!mx, hidden: after.hidden };
    report.shots.closed = await shot('3-x-tasks');
    check(!after.open.includes('tasks'), '3. × closed Tasks (its window is gone) ' + JSON.stringify(after.open));
    check(!ids(mx).includes('tasks'), '3. and its row is gone ' + JSON.stringify(ids(mx)));
    await closeMenu();
    for (let i = 0; i < 4; i++) { await page.evaluate(() => window.__wos.onBack?.()); await nap(300); }
    const afterBack = await P(); report.steps['3-back'] = afterBack;
    check(afterBack.front !== 'tasks' && !afterBack.open.includes('tasks'), '3. Back never returns to Tasks ' + JSON.stringify(afterBack));
    await page.evaluate(() => { localStorage.setItem('wos.apps.favorites.v1', '[]'); dispatchEvent(new Event('wos:prefs')); });
    await page.evaluate(() => window.__wos.openLinkDesk('/tasks/')); await nap(1000);
    ({ m, p } = await step('3-reopen-tasks'));
    check(ids(m)[0] === 'tasks' && !p.hidden.includes('tasks'), '3. opened again, Tasks is back on Recent ' + JSON.stringify({ recent: ids(m), hidden: p.hidden }));

    // 4. Messenger is in its slot, so the Apps menu has no Messenger row (wizard-ux issue 2463; while it is off the bar it
    // ends Recent: tests/qa-recent-other-slot.cjs).
    check(!ids(m).includes('messenger'), '4. no Messenger row while Messenger is in its slot ' + JSON.stringify(m?.recent));

    // 5. 6 pinned, 6 taken off, then 4 other apps used: those 4, newest first.
    await goHome();
    await page.evaluate(({ pinned, hidden }) => {
      localStorage.setItem('wos.apps.favorites.v1', JSON.stringify(pinned)); localStorage.setItem('wos.apps.recentHidden.v1', JSON.stringify(hidden));
      localStorage.setItem('wos.recent', JSON.stringify([...hidden, ...pinned])); dispatchEvent(new Event('wos:prefs'));
    }, { pinned: PINNED, hidden: HIDDEN });
    for (const id of USED) { await page.evaluate(id => window.__wos.openLinkDesk(`/${id}/`), id); await nap(700); }
    ({ m, p } = await step('5-six-pinned-six-hidden'));
    report.shots.full = await shot('5-six-pinned-six-hidden');
    const used = ids(m).filter(id => USED.includes(id));
    check(JSON.stringify(used) === JSON.stringify([...USED].reverse()), '5. Recent shows the 4 apps used since, newest first ' + JSON.stringify(ids(m)));

    // 6. An app taken off Recent, switched to through a bar slot: on Recent again, off appRecentHidden.
    await goHome();
    await page.evaluate(() => { const h = JSON.parse(localStorage.getItem('wos.apps.recentHidden.v1') || '[]'); localStorage.setItem('wos.apps.recentHidden.v1', JSON.stringify([...h, 'u4'])); dispatchEvent(new Event('wos:prefs')); });
    await tap(tile('apps')); await nap(400);
    ({ m, p } = await step('6-hidden-through-slot'));
    check(p.front === 'u4', '6. the Apps slot brought App U4 to the front ' + JSON.stringify(p));
    check(!p.hidden.includes('u4') && ids(m).includes('u4'), '6. App U4 is off appRecentHidden and on Recent ' + JSON.stringify({ recent: ids(m), hidden: p.hidden }));

    report.errors = entry.errors; report.refused = entry.refused.filter(r => r.reason === 'write');
    check(entry.errors.length === 0, 'no page errors ' + JSON.stringify(entry.errors));
    report.ok = report.failures.length === 0;
  } catch (e) { failed = e; report.ok = false; report.error = String(e && e.stack || e); }
  fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ tag, ok: report.ok, error: report.error, failures: report.failures, steps: report.steps }, null, 1));
  if (failed) process.exit(1);
})();
