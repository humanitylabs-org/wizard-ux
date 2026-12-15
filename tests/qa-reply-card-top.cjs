'use strict';
// wizard-ux issue 2927 in a real browser (on for everyone): a reply's link card sits just under the chat's header at
// the chat's right edge in Classic and AI apps, light (obsidian-light) and dark (nebula). Hover and keyboard focus
// show the preview right under the card, right-aligned, no wider than it, above the composer, with the pointer
// centred on the card; nothing moves (column, scroll). A short window (1440x360) and a narrow one (AI apps at 760 px)
// show no preview, never one to the left; Open and × still work. Phone: no card. QA_CASES=<stem,...>, QA_OUT=<dir>
// keeps the shots (QA_SHOTS=1 adds 412 px crops).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://reply-card-top.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-card-top-evidence');
fs.mkdirSync(out, { recursive: true });
const SHOTS = process.env.QA_SHOTS === '1';
const ALL = [
  { stem: 'classic-dark', view: 'classic', skin: 'nebula', w: 1440, h: 900 },
  { stem: 'classic-light', view: 'classic', skin: 'obsidian-light', w: 1440, h: 900 },
  { stem: 'ai-apps-dark', view: 'ai-apps', skin: 'nebula', w: 1440, h: 900 },
  { stem: 'ai-apps-light', view: 'ai-apps', skin: 'obsidian-light', w: 1440, h: 900 },
  { stem: 'ai-apps-short', view: 'ai-apps', skin: 'nebula', w: 1440, h: 360, none: true },
  { stem: 'classic-short', view: 'classic', skin: 'nebula', w: 1440, h: 400, none: true },
  { stem: 'ai-apps-narrow', view: 'ai-apps', skin: 'nebula', w: 760, h: 900, none: true, narrow: true },
  { stem: 'phone', view: 'phone', skin: 'nebula', w: 412, h: 915, narrow: true },
];
const CASES = process.env.QA_CASES ? ALL.filter(c => process.env.QA_CASES.split(',').includes(c.stem)) : ALL;
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
const PAGE = n => `<!doctype html><title>${n}</title><body style="font:20px system-ui;margin:32px;background:#fff;color:#111"><h1>${n}</h1><p>Revenue up 4%. Three items need a look.</p></body>`;
const report = [];
(async () => {
  const browser = await chromium.launch();
  try {
    for (const cs of CASES) {
      const { view, stem } = cs, phone = view === 'phone', entry = { stem, errors: [] }; report.push(entry);
      const now = Date.now();
      // wizard-ux issue 2946: long right-aligned owner messages and a wide reply (table, code) around the preview's height
      const LONG = 'Please pull together everything from this week, including the numbers from the shop, the two supplier emails, the notes from Tuesday and anything still waiting on me, and keep it short enough to read on the train.';
      const WIDE = 'Here is what came in:\n\n| Day | Orders | Revenue | Returns | Note |\n|---|---|---|---|---|\n| Monday | 41 | 1,240 | 2 | quiet start to the week |\n| Tuesday | 57 | 1,810 | 1 | supplier call moved |\n\n```\nweekly-total orders=98 revenue=3050 returns=3 suppliers=2 waiting=1 shipped=95 pending=3\n```';
      const msgs = [{ role: 'user', content: LONG, timestamp: now / 1000 - 480 },
        { role: 'assistant', content: WIDE, timestamp: now / 1000 - 470 },
        { role: 'user', content: LONG + ' Thanks!', timestamp: now / 1000 - 460 },
        { role: 'assistant', content: WIDE, timestamp: now / 1000 - 450 },
        { role: 'user', content: 'Make the weekly report. ' + LONG, timestamp: now / 1000 - 400 },
        { role: 'assistant', content: `Here is the weekly report, ready to read: [Weekly report](${origin}/reports/weekly/index.html).`, timestamp: now / 1000 - 390 }];
      const row = { id: 'qa-a', title: 'Weekly report', runtime: 'direct', status: 'completed', updated_at: iso(now - 4e5), updatedAt: iso(now - 4e5), last_active: now / 1000 - 390, message_count: 2, messageCount: 2, archived: false, preview: 'Here is the weekly report' };
      const other = { ...row, id: 'qa-b', title: 'Groceries', preview: 'Milk and eggs', updated_at: iso(now - 9e5), updatedAt: iso(now - 9e5), last_active: now / 1000 - 900 };
      const context = await browser.newContext({ viewport: { width: cs.w, height: cs.h }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ view, phone, skin }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', ...(phone ? {} : { 'wos.desktop-view.v1': view }), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
        }, { view, phone, skin: cs.skin });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? { migrations: { 'launcher-seed-v1': true } } : { ok: true } });
          if (p === '/reports/weekly/index.html') return r.fulfill({ contentType: 'text/html', body: PAGE('Weekly report') });
          if (p === '/reports/budget/index.html') return r.fulfill({ contentType: 'text/html', body: PAGE('Budget') });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { version: 1, threads: {} } } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: {} });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row, other], has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = [row, other].find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: s === row ? msgs : [{ role: 'user', content: 'List', timestamp: now / 1000 - 950 }, { role: 'assistant', content: 'Milk and eggs.', timestamp: now / 1000 - 900 }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const openThread = async id => {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList?.(), phone); await nap(500);
          await vis(`[data-chopen="${id}"]`).click();
        };
        const frames = () => page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => f.getClientRects().length && !f.closest('.wos-link-peek')).map(f => f.getAttribute('src')).filter(s => /reports\//.test(s || '')));
        // the card, its preview and pointer, and the chat it belongs to (header, transcript, composer), in px
        const geo = () => page.evaluate(() => {
          const R = x => { const b = x.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
          const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a'));
          const c = document.querySelector('.wos-link-peek'), pv = c?.querySelector('.lpk-pv'), comp = m?.parentElement.querySelector('.ch-compose');
          const head = m?.parentElement.querySelector('.ch-head');
          const ptr = c && getComputedStyle(c, '::after'), edge = c && getComputedStyle(c, '::before');
          const pvShown = !!(pv && pv.getClientRects().length && getComputedStyle(pv).visibility === 'visible' && +getComputedStyle(pv).opacity > 0.5);
          return { msgs: m && R(m), scroll: m && Math.round(m.scrollTop), head: head && head.getClientRects().length ? R(head) : null, compose: comp && R(comp),
            card: c && c.getClientRects().length ? R(c) : null, nopv: !!c?.hasAttribute('data-nopv'), pv: pvShown ? R(pv) : null,
            frame: pv?.querySelector('iframe')?.getAttribute('src') || null, label: pv?.querySelector('.lpk-pvh')?.textContent || null,
            ptrRaw: ptr && [ptr.content, ptr.visibility, ptr.opacity, ptr.left, ptr.width], ptr: ptr && ptr.content !== 'none' && ptr.visibility === 'visible' && +ptr.opacity > 0.5 ? { w: parseFloat(ptr.width), h: parseFloat(ptr.height), left: parseFloat(ptr.left) + parseFloat(ptr.marginLeft), top: parseFloat(ptr.top), clip: ptr.clipPath, fill: ptr.backgroundImage, pvFill: pv && getComputedStyle(pv).backgroundImage, edge: edge.backgroundImage } : null,
            open: !!c?.querySelector('[data-lpk="open"]'), focus: document.activeElement?.dataset?.lpk || null };
        });
        // wizard-ux issue 2946: message content (bubbles and everything in them) visible in the transcript that the card
        // or the open preview covers; [] = the card and preview sit in a clear right margin
        const covered = () => page.evaluate(() => {
          const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a'));
          const c = document.querySelector('.wos-link-peek'), pv = c?.querySelector('.lpk-pv'); if (!m || !c) return [];
          const v = m.getBoundingClientRect(), boxes = [c.getBoundingClientRect()];
          if (pv && pv.getClientRects().length && getComputedStyle(pv).visibility === 'visible') boxes.push(pv.getBoundingClientRect());
          const hit = [];
          for (const el of m.querySelectorAll('.msg .bub, .msg .bub *')) for (const r of el.getClientRects()) {
            const t = Math.max(r.top, v.top), b = Math.min(r.bottom, v.bottom); if (b - t < 1 || r.width < 1) continue;
            for (const k of boxes) if (r.left < k.right - 0.5 && r.right > k.left + 0.5 && t < k.bottom - 0.5 && b > k.top + 0.5) hit.push(`${el.tagName.toLowerCase()}.${el.className || ''} ${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(t)}-${Math.round(b)} under ${Math.round(k.left)}-${Math.round(k.right)}`);
          }
          return [...new Set(hit)].slice(0, 6);
        });
        // one line of wrapping per bubble: hovering must not re-wrap anything
        const wraps = () => page.evaluate(() => [...document.querySelectorAll('.ch-msgs .msg .bub')].filter(b => b.getClientRects().length).map(b => Math.round(b.getBoundingClientRect().height) + 'x' + Math.round(b.getBoundingClientRect().width)).join(','));
        await openThread('qa-a');
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .bub a')].some(a => a.getClientRects().length && /Weekly report/.test(a.textContent)), null, { timeout: 15000 });
        await nap(3000);
        const g0 = entry.atOpen = await geo();
        await page.screenshot({ path: path.join(out, `${stem}-1-card.png`) });
        if (phone) { assert.equal(g0.card, null, 'phone: no card'); assert.deepEqual(entry.errors, []); continue; }
        assert.deepEqual(await frames(), [], `${stem}: nothing opens by itself`);
        assert.ok(g0.card && g0.open, `${stem}: the card with its Open`);
        // just below the chat header, at the chat's right edge
        assert.ok(g0.card.t >= g0.msgs.t && g0.card.t <= g0.msgs.t + 16, `${stem}: card just under the header (card ${g0.card.t}, transcript ${g0.msgs.t})`);
        if (g0.head) assert.ok(g0.card.t >= g0.head.b, `${stem}: card under the header bar`);
        assert.ok(Math.abs(g0.msgs.r - 16 - g0.card.r) <= 1, `${stem}: card 16 px in from the chat's right edge (${g0.card.r} vs ${g0.msgs.r})`);
        // hover
        await vis('.wos-link-peek .lpk-t').hover(); await nap(900);
        const g1 = entry.hover = await geo();
        if (!cs.narrow) {
          entry.covered = await covered();
          assert.deepEqual(entry.covered, [], `${stem}: the card and its preview cover no message (issue 2946)`);
          await page.mouse.move(5, cs.h - 5); await nap(400); const w0 = await wraps();
          await vis('.wos-link-peek .lpk-t').hover(); await nap(600);
          assert.equal(await wraps(), w0, `${stem}: hovering re-wraps nothing`);
          // scrolled up, and after a resize, the margin holds
          await page.evaluate(() => { const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a')); m.scrollTop = Math.max(0, m.scrollTop - 260); }); await nap(400);
          assert.deepEqual(await covered(), [], `${stem}: after scrolling up, nothing covered`);
          await page.setViewportSize({ width: cs.w - 120, height: cs.h }); await nap(900);
          await vis('.wos-link-peek .lpk-t').hover(); await nap(600);
          assert.deepEqual(await covered(), [], `${stem}: after a resize, nothing covered`);
          await page.setViewportSize({ width: cs.w, height: cs.h }); await nap(900);
          await vis('.wos-link-peek .lpk-t').hover(); await nap(600);
        }
        await page.screenshot({ path: path.join(out, `${stem}-2-hover.png`) });
        if (SHOTS) { const x = Math.max(0, Math.min(cs.w - 412, (g1.card?.r || cs.w) + 24 - 412)); await page.screenshot({ path: path.join(out, `${stem}-2-hover-412.png`), clip: { x, y: 0, width: 412, height: Math.min(cs.h, 560) } }); }
        assert.deepEqual({ l: g1.msgs.l, w: g1.msgs.w, scroll: g1.scroll, compose: g1.compose }, { l: g0.msgs.l, w: g0.msgs.w, scroll: g0.scroll, compose: g0.compose }, `${stem}: hovering moves nothing`);
        assert.deepEqual(await frames(), [], `${stem}: hovering opens nothing`);
        if (cs.none) {
          assert.equal(g1.pv, null, `${stem}: too little room: no preview`); assert.equal(g1.ptr, null, `${stem}: no pointer`); assert.ok(g1.nopv);
          assert.equal(g1.frame, null, `${stem}: no preview loaded`);
        } else {
          const { card: c, pv, ptr } = g1;
          assert.ok(pv, `${stem}: hover shows the preview`); assert.equal(g1.frame, '/reports/weekly/index.html');
          assert.ok(pv.t > c.b && pv.t - c.b <= 14, `${stem}: preview directly under the card (${c.b} -> ${pv.t})`);
          assert.equal(pv.r, c.r, `${stem}: right-aligned with the card`); assert.ok(pv.w <= c.w, `${stem}: no wider than the card`);
          assert.ok(pv.l >= c.l, `${stem}: never swings left`);
          assert.ok(pv.b <= g1.compose.t, `${stem}: preview above the composer (${pv.b} <= ${g1.compose.t})`);
          assert.ok(ptr, `${stem}: the pointer shows`); assert.equal(ptr.w, 12); assert.equal(ptr.h, 7);
          assert.ok(Math.abs(ptr.left + ptr.w / 2 + 1 - c.w / 2) <= 0.5, `${stem}: pointer at the card centre (${ptr.left} of ${c.w}; +1 px card border)`);
          assert.ok(/polygon\(50% 0(px|%)?, 100% 100%, 0(px|%)? 100%\)/.test(ptr.clip), `${stem}: pointing up (${ptr.clip})`);
          assert.equal(ptr.fill, ptr.pvFill, `${stem}: pointer in the preview's own fill`);
          assert.equal(g1.label, 'Preview');
        }
        // keyboard focus (move the mouse off first): Tab from × lands on Open, the preview shows the same way
        await page.mouse.move(5, cs.h - 5); await nap(400);
        await vis('.wos-link-peek [data-lpk="dismiss"]').focus(); await page.keyboard.press('Tab'); await nap(700);
        const g2 = entry.focus = await geo();
        assert.equal(g2.focus, 'open', `${stem}: Tab reaches Open`); assert.deepEqual(g2.pv, g1.pv, `${stem}: focus shows what hover shows`); assert.equal(!!g2.ptr, !!g1.ptr);
        await page.screenshot({ path: path.join(out, `${stem}-3-focus.png`) });
        // × hides it for that reply
        await vis('.wos-link-peek [data-lpk="dismiss"]').click(); await nap(600);
        assert.equal((await geo()).card, null, `${stem}: × hides the card`);
        // a newer reply with another link: a card again; Open opens it as before
        msgs.push({ role: 'user', content: 'And the budget?', timestamp: Date.now() / 1000 - 2 }, { role: 'assistant', content: `The budget is here: [Budget for December](${origin}/reports/budget/index.html).`, timestamp: Date.now() / 1000 });
        Object.assign(row, { updated_at: iso(Date.now()), updatedAt: iso(Date.now()), last_active: Date.now() / 1000, message_count: 4, messageCount: 4, preview: 'The budget is here' });
        await page.evaluate(() => WizLive.refresh?.()).catch(() => {});
        await page.waitForFunction(() => document.querySelector('.wos-link-peek .lpk-t b')?.textContent === 'Budget for December', null, { timeout: 20000 });
        await vis('.wos-link-peek [data-lpk="open"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.getClientRects().length && !f.closest('.wos-link-peek') && /reports\/budget/.test(f.getAttribute('src') || '')), null, { timeout: 15000 });
        await nap(600); entry.opened = await frames(); entry.cardAfterOpen = (await geo()).card;
        assert.equal(entry.cardAfterOpen, null, `${stem}: Open takes the card away`);
        if (view === 'classic') entry.review = await page.evaluate(() => [...document.querySelectorAll('.rv-tag')].some(t => t.getClientRects().length));
        if (view === 'classic') assert.ok(entry.review, `${stem}: Open is the same view beside the thread (Review)`);
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, JSON.stringify({ card: e.atOpen?.card, msgs: e.atOpen?.msgs, pv: e.hover?.pv, nopv: e.hover?.nopv, ptr: e.hover?.ptr && { w: e.hover.ptr.w, left: e.hover.ptr.left }, raw: e.hover?.ptrRaw, focus: e.focus?.focus, opened: e.opened, errors: e.errors }));
  }
})().catch(e => { console.error(e); process.exit(1); });
