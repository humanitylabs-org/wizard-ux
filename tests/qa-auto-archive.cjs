'use strict';
// Auto-archive after with Smart inbox on (humanitylabs-org/wizard-ux#3395), in a real browser over a synthetic box
// (every write refused or answered locally): the picker is one tap away behind the list's Filter button, saves to
// ui-preferences, and a finished chat older than the chosen age leaves Inbox (and Sent) for Archived. A chat that needs
// him, failed, or is pinned stays. Restore brings one back, Never brings all back. Smart inbox off: no picker, nothing moves.
// Phone 390x844, desktop 1440x900 and 900x800; main, host-profile, container and restricted agents' chats.
// QA_SHELLS=phone,wide,narrow QA_MODES=on,off. Screenshots: QA_OUT/<shell>-<mode>*.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://auto-archive-3395.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'auto-archive-evidence');
const pick = (k, d) => (process.env[k] || d).split(',');
const SIZES = { phone: [390, 844], wide: [1440, 900], narrow: [900, 800] };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), H = 36e5, D = 24 * H;
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }]
  .concat([['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']].map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 } })));
const OLD = ['done-2d', 'done-10d', 'host-10d', 'container-10d', 'restricted-10d'], STAY = ['done-2h', 'needs-10d', 'failed-10d', 'pin-10d', 'unread-10d'];
function world() {
  const T = {}, ROUTED = { host: {}, container: {}, restricted: {} }, said = (q, a) => [['user', q, 0], ['assistant', a, 30]];
  const done = (title, age) => ({ title, at: now - age, attention: { state: 'done', ask: 'All set.' }, msgs: said(`What is the ${title.toLowerCase()}?`, 'All set.') });
  T['done-2h'] = done('Grocery order', 2 * H); T['done-2d'] = done('Size chart', 2 * D); T['done-10d'] = done('Train times', 10 * D); T['pin-10d'] = done('Packing list', 10 * D);
  T['unread-10d'] = { ...done('Read this again', 10 * D), marked: true };
  T['needs-10d'] = { ...done('Venue shortlist', 10 * D), attention: { state: 'needs_you', ask: 'Which one?' } };
  T['failed-10d'] = { ...done('Photo export', 10 * D), attention: null, status: 'failed' };
  T['thanks-10d'] = { ...done('Blog outline', 10 * D), msgs: said('thanks', 'Any time.') }; // Smart inbox keeps this one in Sent
  for (const a of Object.keys(ROUTED)) ROUTED[a][`${a}-10d`] = done(`${a} report`, 10 * D);
  const SENT = Object.keys(T).map((t, i) => ({ id: 'sent_' + String(i).padStart(24, '0'), at: T[t].at, source: 'typed', text: T[t].msgs[0][1], route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: t, record_id: null, state: 'done', wants_reply: t !== 'thanks-10d' }));
  return { T, ROUTED, SENT };
}
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}) });
const seenRec = s => ({ updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.marked ? now - D : now, ...(s.marked ? { unreadAt: now - H } : {}) });
const routedOf = (R, id) => Object.values(R).find(t => t[id])?.[id];
async function run(browser, shell, mode) {
  const stem = `${shell}-${mode}`, phone = shell === 'phone', [width, height] = SIZES[shell], errors = [], { T, ROUTED, SENT } = world(), prefs = { archiveAfterDays: 0, pinnedChats: ['pin-10d'], migrations: { 'launcher-seed-v1': true } }, puts = [], defers = {};
  const contexts = [], device = async () => {
        const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: 'dark' }); contexts.push(context);
        await context.routeWebSocket('**/*', w => w.close());
        const mix = mode === 'on' ? { 'wizard/smart-inbox': true } : {};
        await context.addInitScript(({ phone, mix }) => {
          if (window !== top || localStorage.getItem('qaBoot')) return; localStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (method === 'PUT' && p === '/wizard/v1/ui-preferences') { const b = q.postDataJSON(); puts.push(b); Object.assign(prefs, b); return r.fulfill({ json: prefs }); }
          if (method === 'PUT' && p === '/wizard/thread-dispositions') { const b = q.postDataJSON(), rec = { deferred: b.deferred, updatedAt: iso(Date.now()) }; defers[`${b.agent_id ? `agent/${b.agent_id}/` : ''}direct:${b.sessionId}`] = rec; return r.fulfill({ json: { record: rec } }); }
          if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: defers } });
          if (!['GET', 'HEAD'].includes(method)) return p === '/wizard/thread-seen' ? r.fulfill({ json: { ok: true, state: q.postDataJSON() } }) : r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries([...Object.entries(T).map(([id, s]) => [`direct:${id}`, seenRec(s)]), ...Object.entries(ROUTED).flatMap(([a, t]) => Object.entries(t).map(([id, s]) => [`agent/${a}/direct:${id}`, seenRec(s)]))]) } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if (ag && ag !== 'hermes') return r.fulfill({ json: { data: Object.entries(ROUTED[ag] || {}).map(([id, s]) => raw(id, s)), has_more: false } });
            return r.fulfill({ json: { data: Object.entries(T).map(([id, s]) => raw(id, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = T[id] || routedOf(ROUTED, id); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); return page;
  };
  try {
    const page = await device(), url = origin + prefix + (phone ? 'index.html?phone' : 'desktop.html');
    const vis = sel => page.locator(sel).filter({ visible: true }).first(), tap = async sel => { await (phone ? vis(sel).tap() : vis(sel).click()); await nap(500); };
    const open = async (p = page) => {
      await p.waitForFunction(() => !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
      await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      if (phone) await p.evaluate(() => __wos.openSheet('inbox')); else await p.mouse.move(width - 100, 300);
      await p.locator('[data-chopen="needs-10d"]').filter({ visible: true }).first().waitFor({ timeout: 15000 });
      await p.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1800);
    };
    const rows = (p = page) => p.evaluate(() => { const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('[data-chopen]')); return [...list.querySelectorAll('[data-chopen]')].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.chopen, sec: n.closest('[data-sec]')?.dataset.sec })); });
    const ids = async (sec, p) => (await rows(p)).filter(r => !sec || r.sec === sec).map(r => r.id).sort(), shot = name => page.screenshot({ path: path.join(out, `${stem}${name}.png`) });
    const has = (got, want, why) => { for (const id of want) assert.ok(got.includes(id), `${why}: ${id} in ${got}`); }, hasNot = (got, no, why) => { for (const id of no) assert.ok(!got.includes(id), `${why}: no ${id} in ${got}`); };
    await page.goto(url); await open(); await shot('');
    const first = await ids(); has(first, [...OLD, ...STAY], 'Never: everything stays');
    await tap('[data-chfbtn]'); await shot('-picker');
    if (mode === 'off') {
      assert.equal(await page.locator('[data-archafter]').filter({ visible: true }).count(), 0, 'Smart inbox off: no picker');
      prefs.archiveAfterDays = 1; await page.reload(); await open(); assert.deepEqual(await ids(), first, 'off: age moves nothing');
      assert.deepEqual(errors, []); return { stem };
    }
    const sel = vis('[data-archafter]'); await sel.waitFor({ timeout: 3000 });
    const b = await sel.boundingBox(); assert.ok(b.y > 0 && b.y + b.height < height && b.x + b.width <= width, 'on screen without scrolling ' + JSON.stringify(b)); assert.ok(b.height >= (phone ? 40 : 24), 'big enough to tap ' + b.height);
    assert.equal(await sel.inputValue(), '0');
    await sel.selectOption('1'); await nap(900); await shot('-1day');
    assert.deepEqual(puts.filter(p => 'archiveAfterDays' in p), [{ archiveAfterDays: 1 }], 'the one saved setting');
    let got = await ids(); has(got, STAY, '1 day'); hasNot(got, OLD, '1 day: left Inbox');
    const tab = async k => { const q = `[data-chpill="${k}"], [data-chtop="${k}"]`; await tap(q); await nap(700); };
    await page.reload(); await open(); got = await ids(); has(got, STAY, 'reload'); hasNot(got, OLD, 'reload'); await shot('-after');
    await tab('sent'); await tap('[data-sectoggle="sentArchived"]'); await shot('-sent');
    got = await ids('sentArchived'); has(got, [...OLD, 'thanks-10d'], 'under Archived'); hasNot(got, STAY, 'under Archived');
    const all = await ids(); assert.equal(all.length, new Set(all).size, 'never listed twice');
    // Two devices: the second one read the box before the first one's Restore, then restores a routed agent's chat itself.
    const back = ['done-10d', 'container-10d'], gone = OLD.filter(i => !back.includes(i)), two = await device();
    await two.goto(url); await open(two); got = await ids('', two); has(got, STAY, 'second device'); hasNot(got, OLD, 'the chosen age reaches the second device');
    const row = vis('[data-chopen="done-10d"]'); await row.scrollIntoViewIfNeeded(); await row.click({ button: 'right' }); await nap(600); await shot('-menu');
    assert.equal(await page.locator('text=/^Send to inbox$/').filter({ visible: true }).count(), 0, 'Restore is the one way back');
    await Promise.all([vis('text=/^Restore$/').click(), two.evaluate(() => window.WizLive.restore('container-10d')).then(ok => assert.equal(ok, true))]); await nap(1200);
    await tab('inbox'); got = await ids(); has(got, [...STAY, 'done-10d'], 'Restore');
    for (const p of [page, two]) { // both Restores are on the box, neither erased the other (no device-only record left)
      await p.evaluate(() => localStorage.removeItem('wizard.mobile.restored-threads.v1')); await p.reload(); await open(p);
      got = await ids('', p); has(got, back, 'on both devices'); hasNot(got, gone, 'and only those');
    }
    await tap('[data-chfbtn]'); await vis('[data-archafter]').selectOption('0'); await nap(900); has(await ids(), [...OLD, ...STAY], 'Never brings them back');
    await two.reload(); await open(two); has(await ids('', two), OLD, 'on the second device too');
    assert.deepEqual(errors, []);
    return { stem, ok: true };
  } catch (e) { await contexts[0]?.pages()[0]?.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); return { stem, failure: e.stack }; }
  finally { for (const c of contexts) await c.close(); }
}
(async () => {
  const browser = await chromium.launch(), report = [];
  try { for (const s of pick('QA_SHELLS', 'phone,wide,narrow')) for (const m of pick('QA_MODES', 'on,off')) report.push(await run(browser, s, m)); } finally { await browser.close(); }
  console.log(JSON.stringify(report, null, 1));
  if (!report.length || report.some(c => c.failure)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
