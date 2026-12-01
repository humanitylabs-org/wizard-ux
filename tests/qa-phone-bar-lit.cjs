'use strict';
// Lit phone bar (wizard-ux issue 2233, switch wizard/phone-bar-lit, off by default), in a real browser on a disposable
// synthetic box (every write is refused or answered by the fixture). A 390 px phone with 14 chats in the list, an
// app pinned in the Messenger slot (Calendar) and another app open in Apps (Notes), so every slot holds a swapped app.
// QA_SWITCH=on (default):
// 1. every slot shows its app's name under its icon (Home, Chats, Calendar, Notes), inside the bar;
// 2. the tile in front: icon lit (full strength, a glow, no greying) and its label in the skin's text colour, bold;
//    the others greyed and dimmed; no capsule (::before), no underline (::after, text-decoration, border), no pill
//    behind the icon, also with wizard/phone-chat-bar and wizard/phone-bar-capsule on (QA_BAR=on); the Chats badge is
//    drawn at full strength inside the bar without covering the label; tapping another tile moves the lit state;
// 3. the orb draws no ring and nothing of it shows over the list: the 40 px of list above the bar are pixel-identical
//    with and without the orb;
// 4. the orb's own look (its app icon, size, place) is the same as with the switch off.
// Then the switch flipped off live: the ring and today's bar are back.
// QA_SWITCH=off: today's bar: the ring is drawn, unselected tiles at 55 % with no greying.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_BAR=on|off] [QA_SKIN=nebula] [QA_W=390] [QA_WEB=<web dir>]
//        [QA_OUT=dir] [QA_FONT=<Roboto .ttf>: screenshots in Roboto] node tests/qa-phone-bar-lit.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-lit-2233.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-lit-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', BAR = process.env.QA_BAR === 'on', SKIN = process.env.QA_SKIN || 'nebula';
const W = +(process.env.QA_W || 390), H = 844, FONT = process.env.QA_FONT || '';
const ID = 'wizard/phone-bar-lit';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SWITCH ? 'on' : 'off'}${BAR ? '-aibar-capsule' : ''}-${SKIN}-${W}`;
const report = { origin, web, switch: SWITCH, bar: BAR, skin: SKIN, width: W, steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { ...(SWITCH ? { [ID]: true } : {}), ...(BAR ? { 'wizard/phone-chat-bar': true, 'wizard/phone-bar-capsule': true } : {}) };
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': 'wizard-calendar',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p === '/qa-font.ttf' && FONT) return r.fulfill({ path: FONT, contentType: 'font/ttf' });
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
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' + (FONT ? '@font-face{font-family:QARoboto;src:url(/qa-font.ttf)}html,html *{font-family:QARoboto!important}' : '') });
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1000); };
    // Notes open in Apps (the Apps slot takes its name), then back to Chats.
    await page.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP.notes)); await nap(1200);
    await tap('chats');
    const shot = async (name, full) => {
      await page.evaluate(() => document.fonts.ready); await nap(400);
      const d = await page.locator('#dock').boundingBox(), vw = page.viewportSize().width;
      const clip = full ? undefined : { x: 0, y: Math.max(0, d.y - 40), width: vw, height: d.height + 40 };
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`), clip });
    };
    const bar = () => page.evaluate(() => {
      const q = el => { const x = el.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
      const dock = q(document.querySelector('#dock'));
      const p = document.createElement('i'); p.style.color = 'var(--wz-text, var(--ink))'; document.querySelector('#dock').append(p); const text = getComputedStyle(p).color; p.remove();
      const tiles = [...document.querySelectorAll('#dock .sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), bg = b.querySelector('.sec-bg'), cs = getComputedStyle(nm), ics = getComputedStyle(ic);
        const before = getComputedStyle(b, '::before'), after = getComputedStyle(b, '::after');
        const shown = [...nm.querySelectorAll('span')].filter(x => x.getClientRects().length);
        const lr = q(shown[0] || nm), ir = q(ic);
        const deco = el => { const s = getComputedStyle(el); return { line: s.textDecorationLine, border: s.borderBottomWidth + ' ' + s.borderBottomStyle, shadow: s.boxShadow }; };
        return { sec: b.dataset.sec, on: b.classList.contains('on'), label: (shown.map(s => s.textContent).join('') || nm.textContent).trim(),
          labelBox: lr, iconBox: ir, labelVisible: lr.r - lr.l > 4 && lr.b - lr.t > 4 && +cs.opacity > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
          labelBelowIcon: lr.t >= ir.b - 1, insideDock: lr.t >= dock.t && lr.b <= dock.b && ir.t >= dock.t,
          color: cs.color, weight: +cs.fontWeight, opacity: +cs.opacity, iconOpacity: +ics.opacity, iconFilter: ics.filter, iconPill: ics.backgroundColor,
          before: { content: before.content, display: before.display, opacity: before.opacity, image: before.backgroundImage, bg: before.backgroundColor },
          after: { content: after.content, display: after.display }, deco: [deco(b), deco(nm), deco(ic)],
          badge: bg ? { text: bg.textContent, box: q(bg), opacity: +getComputedStyle(bg).opacity, filter: getComputedStyle(bg).filter } : null };
      });
      const ring = document.querySelector('#orbWrap .orb-ring'), app = document.querySelector('#orbApp'), wrap = q(document.querySelector('#orbWrap'));
      return { tiles, text, dock, ring: ring ? getComputedStyle(ring).display : 'none', orb: { w: Math.round(wrap.r - wrap.l), cx: Math.round((wrap.l + wrap.r) / 2), app: app ? { hidden: app.hidden, html: app.innerHTML } : null }, current: window.WizCore.phoneSections.current() };
    });
    const painted = c => c.display !== 'none' && c.content !== 'none' && c.content !== 'normal' && +c.opacity > .05 && (c.image !== 'none' || c.bg !== 'rgba(0, 0, 0, 0)');
    const check = (b, sec, where) => {
      const on = b.tiles.find(t => t.on), off = b.tiles.filter(t => !t.on);
      assert.equal(on?.sec, sec, `${where}: the tile in front is ${sec} ` + JSON.stringify(b.tiles.map(t => [t.sec, t.on])));
      // 1. A name under every icon, swapped apps included.
      assert.deepEqual(b.tiles.map(t => t.label), BAR ? ['Home', 'AI', 'Calendar', 'Notes'] : ['Home', 'Chats', 'Calendar', 'Notes'], `${where} 1. every slot names its app`);
      assert.ok(b.tiles.every(t => t.labelVisible && t.labelBelowIcon && t.insideDock), `${where} 1. every name shows under its icon, in the bar ` + JSON.stringify(b.tiles));
      if (!SWITCH) {
        assert.equal(b.ring, 'block', `${where} off: today's orb ring is drawn`);
        assert.ok(off.every(t => Math.abs(t.iconOpacity - .55) < .01 && !/grayscale/.test(t.iconFilter)), `${where} off: today's muted tiles ` + JSON.stringify(off));
        return;
      }
      // 2. Lit icon + white label; the rest greyed; nothing else.
      assert.ok(on.iconOpacity === 1 && /drop-shadow/.test(on.iconFilter) && !/grayscale/.test(on.iconFilter), `${where} 2. icon lit ` + JSON.stringify(on));
      assert.ok(on.color === b.text && on.weight >= 700 && on.opacity === 1, `${where} 2. label in the text colour, bold ` + JSON.stringify({ on, text: b.text }));
      assert.ok(off.every(t => /grayscale/.test(t.iconFilter) && t.iconOpacity <= .5 && t.opacity <= .6 && t.weight < 700), `${where} 2. the others greyed and dimmed ` + JSON.stringify(off));
      assert.ok(b.tiles.every(t => !painted(t.before) && (t.after.display === 'none' || t.after.content === 'none') && t.iconPill === 'rgba(0, 0, 0, 0)'), `${where} 2. no capsule, underline or pill ` + JSON.stringify(b.tiles.map(t => [t.before, t.after, t.iconPill])));
      assert.ok(b.tiles.every(t => t.deco.every(d => d.line === 'none' && !/solid|double|dashed|dotted/.test(d.border) && !/inset/.test(d.shadow))), `${where} 2. no line under anything ` + JSON.stringify(b.tiles.map(t => t.deco)));
      const bg = b.tiles.find(t => t.sec === 'chats').badge;
      assert.ok(bg && bg.opacity === 1 && bg.filter === 'none' && bg.box.t >= b.dock.t - .5 && bg.box.b <= b.dock.b, `${where} 2. the Chats badge is full strength inside the bar ` + JSON.stringify(bg));
      const lb = b.tiles.find(t => t.sec === 'chats').labelBox;
      assert.ok(bg.box.b <= lb.t + 1, `${where} 2. the badge does not cover the name ` + JSON.stringify({ bg: bg.box, lb }));
      // 3. No ring.
      assert.equal(b.ring, 'none', `${where} 3. no ring around the orb`);
    };
    // The 40 px of list right above the bar, with the orb and with it hidden: identical means nothing of the orb is on the list.
    const overList = async () => {
      const d = await page.locator('#dock').boundingBox();
      const clip = { x: 0, y: Math.round(d.y) - 40, width: page.viewportSize().width, height: 40 };
      const calm = await page.addStyleTag({ content: '#orbWrap *, #orbWrap *::before, #orbWrap *::after { animation-play-state: paused !important; animation-delay: 0s !important; transition: none !important; }' });
      await nap(300); const a = await page.screenshot({ clip });
      const hide = await page.addStyleTag({ content: '#orbWrap { visibility: hidden !important; } #orbWrap * { visibility: hidden !important; }' });
      await nap(300); const b = await page.screenshot({ clip });
      await hide.evaluate(n => n.remove()); await calm.evaluate(n => n.remove());
      // Compare in the page (PNG decode via an <img>/canvas), as the largest channel difference.
      return page.evaluate(async ([a, b]) => {
        const px = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const A = await px(a), B = await px(b); let max = 0, n = 0;
        for (let i = 0; i < A.length; i += 4) { const m = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); if (m > max) max = m; if (m > 8) n++; }
        return { max, changed: n };
      }, [a.toString('base64'), b.toString('base64')]);
    };
    const B1 = report.steps.chats = await bar(); await shot('1-chats'); await shot('1-chats-full', true);
    check(B1, 'chats', 'chats');
    const L1 = report.steps.overList = await overList();
    if (SWITCH) assert.ok(L1.max <= 2, '3. nothing of the orb shows over the list above the bar ' + JSON.stringify(L1));
    for (const [sec, n] of [['slot', 2], ['apps', 3], ['home', 4]]) {
      await tap(sec);
      const B = report.steps[sec] = await bar(); await shot(`${n}-${sec}`);
      check(B, sec, sec);
    }
    await tap('chats');
    if (SWITCH) {
      // 4. The orb is the same with the switch off (size, place, its app icon), flipped live.
      const lit = await bar();
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1400);
      const still = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
      assert.equal(still, false, 'flipped off live: the switch is off');
      const B = report.steps.flippedOff = await bar(); await shot('5-flipped-off');
      assert.equal(B.ring, 'block', 'flipped off live: the ring is back');
      assert.ok(B.tiles.filter(t => !t.on).every(t => !/grayscale/.test(t.iconFilter)), 'flipped off live: no greying ' + JSON.stringify(B.tiles));
      assert.deepEqual(lit.orb, B.orb, '4. the orb (size, place, app icon) is the same on and off');
      report.steps.flippedOffOverList = await overList();
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, switch: SWITCH, bar: BAR, skin: SKIN, width: W, error: report.error, overList: report.steps.overList, offOverList: report.steps.flippedOffOverList, out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
