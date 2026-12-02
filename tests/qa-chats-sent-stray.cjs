'use strict';
// Sent's leftovers (wizard-ux issue 2298; James, 2 Dec 2026: "now there's just this 'Show Older' button, and when I tap
// it, this dot thread appears, and when I try to open it, I get this error. So please clean and clear up that remaining
// one. Make sure 'Show Older' doesn't appear if there's no older threads to display.") in a real browser, phone 412x915.
// Disposable synthetic transport only; the box's Sent log is paged like wizard-agent-service's (limit 100, before=<id>).
//   case "nothing-older": page 1 is 100 sends into two threads, page 2 holds only more sends into those threads and the
//     stray "." orb capture (no thread, no record, no final state, 3 days old) → Sent lists the two threads, no "." row
//     and no Show older button.
//   case "many-pages": the same with 250 more older sends into those two threads (four pages, as on a long-used box) →
//     still no Show older.
//   case "older-thread": page 2 also holds a thread page 1 doesn't → Show older shows; a tap lists that thread and the
//     button goes (nothing older left).
//   case "fresh-capture": a capture sent a minute ago that is still routing (no thread yet) stays under Working; a
//     punctuation-only one ("…") never shows.
// QA_EXPECT=baseline only reports what it sees (for a run against an older checkout, QA_WEB=<that checkout>/web).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-sent-stray-2298.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-sent-stray-evidence');
const BASE = process.env.QA_EXPECT === 'baseline', SKINS = (process.env.QA_SKINS || 'nebula').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const THREADS = {
  'qa-trip': { title: 'Lyon trip', at: now - 4 * M, msgs: [['user', 'Find the cheapest train to Lyon', 0], ['assistant', 'Booked: the 9:04 train.', 20]] },
  'qa-clip': { title: 'Clip edit', at: now - 6 * M, msgs: [['user', 'Send the clip edit to Miguel', 0], ['assistant', 'Sent.', 20]] },
  'qa-old': { title: 'Garden plan', at: now - 5 * 24 * 60 * M, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Here is a plan.', 20]] },
};
let n = 0;
const sid = () => 'sent_' + (++n).toString(16).padStart(24, '0');
const S = (min, thread, text, extra) => ({ id: sid(), at: now - min * M, source: 'orb', agent: 'hermes', text, route: thread ? 'thread' : 'agent', decided_by: 'owner_words', rules_matched: [], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'done', wants_reply: false, quiet: true, ...extra });
// The stray from James's box: sent_42af0a43e3d44c089ab26527, an orb capture ".", route agent, no thread, no record, no state.
const STRAY = { id: 'sent_42af0a43e3d44c089ab26527', at: now - 3 * 24 * 60 * M, source: 'orb', agent: 'hermes', text: '.', route: 'agent', decided_by: 'fallback', rules_matched: [], tags: [], urgent: false, thread_id: null, record_id: null };
function logFor(kind) {
  n = 0;
  const rows = [];
  if (kind === 'fresh-capture') { rows.push(S(1, null, 'Remind me to water the plants', { state: 'routing', route: null }), S(1.5, null, '…', { state: 'routing', route: null })); }
  for (let i = 0; i < 100; i++) rows.push(S(10 + i, i % 2 ? 'qa-clip' : 'qa-trip', `Note ${i}`));
  rows.push(STRAY);
  for (let i = 0; i < 6; i++) rows.push(S(5000 + i, i % 2 ? 'qa-clip' : 'qa-trip', `Older note ${i}`));
  if (kind === 'older-thread') rows.push(S(7000, 'qa-old', 'Plan the garden beds'));
  if (kind === 'many-pages') for (let i = 0; i < 250; i++) rows.push(S(6000 + i, i % 2 ? 'qa-clip' : 'qa-trip', `Much older note ${i}`));
  return rows.sort((a, b) => b.at - a.at);
}
// wizard-agent-service server/sent-log.mjs list(): newest first, `limit` rows after `before`, next = last id when more.
function page(rows, limit, before) {
  let rest = rows;
  if (before) { const k = rows.findIndex(r => r.id === before); rest = k >= 0 ? rows.slice(k + 1) : []; }
  const p = rest.slice(0, limit);
  return { rows: p, next: rest.length > limit ? p.at(-1).id : null };
}
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], wizard_quiet_reply: true, wizard_attention: { state: 'fyi', ask: s.msgs.at(-1)?.[1] } });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now }])) } });
const report = { origin, web, baseline: BASE, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const kind of ['nothing-older', 'many-pages', 'older-thread', 'fresh-capture']) {
      const stem = `${kind}-${skin}`, entry = { stem, errors: [], refused: [], reads: [] }; report.cases.push(entry);
      const LOG = logFor(kind);
      const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { skin });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if ((method === 'PATCH' || method === 'PUT') && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/sent') { const before = u.searchParams.get('before') || ''; entry.reads.push(before ? 'older' : 'first'); return r.fulfill({ json: { ...page(LOG, Number(u.searchParams.get('limit')) || 50, before), check: null } }); }
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p.startsWith('/wizard/v1/agent-inbox/')) return r.fulfill({ status: 404, json: { error: 'not_found' } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = THREADS[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page_ = await context.newPage(); page_.on('pageerror', e => entry.errors.push(e.message));
        await page_.goto(origin + prefix + 'index.html?phone');
        await page_.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page_.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page_.evaluate(() => __wos.openSheet('inbox'));
        const L = '.ch-list', vis = sel => page_.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page_.evaluate(() => document.fonts.ready); await nap(300); await page_.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis(`${L} [data-chswitch]`).waitFor({ timeout: 15000 });
        await page_.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(800);
        // To Sent as he gets there: the title's ▾, then Sent in the switcher.
        await vis(`${L} [data-chswitch]`).click(); await nap(500);
        entry.switcher = await page_.evaluate(() => [...document.querySelectorAll('button, [role="button"], [role="option"], a')].filter(n => n.getClientRects().length && /^Sent\b/.test(n.innerText.trim())).map(n => n.outerHTML.slice(0, 200)));
        await page_.locator('button, [role="button"], [role="option"]').filter({ visible: true, hasText: /^\s*Sent\b/ }).first().click();
        await vis(`${L} .ch-st [data-part="thread-row"]`).waitFor({ timeout: 8000 });
        await nap(2500); // let any older-page check settle
        const look = () => page_.evaluate(L => {
          const list = [...document.querySelectorAll(L)].find(n => n.getClientRects().length);
          const rows = [...list.querySelectorAll('.ch-st [data-part="thread-row"]')].filter(n => n.getClientRects().length).map(n => ({ key: n.dataset.chsentthread || '', sec: n.closest('section')?.dataset.sec || '', title: n.querySelector('.ch-ib-t')?.innerText.trim() || '' }));
          return { rows, more: !![...list.querySelectorAll('[data-chsentmore]')].find(n => n.getClientRects().length) };
        }, L);
        entry.first = await look(); await shot('1-sent');
        if (entry.first.more) {
          await vis(`${L} [data-chsentmore]`).click(); await nap(1500);
          entry.afterTap = await look(); await shot('2-after-show-older');
          const stray = entry.afterTap.rows.find(r => r.key.startsWith('send:'));
          if (stray) { await vis(`${L} [data-chsentthread="${stray.key}"]`).click(); await nap(600); entry.strayToast = await page_.evaluate(() => [...document.querySelectorAll('.toast, .wos-toast, [role="status"]')].map(n => n.innerText.trim()).filter(Boolean).join(' | ')); await shot('3-stray-tap'); }
        }
        if (!BASE) {
          const keys = entry.first.rows.map(r => r.key);
          assert.ok(!keys.some(k => k === 'send:' + STRAY.id), 'the stray "." capture is not in Sent ' + JSON.stringify(keys));
          if (kind === 'nothing-older' || kind === 'many-pages') {
            assert.deepEqual(keys, ['qa-trip', 'qa-clip'], 'Sent lists its two threads');
            assert.equal(entry.first.more, false, 'no Show older when nothing older would show');
          }
          if (kind === 'older-thread') {
            assert.equal(entry.first.more, true, 'Show older while an older thread exists');
            assert.deepEqual(entry.afterTap.rows.map(r => r.key), ['qa-trip', 'qa-clip', 'qa-old'], 'the tap lists the older thread');
            assert.equal(entry.afterTap.more, false, 'and the button goes once nothing older is left');
          }
          if (kind === 'fresh-capture') {
            assert.equal(entry.first.rows.filter(r => r.key.startsWith('send:')).length, 1, 'the fresh capture still routing shows, the "…" one does not ' + JSON.stringify(entry.first.rows));
            assert.equal(entry.first.rows.find(r => r.key.startsWith('send:')).sec, 'sentWorking');
            assert.equal(entry.first.more, false);
          }
          assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
          assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), [], 'no unexpected writes');
        }
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report${BASE ? '-baseline' : ''}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ baseline: BASE, cases: report.cases.map(c => ({ stem: c.stem, first: c.first, afterTap: c.afterTap, strayToast: c.strayToast, reads: c.reads.join(','), pass: !!c.pass, failure: c.failure && String(c.failure).split('\n')[0] })) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
