'use strict';
// Smaller phone bar icons (switch wizard/phone-bar-compact, wizard-ux issue 2834), in a real browser on a disposable
// synthetic box (every write is refused or answered by the fixture). A phone with 14 chats, Messenger in the slot and
// Notes open in Apps (QA_LONG=1: YouTube Music in the slot, Troubleshooter in Apps). With the switch on:
// 1. each bar icon draws in a 24 px box (an app's own icon at 22 px) and each name at 10.5 px, as on main just before
//    the big icons (48f4940f8; QA_OLD=<that web/ dir> also measures it there and compares tile by tile);
// 2. the bar's height, the orb's size and place match the switch off (today's main);
// 3. the AI chats and Messages badges sit at the same height, on their icon's top right (not with QA_LONG: a pinned
//    app in the slot wears no badge);
// 4. a long app name stays on one line, shown whole in a smaller type (cut with … only at the 8 px floor, as on the
//    big bar: a selected YouTube Music on a 320 px phone).
// With the switch off the big icons are unchanged (at least 32 px on 412).
// Usage: QA_PLAYWRIGHT=<module> [QA_W=412] [QA_SKIN=nebula] [QA_LONG=1] [QA_IOS=1] [QA_OLD=<web dir>] [QA_OUT=dir]
//        node tests/qa-phone-bar-compact.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-compact-2834.test', prefix = '/wizard-os-home/';
let web = path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-compact-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', LONG = process.env.QA_LONG === '1', IOS = process.env.QA_IOS === '1';
const W = +(process.env.QA_W || 412), H = 844;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}${LONG ? '-long' : ''}${IOS ? '-ios' : ''}`;
const report = { origin, web, skin: SKIN, width: W, long: LONG, ios: IOS, steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes'], ['youtube-music', 'YouTube Music'], ['wizard-troubleshooter', 'Troubleshooter']];
const SLOT = LONG ? 'youtube-music' : '', IN_APPS = LONG ? 'wizard-troubleshooter' : 'notes';
const LINK = '/morning-previews/bring-exports-later/', LINK_TITLE = 'WizardOS · Importer: bring your AI · mockup';
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
const entry = { errors: [], refused: [] };
let browser;
async function measure(webDir, on, name) {
  web = webDir;
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: IOS ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = on ? { 'wizard/phone-bar-compact': true } : {};
    await context.addInitScript(({ mix, skin, apps, slot }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), ...(slot ? { 'wos.phone.slot.v1': slot } : {}),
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
    await page.evaluate(() => { const A = window.WizCore.apps('mobile').APP, n = window.WizCore.workspaceNav; n.setCount((A.wizard || { id: 'wizard' }).id, 3); n.setCount('messenger', 12); }); await nap(400);
    const m = await bar(); await shot(name); m.tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    if (LONG) for (const sec of ['slot', 'apps']) { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(900); m['front-' + sec] = await bar(); }
    await context.close(); return m;
  }
}
(async () => {
  browser = await chromium.launch();
  try {
    const off = report.steps.off = await measure(path.join(repo, 'web'), false, 'off');
    const on = report.steps.on = await measure(path.join(repo, 'web'), true, 'on');
    const old = process.env.QA_OLD ? (report.steps.old = await measure(process.env.QA_OLD, false, 'old')) : null;
    assert.ok(on.tweaks.split(' ').includes('wizard/phone-bar-compact') && !off.tweaks.split(' ').includes('wizard/phone-bar-compact'), 'the switch is on only in the on run');
    assert.equal(on.ios, IOS, 'the iPhone bar is ' + (IOS ? 'on' : 'off'));
    const big = W >= 400 ? 32 : 26;
    for (const t of off.tiles) assert.ok(t.icon.w >= big, `off: ${t.sec} keeps the big icon ` + JSON.stringify(t.icon));
    const runs = [['on', on], ...(LONG ? [['on, slot in front', on['front-slot']], ['on, apps in front', on['front-apps']]] : [])];
    for (const [where, b] of runs) for (const t of b.tiles) {
      const own = t.sec === 'slot' || (t.sec === 'apps' && !['Apps'].includes(t.label));
      assert.ok(Math.abs(t.icon.w - 24) < .6 || (own && Math.abs(t.icon.w - 22) < .6), `${where} 1. ${t.sec} icon in a 24 px box (an app's own 22) ` + JSON.stringify(t.icon));
      assert.ok(Math.abs(t.icon.w - t.icon.h) < .6, `${where} 1. ${t.sec} icon square`);
      const long = t.label.length > 9;
      if (!long || W >= 400 && t.label.length <= 12) assert.ok(Math.abs(t.font - 10.5) < .05, `${where} 1. ${t.sec} name at 10.5 px ` + t.font + ' ' + t.label);
      else assert.ok(t.font >= 8 && t.font <= 10.5, `${where} 4. ${t.sec} long name between 8 and 10.5 px ` + t.font);
      assert.equal(t.lines, 1, `${where} 4. ${t.sec} name on one line ` + t.label);
      assert.ok(t.whole || t.font <= 8.01, `${where} 4. ${t.sec} name shown whole (cut only at the 8 px floor, as on the big bar) ` + JSON.stringify(t));
      assert.ok(t.icon.l >= t.tile.l - .5 && t.icon.r <= t.tile.r + .5 && t.name.l >= t.tile.l - .5 && t.name.r <= t.tile.r + .5 && t.name.b <= b.dock.b - b.safe + .5, `${where} ${t.sec} fits its tile, inside the bar ` + JSON.stringify(t));
    }
    // 2. the bar and the orb as today
    assert.deepEqual([on.dock.t, on.dock.h, on.dock.w], [off.dock.t, off.dock.h, off.dock.w], '2. bar height and place ' + JSON.stringify([on.dock, off.dock]));
    assert.deepEqual(on.orb, off.orb, '2. orb size and place');
    // 3. both badges level, on their icon's top right
    const c = on.tiles.find(t => t.sec === 'chats'), s = on.tiles.find(t => t.sec === 'slot');
    if (!LONG) {
    assert.ok(c.badge && s.badge, '3. both badges drawn');
    assert.ok(Math.abs(c.badge.t - s.badge.t) < .6, '3. badges at the same height ' + JSON.stringify([c.badge, s.badge]));
    for (const t of [c, s]) assert.ok(t.badge.l > (t.icon.l + t.icon.r) / 2 && t.badge.l < t.icon.r + 2 && t.badge.b > t.icon.t && t.badge.t < t.icon.t + t.icon.h / 2, `3. ${t.sec} badge on its icon's top right ` + JSON.stringify([t.badge, t.icon]));
    assert.ok(c.badge.b <= c.name.t + 1, '3. the AI chats badge clears its name');
    }
    // 1. tile by tile as before the big icons
    if (old) for (const t of on.tiles) {
      const o = old.tiles.find(x => x.sec === t.sec);
      assert.ok(Math.abs(o.icon.w - t.icon.w) < .6 && Math.abs(o.icon.t - t.icon.t) < 1.5, `1. ${t.sec} icon as before ` + JSON.stringify([o.icon, t.icon]));
      if (t.label.length <= 9) assert.ok(Math.abs(o.font - t.font) < .05, `1. ${t.sec} name size as before ` + JSON.stringify([o.font, t.font]));
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, skin: SKIN, width: W, long: LONG, ios: IOS, error: report.error, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
