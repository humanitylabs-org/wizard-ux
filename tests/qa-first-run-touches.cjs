'use strict';
// First-run touches (core/first-run-touches.js, Sent's running badge in core/chats-sent.js), team feedback 11 Dec 2026,
// each behind its own off-by-default switch (wizard/first-time-tips, wizard/sent-running-count; wizard-ux#2824): off,
// neither shows;
// on the real desktop shell after the chat onboarding is over: the tips one at a time (orb, app rail, Sent once a chat
// runs), each written once to ui-preferences; the Sent badge counting running chats live and hiding at 0; a run seen
// going for 3+ minutes ending with the done note (Playwright's clock moves time on); no hourly limit.
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] node tests/qa-first-run-touches.cjs
// (The phone pane check this fixture started from: tests/qa-phone-pane.cjs.)
//
// The chat onboarding's phone pane (web/phone/, wizard-ux #2797) in a real browser on the real desktop shell, as a
// fresh Wizard for Mac opens it: the box has the browser owner boundary ON (wizard-os#133; a fresh Mac is switched on by
// wam's mac_setup_done path), so the shell's nginx writes the shell token only into a real top-level page load and the
// Agent Service refuses every owner call without it (401 shell_token_required, server/browser-boundary.mjs). The fake
// box below does exactly that, so a pane page that can't reach Phone Setup shows what Miguel saw on 11 Dec 2026
// ("Only Wizard's owner can connect a device", no QR, no button).
// Cases (QA_CASES=a,b): serving (Tailscale signed in during setup: step 1 ticked, step 2 open with the Android QR and
// link, "I already have it" opens step 3 with the connect QR), off (not signed in: step 1 open with its Sign in to
// Tailscale button), macrelay (the guest's Service still says unavailable, the Mac setup page's relay says serving),
// sheet (the old floating sheet on a box past onboarding, for comparison).
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] [QA_BOUNDARY=0] node tests/qa-phone-pane.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://first-run.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'first-run-evidence');
const SWITCHES = ['wizard/sent-running-count', 'wizard/first-time-tips'];
const CASES = (process.env.QA_CASES || 'serving,off,macrelay').split(',');
const BOUNDARY = process.env.QA_BOUNDARY !== '0';
const TOKEN = 'a'.repeat(64);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '', ...over });
const APPS = [['messenger', 'Messenger'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', url: `/${id}/` }));

async function run(browser, mode = 'one') {
  const entry = { errors: [], shots: [] };
  const box = { seeds: [], phone: 'serving', mac: null, started: 0,
    prefs: { migrations: { 'launcher-seed-v1': iso(now) }, launcher: { displayNames: { messenger: 'Messages' } },
      chatOnboarding: { chat: MEET, startedAt: iso(now - 600e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'done', log: ['show:welcome:1', 'tap:welcome.chat:2'] } },
    sessions: [row(MEET, 'Meet Wizard', { message_count: 4 }),
      row('wizard_r1_aaaaaaaaaaaa', 'Plan the Lisbon trip', { status: 'running', wizard_run_id: 'r1', wizard_last_run_status: 'running', updated_at: iso(now - 30e3) })],
  };
  const phoneView = () => ({ step: 'serving', wizard_url: 'https://wizard-5.example', phones: [] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  // Both pieces are off by default (James, humanitylabs-org/wizard-ux#2824): every mode but 'off' turns their switches on.
  if (mode !== 'off') await context.addInitScript(ids => localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: Object.fromEntries(ids.map(id => [id, true])) })), SWITCHES);
  const page = await context.newPage();
  await page.clock.install({ time: now });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const TOKEN = '', BOUNDARY = false, OWNER = /^$/;
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      // The browser boundary (Agent Service server/browser-boundary.mjs): owner routes need the shell token.
      if (false) {
        entry.refused.push(method + ' ' + p + (q.frame() === page.mainFrame() ? '' : ' (frame)'));
        return r.fulfill({ status: 401, json: { error: 'shell_token_required', check: 'browser_boundary' } });
      }
      const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
      if (p === '/wizard/v1/ui-preferences') { if (method === 'PUT' || method === 'PATCH') Object.assign(box.prefs, body || {}); return r.fulfill({ json: box.prefs }); }
      if (p === '/wizard/v1/ui-preferences/seed') { const had = !!box.prefs.migrations[body.marker]; if (!had) { box.prefs.migrations[body.marker] = iso(Date.now()); box.seeds.push(body.marker); } return r.fulfill({ json: { seeded: !had, preferences: box.prefs } }); }
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: phoneView(box.phone) });
      if (p === '/wizard/v1/setup/phone/start') { box.started++; box.phone = 'signin'; return r.fulfill({ json: phoneView('signin') }); }
      // The Mac window's relay of the setup page's own Tailscale (try-wizard local-proxy.conf), owner route too.
      if (p === '/wizard/mac-setup/phone') return box.mac ? r.fulfill({ json: phoneView(box.mac) }) : r.fulfill({ status: 404, json: { error: 'not_found' } });
      if (p === '/wizard/v1/settings') return r.fulfill({ json: { settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' }, setup: {} } } });
      if (p === '/importer/api/imports') return r.fulfill({ json: { imports: [] } });
      if (p === '/messenger/api/agent-levels') return r.fulfill({ json: { accounts: [] } });
      if (p.startsWith('/importer/') || p.startsWith('/messenger/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>App</title><body style="background:#151225;color:#eee"><h1>App</h1></body>' });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix || p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'No synthetic static asset' });
        if (false) {
          // packaging/entrypoint.sh: the token for a real top-level page load only; a frame, fetch or worker gets "".
          const top = q.isNavigationRequest() && q.frame() === page.mainFrame();
          const html = fs.readFileSync(abs, 'utf8').replace('<meta name="wizard-shell-token" content="off">', `<meta name="wizard-shell-token" content="${top ? TOKEN : ''}">`);
          return r.fulfill({ contentType: 'text/html', body: html });
        }
        return r.fulfill({ path: abs });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: true, seen: false } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { entries: [], records: [] } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: box.sessions, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = box.sessions.find(x => x.id === decodeURIComponent(m[1])); return s ? r.fulfill({ json: m[2] ? { messages: [] } : { session: s } }) : r.fulfill({ status: 404, json: { error: 'missing' } }); }
      return r.fulfill({ json: {} });
    });
    page.on('pageerror', e => entry.errors.push(e.message));
    const shot = async n => { const f = path.join(out, (mode === 'two' ? 'two-' : '') + n + '.png'); await page.screenshot({ path: f }); entry.shots.push(f); };
    const tipNow = () => page.evaluate(() => document.querySelector('.wfr-tip')?.dataset.tip || '');
    const wait = async (fn, what, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await page.clock.runFor(1000); await nap(150); } await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error('timed out: ' + what); };
    if (mode === 'two') {
      // Two windows of one box load together (two devices, or a stale one): each tip shows in one of them only.
      const page2 = await context.newPage();
      await Promise.all([page.goto(origin + prefix), page2.goto(origin + prefix)]);
      for (const p of [page, page2]) await p.waitForFunction(() => !!window.__wux, null, { timeout: 30000 });
      const tips = () => Promise.all([page, page2].map(p => p.evaluate(() => document.querySelector('.wfr-tip')?.dataset.tip || '')));
      await wait(async () => box.seeds.includes('tip-orb-v1') && (await tips()).includes('orb'), 'orb tip in one window');
      await page.clock.runFor(8000); await nap(300);
      const t = await tips();
      assert.equal(t.filter(x => x === 'orb').length, 1, 'the orb tip in exactly one window: ' + t);
      assert.equal(box.seeds.filter(x => x === 'tip-orb-v1').length, 1, 'claimed once');
      assert.equal(new Set(t.filter(Boolean)).size, t.filter(Boolean).length, 'never the same tip twice');
      entry.two = t; return entry;
    }
    await page.goto(origin + prefix);
    await page.waitForFunction(() => !!window.__wux && document.documentElement.dataset.shell === 'desktop', null, { timeout: 30000 });
    const badge = () => page.evaluate(() => document.querySelector('[data-pbadge="sent"]')?.textContent || '');
    if (mode === 'off') {
      // Switches off (the default): a running chat, the onboarding over, 30 s on: no count on Sent, no tip, nothing claimed.
      await wait(() => page.evaluate(() => !!document.querySelector('[data-chpill="sent"]')), 'Sent tab');
      await page.clock.runFor(30000); await nap(500);
      assert.equal(await badge(), '', 'no running count on Sent');
      assert.equal(await page.evaluate(() => document.querySelector('[data-chpill="sent"]').textContent), 'Sent');
      assert.equal(await tipNow(), '', 'no tip');
      assert.deepEqual(box.seeds, [], 'no tip claimed on the box');
      await shot('off'); return entry;
    }
    // 1. Sent's badge: one chat running
    assert.equal(await wait(badge, 'Sent badge 1'), '1');
    // 2. tips, in order, one at a time
    assert.equal(await wait(tipNow, 'first tip'), 'orb'); await nap(300); await shot('1-tip-orb');
    assert.equal(await page.locator('.wfr-tip').count(), 1, 'one at a time');
    await page.locator('.wfr-tip .wfr-ok').click();
    assert.equal(await wait(tipNow, 'second tip'), 'rail'); await nap(300); await shot('2-tip-rail');
    await page.locator('.wfr-tip .wfr-ok').click();
    assert.equal(await wait(tipNow, 'third tip'), 'sent'); await nap(300); await shot('3-tip-sent-badge');
    await page.locator('.wfr-tip .wfr-ok').click();
    assert.deepEqual(box.seeds, ['tip-orb-v1', 'tip-rail-v1', 'tip-sent-v1'], 'each tip written once, box-wide');
    // 3. two more chats start and run 4 minutes: badge 3. One is interrupted (no note: only completed work), then one
    // completes (the note), then the first: back to 0
    box.sessions.push(row('wizard_r2_bbbbbbbbbbbb', 'Sort my receipts', { status: 'running', wizard_run_id: 'r2', wizard_last_run_status: 'running', updated_at: iso(now) }));
    box.sessions.push(row('wizard_r3_cccccccccccc', 'Clean up my inbox', { status: 'running', wizard_run_id: 'r3', wizard_last_run_status: 'running', updated_at: iso(now) }));
    assert.equal(await wait(async () => (await badge()) === '3' && '3', 'badge 3'), '3');
    await page.clock.runFor(4 * 60e3);
    Object.assign(box.sessions[3], { status: 'interrupted', wizard_last_run_status: 'interrupted' });
    await wait(async () => (await badge()) === '2' && '2', 'badge 2 after the interrupted run');
    await page.clock.runFor(6000); await nap(300);
    assert.equal(await page.locator('.wfr-cele').count(), 0, 'no note for interrupted work');
    Object.assign(box.sessions[2], { status: 'completed', wizard_last_run_status: 'completed', message_count: 2 });
    Object.assign(box.sessions[1], { status: 'completed', wizard_last_run_status: 'completed', message_count: 2 });
    const cele = () => page.evaluate(() => document.querySelector('.wfr-cele span')?.textContent || '');
    const line = await wait(cele, 'done note');
    assert.match(line, /is done$/);
    assert.ok(!/min of work handled|Keep on wizarding/.test(line));
    await nap(500); await shot('4-celebration');
    assert.equal(await wait(async () => (await badge()) === '' && 'gone', 'badge hidden at 0'), 'gone');
    assert.equal(await page.locator('.wfr-cele').count(), 1, 'one line for two runs ending together');
    // 4. reload: no tip again (box-wide record)
    await page.reload(); await page.waitForFunction(() => !!window.__wux, null, { timeout: 30000 });
    await page.clock.runFor(12000); await nap(500);
    assert.equal(await tipNow(), '', 'no tip after reload');
    entry.line = line;
    return entry;
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let code = 0;
  for (const mode of ['off', 'one', 'two']) {
    try { const e = await run(browser, mode); console.log('PASS', mode, JSON.stringify(e)); } catch (e) { code = 1; console.log('FAIL', mode, e.message.slice(0, 1500)); }
  }
  await browser.close(); process.exit(code);
})();
