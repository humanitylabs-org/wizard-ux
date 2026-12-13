'use strict';
// Sent's running count and the first-time tips at phone width (412 x 915), a dark and a light skin, each behind its own
// off-by-default switch (James, humanitylabs-org/wizard-ux#2824: wizard/sent-running-count, wizard/first-time-tips).
// On the real phone shell with a fake box: one chat running, the chat onboarding over, the AI chats list open.
//  off (the default): the Sent tab is the plain word, no tip shows and none is claimed on the box;
//  count: the Sent tab reads "Sent 1" and still no tip;  tips: the orb tip shows and Sent has no number;
//  both: the number and the tip.
// Shots (QA_OUT) are the Before (off) and After (both) pictures.
// Usage: QA_PLAYWRIGHT=<module> [QA_CHROMIUM=path] [QA_OUT=dir] [QA_SKINS=nebula,obsidian-light] node tests/qa-first-run-switches-phone.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS, ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://first-run-2824.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'first-run-2824');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const COUNT = 'wizard/sent-running-count', TIPS = 'wizard/first-time-tips';
const MODES = { off: [], count: [COUNT], tips: [TIPS], both: [COUNT, TIPS] };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 2, archived: false, preview: 'Hello', ...over });

async function run(browser, skin, mode) {
  const ids = MODES[mode], entry = { skin, mode, errors: [] };
  const box = { seeds: [], prefs: { migrations: { 'launcher-seed-v1': iso(now) }, spaces: [], pinnedChats: [],
    chatOnboarding: { chat: MEET, startedAt: iso(now - 600e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'done', log: ['show:welcome:1'] } },
    sessions: [row(MEET, 'Meet Wizard', { message_count: 4 }),
      row('wizard_r1_aaaaaaaaaaaa', 'Plan the Lisbon trip', { status: 'running', wizard_run_id: 'r1', wizard_last_run_status: 'running', updated_at: iso(now - 30e3) })] };
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript(([skin, ids]) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const seed = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest', 'wos.shell': 'phone', 'wux.shell': 'phone' };
    if (ids.length) seed['wos.skin-tweaks.v1'] = JSON.stringify({ version: 1, preset: 'none', off: {}, mix: Object.fromEntries(ids.map(id => [id, true])) });
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, [skin, ids]);
  const page = await context.newPage();
  await page.clock.install({ time: now });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
      const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: box.prefs });
      if (p === '/wizard/v1/ui-preferences/seed') { const had = !!box.prefs.migrations[body.marker]; if (!had) { box.prefs.migrations[body.marker] = iso(Date.now()); box.seeds.push(body.marker); } return r.fulfill({ json: { seeded: !had, preferences: box.prefs } }); }
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { entries: [], records: [] } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: box.sessions, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = box.sessions.find(x => x.id === decodeURIComponent(m[1])); return s ? r.fulfill({ json: m[2] ? { messages: [] } : { session: s } }) : r.fulfill({ status: 404, json: { error: 'missing' } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    page.on('pageerror', e => entry.errors.push(e.message));
    const wait = async (fn, what, ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await page.evaluate(fn).catch(() => null); if (v) return v; await page.clock.runFor(1000); await nap(120); } throw new Error(`${skin} ${mode}: timed out: ${what}`); };
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const on = await page.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' ').filter(Boolean));
    for (const id of [COUNT, TIPS]) assert.equal(on.includes(id), ids.includes(id), `${skin} ${mode}: ${id} ${ids.includes(id) ? 'on' : 'off'}`);
    await page.evaluate(() => __wos.openSheet('inbox'));
    await wait(() => !!document.querySelector('[data-chpill="sent"]')?.getClientRects().length, 'the Sent tab');
    if (ids.includes(TIPS)) await wait(() => document.querySelector('.wfr-tip')?.dataset.tip, 'a tip');
    else { await page.clock.runFor(20000); await nap(400); }
    const seen = await page.evaluate(() => ({ sent: document.querySelector('[data-chpill="sent"]').textContent, badge: document.querySelector('[data-pbadge="sent"]')?.textContent || '',
      tip: document.querySelector('.wfr-tip')?.dataset.tip || '' }));
    assert.deepEqual(seen, { sent: ids.includes(COUNT) ? 'Sent1' : 'Sent', badge: ids.includes(COUNT) ? '1' : '', tip: ids.includes(TIPS) ? 'orb' : '' }, `${skin} ${mode}`);
    assert.deepEqual(box.seeds, ids.includes(TIPS) ? ['tip-orb-v1'] : [], `${skin} ${mode}: tips claimed on the box`);
    assert.deepEqual(entry.errors, []);
    await page.evaluate(() => document.fonts.ready); await nap(300);
    await page.screenshot({ path: path.join(out, `${skin}-${mode}.png`) });
    return seen;
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let code = 0;
  for (const skin of SKINS) for (const mode of Object.keys(MODES)) {
    try { console.log('PASS', skin, mode, JSON.stringify(await run(browser, skin, mode))); } catch (e) { code = 1; console.log('FAIL', skin, mode, e.message.slice(0, 1200)); }
  }
  await browser.close(); console.log('shots:', out); process.exit(code);
})();
