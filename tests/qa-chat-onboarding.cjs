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
// in the rail, the pane header and the onboarding), feedback (switch wizard/onboarding-feedback on, wizard-ux#2920: after
// Messages a fourth step installs the Feedback app through the Store's path, shows it alone on the right, ticks once its
// api/feedback lists an item, Sent it, next goes to Finish; the fresh case is the same flow with the switch off),
// feedback-later (phone size, a box at the Messages step: typed done -> Feedback installing; Do this later meanwhile ->
// Finish, and the finished install never takes over the screen).
// rows / rows-phone (wizard-ux#2973): the checklist rows are buttons that go to their step (mouse, Tab+Enter, Space at phone
// size), and the current or a done row opens its app again with no new chat line.
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] node tests/qa-chat-onboarding.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-onboarding.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-onboarding-evidence');
// The fake Feedback page reads its own backend the way the real one does (app-client.js fetch, under the browser
// boundary a sandboxed window): "Load failed" on a fresh Mac (Miguel, 15 Dec 2026) was this read failing after the
// window moved from the getting-ready page to the app without its services.
const FB_PROBE = '<p id="fb-load">Loading\u2026</p><script src="/wizard-os-home/core/app-client.js"></script><script>fetch("api/feedback",{cache:"no-store"}).then(r=>r.json()).then(j=>{document.getElementById("fb-load").textContent="Loaded "+(j.items||[]).length},e=>{document.getElementById("fb-load").textContent="Error: "+e.message})</script>';
const CASES = (process.env.QA_CASES || 'fresh,unseeded,existing,feedback,feedback-later,rows,rows-phone').split(',');
// fresh: Let's start, Do this later on each step (Finish), the phone pane docked, typed done, the links reopen in the
// one pane; unseeded: Just chat for now, Continue setup, typed skip/later/next (v2, Miguel's real-Mac test 11 Dec 2026).
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '', ...over });
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', url: `/${id}/` }));
const report = { web, cases: [] };

async function runCase(browser, name) {
  const entry = { name, errors: [], console: [], writes: [], steps: [] }; report.cases.push(entry);
  const fresh = name !== 'existing', unseeded = name === 'unseeded', fbLater = name === 'feedback-later', fb = name === 'feedback' || fbLater;
  const t36 = t => Math.round(t).toString(36);
  const onboarding = { chatOnboarding: fbLater
    ? { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'messenger', paused: false, steps: {}, log: [`bot:welcome:${t36(now - 50e3)}`, `me:welcome.start:${t36(now - 40e3)}`, `bot:messenger:${t36(now - 40e3)}`] }
    : { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'welcome', log: [] } };
  const box = {
    // unseeded: exactly what a new box holds when the shell first opens (wizard-setup wrote only chatOnboarding)
    prefs: unseeded ? { ...onboarding } : { migrations: { 'launcher-seed-v1': true }, ...(fresh ? onboarding : {}),
      launcher: { displayNames: fresh ? { 'wizard-signal': 'Signal', messenger: 'Messages' } : { 'wizard-signal': 'Signal' } } },
    seeds: [],
    imports: [], accounts: [], phone: 'serving', tips: [], runs: [], apps: [...APPS], feedback: [], installs: [],
    sessions: fresh ? [row(MEET, 'Meet Wizard', { wizard_pending_first_send: true })] : [row(MEET, 'Meet Wizard', { message_count: 2, preview: 'Hello!' }), row('wizard_old_1', 'Older chat', { message_count: 4 })],
    messages: fresh ? [] : [{ role: 'user', content: 'Hi', timestamp: now / 1000 - 3 * 864e2 }, { role: 'assistant', content: 'Hello!', timestamp: now / 1000 - 3 * 864e2 + 5 }],
  };
  entry.box = box;
  const context = await browser.newContext({ viewport: fbLater || name === 'rows-phone' ? { width: 412, height: 915 } : { width: Number(process.env.QA_WIDTH) || 1440, height: Number(process.env.QA_HEIGHT) || 900 }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(fb => {
      if (window !== top) return; window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
    }, fb);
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
      // the Feedback app (Store id feedback): listed in the App Index, installed through store-install like a Store Get
      if (p === prefix + 'store-data/wizard/v1/index/search') return r.fulfill({ json: { apps: [{ id: 'feedback', name: 'Feedback', version: '0.3.2', source: 'standard', repo: 'humanitylabs-org/wizardos-feedback', commit: 'f'.repeat(40) }], next_offset: null } });
      if (p === prefix + 'store-install/feedback') {
        const sel = { source: 'standard', repo: 'humanitylabs-org/wizardos-feedback', commit: 'f'.repeat(40), operation: 'install' };
        if (method === 'POST') { box.installs.push({ body, at: Date.now() }); return r.fulfill({ status: 202, json: { state: 'installing', selection: sel } }); }
        if (!box.installs.length) return r.fulfill({ status: 404, json: { error: 'no job' } });
        if (Date.now() - box.installs[0].at < 4000) return r.fulfill({ json: { state: 'installing', selection: sel } });
        if (!box.apps.some(a => a.id === 'feedback')) box.apps.push({ id: 'feedback', name: 'Feedback', source: 'apps.json', url: '/feedback/' });
        return r.fulfill({ json: { state: 'installed', selection: sel } });
      }
      if (p === '/feedback/api/status') return r.fulfill({ json: { ok: true, signed_in: false, can_send: box.fbCanSend !== false, send_via: box.fbCanSend !== false ? 'relay' : '' } });
      if (p === '/feedback/api/feedback') {
        // a sandboxed window's own fetch (no shell channel) arrives with Origin: null; the real box answers no CORS
        if (q.headers().origin === 'null') { box.nativeFeedbackRead = true; return r.fulfill({ status: 200, json: {} , headers: {} }).catch(() => {}); }
        return r.fulfill({ json: { ok: true, source: 'local', signed_in: false, items: box.feedback } });
      }
      if (p.startsWith('/importer/') || p.startsWith('/messenger/') || p.startsWith('/wizard-calendar/') || (p.startsWith('/feedback/') && box.apps.some(a => a.id === 'feedback'))) {
        const app = p.split('/')[1], title = app === 'messenger' ? 'Messages' : app === 'importer' ? 'Importer' : app === 'feedback' ? 'Feedback' : 'Calendar';
        return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${title}</title><body style="font:16px system-ui;background:#151225;color:#eee;padding:32px"><h1 id="app-${app}">${title}</h1><p>${app === 'importer' ? 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.' : app === 'messenger' ? 'Connect WhatsApp, Telegram or Slack.' : app === 'feedback' ? 'Report a bug or ask for something new.' : 'Your week.'}</p>${app === 'feedback' ? FB_PROBE : ''}</body>` });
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
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          // The feedback cases run as a fresh Mac does: browser owner boundary ON (wizard-os#133), the shell token only
          // in a real top-level page load (packaging/entrypoint.sh), so every app window is an opaque sandbox.
          if (fb && abs.endsWith('.html')) {
            const top = q.isNavigationRequest() && q.frame() === q.frame().page().mainFrame();
            return r.fulfill({ contentType: 'text/html', body: fs.readFileSync(abs, 'utf8').replace('<meta name="wizard-shell-token" content="off">', `<meta name="wizard-shell-token" content="${top ? 'a'.repeat(64) : ''}">`) });
          }
          return r.fulfill({ path: abs });
        }
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: box.apps } });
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
        check: [...document.querySelectorAll('[data-cob-check] .cob-item')].filter(vis).map(li => li.dataset.cobStep + ':' + (li.classList.contains('done') ? 'done' : li.classList.contains('skipped') ? 'skipped' : li.classList.contains('later') ? 'later' : li.classList.contains('now') ? 'now' : 'todo')),
        checkNames: [...document.querySelectorAll('[data-cob-check] .cob-t')].filter(vis).map(n => [n.firstChild?.textContent || '', n.querySelector('.cob-d')?.textContent || '']),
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

    if (fbLater) {
      // phone size: typed done on Messages -> the Feedback step, Feedback installing (it opens full screen once installed)
      await until(v => v.rows.includes('messenger'), 'the Messages step line');
      const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last(); await ta.click(); await ta.fill('done'); await ta.press('Enter');
      await until(v => v.state?.at === 'feedback', 'typed done goes to Feedback');
      await until(() => box.installs.length === 1, 'Feedback install started', 15000);
      // Do this later while it installs: on to Finish, and the install that finishes after never opens Feedback
      await tap('Do this later');
      await until(v => v.state?.at === 'finish', 'Do this later goes to Finish');
      await until(() => box.apps.some(a => a.id === 'feedback'), 'the install finished', 20000);
      await nap(4000);
      const v = await view(); entry.final = v; await shot('10-later-while-installing');
      assert.ok(!v.frames.some(f => f.app === 'feedback'), 'Feedback did not take over the screen after Do this later');
      assert.ok(v.log.some(l => l === 'open:cancelled:feedback'), 'the pending open was cancelled: ' + JSON.stringify(v.log));
      assert.deepEqual(v.buttons, ['Send me tips', 'No thanks']);
      return entry;
    }

    // what is in the one pane on the right: every visible app frame right of the chat, and the chat's own right edge
    const PHONE = 'wizard-phone-steps';
    const pane = async () => {
      const v = await view();
      const right = v.frames.filter(f => f.x >= v.chatX - 2);
      return { v, apps: right.map(f => f.app), overlap: v.frames.some(f => f.x < v.chatX - 2 && f.x + f.w > v.chatX - 300), float: !!v.dock || v.sheet };
    };
    const onePane = async (app, what) => {
      const end = Date.now() + 25000; let p;
      while (Date.now() < end) { p = await pane(); if (p.apps.length === 1 && p.apps[0] === app && !p.float) break; await nap(400); }
      if (p.apps.length !== 1 || p.apps[0] !== app) { await shot('fail-' + what.replace(/\W+/g, '-')); console.error(JSON.stringify(await page.evaluate(() => ({ cob: window.__chatOnboardingLog, imp: window.__importerOnceLog, frames: [...document.querySelectorAll('iframe')].map(f => [f.dataset.ownApp, f.getAttribute('src'), f.closest('[data-wid], .win')?.className]) })))); }
      assert.deepEqual(p.apps, [app], `${what}: exactly one app on the right, the step's own (${JSON.stringify(p.v.frames)} chatX ${p.v.chatX})`);
      assert.equal(p.float, false, `${what}: nothing floats over the chat`);
      return p.v;
    };
    const say = async words => { const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last(); await ta.click(); await ta.fill(words); await ta.press('Enter'); };
    const listed = () => page.evaluate(id => { const n = [...document.querySelectorAll('[data-chopen]')].find(x => x.dataset.chopen === id); return !!n && n.getClientRects().length > 0; }, MEET);

    // 1 · Welcome + checklist on the Meet chat; Meet is in the chat list from the start (no message in it yet)
    let v = await until(v => v.rows.includes('welcome') && v.check.length === 4, 'welcome');
    await nap(2500); v = await view();
    await shot('1-welcome');
    const fullWidth = v.chatX;
    assert.match(v.lastBot, /^Hi Ana, I'm Merlin, your Wizard\. I live on this Mac/);
    assert.deepEqual(v.buttons, ['Let\u2019s start', 'Just chat for now']);
    // each card row leads with its benefit, then one line on what the step does (wizard-ux#2845); Messages, not Messenger
    assert.deepEqual(v.checkNames, [
      ['Import memories from the AI you already use', 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.'],
      ['Use Wizard on the go', 'Get the WizardOS app on your Android phone or iPhone.'],
      ['Never miss a message again', 'Connect your messaging apps into one inbox in Messages.'],
      ['Help shape Wizard', 'Tell the team what\u2019s broken or what you\u2019d like next.']]);
    assert.match(v.lastBot, /set up in four quick steps/);
    assert.equal(await page.evaluate(() => document.querySelector('[data-cob-check] .cob-ch')?.textContent), 'Four quick steps0 of 4 done');
    // (QA_WIDTH under 720: the phone-size layout, whose chat list sits behind the open chat)
    if (!(Number(process.env.QA_WIDTH) < 720) && name !== 'rows-phone') assert.equal(await listed(), true, 'the Meet chat is listed while the welcome shows');
    assert.equal(v.banner, false, 'no phone banner'); assert.ok(!v.frames.some(f => f.app === 'importer'), 'no automatic Importer');
    if (unseeded) {
      assert.equal(box.seeds.length, 1, 'the shell seeds the new box once');
      assert.equal(box.prefs.launcher.displayNames.messenger, 'Messages', 'the box now keeps the Messages name');
    }

    if (name === 'fresh') {
      // 2 · Let's start -> the Importer alone on the right
      await tap('Let\u2019s start');
      v = await until(v => v.state?.at === 'importer', 'importer step');
      v = await onePane('importer', 'importer step'); await nap(800); await shot('2-importer');
      assert.deepEqual(v.buttons, ['Done, next step', 'I don\u2019t use another AI', 'Do this later']);
      assert.match(v.lastBot, /^Import memories from the AI you already use\. The Importer on the right brings over what ChatGPT, Claude, Claude Code or Hermes know about you, so we don't start from zero\.$/);
      // 3 · Do this later on a step moves straight on: the phone steps, docked in the same pane (the Importer gone)
      await tap('Do this later');
      v = await until(v => v.state?.at === 'phone' && v.rows.includes('later-importer') && v.rows.at(-1) === 'phone', 'later on the Importer: a short "stays pinned for later" line, then the phone step');
      assert.equal(v.state.paused, false, 'not paused');
      v = await onePane(PHONE, 'phone step'); await nap(1500); await shot('3-phone-docked');
      assert.ok(v.chatX <= Math.min(...v.frames.filter(f => f.app === PHONE).map(f => f.x)) + 2, 'the chat ends where the phone pane begins');
      assert.ok(v.chatX < fullWidth - 200, 'the chat was resized beside the phone pane');
      const phoneText = await page.frameLocator(`iframe[data-own-app="${PHONE}"]`).locator('body').innerText({ timeout: 15000 });
      assert.match(phoneText, /Sign in to Tailscale|Get the companion app|Pair your phone/, 'the phone sheet\'s three steps in the pane');
      assert.deepEqual(v.buttons, ['My phone is connected', 'Do this later']);
      assert.match(v.lastBot, /^Use Wizard on the go\. Scan the code on the right with your phone's camera to get the WizardOS app for Android or iPhone, then follow its three steps\.$/);
      assert.deepEqual(v.check, ['importer:later', 'phone:now', 'messenger:todo', 'feedback:todo']);
      // "Open the Importer" reopens that step's app in the same pane (it replaces the phone pane)
      await page.locator('[data-cob-open="importer"]').filter({ visible: true }).last().click();
      await onePane('importer', 'Open the Importer link');
      await page.locator('[data-cob-open="phone"]').filter({ visible: true }).last().click();
      await onePane(PHONE, 'Show the phone steps link');
      // 4 · typed "done" answers the step: on to Messages, never sent to the AI
      await say('done');
      v = await until(v => v.state?.at === 'messenger' && v.rows.includes('phone.next.t-done'), 'typed done advances, shown as the owner\'s line');
      assert.equal(box.runs.length, 0, '"done" never reached the AI');
      v = await onePane('messenger', 'messages step'); await nap(1200); await shot('4-messages');
      assert.ok(!/Messenger/.test(v.heads), 'no "Messenger" in the rail or pane headers');
      // the phone line stays in the chat as history: once its pane has moved on it no longer points "on the right"
      const phoneLine = await page.evaluate(() => [...document.querySelectorAll('.cob-bot[data-cob-row="phone"] .bub p')].filter(n => n.getClientRects().length).at(-1)?.textContent || '');
      assert.match(phoneLine, /^Use Wizard on the go\. Scan the code in the phone steps with your phone's camera/, 'the past phone line: ' + phoneLine);
      assert.doesNotMatch(phoneLine, /on the right/, 'a past step line never points at the pane on the right');
      assert.match(v.lastBot, /^Never miss a message again\. Messages on the right puts the apps you already use, like WhatsApp, Telegram or Slack, in one inbox, so you always stay up to date\.$/);
      assert.ok(!/Messenger/.test(v.lastBot + v.checkNames.flat().join(' ')), 'the step line and the card say Messages, never Messenger');
      // 5 · Do this later on the last step goes to Finish; the pane closes, the chat gets its full width back
      await tap('Do this later');
      v = await until(v => v.state?.at === 'feedback', 'later on Messages goes to the Feedback step (on for every new setup, no switch)');
      await tap('Do this later');
      v = await until(v => v.state?.at === 'finish', 'later on the last step goes to Finish');
      const end = Date.now() + 15000; let p; while (Date.now() < end) { p = await pane(); if (!p.apps.length) break; await nap(400); }
      assert.deepEqual(p.apps, [], 'Finish closes the pane'); v = p.v;
      if (Math.abs(v.chatX - fullWidth) > 4) { await shot('debug-width'); entry.dbgWidth = await page.evaluate(() => { const ta = [...document.querySelectorAll('.ch-compose textarea')].find(n => n.getClientRects().length); const row = ta?.closest('.ch-compose'); return { row: row?.getBoundingClientRect().toJSON(), kids: [...(row?.querySelectorAll('*') || [])].filter(n => n.getClientRects().length && n.getBoundingClientRect().width > 20).slice(0, 25).map(n => n.className + ':' + Math.round(n.getBoundingClientRect().x) + '+' + Math.round(n.getBoundingClientRect().width)), wins: [...document.querySelectorAll('.win')].map(w => w.dataset.win + ':' + Math.round(w.getBoundingClientRect().x) + '+' + Math.round(w.getBoundingClientRect().width)) }; }); }
      assert.ok(Math.abs(v.chatX - fullWidth) <= 4, `the chat has its full width back (${v.chatX} vs ${fullWidth})`);
      await shot('5-finish');
      v = await until(v => v.buttons.length === 2, 'Finish buttons', 10000);
      assert.deepEqual(v.buttons, ['Send me tips', 'No thanks']);
      assert.deepEqual(v.check, ['importer:later', 'phone:todo', 'messenger:later', 'feedback:later'], 'done/next never tick a step; Do this later marks it Later');
      await tap('No thanks');
      v = await until(v => v.state?.at === 'done', 'done');
      assert.ok(v.state.nudgeAt, 'steps left for later: one nudge the next day');
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
      await shot('6-done');
    } else if (name === 'rows') {
      // wizard-ux#2973: every checklist row is a button; a tap on an open row goes to that step, on now/done reopens it
      const row = k => page.locator(`[data-cob-go="${k}"]`).filter({ visible: true }).last();
      assert.equal(await row('phone').evaluate(n => n.tagName), 'BUTTON', 'a checklist row is a button');
      assert.equal(await row('phone').evaluate(n => getComputedStyle(n).cursor), 'pointer');
      await row('phone').click();
      v = await until(v => v.state?.at === 'phone' && v.rows.includes('phone.goto') && v.rows.at(-1) === 'phone', 'a tap on step 2 from the welcome: the owner\'s line, then the phone step');
      v = await onePane(PHONE, 'phone step from its row'); await nap(1200); await shot('11-row-phone');
      assert.deepEqual(v.buttons, ['My phone is connected', 'Do this later']);
      assert.ok(v.userBubbles.length === 0 && (await page.locator('.cob-me').filter({ visible: true }).last().innerText()).trim() === 'Use Wizard on the go', 'the me row says the step\'s title');
      await tap('Do this later');
      v = await until(v => v.state?.at === 'messenger', 'Do this later on the phone moves to step 3');
      await onePane('messenger', 'messages after later');
      // a tap on the step that is now: its app again, no new chat line
      const n = v.state.log.length;
      await row('phone').click(); await onePane(PHONE, 'a later row opens its step');
      v = await until(v => v.state?.at === 'phone', 'a later step taken again');
      await tap('Do this later'); await until(v => v.state?.at === 'messenger', 'back on Messages');
      const n2 = (await view()).state.log.length;
      await row('messenger').click(); await nap(1500);
      v = await view(); assert.equal(v.state.log.length, n2, 'a tap on the step that is now adds no chat line'); assert.ok(n2 > n);
      // a done step: ticked by real state, a tap reopens its app; count, ticks and chat stay
      box.imports.push({ source: 'chatgpt', state: 'imported', imported_at: iso(Date.now()) });
      v = await until(v => v.state?.steps?.importer === 'done' && v.check.includes('importer:done'), 'an import ticks the Importer', 20000);
      const n3 = v.state.log.length, count = await page.evaluate(() => document.querySelector('[data-cob-check] .cob-ch span')?.textContent);
      await row('importer').click(); v = await onePane('importer', 'a done row reopens its app'); await nap(800);
      assert.equal(v.state.log.length, n3, 'a done row adds no chat line'); assert.equal(v.state.at, 'messenger', 'the flow stays where it was');
      assert.equal(await page.evaluate(() => document.querySelector('[data-cob-check] .cob-ch span')?.textContent), count);
      // keyboard: Tab reaches a row, the focus ring shows, Enter opens it
      await row('feedback').focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.cobGo), 'feedback', 'Tab reaches the rows');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'), true, 'the focus ring shows');
      await shot('12-row-focus');
      await page.keyboard.press('Enter');
      v = await until(v => v.state?.at === 'feedback' && v.rows.at(-1) === 'feedback', 'Enter on a row goes to that step');
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
    } else if (name === 'rows-phone') {
      // phone size: Just chat for now, then a tap on step 2 (Space on the focused row): the phone steps full screen
      await tap('Just chat for now');
      v = await until(v => v.state?.paused && v.rows.at(-1) === 'later', 'paused');
      const r2 = page.locator('[data-cob-go="phone"]').filter({ visible: true }).last();
      const box2 = await r2.boundingBox(); assert.ok(box2 && box2.height >= 40, 'a row is a big enough target on a phone: ' + JSON.stringify(box2));
      await r2.focus(); await page.keyboard.press('Space');
      v = await until(v => v.state?.at === 'phone' && !v.state.paused && v.rows.at(-1) === 'phone' && !!v.dock, 'a tap on step 2 while paused: the phone step, its steps full screen');
      await nap(800); await shot('13-row-phone-size');
      await page.locator('.cob-dock [data-cob-dock="close"]').filter({ visible: true }).first().click();
      v = await until(v => !v.dock && v.buttons.includes('Do this later'), 'back to the chat, the phone step\'s buttons');
      await tap('Do this later');
      v = await until(v => v.state?.at === 'messenger', 'Do this later moves on to step 3');
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
    } else if (fb) {
      // Let's start; Do this later on the Importer and the phone; Connected, next on Messages -> the Feedback step
      await tap('Let\u2019s start');
      await until(v => v.state?.at === 'importer', 'importer step');
      await tap('Do this later'); await until(v => v.state?.at === 'phone', 'phone step');
      await tap('Do this later'); await until(v => v.state?.at === 'messenger', 'messages step');
      await onePane('messenger', 'messages step');
      assert.ok(!box.apps.some(a => a.id === 'feedback'), 'Feedback is not installed before its step');
      await tap('Connected, next');
      // (the state flips before the thread repaints: wait for the line itself)
      v = await until(v => v.state?.at === 'feedback' && /^Help shape Wizard/.test(v.lastBot || ''), 'Connected, next on Messages goes to Feedback (not Finish)');
      assert.equal(v.lastBot, 'Help shape Wizard. Feedback on the right sends what\u2019s broken, or what you\u2019d like next, straight to the team. No sign-in needed.');
      assert.deepEqual(v.buttons, ['Sent it, next', 'Do this later']);
      await until(() => box.installs.length === 1, 'the step installs Feedback through the Store path', 15000);
      assert.equal(box.installs[0].body?.repo, 'humanitylabs-org/wizardos-feedback');
      await nap(600); await shot('7-feedback-installing');
      v = await onePane('feedback', 'feedback step (getting ready, then the app)');
      const fbText = await page.frameLocator('iframe[data-own-app="feedback"]').locator('#app-feedback').innerText({ timeout: 30000 });
      assert.equal(fbText, 'Feedback', 'the Feedback app itself replaces the getting-ready page');
      const fbLoad = await page.frameLocator('iframe[data-own-app="feedback"]').locator('#fb-load').filter({ hasText: /^(Loaded|Error)/ }).innerText({ timeout: 30000 });
      assert.match(fbLoad, /^Loaded/, 'the Feedback page reads its own backend (no "Load failed"): ' + fbLoad);
      // ...through the shell's boundary channel (the real Mac answers an opaque window's own fetch with a CORS failure)
      const fbOwn = await page.evaluate(() => [...document.querySelectorAll('iframe[data-own-app]')].map(f => [f.dataset.ownApp, f.getAttribute('sandbox') !== null, !!window.WizBrowserBoundary?.owns?.(f), typeof f._appDetach]));
      entry.fbOwn = fbOwn;
      // pinned on the left like the other onboarding apps (Miguel, 15 Dec 2026: onboarding walks through the pinned apps)
      const rail = () => page.evaluate(() => [...document.querySelectorAll('.aad-vtl [data-app].is-pinned')].filter(n => n.getClientRects().length).map(n => n.dataset.app));
      let pins = []; for (let i = 0; i < 40 && !pins.includes('feedback'); i++) { await nap(500); pins = await rail(); }
      entry.pins = pins;
      assert.ok(['importer', 'messenger', 'feedback'].every(id => pins.includes(id)), 'Importer, Messages and Feedback pinned on the rail: ' + JSON.stringify(pins));
      assert.ok(fbOwn.some(([id, sb, own]) => id === 'feedback' && (!sb || own)), 'the Feedback window has its app services (boundary channel) after getting ready: ' + JSON.stringify(fbOwn));
      assert.ok(!box.nativeFeedbackRead, 'the Feedback page never fell back to its own sandboxed fetch');
      // an installed Feedback that can't send signed out (0.3.2 asked for GitHub): the line drops "No sign-in needed"
      box.fbCanSend = false;
      v = await until(v => v.state?.at === 'feedback' && !/No sign-in needed/.test(v.lastBot || ''), 'the line never claims no sign-in when Feedback cannot send', 20000);
      assert.equal(v.lastBot, 'Help shape Wizard. Feedback on the right sends what\u2019s broken, or what you\u2019d like next, straight to the team.');
      box.fbCanSend = true;
      await until(v => /No sign-in needed\.$/.test(v.lastBot || ''), 'and says it again once Feedback can send', 20000);
      await nap(800); await shot('8-feedback');
      assert.deepEqual(v.check, ['importer:later', 'phone:later', 'messenger:todo', 'feedback:now']);
      assert.equal(box.installs.length, 1, 'installed once');
      // sent feedback (a local relay row) ticks it; the owner still taps on
      box.feedback.push({ id: 'local-1', title: 'Calendar is slow', created: new Date().toISOString(), status: 'sent' });
      v = await until(v => v.state?.steps?.feedback === 'done', 'an item in api/feedback ticks the step', 20000);
      v = await until(v => v.check.includes('feedback:done'), 'checklist shows it done', 10000);
      assert.equal(await page.evaluate(() => document.querySelector('[data-cob-check] .cob-ch span')?.textContent), '1 of 4 done');
      await shot('9-feedback-ticked');
      await tap('Sent it, next');
      v = await until(v => v.state?.at === 'finish', 'Sent it, next goes to Finish');
      const end = Date.now() + 15000; let p; while (Date.now() < end) { p = await pane(); if (!p.apps.length) break; await nap(400); }
      assert.deepEqual(p.apps, [], 'Finish closes the Feedback pane');
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
    } else {
      // pause: Just chat for now pauses; the pause line offers Continue setup, which stays in reach under new messages
      await tap('Just chat for now');
      v = await until(v => v.state?.paused && v.rows.at(-1) === 'later', 'paused');
      assert.match(v.lastBot, /^No problem\. Tap Continue setup or say \u201cfinish setup\u201d anytime/);
      assert.deepEqual(v.buttons, ['Continue setup']);
      await shot('2-paused');
      // a real question goes to the AI (which is told about the onboarding by the Agent Service)
      await say('What does the Importer actually copy?');
      await until(() => box.runs.length === 1, 'question sent to the AI', 15000);
      v = await until(v => v.userBubbles.some(t => /Importer actually copy/.test(t)) && v.buttons.includes('Continue setup'), 'question shows, Continue setup still there');
      await nap(800); await shot('3-paused-after-question');
      // Continue setup only on the pause line itself, never again (as a stray line) under later replies
      const resumes = await page.locator('[data-cob="later.resume"]').filter({ visible: true }).evaluateAll(els => els.map(e => !!e.closest('.cob-bot[data-cob-row="later"] .bub')));
      assert.deepEqual(resumes, [true], 'one Continue setup, inside the pause line: ' + JSON.stringify(resumes));
      assert.equal(await page.locator('.cob-resume').count(), 0, 'no trailing Continue setup under later replies');
      await page.locator('[data-cob="later.resume"]').filter({ visible: true }).last().click();
      v = await until(v => v.state?.at === 'importer' && !v.state.paused, 'Continue setup resumes at the Importer');
      await onePane('importer', 'resumed importer');
      // typed skip / later / next answer each step; none reaches the AI
      await say('skip');
      v = await until(v => v.state?.at === 'phone', 'typed skip moves on');
      await onePane(PHONE, 'phone after typed skip');
      await say('later');
      v = await until(v => v.state?.at === 'messenger', 'typed later moves on');
      await onePane('messenger', 'messages after typed later');
      await say('next');
      v = await until(v => v.state?.at === 'feedback', 'typed next on Messages: the Feedback step');
      await say('later');
      v = await until(v => v.state?.at === 'finish', 'typed later on the last step: Finish');
      assert.equal(box.runs.length, 1, 'only the real question reached the AI');
      await shot('4-typed-finish');
    }
    entry.final = await view();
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
