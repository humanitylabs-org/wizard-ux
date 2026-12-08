'use strict';
// Hold cards within thumb reach (wizard-ux issue 2630, switch wizard/hold-cards-thumb, off by default), in a real
// browser on a disposable synthetic box (every write is refused or answered by the fixture). A phone with touch at
// QA_WIDTH (320, 393, 412) x QA_HEIGHT (844; 640 a small phone), in QA_SKIN, with QA_SWITCH=on|off. Fourteen folders and eight apps (four pinned,
// four recent), so both cards are taller than the room above the bar. The issue's Done-when, measured:
// 1. each hold card opens directly above the icon that opened it (its box spans the icon's centre, its bottom is above
//    the icon) and stays clear of the orb (no overlap with #orbWrap), with a pointer at the icon;
// 2. on: the AI chats card has Folders above and Inbox and Sent as its bottom rows, in view, right above the icon;
//    off: Inbox, Sent first, as on main;
// 3. Messages and Apps open the same card; on: its Recent rows are in view at the card's bottom; picking a Recent app by
//    hold, slide and release changes only the held slot;
// 4. a tap goes to the place; a hold opens the card and (on) it stays after the finger lifts on nothing (off: it
//    closes, as on main); slide-and-release picks; a tap outside or on the origin icon closes it; one card at a time;
// 5. a hold on Home or the orb opens no card; the desktop shell reads the switch as off (WizCore.phoneBar.thumb()).
// Usage: QA_PLAYWRIGHT=<module> [QA_SKIN=nebula] [QA_WIDTH=393] [QA_HEIGHT=844] [QA_SWITCH=on] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-hold-cards-thumb.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://hold-cards-2630.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'hold-cards-thumb-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 393), HEIGHT = +(process.env.QA_HEIGHT || 844), ON = (process.env.QA_SWITCH || 'on') === 'on';
const ID = 'wizard/hold-cards-thumb';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${WIDTH}x${HEIGHT}-${ON ? 'on' : 'off'}`;
const report = { origin, web, skin: SKIN, width: WIDTH, switch: ON, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music'], ['maps', 'Maps'], ['files', 'Files'], ['books', 'Books'], ['photos', 'Photos'], ['podcasts', 'Podcasts']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const iso = t => new Date(t).toISOString(), now = Date.now();
const FOLDERS = ['Work', 'Home life', 'Travel', 'Garden', 'Taxes', 'Health', 'Kids', 'Recipes', 'Reading', 'Car', 'House', 'Friends', 'Music', 'Ideas'];
const TAGS = FOLDERS.map((name, i) => ({ id: 'f' + i, agent: 'hermes', name, order: i, createdAt: iso(now - 9e8 + i), archived: false, pinned: false }));
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wos.channel.v1': 'latest', 'wos.recent': JSON.stringify(['calendar', 'notes', 'music', 'maps']), 'wos.apps.favorites.v1': JSON.stringify(['files', 'books', 'photos', 'podcasts']),
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: { [ID]: ON }, skin: SKIN, apps: APPS });
    const serve = async r => {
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
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, appFavorites: ['files', 'books', 'photos', 'podcasts'] } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: TAGS, tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    };
    await context.route('**/*', serve);
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    if (ON) await page.waitForFunction(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID, { timeout: 15000 });
    report.thumb = await page.evaluate(() => (window.WizCore.phoneBar.thumb?.() ?? false));
    assert.equal(report.thumb, ON, 'the switch reads ' + (ON ? 'on' : 'off'));
    const cdp = await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const holdAt = async (a, ms = 700) => { await touch('touchStart', [a]); await nap(ms); return { a, lift: async () => { await touch('touchEnd', []); await nap(900); } }; };
    const hold = async sec => holdAt(await center(tile(sec)));
    const slide = async (h, to) => { for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: h.a.x + (to.x - h.a.x) * k / 8, y: h.a.y + (to.y - h.a.y) * k / 8 }]); await nap(40); } };
    const tap = async sel => { const c = typeof sel === 'string' ? await center(sel) : sel; await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    // The open card measured: its box, the held icon's, the orb's, each row in it (name, box, in view inside its scroller).
    const measure = () => page.evaluate(() => {
      const vis = el => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
      const box = el => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
      const ap = document.getElementById('appsPanel'), cs = document.getElementById('chatsSwitch'), card = vis(cs) ? cs : vis(ap) ? ap : null;
      const P = window.WizCore.phoneSections, front = window.WizCore.appsPanel.front();
      if (!card) return { card: null, lit: [...document.querySelectorAll('#dock .sec-tile.on')].map(b => b.dataset.sec), current: P.current(), slotId: P.slotId(), appsFront: front, view: window.WizCore.chatsSwitcher?.view?.() || '' };
      const sec = document.querySelector('#dock .sec-tile.sec-menu'), ic = sec?.querySelector('.dsg') || sec, orb = document.getElementById('orbWrap');
      const cb = card.getBoundingClientRect();
      const rows = [...card.querySelectorAll('.ap-open .ap-nm, .ap-ht')].filter(vis).map(n => {
        const r = n.getBoundingClientRect(), sc = n.closest('.ap-body'), sr = sc ? sc.getBoundingClientRect() : cb;
        return { name: n.textContent.trim(), head: n.classList.contains('ap-ht'), top: Math.round(r.top), bottom: Math.round(r.bottom), inView: r.top >= Math.max(sr.top, cb.top) - 1 && r.bottom <= Math.min(sr.bottom, cb.bottom) + 1 };
      });
      return { card: card.id, box: box(card), icon: ic ? box(ic) : null, sec: sec?.dataset.sec || '', orb: vis(orb) ? box(orb) : null, ptr: card.hasAttribute('data-ptr'), rows,
        lit: [...document.querySelectorAll('#dock .sec-tile.on')].map(b => b.dataset.sec), current: P.current(), slotId: P.slotId(), appsFront: front, view: window.WizCore.chatsSwitcher?.view?.() || '',
        both: vis(cs) && vis(ap), foot: !!card.querySelector('[data-csfoot]') };
    });
    // (a card is measured at rest: its opening slide has ended, on a busy host too)
    const settle = () => page.waitForFunction(() => [...document.querySelectorAll('#chatsSwitch, #appsPanel')].every(el => el.hidden || el.getAnimations().every(a => a.playState !== 'running')), null, { timeout: 3000 }).catch(() => {});
    const step = async (name, extra) => { await settle(); const s = await measure(); report.steps[name] = { ...s, ...(extra || {}) }; return s; };
    const placed = (s, sec, why) => {
      assert.ok(s.card && s.icon, why + ': a card is open ' + JSON.stringify(s));
      const cx = (s.icon.left + s.icon.right) / 2;
      assert.equal(s.sec, sec, why + ': the held tile is the lit one');
      assert.ok(s.box.left <= cx && s.box.right >= cx, why + ': the card spans the icon ' + JSON.stringify({ box: s.box, icon: s.icon }));
      assert.ok(s.box.bottom <= s.icon.top, why + ': above the icon');
      assert.ok(s.icon.top - s.box.bottom <= 60, why + ': right above it ' + JSON.stringify({ box: s.box, icon: s.icon }));
      assert.ok(!s.orb || s.box.bottom <= s.orb.top, why + ': clear of the orb ' + JSON.stringify({ box: s.box, orb: s.orb }));
      assert.ok(s.box.bottom >= HEIGHT * 0.75, why + ': low on the screen');
      assert.ok(s.ptr, why + ': points at the icon');
    };
    const rowsOf = (s, names) => names.map(n => s.rows.find(r => !r.head && r.name === n));
    const rowAt = async (cardId, name) => center(`#${cardId} .ap-open:has(.ap-nm:text-is("${name}"))`);

    // 1 + 2. AI chats: hold from Home; the card stays after release (let go on the tile = nothing, card closes; so
    // measure while held), then the tap path.
    await tap(tile('home'));
    let h = await hold('chats');
    let s = await step('chats-hold');
    placed(s, 'chats', 'AI chats');
    const [ib, sn] = rowsOf(s, ['Inbox', 'Sent']), folders = s.rows.filter(r => !r.head && FOLDERS.includes(r.name));
    assert.ok(ib && sn && folders.length, '2. Inbox, Sent and folders listed ' + JSON.stringify(s.rows));
    assert.ok(s.rows.some(r => r.head && r.name === 'Folders'), '2. the Folders heading stays');
    if (ON) {
      assert.ok(ib.inView && sn.inView, '2. Inbox and Sent are in view');
      assert.ok(folders.every(f => f.top < ib.top) && ib.top < sn.top, '2. Folders above, Inbox then Sent at the bottom');
      assert.ok(s.box.bottom - sn.bottom <= 24, '2. Sent is the card\'s last row ' + JSON.stringify({ sn, box: s.box }));
      assert.ok(s.foot, '2. Inbox and Sent are a fixed block under the folder list');
    } else {
      assert.ok(ib.top < sn.top && folders.every(f => f.top > sn.top), 'off: Inbox, Sent first, then Folders (as on main)');
      assert.ok(!s.foot, 'off: no bottom block');
    }
    await shot('1-chats-hold');
    // slide onto Sent and let go: Sent opens
    await slide(h, await rowAt('chatsSwitch', 'Sent')); await h.lift();
    s = await step('chats-slide-sent'); assert.equal(s.card, null, '4. letting go on a row closes it'); assert.equal(s.current, 'chats'); assert.equal(s.view, 'sent', '4. slide and release picks Sent');
    // a hold, then the finger lifts on the tile itself: on, the card stays open (off: it closes, as on main); nothing
    // changes; a tap on the origin icon then closes it
    h = await hold('chats'); await h.lift(); s = await step('chats-hold-release');
    assert.equal(s.view, 'sent', 'let go on nothing: no change');
    if (ON) {
      assert.equal(s.card, 'chatsSwitch', '4. on: the card stays open after release'); await shot('1b-chats-released');
      await tap(tile('chats')); s = await measure(); assert.equal(s.card, null, '4. a tap on the origin icon closes it'); assert.equal(s.view, 'sent');
    } else assert.equal(s.card, null, 'off: closed on release, as on main');
    // a tap on Chats while on Chats opens the same card and it waits; a tap on the origin closes it
    await tap(tile('chats')); s = await step('chats-tap'); placed(s, 'chats', 'AI chats by tap');
    await nap(800); assert.ok((await measure()).card, '4. the card stays open');
    await tap(tile('chats')); s = await measure(); assert.equal(s.card, null, '4. a tap on the origin icon closes it'); assert.equal(s.view, 'sent', 'nothing picked');
    // 3. Messages slot: hold from Chats
    h = await hold('slot');
    s = await step('slot-hold'); placed(s, 'slot', 'Messages');
    const rec = s.rows.findIndex(r => r.head && r.name === 'Recent'), pin = s.rows.findIndex(r => r.head && /Pinned/.test(r.name));
    assert.ok(rec > pin && pin >= 0, '3. Pinned then Recent ' + JSON.stringify(s.rows.map(r => r.name)));
    const recRows = s.rows.slice(rec + 1).filter(r => !r.head);
    assert.ok(recRows.length >= 2, '3. Recent apps listed ' + JSON.stringify(recRows));
    if (ON) {
      assert.ok(recRows.every(r => r.inView), '3. on: every Recent row is in view ' + JSON.stringify(recRows));
      assert.ok(s.box.bottom - recRows[recRows.length - 1].bottom <= 24, '3. on: Recent ends the card, right above the icon');
    }
    report.steps.slotRecentInView = recRows.filter(r => r.inView).length;
    await shot('2-slot-hold');
    // slide onto a Recent app (Calendar) and let go: only the Messenger slot changes
    const appsBefore = s.appsFront;
    const target = recRows.find(r => r.name === 'Calendar') ? 'Calendar' : recRows[0].name;
    if (!ON) { await page.locator(`#appsPanel .ap-open:has(.ap-nm:text-is("${target}"))`).first().scrollIntoViewIfNeeded(); await nap(200); }
    await slide(h, await rowAt('appsPanel', target)); await h.lift();
    s = await step('slot-slide-pick'); assert.equal(s.card, null);
    assert.equal(s.current, 'slot', '3. the picked app shows in the Messages slot'); assert.equal(s.slotId, target.toLowerCase(), '3. the Messages slot holds it');
    assert.equal(s.appsFront, appsBefore, '3. the Apps slot is unchanged');
    // Apps: hold opens the same card; a tap outside closes it
    h = await hold('apps'); s = await step('apps-hold'); placed(s, 'apps', 'Apps'); assert.equal(s.card, 'appsPanel', '3. the same card');
    await shot('3-apps-hold');
    await h.lift(); s = await step('apps-hold-release');
    if (ON) {
      // on: let go on nothing, the card stays; a tap outside closes it without changing anything
      assert.equal(s.card, 'appsPanel', '4. on: the Apps card stays open after release');
      await tap({ x: 20, y: 120 }); s = await measure(); assert.equal(s.card, null, '4. a tap outside closes it');
      assert.equal(s.slotId, target.toLowerCase(), 'nothing changed'); assert.equal(s.current, 'slot', 'the place in front is unchanged');
      // and the Messages card from Home: held, released on nothing, then its icon tapped: closed, still Home
      await tap(tile('home')); h = await hold('slot'); await h.lift(); s = await measure(); assert.equal(s.card, 'appsPanel', '4. stays open');
      await tap(tile('slot')); s = await step('slot-origin-tap'); assert.equal(s.card, null, '4. a tap on the origin icon closes it');
      assert.equal(s.current, 'home', '4. the origin tap changes no place');
    } else assert.equal(s.card, null, 'off: closed on release, as on main');
    await tap(tile('apps')); if (!(await measure()).card) await tap(tile('apps'));
    s = await measure(); assert.equal(s.card, 'appsPanel', 'tap opens the Apps card');
    await tap({ x: 20, y: 120 }); s = await measure(); assert.equal(s.card, null, '4. a tap outside closes it'); assert.equal(s.slotId, target.toLowerCase(), 'nothing changed');
    // only one card at a time: the AI chats card up, then hold Apps
    await page.evaluate(() => window.WizCore.chatsSwitcher.open('tap')); await nap(400);
    assert.equal((await measure()).card, 'chatsSwitch');
    h = await hold('apps'); s = await step('one-card'); assert.equal(s.card, 'appsPanel', '4. the second card is up'); assert.equal(s.both, false, '4. only one card is open');
    await h.lift();
    // 5. Home and the orb: no card
    h = await hold('home'); s = await measure(); assert.equal(s.card, null, '5. Home has no hold card'); await h.lift();
    const orb = await page.locator('#orbWrap').boundingBox();
    if (orb) { h = await holdAt({ x: orb.x + orb.width / 2, y: orb.y + orb.height / 2 }); s = await measure(); report.steps.orbHold = { card: s.card }; assert.equal(s.card, null, '5. the orb hold opens no card'); await touch('touchEnd', []); await nap(900); }
    assert.deepEqual(entry.errors, [], 'no page errors');
    // 5. desktop: the same switch reads off there
    const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await deskCtx.routeWebSocket('**/*', w => w.close()); await deskCtx.route('**/*', serve);
    await deskCtx.addInitScript(mix => { if (window === top) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix })); }, { [ID]: ON });
    const desk = await deskCtx.newPage();
    await desk.goto(origin + prefix + 'desktop.html');
    await desk.waitForFunction(() => window.WizCore?.phoneBar && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    report.desktopShell = await desk.evaluate(() => document.documentElement.dataset.shell);
    report.desktopThumb = await desk.evaluate(() => (window.WizCore.phoneBar.thumb?.() ?? false));
    assert.equal(report.desktopShell, 'desktop');
    assert.equal(report.desktopThumb, false, '5. the desktop keeps its menus');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); try { await page?.screenshot({ path: path.join(out, `${tag}-fail.png`) }); } catch (_) {} }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error, out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
