'use strict';
// wizard-ux issue 2316 in a real browser: with Smart inbox on (wizard/smart-inbox) a thread whose status line is `check`
// ("Your call") no longer looks like a Needs you thread: no amber dot, no "Your call" line and no Mark done beside it,
// matching its list row (no amber dot once read). A needs_you thread keeps its amber "Needs you" line with Mark done.
// Smart inbox off: both keep their line as before. Main (Archimedes) and routed (Claude) threads alike. Phone 412x915 and Classic desktop 1440x900, Nebula and
// obsidian-light. Synthetic transport only; writes are answered in memory (only seen marks are expected).
// QA_WEB=<main>/web QA_EXPECT=broken runs the baseline (main draws the amber line on the check thread); QA_OUT keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://smart-inbox-check-2316.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'smart-inbox-check-2316-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  last_assistant_at: iso(s.at), preview: s.ask, preview_role: 'assistant', wizard_attention: { state: s.state, ask: s.ask } });
// Main (Archimedes) threads and routed ones (a second agent, Claude, whose list comes through ?agent=claude).
const AGENTS = [
  { id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
];
const ROWS = [
  { id: 'qa-check', title: 'Signal chat names', state: 'check', ask: 'Renamed the chats. Check they look right.', at: now - 6 * 6e4 },
  { id: 'qa-needs', title: 'Flight seat', state: 'needs_you', ask: 'Window or aisle?', at: now - 9 * 6e4 },
  { id: 'qa-done', title: 'Clip edit', state: 'done', ask: 'Sent the clip to Miguel.', at: now - 12 * 6e4 },
].map(s => ({ ...s, raw: shape(s) }));
const ROUTED = [
  { id: 'qa-check-r', title: 'Essay outline', state: 'check', ask: 'Outline is in the doc. Have a look.', at: now - 7 * 6e4, routed: true },
  { id: 'qa-needs-r', title: 'Essay title', state: 'needs_you', ask: 'Pick a title', at: now - 10 * 6e4, routed: true },
].map(s => ({ ...s, raw: shape(s) }));
const ALL = [...ROWS, ...ROUTED], CASES = [ROWS[0], ROWS[1], ...(process.env.QA_ROUTED === 'off' ? [] : ROUTED)];
// Every thread read up to now (the issue: once read, the list shows no dot for the check thread).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(ALL.map(s => [s.id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now }])) } });
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of SHELLS) for (const skin of SKINS) for (const on of [true, false]) for (const row of CASES) {
      const phone = shell === 'phone', stem = `${shell}-${skin}-${on ? 'on' : 'off'}-${row.state}${row.routed ? '-routed' : ''}`, entry = { stem, errors: [], writes: [] }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(on ? { 'wizard/smart-inbox': true } : {}) };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p);
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? {} : { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: (u.searchParams.get('agent') === 'claude' ? ROUTED : ROWS).map(s => s.raw), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'About ' + s.title, timestamp: s.at / 1000 - 60 }, { role: 'assistant', content: s.ask, timestamp: s.at / 1000 }] } : { session: s.raw } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (on) await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/smart-inbox'), null, { timeout: 15000 });
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(1200);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const rowSel = `[data-chopen="${row.id}"]`;
        await vis(rowSel).waitFor({ timeout: 15000 });
        // The list row's amber marker (the one Needs you dot): read before the thread opens.
        const dots = () => vis(rowSel).evaluate(n => [...n.querySelectorAll('.ch-chan-dot, [class*="needs"]')].filter(x => x.getClientRects().length).map(x => String(x.className)));
        const amber = list => list.some(c => !/\bnew\b/.test(c)); // a green (unread) dot carries "new"; anything else is amber
        entry.rowBefore = await dots(); entry.rowAmber = amber(entry.rowBefore);
        await vis(rowSel).click();
        await page.waitForFunction(id => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), row.id, { timeout: 15000 });
        await nap(1500);
        entry.thread = await page.evaluate(() => {
          const t = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length), msgs = t?.querySelector('.ch-msgs');
          const visible = n => !!n && n.getClientRects().length > 0;
          const line = [...(msgs?.querySelectorAll('[data-needs-line]') || [])].filter(visible);
          return { line: line.length, lineText: line.map(n => n.innerText.replace(/\s+/g, ' ').trim()),
            amberDot: [...(msgs?.querySelectorAll('.ch-chan-dot') || [])].filter(visible).length,
            yourCall: /Your call/.test(msgs?.innerText || ''), needsYou: /Needs you/.test(msgs?.innerText || ''),
            markDone: [...(t?.querySelectorAll('[data-chmarkdone]') || [])].filter(visible).length };
        });
        await page.screenshot({ path: path.join(out, `${stem}.png`) });
        // Back to the list: once read, the row shows no dot at all for a check (Smart inbox on); amber stays for needs_you.
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone); await nap(1200);
        entry.rowAfter = await dots();
        const th = entry.thread, isCheck = row.state === 'check';
        // Want: the thread answers "is this waiting on me?" like the list does.
        entry.ok = isCheck && on ? th.line === 0 && th.amberDot === 0 && !th.yourCall && th.markDone === 0 && !entry.rowAmber && entry.rowAfter.length === 0
          : isCheck ? th.line === 1 && th.yourCall && th.markDone >= 1
          : th.line === 1 && th.needsYou && th.amberDot >= 1 && th.markDone >= 1 && entry.rowAmber;
        if (!expectBroken) assert.ok(entry.ok, `${stem}: ${JSON.stringify({ rowBefore: entry.rowBefore, rowAfter: entry.rowAfter, ...th })}`);
        assert.equal(entry.writes.filter(w => !/^PUT \/wizard\/(thread-seen|v1\/channels\/read)$/.test(w) && !/ui-preferences$/.test(w)).length, 0, 'only seen marks are written: ' + entry.writes.join(', '));
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.some(e => !e.ok && /-on-check(-routed)?$/.test(e.stem)), 'baseline: main draws the amber Your call line on the check thread');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'MISMATCH', JSON.stringify({ rowBefore: e.rowBefore, rowAfter: e.rowAfter, ...e.thread }));
  }
})().catch(e => { console.error(e); process.exit(1); });
