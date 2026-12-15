'use strict';
// Alert cards in one row (wizard-ux issue 2925, on for everyone) in a real browser, disposable synthetic box.
// For every shell (AI apps 1440, Classic 820 = a narrow desktop pane, phone 393 and 320) and skin (dark Nebula, light
// Obsidian), a grouped alert and a single one with Open <App>: the open card's ring (quieter than --ac-y), where the
// buttons sit (main button's left edge = the words' left edge; Later and Done together at the card's right inset; one
// baseline when they fit; nothing clipped or overflowing), the hat on the main button, the gap above the row, the DOM
// order of the buttons, and that Later and Done still act. QA_AGENT=<long name> tries a long agent name. Shots in QA_OUT.
// Phone (wizard-ux issue 2993): rows stacked with at least 16px of empty space under the main button, tapping that gap
// does nothing, Later/Done start at the words' edge, and the main button's hat and label sit about 18px from its edges
// and 8px apart (QA_SHELLS=phone-landscape: Open <App> still on its own row). A shell ending in '-larger' runs with
// Settings > Look > Text size: Larger.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://alert-card-row-2925.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-card-row-evidence');
const SHELLS = (process.env.QA_SHELLS || 'aiapps,classic-narrow,phone-393,phone-320').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const AGENT = process.env.QA_AGENT || '';
const VIEW = { aiapps: [1440, 960], classic: [1440, 960], 'classic-narrow': [820, 900], phone: [412, 915], 'phone-393': [393, 852], 'phone-320': [320, 700], 'phone-landscape': [852, 393] };
const HAT_INK = 14.08 * 1394 / 1876; // the hat's ink width: mask 88% of its 16px box tall, the artwork's 1394x1876 ratio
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
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const larger = shell.endsWith('-larger'), view = VIEW[shell.replace(/-larger$/, '')];
      const phone = shell.startsWith('phone'), stem = `${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], marks: [], sends: [] }; report.cases.push(entry);
      NOTES = notesFresh();
      const context = await browser.newContext({ viewport: { width: view[0], height: view[1] }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...Object.fromEntries((process.env.QA_MIX || '').split(',').filter(Boolean).map(t => [t, true])) };
        await context.addInitScript(({ shell, skin, mix, larger }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell.startsWith('phone') ? 'phone' : 'desktop', 'wux.shell': shell.startsWith('phone') ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell.startsWith('aiapps') ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
          if (larger) localStorage.setItem('wos.text-size.v1', 'larger');
        }, { shell, skin, mix, larger });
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
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: AGENT ? { agent: { name: AGENT } } : {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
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
        await page.evaluate(() => { window.WizCanOpen = () => true; });
        await vis('.ch-list [data-chnotif-group]').waitFor({ timeout: 15000 }); await nap(500);
        const card = () => page.evaluate(() => {
          const c = [...document.querySelectorAll('.ch-acard.is-open')].find(n => n.getClientRects().length); if (!c) return null;
          const R = n => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, r: Math.round(r.right * 10) / 10, b: Math.round(r.bottom * 10) / 10, w: Math.round(r.width), h: Math.round(r.height) }; };
          const text = c.querySelector('.ch-acard-body .bub'), range = document.createRange(); range.selectNodeContents(text); const tr = range.getClientRects()[0];
          const geo = b => { const s = b.querySelector('span'), h = b.querySelector('.sgi.sg-hat'); if (!s || !h) return null; const rr = document.createRange(); rr.selectNodeContents(s); const lines = [...rr.getClientRects()], hr = h.getBoundingClientRect();
            return { hatX: hr.x, hatR: hr.right, hatW: hr.width, labelX: Math.min(...lines.map(l => l.x)), labelR: Math.max(...lines.map(l => l.right)), lines: new Set(lines.map(l => Math.round(l.y))).size }; };
          const btns = [...c.querySelectorAll('.ch-acard-acts button')].map(b => { const s = b.querySelector('span'); return { a: b.dataset.chact, label: b.textContent.trim(), ...R(b), geo: geo(b), fs: getComputedStyle(s || b).fontSize, clip: b.scrollWidth > b.clientWidth + 1 || (s && s.scrollWidth > s.clientWidth + 1), hat: !!b.querySelector('.sgi.sg-hat'), svg: !!b.querySelector('svg'), hatBg: b.querySelector('.sgi.sg-hat') ? getComputedStyle(b.querySelector('.sgi.sg-hat')).backgroundColor : '', ink: getComputedStyle(b).color, bg: getComputedStyle(b).backgroundColor }; });
          const cs = getComputedStyle(c);
          return { card: R(c), ring: cs.boxShadow, bg: cs.backgroundColor, textX: Math.round(tr.x * 10) / 10, textBottom: Math.round(text.getBoundingClientRect().bottom * 10) / 10, btns, overflow: c.scrollWidth > c.clientWidth + 1,
            yellow: getComputedStyle(document.documentElement).getPropertyValue('--ac-y').trim(), badge: getComputedStyle(c.querySelector('.ch-acard-n')).backgroundColor, time: getComputedStyle(c.querySelector('.ch-acard-h time')).color,
            closed: [...document.querySelectorAll('.ch-acard:not(.is-open)')].filter(n => n.getClientRects().length).map(n => getComputedStyle(n).boxShadow)[0] || '' };
        });
        const check = (m, name) => {
          const pri = m.btns.find(b => b.a === 'resolve'), later = m.btns.find(b => b.a === 'snooze'), done = m.btns.find(b => b.a === 'done'), app = m.btns.find(b => b.a === 'app');
          assert.ok(pri && later && done, name + ': the three buttons ' + JSON.stringify(m.btns.map(b => b.a)));
          for (const b of m.btns) { assert.ok(!b.clip, name + ': label not clipped ' + b.label); assert.ok(b.x >= m.card.x - 0.5 && b.r <= m.card.r + 0.5, name + ': inside the card ' + b.label); assert.ok(b.h >= 36, name + ': touch target ' + b.label + ' ' + b.h); }
          assert.ok(!m.overflow, name + ': no overflow');
          assert.deepEqual(m.btns.map(b => b.a), app ? ['resolve', 'app', 'snooze', 'done'] : ['resolve', 'snooze', 'done'], name + ': DOM (focus) order');
          assert.ok(Math.abs(pri.x - m.textX) <= 1, `${name}: main button starts at the text edge (${pri.x} vs ${m.textX})`);
          assert.ok(pri.hat && !pri.svg, name + ': hat, no sparkles'); assert.equal(pri.hatBg, pri.ink, name + ': hat in the button ink');
          assert.ok(Math.abs(later.y - done.y) < 1 && done.x > later.x && done.x - later.r < 12, name + ': Later then Done together');
          const oneRow = Math.abs(later.y - pri.y) < 1 && (!app || Math.abs(app.y - pri.y) < 1);
          const below = m.btns.filter(b => b !== pri && b.y > pri.y + 1), clear = below.length ? Math.round((Math.min(...below.map(b => b.y)) - pri.b) * 10) / 10 : null;
          if (phone) {
            // issue 2993: main button alone on its row, 16px+ of nothing under it, the pair at the words' edge
            assert.ok(!oneRow && below.length === m.btns.length - 1, name + ': main button alone on its row');
            assert.ok(clear >= 16, `${name}: at least 16px under the main button (${clear})`);
            if (app) assert.ok(later.y - app.b >= 16 && Math.abs(app.x - m.textX) <= 1, `${name}: Open App on its own row, 16px above Later/Done (${later.y - app.b})`);
            assert.ok(Math.abs(later.x - m.textX) <= 1, `${name}: Later starts at the text edge (${later.x} vs ${m.textX})`);
            assert.ok(Math.abs(done.x - later.r - 8) <= 1, `${name}: Later/Done keep their 8px (${done.x - later.r})`);
            const k = pri.geo, hatL = k.hatX + (k.hatW - HAT_INK) / 2, hatR = k.hatR - (k.hatW - HAT_INK) / 2;
            const ins = { left: Math.round((hatL - pri.x) * 10) / 10, gap: Math.round((k.labelX - hatR) * 10) / 10, right: Math.round((pri.r - k.labelR) * 10) / 10 };
            assert.ok(Math.abs(ins.left - 18) <= 1.5 && Math.abs(ins.gap - 8) <= 1.5, `${name}: hat 18px in, 8px from the label ${JSON.stringify(ins)}`);
            if (k.lines === 1) assert.ok(Math.abs(ins.right - 18) <= 1.5, `${name}: label 18px from the right edge ${JSON.stringify(ins)}`);
            else assert.ok(ins.right >= 16.5, `${name}: a wrapped label keeps its right inset ${JSON.stringify(ins)}`);
            assert.ok(pri.h >= 40, `${name}: roomier main button (${pri.h})`);
            assert.equal(k.hatW, 16, name + ': hat not resized');
            return { oneRow, clear, ins, priH: pri.h, gap: Math.round((pri.y - m.textBottom) * 10) / 10 };
          }
          assert.ok(Math.abs((m.card.r - done.r) - 14) <= 1, `${name}: Done at the right inset (${m.card.r - done.r})`);
          if (!oneRow) assert.ok(clear >= 16, `${name}: a wrapped desktop row keeps 16px under the main button (${clear})`);
          if (oneRow) assert.ok(Math.abs((pri.y + pri.h / 2) - (later.y + later.h / 2)) < 1, name + ': one baseline');
          return { oneRow, clear, gap: Math.round((pri.y - m.textBottom) * 10) / 10 };
        };
        const results = {};
        // the grouped deck
        await vis('.ch-list [data-chnotif-group]').click(); await vis('.ch-notif-thread .ch-acards').waitFor({ timeout: 10000 }); await nap(800);
        let m = await card(); entry.group = m; results.group = check(m, 'group'); await shot('group');
        if (phone) {
          // issue 2993: a tap in the gap under the main button does neither action (nothing sent, marked or opened)
          await page.evaluate(() => [...document.querySelectorAll('.ch-acard.is-open [data-chact="resolve"]')].find(n => n.getClientRects().length).scrollIntoView({ block: 'center' })); await nap(300);
          m = await card();
          const pri = m.btns.find(b => b.a === 'resolve'), next = Math.min(...m.btns.filter(b => b.y > pri.y + 1).map(b => b.y));
          const marks0 = entry.marks.length, sends0 = entry.sends.length, draft0 = await page.evaluate(() => [...document.querySelectorAll('textarea')].map(t => t.value).join('|'));
          const tx = pri.x + Math.min(pri.w, 150) / 2, ty = (pri.b + next) / 2;
          entry.gapHit = await page.evaluate(([x, y]) => { const n = document.elementFromPoint(x, y); return n ? (n.closest('button') ? 'button:' + n.closest('button').dataset.chact : n.className || n.tagName) : ''; }, [tx, ty]);
          assert.ok(/ch-acard-acts|ch-acard-row/.test(entry.gapHit), 'the gap is the empty action area, no button: ' + entry.gapHit);
          // a finger tap (Chromium's touch adjustment would hand it to the nearest button) on every 2px row of the gap
          entry.gapTaps = [];
          for (let y = pri.b + 1; y < next - 0.5; y += 2) { await page.touchscreen.tap(tx, y); entry.gapTaps.push(Math.round(y - pri.b)); await nap(250); }
          await page.mouse.click(tx, ty); await nap(700);
          assert.equal(entry.marks.length, marks0, 'tapping the gap marks nothing'); assert.equal(entry.sends.length, sends0, 'tapping the gap sends nothing');
          assert.equal(await page.evaluate(() => [...document.querySelectorAll('textarea')].map(t => t.value).join('|')), draft0, 'tapping the gap fills no composer');
          const still = await card(); assert.ok(still && Math.abs(still.card.y - m.card.y) < 1, 'the same card stays open');
        }
        // Later on the open card, then Done on the next: they still act
        const before = entry.marks.length;
        await vis('.ch-acard.is-open [data-chact="snooze"]')[phone ? 'tap' : 'click'](); await nap(900);
        assert.ok(entry.marks.slice(before).some(x => x.read && x.ids.includes('qa-o1')), 'Later marks it read');
        await vis('.ch-acard.is-open [data-chact="done"]')[phone ? 'tap' : 'click'](); await nap(900);
        assert.ok(entry.marks.slice(before).some(x => x.archived && x.ids.includes('qa-o2')), 'Done archives it');
        // keyboard: Enter on the focused main button asks the agent (the composer gets the alert), as before
        await page.evaluate(() => [...document.querySelectorAll('.ch-acard.is-open [data-chact="resolve"]')].find(n => n.getClientRects().length).focus());
        entry.focused = await page.evaluate(() => document.activeElement?.dataset.chact || '');
        assert.equal(entry.focused, 'resolve');
        await page.keyboard.press('Tab'); entry.tabNext = await page.evaluate(() => document.activeElement?.dataset.chact || '');
        assert.equal(entry.tabNext, 'snooze', 'Tab from the main button goes to Later');
        await back(); await nap(700);
        // a single alert with Open <App>
        await vis('.ch-list [data-chnotif="qa-mail"]').click(); await vis('.ch-notif-thread .ch-acards').waitFor({ timeout: 10000 }); await nap(800);
        m = await card(); entry.single = m; results.single = check(m, 'single'); await shot('single');
        assert.ok(m.btns.some(b => b.a === 'app' && /^Open Mail$/.test(b.label)), 'Open <App> is there: ' + JSON.stringify(m.btns.map(b => b.label)));
        entry.results = results;
        assert.notEqual(m.ring, m.closed, 'ring differs from a closed card'); assert.ok(!m.ring.includes(m.yellow), 'ring is not the full yellow');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });

