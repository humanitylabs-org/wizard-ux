'use strict';
// Phone full screen with a visible way out (wizard-ux issue 2300, switch wizard/full-screen-restyle, off by default), in a
// real browser on a disposable synthetic box (every write is refused or answered by the fixture). A 390x844 phone, a long
// Chats thread, real touches through CDP. With the switch on (QA_SWITCH=on, the default), per skin (QA_SKINS):
// 2. the expand glyph sits next to X in the window header, 44 px, and a tap on it enters full screen;
// 1. a capsule at the top shows "Chats" and Exit (44 px touch target), fully opaque, the thread below it; after ~3.5 s it
//    rests as a small chip; a touch near the top wakes it, so does a tap on the chip;
// 3. the orb is alone (no bar tiles, ring or moons beside it), right, above the message box;
// 4. the handle is a visible opaque pill; the first three entries show an opaque "Swipe up to exit" hint above the message
//    box (no toast over the messages), the fourth does not; the handle widens while you swipe;
// 5. Exit, pinch in (two fingers), swipe up from the bottom edge and Back each return to the tiles, the capsule gone;
//    capsule, hint and handle paint the same pixels over loud stripes as over a blank background;
//    a hosted app's capsule names the app; with prefers-reduced-motion the capsule and hint do not animate.
// QA_SWITCH=off: no capsule, no hint, no header glyph on the borderless frame, today's toast; it writes off-<skin>.json with
// the measurements, so the same run against main's web (QA_WEB=<main>/web) must give the same file.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKINS=nebula,obsidian-light] [QA_W=390] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-full-screen-restyle.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://full-screen-2300.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'full-screen-restyle-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const W = +(process.env.QA_W || 390), H = 844, ID = 'wizard/full-screen-restyle';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const LONG = 'Mint stays in its own pot so it cannot take over. Parsley and chives are fine together on the kitchen sill; they only need a few hours of sun. ';
const msgs = []; for (let i = 0; i < 8; i++) { msgs.push(['user', 'And the herbs, part ' + (i + 1) + '?', i * 60]); msgs.push(['assistant', LONG + LONG, i * 60 + 30]); }
const THREADS = { 'qa-garden': { title: 'Garden plan', at: now - 3600e3, msgs } };
const APPS = [['notes', 'Notes']];
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: 'assistant', content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at) });
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const report = { origin, web, switch: SWITCH, width: W, cases: [] };

async function run(browser, skin, { reduced = false } = {}) {
  const stem = `${SWITCH ? 'on' : 'off'}-${skin}${reduced ? '-reduced' : ''}`, entry = { stem, errors: [], refused: [], steps: {} };
  report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, mix, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { skin, mix: SWITCH ? { [ID]: true } : {}, apps: APPS });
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
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        const t0 = s.at / 1000 - 600;
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    assert.equal(await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID), SWITCH, 'the switch is ' + (SWITCH ? 'on' : 'off'));
    const cdp = await context.newCDPSession(page);
    const vis = sel => page.locator(sel).filter({ visible: true }).first();
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
    const imm = () => page.evaluate(() => document.getElementById('device').classList.contains('immersive'));
    const focusId = () => page.evaluate(() => __wos.desks[__wos.idx].focus);
    const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
    const pinch = async (d0, d1) => {
      const cx = W / 2, cy = 420, steps = 8;
      await touch('touchStart', [[cx - d0 / 2, cy], [cx + d0 / 2, cy]]);
      for (let i = 1; i <= steps; i++) { const d = d0 + (d1 - d0) * i / steps; await touch('touchMove', [[cx - d / 2, cy], [cx + d / 2, cy]]); await nap(16); }
      await touch('touchEnd', []); await nap(700);
    };
    const swipeUp = async (probe) => {
      const x = W / 2, y0 = H - 4; let mid = null;
      await touch('touchStart', [[x, y0]]);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', [[x, y0 - i * 14]]); await nap(16); if (i === 5 && probe) mid = await probe(); }
      await touch('touchEnd', []); await nap(700); return mid;
    };
    const tap = async (x, y, hold = 30) => { await touch('touchStart', [[x, y]]); await nap(hold); await touch('touchEnd', []); await nap(250); };
    const look = () => page.evaluate(() => {
      const q = el => { if (!el || !el.getClientRects().length) return null; const x = el.getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom), w: Math.round(x.width), h: Math.round(x.height) }; };
      const cs = el => el ? getComputedStyle(el) : null;
      const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return c && c.startsWith('color(') ? (/\/\s*([\d.]+)\)/.exec(c)?.[1] ?? '1') * 1 : null; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? +p[3] : 1; };
      const device = document.getElementById('device'), pill = document.getElementById('immPill'), hint = document.getElementById('immHint');
      const shown = el => !!el && el.getClientRects().length > 0 && cs(el).visibility === 'visible' && +cs(el).opacity > .99;
      const id = __wos.desks[__wos.idx].focus, win = document.querySelector(`.win[data-win="${id}"]`);
      const bar = win?.querySelector(':scope > .wbar'), full = bar?.querySelector(':scope > [data-wact="full"]'), close = bar?.querySelector(':scope > [data-wact="close"]');
      const comp = [...document.querySelectorAll('.win.full .ch-thread .ch-compose, .win .ch-thread .ch-compose')].find(n => n.getClientRects().length);
      const head = [...document.querySelectorAll('.ch-thread .ch-thead, .ch-thread .ch-head, .ch-thread [data-chback]')].find(n => n.getClientRects().length);
      const edgeI = document.querySelector('#immEdge i'), dock = document.getElementById('dock'), x = pill?.querySelector('.imm-pill-x');
      const toast = document.getElementById('toast');
      let target = null;
      if (shown(pill) && x && x.getClientRects().length) { const b = x.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2; target = { up: !!document.elementFromPoint(cx, cy - 20)?.closest('.imm-pill-x'), down: !!document.elementFromPoint(cx, cy + 20)?.closest('.imm-pill-x'), h: Math.round(b.height + 16) }; }
      return {
        cls: device.className, full: !!__wos.desks[__wos.idx].full,
        pill: { shown: shown(pill), box: q(pill), state: pill?.dataset.state || null, text: (pill?.innerText || '').replace(/\s+/g, ' ').trim(), bg: alpha(cs(pill)?.backgroundColor), edge: alpha(cs(pill)?.borderTopColor), display: cs(pill)?.display || null, x: q(x), target, transition: cs(pill)?.transitionDuration },
        hint: { shown: shown(hint), box: q(hint), text: (hint?.innerText || '').trim(), bg: alpha(cs(hint)?.backgroundColor), display: cs(hint)?.display || null, transition: cs(hint)?.transitionDuration },
        handle: { box: q(edgeI), op: cs(edgeI)?.opacity, bg: alpha(cs(edgeI)?.backgroundColor) },
        header: { bar: q(bar), full: shown(full) ? q(full) : null, close: q(close) },
        comp: q(comp), head: q(head), dock: q(dock),
        tiles: [...dock.querySelectorAll('.sec-tile, .sec-side')].filter(n => n.getClientRects().length && cs(n).visibility !== 'hidden' && cs(n).display !== 'none').length,
        ring: cs(document.querySelector('#orbWrap .orb-ring'))?.display, moons: cs(document.querySelector('#orbWrap .moons'))?.display,
        toast: toast && toast.classList.contains('show') ? toast.textContent.trim() : (toast && cs(toast).opacity > .5 ? toast.textContent.trim() : ''),
      };
    });
    // Paints the same pixels over loud stripes as over a blank background: a striped layer goes right under the piece.
    const sameOver = async (sel, name) => {
      const box = await page.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(), iy = b.height > 8 ? 2 : 1, ix = Math.min(b.height / 2, b.width / 2 - 1); return { x: b.left + ix, y: b.top + iy, width: b.width - 2 * ix, height: b.height - 2 * iy }; }, sel); // inside the rounded ends
      const clip = { x: Math.ceil(box.x), y: Math.ceil(box.y), width: Math.max(1, Math.floor(box.width) - 1), height: Math.max(1, Math.floor(box.height) - 1) };
      const paint = bg => page.evaluate(({ s, bg, c }) => { let n = document.getElementById('qaUnder'); if (!n) { n = document.createElement('div'); n.id = 'qaUnder'; document.getElementById('device').append(n); }
        const z = +getComputedStyle(document.querySelector(s)).zIndex || 1; n.style.cssText = `position:absolute;z-index:${z - 1};left:${c.x - 20}px;top:${c.y - 20}px;width:${c.width + 40}px;height:${c.height + 40}px;pointer-events:none;background:${bg}`; }, { s: sel, bg, c: clip });
      await paint('#000'); await nap(120); const a = await page.screenshot({ clip });
      await paint('repeating-linear-gradient(45deg,#ff0,#ff0 3px,#f0f 3px,#f0f 6px,#fff 6px,#fff 9px)'); await nap(120); const b = await page.screenshot({ clip });
      if (!a.equals(b)) { console.error(await page.evaluate(s => { const e = document.querySelector(s), u = document.getElementById('qaUnder'); return [document.getElementById('device').className, document.activeElement?.tagName, document.activeElement?.className, e.parentElement.id, getComputedStyle(e).zIndex, getComputedStyle(e).position, getComputedStyle(e).backgroundColor, getComputedStyle(e).opacity]; }, sel)); await page.screenshot({ path: path.join(out, `${stem}-opaque-full.png`) }); fs.writeFileSync(path.join(out, `${stem}-opaque-a.png`), a); fs.writeFileSync(path.join(out, `${stem}-opaque-b.png`), b); }
      assert.ok(a.equals(b), `${name} is fully opaque (same pixels over black and over loud stripes)`);
      await page.evaluate(() => document.getElementById('qaUnder')?.remove());
    };

    // Chats with a long thread on its own desk.
    await page.evaluate(() => __wos.openSheet('inbox'));
    await vis('.ch-list [data-chopen="qa-garden"]').click(); await vis('.ch-thread .ch-compose').waitFor({ timeout: 10000 }); await nap(1200);
    const tiled = entry.steps.tiled = await look(); await shot('0-tiled');
    assert.equal(tiled.full, false, 'starts tiled');
    if (!SWITCH) {
      // Today: X only in the borderless header, the toast on entry, no capsule or hint, tiles beside the corner orb.
      await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(900);
      const f = entry.steps.full = await look(); await shot('1-full');
      assert.ok(f.cls.includes('immersive'), 'full screen');
      assert.ok([null, 'none'].includes(f.pill.display), 'off: no capsule'); assert.ok([null, 'none'].includes(f.hint.display), 'off: no hint'); // null: main has no such element
      assert.match(f.toast, /Pinch in or swipe up/, 'off: the toast over the content, as today');
      for (let i = 0; i < 4 && await imm(); i++) { await page.evaluate(() => __wos.onBack()); await nap(900); }
      assert.equal(await imm(), false, 'off: Back leaves (after the chat steps back to the list, as today)');
      const strip = s => ({ backLog: undefined, cls: s.cls.split(' ').filter(c => c !== 'imm-tip').sort().join(' '), full: s.full, header: s.header, comp: s.comp, dock: s.dock, tiles: s.tiles, ring: s.ring, moons: s.moons, handle: s.handle });
      fs.writeFileSync(path.join(out, `off-${skin}.json`), JSON.stringify({ tiled: strip(tiled), full: strip(f) }, null, 1));
      entry.pass = true; return;
    }

    // 2. The expand glyph next to X, tapped.
    assert.ok(tiled.header.full, '2. the expand glyph shows in the header ' + JSON.stringify(tiled.header));
    assert.ok(tiled.header.full.w >= 44 && tiled.header.full.h >= 44, '2. the glyph is a 44 px target ' + JSON.stringify(tiled.header.full));
    assert.ok(tiled.header.full.r <= tiled.header.close.l + 1 && tiled.header.close.l - tiled.header.full.r < 12, '2. the glyph sits right next to X ' + JSON.stringify(tiled.header));
    const g = tiled.header.full; await tap(g.l + g.w / 2, g.t + g.h / 2); await nap(700);
    const a = entry.steps.entered = await look(); await shot('1-full');
    assert.ok(a.cls.includes('immersive') && a.full, '2. the glyph enters full screen');
    // 1. The capsule.
    assert.ok(a.pill.shown && a.pill.state === 'awake', '1. the capsule shows ' + JSON.stringify(a.pill));
    assert.match(a.pill.text, /^Chats Exit$/, '1. the capsule names the app and has Exit');
    assert.equal(a.pill.bg, 1, '1. the capsule fill is opaque'); assert.equal(a.pill.edge, 1, '1. the capsule edge is opaque');
    assert.ok(a.pill.target && a.pill.target.up && a.pill.target.down && a.pill.target.h >= 44, '1. Exit is a 44 px touch target ' + JSON.stringify(a.pill.target));
    assert.ok(a.pill.box.t >= 0 && a.pill.box.b <= 48, '1. the capsule is in the top band ' + JSON.stringify(a.pill.box));
    assert.ok(a.head && a.head.t >= a.pill.box.b, '1. the thread header starts below the capsule ' + JSON.stringify({ head: a.head, pill: a.pill.box }));
    // 4. Hint and handle; no toast.
    assert.ok(a.hint.shown && a.hint.text === 'Swipe up to exit', '4. the hint shows on the first entry ' + JSON.stringify(a.hint));
    assert.equal(a.hint.bg, 1, '4. the hint is opaque');
    assert.ok(a.comp && a.hint.box.b <= a.comp.t, '4. the hint sits above the message box, not over it ' + JSON.stringify({ hint: a.hint.box, comp: a.comp }));
    assert.equal(a.toast, '', '4. no toast over the messages');
    assert.ok(a.handle.box && a.handle.op === '1' && a.handle.bg === 1 && a.handle.box.w >= 70, '4. the handle is a visible opaque pill ' + JSON.stringify(a.handle));
    // 3. The orb alone, right, above the message box.
    assert.equal(a.tiles, 0, '3. no bar tiles beside the orb');
    assert.equal(a.ring, 'none', '3. no ring'); assert.equal(a.moons, 'none', '3. no moons');
    assert.ok(a.dock.r >= W - 24 && a.dock.w <= 48, '3. the small orb is on the right ' + JSON.stringify(a.dock));
    assert.ok(a.dock.b <= a.comp.t, '3. the orb floats above the message box (not on its mic) ' + JSON.stringify({ dock: a.dock, comp: a.comp }));
    // The pixel checks take longer than the hint stays on this slow host: hold the entry state while they run.
    const hold = await page.addStyleTag({ content: '#immHint{opacity:1!important;visibility:visible!important;transition:none!important;transform:translate(-50%,0)!important} #immPill{transition:none!important}' });
    const nm = await page.evaluate(() => { const b = document.querySelector('#immPill .imm-pill-nm').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await tap(nm[0], nm[1]); // a touch on the capsule keeps it awake for the next 3.5 s
    await sameOver('#immPill', '1. the capsule'); await sameOver('#immHint', '4. the hint'); await sameOver('#immEdge i', '4. the handle');
    await hold.evaluate(n => n.remove());
    // 1. Rest after ~3.5 s, wake by a touch near the top, and by a tap on the chip.
    await nap(4200);
    const d = entry.steps.rested = await look(); await shot('2-rested');
    assert.ok(d.pill.shown && d.pill.state === 'dim' && d.pill.box.w <= 40 && d.pill.text === '', '1. the capsule rests as a small chip ' + JSON.stringify(d.pill));
    assert.equal(d.pill.bg, 1, '1. the chip is opaque'); await sameOver('#immPill', '1. the resting chip');
    assert.equal(d.hint.shown, false, '4. the hint is gone after a few seconds');
    await tap(60, d.pill.box.b + 24);
    assert.equal((await look()).pill.state, 'awake', '1. a touch near the top wakes it');
    await nap(4200); assert.equal((await look()).pill.state, 'dim', 'rests again');
    // Taps across the whole chip only wake it: the capsule widens under the finger and Exit must not take that tap.
    for (const at of [.15, .5, .7, .85]) {
      const r = (await look()).pill.box; await tap(r.l + r.w * at, r.t + r.h / 2, 130); await nap(200); // a normal 130 ms tap
      const k = await look(); assert.ok(k.cls.includes('immersive') && k.pill.state === 'awake', `1. a tap at ${at * 100}% of the chip wakes it and stays in full screen ` + JSON.stringify(k.pill));
      await nap(4200); assert.equal((await look()).pill.state, 'dim', 'rests again');
    }
    const c = (await look()).pill.box; await tap(c.l + c.w / 2, c.t + c.h / 2);
    assert.equal((await look()).pill.state, 'awake', '1. a tap on the chip wakes it'); assert.equal(await imm(), true, 'the chip tap stays in full screen');
    // The tapped chip keeps focus in some browsers: the capsule still rests again (a tap is not keyboard focus).
    await page.evaluate(() => document.querySelector('#immPill .imm-pill-g').focus({ focusVisible: false }));
    await nap(4200); assert.equal((await look()).pill.state, 'dim', '1. rests again after a chip tap, focus or not');
    await tap(60, (await look()).pill.box.b + 24); assert.equal((await look()).pill.state, 'awake', 'awake again for Exit');
    // 5. Exit.
    const x = (await look()).pill.x; await tap(x.l + x.w / 2, x.t + x.h / 2); await nap(500);
    const e = entry.steps.exit = await look(); await shot('3-after-exit');
    assert.ok(!e.cls.includes('immersive') && !e.full, '5. Exit returns to the tiles');
    assert.equal(e.pill.shown, false, '5. the capsule is gone');
    // Entry 2: two-finger spread; 5. pinch in leaves.
    await pinch(80, 260);
    const s2 = entry.steps.spread = await look();
    assert.ok(s2.cls.includes('immersive'), '2. a two-finger spread still enters full screen');
    assert.ok(s2.hint.shown && s2.pill.shown, '4. the hint shows on the second entry too');
    await pinch(260, 70);
    assert.equal(await imm(), false, '5. pinch in leaves');
    // Entry 3: spread; 5. swipe up from the bottom edge leaves, the handle widening during the swipe.
    await pinch(80, 260); assert.equal(await imm(), true, 'third entry');
    assert.equal((await look()).hint.shown, true, '4. the hint shows on the third entry');
    await nap(3800);
    const mid = await swipeUp(() => look());
    assert.ok(mid && mid.handle.box.w >= 110, '4. the handle widens while you swipe ' + JSON.stringify(mid?.handle));
    assert.equal(await imm(), false, '5. swipe up leaves');
    // Entry 4: no hint any more; 5. Back leaves (the browser's own Back) and the page stays.
    await pinch(80, 260); const s4 = entry.steps.fourth = await look();
    assert.ok(s4.cls.includes('immersive') && s4.pill.shown, 'fourth entry');
    assert.equal(s4.hint.shown, false, '4. the fourth entry has no hint');
    assert.equal(s4.toast, '', '4. and no toast');
    // Back takes its usual steps (as today): the open chat goes back to the chat list in full screen, the capsule still
    // there, then Back returns to the tiles. The browser's own Back, one press at a time.
    const log0 = (await page.evaluate(() => window.__backLog || [])).length;
    for (let i = 0; i < 4 && await imm(); i++) {
      await page.goBack().catch(() => {}); await nap(900);
      if (await imm()) assert.ok((await look()).pill.shown, '5. still in full screen after a Back step: the capsule stays');
    }
    assert.ok(page.url().startsWith(origin + prefix), 'Back never leaves Wizard');
    assert.equal(await imm(), false, '5. Back leaves full screen');
    entry.steps.backLog = (await page.evaluate(() => window.__backLog || [])).slice(log0);
    assert.equal(entry.steps.backLog.at(-1), 'tile', '5. the last Back step returned to the tiles ' + JSON.stringify(entry.steps.backLog));
    // A hosted app: the capsule names it.
    await page.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), 'notes'); await nap(1500);
    await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(900);
    const n = entry.steps.app = await look(); await shot('4-app');
    assert.match(n.pill.text, /^Notes Exit$/, 'a hosted app\'s capsule names it ' + JSON.stringify(n.pill));
    assert.ok(!n.cls.includes('orb-corner'), 'a hosted app keeps today\'s full screen without the bar');
    await page.evaluate(() => __wos.onBack()); await nap(800); assert.equal(await imm(), false, 'Back leaves the app\'s full screen');
    // The switch flipped off live: today's look, nothing of the capsule.
    await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1400);
    await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(900);
    const off = entry.steps.liveOff = await look();
    assert.ok(off.cls.includes('immersive') && off.pill.display === 'none' && off.hint.display === 'none', 'switch flipped off: no capsule or hint ' + JSON.stringify(off.pill));
    await page.evaluate(() => __wos.onBack()); await nap(600);
    assert.deepEqual(entry.errors, [], 'no page errors');
    entry.pass = true;
  } catch (e) { entry.pass = false; entry.error = String(e.stack || e); }
  finally { await context.close(); }
}

async function reducedMotion(browser, skin) {
  const entry = { stem: `reduced-${skin}`, errors: [] }; report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, mix }) => { if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v); }, { skin, mix: { [ID]: true } });
    await context.route('**/*', async r => { const u = new URL(r.request().url()), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (r.request().method() !== 'GET') return r.fulfill({ status: 405, json: {} });
      if (p.startsWith(prefix)) { const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html')); return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' }); }
      return r.fulfill({ json: ownerRead(p) }); });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.evaluate(() => __wos.openSheet('inbox')); await nap(800);
    await page.evaluate(() => { const w = document.querySelector('#track .win'); if (w) __wos.setFull(w.dataset.win, true); }); await nap(500);
    const t = await page.evaluate(() => ['#immPill', '#immHint', '#immEdge i'].map(s => getComputedStyle(document.querySelector(s)).transitionDuration));
    entry.transitions = t;
    for (const d of t) for (const part of d.split(',')) assert.ok(parseFloat(part) <= 0.0001, '5. reduced motion: no animation ' + JSON.stringify(t));
    entry.pass = true;
  } catch (e) { entry.pass = false; entry.error = String(e.stack || e); }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) await run(browser, skin);
    if (SWITCH) await reducedMotion(browser, SKINS[0]);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, `report-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify(report, null, 1));
    console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, error: c.error, errors: c.errors })), null, 1));
    process.exit(report.cases.every(c => c.pass) ? 0 : 1);
  }
})();
