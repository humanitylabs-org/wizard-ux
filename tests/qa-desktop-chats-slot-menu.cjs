'use strict';
// wizard-ux issue 2957 in a real browser: the desktop's AI Chats menu is the phone's slot menu (the Apps menu's panel,
// .ap-panel.cs-ap: rows with an icon and a name, and the pointer at the tile that opened it), never the old tile-grid
// sheet (.cs-sheet / .cs-tile / .cs-big). Synthetic origin, two tags, every write refused. Per skin (QA_SKINS, default
// nebula,grove):
//   800 px (the desktop phone bar): Chats, then Chats again opens the menu over the AI Chats tile: the slot menu's
//   panel and rows, Inbox · Sent (· Archived) and the Folders, opaque, above the bar, its pointer under the tile; the
//   arrow keys move along the rows, Enter picks one (the list shows it), Esc closes; a click outside closes it.
//   1440 px (wide desktop): the Chats title ▾ opens the same panel under the title; Esc closes it.
// QA_EXPECT=broken: asserts main's old look instead (proves the check sees the bug). Shots and report.json to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', origin = 'https://chats-slot-menu-2957.test';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-chats-slot-menu-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const iso = t => new Date(t).toISOString(), now = Date.now();
const TAGS = [{ id: 'work', agent: 'hermes', name: 'Work', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'homelife', agent: 'hermes', name: 'Home life', order: 1, createdAt: iso(now - 7e8), archived: false, pinned: false }];
fs.mkdirSync(out, { recursive: true });
const report = { web, broken: BROKEN, cases: [] };
const nap = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, skin) {
  const context = await browser.newContext({ viewport: { width: 800, height: 760 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const writes = [], errors = [];
  await context.routeWebSocket('**/*', ws => ws.close());
  await context.addInitScript(({ skin, apps }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.apps.v1': apps, 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
  }, { skin, apps: JSON.stringify(APPS) });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) { writes.push(q.method() + ' ' + u.pathname); return r.fulfill({ status: 403, json: { error: 'QA refuses all writes' } }); }
    const app = APPS.find(a => u.pathname.startsWith(a.url));
    if (app) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><h1>${app.name}</h1>` });
    if (u.pathname === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: TAGS, tags: true } });
    if (u.pathname === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
    if (u.pathname === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
    if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
    if (u.pathname.startsWith(prefix)) {
      const f = decodeURIComponent(u.pathname.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
    }
    return r.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !WosWelcome.active && document.querySelector('.ch-compose'), null, { timeout: 45000 });
  await nap(600);
  return { context, page, writes, errors };
}

// The open menu: its look, rows and pointer, and where it sits against the tile/title that opened it.
const menu = (page, anchorSel) => page.evaluate(sel => {
  const p = document.querySelector('#chatsSwitch'), a = sel ? document.querySelector(sel) : null;
  if (!p || p.hidden) return { open: !!WizCore.chatsSwitcher?.isOpen?.(), shown: false };
  const r = p.getBoundingClientRect(), cs = getComputedStyle(p), ar = a ? (a.querySelector('.dsg') || a).getBoundingClientRect() : null;
  const before = getComputedStyle(p, '::before'), ptrX = parseFloat(p.style.getPropertyValue('--menu-ptr-x'));
  const rows = [...p.querySelectorAll('.ap-row')].map(row => { const b = row.querySelector('button'), ic = row.querySelector('.ap-ic'), nm = row.querySelector('.ap-nm'), br = b.getBoundingClientRect(), icr = ic?.getBoundingClientRect();
    return { key: b.dataset.csview, name: nm?.textContent || '', h: Math.round(br.height), ic: icr ? Math.round(icr.width) : 0, icLeftOfName: !!icr && !!nm && icr.right <= nm.getBoundingClientRect().left + 1, cur: row.classList.contains('ap-cur') }; });
  return { open: WizCore.chatsSwitcher.isOpen(), shown: true, cls: p.className, tiles: p.querySelectorAll('.cs-tile, .cs-big, .cs-grid').length, rows, bg: cs.backgroundColor,
    box: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) },
    ptr: p.hasAttribute('data-ptr'), ptrDrawn: before.content !== 'none' && before.display !== 'none', ptrAt: Number.isFinite(ptrX) ? Math.round(r.left + p.clientLeft + ptrX) : null,
    anchor: ar ? { x: Math.round(ar.left + ar.width / 2), top: Math.round(ar.top), bottom: Math.round(ar.bottom) } : null, focus: document.activeElement?.dataset?.csview || '' };
}, anchorSel);
const view = page => page.evaluate(() => WizCore.chatsSwitcher.view?.() || '');
const opaque = bg => !/rgba\(.*,\s*0(\.\d+)?\)$/.test(bg) && bg !== 'transparent';

if (require.main !== module) module.exports = { boot, menu };
else (async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const c = { skin, steps: [] }; report.cases.push(c);
      const { context, page, writes, errors } = await boot(browser, skin);
      const shot = async name => { const f = path.join(out, `${skin}-${name}.png`); await page.screenshot({ path: f }); c.steps.push({ shot: f }); };
      const step = async (name, fn) => { try { const r = await fn(); c.steps.push({ name, ok: true, ...(r ? { got: r } : {}) }); } catch (e) { c.steps.push({ name, ok: false, error: e.message }); await shot('fail-' + name.replace(/\W+/g, '-').slice(0, 40)); throw e; } };
      try {
        const tile = page.locator('.aad-vt .sec-tile[data-sec="chats"]');
        await step('800 px: AI Chats twice opens the slot menu over the tile', async () => {
          await tile.click(); await nap(500); await tile.click(); await nap(500);
          const m = await menu(page, '.aad-vt .sec-tile[data-sec="chats"]');
          await shot('1-phone-bar-menu');
          assert.ok(m.open && m.shown, 'menu open');
          if (BROKEN) { assert.match(m.cls, /\bcs-sheet\b/); assert.ok(m.tiles > 0, 'old tiles'); return m; }
          assert.match(m.cls, /\bap-panel\b/); assert.match(m.cls, /\bcs-ap\b/); assert.doesNotMatch(m.cls, /cs-sheet|cs-pop/);
          assert.equal(m.tiles, 0, 'no tile grid');
          const keys = m.rows.map(r => r.key);
          for (const k of ['inbox', 'sent', '#work', '#homelife']) assert.ok(keys.includes(k), k + ' row in ' + keys.join(','));
          for (const r of m.rows) { assert.ok(r.ic >= 16, r.key + ' icon ' + r.ic); assert.ok(r.icLeftOfName, r.key + ' icon left of name'); assert.ok(r.name.trim(), r.key + ' named'); assert.ok(r.h >= 36, r.key + ' row height ' + r.h); }
          assert.ok(m.rows.find(r => r.key === 'inbox').cur, 'Inbox is the current row');
          assert.ok(opaque(m.bg), 'opaque panel ' + m.bg);
          assert.ok(m.box.bottom <= m.anchor.top + 2, 'above the tile ' + JSON.stringify(m));
          assert.ok(m.ptr && m.ptrDrawn, 'pointer drawn');
          assert.ok(Math.abs(m.ptrAt - m.anchor.x) <= 3, `pointer at ${m.ptrAt}, tile icon at ${m.anchor.x}`);
          return { cls: m.cls, rows: keys, ptrAt: m.ptrAt, tileX: m.anchor.x, box: m.box };
        });
        if (BROKEN) continue;
        await step('800 px: arrows and Enter pick Sent; the list shows it', async () => {
          const m0 = await menu(page);
          assert.equal(m0.focus, 'inbox', 'focus starts on the current row');
          await page.keyboard.press('ArrowDown'); await nap(100);
          assert.equal((await menu(page)).focus, 'sent');
          await page.keyboard.press('Enter'); await nap(500);
          assert.equal(await page.evaluate(() => WizCore.chatsSwitcher.isOpen()), false, 'closed after Enter');
          assert.equal(await view(page), 'sent');
        });
        await step('800 px: Esc closes, a click outside closes', async () => {
          await tile.click(); await nap(400);
          assert.equal((await menu(page)).open, true);
          await page.keyboard.press('Escape'); await nap(200);
          assert.equal(await page.evaluate(() => WizCore.chatsSwitcher.isOpen()), false, 'Esc closes');
          await tile.click(); await nap(400); assert.equal((await menu(page)).open, true);
          await page.mouse.click(400, 80); await nap(300);
          assert.equal(await page.evaluate(() => WizCore.chatsSwitcher.isOpen()), false, 'outside click closes');
          await tile.click(); await nap(400); assert.equal((await menu(page)).open, true);
          await page.locator('#chatsSwitch [data-csview="inbox"]').click(); await nap(500);
          assert.equal(await view(page), 'inbox', 'a click on a row picks it');
        });
        await step('1440 px: the Chats title ▾ opens the same panel under the title', async () => {
          await page.setViewportSize({ width: 1440, height: 760 }); await nap(800);
          const t = page.locator('[data-chswitch]:visible').first();
          await t.click(); await nap(400);
          const m = await menu(page, '[data-chswitch]');
          await shot('2-wide-title-menu');
          assert.ok(m.open && m.shown);
          assert.match(m.cls, /\bap-panel\b/); assert.equal(m.tiles, 0);
          assert.ok(m.rows.length >= 4, 'rows ' + m.rows.length);
          assert.ok(opaque(m.bg), 'opaque ' + m.bg);
          assert.ok(m.box.top >= m.anchor.bottom - 2, 'under the title ' + JSON.stringify(m.box) + JSON.stringify(m.anchor));
          await page.keyboard.press('Escape'); await nap(200);
          assert.equal(await page.evaluate(() => WizCore.chatsSwitcher.isOpen()), false);
          return { cls: m.cls, box: m.box };
        });
        await step('1440 x 300: a menu taller than the room under the title ends on screen and its last row scrolls into reach', async () => {
          await page.setViewportSize({ width: 1440, height: 300 }); await nap(600);
          await page.locator('[data-chswitch]:visible').first().click(); await nap(400);
          const got = await page.evaluate(() => { const p = document.querySelector('#chatsSwitch'), b = p.querySelector('.ap-body'); b.scrollTop = b.scrollHeight;
            const rows = [...p.querySelectorAll('[data-csview]')], last = rows.at(-1).getBoundingClientRect(), r = p.getBoundingClientRect();
            return { bottom: Math.round(r.bottom), vh: innerHeight, lastBottom: Math.round(last.bottom), scrolls: b.scrollHeight > b.clientHeight }; });
          assert.ok(got.bottom <= got.vh, 'on screen ' + JSON.stringify(got)); assert.ok(got.lastBottom <= got.bottom, 'last row in reach ' + JSON.stringify(got));
          await page.keyboard.press('Escape'); await nap(200);
          return got;
        });
        c.errors = errors; c.writes = writes;
        assert.deepEqual(errors, [], 'no page errors');
      } finally { await context.close(); }
    }
    report.ok = true;
  } catch (e) { report.ok = false; report.error = e.message; process.exitCode = 1; }
  finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ ok: report.ok, error: report.error, cases: report.cases.map(c => ({ skin: c.skin, steps: c.steps.filter(s => s.name).map(s => (s.ok ? 'ok ' : 'FAIL ') + s.name + (s.error ? ': ' + s.error : '') + (s.got ? ' ' + JSON.stringify(s.got) : '')) })) }, null, 1)); }
})();
