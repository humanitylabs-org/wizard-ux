'use strict';
// wizard-ux issue 3140 in a real browser: with the device offline (airplane mode), the pill says a calm offline line
// with no spinner within 2 s and no request goes to /wizard/* (or the Troubleshooter's status) for QA_QUIET_S seconds
// (default 60); back online it reconnects within 2 s, a queued send goes out and the open thread refreshes. A server
// that is down while the device is online keeps "Can't reach your server". Phone 412x915 (Nebula, Grove) and desktop
// 1440x900 + 900x800. Synthetic transport only. QA_ONLY=<case name> runs one case.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts main's behaviour (spinner, requests while offline) as the baseline.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://airplane-offline.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'airplane-offline-evidence');
const broken = process.env.QA_EXPECT === 'broken', QUIET_S = Number(process.env.QA_QUIET_S || 60);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [{ id: 'qa-1', title: 'Weekend plans', at: now - 6e5 }].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, preview: 'Done.' }));
const CASES = [
  { name: 'phone-nebula', shell: 'phone', skin: 'nebula', w: 412, h: 915 },
  { name: 'phone-grove', shell: 'phone', skin: 'grove', w: 412, h: 915 },
  { name: 'desktop-nebula', shell: 'desktop', skin: 'nebula', w: 1440, h: 900 },
  { name: 'desktop-narrow-grove', shell: 'desktop', skin: 'grove', w: 900, h: 800 },
].filter(c => !process.env.QA_ONLY || c.name === process.env.QA_ONLY);
const pillOf = page => page.evaluate(() => {
  const b = document.querySelector('#wxBanners .wx-banner.net');
  if (!b) return null;
  const spin = b.querySelector('.wx-spin'), cs = getComputedStyle(b);
  return { text: b.innerText.replace(/\s+/g, ' ').trim(), kind: b.dataset.wxnet, spinner: !!(spin && spin.getBoundingClientRect().width && getComputedStyle(spin).display !== 'none'), bg: cs.backgroundColor, color: cs.color };
});
// Every visible element: alarm wording, running spinners (an animation on a visible element, the orb's own glow aside),
// the chat's Troubleshooter button, and what the written reply says about itself.
const scanOf = page => page.evaluate(() => {
  const shown = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const alarm = [], spinning = [], waiting = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = walker.nextNode());) {
    const s = t.nodeValue.replace(/\s+/g, ' ').trim(); if (!s || !t.parentElement || !shown(t.parentElement)) continue;
    if (/can.t reach|retrying|will retry|reconnecting/i.test(s)) alarm.push(s.slice(0, 120));
    if (/back online|sends? when/i.test(s)) waiting.push(s.slice(0, 120));
  }
  for (const el of document.querySelectorAll('[aria-label], [title]')) { const s = (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || ''); if (shown(el) && /can.t reach|retrying/i.test(s)) alarm.push('@' + s.trim().slice(0, 120)); }
  for (const a of document.getAnimations()) {
    const el = a.effect?.target; if (!el || a.playState !== 'running' || !(el instanceof Element) || !shown(el)) continue;
    const name = String(a.animationName || ''), cls = [el, el.parentElement].map(n => String(n?.className?.baseVal ?? n?.className ?? '')).join(' ');
    if (/spin|rot|load|busy|dots|pulse|throb/i.test(name + ' ' + cls) && !/orb|glow|aura|nebula|bg|starfield|\bpip\b/i.test(cls + ' ' + (el.id || ''))) spinning.push(`${el.tagName.toLowerCase()}.${cls.split(' ').slice(0, 3).join('.')}:${name}`);
  }
  const troubleshootInChat = [...document.querySelectorAll('[data-chats] button, [data-chats] a')].filter(b => shown(b) && /troubleshoot/i.test(b.innerText + (b.getAttribute('aria-label') || ''))).length;
  return { alarm: [...new Set(alarm)], spinning: [...new Set(spinning)], waiting: [...new Set(waiting)], troubleshootInChat };
});
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const c of CASES) {
      const phone = c.shell === 'phone';
      const context = await browser.newContext(phone
        ? { viewport: { width: c.w, height: c.h }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
        : { viewport: { width: c.w, height: c.h }, serviceWorkers: 'block' });
      const errors = [], log = [];
      let mode = 'up'; // up | offline (device) | down (server refuses)
      let sessionsReads = 0, threadReads = 0; const runs = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ c }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': c.shell, 'wux.shell': c.shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': c.skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { c });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (p.startsWith(prefix)) {
            if (mode === 'offline') return r.abort('internetdisconnected');
            if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          log.push({ t: Date.now(), mode, method, p });
          // Playwright still answers routes under setOffline: a real offline device reaches nothing.
          if (mode === 'offline') return r.abort('internetdisconnected');
          if (p.startsWith('/troubleshoot/')) {
            if (p.startsWith('/troubleshoot/api/')) return r.abort('connectionrefused');
            return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Troubleshooter</title>' });
          }
          if (mode === 'down') return r.abort('connectionrefused');
          if (method === 'POST' && p === '/wizard/hermes/v1/runs') { const b = q.postDataJSON() || {}; runs.push(String(b.input || '')); return r.fulfill({ status: 202, json: { run_id: 'run-' + runs.length, status: 'running' } }); }
          if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; return r.fulfill({ json: { session: { id: b.id } } }); }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m && method === 'GET') { if (m[2]) threadReads++; return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Plans?', timestamp: now / 1000 - 600 }, { role: 'assistant', content: 'Done.', timestamp: now / 1000 - 590 }] } : { session: ROWS[0] } }); }
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/hermes/api/sessions') { sessionsReads++; return r.fulfill({ json: { data: ROWS, has_more: false } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wos || window.__wux) && window.WizLive && window.WizCore?.status, null, { timeout: 20000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(9000); // online long enough to read the model list once (a send needs it)
        await page.evaluate(() => window.__wos ? __wos.openWizardThread('qa-1') : __wux.openThread('qa-1'));
        await nap(2000);
        const row = { case: c.name };

        // 1. Airplane mode: the device goes offline.
        mode = 'offline'; const offAt = Date.now();
        await context.setOffline(true);
        await page.waitForSelector('#wxBanners .wx-banner.net', { timeout: 10000 });
        row.offlineMs = Date.now() - offAt;
        row.offline = await pillOf(page);
        await page.screenshot({ path: path.join(out, `${c.name}-offline${broken ? '-before' : ''}.png`) });
        const quietFrom = Date.now() + 500;
        // Something written while offline: the outbox keeps it (sent on reconnect).
        const box = page.locator('[data-chats] .ch-compose textarea').filter({ visible: true }).last();
        await box.fill('Written in airplane mode'); await nap(200);
        await page.locator('[data-chats] .ch-compose .ch-send').filter({ visible: true }).last().click(); await nap(800);
        row.queued = await page.evaluate(() => (window.WosOutbox?.unsent?.() || []).map(it => it.text));
        await nap(Math.min(5000, QUIET_S * 1000));
        // The whole page, not only the top pill: no "Can't reach"/"retrying" wording and no spinner anywhere (a reply
        // written offline waits calmly; the tester's receipt on issue 3140 found the chat's own send surfaces).
        row.page = await scanOf(page);
        await page.screenshot({ path: path.join(out, `${c.name}-offline-reply${broken ? '-before' : ''}.png`) });
        await nap(Math.max(0, QUIET_S * 1000 - 5000));
        row.pageLater = await scanOf(page);
        const during = log.filter(x => x.t >= quietFrom && x.mode === 'offline');
        row.offlineRequests = during.length; row.offlineSample = [...new Set(during.map(x => x.p))].slice(0, 8);
        row.offlineLater = await pillOf(page);
        if (broken) {
          assert.ok(row.offline?.spinner || during.length > 0, `${c.name}: main spins or keeps retrying while offline`);
        } else {
          assert.ok(row.offlineMs <= 2500, `${c.name}: offline line within 2 s (took ${row.offlineMs} ms)`);
          assert.match(row.offline.text, /You’re offline/, `${c.name}: calm offline line`);
          assert.equal(row.offline.spinner, false, `${c.name}: no spinner while offline`);
          assert.equal(row.offline.kind, 'offline', `${c.name}: offline kind`);
          assert.match(row.offlineLater.text, /You’re offline/, `${c.name}: still the offline line later`);
          assert.equal(during.length, 0, `${c.name}: no requests while offline: ${JSON.stringify(row.offlineSample)}`);
          for (const s of [row.page, row.pageLater]) {
            assert.deepEqual(s.alarm, [], `${c.name}: no "Can't reach"/"retrying" text while offline: ${JSON.stringify(s.alarm)}`);
            assert.deepEqual(s.spinning, [], `${c.name}: no spinner while offline: ${JSON.stringify(s.spinning)}`);
            assert.equal(s.troubleshootInChat, 0, `${c.name}: no Open Troubleshooter in the chat while offline`);
            assert.ok(s.waiting.length >= 1, `${c.name}: the written reply says it waits: ${JSON.stringify(s)}`);
          }
        }

        // 2. Back online: reconnects within 2 s and the thread list is read again.
        const readsBefore = sessionsReads, threadBefore = threadReads;
        mode = 'up'; const onAt = Date.now();
        await context.setOffline(false);
        await page.waitForFunction(() => { const s = window.WizCore.status.state; return s.net === 'restored' || s.net === 'online'; }, null, { timeout: 10000 });
        row.onlineMs = Date.now() - onAt;
        await nap(800);
        await page.waitForFunction(() => !(window.WosOutbox?.unsent?.() || []).length, null, { timeout: 5000 }).catch(() => {});
        row.readsAfterOnline = sessionsReads - readsBefore; row.threadReadsAfterOnline = threadReads - threadBefore;
        row.sentAfterOnline = runs.filter(x => x.includes('Written in airplane mode')).length; row.sentMs = Date.now() - onAt;
        if (!broken) {
          assert.ok(row.queued.some(t => /airplane/.test(t)), `${c.name}: the reply waited in the outbox while offline`);
          assert.equal(row.sentAfterOnline, 1, `${c.name}: the queued reply went out once on reconnect`);
          assert.ok(row.threadReadsAfterOnline >= 1, `${c.name}: the open thread was read again on reconnect`);
          assert.ok(row.onlineMs <= 2500, `${c.name}: reconnected within 2 s (took ${row.onlineMs} ms)`);
          assert.ok(row.readsAfterOnline >= 1, `${c.name}: refreshed on reconnect`);
        }
        await nap(2500);

        // 3. Server down while the device is online: unchanged "Can't reach your server".
        mode = 'down';
        await page.evaluate(() => window.WizLive.refresh());
        await page.waitForSelector('#wxBanners .wx-banner.net[data-wxnet="reconnecting"]', { timeout: 20000 });
        row.down = await pillOf(page);
        await page.screenshot({ path: path.join(out, `${c.name}-server-down${broken ? '-before' : ''}.png`) });
        assert.match(row.down.text, /Can’t reach your server since .* · retrying/, `${c.name}: server-down pill unchanged`);
        assert.equal(row.down.spinner, true, `${c.name}: server-down keeps its spinner`);
        row.errors = errors;
        report.push(row);
        console.log(JSON.stringify(row));
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2));
  console.log(`qa-airplane-offline: ${broken ? 'baseline confirmed' : 'PASS'} (${report.length} cases)`);
})().catch(e => { console.error(e); process.exit(1); });
