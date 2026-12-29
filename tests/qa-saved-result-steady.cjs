'use strict';
// wizard-ux issue 3339 in a real browser (a bug, on for everyone): the saved-helper "Needs you" panel of an open chat
// (Continue, Dismiss) stays put, with Mark done and the reading place, while the list is read again and the
// saved-result check is slow, failed or unfinished. It goes when the box settles it: dismissed or continued (here or on
// another device), a newer message of the owner's; an answer asked before that never brings it back.
// Synthetic box only (its list is the real one's slim shape, which never names the result); writes stay in memory.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright [QA_CASES=desktop,narrow,classic,phone] [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-saved-result-steady.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://saved-result.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-saved-result-steady');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
const CASES = { desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 }, classic: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const SID = 'wizard_saved_one', RID = 'bg_' + 'a'.repeat(32), REASON = 'A helper finished after this chat closed';
const MESSAGES = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, role: i % 2 ? 'assistant' : 'user', timestamp: Date.now() / 1000 - 90000 + i, content: `Synthetic message ${i + 1}. ` + 'A few plain words to fill the line. '.repeat(i % 2 ? 14 : 2) }));

function fakeBox() {
  const at = Date.now() - 864e5;
  const box = { pending: true, listMs: 0, bgMs: 0, bg: 'complete', posts: [], reads: 0,
    row: { listVersion: 1, id: SID, session_id: SID, agent_id: 'hermes', title: 'Synthetic saved result', status: 'completed', archived: false, hidden: false, messageCount: 24, lastUserAt: iso(at), lastAssistantAt: iso(at + 1000),
      updatedAt: iso(at), activityAt: iso(at + 1000), startedAt: iso(at), runId: '', lastRunKey: 'qa-1', lastRunStatus: 'completed', preview: 'A synthetic reply', previewRole: 'assistant', attention: { state: 'done', ask: 'All sent', subject: '' }, model: '', provider: '', modelLockAt: 0 } };
  const result = () => ({ id: RID, agent_id: 'hermes', session_id: SID, completed_at: at / 1000 + 60, state: 'ready', reason: REASON, actions: ['continue', 'dismiss'] });
  box.answer = () => {
    if (box.bg === 'fail') return { status: 503, json: { error: 'unavailable' } };
    if (box.bg === 'empty-scan') return { json: { results: [], sessions: [], scan_complete: false, scanning: true, available: true } };
    if (box.bg === 'incomplete') return { json: { results: [], sessions: [], scan_complete: false, scanning: false, available: false } };
    const on = box.pending;
    return { json: { results: on ? [result()] : [], sessions: on ? [{ id: SID, title: box.row.title, source: 'api_server', last_active: at / 1000 + 1, message_count: 24, status: 'completed', wizard_background_result: result(), wizard_attention: { state: 'needs_you', ask: REASON } }] : [], scan_complete: true, scanning: false, available: true } };
  };
  return box;
}

async function open(browser, shell) {
  const phone = shell === 'phone', box = fakeBox(), errors = [];
  const other = { ...box.row, id: 'wizard_saved_two', session_id: 'wizard_saved_two', title: 'Synthetic second chat' };
  const ctx = await browser.newContext({ viewport: CASES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
    ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ phone, classic }) => {
    if (window !== top) return;
    const s = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': s, 'wux.shell': s, 'wos.desktop-view.v1': classic ? 'classic' : 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: classic ? { 'wizard/desktop-chats': true } : {}, views: phone || classic ? {} : { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { phone, classic: shell === 'classic' });
  let seen = { initializedAt: 1, threads: {} };
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      let body = null; try { body = q.postDataJSON(); } catch (_) {}
      if (p === '/wizard/thread-seen') { seen = body?.threads ? body : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
      if (p.startsWith('/wizard/background-results/')) {
        box.posts.push([p, body]); box.pending = false;
        if (p.endsWith('/dismiss')) return r.fulfill({ json: { ok: true, dismissed: 1, ids: [RID] } });
        box.row = { ...box.row, lastRunKey: 'qa-continue' };
        return r.fulfill({ status: 202, json: { status: 'queued' } });
      }
      if (method === 'PATCH' && body?.archived === true) { box.posts.push([p, body]); box.row = { ...box.row, archived: true }; }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Nebula' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/background-results') { const a = box.answer(); await nap(box.bgMs); box.reads++; return r.fulfill(a).catch(() => {}); }
    if (p === '/wizard/hermes/api/sessions') { const data = [box.row, other]; await nap(box.listMs); return r.fulfill({ json: { list_version: 1, window: 'archive-50', fields: u.searchParams.get('fields') || undefined, build: 'qa', data, has_more: false } }).catch(() => {}); }
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: { id: m[1], title: m[1] === SID ? box.row.title : other.title, message_count: 24, wizard_retry_input: '' } } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await nap(1500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  if (phone) { await page.evaluate(() => window.__wos.openSheet('inbox')); await nap(600); await page.locator(`[data-chopen="${SID}"]`).filter({ visible: true }).first().click(); }
  else await page.evaluate(id => window.__wux.openThread(id), SID);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-bg-result]')].some(n => n.getClientRects().length), null, { timeout: 15000 });
  await nap(1200);
  // What the owner sees, on every frame: the panel with its two buttons, the action beside Snooze, the message he reads.
  await page.evaluate(() => {
    const shown = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const one = q => [...document.querySelectorAll(q)].find(shown);
    window.qaSee = () => {
      const panel = one('[data-bg-result]'), msgs = [...document.querySelectorAll('.ch-msgs .msg')].filter(shown), last = msgs.at(-1), mid = msgs.find(n => n.textContent.includes('Synthetic message 12.'));
      const words = [...document.querySelectorAll('button')].filter(shown).map(b => b.textContent.trim());
      return { panel: !!panel, go: !!panel?.querySelector('[data-background-continue]:not(:disabled)'), no: !!panel?.querySelector('[data-background-dismiss]:not(:disabled)'), done: words.includes('Mark done'),
        line: !!one('.ch-needs-line'), last: last ? Math.round(last.getBoundingClientRect().bottom) : null, mid: mid ? Math.round(mid.getBoundingClientRect().top) : null };
    };
    window.qaWatch = () => { const log = window.qaLog = []; let on = true; const step = () => { if (!on) return; const s = JSON.stringify(window.qaSee()); if (log.at(-1) !== s) log.push(s); requestAnimationFrame(step); }; step(); window.qaStop = () => { on = false; return log.map(x => JSON.parse(x)); }; };
  });
  return { ctx, page, box, errors };
}

(async () => {
  const browser = await chromium.launch(), fails = [];
  const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fails.push(what); };
  try {
    for (const shell of (process.env.QA_CASES || 'desktop,narrow,classic,phone').split(',')) {
      const shot = (t, name) => t.page.screenshot({ path: path.join(out, `${shell}-${name}.png`) });
      const see = t => t.page.evaluate(() => window.qaSee());
      const refresh = (t, n = 1, gap = 250) => t.page.evaluate(async ([n, gap]) => { for (let i = 0; i < n; i++) { await window.WizLive.refresh(); await new Promise(r => setTimeout(r, gap)); } }, [n, gap]);
      const watch = async (t, fn) => { await t.page.evaluate(() => window.qaWatch()); await fn(); return t.page.evaluate(() => window.qaStop()); };
      // 1. Steady, at the end of the chat and in the middle of it.
      let t = await open(browser, shell);
      const start = await see(t); await shot(t, 'panel');
      check(start.panel && start.go && start.no, `${shell}: the panel shows with Continue and Dismiss (${JSON.stringify(start)})`);
      for (const [place, key] of [['end', 'last'], ['middle', 'mid']]) {
        if (place === 'middle') { await t.page.evaluate(() => [...document.querySelectorAll('.ch-msgs .msg')].filter(n => n.getClientRects().length && n.textContent.includes('Synthetic message 12.'))[0].scrollIntoView({ block: 'center' })); await nap(700); }
        for (const [name, set] of [['slow check', { bg: 'complete', bgMs: 700 }], ['failed check', { bg: 'fail', bgMs: 0 }], ['unfinished scan', { bg: 'empty-scan', bgMs: 0 }], ['incomplete answer', { bg: 'incomplete', bgMs: 60 }]]) {
          Object.assign(t.box, set); const was = await see(t);
          const log = await watch(t, async () => { await refresh(t, 4); await nap(900); });
          if (place === 'end') await shot(t, name.replace(/ /g, '-'));
          const bad = log.filter(s => !(s.panel && s.go && s.no && s.done === was.done && !s.line));
          check(was.panel && !bad.length, `${shell}, ${place}, ${name}: the panel, its buttons and Mark done stay (${bad.length} bad of ${log.length} states${bad[0] ? ' ' + JSON.stringify(bad[0]) : ''})`);
          const at = log.map(s => s[key]); check(Math.max(...at) - Math.min(...at) <= 1, `${shell}, ${place}, ${name}: the reading place holds (${[...new Set(at)].join(', ')})`);
          Object.assign(t.box, { bg: 'complete', bgMs: 0 }); await refresh(t); await nap(500);
        }
      }
      // 2. Settled on another device: a finished answer without it clears it, and an unfinished one after that keeps it gone.
      t.box.pending = false; await refresh(t); await nap(600);
      let s = await see(t); await shot(t, 'settled'); check(!s.panel && !s.line, `${shell}: dismissed on another device clears it (${JSON.stringify(s)})`);
      t.box.bg = 'empty-scan'; let log = await watch(t, () => refresh(t, 2)); check(!log.some(x => x.panel || x.line), `${shell}: and it stays gone`);
      check(!t.errors.length, `${shell}: no page errors (${t.errors.join('; ')})`); await t.ctx.close();
      // 3. A tap here, with a check and a list read asked before it landing after it.
      for (const [name, sel, post] of [['Dismiss', '[data-background-dismiss]', '/dismiss'], ['Continue', '[data-background-continue]', '/continue'], ['Mark done', 'button:has-text("Mark done")', '/dismiss'], ['Archive', '', '/dismiss']]) {
        t = await open(browser, shell); t.box.bgMs = 1500; t.box.listMs = 300;
        if (name === 'Mark done' && !(await see(t)).done) { console.log('--  ', `${shell}: no Mark done on this chat's face here`); await t.ctx.close(); continue; }
        await t.page.evaluate(() => { void window.WizLive.refresh(); }); await nap(60);
        if (sel) await t.page.locator(sel).filter({ visible: true }).first().click(); else await t.page.evaluate(id => window.WizLive.archive(id), SID);
        await t.page.waitForFunction(() => !window.qaSee().panel, null, { timeout: 6000 }).catch(() => {});
        log = await watch(t, async () => { await nap(1900); await refresh(t, 2); await nap(1700); });
        check(!log.some(x => x.panel || x.line), `${shell}: ${name} takes it away for good (${JSON.stringify(log.find(x => x.panel || x.line) || log[0])})`);
        check(t.box.posts.some(([p]) => p.endsWith(post)), `${shell}: ${name} tells the box (${JSON.stringify(t.box.posts)})`);
        await shot(t, name.replace(/ /g, '-').toLowerCase());
        check(!t.errors.length, `${shell} ${name}: no page errors (${t.errors.join('; ')})`); await t.ctx.close();
      }
      // 4. The owner wrote again (another device), while the box's own scan still names the old result; and a new run.
      for (const [name, patch] of [['a newer message', () => ({ lastUserAt: iso(Date.now()), lastAssistantAt: iso(Date.now() + 1) })], ['a new run', () => ({ status: 'running', runId: 'r1', attention: null })]]) {
        t = await open(browser, shell); t.box.row = { ...t.box.row, ...patch() };
        await refresh(t); await nap(500); s = await see(t); check(!s.panel, `${shell}: ${name} ends it`);
        t.box.bg = 'empty-scan'; await refresh(t, 2); s = await see(t); check(!s.panel, `${shell}: ${name}, it stays gone`); await t.ctx.close();
      }
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} FAILED` : 'all passed'); assert.equal(fails.length, 0);
})().catch(e => { console.error(e.message); process.exit(1); });
