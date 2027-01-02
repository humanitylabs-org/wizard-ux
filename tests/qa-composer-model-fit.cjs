// The model name in the phone's message box is never cut off (humanitylabs-org/wizard-ux#3386). Real Agent Service and
// its Hermes fixture, the served shell. Widths 320, 360, 393 and 412 px, text size Default and Larger, a short, a
// middle ("GPT 6.3 Astra") and two long names, each: empty box with Record and Stop, a draft with Stop, the same two
// with Stop gone. In every state the whole name is drawn inside the message box, clear of the words, Attach, Record,
// Send and Stop, nothing runs off the screen, and a tap on it opens the model menu. A short name keeps its corner.
// Desktop too (QA_DESKTOP): 1440x900, 900x800 and 700x800 (a 340 px message box) in the AI apps view and 1440x900 in Desks, same names and states.
// Usage: QA_AGENT_SERVICE=/path/to/wizard-agent-service [QA_WEB=<other web>] [QA_EXPECT=broken] [QA_OUT=dir]
//   [QA_WIDTHS=393] [QA_SKINS=nebula] node tests/qa-composer-model-fit.cjs
// QA_EXPECT=broken (with QA_WEB of a tree before the fix): passes only when the middle name is cut at 393 px.
// The middle and long names also run in the chats of a host-profile, a container and a restricted agent (QA_AGENTS), whose
// thread the shell reads from that agent's own list (answered by a stand-in here: the fixture has only the main agent).
const path = require('node:path');
const UX = path.resolve(__dirname, '..');
const { chromium } = require(path.join(UX, 'tools/qa-playwright.cjs'));
const { pathToFileURL } = require('node:url');
const { mkdtempSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const SERVICE = process.env.QA_AGENT_SERVICE;
if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const WEB = process.env.QA_WEB || path.join(UX, 'web'), BROKEN = process.env.QA_EXPECT === 'broken';
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-composer-model-fit'); mkdirSync(OUT, { recursive: true });
const list = (v, d) => (process.env[v] ?? d).split(',').filter(Boolean);
const WIDTHS = list('QA_WIDTHS', '320,360,393,412').map(Number), SKINS = list('QA_SKINS', 'nebula'), SIZES = list('QA_SIZES', 'default,larger');
const DESKTOP = list('QA_DESKTOP', '1440x900-ai-apps,900x800-ai-apps,700x800-ai-apps,1440x900-classic');
// model id → the name the message box shows for it
const MODELS = { short: ['claude-opus-5-5', 'Opus'], middle: ['gpt-6.3-astra', 'GPT 6.3 Astra'], long: ['gpt-6.3-astra-extended-thinking-preview', 'GPT 6.3 Astra Extended Thinking Preview'], unbroken: ['nousresearchhermes405binstructreasoning', 'Nousresearchhermes405binstructreasoning'] };
const ROUTED = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }; // agent id → kind
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d = '') => { if (c) pass++; else { fail++; console.log('FAIL', n, JSON.stringify(d)); } };
const ownerProof = 'fixture-owner-proof-with-at-least-32-characters', MAIN = 'chat-recent';

// What a person sees of the name: its letters' own boxes against the label's visible box, the field and the buttons.
const probe = () => {
  const seen = n => !!n && n.getClientRects().length > 0, box = r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const form = [...document.querySelectorAll('.ch-thread .ch-compose')].find(f => seen(f.querySelector('textarea'))), field = form.querySelector('.ch-field'), ta = field.querySelector('textarea'), lab = field.querySelector('.ch-mlabel');
  const range = document.createRange(); range.selectNodeContents(lab);
  const row2 = form.querySelector('.ch-row2'), frame = field.getClientRects().length ? field : row2; // the AI apps view: the whole row is the box
  const words = [...range.getClientRects()].map(box), L = box(lab.getBoundingClientRect()), F = box(frame.getBoundingClientRect()), T = box(ta.getBoundingClientRect());
  const inside = (a, b) => a.l >= b.l - .5 && a.r <= b.r + .5 && a.t >= b.t - .5 && a.b <= b.b + .5;
  const meets = (a, b) => a.r > b.l + .5 && a.l < b.r - .5 && a.b > b.t + .5 && a.t < b.b - .5;
  const btns = [...form.querySelectorAll('.ch-row2 > button')].filter(seen);
  const cs = getComputedStyle(ta), m = document.createElement('span'); m.style.cssText = `position:fixed;visibility:hidden;white-space:nowrap;font:${cs.font};letter-spacing:${cs.letterSpacing}`; m.textContent = ta.value || ta.placeholder; document.body.append(m);
  const typed = { ...T, l: T.l + parseFloat(cs.paddingLeft), r: Math.min(T.r, T.l + parseFloat(cs.paddingLeft) + m.offsetWidth) }, wordsRoom = ta.value ? true : T.l + parseFloat(cs.paddingLeft) + m.offsetWidth <= T.r + 1; m.remove();
  const mid = document.elementFromPoint((L.l + L.r) / 2, (L.t + L.b) / 2);
  return {
    text: lab.textContent, whole: words.length > 0 && words.every(w => inside(w, L) && inside(w, F)) && lab.scrollWidth <= lab.clientWidth, lines: new Set(words.map(w => Math.round(w.t))).size,
    row: field.classList.contains('lab-row'), overWords: words.some(w => meets(w, typed)), overButtons: btns.filter(b => meets(box(b.getBoundingClientRect()), frame === field ? F : L)).map(b => b.className),
    offscreen: [...btns, frame].some(b => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }), tappable: !!mid && lab.contains(mid), stop: btns.some(b => b.matches('.ch-stop')),
    wordsRoom, buttons: btns.map(b => b.className), label: L, field: F, height: Math.round(F.b - F.t), placeholder: ta.placeholder,
  };
};

async function run(browser, fixtureModule, serviceModule, width, size, skin, kind, agent = '', desk = '') {
  const thread = agent ? 'qa-routed' : MAIN;
  const root = mkdtempSync(path.join(tmpdir(), 'qa-model-fit-')), [model, name] = MODELS[kind], provider = kind === 'short' ? 'anthropic' : 'openai-codex', [, dw, dh, view] = /^(\d+)x(\d+)-(.+)$/.exec(desk) || [], tag = desk ? `${desk}-${kind}` : `${width}-${size}-${skin}-${kind}${agent ? '-' + ROUTED[agent] : ''}`;
  const fixture = fixtureModule.createHermesFixture({ expectedKey: 'local-fixture-only' });
  const fixtureOrigin = `http://127.0.0.1:${(await serviceModule.listen(fixture, '127.0.0.1', 0)).port}`;
  const app = serviceModule.createWizardServer({
    upstreamOrigin: fixtureOrigin, helmOrigin: fixtureOrigin, hermesKey: 'local-fixture-only', ownerProof, requireAccess: false,
    requireJoinedDelegationCapability: false, followThrough: false, uxDir: WEB, wizardOsHome: path.join(root, 'wizard-os'), settingsPath: path.join(root, 'settings.json'),
    schedulerStatePath: path.join(root, 'schedules.sqlite3'), schedulerEnabled: true, schedulerIntervalMs: 3_600_000, schedulerTimezone: 'UTC', runQueueStatePath: path.join(root, 'run-queue.sqlite3'), runQueuePollIntervalMs: 40,
    agentRuntime: { apply: async () => ({ ok: true }), start: async () => ({ ok: true }), stop: async () => ({ ok: true }) }, agentBasePort: 47820,
  });
  const origin = `http://127.0.0.1:${(await serviceModule.listen(app, '127.0.0.1', 0)).port}`;
  const status = { state: 'done', ask: 'Started the build; a silent watcher reports back here', subject: 'Build' };
  const reply = `I started the build.\n\n[WIZARD_STATUS_V1]${JSON.stringify(status)}[/WIZARD_STATUS_V1]`, now = new Date().toISOString();
  fixture.fixture.messages.get(MAIN).push({ id: 'm-watch-reply', role: 'assistant', content: reply, created_at: now });
  const sess = fixture.fixture.sessions.find(s => s.id === MAIN); Object.assign(sess, { preview: reply, updated_at: now, model, provider });
  app.scheduler.create({ name: 'Build result', kind: 'watch', when: { every: 10 }, prompt: 'Check the build.', thread: MAIN, agent: 'main' }); // keeps the chat Working: Stop shows
  const ctx = await browser.newContext(desk ? { viewport: { width: +dw, height: +dh }, serviceWorkers: 'block', extraHTTPHeaders: { 'X-Wizard-Owner-Proof': ownerProof } } : { viewport: { width, height: width <= 320 ? 640 : 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block', extraHTTPHeaders: { 'X-Wizard-Owner-Proof': ownerProof } });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('framenavigated', f => { if (f === page.mainFrame()) errors.length = 0; }); // the shell's first start reloads itself once; the page it leaves half-loaded does not count
  await page.route('**/wizard-os-home/{data.js,summaries.js}', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '//\n' }));
  await page.addInitScript(({ skin, view }) => { if (window !== top) return; for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.voiceTipSeen': 'true', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.skin': skin, ...(view ? { 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view } : {}) })) localStorage.setItem(k, v); }, { skin, view });
  await page.route('**/wizard/hermes/api/model/options', r => r.fulfill({ json: { provider, model, providers: [{ slug: provider, authenticated: true, models: [model] }] } }));
  await page.route('**/wizard/v1/setup', r => r.fulfill({ json: { first_run: false } }));
  let running = true;
  if (agent) {
    const at = new Date().toISOString(), row = () => ({ id: thread, title: 'Routed plan', runtime: 'direct', agent, model, provider, status: running ? 'running' : 'completed', wizard_run_id: running ? 'run-routed' : '', updated_at: at, last_active: Date.parse(at) / 1000, message_count: 2, preview: 'Here is the plan.', tags: [] });
    await page.route('**/wizard/v1/agents', r => r.fulfill({ json: { agents: [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running' },
      { id: agent, label: 'Wizard', harness: 'hermes', kind: ROUTED[agent], privacy: 'standard', status: 'running', appearance: { glyph: 'b', hue: 40 }, model: { model, provider, allowed_models: [model] } }] } }));
    await page.route(u => u.pathname.startsWith('/wizard/hermes/api/sessions') && u.searchParams.get('agent') === agent, r => {
      const rest = new URL(r.request().url()).pathname.slice('/wizard/hermes/api/sessions'.length);
      return r.fulfill({ json: !rest ? { data: [row()], has_more: false } : rest.endsWith('/messages') ? { messages: [{ role: 'user', content: 'Plan it', timestamp: Date.parse(at) / 1000 - 60 }, { role: 'assistant', content: 'Here is the plan.', timestamp: Date.parse(at) / 1000 - 50 }] } : { session: row() } });
    });
  }
  await page.goto(`${origin}/wizard-os-home/${desk ? 'desktop.html' : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(({ id, agent }) => { const L = window.WizLive, s = L?.ok && L.session(id); return !!s && (agent ? s.agent === agent && L.agentOf(id) === agent : !!s.followUp?.active); }, { id: thread, agent }, { timeout: 30000 });
  await page.evaluate(() => window.WosModels.load?.()); await page.waitForFunction(() => window.WosModels?.ready, null, { timeout: 15000 });
  await page.evaluate(size => { window.WosSkin.setTextSize(size); window.__wos?.goDesk(1, true); }, size);
  await sleep(500); await page.evaluate(id => window.__wos ? window.__wos.openWizardThread(id) : window.__wux.openThread(id), thread);
  await page.locator('.ch-thread .ch-compose .ch-stop').filter({ visible: true }).first().waitFor(); await page.evaluate(() => document.fonts.ready); await sleep(700);
  const ta = page.locator('.ch-thread .ch-compose textarea').filter({ visible: true }).first(), lab = page.locator('.ch-thread .ch-compose .ch-mlabel').filter({ visible: true }).first();
  const look = async (state, stop) => {
    const p = await page.evaluate(probe), n = `${tag} ${state}`;
    await page.screenshot({ path: path.join(OUT, `${BROKEN ? 'before' : 'after'}-${tag}-${state}.png`) });
    if (process.env.QA_VERBOSE) console.log(n, JSON.stringify(p));
    if (BROKEN) { if (kind === 'middle' && width === 393 && state === 'empty-stop') ok(!p.whole, `${n}: the name is cut before the fix`, p); return; }
    ok(p.text === name, `${n}: the label is the whole name`, p); ok(p.stop === stop, `${n}: Stop ${stop ? 'shows' : 'is gone'}`, p);
    ok(p.whole, `${n}: every letter is inside the message box`, p); ok(!p.overWords, `${n}: clear of the words`, p);
    ok(!p.overButtons.length && !p.offscreen, `${n}: clear of Attach, Record, Send and Stop`, p); ok(p.tappable, `${n}: a tap lands on the name`, p);
    if (kind === 'short' && width >= 393 && size === 'default' && state.startsWith('empty')) ok(!p.row, `${n}: a short name keeps the corner`, p);
    if (dw >= 900) ok(p.wordsRoom, `${n}: the placeholder is whole beside the name`, p);
    if (kind === 'long' && width === 320) ok(p.lines > 1, `${n}: too long for one line, it wraps`, p);
    if (kind === 'middle') ok(dw < 900 ? p.lines <= 2 : p.lines === 1, `${n}: one line (two in the narrowest desktop window)`, p);
    await (desk ? lab.click() : lab.tap()); await sleep(350);
    ok(await page.evaluate(() => [...document.querySelectorAll('.ch-mpop .ch-sheet-b')].some(b => { const r = b.getBoundingClientRect(); return r.height > 60 && r.left >= 0 && r.right <= innerWidth && r.top >= 0; })), `${n}: the tap opens the model menu`);
    await page.evaluate(() => [...document.querySelectorAll('.ch-mpop')].find(x => x.getClientRects().length)?.click()); await sleep(250);
    ok(await page.evaluate(() => ![...document.querySelectorAll('.ch-mpop .ch-sheet-b')].some(b => b.getClientRects().length)), `${n}: the menu closes`);
  };
  const type = async v => { await ta.fill(v); await sleep(350); };
  await look('empty-stop', true); await type('Also check the tests'); await look('draft-stop', true);
  if (!BROKEN) {
    await type(''); await look('emptied-stop', true);
    if (agent) { running = false; await page.evaluate(() => window.WizLive.refresh()); } else await page.click('.ch-thread .ch-compose .ch-stop'); // a routed reply ends by itself
    await page.waitForFunction(() => !document.querySelector('.ch-thread .ch-compose .ch-stop'), null, { timeout: 15000 }); await sleep(400);
    await look('empty', false); await type('Also check the tests\nand the docs'); await look('draft', false);
  }
  ok(!errors.length, `${tag}: no page errors`, errors);
  await ctx.close(); app.closeAllConnections?.(); app.close(); fixture.closeAllConnections?.(); fixture.close();
}
(async () => {
  process.env.WIZARD_SCHEDULER = '1';
  const fixtureModule = await import(pathToFileURL(path.join(SERVICE, 'server/fixture.mjs')).href), serviceModule = await import(pathToFileURL(path.join(SERVICE, 'server/service.mjs')).href);
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try { for (const w of WIDTHS) for (const z of SIZES) for (const s of SKINS) for (const k of list('QA_NAMES', Object.keys(MODELS).join(','))) await run(browser, fixtureModule, serviceModule, w, z, s, k);
    if (!BROKEN) for (const w of WIDTHS.filter(x => x === 320 || x === 393)) for (const z of SIZES) for (const a of list('QA_AGENTS', Object.keys(ROUTED).join(','))) for (const k of ['middle', 'long']) await run(browser, fixtureModule, serviceModule, w, z, SKINS[0], k, a);
    if (!BROKEN) for (const d of DESKTOP) for (const k of list('QA_NAMES', Object.keys(MODELS).join(','))) await run(browser, fixtureModule, serviceModule, 0, 'default', SKINS[0], k, '', d); }
  finally { await browser.close(); }
  console.log(`${pass} passed, ${fail} failed; pictures in ${OUT}`);
  process.exit(fail || !pass ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
