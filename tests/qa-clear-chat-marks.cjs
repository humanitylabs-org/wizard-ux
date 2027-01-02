'use strict';
// Clearer unread rows and a waiting mark (humanitylabs-org/wizard-ux#3278, on for everyone since Robert's own yes, 27
// Dec 2026; the switch wizard/clear-chat-marks is gone), in a real browser on a disposable synthetic box: phone
// 412x915, desktop 1440x900, narrow desktop 900x800, in Nebula (dark) and Light. Inbox holds four kinds of chat,
// five of them unread (three results, two decisions).
//   1. five rows look unread (bold, brighter title, own background), the count says 5, no green dot, amber only on
//      decisions; a read title stays readable (contrast 4.5:1);
//   2. opening an unread decision: 5 -> 4, the row looks read, the amber dot stays; answering it clears the dot, still 4;
//   3. a new reply, and Mark unread, bring the look and the count back together;
//   4. Sent: the plain arc (running, helper, running with a watcher), a still grey clock (only a watcher), no mark
//      (finished, unread result: Smart inbox); the watcher through reload, trigger, completion and cancellation;
//   5. Sent's badge counts the arcs, never the clock, and is gone while only the clock is left (wizard-ux#3388).
// Usage: QA_PLAYWRIGHT=<module> [QA_SHELLS=phone,desktop,narrow] [QA_SKINS=nebula,obsidian-light] [QA_OUT=dir] node tests/qa-clear-chat-marks.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://clear-chat-marks-3278.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-clear-chat-marks');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const VIEW = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const ask = a => ({ state: 'needs_you', ask: a }), fyi = a => ({ state: 'fyi', ask: a });
const watch = { active: true, count: 1, names: ['Folder watcher'] };
const chat = (title, min, attention, more = {}) => ({ title, at: now - min * M, attention, msgs: [['user', 'Please do it', 0], ['assistant', attention?.ask || 'On it.', 30]], ...more });
const fresh = () => ({
  'u-res1': chat('Weather for the weekend', 5, fyi('Sunny, 18 degrees.')),
  'u-ask1': chat('Approve the ferry booking', 12, ask('Shall I book the 9:40?')),
  'r-res': chat('Garden plan', 20, fyi('Tomatoes by the wall.'), { read: true }),
  'u-res2': chat('Size chart for the tee', 30, fyi('Here is the chart.')),
  'r-ask': chat('Flights to Tokyo in March', 40, ask('Window or aisle?'), { read: true }),
  'u-ask2': chat('Dentist slot for Thursday', 50, ask('9:00 or 14:00?')),
  'u-res3': chat('Competitor scan', 60, fyi('Three found.')),
  's-run': chat('Write the release notes', 4, null, { status: 'running', read: true }),
  's-help': chat('Research the venues', 7, null, { read: true, helper: { phase: 'running', pending: 1 } }),
  's-watch': chat('Watch the photos folder', 9, fyi('I will tell you when files arrive.'), { read: true, follow: watch }),
  's-both': chat('Import and keep watching', 11, null, { status: 'running', read: true, follow: watch }),
});
const DONE = chat('Turn off the lights', 90, fyi('Lights are off.'), { route: 'command' }); // (added for the Smart inbox step: without it a finished chat is in Inbox)
const SENT = ['s-run', 's-help', 's-watch', 's-both', 's-done'];
let T, SEEN;
const lastAt = s => s.at + 30e3, key = id => 'direct:' + id;
const seenRow = s => ({ messageCount: s.msgs.length, status: s.status || 'completed', updatedAt: iso(lastAt(s)), assistantActivityAt: iso(lastAt(s)), seenAt: lastAt(s) + 1e3 });
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(lastAt(s)), updatedAt: iso(lastAt(s)), last_active: lastAt(s) / 1000, last_assistant_at: iso(lastAt(s)),
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)[1], preview_role: s.msgs.at(-1)[0], ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.follow ? { wizard_follow_up: s.follow } : {}), ...(s.helper ? { wizard_helper_status: s.helper } : {}) });
const sentRows = () => SENT.filter(t => T[t]).map((t, i) => ({ id: 'sent_' + 'abcde'[i].repeat(24), at: T[t].at, source: 'typed', text: 'Please do it', route: T[t].route || 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: t, record_id: null, state: T[t].status === 'running' ? 'running' : 'done', wants_reply: true }));
const report = { web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}`, entry = { stem, errors: [], steps: {} }; report.cases.push(entry);
      T = fresh(); SEEN = { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([, s]) => s.read).map(([id, s]) => [key(id), seenRow(s)])) };
      const context = await browser.newContext({ viewport: VIEW[shell], deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      let page;
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone, skin }) => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wux.skin': skin })) localStorage.setItem(k, v);
        }, { phone, skin });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') { const b = q.postDataJSON() || {}; if (b.threads) SEEN = b; return r.fulfill({ json: { ok: true, state: SEEN } }); }
            return r.fulfill({ json: { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: sentRows(), next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: SEEN } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: {} } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.has('channel') ? [] : Object.entries(T).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = T[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: s.at / 1000 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const open = async () => {
          await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else { await page.mouse.move(VIEW[shell].width - 60, 500); await page.evaluate(() => __wux.openChatsList?.()); }
          await vis('.ch-list [data-chopen]').waitFor({ timeout: 15000 });
          await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(900);
        };
        const flip = async (id, on) => {
          await page.evaluate(async ([id, on]) => { const E = window.WosExperience, t = E.state.tweaks.find(x => x.id === id); if (!!t.on !== on) await E.toggle(id, on); }, [id, on]);
          await page.waitForFunction(([id, on]) => (document.documentElement.dataset.tweaks || '').split(' ').includes(id) === on, [id, on]); await nap(900);
        };
        const go = async k => { await vis(`[data-chpill="${k}"]`).click(); await nap(700); };
        const refresh = async () => { await page.evaluate(() => Promise.all([window.WizLive.refresh(), window.WizLive.sentLog?.read?.()])); await nap(1100); };
        const shot = async n => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${stem}-${n}.png`) }); };
        const look = () => page.evaluate(() => {
          const seen = n => n && n.getClientRects().length, list = [...document.querySelectorAll('.ch-list')].find(n => seen(n) && n.querySelector('.ch-ib-wrap'));
          const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
          // the colour painted behind a row: every ancestor's background, page first
          const under = n => { const s = []; for (let e = n; e; e = e.parentElement) { const c = getComputedStyle(e), g = e.closest('.ch-sec-b') && /^linear-gradient\(((?:rgba?|color)\([^)]*\))/.exec(c.backgroundImage); if (g) s.unshift(g[1]); s.unshift(c.backgroundColor); } cx.fillStyle = '#808080'; cx.fillRect(0, 0, 1, 1); for (const c of s) { cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); } return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
          const on = (bg, c) => { cx.fillStyle = `rgb(${bg.join()})`; cx.fillRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
          const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
          const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +((x + .05) / (y + .05)).toFixed(2); };
          const rows = {};
          for (const w of list?.querySelectorAll('.ch-ib-wrap') || []) {
            const b = w.querySelector('[data-chopen]'); if (!b || !seen(b)) continue;
            const t = w.querySelector('.ch-ib-t'), mk = w.querySelector('.ch-ib-mk'), bg = under(w), svg = mk?.querySelector('svg');
            rows[b.dataset.chopen] = { mark: mk?.dataset.mark || '', label: mk?.querySelector('[aria-label]')?.getAttribute('aria-label') || '', green: !!w.querySelector('.new'), dots: w.querySelectorAll('.ch-chan-dot, .ch-sm-in').length,
              lum: +lum(bg).toFixed(4), anim: svg ? getComputedStyle(svg).animationName : '', secs: svg ? getComputedStyle(svg).animationDuration : '', stroke: svg ? ratio(on(bg, getComputedStyle(svg.querySelector('circle')).stroke), bg) : 0,
              weight: +getComputedStyle(t).fontWeight, bg: bg.join(), title: ratio(on(bg, getComputedStyle(t).color), bg) };
          }
          const head = [...document.querySelectorAll('.ch-tbar')].find(seen), n = head && [...head.querySelectorAll('small, .ch-tb-n, .ch-tbar-n, i, b')].find(x => seen(x) && /^\d+$/.test(x.textContent.trim()));
          return { rows, count: n ? n.textContent.trim() : '', badge: String(window.WizCore?.workspaceNav?.counts?.wizard ?? '') };
        });
        const unreadLook = st => Object.entries(st.rows).filter(([, r]) => r.weight >= 700).map(([id]) => id).sort();
        const inbox = (st, unread, amber, label) => {
          const why = `${label} ${JSON.stringify(st)}`;
          assert.deepEqual(unreadLook(st), unread, 'unread look: ' + why); assert.equal(st.count, String(unread.length), 'count: ' + why); assert.equal(st.badge, String(unread.length), 'badge: ' + why);
          assert.deepEqual(Object.entries(st.rows).filter(([, r]) => r.mark).map(([id, r]) => id + ':' + r.mark).sort(), amber.map(x => x + ':needs').sort(), 'only amber: ' + why);
          const U = unread.map(id => st.rows[id]), R = Object.entries(st.rows).filter(([id]) => !unread.includes(id)).map(([, r]) => r);
          for (const r of Object.values(st.rows)) { assert.equal(r.green, false, 'no green dot: ' + why); assert.ok(r.title >= 4.5, 'readable title: ' + why); if (r.mark) assert.equal(r.label, 'Needs you'); }
          for (const r of R) { assert.ok(r.weight <= 450, 'read is regular: ' + why); for (const x of U) { assert.ok(x.lum > r.lum, 'brighter row: ' + why); assert.ok(x.title > r.title, 'brighter title: ' + why); } }
        };
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html')); await open();
        const ALL = ['u-ask1', 'u-ask2', 'u-res1', 'u-res2', 'u-res3'], ASK = ['r-ask', 'u-ask1', 'u-ask2'];
        inbox(entry.steps.inbox = await look(), ALL, ASK, '1.'); await shot('1-inbox');
        const ring = await page.evaluate(() => { const b = [...document.querySelectorAll('.ch-list [data-chopen="u-res1"]')].find(n => n.getClientRects().length), at = () => { const c = getComputedStyle(b); return [c.outlineStyle, c.outlineWidth, c.boxShadow].join(' '); }; const rest = at(); b.focus({ focusVisible: true }); const f = at(); b.blur(); return { rest, f }; });
        assert.notEqual(ring.f, ring.rest, 'keyboard focus shows on an unread row ' + JSON.stringify(ring));
        await go('sent');
        const badge = async (n, label) => {
          const got = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-chpill="sent"]')].find(x => x.getClientRects().length); return { text: b.querySelector('[data-pbadge]')?.textContent || '', label: b.getAttribute('aria-label') || '' }; });
          assert.deepEqual(got, n ? { text: String(n), label: `Sent, ${n} running` } : { text: '', label: '' }, 'Sent badge: ' + label);
        };
        const sent = async (want, label, n) => {
          const st = await look(); entry.steps[label] = st; await badge(n, label);
          for (const [id, m] of Object.entries(want)) {
            const r = st.rows[id], why = `${label} ${id} ${JSON.stringify(st.rows)}`; assert.ok(r, 'listed: ' + why);
            assert.equal(r.mark, m, 'mark: ' + why); assert.equal(r.dots, 0, 'no dot: ' + why); assert.equal(r.label, { working: 'Working', waiting: 'Waiting', '': '' }[m], why);
            if (m === 'working') assert.equal(r.anim, 'ch-sm-turn', why);
            if (m === 'waiting') { assert.equal(r.anim, 'none', 'still: ' + why); assert.ok(r.stroke >= 3, 'clock visible: ' + why); }
          }
          return st;
        };
        await sent({ 's-run': 'working', 's-help': 'working', 's-both': 'working', 's-watch': 'waiting' }, 'sent', 3); await shot('2-sent');
        await page.emulateMedia({ reducedMotion: 'reduce' }); const slow = await look(); await page.emulateMedia({ reducedMotion: null });
        assert.ok(parseFloat(slow.rows['s-run'].secs) >= 3 && slow.rows['s-watch'].anim === 'none', 'reduced motion ' + JSON.stringify(slow.rows));
        await page.reload(); await open(); await go('sent'); await sent({ 's-watch': 'waiting', 's-run': 'working' }, 'after reload', 3);
        T['s-watch'].status = 'running'; await refresh(); await sent({ 's-watch': 'working' }, 'triggered', 4);
        delete T['s-watch'].status; await refresh(); await sent({ 's-watch': 'waiting' }, 'idle again', 3);
        // one running chat and one idle follow-up: 1; only the follow-up left: no badge, its clock row stays; triggered: 1
        const all = T; T = Object.fromEntries(Object.entries(all).filter(([id]) => !['s-help', 's-both'].includes(id)));
        await refresh(); await sent({ 's-run': 'working', 's-watch': 'waiting' }, 'one running, one waiting', 1); await shot('2b-one-running');
        delete T['s-run']; await refresh(); await sent({ 's-watch': 'waiting' }, 'only waiting', 0); await shot('2c-only-waiting');
        await go('inbox'); await badge(0, 'only waiting, seen from Inbox'); await go('sent');
        T['s-watch'].status = 'running'; await refresh(); await sent({ 's-watch': 'working' }, 'only waiting, triggered', 1);
        delete T['s-watch'].status; T = all; await refresh(); await sent({ 's-watch': 'waiting' }, 'all back', 3);
        const gone = async label => { const st = await look(); entry.steps[label] = st; assert.ok(!st.rows['s-watch'] || !st.rows['s-watch'].mark, label + ' clears ' + JSON.stringify(st.rows)); };
        delete T['s-watch'].follow; await refresh(); await gone('watcher completed');
        T['s-watch'].follow = watch; await refresh(); await sent({ 's-watch': 'waiting' }, 'watcher again', 3);
        await page.evaluate(() => { window.WizLive.session('s-watch').followUp = null; window.WizLive.emit(); }); delete T['s-watch'].follow; await nap(900); await gone('watcher cancelled');
        // finished in Sent with an unread result (Smart inbox keeps a command's answer there)
        T['s-done'] = DONE; await flip('wizard/smart-inbox', true); await refresh(); await go('sent'); await sent({ 's-done': '' }, 'finished, unread', 3); await shot('3-sent-smart'); await flip('wizard/smart-inbox', false); await go('inbox');
        // open an unread decision, answer it, a new reply, Mark unread (s-watch and s-done are read Inbox chats by now or counted alike)
        T = Object.fromEntries(Object.entries(T).filter(([id]) => !['s-watch', 's-done'].includes(id))); await refresh();
        await page.reload(); await open();
        inbox(await look(), ALL, ASK, 'before opening');
        await vis('.ch-list [data-chopen="u-ask1"]').click();
        await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Shall I book the 9:40?').first().waitFor({ timeout: 10000 });
        // the list beside an open chat (the desktops): its row is still marked selected, and keyboard focus still shows
        entry.steps.beside = await page.evaluate(() => {
          const b = [...document.querySelectorAll('.ch-list .ch-ib-row[aria-current="page"]')].find(n => n.getClientRects().length); if (!b) return null;
          const plain = b.closest('.ch-sec-b').querySelector('.ch-ib-row:not([aria-current])'), bg = n => getComputedStyle(n).backgroundColor;
          return { id: b.dataset.chopen, sel: bg(b), plain: bg(plain) };
        });
        if (entry.steps.beside) { assert.equal(entry.steps.beside.id, 'u-ask1'); assert.notEqual(entry.steps.beside.sel, entry.steps.beside.plain, 'selected row ' + JSON.stringify(entry.steps.beside)); await shot('5-selected'); }
        await nap(900); await page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep()); await nap(1200);
        const four = ALL.filter(x => x !== 'u-ask1');
        inbox(entry.steps.opened = await look(), four, ASK, '2. opened'); await shot('4-opened');
        T['u-ask1'].attention = fyi('Booked.'); await refresh();
        inbox(entry.steps.resolved = await look(), four, ['r-ask', 'u-ask2'], '2. answered');
        T['r-res'].at = Date.now() - 31e3; T['r-res'].msgs = [...T['r-res'].msgs, ['assistant', 'And basil too.', 30]]; await refresh();
        inbox(entry.steps.reply = await look(), [...four, 'r-res'].sort(), ['r-ask', 'u-ask2'], '3. new reply');
        await page.evaluate(() => window.WizLive.markUnread('u-ask1')); await nap(900);
        inbox(entry.steps.marked = await look(), [...ALL, 'r-res'].sort(), ['r-ask', 'u-ask2'], '3. Mark unread');
        assert.deepEqual(entry.errors, [], 'browser errors'); entry.pass = true;
      } catch (e) { entry.failure = e.stack; if (page) await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).slice(0, 900)) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
