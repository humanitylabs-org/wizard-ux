'use strict';
// wizard-ux issue 1359 in a real browser: the jump-to-Needs-you pill at the top of a thread. With an open Needs you
// (amber) or replies that were unread when the thread opened (green) above the view, a pill reads their counts; one
// tap lands on the nearest (amber first), the count drops, and the pill goes when none are left; Mark done drops the
// amber count at once; a marker below gets the bottom pill. Main (Archimedes) and routed (Claude) threads. Phone
// 412x915 (browser and the APK's WizardOS-DocScroll document scroll) and desktop 1440x900 (Classic and AI apps),
// Nebula + Grove, Channels on; ai-narrow = AI apps at 820 px, a narrow thread column (issue 1380: ↓ pill vs ↓ Latest). Routed threads cover each kind: Claude, a host profile, a container and a restricted agent. Synthetic transport only; writes are answered in memory.
// QA_WEB=<main>/web QA_EXPECT=broken runs the baseline (no pill); QA_OUT=<dir> keeps the screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-activity.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'needs-jump-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SPACES = [{ id: 'launch', name: 'WizardOS Chats', agent: 'hermes', threads: ['qa-y1', 'qa-w1'], createdAt: iso(now - 9e8) }];
const AGENTS = [
  { id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
];
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_assistant_at: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: !!s.archived, preview: s.preview || 'Done.', ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) });
const ROWS = [
  { id: 'qa-w1', title: 'Press notes', status: 'running', at: now - 20 * 6e4, preview: 'Drafting…' },
  { id: 'qa-y1', title: 'Launch checklist', at: now - 390e3, attention: { state: 'needs_you', ask: 'Pick a date' }, preview: 'Which date works?' },
  { id: 'qa-o1', title: 'Mentor call', at: now - 390e3, attention: { state: 'needs_you', ask: 'Pick a date' }, preview: 'Which date works?' },
  { id: 'qa-g1', title: 'Weekend plans', at: now - 390e3, preview: 'Here is a plan.' },
  { id: 'qa-r1', title: 'Voice keys', at: now - 2 * 36e5 },
  { id: 'qa-r2', title: 'Store listing', at: now - 2 * 864e5 },
  { id: 'qa-a1', title: 'Old idea', at: now - 3 * 864e5, archived: true },
].map(shape);
const CLAUDE = [{ id: 'qa-c1', title: 'Essay outline', at: now - 390e3, attention: { state: 'needs_you', ask: 'Pick a title' }, preview: 'Which title?' }].map(shape);
// Routed agents of each kind (host profile, container, restricted), each with its own Needs you or unread thread.
const ROUTED = {
  claude: CLAUDE,
  host: [{ id: 'qa-h1', title: 'Host disk check', at: now - 390e3, attention: { state: 'needs_you', ask: 'Approve cleanup' }, preview: 'Which date works?' }].map(shape),
  container: [{ id: 'qa-k1', title: 'Container build', at: now - 390e3, preview: 'Here is a plan.' }].map(shape),
  restricted: [{ id: 'qa-x1', title: 'Locked notes', at: now - 390e3, attention: { state: 'needs_you', ask: 'Pick one' }, preview: 'Which date works?' }].map(shape),
};
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const ALL = [...ROWS, ...Object.values(ROUTED).flat()];
// mixed = amber, then the owner's own message, so no green (issue 2711); green = unread replies only; amber = top and bottom pill;
// own = issue 2617: the Needs you reply is the newest and taller than the screen (no pill for the reply being read)
const SCEN = { 'qa-o1': 'own', 'qa-y1': 'mixed', 'qa-g1': 'green', 'qa-c1': 'amber', 'qa-h1': 'mixed', 'qa-k1': 'green', 'qa-x1': 'mixed' };
const para = n => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything.`).join('\n\n');
const LONG = [];
// Issue 2711: a reply above the owner's own latest message is read, so the unread replies (6, 7 and the asking one)
// come after the owner's last message ("Step 7?"), each a later message of its own.
for (let i = 0; i < 8; i++) LONG.push(...(i < 7 ? [{ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: now / 1000 - 9000 + i * 600 }] : []), { role: 'assistant', content: para(4), timestamp: now / 1000 - 8990 + i * 600 });
LONG.push({ role: 'assistant', content: 'Which date works?\n\n' + para(14), timestamp: now / 1000 - 390 });
// Issue 2617: mixed and amber threads end with a long message of the owner's, so the whole Needs you reply (line and
// bubble) can scroll above the header; only then does it count as above. That message answers every reply above it,
// so those threads have no New replies (issue 2711): only the amber Needs you counts.
const LONG_AFTER = [...LONG, { role: 'user', content: 'Thinking about it.\n\n' + para(14), timestamp: now / 1000 - 300 }];
const repAt = i => iso((now / 1000 - 8990 + i * 600) * 1000); // reply i of LONG (0..7), then the asking one
// Read through reply 5: replies 6 and 7 are green on open (the asking reply counts once, as amber).
const SEEN = { initializedAt: 1, threads: Object.fromEntries([['qa-y1', ''], ['qa-o1', ''], ['qa-g1', ''], ['qa-h1', 'agent/host/'], ['qa-k1', 'agent/container/'], ['qa-x1', 'agent/restricted/']].map(([id, k]) => [k + 'direct:' + id, { messageCount: 2, status: 'completed', updatedAt: repAt(5), assistantActivityAt: repAt(5), seenAt: now - 864e5 }]).concat(['direct:qa-r1', 'direct:qa-r2', 'agent/claude/direct:qa-c1'].map(id => [id, { messageCount: 2, status: 'completed', updatedAt: iso(now), assistantActivityAt: iso(now), seenAt: now }]))) };
const cases = (process.env.QA_CASES || 'phone,phone-doc,classic,ai-apps,ai-narrow').split(','), expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of ['nebula', 'grove']) for (const sid of (process.env.QA_THREADS || Object.keys(SCEN).join(',')).split(',')) {
      const phone = shell.startsWith('phone'), ai = shell.startsWith('ai-'), stem = `${shell}-${skin}-${sid}`, entry = { stem, errors: [], writes: [], steps: [] }; report.push(entry);
      const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' + (shell === 'phone-doc' ? ' WizardOS-DocScroll' : '');
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: shell === 'ai-narrow' ? 820 : 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce', ...(phone ? { userAgent: ua } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true };
        await context.addInitScript(({ shell, skin, mix, spaces, ai }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': ai ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix, spaces: SPACES, ai });
        const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: structuredClone(SPACES) };
        let seen = structuredClone(SEEN);
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p);
            if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: SCEN[s.id] ? (['mixed', 'amber'].includes(SCEN[s.id]) ? LONG_AFTER : LONG) : [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.waitForFunction(() => true, null, { timeout: 15000 });
        if (ai) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        else await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis(`[data-chopen="${sid}"]`).click(); // AI apps lists chats in its own .ch-list too (its old .aad-rw rows are gone)
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].filter(n => n.getClientRects().length).length >= 9, null, { timeout: 15000 });
        await nap(3600); // through the opening settle
        // The visible pills' words ('' when hidden) and the thread's scroll box.
        const pills = () => page.evaluate(() => Object.fromEntries(['up', 'down'].map(d => { const b = [...document.querySelectorAll(`[data-chjump="${d}"]`)].find(n => !n.hidden && n.getClientRects().length); return [d, b ? [...b.children].map(c => c.textContent.trim()).join(' ') : '']; })));
        const toBottom = () => page.evaluate(() => { const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length); const sc = nb.scrollHeight > nb.clientHeight + 1 ? nb : document.scrollingElement; sc.scrollTop = sc.scrollHeight; });
        const toTop = () => page.evaluate(() => { const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length); const sc = nb.scrollHeight > nb.clientHeight + 1 ? nb : document.scrollingElement; sc.scrollTop = 0; });
        const step = async (name, want) => { await nap(350); const got = await pills(); entry.steps.push({ name, got, want }); if (!expectBroken) assert.deepEqual(got, want, `${stem}: ${name}`); };
        const tapUp = async () => { await vis('[data-chjump="up"]').click(); await nap(400); };
        // The tapped marker is on screen just under the header.
        const landedOn = sel => page.evaluate(sel => { const n = [...document.querySelectorAll(sel)].find(x => x.getClientRects().length); const nb = n.closest('.ch-msgs'), head = n.closest('.ch-thread').querySelector('.ch-head').getBoundingClientRect(); const own = nb.scrollHeight > nb.clientHeight + 1; const top = Math.max(head.bottom, own ? nb.getBoundingClientRect().top : 0); const r = n.getBoundingClientRect(); return Math.round(r.top - top); }, sel);
        // Issue 1380: with markers left above, the ↑ pill is back at the top; the target sits just under it, never behind it.
        const pillOver = sel => page.evaluate(sel => { const n = [...document.querySelectorAll(sel)].find(x => x.getClientRects().length), b = [...document.querySelectorAll('[data-chjump="up"]')].find(x => !x.hidden && x.getClientRects().length);
          if (!b) return false; const r = n.getBoundingClientRect(), p = b.getBoundingClientRect(); return p.bottom > r.top && p.top < r.bottom; }, sel);
        const under = async (sel, what) => { const at = await landedOn(sel), over = await pillOver(sel); await page.screenshot({ path: path.join(out, `${stem}-landed-under-pill.png`) }); entry.steps.push({ name: what + ' (gap, pill over it)', got: [at, over] });
          assert.equal(over, false, `${stem}: ${what}: the ↑ pill covers it (${at})`); assert.ok(at >= 40 && at <= 56, `${stem}: ${what}: lands just under the ↑ pill (${at})`); };
        // Issue 1380: the ↓ pill and ↓ Latest never overlap, and a tap at Latest's centre hits Latest.
        const noStack = async what => { const r = await page.evaluate(() => { const vis = q => [...document.querySelectorAll(q)].find(x => !x.hidden && x.getClientRects().length); const d = vis('[data-chjump="down"]'), l = vis('[data-chlatest]');
          // Issue 1380 kick-back: neither may sit on the thread's Mark done · Snooze · Archive row, and each of those buttons is whole
          // inside the thread column and takes a tap at its centre.
          const hits = (x, y) => x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top, box = n => n.getBoundingClientRect();
          const acts = [...document.querySelectorAll('.ch-tacts > button')].filter(n => { const q = n.getBoundingClientRect(); return q.height && q.top >= 0 && q.bottom <= innerHeight; }) /* on screen (phone: the row ends the thread) */, col = d?.closest('.ch-thread') || l?.closest('.ch-thread');
          const cr = col ? box(col) : null, R = n => { const q = box(n); return [q.left, q.top, q.right, q.bottom].map(Math.round).join(','); };
          const actOver = acts.flatMap(n => [d, l].filter(Boolean).filter(c => hits(box(c), box(n))).map(c => `${c.matches('[data-chlatest]') ? 'Latest' : 'pill'} ${R(c)} on ${n.textContent.trim()} ${R(n)}`));
          const actCut = acts.filter(n => { const q = box(n); return cr && (q.left < cr.left - 0.5 || q.right > cr.right + 0.5); }).map(n => `${n.textContent.trim()} ${R(n)} col ${cr.left}-${cr.right}`);
          const actMiss = acts.filter(n => { const q = box(n); return !document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)?.closest('.ch-tacts > button')?.isSameNode(n); }).map(n => n.textContent.trim());
          if (!d || !l) return { both: false, acts: acts.length, actOver, actCut, actMiss }; const a = d.getBoundingClientRect(), b = l.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return { both: true, overlap: a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top, latestHit: !!hit?.closest('[data-chlatest]'), acts: acts.length, actOver, actCut, actMiss }; });
          entry.steps.push({ name: what + ': ↓ pill vs ↓ Latest', got: r }); if (r.both) { assert.equal(r.overlap, false, `${stem}: ${what}: ↓ pill overlaps ↓ Latest`); assert.equal(r.latestHit, true, `${stem}: ${what}: a tap on ↓ Latest hits the pill`); }
          assert.deepEqual(r.actOver, [], `${stem}: ${what}: ↓ pill or ↓ Latest sits on the action row`); assert.deepEqual(r.actCut, [], `${stem}: ${what}: an action is cut off by the column edge`); assert.deepEqual(r.actMiss, [], `${stem}: ${what}: a tap on an action hits something else`); return r; };
        if (expectBroken) { await toBottom(); await nap(400); entry.ok = !!(await pills()).up; continue; }
        // Issue 2617: scroll into the middle of the Needs you reply (its line above the header, its bubble on screen).
        const intoNeeds = () => page.evaluate(() => { const line = [...document.querySelectorAll('.ch-msgs [data-needs-line]')].find(n => n.getClientRects().length), msg = line.closest('.msg') || line.nextElementSibling;
          const nb = line.closest('.ch-msgs'), own = nb.scrollHeight > nb.clientHeight + 1, sc = own ? nb : document.scrollingElement, head = line.closest('.ch-thread').querySelector('.ch-head').getBoundingClientRect();
          const top = Math.max(head.bottom, own ? nb.getBoundingClientRect().top : 0); sc.scrollTop += line.getBoundingClientRect().top - top + 300;
          const l = line.getBoundingClientRect(), m = msg.getBoundingClientRect(); return { lineAbove: l.bottom < top, msgOnScreen: m.top < top && m.bottom > top + 100 }; });
        if (SCEN[sid] === 'own') {
          // The reply being read is never counted; the unread replies before it still are, and a tap lands on them.
          await step('opened on the line', { up: '↑ 2 New', down: '' });
          const into = await intoNeeds(); entry.steps.push({ name: 'inside the Needs you reply', got: into });
          assert.deepEqual(into, { lineAbove: true, msgOnScreen: true }, `${stem}: scrolled into the reply`);
          await page.screenshot({ path: path.join(out, `${stem}-inside-reply.png`) });
          await step('inside the Needs you reply', { up: '↑ 2 New', down: '' });
          await toBottom(); await step('end of the reply', { up: '↑ 2 New', down: '' });
          await tapUp(); await under(`.ch-msgs .msg.a[data-morph-key="a${Date.parse(repAt(7))}"]`, 'the tap lands on the nearer unread reply');
          await step('after one tap', { up: '↑ 1 New', down: '' });
        } else if (SCEN[sid] === 'green') {
          // Green only: lands on the newest reply (read), the two older unread replies above.
          await step('opened', { up: '↑ 2 New', down: '' });
          await tapUp(); await under(`.ch-msgs .msg.a[data-morph-key="a${Date.parse(repAt(7))}"]`, 'first tap lands on the nearer reply');
          await step('after one tap', { up: '↑ 1 New', down: '' });
          await tapUp(); const k6 = await landedOn(`.ch-msgs .msg.a[data-morph-key="a${Date.parse(repAt(6))}"]`); assert.ok(Math.abs(k6 - 8) <= 3, `${stem}: second tap lands on the other reply (${k6})`);
          await step('after two taps', { up: '', down: '' });
          await toBottom(); await step('back at the bottom, both seen', { up: '', down: '' });
        } else if (SCEN[sid] === 'mixed') {
          // Amber, then the owner's own message: the replies above it are read (issue 2711), so only amber counts.
          await step('opened on the line', { up: '', down: '' });
          const into = await intoNeeds(); assert.equal(into.msgOnScreen, true, `${stem}: inside the reply`);
          await step('inside the Needs you reply', { up: '', down: '' }); // issue 2617
          await toBottom(); await step('scrolled to the end', { up: '↑ 1 Needs you', down: '' });
          await page.screenshot({ path: path.join(out, `${stem}-pill.png`) });
          // nothing else above, so no ↑ pill stays: the line lands at the top of the view (as the green case's last tap)
          await tapUp(); const kl = await landedOn('.ch-msgs [data-needs-line]'); assert.ok(Math.abs(kl - 8) <= 3, `${stem}: the tap lands on the amber line (${kl})`);
          await step('amber tapped', { up: '', down: '' });
          await toBottom(); await step('end again', { up: '↑ 1 Needs you', down: '' });
          // Amber stays until Mark done: after a tap and a scroll back it is counted again. (Mark done now finishes the thread
          // and archives it, wizard-ux issue 2166: tests/qa-mark-done-archives.cjs.)
          await toTop(); await step('top: the reply is below', { up: '', down: '↓ 1 Needs you' });
        } else {
          // Routed agent: amber only, plus the bottom pill when the line is below.
          await step('opened on the line', { up: '', down: '' });
          await toBottom(); await step('end', { up: '↑ 1 Needs you', down: '' });
          await tapUp(); await step('tapped', { up: '', down: '' });
          await toTop(); await step('top: the line is below', { up: '', down: '↓ 1 Needs you' });
          await page.screenshot({ path: path.join(out, `${stem}-down-pill.png`) }); entry.stack = await noStack('top');
          await vis('[data-chjump="down"]').click(); await nap(400); await step('tapped down', { up: '', down: '' });
          await page.screenshot({ path: path.join(out, `${stem}-landed.png`) });
        }
        entry.ok = true;
        assert.equal(entry.writes.filter(w => !w.startsWith('PUT /wizard/thread-seen')).length, 0, 'only seen marks are written: ' + entry.writes.join(', '));
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.every(e => !e.ok), 'baseline: expected no pill');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'NO PILL', JSON.stringify(e.steps));
  }
})().catch(e => { console.error(e); process.exit(1); });
