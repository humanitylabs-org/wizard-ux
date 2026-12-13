'use strict';
// Long-task done note (humanitylabs-org/wizard-ux#2866, switch wizard/long-task-done-note) on the real phone and desktop
// shells, a fake box, no network. For each shell and skin (QA_SKINS, default nebula,obsidian-light) with the switch on:
//  1. a chat that finishes a 4-minute completed run while the owner is on the Inbox shows "<title> is done · Open" at
//     the bottom, clear of the header (Inbox title, search, filter) and above the tab bar / composer, opaque; tapping
//     it opens that chat;
//  2. the same chat finishing again while it is the open chat shows nothing;
//  3. two chats finishing a minute apart show two notes in turn, each opening its own chat (no hourly limit);
//  4. interrupted and failed runs show nothing; no "min of work handled" / "Keep on wizarding" text anywhere;
//  5. routed agents' threads (host-profile, container, restricted) get the same note, and Open opens them in their route.
// QA_SWITCH=off checks the switch off keeps today's top note. Shots go to QA_OUT.
// Usage: QA_PLAYWRIGHT=<module> [QA_CHROMIUM=path] [QA_OUT=dir] [QA_SHELLS=desktop,phone] node tests/qa-long-task-done-note.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS, ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://done-note-2866.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'done-note-2866');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const SHELLS = (process.env.QA_SHELLS || 'desktop,phone').split(',').filter(Boolean);
const SWITCH = process.env.QA_SWITCH !== 'off', ID = 'wizard/long-task-done-note';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 2, archived: false, preview: 'Hello', ...over });
const running = (id, title) => row(id, title, { status: 'running', wizard_run_id: 'r' + id.slice(-4), wizard_last_run_status: 'running', updated_at: iso(Date.now()) });
const ROUTED = [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']];
const AGENTS = [{ id: 'hermes', label: 'Merlin', harness: 'hermes', is_default: true, status: 'running' }, ...ROUTED.map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running' }))];
const LONG = 'Thai learning app spec with a very long title that keeps going past what fits on one line of the note';

async function run(browser, shell, skin) {
  const entry = { shell, skin, errors: [], shots: [] };
  const box = { sessions: [row(MEET, 'Meet Wizard', { message_count: 4 }), row('wizard_q1_aaaaaaaaaaaa', 'Plan the Lisbon trip')], routed: Object.fromEntries(ROUTED.map(([a]) => [a, []])) };
  const listOf = id => { for (const [a, l] of Object.entries(box.routed)) if (l.some(x => x.id === id)) return l; return box.sessions; };
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: 'block' });
  await context.addInitScript(([skin, phone, on, id]) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const seed = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest' };
    if (phone) Object.assign(seed, { 'wos.shell': 'phone', 'wux.shell': 'phone' });
    if (on) seed['wos.skin-tweaks.v1'] = JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [id]: true } });
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, [skin, phone, SWITCH, ID]);
  const page = await context.newPage();
  await page.clock.install({ time: now });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': iso(now), 'tip-orb-v1': 1, 'tip-rail-v1': 1, 'tip-sent-v1': 1 }, spaces: [], pinnedChats: [] } });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
      if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { entries: [], records: [] } });
      const agent = u.searchParams.get('agent') || 'hermes', list = agent === 'hermes' ? box.sessions : box.routed[agent] || [];
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: list, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = list.find(x => x.id === decodeURIComponent(m[1])); return s ? r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Go', timestamp: now / 1000 - 300 }, { role: 'assistant', content: 'Done: ' + s.title, timestamp: now / 1000 - 10 }] } : { session: s } }) : r.fulfill({ status: 404, json: { error: 'missing' } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    page.on('pageerror', e => entry.errors.push(e.message));
    const tag = `${shell}-${skin}${SWITCH ? '' : '-off'}`;
    const shot = async n => { const f = path.join(out, `${tag}-${n}.png`); await page.screenshot({ path: f }); entry.shots.push(f); };
    const wait = async (fn, what, arg = null, ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await page.evaluate(fn, arg).catch(() => null); if (v) return v; await page.clock.runFor(1000); await nap(120); } await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error('timed out: ' + what); };
    const note = () => { const n = document.querySelector('.wfr-cele'); return n ? { text: n.textContent, done: n.classList.contains('wfr-done'), session: n.dataset.session || '' } : null; };
    const front = () => window.WizCore?.status?.front || '';
    const finish = async (id, status = 'completed') => { const s = listOf(id).find(x => x.id === id); Object.assign(s, { status, wizard_last_run_status: status, message_count: 3, updated_at: iso(Date.now() + 1) }); };
    const working = id => !!(window.WizLive?.session?.(id) && window.WizChatsListModel?.isRunWorking(window.WizLive.session(id)));
    const start = async (id, title, agent = '') => { const l = agent ? box.routed[agent] : listOf(id), i = l.findIndex(x => x.id === id), s = running(id, title); if (i >= 0) l[i] = s; else l.push(s); await wait(working, 'working ' + id, id); };
    const isFront = id => window.WizCore.status.front === id && id;
    const gone = async () => { await page.clock.runFor(9000); await nap(300); return page.evaluate(() => !document.querySelector('.wfr-cele')); };
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : ''));
    await page.waitForFunction(phone => (phone ? !!window.__wos : !!window.__wux) && !!window.WosFirstRun, phone, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    if (SWITCH) await wait(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), 'switch on', ID);
    if (phone) {
      // Open AI Chats from the bottom bar, as a person does: the Inbox.
      await page.getByText('AI Chats', { exact: true }).filter({ visible: true }).first().tap();
      await wait(() => [...document.querySelectorAll('.ch-list *')].some(n => !n.children.length && /Lisbon/.test(n.textContent) && n.getBoundingClientRect().top > 0 && n.getBoundingClientRect().bottom < innerHeight), 'phone Inbox rows');
    } else await page.mouse.move(700, 450);
    entry.frontAtStart = await page.evaluate(front);
    // 1. A 4-minute completed run, owner on the Inbox (not that chat)
    const A = 'wizard_r2_bbbbbbbbbbbb', B = 'wizard_r3_cccccccccccc', C = 'wizard_r4_dddddddddddd';
    await start(A, 'Sort my receipts');
    await page.clock.runFor(4 * 60e3);
    await finish(A);
    const n1 = await wait(note, 'note for ' + A);
    await nap(400); await shot('1-note');
    if (!SWITCH) {
      assert.match(n1.text, /Done: about [4-6] min of work handled for you\. Keep on wizarding\./, 'switch off: today\'s note');
      entry.top = await page.evaluate(() => document.querySelector('.wfr-cele').getBoundingClientRect().top);
      return entry;
    }
    assert.equal(n1.done, true); assert.equal(n1.session, A);
    assert.match(n1.text, /^Sort my receipts is done\s*Open\s*×$/, n1.text);
    // placement: under the header, above the bottom bar / composer, and opaque
    entry.geom = await page.evaluate(() => {
      const n = document.querySelector('.wfr-cele').getBoundingClientRect();
      const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth && r.right > 0 && getComputedStyle(e).visibility !== 'hidden' ? r : null; };
      const hit = (r, sel) => [...document.querySelectorAll(sel)].map(vis).filter(Boolean).filter(b => !(b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom)).length;
      const leaves = [...document.querySelectorAll('body *')].filter(e => !e.closest('.wfr-cele') && !e.children.length && /^(Inbox|Sent|Message Merlin)/.test(e.textContent.trim()) && vis(e));
      const header = [...document.querySelectorAll('body *')].filter(e => !e.closest('.wfr-cele') && vis(e) && vis(e).top < 140 && /^(BUTTON|H1|H2|H3|B|STRONG|SPAN)$/.test(e.tagName));
      return { note: { top: n.top, bottom: n.bottom, left: n.left, right: n.right, h: n.height }, vh: innerHeight,
        overHeader: header.filter(e => { const b = e.getBoundingClientRect(); return !(b.right <= n.left || b.left >= n.right || b.bottom <= n.top || b.top >= n.bottom); }).map(e => e.tagName + ':' + e.textContent.trim().slice(0, 20)),
        overBottom: leaves.filter(e => { const b = e.getBoundingClientRect(); return !(b.right <= n.left || b.left >= n.right || b.bottom <= n.top || b.top >= n.bottom); }).map(e => e.textContent.trim().slice(0, 20)),
        composerHits: hit(n, '.ch-compose, .ch-composer, [data-chpill]'),
        buttonsUnder: [...document.querySelectorAll('button, a, input, textarea')].filter(e => !e.closest('.wfr-cele') && vis(e) && document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, (vis(e).left + vis(e).right) / 2)), Math.min(innerHeight - 1, Math.max(0, (vis(e).top + vis(e).bottom) / 2))) !== null).filter(e => { const b = e.getBoundingClientRect(); return !(b.right <= n.left || b.left >= n.right || b.bottom <= n.top || b.top >= n.bottom); }).map(e => e.tagName + ':' + (e.textContent || e.placeholder || '').trim().slice(0, 20)), bg: getComputedStyle(document.querySelector('.wfr-cele')).backgroundColor };
    });
    assert.ok(entry.geom.note.top > entry.geom.vh / 2, 'in the bottom half: ' + JSON.stringify(entry.geom));
    assert.deepEqual(entry.geom.overHeader, [], 'clear of the header');
    assert.deepEqual(entry.geom.overBottom, [], 'clear of the tab bar and composer');
    assert.equal(entry.geom.composerHits, 0, 'clear of the composer and pills');
    assert.deepEqual(entry.geom.buttonsUnder, [], 'over no button or field');
    assert.match(entry.geom.bg, /^rgb\(|\/ 1\)$|^color\(srgb [\d. ]+\)$/, 'opaque fill: ' + entry.geom.bg);
    // tapping it opens that chat
    await page.locator('.wfr-cele .wfr-open')[phone ? 'tap' : 'click']();
    entry.opened = await wait(isFront, 'chat opened', A);
    assert.equal(await page.evaluate(() => !!document.querySelector('.wfr-cele')), false, 'note gone after opening');
    await nap(400); await shot('2-opened');
    // 2. The same chat finishing while it is the open chat: nothing
    await start(A, 'Sort my receipts'); await page.clock.runFor(4 * 60e3); await finish(A);
    await wait(id => !window.WizChatsListModel.isRunWorking(window.WizLive.session(id)), 'run over', A);
    assert.ok(await gone(), 'no note for the chat in front');
    // back to the list (phone: Back to the Inbox; desktop: another chat in front)
    if (phone) { await page.evaluate(() => history.back()); await wait(() => !window.WizCore.status.front || window.WizCore.status.front === '' , 'back to Inbox'); }
    else { await page.evaluate(id => window.__wux.openThread(id), 'wizard_q1_aaaaaaaaaaaa'); await wait(() => window.WizCore.status.front === 'wizard_q1_aaaaaaaaaaaa', 'other chat in front'); }
    // 3. Two chats a minute apart: two notes in turn, each opening its own chat
    await start(B, LONG); await start(C, 'Clean up my inbox');
    await page.clock.runFor(4 * 60e3);
    await finish(B);
    const n2 = await wait(note, 'note for ' + B); assert.equal(n2.session, B);
    assert.ok(n2.text.includes('\u2026 is done'), 'a long title is cut: ' + n2.text);
    entry.lines = await page.evaluate(() => { const s = document.querySelector('.wfr-open span'); return Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)); });
    assert.ok(entry.lines <= 2, 'one or two lines: ' + entry.lines);
    await nap(300); await shot('3-long-title');
    await page.clock.runFor(60e3);
    await finish(C);
    const noteFor = id => { const n = document.querySelector('.wfr-cele'); return n && n.dataset.session === id && n.textContent; };
    const n3 = await wait(noteFor, 'second note', C);
    assert.match(n3, /^Clean up my inbox is done/);
    await page.locator('.wfr-cele .wfr-open')[phone ? 'tap' : 'click']();
    await wait(isFront, 'second chat opened', C);
    if (phone) { await page.evaluate(() => history.back()); await wait(() => !window.WizCore.status.front, 'back to Inbox 2'); }
    else { await page.evaluate(id => window.__wux.openThread(id), 'wizard_q1_aaaaaaaaaaaa'); await wait(() => window.WizCore.status.front === 'wizard_q1_aaaaaaaaaaaa', 'other chat in front 2'); }
    // × only closes
    await start(B, 'Sort again'); await page.clock.runFor(4 * 60e3); await finish(B);
    await wait(note, 'note for the × check');
    await page.locator('.wfr-cele .wfr-x')[phone ? 'tap' : 'click']();
    await nap(300);
    assert.equal(await page.evaluate(() => !!document.querySelector('.wfr-cele')), false, '× closes it');
    assert.notEqual(await page.evaluate(front), B, '× opens nothing');
    // 4. Interrupted and failed runs: nothing
    await start(B, 'Sort again'); await start(C, 'Clean up my inbox');
    await page.clock.runFor(4 * 60e3);
    await finish(B, 'interrupted'); await finish(C, 'failed');
    await wait(ids => !ids.some(id => window.WizChatsListModel.isRunWorking(window.WizLive.session(id))), 'runs over', [B, C]);
    assert.ok(await gone(), 'no note for interrupted or failed work');
    assert.equal(await page.evaluate(() => /min of work handled|Keep on wizarding/.test(document.body.innerText)), false);
    // 5. Routed agents' threads: the same note, and Open opens the thread in its own route
    entry.routed = [];
    for (const [agent, label] of ROUTED) {
      const id = `wizard_${agent}_eeeeeeeeeeee`;
      await start(id, `${label} report`, agent); await page.clock.runFor(4 * 60e3); await finish(id);
      const t = await wait(noteFor, 'routed note ' + agent, id);
      assert.match(t, new RegExp(`^${label} report is done`));
      await page.locator('.wfr-cele .wfr-open')[phone ? 'tap' : 'click']();
      await wait(isFront, 'routed chat opened ' + agent, id);
      const shown = await wait(title => [...document.querySelectorAll('body *')].some(e => !e.children.length && e.textContent.trim() === title && e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top < 80), 'routed thread header ' + agent, `${label} report`);
      entry.routed.push({ agent, opened: !!shown, owner: await page.evaluate(id => window.WizLive.agentOf?.(id) || window.WizLive.session(id)?.agent || '', id) });
      // that routed chat finishing again while it is in front: nothing
      await start(id, `${label} report`, agent); await page.clock.runFor(4 * 60e3); await finish(id);
      await wait(id => !window.WizChatsListModel.isRunWorking(window.WizLive.session(id)), 'routed run over ' + agent, id);
      assert.ok(await gone(), 'no note for the routed chat in front: ' + agent);
      if (phone) { await page.evaluate(() => history.back()); await wait(() => !window.WizCore.status.front, 'back to Inbox ' + agent); }
      else { await page.evaluate(id => window.__wux.openThread(id), 'wizard_q1_aaaaaaaaaaaa'); await wait(isFront, 'other chat in front ' + agent, 'wizard_q1_aaaaaaaaaaaa'); }
    }
    for (const r of entry.routed) assert.equal(r.owner, r.agent, 'opened in its own route: ' + JSON.stringify(r));
    await shot('4-after-routed');
    return entry;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let code = 0;
  for (const shell of SHELLS) for (const skin of SKINS) {
    try { const e = await run(browser, shell, skin); console.log('PASS', shell, skin, JSON.stringify(e)); if (e.errors.length) { code = 1; console.log('page errors', e.errors); } }
    catch (e) { code = 1; console.log('FAIL', shell, skin, String(e.stack || e).slice(0, 1500)); }
  }
  await browser.close(); process.exit(code);
})();
