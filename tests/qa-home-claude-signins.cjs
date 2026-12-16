'use strict';
// wizard-ux issue 3006 in a real browser: Home's AI zone (phone 412x915 and 390x844, desktop 1440x900 and 900x800, plus the same summary
// as bars in Settings › Resources, WosResources.bars) for one Claude account with extra saved sign-ins that have no verified identity and no reading.
// Fixtures use the Agent Service /wizard/ai-usage account shape (server/ai-usage.mjs connectionRow). Synthetic only.
//   one:   one identified Claude account with a weekly reading + one ready sign-in (no identity, no usage) + one expired
//          sign-in (no identity, no usage)  -> Home shows Claude 1 and that account's weekly meter only.
//   two:   two identified Claude accounts, each with a reading                     -> Claude 2, two meters.
//   none:  only the ready + expired unidentified sign-ins (no usable account)      -> one Claude fallback row, no count.
//   out:   two unidentified expired sign-ins (every sign-in signed out)             -> fallback row + Reconnect Claude.
// Resources › AI accounts (the details sheet) keeps every sign-in. QA_EXPECT=broken (with QA_WEB=<main>/web) records
// the old behaviour (Claude 3, three rows) as the baseline.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://home-claude-signins.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'home-claude-signins-evidence');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? '-before' : '';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const reading = (weekly, session) => ({ status: 'ok', fetchedAt: iso(now), error: null,
  limits: [{ id: 'session', label: 'Session', usedPercent: session, resetsAt: iso(now + 3 * 36e5) }, { id: 'weekly', label: 'Weekly', usedPercent: weekly, resetsAt: iso(now + 4 * 864e5) }] });
const known = (id, email, weekly, session) => ({ id: `claude:${id}`, providerId: 'claude', providerName: 'Claude', name: 'Claude', email, plan: 'Max', paid: null, ...reading(weekly, session) });
const ready = { id: 'claude:default', providerId: 'claude', providerName: 'Claude', name: 'Claude', email: null, plan: null, status: 'unavailable', fetchedAt: null, limits: [], paid: null, error: { code: 'provider_error', message: 'Usage unavailable' } };
const expired = (id = 'old') => ({ id: `claude:${id}`, providerId: 'claude', providerName: 'Claude', name: 'Claude', email: null, plan: null, status: 'unavailable', fetchedAt: null, limits: [], paid: null, error: { code: 'expired', message: 'Claude sign-in needs reconnecting.' } });
const claude = accounts => ({ id: 'claude', name: 'Claude', accounts, accountCount: accounts.length, status: 'ok', fetchedAt: iso(now), limits: [], paid: null, plan: null, error: null });
const chatgpt = { id: 'codex', name: 'ChatGPT', status: 'ok', plan: 'pro', fetchedAt: iso(now), limits: [{ id: 'weekly', label: 'Weekly', usedPercent: 12, resetsAt: iso(now + 5 * 864e5) }], paid: null, error: null };
const FIX = {
  one: [claude([known('a1', 'owner@example.com', 41, 10), ready, expired()]), chatgpt],
  two: [claude([known('a1', 'owner@example.com', 41, 10), known('a2', 'second@example.com', 77, 5)]), chatgpt],
  none: [claude([ready, expired()]), chatgpt],
  out: [claude([expired('x1'), expired('x2')]), chatgpt],
};
const VIEWS = [
  { name: 'phone', phone: true, skin: 'nebula', w: 412, h: 915 },
  { name: 'phone390', phone: true, skin: 'nebula', w: 390, h: 844 },
  { name: 'desktop', phone: false, skin: 'nebula', w: 1440, h: 900 },
  { name: 'desktop900', phone: false, skin: 'nebula', w: 900, h: 800 },
];
const only = (process.env.QA_FIX || '').split(',').filter(Boolean);
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const view of VIEWS) for (const fix of Object.keys(FIX).filter(f => !only.length || only.includes(f))) {
      const name = `${view.name}-${fix}`;
      const context = await browser.newContext(view.phone
        ? { viewport: { width: view.w, height: view.h }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
        : { viewport: { width: view.w, height: view.h }, serviceWorkers: 'block' });
      const errors = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin, phone }) => {
          if (window !== top || sessionStorage.getItem('qa.seeded')) return;
          sessionStorage.setItem('qa.seeded', '1');
          const shell = phone ? 'phone' : 'desktop';
          for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.desktop-view.v1': 'classic' })) localStorage.setItem(k, v);
        }, view);
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/ai-usage') return r.fulfill({ json: { fetchedAt: iso(Date.now()), providers: FIX[fix] } });
          if (p === '/api/system/load') return r.fulfill({ json: { cpuLoad: 12, percentUsedMemory: 40, percentUsed: 55, memoryTotal: 16, diskUsed: 110, diskSize: 200 } });
          if (p === '/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: [] } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        const shot = n => page.screenshot({ path: path.join(out, `${name}-${n}${tag}.png`) });
        await page.goto(origin + prefix + (view.phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => !!window.WosResources, null, { timeout: 20000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        // Desktop: Home in view (the start-up desk may hold a new chat), so the Home widget reads usage.
        if (!view.phone) { await page.waitForFunction(() => !!window.__wux?.goHome, null, { timeout: 20000 }); await page.evaluate(() => { window.__wux.goHome(); window.WosResources?.sync?.(); }); }
        await page.evaluate(() => window.WosResources?.update?.(true));
        await page.waitForFunction(() => window.WosResources?.state?.ai?.providers?.length, null, { timeout: 15000 });
        await nap(1200);
        const home = await page.evaluate(() => {
          const vis = el => el.getClientRects().length > 0;
          const t = el => el.textContent.replace(/\s+/g, ' ').trim();
          const zone = [...document.querySelectorAll('[data-home-resources] [data-res-open="ai"]')].find(vis);
          const cols = zone ? [...zone.querySelectorAll('.rs-provider')].map(c => ({ id: c.dataset.providerCount, head: t(c.querySelector('.rs-provider-h')), count: c.querySelector('.rs-provider-h i')?.textContent ?? null,
            rows: [...c.querySelectorAll('.rs-account')].map(a => t(a)), meters: c.querySelectorAll('.rs-account [role="meter"]').length })) : [];
          const reconnect = [...document.querySelectorAll('[data-home-resources] .rs-reconnect button')].filter(vis).map(t);
          return { cols, reconnect };
        });
        // Settings › Resources draws the same summary as bars (WosResources.bars): same accounts, same count.
        const bars = await page.evaluate(async () => { const d = document.createElement('div'); document.body.append(d); window.WosResources.bars(d); await new Promise(r => setTimeout(r, 300));
          const rows = [...d.querySelectorAll('[data-rs-group="ai"] .rs-br')].map(r => r.querySelector('.rs-bl').textContent.trim() + ' = ' + r.querySelector('.rs-bv').textContent.trim()); d.remove(); return rows; });
        home.bars = bars;
        await page.evaluate(() => document.querySelector('[data-home-resources]')?.scrollIntoView({ block: 'center' }));
        await nap(300);
        await shot('home');
        // Details: Resources › AI accounts keeps every sign-in for management/diagnostics.
        await page.evaluate(() => { const b = [...document.querySelectorAll('[data-home-resources] [data-res-open="ai"]')].find(el => el.getClientRects().length); b?.click(); });
        await nap(800);
        const sheet = await page.evaluate(() => {
          const s = document.querySelector('.rs-sheet'); if (!s) return null;
          return { rows: s.querySelectorAll('.us-row').length, notes: (s.querySelector('.us-notes')?.innerText || '').split('\n').filter(Boolean), reconnect: [...s.querySelectorAll('.us-reconnect')].map(b => b.textContent.trim()) };
        });
        if (sheet) await shot('details');
        const r = { name, home, sheet, errors };
        report.push(r);
        const claudeCol = home.cols?.find(c => c.id === 'claude'), gptCol = home.cols?.find(c => c.id === 'chatgpt');
        const claudeBars = home.bars.filter(x => /^Claude/.test(x));
        if (!broken) {
          if (fix === 'one') assert.deepEqual(claudeBars, ['Claude = 41%'], `${name}: Settings bars: one Claude bar with the identified account's weekly reading`);
          if (fix === 'two') assert.deepEqual(claudeBars, ['Claude 1 = 41%', 'Claude 2 = 77%'], `${name}: Settings bars: two Claude bars`);
          if (fix === 'none' || fix === 'out') assert.deepEqual(claudeBars, ['Claude = Sign in'], `${name}: Settings bars: one Claude fallback bar`);
          assert.ok(home.bars.includes('GPT = 12%'), `${name}: Settings bars: ChatGPT unchanged`);
          {
            assert.ok(claudeCol, `${name}: a Claude column`);
            if (fix === 'one') { assert.equal(claudeCol.count, '1', `${name}: Claude 1`); assert.equal(claudeCol.rows.length, 1, `${name}: one row`); assert.equal(claudeCol.meters, 1, `${name}: one weekly meter`); assert.match(claudeCol.rows[0], /owner.*41%/, `${name}: the identified account's weekly meter`); }
            if (fix === 'two') { assert.equal(claudeCol.count, '2', `${name}: Claude 2`); assert.equal(claudeCol.rows.length, 2, `${name}: two rows`); assert.equal(claudeCol.meters, 2); }
            if (fix === 'none' || fix === 'out') { assert.equal(claudeCol.count, null, `${name}: no invented account count`); assert.equal(claudeCol.rows.length, 1, `${name}: one provider-level row`); }
            if (fix === 'none') assert.match(claudeCol.rows[0], /Unavailable/, `${name}: fallback says unavailable (not signed out: one sign-in is still ready)`);
            if (fix === 'out') { assert.match(claudeCol.rows[0], /Signed out/, `${name}: fallback says signed out`); assert.deepEqual(home.reconnect, ['Reconnect Claude'], `${name}: Reconnect Claude stays`); }
            if (fix !== 'out') assert.deepEqual(home.reconnect, [], `${name}: no Reconnect while a sign-in is ready`);
            if (claudeCol.count != null) assert.equal(Number(claudeCol.count), claudeCol.rows.length, `${name}: the count agrees with the accounts shown`);
            assert.equal(gptCol?.count, '1', `${name}: ChatGPT 1 unchanged`);
          }
          if (sheet) {
            const all = { one: 3, two: 2, none: 2, out: 2 }[fix];
            const claudeRows = sheet.rows - 1; // ChatGPT has one weekly row
            const claudeNotes = sheet.notes.filter(n => /^Claude/.test(n)).length;
            assert.ok(claudeRows / 2 + claudeNotes >= all, `${name}: details keep every sign-in (${claudeRows} rows, ${claudeNotes} notes)`);
          }
        }
        assert.deepEqual(errors, [], `${name}: no page errors`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report${tag}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report.map(r => ({ name: r.name, home: r.home, sheet: r.sheet && { rows: r.sheet.rows, notes: r.sheet.notes.length, reconnect: r.sheet.reconnect } })), null, 1)); }
})().catch(e => { console.error(e); process.exit(1); });
