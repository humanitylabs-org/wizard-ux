'use strict';
// wizard-ux issue 3036 in a real browser (switch wizard/reply-card-inline): the reply's link card sits inside the
// latest reply (after its text, above its time/Copy/Share row, left-aligned, at most 380 px), in one row (sigil, the
// link's words, "Opens beside this chat", Open, ×), and scrolls with the reply. No transcript margin: the reply wraps
// as wide as with no card (±1 px). Hover and keyboard focus show the preview above the card (below when there is no
// room above) and move nothing (scrollTop, scrollHeight, every message's place); it stays inside the transcript (never
// over the header or the composer). A live repaint keeps the same card node. × holds after reopening the thread; a
// newer reply with another link shows its card in that reply; Open opens the view as before. Phone: no card.
// QA_SWITCH=off checks the off path is today's card (fixed, top right, "From this reply"). QA_CASES=<stem,...>,
// QA_OUT=<dir> keeps the shots, QA_WEB=<dir> runs another build.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://reply-card-inline.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-card-inline-evidence');
fs.mkdirSync(out, { recursive: true });
const ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/reply-card-inline';
const ALL = [
  { stem: 'classic-dark', view: 'classic', skin: 'nebula', w: 1440, h: 900 },
  { stem: 'classic-light', view: 'classic', skin: 'obsidian-light', w: 1440, h: 900 },
  { stem: 'ai-apps-650', view: 'ai-apps', skin: 'nebula', w: 1090, h: 900 },
  { stem: 'ai-apps-900', view: 'ai-apps', skin: 'obsidian-light', w: 1340, h: 900 },
  { stem: 'ai-apps-1300', view: 'ai-apps', skin: 'nebula', w: 1740, h: 900 },
  { stem: 'narrow-900', view: 'classic', skin: 'nebula', w: 900, h: 800 },
  { stem: 'short', view: 'ai-apps', skin: 'nebula', w: 1440, h: 420, short: true },
  { stem: 'phone', view: 'phone', skin: 'nebula', w: 390, h: 844 },
];
const CASES = process.env.QA_CASES ? ALL.filter(c => process.env.QA_CASES.split(',').includes(c.stem)) : ALL;
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
const PAGE = n => `<!doctype html><title>${n}</title><body style="font:20px system-ui;margin:32px;background:#fff;color:#111"><h1>${n}</h1><p>Revenue up 4%. Three items need a look.</p></body>`;
const LONG = 'Please pull together everything from this week, including the numbers from the shop, the two supplier emails, the notes from Tuesday and anything still waiting on me, and keep it short enough to read on the train.';
const REPLY = 'Here is the weekly report, ready to read. Sales were steady through the week, two supplier emails still wait on an answer, and the Tuesday notes are folded into the summary at the end so nothing gets lost. Open it here: [Weekly report]';
const report = [];
(async () => {
  const browser = await chromium.launch();
  try {
    for (const cs of CASES) {
      const { view, stem } = cs, phone = view === 'phone', entry = { stem, switch: ON ? 'on' : 'off', errors: [] }; report.push(entry);
      const now = Date.now(), t = s => now / 1000 - s;
      const msgs = [];
      for (let i = 0; i < 4; i++) msgs.push({ role: 'user', content: LONG, timestamp: t(600 - i * 20) }, { role: 'assistant', content: 'Noted. ' + LONG, timestamp: t(590 - i * 20) });
      msgs.push({ role: 'user', content: 'Make the weekly report', timestamp: t(400) }, { role: 'assistant', content: `${REPLY}(${origin}/reports/weekly/index.html).`, timestamp: t(390) });
      const row = { id: 'qa-a', title: 'Weekly report', runtime: 'direct', status: 'completed', updated_at: iso(now - 39e4), updatedAt: iso(now - 39e4), last_active: t(390), message_count: msgs.length, messageCount: msgs.length, archived: false, preview: 'Here is the weekly report' };
      const other = { ...row, id: 'qa-b', title: 'Groceries', preview: 'Milk and eggs', updated_at: iso(now - 9e5), updatedAt: iso(now - 9e5), last_active: t(900), message_count: 2, messageCount: 2 };
      const context = await browser.newContext({ viewport: { width: cs.w, height: cs.h }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ view, phone, skin, on, id }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', ...(phone ? {} : { 'wos.desktop-view.v1': view }), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
          if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [id]: true } }));
        }, { view, phone, skin: cs.skin, on: ON, id: ID });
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
            return r.fulfill({ json: m[2] ? { messages: s === row ? msgs : [{ role: 'user', content: 'List', timestamp: t(950) }, { role: 'assistant', content: 'Milk and eggs.', timestamp: t(900) }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(600);
        entry.switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
        assert.equal(entry.switchOn, ON, `${stem}: the switch is ${ON ? 'on' : 'off'}`);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const openThread = async id => {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList?.(), phone); await nap(500);
          await vis(`[data-chopen="${id}"]`).click();
        };
        const frames = () => page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => f.getClientRects().length && !f.closest('.wos-link-peek')).map(f => f.getAttribute('src')).filter(s => /reports\//.test(s || '')));
        // the card, the reply it sits in, the transcript and every message's place
        const state = () => page.evaluate(() => {
          const R = e => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width * 10) / 10 }; };
          const msgs = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a'));
          if (!msgs) return null;
          const all = [...msgs.querySelectorAll('.msg.a')], last = all[all.length - 1], c = document.querySelector('.wos-link-peek');
          const shown = !!(c && c.getClientRects().length), bub = last.querySelector('.bub'), meta = last.querySelector(':scope > .mmeta');
          const head = msgs.parentElement?.querySelector('.ch-head, [data-part="head"], .ch-top'), comp = [...(msgs.parentElement || document).querySelectorAll('.ch-compose')].find(x => x.getClientRects().length);
          const pv = c?.querySelector('.lpk-pv'), pvOn = !!(pv && pv.getClientRects().length && getComputedStyle(pv).visibility === 'visible');
          const b = shown && [...c.querySelectorAll('button, .lpk-ic, .lpk-t')].map(R);
          return { msgs: R(msgs), padInline: msgs.style.paddingRight, padComputed: getComputedStyle(msgs).paddingRight, scrollTop: Math.round(msgs.scrollTop), scrollHeight: msgs.scrollHeight,
            places: [...msgs.querySelectorAll('.msg')].map(m => Math.round(m.getBoundingClientRect().top) + ':' + Math.round(m.getBoundingClientRect().height)),
            bub: R(bub), text: R(bub.querySelector('p') || bub), lastIndex: all.length - 1,
            card: shown ? { ...R(c), inLast: c.parentElement === last, inIndex: all.indexOf(c.closest('.msg.a')), afterBub: !!(bub.compareDocumentPosition(c) & 4), beforeMeta: !!meta && !!(c.compareDocumentPosition(meta) & 4), position: getComputedStyle(c).position,
              title: c.querySelector('.lpk-t b')?.textContent, line: c.querySelector('.lpk-t small')?.textContent, bg: getComputedStyle(c).backgroundColor, bgImage: getComputedStyle(c).backgroundImage,
              rowTops: b.map(x => x.top), openBg: getComputedStyle(c.querySelector('[data-lpk="open"]')).backgroundColor, node: c.dataset.qaNode || '' } : null,
            pv: pvOn ? R(pv) : null, head: head ? R(head) : null, comp: comp ? R(comp) : null, nopv: !!c?.hasAttribute('data-nopv'), dir: c?.dataset.pv || '' };
        });
        await openThread('qa-a');
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .bub a')].some(a => a.getClientRects().length && /Weekly report/.test(a.textContent)), null, { timeout: 15000 });
        await nap(2500);
        entry.frames = await frames(); const s0 = await state(); entry.opened = s0;
        await page.mouse.move(cs.w / 2, cs.h - 4);
        await page.screenshot({ path: path.join(out, `${stem}-${entry.switch}-1-opened.png`) });
        if (phone) { assert.equal(s0.card, null, 'phone: no card'); assert.equal(s0.padInline, '', 'phone: no margin'); continue; }
        assert.deepEqual(entry.frames, [], `${stem}: nothing opens by itself`);
        assert.ok(s0.card, `${stem}: a card names the link`);
        if (!ON) {
          assert.equal(s0.card.position, 'fixed'); assert.equal(s0.card.line, 'From this reply'); assert.equal(s0.card.inLast, false, 'off: the card is not in the reply');
          continue;
        }
        // 1. inside the latest reply, after its text, above its time/Copy/Share row, left-aligned, at most 380 px
        assert.deepEqual([s0.card.inLast, s0.card.afterBub, s0.card.beforeMeta], [true, true, true], `${stem}: card in the latest reply between text and actions`);
        assert.notEqual(s0.card.position, 'fixed', `${stem}: not position: fixed`);
        assert.ok(s0.card.width <= 381, `${stem}: card at most 380 px (${s0.card.width})`);
        assert.ok(Math.abs(s0.card.left - s0.bub.left) <= 2, `${stem}: card left-aligned with the reply (${s0.card.left} vs ${s0.bub.left})`);
        // 3. one row: sigil, words, subline, Open, ×
        assert.equal(s0.card.title, 'Weekly report'); assert.equal(s0.card.line, 'Opens beside this chat');
        assert.ok(Math.max(...s0.card.rowTops) - Math.min(...s0.card.rowTops) <= 16, `${stem}: one row (${s0.card.rowTops})`);
        assert.ok(!/rgba\(0, 0, 0, 0\)/.test(s0.card.bg) || s0.card.bgImage !== 'none', `${stem}: opaque card`);
        // 2. no transcript margin
        assert.equal(s0.padInline, '', `${stem}: no inline padding-right on the transcript`);
        // scrolls with the reply
        await page.evaluate(() => { const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a')); m.scrollTop = Math.max(0, m.scrollTop - 120); });
        await nap(300); const s1 = await state();
        entry.scroll = { before: [s0.scrollTop, s0.card.top, s0.bub.top], after: [s1.scrollTop, s1.card.top, s1.bub.top] };
        if (s1.scrollTop !== s0.scrollTop) assert.equal(s1.card.top - s1.bub.top, s0.card.top - s0.bub.top, `${stem}: the card scrolls with the reply`);
        await page.evaluate(() => { const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a')); m.scrollTop = m.scrollHeight; });
        await nap(300);
        // a live repaint leaves the same card node in place
        await page.evaluate(() => { document.querySelector('.wos-link-peek').dataset.qaNode = 'kept'; });
        await page.evaluate(() => WizLive.refresh?.()).catch(() => {}); await nap(1500);
        entry.repaintKept = (await state()).card?.node === 'kept';
        // 4. hover: the preview above (or below, or none in a short window), nothing moves, inside the transcript
        const s2 = await state();
        await vis('.wos-link-peek .lpk-t').hover(); await nap(900);
        const s3 = await state(); entry.hover = { dir: s3.dir, nopv: s3.nopv, pv: s3.pv, card: s3.card && { top: s3.card.top, bottom: s3.card.bottom, left: s3.card.left, right: s3.card.right }, msgs: s3.msgs, comp: s3.comp, head: s3.head };
        assert.deepEqual([s3.scrollTop, s3.scrollHeight, s3.places], [s2.scrollTop, s2.scrollHeight, s2.places], `${stem}: hovering moves nothing`);
        if (cs.short) assert.equal(s3.pv, null, `${stem}: no room, no preview (Open stays)`);
        else {
          assert.ok(s3.pv, `${stem}: hover shows the preview`);
          if (s3.dir === 'up') assert.ok(s3.pv.bottom <= s3.card.top - 8, `${stem}: preview above the card`); else assert.ok(s3.pv.top >= s3.card.bottom + 8, `${stem}: preview below the card`);
          assert.ok(Math.abs(s3.pv.width - s3.card.width) <= 2, `${stem}: preview at the card's width`);
          assert.ok(s3.pv.top >= s3.msgs.top && s3.pv.bottom <= s3.msgs.bottom, `${stem}: preview inside the transcript (not over header or composer)`);
          if (s3.comp) assert.ok(s3.pv.bottom <= s3.comp.top, `${stem}: preview above the composer`);
        }
        await page.screenshot({ path: path.join(out, `${stem}-on-2-hover.png`) });
        // keyboard focus shows it too
        await page.mouse.move(cs.w / 2, cs.h - 4); await nap(300);
        await page.evaluate(() => document.querySelector('.wos-link-peek [data-lpk="open"]').focus()); await nap(500);
        const s4 = await state(); entry.focusPreview = !!s4.pv;
        if (!cs.short) assert.ok(s4.pv, `${stem}: keyboard focus shows the preview`);
        assert.deepEqual([s4.scrollTop, s4.scrollHeight, s4.places], [s2.scrollTop, s2.scrollHeight, s2.places], `${stem}: focus moves nothing`);
        await page.evaluate(() => document.activeElement?.blur());
        // ×: gone, the reply wraps as wide as with no card, and it holds after reopening
        await vis('.wos-link-peek [data-lpk="dismiss"]').click(); await nap(600);
        const s5 = await state(); entry.width = { card: s0.text.width, none: s5.text.width, bub: [s0.bub.width, s5.bub.width], chat: s0.msgs.width };
        assert.equal(s5.card, null, `${stem}: × hides the card`);
        assert.ok(Math.abs(s5.text.width - s0.text.width) <= 1 && Math.abs(s5.bub.width - s0.bub.width) <= 1, `${stem}: the reply wraps the same with and without the card`);
        await openThread('qa-b'); await nap(1500); await openThread('qa-a'); await nap(2500);
        assert.equal((await state()).card, null, `${stem}: × holds after reopening`);
        // 5. a newer reply with another link: its own card, in that reply
        msgs.push({ role: 'user', content: 'And the budget?', timestamp: Date.now() / 1000 - 2 }, { role: 'assistant', content: `The budget is here: [Budget for December](${origin}/reports/budget/index.html).`, timestamp: Date.now() / 1000 });
        Object.assign(row, { updated_at: iso(Date.now()), updatedAt: iso(Date.now()), last_active: Date.now() / 1000, message_count: msgs.length, messageCount: msgs.length, preview: 'The budget is here' });
        await page.evaluate(() => WizLive.refresh?.()).catch(() => {});
        await page.waitForFunction(() => document.querySelector('.wos-link-peek .lpk-t b')?.textContent === 'Budget for December', null, { timeout: 20000 });
        await nap(500); const s6 = await state(); entry.newCard = s6.card && { title: s6.card.title, inLast: s6.card.inLast, inIndex: s6.card.inIndex, lastIndex: s6.lastIndex };
        assert.ok(s6.card.inLast, `${stem}: the newer reply's card is in that reply`);
        assert.equal(await page.evaluate(() => document.querySelectorAll('.wos-link-peek').length), 1, `${stem}: one card at a time`);
        // Open: as before (Classic: beside the thread with Review; AI apps: the right panel)
        await vis('.wos-link-peek [data-lpk="open"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.getClientRects().length && !f.closest('.wos-link-peek') && /reports\/budget/.test(f.getAttribute('src') || '')), null, { timeout: 15000 });
        await nap(800); entry.openedView = await frames(); entry.cardAfterOpen = (await state())?.card || null;
        assert.equal(entry.cardAfterOpen, null, `${stem}: Open takes the card away`);
        if (view === 'classic' && cs.w >= 1100) assert.ok(await page.evaluate(() => [...document.querySelectorAll('.rv-tag')].some(t => t.getClientRects().length)), 'classic: Open is the view beside the thread (Review)');
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.switch, JSON.stringify({ card: e.opened?.card && { w: e.opened.card.width, left: e.opened.card.left, pos: e.opened.card.position, line: e.opened.card.line }, pad: e.opened?.padInline, width: e.width, scroll: e.scroll, repaintKept: e.repaintKept, hover: e.hover && { dir: e.hover.dir, pv: e.hover.pv }, focus: e.focusPreview, newCard: e.newCard, opened: e.openedView, errors: e.errors }));
  }
})().catch(e => { console.error(e); process.exit(1); });
