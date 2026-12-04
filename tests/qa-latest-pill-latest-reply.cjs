'use strict';
// wizard-ux issue 2444 in a real browser: ↓ Latest shows only while the start of the newest message is still below
// what the reader sees. James (4 Dec 2026): "This shouldn't appear when I am reading the latest post in the middle of
// it. It only appears if I am reading an older post. So it stops at the start of the latest."
// A thread whose latest reply is taller than the screen, a main (Archimedes) and a routed (Claude) thread; phone 412x892
// in box scrolling and in the APK's WizardOS-DocScroll document scrolling, and desktop 1440x900 (Classic and AI apps).
// Each case: (1) an older message on screen, the latest reply's start below → shown; (2) the latest reply's start on
// screen → hidden; (3) mid-way through the tall latest reply → hidden; (4) a new reply lands below while he reads
// mid-latest → shown, and he is not moved; (5) tapping ↓ Latest jumps to the end.
// Synthetic transport only; writes are answered in memory. QA_WEB=<main>/web QA_EXPECT=broken runs the baseline;
// QA_OUT=<dir> keeps the screenshots; QA_CASES / QA_SKINS / QA_THREADS narrow it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://latest-pill.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'latest-pill-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SPACES = [{ id: 'launch', name: 'WizardOS Chats', agent: 'hermes', threads: ['qa-l1'], createdAt: iso(now - 9e8) }];
const AGENTS = [
  { id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
];
const para = (n, w) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything at all.`).join('\n\n');
const base = [];
for (let i = 0; i < 3; i++) base.push({ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: now / 1000 - 9000 + i * 600 }, { role: 'assistant', content: para(6, 'Earlier ' + (i + 1)), timestamp: now / 1000 - 8990 + i * 600 });
base.push({ role: 'user', content: 'Write me the whole long plan, please.', timestamp: now / 1000 - 900 }, { role: 'assistant', content: para(60, 'Plan'), timestamp: now / 1000 - 880 });
const cases = (process.env.QA_CASES || 'phone,phone-doc,classic,ai-apps').split(','), skins = (process.env.QA_SKINS || 'nebula').split(',');
const sids = (process.env.QA_THREADS || 'qa-l1,qa-c1').split(',');
const expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of skins) for (const sid of sids) {
      const phone = shell.startsWith('phone'), ai = shell === 'ai-apps', stem = `${shell}-${skin}-${sid === 'qa-l1' ? 'main' : 'routed'}`, entry = { stem, errors: [] }; report.push(entry);
      const hist = structuredClone(base); let at = now - 880e3;
      const shape = (id, title) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: at / 1000,
        message_count: hist.length, messageCount: hist.length, archived: false, preview: 'Plan 30' });
      const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' + (shell === 'phone-doc' ? ' WizardOS-DocScroll' : '');
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 892 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: ua } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true };
        await context.addInitScript(({ shell, skin, mix, spaces, ai }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell.startsWith('phone') ? 'phone' : 'desktop', 'wos.desktop-view.v1': ai ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
          window.EventSource = class { constructor() { this.on = {}; } addEventListener() {} removeEventListener() {} close() {} };
        }, { shell, skin, mix, spaces: SPACES, ai });
        const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: structuredClone(SPACES) };
        const rows = agent => agent === 'claude' ? (sid === 'qa-c1' ? [shape('qa-c1', 'Long outline')] : []) : agent ? [] : (sid === 'qa-l1' ? [shape('qa-l1', 'Long plan')] : []);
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows(u.searchParams.get('agent')), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { if (decodeURIComponent(m[1]) !== sid) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: hist } : { session: shape(sid, 'Long plan') } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        if (ai) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        if (!ai) await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const row = `[data-chopen="${sid}"]`;
        if (ai) { await page.mouse.move(900, 450); await nap(400); } // the Apps rail flyout closes when the pointer leaves it
        await (ai ? page.getByText(sid === 'qa-l1' ? 'Long plan' : 'Long outline', { exact: true }).filter({ visible: true }).first() : vis(row)).click({ timeout: 10000 }).catch(async e => { await page.screenshot({ path: path.join(out, `${stem}-no-row.png`) }); throw e; });
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length && n.querySelectorAll('.msg.a').length >= 4), null, { timeout: 15000 });
        await nap(3600); // the opening settle (chat-power.js SETTLE_MS) has ended
        // The thread on screen: its scroller (box or document), the visible band (under the header, above the composer),
        // where the newest message starts, and ↓ Latest.
        const probe = () => page.evaluate(() => {
          const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.querySelector('[data-morph-key]'));
          const doc = !!nb.closest('.wos-doc-thread') || (document.scrollingElement.scrollHeight > innerHeight + 4 && nb.scrollHeight <= nb.clientHeight + 1);
          const sc = doc ? document.scrollingElement : nb, th = nb.closest('.ch-thread');
          const top = Math.max(doc ? 0 : nb.getBoundingClientRect().top, th.querySelector('.ch-head').getBoundingClientRect().bottom);
          let bottom = doc ? innerHeight : nb.getBoundingClientRect().bottom;
          const comp = th.querySelector('.ch-compose')?.getBoundingClientRect(); if (doc && comp?.height) bottom = Math.min(bottom, comp.top);
          const msgs = [...nb.querySelectorAll('.msg.a, .msg.u')].filter(m => m.getClientRects().length), last = msgs.at(-1);
          const latest = [...document.querySelectorAll('[data-chlatest]')].find(b => b.closest('[data-chats]')?.contains(nb));
          return { doc, msgs: msgs.length, scrollTop: Math.round(sc.scrollTop), gap: Math.round(sc.scrollHeight - sc.scrollTop - sc.clientHeight), top: Math.round(top), bottom: Math.round(bottom),
            lastTop: Math.round(last.getBoundingClientRect().top), lastText: last.textContent.trim().slice(0, 16), shown: latest ? !latest.hidden && latest.getClientRects().length > 0 : null };
        });
        // Scroll so the newest message's start sits at band.top + y (a person's scroll; the page fires its scroll event).
        const scrollTo = async y => {
          await page.evaluate(y => {
            const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.querySelector('[data-morph-key]'));
            const doc = !!nb.closest('.wos-doc-thread') || (document.scrollingElement.scrollHeight > innerHeight + 4 && nb.scrollHeight <= nb.clientHeight + 1);
            const sc = doc ? document.scrollingElement : nb, th = nb.closest('.ch-thread');
            const top = Math.max(doc ? 0 : nb.getBoundingClientRect().top, th.querySelector('.ch-head').getBoundingClientRect().bottom);
            const msgs = [...nb.querySelectorAll('.msg.a, .msg.u')].filter(m => m.getClientRects().length);
            sc.scrollTop += msgs.at(-1).getBoundingClientRect().top - (top + y);
          }, y);
          await nap(700);
          return probe();
        };
        const p0 = await probe(), band = p0.bottom - p0.top;
        entry.older = await scrollTo(band + 250);          // (1) an older message fills the screen, latest starts below
        await page.screenshot({ path: path.join(out, `${stem}-1-older.png`) });
        entry.start = await scrollTo(Math.round(band / 2)); // (2) the latest reply's start in the middle of the screen
        entry.mid = await scrollTo(-1200);                  // (3) mid-way through the tall latest reply
        await page.screenshot({ path: path.join(out, `${stem}-3-mid-latest.png`) });
        // (4) a new reply lands below while he reads mid-latest
        at = now - 5e3;
        hist.push({ role: 'user', content: 'And the budget?', timestamp: now / 1000 - 30 }, { role: 'assistant', content: para(4, 'Budget'), timestamp: now / 1000 - 5 });
        const before = entry.mid;
        for (let i = 0; i < 12; i++) { await page.evaluate(() => window.WizLive.refresh()).catch(() => {}); await nap(500); if ((await probe()).msgs > before.msgs) break; }
        await nap(700);
        entry.newReply = await probe();
        await page.screenshot({ path: path.join(out, `${stem}-4-new-reply.png`) });
        // (5) ↓ Latest jumps to the end
        if (entry.newReply.shown) { await vis('[data-chlatest]').click(); await nap(900); }
        entry.jump = await probe();
        const ok = {
          older: entry.older.lastTop >= entry.older.bottom && entry.older.shown === true,
          start: entry.start.lastTop > entry.start.top && entry.start.lastTop < entry.start.bottom && entry.start.shown === false,
          mid: entry.mid.lastTop < entry.mid.top && entry.mid.gap > 400 && entry.mid.shown === false,
          newReply: entry.newReply.msgs > before.msgs && Math.abs(entry.newReply.scrollTop - before.scrollTop) <= 2 && entry.newReply.shown === true,
          jump: entry.jump.gap < 80 && entry.jump.shown === false,
        };
        entry.checks = ok; entry.ok = Object.values(ok).every(Boolean);
        if (!expectBroken) for (const [k, v] of Object.entries(ok)) assert.ok(v, `${stem}: ${k} failed: ${JSON.stringify(entry)}`);
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.some(e => !e.ok), 'baseline: expected ↓ Latest inside the latest reply in at least one case');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'BROKEN', JSON.stringify(e.checks), '\n  older', JSON.stringify(e.older), '\n  start', JSON.stringify(e.start), '\n  mid', JSON.stringify(e.mid), '\n  new', JSON.stringify(e.newReply), '\n  jump', JSON.stringify(e.jump));
  }
})().catch(e => { console.error(e); process.exit(1); });
