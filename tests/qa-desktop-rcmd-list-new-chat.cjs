'use strict';
// wizard-ux issue 2953 (James, 15 Dec 2026, voice): "when I'm using the right command key on the inbox screen that
// should create a new thread. Instead, it is replying to the previous thread that I created." On the AI apps desktop in
// a narrow window (one app at a time: the Mac app at ~600 px), Back / Esc from a chat shows the Inbox list over the
// page, but the Chats window behind it keeps that chat (folded to no width), so Right ⌘, Wizard for Mac's Right ⌘ / orb
// (wizard:orb) and a click on the orb all sent the take into it. Real browser, the disposable synthetic transport of
// tests/qa-thread-voice-reply.cjs (nothing reaches a box, a fake microphone records). Each case opens thread qa-t1, goes
// back to the list (or stays on the thread), starts a take one way, sends it the same way and reads the box writes:
//   - list on screen (600 Esc, 600 ‹ Inbox, 1440 Esc): one run on a NEW chat, none on qa-t1, the caption says new chat;
//   - the thread on screen (600 and 1440): one run on qa-t1, no new chat (a reply where the thread is in front).
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the baseline sends some list take into qa-t1. Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-rcmd-list-new-chat.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://rcmd-list.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'rcmd-list-new-chat-evidence');
const BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [
  { id: 'qa-t1', title: 'Tracker review', at: now - 20 * 6e4, preview: 'Here is the review.' },
  { id: 'qa-t2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview }));
const SPACES = [];
// [width, how back to the list ('' = stay on the thread), the way the take starts and is sent]
const CASES = (process.env.QA_CASES || '600:esc:rcmd,600:esc:native,600:esc:orb,600:oneback:rcmd,1440:esc:rcmd,1440:esc:native,600::rcmd,1440::rcmd').split(',').map(s => s.split(':'));
const report = { origin, web, expect: BROKEN ? 'broken' : 'fixed', cases: [] };
// owner-correction: humanitylabs-org/wizard-ux#2953 · 2026-12-15 · "when I'm using the right command key on the inbox screen that should create a new thread"
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const [width, back, way] of CASES) {
      const stem = `${width}-${back || 'thread'}-${way}${BROKEN ? '-before' : ''}`;
      const entry = { stem, errors: [], refused: [], created: [], runs: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: { width: +width, height: 900 }, serviceWorkers: 'block', permissions: ['microphone'] });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ channels, view, spaces }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          const mix = { 'wizard/desktop-chats': true, ...(channels ? { 'wizard/chat-channels': true } : {}) };
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.chats.spaces.v1': JSON.stringify(spaces),
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { channels: false, view: 'ai-apps', spaces: SPACES });
        const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: SPACES };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'POST' && p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'qa-up-' + entry.runs.length, filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } } });
            if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return r.fulfill({ json: { text: 'I am looking at the very thing', transcript: 'I am looking at the very thing' } });
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; entry.created.push(b.id); return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { const b = q.postDataJSON() || {}; entry.runs.push({ session: b.session_id, input: b.input, instructions: b.instructions }); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        await nap(1500);
        await vis('[data-sid="qa-t1"], [data-chopen="qa-t1"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread')].some(t => t.getBoundingClientRect().width > 0 && /Here is the review/.test(t.innerText)), null, { timeout: 10000 });
        await nap(800);
        if (back === 'esc') await page.keyboard.press('Escape');
        else if (back === 'oneback') await vis('.aad-oneback, [aria-label^="Back"]').click();
        await nap(1200);
        // what is on screen: the thread's text in a laid-out window, or not
        entry.threadShown = await page.evaluate(() => [...document.querySelectorAll('.ch-thread')].some(t => { const b = t.getBoundingClientRect(); return b.width > 0 && b.height > 0 && /Here is the review/.test(t.innerText); }));
        await page.screenshot({ path: path.join(out, stem + '-before-take.png') });
        const take = () => way === 'orb' ? vis('.aad-orbbtn').click() : way === 'native' ? page.evaluate(() => window.dispatchEvent(new CustomEvent('wizard:orb', { detail: { action: 'toggle' } }))) : page.keyboard.press('MetaRight');
        await take();
        await page.waitForFunction(() => document.documentElement.classList.contains('voice-on') || document.querySelector('#voicePill:not([hidden]), .voice-pill.on'), null, { timeout: 8000 }).catch(() => {});
        await nap(1800);
        entry.caption = (await page.evaluate(() => document.querySelector('#voiceText')?.innerText || '')).replace(/\s+/g, ' ');
        await page.screenshot({ path: path.join(out, stem + '-recording.png') });
        await take();
        for (let i = 0; i < 40 && !entry.runs.length; i++) await nap(300);
        await nap(1200);
        await page.screenshot({ path: path.join(out, stem + '-sent.png') });
        entry.result = { runs: entry.runs.map(r => r.session), created: entry.created, threadShown: entry.threadShown, caption: entry.caption };
        if (BROKEN) { /* the baseline is judged across the cases, below (the wide ones already started a new chat) */ }
        else if (entry.threadShown) {
          assert.deepEqual(entry.runs.map(r => r.session), ['qa-t1'], 'the thread on screen: one run, a reply in it');
          assert.deepEqual(entry.created, [], 'the thread on screen: no new chat');
        } else {
          assert.equal(entry.runs.length, 1, 'the list on screen: one run');
          assert.notEqual(entry.runs[0].session, 'qa-t1', 'the list on screen: never into the last thread');
          assert.deepEqual(entry.created, [entry.runs[0].session], 'the list on screen: a new chat is made for it');
          assert.doesNotMatch(entry.caption, /Tracker review/, 'the caption never names the thread behind the list');
        }
        assert.ok(back ? !entry.threadShown : entry.threadShown, back ? 'went back: the list is on screen, not the thread' : 'the thread is on screen');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  if (BROKEN) { const landed = report.cases.some(c => c.pass && !c.threadShown && c.runs.some(r => r.session === 'qa-t1')); console.log('baseline: a take from the list lands in the last thread:', landed); if (!landed) process.exitCode = 1; }
  console.log(JSON.stringify({ expect: report.expect, cases: report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, result: c.result, errors: c.errors, refused: c.refused.filter(x => x.reason === 'unexpected-write'), failure: c.failure && String(c.failure).split('\n').slice(0, 2).join(' | ') })) }, null, 1));
  if (failed.length || report.cases.length !== CASES.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
