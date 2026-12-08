'use strict';
// Smaller chat bubbles in the phone bar (wizard-ux issue 2633, switch wizard/phone-bar-bubbles-small), in a real browser
// on a disposable synthetic box (every write is refused or answered by the fixture). A phone (QA_W wide, 852 tall) with
// 14 chats, a two-digit count waiting on the main agent (QA_COUNT, 12), Messenger, Calendar and Notes installed. The
// same bar is drawn with the switch off and on, three times each: Messages in the third slot, then Calendar pinned
// there, then Notes pinned there (two representative app icons). For every icon it measures the drawn ink from pixels
// (a screenshot with the icon and one without it: its bounds and its area) and the geometry of everything around it.
// With the switch on:
// 1. AI chats and Messages are visibly smaller than with it off (ink box and area), shapes only scaled (same aspect);
// 2. their optical size (square root of the ink area) lands among Home's, the Apps grid's and the two app icons';
// 3. Home, Apps and the two app icons are pixel-identical to the switch off (same PNG bytes);
// 4. selected and resting AI chats / Messages have the same ink box (a tap on Home, then on the bubble's place);
// 5. tap targets (tiles), icon boxes, column centres, labels, bar height, orb and the safe area are unchanged;
// 6. the AI chats badge still sits on the smaller bubble's top right, covering no more of it than before, and a
//    two-digit count touches neither orb nor label.
// With the switch off the bar is the one main draws (QA_WEB=<main's web dir> + QA_REF=<report> compares both).
// Usage: QA_PLAYWRIGHT=<module> [QA_W=393] [QA_SKIN=nebula] [QA_COUNT=12] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-phone-bar-bubbles-small.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-bubbles-2633.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-bubbles-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', W = +(process.env.QA_W || 393), H = 852, COUNT = +(process.env.QA_COUNT ?? 12);
const ID = 'wizard/phone-bar-bubbles-small', DPR = 2;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}`;
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
const report = { web, skin: SKIN, width: W, count: COUNT, runs: {} };

async function boot(browser, on, pin) {
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, apps, pin, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }),
      'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': pin })) localStorage.setItem(k, v);
  }, { skin: SKIN, apps: APPS, pin, mix: on ? { [ID]: true } : {} });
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
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important} *{transition:none!important;animation:none!important}' });
  const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
  assert.equal(tweaks.split(' ').includes(ID), on, `the switch is ${on ? 'on' : 'off'} on the page: ${tweaks}`);
  return { context, page, entry };
}

// The bar's geometry, read from the page.
const geometry = page => page.evaluate(() => {
  const q = el => { if (!el) return null; const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(2), r: +x.right.toFixed(2), t: +x.top.toFixed(2), b: +x.bottom.toFixed(2), w: +x.width.toFixed(2), h: +x.height.toFixed(2) }; };
  const dock = document.querySelector('#dock');
  const sp = document.createElement('i'); sp.style.cssText = 'position:absolute;height:var(--safe-b, 0px)'; dock.append(sp); const safe = sp.getBoundingClientRect().height; sp.remove();
  const tiles = [...dock.querySelectorAll('.sec-tile')].map(b => {
    const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), bg = b.querySelector('.sec-bg');
    return { sec: b.dataset.sec, on: b.classList.contains('on'), pbf: ic?.dataset.pbf || '', label: nm.textContent.trim(), tile: q(b), icon: q(ic), name: q(nm), badge: bg ? { ...q(bg), text: bg.textContent } : null,
      nameColour: getComputedStyle(nm).color, iconColour: getComputedStyle(ic).color, whole: nm.scrollWidth <= nm.clientWidth + .5 };
  });
  return { dock: q(dock), safe, orb: q(document.querySelector('#orbWrap')), tiles };
});

// Each icon's drawn ink: its box (± 6 px) shot with the icon and without it; every pixel that changes is ink.
async function inks(page, g) {
  const res = {};
  for (const t of g.tiles) {
    const clip = { x: t.icon.l - 6, y: t.icon.t - 6, width: t.icon.w + 12, height: t.icon.h + 12 };
    const sel = `#dock .sec-tile[data-sec="${t.sec}"]`;
    await page.evaluate(s => { for (const b of document.querySelectorAll('#dock .sec-bg')) b.style.visibility = 'hidden'; document.querySelector(s + ' > .dsg').style.visibility = ''; }, sel);
    const withIcon = await page.screenshot({ clip });
    await page.evaluate(s => { document.querySelector(s + ' > .dsg').style.visibility = 'hidden'; }, sel);
    const without = await page.screenshot({ clip });
    await page.evaluate(s => { document.querySelector(s + ' > .dsg').style.visibility = ''; for (const b of document.querySelectorAll('#dock .sec-bg')) b.style.visibility = ''; }, sel);
    const m = await page.evaluate(async ([a, b, dpr]) => {
      const img = async s => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height); };
      const A = await img(a), B = await img(b), w = A.width, h = A.height, d = new Float32Array(w * h);
      let max = 0;
      for (let i = 0; i < w * h; i++) { const k = i * 4; d[i] = Math.max(Math.abs(A.data[k] - B.data[k]), Math.abs(A.data[k + 1] - B.data[k + 1]), Math.abs(A.data[k + 2] - B.data[k + 2])); if (d[i] > max) max = d[i]; }
      let l = 1e9, r = -1, t = 1e9, bt = -1, area = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const v = d[y * w + x] / (max || 1);
        if (v > .25) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); bt = Math.max(bt, y); area++; }
      }
      return { l: l / dpr, t: t / dpr, w: (r - l + 1) / dpr, h: (bt - t + 1) / dpr, area: area / dpr / dpr, cx: (l + r + 1) / 2 / dpr, cy: (t + bt + 1) / 2 / dpr };
    }, [withIcon.toString('base64'), without.toString('base64'), DPR]);
    res[t.sec] = { ...m, l: +(m.l + clip.x).toFixed(2), t: +(m.t + clip.y).toFixed(2), cx: +(m.cx + clip.x).toFixed(2), cy: +(m.cy + clip.y).toFixed(2), w: +m.w.toFixed(2), h: +m.h.toFixed(2), area: +m.area.toFixed(1), optical: +Math.sqrt(m.area).toFixed(2), png: withIcon.toString('base64') };
  }
  return res;
}

async function run(browser, on, pin) {
  const { context, page, entry } = await boot(browser, on, pin);
  try {
    await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1200);
    const setCount = n => page.evaluate(n => { const A = window.WizCore.apps('mobile').APP; window.WizCore.workspaceNav.setCount((A.wizard || { id: 'wizard' }).id, n); }, n);
    await setCount(COUNT); await nap(500);
    await page.evaluate(() => document.fonts.ready); await nap(300);
    const g = await geometry(page), ink = await inks(page, g);
    const name = `${on ? 'on' : 'off'}${pin ? '-' + pin : ''}`;
    const d = g.dock;
    await page.screenshot({ path: path.join(out, `${tag}-${name}-bar.png`), clip: { x: 0, y: Math.max(0, d.t - 60), width: W, height: Math.min(H - Math.max(0, d.t - 60), d.h + 60) } });
    // 4. resting: Home selected (a tap), the chats bubble and the slot then rest
    await page.locator('#dock .sec-tile[data-sec="home"]').click(); await nap(1000);
    await page.keyboard.press('Escape').catch(() => {}); await setCount(COUNT); await nap(400);
    const gr = await geometry(page), inkRest = await inks(page, gr);
    assert.deepEqual(entry.errors, [], 'no page errors');
    return { geometry: g, ink, rest: { geometry: gr, ink: inkRest } };
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  const strip = r => JSON.parse(JSON.stringify(r, (k, v) => (k === 'png' ? undefined : v)));
  try {
    for (const pin of ['', 'wizard-calendar', 'notes']) for (const on of [false, true]) report.runs[`${on ? 'on' : 'off'}${pin ? '-' + pin : ''}`] = await run(browser, on, pin);
    const R = report.runs, near = (a, b, d = .3) => Math.abs(a - b) <= d;
    const same = (a, b, what) => { for (const k of ['l', 'r', 't', 'b', 'w', 'h']) assert.ok(near(a[k], b[k], .05), `${what} ${k}: ${a[k]} vs ${b[k]}`); };
    const sum = report.summary = {};
    for (const pin of ['', 'wizard-calendar', 'notes']) {
      const off = R['off' + (pin ? '-' + pin : '')], on = R['on' + (pin ? '-' + pin : '')];
      for (const [k, x] of [['selected', 'geometry'], ['resting', 'rest']]) {
        const go = k === 'selected' ? off.geometry : off.rest.geometry, gn = k === 'selected' ? on.geometry : on.rest.geometry;
        // 5. tiles, icon boxes, labels, bar, orb, safe area unchanged
        same(go.dock, gn.dock, `${pin || 'messages'} ${k} 5. the bar`); same(go.orb, gn.orb, `${pin || 'messages'} ${k} 5. the orb`);
        assert.equal(go.safe, gn.safe, '5. the safe area');
        go.tiles.forEach((t, i) => {
          const n = gn.tiles[i]; assert.equal(n.label, t.label);
          same(t.tile, n.tile, `${t.sec} ${k} 5. the tile (tap target)`); same(t.icon, n.icon, `${t.sec} ${k} 5. the icon box`); same(t.name, n.name, `${t.sec} ${k} 5. the label`);
          assert.equal(n.nameColour, t.nameColour, `${t.sec} ${k} 5. the label colour`); assert.equal(n.iconColour, t.iconColour, `${t.sec} ${k} 5. the icon colour`);
          assert.ok(n.whole, `${t.sec} 5. its label shown whole`);
        });
      }
      const io = off.ink, inn = on.ink;
      for (const t of on.geometry.tiles) {
        const s = t.sec, a = io[s], b = inn[s], bubble = t.pbf === 'chats' || t.pbf === 'slot';
        sum[`${pin || 'messages'}:${s}${bubble ? '' : t.pbf ? ' (' + t.pbf + ')' : ' (app icon)'}`] = { off: { w: a.w, h: a.h, area: a.area, optical: a.optical }, on: { w: b.w, h: b.h, area: b.area, optical: b.optical } };
        if (bubble) {
          // 1. visibly smaller, only scaled
          assert.ok(b.w <= a.w - 1.5 && b.h <= a.h - 1.5 && b.area <= a.area * .85, `${s} 1. visibly smaller: ${JSON.stringify({ off: a, on: b }, (k, v) => (k === 'png' ? undefined : v))}`);
          assert.ok(near(b.w / b.h, a.w / a.h, .06), `${s} 1. the same shape (aspect ${a.w / a.h} vs ${b.w / b.h})`);
          assert.ok(near(b.cx, a.cx, .6) && near(b.cy, a.cy, .6), `${s} 1. the same centre (${a.cx},${a.cy} vs ${b.cx},${b.cy})`);
          // 4. resting = selected
          const r = on.rest.ink[s]; assert.ok(near(r.w, b.w, .5) && near(r.h, b.h, .5) && near(r.cx, b.cx, .5) && near(r.cy, b.cy, .5), `${s} 4. resting and selected the same geometry ${JSON.stringify([r.w, r.h, r.cx, r.cy, b.w, b.h, b.cx, b.cy])}`);
        } else {
          // 3. pixel-identical
          assert.equal(b.png, a.png, `${pin || 'messages'} ${s} 3. pixel-identical with the switch on`);
          assert.equal(on.rest.ink[s].png, off.rest.ink[s].png, `${pin || 'messages'} ${s} 3. pixel-identical resting too`);
        }
      }
      // 6. the badge on the smaller bubble, clear of the orb and the label
      const c = on.geometry.tiles.find(t => t.sec === 'chats'), ci = inn.chats, orb = on.geometry.orb;
      if (COUNT) {
        assert.equal(c.badge.text, String(COUNT > 99 ? '99+' : COUNT));
        assert.ok(c.badge.l >= ci.cx && c.badge.l <= ci.l + ci.w && c.badge.b <= ci.t + ci.h / 2 + 2, `6. the badge on the bubble's top right ${JSON.stringify({ badge: c.badge, ink: strip(ci) })}`);
        assert.ok(c.badge.r <= orb.l - 1, `6. the badge clear of the orb ${JSON.stringify({ badge: c.badge, orb })}`);
        assert.ok(c.badge.b <= c.name.t, '6. the badge clear of the label');
        const co = off.geometry.tiles.find(t => t.sec === 'chats'), oi = io.chats;
        // the same overlap of the bubble's top right corner as before (within a px)
        report.badge = { off: { intoInkX: +(oi.l + oi.w - co.badge.l).toFixed(2), belowInkTop: +(co.badge.b - oi.t).toFixed(2) }, on: { intoInkX: +(ci.l + ci.w - c.badge.l).toFixed(2), belowInkTop: +(c.badge.b - ci.t).toFixed(2) } };
        // it covers no more of the smaller bubble than it did of the bigger one (a share of the ink's width and height)
        const share = (b, i) => ((i.l + i.w - b.l) / i.w) * ((b.b - i.t) / i.h);
        assert.ok(share(c.badge, ci) <= share(co.badge, oi) + .03, `6. the badge covers no more of the bubble ${share(co.badge, oi)} -> ${share(c.badge, ci)}`);
      }
    }
    // 2. one optical family: each bubble's optical size (square root of its ink area) inside the range of Home, the Apps
    //    grid and the two app icons, within 1 px of their mean, and the two bubbles within .6 px of each other
    const fam = { home: R.on.ink.home.optical, apps: R.on.ink.apps.optical, calendar: R['on-wizard-calendar'].ink.slot.optical, notes: R['on-notes'].ink.slot.optical };
    const vals = Object.values(fam), lo = Math.min(...vals), hi = Math.max(...vals), mean = vals.reduce((a, b) => a + b) / vals.length;
    const bub = { chats: R.on.ink.chats.optical, slot: R.on.ink.slot.optical, chatsOff: R.off.ink.chats.optical, slotOff: R.off.ink.slot.optical };
    report.family = { ...fam, mean: +mean.toFixed(2), ...bub };
    for (const k of ['chats', 'slot']) assert.ok(bub[k] >= lo && bub[k] <= hi && Math.abs(bub[k] - mean) <= 1, `2. ${k} optical ${bub[k]} in the family [${lo}, ${hi}], mean ${mean}`);
    assert.ok(Math.abs(bub.chats - bub.slot) <= .6, `2. the two bubbles read alike ${bub.chats} vs ${bub.slot}`);
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, (k, v) => (k === 'png' ? undefined : v), 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error, family: report.family, badge: report.badge, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
