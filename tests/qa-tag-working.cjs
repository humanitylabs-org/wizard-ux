'use strict';
// Working spinner in a tag's (folder's) list (humanitylabs-org/wizard-ux#3163), in a real browser. Disposable synthetic
// transport only, every write refused or answered locally. Phone 412x915 (Android), the desktop in a wide window
// (1440x900) and a narrow one below the phone-bar point (900x800). The ✈️ Trip tag holds:
//   t-run        working, read                    the open arc
//   t-run-new    working, a result ready to read  the arc with green inside, bold title
//   t-run-needs  working, asks him                the arc with amber inside
//   t-done       finished, unread                 green dot (no arc)
//   t-read       finished and read                no mark
// Then the box says the three runs ended: without reopening the tag each row switches to its normal mark (no arc).
// Inbox shows no spinner anywhere (unchanged). Screenshots: QA_OUT/<shell>-{tag,tag-done}.png. Run: node tests/qa-tag-working.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tag-working-3163.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tag-working-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,wide,narrow').split(',');
const SIZE = { phone: { width: 412, height: 915 }, wide: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const needs = ask => ({ state: 'needs_you', ask }), fyi = ask => ({ state: 'fyi', ask });
const fresh = () => ({
  't-run': { title: 'Booking the ferry to Vancouver', at: now - 3 * M, status: 'running', channel: 'trip', msgs: [['user', 'Book the ferry to Vancouver', 0]] },
  't-run-new': { title: 'Hotels near the harbour', at: now - 6 * M, status: 'running', channel: 'trip', attention: fyi('First three hotels found.'), msgs: [['user', 'Find hotels', 0], ['assistant', 'First three hotels found.', 20]], unseen: true },
  't-run-needs': { title: 'Car hire for the trip', at: now - 9 * M, status: 'running', channel: 'trip', attention: needs('Manual or automatic?'), msgs: [['user', 'Hire a car', 0], ['assistant', 'Manual or automatic?', 20]], unseen: true },
  't-done': { title: 'Weather for the trip', at: now - 30 * M, channel: 'trip', attention: fyi('Sunny, 18 °C.'), msgs: [['user', 'Weather?', 0], ['assistant', 'Sunny, 18 °C.', 20]], unseen: true },
  't-read': { title: 'Packing list', at: now - 90 * M, channel: 'trip', attention: fyi('Done.'), msgs: [['user', 'Packing list', 0], ['assistant', 'Done.', 20]] },
  'i-new': { title: 'Dentist slot for Thursday', at: now - 40 * M, attention: fyi('Booked 9:00.'), msgs: [['user', 'Dentist', 0], ['assistant', 'Booked 9:00.', 20]], unseen: true },
});
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const seenRec = s => ({ updatedAt: iso(s.at), assistantActivityAt: iso(s.unseen ? s.at - M : s.at), seenAt: s.unseen ? 0 : now });
const WANT_RUN = { 't-run': 'working', 't-run-new': 'working-new', 't-run-needs': 'working-needs', 't-done': 'new', 't-read': '' };
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell, T = fresh();
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: SIZE[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: 'dark', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { phone });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            if (p.startsWith('/wizard/v1/agent-inbox')) return r.fulfill({ json: { ok: true, records: [] } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).map(([id, s]) => [`direct:${id}`, seenRec(s)])) } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: CHANNELS.map(c => ({ ...c, count: Object.values(T).filter(t => t.channel === c.id).length })), tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = T[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(T).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'recent' } });
          }
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if (ag && ag !== 'hermes') return r.fulfill({ json: { data: [], has_more: false } });
            return r.fulfill({ json: { data: Object.entries(T).map(([id, s]) => raw(id, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = T[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (!phone) { await page.mouse.move(Math.round(SIZE[shell].width * 0.6), 500); await nap(2500); }
        else await page.evaluate(() => __wos.openSheet('inbox'));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis('[data-chopen="i-new"]').waitFor({ timeout: 20000 });
        await nap(1200);
        const rows = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('[data-chopen]')), o = {};
          if (!list) return o;
          for (const b of list.querySelectorAll('[data-chopen]')) {
            if (!b.getClientRects().length) continue;
            const wrap = b.closest('.ch-row-wrap'), mk = wrap?.querySelector('.ch-ib-mk'), sec = b.closest('section.ch-sec[data-sec]')?.dataset.sec || '';
            const arcs = wrap ? [...wrap.querySelectorAll('svg.ch-sm-arc')].filter(n => n.getClientRects().length) : [];
            const t = wrap?.querySelector('.ch-ib-t');
            o[b.dataset.chopen] = { sec, mark: mk?.dataset.mark ?? '', arcs: arcs.length, anim: arcs[0] ? getComputedStyle(arcs[0]).animationName : '', weight: t ? Number(getComputedStyle(t).fontWeight) : 0 };
          }
          return o;
        });
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        entry.inbox = await rows();
        for (const [id, r] of Object.entries(entry.inbox)) assert.ok(!r.mark.startsWith('working') && !r.arcs, `Inbox shows no spinner (${id}) ${JSON.stringify(r)}`);
        // Open the ✈️ Trip tag from the chats menu, as a person does.
        if (phone) await page.evaluate(() => window.WizCore.chatsSwitcher.open('tap')); else await vis('.ch-list [data-chswitch]').click();
        await vis('#chatsSwitch [data-csview="#trip"]').click(); await nap(1200);
        await vis('[data-sec="tag-view"] [data-chopen="t-run"]').waitFor({ timeout: 15000 });
        await nap(600); entry.tag = await rows(); await shot('tag');
        for (const [id, want] of Object.entries(WANT_RUN)) {
          const got = entry.tag[id];
          assert.ok(got && got.sec === 'tag-view', `tag: ${id} is listed ${JSON.stringify(entry.tag)}`);
          assert.equal(got.mark, want, `tag: ${id} shows ${want || 'no mark'} ${JSON.stringify(got)}`);
          assert.equal(got.arcs, want.startsWith('working') ? 1 : 0, `tag: ${id} spinner count ${JSON.stringify(got)}`);
          if (want.startsWith('working')) assert.notEqual(got.anim, 'none', `tag: ${id} the arc turns`);
        }
        assert.ok(entry.tag['t-run-new'].weight >= 600, 'a running chat with a result to read keeps the bold title');
        // The runs end on the box: the tag's rows switch to their normal marks without reopening the tag.
        for (const id of ['t-run', 't-run-new', 't-run-needs']) { T[id].status = 'completed'; T[id].at = Date.now(); }
        const t0 = Date.now();
        await page.waitForFunction(() => { const l = document.querySelector('[data-sec="tag-view"]'); return l && !l.querySelector('svg.ch-sm-arc') && l.querySelector('[data-chopen="t-run"]'); }, null, { timeout: 60000, polling: 250 });
        entry.doneAfterMs = Date.now() - t0;
        await nap(600); entry.tagDone = await rows(); await shot('tag-done');
        for (const id of ['t-run', 't-run-new', 't-run-needs']) {
          const got = entry.tagDone[id];
          assert.ok(got && got.sec === 'tag-view' && !got.arcs && !got.mark.startsWith('working'), `tag after the run: ${id} has its normal mark ${JSON.stringify(got)}`);
        }
        assert.equal(entry.tagDone['t-run-needs'].mark, 'needs', 'the finished chat that asks him: amber');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]),
    seen: report.cases.map(c => [c.stem, c.doneAfterMs, Object.fromEntries(Object.entries(c.tag || {}).map(([k, v]) => [k, v.mark])), Object.fromEntries(Object.entries(c.tagDone || {}).map(([k, v]) => [k, v.mark]))]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
