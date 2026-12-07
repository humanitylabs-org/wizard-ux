'use strict';
// Smart inbox learns the KIND of reply he doesn't need (wizard-ux issue 2524; James, 7 Dec 2026: "I have clicked
// \"didn't need me\" for dozens of these \"I filed this for the builder, blah blah blah\" responses, and you never learn
// from my feedback"). A real browser on a disposable synthetic box (the fake Service speaks wizard-agent-service's
// attention-votes and Sent log API), phone 412x915 and the Classic desktop, Smart inbox on. As a person does it:
//   1. Didn't need me on a "filed for the builder" reply (back-swipe): the others on unrelated screens (photo Save, title
//      bar style), each an answer to his question, leave Inbox (without the fix: still Inbox after a vote on each of two).
//   2. A "with the builder ... once it's on your box" reply to words that asked nothing is Sent from the start (a
//      progress note, not a delivery).
//   3. "Back-swipe fix is live on your phone" (the delivery, answering his question) and an unrelated answer stay Inbox.
//   4. A second device (a reload) learns the same from the box's vote list, with the box's ask field (QA_BOX=enriched,
//      the default) or without it (QA_BOX=plain: the shell's own list rows say what the reply was).
// QA_EXPECT=broken runs it against a build without the fix (QA_WEB) and asserts the old behaviour: all of them Inbox.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://handoff-learned-2524.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'handoff-learned-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
const ENRICHED = (process.env.QA_BOX || 'enriched') !== 'plain';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const done = ask => ({ state: 'done', ask });
const fyi = ask => ({ state: 'fyi', ask });
const fresh = () => ({
  'qa-swipe': { title: 'Back swipe in chats', at: now - 90 * M, attention: fyi('Chat back-swipe bug is filed for the builder; I\'ll report here when the fix is on your phone.'), said: 'Why does swiping back in a chat do nothing?', msgs: [['user', 'Why does swiping back in a chat do nothing?', 0], ['assistant', 'Chat back-swipe bug is filed for the builder; I\'ll report here when the fix is on your phone.', 30]] },
  'qa-photo': { title: 'Photo Save button', at: now - 70 * M, attention: fyi('Photo Save bug found and sent to the builder; you\'ll get a note here when it\'s fixed on your phone'), said: 'Can you look at the Save button in Photos?', msgs: [['user', 'Can you look at the Save button in Photos?', 0], ['assistant', 'Photo Save bug found and sent to the builder; you\'ll get a note here when it\'s fixed on your phone', 30]] },
  'qa-titlebar': { title: 'Title bar style', at: now - 20 * M, attention: fyi('Chat title bar style A is with the builder. I\'ll say when it\'s on your phone.'), said: 'Could we try title bar style A?', msgs: [['user', 'Could we try title bar style A?', 0], ['assistant', 'Chat title bar style A is with the builder. I\'ll say when it\'s on your phone.', 30]] },
  'qa-quote': { title: 'Quote icon', at: now - 15 * M, attention: fyi('Quote icon and dropping Counter are with the builder. You\'ll get the yes-or-no once it\'s on your box.'), said: 'Add a quote icon and drop Counter', msgs: [['user', 'Add a quote icon and drop Counter', 0], ['assistant', 'Quote icon and dropping Counter are with the builder. You\'ll get the yes-or-no once it\'s on your box.', 30]] },
  'qa-live': { title: 'Back-swipe fix', at: now - 10 * M, attention: done('Back-swipe fix is live on your phone. Swipe back from any chat to see it.'), said: 'Is the back-swipe fix out yet?', msgs: [['user', 'Is the back-swipe fix out yet?', 0], ['assistant', 'Back-swipe fix is live on your phone. Swipe back from any chat to see it.', 30]] },
  'qa-garden': { title: 'Garden beds plan', at: now - 30 * M, attention: done('Tomatoes by the wall.'), said: 'How should I plan the garden beds?', msgs: [['user', 'How should I plan the garden beds?', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 30]] },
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
  return { thread_id: sid, turn: v.turn, vote: v.vote, at: v.at, ...(ENRICHED ? { title: s.title, attention_state: s.attention?.state || 'none', ask: s.attention?.ask || '', said: s.said || '' } : {}) }; }).filter(Boolean) });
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
        // The fixture: the three filings answering his question, the delivery and the unrelated answer are Inbox.
        for (const id of ['qa-swipe', 'qa-photo', 'qa-titlebar', 'qa-live', 'qa-garden']) assert.ok(entry.before.includes(id), `fixture: ${id} starts in Inbox ` + JSON.stringify(entry.before));
        // 2. A filing that answers words which asked nothing is a progress note: Sent at once (Inbox without the fix).
        assert.equal(entry.before.includes('qa-quote'), BROKEN, `qa-quote ${BROKEN ? 'starts in Inbox (broken)' : 'is Sent from the start'} ` + JSON.stringify(entry.before));
        // 1. Didn't need me on two filings about unrelated screens.
        await vote(page, 'qa-swipe', 'filed for the builder', 'Didn’t need me');
        // With the fix one vote already teaches the other filings (the photo one leaves Inbox, so it offers Should've
        // notified me instead); without it the second filing still asks for its own vote.
        if (BROKEN) await vote(page, 'qa-photo', 'sent to the builder', 'Didn’t need me');
        else { await nap(800); entry.oneVote = await inbox(page); assert.ok(!entry.oneVote.includes('qa-photo') && !entry.oneVote.includes('qa-titlebar'), 'one vote taught the other filings ' + JSON.stringify(entry.oneVote)); }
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
          assert.ok(!ids.includes('qa-swipe') && !ids.includes('qa-photo'), `${name}: the voted threads moved ` + JSON.stringify(ids));
          // 3. The delivery and an unrelated answer never move.
          for (const id of ['qa-live', 'qa-garden']) assert.ok(ids.includes(id), `${name}: ${id} stays in Inbox ` + JSON.stringify(ids));
          if (BROKEN) assert.ok(ids.includes('qa-titlebar') && ids.includes('qa-quote'), `${name} (broken): nothing learned ` + JSON.stringify(ids));
          else assert.ok(!ids.includes('qa-titlebar') && !ids.includes('qa-quote'), `${name}: the third filing learned Didn't need me ` + JSON.stringify(ids));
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
