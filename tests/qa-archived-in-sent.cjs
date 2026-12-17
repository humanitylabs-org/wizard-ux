'use strict';
// Archived expands inside Sent (humanitylabs-org/wizard-ux#3112, switch wizard/archived-in-sent, off by default), in a
// real browser on a disposable synthetic box (nothing reaches a box). Phone 412x915, the desktop's AI apps view wide
// (1440x960) and narrow (900x800). The box has three Sent chats and two archived ones.
//   off (QA_SWITCH=off): a tap on Sent's last row "Archived 2" opens the Archived list, as on main.
//   on: the tap keeps the Sent tab selected, Sent's title and its rows in place, and the two archived chats show right
//   under the Archived row (newest first); a second tap folds them away; a tap on an archived row opens that chat.
// Screens: <stem>-*.png in QA_OUT. QA_WEB=<another web/> runs the same steps on other code (main: QA_SWITCH=off).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://archived-in-sent-3112.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'archived-in-sent-evidence');
const ON = process.env.QA_SWITCH !== 'off';
const SHELLS = (process.env.QA_SHELLS || 'phone,ai-apps,ai-narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const D = 864e5, M = 60e3;
const CHANNELS = [
  { id: 'alerts', agent: 'hermes', name: 'Alerts', order: -1, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 1, kind: 'alerts' },
];
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 30 * M, msgs: [['user', 'Tell me the weather tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind.', 30]] },
  'qa-sent': { title: 'Book the train', at: now - 2 * 3600e3, quiet: true, attention: { state: 'fyi', ask: 'Booked.' }, msgs: [['user', 'Book the 9:10 train to Porto', 0], ['assistant', 'Booked.', 30]] },
  'qa-sent2': { title: 'Order flowers', at: now - 5 * 3600e3, quiet: true, attention: { state: 'fyi', ask: 'Ordered.' }, msgs: [['user', 'Order flowers for Mum', 0], ['assistant', 'Ordered.', 30]] },
  'qa-sent3': { title: 'Dentist call', at: now - 7 * 3600e3, quiet: true, attention: { state: 'fyi', ask: 'Called, Thursday 9:00.' }, msgs: [['user', 'Call the dentist', 0], ['assistant', 'Called, Thursday 9:00.', 30]] },
  'qa-arch1': { title: 'Old tax question', at: now - 2 * D, archived: true, msgs: [['user', 'What was the tax deadline?', 0], ['assistant', 'The 31st of January.', 30]] },
  'qa-arch2': { title: 'Last summer trip', at: now - 9 * D, archived: true, msgs: [['user', 'Plan the summer trip', 0], ['assistant', 'Lisbon, then Porto.', 30]] },
});
const ARCH = ['qa-arch1', 'qa-arch2'], SENT = ['qa-new', 'qa-sent', 'qa-sent2', 'qa-sent3'];
let THREADS, BOX;
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Read: every thread but qa-new.
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const sentRow = (c, thread, at, text) => ({ id: 'sent_' + c.repeat(24), at, source: 'typed', text, route: 'thread', decided_by: 'owner_words', state: 'done', thread_id: thread, urgent: false, tags: [], wants_reply: false, quiet: true });
const report = { origin, web, switch: ON ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', narrow = shell === 'ai-narrow', stem = `${ON ? 'on' : 'off'}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], runs: [], today: 0 }; report.cases.push(entry);
      THREADS = fresh(); BOX = { sent: [sentRow('e', 'qa-arch1', now - 2 * D, 'What was the tax deadline?')] };
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : narrow ? { width: 900, height: 800 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, 'wizard/smart-inbox': true, ...(ON ? { 'wizard/archived-in-sent': true } : {}) };
        await context.addInitScript(({ phone, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
              const b = q.postDataJSON() || {}, sid = b.session_id || b.sessionId || b.session || '';
              entry.runs.push({ session: sid, input: String(b.input || b.message || '').slice(0, 80) });
              const s = THREADS[sid]; if (s) { s.msgs.push(['user', String(b.input || ''), (Date.now() - s.at) / 1000 + 600]); }
              BOX.sent.unshift({ ...sentRow(String(entry.runs.length), sid, Date.now(), String(b.input || '')), state: 'running' });
              return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } });
            }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { session: { id: (q.postDataJSON() || {}).id } } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', tags: true, channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: BOX.sent, next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 3600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (!phone) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 });
        await vis('.ch-pbar [data-chpill="inbox"]').waitFor({ timeout: 15000 });
        await nap(900);
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('.ch-pbar'));
          const ids = [...(list?.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll [data-chsent]') || [])].filter(b => b.getClientRects().length).map(b => b.dataset.chopen || b.dataset.chsent);
          const pills = [...(list?.querySelectorAll('.ch-pbar [data-chpill]') || [])].map(b => b.textContent.trim());
          const bar = list?.querySelector('.ch-pbar'), cs = bar ? getComputedStyle(bar) : null;
          return { ids, pills, badge: window.WizCore?.activityReady?.(window.WizLive), barBg: cs?.backgroundColor || '', barH: bar ? Math.round(bar.getBoundingClientRect().height) : 0 };
        });
        const view = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('.ch-pbar'));
          const vis = n => !!n && n.getClientRects().length > 0;
          const rows = [...(list?.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll [data-chsent]') || [])].filter(vis);
          const fold = [...(list?.querySelectorAll('[data-sec="sentArchived"] .ch-sec-h') || [])].find(vis);
          const fr = fold?.getBoundingClientRect();
          const sel = list?.querySelector('.ch-pbar [aria-selected="true"]')?.dataset.chpill || '';
          const title = [...(list?.querySelectorAll('.ch-tbar-t, .ch-tbar h2, .ch-tbar-name, [data-chswitch]') || [])].filter(vis).map(n => n.textContent.trim()).join(' | ');
          return { sel, title, ids: rows.map(b => b.dataset.chopen || b.dataset.chsent), below: rows.filter(b => fr && b.getBoundingClientRect().top >= fr.bottom - 1).map(b => b.dataset.chopen || b.dataset.chsent),
            fold: fold ? { text: fold.textContent.trim(), expanded: fold.getAttribute('aria-expanded') } : null, archivedList: !!list?.querySelector('[data-sec="archived-view"]') };
        });
        await vis('.ch-pbar [data-chpill="sent"]').click();
        await page.waitForFunction(() => document.querySelector('.ch-pbar [data-chpill="sent"][aria-selected="true"]'), null, { timeout: 8000 });
        await vis('[data-sec="sentArchived"] .ch-sec-h').waitFor({ timeout: 10000 });
        await nap(700);
        entry.sent = await view(); await shot('1-sent');
        assert.deepEqual(entry.sent.ids, SENT, 'Sent rows ' + JSON.stringify(entry.sent));
        assert.ok(!ARCH.some(id => entry.sent.ids.includes(id)), 'no archived row before the tap ' + JSON.stringify(entry.sent));
        await vis('[data-sec="sentArchived"] .ch-sec-h').click(); await nap(900);
        entry.open = await view(); await shot('2-archived');
        if (!ON) {
          assert.ok(entry.open.archivedList, 'off: the tap opens the Archived list ' + JSON.stringify(entry.open));
          assert.notEqual(entry.open.sel, 'sent', 'off: Sent is no longer the selected tab ' + JSON.stringify(entry.open));
          entry.pass = entry.errors.length === 0; if (!entry.pass) entry.failure = entry.errors.join('; ');
          continue;
        }
        assert.equal(entry.open.sel, 'sent', 'Sent stays the selected tab ' + JSON.stringify(entry.open));
        assert.ok(!entry.open.archivedList, 'no Archived list opened ' + JSON.stringify(entry.open));
        assert.equal(entry.open.title, entry.sent.title, 'the title stays ' + JSON.stringify([entry.sent.title, entry.open.title]));
        assert.deepEqual(entry.open.ids.slice(0, entry.sent.ids.length), entry.sent.ids, 'Sent rows stay in place ' + JSON.stringify(entry.open));
        assert.deepEqual(entry.open.below, ARCH, 'the archived chats show under the Archived row, newest first ' + JSON.stringify(entry.open));
        assert.equal(entry.open.fold?.expanded, 'true', 'the Archived row says it is open');
        await vis('[data-sec="sentArchived"] .ch-sec-h').click(); await nap(900);
        entry.closed = await view(); await shot('3-folded');
        assert.ok(!ARCH.some(id => entry.closed.ids.includes(id)), 'a second tap folds them away ' + JSON.stringify(entry.closed));
        assert.equal(entry.closed.sel, 'sent', 'still on Sent');
        assert.equal(entry.closed.fold?.expanded, 'false', 'the Archived row says it is closed');
        // An archived row opens its chat.
        await vis('[data-sec="sentArchived"] .ch-sec-h').click(); await nap(900);
        await vis('.ch-list [data-chopen="qa-arch1"]').click();
        await page.locator('.ch-thread').filter({ visible: true }).first().getByText('The 31st of January.').waitFor({ timeout: 10000 });
        await shot('4-opened');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1200); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, `report-${ON ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: report.switch, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
