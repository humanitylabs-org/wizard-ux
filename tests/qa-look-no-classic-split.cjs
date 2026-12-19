'use strict';
// Classic's split screen stays in Classic (try-wizard issue 449): the owner works in the AI apps desktop with an app
// (Messenger) beside a chat, Half screen. He then wears another Look (Office, Pasture) and taps a chat in it: the
// shell's window over the Look shows just that chat, never Classic's app panel beside it, also after a reload (the
// panel Classic remembers is restored on boot). Back in Classic, his split is there again as he left it.
// Real browser, disposable synthetic box; every write is answered locally and never sent anywhere.
// QA_WEB=<dir>/web serves another build (QA_EXPECT=broken: the leak must be there, for a baseline run),
// QA_OUT=<dir> keeps screenshots, QA_LOOKS=office,pasture picks Looks, QA_SIZES=wide,narrow picks windows.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://look-split-449.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const LOOKS = (process.env.QA_LOOKS || 'office,pasture').split(',');
const SIZES = { wide: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const ONLY = (process.env.QA_SIZES || 'wide').split(',');
if (out) fs.mkdirSync(out, { recursive: true });
const LOOK_CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; sandbox allow-scripts";
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [['qa-r1', 'Weekend plans'], ['qa-r2', 'Press notes'], ['qa-r3', 'Invoice for March']].map(([id, title], i) => ({
  id, title, runtime: 'direct', status: 'completed', updated_at: iso(now - (i + 1) * 36e5), updatedAt: iso(now - (i + 1) * 36e5),
  last_active: (now - (i + 1) * 36e5) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Done.' }));
const MESSENGER = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', status: 'running' };
const MESSENGER_PAGE = '<!doctype html><meta charset="utf-8"><title>Messages</title><body style="font:16px system-ui;margin:0;padding:20px;background:#101418;color:#eee"><h2 id="anna">Anna</h2><p>See you at eight.</p></body>';
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const ITEM = { office: '.desk', pasture: '.sheep', simple: '.card', starship: '.ship', 'guild-hall': '.hero', board: '.card', glass: '.pane', 'video-call': '.tile', 'retro-98': '.row', paper: '.story',
  'mission-control': '.feed', catppuccin: '.card', nord: '.chat', islands: '.chat', 'code-editor': '.f', 'rpg-party': '.hero', terminal: '.ln', 'team-chat': '.msg', omarchy: '.tile[data-id]' };
const report = { web, expect: BROKEN ? 'broken' : 'fixed', cases: [] };

async function shell(browser, size) {
  const context = await browser.newContext({ viewport: SIZES[size], serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(() => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/looks': true } }) })) localStorage.setItem(k, v);
  });
  const log = { errors: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? { migrations: { 'launcher-seed-v1': true } } : { ok: true } });
    if (p.startsWith(MESSENGER.url)) return p === MESSENGER.url ? r.fulfill({ contentType: 'text/html', body: MESSENGER_PAGE }) : r.fulfill({ json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      let rel; try { rel = decodeURIComponent(p.slice(prefix.length) || 'index.html'); } catch (_) { return r.fulfill({ status: 404, body: 'none' }); }
      const abs = path.resolve(web, rel);
      if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'none' });
      const headers = p.startsWith(prefix + 'looks/') ? { 'content-security-policy': LOOK_CSP } : {};
      return r.fulfill({ body: fs.readFileSync(abs), contentType: type(abs), headers });
    }
    if (p === '/wizard/v1/looks') return r.fulfill({ json: { looks: [] } });
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [MESSENGER] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { version: 1, threads: {} } } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { let sid = ''; try { sid = decodeURIComponent(m[1]); } catch (_) {} const s = ROWS.find(x => x.id === sid); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: 'Reply about ' + s.title, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  return { context, page, log };
}
async function boot(page) {
  await page.waitForFunction(() => window.__wux && window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.waitForFunction(() => (window.WizCore?.apps?.('desktop')?.APPS || window.WizCore?.apps?.('mobile')?.APPS || []).some(a => a.id === 'messenger') || window.WosSkinHost?.looksShell?.apps().some(a => a.id === 'messenger'), null, { timeout: 15000 }).catch(() => {});
  await nap(800);
}
// What the shell shows: the panes with a role, visible, and whether Messenger's page is on screen.
const panes = page => page.evaluate(() => {
  // on screen = what a person sees at its centre (a desk's placement keeps [hidden] while the view draws it anyway)
  const vis = n => { if (!n) return false; const r = n.getBoundingClientRect(); if (r.width < 40 || r.height < 40) return false;
    const x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 200); const de = document.documentElement; if (x < 0 || y < 0 || x > de.clientWidth || y > de.clientHeight) return false; // (innerWidth is the placed card's while a Look places the shell)
    const top = document.elementFromPoint(x, y); return !!top && (top === n || n.contains(top)); };
  const roles = [...document.querySelectorAll('[data-aad-role]')].filter(vis).map(n => n.dataset.aadRole).sort();
  const messenger = [...document.querySelectorAll('iframe')].some(f => { try { return vis(f) && /^\/messenger\//.test(f.contentWindow.location.pathname); } catch (_) { return false; } });
  const look = document.querySelector('.wos-look');
  let route = {}; try { route = window.WosSkinHost.looksShell.route(); } catch (_) {}
  return { roles, messenger, look: look?.dataset.look || '', away: look?.dataset.away === 'true', route: { thread: route.thread || '', app: route.app || route.panelApp || '' } };
});
const until = async (page, ok, ms = 8000) => { let s; for (let t = 0; t < ms; t += 200) { s = await panes(page); if (ok(s)) return s; await nap(200); } return s; };
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };

// Classic: a chat with Messenger beside it, Half screen (the tiled split).
async function classicSplit(page) {
  // AI chats on screen with a chat, then Messenger opened in split view (the Apps column's right-click › Open in split
  // view: AI chats stays on the left, Messenger on the right)
  await page.evaluate(() => window.WosSkinHost.looksShell.openThread('qa-r1'));
  await until(page, x => x.route.thread === 'qa-r1' && x.roles.includes('chat'));
  await page.evaluate(() => window.WosAppRail.openSplit('messenger'));
  return until(page, x => x.messenger && x.roles.includes('app') && x.roles.includes('chat'));
}
async function wear(page, id) {
  await page.evaluate(id => window.WosLooks.choose(id), id);
  await page.waitForFunction(id => document.querySelector('.wos-look')?.dataset.look === id && document.querySelector('.wos-look')?.dataset.away !== 'true', id, { timeout: 15000 });
  await page.frameLocator('.wos-look-frame').locator(ITEM[id]).first().waitFor({ timeout: 10000 });
  await nap(1000);
}
async function tapChat(page, id, sid) {
  await page.frameLocator('.wos-look-frame').locator(`${ITEM[id]}[data-id="${sid}"]`).first().dispatchEvent('click');
  return until(page, x => x.away && x.route.thread === sid && x.roles.includes('chat'));
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  let failed = false;
  try {
    for (const size of ONLY) for (const look of LOOKS) {
      const entry = { size, look }; report.cases.push(entry);
      const { context, page, log } = await shell(browser, size);
      try {
        await page.goto(origin + prefix + 'desktop.html');
        await boot(page);
        entry.classic = await classicSplit(page);
        await shot(page, `${size}-${look}-1-classic-split.png`);
        assert.ok(entry.classic.messenger && entry.classic.roles.includes('app'), `${size} ${look}: Classic shows Messenger beside the chat ${JSON.stringify(entry.classic)}`);
        // Another Look, a chat tapped in it.
        await wear(page, look);
        entry.lookTap = await tapChat(page, look, 'qa-r2');
        await nap(900); entry.lookTap = await panes(page);
        await shot(page, `${size}-${look}-2-look-chat.png`);
        // An app the Look opened (apps.open), then a chat tapped in it: the chat alone again.
        if (!BROKEN) {
          await page.evaluate(() => window.WosSkinHost.looksShell.openApp('messenger'));
          entry.lookApp = await until(page, x => x.messenger && x.route.app === 'messenger');
          assert.ok(entry.lookApp.messenger, `${size} ${look}: the app the Look opened shows ${JSON.stringify(entry.lookApp)}`);
          entry.lookAppChat = await tapChat(page, look, 'qa-r1');
          await nap(900); entry.lookAppChat = await panes(page);
          assert.ok(entry.lookAppChat.route.thread === 'qa-r1' && entry.lookAppChat.roles.includes('chat') && !entry.lookAppChat.messenger && !entry.lookAppChat.roles.includes('app'), `${size} ${look}: after an app, a tapped chat shows alone ${JSON.stringify(entry.lookAppChat)}`);
        }
        // A reload with the Look on (Classic's remembered panel is restored on boot), a chat tapped again.
        await page.reload(); await boot(page);
        await page.waitForFunction(id => document.querySelector('.wos-look')?.dataset.look === id, look, { timeout: 15000 });
        await page.frameLocator('.wos-look-frame').locator(ITEM[look]).first().waitFor({ timeout: 10000 }); await nap(1000);
        entry.reloadTap = await tapChat(page, look, 'qa-r3');
        await nap(900); entry.reloadTap = await panes(page);
        await shot(page, `${size}-${look}-3-reload-chat.png`);
        const leaks = [entry.lookTap, entry.reloadTap].filter(s => s.messenger || s.roles.includes('app'));
        if (BROKEN) assert.ok(leaks.length > 0, `${size} ${look}: expected Classic's Messenger panel beside the Look's chat on the baseline ${JSON.stringify(entry)}`);
        else {
          assert.ok(entry.lookTap.route.thread === 'qa-r2' && entry.lookTap.roles.includes('chat'), `${size} ${look}: the tapped chat is on screen ${JSON.stringify(entry.lookTap)}`);
          assert.ok(entry.reloadTap.route.thread === 'qa-r3' && entry.reloadTap.roles.includes('chat'), `${size} ${look}: after a reload the tapped chat is on screen ${JSON.stringify(entry.reloadTap)}`);
          assert.deepEqual(leaks, [], `${size} ${look}: just the chat, no Messenger beside it`);
          // Back in Classic: the split he left is there again.
          await page.evaluate(() => window.WosLooks.choose('classic'));
          await page.waitForFunction(() => !document.querySelector('.wos-look'), null, { timeout: 10000 });
          entry.backInClassic = await until(page, x => x.messenger && x.roles.includes('app') && x.roles.includes('chat'));
          await shot(page, `${size}-${look}-4-classic-again.png`);
          assert.ok(entry.backInClassic.messenger && entry.backInClassic.roles.includes('app'), `${size} ${look}: Classic keeps its split ${JSON.stringify(entry.backInClassic)}`);
        }
        entry.errors = log.errors.slice(0, 3);
        entry.pass = true;
      } catch (e) { failed = true; entry.error = String(e.message || e).slice(0, 600); await shot(page, `${size}-${look}-fail.png`).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally {
    await browser.close();
    if (out) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.cases.map(c => ({ size: c.size, look: c.look, pass: !!c.pass, classic: c.classic, lookTap: c.lookTap, reloadTap: c.reloadTap, backInClassic: c.backInClassic, error: c.error, errors: c.errors })), null, 1));
  }
  if (failed) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
