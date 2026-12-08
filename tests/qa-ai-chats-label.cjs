'use strict';
// AI chats in the bottom bar (wizard-ux issue 2586, switch wizard/ai-chats-label, off by default), in a real browser on
// a disposable synthetic box (every write is refused or answered by the fixture). Runs the shell as served:
//   phone 412, 360 and 320 px: the bar reads Home · AI chats · Messages · Apps, the words whole (not cut), the chats
//   tile's spoken name "AI chats, 6 waiting" and its count badge (6 unseen chats) as before; the Agents app is still called Agents;
//   desktop 800 px (the AI apps view's narrower window draws the same bar): AI chats there too, badge unchanged;
//   the switch flipped off live: Agents comes back on the phone with no reload;
//   QA_SWITCH=off: Home · Agents · Messages · Apps everywhere (today's bar).
// Shots (412 px phone, the 800 px desktop) and report.json go to QA_OUT.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-ai-chats-label.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://ai-chats-label-2586.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'ai-chats-label-evidence');
const ID = 'wizard/ai-chats-label', ON = process.env.QA_SWITCH !== 'off', WORD = ON ? 'AI chats' : 'Agents';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 6 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1}`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 2, preview: `Last words ${i + 1}` }));
const report = { web, switch: ON ? 'on' : 'off', cases: [] };

async function boot(browser, { w, h, shell }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const errors = [];
  await context.routeWebSocket('**/*', x => x.close());
  await context.addInitScript(({ shell, apps, on, id }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const base = { 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
      'wux.apps.v1': JSON.stringify(apps.map(([i, name]) => ({ id: i, name, url: `/${i}/`, source: 'apps.json', kind: 'wizard' }))),
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [id]: true } : {} }) };
    if (shell === 'desktop') base['wos.desktop-view.v1'] = 'ai-apps';
    for (const [k, v] of Object.entries(base)) localStorage.setItem(k, v);
  }, { shell, apps: APPS, on: ON, id: ID });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    const app = APPS.find(([i]) => p.startsWith(`/${i}/`));
    if (app) return p.includes('/api/') ? r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true } }) : r.fulfill({ contentType: 'text/html', body: stub(app[1]) });
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([i, name]) => ({ id: i, name, url: `/${i}/`, source: 'apps.json' })) } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (abs.startsWith(path.resolve(web) + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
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
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  if (phone) {
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 45000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  } else {
    await page.goto(origin + prefix + 'desktop.html');
    await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active && window.WosExperience && !window.WosExperience.state.busy, null, { timeout: 45000 });
    await page.mouse.move(w / 2, h / 2);
  }
  await nap(1000);
  return { context, page, errors };
}

// the bar's tiles as shown: words (whole or cut), spoken name, badge
const bar = (page, sel) => page.evaluate(sel => [...document.querySelectorAll(sel)].filter(b => b.getClientRects().length).map(b => {
  const nm = b.querySelector('.sec-nm'), bg = b.querySelector('.sec-bg');
  return { sec: b.dataset.sec, label: nm ? nm.textContent.trim() : '', whole: !!nm && nm.scrollWidth <= nm.clientWidth + .5, aria: b.getAttribute('aria-label'), badge: bg ? bg.textContent : '' };
}), sel);

// (the box's count: the six fixture chats are all unseen)
function check(tiles, where, { count = '6' } = {}) {
  assert.deepEqual(tiles.map(t => t.label), ['Home', WORD, 'Messages', 'Apps'], `${where}: the bar's words`);
  for (const t of tiles) assert.ok(t.whole, `${where}: "${t.label}" is not cut`);
  const c = tiles.find(t => t.sec === 'chats');
  assert.equal(c.badge, count, `${where}: the chats tile keeps its count`);
  assert.equal(c.aria, `${WORD}, ${count} waiting`, `${where}: the chats tile's spoken name`);
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const w of [412, 360, 320]) {
      const { context, page, errors } = await boot(browser, { w, h: 915, shell: 'phone' });
      await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(800);
      await nap(1500);
      const tiles = await bar(page, '#dock .sec-tile');
      const agentsApp = await page.evaluate(() => window.WizCore.apps('mobile').APP.agents?.name || '');
      report.cases.push({ where: `phone ${w}`, tiles, agentsApp, errors });
      check(tiles, `phone ${w}`);
      assert.equal(agentsApp, 'Agents', `phone ${w}: the Agents app keeps its name`);
      if (w === 412) {
        await page.evaluate(() => document.fonts.ready); await nap(300);
        await page.screenshot({ path: path.join(out, `phone-412-${ON ? 'on' : 'off'}.png`) });
        if (ON) { // flipped off live: Agents again, no reload
          await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
          const back = await bar(page, '#dock .sec-tile');
          report.cases.push({ where: 'phone 412 switched off live', tiles: back });
          assert.deepEqual(back.map(t => t.label), ['Home', 'Agents', 'Messages', 'Apps'], 'switched off live: Agents is back');
          assert.equal(back[1].badge, '6', 'switched off live: the same count');
        }
      }
      assert.deepEqual(errors, [], `phone ${w}: no page errors`);
      await context.close();
    }
    {
      const { context, page, errors } = await boot(browser, { w: 800, h: 760, shell: 'desktop' });
      await nap(1500);
      const tiles = await bar(page, '.aad-vt .sec-tile');
      report.cases.push({ where: 'desktop 800', tiles, errors });
      check(tiles, 'desktop 800');
      await page.screenshot({ path: path.join(out, `desktop-800-${ON ? 'on' : 'off'}.png`) });
      assert.deepEqual(errors, [], 'desktop 800: no page errors');
      await context.close();
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  }
  console.log(`ok: the bar's chats tab reads ${WORD} (switch ${ON ? 'on' : 'off'}), wizard-ux issue 2586`);
})().catch(e => { console.error(e); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1)); process.exit(1); });
