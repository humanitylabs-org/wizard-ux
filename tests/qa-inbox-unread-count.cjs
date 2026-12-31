'use strict';
// Inbox count = unread chats (humanitylabs-org/wizard-ux#2895, on for everyone).
// A real browser on a disposable synthetic box (no personal data), phone 412x915 and the standard desktop 1440x960.
// Fixture: three unread chats (one also Needs you), one read chat, one read chat that still Needs you, one pinned read
// chat and one snoozed chat. Asserts:
//   1. the Inbox count and the AI Chats badge both say 3 (distinct unread chats, never read / pinned / snoozed rows);
//   2. exactly the unread titles are bold; the read Needs you chat is not bold and keeps its orange mark; the unread
//      Needs you chat is bold and orange;
//   3. opening the unread Needs you chat makes both counts 2, unbolds its title, keeps its orange mark, keeps it in Inbox;
//   4. Mark unread brings it back to 3 and bold; a new reply on a read chat makes it 3 too;
//   5. snoozing an unread chat drops it from the count (2), restoring it brings it back; archiving one drops it;
//   6. (humanitylabs-org/wizard-ux#3376) a read chat's row menu offers Mark unread whatever its age: from today, 2 days
//      ago (one of them still Needs you) and 9 days ago (past "archive after"). The tap makes the title bold and the
//      count one higher, writes only the read state, and leaves the row's place and its orange mark; the menu then offers
//      no second Mark unread, Send to inbox and Archive are as before, and opening the chat makes it read again.
// Usage: QA_PLAYWRIGHT=<module> [QA_SHELLS=phone,desktop] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-inbox-unread-count.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://inbox-unread-2895.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-unread-count-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
let THREADS, SEEN;
const fresh = () => ({
  'qa-u1': { title: 'Weather tomorrow', at: now - 5 * M, msgs: [['user', 'Weather tomorrow?', 0], ['assistant', 'Sunny, 18 degrees, light wind.', 30]] },
  'qa-u2': { title: 'Dentist slot', at: now - 10 * M, msgs: [['user', 'Find a dentist slot', 0], ['assistant', 'Thursday 10:00 is free.', 30], ['assistant', 'Friday 9:00 too.', 40]] },
  'qa-u3': { title: 'Approve the invoice', status: 'waiting_for_approval', at: now - 15 * M, msgs: [['user', 'Pay the invoice', 0], ['assistant', 'Shall I pay the 40 euro invoice?', 30]] },
  'qa-r1': { title: 'Garden plan', at: now - 30 * M, read: true, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
  'qa-r2': { title: 'Choose a hotel', status: 'waiting_for_approval', at: now - 40 * M, read: true, msgs: [['user', 'Book a hotel', 0], ['assistant', 'Which of the two hotels?', 30]] },
  'qa-o2': { title: 'Kitchen paint', at: now - 48 * 60 * M, read: true, msgs: [['user', 'Pick a kitchen paint', 0], ['assistant', 'Warm white fits best.', 30]] },
  'qa-o3': { title: 'Renew the passport', at: now - 50 * 60 * M, read: true, attention: { state: 'needs_you', ask: 'Which photo shall I use?' }, msgs: [['user', 'Renew my passport', 0], ['assistant', 'Which photo shall I use?', 30]] },
  'qa-o9': { title: 'Holiday ideas', at: now - 9 * 24 * 60 * M, read: true, msgs: [['user', 'Ideas for a holiday', 0], ['assistant', 'Walking in the hills.', 30]] },
  'qa-p1': { title: 'Shopping list', at: now - 50 * M, read: true, pinned: true, msgs: [['user', 'Keep my shopping list', 0], ['assistant', 'Milk, eggs, bread.', 30]] },
  'qa-s1': { title: 'Car service', at: now - 60 * M, snoozed: true, msgs: [['user', 'When is the car service?', 0], ['assistant', 'Next Tuesday.', 30]] },
});
const lastAt = s => s.at + (s.msgs.at(-1)?.[2] || 0) * 1e3;
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(lastAt(s)), updatedAt: iso(lastAt(s)), last_active: lastAt(s) / 1000, message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '',
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.archived ? { archived: true } : {}) });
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
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.chats.pinned.v2': JSON.stringify(['qa-p1']), 'wos.chats.pinned.migrated.v1': '1' })) localStorage.setItem(k, v);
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: SEEN } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, pinnedChats: ['qa-p1'] } });
          if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: dispositions() } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'oldest', channel_total: 0, view: 'list', list_version: 1 } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([sid, s]) => raw(sid, s)), has_more: false } });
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
          const rows = list ? [...list.querySelectorAll('[data-chopen]')].filter(vis).map(r => { const t = r.querySelector('.ch-ib-t') || r; return { id: r.dataset.chopen, bold: +getComputedStyle(t).fontWeight >= 600, mark: r.querySelector('[data-mark]')?.dataset.mark || '' }; }) : [];
          const head = [...document.querySelectorAll('.ch-tbar, .ch-titlebar, [data-morph-key="tbar"]')].find(vis);
          const nEl = head && [...head.querySelectorAll('small, .ch-tb-n, i, b')].find(x => vis(x) && /^\d+\+?$/.test(x.textContent.trim()));
          const badgeEl = [...document.querySelectorAll('#dock .sec-tile[data-sec="chats"] .sec-bg, .dbg, [data-app-badge]')].find(vis);
          return { rows, head: nEl ? nEl.textContent.trim() : '', headText: head ? head.textContent.trim().slice(0, 80) : '', badge: badgeEl ? badgeEl.textContent.trim() : '', model: window.WizCore?.workspaceNav?.counts?.wizard ?? null };
        });
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const back = () => page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        await vis('.ch-list [data-chopen="qa-u1"]').waitFor({ timeout: 15000 });
        await nap(800);
        entry.steps.start = await look(); await shot('1-inbox');
        // Open the unread Needs you chat, then Back.
        await vis('.ch-list [data-chopen="qa-u3"]').click();
        await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Shall I pay the 40 euro invoice?').waitFor({ timeout: 10000 });
        await nap(800); await back(); await nap(1200);
        entry.steps.opened = await look(); await shot('2-opened-needs');
        {
          const s = entry.steps.start, o = entry.steps.opened, row = (st, id) => st.rows.find(r => r.id === id) || {};
          assert.equal(s.head, '3', '1. Inbox count is 3 ' + JSON.stringify(s));
          assert.equal(String(s.model), '3', '1. AI Chats badge count is 3 ' + JSON.stringify(s));
          if (s.badge) assert.equal(s.badge, '3', '1. AI Chats badge shows 3');
          for (const id of ['qa-u1', 'qa-u2', 'qa-u3']) assert.equal(row(s, id).bold, true, `2. ${id} unread is bold`);
          for (const id of ['qa-r1', 'qa-r2', 'qa-p1']) assert.equal(row(s, id).bold, false, `2. ${id} read is not bold ` + JSON.stringify(row(s, id)));
          assert.equal(row(s, 'qa-r2').mark, 'needs', '2. read Needs you keeps its orange mark');
          assert.equal(row(s, 'qa-u3').mark, 'needs', '2. unread Needs you has its orange mark');
          assert.equal(o.head, '2', '3. Inbox count is 2 after opening ' + JSON.stringify(o));
          assert.equal(String(o.model), '2', '3. badge is 2 after opening');
          assert.equal(row(o, 'qa-u3').bold, false, '3. opened chat is no longer bold');
          assert.equal(row(o, 'qa-u3').mark, 'needs', '3. opened chat keeps its orange mark');
        }
        {
          // Mark unread from the row's menu (the shell's own action), then a new reply on a read chat.
          await page.evaluate(() => window.WizLive.markUnread(['qa-u3']));
          await nap(1200); entry.steps.markUnread = await look();
          const mu = entry.steps.markUnread;
          assert.equal(mu.head, '3', '4. Mark unread: count 3 ' + JSON.stringify(mu));
          assert.equal((mu.rows.find(r => r.id === 'qa-u3') || {}).bold, true, '4. Mark unread: bold again');
          THREADS['qa-r1'].msgs.push(['assistant', 'Also plant basil.', 600]);
          await page.evaluate(() => window.WizLive?.refresh?.());
          await nap(2500); entry.steps.reply = await look(); await shot('3-new-reply');
          assert.equal(entry.steps.reply.head, '4', '4. a new reply: count 4 ' + JSON.stringify(entry.steps.reply));
          assert.equal(String(entry.steps.reply.model), '4', '4. a new reply: badge 4');
          // 5. Snooze, restore, archive and a reply in the pinned chat keep header and badge in step.
          const step = async (name, fn, want, check) => {
            await page.evaluate(fn); await nap(1500); const st = entry.steps[name] = await look();
            assert.equal(st.head, want, `5. ${name}: Inbox count ${want} ` + JSON.stringify(st));
            assert.equal(String(st.model), want, `5. ${name}: badge ${want}`);
            if (st.badge) assert.equal(st.badge, want, `5. ${name}: drawn badge ${want}`);
            if (check) check(st);
          };
          await step('snooze', () => window.WizLive.defer('qa-u1'), '3', st => assert.equal((st.rows.find(r => r.id === 'qa-u1') || {}).bold, false, '5. snoozed row is not bold'));
          await shot('4-snoozed');
          await step('restore', () => window.WizLive.restore('qa-u1'), '4');
          await step('archive', () => window.WizLive.archive('qa-u2'), '3', st => assert.ok(!st.rows.some(r => r.id === 'qa-u2'), '5. archived row left Inbox'));
          THREADS['qa-p1'].msgs.push(['assistant', 'Added butter.', 900]);
          await step('pinnedReply', () => window.WizLive.refresh(), '4', st => assert.equal((st.rows.find(r => r.id === 'qa-p1') || {}).bold, true, '5. the pinned chat with a new reply is bold'));
          await shot('5-pinned-reply');
        }
        {
          // 6. Mark unread from the row's own menu, whatever the chat's age (phone: a real finger hold).
          const cdp = await context.newCDPSession(page);
          const menu = async id => {
            const r = page.locator(`.ch-list [data-chopen="${id}"]`).filter({ visible: true }).first();
            await r.scrollIntoViewIfNeeded(); const b = await r.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
            if (phone) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await nap(800); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
            else await r.click({ button: 'right' });
            await vis('.ch-sheet').waitFor({ timeout: 5000 }); await nap(500);
            return page.locator('.ch-sheet button').evaluateAll(l => l.map(n => n.textContent.trim()).filter(Boolean));
          };
          const shut = async () => { await page.keyboard.press('Escape'); await page.locator('.ch-sheet').waitFor({ state: 'detached', timeout: 5000 }); await nap(500); };
          const acts = entry.steps.menus = {};
          for (const id of ['qa-r1', 'qa-o2', 'qa-o3', 'qa-o9']) {
            // (the reply in step 4 left today's chat unread: it is read here first)
            if (id === 'qa-r1') { acts['qa-r1 unread'] = await menu(id); await shut(); await page.evaluate(() => { document.activeElement?.blur(); window.WizLive.markSeen('qa-r1'); }); /* (a list holding focus waits with its repaint) */ await nap(1200); }
            acts[id] = await menu(id); await shot('6-menu-' + id); await shut();
          }
          assert.ok(!acts['qa-r1 unread'].includes('Mark unread'), '6. an unread chat offers no Mark unread ' + JSON.stringify(acts));
          for (const id of ['qa-r1', 'qa-o2', 'qa-o3', 'qa-o9']) assert.ok(acts[id].includes('Mark unread'), `6. ${id} offers Mark unread ` + JSON.stringify(acts));
          let n = Number((await look()).head);
          for (const id of ['qa-r1', 'qa-o2', 'qa-o3', 'qa-o9']) {
            const was = await look(), wrote = entry.writes.length, before = await menu(id);
            await page.locator('.ch-sheet [data-rsact="unread"]').click(); await nap(1500);
            const st = entry.steps['menuUnread-' + id] = await look(), at = (x, k) => x.rows.find(r => r.id === k) || {};
            n++;
            assert.equal(st.head, String(n), `6. ${id}: Inbox count one higher ` + JSON.stringify(st)); assert.equal(String(st.model), String(n), `6. ${id}: badge one higher`);
            assert.equal(at(st, id).bold, true, `6. ${id}: bold`); assert.equal(at(st, id).mark === 'needs', at(was, id).mark === 'needs', `6. ${id}: its Needs you is as it was`);
            assert.deepEqual(st.rows.map(r => r.id), was.rows.map(r => r.id), `6. ${id}: no row moved`);
            assert.deepEqual([...new Set(entry.writes.slice(wrote).map(w => w.method + ' ' + w.path))], ['PUT /wizard/thread-seen'], `6. ${id}: only the read state is written`);
            const after = await menu(id); await shut();
            assert.deepEqual(after, before.filter(t => t !== 'Mark unread'), `6. ${id}: the rest of the menu is unchanged, no second Mark unread`);
          }
          await shot('7-older-unread');
          assert.equal((entry.steps['menuUnread-qa-o3'].rows.find(r => r.id === 'qa-o3') || {}).mark, 'needs', '6. the older Needs you chat keeps its orange mark');
          await page.evaluate(() => window.WizLive.refresh()); await nap(1500);
          assert.equal((await look()).head, String(n), '6. the marks outlive a refresh');
          await vis('.ch-list [data-chopen="qa-o9"]').click(); await nap(1500); if (phone) await back(); await nap(1200);
          const read = entry.steps.readAgain = await look();
          assert.equal((read.rows.find(r => r.id === 'qa-o9') || {}).bold, false, '6. opening the 9-day-old chat reads it');
          assert.equal(read.head, String(n - 1), '6. and the count drops by one');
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
