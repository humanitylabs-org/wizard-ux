'use strict';
// Smart inbox learns from attention votes (wizard-ux issue 2340; James, 2 Dec 2026: "mine doesn't seem to be learning
// from 'didn't need me', still get a bunch of the same mistakes"). A real browser on a disposable synthetic box (the
// fake Service speaks wizard-agent-service's attention-votes and Sent log API), phone 412x915 and the Classic desktop,
// Smart inbox on. As a person does it:
//   1. Didn't need me on a finished answer chat ("What's the weather in Lisbon tomorrow?"): a later chat of the same kind
//      ("What's the weather in Porto tomorrow?", its own done reply) leaves Inbox for Sent; an unrelated answer stays.
//   2. Didn't need me on one run of a scheduled job: the next run of that same job (a delivery he set up) leaves Inbox.
//   3. Should've notified me on an agent-started fyi chat in Sent: a later one of the same kind comes to Inbox.
//   4. A real needs you of the same kind, a failed run and an approval stay in Inbox whatever the votes say.
//   5. A second device (a reload) learns the same from the box's vote list, with the box's said / title fields
//      (QA_BOX=enriched, the default) or without them (QA_BOX=plain: the shell's own Sent log and list rows).
// QA_EXPECT=broken runs it against a build without the fix (QA_WEB) and asserts the old behaviour: nothing learned.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://learned-quiet-2340.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'learned-quiet-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
const ENRICHED = (process.env.QA_BOX || 'enriched') !== 'plain';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const done = ask => ({ state: 'done', ask });
const fyi = ask => ({ state: 'fyi', ask });
const CRON1 = 'cron_9f3a1c_20261201_070000', CRON2 = 'cron_9f3a1c_20261202_070000';
const fresh = () => ({
  'qa-lisbon': { title: 'Lisbon weather tomorrow', at: now - 60 * M, attention: done('Sunny, 18 °C.'), said: 'What is the weather in Lisbon tomorrow?', msgs: [['user', 'What is the weather in Lisbon tomorrow?', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-porto': { title: 'Porto weather tomorrow', at: now - 20 * M, attention: done('Cloudy, 16 °C.'), said: 'What is the weather in Porto tomorrow?', msgs: [['user', 'What is the weather in Porto tomorrow?', 0], ['assistant', 'Cloudy, 16 °C, rain after 18:00.', 30]] },
  'qa-garden': { title: 'Garden beds plan', at: now - 30 * M, attention: done('Tomatoes by the wall.'), said: 'How should I plan the garden beds?', msgs: [['user', 'How should I plan the garden beds?', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 30]] },
  'qa-needs': { title: 'Weather for the Porto trip', at: now - 25 * M, attention: { state: 'needs_you', ask: 'Move the trip to Sunday?' }, said: 'What is the weather in Porto on Saturday?', msgs: [['user', 'What is the weather in Porto on Saturday?', 0], ['assistant', 'Storms on Saturday. Move the trip to Sunday?', 30]] },
  'qa-failed': { title: 'Weather in Faro tomorrow', at: now - 26 * M, status: 'failed', said: 'What is the weather in Faro tomorrow?', msgs: [['user', 'What is the weather in Faro tomorrow?', 0]] },
  [CRON1]: { title: 'Morning headlines', at: now - 26 * 60 * M, source: 'cron', attention: fyi('Five headlines.'), msgs: [['user', 'Send me the morning headlines', 0], ['assistant', 'Five headlines from this morning.', 30]] },
  [CRON2]: { title: 'Morning headlines', at: now - 2 * 60 * M, source: 'cron', attention: fyi('Six headlines.'), msgs: [['user', 'Send me the morning headlines', 0], ['assistant', 'Six headlines from this morning.', 30]] },
  'qa-stock1': { title: 'Stock price alert NVDA', at: now - 90 * M, attention: fyi('NVDA up 4%.'), msgs: [['assistant', 'Stock price alert: NVDA is up 4% today.', 0]] },
  'qa-stock2': { title: 'Stock price alert TSLA', at: now - 15 * M, attention: fyi('TSLA down 5%.'), msgs: [['assistant', 'Stock price alert: TSLA is down 5% today.', 0]] },
});
let THREADS, VOTES;
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.source ? { source: s.source } : {}), ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const hex = i => (i.toString(16) + 'a'.repeat(24)).slice(0, 24);
const SENT = () => ({ rows: Object.entries(THREADS).filter(([, s]) => s.said).map(([k, s], i) => ({ id: 'sent_' + hex(i + 1), at: s.at - 60e3, source: 'typed', text: s.said, route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], state: s.status === 'failed' ? 'failed' : s.attention?.state === 'needs_you' ? 'needs_you' : 'done', thread_id: k, tags: [] })), next: null, check: null });
// The box's list: the newest vote of each thread; enriched with what the box saw when he voted (wizard-agent-service).
const LIST = () => ({ votes: [...VOTES].map(([sid, t]) => { const v = [...t.values()].sort((a, b) => b.at - a.at)[0]; if (!v) return null; const s = THREADS[sid];
  return { thread_id: sid, turn: v.turn, vote: v.vote, at: v.at, ...(ENRICHED ? { title: s.title, attention_state: s.attention?.state || 'none', said: s.said || '' } : {}) }; }).filter(Boolean) });
const report = { origin, web, broken: BROKEN, enriched: ENRICHED, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}${BROKEN ? '-broken' : ''}${ENRICHED ? '' : '-plain'}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); VOTES = new Map();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/smart-inbox': true } }) })) localStorage.setItem(k, v);
        }, { shell });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            const vm = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
            if (vm) {
              const sid = decodeURIComponent(vm[1]); if (!THREADS[sid]) return r.fulfill({ status: 404, json: { error: 'unknown_thread' } });
              const t = VOTES.get(sid) || new Map(); VOTES.set(sid, t);
              if (method === 'PUT') { const b = q.postDataJSON() || {}; const v = { ...b, at: Date.now() }; t.set(b.turn, v); return r.fulfill({ json: { vote: { thread_id: sid, ...v } } }); }
              if (method === 'DELETE') { t.delete(u.searchParams.get('turn')); return r.fulfill({ json: { ok: true } }); }
            }
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/attention-votes') return r.fulfill({ json: LIST() });
          const vg = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
          if (vg) return r.fulfill({ json: { votes: [...(VOTES.get(decodeURIComponent(vg[1])) || new Map()).values()] } });
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt], i) => ({ id: `${sid}-m${i}`, role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const boot = async pg => {
          await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
          await pg.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await pg.evaluate(() => __wos.openSheet('inbox')); else await pg.evaluate(() => __wux.openChatsList());
          await pg.locator('.ch-list [data-chopen="qa-garden"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
          await nap(1200);
        };
        const inbox = pg => pg.evaluate(() => [...(window.WizCore.inboxIds?.() || [])].sort());
        const shot = async (name, pg) => { await pg.evaluate(() => document.fonts.ready); await nap(300); await pg.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const back = pg => pg.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        const vote = async (pg, sid, words, label) => {
          if (phone && await pg.locator('.ch-thread').filter({ visible: true }).count()) { await back(pg); await nap(700); }
          await pg.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, sid]);
          const th = pg.locator('.ch-thread').filter({ visible: true }).first();
          await th.getByText(words).first().waitFor({ timeout: 10000 }); await nap(900);
          const b = th.locator('.ch-avote-b').filter({ visible: true }).first();
          assert.equal((await b.textContent()).trim(), label, `${sid} offers ${label}`);
          await b.click(); await nap(1500);
          if (phone && await pg.locator('.ch-thread').filter({ visible: true }).count()) { await back(pg); await nap(700); }
        };
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await boot(page);
        entry.before = await inbox(page);
        await shot('0-before', page);
        // The fixture: every finished answer, both headline runs and the needs you / failed are Inbox; the stock alerts Sent.
        for (const id of ['qa-lisbon', 'qa-porto', 'qa-garden', 'qa-needs', 'qa-failed', CRON1, CRON2]) assert.ok(entry.before.includes(id), `fixture: ${id} starts in Inbox ` + JSON.stringify(entry.before));
        for (const id of ['qa-stock1', 'qa-stock2']) assert.ok(!entry.before.includes(id), `fixture: ${id} starts in Sent`);
        // 1. Didn't need me on the Lisbon answer.
        await vote(page, 'qa-lisbon', 'Sunny, 18 °C', 'Didn’t need me');
        // 2. Didn't need me on yesterday's headlines run.
        await vote(page, CRON1, 'Five headlines', 'Didn’t need me');
        // 3. Should've notified me on the NVDA alert (in Sent).
        await vote(page, 'qa-stock1', 'NVDA is up 4%', 'Should’ve notified me');
        await nap(800);
        entry.after = await inbox(page);
        await shot('1-after', page);
        // A second device: a fresh page reads every vote from the box's list.
        const page2 = await context.newPage(); page2.on('pageerror', e => entry.errors.push('device2: ' + e.message));
        await boot(page2);
        await page2.waitForFunction(() => window.WizCore.attentionVotes?._list?.at > 0, null, { timeout: 20000 }).catch(() => {});
        await nap(1500);
        entry.device2 = await inbox(page2);
        await shot('2-device2', page2);
        await page2.close();
        for (const [name, ids] of [['after', entry.after], ['device2', entry.device2]]) {
          // Voted threads move by their own vote either way (issue 2182).
          assert.ok(!ids.includes('qa-lisbon') && !ids.includes(CRON1) && ids.includes('qa-stock1'), `${name}: the voted threads moved ` + JSON.stringify(ids));
          // Never moved by learning: an unrelated answer, a real needs you, a failed run.
          for (const id of ['qa-garden', 'qa-needs', 'qa-failed']) assert.ok(ids.includes(id), `${name}: ${id} stays in Inbox ` + JSON.stringify(ids));
          if (BROKEN) {
            // The bug: nothing is learned. The same kinds stay where the fixed rule put them.
            assert.ok(ids.includes('qa-porto') && ids.includes(CRON2) && !ids.includes('qa-stock2'), `${name} (broken): nothing learned ` + JSON.stringify(ids));
          } else {
            assert.ok(!ids.includes('qa-porto'), `${name}: the similar weather answer learned Didn't need me ` + JSON.stringify(ids));
            assert.ok(!ids.includes(CRON2), `${name}: the next run of the same job learned Didn't need me ` + JSON.stringify(ids));
            assert.ok(ids.includes('qa-stock2'), `${name}: the similar alert learned Should've notified me ` + JSON.stringify(ids));
          }
        }
        assert.deepEqual(entry.refused, [], 'no unexpected write or external request');
        assert.deepEqual(entry.errors, [], 'no page errors');
        entry.ok = true;
      } finally { await context.close(); }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, ok: !!c.ok, before: c.before, after: c.after, device2: c.device2 })), null, 1));
})().catch(e => { console.error(e); process.exitCode = 1; });
