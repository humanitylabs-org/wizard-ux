'use strict';
// The chat onboarding's phone pane (web/phone/, wizard-ux #2797) in a real browser on the real desktop shell, as a
// fresh Wizard for Mac opens it: the box has the browser owner boundary ON (wizard-os#133; a fresh Mac is switched on by
// wam's mac_setup_done path), so the shell's nginx writes the shell token only into a real top-level page load and the
// Agent Service refuses every owner call without it (401 shell_token_required, server/browser-boundary.mjs). The fake
// box below does exactly that, so a pane page that can't reach Phone Setup shows what Miguel saw on 11 Dec 2026
// ("Only Wizard's owner can connect a device", no QR, no button).
// Cases (QA_CASES=a,b): serving (Tailscale signed in during setup: step 1 ticked, step 2 open with the Android QR and
// link, "I already have it" opens step 3 with the connect QR), off (not signed in: step 1 open with its Sign in to
// Tailscale button), macrelay (the guest's Service still says unavailable, the Mac setup page's relay says serving),
// sheet (the old floating sheet on a box past onboarding, for comparison).
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] [QA_BOUNDARY=0] node tests/qa-phone-pane.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-pane.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-pane-evidence');
const CASES = (process.env.QA_CASES || 'serving,off,macrelay').split(',');
const BOUNDARY = process.env.QA_BOUNDARY !== '0';
const TOKEN = 'a'.repeat(64);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '', ...over });
const APPS = [['messenger', 'Messenger'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', url: `/${id}/` }));
const OWNER = /^\/(?:wizard\/|api\/|v1\/|wizard-os-home\/(?:api|store-install)\/)/;

async function runCase(browser, name) {
  const entry = { name, refused: [], errors: [], console: [], shots: [] };
  const box = {
    prefs: { migrations: { 'launcher-seed-v1': true }, launcher: { displayNames: { messenger: 'Messages' } },
      chatOnboarding: { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'welcome', log: [] } },
    phone: name === 'off' ? 'off' : name === 'macrelay' ? 'unavailable' : 'serving',
    mac: name === 'macrelay' ? 'serving' : null, started: 0,
    sessions: [row(MEET, 'Meet Wizard', { wizard_pending_first_send: true })],
  };
  const phoneView = step => ({ step, wizard_url: step === 'serving' || step === 'phone_seen' ? 'https://wizard-5.tail1234.ts.net' : '', this_device: 'wizard-5',
    auth_url: step === 'signin' ? 'https://login.tailscale.com/a/abc123' : '', phones: [] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => { if (window !== top) return; window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } }; });
    const page = await context.newPage();
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      // The browser boundary (Agent Service server/browser-boundary.mjs): owner routes need the shell token.
      if (BOUNDARY && OWNER.test(p) && (await q.headerValue('x-wizard-shell-token')) !== TOKEN && p !== '/wizard/health') {
        entry.refused.push(method + ' ' + p + (q.frame() === page.mainFrame() ? '' : ' (frame)'));
        return r.fulfill({ status: 401, json: { error: 'shell_token_required', check: 'browser_boundary' } });
      }
      const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
      if (p === '/wizard/v1/ui-preferences') { if (method === 'PUT' || method === 'PATCH') Object.assign(box.prefs, body || {}); return r.fulfill({ json: box.prefs }); }
      if (p === '/wizard/v1/ui-preferences/seed') return r.fulfill({ json: { seeded: false, preferences: box.prefs } });
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: phoneView(box.phone) });
      if (p === '/wizard/v1/setup/phone/start') { box.started++; box.phone = 'signin'; return r.fulfill({ json: phoneView('signin') }); }
      // The Mac window's relay of the setup page's own Tailscale (try-wizard local-proxy.conf), owner route too.
      if (p === '/wizard/mac-setup/phone') return box.mac ? r.fulfill({ json: phoneView(box.mac) }) : r.fulfill({ status: 404, json: { error: 'not_found' } });
      if (p === '/wizard/v1/settings') return r.fulfill({ json: { settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' }, setup: {} } } });
      if (p === '/importer/api/imports') return r.fulfill({ json: { imports: [] } });
      if (p === '/messenger/api/agent-levels') return r.fulfill({ json: { accounts: [] } });
      if (p.startsWith('/importer/') || p.startsWith('/messenger/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>App</title><body style="background:#151225;color:#eee"><h1>App</h1></body>' });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix || p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'No synthetic static asset' });
        if (abs.endsWith('.html') && BOUNDARY) {
          // packaging/entrypoint.sh: the token for a real top-level page load only; a frame, fetch or worker gets "".
          const top = q.isNavigationRequest() && q.frame() === page.mainFrame();
          const html = fs.readFileSync(abs, 'utf8').replace('<meta name="wizard-shell-token" content="off">', `<meta name="wizard-shell-token" content="${top ? TOKEN : ''}">`);
          return r.fulfill({ contentType: 'text/html', body: html });
        }
        return r.fulfill({ path: abs });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: true, seen: false } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: box.sessions, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = box.sessions.find(x => x.id === decodeURIComponent(m[1])); return s ? r.fulfill({ json: m[2] ? { messages: [] } : { session: s } }) : r.fulfill({ status: 404, json: { error: 'missing' } }); }
      return r.fulfill({ json: {} });
    });
    page.on('pageerror', e => entry.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') entry.console.push(m.text().slice(0, 200)); });
    const shot = async n => { const f = path.join(out, `${name}-${n}.png`); await page.screenshot({ path: f }); entry.shots.push(f); };
    const tap = async words => page.locator('[data-cob]').filter({ hasText: words }).filter({ visible: true }).last().click();
    await page.goto(origin + prefix + '?session=' + MEET);
    await page.waitForFunction(() => !!window.__wux && document.documentElement.dataset.shell === 'desktop', null, { timeout: 30000 });
    await page.locator('[data-cob]').filter({ hasText: 'Let\u2019s start' }).filter({ visible: true }).last().waitFor({ timeout: 25000 });
    await tap('Let\u2019s start');
    await page.locator('[data-cob]').filter({ hasText: 'Do this later' }).filter({ visible: true }).last().waitFor({ timeout: 25000 });
    await nap(800);
    await tap('Do this later');
    const frame = page.frameLocator('iframe[data-own-app="wizard-phone-steps"]');
    // the pane's own state: which steps are done/open, what each open step shows (QR drawn, buttons, links)
    const paneState = () => frame.locator('body').evaluate(() => {
      const vis = n => !!n && n.getClientRects().length > 0;
      return {
        steps: [...document.querySelectorAll('.pb-step')].map(li => li.dataset.step + ':' + li.dataset.state),
        text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 400),
        qrs: [...document.querySelectorAll('[data-qr]')].filter(vis).map(b => ({ qr: b.dataset.qr, drawn: b.dataset.drawn === b.dataset.qr })),
        buttons: [...document.querySelectorAll('button, a')].filter(vis).map(b => b.textContent.trim()).filter(Boolean),
      };
    });
    const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await paneState(); if (fn(v)) return v; } catch (_) {} await nap(400); } await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error('timed out: ' + what + ' ' + JSON.stringify({ v, refused: entry.refused.slice(-6) })); };
    let v;
    if (name === 'off') {
      v = await until(v => v.steps[0] === '1:open' && v.buttons.includes('Sign in to Tailscale'), 'step 1 open with its Sign in button');
      assert.deepEqual(v.steps, ['1:open', '2:todo', '3:todo']);
      assert.ok(!/Only Wizard.s owner/.test(v.text), 'never "Only Wizard\'s owner" for the owner');
      await nap(600); await shot('1-phone-pane-signin');
      await frame.locator('[data-pc="start"]').click();
      v = await until(v => v.buttons.some(b => /Sign in to Tailscale|Open again/.test(b)) && /approve/.test(v.text), 'the sign-in link after Sign in');
      assert.equal(box.started, 1, 'Sign in started Phone Setup once');
      await nap(600); await shot('2-phone-pane-signin-started');
      box.phone = 'serving';
    }
    v = await until(v => v.steps[0] === '1:done' && v.steps[1] === '2:open' && v.qrs.some(q => q.qr === 'https://aiwizards.com/android' && q.drawn), 'step 1 ticked, step 2 open with the Android QR drawn');
    assert.ok(v.buttons.includes('aiwizards.com/android') && v.buttons.includes('I already have it'), 'the companion-app link and I already have it');
    assert.ok(!/Only Wizard.s owner/.test(v.text));
    await nap(600); await shot('3-phone-pane-companion-qr');
    await frame.locator('[data-pb="have-app"]').click();
    v = await until(v => v.steps[2] === '3:open' && v.qrs.some(q => q.qr.startsWith('wizard://connect?origin=') && q.drawn), 'step 3 open with the connect QR');
    assert.deepEqual(v.steps, ['1:done', '2:done', '3:open']);
    await nap(600); await shot('4-phone-pane-pair-qr');
    entry.final = v;
    return entry;
  } finally { entry.box = { phone: undefined }; await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let failed = 0; const report = [];
  for (const c of CASES) {
    try { const e = await runCase(browser, c); report.push(e); console.log('PASS', c, JSON.stringify({ refused: e.refused, errors: e.errors, shots: e.shots })); }
    catch (e) { failed++; console.log('FAIL', c, e.message.slice(0, 1500)); }
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
