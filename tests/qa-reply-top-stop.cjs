'use strict';
// wizard-ux issue 2479 in a real browser: a reply arriving in the thread he has open, while he sits at the bottom, is
// followed only until its first line reaches the top of the visible band (under the header). The rest grows below and
// nothing moves until he scrolls. Cases: a long reply streamed a few words per frame, a long reply landing all at once
// (one frame, Philosopher style), and a short reply (fully visible, view at the end as before). A main (Archimedes)
// thread and a routed agent (Claude) thread; phone 412x915 (browser and the APK's WizardOS-DocScroll document scroll)
// and desktop 1440x900 (Classic and AI apps). Synthetic transport only (EventSource is faked).
// QA_WEB=<main>/web QA_EXPECT=broken runs the baseline; QA_OUT=<dir> keeps the screenshots; QA_CASES / QA_SKINS /
// QA_KINDS (stream,once,short) narrow it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-activity.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-top-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SPACES = [{ id: 'launch', name: 'WizardOS Chats', agent: 'hermes', threads: ['qa-w1'], createdAt: iso(now - 9e8) }];
const AGENTS = [
  { id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
];
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: s.preview || 'Done.', ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) });
const ROWS = [
  { id: 'qa-w1', title: 'Long essay', status: 'running', at: now - 60e3, preview: 'Writing…' },
  { id: 'qa-g1', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(shape);
const CLAUDE = [{ id: 'qa-c1', title: 'Long outline', status: 'running', at: now - 50e3, preview: 'Writing…' }].map(shape);
const para = (n, w) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything.`).join('\n\n');
const HISTORY = [];
if (process.env.QA_FRESH !== '1') for (let i = 0; i < 3; i++) HISTORY.push({ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: now / 1000 - 9000 + i * 600 }, { role: 'assistant', content: para(3, 'Earlier'), timestamp: now / 1000 - 8990 + i * 600 });
HISTORY.push({ role: 'user', content: 'Write me the whole long plan, please.', timestamp: now / 1000 - 60 });
const cases = (process.env.QA_CASES || 'phone,phone-doc,classic,ai-apps').split(','), skins = (process.env.QA_SKINS || 'nebula,grove').split(',');
const sids = (process.env.QA_THREADS || 'qa-w1,qa-c1').split(','), kinds = (process.env.QA_KINDS || 'stream,once,short').split(',');
const expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of skins) for (const sid of sids) for (const kind of kinds) {
      let answer = ''; // the finished reply the transcript read returns once the run completes
      const phone = shell.startsWith('phone'), ai = shell === 'ai-apps', stem = `${shell}-${skin}-${sid === 'qa-w1' ? 'main' : 'routed'}-${kind}`, entry = { stem, kind, errors: [] }; report.push(entry);
      const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' + (shell === 'phone-doc' ? ' WizardOS-DocScroll' : '');
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: ua } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true };
        await context.addInitScript(({ shell, skin, mix, spaces, ai, sid }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': ai ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
          // The run stream, driven by the test: __qaPush(text) sends one numbered message.delta frame to every open read.
          const open = window.__qaES = [];
          let seq = 0;
          window.EventSource = class { constructor(url) { this.url = url; this.on = {}; open.push(this); setTimeout(() => this.onopen?.(), 0); }
            addEventListener(n, f) { (this.on[n] ||= []).push(f); } removeEventListener() {} close() { this.closed = true; } };
          window.__qaPush = (delta, event = 'message.delta') => { const data = JSON.stringify({ event, delta, seq: ++seq, session_id: sid, run_id: 'run-' + sid });
            for (const s of open) if (!s.closed) s.onmessage?.({ data, type: 'message', lastEventId: String(seq) }); };
        }, { shell, skin, mix, spaces: SPACES, ai, sid });
        const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: structuredClone(SPACES) };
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
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          const run = /^\/wizard\/hermes\/v1\/runs\/run-(qa-[wc]1)$/.exec(p);
          if (run) return r.fulfill({ json: { run_id: 'run-' + run[1], session_id: run[1], status: answer ? 'completed' : 'running' } });
          const done = x => answer && x.id === sid ? { ...x, status: 'completed', wizard_run_id: undefined, wizard_assigned_at: undefined } : x; // the run finished
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: (u.searchParams.get('agent') === 'claude' ? CLAUDE : u.searchParams.get('agent') ? [] : ROWS).map(done), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = [...ROWS, ...CLAUDE].find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: ['qa-w1', 'qa-c1'].includes(s.id) ? [...HISTORY, ...(answer ? [{ role: 'assistant', content: answer, timestamp: Date.now() / 1000 }] : [])] : [{ role: 'user', content: 'Ask', timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: done(s) } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message)); if (process.env.QA_DEBUG) page.on('console', m => console.log('PAGE', m.text()));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        if (ai) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        await page.waitForFunction(() => true, null, { timeout: 15000 });
        if (!ai) await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        // A thread whose run is working sits under Sent (the Inbox holds replies waiting for him). AI apps: the same
        // chats list, partly under the Apps rail, so the taps go to the elements themselves.
        const tapText = t => page.evaluate(t => [...document.querySelectorAll('button, [role=tab], a')].find(b => b.textContent.trim() === t && b.getClientRects().length)?.click(), t);
        if (!await vis(`[data-chopen="${sid}"]`).count()) await tapText('Sent');
        await page.waitForFunction(sid => [...document.querySelectorAll(`[data-chopen="${sid}"]`)].some(n => n.getClientRects().length), sid, { timeout: 15000 });
        await page.evaluate(sid => [...document.querySelectorAll(`[data-chopen="${sid}"]`)].find(n => n.getClientRects().length).click(), sid);
        await page.waitForFunction(sid => window.__qaES.some(s => !s.closed && s.url.includes('run-' + sid) && (sid === 'qa-w1' || s.url.includes('agent=claude'))), sid, { timeout: 15000 });
        // The thread on screen: its scroller (box or document), the header bottom, and the streaming bubble.
        const probe = () => page.evaluate(() => {
          const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.querySelector('[data-morph-key]'));
          const doc = !!nb.closest('.wos-doc-thread') || (document.scrollingElement.scrollHeight > innerHeight + 4 && nb.scrollHeight <= nb.clientHeight + 1);
          const sc = doc ? document.scrollingElement : nb, live = nb.querySelector('[data-streaming]') || [...nb.querySelectorAll('.msg.a')].pop();
          const paras = live ? [...live.querySelectorAll('p')] : [];
          const top = doc ? nb.closest('.ch-thread').querySelector('.ch-head').getBoundingClientRect().bottom : nb.getBoundingClientRect().top;
          const bottom = doc ? innerHeight : nb.getBoundingClientRect().bottom;
          const eye = paras.find(p => p.getBoundingClientRect().top >= top + 20);
          const latest = [...document.querySelectorAll('[data-chlatest]')].find(b => b.closest('[data-chats]')?.contains(nb));
          return { doc, scrollTop: Math.round(sc.scrollTop), gap: Math.round(sc.scrollHeight - sc.scrollTop - sc.clientHeight), paras: paras.length,
            eye: eye ? eye.textContent.slice(0, 14) : '', eyeTop: eye ? Math.round(eye.getBoundingClientRect().top) : null, latest: latest ? !latest.hidden : null, top: Math.round(top), bottom: Math.round(bottom),
            liveTop: live ? Math.round((live.closest('.msg') || live).getBoundingClientRect().top) : null, streaming: !!nb.querySelector('[data-streaming]'), steps: nb.querySelectorAll('.steps').length };
        });
        // He is at the bottom of the open thread (his message, the agent working). The reply arrives.
        const line = i => `Paragraph ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything at all.`;
        let text = 'Here is the plan.';
        await page.evaluate(t => __qaPush(t), text);
        await page.waitForFunction(() => document.querySelector('[data-streaming]'), null, { timeout: 15000 });
        await nap(3500); // past the opening settle
        entry.start = await probe();
        const more = kind === 'short' ? ' It is short.' : Array.from({ length: 40 }, (_, i) => '\n\n' + line(i)).join('');
        text += more;
        if (kind === 'stream') for (let i = 0; i < 40; i++) { for (const w of ('\n\n' + line(i)).split(/(?= )/)) { await page.evaluate(t => __qaPush(t), w); await nap(8); } }
        else await page.evaluate(t => __qaPush(t), more);
        await nap(900);
        entry.end = await probe();
        await page.screenshot({ path: path.join(out, `${stem}.png`) });
        // A layout-only change afterwards (keyboard, rotation) does not move him either.
        await page.setViewportSize(phone ? { width: 412, height: 880 } : { width: 1440, height: 860 }); await nap(800);
        entry.resize = await probe();
        // The run finishes: the working row above the reply goes and the saved reply replaces the stream (tester, first
        // try of the fix: the reply then jumped 36 px up under the header).
        answer = text; for (let i = 0; i < 6; i++) { await page.evaluate(() => window.WizLive?.refresh?.()); await nap(400); } await nap(1500);
        entry.done = await probe();
        const e = entry.end, off = e.liveTop - e.top;
        if (kind === 'short') entry.ok = e.gap < 80 && off >= -1;
        else entry.ok = e.gap > 200 && off >= 0 && off <= 40 && Math.abs(entry.resize.liveTop - e.liveTop) <= 2 && entry.done.liveTop - entry.done.top >= 0 && entry.done.liveTop - entry.done.top <= 40;
        if (kind === 'short') entry.ok = entry.ok && entry.done.gap < 80;
        if (!expectBroken) assert.ok(entry.ok, `${stem}: ${kind === 'short' ? 'a short reply should show in full at the end' : "the reply's first line should stop 0-40 px under the band top"}: ${JSON.stringify(entry.end)} resize ${JSON.stringify(entry.resize)} done ${JSON.stringify(entry.done)}`);
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.some(e => !e.ok), 'baseline: expected the long reply to run to its end');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'BROKEN', 'end', JSON.stringify(e.end), 'resize', JSON.stringify(e.resize), 'done', JSON.stringify(e.done));
  }
})().catch(e => { console.error(e); process.exit(1); });
