'use strict';
// Recent lists every recent app (wizard-ux issue 2878, a bug: on for everyone), in a real browser on a disposable
// synthetic box (every write is refused or answered by the fixture). A phone with touch at QA_WIDTH (320, 393, 412) x
// QA_HEIGHT (844; 640 a small phone), in QA_SKIN. 23 apps: two pinned, 21 in this phone's history (one of them
// pinned, one taken off with ×) and Messenger, the Messenger slot's own app. The issue's asks, measured:
// 1. Recent lists every remembered app that is not pinned, not taken off and not Messenger (19), each once, newest
//    nearest the thumb; WizCore.appsPanel.recent() keeps them newest first;
// 2. Messenger's fixed row is Recent's last row (the Messages slot's card; the Apps card leaves Messenger out, 2463);
// 3. Pinned + Recent are taller than the card on a phone, so the card opens on its end with the newest apps in view
//    and a touch drag down scrolls it up to every older one and Pinned;
// 4. the bar's sideways step list (stepList) is the whole history as before;
// 5. no row is clipped sideways or outside the card.
// QA_STAGE=baseline only records what a build shows, with no assertions (QA_WEB=<an older build's web dir>).
// Usage: QA_PLAYWRIGHT=<module> [QA_SKIN=nebula] [QA_WIDTH=412] [QA_HEIGHT=844] [QA_STAGE=baseline] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-recent-all-apps.cjs
const strict = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://recent-all-2878.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'recent-all-apps-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 412), HEIGHT = +(process.env.QA_HEIGHT || 844);
const BASELINE = process.env.QA_STAGE === 'baseline';
const assert = BASELINE ? new Proxy(() => {}, { get: () => () => {} }) : strict;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${WIDTH}x${HEIGHT}${BASELINE ? '-baseline' : ''}`;
const report = { origin, web, skin: SKIN, width: WIDTH, height: HEIGHT, baseline: BASELINE, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music'], ['maps', 'Maps'], ['files', 'Files'], ['books', 'Books'],
  ['photos', 'Photos'], ['podcasts', 'Podcasts'], ['weather', 'Weather'], ['news', 'News'], ['health', 'Health'], ['recipes', 'Recipes'], ['travel', 'Travel'], ['clock', 'Clock'],
  ['money', 'Money'], ['contacts', 'Contacts'], ['mail', 'Mail'], ['search', 'Search'], ['wisdom', 'Wisdom'], ['movies', 'Movies'], ['recorder', 'Recorder'], ['signal', 'Signal']];
const PINNED = ['files', 'books'], HIDDEN = ['clock'];
// This phone's history, newest first: Books is pinned (Pinned shows it), Clock was taken off with ×.
const HISTORY = ['notes', 'music', 'maps', 'books', 'photos', 'podcasts', 'clock', 'weather', 'news', 'health', 'recipes', 'travel', 'calendar',
  'money', 'contacts', 'mail', 'search', 'wisdom', 'movies', 'recorder', 'signal'];
const WANT = HISTORY.filter(id => !PINNED.includes(id) && !HIDDEN.includes(id));
const NAME = Object.fromEntries(APPS), MSG = ['Messenger', 'Messages']; // (the shell's list name for Messenger is Messages)
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, apps, history, pinned, hidden }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wos.channel.v1': 'latest', 'wos.recent': JSON.stringify(history), 'wos.apps.favorites.v1': JSON.stringify(pinned), 'wos.apps.recentHidden.v1': JSON.stringify(hidden),
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))) })) localStorage.setItem(k, v);
    }, { skin: SKIN, apps: APPS, history: HISTORY, pinned: PINNED, hidden: HIDDEN });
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
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, appFavorites: PINNED, appRecentHidden: HIDDEN } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const cdp = await context.newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); strict.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    const settle = () => page.waitForFunction(() => { const el = document.getElementById('appsPanel'); return !el || el.hidden || el.getAnimations().every(a => a.playState !== 'running'); }, null, { timeout: 3000 }).catch(() => {});
    // The open card: its box, its scroller, and every Recent row (name, box, in view inside the scroller, clipped sideways).
    const measure = () => page.evaluate(() => {
      const ap = document.getElementById('appsPanel'); if (!ap || ap.hidden) return { card: null };
      const body = ap.querySelector('.ap-body'), cb = ap.getBoundingClientRect(), sb = body.getBoundingClientRect();
      const heads = [...body.querySelectorAll('.ap-ht')].map(h => h.textContent.trim());
      const recHead = [...body.querySelectorAll('.ap-h')].find(h => h.textContent.trim() === 'Recent');
      const list = recHead?.nextElementSibling;
      const rows = [...(list?.querySelectorAll(':scope > *') || [])].map(row => {
        const r = row.getBoundingClientRect(), nm = row.querySelector('.ap-nm');
        return { name: nm?.textContent.trim() || '', x: !!row.querySelector('.ap-x'), home: row.classList.contains('ap-home'), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
          inView: r.top >= sb.top - 1 && r.bottom <= sb.bottom + 1, clipped: !!nm && nm.scrollWidth > nm.clientWidth + 1 && getComputedStyle(nm).textOverflow !== 'ellipsis' };
      });
      const pinned = [...body.querySelectorAll('[data-apfavs] .ap-nm')].map(n => n.textContent.trim());
      return { card: ap.id, box: { left: Math.round(cb.left), right: Math.round(cb.right), top: Math.round(cb.top), bottom: Math.round(cb.bottom) },
        body: { top: Math.round(sb.top), bottom: Math.round(sb.bottom), scrollTop: Math.round(body.scrollTop), scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, overflowY: getComputedStyle(body).overflowY },
        heads, pinned, rows, recent: window.WizCore.appsPanel.recent(), stepList: window.WizCore.appsPanel.stepList(), docOverflow: document.documentElement.scrollWidth > innerWidth };
    });
    report.thumb = await page.evaluate(() => (window.WizCore.phoneBar.thumb?.() ?? false));
    const tile = '#dock .sec-tile[data-sec="apps"]';
    await tap(tile); if (!(await measure()).card) await tap(tile);
    await settle();
    let s = await measure(); report.steps.open = s;
    await shot('1-open');
    strict.equal(s.card, 'appsPanel', 'the Apps card is open');
    const apps = s.rows.filter(r => !r.home), names = apps.map(r => r.name), last = s.rows[s.rows.length - 1];
    report.recentRows = names.length;
    // 1. every remembered app, once; newest nearest the thumb (the card's end); the API keeps newest first
    const want = WANT.filter(id => id !== 'messenger').map(id => NAME[id]);
    assert.deepEqual([...names].sort(), [...want].sort(), '1. Recent lists every remembered app ' + JSON.stringify(names));
    assert.equal(new Set(names).size, names.length, '1. each once');
    assert.deepEqual(s.recent.filter(id => id !== 'messenger'), WANT, '1. recent() newest first');
    if (report.thumb) assert.deepEqual(names, [...want].reverse(), '1. drawn oldest at the top, newest right above Messenger, nearest the thumb');
    assert.ok(!names.includes('Files') && !names.includes('Books') && !names.includes('Clock'), '1. pinned and taken-off apps stay off');
    assert.ok(apps.every(r => r.x), '1. every Recent app keeps its ×');
    assert.ok(!s.rows.some(r => MSG.includes(r.name)), 'the Apps card leaves the Messenger slot\'s app out (2463)');
    // 3. taller than the card: it scrolls, opens on its end with the newest in view
    assert.equal(s.body.overflowY, 'auto', '3. the card scrolls');
    report.taller = s.body.scrollHeight > s.body.clientHeight + 1;
    assert.ok(report.taller, '3. this fixture is taller than the card ' + JSON.stringify(s.body));
    assert.ok(last?.inView, '3. the card\'s last row is in view on open');
    const newest = apps.find(r => r.name === NAME[WANT[0]]), oldest = apps.find(r => r.name === NAME[WANT.at(-1)]);
    assert.ok(newest?.inView, '3. the newest app is in view on open ' + JSON.stringify(newest));
    assert.ok(!oldest?.inView, '3. the oldest is a scroll up');
    // a touch drag down scrolls the card up, to every older app and Pinned
    const from = await center('#appsPanel .ap-body'); from.y -= 120;
    // (one drag at a time until the top: a drag down from the top of the list closes the card, as before)
    for (let i = 0; i < 8 && (await page.evaluate(() => document.querySelector('#appsPanel .ap-body').scrollTop)) > 1; i++) {
      await touch('touchStart', [from]);
      for (let k = 1; k <= 10; k++) { await touch('touchMove', [{ x: from.x, y: from.y + 30 * k }]); await nap(16); }
      await touch('touchEnd', []); await nap(500);
    }
    await nap(700);
    s = await measure(); report.steps.scrolledUp = s;
    await shot('2-scrolled-up');
    assert.equal(s.card, 'appsPanel', '3. the drag kept the card open');
    assert.ok(s.body.scrollTop <= 1, '3. the drag reached the card\'s top ' + JSON.stringify(s.body));
    assert.ok(s.rows.find(r => r.name === NAME[WANT.at(-1)])?.inView, '3. the oldest app is reachable by scrolling');
    assert.deepEqual(s.pinned, PINNED.map(id => NAME[id]), '3. Pinned above');
    // 4. the bar's step list is the whole history as before (Messenger is the other slot's app)
    assert.deepEqual(s.stepList, HISTORY.filter(id => !HIDDEN.includes(id)), '4. stepList unchanged ' + JSON.stringify(s.stepList));
    // 5. nothing clipped or outside the card
    for (const r of s.rows) {
      assert.ok(r.left >= s.box.left - 1 && r.right <= s.box.right + 1, '5. row inside the card ' + JSON.stringify({ r, box: s.box }));
      assert.ok(!r.clipped, '5. name not cut ' + r.name);
    }
    assert.equal(s.docOverflow, false, '5. no sideways page overflow');
    // 2. the Messages slot's card (a hold): the same Recent, Messenger's row last, in view on open
    await page.evaluate(() => { window.WizCore.appsPanel.close(); window.WizCore.appsPanel.openFor('slot', 'hold'); });
    await nap(400); await settle();
    s = await measure(); report.steps.slot = s;
    await shot('3-slot-card');
    const sl = s.rows[s.rows.length - 1], slApps = s.rows.filter(r => !r.home).map(r => r.name);
    assert.ok(sl && sl.home && MSG.includes(sl.name) && !sl.x, '2. Messenger is the last row, without × ' + JSON.stringify(sl));
    assert.ok(sl?.inView, '2. Messenger in view on open');
    assert.deepEqual([...slApps].sort(), [...want].sort(), '1. the slot card lists every remembered app too');
    assert.equal(s.rows.filter(r => MSG.includes(r.name)).length, 1, '2. Messenger once');
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); try { await page?.screenshot({ path: path.join(out, `${tag}-fail.png`) }); } catch (_) {} }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, recentRows: report.recentRows, taller: report.taller, error: report.error && report.error.split('\n')[0], out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
