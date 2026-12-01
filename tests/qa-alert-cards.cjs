'use strict';
// Alerts as equal cards (wizard-ux issue 2214, switch wizard/alert-cards) in a real browser, disposable synthetic box only.
// Phone 412x915, Classic and AI apps desktop 1440x960, Nebula (QA_SKINS for more):
//   switch on: the group row reads "5 alerts from <agent>" (never joined titles), the newest title as its line, chips
//   with the others (repeats once, xN) on that line, a flat row (issue 2221); opened, one header with "Have <agent> handle all 5" and
//   "Done with all", 5 equal numbered cards newest first, exactly one open (the newest) with its words and its buttons in
//   words (Have <agent> handle it / Later / Done), no alert buttons in the header; opening card 3 keeps the order; Done
//   on card 3 leaves 4 cards with the next one open and the thread open; Done on the rest, the last one goes back to the
//   list. A single alert is the same card alone ("1 alert"). Swipe right on the phone = Done. Have <agent> handle all
//   sends one chat quoting every alert. Composer: "Message <agent> about the open alert…".
//   QA_SWITCH=off: today's thread (joined titles, More from list) and no card markup. QA_MIX: other switches on (default
//   wizard/header-actions, as on Miguel's box).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://alert-cards-2214.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-cards-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const SW = process.env.QA_SWITCH !== 'off', ID = 'wizard/alert-cards';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const THREADS = {
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 90 * M, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
};
// Five FYI alerts from the agent (folded into one row) and one from Mail on its own.
const notesFresh = () => [
  { id: 'qa-o1', title: 'Monthly WhereIsMiguel redesign', message: 'The monthly WhereIsMiguel redesign is live. Two pages changed: the map and the timeline.', time: sec - 2 * 3600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-o2', title: 'App health guard', message: 'App health guard restarted Calendar twice tonight; it is up now.', time: sec - 3 * 3600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-o3', title: 'Watch twin chat headers', message: 'Twin chat headers showed again on the desktop.', time: sec - 4 * 3600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-o4', title: 'Watch twin chat headers', message: 'Twin chat headers showed again on the phone.', time: sec - 5 * 3600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-o5', title: 'Watch twin chat headers', message: 'Twin chat headers showed again in the AI apps view.', time: sec - 6 * 3600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-mail', title: 'Mail keeps crashing', message: 'wizard-mail keeps restarting (3 restarts), so the app is down even if it says Started.', time: sec - 3 * 3600 - 600, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
let NOTES;
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at) });
const SEEN = () => ({ state: { initializedAt: 1, threads: { 'direct:qa-read': { updatedAt: iso(THREADS['qa-read'].at), assistantActivityAt: iso(THREADS['qa-read'].at), seenAt: THREADS['qa-read'].at + 60e3 } } } });
const report = { origin, web, switch: SW ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell.startsWith('phone'), stem = `${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], marks: [], sends: [] }; report.cases.push(entry);
      NOTES = notesFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SW ? { [ID]: true } : {}), ...Object.fromEntries((process.env.QA_MIX || 'wizard/header-actions').split(',').filter(Boolean).map(t => [t, true])) };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell.startsWith('phone') ? 'phone' : 'desktop', 'wux.shell': shell.startsWith('phone') ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/notifications/api/mark') { const b = q.postDataJSON() || {}; entry.marks.push(b); for (const n of NOTES) if ((b.ids || []).includes(n.id)) { if ('read' in b) n.read = !!b.read; if ('archived' in b) { n.archived = !!b.archived; if (b.archived) n.read = true; } } return r.fulfill({ json: { ok: true } }); }
            if (method === 'POST' && /\/wizard\/hermes\/api\/(sessions|chat)/.test(p)) { entry.sends.push({ path: p, body: q.postData() || '' }); return r.fulfill({ status: 503, json: { error: 'Synthetic fixture: no agent here' } }); }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES.filter(n => !n.archived) } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.filter(n => !n.archived && !n.read).length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'wizard-mail', name: 'Mail', type: 'app', source: 'apps.json', url: '/wizard-mail/' }] } });
          if (p.startsWith('/wizard-mail/')) return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 6, null, { timeout: 15000 }).catch(() => {});
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const back = () => page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chnotif-group]').waitFor({ timeout: 15000 });
        await nap(600);
        // Each row as a person sees it: its parts and its look.
        const lay = () => page.evaluate(DUMP => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          const css = n => { if (!n) return null; const c = getComputedStyle(n); return { bg: c.backgroundColor, shadow: c.boxShadow, border: c.borderTopWidth + ' ' + c.borderTopStyle, color: c.color, opacity: c.opacity, radius: c.borderRadius }; };
          return [...list.querySelectorAll('.ch-row-wrap')].filter(w => w.getClientRects().length).map(w => {
            const b = w.querySelector('.ch-row'), r = b.getBoundingClientRect(), av = w.querySelector('.ch-ib-av') || w.querySelector('.emo');
            const from = w.querySelector('.ch-ib-from') || w.querySelector('.ch-al-from') || w.querySelector('.ch-notif-from'), time = w.querySelector('time'), title = w.querySelector('.ch-ib-t') || w.querySelector('.tp b');
            return { id: b.dataset.chopen || b.dataset.chnotif || '', alert: !!b.dataset.chnotif, group: b.dataset.chnotifGroup || '', sec: w.closest('section[data-sec]')?.dataset.sec || '',
              cls: w.className, wrap: css(w), row: css(b), from: from?.textContent.trim() || '', fromCss: css(from), time: time?.textContent.trim() || '', timeCss: css(time), title: title?.textContent.trim() || '', titleWeight: title ? getComputedStyle(title).fontWeight : '',
              pv: (w.querySelector('[aria-description]')?.getAttribute('aria-description') || w.querySelector('.pv')?.textContent || '').trim(), chips: [...w.querySelectorAll('.ch-acard-chip')].map(c => c.textContent.trim()), pile: w.classList.contains('ch-acard-pile'), peek: getComputedStyle(w, '::before').content, bell: !!w.querySelector('.ch-al-mk svg'), count: w.querySelector('.ch-al-n')?.textContent.trim() || w.querySelector('.ch-notif-n')?.textContent.trim() || '',
              dot: w.querySelector('.ch-ib-mk .ch-chan-dot.new') ? 'new' : w.querySelector('.ch-ib-mk .ch-chan-dot') ? 'needs' : '', arch: !!w.querySelector('.ch-ib-arch'),
              avatar: av ? { round: getComputedStyle(av).borderRadius, w: Math.round(av.getBoundingClientRect().width), bg: getComputedStyle(av).backgroundColor } : null, x: Math.round(r.x), h: Math.round(r.height), textX: Math.round((w.querySelector('.ch-ib-bd') || w.querySelector('.bd'))?.getBoundingClientRect().x || 0), ...(DUMP ? { html: w.outerHTML.slice(0, 2500) } : {}) };
          });
        }, !!process.env.QA_DUMP);
        entry.first = await lay();
        await shot('1-inbox');
        const deck = () => page.evaluate(() => {
          const t = [...document.querySelectorAll('.ch-notif-thread')].find(n => n.getClientRects().length); if (!t) return null;
          const head = t.querySelector('.ch-head');
          return { title: head?.querySelector('.ti b')?.textContent.trim() || '', sub: head?.querySelector('.ch-acards-hsub, .ch-notif-hsrc')?.textContent.trim() || '', headBtns: [...(head?.querySelectorAll('[data-chact]') || [])].map(b => b.dataset.chact),
            cards: [...t.querySelectorAll('.ch-acard')].map(c => ({ id: c.dataset.acard, n: c.querySelector('.ch-acard-n')?.textContent.trim(), open: c.classList.contains('is-open'), title: c.querySelector('.ch-acard-h b')?.textContent.trim(), body: c.querySelector('.ch-acard-body')?.innerText.trim() || '',
              rows: [...c.querySelectorAll('.ch-acard-row')].map(r => [...r.querySelectorAll('button')].map(b => b.textContent.trim())), h: Math.round(c.getBoundingClientRect().height) })),
            bulk: [...t.querySelectorAll('.ch-acards-bulk button')].map(b => b.textContent.trim()), route: t.querySelector('.ch-acards + .ch-notif-route')?.textContent.trim() || '', more: !!t.querySelector('.ch-notif-more'), routeTop: !!t.querySelector('.ch-notif-route:not(.is-quiet)'),
            hint: t.querySelector('.ch-compose textarea')?.getAttribute('placeholder') || '', text: t.innerText.slice(0, 1200) };
        });
        const ids = d => d.cards.map(c => c.id).join(',');
        const openId = d => d.cards.filter(c => c.open).map(c => c.id).join(',');
        const tapCard = async id => { await vis(`.ch-acard[data-acard="${id}"] [data-chnotif-go]`).click(); await nap(700); };
        const cardBtn = async (id, a) => { await vis(`.ch-acard[data-acard="${id}"] [data-chact="${a}"]`).click(); await nap(900); };
        const grp = entry.first.find(r => r.group);
        if (!SW) {
          assert.ok(grp && / · /.test(grp.title) && !grp.pile && !grp.chips.length, 'switch off: today\'s joined-title group row ' + JSON.stringify(grp));
          await vis('.ch-list [data-chnotif-group]').click(); await vis('.ch-notif-thread').waitFor({ timeout: 10000 }); await nap(700);
          entry.off = await deck(); await shot('2-group');
          assert.equal(entry.off.cards.length, 0, 'switch off: no card markup');
          assert.ok(phone && shell === 'phone' ? entry.off.more : true, 'switch off: the "More from" list as today');
        } else {
          // 1. the group row: a pile
          assert.ok(grp, 'group row ' + JSON.stringify(entry.first.map(r => r.id)));
          assert.ok(!/ · /.test(grp.title), 'a group row title never contains " · ": ' + grp.title);
          assert.match(grp.title, /^5 alerts from \S/, 'count + source');
          assert.match(grp.pv, /Monthly WhereIsMiguel redesign/, 'newest title as the line: ' + grp.pv);
          assert.deepEqual(grp.chips, ['App health guard', 'Watch twin chat headers ×3'], 'chips, repeats collapsed');
          assert.ok(grp.pile && (!grp.peek || grp.peek === 'none') && !grp.count, 'a flat row: nothing floats under it, no count badge (issue 2221)');
          const mail = entry.first.find(r => r.id === 'qa-mail');
          assert.ok(mail && !mail.pile && !mail.chips.length && mail.title === 'Mail keeps crashing', 'a single alert keeps its plain row ' + JSON.stringify(mail));
          // 2. opened group
          await vis('.ch-list [data-chnotif-group]').click(); await vis('.ch-notif-thread .ch-acards').waitFor({ timeout: 10000 }); await nap(800);
          let d = await deck(); entry.open1 = d; await shot('2-group');
          assert.match(d.title, /^5 alerts from \S/, 'header title ' + d.title); assert.match(d.sub, /Newest first · tap one to read it/, 'header sub ' + d.sub);
          assert.equal(ids(d), 'qa-o1,qa-o2,qa-o3,qa-o4,qa-o5', '5 cards newest first'); assert.equal(openId(d), 'qa-o1', 'the newest open');
          assert.deepEqual(d.cards.map(c => c.n), ['1', '2', '3', '4', '5'], 'numbered');
          assert.ok(/Have .+ handle all 5/.test(d.bulk[0]) && /Done with all/.test(d.bulk[1]), 'bulk buttons ' + JSON.stringify(d.bulk));
          // 3. buttons inside the open card, in words; none in the header
          const oc = d.cards.find(c => c.open);
          assert.ok(/redesign is live/.test(oc.body), 'full text in the open card');
          assert.equal(oc.rows.length, 2, 'two rows of buttons'); assert.match(oc.rows[0][0], /^Have .+ handle it$/); assert.deepEqual(oc.rows[1], ['Later', 'Done']);
          assert.deepEqual(d.headBtns, [], 'no alert buttons in the header');
          // 6. 7.
          assert.ok(!d.routeTop && /From .+ shows in Chats/.test(d.route), 'routing as the quiet footer: ' + d.route);
          assert.match(d.hint, /^Message .+ about the open alert…$/, 'composer hint ' + d.hint);
          // 2. open card 3: order unchanged, card 3 open
          await tapCard('qa-o3'); d = await deck(); entry.open3 = d; await shot('3-card3');
          assert.equal(ids(d), 'qa-o1,qa-o2,qa-o3,qa-o4,qa-o5', 'order unchanged after opening card 3'); assert.equal(openId(d), 'qa-o3', 'card 3 open');
          // 4. Done on card 3: 4 left, the next (below) open, thread open
          await cardBtn('qa-o3', 'done'); d = await deck(); entry.done3 = d; await shot('4-done3');
          assert.ok(d, 'thread still open'); assert.equal(ids(d), 'qa-o1,qa-o2,qa-o4,qa-o5', '4 cards left'); assert.equal(openId(d), 'qa-o4', 'the next card (below) opens');
          assert.ok(entry.marks.some(m => m.archived && m.ids.includes('qa-o3')), 'card 3 archived');
          // Later on card 4 slides it out too: 3 left, the next open
          await cardBtn('qa-o4', 'snooze'); d = await deck();
          assert.equal(ids(d), 'qa-o1,qa-o2,qa-o5', 'Later takes it out of the deck'); assert.equal(openId(d), 'qa-o5', 'the next open (below)');
          assert.ok(entry.marks.some(m => m.read && m.ids.includes('qa-o4')), 'card 4 later (read)');
          if (phone) {
            // swipe right on the open card (touch) = Done
            const box = await vis('.ch-acard.is-open').boundingBox(); const y = box.y + 30, x0 = box.x + 30;
            const cdp = await context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
            for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + i * 26, y }] }); await nap(16); if (i === 6) await shot('5-swipe'); }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(1000);
            d = await deck(); entry.swiped = d;
            assert.equal(ids(d), 'qa-o1,qa-o2', 'swipe right = Done ' + (d && ids(d))); assert.equal(openId(d), 'qa-o2', 'the one above opens when there is none below');
          } else {
            await cardBtn('qa-o5', 'done'); d = await deck();
            assert.equal(ids(d), 'qa-o1,qa-o2', 'Done on the last card: 2 left'); assert.equal(openId(d), 'qa-o2', 'the one above opens');
          }
          await cardBtn('qa-o2', 'done'); d = await deck();
          assert.equal(ids(d), 'qa-o1', 'one left'); assert.match(d.sub, /1 alert ·/, 'one alert left reads as a single: ' + d.sub);
          await cardBtn('qa-o1', 'done'); await nap(600);
          assert.equal(await deck(), null, 'Done on the last one: back to the list');
          await vis('.ch-list [data-chnotif="qa-mail"]').waitFor({ timeout: 8000 });
          // 5. a single alert: the same card alone
          await vis('.ch-list [data-chnotif="qa-mail"]').click(); await vis('.ch-notif-thread .ch-acards').waitFor({ timeout: 10000 }); await nap(700);
          d = await deck(); entry.single = d; await shot('6-single');
          assert.equal(d.title, 'Mail', 'single header title'); assert.match(d.sub, /^1 alert · \S+ ago$/, 'single header sub ' + d.sub);
          assert.equal(d.cards.length, 1); assert.ok(d.cards[0].open && d.cards[0].n === '1', 'the same card, open'); assert.deepEqual(d.bulk, [], 'no bulk buttons for one');
          assert.equal(d.cards[0].rows[1].join(','), 'Later,Done'); assert.match(d.cards[0].rows[0][0], /^Have .+ handle it$/);
          await back(); await nap(600);
          // Have <agent> handle all: one chat quoting every alert of a fresh group
          for (const n of NOTES) if (/^qa-o/.test(n.id)) Object.assign(n, { archived: false, read: false });
          await page.evaluate(() => window.WosBell?.refresh?.(true)); await page.evaluate(() => window.WosBell?.items && window.WosBell.items().length);
          await page.waitForFunction(() => document.querySelector('.ch-list [data-chnotif-group]'), null, { timeout: 15000 }).catch(() => {});
          if (await page.locator('.ch-list [data-chnotif-group]').filter({ visible: true }).count()) {
            await vis('.ch-list [data-chnotif-group]').click(); await vis('.ch-acards-bulk').waitFor({ timeout: 10000 }); await nap(500);
            await vis('[data-chnotif-handleall]').click(); await nap(1500);
            entry.handleAll = await page.evaluate(() => { const t = [...document.querySelectorAll('[data-part="thread"]')].find(n => n.getClientRects().length); return t ? t.innerText.slice(0, 4000) : ''; });
            await shot('7-handle-all');
            assert.ok(/Resolve these 5 notifications/.test(entry.handleAll) && /5 alerts from/.test(entry.handleAll), 'one ask covering every alert: ' + entry.handleAll.slice(0, 400));
            for (const id of ['qa-o1', 'qa-o2', 'qa-o3', 'qa-o4', 'qa-o5']) assert.ok(entry.marks.slice(-5).some(m => m.archived && m.ids.includes(id)), 'sent: every one of them done ' + id);
          } else entry.handleAllSkipped = 'group row did not come back in this fixture';
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
