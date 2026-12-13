'use strict';
// Messages tile opens the app's filters (wizard-ux issue 2854, switch wizard/messages-filters, off by default), in a
// real browser: the real phone shell (this checkout's web/, or QA_WEB) with the real Messenger (QA_MESSENGER = a
// wizard-messenger checkout, its static/ at /messenger/) over a stand-in Messenger API, all inside Playwright (no ports,
// nothing leaves the page). The issue's asks:
// 1. with Messenger in front, a tap on the Messages tile opens the bar's menu card (the one AI chats' and Apps' menus
//    use, pointing at the tile) with Messenger's filters; a tap outside closes it, Back closes it;
// 2. it lists All, Unread, then Labels, Networks, Priority and Type; a pick applies in Messenger at once (its list and its
//    own bar follow) and the menu marks the one that is on; from an open chat a pick shows the list;
// 3. Messenger hands the list over (WizardApp.menu); 4. holding the tile still opens the app menu (swap the slot), the
//    Apps tile is unchanged; with the switch off the tap opens the app menu as before.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_SWITCH=on|off] [QA_W=412] [QA_WEB=<web dir>]
//        [QA_OUT=dir] [QA_SHOT=name.png] node tests/qa-messages-filters.cjs     (exit 0 holds, 1 broken, 77 cannot run)
const fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('../tools/qa-playwright.cjs')); } catch (e) { console.log('no playwright: ' + e.message); process.exit(77); }
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER, 'static') : '';
if (!MSG || !fs.existsSync(path.join(MSG, 'unified.js'))) { console.log('QA_MESSENGER has no static/unified.js'); process.exit(77); }
const ON = (process.env.QA_SWITCH || 'on') === 'on', W = +(process.env.QA_W || 412), H = 892, out = process.env.QA_OUT || '';
const SWITCH = 'wizard/messages-filters';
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
(async () => {
  const browser = await chromium.launch();
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(([on, apps, sw]) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wux.apps.v1': JSON.stringify(apps),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [sw]: true } : {} }), 'wos.channel.v1': 'latest', 'wos.tweaks.expect': JSON.stringify(on ? [sw] : []) })) localStorage.setItem(k, v);
    }, [ON, [APP, NOTES], SWITCH]);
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
    const tweaks = await p.evaluate(() => document.documentElement.dataset.tweaks || '');
    ok(tweaks.split(' ').includes(SWITCH) === ON, `switch ${ON ? 'on' : 'off'} in the shell`, tweaks);
    const tile = () => p.locator('#dock .sec-tile[data-sec=slot]').first();
    await tile().click();
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
    ok(!!frame, 'Messages tile opens Messenger'); if (!frame) throw new Error('no Messenger frame');
    await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
    const panel = () => p.evaluate(() => { const e = document.getElementById('appsPanel'); if (!e || e.hidden) return null;
      return { view: e.dataset.view, label: e.getAttribute('aria-label'), heads: [...e.querySelectorAll('.ap-ht')].map(h => h.textContent.trim()), rows: [...e.querySelectorAll('[data-apmenu]')].map(b => b.querySelector('.ap-nm').textContent),
        cur: [...e.querySelectorAll('.ap-row.ap-cur [data-apmenu]')].map(b => b.querySelector('.ap-nm').textContent), search: !!e.querySelector('.ap-top') && getComputedStyle(e.querySelector('.ap-top')).display !== 'none',
        ptr: e.dataset.ptr !== undefined || !!getComputedStyle(e).getPropertyValue('--ap-ptr'), box: (r => ({ x: r.x, y: r.y, w: r.width, h: r.height }))(e.getBoundingClientRect()) }; });
    const shown = () => frame.evaluate(() => [...document.querySelectorAll('#unified-inbox .u-ml-row')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.querySelector('strong')?.textContent));
    const ownTab = () => frame.evaluate(() => document.querySelector('#u-ml-tabs .u-ml-tab.on')?.dataset.tab || '');
    // Ask 1: the tap on the tile while Messenger is in front.
    await tile().click(); await nap(700);
    const A = await panel();
    if (!ON) {
      ok(A && A.view === 'home' && A.search, 'switch off: the tap opens the app menu as before', A);
      if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, process.env.QA_SHOT || `messages-filters-off-${W}.png`) }); }
    } else {
      ok(A && A.view === 'menu', 'switch on: the tap opens Messenger\'s menu in the bar card', A);
      if (A) {
        ok(!A.search, 'no Search apps field in the filters menu', A);
        ok(/^(Messages|Messenger)$/.test(A.label || ''), 'the card is named for the app', A.label);
        // Ask 2: All, Unread, Labels, Networks, Priority, Type.
        ok(JSON.stringify(A.rows.slice(0, 2)) === '["All","Unread"]', 'All and Unread first', A.rows);
        ok(JSON.stringify(A.heads) === '["Labels","Networks","Priority","Type"]', 'then Labels, Networks, Priority and Type', A.heads);
        ok(A.rows.includes('Family') && A.rows.includes('WhatsApp') && A.rows.includes('Low') && A.rows.includes('Groups'), 'Messenger\'s own labels, networks, priorities and types', A.rows);
        ok(JSON.stringify(A.cur) === '["All"]', 'the one on is marked', A.cur);
      }
      if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, process.env.QA_SHOT || `messages-filters-on-${W}.png`) }); }
      // A pick applies at once: Family shows only Family chats; Messenger's own bar names it; the menu marks it.
      await p.locator('#appsPanel [data-apmenu]', { hasText: 'Family' }).first().click(); await nap(900);
      ok(!(await panel()), 'one tap picks and closes the menu');
      const fam = await shown();
      ok(JSON.stringify([...fam].sort()) === '["Ines Duarte","Maya Lin"]', 'Family picked: Messenger shows its Family chats', fam);
      ok(await ownTab() === 'filter', 'Messenger\'s own bar follows (Filter: Family)', await ownTab());
      await tile().click(); await nap(700);
      const B = await panel(); ok(B && JSON.stringify(B.cur) === '["Family"]', 'the menu now marks Family', B && B.cur);
      // A tap outside closes it (the scrim), and nothing changes.
      await p.mouse.click(W / 2, 120); await nap(500);
      ok(!(await panel()), 'a tap outside closes it'); ok((await shown()).length === 2, 'and leaves the filter as it was');
      // Back closes it.
      await tile().click(); await nap(600);
      await p.evaluate(() => history.back()); await nap(800);
      const afterBack = await panel(); ok(!afterBack, 'Back closes it', afterBack);
      // Unread from an open chat: back to the list, showing Unread.
      await frame.locator('#unified-inbox .u-ml-row').first().click(); await nap(1200);
      const inChat = await frame.evaluate(() => !!document.querySelector('#unified-inbox')?.hidden || document.documentElement.dataset.inChat !== undefined || !!document.querySelector('.u-timeline'));
      ok(inChat, 'a chat is open');
      await tile().click(); await nap(700);
      const C = await panel(); ok(C && C.view === 'menu', 'from an open chat the tap still opens the filters', C);
      await p.locator('#appsPanel [data-apmenu]', { hasText: 'Unread' }).first().click(); await nap(1200);
      const un = await shown();
      ok(JSON.stringify([...un].sort()) === '["Ines Duarte","Maya Lin"]' && await ownTab() === 'unread', 'Unread from a chat: the list again, its unread chats', { un, tab: await ownTab() });
      // Ask 4: holding the tile still opens the app menu (another app for the slot); the Apps tile is unchanged.
      const box = await tile().boundingBox(), cdp = await ctx.newCDPSession(p);
      const pt = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt }); await nap(700);
      const D = await panel(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(400);
      ok(D && D.view === 'home' && D.search, 'holding the tile: the app menu, to put another app in the slot', D);
      await p.mouse.click(W / 2, 120); await nap(500);
      // With the filters up, a hold on the tile swaps to the app menu too.
      await tile().click(); await nap(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt }); await nap(700);
      const D2 = await panel(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(400);
      ok(D2 && D2.view === 'home' && D2.search, 'filters up, then a hold on the tile: the app menu', D2);
      await p.mouse.click(W / 2, 120); await nap(500);
      await p.locator('#dock .sec-tile[data-sec=apps]').first().click(); await nap(700);
      const E = await panel(); ok(E && E.view === 'home', 'the Apps tile opens the app menu as before', E);
    }
  } catch (e) { fails.push('probe ran: ' + e.message); }
  finally { await browser.close(); }
  ok(!errs.length, 'no page errors', errs.slice(0, 3));
  for (const s of seen) console.log('ok  ', s);
  for (const f of fails) console.log('FAIL', f);
  process.exit(fails.length ? 1 : 0);
})();
