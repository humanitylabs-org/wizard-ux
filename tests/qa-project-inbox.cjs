'use strict';
// Project threads in the main Inbox (humanitylabs-org/wizard-ux#3349, part of switch wizard/projects, off by default).
// Real Chromium, disposable synthetic box only, Smart inbox on. Phone 390x844, desktop 1440x900 and 900x800
// (QA_SHELLS=phone,desktop,narrow). QA_SWITCH=on (default) or off (Projects off, Smart inbox on: as before).
//   The owner asked the project Trip to "start three test threads". While they run: none is in Inbox.
//   Their first replies land: three unread rows, each with its own title and the project's name; no row for the
//   project's recap of them ("recap": true, the Agent Service's mark), nor for a chat the agent started in no project.
//   Opening one opens that thread and clears only its unread state; the project's Threads tab still lists all three.
//   Then a separate result in the project's own chat (no mark), and a decision: each is an ordinary Inbox row.
// QA_WEB=<another checkout>/web with QA_EXPECT=before: the bug on the old shell. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://project-inbox-3349.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'project-inbox-3349-evidence');
const ON = process.env.QA_SWITCH !== 'off', BEFORE = process.env.QA_EXPECT === 'before';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const LEAD = 'wizard_project_trip-lead', A = 'wizard_agent_a', B = 'wizard_agent_b', C = 'wizard_agent_c', THREE = [A, B, C];
const CHANNELS = [
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false, coordinator: LEAD },
  { id: 'research', agent: 'hermes', name: '🔎 Research', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const box = () => {
  const run = (title, ask) => ({ title, at: now - 4 * M, tags: ['trip'], status: 'running', said: ask, reply: '' });
  return {
    [LEAD]: { title: 'Trip', at: now - 4 * M, tags: ['trip'], said: 'Can you start three test threads?', reply: 'Started three threads: Trains, Hotels and Food.', attention: { state: 'done', ask: 'Started three threads.' }, recap: true },
    [A]: run('Night trains to Lisbon', 'Compare the night trains'), [B]: run('Hotels near the venue', 'Find three hotels'), [C]: run('Where to eat', 'Pick five places'),
    'wizard_agent_elsewhere': { title: 'Backup report', at: now - 20 * M, tags: [], said: 'Report the backup', reply: 'Backup finished.', attention: { state: 'fyi', ask: 'Backup finished.' } },
    'qa-asked': { title: 'Garden plan', at: now - 90 * M, tags: [], said: 'What grows by the wall?', reply: 'Tomatoes.', attention: { state: 'done', ask: 'Tomatoes.' } },
  };
};
// His own sends (the box's Sent log): the project's chat and his one-off. The agent opened the others.
const SENT = [[LEAD, 'Can you start three test threads?', now - 5 * M], ['qa-asked', 'What grows by the wall?', now - 91 * M]].map(([thread_id, text, at], i) => ({ id: 'sent_' + String(i).repeat(24), at, source: 'reply', text, route: 'thread', decided_by: 'owner_words', rules_matched: ['question'], state: 'done', thread_id, record_id: null, tags: [], wants_reply: true, answer: '' }));
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.reply ? 2 : 1, messageCount: s.reply ? 2 : 1,
  preview: s.reply || s.said, latest_message: { role: s.reply ? 'assistant' : 'user', content: s.reply || s.said, timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: false, ...(s.reply ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.recap ? { recap: true } : {}), ...(s.quietReply ? { quietReply: true } : {}), // (the box marks every run nobody typed quiet)
  channel: s.tags[0] || undefined, tags: s.tags.slice() });
const report = { web, on: ON, cases: [] };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',').filter(Boolean)) {
      const phone = shell === 'phone', stem = `${shell}-${ON ? 'on' : 'off'}${BEFORE ? '-before' : ''}`, threads = box(), entry = { stem, errors: [], writes: [], steps: {} }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : shell === 'narrow' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on }) => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/smart-inbox': true, ...(on ? { 'wizard/projects': true } : {}) } }), 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        }, { shell: phone ? 'phone' : 'desktop', on: ON });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            const b = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
            entry.writes.push({ method, path: p, body: b });
            if (p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: b } });
            if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(b || {}) } });
            return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 8e8), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.tags.includes(c.id)).length })), tags: true, autoTags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: threads[u.searchParams.get('sessionId')]?.tags || [] } });
          if (p === '/wizard/hermes/api/sessions') {
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => !id || s.tags.includes(id)).map(([k, s]) => raw(k, s));
            return r.fulfill({ json: id ? { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length } : { data: u.searchParams.get('agent') && u.searchParams.get('agent') !== 'hermes' ? [] : data, has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: s.said, timestamp: s.at / 1000 - 60 }, ...(s.reply ? [{ role: 'assistant', content: s.reply, timestamp: s.at / 1000 }] : [])] } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && !window.WosWelcome?.active);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(900);
        const S = entry.steps, seen = sel => page.locator(sel).filter({ visible: true });
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const tap = async sel => { const l = seen(sel).first(); await l.scrollIntoViewIfNeeded(); if (phone) await l.tap(); else await l.click(); await nap(800); };
        const wait = async (fn, ok, what) => { let v; for (let i = 0; i < 50; i++) { v = await fn(); if (ok(v)) return v; await nap(150); } assert.fail(what + ' ' + JSON.stringify(v)); };
        // The Inbox as drawn: each row's thread, its sender line, its title and whether it is unread.
        const rows = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return [...(L?.querySelectorAll('.ch-ib-row[data-chopen]') || [])].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.chopen, from: n.querySelector('.ch-ib-from')?.textContent || '', title: n.querySelector('.ch-ib-t')?.textContent || '', unread: n.classList.contains('ch-ib-u') })); });
        const ids = l => l.map(x => x.id).sort(), unread = l => l.filter(x => x.unread).map(x => x.id).sort();
        const inbox = async () => { if (!await seen('.ch-list').count()) await tap('.ch-head [data-chback], .aad-cback'); await tap('.ch-list .ch-ppill[data-chpill="inbox"]'); return rows(); };
        // (a live repaint skips a list that holds focus, as the tapped Inbox tab does: his finger is off it by then)
        const land = async change => { change(); await page.evaluate(() => { document.activeElement?.blur?.(); return window.WizLive.refresh(); }); await nap(900); };
        const same = (l, want, what) => { if (!BEFORE) assert.deepEqual(ids(l), [...want].sort(), `${stem}: ${what}`); };

        if (phone) await tap('.sec-tile[data-sec="chats"]'); else await page.evaluate(() => window.__wux?.openChatsList?.());
        await wait(() => page.evaluate(() => !!window.WizLive?.sentLog?.state?.().ok), Boolean, 'the Sent log'); await nap(600);
        S.running = await inbox(); same(S.running, ON ? ['qa-asked'] : [LEAD, 'qa-asked'], 'nothing while they work');

        await land(() => THREE.forEach((id, i) => Object.assign(threads[id], { status: 'completed', at: Date.now() - (3 - i) * 1000, quietReply: true, reply: 'Here is what I found.', attention: { state: i === 1 ? 'done' : 'fyi', ask: 'Here is what I found.' } })));
        S.replied = await inbox(); await shot('1-inbox');
        same(S.replied, ON ? [...THREE, 'qa-asked'] : [LEAD, 'qa-asked'], 'the three threads, no recap row');
        if (ON && !BEFORE) {
          assert.deepEqual(unread(S.replied).filter(id => id !== 'qa-asked'), THREE, `${stem}: all three unread`);
          for (const id of THREE) { const r = S.replied.find(x => x.id === id); assert.equal(r.title, threads[id].title); assert.match(r.from, /Trip/); }
          const count = () => page.evaluate(() => window.WizCore.activityReady()); S.count = [await count()];
          await tap(`.ch-list [data-chopen="${B}"]`);
          await wait(() => page.evaluate(() => [...document.querySelectorAll('.ch-thread')].filter(n => n.getClientRects().length).map(n => n.innerText).join(' ')), t => t.includes('Find three hotels') && !t.includes('Compare the night trains'), 'the tapped thread opens');
          await shot('2-opened');
          S.opened = await inbox(); await shot('3-one-read'); S.count.push(await count());
          assert.deepEqual(unread(S.opened).filter(id => id !== 'qa-asked'), [A, C], `${stem}: only the opened one is read`); same(S.opened, [...THREE, 'qa-asked'], 'a read row stays');
          assert.equal(S.count[0] - S.count[1], 1, `${stem}: the badge drops by one`);
          // The project itself: the same three under Threads.
          await tap('.ch-list .ch-ppill[data-chpill="tags"]'); await tap('.ch-pjc[data-chchan="trip"]');
          if (await seen('[data-pjtab="threads"]').count()) await tap('[data-pjtab="threads"]');
          if (await seen('[data-pjfold="done"]').count()) await tap('[data-pjfold="done"]'); // (with Smart inbox on, Done is one closed line, wizard-ux#3443)
          S.threads = await seen('[data-pjthread]').evaluateAll(l => l.map(n => n.dataset.pjthread).sort()); await shot('4-project-threads');
          assert.deepEqual(S.threads, THREE, `${stem}: the project lists them too`);
          // A result of its own in the project's chat, then a decision (also on a reply that recaps): ordinary Inbox rows.
          await land(() => Object.assign(threads[LEAD], { at: Date.now(), reply: 'The visa is approved.', attention: { state: 'done', ask: 'The visa is approved.' }, recap: false }));
          S.result = await inbox(); await shot('5-separate-result'); same(S.result, [...THREE, LEAD, 'qa-asked'], 'a separate result');
          await land(() => Object.assign(threads[LEAD], { at: Date.now(), reply: 'Which hotel should I book?', attention: { state: 'needs_you', ask: 'Which hotel should I book?' }, recap: true }));
          S.decision = await inbox(); same(S.decision, [...THREE, LEAD, 'qa-asked'], 'a decision');
        }
        assert.deepEqual(entry.errors, []); entry.ok = true;
      } finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
      console.log(stem, 'ok', JSON.stringify(entry.steps.replied));
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
