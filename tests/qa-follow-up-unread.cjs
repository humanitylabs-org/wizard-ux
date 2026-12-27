'use strict';
// A scheduled follow-up's reply brings an archived chat back to Inbox unread (humanitylabs-org/wizard-ux#3286).
// A real browser on a disposable synthetic box, Smart inbox on, phone 412x915 and the standard desktop 1440x960. The
// box marks the follow-up's run quiet, as it marks every run nobody typed. A read chat is archived on the box, then:
//   1. a silent follow-up: the chat stays out of Inbox, the count does not move;
//   2. a visible reply, with the Inbox open: the row is back, bold, on the unread background, and counted;
//   3. the same after leaving the Inbox and returning;
//   4. a later silent run changes nothing; opening the chat reads it (not bold, not counted);
//   5. Mark unread brings the mark and the count back.
// QA_EXPECT=broken with QA_WEB=<main>/web proves the bug: the row is back but looks read.
// Usage: QA_PLAYWRIGHT=<module> [QA_SHELLS=phone,desktop] [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-follow-up-unread.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://follow-up-unread-3286.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'follow-up-unread-evidence');
const BROKEN = process.env.QA_EXPECT === 'broken', SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
let THREADS, SEEN;
const fresh = () => ({
  'qa-u1': { title: 'Weather tomorrow', at: now - 5 * M, msgs: [['user', 'Weather tomorrow?', 0], ['assistant', 'Sunny, 18 degrees, light wind.', 30]] },
  'qa-u2': { title: 'Dentist slot', at: now - 10 * M, msgs: [['user', 'Find a dentist slot', 0], ['assistant', 'Thursday 10:00 is free.', 30], ['assistant', 'Friday 9:00 too.', 40]] },
  'qa-u3': { title: 'Approve the invoice', status: 'waiting_for_approval', at: now - 15 * M, msgs: [['user', 'Pay the invoice', 0], ['assistant', 'Shall I pay the 40 euro invoice?', 30]] },
  'qa-r1': { title: 'Garden plan', at: now - 4 * M, read: true, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
  'qa-r2': { title: 'Choose a hotel', status: 'waiting_for_approval', at: now - 40 * M, read: true, msgs: [['user', 'Book a hotel', 0], ['assistant', 'Which of the two hotels?', 30]] },
  'qa-p1': { title: 'Shopping list', at: now - 50 * M, read: true, pinned: true, msgs: [['user', 'Keep my shopping list', 0], ['assistant', 'Milk, eggs, bread.', 30]] },
  'qa-s1': { title: 'Car service', at: now - 60 * M, snoozed: true, msgs: [['user', 'When is the car service?', 0], ['assistant', 'Next Tuesday.', 30]] },
});
const lastAt = s => s.at + (s.msgs.at(-1)?.[2] || 0) * 1e3;
const raw = (sid, s) => { const u = [...s.msgs].reverse().find(m => m[0] === 'user'), l = s.msgs.at(-1), t = m => s.at / 1000 + m[2], a = [...s.msgs].reverse().find(m => m[0] === 'assistant');
  return { id: sid, title: s.title, source: 'wizard-mobile', status: s.status || 'completed', last_active: t(l), started_at: s.at / 1000, wizard_started_at: s.at / 1000, message_count: s.msgs.length, preview: s.msgs[0][1], wizard_last_user_at: t(u), wizard_last_assistant_at: s.silent || t(a), wizard_activity_at: t(l),
    latest_message: { role: l[0], content: l[1], timestamp: t(l) }, last_user_message: { role: 'user', content: u[1], timestamp: t(u) }, archived: !!s.archived, ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.fu ? { wizard_follow_up: s.fu } : {}) }; };
const dispositions = () => Object.fromEntries(Object.entries(THREADS).filter(([, s]) => s.snoozed !== undefined).map(([id, s]) => ['direct:' + id, { deferred: !!s.snoozed, updatedAt: iso(now - 20 * M) }]));
const seenFresh = () => ({ initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([, s]) => s.read).map(([id, s]) => ['direct:' + id, { messageCount: s.msgs.length, status: s.status || 'completed', updatedAt: iso(lastAt(s)), assistantActivityAt: iso(lastAt(s)), seenAt: lastAt(s) + 60e3 }])) });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell;
      const entry = { stem, errors: [], refused: [], writes: [], steps: {} }; report.cases.push(entry);
      THREADS = fresh(); SEEN = seenFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      let page;
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/smart-inbox': true } }), 'wos.chats.pinned.v2': JSON.stringify(['qa-p1']), 'wos.chats.pinned.migrated.v1': '1' })) localStorage.setItem(k, v);
        }, { phone });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') { const b = q.postDataJSON() || {}; if (b?.threads) SEEN = b; return r.fulfill({ json: { ok: true, state: SEEN } }); }
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { pinnedChats: ['qa-p1'] } });
            if (method === 'PUT' && p === '/wizard/thread-dispositions') { const b = q.postDataJSON() || {}; if (THREADS[b.sessionId]) THREADS[b.sessionId].snoozed = !!b.deferred; return r.fulfill({ json: { ok: true, record: { deferred: !!b.deferred, updatedAt: iso(Date.now()) }, state: dispositions() } }); }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p), sid = pm && decodeURIComponent(pm[1]);
            if (method === 'PATCH' && sid && THREADS[sid]) {
              const s = THREADS[sid], b = q.postDataJSON() || {};
              if ('archived' in b) s.archived = !!b.archived;
              if ('deferred' in b) s.snoozed = !!b.deferred;
              if ('pinned' in b) s.pinned = !!b.pinned;
              return r.fulfill({ json: { session: raw(sid, s) } });
            }
            return r.fulfill({ json: { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [{ id: 'sent_' + 'd'.repeat(24), at: THREADS['qa-r1'].at, source: 'reply', text: 'Order the seeds and say when they arrive', route: 'thread', decided_by: 'owner_words', rules_matched: ['statement'], wants_reply: false, state: 'done', thread_id: 'qa-r1', tags: [] }, ...['qa-u1','qa-u2','qa-u3','qa-r2'].map((t, i) => ({ id: 'sent_' + String(i).repeat(24), at: THREADS[t].at, source: 'reply', text: 'What about it?', route: 'thread', decided_by: 'owner_words', rules_matched: ['question'], wants_reply: true, state: 'done', thread_id: t, tags: [] }))], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: SEEN } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, pinnedChats: ['qa-p1'] } });
          if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: dispositions() } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'oldest', channel_total: 0, view: 'list', list_version: 1 } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).filter(([, s]) => !s.archived).map(([sid, s]) => raw(sid, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: s.at / 1000 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.locator('#dock .sec-tile[data-sec="chats"]').click(); else await page.evaluate(() => __wux.openChatsList?.());
        await nap(1500);
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // What a person sees: each visible row (bold or not, its mark), the Inbox count in the title bar, the badge.
        const look = () => page.evaluate(() => {
          const vis = n => n && n.getClientRects().length;
          const list = [...document.querySelectorAll('.ch-list')].find(vis);
          const rows = list ? [...list.querySelectorAll('[data-chopen]')].filter(vis).map(r => { const t = r.querySelector('.ch-ib-t') || r; return { id: r.dataset.chopen, bold: +getComputedStyle(t).fontWeight >= 600, unread: !!r.closest('.ch-ib-cu') }; }) : [];
          const head = [...document.querySelectorAll('.ch-tbar, .ch-titlebar, [data-morph-key="tbar"]')].find(vis);
          const nEl = head && [...head.querySelectorAll('small, .ch-tb-n, i, b')].find(x => vis(x) && /^\d+\+?$/.test(x.textContent.trim()));
          const badgeEl = [...document.querySelectorAll('#dock .sec-tile[data-sec="chats"] .sec-bg, .dbg, [data-app-badge]')].find(vis);
          return { rows, head: nEl ? nEl.textContent.trim() : '', headText: head ? head.textContent.trim().slice(0, 80) : '', badge: badgeEl ? badgeEl.textContent.trim() : '', model: window.WizCore?.workspaceNav?.counts?.wizard ?? null };
        });
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const back = () => page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        await vis('.ch-list [data-chopen="qa-u1"]').waitFor({ timeout: 15000 });
        await nap(800);

        const T = THREADS['qa-r1'];
        const step = async name => {
          await page.evaluate(() => window.WizLive.refresh()); await nap(2500);
          const st = entry.steps[name] = await look(); await shot(name);
          return { row: st.rows.find(r => r.id === 'qa-r1') || null, head: st.head, model: String(st.model), badge: st.badge, bg: st.bg };
        };
        const check = (got, want, why) => {
          if (want === null) assert.equal(got.row, null, why + ': not in Inbox ' + JSON.stringify(got));
          else { assert.ok(got.row, why + ': in Inbox ' + JSON.stringify(got)); assert.equal(got.row.bold, want, `${why}: bold ${want}`); assert.equal(got.row.unread, want, `${why}: unread background ${want}`); }
          const n = want ? '4' : '3';
          assert.equal(got.head, n, `${why}: Inbox count ${n}`); assert.equal(got.model, n, `${why}: badge count ${n}`);
          if (got.badge) assert.equal(got.badge, n, `${why}: drawn badge ${n}`);
        };
        check(await step('0-read'), false, 'read chat');
        T.archived = true; T.silent = Date.now() / 1000; T.quiet = true;
        check(await step('1-silent-while-archived'), null, 'silent follow-up');
        T.msgs.push(['assistant', 'The seeds arrived.', (Date.now() - T.at) / 1000]); T.archived = false; delete T.silent;
        const replied = await step('2-reply');
        if (BROKEN) check(replied, false, 'baseline: the reply looks read');
        else {
          check(replied, true, 'visible reply');
          if (phone) {
            await page.locator('#dock .sec-tile[data-sec="home"]').click(); await nap(1200);
            await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1200);
          } else { await page.reload(); await page.waitForFunction(() => window.__wux && window.WizLive?.ok); await page.evaluate(() => __wux.openChatsList?.()); await nap(1500); }
          check(await step('3-returned'), true, 'back at the Inbox');
          T.silent = Date.now() / 1000;
          check(await step('4-silent-after'), true, 'a later silent run');
          await vis('.ch-list [data-chopen="qa-r1"]').click();
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText('The seeds arrived.').first().waitFor({ timeout: 10000 });
          await nap(800); await back();
          check(await step('5-opened'), false, 'opened');
          await page.evaluate(() => window.WizLive.markUnread(['qa-r1']));
          check(await step('6-marked-unread'), true, 'Mark unread');
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; if (page) { entry.body = (await page.locator('body').innerText().catch(() => '')).slice(0, 1500); await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
