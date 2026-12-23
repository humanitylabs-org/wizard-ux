'use strict';
// Set a reminder opens a date and time picker (wizard-ux issue 3230, switch wizard/reminder-picker) in a real browser.
// A disposable synthetic box (nothing real is read or written) holds one thread whose reply asks "How would you like
// to follow up on the draft?" with the buttons [Add a task] [Set a reminder] for the ask "Review the draft". It answers
// the outbox's POST /wizard/hermes/v1/runs like Hermes and keeps POST /wizard/v1/schedules in memory.
// Shells: phone 412x915, desktop 1440x900 (AI apps and Classic) and a narrow desktop 900x800.
//   Switch on: the tap opens the picker in the chat (title, the ask as the reminder text, Later today and Tomorrow,
//     Date, Time, Time zone, Cancel, Set reminder) and sends nothing; a quick time fills the fields and schedules
//     nothing; Cancel closes it with no reply, no reminder and the buttons as they were; a past time says so and
//     schedules nothing; Set reminder at a future time makes exactly ONE reminder (kind remind, the ask as its text,
//     this thread, the chosen time) and the row shows the scheduled time; no reply, no Snooze, no archive; a second tap
//     makes no second reminder; Add a task still sends its tap as before; Snooze still opens its own sheet.
//   Switch off (QA_SWITCH=off) or QA_EXPECT=broken (QA_WEB=<origin/main web>): the tap sends "Tapped Set a reminder"
//     as today and no picker opens.
// Screens in QA_OUT: <shell>-<switch>-open.png, -set.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://reply-reminder-picker.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'reply-reminder-picker-evidence');
const SWITCH = process.env.QA_SWITCH || 'on', EXPECT = process.env.QA_EXPECT || 'fixed', SHELLS = (process.env.QA_SHELLS || 'phone,desktop,classic,narrow').split(',');
const ID = 'wizard/reminder-picker', SID = 'qa-remind', ZONE = process.env.QA_ZONE || 'America/Los_Angeles';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const GROUP = (group, ...b) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: b.map(([id, label]) => ({ id, label })) })}[/WIZARD_BUTTONS_V1]`;
const REPLY = `How would you like to follow up on the draft?\n${GROUP('Review the draft', ['task', 'Add a task'], ['remind', 'Set a reminder'])}`;
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const SIZES = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, classic: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const report = { origin, web, switch: SWITCH, expect: EXPECT, zone: ZONE, cases: [] };

function makeBox() {
  const t0 = now / 1000;
  const threads = { [SID]: { title: 'Draft follow-up', msgs: [{ id: 501, role: 'user', content: 'I finished the draft', timestamp: t0 - 120 }, { id: 502, role: 'assistant', content: REPLY, timestamp: t0 - 110 }] } };
  const runs = [], schedules = [], writes = []; let nextId = 1000;
  const row = sid => { const t = threads[sid], last = t.msgs[t.msgs.length - 1], at = last.timestamp * 1000;
    return { id: sid, title: t.title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: last.timestamp, message_count: t.msgs.length, messageCount: t.msgs.length, archived: false, preview: String(last.content).slice(0, 80) }; };
  return { threads, runs, schedules, writes, row, list: () => Object.keys(threads).map(row),
    run(body) { const t = threads[body.session_id]; if (!t) return null; runs.push(body); t.msgs.push({ id: ++nextId, role: 'user', content: body.input, timestamp: Date.now() / 1000 }); return 'run_' + nextId; } };
}

async function boot(browser, box, shell, entry) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: SIZES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', timezoneId: ZONE, ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ shell, on, id }) => {
    if (window !== top) return;
    const view = shell === 'classic' ? 'classic' : 'ai-apps', sh = shell === 'phone' ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': sh, 'wux.shell': sh, 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [id]: true } : {} }) })) if (localStorage.getItem(k) === null || k === 'wos.skin-tweaks.v1') localStorage.setItem(k, v);
  }, { shell, on: SWITCH === 'on', id: ID });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
    if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
      const id = box.run(q.postDataJSON() || {});
      return id ? r.fulfill({ status: 202, json: { run_id: id, status: 'queued', user_message_id: null } }) : r.fulfill({ status: 404, json: { error: 'no such thread' } });
    }
    if (/^\/wizard\/hermes\/v1\/runs\/[^/]+$/.test(p) && method === 'GET') return r.fulfill({ json: { status: 'completed' } });
    if (p === '/wizard/v1/schedules' && method === 'POST') {
      const b = q.postDataJSON() || {}, job = { id: 'job-' + (box.schedules.length + 1), ...b, createdAt: iso(Date.now()), nextRun: b.when?.once };
      box.schedules.push(job); return r.fulfill({ status: 201, json: job });
    }
    if (p === '/wizard/v1/schedules') return r.fulfill({ json: { schedules: box.schedules.filter(j => !u.searchParams.get('kind') || j.kind === u.searchParams.get('kind')) } });
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } });
      box.writes.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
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
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') ? [] : box.list(), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const t = box.threads[decodeURIComponent(m[1])];
      if (!t) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: t.msgs } : { session: box.row(decodeURIComponent(m[1])) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}
async function openThread(page, phone) {
  await page.evaluate(phone => phone ? __wos.openSheet('inbox') : (window.__wux?.openChatsList?.() ?? window.WizCore?.deeplink?.route?.(location.pathname + '?session=qa-remind')), phone);
  const row = page.locator(`.ch-list [data-chopen="${SID}"]`).filter({ visible: true }).first();
  if (await row.isVisible({ timeout: 8000 }).catch(() => false)) await row.click();
  await page.locator('.ch-thread .ch-rb[data-rb-group="Review the draft"]').filter({ visible: true }).first().waitFor({ timeout: 15000 });
  await nap(600);
}
const btn = (page, label) => page.locator('.ch-thread .ch-rb[data-rb-group="Review the draft"] [data-rb]').filter({ visible: true }).filter({ hasText: label }).first();
const picker = page => page.locator('.boom-remind').filter({ visible: true });
const rowState = page => page.evaluate(() => { const n = [...document.querySelectorAll('.ch-thread .ch-rb[data-rb-group="Review the draft"]')].find(x => x.getClientRects().length);
  return n ? { btns: [...n.querySelectorAll('[data-rb]')].map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|'), line: n.querySelector('.ch-rb-line')?.textContent.trim() || '' } : null; });
const until = async (fn, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); await nap(150); } };
// The wall date `n` days from today in ZONE, as the date input wants it.
const wallDate = n => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 86400e3));

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${SWITCH}${EXPECT === 'broken' ? '-main' : ''}`;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      const box = makeBox(); let ctx;
      try {
        ctx = await boot(browser, box, shell, entry); const { page } = ctx;
        await openThread(page, phone);
        entry.before = await rowState(page);
        assert.equal(entry.before.btns, 'Add a task|Set a reminder', 'the reply buttons: ' + JSON.stringify(entry.before));
        await btn(page, 'Set a reminder').click(); await nap(1200);
        entry.pickerOnTap = await picker(page).count();
        if (EXPECT === 'broken' || SWITCH === 'off') {
          await page.screenshot({ path: path.join(out, stem + '-tap.png') });
          await until(() => box.runs.length >= 1, 8000, 'the tap reply');
          entry.sent = box.runs.map(b => b.input.split('\n')[0]);
          assert.equal(entry.pickerOnTap, 0, 'no picker');
          assert.deepEqual(entry.sent, ['Tapped Set a reminder · Review the draft'], 'the tap goes to the agent as today');
          assert.equal(box.schedules.length, 0, 'no reminder');
          entry.pass = true; continue;
        }
        // 1. The picker opens in the chat; nothing is sent.
        assert.equal(entry.pickerOnTap, 1, 'the picker opens');
        entry.picker = await picker(page).evaluate(f => ({ text: f.innerText, date: f.querySelector('[name=date]')?.value, time: f.querySelector('[name=time]')?.value, zone: f.querySelector('[name=timezone]')?.value,
          rect: (r => ({ l: r.left, r: r.right, t: r.top, b: r.bottom }))(f.getBoundingClientRect()), vw: innerWidth, vh: innerHeight }));
        for (const w of ['Set a reminder', 'Review the draft', 'Later today', 'Tomorrow', 'Date', 'Time', 'Time zone', 'Cancel']) assert.ok(entry.picker.text.includes(w), `picker shows "${w}": ${entry.picker.text}`);
        assert.doesNotMatch(entry.picker.text, /Someday|Snooze|come back/i, 'a reminder, not a snooze');
        assert.equal(entry.picker.zone, ZONE, 'the local time zone by default');
        assert.ok(entry.picker.rect.l >= 0 && entry.picker.rect.r <= entry.picker.vw && entry.picker.rect.t >= 0 && entry.picker.rect.b <= entry.picker.vh, 'the picker fits the screen: ' + JSON.stringify(entry.picker.rect));
        await page.screenshot({ path: path.join(out, stem + '-open.png') });
        // 2. A quick time fills the fields and schedules nothing.
        await picker(page).locator('[data-boom-preset="tomorrow-am"]').click(); await nap(300);
        entry.quick = await picker(page).evaluate(f => ({ open: true, date: f.querySelector('[name=date]').value, time: f.querySelector('[name=time]').value }));
        assert.deepEqual(entry.quick, { open: true, date: wallDate(1), time: '09:00' }, 'Tomorrow fills the fields');
        assert.equal(await picker(page).count(), 1, 'still open after a quick time');
        // 3. Cancel: closed, nothing sent, nothing scheduled, the buttons as they were.
        await picker(page).getByRole('button', { name: 'Cancel', exact: true }).click(); await nap(1200);
        assert.equal(await picker(page).count(), 0, 'Cancel closes it');
        entry.afterCancel = await rowState(page);
        assert.deepEqual(entry.afterCancel, entry.before, 'the original choices unchanged');
        assert.equal(box.runs.length, 0, 'opening and cancelling send no chat reply'); assert.equal(box.schedules.length, 0, 'and create no reminder');
        // 4. A past time is refused.
        await btn(page, 'Set a reminder').click(); await picker(page).waitFor({ timeout: 5000 });
        await picker(page).locator('[name=date]').fill(wallDate(-1)); await picker(page).locator('[name=time]').fill('09:00');
        await picker(page).getByRole('button', { name: 'Set reminder', exact: true }).click(); await nap(600);
        entry.pastError = await picker(page).locator('.boom-error').innerText();
        assert.match(entry.pastError, /future/i, 'a past time says so'); assert.equal(box.schedules.length, 0, 'nothing scheduled for a past time');
        // 5. An exact future time: exactly one reminder, the time shown, no reply, no Snooze or archive.
        const date = wallDate(3);
        await picker(page).locator('[name=date]').fill(date); await picker(page).locator('[name=time]').fill('14:30');
        await picker(page).getByRole('button', { name: 'Set reminder', exact: true }).click();
        await until(async () => !(await picker(page).count()), 5000, 'picker closes');
        await until(async () => (await rowState(page))?.line, 5000, 'the scheduled time on the row');
        entry.set = await rowState(page); entry.schedules = box.schedules.map(({ kind, prompt, thread, timezone, when }) => ({ kind, prompt, thread, timezone, when }));
        assert.equal(box.schedules.length, 1, 'exactly one reminder');
        const job = box.schedules[0], want = new Date(new Date(`${date}T14:30:00Z`).getTime());
        assert.equal(job.kind, 'remind'); assert.equal(job.prompt, 'Review the draft', 'the reminder text from the original action'); assert.equal(job.thread, SID); assert.equal(job.timezone, ZONE);
        const wall = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(job.when.once));
        assert.equal(wall.replace(',', ''), `${date} 14:30`, 'the chosen local time: ' + job.when.once + ' ' + want.toISOString());
        assert.match(entry.set.line, /Reminder set/i); assert.match(entry.set.line, /14:30/, 'the row shows the scheduled time: ' + entry.set.line);
        await btn(page, 'Set a reminder').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(out, stem + '-set.png') });
        await nap(1500);
        assert.equal(box.runs.length, 0, 'confirming sends no chat reply');
        assert.deepEqual(box.writes, [], 'no Snooze, archive or other write: ' + box.writes.join(', '));
        entry.session = await page.evaluate(sid => { const s = window.WizLive?.session?.(sid); return s ? { archived: !!s.archived, deferred: !!s.deferred } : null; }, SID);
        assert.deepEqual(entry.session, { archived: false, deferred: false }, 'the chat is not archived or snoozed');
        // 6. A second tap makes no second reminder.
        await btn(page, 'Set a reminder').click(); await nap(800);
        if (await picker(page).count()) await picker(page).getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(box.schedules.length, 1, 'still one reminder');
        // 7. A reload keeps the scheduled time on the row.
        await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await openThread(page, phone);
        entry.reloaded = await rowState(page); assert.equal(entry.reloaded.line, entry.set.line, 'kept after a reload');
        // 8. Other reply buttons unchanged: Add a task sends its tap.
        await btn(page, 'Add a task').click();
        await until(() => box.runs.length >= 1, 8000, 'Add a task tap');
        entry.other = box.runs[0].input.split('\n')[0];
        assert.equal(entry.other, 'Tapped Add a task · Review the draft', 'Add a task sends as before');
        assert.equal(box.schedules.length, 1);
        // 9. Snooze unchanged: its own sheet with its own words.
        entry.snooze = await page.evaluate(sid => { window.WosBoomerang.open({ sessionId: sid, targetKind: 'thread', title: 'Draft follow-up' }); const t = document.querySelector('.boom-card')?.innerText || ''; const r = !!document.querySelector('.boom-remind'); window.WosBoomerang.close(); return { t, r }; }, SID);
        assert.match(entry.snooze.t, /When should this come back\?[\s\S]*Someday/, 'Snooze keeps its sheet'); assert.equal(entry.snooze.r, false);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.error = e.stack || String(e); try { await ctx?.page.screenshot({ path: path.join(out, stem + '-fail.png') }); } catch (_) {} }
      finally { await ctx?.context.close().catch(() => {}); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, `report-${SWITCH}${EXPECT === 'broken' ? '-main' : ''}.json`), JSON.stringify(report, null, 2));
  for (const c of report.cases) console.log(c.pass ? 'PASS' : 'FAIL', c.stem, c.pass ? '' : c.error?.split('\n').slice(0, 3).join(' | '));
  process.exitCode = report.cases.every(c => c.pass) ? 0 : 1;
})();
