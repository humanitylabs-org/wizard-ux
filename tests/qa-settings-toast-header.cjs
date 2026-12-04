'use strict';
// Settings › Unsent & retained on a phone (wizard-ux issue 2439), real browser 412x915, both skins (Wizard/Nebula and
// Mizel/Dark). Two failed messages, so Retry all shows. Checks: (1) no bare "?" line: each help disclosure in the page
// has a visible text label; (2) a toast raised while the page is open (Retry all, and a longer one) does not overlap
// the page title, the back button or the close button. QA_EXPECT=broken checks the old behaviour.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://settings-toast.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'settings-toast-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const report = { origin, web, broken, skins: {} };
const overlap = (a, b) => !!(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
(async () => {
  const browser = await chromium.launch();
  const errors = [], refused = [];
  try {
    for (const skin of ['nebula', 'obsidian']) {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await context.routeWebSocket('**/*', w => w.close());
      await context.addInitScript(s => {
        if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': s })) localStorage.setItem(k, v);
      }, skin);
      const prefs = { migrations: { 'launcher-seed-v1': true } };
      await context.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
        if (u.origin !== origin) { refused.push({ method, url: q.url() }); return r.abort(); }
        if (!['GET', 'HEAD'].includes(method)) {
          if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
          if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (method === 'POST' && p === '/wizard/hermes/api/sessions') return; // the box never answers
          return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
        }
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        if (p.startsWith(prefix)) {
          const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
          if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
          if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
          return r.fulfill({ status: 404, body: 'No synthetic static asset' });
        }
        if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
        if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
        return r.fulfill({ json: ownerRead(p) });
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(skin + ': ' + e.message));
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
      await page.evaluate(async () => {
        const O = window.__wos.outbox;
        for (const t of ['Book the dentist for Tuesday', 'What did the philosopher say about time?']) {
          const it = await O.enqueue({ kind: 'new', text: t, typed: t, source: 'orb' });
          await O.transition(it.id, 'failed', 'Synthetic refusal');
        }
      });
      await page.waitForFunction(() => window.__wos.outbox.unsent().length === 2, null, { timeout: 15000 }); await nap(1500); report.states = await page.evaluate(() => window.__wos.outbox.unsent().map(x => x.state));
      await page.evaluate(() => window.__wos.openSettings('unsent'));
      await nap(900);
      const vis = sel => page.locator(sel).filter({ visible: true });
      await vis('[data-ubid]').first().waitFor({ timeout: 8000 });
      const s = report.skins[skin] = {};
      // 1. Help disclosures: none may read as a bare "?".
      s.help = await page.evaluate(() => [...document.querySelectorAll('#settings details.st-info > summary')].filter(x => x.getClientRects().length).map(x => {
        const r = x.getBoundingClientRect(); return { text: x.innerText.replace(/\s+/g, ' ').trim(), label: x.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height) };
      }));
      await page.screenshot({ path: path.join(out, `${skin}-page-${broken ? 'before' : 'after'}.png`) });
      // 2. Toasts while the page is open.
      const rects = () => page.evaluate(() => {
        const R = el => { if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const sheet = document.querySelector('#settings');
        const vis = [...sheet.querySelectorAll('h1, h2, h3, .st-title, [class*="title"]')].filter(e => e.getClientRects().length && e.innerText.trim());
        const title = vis.find(e => /Unsent/.test(e.innerText) && e.tagName !== 'H4') || null;
        const back = [...sheet.querySelectorAll('button')].find(b => b.getClientRects().length && /back/i.test(b.getAttribute('aria-label') || b.className || '')) || null;
        return { toast: R(document.querySelector('#toast')), title: R(title), titleText: title?.innerText.trim(), back: R(back), close: R(sheet.querySelector('.st-close')), shown: document.querySelector('#toast').classList.contains('show') };
      });
      await vis('[data-ub-all="retry"]').first().click(); await nap(500);
      s.retryAll = await rects();
      await page.screenshot({ path: path.join(out, `${skin}-toast-${broken ? 'before' : 'after'}.png`) });
      await page.evaluate(() => window.__wos.toast('!', 'Could not save deletion · keep Wizard open and try again in a moment', 3000)); await nap(500);
      s.longToast = await rects();
      for (const k of ['retryAll', 'longToast']) s[k].covers = ['title', 'back', 'close'].filter(n => overlap(s[k].toast, s[k][n]));
      await context.close();
    }
    for (const [skin, s] of Object.entries(report.skins)) {
      assert.ok(s.help.length >= 1, skin + ': the page has its help');
      assert.ok(s.retryAll.title, skin + ': found the page title');
      if (broken) {
        assert.ok(s.help.some(h => h.text === '?'), skin + ': before, the help is a bare ?');
        assert.ok(s.retryAll.covers.length, skin + ': before, the toast covers the header');
      } else {
        for (const h of s.help) assert.match(h.text, /[A-Za-z]{3}/, skin + ': help has a text label: ' + JSON.stringify(h));
        for (const k of ['retryAll', 'longToast']) { assert.ok(s[k].shown, skin + ' ' + k + ' shown'); assert.deepEqual(s[k].covers, [], skin + ' ' + k + ': toast clear of the header ' + JSON.stringify(s[k])); }
      }
    }
    assert.deepEqual(errors, []); assert.deepEqual(refused, []);
    report.pass = true;
  } catch (e) { report.failure = String(e.stack || e); } finally { await browser.close(); }
  report.errors = errors;
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ pass: !!report.pass, skins: report.skins, failure: report.failure && report.failure.split('\n').slice(0, 4).join(' | ') }, null, 1));
  if (!report.pass) process.exitCode = 1;
})();
