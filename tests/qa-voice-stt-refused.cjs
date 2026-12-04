'use strict';
// Browser QA for wizard-ux issue 2435: a voice note whose transcription the box refuses the same way every time
// (502 {"error":"transcript_seam_unresolved"}) must end Not sent with the reason, keep its audio, offer Retry, stop
// uploading, and stay Not sent after a reload, while a gateway 502 with no answer (an Agent Service restart) keeps
// retrying. Real phone shell (412 px, Nebula), the real outbox, config.js and Settings › Unsent & retained, against a
// synthetic box. QA_EXPECT=broken: on main the take must still be Sending… (the checks fail there).
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-voice-stt-refused.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://voice-stt-refused.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'voice-stt-refused-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [{ id: 'qa-voice', title: 'Philosopher notes', status: 'completed', at: now - 36e5, preview: 'Noted.' }]
  .map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status, updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview }));
const BOOT = { bootstrap: 1, capabilities: { voice: true, files: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} };
const report = { web, broken, cases: [] };

async function run(browser, mode) {
  const entry = { mode, errors: [], stt: 0, runs: 0 }; report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
    });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) (entry.writes ||= []).push(method + ' ' + p);
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: BOOT });
      if (method === 'POST' && p === '/wizard/voice/transcribe') {
        entry.stt++;
        // refused: the box's voice service answers with a named error every time; restart: the gateway, no body.
        return mode === 'refused' ? r.fulfill({ status: 502, json: { error: 'transcript_seam_unresolved' } }) : r.fulfill({ status: 502, body: '' });
      }
      if (method === 'POST' && p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'wf_take', filename: 'wizard-voice.aac', mime: 'audio/aac', bytes: 9000 } } });
      if (method === 'POST' && p.startsWith('/wizard/hermes/v1/runs')) { entry.runs++; return r.fulfill({ status: 202, json: { run_id: 'wizardq_x', status: 'running' } }); }
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic ask', timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    const boot = async () => {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && window.WosOutbox && !window.WosWelcome?.active, null, { timeout: 30000 });
    };
    await boot();
    // An Orb voice note into this thread, sealed to its model like a real take.
    entry.id = await page.evaluate(async () => (await WosOutbox.enqueue({ kind: 'reply', sessionId: 'qa-voice', model: 'qa-model', provider: 'qa', source: 'orb',
      audio: new Blob([new Uint8Array(9000)], { type: 'audio/aac' }) })).id);
    // Each automatic try first rides out ~20 s of gateway 502s (config.js, #2429), then waits its backoff (2 s, 5 s,
    // 15 s …), in real time. Wait for 3 tries (refused) or 4 (restart: more than 3), then a further 20 s and an
    // 'online' event (what a phone coming back sends): a Not sent take must not upload again.
    const state = () => page.evaluate(id => { const it = WosOutbox.get(id); return it && { state: it.state, attempts: it.attempts, error: it.error, audio: !!it.audio, canRetry: WosOutbox.canRetry(it) }; }, entry.id);
    const want = mode === 'refused' ? 3 : 4;
    entry.t0 = Date.now();
    for (let i = 0; i < 600; i++) { const s = await state(); if (s.attempts >= want && s.state !== 'sending') break; await nap(250); }
    entry.secondsToEnd = Math.round((Date.now() - entry.t0) / 1000);
    entry.sttAtFail = entry.stt;
    await page.evaluate(() => dispatchEvent(new Event('online'))); await nap(20000);
    entry.item = await state();
    await page.evaluate(() => __wos.openWizardThread('qa-voice')); await nap(1500);
    const pill = page.locator(`[data-ob="${entry.id}"]`).filter({ visible: true }).first();
    entry.bubble = (await pill.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    await page.screenshot({ path: path.join(out, `${mode}-${broken ? 'before' : 'after'}-thread.png`) });
    if (mode === 'restart') {
      assert.ok(entry.item.attempts >= 4, `restart: ${entry.item.attempts} tries and counting`);
      assert.notEqual(entry.item.state, 'failed', 'a gateway 502 with no answer keeps retrying (#2429)');
      assert.ok(entry.stt > entry.sttAtFail, 'still uploading');
      entry.pass = true; return;
    }
    if (broken) { assert.notEqual(entry.item.state, 'failed', 'on main the refused take never ends'); entry.pass = true; return; }
    assert.equal(entry.item.state, 'failed');
    assert.equal(entry.item.audio, true, 'audio kept');
    assert.equal(entry.item.canRetry, true);
    assert.equal(entry.item.attempts, 3, 'three refused tries');
    assert.equal(entry.stt, entry.sttAtFail, 'no more uploads once Not sent');
    assert.match(entry.bubble, /Not sent · Couldn’t get its words \(transcript_seam_unresolved, 3 tries\)/);
    assert.doesNotMatch(entry.bubble, /words come when it sends|Sending…/);
    assert.match(entry.bubble, /Retry/);
    // Settings › Unsent & retained.
    await page.evaluate(() => __wos.openSettings('unsent')); await nap(1200);
    const row = page.locator(`[data-ubid="${entry.id}"]`).filter({ visible: true }).first(); await row.waitFor({ timeout: 10000 });
    entry.row = (await row.innerText()).replace(/\s+/g, ' ').trim();
    await row.scrollIntoViewIfNeeded(); await nap(300);
    await page.screenshot({ path: path.join(out, `refused-after-unsent.png`) });
    assert.match(entry.row, /Not sent · Couldn’t get its words \(transcript_seam_unresolved/);
    for (const b of ['Retry', 'Play audio', 'Delete']) assert.ok(entry.row.includes(b), `row offers ${b}`);
    assert.doesNotMatch(entry.row, /Queued \/ sending/);
    // A reload never revives it.
    await boot();
    await page.evaluate(() => dispatchEvent(new Event('online'))); await nap(5000);
    entry.afterReload = await page.evaluate(id => WosOutbox.get(id)?.state, entry.id);
    assert.equal(entry.afterReload, 'failed'); assert.equal(entry.stt, entry.sttAtFail, 'no upload after a reload');
    // Retry is one attempt.
    await page.evaluate(() => __wos.openSettings('unsent')); await nap(1200);
    await page.locator(`[data-ubid="${entry.id}"] [data-ub="retry"]`).filter({ visible: true }).first().click();
    for (let i = 0; i < 200; i++) { const s = await state(); if (s.attempts === 4 && s.state === 'failed') break; await nap(250); }
    const sttAtRetry = entry.stt;
    await page.evaluate(() => dispatchEvent(new Event('online'))); await nap(5000);
    const s = await state(); entry.afterRetry = s.state;
    assert.equal(s.attempts, 4, 'one Retry, one more try'); assert.equal(entry.afterRetry, 'failed', 'the same refusal ends Not sent at once');
    assert.equal(entry.stt, sttAtRetry, 'and no upload after it');
    assert.equal(entry.runs, 0);
    assert.deepEqual(entry.errors, []);
    entry.pass = true;
  } catch (e) { entry.failure = String(e.stack || e); } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { await Promise.all([run(browser, 'refused'), run(browser, 'restart')]); } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.map(c => ({ writes: [...new Set(c.writes)], errors: c.errors, mode: c.mode, pass: !!c.pass, stt: c.stt, item: c.item, bubble: c.bubble, row: c.row, afterReload: c.afterReload, afterRetry: c.afterRetry, secondsToEnd: c.secondsToEnd })), failed: failed.map(c => c.mode + ': ' + String(c.failure).split('\n').slice(0, 4).join(' | ')) }, null, 1));
  if (failed.length) process.exitCode = 1;
})();
