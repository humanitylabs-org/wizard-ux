'use strict';
// Browser QA for wizard-ux issue 2592: a voice note that waits because the box's voice engine is down (transcribe
// answers 502 transcription_failed, /wizard/voice/status answers 503 {ready:false}) said "Reconnecting… · Retry now ·
// Open Troubleshooter" under the note and on the Inbox card, while Wizard was reachable (/wizard/health ok,
// Troubleshooter not installed: /troubleshoot/api/ping 404). It must say "Waiting for voice · sends when it's ready",
// keep Retry now, offer no Troubleshooter, keep waiting (never Not sent), and send by itself once voice is ready.
// A plain network failure still reads as a connection problem. Real phone shell (412 px), real outbox, config.js,
// reach.js and voice-status.js, against a synthetic box. QA_EXPECT=broken: on main the checks fail.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-voice-wait-not-reconnecting.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://voice-wait-2592.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'voice-wait-evidence');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? 'before' : 'after';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [{ id: 'qa-voice', title: 'Philosopher notes', status: 'completed', at: now - 36e5, preview: 'Noted.' }]
  .map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status, updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview }));
const BOOT = { bootstrap: 1, capabilities: { voice: true, files: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} };
const report = { web, broken, cases: [] };
const flat = s => String(s || '').replace(/\s+/g, ' ').trim();

async function run(browser, mode) {
  // voice: the voice engine is down, Wizard is up. network: the transcribe request never gets an answer.
  const entry = { mode, errors: [], stt: 0, runs: 0, voiceReady: false }; report.cases.push(entry);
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
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: BOOT });
      if (p === '/troubleshoot/api/ping') return r.fulfill({ status: 404, body: 'Not found' }); // not installed
      if (p === '/wizard/health') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/voice/status' && mode === 'network' && !entry.voiceReady) return r.abort('connectionreset');
      if (p === '/wizard/voice/status') return entry.voiceReady ? r.fulfill({ json: { ready: true, provider: 'local', name: 'Transcriber', model: 'whisper' } })
        : r.fulfill({ status: 503, json: { ready: false, provider: '', name: 'Voice unavailable' } });
      if (method === 'POST' && p === '/wizard/voice/transcribe') {
        entry.stt++;
        if (entry.voiceReady) return r.fulfill({ json: { text: 'Hello from the voice note', ms: 5, model: 'whisper' } });
        return mode === 'voice' ? r.fulfill({ status: 502, json: { error: 'transcription_failed' } }) : r.abort('connectionreset');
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
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosOutbox && window.WizConfig && !window.WosWelcome?.active, null, { timeout: 30000 });
    // config.js rides out ~20 s of gateway 502s per try (#2429); 2 s keeps this run short and changes nothing else.
    await page.evaluate(() => { WizConfig.TRANSCRIBE_RETRY_MS = 2000; });
    entry.id = await page.evaluate(async () => (await WosOutbox.enqueue({ kind: 'reply', sessionId: 'qa-voice', model: 'qa-model', provider: 'qa', source: 'orb',
      audio: new Blob([new Uint8Array(9000)], { type: 'audio/aac' }) })).id);
    const state = () => page.evaluate(id => { const it = WosOutbox.get(id); return it && { state: it.state, attempts: it.attempts, error: it.error, waitingFor: it.waitingFor || '' }; }, entry.id);
    // Four tries: one more than the three a box's named refusal gets before Not sent (#2435).
    // On main the voice note ends Not sent after its third try (#2435); its Before shot is the first wait.
    const want = broken && mode === 'voice' ? 1 : 4;
    for (let i = 0; i < 480; i++) { const s = await state(); if (s && s.attempts >= want && s.state !== 'sending') break; await nap(250); }
    entry.item = await state();
    await page.evaluate(() => __wos.openWizardThread('qa-voice')); await nap(2500);
    const bubble = page.locator(`[data-ob="${entry.id}"]`).filter({ visible: true }).first();
    entry.bubble = flat(await bubble.innerText().catch(() => ''));
    entry.bubbleTroubleshoot = await bubble.locator('[data-chtroubleshoot]').count().catch(() => -1);
    entry.threadText = flat(await page.locator('.ch-thread, [data-chats]').filter({ visible: true }).first().innerText().catch(() => ''));
    await page.screenshot({ path: path.join(out, `${mode}-${tag}-thread.png`) });
    await page.evaluate(() => __wos.onBack?.()); await nap(600);
    await page.evaluate(() => __wos.openSheet('inbox')); await nap(2500);
    const pill = page.locator('.ch-pill[data-sendpill]').filter({ visible: true }).first();
    entry.pill = flat(await pill.innerText().catch(() => ''));
    entry.pillTroubleshoot = await pill.locator('[data-chtroubleshoot]').count().catch(() => -1);
    await page.screenshot({ path: path.join(out, `${mode}-${tag}-inbox.png`) });
    if (mode === 'network') {
      assert.equal(entry.item.state, 'waiting', 'a dropped connection keeps the note waiting');
      assert.doesNotMatch(entry.bubble, /Waiting for voice/, 'a network failure is not a voice wait');
      assert.match(entry.bubble, /Reconnecting|Can’t reach Wizard|not sent · retrying/i);
      assert.doesNotMatch(entry.pill, /Waiting for voice/);
      entry.pass = true; return;
    }
    if (broken) { assert.match(entry.bubble + entry.pill, /Reconnecting…/, 'main words the voice wait as a connection problem'); entry.pass = true; return; }
    assert.equal(entry.item.state, 'waiting', 'a voice note never ends Not sent while voice is down');
    assert.equal(entry.item.waitingFor, 'voice');
    assert.match(entry.bubble, /Waiting for voice · sends when it’s ready/);
    assert.match(entry.bubble, /Retry now/);
    assert.doesNotMatch(entry.bubble, /Reconnecting|words come when it sends|Troubleshooter/);
    assert.equal(entry.bubbleTroubleshoot, 0, 'no Troubleshooter button under the note');
    assert.doesNotMatch(entry.threadText, /Reconnecting|Waiting for Wizard/);
    assert.match(entry.pill, /Waiting for voice/);
    assert.doesNotMatch(entry.pill, /Reconnecting|Troubleshooter/);
    assert.equal(entry.pillTroubleshoot, 0, 'no Troubleshooter button on the Inbox card');
    // While voice says it isn't ready, later tries read the status and upload nothing (one try's uploads only).
    assert.ok(entry.stt <= 3, `${entry.stt} uploads in ${entry.item.attempts} tries`);
    await page.evaluate(() => __wos.openSettings('unsent')); await nap(1500);
    const row = page.locator(`[data-ubid="${entry.id}"]`).filter({ visible: true }).first();
    entry.row = flat(await row.innerText().catch(() => ''));
    await page.screenshot({ path: path.join(out, `${mode}-${tag}-unsent.png`) });
    assert.match(entry.row, /Waiting for voice/);
    assert.doesNotMatch(entry.row, /Reconnecting|Troubleshooter/);
    // Voice comes back: the note sends by itself (no tap).
    entry.voiceReady = true;
    for (let i = 0; i < 720; i++) { if (entry.runs) break; await nap(250); }
    entry.after = await state();
    assert.ok(entry.runs >= 1, 'the note sent by itself once voice was ready');
    assert.deepEqual(entry.errors, []);
    entry.pass = true;
  } catch (e) { entry.failure = String(e.stack || e); } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { await Promise.all([run(browser, 'voice'), run(browser, 'network')]); } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.cases.map(c => ({ mode: c.mode, pass: !!c.pass, stt: c.stt, runs: c.runs, item: c.item, after: c.after, bubble: c.bubble, pill: c.pill, row: c.row, bt: c.bubbleTroubleshoot, pt: c.pillTroubleshoot, errors: c.errors, failure: c.failure && c.failure.slice(0, 600) })), null, 1));
  if (report.cases.some(c => !c.pass)) process.exitCode = 1;
})();
