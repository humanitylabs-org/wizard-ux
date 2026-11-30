'use strict';
// wizard-ux issue 2183 in a real browser, disposable synthetic box only (same fixture as tests/qa-attention-votes.cjs):
// the attention vote is a chip at the left end of the thread's actions row, and with wizard/mark-done-archives on the
// row's Mark done takes Archive's place (and always archives). Phone 412x915, Classic and AI apps desktop 1280x900,
// Nebula, Obsidian light and Signal, Smart inbox on. QA_MIX picks the switches:
//   all (default): attention-votes + mark-done-archives. Inbox: [Didn't need me] ... [Snooze] [Archive]; needs you:
//     [Didn't need me] ... [Snooze] [Mark done] (no Archive); Sent with a Your call: [Should've notified me] ... [Snooze]
//     [Mark done]; one row, no wrap, no sideways scroll, Snooze icon-only on the phone; the chip turns into the accent
//     Moved to Sent / Moved to Inbox and back; no line of its own; Mark done archives (also with a second ask waiting).
//   votes-off: no chip, the row as before (Snooze · Mark done for an ask, since Mark done archives).
//   mda-off: the chip, and Archive stays beside Mark done (three buttons).
//   header: wizard/header-actions on too: the row under the reply holds only the chip (and Mark done).
//   none: both off: the row is exactly as on main (Mark done · Snooze · Archive), no chip.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://vote-chip-2183.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'vote-chip-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light,signal').split(','), MIX = process.env.QA_MIX || 'all', SW = !['votes-off', 'none'].includes(MIX), MDA = !['mda-off', 'none'].includes(MIX), HEAD = MIX === 'header', ID = 'wizard/attention-votes', VOTES = new Map(); // thread -> Map(turn -> vote), shared by every device of a case
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24), TODAY = new Date(now).toISOString().slice(0, 10);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily' },
  { id: 'priority', agent: 'hermes', name: '🔥 Priority', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
let THREADS, BOX;
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-failed': { title: 'Book the train', at: now - 70 * M, status: 'failed', msgs: [['user', 'Book the 9:10 train to Porto', 0]] },
  'qa-quiet': { title: 'Sent to Miguel', at: now - 10 * M, quiet: true, attention: { state: 'done', ask: 'Sent.' }, msgs: [['user', 'Sent to Miguel, done', 0], ['assistant', 'Noted.', 20]] },
  'qa-working': { title: 'Summarise the report', at: now - 2 * M, status: 'running', msgs: [['user', 'Summarise the quarterly report', 0]] },
  'qa-daily': { title: 'Daily · today', at: now - 4 * 3600e3, channel: 'daily', msgs: [['user', 'signal sweep', 0], ['assistant', 'Two things wait on you; the rest is done.', 30]] },
  'qa-prio': { title: 'Tax return', at: now - 2 * D, channel: 'priority', msgs: [['user', 'File the tax return', 0], ['assistant', 'Drafted; one number to confirm.', 60]] },
  'qa-long': { title: 'Long read', at: now - 4 * D, msgs: Array.from({ length: 12 }, (_, i) => [i % 2 ? 'assistant' : 'user', (i % 2 ? 'Here is part ' + i + ' of the long answer. ' : 'Go on with part ' + i + '. ').repeat(i % 2 ? 9 : 1), i * 30]) },
  'qa-check': { title: 'Sony price', at: now - 6 * D, quiet: true, attention: { state: 'check', ask: '[SILENT] Worth buying at this price?' }, msgs: [['user', 'Watch the Sony price', 0], ['assistant', 'Price on the Sony is down to 8,990. I didn’t buy it. Worth buying at this price?', 60]] },
  'qa-two': { title: 'Desk layouts', at: now - 40 * M, attention: { state: 'needs_you', ask: 'Pick layout A or B?', items: [{ id: 'it-a', ask: 'Pick layout A or B?' }, { id: 'it-b', ask: 'Which chair colour?' }] }, msgs: [['user', 'Draft two desk layouts', 0], ['assistant', 'Two desk layouts are ready. Pick layout A or B? Also: which chair colour?', 60]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] }], next: null, check: null });
const PHONE_W = Number(process.env.QA_PHONE_W || 412); // 390 / 360: the chip drops its icon before its words clip
const report = { origin, web, mix: MIX, phoneWidth: PHONE_W, cases: [] }, EVENTS = [];
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${MIX}-${shell}${phone && PHONE_W !== 412 ? PHONE_W : ''}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [], votes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh(); VOTES.clear();
      const context = await browser.newContext({ viewport: phone ? { width: PHONE_W, height: 915 } : { width: 1280, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/smart-inbox': true, ...(SW ? { [ID]: true } : {}), ...(MDA ? { 'wizard/mark-done-archives': true } : {}), ...(HEAD ? { 'wizard/header-actions': true } : {}) };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            const vm = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
            if (vm) {
              const sid = decodeURIComponent(vm[1]); if (!THREADS[sid]) return r.fulfill({ status: 404, json: { error: 'unknown_thread' } });
              const t = VOTES.get(sid) || new Map(); VOTES.set(sid, t);
              if (method === 'PUT') { const b = q.postDataJSON() || {}; entry.votes.push({ method, sid, ...b }); if (!['needed', 'not_needed'].includes(b.vote)) return r.fulfill({ status: 400, json: { error: 'bad_vote' } }); const v = { ...b, at: Date.now() }; t.set(b.turn, v); return r.fulfill({ json: { vote: { thread_id: sid, ...v } } }); }
              if (method === 'DELETE') { const turn = u.searchParams.get('turn'); entry.votes.push({ method, sid, turn }); t.delete(turn); return r.fulfill({ json: { ok: true } }); }
            }
            if (method === 'POST' && p === '/wizard/v1/thread-done') { const b = q.postDataJSON() || {}; EVENTS.push({ stem, ...b }); return r.fulfill({ json: { ok: true } }); }
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            const am = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
            if (method === 'PATCH' && am) { const b = q.postDataJSON() || {}; BOX.patches.push({ id: am[1], ...b }); const rec = BOX.records.find(x => x.id === am[1]); if (!rec) return r.fulfill({ status: 404, json: { error: 'not_found' } }); if (b.action === 'archive') rec.state = 'archived'; return r.fulfill({ json: { record: rec } }); }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) { const s = THREADS[decodeURIComponent(pm[1])], b = q.postDataJSON() || {}; if ('archived' in b) s.archived = !!b.archived; return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), s) } }); }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          // Every thread's newest vote (issue 2182; wizard-agent-service's list route).
          if (p === '/wizard/v1/attention-votes') { entry.listReads = (entry.listReads || 0) + 1; return r.fulfill({ json: { votes: [...VOTES].map(([sid, t]) => [...t.values()].sort((a, b) => b.at - a.at)[0] && { thread_id: sid, ...[...t.values()].sort((a, b) => b.at - a.at)[0] }).filter(Boolean) } }); }
          const vg = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
          if (vg) { entry.voteReads = (entry.voteReads || 0) + 1; const sid = decodeURIComponent(vg[1]); return r.fulfill({ json: { votes: [...(VOTES.get(sid) || new Map()).values()] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') {
            if (u.searchParams.get('kind') === 'needs_you') { entry.needsReads = (entry.needsReads || 0) + 1; return r.fulfill({ json: { records: BOX.records.filter(x => x.state === 'new'), check: null, stay: ['qa-daily'] } }); }
            return r.fulfill({ json: { records: [], check: null, stay: ['qa-daily'] } });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/channels/daily/days') return r.fulfill({ json: { today: 'qa-daily', days: [{ day: TODAY, sessionId: 'qa-daily', title: 'Daily · today', opener: 'signal sweep', count: 2, lastAt: iso(now - 4 * 3600e3) }], next: null } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        const boot = async pg => {
          await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
          await pg.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await pg.evaluate(() => __wos.openSheet('inbox')); else await pg.evaluate(() => __wux.openChatsList());
          await pg.locator('.ch-list [data-chopen="qa-urgent"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
          await nap(900);
        };
        await boot(page);
        const back = pg => pg.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        const shot = async (name, pg = page) => { await pg.evaluate(() => document.fonts.ready); await nap(300); await pg.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const open = async (sid, words, pg = page) => {
          if (phone && await pg.locator('.ch-thread').filter({ visible: true }).count()) { await back(pg); await nap(700); }
          // An Inbox thread from its row, as a person taps it; a Sent one (behind the Inbox menu) through the shell's own open.
          const row = pg.locator(`.ch-list [data-chopen="${sid}"]`).filter({ visible: true }).first();
          if (await row.count()) await row.click();
          else await pg.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, sid]);
          await pg.locator('.ch-thread').filter({ visible: true }).first().getByText(words).first().waitFor({ timeout: 10000 }); await nap(1000);
        };
        // The actions row under the last reply as a person sees it: its buttons in order, one line, no sideways scroll.
        const row = (pg = page) => pg.evaluate(() => {
          const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.getBoundingClientRect().width);
          if (!th) return null;
          const r = th.querySelector('.ch-msgs .ch-tacts');
          const vis = n => !!n.getClientRects().length && getComputedStyle(n).display !== 'none';
          const kids = r ? [...r.children].filter(vis).map(n => { const b = n.getBoundingClientRect(), cs = getComputedStyle(n); const ic = [...n.querySelectorAll('svg')].filter(vis);
            return { k: n.classList.contains('ch-avote-b') ? 'chip' : n.classList.contains('ch-tact-md') ? 'markdone' : n.dataset.chact || n.tagName, text: (n.querySelector('.ch-avote-t') || n).innerText.trim(), label: n.getAttribute('aria-label') || '',
              icon: ic.length ? ic[0].getAttribute('class') || 'svg' : '', cut: (() => { const t = n.querySelector('.ch-avote-t'); if (!t) return false; const r = document.createRange(); r.selectNodeContents(t); return r.getBoundingClientRect().width > t.getBoundingClientRect().width + 0.25; })(), x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), border: cs.borderTopStyle, color: cs.color, bg: cs.backgroundColor, font: cs.fontFamily, size: cs.fontSize, radius: cs.borderTopLeftRadius }; }) : [];
          const rb = r?.getBoundingClientRect();
          const probe = document.createElement('i'); r?.append(probe); const tok = {}; for (const [k, v] of Object.entries({ muted: 'var(--wz-text-muted)', accent: 'var(--wz-accent)' })) { probe.style.color = v; tok[k] = getComputedStyle(probe).color; } probe.remove();
          const lines = new Set(kids.map(k => Math.round(k.y + k.h / 2))).size;
          return { kids, order: kids.map(k => k.k), lines, overflow: r ? r.scrollWidth - r.clientWidth : 0, rowW: rb ? Math.round(rb.width) : 0, rowX: rb ? Math.round(rb.x) : 0, tok,
            strayLine: [...th.querySelectorAll('.ch-avote, .ch-avote-b')].some(n => !n.closest('.ch-tacts')), chips: th.querySelectorAll('.ch-avote-b').length,
            header: [...th.querySelectorAll('.ch-head [data-chact]'), ...document.querySelectorAll('[data-aadact]')].filter(vis).map(n => n.dataset.chact || n.dataset.aadact) }; // AI apps: its own top row (desktop-keys.js)
        });
        const gap = kids => kids.slice(1).map((k, i) => k.x - (kids[i].x + kids[i].w));
        entry.switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(id), ID);
        assert.equal(entry.switchOn, SW, 'attention-votes is ' + (SW ? 'on' : 'off'));
        const chip = r => r.kids.find(k => k.k === 'chip');
        // The bell, unless a narrow phone row needed its room (then it is gone first).
        const iconOk = (k, re) => (k.icon ? re.test(k.icon) : phone && PHONE_W < 412); // below 390 px even the bare words may clip (the issue allows it, icon first)
        const tapChip = () => page.locator('.ch-thread .ch-tacts .ch-avote-b').filter({ visible: true }).first().click();
        // The chip's words after a tap, as soon as they read `want` (a slow machine repaints later), else what it reads at 6 s.
        const chipReads = async want => { let r; for (let i = 0; i < 30; i++) { r = await row(); if (chip(r)?.text === want) break; await nap(200); }
          // and until the box answered: a tap while the last one is still saving is ignored by design (issue 2112)
          await page.waitForFunction(() => [...(window.WizCore.attentionVotes?._state?.values() || [])].every(t => !t.busy.size), null, { timeout: 6000 }).catch(() => {}); await nap(300); return row(); };
        // Inbox thread, nothing asked.
        await open('qa-urgent', 'plumber can come'); const a = entry.inbox = await row(); await shot('1-inbox');
        // A needs-you thread in Inbox.
        await open('qa-needs', 'Tuesday 10:00 or Thursday 16:00'); const b = entry.needs = await row(); await shot('2-needs-you');
        // A Sent thread whose agent asked for his call: the longest row (Should've notified me + Snooze + Mark done).
        await open('qa-check', 'Worth buying at this price'); const c3 = entry.sentCheck = await row(); await shot('3-sent-your-call');
        // A plain Sent thread.
        await open('qa-read', 'Tomatoes by the wall'); const d = entry.sent = await row(); await shot('3b-sent');
        for (const [name, r] of Object.entries({ inbox: a, needs: b, sentCheck: c3, sent: d })) {
          assert.ok(r && r.kids.length, name + ': a row ' + JSON.stringify(r));
          assert.equal(r.lines, 1, name + ': one line ' + JSON.stringify(r.order)); assert.ok(r.overflow <= 0, name + ': no sideways scroll ' + r.overflow);
          assert.equal(r.strayLine, false, name + ': no vote line of its own');
          const last = r.kids.at(-1); assert.ok(last.x + last.w <= r.rowX + r.rowW + 1, name + ': nothing past the row end');
        }
        if (SW) {
          assert.deepEqual(a.order, HEAD ? ['chip'] : ['chip', 'snooze', 'done'], 'Inbox row ' + JSON.stringify(a.order));
          assert.equal(chip(a).text, 'Didn’t need me'); assert.ok(iconOk(chip(a), /ic-off/), 'crossed-out bell ' + chip(a).icon);
          assert.equal(chip(d).text, 'Should’ve notified me'); assert.ok(iconOk(chip(d), /ic-on/), 'ringing bell ' + chip(d).icon);
          assert.equal(chip(c3).text, 'Should’ve notified me');
          assert.deepEqual(b.order, HEAD ? ['chip', 'markdone'] : MDA ? ['chip', 'snooze', 'markdone'] : ['chip', 'markdone', 'snooze', 'done'], 'needs-you row ' + JSON.stringify(b.order));
          assert.deepEqual(c3.order, HEAD ? ['chip', 'markdone'] : MDA ? ['chip', 'snooze', 'markdone'] : ['chip', 'markdone', 'snooze', 'done'], 'Sent Your call row ' + JSON.stringify(c3.order));
          for (const r of [a, b, c3, d]) {
            const k = chip(r); assert.equal(r.kids[0].k, 'chip', 'the chip is at the left end');
            assert.ok(!(k.cut && k.icon), 'the chip never cuts its words while its icon shows ' + JSON.stringify(k));
            assert.ok(Math.abs(k.x - r.rowX) <= 1, 'flush left ' + k.x + ' ' + r.rowX);
            assert.equal(k.h, 34, 'chip 34 px tall'); assert.equal(k.border, skin === 'signal' ? 'dashed' : 'dashed'); assert.equal(k.color, r.tok.muted, 'muted text'); assert.equal(k.size, '12.5px');
            assert.equal(k.bg, 'rgba(0, 0, 0, 0)', 'no fill');
            if (skin === 'signal') { assert.match(k.font, /mono/i, 'Signal: monospace'); assert.equal(k.radius, '0px', 'Signal: square'); }
            const sz = r.kids.find(x => x.k === 'snooze');
            if (sz) { if (phone) { assert.equal(sz.text, '', 'phone: Snooze is icon only'); assert.deepEqual([sz.w, sz.h], [38, 34]); assert.equal(sz.label, 'Snooze: bring this thread back later'); } else assert.equal(sz.text, 'Snooze', 'desktop keeps the label'); }
            const f = r.kids.at(-1); if (f.k !== 'chip') assert.ok(f.text === 'Archive' || f.text === 'Mark done', 'the finishing button keeps its words ' + f.text);
            if (phone && !HEAD) assert.ok(gap(r.kids.slice(1)).every(g => g >= 6), 'at least 6 px between the right-hand buttons ' + JSON.stringify(gap(r.kids)));
          }
          if (phone) entry.longest = { chip: chip(c3).w, row: c3.rowW, icon: chip(c3).icon, gaps: gap(c3.kids) };
          // Three buttons beside the chip on a phone (mark-done-archives off): the chip's icon goes before its words clip.
          if (phone && !MDA && !HEAD) { entry.fourButtons = { icon: chip(c3).icon, text: chip(c3).text, w: chip(c3).w }; assert.equal(chip(c3).icon, '', 'the chip drops its icon first ' + JSON.stringify(entry.fourButtons)); }
          else if (!phone || PHONE_W >= 412) assert.match(chip(c3).icon, /ic-on/, 'room for the icon');
          if (phone) entry.chipFit = Object.fromEntries(Object.entries({ inbox: a, needs: b, sentCheck: c3, sent: d }).map(([n, r]) => [n, { w: chip(r).w, icon: !!chip(r).icon, cut: chip(r).cut }]));
          // The tap: accent Moved to Sent, a second tap back; Snooze / Archive unchanged by it.
          await open('qa-urgent', 'plumber can come'); await tapChip();
          const a1 = entry.inboxVoted = await chipReads('Moved to Sent'); await shot('4-inbox-voted');
          assert.equal(chip(a1).text, 'Moved to Sent'); if (!chip(a1).cut) assert.ok(/ic-ok/.test(chip(a1).icon) || (phone && PHONE_W < 412), 'a check ' + chip(a1).icon); assert.ok(!(chip(a1).cut && chip(a1).icon), 'icon goes before the words clip');
          assert.equal(chip(a1).border, 'solid'); assert.equal(chip(a1).color, a1.tok.accent, 'accent text'); assert.notEqual(chip(a1).bg, 'rgba(0, 0, 0, 0)', 'accent tint');
          assert.deepEqual(a1.order, a.order, 'the vote changes no button'); assert.equal(a1.lines, 1); assert.ok(a1.overflow <= 0);
          await tapChip(); const a2 = await chipReads('Didn’t need me');
          assert.equal(chip(a2).text, 'Didn’t need me', 'the second tap takes it back'); assert.equal(chip(a2).border, 'dashed');
          await open('qa-read', 'Tomatoes by the wall'); await tapChip(); const d1 = entry.sentVoted = await chipReads('Moved to Inbox'); await shot('4b-sent-voted');
          assert.equal(chip(d1).text, 'Moved to Inbox'); assert.equal(d1.lines, 1); assert.ok(d1.overflow <= 0);
          await tapChip(); assert.equal(chip(await chipReads('Should’ve notified me')).text, 'Should’ve notified me');
          // A running thread: its usual buttons and no chip.
          await open('qa-working', 'Summarise the quarterly report'); entry.running = await row();
          assert.ok(!entry.running || !entry.running.order.includes('chip'), 'no chip while running ' + JSON.stringify(entry.running?.order));
        } else {
          for (const r of [a, b, c3, d]) assert.ok(!r.order.includes('chip') && r.chips === 0, 'switch off: no chip');
          assert.deepEqual(a.order, HEAD ? [] : ['snooze', 'done']);
          assert.deepEqual(b.order, MDA ? ['snooze', 'markdone'] : ['markdone', 'snooze', 'done'], 'needs-you row ' + JSON.stringify(b.order));
          if (!phone) { const sz = a.kids.find(x => x.k === 'snooze'); assert.equal(sz.text, 'Snooze'); }
          const sz = b.kids.find(x => x.k === 'snooze'); assert.equal(sz.text, 'Snooze', 'votes off: Snooze keeps its label everywhere');
        }
        if (HEAD) assert.deepEqual([...new Set(a.header)].sort(), ['done', 'snooze'], 'header holds Snooze and Archive ' + JSON.stringify(a.header));
        // Mark done from the row: the ask is recorded done and the thread ends archived, also with a second ask waiting.
        if (MDA) {
          for (const [sid, words] of [['qa-two', 'Two desk layouts are ready'], ['qa-needs', 'Tuesday 10:00 or Thursday 16:00']]) {
            await open(sid, words); const before = EVENTS.length;
            await page.locator('.ch-thread .ch-tacts .ch-tact-md').filter({ visible: true }).first().click(); await nap(1500);
            const st = await page.evaluate(sid => { const s = (window.WizLive?.sessions || []).find(x => x.id === sid) || {}; return { archived: !!s.archived }; }, sid);
            entry['markdone_' + sid] = { archived: st.archived, events: EVENTS.slice(before).map(e => e.ask) };
            assert.equal(st.archived, true, sid + ': Mark done archived it ' + JSON.stringify(entry['markdone_' + sid]));
            assert.equal(EVENTS.length - before, 1, sid + ': the ask recorded done once');
          }
        } else {
          await open('qa-two', 'Two desk layouts are ready'); await page.locator('.ch-thread .ch-tacts .ch-tact-md').filter({ visible: true }).first().click(); await nap(1200);
          entry.markdoneOff = await page.evaluate(() => { const s = (window.WizLive?.sessions || []).find(x => x.id === 'qa-two') || {}; return { archived: !!s.archived }; });
          assert.equal(entry.markdoneOff.archived, false, 'mark-done-archives off: Mark done only clears');
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, `report-${MIX}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ mix: MIX, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
