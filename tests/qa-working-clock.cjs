// wizard-os issue 1614: while an agent works, the open thread's live work row keeps a counting clock ("Working… 1m 05s"),
// a growing character count while the answer streams, and a clear "may be stuck" warning only after a few minutes with
// no new output. Real Agent Service + its Hermes fixture (a held run), the served shell, phone 412 px. The page clock is
// moved forward with Playwright's clock so the stall threshold is reached without waiting minutes.
// Usage: QA_AGENT_SERVICE=/path/to/wizard-agent-service [QA_SWITCH=on|off] [QA_OUT=dir] node tests/qa-working-clock.cjs
const path = require('node:path');
const UX = path.resolve(__dirname, '..');
const { chromium } = require(path.join(UX, 'tools/qa-playwright.cjs'));
const { pathToFileURL } = require('node:url');
const { mkdtempSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const SERVICE = process.env.QA_AGENT_SERVICE;
if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const ON = (process.env.QA_SWITCH || 'on') !== 'off';
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-working-clock'); mkdirSync(OUT, { recursive: true });
const root = mkdtempSync(path.join(tmpdir(), 'qa-working-clock-'));
const ownerProof = 'fixture-owner-proof-with-at-least-32-characters';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, JSON.stringify(d)); } };
(async () => {
  const fixtureModule = await import(pathToFileURL(path.join(SERVICE, 'server/fixture.mjs')).href);
  const serviceModule = await import(pathToFileURL(path.join(SERVICE, 'server/service.mjs')).href);
  const fixture = fixtureModule.createHermesFixture({ expectedKey: 'local-fixture-only' });
  const fa = await serviceModule.listen(fixture, '127.0.0.1', 0);
  const fixtureOrigin = `http://127.0.0.1:${fa.port}`;
  const app = serviceModule.createWizardServer({
    upstreamOrigin: fixtureOrigin, helmOrigin: fixtureOrigin, hermesKey: 'local-fixture-only', ownerProof, requireAccess: false,
    requireJoinedDelegationCapability: false, followThrough: false, uxDir: path.join(UX, 'web'),
    wizardOsHome: path.join(root, 'wizard-os'), settingsPath: path.join(root, 'settings.json'),
    runQueueStatePath: path.join(root, 'run-queue.sqlite3'), runQueuePollIntervalMs: 40,
    agentRuntime: { apply: async () => ({ ok: true }), start: async () => ({ ok: true }), stop: async () => ({ ok: true }) }, agentBasePort: 47860,
  });
  const aa = await serviceModule.listen(app, '127.0.0.1', 0);
  const origin = `http://127.0.0.1:${aa.port}`;
  const headers = { 'X-Wizard-Owner-Proof': ownerProof, 'Content-Type': 'application/json' };
  const thread = 'chat-recent';
  // No model lock on this thread: the fixture Hermes serves plain runs only (no model-locked chat route).
  delete fixture.fixture.sessions.find(s => s.id === thread).model;
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block', extraHTTPHeaders: headers });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.clock.install();
    await page.route('**/wizard-os-home/{data.js,summaries.js}', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '//\n' }));
    await page.addInitScript(on => { try {
      localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); localStorage.setItem('wos.welcome.v1', 'done'); localStorage.setItem('wos.onboarded', '1');
      if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/working-clock': true } }));
    } catch (_) {} }, ON);
    // The fixture's model list, plus one signed-in provider so the first-run Welcome stays closed.
    await page.route(/\/api\/model\/options/, r => r.fulfill({ json: { provider: 'fixture', model: 'fixture-capable', providers: [{ slug: 'fixture', name: 'Fixture', authenticated: true, models: ['fixture-fast', 'fixture-capable'] }] } }));
    // The fixture Hermes has no model-locked chat route: the send goes on as a plain run (the thread's saved route).
    await page.route(/\/wizard\/hermes\/v1\/runs(\?|$)/, r => { if (r.request().method() !== 'POST') return r.continue(); const b = JSON.parse(r.request().postData() || '{}'); delete b.model; delete b.provider; delete b.require_model_lock; return r.continue({ postData: JSON.stringify(b) }); });
    await page.route('**/wizard/v1/setup', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ first_run: false }) }));
    await page.goto(`${origin}/wizard-os-home/`, { waitUntil: 'domcontentloaded' });
    await page.clock.runFor(3000);
    await page.waitForFunction(id => window.__wos?.live?.ok && window.__wos.live.session(id), thread, { timeout: 30000 });
    // The fixture agent still has the default name, so the first-run Welcome asks for one: skip it like an owner would.
    for (let i = 0; i < 6; i++) {
      const skip = page.getByText(/^(Skip this step|Skip for now)$/).first();
      if (!(await skip.isVisible().catch(() => false))) break;
      await skip.click(); await page.clock.runFor(600);
    }
    await page.evaluate(() => window.__wos.goDesk(1, true)); await page.clock.runFor(800);
    await page.evaluate(id => window.__wos.openWizardThread(id), thread); await page.clock.runFor(1500);
    const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    ok(ON ? tweaks.split(' ').includes('wizard/working-clock') : !tweaks.includes('wizard/working-clock'), `switch ${ON ? 'on' : 'off'} on the page`, tweaks);
    // A held run (the fixture's "hold" scenario: a few steps, one sentence, then silence while the run stays open).
    await page.fill('.ch-thread .ch-compose textarea', 'Please hold while you write the long copy');
    await page.locator('.ch-thread .ch-compose .ch-send').first().click();
    const label = () => page.evaluate(() => { const d = document.querySelector('.ch-thread details.steps.live'); const l = d?.querySelector('.wk-l'); return d ? { text: l?.textContent || d.querySelector('summary')?.textContent || '', stalled: d.classList.contains('stalled'), clockShown: !!l && l.scrollWidth <= l.clientWidth + 1 } : null; });
    for (let i = 0; i < 40; i++) { await page.clock.runFor(250); await sleep(50); const l = await label(); if (l && /checked the details/i.test(await page.evaluate(() => document.querySelector('.ch-thread')?.textContent || ''))) break; }
    await page.clock.runFor(2000); await sleep(200);
    const first = await label();
    console.log('live row after the first words:', JSON.stringify(first));
    await page.screenshot({ path: path.join(OUT, `working-${ON ? 'on' : 'off'}-start.png`) });
    // 40 seconds of silence: the clock must keep counting without any new event.
    await page.clock.runFor(40000); await sleep(200);
    const later = await label();
    console.log('live row 40 s later:', JSON.stringify(later));
    if (ON) {
      ok(!!first && /(Working|Writing)… \d/.test(first.text), 'live row names Working/Writing with a clock', first);
      ok(!!first && /\d+ characters?/.test(first.text), 'streamed answer shows a character count', first);
      ok(!!later && later.text !== first.text, 'the clock moved with no new event', { first, later });
      ok(!!later && !later.stalled && !/stuck/i.test(later.text), 'no stall warning after 40 s', later);
      ok(!!first && first.clockShown && later.clockShown, 'the label fits on one line at 412 px', { first, later });
    } else {
      ok(!!later && !/…\s\d+m?\s?\d*s/.test(later.text) && !/characters|stuck/i.test(later.text), 'switch off: no clock, count or stall text', later);
    }
    await page.screenshot({ path: path.join(OUT, `working-${ON ? 'on' : 'off'}-40s.png`) });
    // Three more minutes of silence: a clear stall warning (switch on only).
    await page.clock.runFor(180000); await sleep(300);
    const stalled = await label();
    console.log('live row after 3m 40s of silence:', JSON.stringify(stalled));
    if (ON) ok(!!stalled && stalled.clockShown, 'the stall warning fits on one line at 412 px', stalled);
    if (ON) ok(!!stalled && stalled.stalled && /^No new output for 3m \d\ds · may be stuck$/.test(stalled.text), 'stall warning after 3 minutes with no output', stalled);
    else ok(!!stalled && !stalled.stalled && !/stuck/i.test(stalled.text), 'switch off: never a stall warning', stalled);
    await page.screenshot({ path: path.join(OUT, `working-${ON ? 'on' : 'off'}-stalled.png`) });
    // Leaving and reopening the thread replays the run's stream from its start: that is not new output (switch on).
    await page.evaluate(() => window.__wos.goDesk(1, true)); await page.clock.runFor(1500);
    await page.evaluate(id => window.__wos.openWizardThread(id), thread); await page.clock.runFor(3000); await sleep(300);
    const reopened = await label();
    console.log('live row after reopening the thread:', JSON.stringify(reopened));
    if (ON) ok(!!reopened && reopened.stalled && /^No new output for 3m \d\ds · may be stuck$/.test(reopened.text), 'reopening the thread keeps the stall warning', reopened);
    // New output (the agent starts its next step) clears the warning at the next transcript read.
    const pageNow = await page.evaluate(() => Date.now());
    fixture.fixture.messages.get(thread).push({ id: 'assistant-late-step', role: 'assistant', content: '', tool_calls: [{ call_id: 'late-step-1', function: { name: 'write_file', arguments: '{}' } }], created_at: new Date(pageNow).toISOString() });
    let back = null;
    for (let i = 0; i < 40; i++) { await page.clock.runFor(1000); await sleep(100); back = await label(); if (back && !back.stalled) break; }
    console.log('live row after new output:', JSON.stringify(back));
    if (ON) ok(!!back && !back.stalled && /(Working|Writing)… \d/.test(back.text), 'new output clears the stall warning', back);
    ok(!errors.length, 'no page errors', errors);
  } finally {
    await browser.close(); app.close?.(); fixture.close?.();
  }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

