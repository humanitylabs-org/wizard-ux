'use strict';
// Approved phone navigation (humanitylabs-org/wizard-ux#2901, switch wizard/phone-nav-approved), in a real browser on a
// disposable synthetic box (every write is refused or answered by the fixture). A phone with Messenger in the slot and
// Mail open in Apps (QA_LONG=1: YouTube Music pinned into the slot, Troubleshooter in Apps), AI Chats and Messages
// counts QA_CC / QA_MC (default 1 and 1; 0 hides a badge, 12 is two digits). With the switch on:
// 1. Home, AI Chats, orb, Messages, the current app; each icon is vector (an svg path, no picture), at the approved
//    crop's size and place: the robot 19.95 x 23.94 px from 14.46 px under the bar's top, the double bubble 20.95 px
//    square from 16.46 px, the hat 22.1 px tall with its base 36.1 px under the bar's top (all within 0.6 px), each on
//    its name's centre; the robot is one path with its antenna, two eye holes and its tail, the bubbles one path of two;
// 2. the place you are on (Mail) has its name and glyph in the skin's text colour, no glow; the others are quiet;
// 3. the badges are level, on their icon's top right, clear of the orb's disc and of the names (none at 0);
// 4. every name is on one line, whole (or at the 8 px floor), inside its tile; no tile overlaps the orb's disc;
// 5. the orb's aura rises above the bar's top edge, fades smoothly (no step, no disc edge) and takes no tap: a press
//    above the bar lands on what is under it, a press on the orb still reaches the orb; tiles still switch places.
// QA_SWITCH=off: none of that; the bar's markup and geometry equal QA_OLD's (<main's web/ dir>) when given.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_W=393] [QA_DPR=3] [QA_SKIN=nebula] [QA_LONG=1] [QA_IOS=1]
//        [QA_CC=1] [QA_MC=1] [QA_OLD=<web dir>] [QA_OUT=dir] node tests/qa-phone-nav-approved.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-nav-approved-2901.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || path.join(repo, 'phone-nav-approved-evidence');
const ON = process.env.QA_SWITCH !== 'off', SKIN = process.env.QA_SKIN || 'nebula', LONG = process.env.QA_LONG === '1', IOS = process.env.QA_IOS === '1';
const W = +(process.env.QA_W || 393), H = 852, DPR = +(process.env.QA_DPR || 3), CC = +(process.env.QA_CC ?? 1), MC = +(process.env.QA_MC ?? 1);
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${ON ? 'on' : 'off'}-${SKIN}-${W}-x${DPR}${LONG ? '-long' : ''}${IOS ? '-ios' : ''}-c${CC}-${MC}`;
const report = { origin, on: ON, skin: SKIN, width: W, dpr: DPR, long: LONG, ios: IOS, counts: [CC, MC], steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['wizard-mail', 'Mail'], ['youtube-music', 'YouTube Music'], ['wizard-troubleshooter', 'Troubleshooter']];
const SLOT = LONG ? 'youtube-music' : '', IN_APPS = LONG ? 'wizard-troubleshooter' : 'wizard-mail';
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const entry = { errors: [], refused: [] };
let browser;
async function run(web, name) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: IOS ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, apps, slot, on }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), ...(slot ? { 'wos.phone.slot.v1': slot } : {}),
      ...(on ? { 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/phone-nav-approved': true } }) } : {}) })) localStorage.setItem(k, v);
  }, { skin: SKIN, apps: APPS, slot: SLOT, on: ON });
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
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, nm]) => ({ id, name: nm, url: `/${id}/`, source: 'apps.json' })) } });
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
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), IN_APPS); await nap(1200);
  await page.evaluate(({ cc, mc }) => { const A = window.WizCore.apps('mobile').APP, n = window.WizCore.workspaceNav; n.setCount((A.wizard || { id: 'wizard' }).id, cc); n.setCount('messenger', mc); }, { cc: CC, mc: MC }); await nap(500);
  await page.evaluate(() => document.fonts.ready); await nap(400);
  const m = await page.evaluate(() => {
    const q = el => { const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(2), r: +x.right.toFixed(2), t: +x.top.toFixed(2), b: +x.bottom.toFixed(2), w: +x.width.toFixed(2), h: +x.height.toFixed(2) }; };
    const dock = document.querySelector('#dock'), D = q(dock), cs = getComputedStyle(dock);
    const sp = document.createElement('i'); sp.style.cssText = 'position:absolute;height:var(--safe-b, 0px)'; dock.append(sp); const safe = sp.getBoundingClientRect().height; sp.remove();
    const tiles = [...dock.querySelectorAll('.sec-tile')].map(b => {
      const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), bg = b.querySelector('.sec-bg'), path = ic?.querySelector('svg path');
      const sgi = ic?.querySelector('.sgi');
      return { sec: b.dataset.sec, on: b.classList.contains('on'), nav: ic?.hasAttribute('data-pbf-nav') || false, label: nm.textContent.trim(), tile: q(b), icon: q(ic), ink: path ? q(path) : null,
        d: path?.getAttribute('d') || '', paths: ic ? ic.querySelectorAll('svg path').length : 0, imgs: ic ? ic.querySelectorAll('img').length : 0,
        name: q(nm), font: parseFloat(getComputedStyle(nm).fontSize), whole: nm.scrollWidth <= nm.clientWidth + .5, lines: Math.round(nm.getBoundingClientRect().height / (parseFloat(getComputedStyle(nm).lineHeight) || 1)),
        nameColor: getComputedStyle(nm).color, nameOpacity: getComputedStyle(nm).opacity, iconColor: getComputedStyle(ic).color, iconFilter: getComputedStyle(ic).filter,
        glyph: sgi ? getComputedStyle(sgi).backgroundColor : '', badge: bg ? q(bg) : null, badgeText: bg?.textContent || '' };
    });
    const probe = document.createElement('i'); probe.style.color = 'var(--wz-text, var(--ink))'; dock.append(probe); const text = getComputedStyle(probe).color; probe.remove();
    const wrap = document.querySelector('#orbWrap'), halo = wrap.querySelector('.orb-halo'), hs = getComputedStyle(halo), orb = wrap.querySelector('.orb');
    const cx = (D.l + D.r) / 2, above = document.elementFromPoint(q(wrap).l + q(wrap).w / 2, D.t - 8), onOrb = document.elementFromPoint(q(wrap).l + q(wrap).w / 2, q(wrap).t + q(wrap).h / 2);
    return { dock: D, overflowY: cs.overflowY, safe, html: dock.querySelector('.sec-side.left').innerHTML + dock.querySelector('.sec-side.right').innerHTML, tiles, text,
      orb: q(wrap), halo: { ...q(halo), size: halo.offsetWidth, pe: hs.pointerEvents, anim: hs.animationName, bg: hs.backgroundImage.slice(0, 40) }, orbMask: getComputedStyle(orb).maskImage || getComputedStyle(orb).webkitMaskImage || 'none',
      above: above ? (above.closest('#orbWrap') ? 'orb' : above.id || above.className || above.tagName) : '', onOrb: !!onOrb?.closest('#orbWrap'), cx };
  });
  // the silhouettes against their originals, drawn by the browser's own path filler (Path2D, nonzero): the robot against
  // the supplied 60 x 72 reference mask (tests/fixtures/approved-ai-chats-mask-2901.png); Messages against the recipe in
  // the issue's first comment, built here independently from Lucide's own path (stroked 1.2, mirrored, 28 image px,
  // the front 8 px right and down, a 1 image px gap cut from the rear), in image px (591 = 393 CSS px).
  if (ON) m.silhouette = await page.evaluate(async ({ mask, robot, slot }) => {
    const iou = (a, b) => { let i = 0, u = 0; for (let p = 3; p < a.length; p += 4) { const x = a[p] > 127, y = b[p] > 127; i += x && y; u += x || y; } return i / u; };
    const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
    const img = new Image(); img.src = 'data:image/png;base64,' + mask; await img.decode();
    const ref = cv(60, 72); ref.drawImage(img, 0, 0);
    const m = 19.95 / 60, ox = 12 - 30 * m, oy = 0.06, R = 8, big = cv(60 * R, 72 * R);
    big.setTransform(R / m, 0, 0, R / m, -R * ox / m, -R * oy / m); big.fill(new Path2D(robot));
    const mine = cv(60, 72); mine.imageSmoothingQuality = 'high'; mine.drawImage(big.canvas, 0, 0, 60, 72);
    const robotIoU = iou(mine.getImageData(0, 0, 60, 72).data, ref.getImageData(0, 0, 60, 72).data);
    const px = 591 / 393, S = 8, size = Math.ceil(24 * px * S), s = 28 / 24, fx = -0.3574 * px, fy = 0.1981 * px, lucide = new Path2D('M7.9 20A9 9 0 1 0 4 16.1L2 22Z');
    const want = cv(size, size); want.lineJoin = want.lineCap = 'round';
    const bubble = (dx, dy, extra = 0) => { want.setTransform(-s * S, 0, 0, s * S, S * (fx + dx + 24 * s), S * (fy + dy)); want.fill(lucide); want.lineWidth = 1.2 + extra; want.stroke(lucide); };
    bubble(0, 0); want.globalCompositeOperation = 'destination-out'; bubble(8, 8, 2 / s); want.globalCompositeOperation = 'source-over'; bubble(8, 8);
    const got = cv(size, size); got.setTransform(px * S, 0, 0, px * S, 0, 0); got.fill(new Path2D(slot));
    const slotIoU = iou(got.getImageData(0, 0, size, size).data, want.getImageData(0, 0, size, size).data);
    return { robotIoU, slotIoU };
  }, { mask: fs.readFileSync(path.join(__dirname, 'fixtures/approved-ai-chats-mask-2901.png')).toString('base64'), robot: m.tiles[1].d, slot: m.tiles[2].d });
  const shotPath = path.join(out, `${tag}-${name}-bar.png`);
  await page.screenshot({ path: shotPath, clip: { x: 0, y: Math.max(0, m.dock.t - 40), width: W, height: m.dock.h + 40 } });
  // the aura's light straight above the orb's centre, from 40 px over the bar to its edge (read back from the shot)
  m.column = await page.evaluate(async ({ png, x, n }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const k = img.width / innerWidth, col = [];
    for (let y = 0; y < n; y++) { const p = g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data; col.push(p[0] + p[1] + p[2]); }
    return col;
  }, { png: fs.readFileSync(shotPath).toString('base64'), x: m.orb.l + m.orb.w / 2, n: 38 });
  // taps still switch places: Home, then AI Chats, then the slot
  m.taps = {};
  for (const sec of ['home', 'chats', 'slot']) { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).tap(); await nap(900); m.taps[sec] = await page.evaluate(() => document.querySelector('#dock .sec-tile.on')?.dataset.sec || ''); }
  await context.close();
  return m;
}
(async () => {
  browser = await chromium.launch();
  try {
    const now = report.steps.now = await run(path.join(repo, 'web'), 'now');
    const T = Object.fromEntries(now.tiles.map(t => [t.sec, t])), top = now.dock.t;
    assert.deepEqual(now.tiles.map(t => t.sec), ['home', 'chats', 'slot', 'apps'], 'four tiles either side of the orb');
    assert.deepEqual(now.taps, { home: 'home', chats: 'chats', slot: 'slot' }, '5. taps still switch places');
    assert.ok(now.onOrb, '5. a press on the orb reaches the orb');
    if (ON) {
      // 1. vector, approved shapes, at the crop's size and place
      for (const s of ['home', 'chats', 'slot']) {
        const t = T[s]; if (s === 'slot' && LONG) continue;
        assert.ok(t.nav && t.paths === 1 && t.imgs === 0, `1. ${s} is one vector path ` + JSON.stringify(t));
        const mid = (t.name.l + t.name.r) / 2, inkMid = (t.ink.l + t.ink.r) / 2;
        assert.ok(Math.abs(inkMid - mid) < 1.2, `1. ${s} on its name's centre ${inkMid} ${mid}`);
      }
      const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(2)} vs ${b}`);
      near(T.chats.ink.w, 19.95, .6, '1. robot width'); near(T.chats.ink.h, 23.94 + .13, .6, '1. robot height'); near(T.chats.ink.t - top, 14.46, .6, '1. robot top');
      assert.equal((T.chats.d.match(/Z/g) || []).length, 6, '1. robot: antenna ball, stem, body, tail and two eye holes');
      if (!LONG) { near(T.slot.ink.w, 20.95, .6, '1. Messages width'); near(T.slot.ink.h, 20.95, .6, '1. Messages height'); near(T.slot.ink.t - top, 16.46, .6, '1. Messages top');
        assert.equal((T.slot.d.match(/Z/g) || []).length, 2, '1. Messages: two bubbles'); }
      assert.ok(now.silhouette.robotIoU >= .95, '1. the robot matches its reference mask ' + JSON.stringify(now.silhouette));
      if (!LONG) assert.ok(now.silhouette.slotIoU >= .97, '1. Messages matches the Lucide recipe ' + JSON.stringify(now.silhouette));
      near(T.home.ink.h, 22.1, .6, '1. hat height'); near(T.home.ink.b - top, 36.1, .6, '1. hat base');
      // 2. the place you are on: the text colour, no glow; the others quiet
      const lit = now.tiles.find(t => t.on);
      assert.ok(lit, '2. one place is lit');
      assert.equal(lit.nameColor, now.text, '2. the lit name is the text colour');
      if (lit.glyph) assert.equal(lit.glyph, now.text, '2. the lit app glyph is the text colour');
      else assert.equal(lit.iconColor, now.text, '2. the lit shape is the text colour');
      assert.equal(lit.iconFilter, 'none', '2. no coloured glow');
      for (const t of now.tiles.filter(x => !x.on)) assert.ok(+t.nameOpacity < 1, `2. ${t.sec} stays quiet`);
      // 5. the aura
      assert.equal(now.halo.pe, 'none', '5. the aura takes no tap');
      assert.ok(now.halo.t < top - 10, '5. the aura rises above the bar ' + JSON.stringify(now.halo));
      assert.equal(now.overflowY, 'visible', '5. the bar does not clip it');
      assert.match(now.halo.bg, /radial-gradient/, '5. a soft radial aura');
      assert.equal(now.halo.anim, 'none', '5. no spinning disc');
      assert.notEqual(now.above, 'orb', '5. a press just above the bar lands on what is under it');
      // smooth: brighter toward the orb, no jump over 1.5% of white between neighbouring pixels (the bar's 1 px edge line excepted)
      const col = now.column, edge = 40;
      for (let y = 1; y < edge - 2; y++) {
        assert.ok(col[y] >= col[y - 1] - 3, `5. the aura brightens toward the orb (${y}: ${col[y - 1]} -> ${col[y]})`);
        assert.ok(Math.abs(col[y] - col[y - 1]) <= 12, `5. no step in the aura (${y}: ${col[y - 1]} -> ${col[y]})`);
      }
      assert.ok(col[edge - 3] > col[0] + 6, '5. the aura shows above the bar ' + JSON.stringify(col));
    } else {
      for (const t of now.tiles) assert.ok(!t.nav, `off: ${t.sec} draws as before`);
      assert.notEqual(now.halo.anim, 'none', 'off: the halo as before');
    }
    // 3. badges
    const c = T.chats, s = T.slot, disc = { l: now.orb.l + now.orb.w / 2 - 24, r: now.orb.l + now.orb.w / 2 + 24 };
    assert.equal(!!c.badge, CC > 0, '3. the AI Chats badge only with a count'); assert.equal(!!s.badge, MC > 0 && !LONG, '3. the Messages badge only with a count');
    if (c.badge) { assert.ok(c.badge.r <= disc.l + .5, '3. AI Chats badge clear of the orb ' + JSON.stringify([c.badge, disc])); assert.ok(c.badge.b <= c.name.t + 1, '3. AI Chats badge clear of its name'); assert.equal(c.badgeText, String(CC)); }
    if (s.badge) { assert.ok(s.badge.l >= disc.r - .5, '3. Messages badge clear of the orb'); assert.ok(s.badge.b <= s.name.t + 1, '3. Messages badge clear of its name'); assert.equal(s.badgeText, String(MC)); }
    if (c.badge && s.badge) assert.ok(Math.abs(c.badge.t - s.badge.t) < .6, '3. the badges are level');
    // 4. names and tiles
    for (const t of now.tiles) {
      assert.equal(t.lines, 1, `4. ${t.sec} name on one line`);
      assert.ok(t.whole || t.font <= 8.01, `4. ${t.sec} name whole ` + JSON.stringify(t));
      assert.ok(t.name.l >= t.tile.l - .5 && t.name.r <= t.tile.r + .5 && t.name.b <= now.dock.b - now.safe + .5, `4. ${t.sec} name inside its tile`);
      assert.ok(t.tile.r <= disc.l + .5 || t.tile.l >= disc.r - .5, `4. ${t.sec} clear of the orb's disc`);
    }
    if (process.env.QA_OLD) {
      const old = report.steps.old = await run(process.env.QA_OLD, 'old');
      assert.equal(now.html, old.html, 'off: the bar markup as on main');
      assert.deepEqual(now.tiles.map(t => [t.icon, t.name, t.badge, t.nameColor, t.iconColor]), old.tiles.map(t => [t.icon, t.name, t.badge, t.nameColor, t.iconColor]), 'off: the bar geometry and colours as on main');
      const halo = h => [h.size, h.pe, h.anim, h.bg]; // (its box turns with its spin: compared unturned)
      assert.deepEqual([now.orb, halo(now.halo), now.overflowY, now.orbMask], [old.orb, halo(old.halo), old.overflowY, old.orbMask], 'off: the orb and its halo as on main');
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error?.split('\n')[0], out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
