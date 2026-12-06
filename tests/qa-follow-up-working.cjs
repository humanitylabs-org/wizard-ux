// wizard-ux issue 2482: a chat whose turn ended `done` while an active same-thread follow-up (watcher) still owes the
// owner a result stays Working (Sent › Working spinner, the open thread's header), survives a reload, clears when the
// watcher stops, and shows Needs you (not Working) once it needs him. Real Agent Service + its Hermes fixture and real
// scheduler, the served shell, phone 412 px. Also with LATE=1 (the watcher made after the list loaded).
// Usage: QA_AGENT_SERVICE=/path/to/wizard-agent-service [QA_OUT=dir] node tests/qa-follow-up-working.cjs
const path = require('node:path');
const UX = path.resolve(__dirname, '..');
const { chromium } = require(path.join(UX, 'tools/qa-playwright.cjs'));
const { pathToFileURL } = require('node:url');
const { mkdtempSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const SERVICE = process.env.QA_AGENT_SERVICE;
if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-follow-up-working'); mkdirSync(OUT, { recursive: true });
const root = mkdtempSync(path.join(tmpdir(), 'qa-follow-up-working-'));
const ownerProof = 'fixture-owner-proof-with-at-least-32-characters';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, JSON.stringify(d)); } };
(async () => {
  process.env.WIZARD_SCHEDULER = '1';
  const fixtureModule = await import(pathToFileURL(path.join(SERVICE, 'server/fixture.mjs')).href);
  const serviceModule = await import(pathToFileURL(path.join(SERVICE, 'server/service.mjs')).href);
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
  const scheduler = app.scheduler;
  const thread = 'chat-recent';
  // The immediate turn ends: the agent promised a silent watcher and marked the turn done.
  const status = { state: 'done', ask: 'Started the build; a silent watcher reports back here', subject: 'Build' };
  const reply = `I started the build. A silent watcher will report back here when it finishes.\n\n[WIZARD_STATUS_V1]${JSON.stringify(status)}[/WIZARD_STATUS_V1]`;
  const now = new Date().toISOString();
  fixture.fixture.messages.get(thread).push({ id: 'm-watch-reply', role: 'assistant', content: reply, created_at: now });
  const sess = fixture.fixture.sessions.find(s => s.id === thread); sess.preview = reply; sess.updated_at = now;
  const mkWatch = () => scheduler.create({ name: 'Build result', kind: 'watch', when: { every: 10 }, prompt: 'Check the build.', thread, agent: 'main' });
  if (!process.env.LATE) mkWatch();
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, extraHTTPHeaders: headers });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/wizard-os-home/{data.js,summaries.js}', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '//\n' }));
    await page.addInitScript(() => { try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); localStorage.setItem('wos.welcome.v1', 'done'); localStorage.setItem('wos.onboarded', '1'); } catch (_) {} });
    await page.route('**/wizard/hermes/api/model/options', r => r.fulfill({ status: 503, body: '' }));
    await page.route('**/wizard/v1/setup', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ first_run: false }) }));
    await page.goto(`${origin}/wizard-os-home/`, { waitUntil: 'domcontentloaded' });
    if (process.env.LATE) {
      await page.waitForFunction(id => window.__wos?.live?.ok && window.__wos.live.session(id), thread, { timeout: 30000 });
      await sleep(1500); mkWatch(); console.log('watcher created after the list loaded');
      await page.evaluate(() => window.__wos.live.refresh());
    }
    await page.waitForFunction(id => window.__wos?.live?.ok && window.__wos.live.session(id)?.followUp?.active, thread, { timeout: 30000 });
    await page.evaluate(() => window.__wos.goDesk(1, true));
    await sleep(800);
    const probe = async () => page.evaluate(id => {
      const L = window.__wos.live, s = L.session(id), g = L.groups();
      const all = [...document.querySelectorAll(`[data-chopen="${CSS.escape(id)}"]`)];
      const rows = all.filter(el => el.offsetParent);
      const row = rows[0];
      const marks = el => el ? [...el.querySelectorAll('.ch-ib-mk [aria-label], .sti, .ch-sm [aria-label]')].map(e => e.getAttribute('aria-label') || e.className) : null;
      const head = document.querySelector('.ch-thread .ch-head');
      const tab = document.querySelector('[aria-selected="true"], .on[data-chtab], [data-toptab].on');
      return {
        status: s.status, attention: s.attention?.state, followUp: !!s.followUp?.active,
        listWorking: window.WizChatsListModel.isListWorking(s),
        group: g.working.some(x => x.id === id) ? 'working' : g.ready.some(x => x.id === id) ? 'ready' : g.needs.some(x => x.id === id) ? 'needs' : 'none',
        rowCount: rows.length, hiddenRows: all.length - rows.length, tab: tab?.textContent?.trim().slice(0, 40),
        rowSpin: !!row?.querySelector('.ch-spin, .sti.working .spin, .ch-sm-w'), rowMarks: marks(row),
        rowText: row?.innerText?.replace(/\s+/g, ' ').slice(0, 200),
        threadSti: head ? marks(head).concat([...head.querySelectorAll('.ch-head-mk [aria-label]')].map(e => e.getAttribute('aria-label'))) : null,
        threadSpin: !!head?.querySelector('.ch-head-mk .ch-spin'),
        acts: [...document.querySelectorAll('.ch-thread .ch-tacts [data-chact]')].map(b => b.dataset.chact),
      };
    }, thread);
    const say = async (name, v) => { console.log(name, JSON.stringify(v)); return v; };
    const back = async () => { await page.evaluate(() => document.querySelector('.ch-thread [data-chback]')?.click()); await sleep(500); };
    const tab = async k => { await page.evaluate(k => (document.querySelector(`[data-chpill="${k}"]`) || document.querySelector(`[data-chtab="${k}"]`))?.click(), k); await sleep(700); };
    const listCheck = async (label, shot) => {
      await back(); await tab('inbox');
      const inbox = await say(label + ' INBOX', await probe());
      if (shot) await page.screenshot({ path: path.join(OUT, shot + '-inbox.png') });
      await tab('sent');
      const sent = await say(label + ' SENT', await probe());
      if (shot) await page.screenshot({ path: path.join(OUT, shot + '-sent.png') });
      await tab('inbox');
      return { inbox, sent };
    };
    const a = await listCheck('ACTIVE', 'active');
    ok(a.inbox.listWorking && a.inbox.group === 'working', 'active watcher keeps the chat Working', a.inbox);
    ok(!a.inbox.rowCount, 'the chat does not sit in Inbox with no status', a.inbox);
    ok(a.sent.rowCount === 1 && a.sent.rowSpin && a.sent.rowMarks.length === 1 && a.sent.rowMarks[0] === 'Working', 'Sent row shows one Working spinner', a.sent);
    await page.evaluate(id => window.__wos.openWizardThread(id), thread); await sleep(1200);
    const th = await say('THREAD', await probe());
    await page.screenshot({ path: path.join(OUT, 'thread-active.png') });
    ok(th.threadSpin && th.threadSti.length === 1, 'open thread shows one Working mark', th);
    ok(th.acts.includes('stop_watch'), 'open thread offers Stop watching', th);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(id => window.__wos?.live?.ok && window.__wos.live.session(id)?.followUp?.active, thread, { timeout: 30000 });
    await sleep(800);
    const r = await listCheck('RELOAD');
    ok(r.sent.rowSpin && r.inbox.group === 'working', 'Working survives a reload', r);
    // The watcher stops (completes, fails or is stopped): Working clears.
    scheduler.stopFollowUps(thread, { agent: 'main' });
    await page.evaluate(() => window.__wos.live.refresh()); await sleep(1500);
    const st = await listCheck('STOPPED', 'stopped');
    ok(!st.inbox.listWorking && !st.inbox.rowSpin && !st.sent.rowSpin, 'stopping the watcher clears Working', st);
    await page.evaluate(id => window.__wos.openWizardThread(id), thread); await sleep(1200);
    const ths = await say('THREAD STOPPED', await probe());
    ok(!ths.threadSpin, 'open thread no longer shows Working after the watcher stops', ths);
    // A blocked result that needs him: Needs you, not Working.
    const ask = { state: 'needs_you', ask: 'The R2 upload failed: retry or keep local?', subject: 'Build' };
    const t2 = new Date().toISOString();
    fixture.fixture.messages.get(thread).push({ id: 'm-watch-blocked', role: 'assistant', content: `The upload is blocked.\n\n[WIZARD_STATUS_V1]${JSON.stringify(ask)}[/WIZARD_STATUS_V1]`, created_at: t2 });
    sess.preview = 'The upload is blocked.'; sess.updated_at = t2;
    // with a watcher still active, the needs you ask wins
    scheduler.create({ name: 'Build result 2', kind: 'watch', when: { every: 10 }, prompt: 'Check again.', thread, agent: 'main' });
    await page.evaluate(() => window.__wos.live.refresh()); await sleep(1500);
    const nb = await listCheck('NEEDS', 'needs');
    ok(nb.inbox.attention === 'needs_you' && nb.inbox.followUp && !nb.inbox.listWorking && nb.inbox.rowCount === 1 && !nb.inbox.rowSpin && nb.inbox.rowMarks.length === 1 && nb.inbox.rowMarks[0] === 'Needs you', 'a blocked result needing a decision shows Needs you (one mark), not Working', nb);
    await page.evaluate(id => window.__wos.openWizardThread(id), thread); await sleep(1200);
    const thn = await say('THREAD NEEDS', await probe());
    await page.screenshot({ path: path.join(OUT, 'thread-needs.png') });
    ok(!thn.threadSpin, 'open thread shows no Working spinner once it needs him', thn);
    ok(errors.length === 0, 'no page errors', errors);
  } finally { await browser.close(); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
