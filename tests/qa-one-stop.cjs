// One Stop button (wizard-os issue 1381, switch wizard/one-stop): in a running chat the red square in the message box is
// the only Stop. Real Agent Service + its Hermes fixture and real scheduler, the served shell, phone 412 px.
// A chat kept Working by a follow-up watcher: switch off shows the row's Stop pill (Stop watching) and no red square;
// switch on shows no Stop in the row, the red square in the box, and tapping it stops the watcher (Working clears).
// Usage: QA_AGENT_SERVICE=/path/to/wizard-agent-service [QA_OUT=dir] [QA_ONE_STOP=0|1] node tests/qa-one-stop.cjs
const path = require('node:path');
const UX = path.resolve(__dirname, '..');
const { chromium } = require(path.join(UX, 'tools/qa-playwright.cjs'));
const { pathToFileURL } = require('node:url');
const { mkdtempSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const SERVICE = process.env.QA_AGENT_SERVICE;
if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-one-stop'); mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, JSON.stringify(d)); } };
const ownerProof = 'fixture-owner-proof-with-at-least-32-characters';
async function run(on, browser, fixtureModule, serviceModule) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-one-stop-'));
  const fixture = fixtureModule.createHermesFixture({ expectedKey: 'local-fixture-only' });
  const fa = await serviceModule.listen(fixture, '127.0.0.1', 0);
  const fixtureOrigin = `http://127.0.0.1:${fa.port}`;
  const app = serviceModule.createWizardServer({
    upstreamOrigin: fixtureOrigin, helmOrigin: fixtureOrigin, hermesKey: 'local-fixture-only', ownerProof, requireAccess: false,
    requireJoinedDelegationCapability: false, followThrough: false, uxDir: path.join(UX, 'web'),
    wizardOsHome: path.join(root, 'wizard-os'), settingsPath: path.join(root, 'settings.json'),
    schedulerStatePath: path.join(root, 'schedules.sqlite3'), schedulerEnabled: true, schedulerIntervalMs: 3_600_000, schedulerTimezone: 'UTC',
    runQueueStatePath: path.join(root, 'run-queue.sqlite3'), runQueuePollIntervalMs: 40,
    agentRuntime: { apply: async () => ({ ok: true }), start: async () => ({ ok: true }), stop: async () => ({ ok: true }) }, agentBasePort: 47820,
  });
  const aa = await serviceModule.listen(app, '127.0.0.1', 0);
  const origin = `http://127.0.0.1:${aa.port}`;
  const headers = { 'X-Wizard-Owner-Proof': ownerProof, 'Content-Type': 'application/json' };
  const thread = 'chat-recent';
  const status = { state: 'done', ask: 'Started the build; a silent watcher reports back here', subject: 'Build' };
  const reply = `I started the build. A silent watcher will report back here when it finishes.\n\n[WIZARD_STATUS_V1]${JSON.stringify(status)}[/WIZARD_STATUS_V1]`;
  const now = new Date().toISOString();
  fixture.fixture.messages.get(thread).push({ id: 'm-watch-reply', role: 'assistant', content: reply, created_at: now });
  const sess = fixture.fixture.sessions.find(s => s.id === thread); sess.preview = reply; sess.updated_at = now;
  app.scheduler.create({ name: 'Build result', kind: 'watch', when: { every: 10 }, prompt: 'Check the build.', thread, agent: 'main' });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, extraHTTPHeaders: headers });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/wizard-os-home/{data.js,summaries.js}', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '//\n' }));
  await page.addInitScript(on => { try {
    localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); localStorage.setItem('wos.welcome.v1', 'done'); localStorage.setItem('wos.onboarded', '1');
    if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/one-stop': true } }));
  } catch (_) {} }, on);
  await page.route('**/wizard/hermes/api/model/options', r => r.fulfill({ status: 503, body: '' }));
  await page.route('**/wizard/v1/setup', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ first_run: false }) }));
  await page.goto(`${origin}/wizard-os-home/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(id => window.__wos?.live?.ok && window.__wos.live.session(id)?.followUp?.active, thread, { timeout: 30000 });
  if (on) await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes('wizard/one-stop'), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => window.__wos.goDesk(1, true)); await sleep(800);
  await page.evaluate(id => window.__wos.openWizardThread(id), thread); await sleep(1500);
  const probe = () => page.evaluate(id => {
    const L = window.__wos.live, s = L.session(id), th = document.querySelector('.ch-thread');
    const red = th?.querySelector('.ch-compose [data-chstop]');
    return {
      tweaks: document.documentElement.dataset.tweaks || '', followUp: !!s?.followUp?.active, listWorking: !!window.WizChatsListModel.isListWorking(s),
      row: [...(th?.querySelectorAll('.ch-tacts button') || [])].map(b => b.innerText.trim() || b.getAttribute('aria-label')),
      rowStop: [...(th?.querySelectorAll('.ch-tacts [data-chact="stop_watch"]') || [])].length,
      red: !!red && !!red.offsetParent, redKind: red?.getAttribute('data-chstop') ?? null,
      stops: [...(th?.querySelectorAll('button') || [])].filter(b => b.offsetParent && /^stop/i.test((b.innerText || b.getAttribute('aria-label') || '').trim())).length,
    };
  }, thread);
  const a = await probe(); console.log(on ? 'ON' : 'OFF', JSON.stringify(a));
  await page.screenshot({ path: path.join(OUT, on ? 'one-stop-on.png' : 'one-stop-off.png') });
  if (!on) {
    ok(!a.tweaks.includes('wizard/one-stop'), 'off: the switch is off');
    ok(a.rowStop === 1 && !a.red, 'off: unchanged, the row keeps its Stop pill and the box has no red square', a);
  } else {
    ok(a.tweaks.includes('wizard/one-stop'), 'on: the switch is on', a.tweaks);
    ok(a.listWorking && a.rowStop === 0, 'on: the running chat\'s row has no Stop', a);
    ok(a.red && a.redKind === 'watch' && a.stops === 1, 'on: the red square is the one Stop on the screen', a);
    await page.click('.ch-thread .ch-compose [data-chstop]'); await sleep(1800);
    const b = await probe(); console.log('ON AFTER STOP', JSON.stringify(b));
    await page.screenshot({ path: path.join(OUT, 'one-stop-on-stopped.png') });
    ok(!b.followUp && !b.listWorking && !b.red, 'on: the red square stopped the watcher; the chat no longer runs', b);
  }
  ok(errors.length === 0, `${on ? 'on' : 'off'}: no page errors`, errors);
  await ctx.close();
}
(async () => {
  process.env.WIZARD_SCHEDULER = '1';
  const fixtureModule = await import(pathToFileURL(path.join(SERVICE, 'server/fixture.mjs')).href);
  const serviceModule = await import(pathToFileURL(path.join(SERVICE, 'server/service.mjs')).href);
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const which = process.env.QA_ONE_STOP;
    if (which !== '1') await run(false, browser, fixtureModule, serviceModule);
    if (which !== '0') await run(true, browser, fixtureModule, serviceModule);
  } finally { await browser.close(); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
