'use strict';
// wizard-os issue 1337: the phone Chats list said "Not up to date · last updated 2 min ago · Troubleshoot" far too often.
// Real phone shell in Chromium against a disposable synthetic transport (no owner API reads or writes) whose box answers
// the change number (GET /wizard/v1/changes, core/poll-clock.js), as every current box does. Four moments:
//   idle    the list is open, drawn again every second, and nothing changes for 150 s: no notice (the change number
//           says the list is current, though the box is read only every ~2 minutes).
//   blip    one list read fails, the next works: no notice (a single missed read is retried at once).
//   resume  the app sits in the background for over a minute and the first read on coming back fails: no notice.
//   stuck   Wizard stays unreachable: the notice does come ("Not up to date", Troubleshoot), and goes once it answers.
// QA_EXPECT=broken (a baseline web dir in QA_WEB) asserts the old behaviour instead: idle, blip and resume show it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://sync-calm.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'sync-calm-evidence');
const broken = process.env.QA_EXPECT === 'broken';
const IDLE_S = Number(process.env.QA_IDLE_S || 150), HIDDEN_S = Number(process.env.QA_HIDDEN_S || 65);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString();
const rows = () => [
  ['qa-ready', 'Synthetic ready', 'completed', 120e3], ['qa-ready-2', 'Synthetic second ready', 'completed', 300e3],
].map(([id, title, status, ago]) => ({ id, title, runtime: 'direct', status, updated_at: iso(now - ago), updatedAt: iso(now - ago), lastAssistantAt: iso(now - ago), message_count: 2, messageCount: 2, archived: false }));
const report = { web, expect: broken ? 'broken' : 'fixed', moments: {} };
(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  const net = { down: false, failNext: 0, reads: 0, fails: 0, refused: [] };
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.chats.layout.v1': 'status' })) localStorage.setItem(k, v);
      // The app going to the background and back, as the Android WebView reports it.
      window.__vis = 'visible';
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' });
      window.__setVis = v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')); };
    });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        net.refused.push({ method, path: p }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/hermes/api/sessions') {
        net.reads++;
        if (net.down || net.failNext > 0) { if (net.failNext > 0) net.failNext--; net.fails++; return r.abort('internetdisconnected'); }
        return r.fulfill({ json: { data: rows(), has_more: false } });
      }
      // The change number: nothing ever changes. A long poll answers after its wait (cut short so the test stays quick).
      if (p === '/wizard/v1/changes') {
        if (net.down) return r.abort('internetdisconnected');
        const wait = Math.min(Number(u.searchParams.get('wait') || 0), 30);
        if (wait) await new Promise(res => setTimeout(res, wait * 1000));
        return r.fulfill({ json: { rev: 'r1', parts: { sessions: '1', seen: '1', inbox: '1', schedules: '1', preferences: '1', workspaces: '1', agents: '1', channels: '1', restart: '1' } } }).catch(() => {});
      }
      if (net.down && (p.startsWith('/wizard/') || p.startsWith('/troubleshoot'))) return r.abort('internetdisconnected');
      if (p.startsWith('/troubleshoot')) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Troubleshooter</title>' });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, chatLayout: 'status' } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && !window.WosExperience?.state.busy);
    await page.evaluate(() => __wos.openSheet('inbox'));
    await page.locator('.ch-list:visible').first().waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !WizLive.loading && WizLive.at, null, { timeout: 15000 });
    await page.waitForFunction(() => window.WosPoll?.changes.live(), null, { timeout: 15000 });
    const bar = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); const s = L?.querySelector('.ch-sync'); return s ? s.innerText.replace(/\s+/g, ' ').trim() : ''; });
    // Watch the bar once a second for `secs`; returns every distinct text seen, and the first "Not up to date" time.
    async function watch(name, secs, until, repaint = false) {
      const seen = new Set(), t0 = Date.now(); let notUpAt = null;
      while (Date.now() - t0 < secs * 1000) {
        if (repaint) await page.evaluate(() => WizLive.emit()); // anything on screen changes (a timer, another app): Chats is drawn again
        const t = await bar(); if (t) seen.add(t);
        if (/Not up to date/.test(t) && notUpAt === null) { notUpAt = Math.round((Date.now() - t0) / 1000); await page.screenshot({ path: path.join(out, name + '-notice.png') }); }
        if (until && await until(t)) break;
        await page.waitForTimeout(1000);
      }
      return { texts: [...seen], notUpAt };
    }
    await page.screenshot({ path: path.join(out, 'start.png') });
    // idle: open and current, nothing changes on the box.
    report.moments.idle = await watch('idle', IDLE_S, null, true);
    await page.screenshot({ path: path.join(out, 'idle-end.png') });
    // blip: one read fails (a network switch), the next one works.
    net.failNext = 1; const f0 = net.fails;
    await page.evaluate(() => WizLive.refresh());
    report.moments.blip = await watch('blip', 12);
    report.moments.blip.failed = net.fails - f0; report.moments.blip.errorAfter = await page.evaluate(() => WizLive.statusFor('').error);
    // resume: in the background for over a minute, then the first read after waking fails.
    await page.evaluate(() => __setVis('hidden'));
    await page.waitForTimeout(HIDDEN_S * 1000);
    net.failNext = 1; const f1 = net.fails;
    await page.evaluate(() => __setVis('visible'));
    report.moments.resume = await watch('resume', 15);
    report.moments.resume.failed = net.fails - f1;
    await page.screenshot({ path: path.join(out, 'resume-end.png') });
    if (!broken) {
      // stuck: Wizard unreachable for good. The notice must still come, and clear once Wizard answers again.
      net.down = true;
      await page.evaluate(() => WizLive.refresh());
      report.moments.stuck = await watch('stuck', 75, t => /Not up to date/.test(t));
      report.moments.stuck.reads = net.fails;
      net.down = false;
      await page.evaluate(() => WizLive.refresh());
      report.moments.recovered = await watch('recovered', 20, t => !t);
      report.moments.recovered.bar = await bar();
    }
    report.errors = errors; report.refused = net.refused;
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 1));
    const m = report.moments;
    if (broken) {
      assert.ok([m.idle, m.blip, m.resume].some(x => x.notUpAt !== null), 'baseline: the notice shows for a list that is not stuck');
    } else {
      assert.equal(m.idle.notUpAt, null, 'idle: no notice while the change number says the list is current: ' + m.idle.texts);
      assert.ok(m.blip.failed >= 1, 'blip: a read really failed');
      assert.equal(m.blip.notUpAt, null, 'blip: one failed read shows no notice: ' + m.blip.texts);
      assert.equal(m.blip.errorAfter, '', 'blip: the retry read the list');
      assert.ok(m.resume.failed >= 1, 'resume: the first read after waking really failed');
      assert.equal(m.resume.notUpAt, null, 'resume: no notice after waking: ' + m.resume.texts);
      assert.ok(m.stuck.notUpAt !== null && m.stuck.notUpAt <= 70, 'stuck: the notice still comes when Wizard stays unreachable');
      assert.equal(m.recovered.bar, '', 'recovered: the notice goes once Wizard answers');
      assert.deepEqual(net.refused, [], 'no unexpected writes');
    }
  } finally { await context.close(); await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
