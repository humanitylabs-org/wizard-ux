'use strict';
// The selected tab in the phone bar as one capsule (wizard-ux issue 2184, switch wizard/phone-bar-capsule, off by
// default), in a real browser on a disposable synthetic box (every write is refused or answered by the fixture).
// Phone 412x915, then 360, 320 and 280 px wide, with the AI and Humans bar (wizard/phone-chat-bar) on and off.
// QA_SWITCH=on: 1. the tile in front draws one capsule (its ::before) that holds BOTH its icon and its label;
// 2. the capsule is the same size on every tile and centred on it, so the four capsule spots mirror around the orb;
// 3. the orb's language: a faint accent fill, a glow rising from below (a radial gradient) and a thin accent ring;
// 4. icon and label in the accent colour, the label bold; the other tiles show no capsule and stay muted; there is no
// second pill behind the icon only (the old wizard/phone-chat-bar one); tapping another tile moves the capsule.
// Then the switch flipped off live: no capsule, today's bar back.
// QA_SWITCH=off: no tile draws a capsule; the bar is exactly today's (with wizard/phone-chat-bar: the pill behind the
// icon only).
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_BAR=on|off] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-phone-bar-capsule.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-capsule-2184.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-capsule-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', BAR = process.env.QA_BAR !== 'off', SKIN = process.env.QA_SKIN || 'nebula';
const ID = 'wizard/phone-bar-capsule';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SWITCH ? 'on' : 'off'}-${BAR ? 'aibar' : 'bar'}-${SKIN}`;
const report = { origin, web, switch: SWITCH, bar: BAR, skin: SKIN, steps: {} };
const STUB = '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">Messenger</p></body>';
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { ...(SWITCH ? { [ID]: true } : {}), ...(BAR ? { 'wizard/phone-chat-bar': true } : {}) };
    await context.addInitScript(({ mix, skin }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify([{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', kind: 'wizard' }]),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin: SKIN });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p.startsWith('/messenger/')) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: STUB });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }] } });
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
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const shot = async (name, full) => {
      await page.evaluate(() => document.fonts.ready); await nap(400);
      const d = await page.locator('#dock').boundingBox(), vw = page.viewportSize().width;
      const clip = full ? undefined : { x: 0, y: Math.max(0, d.y - 12), width: vw, height: d.height + 24 };
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`), clip });
    };
    // Each tile: its capsule (the ::before box, also when hidden), its icon and label boxes, how it is painted.
    const bar = () => page.evaluate(() => {
      const px = v => parseFloat(v) || 0;
      const orb = document.querySelector('#orbWrap').getBoundingClientRect();
      const tiles = [...document.querySelectorAll('#dock .sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), cap = getComputedStyle(b, '::before'), cs = getComputedStyle(nm), ics = getComputedStyle(ic);
        const r = b.getBoundingClientRect(), has = cap.content !== 'none' && cap.content !== 'normal' && cap.position === 'absolute';
        const box = has ? { l: r.left + px(cap.left), r: r.right - px(cap.right), t: r.top + px(cap.top), b: r.bottom - px(cap.bottom) } : null;
        const q = el => { const x = el.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
        const inside = (o) => box && o.l >= box.l - .5 && o.r <= box.r + .5 && o.t >= box.t - .5 && o.b <= box.b + .5;
        const shown = [...nm.querySelectorAll('span')].filter(x => x.getClientRects().length).map(x => x.textContent).join('') || nm.textContent;
        return { sec: b.dataset.sec, label: shown.trim(), on: b.classList.contains('on'),
          capsule: has && +cap.opacity > .5 && cap.backgroundImage !== 'none' ? { w: Math.round(box.r - box.l), h: Math.round(box.b - box.t), cx: (box.l + box.r) / 2, tileCx: (r.left + r.right) / 2, radius: cap.borderRadius, image: cap.backgroundImage, bg: cap.backgroundColor, shadow: cap.boxShadow, wraps: inside(q(ic)) && inside(q(nm)) } : null,
          spot: box ? { w: Math.round(box.r - box.l), h: Math.round(box.b - box.t), cx: (box.l + box.r) / 2 } : null,
          iconPill: ics.backgroundColor, iconColor: getComputedStyle(ic).color, weight: +cs.fontWeight, color: cs.color, opacity: +cs.opacity, iconOpacity: +ics.opacity };
      });
      const p = document.createElement('i'); p.style.color = 'var(--wz-accent, var(--violet-2))'; document.body.append(p); const accent = getComputedStyle(p).color; p.remove();
      return { tiles, accent, orbCx: (orb.left + orb.right) / 2, current: window.WizCore.phoneSections.current() };
    });
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(900); };
    const check = (b, sec, where) => {
      const on = b.tiles.find(t => t.on), off = b.tiles.filter(t => !t.on);
      assert.equal(on?.sec, sec, `${where}: the tile in front is ${sec} ` + JSON.stringify(b.tiles));
      if (!SWITCH) { assert.ok(b.tiles.every(t => !t.capsule), `${where} off: no tile draws a capsule ` + JSON.stringify(b.tiles)); return; }
      // 1. One capsule behind icon AND label.
      assert.ok(on.capsule && on.capsule.wraps, `${where} 1. one capsule holds the icon and the label ` + JSON.stringify(on));
      // 2. Same size on every tile, centred on it, mirrored around the orb.
      const spots = b.tiles.map(t => t.spot);
      assert.ok(spots.every(s => s && Math.abs(s.w - spots[0].w) <= 1 && Math.abs(s.h - spots[0].h) <= 1), `${where} 2. the same size on every tile ` + JSON.stringify(spots));
      assert.ok(Math.abs(on.capsule.cx - on.capsule.tileCx) < 1, `${where} 2. centred on its tile ` + JSON.stringify(on.capsule));
      if (spots.length === 4) {
        const d = spots.map(s => s.cx - b.orbCx);
        assert.ok(Math.abs(d[0] + d[3]) <= 1.5 && Math.abs(d[1] + d[2]) <= 1.5, `${where} 2. mirrored around the orb ` + JSON.stringify({ d, orb: b.orbCx }));
      }
      // 3. The orb's language: faint accent fill, glow rising from below, thin accent ring.
      assert.ok(/radial-gradient/.test(on.capsule.image) && on.capsule.bg !== 'rgba(0, 0, 0, 0)' && /inset/.test(on.capsule.shadow) && +on.capsule.radius.replace('px', '') >= 12, `${where} 3. glass fill, glow from below, ring ` + JSON.stringify(on.capsule));
      // 4. Accent icon and bold accent label; the rest muted with no capsule and no icon-only pill.
      assert.ok(on.weight >= 700 && on.color === b.accent && on.iconColor === b.accent, `${where} 4. accent and bold in front ` + JSON.stringify({ on, accent: b.accent }));
      assert.equal(on.iconPill, 'rgba(0, 0, 0, 0)', `${where} 4. no second pill behind the icon only`);
      assert.ok(off.every(t => !t.capsule && t.weight < 700 && t.opacity < .7 && t.iconPill === 'rgba(0, 0, 0, 0)'), `${where} 4. the others are muted ` + JSON.stringify(off));
    };
    await tap('chats');
    const B1 = report.steps.chats = await bar(); await shot('1-chats'); await shot('1-chats-full', true);
    check(B1, 'chats', '412 chats');
    if (BAR) assert.deepEqual(B1.tiles.map(t => t.label), ['Home', 'AI', 'Humans', 'Apps'], 'the AI and Humans bar ' + JSON.stringify(B1.tiles));
    await tap('slot');
    const B2 = report.steps.slot = await bar(); await shot('2-slot');
    check(B2, 'slot', '412 slot');
    await tap('home');
    const B3 = report.steps.home = await bar(); await shot('3-home');
    check(B3, 'home', '412 home');
    await tap('chats');
    report.steps.widths = {};
    for (const w of [360, 320, 280]) {
      await page.setViewportSize({ width: w, height: 800 }); await nap(700);
      const B = report.steps.widths[w] = await bar(); await shot(`4-w${w}`);
      check(B, 'chats', `${w}px`);
    }
    if (SWITCH) {
      await page.setViewportSize({ width: 412, height: 915 }); await nap(500);
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200);
      const still = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
      assert.equal(still, false, 'flipped off live: the switch is off');
      const B = report.steps.flippedOff = await bar(); await shot('5-flipped-off');
      assert.ok(B.tiles.every(t => !t.capsule), 'flipped off live: no capsule ' + JSON.stringify(B.tiles));
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, switch: SWITCH, bar: BAR, skin: SKIN, error: report.error, out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
