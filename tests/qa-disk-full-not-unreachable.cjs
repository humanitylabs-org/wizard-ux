'use strict';
// wizard-ux issue 2689 in a real browser: a box whose only failing Troubleshooter check is Server storage (disk at
// 95% or more) is reachable. After a short blip (one failed live read, or the phone briefly offline) the shell must
// come back online, never pop up the Troubleshooter as "Can't reach your Wizard?", and show the full disk as its own
// plainly worded storage warning instead. Control: when a connection check (gateway) fails too, the shell still
// treats Wizard as unreachable.
// Phone 412x915 (Nebula). Synthetic transport. QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old behaviour.
// Runs ~4 min (it waits past the one-minute auto-open). QA_CASES=blip,offline,stuck,gateway picks cases.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://disk-full-reachable.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'disk-full-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [{ id: 'qa-1', title: 'Weekend plans', at: now - 6e5 }].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, preview: 'Done.' }));
const check = (id, label, ok, detail) => ({ id, label, ok, slow: false, busy: false, detail, fixable: false, rollback: false });
const status = gatewayDown => {
  const checks = [
    check('tailscale', 'Private network (Tailscale)', true, 'Connected.'),
    check('gateway', 'Secure gateway', !gatewayDown, gatewayDown ? 'Not answering.' : 'Answering.'),
    check('shell', 'Wizard app screens', true, 'Answering.'),
    check('agent-service', 'Agent Service', true, 'Answering.'),
    check('hermes', 'Your agent (Hermes)', true, 'Answering.'),
    check('disk', 'Server storage', false, '96% full, 37 GB free.'),
    check('memory', 'Server memory', true, '3.1 GB of 8 GB available.'),
  ];
  const bad = checks.filter(c => !c.ok);
  return { at: iso(Date.now()), overall: gatewayDown ? 'down' : 'degraded', summary: `${bad[0].label}: ${bad[0].detail}`, checks };
};
const ALL = [
  // One failed live read, then reads work again (the box is fine apart from its disk).
  { name: 'blip', healthy: true },
  // The phone drops its connection for a moment (browser offline event), then comes back.
  { name: 'offline', healthy: true, offline: true },
  // Live reads keep failing while the Troubleshooter says every connection check is fine and only the disk is full
  // (what oscar-main's phone saw): the shell may retry, but must not call it unreachable or pop the Troubleshooter.
  { name: 'stuck', healthy: true, stuck: true },
  // Control: the gateway really is down; reads keep failing. Still an outage, still pops up.
  { name: 'gateway', healthy: false },
];
const W = Number(process.env.QA_WIDTH) || 412; // QA_WIDTH=360/390 for narrow phones
const want = (process.env.QA_CASES || '').split(',').filter(Boolean);
const CASES = want.length ? ALL.filter(c => want.includes(c.name)) : ALL;
(async () => {
  const browser = await chromium.launch(), report = [];
  const tsFrames = page => page.evaluate(() => [...document.querySelectorAll('[data-recovery]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }).length);
  try {
    for (const c of CASES) {
      const context = await browser.newContext({ viewport: { width: W, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      const errors = [];
      let down = false;
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(() => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (p.startsWith(prefix)) {
            if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          // The Troubleshooter answers: it is on its own route and reports the disk (and, in the control, the gateway).
          if (p === '/troubleshoot/api/ping') return r.fulfill({ json: { ok: true } });
          if (p === '/troubleshoot/api/status') return r.fulfill({ json: status(!c.healthy) });
          if (p.startsWith('/troubleshoot/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Troubleshooter</title><header><h1 id="ts">Troubleshooter</h1></header>' });
          if (down) return r.abort('connectionrefused');
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && window.WizLive && window.WizCore?.status, null, { timeout: 20000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(800);
        const t0 = Date.now();
        if (c.offline) {
          // The phone says it is offline for a moment, then online again; the live read in between fails.
          down = true;
          await page.evaluate(() => dispatchEvent(new Event('offline')));
          await nap(3000);
          down = false;
          await page.evaluate(() => dispatchEvent(new Event('online')));
        } else {
          down = true;
          await page.evaluate(() => window.WizLive.refresh());
          await nap(3000);
          if (c.healthy && !c.stuck) down = false;
        }
        // Watch past the grace (8 s) and the one-minute auto-open.
        const seen = { pill: false, popup: 0, unreachable: false, storage: '', clipped: false };
        while (Date.now() - t0 < 80000) {
          await nap(2000);
          const s = await page.evaluate(() => ({
            pill: !!document.querySelector('#wxBanners .wx-banner.net:not(.restored)'),
            storage: document.querySelector('#wxBanners [data-wxres]')?.textContent || '',
            // The warning's words must fit, not end in an ellipsis.
            clipped: (m => !!m && m.scrollWidth > m.clientWidth + 1)(document.querySelector('#wxBanners [data-wxres] .wx-m')),
            unreachable: /Can.t reach your Wizard/.test([...document.querySelectorAll('[data-recovery]')].map(e => e.getBoundingClientRect().width ? e.textContent : '').join(' ')),
          }));
          seen.pill = seen.pill || s.pill; seen.unreachable = seen.unreachable || s.unreachable; seen.storage = s.storage || seen.storage; seen.clipped = seen.clipped || s.clipped;
          seen.popup = Math.max(seen.popup, await tsFrames(page));
          if (seen.popup && !c.healthy) break;
        }
        const row = { case: c.name, ...seen, net: await page.evaluate(() => window.WizCore.status.state.net), log: await page.evaluate(() => (window.__statusLog || []).join(' ')) };
        if (process.env.QA_DEBUG) console.log(JSON.stringify(row));
        await page.screenshot({ path: path.join(out, `${c.name}${broken ? '-before' : '-after'}.png`) });
        if (c.healthy && broken) assert.ok(row.popup >= 1 || row.pill, `${c.name}: main treats the full disk as an outage`);
        else if (c.healthy) {
          assert.equal(row.popup, 0, `${c.name}: no Troubleshooter pop-up for a full disk`);
          assert.equal(row.unreachable, false, `${c.name}: never "Can't reach your Wizard?"`);
          if (!c.stuck) assert.ok(['online', 'restored'].includes(row.net), `${c.name}: back online (${row.net})`);
          assert.match(row.storage, /storage is almost full/i, `${c.name}: its own storage warning`);
          assert.equal(row.clipped, false, `${c.name}: the warning's words fit at ${W} px`);
        } else {
          assert.ok(row.pill, `${c.name}: a real outage still shows the pill`);
          assert.ok(row.popup >= 1, `${c.name}: a real outage still pops up the Troubleshooter`);
        }
        assert.deepEqual(errors, [], `${c.name}: page errors`);
        report.push(row);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.map(({ log, ...r }) => r), null, 2));
})().catch(e => { console.error(e); process.exit(1); });
