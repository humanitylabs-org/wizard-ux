'use strict';
// Background chats in Inbox or Sent (humanitylabs-org/wizard-ux#3383, switch wizard/background-in-lists, off by default),
// the served shell on the real Agent Service with its Hermes fixture (QA_AGENT_SERVICE, a clone with npm ci and #3383).
// Each case starts with the switch off and one finished and one archived chat hidden by the old Send to inbox. Off: the
// hidden chat is in no list. The switch is turned on in the shell; then: the hidden chat is back once (the archived one
// stays archived), a new background task is in Sent with the working mark, its failure is in Inbox once, and (Smart inbox
// on, which keeps finished chats in Sent) Send to inbox is in a finished Sent chat's menu, never in Inbox's, moves it with
// Undo, starts no run, keeps it read, and holds after a reload. Cases: phone 390x844, AI apps 1440x900 and 900x800.
// Usage: QA_AGENT_SERVICE=<clone> [QA_OUT=dir] [QA_SHELLS=phone,wide,narrow] [QA_SMART=on,off] node tests/qa-background-in-lists.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url'), { tmpdir } = require('node:os');
const UX = path.resolve(__dirname, '..'), { chromium } = require('../tools/qa-playwright.cjs');
const SERVICE = process.env.QA_AGENT_SERVICE; if (!SERVICE) throw new Error('QA_AGENT_SERVICE is required');
const OUT = process.env.QA_OUT || path.join(tmpdir(), 'qa-background-in-lists'); fs.mkdirSync(OUT, { recursive: true });
const list = (v, d) => (process.env[v] || d).split(',');
const VIEW = { phone: [390, 844], wide: [1440, 900], narrow: [900, 800] }, SWITCH = 'wizard/background-in-lists';
const nap = ms => new Promise(r => setTimeout(r, ms));
const line = v => `[WIZARD_STATUS_V1]${JSON.stringify(v)}[/WIZARD_STATUS_V1]`;

async function run(browser, scene, shell, smart) {
  const phone = shell === 'phone', stem = `${shell}-smart-${smart}`, [width, height] = VIEW[shell];
  let look = null;
  const s = await scene('main', ({ root }) => { look = path.join(root, 'Pages', 'wizard-look'); fs.mkdirSync(look, { recursive: true });
    fs.writeFileSync(path.join(look, 'look.json'), JSON.stringify({ version: 1, skin: null, tweaks: { 'wizard/smart-inbox': { on: smart === 'on', at: Date.now() } } }));
    return { uxDir: path.join(UX, 'web'), canonicalSessionListing: true, canonicalSessionCacheMs: 0, fixtureHideHidden: true, agentInboxStatePath: path.join(root, 'agent-inbox.json'), pagesRoot: path.join(root, 'Pages'), pagesGitDir: path.join(root, 'pages-history.git'), pagesWatch: false }; });
  const api = async (p, body) => { const r = await fetch(s.origin() + p, { method: body ? 'POST' : 'GET', headers: { ...s.ownerHeaders, 'Content-Type': 'application/json', Connection: 'close' }, ...(body ? { body: JSON.stringify(body) } : {}) }); assert.ok(r.ok, `${p} ${r.status} ${await r.clone().text()}`); return r.json(); };
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', extraHTTPHeaders: s.ownerHeaders });
  try {
    const t = Math.floor(Date.now() / 1000) - 7200;
    const add = (id, title, said, status, dt, more = {}) => s.sessions.set(id, { id, title, source: 'wizard-mobile', created_at: t + dt, updated_at: t + dt + 30, last_active: t + dt + 30, ...more,
      messages: [{ id: id + '-u', role: 'user', timestamp: t + dt, content: said }, { id: id + '-a', role: 'assistant', timestamp: t + dt + 30, content: `${status.ask}\n\n${line(status)}` }] });
    s.sessions.delete('wizard_parity');
    add('c-hidden', 'Old trip plan', 'Plan the trip', { state: 'done', ask: 'The trip plan is ready.' }, 0);
    add('c-arch', 'Old tax form', 'Fill the form', { state: 'done', ask: 'The form is filled.' }, 60);
    add('c-done', 'Kitchen quote', 'Ask for a quote', { state: 'done', ask: 'The quote is filed.' }, 120);
    add('c-ask', 'Flights in March', 'Find flights', { state: 'needs_you', ask: 'Window or aisle?' }, 180);
    for (const id of s.sessions.keys()) await s.request(`/api/sessions/${id}/messages?order=latest&limit=5`);
    await api('/wizard/v1/agent-inbox/send', { thread_id: 'c-hidden', title: 'Old trip plan' }); await api('/wizard/v1/agent-inbox/send', { thread_id: 'c-arch', title: 'Old tax form' });
    s.sessions.get('c-arch').archived = true;
    await ctx.addInitScript(({ phone }) => { if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.voiceTipSeen': 'true', 'wos.welcome.v1': 'done', 'wos.onboarded': '1', 'wos.skin': 'nebula' })) localStorage.setItem(k, v); }, { phone });
    const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('framenavigated', f => { if (f === page.mainFrame()) errors.length = 0; });
    await page.route('**/wizard/v1/setup', r => r.fulfill({ json: { first_run: false } }));
    const open = async () => {
      await page.goto(`${s.origin()}/wizard-os-home/${phone ? '' : 'desktop.html'}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.WizLive?.ok && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 40000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(2500);
      if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.mouse.move(width / 2, height / 2);
      await page.locator('[data-chpill="sent"]:visible').first().waitFor({ timeout: 15000 });
    };
    const tab = async k => { await page.locator(`[data-chpill="${k}"]:visible`).first().click(); await nap(700); };
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.ch-list [data-chopen], .ch-list [data-chrunopen], .ch-list [data-chsentthread]')].filter(b => b.getClientRects().length).map(b => ({ id: b.dataset.chopen || b.dataset.chrunopen || b.dataset.chsentthread, mark: b.closest('.ch-row-wrap')?.querySelector('.ch-ib-mk')?.dataset.mark || '', unread: b.classList.contains('ch-ib-u'), text: b.innerText.replace(/\s+/g, ' ') })));
    const both = async () => { await tab('inbox'); const inbox = await rows(); await tab('sent'); return { inbox, sent: await rows() }; };
    const where = (b, id) => ['inbox', 'sent'].flatMap(k => b[k].filter(r => r.id === id).map(() => k)).join('+');
    const until = async (id, want, label) => { let b; for (let n = 0; n < 20; n++) { b = await both(); if (where(b, id) === want) return b; await nap(1000); } await page.screenshot({ path: path.join(OUT, `${stem}-failed.png`) }); assert.fail(`${stem} ${label}: ${id} is in "${where(b, id)}", want "${want}" ${JSON.stringify(b)}`); };
    const shot = n => page.screenshot({ path: path.join(OUT, `${stem}-${n}.png`) });
    const menu = async id => { await page.locator(`.ch-list [data-chopen="${id}"]:visible`).first().click({ button: 'right' }); await page.locator('.ch-sheet:visible').first().waitFor(); return page.locator('.ch-sheet:visible button').allInnerTexts(); };
    const shut = async () => { await page.keyboard.press('Escape'); await nap(400); };
    const home = smart === 'on' ? 'sent' : 'inbox';

    await open();
    let b = await both();
    assert.equal(where(b, 'c-hidden'), '', `${stem} off: a chat Send to inbox hid is in no list`); await tab(home); await shot('1-off');
    assert.equal(where(b, 'c-done'), home);
    await tab('inbox'); assert.ok((await menu('c-ask')).some(x => /Send to inbox/.test(x)), `${stem} off: Inbox's menu is as before`); await shut();

    await page.evaluate(id => window.WosExperience.toggle(id), SWITCH);
    b = await until('c-hidden', home, 'on: the chat hidden before is back, once, without searching'); await tab(home); await shot('2-back');
    assert.equal(where(b, 'c-arch'), '', `${stem}: an archived chat stays archived`); assert.equal(s.sessions.get('c-arch').archived, true); assert.equal(s.sessions.get('c-arch').hidden, false);
    assert.equal(where(b, 'c-ask'), 'inbox');

    // a background task: running in Sent with the working mark, then its failure in Inbox
    const said = await api('/wizard/v1/route', { text: 'note to self: compare ferry prices to Victoria', source: 'orb', accept_dump: true }), task = said.cmd.thread_id;
    b = await until(task, 'sent', 'a running background chat is in Sent'); assert.equal(b.sent.find(r => r.id === task).mark, 'working', `${stem}: with the working mark`); await shot('3-running-in-sent');
    const r = [...s.runs.values()].find(x => x.session_id === task); assert.ok(r, 'the task has a run');
    await page.locator(`.ch-list [data-chopen="${task}"]:visible`).first().click(); await nap(1200); await shot('4-running-open');
    await open();
    const out = `Which ferry: morning or evening?\n\n${line({ state: 'needs_you', ask: 'Morning or evening ferry?' })}`;
    s.sessions.get(task).messages.push({ id: 'ferry-a', role: 'assistant', timestamp: Date.now() / 1000, content: out }); Object.assign(r, { status: 'completed', updated_at: Date.now() / 1000, output: out });
    b = await until(task, 'inbox', 'a background chat that asks him is in Inbox, once'); assert.equal(b.inbox.find(x => x.id === task).mark, 'needs');

    if (smart === 'on') {
      await tab('inbox'); assert.ok(!(await menu('c-ask')).some(x => /Send to inbox/.test(x)), `${stem}: Inbox does not offer it`); await shut();
      const runs = s.runs.size, seen = b.sent.find(x => x.id === 'c-done').unread, messages = s.sessions.get('c-done').messages.length;
      const send = async () => { await tab('sent'); assert.ok((await menu('c-done')).some(x => /^\s*Send to inbox/.test(x)), `${stem}: a finished chat in Sent offers it`); await shot('5-sent-menu'); await page.locator('.ch-sheet:visible [data-rsinbox]').click(); await nap(500); };
      await send(); assert.equal((await rows()).some(x => x.id === 'c-done'), false, `${stem}: it leaves Sent at once`); await shot('6-undo');
      await page.locator('[data-chundo]:visible').click(); await until('c-done', 'sent', 'Undo puts it back');
      await send(); b = await until('c-done', 'inbox', 'Send to inbox puts it in Inbox, once'); await tab('inbox'); await shot('7-in-inbox');
      assert.equal(b.inbox.find(x => x.id === 'c-done').unread, seen, `${stem}: read stays read, unread stays unread`);
      assert.equal(s.runs.size, runs, `${stem}: no turn starts`); assert.equal(s.sessions.get('c-done').messages.length, messages); assert.notEqual(s.sessions.get('c-done').hidden, true);
    }
    await open(); b = await both();
    assert.deepEqual(['c-hidden', 'c-done', 'c-ask', task].map(id => where(b, id)), [home, 'inbox', 'inbox', 'inbox'], `${stem}: the same after a reload`); await tab('inbox'); await shot('8-reloaded');
    assert.deepEqual(errors, [], `${stem}: page errors`);
    console.log('PASS', stem);
  } catch (e) { process.exitCode = 1; console.log('FAIL', stem, e.message.slice(0, 1800)); try { await ctx.pages()[0]?.screenshot({ path: path.join(OUT, `${stem}-failed.png`) }); } catch (_) {} }
  finally { await ctx.close(); await s.close(); }
}
(async () => {
  const { scene } = await import(pathToFileURL(path.join(SERVICE, 'qa/agent-parity/fixture.mjs')).href), browser = await chromium.launch();
  for (const shell of list('QA_SHELLS', 'phone,wide,narrow')) for (const smart of list('QA_SMART', 'on,off')) await run(browser, scene, shell, smart);
  await browser.close(); process.exit(process.exitCode || 0);
})();
