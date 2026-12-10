'use strict';
// The chat onboarding (web/core/chat-onboarding.js; Miguel, 10 Dec 2026), end to end in a real browser on the real
// desktop shell, as a fresh Wizard for Mac opens it after setup: the page is told it is in the Mac app
// (webkit.messageHandlers.wizardNative) and lands on /wizard-os-home/?session=<setup's "Meet Wizard" chat>, which has no
// message (setup sent none; the box's ui-preferences hold chatOnboarding). One stateful fake box answers everything.
// Cases (QA_CASES=a,b): fresh (welcome + checklist, Let's start, the Importer on the right, an import ticks it, Done,
// the phone steps on the right, a real pairing ticks it and moves on, Messages on the right, Do this later, a typed
// question goes to the AI with the flow kept, "finish setup" resumes at Messages, an account connects, Connected, next,
// finish, Send me tips -> POST /wizard/v1/tips start; a reload repeats nothing), existing (a box that finished onboarding
// long ago: no onboarding, no Importer, the phone banner as before), unseeded (the fresh flow on a REAL new box: its
// ui-preferences hold only setup's chatOnboarding, no launcher seed and no saved display names; the shell's own seed
// POST, answered the way the Agent Service's seedUiPreferences merges it, must still name app id messenger "Messages"
// in the rail, the pane header and the onboarding).
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] node tests/qa-chat-onboarding.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-onboarding.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-onboarding-evidence');
const CASES = (process.env.QA_CASES || 'fresh,unseeded,existing').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '', ...over });
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', url: `/${id}/` }));
const report = { web, cases: [] };

async function runCase(browser, name) {
  const entry = { name, errors: [], console: [], writes: [], steps: [] }; report.cases.push(entry);
  const fresh = name !== 'existing', unseeded = name === 'unseeded';
  const onboarding = { chatOnboarding: { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'welcome', log: [] } };
  const box = {
    // unseeded: exactly what a new box holds when the shell first opens (wizard-setup wrote only chatOnboarding)
    prefs: unseeded ? { ...onboarding } : { migrations: { 'launcher-seed-v1': true }, ...(fresh ? onboarding : {}),
      launcher: { displayNames: fresh ? { 'wizard-signal': 'Signal', messenger: 'Messages' } : { 'wizard-signal': 'Signal' } } },
    seeds: [],
    imports: [], accounts: [], phone: 'serving', tips: [], runs: [],
    sessions: fresh ? [row(MEET, 'Meet Wizard', { wizard_pending_first_send: true })] : [row(MEET, 'Meet Wizard', { message_count: 2, preview: 'Hello!' }), row('wizard_old_1', 'Older chat', { message_count: 4 })],
    messages: fresh ? [] : [{ role: 'user', content: 'Hi', timestamp: now / 1000 - 3 * 864e2 }, { role: 'assistant', content: 'Hello!', timestamp: now / 1000 - 3 * 864e2 + 5 }],
  };
  entry.box = box;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => { if (window !== top) return; window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } }; });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
      if (!['GET', 'HEAD'].includes(method)) entry.writes.push({ method, p, body: p === '/wizard/v1/ui-preferences' ? Object.keys(body || {}) : body });
      if (p === '/wizard/v1/ui-preferences') {
        if (method === 'PUT' || method === 'PATCH') { Object.assign(box.prefs, body || {}); }
        return r.fulfill({ json: box.prefs });
      }
      if (p === '/wizard/v1/ui-preferences/seed') {
        // wizard-agent-service ui-preferences.mjs seedUiPreferences: once per marker, the owner's own launcher keys win
        box.seeds.push(body);
        if (Object.hasOwn(box.prefs.migrations || {}, body?.marker)) return r.fulfill({ json: { seeded: false, preferences: box.prefs } });
        box.prefs = { ...box.prefs, launcher: { ...body.launcher, ...box.prefs.launcher }, migrations: { ...box.prefs.migrations, [body.marker]: iso(Date.now()) } };
        return r.fulfill({ json: { seeded: true, preferences: box.prefs } });
      }
      if (p === '/wizard/v1/tips') { box.tips.push(body?.action); return r.fulfill({ json: { ok: true, started: body?.action === 'start' } }); }
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: { step: box.phone, wizard_url: 'https://wizard-5.tail1234.ts.net', this_device: 'wizard-5', phones: box.phone === 'phone_seen' ? [{ name: 'Pixel', os: 'android', online: true }] : [] } });
      if (p === '/wizard/v1/settings') return r.fulfill({ json: { settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' }, setup: { ...(box.phone === 'phone_seen' ? { phone_seen_at: iso(Date.now()) } : {}) } } } });
      if (p === '/importer/api/imports') return r.fulfill({ json: { imports: box.imports } });
      if (p === '/messenger/api/agent-levels') return r.fulfill({ json: { accounts: box.accounts } });
      if (p.startsWith('/importer/') || p.startsWith('/messenger/') || p.startsWith('/wizard-calendar/')) {
        const app = p.split('/')[1], title = app === 'messenger' ? 'Messages' : app === 'importer' ? 'Importer' : 'Calendar';
        return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${title}</title><body style="font:16px system-ui;background:#151225;color:#eee;padding:32px"><h1 id="app-${app}">${title}</h1><p>${app === 'importer' ? 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.' : app === 'messenger' ? 'Connect WhatsApp, Telegram or Slack.' : 'Your week.'}</p></body>` });
      }
      if (method === 'POST' && p === '/wizard/hermes/api/sessions') { box.sessions.unshift(row(body?.id || 'wizard_new', 'New chat')); return r.fulfill({ json: { session: { id: body?.id } } }); }
      if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
        box.runs.push(body);
        const t = Date.now() / 1000;
        if (body?.session_id === MEET) {
          box.messages.push({ role: 'user', content: body.input, timestamp: t }, { role: 'assistant', content: 'The Importer copies what your old AI learned about you (your preferences and projects) into my memory here.', timestamp: t + 1 });
          const s = box.sessions.find(x => x.id === MEET); if (s) { s.message_count = box.messages.length; delete s.wizard_pending_first_send; }
        }
        return r.fulfill({ json: { run_id: 'run-qa-' + box.runs.length, status: 'completed' } });
      }
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix || p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: fresh, seen: !fresh } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: box.sessions, has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const s = box.sessions.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        return r.fulfill({ json: m[2] ? { messages: s.id === MEET ? box.messages : [] } : { session: s } });
      }
      return r.fulfill({ json: {} });
    });
    const page = await context.newPage();
    page.on('pageerror', e => entry.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') entry.console.push(m.text().slice(0, 200)); });
    const shot = async n => { const f = path.join(out, `${name}-${n}.png`); await page.screenshot({ path: f }); entry.steps.push(f); };
    // what is on screen: scripted rows, the live buttons, the checklist, frames on the right, the phone pane, banner
    const view = () => page.evaluate(() => {
      const vis = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0;
      const chat = [...document.querySelectorAll('.ch-compose textarea')].find(vis)?.getBoundingClientRect();
      const frames = [...document.querySelectorAll('iframe[data-own-app]')].filter(f => vis(f) && f.getBoundingClientRect().width > 100).map(f => { const b = f.getBoundingClientRect(); return { app: f.dataset.ownApp, x: Math.round(b.x), w: Math.round(b.width) }; });
      const heads = [...document.querySelectorAll('.aad-stop, .aad-ptop, .aad-sh, .rail, [data-rail], .aad-col')].filter(vis).map(n => n.textContent.replace(/\s+/g, ' ').trim()).join(' | ');
      return {
        rows: [...document.querySelectorAll('[data-cob-row]')].filter(vis).map(n => n.dataset.cobRow),
        lastBot: [...document.querySelectorAll('.cob-bot')].filter(vis).at(-1)?.querySelector('.bub p')?.textContent || '',
        buttons: [...document.querySelectorAll('[data-cob]')].filter(vis).map(b => b.textContent),
        check: [...document.querySelectorAll('[data-cob-check] .cob-item')].filter(vis).map(li => li.dataset.cobStep + ':' + (li.classList.contains('done') ? 'done' : li.classList.contains('skipped') ? 'skipped' : li.classList.contains('now') ? 'now' : 'todo')),
        checkNames: [...document.querySelectorAll('[data-cob-check] .cob-t')].filter(vis).map(n => n.textContent),
        chatX: chat ? Math.round(chat.x + chat.width) : -1, frames,
        dock: vis(document.querySelector('.cob-dock')) ? { x: Math.round(document.querySelector('.cob-dock').getBoundingClientRect().x), text: document.querySelector('.cob-dock').innerText.slice(0, 200) } : null,
        banner: vis(document.querySelector('.pb-banner')), sheet: vis(document.querySelector('.pb-scrim')),
        state: window.WosChatOnboarding?.state || null, log: (window.__chatOnboardingLog || []).slice(-12), heads,
        appNames: Object.fromEntries((window.WizCore?.apps?.('desktop')?.APPS || []).filter(a => ['messenger', 'importer'].includes(a.id)).map(a => [a.id, a.name])),
        userBubbles: [...document.querySelectorAll('.msg.u:not(.cob-me) .bub')].filter(vis).map(n => n.textContent.trim()),
      };
    });
    const until = async (fn, what, ms = 25000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await view(); if (fn(v)) return v; await nap(400); } throw new Error('timed out: ' + what + ' ' + JSON.stringify(v).slice(0, 1500)); };
    const tap = async words => { const b = page.locator('[data-cob]').filter({ hasText: words }).filter({ visible: true }).last(); await b.click(); };
    const right = (v, app) => v.frames.some(f => f.app === app && f.x >= v.chatX - 2);
    await page.goto(origin + prefix + '?session=' + MEET);
    await page.waitForFunction(() => !!window.__wux && document.documentElement.dataset.shell === 'desktop', null, { timeout: 30000 });

    if (!fresh) {
      await nap(9000);
      const v = await view();
      entry.final = v;
      await shot('0-existing');
      assert.equal(v.state, null, 'existing: no onboarding state');
      assert.deepEqual(v.rows, [], 'existing: no scripted rows');
      assert.ok(!v.frames.some(f => f.app === 'importer'), 'existing: the Importer did not open');
      assert.ok(!entry.writes.some(w => w.p === '/wizard/v1/ui-preferences' && w.body.includes('chatOnboarding')), 'existing: nothing written for onboarding');
      assert.equal(box.tips.length, 0);
      assert.equal(v.appNames.messenger, 'Messenger', 'existing: an already seeded box keeps its own app names');
      return entry;
    }

    // 1 · Welcome + checklist, on the Meet chat as soon as the window lands; no phone banner, no Importer
    let v = await until(v => v.rows.includes('welcome') && v.check.length === 3, 'welcome');
    await nap(3000); v = await view();
    await shot('1-welcome');
    assert.match(v.lastBot, /^Hi Ana, I'm Merlin, your Wizard\. I live on this Mac, so what we talk about stays here\. Let's get you set up in three quick steps, about five minutes\./);
    assert.deepEqual(v.buttons, ['Let\u2019s start', 'Just chat for now']);
    assert.deepEqual(v.check, ['importer:todo', 'phone:todo', 'messenger:todo']);
    assert.ok(v.checkNames.some(n => /messaging/.test(n)), 'checklist names');
    assert.equal(v.banner, false, 'no phone banner'); assert.ok(!v.frames.some(f => f.app === 'importer'), 'no automatic Importer');
    assert.equal(v.appNames.messenger, 'Messages', 'a new box names app id messenger "Messages"');
    if (unseeded) {
      assert.equal(box.seeds.length, 1, 'the shell seeds the new box once');
      assert.equal(box.seeds[0].launcher?.displayNames?.messenger, 'Messages', 'the seed carries the Messages name');
      assert.equal(box.prefs.launcher.displayNames.messenger, 'Messages', 'the box now keeps it for every device');
    }
    assert.equal(box.runs.length, 0, 'nothing sent to the AI');

    // 2 · Let's start -> the Importer on the right
    await tap('Let\u2019s start');
    v = await until(v => v.state?.at === 'importer' && right(v, 'importer'), 'importer on the right');
    await nap(1200); await shot('2-importer');
    assert.match(v.lastBot, /^On the right is the Importer\./);
    assert.deepEqual(v.buttons, ['Done, next step', 'I don\u2019t use another AI', 'Do this later']);
    assert.deepEqual(v.check, ['importer:now', 'phone:todo', 'messenger:todo']);
    // a real import ticks it (the Importer's own list), a tap alone never does
    // a source the Importer only found (state scanned) is not an import
    box.imports.push({ id: 'imp0', source: 'claude', state: 'scanned', at: iso(Date.now()) });
    await nap(7000); v = await view();
    assert.equal(v.check[0], 'importer:now', 'a scanned source does not tick step 1');
    box.imports.push({ id: 'imp1', source: 'chatgpt', state: 'imported', at: iso(Date.now()) });
    v = await until(v => v.check[0] === 'importer:done', 'import ticks step 1');
    await tap('Done, next step');

    // 3 · the phone steps on the right; a real pairing ticks it and moves on to Messages
    v = await until(v => v.state?.at === 'phone' && v.dock && v.dock.x >= v.chatX - 2, 'phone pane on the right');
    await nap(1200); await shot('3-phone');
    assert.equal(await page.locator('#wosWelcome').count(), 0, 'no private AI offer before the Messages step');
    assert.match(v.lastBot, /^Now let's put me on your phone\. Scan the code on the right/);
    assert.deepEqual(v.buttons, ['My phone is connected', 'Do this later']);
    assert.match(v.dock.text, /Get the companion app|Pair your phone|Sign in to Tailscale/);
    assert.equal(v.sheet, false, 'the old modal sheet never opens');
    // Escape (desktop) / Back (phone) closes the phone steps through the shared Back stack; the flow stays on the phone step
    await page.keyboard.press('Escape');
    v = await until(v => !v.dock, 'Escape closes the phone steps');
    assert.equal(v.state.at, 'phone');
    box.phone = 'phone_seen';
    v = await until(v => v.check[1] === 'phone:done' && v.state?.at === 'messenger', 'pairing ticks step 2');

    // 4 · Messages on the right
    v = await until(v => right(v, 'messenger'), 'Messages on the right');
    await nap(1500); await shot('4-messages');
    assert.match(v.lastBot, /^Last one: this is Messages\. Connect the apps you already use/);
    assert.deepEqual(v.buttons, ['Connected, next', 'Do this later']);
    assert.ok(!/Messenger/.test(v.heads), 'no "Messenger" in the rail or pane headers: ' + v.heads.slice(0, 300));
    // Do this later
    await tap('Do this later');
    v = await until(v => v.state?.paused && v.rows.at(-1) === 'later', 'later');
    assert.match(v.lastBot, /^No problem\. Just say \u201cfinish setup\u201d anytime and I\u2019ll pick up where we left off\.$/);
    assert.deepEqual(v.buttons, []);
    assert.ok(v.state.nudgeAt, 'one nudge the next day');
    await shot('5-later');
    // a question mid-flow goes to the AI; the flow stays where it was
    const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
    await ta.click(); await ta.fill('What does the Importer actually copy?'); await ta.press('Enter');
    await until(() => box.runs.length === 1, 'question sent to the AI', 15000);
    v = await until(v => v.userBubbles.some(t => /Importer actually copy/.test(t)), 'question shows');
    assert.equal(v.state.at, 'messenger'); assert.equal(v.state.paused, true);
    // "finish setup" resumes at the first unfinished step, never sent to the AI
    await ta.click(); await ta.fill('finish setup'); await ta.press('Enter');
    v = await until(v => !v.state.paused && v.state.at === 'messenger' && v.buttons.includes('Connected, next'), 'resumed at Messages');
    assert.equal(box.runs.length, 1, '"finish setup" never reached the AI');
    await shot('6-resumed');
    box.accounts.push({ network: 'telegram', name: 'Ana' });
    v = await until(v => v.check[2] === 'messenger:done', 'account ticks step 3');
    // the private AI offer moved here: it opens once the first Messages account connects (core/welcome.js), not before
    await page.waitForSelector('#wosWelcome [data-offer="later"]', { timeout: 30000 });
    await nap(800); await shot('6b-private-offer');
    await page.click('#wosWelcome [data-offer="later"]');
    await page.waitForSelector('#wosWelcome', { state: 'detached', timeout: 15000 }).catch(() => {});
    await tap('Connected, next');

    // 5 · finish -> Send me tips (the Agent Service's tips)
    v = await until(v => v.state?.at === 'finish', 'finish');
    assert.match(v.lastBot, /^You\u2019re all set\. Ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom\.\u201d Want one short tip a day for the next five days\?$/);
    assert.deepEqual(v.buttons, ['Send me tips', 'No thanks']);
    await shot('7-finish');
    await tap('Send me tips');
    v = await until(v => v.state?.at === 'done' && box.tips.includes('start'), 'tips started');
    assert.deepEqual(v.check, ['importer:done', 'phone:done', 'messenger:done']);
    assert.equal(v.state.nudgeAt, undefined, 'nothing left: no nudge');
    await nap(800); await shot('8-done');
    // a reload repeats nothing
    const before = JSON.stringify(box.prefs.chatOnboarding);
    await page.reload(); await page.waitForFunction(() => !!window.__wux, null, { timeout: 30000 });
    await nap(6000); v = await view();
    assert.equal(JSON.stringify(box.prefs.chatOnboarding), before, 'reload: state unchanged');
    assert.deepEqual(v.buttons, [], 'reload: no live buttons');
    assert.equal(v.banner, false, 'reload: still no phone banner');
    entry.final = v;
    return entry;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let failed = 0;
  try {
    for (const name of CASES) {
      try { await runCase(browser, name); report.cases.at(-1).pass = true; }
      catch (e) { failed++; report.cases.at(-1).fail = String(e && e.message || e).slice(0, 3000); }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, (k, v) => (k === 'box' ? undefined : v), 2));
    console.log(JSON.stringify(report.cases.map(c => ({ name: c.name, pass: !!c.pass, fail: c.fail, errors: c.errors.slice(0, 4), console: c.console.slice(0, 4), shots: c.steps, tips: c.box?.tips, runs: c.box?.runs?.length })), null, 1));
  }
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
