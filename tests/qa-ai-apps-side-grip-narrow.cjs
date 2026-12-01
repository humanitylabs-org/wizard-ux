'use strict';
// wizard-ux issue 2243: on a half-screen desktop window (960 px, and 700 px) the AI apps chats sidebar beside the chat
// keeps its drag grip, a drag wider than 32% of the window is kept (bounded only by the room the chat beside it needs)
// and survives a reload; >= 1100 px the grip and its double-click reset are unchanged; below 680 px (list or chat
// alone) there is no grip. The classic Chats window's list is no longer capped at 60% of the window either.
// Real AI-apps shell, synthetic origin only, every write refused.
//   QA_PLAYWRIGHT=<playwright> node tests/qa-ai-apps-side-grip-narrow.cjs
// QA_EXPECT=broken runs the same steps against a build without the fix (QA_WEB=<that build's web dir>) and expects the
// half-screen checks to fail.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const origin = 'https://side-grip-narrow.test', prefix = '/wizard-os-home/', root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web'));
const out = process.env.QA_OUT || 'side-grip-narrow-evidence'; fs.mkdirSync(out, { recursive: true });
const expectBroken = process.env.QA_EXPECT === 'broken';
const report = { cases: [], failures: [] };
const now = Math.floor(Date.now() / 1000);
const TITLES = ['Quarterly planning with the design team and the contractors', 'Flight options to Lisbon for the offsite next month', 'Why does the invoice from the accountant differ', 'Ideas for the garden irrigation weekend project'];
const rows = Array.from({ length: 12 }, (_, i) => { const age = 600 * (i + 1); return { id: 'qa-thread-' + i, title: TITLES[i % 4] + ' #' + (i + 1), source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - age - 60, last_active: now - age, wizard_last_user_at: now - age - 30, wizard_last_assistant_at: now - age, preview: 'Synthetic reply for row ' + (i + 1) }; });
(async () => {
  const browser = await chromium.launch(); let p;
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,obsidian-light').split(',')) {
      const c = await browser.newContext({ viewport: { width: 960, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
      const errors = [];
      await c.routeWebSocket('**/*', ws => ws.close());
      await c.addInitScript(skin => { if (window !== top) return; for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, skin);
      await c.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url()); if (u.origin !== origin) return r.abort();
        if (u.pathname.includes('/v1/runs')) return r.abort();
        if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 403, json: { error: 'QA refuses writes' } });
        if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows, has_more: false } });
        if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
        if (u.pathname.startsWith(prefix)) { const f = path.resolve(root, u.pathname.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f }); }
        return r.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
      });
      p = await c.newPage(); p.on('pageerror', e => errors.push(e.message));
      const settle = async () => { await p.waitForTimeout(200); await p.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
      const boot = async () => { await p.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !WosWelcome.active && !WosExperience.state.busy && document.querySelector('.ch-compose')); await settle(); };
      const openChat = async () => { await p.evaluate(() => __wux.openThread('qa-thread-0')); await p.waitForFunction(() => document.documentElement.hasAttribute('data-aad-chat')); await settle(); };
      const state = () => p.evaluate(() => {
        const h = document.documentElement, g = document.querySelector('.aad-grip[data-grip="side"]'), b = g?.getBoundingClientRect(), side = document.querySelector('.aad-side')?.getBoundingClientRect();
        const chat = document.querySelector('#stage > .wsp[data-aad-role="chat"]')?.getBoundingClientRect();
        return { W: innerWidth, one: h.dataset.aadOne || '', side: h.dataset.aadSide, grip: !!g && getComputedStyle(g).display !== 'none' && b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null, sideW: side ? Math.round(side.width) : 0, chatW: chat ? Math.round(chat.width) : 0, chatX: chat ? Math.round(chat.x) : 0, saved: localStorage.getItem('wos.layout.ai-apps.widths') };
      });
      const check = (name, fn) => { try { fn(); report.cases.push({ skin, name, ok: true }); } catch (e) { report.failures.push({ skin, name, error: e.message }); report.cases.push({ skin, name, ok: false, error: e.message }); } };
      const shot = async name => { const file = path.join(out, skin + '-' + name + '.png'); await p.screenshot({ path: file }); return file; };
      const drag = async (g, dx) => { const x = g.x + g.w / 2, y = g.y + Math.min(300, g.h / 2); await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(x + dx * i / 8, y); await p.mouse.up(); await settle(); };
      await p.goto(origin + prefix + 'desktop.html'); await boot(); await openChat();
      await shot('960-before');
      for (const W of [960, 700]) {
        await p.setViewportSize({ width: W, height: 900 }); await settle();
        let s = await state(); report.cases.push({ skin, W, before: s });
        check(`${W}: one-app layout with the list beside the chat`, () => { assert.ok(s.one, 'data-aad-one set'); assert.equal(s.side, 'open'); });
        check(`${W}: the sidebar grip shows`, () => assert.ok(s.grip, 'grip visible'));
        if (!s.grip) continue;
        check(`${W}: the grip sits on the list's edge`, () => assert.ok(Math.abs(s.grip.x + s.grip.w / 2 - s.sideW) <= 8, `${s.grip.x} vs ${s.sideW}`));
        const want = W === 960 ? Math.round(W * .32) + 120 : W - 320 - 20; // wider than 32% (960), right up to the floor (700)
        await drag(s.grip, want - s.sideW);
        const d = await state(); report.cases.push({ skin, W, dragged: d });
        check(`${W}: dragging widens the list past 32% of the window`, () => assert.ok(d.sideW > W * .32 + 40, `side ${d.sideW} at ${W}`));
        check(`${W}: the chat beside it keeps at least 320 px`, () => assert.ok(d.chatW >= 320 - 2, `chat ${d.chatW}`));
        await shot(W + '-dragged');
        // try far past the floor: stops where the chat keeps 320 px
        const g2 = (await state()).grip; await drag(g2, 900);
        const far = await state();
        check(`${W}: dragging far stops at the chat's 320 px floor`, () => { assert.ok(far.chatW >= 318, `chat ${far.chatW}`); assert.ok(far.sideW >= d.sideW, 'not narrower'); });
        // back to the earlier width with the keyboard: arrows move the width
        await p.locator('.aad-grip[data-grip="side"]').focus(); await p.keyboard.press('ArrowLeft'); await settle();
        const k = await state();
        check(`${W}: ArrowLeft narrows the list`, () => assert.ok(k.sideW < far.sideW, `${k.sideW} < ${far.sideW}`));
        await drag(k.grip, d.sideW - k.sideW);
        const kept = await state();
        await p.reload(); await boot(); await openChat();
        const r = await state(); report.cases.push({ skin, W, reloaded: r });
        check(`${W}: the width survives a reload`, () => assert.ok(Math.abs(r.sideW - kept.sideW) <= 2, `${r.sideW} vs ${kept.sideW}`));
        if (W === 960) await shot('960-after');
      }
      // wide window: grip, double-click reset; the owner's wide-window width is not cut to 32% of a narrow window
      await p.setViewportSize({ width: 1440, height: 900 }); await settle();
      let s = await state();
      check('1440: wide layout, grip shows', () => { assert.equal(s.one, ''); assert.equal(s.side, 'open'); assert.ok(s.grip); });
      if (s.grip) {
        await p.locator('.aad-grip[data-grip="side"]').dblclick(); await settle();
        const reset = await state();
        check('1440: double-click resets to the default 288 px', () => assert.ok(Math.abs(reset.sideW - 288) <= 2, `${reset.sideW}`));
        await drag(reset.grip, 140); const wide = await state();
        check('1440: drag widens', () => assert.ok(wide.sideW > 400, `${wide.sideW}`));
        // swapped sides (wizard-ux issue 1526): the list on the right, its grip on its left edge, dragging left widens it
        await p.locator('.aad-grip[data-grip="side"]').dblclick(); await settle();
        await p.evaluate(() => WizCore.panes.set({ side: 'end', dock: { edge: 'start' } })); await settle();
        const sw = await state(), sideBox = await p.locator('.aad-side').boundingBox();
        check('1440 swapped: the grip sits on the list\'s left edge', () => { assert.ok(sw.grip); assert.ok(Math.abs(sw.grip.x + sw.grip.w / 2 - sideBox.x) <= 8, `${sw.grip.x} vs ${sideBox.x}`); });
        if (sw.grip) { await drag(sw.grip, -100); const sw2 = await state(); check('1440 swapped: dragging left widens the list', () => assert.ok(sw2.sideW >= sw.sideW + 90, `${sw2.sideW} vs ${sw.sideW}`)); }
        await p.evaluate(() => WizCore.panes.set({ side: 'start', dock: { edge: 'end' } })); await settle();
        await drag((await state()).grip, wide.sideW - (await state()).sideW);
        // an app beside the chat (Codex review): a far drag still leaves the app panel its 360 px and the chat its pane-layout minimum
        await p.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP['app-store'])); await p.waitForFunction(() => document.documentElement.hasAttribute('data-aad-split') && document.documentElement.hasAttribute('data-aad-chat')); await settle();
        await drag((await state()).grip, 900);
        const ab = await p.locator('#stage > .wsp[data-aad-role="app"]').boundingBox(), cb = await p.locator('#stage > .wsp[data-aad-role="chat"]').boundingBox(), withApp = await state();
        report.cases.push({ skin, withApp, app: ab, chat: cb });
        check('1440 with an app beside the chat: a far drag leaves the app 360 px and the chat 432 px', () => { assert.ok(ab && ab.width >= 358, `app ${ab?.width}`); assert.ok(cb && cb.width >= 430, `chat ${cb?.width}`); });
        await p.evaluate(() => document.querySelector('.aad-ptop .aad-px, .aad-ptop [aria-label^="Hide"]')?.click()); await p.waitForFunction(() => !document.documentElement.hasAttribute('data-aad-split')); await settle();
        await drag((await state()).grip, wide.sideW - (await state()).sideW);
        await p.setViewportSize({ width: 960, height: 900 }); await settle();
        const half = await state();
        check('960: the width chosen on the wide window is kept', () => assert.ok(Math.abs(half.sideW - wide.sideW) <= 2, `${half.sideW} vs ${wide.sideW}`));
        await p.locator('.aad-grip[data-grip="side"]').dblclick().catch(() => {}); await settle();
      }
      // below 680 px: list or chat alone, no grip
      await p.setViewportSize({ width: 640, height: 900 }); await settle();
      s = await state();
      check('640: one thing at a time, no grip', () => { assert.notEqual(s.side, 'open'); assert.equal(s.grip, null); });
      // classic desktop Chats window (web/desktop/desktop.css on its own): a list may pass 60% of the window; the thread keeps
      // 320 px; at 600 px (one pane at a time) no divider
      const p2 = await c.newPage(); await p2.goto(origin + '/classic-probe');
      await p2.setContent(`<link rel="stylesheet" href="${origin + prefix}desktop/desktop.css"><body></body>`); await p2.waitForLoadState('load');
      const classic = (W, L = 500) => p2.evaluate(([W, L]) => {
        const box = document.createElement('div'); box.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:400px;container-type:inline-size;display:flex`;
        box.innerHTML = '<div class="dchats" data-thread="" style="--list-w:' + L + 'px;display:flex;width:100%"><div class="pane-list"></div><div class="pane-split" data-split></div><div class="pane-main"></div></div>';
        document.body.append(box); const r = { l: Math.round(box.querySelector('.pane-list').getBoundingClientRect().width), m: Math.round(box.querySelector('.pane-main').getBoundingClientRect().width), sp: getComputedStyle(box.querySelector('.pane-split')).display }; box.remove(); return r;
      }, [W, L]);
      const c900 = await classic(900, 600), c700 = await classic(700), c1200 = await classic(1200), c600 = await classic(600); await p2.close();
      report.cases.push({ skin, classic: { 900: c900, 700: c700, 1200: c1200, 600: c600 } });
      check('classic Chats window 900 px: a 600 px list passes 60% and is kept, the thread keeps 320 px', () => { assert.ok(c900.l > 900 * .6 + 2, `list ${c900.l}`); assert.ok(c900.m >= 314, `thread ${c900.m}`); assert.notEqual(c900.sp, 'none'); });
      check('classic Chats window 700 px: the thread beside a wide list keeps 320 px', () => { assert.ok(c700.m >= 314, `thread ${c700.m}`); assert.notEqual(c700.sp, 'none'); });
      check('classic Chats window 1200 px: the 500 px list is kept', () => assert.ok(Math.abs(c1200.l - 500) <= 1, `list ${c1200.l}`));
      check('classic Chats window 600 px: one pane, no divider', () => assert.equal(c600.sp, 'none'));
      check('no page errors', () => assert.deepEqual(errors, []));
      await c.close();
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  for (const f of report.failures) console.log('FAIL', f.skin, f.name, '-', f.error);
  console.log(JSON.stringify({ checks: report.cases.filter(c => 'ok' in c).length, failures: report.failures.length }));
  if (expectBroken) { assert.ok(report.failures.some(f => /960: the sidebar grip shows/.test(f.name)), 'broken build: the 960 px grip is hidden'); console.log('PASS (expected broken)'); }
  else { assert.equal(report.failures.length, 0, 'all checks pass'); console.log('PASS'); }
})().catch(e => { console.error(e); process.exit(1); });
