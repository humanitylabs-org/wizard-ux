'use strict';
// Reply buttons work as one form (wizard-ux issue 2334, on for everyone) in a real browser, on a disposable synthetic box
// (nothing real is read or written; the box answers the outbox's POST /wizard/hermes/v1/runs like Hermes).
//   A reply with three button groups: a tap only selects. Nothing is sent while another group of that reply is open,
//   with no timer (QA_GAP_MS between picks, 30 s by default), a changed pick sends nothing, a reload keeps the unsent
//   picks, and the third pick sends ONE owner message carrying all three taps (the final pick per group).
//   A typed message while picks wait carries them, above the typed words, in the same message.
//   A one-group reply still sends on the tap frame.
// QA_EXPECT=broken (QA_WEB=<main>/web) records today's build: the first tap goes on its own about 1 s later.
// Phone 412x915 and desktop 1440x900 (Classic). Screens in QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://reply-buttons-form.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-buttons-form-evidence');
const SWITCH = 'on', EXPECT = process.env.QA_EXPECT || 'fixed', SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
const SKIN = process.env.QA_SKIN || 'nebula', GAP_MS = Number(process.env.QA_GAP_MS || 30000);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const GROUP = (group, ...b) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: b.map(([id, label]) => ({ id, label })) })}[/WIZARD_BUTTONS_V1]`;
const THREE = `Three things to decide.\n\n1. Desk layout\n${GROUP('Desk layout', ['grid', 'Grid'], ['list', 'List'])}\n2. Morning digest\n${GROUP('Morning digest', ['on', 'Keep it'], ['off', 'Turn it off'])}\n3. Dark map\n${GROUP('Dark map', ['yes', 'Yes'], ['no', 'No'])}`;
const TWO = `Two quick ones.\n${GROUP('Lunch', ['pizza', 'Pizza'], ['salad', 'Salad'])}\n${GROUP('Gym', ['am', 'Morning'], ['pm', 'Evening'])}`;
const ONE = `Just one.\n${GROUP('Ship it', ['go', 'Go'], ['wait', 'Wait'])}`;
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const report = { origin, web, expect: EXPECT, gapMs: GAP_MS, cases: [] };

function makeBox() {
  const t0 = now / 1000;
  const mk = (title, q, a, id, dt) => ({ agent: '', title, msgs: [{ id, role: 'user', content: q, timestamp: t0 - dt }, { id: id + 1, role: 'assistant', content: a, timestamp: t0 - dt + 10 }] });
  const threads = { 'qa-three': mk('Three asks', 'What needs deciding?', THREE, 501, 100), 'qa-typed': mk('Two asks', 'Plans?', TWO, 601, 200), 'qa-one': mk('One ask', 'Ready?', ONE, 701, 300) };
  const runs = []; let nextId = 1000;
  const row = sid => { const t = threads[sid], last = t.msgs[t.msgs.length - 1], at = last.timestamp * 1000;
    return { id: sid, title: t.title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: last.timestamp, message_count: t.msgs.length, messageCount: t.msgs.length, archived: false, preview: String(last.content).slice(0, 80) }; };
  return { threads, runs, row,
    list: agent => Object.keys(threads).filter(sid => threads[sid].agent === (agent || '')).map(row),
    run(body, url) { const sid = body.session_id, t = threads[sid]; if (!t) return null; runs.push({ url, body, at: Date.now() });
      t.msgs.push({ id: ++nextId, role: 'user', content: body.input, timestamp: Date.now() / 1000 }); (t.runs ||= []).push('run_' + nextId); return 'run_' + nextId; },
    steer(sid, body, url) { const t = threads[sid]; runs.push({ url, body: { session_id: sid, ...body }, steer: true, at: Date.now() });
      t.msgs.push({ id: ++nextId, role: 'user', display_kind: 'steer', content: body.input ?? body.text ?? '', timestamp: Date.now() / 1000 }); } };
}

async function boot(browser, box, shell, entry) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ shell, on, skin }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) if (localStorage.getItem(k) === null || k === 'wos.skin-tweaks.v1') localStorage.setItem(k, v);
    // When the tap happened and when its run left, in the page's own clock (issue 2149: tap-to-send time).
    window.__rbT = { taps: [], runs: [] };
    addEventListener('click', e => { if (e.target?.closest?.('.ch-rb [data-rb]')) __rbT.taps.push(performance.now()); }, true);
    window.__rbT.saves = [];
    let ob; Object.defineProperty(window, 'WosOutbox', { configurable: true, get: () => ob, set(v) { ob = v; const e0 = v?.enqueue; if (typeof e0 === 'function') v.enqueue = function (o) { if (/\[WIZARD_TAPS_V1\]/.test(String(o?.text || ''))) __rbT.saves.push(performance.now()); return e0.apply(this, arguments); }; } });
    const f0 = window.fetch; window.fetch = function (u, o) { if (/\/v1\/runs(\?|\/[^/]+\/steer|$)/.test(String(u?.url || u)) && String(o?.method || '').toUpperCase() === 'POST') __rbT.runs.push(performance.now()); return f0.apply(this, arguments); };
  }, { shell, on: SWITCH === 'on', skin: SKIN });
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
  [...n.querySelectorAll('[data-rb]')].map(b => `${b.textContent.trim()}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.disabled ? '#' : ''}`).join('|')])));
const until = async (fn, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); await nap(150); } };
const tapsIn = input => JSON.parse(/\[WIZARD_TAPS_V1\](.*)\[\/WIZARD_TAPS_V1\]/.exec(input)[1]).taps.map(t => `${t.group}=${t.button}`);
const reload = async (page, phone, sid) => {
  await page.reload();
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await openThread(page, phone, sid);
};

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}${EXPECT === 'broken' ? '-main' : ''}`;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      const box = makeBox();
      let ctx;
      try {
        ctx = await boot(browser, box, shell, entry);
        const { page } = ctx;
        // 1. Three groups: the first pick sends nothing, however long the owner thinks.
        await openThread(page, phone, 'qa-three');
        assert.deepEqual(await picks(page), { 'Desk layout': 'Grid|List', 'Morning digest': 'Keep it|Turn it off', 'Dark map': 'Yes|No' });
        await groupBtn(page, 'Desk layout', 'Grid').click();
        assert.equal((await picks(page))['Desk layout'], '✓ Grid*|List', 'the tap selects on its frame');
        await nap(GAP_MS);
        entry.afterFirst = { runs: box.runs.length, inputs: box.runs.map(r => r.body.input.split('\n')[0]), status: await page.evaluate(() => window.WizLive?.session?.('qa-three')?.status || '') };
        await groupBtn(page, 'Desk layout', 'Grid').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(out, stem + '-one-of-three.png') });
        if (EXPECT === 'broken') {
          assert.ok(entry.afterFirst.runs >= 1, 'today: the first tap went on its own: ' + JSON.stringify(entry.afterFirst));
          entry.pass = true; continue;
        }
        assert.equal(entry.afterFirst.runs, 0, `no owner message ${GAP_MS} ms after the first of three picks: ` + JSON.stringify(entry.afterFirst));
        assert.doesNotMatch(entry.afterFirst.status, /^(submitting|queued|running|working)$/, 'the thread is not under Working: ' + JSON.stringify(entry.afterFirst));
        entry.pendingLine = await page.locator('.ch-thread .ch-taps-pending').filter({ visible: true }).count();
        assert.equal(entry.pendingLine, 0, 'no "Sending…" tap line while nothing is sent');
        entry.waitNote = await page.locator('.ch-thread .ch-rb-wait').filter({ visible: true }).allInnerTexts();
        // 2. Changing the pick sends nothing.
        await groupBtn(page, 'Desk layout', 'List').click();
        assert.equal((await picks(page))['Desk layout'], 'Grid|✓ List*', 'the pick changed');
        await groupBtn(page, 'Morning digest', 'Turn it off').click();
        await nap(Math.min(GAP_MS, 5000));
        assert.equal(box.runs.length, 0, 'a changed pick and a second pick send nothing');
        // 3. Reload with two of three picked: still shown, still unsent.
        await reload(page, phone, 'qa-three');
        await until(async () => { const p = await picks(page); return p['Desk layout'] === 'Grid|✓ List*' && p['Morning digest'] === 'Keep it|✓ Turn it off*'; }, 15000, 'picks after reload');
        entry.afterReload = await picks(page);
        assert.equal(box.runs.length, 0, 'a reload sends nothing');
        await groupBtn(page, 'Morning digest', 'Turn it off').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(out, stem + '-two-of-three-reloaded.png') });
        // 4. The third pick sends all three as ONE owner message (final pick per group).
        await groupBtn(page, 'Dark map', 'Yes').click();
        await until(() => box.runs.length >= 1, 8000, 'the form message');
        await nap(2500);
        assert.equal(box.runs.length, 1, 'three picks, one owner message');
        entry.form = box.runs[0].body.input;
        assert.match(entry.form, /^Tapped List · Desk layout\nTapped Turn it off · Morning digest\nTapped Yes · Dark map\n\[WIZARD_TAPS_V1\]/);
        assert.deepEqual(tapsIn(entry.form), ['Desk layout=list', 'Morning digest=off', 'Dark map=yes']);
        await until(async () => /Tapped Yes · Dark map/.test(await thread(page).innerText()), 15000, 'tap line');
        await page.screenshot({ path: path.join(out, stem + '-sent.png') });
        // 5. Typing while a pick waits: one message, the picks above the words.
        await openThread(page, phone, 'qa-typed');
        await groupBtn(page, 'Lunch', 'Salad').click();
        await nap(2500); assert.equal(box.runs.length, 1, 'the typed thread pick waits');
        const ta = thread(page).locator('.ch-compose textarea').first();
        await ta.click(); await ta.fill('Also book the dentist');
        await thread(page).locator('.ch-compose .ch-send').first().click();
        await until(() => box.runs.length >= 2, 8000, 'the typed message');
        await nap(2000); assert.equal(box.runs.length, 2, 'one message for the pick and the words');
        entry.typed = box.runs[1].body.input;
        assert.match(entry.typed, /^Tapped Salad · Lunch\n\[WIZARD_TAPS_V1\].*\[\/WIZARD_TAPS_V1\]\n\nAlso book the dentist/);
        assert.deepEqual(tapsIn(entry.typed), ['Lunch=salad']);
        await until(async () => { const t = await thread(page).innerText(); return /Tapped Salad · Lunch/.test(t) && /Also book the dentist/.test(t); }, 15000, 'the typed message in the thread');
        assert.doesNotMatch(await thread(page).innerText(), /WIZARD_|"taps"/, 'no marker text');
        entry.typedShown = await page.evaluate(() => [...document.querySelectorAll('.ch-thread .msg.u, .ch-thread .ch-taps')].filter(n => n.getClientRects().length).map(n => n.innerText.trim().replace(/\s+/g, ' ').slice(0, 80)));
        await page.screenshot({ path: path.join(out, stem + '-typed.png') });
        // 6. A one-group reply still sends on the tap frame.
        await openThread(page, phone, 'qa-one');
        const t6 = Date.now();
        await groupBtn(page, 'Ship it', 'Go').click();
        await until(() => box.runs.length >= 3, 3000, 'the one-group tap');
        entry.oneMs = box.runs[2].at - t6;
        assert.ok(entry.oneMs < 1500, 'a one-group reply sends at once: ' + entry.oneMs);
        assert.match(box.runs[2].body.input, /^Tapped Go · Ship it\n/);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'no unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = ctx?.context.pages() || []; if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { entry.runs = box.runs.map(r => r.body.input); fs.writeFileSync(path.join(out, `report-${EXPECT}.json`), JSON.stringify(report, null, 2)); await ctx?.context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
