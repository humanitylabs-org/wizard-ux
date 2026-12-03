'use strict';
// Every 📌 row can be unpinned (wizard-ux issue 2326), in a real browser on a disposable synthetic box. Phone 412x915 and
// Classic desktop 1440x960:
//   - a chat the box says the owner sent urgent, with a new reply waiting, shows 📌 on top; its row menu says Unpin (not
//     Pin to top); Unpin takes the 📌 off at once and writes the chat to the box's unpinnedChats list; after a reload
//     with this device's cache wiped (another device) the 📌 stays off;
//   - a chat pinned by its #priority tag: the same (menu Unpin, the 📌 goes);
//   - a chat said urgent whose reply was read and that asks nothing of the owner is not pinned at all;
//   - Pin to top on an unpinned chat pins it again (and clears its Unpin).
//   QA_EXPECT=broken: the script reports what main does instead of failing.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-unpin-2326.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-unpin-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKIN = process.env.QA_SKIN || 'nebula';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'priority', agent: 'hermes', name: '🔥 Priority', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
let THREADS, BOX;
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 60]] },
  'qa-prio': { title: 'Tax return', at: now - 2 * D, channel: 'priority', msgs: [['user', 'File the tax return', 0], ['assistant', 'Drafted; one number to confirm.', 60]] },
  // Said urgent, and the agent's answer waits unread: pinned until he has read it.
  'qa-urgent': { title: 'Wisdom update hold', at: now - 30 * M, msgs: [['user', 'urgent: hold the Wisdom update', 0], ['assistant', 'Held. Normal queue or hotfix?', 60]] },
  // Said urgent days ago, answer read, nothing asked of him: nothing waits on him, so no pin.
  'qa-urgent-old': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber came; fixed.', 60]] },
});
const UNREAD = new Set(['qa-new', 'qa-urgent']);
const boxFresh = () => ({ pins: [], unpinned: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  last_assistant_at: iso(s.at), ...(s.channel ? { channel: s.channel } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => !UNREAD.has(k)).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [
  { id: 'sent_' + 'c'.repeat(24), at: now - 30 * M, source: 'reply', text: 'urgent: hold the Wisdom update', route: 'thread', decided_by: 'owner_words', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent-old', urgent: true, tags: [] },
], next: null, check: null });
const BROKEN = process.env.QA_EXPECT === 'broken';
const report = { origin, web, cases: [] };
const listOp = (list, o) => o.op === 'add' ? (list.includes(o.item) ? list : list.concat(o.item)) : list.filter(x => x !== o.item);
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${SKIN}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
        }, { shell, skin: SKIN });
        const prefs = () => ({ migrations: { 'launcher-seed-v1': true }, pinnedChats: BOX.pins.slice(), unpinnedChats: BOX.unpinned.slice() });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p, body: q.postData() || '' });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (p === '/wizard/v1/ui-preferences' && (method === 'PUT' || method === 'PATCH')) {
              const b = q.postDataJSON() || {};
              if (Array.isArray(b.pinnedChats)) BOX.pins = b.pinnedChats.slice();
              if (Array.isArray(b.unpinnedChats)) BOX.unpinned = b.unpinnedChats.slice();
              for (const o of Array.isArray(b.ops) ? b.ops : []) {
                if (o.key === 'pinnedChats') BOX.pins = listOp(BOX.pins, o);
                else if (o.key === 'unpinnedChats') BOX.unpinned = listOp(BOX.unpinned, o);
                else return r.fulfill({ status: 400, json: { error: 'invalid_preferences' } });
              }
              return r.fulfill({ json: prefs() });
            }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), THREADS[decodeURIComponent(pm[1])]) } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs() });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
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
        const boot = async () => {
          await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
          await vis('.ch-list section[data-sec="ready"] [data-chopen]').waitFor({ timeout: 15000 });
          await page.waitForFunction(() => !!document.querySelector('.ch-list .ch-ib-wrap.pinned'), null, { timeout: 8000 }).catch(() => {});
          await nap(900);
        };
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          const sec = list?.querySelector('section.ch-sec[data-sec="ready"]');
          const rows = [...(sec?.querySelectorAll('.ch-sec-b > .ch-row-wrap') || [])].map(w => {
            const b = w.querySelector('.ch-row');
            return { id: b.dataset.chopen || b.dataset.chrunopen || b.dataset.chnotif || '', pinned: w.classList.contains('pinned'), mark: !!w.querySelector('.ch-ib-pin') };
          });
          return { rows, ids: rows.map(r => r.id), marked: rows.filter(r => r.mark).map(r => r.id) };
        });
        const menu = async (id, tap) => {
          await vis(`.ch-list [data-chopen="${id}"]`).focus();
          await page.keyboard.press('Shift+F10');
          const b = vis('.ch-sheet [data-rspin]'); await b.waitFor({ timeout: 5000 });
          const said = (await b.textContent()).trim();
          if (tap) await b.click(); else await page.keyboard.press('Escape');
          await nap(800);
          return said;
        };
        const check = (ok, msg) => { if (BROKEN) { if (!ok) (entry.broken = entry.broken || []).push(msg); } else assert.ok(ok, msg); };
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await boot();
        entry.first = await lay();
        await shot('0-before');
        check(entry.first.marked.includes('qa-urgent'), 'urgent chat with a reply waiting shows 📌 ' + JSON.stringify(entry.first.marked));
        check(entry.first.marked.includes('qa-prio'), '#priority chat shows 📌 ' + JSON.stringify(entry.first.marked));
        check(!entry.first.marked.includes('qa-urgent-old'), 'urgent chat that waits on nothing has no 📌 ' + JSON.stringify(entry.first.marked));
        // 1. Unpin the urgent chat from its row menu.
        entry.urgentWord = await menu('qa-urgent', true);
        check(entry.urgentWord === 'Unpin', 'urgent 📌 row menu says Unpin: ' + entry.urgentWord);
        entry.afterUrgent = await lay();
        await shot('1-unpinned-urgent');
        check(!entry.afterUrgent.marked.includes('qa-urgent'), 'Unpin removes the urgent 📌 at once ' + JSON.stringify(entry.afterUrgent.marked));
        // 2. Unpin the #priority chat.
        entry.prioWord = await menu('qa-prio', true);
        check(entry.prioWord === 'Unpin', '#priority 📌 row menu says Unpin: ' + entry.prioWord);
        await page.waitForFunction(() => !(JSON.parse(localStorage.getItem('wos.prefs.ops.v1') || '[]')).length, null, { timeout: 8000 }).catch(() => {});
        entry.afterPrio = await lay();
        await shot('2-unpinned-priority');
        check(!entry.afterPrio.marked.length, 'no 📌 left ' + JSON.stringify(entry.afterPrio.marked));
        check(['qa-urgent', 'qa-prio'].every(id => BOX.unpinned.includes(id)), 'the Unpins are on the box ' + JSON.stringify(BOX.unpinned));
        check(!BOX.pins.length, 'Unpin of an auto pin adds no manual pin ' + JSON.stringify(BOX.pins));
        // 3. Another device: this device's cache wiped, reload; the 📌 stays off.
        await page.evaluate(() => { for (const k of ['wos.chats.unpinned.v1', 'wos.chats.pinned.v2', 'wos.prefs.ops.v1', 'wos.chats.pinned.ops.v1']) localStorage.removeItem(k); });
        await page.reload();
        await boot();
        entry.reloaded = await lay();
        await shot('3-reloaded');
        check(!entry.reloaded.marked.length, 'after a reload with no local cache the 📌 stays off ' + JSON.stringify(entry.reloaded.marked));
        // 4. Pin to top on it again pins it (and clears its Unpin).
        entry.repinWord = await menu('qa-urgent', true);
        check(entry.repinWord === 'Pin to top', 'unpinned row menu says Pin to top: ' + entry.repinWord);
        await page.waitForFunction(() => window.WosChatPins?.pending?.() === 0, null, { timeout: 8000 }).catch(() => {});
        await nap(600);
        entry.repinned = await lay();
        await shot('4-repinned');
        check(entry.repinned.marked.includes('qa-urgent') && entry.repinned.ids[0] === 'qa-urgent', 'Pin to top pins it again ' + JSON.stringify(entry.repinned));
        check(BOX.pins.includes('qa-urgent') && !BOX.unpinned.includes('qa-urgent'), 'box: pinned, no longer unpinned ' + JSON.stringify(BOX));
        if (!BROKEN) assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        if (!BROKEN) assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = !entry.broken;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + (c.broken ? c.broken.join(' | ') : String(c.failure).split('\n')[0])) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
