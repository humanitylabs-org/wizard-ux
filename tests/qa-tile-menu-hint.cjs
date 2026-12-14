'use strict';
// Menu hint on the Messages tile (humanitylabs-org/wizard-ux#2923, switch wizard/tile-menu-hint), in a real browser: the
// real phone shell (this checkout's web/, or QA_WEB) with the real Messenger (QA_MESSENGER = a wizard-messenger
// checkout, its static/ at /messenger/) over a stand-in Messenger API, all inside Playwright (no ports, nothing leaves
// the page). The issue's asks, switch on:
// 1. the tile whose app has a menu shows a small ▾ after its name ("Messages ▾"), whole and inside the tile; the other
//    tiles are unchanged;
// 2. one tap opens the menu: on the tile with Messages in front, and on the ▾ from another section (Home);
// 3. the app's label: Unread picked, the tile reads "Messages · Unread ▾"; where the tile is too narrow for one line (the
//    phone's, about 80 px) the same words wrap to two, "Messages ·" over "Unread ▾", every word whole; the ▾ still whole.
// Switch off (QA_OFF=1): no ▾, no label, a tap from Home only opens Messages, as before.
// QA_DESKTOP=1 also runs the desktop's phone bar card (desktop.html, AI apps view at 800 px): the same asks there.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_W=412] [QA_WEB=<web dir>] [QA_OFF=1] [QA_DESKTOP=1]
//        [QA_OUT=dir] [QA_SHOT=name.png] node tests/qa-tile-menu-hint.cjs     (exit 0 holds, 1 broken, 77 cannot run)
const fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('../tools/qa-playwright.cjs')); } catch (e) { console.log('no playwright: ' + e.message); process.exit(77); }
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER, 'static') : '';
if (!MSG || !fs.existsSync(path.join(MSG, 'unified.js'))) { console.log('QA_MESSENGER has no static/unified.js'); process.exit(77); }
const W = +(process.env.QA_W || 412), H = 892, out = process.env.QA_OUT || '';
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const now = Date.now();
const person = (id, name, net, text, unread, ago, labels = []) => ({ id, display_name: name, avatar: null, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels, unread, unread_mentions: 0, muted: false, low_priority: false, last: { text, timestamp: now - ago * 60e3, outgoing: false }, language: '', peer_read_ts: 0 });
const PEOPLE = [person('maya', 'Maya Lin', 'signal', 'Are we still on for Saturday?', 1, 24, ['Family']), person('omar', 'Omar Haddad', 'whatsapp', 'Thanks!', 0, 90),
  person('ines', 'Ines Duarte', 'telegram', 'See you at nine', 2, 130, ['Family']), person('kai', 'Kai Mori', 'whatsapp', 'Done', 0, 400)];
const LABELS = [{ name: 'Family', chats: ['maya', 'ines'] }];
const APP = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', kind: 'wizard', provides: ['messaging'], colors: ['#3f8cff', '#1b4ab8'] };
const NOTES = { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', kind: 'wizard' };
const fails = [], seen = [];
const ok = (cond, what, detail) => (cond ? seen : fails).push(what + (detail !== undefined ? ' ' + JSON.stringify(detail) : ''));
const serveFile = (route, file) => fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
async function messenger(route, rel) {
  const json = result => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result }) });
  if (rel === 'api/view/session') return json({ authenticated: true, csrf_token: 'fixture' });
  if (rel === 'api/view/switches') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ contract: 'wizard.app-switches/1', switches: [] }) });
  if (rel === 'api/status') return json({ state: 'ready', account_configured: true });
  if (rel === 'api/identity') return json({ identity: { account_id: '11'.repeat(32), npub: 'npub1fixture', display_name: 'Owner' } });
  if (['api/contacts', 'api/invites', 'api/dms'].includes(rel)) return json({ contacts: [], invites: [], dms: [] });
  if (rel === 'api/unified/people') return json({ people: PEOPLE, seq: 5 });
  if (rel === 'api/unified/groups') return json({ groups: [], seq: 5 });
  if (rel === 'api/unified/labels') return json({ labels: LABELS, rev: 1 });
  if (rel === 'api/unified/connectors') return json({ providers: ['signal', 'whatsapp', 'telegram'].map(network => ({ network, supported: true, state: 'connected' })) });
  if (rel.startsWith('api/unified/updates')) { await new Promise(r => setTimeout(r, 15000)); return json({ seq: 5 }).catch(() => {}); }
  if (rel.startsWith('api/')) return json({});
  return serveFile(route, path.join(MSG, rel || 'index.html'));
}
const nap = ms => new Promise(r => setTimeout(r, ms));
const OFF = process.env.QA_OFF === '1';
// The desktop's phone bar card (QA_DESKTOP=1: desktop.html, AI apps view at 800 px, the same tile and menu).
async function desktop(browser) {
  const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
  const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 800, height: 760 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(([apps, off]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.apps.v1': JSON.stringify(apps), 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: off ? {} : { 'wizard/tile-menu-hint': true } }) })) localStorage.setItem(k, v);
  }, [[APP, NOTES], OFF]);
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url()), pn = decodeURIComponent(u.pathname);
    if (u.origin !== 'https://x.test' || pn.includes('/v1/runs')) return route.abort();
    if (pn.startsWith('/messenger/')) return messenger(route, pn.slice(11));
    if (!['GET', 'HEAD'].includes(route.request().method())) return route.fulfill({ status: 403, json: { error: 'QA refuses all writes' } });
    if (pn.startsWith('/notes/')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body>Notes</body>' });
    if (pn === '/wizard/v1/apps') return route.fulfill({ json: { apps: [APP, NOTES] } });
    if (pn === '/wizard/v1/ui-preferences') return route.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (pn === '/wizard/hermes/api/sessions') return route.fulfill({ json: { data: [], has_more: false } });
    if (pn.startsWith('/wizard/')) return route.fulfill({ json: ownerRead(pn) });
    if (pn.startsWith('/wizard-os-home/')) return serveFile(route, path.join(web, pn.slice(16) || 'index.html'));
    return route.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  try {
    await p.goto('https://x.test/wizard-os-home/desktop.html');
    await p.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !WosWelcome.active && document.querySelector('.aad-vt .sec-tile[data-sec=slot]'), null, { timeout: 45000 }); await nap(800);
    const tile = () => p.locator('.aad-vt .sec-tile[data-sec=slot]').first();
    const text = () => p.evaluate(() => { const nm = document.querySelector('.aad-vt .sec-tile[data-sec=slot] .sec-nm'); return nm ? [...(nm.children.length ? nm.children : [nm])].filter(c => getComputedStyle(c).display !== 'none').map(c => c.textContent).join('') : ''; });
    const menu = () => p.evaluate(() => { const e = document.getElementById('appsPanel'); return !!e && !e.hidden && WizCore.appsPanel?.isOpen?.() ? e.dataset.view : ''; });
    await tile().click();
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
    ok(!!frame, 'desktop: the Messages tile opens Messenger'); if (!frame) throw new Error('no Messenger frame');
    await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
    const t1 = await text();
    if (OFF) { ok(t1 === 'Messages', 'desktop, switch off: the tile reads Messages', t1); return; }
    ok(t1 === 'Messages▾', 'desktop: the tile reads "Messages ▾"', t1);
    const cut = await p.evaluate(() => { const a = document.querySelector('.aad-vt .sec-tile[data-sec=slot] .sec-nm-a'); return !!a && a.scrollWidth > a.clientWidth + 1; });
    ok(!cut, 'desktop: the name "Messages" is shown whole (not cut with …)', cut);
    await tile().click(); await nap(800);
    ok(await menu() === 'menu', 'desktop: one tap with Messages in front opens its menu', await menu());
    if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, 'tile-menu-hint-desktop-800.png') }); }
    await p.locator('#appsPanel [data-apmenu]', { hasText: 'Unread' }).first().click(); await nap(1500);
    const t2 = await text(); ok(t2 === 'Messages · Unread▾', 'desktop: Unread picked, the tile reads "Messages · Unread ▾"', t2);
    const cut2 = await p.evaluate(() => [...document.querySelectorAll('.aad-vt .sec-tile[data-sec=slot] :is(.sec-nm-a, .sec-sub)')].map(a => getComputedStyle(a).display === 'none' || a.scrollWidth > a.clientWidth + 1));
    ok(cut2.length === 2 && !cut2.includes(true), 'desktop: "Messages" and "Unread" both shown whole', cut2);
    if (out) await p.screenshot({ path: path.join(out, 'tile-menu-hint-desktop-unread-800.png') });
    await p.locator('.aad-vt .sec-tile[data-sec=home]').first().click(); await nap(1000);
    await p.locator('.aad-vt .sec-tile[data-sec=slot] [data-sec-chev]').first().click(); await nap(1500);
    ok(await menu() === 'menu', 'desktop: one tap on the ▾ from Home opens Messages and its menu', await menu());
    await p.keyboard.press('Escape'); await nap(500);
    await p.locator('.aad-vt .sec-tile[data-sec=home]').first().click(); await nap(1000);
    const tb = await tile().boundingBox(); await p.mouse.click(tb.x + tb.width / 2, tb.y + 8); await nap(1500);
    ok(!(await menu()), 'desktop: a click on the tile\'s icon from Home opens Messages, no menu', await menu());
  } catch (e) { fails.push('desktop probe ran: ' + e.message); }
  finally { ok(!errs.length, 'desktop: no page errors', errs.slice(0, 3)); await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(([apps, off]) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wux.apps.v1': JSON.stringify(apps),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: off ? {} : { 'wizard/tile-menu-hint': true } }), 'wos.channel.v1': 'latest', 'wos.tweaks.expect': JSON.stringify([]) })) localStorage.setItem(k, v);
    }, [[APP, NOTES], OFF]);
    await ctx.route('https://x.test/**', async route => {
      const pn = decodeURIComponent(new URL(route.request().url()).pathname);
      if (pn.startsWith('/wizard-os-home/')) return serveFile(route, path.join(web, pn.slice(16) || 'index.html'));
      if (pn.startsWith('/messenger/')) return messenger(route, pn.slice(11));
      if (pn.startsWith('/notes/')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="background:#111;color:#eee">Notes</body>' });
      const j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (pn === '/wizard/v1/apps') return j({ apps: [APP, NOTES] });
      if (pn === '/wizard/hermes/api/sessions') return j({ sessions: [] });
      return j({}, route.request().method() === 'GET' ? 404 : 403);
    });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto('https://x.test/wizard-os-home/index.html?phone');
    await p.waitForFunction(() => !!window.__wos, null, { timeout: 30000 }); await nap(3000);
    const tw = await p.evaluate(() => document.documentElement.dataset.tweaks || '');
    ok(OFF ? !tw.includes('wizard/tile-menu-hint') : tw.includes('wizard/tile-menu-hint'), OFF ? 'the switch is off' : 'the switch is on', tw);
    const tile = () => p.locator('#dock .sec-tile[data-sec=slot]').first();
    const look = () => p.evaluate(() => {
      const t = document.querySelector('#dock .sec-tile[data-sec=slot]'), nm = t?.querySelector('.sec-nm'), ch = t?.querySelector('.sec-chev'), sub = t?.querySelector('.sec-sub');
      const r = e => e ? (b => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right) }))(e.getBoundingClientRect()) : null;
      const vis = nm ? (nm.children.length ? [...nm.children].filter(c => getComputedStyle(c).display !== 'none').map(c => c.textContent).join('') : nm.textContent) : '';
      return { text: vis, all: nm?.textContent || '', aria: t?.getAttribute('aria-label') || '', popup: t?.getAttribute('aria-haspopup') || '', tile: r(t), chev: r(ch), sub: r(sub), name: r(t?.querySelector('.sec-nm-a')), dock: r(document.getElementById('dock')), vh: innerHeight,
        hit: sub ? (b => !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest?.('#dock .sec-tile[data-sec=slot]'))(sub.getBoundingClientRect()) : null,
        subCut: !!sub && sub.scrollWidth > sub.clientWidth + 1, nameCut: (a => !!a && getComputedStyle(a).display !== 'none' && a.scrollWidth > a.clientWidth + 1)(t?.querySelector('.sec-nm-a')), chevSeen: !!ch && getComputedStyle(ch).visibility !== 'hidden' && ch.getBoundingClientRect().width > 2,
        others: [...document.querySelectorAll('#dock .sec-tile:not([data-sec=slot])')].map(b => b.querySelector('.sec-nm')?.outerHTML) };
    });
    const panel = () => p.evaluate(() => { const e = document.getElementById('appsPanel'); if (!e || e.hidden || !e.classList.contains('open')) return null; return { view: e.dataset.view, rows: [...e.querySelectorAll('[data-apmenu]')].map(b => b.querySelector('.ap-nm')?.textContent || b.getAttribute('aria-label') || '') }; });
    const section = () => p.evaluate(() => document.querySelector('#dock .sec-tile[aria-current=page]')?.dataset.sec || '');
    const shot = async n => { if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, n) }); } };
    const before = await look();
    await tile().click();
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
    ok(!!frame, 'Messages tile opens Messenger'); if (!frame) throw new Error('no Messenger frame');
    await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
    const A = await look();
    if (OFF) {
      ok(A.text === 'Messages' && !A.chev && !A.sub && !A.popup, 'switch off: the tile reads Messages, no ▾, no label', A);
      ok(JSON.stringify(A.others) === JSON.stringify(before.others), 'the other tiles unchanged', A.others);
      await shot(process.env.QA_SHOT || `tile-menu-hint-off-${W}.png`);
      await p.locator('#dock .sec-tile[data-sec=home]').first().click(); await nap(900);
      await tile().click(); await nap(1200);
      ok(await section() === 'slot' && !(await panel()), 'switch off: one tap from Home only opens Messages (as before)', { sec: await section(), panel: await panel() });
      await tile().click(); await nap(800);
      const M = await panel(); ok(M && M.view === 'menu', 'switch off: the second tap opens the menu (as before)', M);
    } else {
      // Ask 1: the ▾ after the name, whole and inside the tile; the other tiles as they were.
      ok(A.text === 'Messages▾' && A.chevSeen && !A.sub, 'the tile reads "Messages ▾"', A);
      ok(A.chev && A.chev.x >= A.tile.x && A.chev.r <= A.tile.r + 1, 'the ▾ is whole, inside the tile', { chev: A.chev, tile: A.tile });
      ok(!A.nameCut, 'the name "Messages" is shown whole (not cut with …)', A);
      ok(A.popup === 'menu', 'the tile says it opens a menu (aria-haspopup)', A.popup);
      ok(JSON.stringify(A.others) === JSON.stringify(before.others), 'the other tiles unchanged', A.others);
      await shot(`tile-menu-hint-on-${W}.png`);
      // Ask 2a: one tap on the tile with Messages in front opens the menu.
      await tile().click(); await nap(800);
      const M = await panel(); ok(M && M.view === 'menu' && M.rows.includes('Unread'), 'one tap on the tile (Messages in front) opens its menu', M);
      // Ask 3: pick Unread: the tile reads "Messages · Unread ▾".
      await p.locator('#appsPanel [data-apmenu]', { hasText: 'Unread' }).first().click(); await nap(1500);
      const B = await look();
      // (the phone's tile, about 80 px, has no room for it on one line: "Messages ·" over "Unread ▾", every word whole)
      ok(B.all === 'Messages · Unread▾' && B.text === 'Messages · Unread▾' && B.chevSeen, 'Unread picked: the tile reads "Messages · Unread ▾"', B);
      ok(!B.nameCut && B.name && B.name.w > 20, 'with a label the name "Messages" is still shown whole', B);
      const inside = (e, box) => !!e && !!box && e.x >= box.x - 1 && e.r <= box.r + 1 && e.y >= box.y - 1 && e.y + e.h <= box.y + box.h + 1;
      // (the second line may run into the bar's bottom padding; it is still the tile's own text, so a tap on it is the tile's)
      ok(inside(B.name, B.tile) && inside(B.sub, B.dock) && inside(B.chev, B.dock) && B.sub.x >= B.tile.x && B.chev.r <= B.tile.r + 1 && B.hit, 'name, label and ▾ all within the tile and the bar; a tap on the label is the tile\'s', B);
      ok(B.sub && B.name && B.sub.y + B.sub.h <= B.vh && (B.tile.w >= 150 || B.sub.y >= B.name.y + B.name.h - 2), 'narrow: the label is on its own line under the name, on screen', B);
      ok(B.sub && !B.subCut, 'the label is shown whole, not cut', B);
      ok(B.chev && B.chev.r <= B.tile.r + 1 && B.chev.x >= B.tile.x, 'the ▾ stays whole inside the tile', { chev: B.chev, tile: B.tile, cut: B.subCut });
      ok(/Messages, Unread/.test(B.aria), 'screen readers hear "Messages, Unread"', B.aria);
      await shot(process.env.QA_SHOT || `tile-menu-hint-unread-${W}.png`);
      // Ask 2b: from Home, one tap on the ▾ opens Messages and its menu.
      await p.locator('#dock .sec-tile[data-sec=home]').first().click(); await nap(1000);
      ok(await section() === 'home', 'on Home', await section());
      const C = await look(); ok(C.all === 'Messages · Unread▾' && C.chevSeen, 'the hint stays while Messages is not in front', C.text);
      await p.locator('#dock .sec-tile[data-sec=slot] [data-sec-chev]').first().tap(); await nap(1500);
      const D = await panel(); ok(await section() === 'slot' && D && D.view === 'menu', 'one tap on the ▾ from Home: Messages and its menu', { sec: await section(), D });
      await shot(`tile-menu-hint-chev-tap-${W}.png`);
      // All again: the label goes, the ▾ stays.
      if (D) { await p.locator('#appsPanel [data-apmenu]', { hasText: 'All' }).first().click(); await nap(1500); }
      const E = await look(); ok(E.text === 'Messages▾', 'All picked: back to "Messages ▾"', E.text);
      // A tap on the tile's name from Home still just opens Messages (only the ▾ adds the menu).
      await p.locator('#dock .sec-tile[data-sec=home]').first().click(); await nap(1000);
      const tb = await tile().boundingBox(); await p.touchscreen.tap(tb.x + tb.width / 2, tb.y + 10); await nap(1200);
      ok(await section() === 'slot' && !(await panel()), 'a tap on the tile icon from Home opens Messages, no menu', { sec: await section(), panel: await panel() });
    }
  } catch (e) { fails.push('probe ran: ' + e.message); }
  if (process.env.QA_DESKTOP === '1') await desktop(browser);
  await browser.close();
  ok(!errs.length, 'no page errors', errs.slice(0, 3));
  for (const s of seen) console.log('ok  ', s);
  for (const f of fails) console.log('FAIL', f);
  process.exit(fails.length ? 1 : 0);
})();
