'use strict';
// humanitylabs-org/wizard-os#1650 in a real browser, against a real Agent Service process (server/index.mjs from a
// wizard-agent-service checkout, QA_AS, default ../wizard-agent-service). Phone 412x915, Nebula. Steps:
//   1. the App Manager's own code (wam/restart_notice.py from QA_WAM, default ../wizard-app-manager) posts the
//      notice the shutdown hook sends: "System update", about 2 min; the pill must say so within a few seconds;
//   2. the service is stopped the way docker stops it (SIGTERM) and stays down 20 s: the pill keeps the notice and
//      counts; no Troubleshoot;
//   3. it starts again: "Back after a restart (system update, 1 min)" in the chat (above the voice dock here);
//   4. an unplanned drop (SIGKILL, no notice): "Can't reach your server since HH:MM · retrying", no Troubleshoot yet.
// QA_SWITCH=off runs the same steps with the switch off and expects the old pill ("Reconnecting…") throughout.
// Shots and report.json go to QA_OUT. Every read other than the service's own health / changes / notice is synthetic.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const repo = path.resolve(__dirname, '..'), origin = 'https://restart-notice.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'restart-notice-evidence');
const asDir = path.resolve(process.env.QA_AS || path.join(repo, '..', 'wizard-agent-service'));
const wamDir = path.resolve(process.env.QA_WAM || path.join(repo, '..', 'wizard-app-manager'));
const on = process.env.QA_SWITCH !== 'off', tag = on ? 'on' : 'off';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), iso = t => new Date(t).toISOString();
const ROWS = [{ id: 'qa-1', title: 'Weekend plans', at: now - 6e5 }].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, preview: 'Done.' }));

const freePort = () => new Promise(done => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-restart-notice-'));
let port = 0, child = null;
async function startService() {
  child = spawn(process.execPath, [path.join(asDir, 'server/index.mjs')], { cwd: asDir, stdio: ['ignore', 'pipe', 'pipe'], env: {
    PATH: process.env.PATH, HOME: home, TMPDIR: home, CI: '1', WIZARD_AUTH_MODE: 'none',
    WIZARD_HERMES_API_KEY: 'fixture-only-not-a-secret', WIZARD_HOST: '127.0.0.1', WIZARD_PORT: String(port),
    HERMES_ORIGIN: 'http://127.0.0.1:9', WIZARD_HELM_ORIGIN: 'http://127.0.0.1:9', WIZARD_STT_ORIGIN: 'http://127.0.0.1:9',
    WIZARD_INBOX_ORIGIN: 'http://127.0.0.1:9', WIZARD_FOLLOW_THROUGH: 'off', WIZARD_AGENT_BRIDGE: 'off', WIZARD_UX_API_COMPAT: '1' } });
  let log = ''; child.stdout.on('data', b => { log += b; }); child.stderr.on('data', b => { log += b; });
  for (let i = 0; i < 200 && !log.includes('Wizard listening'); i++) { if (child.exitCode !== null) throw new Error('service exited: ' + log.slice(-800)); await nap(50); }
  assert.match(log, /Wizard listening/);
}
const stopService = sig => new Promise(done => { const c = child; child = null; c.once('exit', () => done()); c.kill(sig); });
const serviceUp = () => !!child;
// What a box runs: the App Manager's restart_notice.announce, the same call its shutdown hook makes.
function announce() {
  fs.writeFileSync(path.join(home, 'alongside.json'), JSON.stringify({ service: { port } }));
  return JSON.parse(execFileSync(process.env.QA_PYTHON || 'python3', ['-c', 'import json,sys; from pathlib import Path; from wam import restart_notice as r; print(json.dumps(r.announce("system", "System update", 120, home=Path(sys.argv[1]))))', home], { cwd: wamDir, encoding: 'utf8' }).trim());
}

(async () => {
  port = await freePort();
  await startService();
  const browser = await chromium.launch(), report = { switch: tag };
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
    const errors = [];
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ on }) => {
      if (window !== top) return;
      const mix = on ? { 'wizard/restart-notice': true } : {};
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { on });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    const REAL = new Set(['/wizard/health', '/wizard/v1/changes', '/wizard/v1/restart-notice']);
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
      if (u.origin !== origin) return r.abort();
      if (p.startsWith(prefix)) {
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
      }
      if (p.startsWith('/troubleshoot/')) {
        if (p.startsWith('/troubleshoot/api/')) return r.abort('connectionrefused');
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Troubleshooter</title><h1>Troubleshooter</h1>' });
      }
      if (!serviceUp()) return r.abort('connectionrefused');
      if (REAL.has(p)) {
        try { return await r.fulfill({ response: await r.fetch({ url: `http://127.0.0.1:${port}${p}${u.search}`, timeout: 40000 }) }); }
        catch (_) { return r.abort('connectionrefused').catch(() => {}); }
      }
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => (window.__wos || window.__wux) && window.WizLive && window.WizCore?.status, null, { timeout: 20000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(2500);
    const pill = async () => (await page.locator('#wxBanners').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const troubleshoot = async () => page.locator('#wxBanners [data-wxtroubleshoot]').count();

    // 1. The notice, as the shutdown hook sends it.
    const t0 = Date.now();
    report.announce = announce();
    assert.equal(report.announce.state, 'sent');
    if (on) {
      await page.waitForFunction(() => /is restarting/.test(document.getElementById('wxBanners')?.innerText || ''), null, { timeout: 15000 });
      report.heard_ms = Date.now() - t0;
    } else await nap(6000);
    report.before_down = await pill();
    // 2. Stopped as docker stops it, down 20 s.
    await stopService('SIGTERM');
    await page.evaluate(() => window.WizLive.refresh()); // what opening a chat does
    await nap(20000);
    report.down_20s = await pill(); report.down_troubleshoot = await troubleshoot();
    await page.screenshot({ path: path.join(out, `restart-${tag}.png`) });
    // 3. Back.
    await startService();
    await page.evaluate(() => window.WizLive.refresh());
    // Switch on: the line sits in the chat, beside the message box or above the voice dock (core/reach.js noteBack).
    const note = async () => (await page.locator('[data-restart-notice]').allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ').trim();
    await page.waitForFunction(() => /Back/.test((document.getElementById('wxBanners')?.innerText || '') + ([...document.querySelectorAll('[data-restart-notice]')].map(n => n.innerText).join(' '))), null, { timeout: 20000 }).catch(() => {});
    report.back = await pill(); report.back_in_chat = await note();
    await page.screenshot({ path: path.join(out, `back-${tag}.png`) });
    await nap(9000);
    report.back_in_chat_10s = await note();
    // 4. An unplanned drop.
    await stopService('SIGKILL');
    await page.evaluate(() => window.WizLive.refresh());
    await nap(12000);
    report.unplanned = await pill(); report.unplanned_troubleshoot = await troubleshoot();
    await page.screenshot({ path: path.join(out, `unplanned-${tag}.png`) });
    report.errors = errors;
    if (on) {
      assert.ok(report.heard_ms < 8000, `heard within seconds (${report.heard_ms} ms)`);
      assert.match(report.before_down, /is restarting · System update Usually back in about 2 min · 0:0\d/);
      assert.match(report.down_20s, /is restarting · System update Usually back in about 2 min · 0:[2-3]\d/);
      assert.equal(report.down_troubleshoot, 0);
      assert.match(report.back_in_chat, /Back after a restart \(system update, 1 min\)/);
      assert.doesNotMatch(report.back, /Back/, 'one line, in the chat, not also in the top pill');
      assert.match(report.back_in_chat_10s, /Back after a restart/, 'still there a little later');
      assert.match(report.unplanned, /Can’t reach your server since \d{1,2}:\d\d( [AP]M)? · retrying/);
      assert.equal(report.unplanned_troubleshoot, 0);
    } else {
      assert.doesNotMatch(report.before_down, /restarting/);
      assert.match(report.down_20s, /Reconnecting|Can’t reach Wizard/);
      assert.doesNotMatch(report.back, /restart/);
      assert.equal(report.back_in_chat, '');
    }
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser.close();
    if (child) await stopService('SIGKILL');
    fs.rmSync(home, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(out, `report-${tag}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})().catch(async e => { console.error(e); if (child) child.kill('SIGKILL'); process.exit(1); });
