'use strict';
// Swipe away any pop-up (wizard-ux issue 2596, switch wizard/swipe-away, off by default). The real shells on a
// disposable synthetic box (every write but the archive/restore PATCH refused, service workers blocked), real touches
// through CDP on the phone (412 x 915) and a real mouse on the desktop.
//   phone, switch on:
//     1. archive a chat from the list: the Undo follows a sideways swipe and is gone at once on release (> 90 px); the
//        chat stays archived (no restore sent) and the next tap on Sent opens Sent;
//     2. a short drag (< 30 px) springs back; tapping Undo still restores;
//     3. a finger held on the Undo keeps it past its 8 s timer; it goes on its own after the finger lifts;
//     4. the shell toast swipes away sideways and up, and a held finger keeps it past its timer;
//     5. a WosNotify banner swipes away (up or sideways), never calls its onClose, and a held finger keeps it;
//   phone, switch off: the same swipe leaves the Undo, the toast and the banner where they were (today's behaviour);
//   desktop, switch on: a mouse drag dismisses the toast and a WosNotify card; the card's × still closes it.
// QA_OUT=<dir> saves screenshots. QA_WEB=<checkout>/web points at another build. QA_EXPECT=broken prints the
// failures instead of failing (run against main to show the probe catches the missing gesture).
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://swipe-away-2596.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const BROKEN = process.env.QA_EXPECT === 'broken', ID = 'wizard/swipe-away';
const CASES = (process.env.QA_CASES || 'phone-on,phone-off,desktop-on').split(',');
const nap = ms => new Promise(r => setTimeout(r, ms)), now = Date.now(), iso = t => new Date(t).toISOString(), M = 60e3;
const fails = [];
const raw = (id, title, at, text) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: at / 1000, message_count: 2, messageCount: 2,
  preview: text, latest_message: { role: 'assistant', content: text, timestamp: at / 1000 }, last_assistant_at: iso(at), archived: false });
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const name of CASES) {
      const phone = name.startsWith('phone'), on = name.endsWith('-on');
      const check = (c, what, extra) => { const line = `${name}: ${what}${extra === undefined ? '' : ' ' + JSON.stringify(extra)}`; console.log((c ? 'ok   ' : 'FAIL ') + line); if (!c) { fails.push(line); if (!BROKEN) assert.ok(c, line); } };
      const T = { 'qa-a': raw('qa-a', 'Garden plan', now - 3 * M, 'Tomatoes by the wall.'), 'qa-b': raw('qa-b', 'Pay the plumber', now - 9 * M, 'Paid.'), 'qa-c': raw('qa-c', 'Book the dentist', now - 20 * M, 'Tuesday works.') };
      const patches = [];
      const ctx = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } : {}) });
      await ctx.routeWebSocket('**/*', ws => ws.close());
      const mix = on ? { [ID]: true } : {};
      await ctx.addInitScript(({ phone, mix }) => {
        if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.skin': 'nebula', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
          'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
      }, { phone, mix });
      await ctx.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
        if (u.origin !== origin) return r.abort();
        if (!['GET', 'HEAD'].includes(method)) {
          const body = (() => { try { return q.postDataJSON() || {}; } catch (_) { return {}; } })();
          const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
          if (method === 'PATCH' && pm && T[decodeURIComponent(pm[1])]) { const s = T[decodeURIComponent(pm[1])]; patches.push({ id: s.id, ...body }); if ('archived' in body) s.archived = !!body.archived; return r.fulfill({ json: { session: s } }); }
          if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: body.state } });
          return r.fulfill({ status: 405, json: { error: 'refused by test' } });
        }
        if (p.startsWith(prefix)) {
          const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html');
          if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f });
          return r.fulfill({ status: 404, body: 'none' });
        }
        if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.values(T), has_more: false } });
        const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
        if (m) { const s = T[decodeURIComponent(m[1])]; if (!s) return r.fulfill({ status: 404, json: {} }); return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Hi', timestamp: s.last_active - 60 }, { role: 'assistant', content: s.preview, timestamp: s.last_active }] } : { session: s } }); }
        if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
        if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        return r.fulfill({ json: ownerRead(p) });
      });
      const pg = await ctx.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message));
      const cdp = phone ? await ctx.newCDPSession(pg) : null;
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
      // A finger (phone) or the mouse (desktop): down, `steps` moves one frame apart, optionally hold, up.
      const drag = async (x, y, dx, dy, { steps = 12, ms = 16, hold = 0, shot = '' } = {}) => {
        if (phone) await touch('touchStart', [{ x, y }]); else { await pg.mouse.move(x, y); await pg.mouse.down(); }
        for (let i = 1; i <= steps; i++) {
          const px = x + dx * i / steps, py = y + dy * i / steps;
          if (phone) await touch('touchMove', [{ x: px, y: py }]); else await pg.mouse.move(px, py);
          await nap(ms);
          if (shot && out && i === Math.round(steps / 2)) await pg.screenshot({ path: path.join(out, `${name}-${shot}.png`) });
        }
        if (hold) await nap(hold);
        if (phone) await touch('touchEnd', []); else await pg.mouse.up();
      };
      const press = async (x, y, ms) => { if (phone) { await touch('touchStart', [{ x, y }]); await nap(ms); await touch('touchEnd', []); } else { await pg.mouse.move(x, y); await pg.mouse.down(); await nap(ms); await pg.mouse.up(); } };
      const tap = async (x, y) => { if (phone) { await touch('touchStart', [{ x, y }]); await touch('touchEnd', []); } else await pg.mouse.click(x, y); };
      const box = sel => pg.evaluate(s => { const e = [...document.querySelectorAll(s)].find(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, op: +getComputedStyle(e).opacity }; }, sel);
      const shot = async n => { if (out) await pg.screenshot({ path: path.join(out, `${name}-${n}.png`) }); };
      await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
      await pg.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state && !window.WosExperience.state.busy, null, { timeout: 30000 });
      await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      await pg.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
      if (on) await pg.waitForFunction(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID, { timeout: 15000 });
      await nap(600);
      const toastSel = '#toast.show, #toast.on';
      if (phone) {
        // ---- the archive Undo ----
        await pg.evaluate(() => __wos.openSheet('inbox'));
        await pg.waitForFunction(() => [...document.querySelectorAll('[data-sid="qa-a"], [data-chsid="qa-a"], [data-id="qa-a"]')].some(n => n.getClientRects().length) || document.querySelector('.ch-list'), null, { timeout: 15000 });
        await nap(500);
        // Archive from the list: the row's menu › Archive (the Undo then sits in the row's slot, wizard-ux#2595).
        const archive = async sid => { await pg.locator(`.ch-list [data-chopen="${sid}"]`).first().dispatchEvent('contextmenu'); await pg.locator('[data-rsact="done"]').first().click(); };
        await archive('qa-a');
        await pg.waitForSelector('.ch-undo', { timeout: 5000 }); await nap(200);
        const u0 = await box('.ch-undo'); await shot('undo');
        const mid = await (async () => { let m = null; const x = u0.x + 30, y = u0.cy; await touch('touchStart', [{ x, y }]); for (let i = 1; i <= 12; i++) { await touch('touchMove', [{ x: x + 150 * i / 12, y }]); await nap(16); if (i === 6) { m = await box('.ch-undo'); if (out) await pg.screenshot({ path: path.join(out, `${name}-undo-mid-swipe.png`) }); } } await touch('touchEnd', []); return m; })();
        await nap(250);
        const gone = !(await box('.ch-undo'));
        if (on) {
          check(mid && mid.x > u0.x + 50, 'the Undo follows the finger sideways', { from: u0.x, mid: mid?.x });
          check(gone, 'a 150 px sideways swipe dismisses the Undo at once');
          await nap(500);
          check(!patches.some(x => x.id === 'qa-a' && x.archived === false), 'the chat stays archived (no restore sent)', patches);
          const sent = await box('[data-chpill="sent"], [data-chtab="sent"]');
          if (sent) { await tap(sent.cx, sent.cy); await nap(500); const tabOn = await pg.evaluate(() => { const b = [...document.querySelectorAll('[data-chpill="sent"], [data-chtab="sent"]')].find(n => n.getClientRects().length); return !!b && b.getAttribute('aria-selected') === 'true'; }); check(tabOn, 'the next tap on Sent opens Sent'); const ib = await box('[data-chpill="inbox"], [data-chtab="inbox"]'); await tap(ib.cx, ib.cy); await nap(400); }
          else { console.log(await pg.evaluate(() => [...document.querySelectorAll('[data-chtab], .ch-tabbar, [role=tab]')].map(n => n.outerHTML.slice(0, 160) + ' rects=' + n.getClientRects().length).join('\n'))); check(false, 'found the Sent tab'); }
          // 2. short drag springs back, Undo still restores
          await archive('qa-b'); await pg.waitForSelector('.ch-undo', { timeout: 5000 }); await nap(200);
          const u1 = await box('.ch-undo');
          await drag(u1.x + 30, u1.cy, 20, 0, { steps: 6, ms: 60 }); await nap(400);
          const u2 = await box('.ch-undo');
          check(u2 && Math.abs(u2.x - u1.x) < 2, 'a 20 px drag springs back', { before: u1?.x, after: u2?.x });
          const b = await box('.ch-undo [data-chundo]'); await tap(b.cx, b.cy); await nap(900);
          check(patches.some(x => x.id === 'qa-b' && x.archived === false) && !(await box('.ch-undo')), 'tapping Undo still restores the chat', patches);
          // 3. a held finger keeps it past its 5 s timer
          await archive('qa-c'); await pg.waitForSelector('.ch-undo', { timeout: 5000 }); await nap(200);
          const u3 = await box('.ch-undo'); await press(u3.x + 30, u3.cy, 9000);
          check(!!(await box('.ch-undo')), 'a finger held on the Undo keeps it past its 8 s timer');
          // The hold paused the timer: what was left (about 7.8 s) runs from the lift.
          await nap(8600);
          check(!(await box('.ch-undo')), 'after the finger lifts it still goes on its own (the rest of its 8 s)');
        } else {
          check(!!(await box('.ch-undo')) && (!mid || Math.abs(mid.x - u0.x) < 2), 'switch off: the Undo stays put under a swipe', { from: u0.x, mid: mid?.x });
        }
        await pg.evaluate(() => __wos.closeSheets?.(true)); await nap(400);
      }
      // ---- the shell toast ----
      const say = (ms = 2200) => pg.evaluate(ms => (window.__wos || window.__wux).toast('✓', 'Saved', ms), ms);
      await say(); await nap(400);
      const t0 = await box(toastSel); await shot('toast');
      if (t0) await drag(t0.cx, t0.cy, 160, 0, { shot: 'toast-mid-swipe' }); await nap(250);
      const tGone = !(await box(toastSel)) || (await box(toastSel)).op < 0.05;
      check(on ? tGone : !tGone, on ? 'the toast swipes away sideways' : 'switch off: the toast stays under a swipe');
      if (on) {
        await nap(500); await say(); await nap(400); const t1 = await box(toastSel);
        await drag(t1.cx, t1.cy, 0, -110); await nap(250);
        const g = await box(toastSel); check(!g || g.op < 0.05, 'the toast swipes away upward');
        await nap(500); await say(1500); await nap(300); const t2 = await box(toastSel);
        await press(t2.cx, t2.cy, 2600);
        const held = await box(toastSel); check(!!held && held.op > 0.5, 'a held finger keeps the toast past its 1.5 s timer');
        await nap(2600); const later = await box(toastSel); check(!later || later.op < 0.05, 'the toast still goes after the finger lifts');
      }
      // ---- a WosNotify banner / card ----
      await pg.evaluate(() => { window.__closed = 0; window.WosNotify.show({ id: 'qa-n', icon: '✦', title: 'Calendar', body: 'Dentist at 3 pm', ms: 2500, onClose: () => { window.__closed++; } }); });
      await nap(500);
      const n0 = await box('.wz-nx'); await shot('notify');
      if (n0) await drag(n0.cx - 40, n0.cy, phone ? 0 : 150, phone ? -110 : 0, { shot: 'notify-mid-swipe' }); await nap(60);
      const nLeft = await pg.evaluate(() => !!document.querySelector('.wz-nx:not(.out)'));
      check(on ? !nLeft : nLeft, on ? `the notice swipes away (${phone ? 'up' : 'sideways'})` : 'switch off: the notice stays under a swipe');
      if (on) {
        check(await pg.evaluate(() => window.__closed === 0), 'a swipe only hides: its onClose (the ×) is not called');
        await nap(400);
        await pg.evaluate(() => window.WosNotify.show({ id: 'qa-n2', icon: '✦', title: 'Mail', body: 'Two new', ms: 1500 })); await nap(400);
        const n1 = await box('.wz-nx'); await press(n1.cx - 40, n1.cy, 2600);
        check(await pg.evaluate(() => !!document.querySelector('.wz-nx:not(.out)')), 'a held finger keeps the notice past its 1.5 s timer');
        await nap(2200); check(await pg.evaluate(() => !document.querySelector('.wz-nx:not(.out)')), 'the notice still goes after the finger lifts');
        if (!phone) {
          await pg.evaluate(() => { window.__closed = 0; window.WosNotify.show({ id: 'qa-n3', title: 'Files', body: 'Saved', onClose: () => { window.__closed++; } }); }); await nap(400);
          const n2 = await box('.wz-nx'); await pg.mouse.move(n2.cx, n2.cy); await nap(200);
          const x = await box('.wz-nx .wz-nx-x'); await pg.mouse.click(x.cx, x.cy); await nap(400);
          check(await pg.evaluate(() => window.__closed === 1 && !document.querySelector('.wz-nx:not(.out)')), 'desktop: × still closes the card');
        }
      } else await pg.evaluate(() => window.WosNotify.clear());
      check(!errors.length, 'no page errors', errors);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  if (fails.length && !BROKEN) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
