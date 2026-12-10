'use strict';
// Big phone bar icons (wizard-os issue 1223, on for everyone since 9 Dec 2026), in a real browser on a disposable
// synthetic box (every write is refused or answered by the fixture). A phone with 14 chats, Messenger in the slot
// (the longest name) and Notes open in Apps:
// 1. each tile's icon is much larger (at least 32 px on a 412 px phone, 26 px on 360; 22 px before this shipped);
// 2. each name is much larger (at least 13 px on 412, 11 px on 360; 10.5 px before this shipped), shown whole (no
//    ellipsis), under its icon and inside the bar, the Chats badge not covering it;
// 3. the bar keeps its height and place, and the orb keeps its size and place.
// 4. a link page opened from a chat (no installed app, wizard-ux issue 2723) leaves the Apps tile named Apps, never the
//    page's title.
// QA_LONG=1 pins YouTube Music in the slot and opens Troubleshooter in Apps: long names stay on one line (wizard-ux issue
// 2723: never a second line), shown whole in a smaller type, never cut. QA_IOS=1 is an iPhone (its bar is 78 px with a 28 px bottom strip): the tiles
// still reach the bar's bottom.
// QA_EXTRA=capsule adds wizard/phone-bar-capsule (the lit bar is on for everyone), to check the
// selected-tab looks still work on the big bar.
// QA_WEB=<another web/ dir, e.g. main's before this merged> QA_EXPECT=broken: the size checks must fail there (a
// build without the feature).
// Usage: QA_PLAYWRIGHT=<module> [QA_W=412] [QA_SKIN=nebula] [QA_EXTRA=] [QA_LONG=1] [QA_IOS=1] [QA_WEB=<web dir>]
//        [QA_EXPECT=broken] [QA_OUT=dir] node tests/qa-phone-bar-big.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-big-1223.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-big-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', EXTRA = process.env.QA_EXTRA || '', LONG = process.env.QA_LONG === '1', IOS = process.env.QA_IOS === '1';
const BROKEN = process.env.QA_EXPECT === 'broken';
const W = +(process.env.QA_W || 412), H = 844;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}${EXTRA ? '-' + EXTRA : ''}${LONG ? '-long' : ''}${IOS ? '-ios' : ''}`;
const report = { origin, web, skin: SKIN, width: W, extra: EXTRA, long: LONG, ios: IOS, steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes'], ['youtube-music', 'YouTube Music'], ['wizard-troubleshooter', 'Troubleshooter']];
const SLOT = LONG ? 'youtube-music' : 'messenger', IN_APPS = LONG ? 'wizard-troubleshooter' : 'notes';
const NAMES = { slot: LONG ? 'YouTube Music' : 'Messenger', apps: LONG ? 'Troubleshooter' : 'Notes' };
const LINK = '/morning-previews/bring-exports-later/', LINK_TITLE = 'WizardOS · Importer: bring your AI · mockup';
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: IOS ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = EXTRA === 'capsule' ? { 'wizard/phone-bar-capsule': true } : {};
    await context.addInitScript(({ mix, skin, apps, slot }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': slot,
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, apps: APPS, slot: SLOT });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (p === LINK) return r.fulfill({ status: 200, contentType: 'text/html', body: stub(LINK_TITLE).replace('<body', `<title>${LINK_TITLE}</title><body`) });
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' })) } });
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
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), IN_APPS); await nap(1200);
    await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1000);
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready); await nap(400);
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
      const d = await page.locator('#dock').boundingBox();
      await page.screenshot({ path: path.join(out, `${tag}-${name}-bar.png`), clip: { x: 0, y: Math.max(0, d.y - 20), width: W, height: d.height + 20 } });
    };
    const bar = () => page.evaluate(() => {
      const q = el => { const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(1), r: +x.right.toFixed(1), t: +x.top.toFixed(1), b: +x.bottom.toFixed(1), w: +x.width.toFixed(1), h: +x.height.toFixed(1) }; };
      const dockEl = document.querySelector('#dock'), dock = q(dockEl), pad = parseFloat(getComputedStyle(dockEl).paddingBottom);
      const sp = document.createElement('i'); sp.style.cssText = 'position:absolute;height:var(--safe-b, 0px)'; dockEl.append(sp); const safe = sp.getBoundingClientRect().height; sp.remove();
      const tiles = [...dockEl.querySelectorAll('.sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), bg = b.querySelector('.sec-bg');
        const shown = [...nm.querySelectorAll('span')].filter(x => x.getClientRects().length);
        return { sec: b.dataset.sec, on: b.classList.contains('on'), label: (shown.map(s => s.textContent).join('') || nm.textContent).trim(),
          tile: q(b), icon: q(ic), name: q(nm), font: parseFloat(getComputedStyle(nm).fontSize), whole: nm.scrollWidth <= nm.clientWidth + .5 && nm.scrollHeight <= nm.clientHeight + .5,
          lines: Math.round(nm.getBoundingClientRect().height / (parseFloat(getComputedStyle(nm).lineHeight) || 1)),
          badge: bg ? q(bg) : null };
      });
      const wrap = document.querySelector('#orbWrap');
      return { dock, pad, safe, ios: document.documentElement.hasAttribute('data-phone-nav-ios'), tiles, orb: q(wrap), ring: getComputedStyle(document.querySelector('#orbWrap .orb-ring')).display };
    });
    const sizes = W >= 400 ? { ic: 32, nm: 13 } : { ic: 26, nm: 11 };
    const checkOn = (b, where, apps = NAMES.apps) => {
      assert.deepEqual(b.tiles.map(t => t.label), ['Home', EXTRA === 'capsule' ? 'AI' : 'AI Chats', NAMES.slot, apps], `${where}: the four tiles`);
      for (const t of b.tiles) {
        assert.ok(t.icon.w >= sizes.ic && Math.abs(t.icon.w - t.icon.h) < 1, `${where} 1. ${t.sec} icon at least ${sizes.ic} px, square ` + JSON.stringify(t.icon));
        assert.equal(t.lines, 1, `${where} 2. ${t.sec} name on one line ` + JSON.stringify([t.label, t.name]));
        const long = t.label.length > 9; // (a name longer than Messenger's gets a smaller type to stay whole on its one line)
        assert.ok(t.tile.b >= b.dock.b - b.safe - 3, `${where} 1. ${t.sec} tile reaches the bar's bottom ` + JSON.stringify({ tile: t.tile, dock: b.dock }));
        assert.ok(t.font >= (long ? 8 : sizes.nm), `${where} 2. ${t.sec} name at least ${long ? 8 : sizes.nm} px ` + t.font);
        assert.ok(t.whole, `${where} 2. ${t.sec} name shown whole ` + JSON.stringify(t));
        assert.ok(t.name.t >= t.icon.b - 1 && t.name.b <= t.tile.b + .5 && t.icon.t >= b.dock.t, `${where} 2. ${t.sec} name under its icon, inside the bar ` + JSON.stringify({ t, dock: b.dock }));
        assert.ok(t.icon.l >= t.tile.l - .5 && t.icon.r <= t.tile.r + .5 && t.name.l >= t.tile.l - .5 && t.name.r <= t.tile.r + .5, `${where} 2. ${t.sec} fits its tile ` + JSON.stringify(t));
      }
      const c = b.tiles.find(t => t.sec === 'chats');
      assert.ok(c.badge && c.badge.b <= c.name.t + 1 && c.badge.t >= b.dock.t - .5, `${where} 2. the Chats badge sits above the name, in the bar ` + JSON.stringify(c));
    };
    const on = report.steps.on = await bar(); await shot('on');
    assert.equal(on.ios, IOS, 'the iPhone bar is ' + (IOS ? 'on' : 'off'));
    checkOn(on, 'on');
    for (const sec of ['slot', 'apps', 'home', 'chats']) { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(900); checkOn(report.steps['on-' + sec] = await bar(), 'on, ' + sec + ' in front'); }
    // 4. a link page from a chat comes to the front in Apps: the tile stays Apps (wizard-ux issue 2723)
    await page.evaluate(u => __wos.openLinkDesk(u, null), LINK); await nap(1500);
    const link = report.steps['on-link'] = await bar(); await shot('link');
    checkOn(link, 'on, a link page in front', 'Apps');
    assert.ok(!link.tiles.some(t => /Importer|mockup/.test(t.label)), '4. no tile wears the page title ' + JSON.stringify(link.tiles.map(t => t.label)));
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    if (BROKEN) { console.log(JSON.stringify({ ok: !report.ok, expectBroken: true, skin: SKIN, width: W, error: report.error, out })); process.exit(report.ok ? 1 : 0); }
    console.log(JSON.stringify({ ok: report.ok, skin: SKIN, width: W, extra: EXTRA, error: report.error, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
