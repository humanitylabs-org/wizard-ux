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
// in the rail, the pane header and the onboarding), feedback-bg (Miguel, 16 Dec 2026: three steps, no Feedback step;
// with the browser boundary ON the flow installs the Feedback app quietly through the Store's path, it is pinned on the
// rail and never opens in the pane; Finish says to tell the agent about bugs and features, and one tip beside Feedback
// on the rail says "Check the status of your feedback here", once per box), feedback-legacy (a box left at the old
// Feedback step moves on to Finish with no Feedback pane).
// rows / rows-phone (wizard-ux#2973): the checklist rows are buttons that go to their step (mouse, Tab+Enter, Space at phone
// size), and the current or a done row opens its app again with no new chat line.
// phone-qr / phone-signin (wizard-ux#3166): "Scan the code on the right" only while a drawn QR is beside the chat; closed,
// narrow (QA_WIDTH=900 / 600) or not signed in it says "in the phone steps", and Show the phone steps brings it back.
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
// walk (Miguel, 17 Dec 2026): a first import while the Importer walk is still going ticks nothing; the walk's done
// screen (the Importer's walk-done message) ticks the step and makes Done, next step glow (calm, still under reduced
// motion); the Importer's own Continue setup (continue message) moves on like the chip; Finish is short bold lines.
const IMP_PROBE = '<script>addEventListener("message",e=>{if(e.data&&e.data.source==="wizard-onboarding")document.body.dataset.onb=JSON.stringify(e.data)});window.__walk=ev=>parent.postMessage({source:"wizard-importer",event:ev},"*")</script>';
const CASES = (process.env.QA_CASES || 'fresh,unseeded,existing,feedback-bg,feedback-legacy,feedback-phone,rows,rows-phone,walk,phone-qr,phone-signin').split(',');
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
  const fresh = name !== 'existing', unseeded = name === 'unseeded', fbPhone = name === 'feedback-phone', fbLegacy = name === 'feedback-legacy' || fbPhone, fb = name === 'feedback-bg' || fbLegacy;
  const t36 = t => Math.round(t).toString(36);
  const onboarding = { chatOnboarding: fbLegacy
    ? { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'feedback', paused: false, steps: {}, log: [`bot:welcome:${t36(now - 50e3)}`, `me:welcome.start:${t36(now - 40e3)}`, `bot:messenger:${t36(now - 40e3)}`, `me:messenger.next:${t36(now - 30e3)}`, `bot:feedback:${t36(now - 30e3)}`] }
    : { chat: MEET, startedAt: iso(now - 60e3).replace(/\.\d+Z$/, 'Z'), host: 'mac', at: 'welcome', log: [] } };
  const box = {
    // unseeded: exactly what a new box holds when the shell first opens (wizard-setup wrote only chatOnboarding)
    prefs: unseeded ? { ...onboarding } : { migrations: { 'launcher-seed-v1': true }, ...(fresh ? onboarding : {}),
      launcher: { displayNames: fresh ? { 'wizard-signal': 'Signal', messenger: 'Messages' } : { 'wizard-signal': 'Signal' } } },
    seeds: [],
    imports: [], accounts: [], phone: name === 'phone-signin' ? 'off' : 'serving', tips: [], runs: [], apps: [...APPS], feedback: [], installs: [],
    sessions: fresh ? [row(MEET, 'Meet Wizard', { wizard_pending_first_send: true })] : [row(MEET, 'Meet Wizard', { message_count: 2, preview: 'Hello!' }), row('wizard_old_1', 'Older chat', { message_count: 4 })],
    messages: fresh ? [] : [{ role: 'user', content: 'Hi', timestamp: now / 1000 - 3 * 864e2 }, { role: 'assistant', content: 'Hello!', timestamp: now / 1000 - 3 * 864e2 + 5 }],
  };
  entry.box = box;
  const context = await browser.newContext({ viewport: name === 'rows-phone' || fbPhone ? { width: 412, height: 915 } : { width: Number(process.env.QA_WIDTH) || 1440, height: Number(process.env.QA_HEIGHT) || 900 }, serviceWorkers: 'block' });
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
        return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${title}</title><body style="font:16px system-ui;background:#151225;color:#eee;padding:32px"><h1 id="app-${app}">${title}</h1><p>${app === 'importer' ? 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.' : app === 'messenger' ? 'Connect WhatsApp, Telegram or Slack.' : app === 'feedback' ? 'Report a bug or ask for something new.' : 'Your week.'}</p>${app === 'feedback' ? FB_PROBE : app === 'importer' ? IMP_PROBE : ''}</body>` });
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
        // (a line drawn as markdown has several paragraphs: Finish, Miguel 17 Dec 2026)
        lastBot: [...([...document.querySelectorAll('.cob-bot')].filter(vis).at(-1)?.querySelectorAll('.bub > p') || [])].map(p => p.textContent).join(' '),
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

    if (fbLegacy) {
      // a box that stopped at the old fourth step (Feedback) before it was dropped: on to Finish, no Feedback pane
      await until(v => v.state?.at === 'finish' && v.buttons.join() === 'Send me tips,No thanks', 'a box at the old Feedback step moves on to Finish');
      await nap(3000);
      const v = await view(); entry.final = v; await shot('10-legacy-finish');
      assert.ok(!v.frames.some(f => f.app === 'feedback'), 'Feedback never opens in the pane');
      assert.match(v.lastBot, /If you hit a bug or want a feature, just tell me here\. Your feedback makes WizardOS better\./);
      assert.deepEqual(v.check, ['importer:todo', 'phone:todo', 'messenger:todo'], 'three steps on the card');
      if (fbPhone) {
        // phone size hides the rail: the tip points at the bar's Apps tile, where Feedback lives (review on #3030)
        const tip = page.locator('.wfr-tip[data-tip="feedback"]');
        await tip.waitFor({ state: 'visible', timeout: 20000 });
        assert.equal((await tip.locator('span').innerText()).trim(), 'Check the status of your feedback in Apps \u203a Feedback');
        const geo = await page.evaluate(() => { const t = document.querySelector('.wfr-tip').getBoundingClientRect(), a = [...document.querySelectorAll('.sec-tile[data-sec="apps"]')].find(n => n.getClientRects().length)?.getBoundingClientRect(); return a && { tipBottom: t.bottom, appsTop: a.top, tipL: t.left, tipR: t.right, ax: a.left + a.width / 2, vw: innerWidth }; });
        assert.ok(geo && geo.tipBottom <= geo.appsTop && geo.tipL >= 0 && geo.tipR <= geo.vw, 'the tip sits above the Apps tile, on screen: ' + JSON.stringify(geo));
        await nap(400); await shot('11-phone-feedback-tip');
        assert.ok(!(await view()).frames.some(f => f.app === 'feedback'), 'the tip does not open Feedback');
      }
      // One question per message (wizard-ux#3167), at every size: Finish asks only about tips (its own buttons); the
      // invite to ask anything comes as its own line once the tips question is answered
      assert.doesNotMatch(v.lastBot, /Ask me anything/); assert.match(v.lastBot, /Want one short tip a day for the next five days\?$/);
      await page.locator('[data-cob]').filter({ hasText: 'No thanks' }).filter({ visible: true }).last().click();
      const after = await until(v => v.state?.at === 'done' && v.rows.slice(-2).join() === 'finish.notips,ask', 'No thanks: the invite as its own line');
      assert.match(after.lastBot, /^Now ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom\.\u201d$/); assert.deepEqual(after.buttons, []);
      await nap(600); await shot('12-after-tips-invite');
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
    let v = await until(v => v.rows.includes('welcome') && v.check.length === 3, 'welcome');
    await nap(2500); v = await view();
    await shot('1-welcome');
    const fullWidth = v.chatX;
    assert.match(v.lastBot, /^Hi Ana, I'm Merlin, your Wizard\. I live on this Mac/);
    assert.deepEqual(v.buttons, ['Let\u2019s start', 'Just chat for now']);
    // each card row leads with its benefit, then one line on what the step does (wizard-ux#2845); Messages, not Messenger
    assert.deepEqual(v.checkNames, [
      ['Import memories from the AI you already use', 'Bring over what ChatGPT, Claude, Claude Code or Hermes know about you.'],
      ['Use Wizard on the go', 'Get the WizardOS app on your Android phone or iPhone.'],
      ['Never miss a message again', 'Connect your messaging apps into one inbox in Messages.']]);
    assert.match(v.lastBot, /set up in three quick steps/);
    assert.equal(await page.evaluate(() => document.querySelector('[data-cob-check] .cob-ch')?.textContent), 'Three quick steps0 of 3 done');
    // the list first, then the buttons under it, inside the welcome bubble (Miguel, 16 Dec 2026)
    const order = await page.evaluate(() => { const b = [...document.querySelectorAll('.cob-bot[data-cob-row="welcome"]')].filter(n => n.getClientRects().length).at(-1); const c = b?.querySelector('[data-cob-check]'), k = b?.querySelector('.cob-btns'); return c && k ? { inBubble: !!c.closest('.bub') && !!k.closest('.bub'), listTop: c.getBoundingClientRect().bottom, btnTop: k.getBoundingClientRect().top, follows: !!(c.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING) } : null; });
    assert.ok(order && order.inBubble && order.follows && order.btnTop >= order.listTop - 1, 'Let\u2019s start / Just chat for now sit under the steps list: ' + JSON.stringify(order));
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
      // ("on the right" once the QR is drawn beside the chat, wizard-ux#3166)
      v = await until(v => /Scan the code on the right/.test(v.lastBot), 'the QR beside the chat: the line says on the right', 10000);
      assert.ok(v.chatX <= Math.min(...v.frames.filter(f => f.app === PHONE).map(f => f.x)) + 2, 'the chat ends where the phone pane begins');
      assert.ok(v.chatX < fullWidth - 200, 'the chat was resized beside the phone pane');
      const phoneText = await page.frameLocator(`iframe[data-own-app="${PHONE}"]`).locator('body').innerText({ timeout: 15000 });
      assert.match(phoneText, /Sign in to Tailscale|Get the companion app|Pair your phone/, 'the phone sheet\'s three steps in the pane');
      assert.deepEqual(v.buttons, ['My phone is connected', 'Do this later']);
      assert.match(v.lastBot, /^Use Wizard on the go\. Scan the code on the right with your phone's camera to get the WizardOS app for Android or iPhone, then follow its three steps\.$/);
      assert.deepEqual(v.check, ['importer:later', 'phone:now', 'messenger:todo']);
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
      v = await until(v => v.state?.at === 'finish', 'later on Messages, the last step, goes to Finish (no Feedback step)');
      const end = Date.now() + 15000; let p; while (Date.now() < end) { p = await pane(); if (!p.apps.length) break; await nap(400); }
      assert.deepEqual(p.apps, [], 'Finish closes the pane'); v = p.v;
      if (Math.abs(v.chatX - fullWidth) > 4) { await shot('debug-width'); entry.dbgWidth = await page.evaluate(() => { const ta = [...document.querySelectorAll('.ch-compose textarea')].find(n => n.getClientRects().length); const row = ta?.closest('.ch-compose'); return { row: row?.getBoundingClientRect().toJSON(), kids: [...(row?.querySelectorAll('*') || [])].filter(n => n.getClientRects().length && n.getBoundingClientRect().width > 20).slice(0, 25).map(n => n.className + ':' + Math.round(n.getBoundingClientRect().x) + '+' + Math.round(n.getBoundingClientRect().width)), wins: [...document.querySelectorAll('.win')].map(w => w.dataset.win + ':' + Math.round(w.getBoundingClientRect().x) + '+' + Math.round(w.getBoundingClientRect().width)) }; }); }
      assert.ok(Math.abs(v.chatX - fullWidth) <= 4, `the chat has its full width back (${v.chatX} vs ${fullWidth})`);
      await shot('5-finish');
      v = await until(v => v.buttons.length === 2, 'Finish buttons', 10000);
      assert.deepEqual(v.buttons, ['Send me tips', 'No thanks']);
      assert.deepEqual(v.check, ['importer:later', 'phone:todo', 'messenger:later'], 'done/next never tick a step; Do this later marks it Later');
      await tap('No thanks');
      v = await until(v => v.state?.at === 'done' && v.rows.at(-1) === 'ask', 'done, then the invite as its own line (#3167)');
      assert.match(v.lastBot, /^Now ask me anything/);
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
      await row('phone').focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.cobGo), 'phone', 'Tab reaches the rows');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'), true, 'the focus ring shows');
      await shot('12-row-focus');
      await page.keyboard.press('Enter');
      v = await until(v => v.state?.at === 'phone' && v.rows.at(-1) === 'phone', 'Enter on a row goes to that step');
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
    } else if (name === 'phone-qr') {
      // wizard-ux#3166: whenever the phone line says "on the right", the phone steps are beside the chat with the QR
      // drawn; closed (or a narrow window, where they cover the chat) the line points at "Show the phone steps",
      // which brings the QR back. Run at 1440 and at a narrow width (QA_WIDTH=900 / 600).
      const qr = () => page.evaluate(() => {
        const inView = n => { if (!n || !n.getClientRects().length || !n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const b = n.getBoundingClientRect(); return b.width > 40 && b.height > 40 && b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight; };
        const drawn = c => !!c && c.width > 40 && inView(c);
        const dock = document.querySelector('.cob-dock [data-qr][data-drawn] canvas');
        if (drawn(dock)) return 'dock';
        for (const f of document.querySelectorAll('iframe[data-own-app="wizard-phone-steps"]')) {
          if (!inView(f)) continue;
          let c = null; try { c = f.contentDocument?.querySelector('[data-qr][data-drawn] canvas'); } catch (e) {}
          if (c && c.getClientRects().length && c.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && c.getBoundingClientRect().width > 40) return 'beside';
        }
        return '';
      });
      const phoneLine = () => page.evaluate(() => [...document.querySelectorAll('.cob-bot[data-cob-row="phone"] .bub p')].filter(n => n.getClientRects().length).at(-1)?.textContent || '');
      // the rule, checked over a few seconds: "on the right" only with a QR on screen
      const holds = async what => { for (let i = 0; i < 8; i++) { const [l, q] = [await phoneLine(), await qr()]; if (/on the right/.test(l) && !q) { entry.dbg = await page.evaluate(() => [...document.querySelectorAll('iframe[data-own-app="wizard-phone-steps"]')].map(f => [JSON.stringify(f.getBoundingClientRect()), f.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), getComputedStyle(f).visibility, f.contentDocument?.querySelector('[data-qr][data-drawn] canvas')?.getBoundingClientRect()?.width, [...document.querySelectorAll('.cob-bot[data-cob-row="phone"]')].map(n => n.getClientRects().length + ':' + JSON.stringify(n.getBoundingClientRect()))])); await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error(`${what}: the line says "on the right" with no QR on screen: ${l}`); } await nap(500); } };
      // (the phone step from its checklist row: in a narrow window each step's app covers the chat)
      await page.locator('[data-cob-go="phone"]').filter({ visible: true }).last().click();
      v = await until(v => v.state?.at === 'phone' && v.rows.at(-1) === 'phone', 'phone step');
      let q = ''; for (let i = 0; i < 40 && !q; i++) { await nap(500); q = await qr(); }
      assert.ok(q, 'the phone step shows a QR on screen');
      await holds('phone step open'); await shot('30-phone-step-qr');
      entry.phoneOpen = { line: await phoneLine(), qr: q };
      // close the phone steps while the step is current
      if (q === 'dock') await page.locator('.cob-dock [data-cob-dock="close"]').filter({ visible: true }).first().click();
      else {
        const x = await page.evaluate(() => { const f = [...document.querySelectorAll('iframe[data-own-app="wizard-phone-steps"]')].find(n => n.getClientRects().length); const w = f?.closest('.win, [data-wid]'); const fx = f?.getBoundingClientRect().x ?? 1e9;
          // the split's hide button (or Close this side) on the pane's own side, else the window's ✕
          const b = [...document.querySelectorAll('.aad-px, .ar-close')].find(n => n.getClientRects().length && n.getBoundingClientRect().x >= fx - 2) || [...(w?.querySelectorAll('[data-wact="close"]') || [])].find(n => n.getClientRects().length); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
        assert.ok(x, 'the phone pane has a close button');
        await page.mouse.click(x.x, x.y);
      }
      for (let i = 0; i < 20 && await qr(); i++) await nap(300);
      await nap(700);   // (the line follows within a moment of the pane going away)
      assert.equal(await qr(), '', 'the phone steps are closed');
      await holds('pane closed'); await shot('31-phone-closed');
      const closedLine = await phoneLine(); entry.phoneClosed = closedLine;
      assert.doesNotMatch(closedLine, /on the right/, 'closed: the line no longer says "on the right"');
      assert.match(closedLine, /Scan the code in the phone steps/);
      assert.equal((await view()).state.at, 'phone', 'the step is still current');
      // Show the phone steps brings the QR back
      await page.locator('[data-cob-open="phone"]').filter({ visible: true }).last().click();
      q = ''; for (let i = 0; i < 40 && !q; i++) { await nap(500); q = await qr(); }
      assert.ok(q, 'Show the phone steps brings the QR back');
      await holds('reopened'); await shot('32-phone-reopened');
      const back = await phoneLine(); entry.phoneReopened = { line: back, qr: q };
      // wide (1100 px and up, the split): back beside the chat, so "on the right" again; narrower it covers the chat
      if (!(Number(process.env.QA_WIDTH) < 1100)) {
        assert.equal(q, 'beside'); const p = await pane();
        assert.deepEqual(p.apps, [PHONE], 'Show the phone steps puts them back beside the chat, not alone over it');
        assert.match(back, /on the right/, 'beside the chat again: "on the right" again');
      }
      assert.equal(box.runs.length, 0, 'nothing went to the AI');
    } else if (name === 'phone-signin') {
      // wizard-ux#3166: the phone steps beside the chat with no QR drawn yet (Tailscale not signed in: step 1, its Sign
      // in button): the line does not point at a code on the right
      await page.locator('[data-cob-go="phone"]').filter({ visible: true }).last().click();
      v = await until(v => v.state?.at === 'phone' && v.rows.at(-1) === 'phone', 'phone step');
      await onePane(PHONE, 'phone step, not signed in'); await nap(3000); await shot('33-phone-signin');
      const text = await page.frameLocator(`iframe[data-own-app="${PHONE}"]`).locator('body').innerText({ timeout: 15000 });
      assert.match(text, /Sign in to Tailscale/);
      v = await view();
      assert.match(v.lastBot, /Scan the code in the phone steps/, 'no QR on screen: no "on the right": ' + v.lastBot);
    } else if (name === 'walk') {
      await tap('Let\u2019s start');
      v = await until(v => v.state?.at === 'importer', 'importer step');
      await onePane('importer', 'importer step');
      const imp = () => page.frames().find(f => /\/importer\/$/.test(new URL(f.url()).pathname));
      // Hermes came in; the walk is still on Claude Code (step 2 of 3): the step stays open over several polls
      box.imports.push({ kind: 'hermes', source: 'Inbox/Hermes Agent on this Mac.zip', state: 'imported', imported_at: Date.now() / 1000 });
      await nap(12000); v = await view();
      assert.equal(v.state.steps?.importer, undefined, 'one finished import mid-walk ticks nothing');
      assert.deepEqual(v.check, ['importer:now', 'phone:todo', 'messenger:todo']);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('[data-cob-check] .cob-ch span')].filter(n => n.getClientRects().length).at(-1)?.textContent), '0 of 3 done');
      assert.equal(await page.locator('.cob-glow').count(), 0, 'no glow while the walk runs');
      await shot('20-walk-mid-import');
      // hello (the Importer's last screen with everything put off) only asks: nothing ticks, nothing moves
      await imp().evaluate(() => window.__walk('hello'));
      await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => { try { return f.contentDocument?.body?.dataset.onb; } catch (e) { return false; } }), null, { timeout: 10000 });
      await nap(1500); v = await view();
      assert.equal(v.state.at, 'importer', 'hello does not move on'); assert.equal(v.state.steps?.importer, undefined, 'hello ticks nothing');
      assert.ok(!v.rows.includes('importer.next'), 'hello taps nothing');
      assert.match(await imp().evaluate(() => document.body.dataset.onb || ''), /"live":true/, 'hello is answered');
      // the walk's done screen: the step ticks, Done, next step glows; the flow stays on the Importer
      await imp().evaluate(() => window.__walk('walk-done'));
      v = await until(v => v.state?.steps?.importer === 'done' && v.check.includes('importer:done'), 'the walk end ticks the Importer');
      assert.equal(v.state.at, 'importer', 'the flow waits for the owner');
      const glow = page.locator('[data-cob="importer.next"].cob-glow').filter({ visible: true });
      await glow.waitFor({ state: 'visible', timeout: 10000 });
      const g = await glow.evaluate(b => { const s = getComputedStyle(b); return { anim: s.animationName, shadow: s.boxShadow, border: s.borderColor }; });
      assert.equal(g.anim, 'cob-glow', 'it pulses'); assert.notEqual(g.shadow, 'none', 'it glows');
      assert.equal(await page.locator('.cob-glow').count(), 1, 'only Done, next step');
      assert.match(await imp().evaluate(() => document.body.dataset.onb || ''), /"live":true/, 'the Importer is told it is the onboarding step');
      await nap(1200); await shot('21-walk-done-glow');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const calm = await glow.evaluate(b => ({ anim: getComputedStyle(b).animationName, shadow: getComputedStyle(b).boxShadow }));
      assert.equal(calm.anim, 'none', 'reduced motion: no pulse'); assert.notEqual(calm.shadow, 'none', 'reduced motion: the still ring stays');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      // the Importer's own Continue setup: the same as tapping Done, next step
      await imp().evaluate(() => window.__walk('continue'));
      v = await until(v => v.state?.at === 'phone' && v.rows.includes('importer.next'), 'the Importer\'s Continue setup moves on to the phone step');
      await onePane(PHONE, 'phone after the Importer\'s Continue setup');
      assert.equal(await page.locator('.cob-glow').count(), 0, 'the glow ends once it moved on');
      assert.equal((await view()).state.steps.importer, 'done');
      // Finish: skimmable lines with the key words bold
      await tap('Do this later'); await until(v => v.state?.at === 'messenger', 'messages');
      await tap('Do this later'); v = await until(v => v.state?.at === 'finish' && v.buttons.length === 2, 'finish');
      await page.locator('.cob-bot[data-cob-row="finish"] .bub').filter({ visible: true }).last().waitFor({ state: 'visible', timeout: 10000 });
      const fin = await page.evaluate(() => { const b = [...document.querySelectorAll('.cob-bot[data-cob-row="finish"] .bub')].filter(n => n.getClientRects().length).at(-1); if (!b) return null; return { strong: [...b.querySelectorAll('strong')].map(s => s.textContent), br: b.querySelectorAll('br').length, ps: b.querySelectorAll('p').length, text: b.innerText }; });
      assert.ok(fin, 'the Finish line is on screen');
      assert.deepEqual(fin.strong, ['Tap the mic', 'pinned on the left', 'Sent', 'just tell me here']);
      assert.ok(fin.br + fin.ps >= 6 && !/\*\*/.test(fin.text), 'one idea per line, no raw stars: ' + JSON.stringify(fin));
      assert.match(fin.text, /Want one short tip a day for the next five days\?/);
      await nap(600); await shot('22-finish-skimmable');
      // One question per message (wizard-ux#3167): Finish asks only about tips; the invite comes after the answer
      assert.doesNotMatch(fin.text, /Ask me anything/, 'the invite is not in the Finish message');
      assert.deepEqual((await view()).buttons, ['Send me tips', 'No thanks'], 'the tips question has its own buttons');
      await tap('Send me tips');
      v = await until(v => v.state?.at === 'done' && v.rows.slice(-3).join() === 'finish.tips,tips-yes,ask', 'Send me tips: the confirmation, then the invite');
      assert.match(v.lastBot, /^Now ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom\.\u201d$/);
      assert.deepEqual(v.buttons, [], 'no buttons left');
      const asks = await page.evaluate(() => [...document.querySelectorAll('.cob-bot .bub')].filter(n => n.getClientRects().length).map(b => { const t = b.innerText; return { row: b.parentNode.dataset.cobRow, n: (t.match(/\?/g) || []).length + (/ask me anything/i.test(t) ? 1 : 0) }; }));
      assert.ok(asks.length >= 6 && asks.every(a => a.n <= 1), 'no scripted message asks more than one thing: ' + JSON.stringify(asks));
      await nap(600); await shot('23-after-tips-invite');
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
      // feedback-bg: no Feedback step; the flow installs Feedback quietly (Store path), pinned, never in the pane
      await until(() => box.installs.length === 1, 'the flow installs Feedback in the background', 15000);
      assert.equal(box.installs[0].body?.repo, 'humanitylabs-org/wizardos-feedback');
      v = await view();
      assert.equal(v.state.at, 'welcome', 'the install shows no step and moves nothing');
      assert.ok(!v.frames.some(f => f.app === 'feedback'), 'Feedback is not opened beside the chat');
      const rail = () => page.evaluate(() => [...document.querySelectorAll('.aad-vtl [data-app].is-pinned')].filter(n => n.getClientRects().length).map(n => n.dataset.app));
      let pins = []; for (let i = 0; i < 60 && !pins.includes('feedback'); i++) { await nap(500); pins = await rail(); }
      entry.pins = pins;
      assert.ok(['importer', 'messenger', 'feedback'].every(id => pins.includes(id)), 'Importer, Messages and Feedback pinned on the rail: ' + JSON.stringify(pins));
      await shot('7-feedback-pinned-welcome');
      // the three steps; no tip and no Feedback pane while a step is on
      await tap('Let\u2019s start'); await until(v => v.state?.at === 'importer', 'importer step');
      await tap('Do this later'); await until(v => v.state?.at === 'phone', 'phone step');
      await tap('Do this later'); await until(v => v.state?.at === 'messenger', 'messages step');
      await onePane('messenger', 'messages step');
      assert.equal(await page.locator('.wfr-tip').count(), 0, 'no tip during a step');
      await tap('Connected, next');
      v = await until(v => v.state?.at === 'finish' && /You\u2019re all set/.test(v.lastBot || ''), 'Connected, next on Messages goes to Finish (no Feedback step)');
      assert.match(v.lastBot, /If you hit a bug or want a feature, just tell me here\. Your feedback makes WizardOS better\./);
      const end = Date.now() + 15000; let p; while (Date.now() < end) { p = await pane(); if (!p.apps.length) break; await nap(400); }
      assert.deepEqual(p.apps, [], 'Finish closes the pane; Feedback never opens');
      // the one tip beside Feedback on the rail, once per box
      const tip = page.locator('.wfr-tip[data-tip="feedback"]');
      await tip.waitFor({ state: 'visible', timeout: 20000 });
      assert.equal((await tip.locator('span').innerText()).trim(), 'Check the status of your feedback here');
      const geo = await page.evaluate(() => { const t = document.querySelector('.wfr-tip').getBoundingClientRect(), f = document.querySelector('.aad-vtl [data-app="feedback"]').getBoundingClientRect(); return { tipX: t.x, railRight: f.right, dy: Math.abs((t.top + t.height / 2) - (f.top + f.height / 2)) }; });
      assert.ok(geo.tipX >= geo.railRight && geo.dy < 24, 'the tip sits beside Feedback on the rail: ' + JSON.stringify(geo));
      assert.ok(Object.hasOwn(box.prefs.migrations || {}, 'tip-feedback-status-v1'), 'claimed once per box before it showed');
      await nap(500); await shot('8-finish-feedback-tip');
      assert.ok(!(await view()).frames.some(f => f.app === 'feedback'), 'the tip does not open Feedback');
      await tip.locator('.wfr-ok').click();
      await nap(3500);
      assert.equal(await page.locator('.wfr-tip').count(), 0, 'Got it closes it and it does not come back');
      assert.equal(box.installs.length, 1, 'installed once');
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
      await say('later');
      v = await until(v => v.state?.at === 'finish', 'typed later on Messages, the last step: Finish');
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
