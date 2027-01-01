'use strict';
// wizard-ux#3434 (switch wizard/wizard-menu-drop): in the phone's AI Chats, the Wizard's name opens the switcher as a menu
// right under it: leading edges together, a small gap, a pointer at the button, the Apps menu's panel, the same rows and
// actions; long lists scroll inside it. Home keeps the bottom sheet, the desktop its menu, and with the switch off
// nothing changes. Real phone and desktop shells on a synthetic origin. QA_OUT=<dir> keeps screenshots.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-settings-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://studio.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml' };
const MAC = 'https://mac.example.ts.net', DEAD = 'https://old.example.ts.net', DAY = 864e5;
const wizards = n => [{ id: 'remote-mac', name: 'Studio Mac', url: MAC + '/' }, { id: 'remote-old', name: 'Old laptop', url: DEAD + '/' }, ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => ({ id: 'remote-' + i, name: 'Wizard ' + (i + 1), url: `https://w${i}.example.ts.net/` }))].slice(0, n);
async function open(browser, { on = true, shell = 'phone', app = false, saved = 0, off = false, W = 390, H = 844, skin = 'nebula', size = '', still = false } = {}) {
  const phone = shell === 'phone';
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: still ? 'reduce' : 'no-preference', deviceScaleFactor: phone ? 2 : 1 });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ shell, on, app, skin, size, MAC, DEAD, DAY }) => {
    if (window !== window.top) return;
    const now = Date.now();
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.desktop-view.v1': 'classic',
      'wos.workspaces.reach.v1': JSON.stringify({ [MAC]: { ok: now - 3 * DAY }, [DEAD]: { fail: now, down: now - 9 * DAY } }),
      ...(size ? { 'wos.text-size.v1': size } : {}), ...(on ? { 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/wizard-menu-drop': true } }) } : {}) })) localStorage.setItem(k, v);
    window.__used = { scans: 0, switched: [], next: null };
    if (!app) return;
    window.WizardOSNative = { insetTop: () => 0, cutoutTop: () => 0, platform: () => 'android:qa', knownWizards: () => '[]', switchWizard: o => { window.__used.switched.push(o); return 'started'; },
      scanWizardQr: () => { window.__used.scans++; const d = window.__used.next; setTimeout(() => window.dispatchEvent(new CustomEvent('wos-wizard-scan', { detail: d || { ok: false, why: 'not-wizard' } })), 50); return 'started'; } };
  }, { shell, on, app, skin, size, MAC, DEAD, DAY });
  const errors = [], box = { savedWizards: wizards(saved), launcher: {}, migrations: { 'launcher-seed-v1': '2026-11-01T00:00:00Z' } };
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/ui-preferences' && q.method() === 'GET') return r.fulfill({ json: box });
    if (p === '/wizard/v1/ui-preferences' && q.method() === 'PATCH') { for (const o of JSON.parse(q.postData()).ops) if (o.key === 'savedWizards' && o.op === 'add' && !box.savedWizards.some(w => w.id === o.item.id)) box.savedWizards.push(o.item); return r.fulfill({ json: box }); }
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
    if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); }
    if (p === '/api/system/devices') return r.fulfill({ json: { this: { wizard: 'Studio' }, devices: [], managed: off ? [{ id: 'forum', name: 'Forum', url: '', role: 'owner', status: 'starting' }] : [] } });
    if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
    const o = ownerRead(p); return r.fulfill({ json: o || { sessions: [], agents: [], apps: [], connected: false } });
  });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
  await pg.goto(origin + prefix + (phone ? '' : 'desktop.html'));
  await pg.waitForFunction(() => window.WizWorkspaces);
  await pg.evaluate(() => document.getElementById('wosWelcome')?.remove()); await pg.waitForTimeout(1200);
  return { ctx, pg, errors, box, done: async () => { assert.deepEqual(errors, [], 'page errors'); await ctx.close(); } };
}
const toChats = async pg => { await pg.evaluate(() => window.__wos.openApp(WizCore.apps('mobile').APPS.find(a => a.id === 'wizard'))); await pg.waitForTimeout(900); };
const control = '.wz-workspaces-control', menu = '.wz-workspaces-panel.is-drop';
const still = pg => pg.evaluate(() => Promise.all(document.querySelector('.wz-workspaces-panel').getAnimations().map(a => a.finished.catch(() => {})))); // its opening has played
const openMenu = async pg => { await pg.locator(control).first().tap(); await pg.waitForSelector(menu); await still(pg); };
const shot = (pg, n) => out ? pg.screenshot({ path: path.join(out, n + '.png') }) : null;
const read = pg => pg.evaluate(() => {
  const p = document.querySelector('.wz-workspaces-panel.is-drop'); if (!p) return null;
  const b = document.querySelector('.wz-workspaces-control'), r = p.getBoundingClientRect(), t = b.getBoundingClientRect(), body = p.querySelector('.ap-body'), s = getComputedStyle(p), tip = getComputedStyle(p, '::after');
  const vis = n => !n.closest('[hidden]'), bg = s.backgroundColor;
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight, bLeft: t.left, bBottom: t.bottom, bMid: t.left + t.width / 2,
    tipX: r.left + p.clientLeft + parseFloat(tip.left) + parseFloat(tip.width) / 2,
    opaque: !/rgba\([^)]*, 0?\.\d+\)|transparent/.test(bg), bg, anim: s.animationName,
    sideways: body.scrollWidth > body.clientWidth, scrolls: body.scrollHeight > body.clientHeight + 1, cut: [...p.querySelectorAll('b, small')].filter(n => vis(n) && n.scrollWidth > n.clientWidth + 1).map(n => n.textContent),
    lastGap: r.bottom - [...p.querySelectorAll('button')].filter(vis).at(-1).getBoundingClientRect().bottom,
    rows: [...p.querySelectorAll('button')].filter(vis).map(x => ({ text: x.querySelector('b')?.textContent || x.textContent.trim(), line: x.querySelector('small')?.textContent || '', h: x.getBoundingClientRect().height, checked: x.getAttribute('aria-checked') })),
    error: p.querySelector('.wz-workspaces-error').textContent };
});
function placed(m, tag) {
  assert.ok(Math.abs(m.left - m.bLeft) <= 1, `${tag}: left edges together (${m.left} / ${m.bLeft})`);
  assert.ok(m.top - m.bBottom >= 6 && m.top - m.bBottom <= 14, `${tag}: a small gap (${m.top - m.bBottom})`);
  assert.ok(Math.abs(m.tipX - m.bMid) <= 1.5, `${tag}: the pointer aims at the button (${m.tipX} / ${m.bMid})`);
  assert.ok(m.right <= m.vw - 8 && m.bottom <= m.vh - 8, `${tag}: on the screen`);
  assert.ok(m.opaque, `${tag}: opaque ${m.bg}`); assert.ok(!m.sideways, `${tag}: no sideways scroll`); assert.deepEqual(m.cut, [], `${tag}: words whole`);
  for (const r of m.rows) assert.ok(r.h >= 43.5, `${tag}: ${r.text} is ${r.h} px`);
}
const say = m => console.log('ok', m);
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    // Where it opens and how it looks.
    for (const o of [{ W: 320, H: 568 }, { W: 360, H: 740, size: 'larger' }, { W: 390, H: 844 }, { W: 390, H: 844, skin: 'obsidian-light' }, { W: 320, H: 568, size: 'larger', skin: 'obsidian-light' }, { W: 412, H: 915, still: true }, { W: 390, H: 844, app: true }])
      for (const saved of [0, 2]) {
        const tag = `${o.W}-${o.skin || 'nebula'}${o.size ? '-' + o.size : ''}${o.still ? '-still' : ''}${o.app ? '-app' : ''}-${saved}`, v = await open(browser, { ...o, saved }); await toChats(v.pg);
        await openMenu(v.pg); const m = await read(v.pg); await shot(v.pg, tag); placed(m, tag);
        assert.ok(m.scrolls || m.lastGap <= 10, `${tag}: no empty footer (${m.lastGap})`);
        assert.equal(m.anim, o.still ? 'none' : 'wzPickerDown');
        assert.deepEqual(m.rows.map(r => r.text), ['Studio', ...(saved ? ['Studio Mac', 'Not reachable (1)'] : []), 'Add a Wizard', ...(o.app ? ['Enter an address instead'] : []), ...(saved ? ['Manage Wizards'] : [])], tag);
        assert.equal(m.rows[0].checked, 'true');
        if (saved) { await v.pg.locator('.is-drop .wz-workspaces-fold').tap(); await v.pg.waitForTimeout(100); const f = await read(v.pg); placed(f, tag + ' unfolded'); assert.match(f.rows.find(r => r.text === 'Old laptop').line, /Not reachable/);
          const ink = await v.pg.evaluate(() => ['remote-mac', 'remote-old'].map(id => getComputedStyle(document.querySelector(`.is-drop [data-workspace-id="${id}"] b`)).color)); assert.notEqual(ink[0], ink[1], tag + ': an unreachable Wizard stays muted'); await shot(v.pg, tag + '-unfolded'); }
        await v.done(); say(tag);
      }
    // A long list scrolls inside, every choice reachable, and a repaint keeps the place; a turned phone moves it.
    { const v = await open(browser, { saved: 24 }); await toChats(v.pg); await openMenu(v.pg); let m = await read(v.pg); placed(m, 'long'); assert.ok(m.scrolls); await shot(v.pg, 'long');
      const seen = () => v.pg.evaluate(() => { const b = [...document.querySelectorAll('.is-drop button')].at(-1).getBoundingClientRect(); return !!document.elementFromPoint(b.left + 60, b.top + b.height / 2)?.closest('.wz-workspaces-manage'); });
      await v.pg.evaluate(() => { const b = document.querySelector('.is-drop .ap-body'); b.scrollTop = b.scrollHeight; }); assert.ok(await seen(), 'Manage is reachable'); await shot(v.pg, 'long-end');
      await v.pg.evaluate(() => window.dispatchEvent(new CustomEvent('wos-wizard-reach', { detail: { results: { 'https://w3.example.ts.net': true } } }))); await v.pg.waitForTimeout(50); m = await read(v.pg);
      assert.ok(await seen(), 'a repaint keeps the place'); assert.equal(m.anim, 'none', 'and does not play again'); placed(m, 'repainted');
      await v.pg.setViewportSize({ width: 740, height: 360 }); await v.pg.waitForTimeout(400); m = await read(v.pg); placed(m, 'turned'); await shot(v.pg, 'turned'); await v.done(); say('long list, turned'); }
    // Every action: outside, Back, the button, switch, an unavailable Wizard, Add, Manage.
    { const v = await open(browser, { app: true, saved: 2, off: true }), { pg } = v; await toChats(pg);
      const gone = async why => { await pg.waitForTimeout(200); assert.equal(await pg.$('.wz-workspaces-panel'), null, why); assert.deepEqual(await pg.evaluate(() => [window.__used.switched, window.WizWorkspaces.snapshot().active]), [[], 'this'], why + ': no switch'); };
      await openMenu(pg); await pg.touchscreen.tap(370, 800); await gone('outside');
      await openMenu(pg); await pg.evaluate(() => window.__wos.onBack()); await gone('Back'); assert.ok(await pg.locator(control + '.in-chats').isVisible(), 'Back stays in AI Chats');
      await openMenu(pg); const at = await pg.locator(control).boundingBox(); await pg.touchscreen.tap(at.x + 20, at.y + 20); await gone('the button again');
      await openMenu(pg); await pg.locator('.is-drop [data-workspace-id="forum"]').tap({ force: true }); assert.match((await read(pg)).error, /isn’t running Wizard yet/); await shot(pg, 'unavailable');
      await pg.locator('.is-drop [data-workspaces-pick-add]').tap(); await pg.waitForFunction(() => /isn’t a Wizard address/.test(document.querySelector('.is-drop .wz-workspaces-error').textContent)); assert.equal(await pg.evaluate(() => window.__used.scans), 1);
      await pg.locator('.is-drop .wz-workspaces-typed').tap(); await pg.waitForSelector('.wz-workspaces-panel.is-sheet input[name=url]'); assert.equal(await pg.$('.is-drop'), null); await shot(pg, 'typed'); await pg.evaluate(() => window.__wos.onBack());
      await openMenu(pg); await pg.locator('.is-drop .wz-workspaces-manage').tap(); await pg.waitForTimeout(900); assert.ok(await pg.locator('[data-settings-feature="saved-wizards"]').first().isVisible(), 'Manage opens Settings'); await v.done();
      const w = await open(browser, { app: true, saved: 2 }); await toChats(w.pg); await openMenu(w.pg); await w.pg.locator('.is-drop [data-workspace-id="remote-mac"]').tap(); await w.pg.waitForTimeout(200);
      assert.deepEqual(await w.pg.evaluate(() => window.__used.switched), [MAC]); assert.equal(await w.pg.$('.is-drop'), null); await w.done();
      const s = await open(browser, { app: true }); await toChats(s.pg); await s.pg.evaluate(o => { window.__used.next = { ok: true, origin: o }; }, 'https://new.example.ts.net'); await openMenu(s.pg); await s.pg.locator('.is-drop [data-workspaces-pick-add]').tap(); await s.pg.waitForFunction(() => window.__used.switched.length);
      assert.deepEqual(await s.pg.evaluate(() => window.__used.switched), ['https://new.example.ts.net']); assert.equal(s.box.savedWizards.length, 1); await s.done(); say('actions'); }
    // Home keeps the sheet; the switch off keeps it in AI Chats too; the desktop keeps its menu (wide and narrow).
    for (const on of [true, false]) { const v = await open(browser, { on, saved: 2, W: 412, H: 915 }); if (!on) await toChats(v.pg); await v.pg.locator(control).first().tap(); await v.pg.waitForSelector('.wz-workspaces-panel'); await still(v.pg);
      const r = await v.pg.evaluate(() => { const p = document.querySelector('.wz-workspaces-panel'), b = p.getBoundingClientRect(); return [p.className, b.bottom === innerHeight, b.width === innerWidth]; });
      assert.deepEqual(r, ['wz-workspaces-panel is-sheet is-picker', true, true], on ? 'Home' : 'switch off'); await shot(v.pg, on ? 'home' : 'off'); await v.done(); }
    for (const W of [1440, 900]) { const v = await open(browser, { shell: 'desktop', saved: 2, W, H: W === 900 ? 800 : 900 }); await v.pg.evaluate(() => { const b = [...document.querySelectorAll('.wz-workspaces-control')].find(n => n.getClientRects().length); b.click(); }); await v.pg.waitForTimeout(200);
      assert.equal(await v.pg.evaluate(() => document.querySelector('.wz-workspaces-panel').className), 'wz-workspaces-panel'); await shot(v.pg, 'desktop-' + W); await v.done(); }
    say('Home, switch off, desktop'); console.log('qa-wizard-menu-drop: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
