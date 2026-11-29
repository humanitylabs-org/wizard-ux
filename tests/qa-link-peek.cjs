'use strict';
// wizard-ux issue 2131 in a real browser (desktop 1440x900, Classic and AI apps, Nebula): a reply that links to a page
// on the box. Switch wizard/link-peek off: exactly as before (Classic opens the page beside the thread by itself, AI apps
// opens nothing). On: nothing opens by itself and the chat column never moves; a card at the right edge names the link
// (its words, "From this reply", Open, ×); hover shows a still preview of the page; Open opens it the way it opened
// before (Classic: beside the thread with Review; AI apps: the right panel, as a tap does); × hides it for that reply,
// also after the thread is opened again; a newer reply with another link replaces the card. Phone: no card.
// Synthetic origin, every write answered locally. QA_SWITCH=off|on (default both), QA_VIEWS=classic,ai-apps,
// QA_WEB=<main>/web runs the baseline (switch off only), QA_OUT=<dir> keeps the screenshots, QA_SHOTS=1 adds 412 px crops.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://link-peek.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'link-peek-evidence');
fs.mkdirSync(out, { recursive: true });
const SW = (process.env.QA_SWITCH || 'off,on').split(','), VIEWS = (process.env.QA_VIEWS || 'classic,ai-apps').split(',');
const SHOTS = process.env.QA_SHOTS === '1';
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
const PAGE = n => `<!doctype html><title>${n}</title><body style="font:20px system-ui;margin:32px;background:#fff;color:#111"><h1>${n}</h1><p>Revenue up 4%. Three items need a look.</p></body>`;
const report = [];
(async () => {
  const browser = await chromium.launch();
  try {
    for (const sw of SW) for (const view of [...VIEWS, ...(sw === 'on' ? ['phone'] : [])]) {
      const on = sw === 'on', phone = view === 'phone', stem = `${view}-${sw}`, entry = { stem, errors: [] }; report.push(entry);
      const now = Date.now();
      const msgs = [{ role: 'user', content: 'Make the weekly report', timestamp: now / 1000 - 400 },
        { role: 'assistant', content: `Here is the weekly report, ready to read: [Weekly report](${origin}/reports/weekly/index.html).`, timestamp: now / 1000 - 390 }];
      const row = { id: 'qa-a', title: 'Weekly report', runtime: 'direct', status: 'completed', updated_at: iso(now - 4e5), updatedAt: iso(now - 4e5), last_active: now / 1000 - 390, message_count: 2, messageCount: 2, archived: false, preview: 'Here is the weekly report' };
      const other = { ...row, id: 'qa-b', title: 'Groceries', preview: 'Milk and eggs', updated_at: iso(now - 9e5), updatedAt: iso(now - 9e5), last_active: now / 1000 - 900 };
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ view, on, phone }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', ...(phone ? {} : { 'wos.desktop-view.v1': view }), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/link-peek': true } : {} }) })) localStorage.setItem(k, v);
        }, { view, on, phone });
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
        assert.equal((await page.evaluate(() => document.documentElement.dataset.tweaks || '')).split(' ').includes('wizard/link-peek'), on, `${stem}: switch ${sw}`);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const openThread = async id => {
          await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList?.(), phone); await nap(500);
          await vis(`[data-chopen="${id}"]`).click();
        };
        const frames = () => page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => f.getClientRects().length && !f.closest('.wos-link-peek')).map(f => f.getAttribute('src')).filter(s => /reports\//.test(s || '')));
        const card = () => page.evaluate(() => { const c = document.querySelector('.wos-link-peek'); if (!c || !c.getClientRects().length) return null; const r = c.getBoundingClientRect();
          return { title: c.querySelector('.lpk-t b')?.textContent, line: c.querySelector('.lpk-t small')?.textContent, left: Math.round(r.left), right: Math.round(innerWidth - r.right), position: getComputedStyle(c).position }; });
        // where the chat column sits: the thread's messages box and its composer
        const column = () => page.evaluate(() => { const m = [...document.querySelectorAll('.ch-msgs')].find(x => x.getClientRects().length && x.querySelector('.msg.a')); const r = m?.getBoundingClientRect(); return r ? { left: Math.round(r.left), width: Math.round(r.width) } : null; });
        await openThread('qa-a');
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .bub a')].some(a => a.getClientRects().length && /Weekly report/.test(a.textContent)), null, { timeout: 15000 });
        await nap(300); entry.columnAtOpen = await column();
        await nap(3000); entry.columnAfter = await column();
        entry.frames = await frames(); entry.card = await card();
        await page.screenshot({ path: path.join(out, `${stem}-1-opened.png`) });
        if (SHOTS && !phone) await page.screenshot({ path: path.join(out, `${stem}-1-right-412.png`), clip: { x: 1440 - 412, y: 0, width: 412, height: 900 } });
        if (!on) {
          // off: exactly as before
          assert.equal(entry.card, null, `${stem}: no card with the switch off`);
          assert.deepEqual(entry.frames, view === 'classic' ? ['/reports/weekly/index.html'] : [], `${stem}: Classic opens the page beside the thread by itself, AI apps opens nothing`);
          continue;
        }
        if (phone) { assert.equal(entry.card, null, 'phone: no card'); continue; }
        // on: nothing opened by itself, the column did not move, the card names the link
        assert.deepEqual(entry.frames, [], `${stem}: nothing opens by itself`);
        assert.deepEqual(entry.columnAfter, entry.columnAtOpen, `${stem}: the chat column never moves`);
        assert.ok(entry.card, `${stem}: a card names the link`);
        assert.equal(entry.card.title, 'Weekly report'); assert.equal(entry.card.line, 'From this reply'); assert.equal(entry.card.position, 'fixed');
        assert.ok(entry.card.right <= 24, `${stem}: the card sits at the right edge (${entry.card.right}px)`);
        // hover: a still preview of the page, the column still put
        await vis('.wos-link-peek').hover(); await nap(900);
        entry.preview = await page.evaluate(() => { const f = document.querySelector('.wos-link-peek .lpk-pv iframe'), b = document.querySelector('.wos-link-peek .lpk-pv'); return f ? { src: f.getAttribute('src'), shown: getComputedStyle(b).visibility === 'visible', w: Math.round(b.getBoundingClientRect().width) } : null; });
        assert.deepEqual(entry.preview, { src: '/reports/weekly/index.html', shown: true, w: 360 }, `${stem}: hover shows the preview`);
        assert.deepEqual(await column(), entry.columnAtOpen, `${stem}: hovering moves nothing`);
        assert.deepEqual(await frames(), [], `${stem}: hovering opens nothing`);
        await page.screenshot({ path: path.join(out, `${stem}-2-hover.png`) });
        if (SHOTS) await page.screenshot({ path: path.join(out, `${stem}-2-hover-right-412.png`), clip: { x: 1440 - 412, y: 0, width: 412, height: 900 } });
        // ×: gone for this reply, also after the thread is opened again
        await vis('.wos-link-peek [data-lpk="dismiss"]').click(); await nap(600);
        assert.equal(await card(), null, `${stem}: × hides the card`);
        await openThread('qa-b'); await nap(1500); await openThread('qa-a'); await nap(2500);
        assert.equal(await card(), null, `${stem}: × holds for that reply after reopening`);
        assert.deepEqual(await frames(), [], `${stem}: still nothing opened`);
        // a newer reply with another link: a card again, naming the new link
        msgs.push({ role: 'user', content: 'And the budget?', timestamp: Date.now() / 1000 - 2 }, { role: 'assistant', content: `The budget is here: [Budget for December](${origin}/reports/budget/index.html).`, timestamp: Date.now() / 1000 });
        Object.assign(row, { updated_at: iso(Date.now()), updatedAt: iso(Date.now()), last_active: Date.now() / 1000, message_count: 4, messageCount: 4, preview: 'The budget is here' });
        await page.evaluate(() => WizLive.refresh?.()).catch(() => {});
        await page.waitForFunction(() => document.querySelector('.wos-link-peek .lpk-t b')?.textContent === 'Budget for December', null, { timeout: 20000 });
        entry.newCard = await card(); assert.deepEqual(await frames(), [], `${stem}: the newer reply opens nothing either`);
        // Open: as it opened before (Classic: beside the thread; AI apps: the right panel), and the card goes
        await vis('.wos-link-peek [data-lpk="open"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.getClientRects().length && !f.closest('.wos-link-peek') && /reports\/budget/.test(f.getAttribute('src') || '')), null, { timeout: 15000 });
        await nap(800);
        entry.opened = await frames(); entry.cardAfterOpen = await card();
        entry.review = await page.evaluate(() => [...document.querySelectorAll('.rv-tag')].some(t => t.getClientRects().length));
        assert.equal(entry.cardAfterOpen, null, `${stem}: Open takes the card away`);
        if (view === 'classic') assert.ok(entry.review, 'classic: Open is the same view beside the thread (Review)');
        await page.screenshot({ path: path.join(out, `${stem}-3-open.png`) });
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, JSON.stringify({ frames: e.frames, card: e.card, column: [e.columnAtOpen, e.columnAfter], preview: e.preview, newCard: e.newCard?.title, opened: e.opened, review: e.review }));
  }
})().catch(e => { console.error(e); process.exit(1); });
