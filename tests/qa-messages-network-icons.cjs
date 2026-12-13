'use strict';
// Messages tile menu: networks as one row of their own icons, multi-select (wizard-ux issue 2860; Messenger's switch
// tile-network-icons), in a real browser: the real phone shell (this checkout's web/, or QA_WEB) with the real Messenger
// (QA_MESSENGER = a wizard-messenger checkout, its static/ at /messenger/) over a stand-in Messenger API, all inside
// Playwright (no ports, nothing leaves the page). The issue's asks:
// 1. Networks is one sideways row of the networks' own icons, no names, each name kept as the accessible label;
// 2. a tap toggles one without closing the menu, several can be on, on = ringed, the others dimmed, none on = normal;
// 3. networks combine with Unread, All clears them, the choice is remembered after a reload;
// 5. Messenger's own Filter tab is gone where Wizard's tile carries the menu (it comes back while the bar is hidden),
//    Settings and more is in the tile menu, and outside the tile (desktop, or on its own) Filter ▴ stays with the same
//    toggling networks. QA_NETS=off: the text rows and Filter tab exactly as before.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_NETS=on|off] [QA_W=412] [QA_WEB=<web dir>]
//        [QA_OUT=dir] [QA_SHOT=name.png] node tests/qa-messages-network-icons.cjs     (exit 0 holds, 1 broken, 77 cannot run)
const fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('../tools/qa-playwright.cjs')); } catch (e) { console.log('no playwright: ' + e.message); process.exit(77); }
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER, 'static') : '';
if (!MSG || !fs.existsSync(path.join(MSG, 'unified.js'))) { console.log('QA_MESSENGER has no static/unified.js'); process.exit(77); }
const W = +(process.env.QA_W || 412), H = 892, out = process.env.QA_OUT || '';
const NETS = (process.env.QA_NETS || 'on') === 'on';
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
  if (rel === 'api/view/switches') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ contract: 'wizard.app-switches/1', switches: [{ id: 'tile-network-icons', name: 'Network icons', on: NETS, default: false, issues: ['humanitylabs-org/wizard-ux#2860'] }] }) });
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
(async () => {
  const browser = await chromium.launch();
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(([apps]) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wux.apps.v1': JSON.stringify(apps),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }), 'wos.channel.v1': 'latest', 'wos.tweaks.expect': JSON.stringify([]) })) localStorage.setItem(k, v);
    }, [[APP, NOTES]]);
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
    const tile = () => p.locator('#dock .sec-tile[data-sec=slot]').first();
    await tile().click();
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
    ok(!!frame, 'Messages tile opens Messenger'); if (!frame) throw new Error('no Messenger frame');
    await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
    const panel = () => p.evaluate(() => { const e = document.getElementById('appsPanel'); if (!e || e.hidden) return null;
      return { view: e.dataset.view, label: e.getAttribute('aria-label'), heads: [...e.querySelectorAll('.ap-ht')].map(h => h.textContent.trim()), rows: [...e.querySelectorAll('.ap-row [data-apmenu]')].map(b => b.querySelector('.ap-nm').textContent),
        cur: [...e.querySelectorAll('.ap-row.ap-cur [data-apmenu]')].map(b => b.querySelector('.ap-nm').textContent), search: !!e.querySelector('.ap-top') && getComputedStyle(e.querySelector('.ap-top')).display !== 'none',
        ptr: e.dataset.ptr !== undefined || !!getComputedStyle(e).getPropertyValue('--ap-ptr'), box: (r => ({ x: r.x, y: r.y, w: r.width, h: r.height }))(e.getBoundingClientRect()) }; });
    const shown = () => frame.evaluate(() => [...document.querySelectorAll('#unified-inbox .u-ml-row')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.querySelector('strong')?.textContent));
    const ownTab = () => frame.evaluate(() => document.querySelector('#u-ml-tabs .u-ml-tab.on')?.dataset.tab || '');
    const icons = () => p.evaluate(() => [...document.querySelectorAll('#appsPanel .ap-icons [data-apmenu]')].map(b => ({ name: b.getAttribute('aria-label'), on: b.getAttribute('aria-checked') === 'true', cls: b.className, img: !!b.querySelector('img[src^="data:image/"]')?.naturalWidth, nm: !!b.querySelector('.ap-nm'), w: b.getBoundingClientRect().width })));
    const pill = () => frame.evaluate(() => { const b = document.querySelector('#u-ml-tabs .u-ml-pick'); return { shown: !!b && !b.hidden && b.getBoundingClientRect().width > 0, bar: document.documentElement.hasAttribute('data-wz-bar-menu') }; });
    const icon = name => p.locator(`#appsPanel .ap-icons [data-apmenu][aria-label^="${name}"]`).first();
    const names = rows => JSON.stringify([...rows].sort());
    await tile().click(); await nap(800);
    const A = await panel();
    ok(A && A.view === 'menu', 'the tap opens Messenger\'s menu in the bar card', A);
    const shot = async n => { if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, n) }); } };
    if (!NETS) {
      const I = await icons();
      ok(!I.length && A && ['Signal', 'Telegram', 'WhatsApp'].every(n => A.rows.includes(n)), 'switch off: Networks stay text rows, as before', { I, rows: A && A.rows });
      await shot(process.env.QA_SHOT || `network-icons-off-${W}.png`);
      await p.mouse.click(W / 2, 120); await nap(500);
      ok((await pill()).shown, 'switch off: Messenger keeps its Filter tab', await pill());
    } else {
      // Ask 1: one row of icons, no names, the name as the accessible label.
      let I = await icons();
      ok(JSON.stringify(I.map(x => x.name.split(',')[0])) === '["Signal","Telegram","WhatsApp"]', 'Networks is one row of the networks\' icons', I.map(x => x.name));
      ok(I.length && I.every(x => x.img && !x.nm), 'each is the network\'s own image with no name under it', I);
      ok(A && !A.rows.includes('WhatsApp') && A.heads.includes('Networks'), 'no text row per network', A && A.rows);
      const row = await p.evaluate(() => { const r = document.querySelector('#appsPanel .ap-icons'); const s = r && getComputedStyle(r); return r && { dir: s.flexDirection, ox: s.overflowX, top: [...r.children].map(c => Math.round(c.getBoundingClientRect().top)) }; });
      ok(row && row.ox === 'auto' && new Set(row.top).size === 1, 'one row that scrolls sideways when it doesn\'t fit', row);
      ok(I.every(x => !/\b(on|dim)\b/.test(x.cls)), 'none on: every icon looks normal', I.map(x => x.cls));
      // Ask 2: toggles, the menu stays open, several on at once.
      await icon('WhatsApp').click(); await nap(900);
      ok(!!(await panel()), 'a tap on an icon keeps the menu open');
      I = await icons();
      ok(I.find(x => x.name.startsWith('WhatsApp'))?.on && /\bon\b/.test(I.find(x => x.name.startsWith('WhatsApp')).cls), 'WhatsApp is marked on', I);
      ok(I.filter(x => !x.name.startsWith('WhatsApp')).every(x => /\bdim\b/.test(x.cls)), 'the others are dimmed while one is on', I.map(x => x.cls));
      ok(names(await shown()) === '["Kai Mori","Omar Haddad"]', 'the list shows WhatsApp\'s chats', await shown());
      await icon('Telegram').click(); await nap(900);
      ok(names(await shown()) === '["Ines Duarte","Kai Mori","Omar Haddad"]', 'WhatsApp and Telegram both on: chats from either', await shown());
      await shot(process.env.QA_SHOT || `network-icons-on-${W}.png`);
      await icon('WhatsApp').click(); await nap(900);
      I = await icons();
      ok(names(await shown()) === '["Ines Duarte"]' && I.filter(x => x.on).map(x => x.name.split(',')[0]).join() === 'Telegram', 'WhatsApp again: only Telegram is on', { rows: await shown(), on: I.filter(x => x.on) });
      // Ask 3: combines with Unread; All clears everything.
      await icon('Telegram').click(); await nap(700); await icon('WhatsApp').click(); await nap(700);
      await p.locator('#appsPanel [data-apmenu="unread"]').first().click(); await nap(900);
      ok(!(await panel()), 'Unread is a plain pick: it closes the menu');
      ok(names(await shown()) === '[]', 'Unread with WhatsApp: only unread WhatsApp chats (none here)', await shown());
      await tile().click(); await nap(700);
      await icon('Signal').click(); await nap(900);
      ok(names(await shown()) === '["Maya Lin"]', 'Unread with WhatsApp and Signal: Signal\'s unread chat', await shown());
      const B = await panel(); I = await icons();
      ok(B && JSON.stringify(B.cur) === '["Unread"]' && I.filter(x => x.on).length === 2, 'the menu marks Unread and both networks', { cur: B && B.cur, on: I.filter(x => x.on).map(x => x.name) });
      await p.locator('#appsPanel [data-apmenu="all"]').first().click(); await nap(900);
      ok((await shown()).length === 4, 'All clears the networks too', await shown());
      await tile().click(); await nap(700); I = await icons();
      ok(I.every(x => !x.on && !/\bdim\b/.test(x.cls)), 'after All, every icon is off and normal', I.map(x => x.cls));
      // Ask 5: Messenger's own Filter tab is gone where the tile carries the menu; Settings and more stays reachable.
      const P = await pill();
      ok(P.bar && !P.shown, 'Messenger\'s own Filter tab is gone (Wizard\'s tile carries the filters)', P);
      const more = p.locator('#appsPanel [data-apmenu="more"]').first();
      ok(await more.count() === 1, 'Settings and more is in the tile menu');
      await more.click(); await nap(1200);
      const im = await frame.evaluate(() => [...document.querySelectorAll('.u-menu [role=menuitem], .u-menu button')].map(b => b.textContent.trim()).filter(Boolean).slice(0, 4));
      ok(im.some(t => /^Settings/.test(t)), 'it opens Messenger\'s Settings and more menu', im);
      // Distraction-free hides Wizard's bar (and its tile): Messenger's own Filter tab comes back until the bar does.
      await p.evaluate(() => document.querySelector('.device')?.classList.add('zen')); await nap(1500);
      const Z = await pill();
      ok(!Z.bar && Z.shown, 'with Wizard\'s bar hidden (distraction-free) Messenger shows its Filter tab again', Z);
      await p.evaluate(() => document.querySelector('.device')?.classList.remove('zen')); await nap(1500);
      const Z2 = await pill(); ok(Z2.bar && !Z2.shown, 'and hides it once the bar is back', Z2);
      // Remembered like the filter: a reload of Messenger keeps the networks.
      await p.keyboard.press('Escape'); await nap(400);
      await tile().click(); await nap(700); await icon('Telegram').click(); await nap(700);
      await p.mouse.click(W / 2, 120); await nap(400);
      await frame.evaluate(() => location.reload()); await nap(500);
      frame = null; for (let i = 0; i < 30 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
      await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
      ok(names(await shown()) === '["Ines Duarte"]', 'the network choice is remembered after a reload', await shown());
    }
    // Outside Wizard's phone bar (the desktop shell has no Messages tile; here Messenger on its own): Filter ▴ stays,
    // and with the switch on its networks toggle the same way.
    const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.goto('https://x.test/messenger/'); await q.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1200);
    const own = await q.evaluate(() => { const b = document.querySelector('#u-ml-tabs .u-ml-pick'); return !!b && !b.hidden && b.getBoundingClientRect().width > 0; });
    ok(own, 'without Wizard\'s tile (desktop, or on its own) Messenger keeps Filter ▴', own);
    if (NETS) {
      await q.locator('#u-ml-tabs .u-ml-pick').click(); await nap(600);
      await q.locator('.u-fmenu .u-fm-row', { hasText: 'Signal' }).first().click(); await nap(700);
      await q.locator('.u-fmenu .u-fm-row', { hasText: 'WhatsApp' }).first().click(); await nap(700);
      const rows = await q.evaluate(() => [...document.querySelectorAll('#unified-inbox .u-ml-row')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.querySelector('strong')?.textContent));
      const checked = await q.evaluate(() => [...document.querySelectorAll('.u-fmenu .u-fm-row[aria-checked=true]')].map(b => b.querySelector('.u-fm-nm')?.textContent));
      ok(names(rows) === '["Kai Mori","Maya Lin","Omar Haddad"]' && names(checked) === '["Signal","WhatsApp"]', 'there its Networks toggle too (Signal and WhatsApp on, the menu stays up)', { rows, checked });
      if (out) await q.screenshot({ path: path.join(out, `network-icons-own-menu-${W}.png`) });
    }
  } catch (e) { fails.push('probe ran: ' + e.message); }
  finally { await browser.close(); }
  ok(!errs.length, 'no page errors', errs.slice(0, 3));
  for (const s of seen) console.log('ok  ', s);
  for (const f of fails) console.log('FAIL', f);
  process.exit(fails.length ? 1 : 0);
})();
