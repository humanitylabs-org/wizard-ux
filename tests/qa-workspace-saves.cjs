'use strict';
// wizard-os issue 1876: a phone sent PUT /wizard/v1/workspaces 21 times in a minute and the write guard paused it.
// The real phone and desktop shells on a synthetic box with one shared workspace store (nothing leaves the test).
//   triage: chats are opened and left again one after another for QA_SECS, as someone going through his inbox does.
//     The guard never trips, at most 13 saves a minute leave the device, and the box ends with what the device shows.
//   leave: a change made right after a save, then the page goes to the background: it is saved at once.
//   settle: with a second phone on the same box, both show the same desks afterwards and then stay quiet.
// QA_OUT=<dir> keeps report.json and screenshots. QA_CASES=phone,narrow,desktop, QA_SECS, QA_WEB=<web dir>.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const origin = 'https://workspace-saves.test', prefix = '/wizard-os-home/', root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web'));
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const SECS = Number(process.env.QA_SECS || 62), API = '/wizard/v1/workspaces';
const SIZES = { phone: [390, 844], narrow: [900, 800], desktop: [1440, 900] };
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), sec = Math.floor(now / 1000);
const ROWS = Array.from({ length: 12 }, (_, i) => { const at = new Date(now - (i + 1) * 60000).toISOString(); return { id: 'chat-' + i, title: 'Chat ' + i, runtime: 'direct', status: 'completed', updated_at: at, updatedAt: at, message_count: 2, messageCount: 2, archived: false, preview: 'Hi.' }; });
const report = { root, cases: [] };

// The Agent Service's workspace store: one revision, a stale baseRev is a 409 with the newest copy.
function workspaceBox() {
  const box = { rev: 0, state: { desks: [] }, waiters: new Set() };
  box.snap = () => ({ rev: box.rev, state: box.state, closed: [], device: '', at: '' });
  box.put = b => {
    if (b.baseRev !== box.rev) return 409;
    if (JSON.stringify(b.state) !== JSON.stringify(box.state)) { box.rev++; box.state = b.state; for (const w of [...box.waiters]) w(); }
    return 200;
  };
  box.wait = (since, secs) => box.rev > since || !secs ? null : new Promise(r => { const done = () => { clearTimeout(t); box.waiters.delete(done); r(); }; const t = setTimeout(done, secs * 1000); box.waiters.add(done); });
  return box;
}

async function device(browser, kind, box) {
  const phone = kind === 'phone', [width, height] = SIZES[kind], d = { kind, puts: [], reports: [], errors: [] };
  const c = d.context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
    ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 10 Build/BP2A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await c.routeWebSocket('**/*', ws => ws.close());
  await c.addInitScript(shell => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.stripSeeded': 'true' })) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, phone ? 'phone' : 'desktop');
  await c.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()); if (u.origin !== origin) return r.abort();
    if (u.pathname === API) {
      if (q.method() === 'PUT') { const body = q.postDataJSON(), status = box.put(body); d.puts.push({ t: Date.now(), status, state: JSON.stringify(body.state) }); return r.fulfill({ status, json: box.snap() }); }
      await box.wait(Number(u.searchParams.get('since')), Number(u.searchParams.get('wait')));
      return r.fulfill({ json: box.snap() }).catch(() => {});
    }
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) {
      if (u.pathname === '/feedback/api/feedback') { d.reports.push(q.postDataJSON().text); return r.fulfill({ status: 201, json: { sent: 'Thanks', item: { id: 1 } } }); }
      if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: q.postDataJSON() } });
      return r.fulfill({ json: {} });
    }
    if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (u.pathname === '/wizard/v1/apps') return r.fulfill({ json: { apps: ['feedback', 'notes', 'calendar'].map(id => ({ id, name: id, url: `/${id}/`, source: 'apps.json', type: 'service', category: 'app' })) } });
    if (u.pathname === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    if (/\/messages$/.test(u.pathname)) return r.fulfill({ json: { messages: [{ role: 'user', content: 'Hello', timestamp: sec - 300 }, { role: 'assistant', content: 'Hi.', timestamp: sec - 200 }] } });
    if (/^\/(feedback|notes|calendar)\//.test(u.pathname)) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>App</title>' });
    if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
    if (u.pathname.startsWith(prefix)) { const f = path.resolve(root, decodeURIComponent(u.pathname.slice(prefix.length)) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f }); return r.fulfill({ status: 404, body: 'none' }); }
    return r.fulfill({ json: {} });
  });
  const p = d.page = await c.newPage(); p.on('pageerror', e => d.errors.push(e.message));
  await p.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await p.waitForFunction(() => (window.__wux || window.__wos) && window.WizLive?.sessions?.length >= 12 && window.WosWorkspaceSync?.current?.ok, null, { timeout: 30000 });
  await p.waitForFunction(() => (JSON.parse(localStorage.getItem('wux.apps.v1') || '[]') || []).some(a => a.id === 'feedback'), null, { timeout: 10000 });
  d.stats = () => p.evaluate(k => window.WosWriteGuard.stats()[k] || { sent: 0, paused: 0, trips: 0 }, 'PUT ' + API);
  d.shows = () => p.evaluate(() => { const w = window.__wos || window.__wux, desks = window.__wos ? w.desks.filter(x => !x.home) : w.ws; return window.WosWorkspaceSync.norm({ desks: desks.map(x => ({ id: x.id, wins: [...x.wins.map(id => w.wins[id]).filter(Boolean), ...(x.more || [])] })) }); });
  d.shot = async name => { if (out) await p.screenshot({ path: path.join(out, `${name}.png`) }); };
  return d;
}
// The way a deep link or a tapped notification opens a chat, then the shell's own Back.
const openChat = (d, id) => d.page.evaluate(id => (window.__wos ? window.__wos.openWizardThread(id) : window.__wux.openThread(id)), id);
const back = d => d.page.evaluate(() => { const w = Object.values((window.__wos || window.__wux).wins).find(w => w.app === 'chats' && w.thread); if (w) (window.__wos || window.__wux).chats.chatsBack(w); });
async function until(fn, ms, what) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return Date.now() - t; await nap(100); } throw Error(what + ` (not within ${ms} ms)`); }
const saved = async (d, box) => JSON.stringify(await d.shows()) === JSON.stringify(box.state);
function mostInAMinute(puts) { let most = 0; for (const a of puts) most = Math.max(most, puts.filter(b => b.t >= a.t && b.t < a.t + 60000).length); return most; }

async function run(browser, kind) {
  const box = workspaceBox(), d = await device(browser, kind, box), e = { kind }; report.cases.push(e);
  const other = kind === 'phone' ? await device(browser, 'phone', box) : null;
  try {
    const end = Date.now() + SECS * 1000; let opened = 0;
    while (Date.now() < end) { await openChat(d, 'chat-' + (opened++ % 12)); await nap(2000); await back(d); await nap(1000); }
    await openChat(d, 'chat-3');
    e.opened = opened; e.triage = await d.stats(); e.mostInAMinute = mostInAMinute(d.puts); e.reports = d.reports.slice(); e.conflicts = d.puts.filter(p => p.status === 409).length;
    await d.shot(kind + '-triage');
    console.log(JSON.stringify(e));
    if (process.env.QA_PROBE) return;
    assert.equal(e.triage.trips, 0, `${kind}: the write guard never pauses workspaces (${e.reports[0] || ''})`);
    assert.ok(e.mostInAMinute <= 13, `${kind}: at most 13 saves in any minute (${e.mostInAMinute})`);
    e.catchUpMs = await until(() => saved(d, box), 12000, `${kind}: the box holds what the device shows`);
    // leave: the next save would wait; going to the background sends it now.
    await openChat(d, 'chat-5'); await until(() => saved(d, box), 12000, `${kind}: chat 5 saved`);
    await openChat(d, 'chat-6'); await nap(100);
    await d.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    e.leaveMs = await until(async () => JSON.stringify(box.state).includes('chat-6'), 1500, `${kind}: a change made before leaving is saved at once`);
    await d.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    if (other) {
      const ids = s => JSON.stringify(s.desks.map(x => [x.id, x.wins.map(w => w.id)]));
      await until(async () => ids(await other.shows()) === ids(box.state), 8000, 'the second phone shows the same desks');
      await nap(6000); const before = d.puts.length + other.puts.length; await nap(12000);
      assert.equal(d.puts.length + other.puts.length, before, 'two idle phones send nothing');
      e.other = (await other.stats()).sent;
    }
    e.errors = d.errors; assert.deepEqual(d.errors, [], `${kind}: no page errors`);
  } finally { await d.context.close(); await other?.context.close(); }
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const kind of (process.env.QA_CASES || 'phone,narrow,desktop').split(',')) await run(browser, kind);
    if (!process.env.QA_PROBE) console.log('PASS workspace saves: a minute of opening and leaving chats never trips the write guard; the box ends with what the device shows');
  } finally { if (out) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
