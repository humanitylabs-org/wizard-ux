'use strict';
// A chat switch card for a switch that shipped after the page loaded (wizard-ux issue 2858), in a real browser.
// Disposable synthetic transport only. The page boots on release OLD: its stamped files (?v=<release>) keep answering
// with OLD's catalog, as the service worker's saved copies do on a phone. Then the box starts serving a build whose
// catalog adds NEW. A chat card naming NEW must turn into a working switch with no reload, an id the box really lacks
// still says "isn't installed", Settings › Try new features lists NEW, and the catalog is read again only a few times.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-tweak-new.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-tweak-new-evidence');
fs.mkdirSync(out, { recursive: true });
const NEW = 'wizard/qa-shipped-later', MISSING = 'wizard/qa-never-shipped', RELEASE = 'abcdef123456', now = Date.now();
const MARK = o => `[WIZARD_TWEAK_V1]${JSON.stringify(o)}[/WIZARD_TWEAK_V1]`;
const catalog = JSON.parse(fs.readFileSync(path.join(web, 'tweaks/catalog.json'), 'utf8'));
const NEW_CATALOG = { ...catalog, tweaks: [...catalog.tweaks, NEW] };
const NEW_FILES = { 'manifest.json': { json: { id: NEW, name: 'QA switch shipped later', version: '1.0.0', author: 'wizard', apiVersion: 1, capabilities: ['layout'], area: 'phone', description: 'Synthetic switch added by a later build.', issues: ['humanitylabs-org/wizard-ux#2858'] } },
  'tweak.js': { contentType: 'text/javascript', body: 'export default function setup() { document.documentElement.dataset.qaShippedLater = "on"; return () => { delete document.documentElement.dataset.qaShippedLater; }; }' },
  'tweak.css': { contentType: 'text/css', body: '' } };
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    const viewport = { width: 412, height: 915 };
    // card: a chat card names NEW first. settings: Try new features is opened with no card on screen.
    for (const mode of ['card', 'settings']) {
      const entry = { mode, viewport, errors: [], refused: [], writes: [], catalogReads: { stamped: 0, fresh: 0 } }; report.cases.push(entry);
      const msg = `The switch is ready:\n\n${MARK({ id: NEW })}\n\nAnd one that never shipped:\n\n${MARK({ id: MISSING })}`;
      const row = { id: 'qa-new-switch', title: 'Synthetic new switch', runtime: 'direct', status: 'completed', updated_at: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), message_count: 2, messageCount: 2, archived: false, preview: 'The switch is ready' };
      const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      let shipped = false;
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(() => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
        });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            // The page is release OLD, like a phone that loaded before the new build went live.
            if (f === 'index.html') return r.fulfill({ contentType: 'text/html', body: fs.readFileSync(abs, 'utf8').replace('<head>', `<head><meta name="wos-release" content="${RELEASE}">`) });
            if (f === 'tweaks/catalog.json') {
              // Its stamped copy is OLD's for good (the worker's saved copy); only an unstamped read reaches the box.
              const stamped = u.searchParams.get('v') === RELEASE; entry.catalogReads[stamped ? 'stamped' : 'fresh']++;
              return r.fulfill({ json: stamped || !shipped ? catalog : NEW_CATALOG });
            }
            if (f.startsWith(`tweaks/${NEW}/`)) { const x = NEW_FILES[f.slice(`tweaks/${NEW}/`.length)]; return shipped && x ? r.fulfill(x) : r.fulfill({ status: 404, body: 'not in this build' }); }
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
          if (p === '/wizard/hermes/api/sessions/qa-new-switch/messages') return r.fulfill({ json: { messages: [
            { role: 'user', content: 'Give me the switch here', timestamp: now / 1000 - 60 }, { role: 'assistant', content: msg, timestamp: now / 1000 - 59 }] } });
          if (p === '/wizard/hermes/api/sessions/qa-new-switch') return r.fulfill({ json: { session: row } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        assert.equal(await page.evaluate(id => WosExperience.state.tweaks.some(t => t.id === id), NEW), false, 'the page loaded before NEW shipped');
        // The new build goes live while the page stays open.
        shipped = true;
        if (mode === 'settings') {
          await page.evaluate(() => __wos.openSheet('settings')); await page.waitForTimeout(400);
          for (const at of ['try-features', 'appearance']) { const lp = page.locator(`[data-st-page="${at}"]`).filter({ visible: true }).first(); if (await lp.isVisible().catch(() => false)) { await lp.click(); break; } }
          const row = page.locator(`[data-tweak-toggle="${NEW}"]`).filter({ visible: true }).first();
          await row.waitFor({ timeout: 10000 }); assert.equal(await row.getAttribute('aria-checked'), 'false');
          await row.scrollIntoViewIfNeeded(); await row.click();
          await page.waitForFunction(id => WosExperience.state.tweaks.find(t => t.id === id)?.on === true && !WosExperience.state.busy, NEW, { timeout: 15000 });
          await page.screenshot({ path: path.join(out, 'settings-only.png') });
          assert.equal(entry.catalogReads.fresh, 1, 'one fresh read');
          assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
          entry.pass = true; continue;
        }
        await page.evaluate(() => __wos.openSheet('inbox'));
        const listRow = page.locator('.ch-list [data-chopen="qa-new-switch"]').filter({ visible: true }).first();
        await listRow.waitFor(); await listRow.click();
        const sw = page.locator(`.ch-thread [data-chat-tweak="${NEW}"]`).filter({ visible: true }).first();
        const t0 = Date.now(); await sw.waitFor({ timeout: 10000 }); entry.foundMs = Date.now() - t0;
        assert.equal(await sw.getAttribute('role'), 'switch'); assert.equal(await sw.getAttribute('aria-checked'), 'false');
        assert.equal(await sw.isDisabled(), false, 'the new switch can be tapped');
        const thread = page.locator('.ch-thread').filter({ visible: true }).first();
        await page.waitForFunction(id => /This tweak isn’t installed on this Wizard/.test(document.querySelector(`.ch-thread [data-chat-tweak-gone="${id}"]`)?.textContent || ''), MISSING, { timeout: 10000 });
        assert.equal(await page.locator(`.ch-thread [data-chat-tweak-gone="${NEW}"]`).count(), 0, 'NEW is never called not installed');
        await sw.scrollIntoViewIfNeeded(); await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: path.join(out, 'card-found.png') });
        await sw.click();
        await page.waitForFunction(id => WosExperience.state.tweaks.find(t => t.id === id)?.on === true && !WosExperience.state.busy, NEW, { timeout: 15000 });
        await page.waitForFunction(() => document.documentElement.dataset.qaShippedLater === 'on', null, { timeout: 10000 });
        assert.equal(await sw.getAttribute('aria-checked'), 'true');
        entry.threadText = (await thread.innerText()).slice(0, 400);
        await page.screenshot({ path: path.join(out, 'card-on.png') });
        // Settings › Try new features lists the same switch, on.
        await page.evaluate(() => __wos.openSheet('settings'));
        await page.waitForTimeout(400);
        for (const at of ['try-features', 'appearance']) { const lp = page.locator(`[data-st-page="${at}"]`).filter({ visible: true }).first(); if (await lp.isVisible().catch(() => false)) { await lp.click(); break; } }
        const lookRow = page.locator(`[data-tweak-toggle="${NEW}"]`).filter({ visible: true }).first();
        await lookRow.waitFor({ timeout: 10000 }); await lookRow.scrollIntoViewIfNeeded();
        assert.equal(await lookRow.getAttribute('aria-checked'), 'true', 'Settings shows the new switch, on');
        await page.screenshot({ path: path.join(out, 'settings.png') });
        await page.waitForTimeout(1500);
        assert.ok(entry.catalogReads.fresh <= 3, 'the box catalog is read again only a few times: ' + JSON.stringify(entry.catalogReads));
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'no unexpected mutations');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 2000); await pages[0].screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); } throw e; }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  assert.equal(report.cases.filter(c => c.pass).length, 2, 'both cases pass');
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.filter(c => c.pass).length, reads: report.cases.map(c => c.catalogReads), foundMs: report.cases.map(c => c.foundMs) }));
})().catch(e => { console.error(e.message); process.exitCode = 1; });
