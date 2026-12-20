'use strict';
// wizard-ux issue 3178 in a real browser: dragging a text selection past the top or bottom of a Chats thread scrolls
// the thread and keeps extending the selection, instead of losing it. Real shell (index.html?phone, the APK's
// WizardOS-DocScroll document scroll, desktop Classic wide and narrow, AI apps), one finished thread with a reply far
// longer than the screen. Phone: a long-press on a word (headless Chromium never selects on a hold itself, so this is
// the shell's own long-press drag), the finger dragged to the thread's bottom (or top) edge and held there, lifted;
// desktop: a mouse drag held past the thread's bottom edge. Checks: the thread scrolled, the selection reaches words
// that were off screen, the pressed word stays in it, the selection survives the lift and the menu shows for it, and
// Copy gives the whole text. QA_WEB=<main>/web QA_EXPECT=broken runs the baseline; QA_OUT keeps screenshots;
// QA_CASES / QA_DIRS narrow it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://select-edge.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SPACES = [{ id: 'launch', name: 'WizardOS Chats', agent: 'hermes', threads: ['qa-l1'], createdAt: iso(now - 9e8) }];
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 4, messageCount: 4, archived: false, preview: 'Done.' });
const ROWS = [{ id: 'qa-l1', title: 'Long plan', at: now - 60e3 }].map(shape);
const para = (n, w) => Array.from({ length: n }, (_, i) => `${w}${i + 1} the launch needs a date, a venue and a short list of people to invite before we can print anything.`).join('\n\n');
// Two replies: a short one, then one far longer than any screen. Each paragraph starts with a marker word (Early3,
// Long17) so the selected text says how far it reached.
const HISTORY = [
  { role: 'user', content: 'Give me a short note first.', timestamp: now / 1000 - 900 },
  { role: 'assistant', content: para(4, 'Early'), timestamp: now / 1000 - 890 },
  { role: 'user', content: 'Now write me the whole long plan, please.', timestamp: now / 1000 - 600 },
  { role: 'assistant', content: para(40, 'Long'), timestamp: now / 1000 - 590 },
];
const CASES = {
  phone: { phone: true, vp: { width: 412, height: 915 } },
  'phone-doc': { phone: true, doc: true, vp: { width: 412, height: 915 } },
  classic: { vp: { width: 1440, height: 900 } },
  narrow: { vp: { width: 900, height: 800 } },
  'ai-apps': { ai: true, vp: { width: 1440, height: 900 } },
};
const cases = (process.env.QA_CASES || Object.keys(CASES).join(',')).split(',');
const dirs = (process.env.QA_DIRS || 'down,up,across,handle').split(',');
const expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const name of cases) for (const dir of dirs) {
      if (dir === 'handle' && !CASES[name].phone) continue; // Chrome's handles: phones only
      const C = CASES[name], phone = !!C.phone, stem = `${name}-${dir}`, entry = { stem, errors: [] }; report.push(entry);
      const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' + (C.doc ? ' WizardOS-DocScroll' : '');
      const context = await browser.newContext({ viewport: C.vp, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: ua, deviceScaleFactor: 2 } : {}) });
      try {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone, skin, spaces, ai }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': ai ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
          // The phone app's bridge: the selection menu is the shell's own only where the app says so.
          if (phone) { window.__tell = []; window.WizardOSNative = { selection: s => window.__tell.push(s) }; }
        }, { phone, skin: 'nebula', spaces: SPACES, ai: !!C.ai });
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') ? [] : ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: HISTORY } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        if (C.ai) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        if (!C.ai) await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const tapText = t => page.evaluate(t => [...document.querySelectorAll('button, [role=tab], a')].find(b => b.textContent.trim() === t && b.getClientRects().length)?.click(), t);
        const shown = () => page.evaluate(() => [...document.querySelectorAll('[data-chopen="qa-l1"]')].some(n => n.getClientRects().length));
        for (const t of ['Inbox', 'Sent', 'All']) { if (await shown()) break; await tapText(t); await nap(400); }
        await page.waitForFunction(() => [...document.querySelectorAll('[data-chopen="qa-l1"]')].some(n => n.getClientRects().length), null, { timeout: 15000 });
        await page.evaluate(() => [...document.querySelectorAll('[data-chopen="qa-l1"]')].find(n => n.getClientRects().length).click());
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .bub p')].some(p => /^Long40 /.test(p.textContent) && p.getClientRects().length), null, { timeout: 15000 });
        await nap(1500);
        // The thread on screen: its scroller (box or document) and the band between its header and composer.
        const probe = () => page.evaluate(() => {
          const nb = [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length && n.querySelector('.bub'));
          const doc = nb.scrollHeight <= nb.clientHeight + 1;
          const sc = doc ? document.scrollingElement : nb, th = nb.closest('.ch-thread');
          const head = th?.querySelector('.ch-head')?.getBoundingClientRect(), comp = th?.querySelector('.ch-compose')?.getBoundingClientRect();
          const box = nb.getBoundingClientRect();
          const top = Math.max(doc ? 0 : box.top, head && head.height ? head.bottom : 0);
          const bottom = Math.min(doc ? innerHeight : box.bottom, comp && comp.height && comp.top > top ? comp.top : innerHeight);
          const s = getSelection(), text = s && !s.isCollapsed ? String(s) : '';
          const marks = [...text.matchAll(/\b(Early|Long)(\d+)\b/g)].map(m => m[1] + m[2]);
          return { doc, scrollTop: Math.round(sc.scrollTop), max: Math.round(sc.scrollHeight - sc.clientHeight), top: Math.round(top), bottom: Math.round(bottom), len: text.length, tail: text.slice(-60), first: marks[0] || '', last: marks.at(-1) || '', menu: window.WosSelMenu?.state || null };
        });
        // A word's centre in the paragraph that starts with `mark` (its nth word), scrolled into the band first.
        const wordIn = (mark, nth) => page.evaluate(([mark, nth]) => {
          const p = [...document.querySelectorAll('.ch-msgs .bub p')].find(p => p.textContent.startsWith(mark + ' ') && p.getClientRects().length);
          const n = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode(), ws = [...n.data.matchAll(/\S+/g)], m = ws[nth];
          const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const q = r.getBoundingClientRect();
          return { x: q.left + q.width / 2, y: q.top + q.height / 2, word: m[0] };
        }, [mark, nth]);
        const scrollTo = mark => page.evaluate(mark => {
          const p = [...document.querySelectorAll('.ch-msgs .bub p')].find(p => p.textContent.startsWith(mark + ' ') && p.getClientRects().length);
          p.scrollIntoView({ block: 'center' });
        }, mark);
        await page.evaluate(() => getSelection().removeAllRanges());
        // down: from Long5 to the bottom edge; up: from Long30 to the top edge; across: from Early2 (the short reply)
        // down into the long one.
        const startMark = dir === 'up' ? 'Long30' : dir === 'across' ? 'Early2' : 'Long5';
        await scrollTo(startMark); await nap(500);
        const st = await probe(), w = await wordIn(startMark, 3);
        entry.start = st;
        const edgeY = dir === 'up' ? st.top + 6 : st.bottom - 6;
        const pastY = dir === 'up' ? Math.max(1, st.top - 30) : Math.min(C.vp.height - 2, st.bottom + 30);
        if (dir === 'handle') {
          // Chrome's end handle dragged onto the composer and held (the phone app): its touches reach no page, so
          // SelectionWebView tells the page (handleEdge) and asks it each frame (handleTick); here those calls are made
          // the way the app makes them, with the selection's end put where Chrome puts it under the finger.
          entry.held = await page.evaluate(([x, y, ey, py]) => {
            const s = getSelection(), a = document.caretRangeFromPoint(x, y), r = document.createRange();
            r.setStart(a.startContainer, a.startOffset); r.setEnd(a.startContainer, a.startOffset + 4); s.removeAllRanges(); s.addRange(r);
            WosSelMenu.handleEdge(1);
            const past = document.caretRangeFromPoint(x, py), on = past && !past.startContainer.parentElement?.closest('input, textarea') ? past : document.caretRangeFromPoint(x, ey);
            s.extend(on.startContainer, on.startOffset);
            return String(s).length;
          }, [w.x - 4, w.y, st.bottom - 6, Math.min(C.vp.height - 2, st.bottom + 30)]);
          for (let i = 0; i < 150; i++) { await page.evaluate(() => WosSelMenu.handleTick()); await nap(16); }
          entry.during = await probe();
          await page.evaluate(() => WosSelMenu.handleEdge(0)); await nap(900);
        } else if (phone) {
          const cdp = await context.newCDPSession(page), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: p.x, y: p.y, id: 1 })) });
          await touch('touchStart', [w]); await nap(900);
          entry.held = (await probe()).len;
          const steps = 24;
          for (let i = 1; i <= steps; i++) { await touch('touchMove', [{ x: w.x + 20, y: w.y + (edgeY - w.y) * i / steps }]); await nap(16); }
          for (let i = 0; i < 90; i++) { await touch('touchMove', [{ x: w.x + 20 + (i % 2), y: edgeY }]); await nap(25); } // held at the edge, ~2.5 s
          entry.during = await probe();
          await touch('touchEnd', []); await nap(900);
        } else {
          await page.mouse.move(w.x, w.y); await page.mouse.down();
          for (let i = 1; i <= 20; i++) { await page.mouse.move(w.x + 20, w.y + (pastY - w.y) * i / 20); await nap(16); }
          for (let i = 0; i < 60; i++) { await page.mouse.move(w.x + 20 + (i % 2), pastY); await nap(40); } // held past the edge
          entry.during = await probe();
          await page.mouse.up(); await nap(900);
        }
        entry.after = await probe();
        entry.word = w.word;
        if (out) await page.screenshot({ path: path.join(out, `${stem}.png`) });
        const a = entry.after, moved = dir === 'up' ? a.scrollTop < st.scrollTop - 150 : a.scrollTop > st.scrollTop + 150;
        const num = m => /^Long\d+$/.test(m) ? Number(m.slice(4)) : /^Early/.test(m) ? 0 : NaN;
        // up: from Long30 back at least six paragraphs, and the selection still ends at Long30 (nothing past it);
        // down: on past Long10 and still starting at Long5's paragraph; across: from the short reply into the long one.
        const reach = dir === 'handle' ? num(a.last) >= 10 && a.first === 'Long6' && !/Message|Archimedes|Long plan/.test(a.tail) : dir === 'up' ? num(a.first) <= 24 && a.last === 'Long30' : dir === 'across' ? /^Early/.test(a.first) && num(a.last) >= 3 : num(a.last) >= 10 && a.first === 'Long6';
        // Copy: the menu's text is the whole selection.
        entry.copy = a.menu?.text?.length || 0;
        entry.checks = { moved, reach, kept: a.len > 200, menu: !!a.menu?.open && entry.copy >= a.len - 8 };
        entry.ok = Object.values(entry.checks).every(Boolean);
        if (!expectBroken) assert.ok(entry.ok, `${stem}: ${JSON.stringify(entry)}`);
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.some(e => !e.ok), 'baseline: expected a drag past the edge to lose or stop the selection');
  } finally {
    await browser.close();
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'BROKEN', JSON.stringify(e.checks), 'start', JSON.stringify({ st: e.start?.scrollTop, top: e.start?.top, bottom: e.start?.bottom, doc: e.start?.doc }), '\n  during', JSON.stringify({ ...(e.during || {}), menu: undefined }), '\n  after', JSON.stringify({ ...(e.after || {}), menu: e.after?.menu && { open: e.after.menu.open, n: e.after.menu.text?.length } }));
  }
})().catch(e => { console.error(e); process.exit(1); });
