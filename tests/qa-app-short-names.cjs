'use strict';
// Short app names in the bottom bar (wizard-ux issue 2363, on for everyone since wizard-os#1274's switch-default),
// in a real browser on a disposable synthetic box (every write is refused or answered by the fixture). The box's
// app list carries the WizardOS Tracker with `short_name: Tracker` (wizard.md, passed on by the App Manager and
// the Agent Service) and a long-named app with none. Measured at phone width:
// 1. the Tracker pinned in the bar's slot reads "Tracker", whole, on one line;
// 2. Home, Chats and Messenger read as they did before this feature;
// 3. a long name with no short name still ends in "…" on one line, as before;
// 4. the bar keeps its height and place, every name stays on one line; the tile's spoken name stays the full name.
// Usage: QA_PLAYWRIGHT=<module> [QA_W=412] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_DESKTOP=1]
//        node tests/qa-app-short-names.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://app-short-names-2363.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'app-short-names-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', W = +(process.env.QA_W || 412), H = 844;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}`;
const report = { origin, web, skin: SKIN, width: W, steps: {} };
// [id, name, short_name]
const APPS = [['messenger', 'Messenger'], ['wizardos-tracker', 'WizardOS Tracker', 'Tracker'], ['notes', 'Notes', 'Notes'],
  ['youtube-music', 'YouTube Music Library']];
const LONG = 'youtube-music';
const row = ([id, name, short]) => ({ id, name, ...(short ? { short_name: short } : {}), url: `/${id}/`, source: 'apps.json' });
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 6 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1}`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));

async function run(browser, { slot, inApps }) {
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, apps, slot }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(a => ({ ...a, kind: 'wizard' }))), 'wos.phone.slot.v1': slot })) localStorage.setItem(k, v);
    }, { skin: SKIN, apps: APPS.map(row), slot });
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
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(row) } });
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
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), inApps); await nap(1200);
    await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1000);
    const bar = await page.evaluate(() => {
      const q = el => { const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(1), t: +x.top.toFixed(1), w: +x.width.toFixed(1), h: +x.height.toFixed(1) }; };
      const dockEl = document.querySelector('#dock');
      const tiles = [...dockEl.querySelectorAll('.sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), cs = getComputedStyle(nm);
        return { sec: b.dataset.sec, label: nm.textContent.trim(), aria: b.getAttribute('aria-label'), whole: nm.scrollWidth <= nm.clientWidth + .5,
          ellipsis: cs.textOverflow, lines: Math.round(nm.getBoundingClientRect().height / (parseFloat(cs.lineHeight) || 1)), name: q(nm) };
      });
      return { dock: q(dockEl), html: dockEl.querySelector('.sec-side.right')?.outerHTML || dockEl.innerHTML, tiles };
    });
    await page.evaluate(() => document.fonts.ready); await nap(400);
    const name = `${tag}-${slot}`;
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    const d = await page.locator('#dock').boundingBox();
    await page.screenshot({ path: path.join(out, `${name}-bar.png`), clip: { x: 0, y: Math.max(0, d.y - 24), width: W, height: d.height + 24 } });
    return { bar, entry };
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const label = (b, sec) => b.bar.tiles.find(t => t.sec === sec);
    const tracker = report.steps.tracker = await run(browser, { slot: 'wizardos-tracker', inApps: LONG });
    const messenger = report.steps.messenger = await run(browser, { slot: 'messenger', inApps: 'notes' });
    for (const s of [tracker, messenger]) assert.deepEqual(s.entry.errors, [], 'no page errors');
    // 1.
    const tr = label(tracker, 'slot');
    assert.equal(tr.label, 'Tracker', '1. the Tracker tile reads Tracker'); assert.ok(tr.whole, '1. shown whole ' + JSON.stringify(tr));
    assert.equal(tr.lines, 1, '1. on one line');
    // 2.
    assert.equal(label(messenger, 'slot').label, 'Messenger', '2. Messenger reads Messenger');
    assert.equal(label(tracker, 'home').label, 'Home', '2. Home reads Home');
    assert.equal(label(tracker, 'chats').label, 'Agents', '2. Chats reads Agents');
    assert.equal(label(messenger, 'home').label, 'Home', '2. Home reads Home');
    assert.equal(label(messenger, 'chats').label, 'Agents', '2. Chats reads Agents');
    // 3.
    const lg = label(tracker, 'apps');
    assert.equal(lg.label, 'YouTube Music Library', '3. no short name: the full name'); assert.ok(!lg.whole && lg.ellipsis === 'ellipsis' && lg.lines === 1, '3. still cut with … on one line ' + JSON.stringify(lg));
    // 4.
    for (const t of tracker.bar.tiles) assert.equal(t.lines, 1, `4. ${t.sec} on one line`);
    assert.equal(tr.aria, 'WizardOS Tracker', '4. the spoken name stays the full name');
    report.labels = { tracker: tracker.bar.tiles.map(t => t.label), messenger: messenger.bar.tiles.map(t => t.label) };
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, error: report.error, labels: report.labels, out }, null, 1));
    process.exit(report.ok ? 0 : 1);
  }
})();
