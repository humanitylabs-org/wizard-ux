'use strict';
// No agent name on Chats rows for a one-agent owner (wizard-ux issue 2079, switch wizard/single-agent-names), in a real
// browser, disposable synthetic box only. Phone 412x915 (QA_SHELLS=phone,classic adds the Classic desktop).
//   QA_AGENTS=1 (default): the box has one agent (Oscar). With the switch on, Inbox and Sent rows have no "Oscar" line:
//     the title is the top line with the time beside it, the pin mark before the title; a tagged chat keeps its tag
//     name; a waiting background task has no name either. With QA_SWITCH=off every row keeps "Oscar" as today.
//   QA_AGENTS=2: the box has two agents (Oscar and Ada). With the switch on every row still names its agent.
//   QA_WEB=<git archive main>/web with QA_SWITCH=off writes list-*.html to compare byte for byte with the branch.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-single-agent-names-2079.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-single-agent-names-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const SW = process.env.QA_SWITCH !== 'off', NAGENTS = Number(process.env.QA_AGENTS || 1), ID = 'wizard/single-agent-names';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24);
const AGENTS = [{ id: 'hermes', label: 'Oscar', is_default: true, appearance: { glyph: 'hat', hue: 265 } }].concat(NAGENTS > 1 ? [{ id: 'ada', label: 'Ada', appearance: { glyph: 'leaf', hue: 120 } }] : []);
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false }];
let THREADS, BOX;
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'The council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden beds', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-read', tags: [] }], next: null, check: null });
const report = { origin, web, switch: SW ? 'on' : 'off', agents: NAGENTS, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}-${NAGENTS}agent${NAGENTS > 1 ? 's' : ''}-${SW ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SW ? { [ID]: true } : {}) };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wux.bootstrap.v1': JSON.stringify({ bootstrap: 0, settings: { owner: { name: 'Miguel', place: '' }, agent: { name: 'Oscar' }, clock: { timezone: '', day_starts_at: '00:00' }, voice: { language: '', vocabulary: [] } }, capabilities: {}, endpoints: {} }),
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') {
            if (u.searchParams.get('kind') === 'needs_you') return r.fulfill({ json: { records: BOX.records.filter(x => x.state === 'new'), check: null, stay: [] } });
            return r.fulfill({ json: { records: [], check: null, stay: [] } });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          return [...list.querySelectorAll('.ch-ib-wrap')].filter(w => w.getClientRects().length).map(w => {
            const b = w.querySelector('.ch-row'), t = w.querySelector('.ch-ib-t'), tm = w.querySelector('time'), pin = w.querySelector('.ch-ib-pin');
            const tr = t?.getBoundingClientRect(), mr = tm?.getBoundingClientRect(), br = b.getBoundingClientRect();
            return { id: b.dataset.chopen || b.dataset.chrunopen || b.dataset.chnotif || '', from: w.querySelector('.ch-ib-from') ? w.querySelector('.ch-ib-from').textContent.replace('📌', '').trim() : null, title: t?.textContent.trim() || '',
              time: tm?.textContent.trim() || '', timeBesideTitle: !!(tr && mr && Math.abs((tr.top + tr.bottom) / 2 - (mr.top + mr.bottom) / 2) < 6 && mr.left > tr.right - 1 && mr.right <= br.right + 1),
              pin: !!pin && !!pin.getClientRects().length, pinBeforeTitle: !!(pin && tr && pin.getBoundingClientRect().right <= tr.left + 1), h: Math.round(br.height) };
          });
        });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => !!document.querySelector('.ch-list [data-chrunopen="qa-bg"]') && !!document.querySelector('.ch-list .ch-ib-wrap.pinned [data-chopen="qa-urgent"]'), null, { timeout: 15000 }).catch(() => {});
        await page.waitForFunction(() => (window.WosAgents?.list || []).length > 0, null, { timeout: 10000 }).catch(() => {});
        await nap(800);
        entry.on = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
        entry.inbox = await lay();
        await shot('1-inbox');
        fs.writeFileSync(path.join(out, `list-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length).innerHTML.replace(/\b\d+(m|h|d)\b/g, 'T')));
        const by = Object.fromEntries(entry.inbox.map(r => [r.id, r]));
        for (const id of ['qa-new', 'qa-read', 'qa-needs', 'qa-urgent', 'qa-bg']) assert.ok(by[id], id + ' is in Inbox ' + JSON.stringify(entry.inbox.map(r => r.id)));
        assert.equal(entry.on, SW, 'switch state on the page');
        const hide = SW && NAGENTS === 1;
        if (NAGENTS === 1) assert.equal(by['qa-new'].from, 'Trip', 'a tagged chat keeps its tag name');
        else assert.ok(['Trip', 'Oscar'].includes(by['qa-new'].from), 'two agents: the tag or the agent name ' + JSON.stringify(by['qa-new']));
        for (const id of ['qa-read', 'qa-needs', 'qa-urgent', 'qa-bg']) {
          const r = by[id];
          if (hide) { assert.equal(r.from, null, id + ': no agent name line ' + JSON.stringify(r)); assert.ok(r.timeBesideTitle, id + ': time beside the title ' + JSON.stringify(r)); }
          else assert.equal(r.from, 'Oscar', id + ': the agent name ' + JSON.stringify(r));
          assert.ok(r.time && r.title, id + ': time and title ' + JSON.stringify(r));
        }
        assert.ok(by['qa-urgent'].pin, 'the pin mark shows'); if (hide) assert.ok(by['qa-urgent'].pinBeforeTitle, 'pin mark before the title');
        // Sent: the same rows.
        // Switch off, one agent: turning the switch on (as the Tracker's Try it does) repaints the open list, no reload.
        if (!SW && NAGENTS === 1) {
          await page.evaluate(id => window.WosExperience.toggle(id), ID);
          await page.waitForFunction(() => !document.querySelector('.ch-list .ch-ib-wrap [data-chopen="qa-read"]')?.closest('.ch-ib-wrap')?.querySelector('.ch-ib-from'), null, { timeout: 10000 });
          entry.flipped = await lay();
          assert.equal(entry.flipped.find(r => r.id === 'qa-read').from, null, 'flipped on: no agent name');
          await shot('1b-flipped-on');
          await page.evaluate(id => window.WosExperience.toggle(id), ID);
          await page.waitForFunction(() => !!document.querySelector('.ch-list .ch-ib-wrap [data-chopen="qa-read"]')?.closest('.ch-ib-wrap')?.querySelector('.ch-ib-from'), null, { timeout: 10000 });
          assert.equal((await lay()).find(r => r.id === 'qa-read').from, 'Oscar', 'flipped back off: the name is back');
        }
        // Sent: through the title's view switcher (Inbox ▾ › Sent), as a person does.
        // (the desktop list has Inbox / Sent tabs instead)
        if (await page.locator('.ch-list [data-chtab="sent"]').filter({ visible: true }).count()) await vis('.ch-list [data-chtab="sent"]').click();
        else { await vis('.ch-list [data-chswitch]').click(); await vis('[data-csview="sent"]').click(); }
        await page.waitForFunction(() => !![...document.querySelectorAll('.ch-list [data-chopen="qa-read"]')].find(n => n.getClientRects().length && n.closest('.ch-st-wrap')), null, { timeout: 10000 }).catch(() => {});
        {
          await nap(800);
          entry.sent = await lay();
          await shot('2-sent');
          const sr = entry.sent.find(r => r.id === 'qa-read');
          assert.ok(sr, 'Sent shows the garden send ' + JSON.stringify(entry.sent));
          if (hide) { assert.equal(sr.from, null, 'Sent: no agent name'); assert.ok(sr.timeBesideTitle, 'Sent: time beside title'); } else assert.equal(sr.from, 'Oscar', 'Sent: agent name');
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${NAGENTS}-${SW ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', agents: NAGENTS, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
