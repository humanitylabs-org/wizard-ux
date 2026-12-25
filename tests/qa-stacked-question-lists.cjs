'use strict';
// Indented radio lists for stacked chat questions (humanitylabs-org/wizard-ux#3255, switch
// wizard/stacked-question-lists, off by default) in a real browser, on a disposable synthetic box (nothing real is
// read or written; the box answers POST /wizard/hermes/v1/runs like Hermes).
//   Phone, switch on: a reply with several ordinary questions draws those with three or more answers as radio lists
//   (question at the message's left edge, list 16 px in, circles and labels in columns, rows of 44 px or more,
//   separators from the label on), at 412, 320 px; picks, changing a pick, Send N of M, keyboard, the answered state;
//   pairs, recommended and app-action rows and a standalone question keep their buttons; routed agents' threads (host
//   profile, container, restricted) send their picks to their own agent.
//   Switch off, and the desktop shell with it on: buttons everywhere, as before.
// QA_CASES (phone-on,narrow-on,phone-off,desktop-on), QA_SKIN, QA_WEB, QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://stacked-question-lists.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'stacked-question-lists-evidence');
const SWITCH = 'wizard/stacked-question-lists', CASES = (process.env.QA_CASES || 'phone-on,narrow-on,phone-off,desktop-on').split(',');
const SKIN = process.env.QA_SKIN || 'nebula';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const GROUP = (group, ...b) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: b.map(([id, label, more]) => ({ id, label, ...more })) })}[/WIZARD_BUTTONS_V1]`;
const WHEN = GROUP('When should the workshop be', ['mar', 'Early March'], ['apr', 'Mid April'], ['may', 'Late May']);
const ROOM = GROUP('Room', ['garden', 'Garden room'], ['studio', 'The large studio upstairs with a balcony'], ['library', 'Library'], ['online', 'Online only']);
const TRIP = `Three questions before I plan it.\n\n**When should the workshop be?**\n${WHEN}\n\n**Which of the rooms that are free that week suits a group of about twelve people best?**\n${ROOM}\n\n**Send invites today?**\n${GROUP('Send invites today', ['yes', 'Yes'], ['no', 'No'])}`;
const MIXED = `**When should the workshop be?**\n${WHEN}\n\n**Which room?**\n${ROOM}\n\n**Ready to go?**\n${GROUP('Ready to go', ['later', 'Just chat for now'], ['go', 'Let’s start', { primary: true }], ['more', 'Ask me more'])}\n\n**Workout**\n${GROUP('Workout', ['done', 'Done', { action: { app: 'habits', tool: 'log', args: {} } }], ['skip', 'Skip', { action: { app: 'habits', tool: 'skip', args: {} } }], ['half', 'Half done', { action: { app: 'habits', tool: 'half', args: {} } }])}`;
const ONE = `**Which room?**\n${ROOM}`;
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const KINDS = ['host', 'container', 'restricted']; // routed agents, one of each kind
for (const id of KINDS) AGENTS.push({ ...AGENTS[0], id, label: 'QA ' + id, is_default: false });
const report = { origin, web, cases: [] };

function makeBox() {
  const t0 = now / 1000;
  const mk = (title, q, a, id, dt) => ({ agent: '', title, msgs: [{ id, role: 'user', content: q, timestamp: t0 - dt }, { id: id + 1, role: 'assistant', content: a, timestamp: t0 - dt + 10 }] });
  const threads = { 'qa-trip': mk('Workshop plan', 'Plan the workshop', TRIP, 501, 100), 'qa-mixed': mk('Mixed asks', 'What next?', MIXED, 601, 200), 'qa-one': mk('One question', 'Which room?', ONE, 701, 300) };
  KINDS.forEach((id, i) => { threads['qa-' + id] = { ...mk('Workshop ' + id, 'Plan it', `**When should the workshop be?**\n${WHEN}\n\n**Which room?**\n${ROOM}`, 801 + i * 10, 400 + i), agent: id }; });
  const runs = []; let nextId = 1000;
  const row = sid => { const t = threads[sid], last = t.msgs[t.msgs.length - 1], at = last.timestamp * 1000;
    return { id: sid, title: t.title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: last.timestamp, message_count: t.msgs.length, messageCount: t.msgs.length, archived: false, preview: String(last.content).slice(0, 80), ...(t.agent ? { agent: t.agent } : {}) }; };
  return { threads, runs, row,
    list: agent => Object.keys(threads).filter(sid => threads[sid].agent === (agent || '')).map(row),
    run(body, url) { const sid = body.session_id, t = threads[sid]; if (!t) return null; runs.push({ url, body, at: Date.now() });
      t.msgs.push({ id: ++nextId, role: 'user', content: body.input, timestamp: Date.now() / 1000 }); (t.runs ||= []).push('run_' + nextId); return 'run_' + nextId; },
    steer(sid, body, url) { const t = threads[sid]; runs.push({ url, body: { session_id: sid, ...body }, steer: true, at: Date.now() });
      t.msgs.push({ id: ++nextId, role: 'user', display_kind: 'steer', content: body.input ?? body.text ?? '', timestamp: Date.now() / 1000 }); } };
}

async function boot(browser, box, { shell, width, on }, entry) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ shell, skin, mix }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) if (localStorage.getItem(k) === null || k === 'wos.skin-tweaks.v1') localStorage.setItem(k, v);
  }, { shell, skin: SKIN, mix: on ? { [SWITCH]: true } : {} });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
    if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
      const body = q.postDataJSON() || {}, id = box.run(body, u.pathname + u.search);
      if (!id) return r.fulfill({ status: 404, json: { error: 'no such thread' } });
      return r.fulfill({ status: 202, json: { run_id: id, status: 'queued', user_message_id: null } });
    }
    const sm = /^\/wizard\/hermes\/v1\/runs\/([^/]+)\/steer$/.exec(p);
    if (sm && method === 'POST') { // a send while the last run still counts as working steers it (Hermes keeps it as a steer row)
      const body = q.postDataJSON() || {}, sid = Object.keys(box.threads).find(k => box.threads[k].runs?.includes(sm[1])) || 'qa-rb';
      box.steer(sid, body, u.pathname + u.search);
      return r.fulfill({ json: { accepted: true, run_id: sm[1] } });
    }
    const rm = /^\/wizard\/hermes\/v1\/runs\/([^/]+)$/.exec(p);
    if (rm && method === 'GET') return r.fulfill({ json: { run_id: rm[1], status: 'completed' } });
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } }); // a typed send's own bookkeeping
      entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: {} } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: box.list(u.searchParams.get('agent') || ''), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const sid = decodeURIComponent(m[1]), t = box.threads[sid];
      if (!t) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: t.msgs } : { session: box.row(sid) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}
async function openThread(page, phone, sid) {
  await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
  const row = page.locator(`.ch-list [data-chopen="${sid}"]`).filter({ visible: true }).first();
  for (let i = 0; i < 20 && !(await row.isVisible().catch(() => false)); i++) { const back = page.locator('.ch-back').filter({ visible: true }).first(); if (await back.isVisible().catch(() => false)) await back.click().catch(() => {}); await nap(300); }
  await row.click();
  await page.locator('.ch-thread .msg.a').filter({ visible: true }).first().waitFor({ timeout: 15000 });
  await nap(800);
}
const thread = page => page.locator('.ch-thread').filter({ visible: true }).first();
const groupBtn = (page, group, label) => page.locator(`.ch-thread .ch-rb[data-rb-group="${group}"] [data-rb]`).filter({ visible: true }).filter({ hasText: label }).first();
const picks = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ch-thread .ch-rb')].filter(n => n.getClientRects().length).map(n => [n.dataset.rbGroup,
  [...n.querySelectorAll('[data-rb]')].map(b => `${b.textContent.trim()}${b.matches('[aria-pressed="true"], [aria-checked="true"]') ? '*' : ''}${b.disabled ? '#' : ''}`).join('|')])));
const until = async (fn, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); await nap(150); } };
const tapsIn = input => JSON.parse(/\[WIZARD_TAPS_V1\](.*)\[\/WIZARD_TAPS_V1\]/.exec(input)[1]).taps.map(t => `${t.group}=${t.button}`);
// The visible rows of one group: its markup kind, geometry and colours.
const groupOf = (page, name) => page.evaluate(name => {
  const n = [...document.querySelectorAll('.ch-thread .ch-rb')].find(x => x.getClientRects().length && x.dataset.rbGroup === name); if (!n) return null;
  const box = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; }, css = e => getComputedStyle(e);
  const msg = n.closest('.msg').querySelector('.bub');
  return { cls: n.className, role: n.getAttribute('role'), name: n.getAttribute('aria-label'), caption: n.querySelector('.ch-rb-ask')?.textContent || '', box: box(n), prev: n.previousElementSibling && { ...box(n.previousElementSibling), text: n.previousElementSibling.textContent }, msg: box(msg),
    rows: [...n.querySelectorAll('[data-rb]')].map(b => { const d = b.querySelector('.ch-rb-dot'), l = b.querySelector('.ch-rb-lab');
      return { text: b.textContent, box: box(b), border: css(b).borderTopWidth, role: b.getAttribute('role'), checked: b.getAttribute('aria-checked'), pressed: b.getAttribute('aria-pressed'), tab: b.tabIndex, dis: b.disabled,
        ...(d ? { dot: box(d), ring: css(d).borderTopColor, lab: box(l), pad: css(l).paddingLeft, sep: css(l).borderTopWidth, line: parseFloat(css(l).lineHeight) } : {}) }; }) };
}, name);
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a} vs ${b}`);
function isList(g, name) {
  assert.ok(g, name + ' drawn'); assert.equal(g.role, 'radiogroup', name); assert.equal(g.name, name);
  g.rows.forEach((r, i) => {
    assert.equal(r.role, 'radio'); assert.equal(r.border, '0px', 'no outline round an answer');
    near(r.box.x, g.box.x + 16, name + ' list 16 px in'); near(r.dot.x, r.box.x, 'circles in one column'); near(r.lab.x, g.rows[0].lab.x, 'labels in one column');
    near(r.box.right, g.box.right, 'the normal right gutter'); assert.ok(r.box.h >= 44, 'row height ' + r.box.h); assert.ok(r.dot.w <= 20);
    assert.equal(r.sep, i ? '1px' : '0px', 'separator between rows, on the label');
  });
  assert.equal(g.rows.filter(r => r.tab === 0).length, 1, 'one Tab stop');
}
const isButtons = (g, name) => { assert.ok(g, name + ' drawn'); assert.equal(g.role, 'group'); assert.ok(!/ch-rb-list/.test(g.cls)); for (const r of g.rows) { assert.equal(r.role, null); assert.notEqual(r.pressed, null); assert.notEqual(r.border, '0px'); } };
const WHENQ = 'When should the workshop be', INV = 'Send invites today';

(async () => {
  const browser = await chromium.launch();
  try {
    for (const name of CASES) {
      const phone = !name.startsWith('desktop'), on = name.endsWith('-on'), width = name.startsWith('narrow') ? 320 : 412, lists = phone && on;
      const entry = { name, errors: [], refused: [] }; report.cases.push(entry);
      const box = makeBox(), shot = async (page, s) => page.screenshot({ path: path.join(out, `${name}-${SKIN}-${s}.png`) });
      let ctx;
      try {
        ctx = await boot(browser, box, { shell: phone ? 'phone' : 'desktop', width, on }, entry);
        const { page } = ctx, press = (g, l) => phone ? groupBtn(page, g, l).tap() : groupBtn(page, g, l).click();
        await openThread(page, phone, 'qa-trip');
        assert.equal(await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), SWITCH), on, 'the switch');
        await groupBtn(page, WHENQ, 'Early').evaluate(n => n.closest('.msg').scrollIntoView({ block: 'start' })); await nap(400);
        await shot(page, 'open');
        entry.open = { when: await groupOf(page, WHENQ), room: await groupOf(page, 'Room'), invites: await groupOf(page, INV) };
        isButtons(entry.open.invites, INV); // a short pair keeps its buttons
        for (const [g, n] of [[entry.open.when, WHENQ], [entry.open.room, 'Room']]) (lists ? isList : isButtons)(g, n);
        if (lists) {
          near(entry.open.when.prev.x, entry.open.when.box.x, 'the question on the message edge');
          assert.equal(entry.open.when.caption, '', 'the visible question is not repeated'); assert.equal(entry.open.room.caption, '');
          if (width === 320) { const w = entry.open.room.rows[1]; assert.ok(w.box.h > 60, 'the long answer wraps: ' + w.box.h); near(w.dot.y, entry.open.room.rows[0].dot.y - entry.open.room.rows[0].box.y + w.box.y, 'its circle by the first line'); }
        } else assert.equal(entry.open.when.caption, WHENQ);
        assert.ok(await page.evaluate(() => { const m = [...document.querySelectorAll('.ch-thread .msg.a')].find(x => x.getClientRects().length); return m.scrollWidth <= m.clientWidth + 1; }), 'no sideways overflow');
        // Pick, then change the pick: nothing is sent; one choice per group.
        if (lists) { const r = entry.open.room.rows[1].box; await page.evaluate(() => 0); const b = groupBtn(page, 'Room', 'studio'); await b.scrollIntoViewIfNeeded(); await b.tap({ position: { x: r.w - 6, y: r.h - 4 } }); } // the row's far corner
        else await press('Room', 'studio');
        await nap(300); assert.match((await picks(page)).Room, /studio upstairs with a balcony\*\|Library\|/);
        await press('Room', 'Library'); await nap(300);
        assert.equal((await picks(page)).Room.replace('✓ ', ''), 'Garden room|The large studio upstairs with a balcony|Library*|Online only');
        if (lists) { const g = await groupOf(page, 'Room'); entry.picked = g; assert.deepEqual(g.rows.map(r => r.checked), ['false', 'false', 'true', 'false']); assert.notEqual(g.rows[2].ring, g.rows[0].ring); assert.equal(g.rows[2].tab, 0); }
        assert.equal(await page.locator('.ch-thread [data-rb-send]').filter({ visible: true }).innerText(), 'Send 1 of 3');
        assert.equal(box.runs.length, 0, 'a pick sends nothing while questions are open'); await shot(page, 'picked');
        if (lists) { // keyboard: arrows move only, Space picks
          await groupBtn(page, WHENQ, 'Early').focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Late May'); assert.ok(!(await picks(page))[WHENQ].includes('*'), 'moving picks nothing');
          await shot(page, 'focus'); await page.keyboard.press('Space'); await nap(300);
          assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Late May', 'the focus stays on the pick');
        } else await press(WHENQ, 'Late');
        assert.match((await picks(page))[WHENQ], /Late May\*$/); assert.equal(box.runs.length, 0);
        await press(INV, 'Yes'); await until(() => box.runs.length >= 1, 8000, 'the form message'); await nap(1500);
        assert.equal(box.runs.length, 1); assert.deepEqual(tapsIn(box.runs[0].body.input).sort(), ['Room=library', 'Send invites today=yes', 'When should the workshop be=may']);
        assert.match(box.runs[0].body.input, /^Tapped Library · Room$/m);
        // The agent answers: the picks are locked and still shown.
        box.threads['qa-trip'].msgs.push({ id: 5000, role: 'assistant', content: 'All set.', timestamp: Date.now() / 1000 + 1 });
        await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await openThread(page, phone, 'qa-trip'); await until(async () => (await groupOf(page, 'Room'))?.rows[2].dis, 10000, 'locked rows');
        entry.answered = await groupOf(page, 'Room'); (lists ? isList : isButtons)(entry.answered, 'Room'); assert.ok(entry.answered.rows.every(r => r.dis));
        await groupBtn(page, 'Room', 'Library').evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300); await shot(page, 'answered');
        // Neighbours: recommended and app-action rows keep their buttons.
        await openThread(page, phone, 'qa-mixed');
        for (const n of [WHENQ, 'Room']) (lists ? isList : isButtons)(await groupOf(page, n), n);
        for (const n of ['Ready to go', 'Workout']) isButtons(await groupOf(page, n), n);
        await groupBtn(page, 'Workout', 'Done').evaluate(n => n.scrollIntoView({ block: 'end' })); await nap(300); await shot(page, 'mixed');
        // A standalone question keeps its buttons.
        await openThread(page, phone, 'qa-one'); isButtons(await groupOf(page, 'Room'), 'Room'); await shot(page, 'one');
        // Each routed agent's thread draws the same and sends its picks to its own agent; main names none.
        assert.ok(!('agent' in box.runs[0].body), 'the main agent');
        for (const id of KINDS) {
          await openThread(page, phone, 'qa-' + id); for (const n of [WHENQ, 'Room']) (lists ? isList : isButtons)(await groupOf(page, n), n);
          const before = box.runs.length; await press('Room', 'Garden'); await press(WHENQ, 'Mid'); await until(() => box.runs.length > before, 8000, id + ' run');
          const { body } = box.runs[before]; assert.equal(body.agent, id, 'its own agent'); assert.equal(body.session_id, 'qa-' + id); assert.deepEqual(tapsIn(body.input), ['Room=garden', 'When should the workshop be=apr']);
        }
        if (phone) { // the switch flips an open chat, both ways
          await openThread(page, phone, 'qa-mixed');
          for (const want of [!on, on]) { await page.evaluate(id => window.WosExperience.toggle(id), SWITCH); await until(async () => (await groupOf(page, 'Room')).role === (want ? 'radiogroup' : 'group'), 5000, 'the open chat follows the switch'); }
        }
        assert.deepEqual(entry.errors, []); assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), []);
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pg = ctx?.context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, name + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await ctx?.context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ skin: SKIN, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.name + ': ' + String(c.failure).split('\n').slice(0, 3).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
