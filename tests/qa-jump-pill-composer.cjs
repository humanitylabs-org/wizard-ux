'use strict';
// wizard-ux issue 2248 in a real browser: the thread's ↓ Needs you / New pill stays just above the message box, whatever
// its height. With a marker below the view, a 5-line draft lifts the pill above the box's top edge (never over the typed
// text); clearing the draft brings it back down. Phone 412x915 (browser and WizardOS-DocScroll), desktop Classic and AI apps
// (wide and narrow), Nebula + Grove; routed (Claude) and main threads. Synthetic transport only; writes are answered in memory.
// QA_WEB=<main>/web QA_EXPECT=broken runs the baseline (the pill covers the draft); QA_OUT=<dir> keeps the screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-activity.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'jump-composer-evidence');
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
// mixed = amber + green (Mark done drops amber); green = unread replies only; amber = top and bottom pill
const SCEN = { 'qa-y1': 'mixed', 'qa-g1': 'green', 'qa-c1': 'amber', 'qa-h1': 'mixed', 'qa-k1': 'green', 'qa-x1': 'mixed' };
const para = n => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything.`).join('\n\n');
const LONG = [];
for (let i = 0; i < 8; i++) LONG.push({ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: now / 1000 - 9000 + i * 600 }, { role: 'assistant', content: para(4), timestamp: now / 1000 - 8990 + i * 600 });
LONG.push({ role: 'user', content: 'What do you need from me?', timestamp: now / 1000 - 400 }, { role: 'assistant', content: 'Which date works?\n\n' + para(14), timestamp: now / 1000 - 390 });
const repAt = i => iso((now / 1000 - 8990 + i * 600) * 1000); // reply i of LONG (0..7), then the asking one
// Read through reply 5: replies 6 and 7 are green on open (the asking reply counts once, as amber).
const SEEN = { initializedAt: 1, threads: Object.fromEntries([['qa-y1', ''], ['qa-g1', ''], ['qa-h1', 'agent/host/'], ['qa-k1', 'agent/container/'], ['qa-x1', 'agent/restricted/']].map(([id, k]) => [k + 'direct:' + id, { messageCount: 2, status: 'completed', updatedAt: repAt(5), assistantActivityAt: repAt(5), seenAt: now - 864e5 }]).concat(['direct:qa-r1', 'direct:qa-r2', 'agent/claude/direct:qa-c1'].map(id => [id, { messageCount: 2, status: 'completed', updatedAt: iso(now), assistantActivityAt: iso(now), seenAt: now }]))) };
// Threads: main (qa-y1), Claude (qa-c1), host profile (qa-h1), container (qa-k1), restricted (qa-x1).
const cases = (process.env.QA_CASES || 'phone,phone-doc,classic,ai-apps,ai-narrow').split(','), expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of ['nebula', 'grove']) for (const sid of (process.env.QA_THREADS || 'qa-y1,qa-c1,qa-h1,qa-k1,qa-x1').split(',')) {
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
            return r.fulfill({ json: m[2] ? { messages: SCEN[s.id] ? LONG : [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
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
        await vis(`[data-chopen="${sid}"]` + (ai ? `, .aad-rw[data-sid="${sid}"] .aad-row` : '')).click(); // AI apps: the Inbox list or the older side rows
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].filter(n => n.getClientRects().length).length >= 9, null, { timeout: 15000 });
        await nap(3600); // through the opening settle
        // A marker below the view: the ↓ pill shows (routed amber: the asking reply; mixed: its line).
        const toTop = () => page.evaluate(() => { const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length); const sc = nb.scrollHeight > nb.clientHeight + 1 ? nb : document.scrollingElement; sc.scrollTop = 0; nb.dispatchEvent(new Event('scroll')); });
        const geo = () => page.evaluate(() => { const d = [...document.querySelectorAll('[data-chjump="down"]')].find(n => !n.hidden && n.getClientRects().length);
          const f = [...document.querySelectorAll('.ch-compose')].find(n => n.getClientRects().length), r = d?.getBoundingClientRect(), c = f.getBoundingClientRect();
          const l = [...document.querySelectorAll('[data-chlatest]')].find(n => !n.hidden && n.getClientRects().length);
          const o = d && l ? (a => { const b = l.getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; })(d.getBoundingClientRect()) : false;
          return { overLatest: o, latestGap: l ? Math.round(c.top - l.getBoundingClientRect().bottom) : null, pill: !!d, gap: d ? Math.round(c.top - r.bottom) : null, pillBottom: r ? Math.round(r.bottom) : null, boxTop: Math.round(c.top), boxH: Math.round(c.height) }; });
        const type = async text => { const ta = vis('.ch-compose textarea'); await ta.click(); await ta.fill(text); await ta.dispatchEvent('input'); };
        await toTop(); await nap(500);
        const one = await geo(); entry.steps.push({ name: 'one-line box', got: one });
        if (!one.pill) throw Error(`${stem}: no ↓ pill with the line below`);
        await type(['Line one of a longer reply', 'line two keeps going', 'line three', 'line four', 'line five'].join('\n'));
        await nap(500); await toTop(); await nap(400);
        const five = await geo(); entry.steps.push({ name: 'five-line draft', got: five });
        await page.screenshot({ path: path.join(out, `${stem}-five-lines.png`) });
        if (expectBroken) { entry.ok = five.pill && five.gap < 0; continue; }
        assert.ok(five.boxH > one.boxH + 40, `${stem}: the box grew (${one.boxH} → ${five.boxH})`);
        assert.ok(five.pill && five.gap >= 4 && five.gap <= Math.max(24, one.gap + 4), `${stem}: the ↓ pill sits just above the 5-line box (gap ${five.gap}, one line ${one.gap})`);
        assert.ok(five.latestGap === null || five.latestGap >= 4, `${stem}: ↓ Latest sits on the 5-line box (gap ${five.latestGap})`);
        // the pill does not cover the typed text: a tap on the textarea's first line hits the textarea
        const hit = await page.evaluate(() => { const ta = [...document.querySelectorAll('.ch-compose textarea')].find(n => n.getClientRects().length), r = ta.getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + 6)?.closest('.ch-compose'); });
        assert.equal(hit, true, `${stem}: something covers the draft's first line`);
        // the draft clears: the pill comes back down with the box
        await type(''); await nap(500);
        const back = await geo(); entry.steps.push({ name: 'draft cleared', got: back });
        await page.screenshot({ path: path.join(out, `${stem}-cleared.png`) });
        for (const [k, g] of [['one line', one], ['five lines', five], ['cleared', back]]) assert.equal(g.overLatest, false, `${stem}: ${k}: the ↓ pill sits on ↓ Latest`);
        assert.ok(back.pill && back.gap >= 4 && Math.abs(back.pillBottom - one.pillBottom) <= 2, `${stem}: the pill comes back down (${one.pillBottom} → ${back.pillBottom}, gap ${back.gap})`);
        entry.ok = true;
        assert.equal(entry.writes.filter(w => !w.startsWith('PUT /wizard/thread-seen')).length, 0, 'only seen marks are written: ' + entry.writes.join(', '));
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.some(e => e.ok), 'baseline: expected the pill over the draft');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.steps));
  }
})().catch(e => { console.error(e); process.exit(1); });
