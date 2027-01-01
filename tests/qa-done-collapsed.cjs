'use strict';
// Done chats in one line (humanitylabs-org/wizard-ux#3394, switch wizard/done-collapsed, off by default), in a real
// browser over a synthetic box (every write refused or answered locally): 3 chats that need him, 2 running ones and 0,
// 3 or 30 finished ones, one of them a routed agent's. Phone 390x844, desktop 1440x900 and 900x800, switch off and on,
// with Smart inbox and Working chats in Inbox on as the filer uses them (QA_SMART=off: neither).
// Off: every finished chat is a full row, no Done row. On: one closed "Done · N" row below everything else, all of it on
// screen without scrolling; a tap opens it, a reload keeps it open, a tap closes it.
// QA_SHELLS=phone,wide,narrow QA_COUNTS=0,3,30 QA_MODES=off,on. Screenshots: QA_OUT/<shell>-<n>-<mode>*.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://done-collapsed-3394.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'done-collapsed-evidence');
const pick = (k, d) => (process.env[k] || d).split(',');
const SIZES = { phone: [390, 844], wide: [1440, 900], narrow: [900, 800] }, SMART = process.env.QA_SMART !== 'off';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }]
  .concat([['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']].map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 } })));
const TOPICS = ['Grocery order', 'Size chart', 'Train times', 'Blog outline', 'Tax letter', 'Photo captions'];
// The finished chats are the newest, so without the fold they push what needs him down.
function world(n) {
  const T = {}, ROUTED = { host: {}, container: {}, restricted: {} }, said = (q, a) => [['user', q, 0], ['assistant', a, 30]];
  for (let i = 0; i < n; i++) (i === 1 ? ROUTED.container : T)[`done-${i}`] = { title: `${TOPICS[i % 6]} ${i + 1}`, at: now - (i + 2) * M, attention: { state: i % 2 ? 'fyi' : 'done', ask: 'All set.' }, msgs: said(`What is the ${TOPICS[i % 6].toLowerCase()}?`, 'All set.'), unseen: i < 2 };
  ['Flights to Tokyo in March', 'Dentist slot for Thursday', 'Venue shortlist'].forEach((title, i) => { T[`needs-${i}`] = { title, at: now - (60 + i) * M, attention: { state: 'needs_you', ask: 'Which one?' }, msgs: said('Find options', 'Which one?') }; });
  ['Booking the ferry to Vancouver', 'Competitor scan'].forEach((title, i) => { T[`run-${i}`] = { title, at: now - (40 + i) * M, status: 'running', msgs: [['user', title, 0]] }; });
  const SENT = Object.keys(T).map((t, i) => ({ id: 'sent_' + String(i).padStart(24, '0'), at: T[t].at, source: 'typed', text: T[t].msgs[0][1], route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: t, record_id: null, state: T[t].status === 'running' ? 'running' : 'done', wants_reply: true }));
  return { T, ROUTED, SENT };
}
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}) });
const seenRec = s => ({ updatedAt: iso(s.at), assistantActivityAt: iso(s.unseen ? s.at - M : s.at), seenAt: s.unseen ? 0 : now });
const routedOf = (R, id) => Object.values(R).find(t => t[id])?.[id];
const report = [];
async function run(browser, shell, count, mode) {
  const stem = `${shell}-${count}-${mode}`, phone = shell === 'phone', [width, height] = SIZES[shell], errors = [], { T, ROUTED, SENT } = world(count);
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: 'dark' });
  try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { ...(SMART ? { 'wizard/smart-inbox': true, 'wizard/working-in-inbox': true } : {}), ...(mode === 'on' ? { 'wizard/done-collapsed': true } : {}) };
        await context.addInitScript(({ phone, mix }) => {
          if (window !== top || localStorage.getItem('qaBoot')) return; localStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) return p === '/wizard/thread-seen' ? r.fulfill({ json: { ok: true, state: q.postDataJSON() } }) : r.fulfill(p === '/wizard/v1/ui-preferences' ? { json: {} } : { status: 405, json: { error: 'Synthetic fixture refuses this write' } });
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
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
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
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const open = async () => {
      await page.waitForFunction(() => !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.mouse.move(width - 100, 300);
      await page.locator('[data-chopen="needs-0"]').filter({ visible: true }).first().waitFor({ timeout: 15000 });
      await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1800);
    };
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html')); await open();
    // Each visible row in order with its section, whether it is clear of the scroller's edges and the bar over its foot.
    const look = () => page.evaluate(() => {
      const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('[data-chopen]')), sc = list.querySelector('.ch-scroll').getBoundingClientRect();
      const bars = [...list.querySelectorAll('.ch-pill, .ch-pills-bar, [data-chpill]')].filter(n => n.getClientRects().length).map(n => n.getBoundingClientRect().top);
      const foot = Math.min(sc.bottom, innerHeight, ...bars), on = n => { const b = n.getBoundingClientRect(); return b.top >= sc.top - 1 && b.bottom <= foot; };
      const rows = [...list.querySelectorAll('[data-chopen]')].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.chopen, sec: n.closest('[data-sec]')?.dataset.sec, y: n.getBoundingClientRect().top, seen: on(n) }));
      const h = list.querySelector('[data-sectoggle="inboxDone"]'), w = list.querySelector('[data-sectoggle="inboxWorking"]'), cs = n => n && [getComputedStyle(n).color, getComputedStyle(n).font].join();
      return { rows, head: h && { text: h.innerText.trim(), open: h.getAttribute('aria-expanded'), y: h.getBoundingClientRect().top, h: h.getBoundingClientRect().height, seen: on(h), look: cs(h) }, work: cs(w), wide: document.documentElement.scrollWidth <= innerWidth };
    });
    const shot = name => page.screenshot({ path: path.join(out, `${stem}${name}.png`) });
    const tap = async () => { const b = page.locator('[data-sectoggle="inboxDone"]').filter({ visible: true }).first(); await (phone ? b.tap() : b.click()); await nap(500); };
    const v = await look(); await shot('');
    const done = v.rows.filter(r => r.id.startsWith('done-')), rest = v.rows.filter(r => !r.id.startsWith('done-'));
    assert.equal(rest.filter(r => r.id.startsWith('needs-')).length, 3); assert.equal(rest.filter(r => r.id.startsWith('run-')).length, SMART ? 2 : 0);
    if (mode === 'off') { assert.equal(v.head, null); assert.equal(done.length, count, 'off: every finished chat is a row'); return { stem, needsSeen: rest.every(r => r.seen) }; }
    assert.ok(v.wide, 'no sideways scroll'); assert.ok(rest.every(r => r.seen), 'Needs you and Running on screen without scrolling ' + JSON.stringify(rest));
    if (!count) { assert.equal(v.head, null, '0 finished: no row'); return { stem }; }
    assert.equal(v.head.text, `Done · ${count}`); assert.equal(v.head.open, 'false'); assert.equal(done.length, 0, 'closed');
    assert.ok(v.head.y > Math.max(...rest.map(r => r.y)), 'below Needs you and Running'); assert.ok(v.head.seen, 'the row itself on screen');
    if (SMART) assert.equal(v.head.look, v.work, 'the other section rows\' muted look');
    await tap(); let o = await look(); await shot('-open');
    assert.equal(o.head.open, 'true'); assert.equal(o.rows.filter(r => r.sec === 'inboxDone').length, count, 'opened: all of them');
    if (!phone) { // ⌥↑ with nothing in front is the last row: the keys walk the opened Done rows too
      await page.keyboard.press('Alt+ArrowUp'); await nap(900);
      const last = o.rows.filter(r => r.sec === 'inboxDone').pop().id;
      assert.ok(await page.locator('.msg.u').filter({ hasText: (T[last] || routedOf(ROUTED, last)).msgs[0][1], visible: true }).count(), '⌥↑ opens the last Done chat ' + last);
    }
    await page.reload(); await open(); o = await look();
    assert.equal(o.head.open, 'true', 'a reload keeps it open');
    await tap(); await page.reload(); await open(); o = await look();
    assert.equal(o.head.open, 'false', 'and closed'); assert.equal(o.rows.filter(r => r.id.startsWith('done-')).length, 0);
    assert.deepEqual(errors, []);
    return { stem, head: v.head };
  } catch (e) { await context.pages()[0]?.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); return { stem, failure: e.stack }; }
  finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { for (const s of pick('QA_SHELLS', 'phone,wide,narrow')) for (const n of pick('QA_COUNTS', '0,3,30')) for (const m of pick('QA_MODES', 'off,on')) report.push(await run(browser, s, Number(n), m)); } finally { await browser.close(); }
  console.log(JSON.stringify(report, null, 1));
  if (!report.length || report.some(c => c.failure)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
