'use strict';
// Swipe away any pop-up (wizard-ux issue 2596; on for everyone). The real shells on a disposable synthetic box
// (every write but the archive/restore PATCH refused, service workers blocked), real touches through CDP on the
// phone (412 x 915) and a real mouse on the desktop.
//   phone:
//     1. archive a chat from the list: the Undo follows a sideways swipe and is gone at once on release (> 90 px); the
//        chat stays archived (no restore sent) and the next tap on Sent opens Sent;
//     2. a short drag (< 30 px) springs back; tapping Undo still restores;
//     3. a finger held on the Undo keeps it past its 5 s timer; it goes on its own after the finger lifts;
//     4. the shell toast swipes away sideways and up, and a held finger keeps it past its timer;
//     5. a WosNotify banner swipes away (up or sideways), never calls its onClose, and a held finger keeps it;
//   desktop: a mouse drag dismisses the toast and a WosNotify card; the card's × still closes it.
//   ai-desktop (wizard-ux issue 2658; QA_ENGINES=chromium,webkit, QA_WEBKIT=<pw_run.sh> for a WebKit without system
//     libraries): the AI apps view at 1440 x 900, its tidy toast raised by the real tidy (an app unused for 3 days):
//     its words are unselectable; a 120 px mouse drag across them moves it and it is hidden within 500 ms of release,
//     with no words selected and no selection menu at any point; a press that does not move keeps it past its 8 s
//     timer; Undo still reopens the app;
//   ai-phone (393 px): the phone AI apps toast (.ah-toast, the layout's own CSS and toast part) goes with a real
//     touch swipe the same way.
// QA_OUT=<dir> saves screenshots. QA_WEB=<checkout>/web points at another build. QA_EXPECT=broken prints the
// failures instead of failing (run against main to show the probe catches the missing gesture).
const pw = require('../tools/qa-playwright.cjs'), { chromium } = pw;
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://swipe-away-2596.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const BROKEN = process.env.QA_EXPECT === 'broken';
const CASES = (process.env.QA_CASES || 'phone,desktop,ai-desktop,ai-phone').split(',');
const ENGINES = (process.env.QA_ENGINES || 'chromium').split(',');
const nap = ms => new Promise(r => setTimeout(r, ms)), now = Date.now(), iso = t => new Date(t).toISOString(), M = 60e3;
const fails = [];
const raw = (id, title, at, text) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: at / 1000, message_count: 2, messageCount: 2,
  preview: text, latest_message: { role: 'assistant', content: text, timestamp: at / 1000 }, last_assistant_at: iso(at), archived: false });
// ---- the AI apps view's tidy toast (wizard-ux issue 2658) ----
async function aiApps(name, engine) {
  const phone = name === 'ai-phone', tag = `${name}/${engine}`;
  const check = (c, what, extra) => { const line = `${tag}: ${what}${extra === undefined ? '' : ' ' + JSON.stringify(extra)}`; console.log((c ? 'ok   ' : 'FAIL ') + line); if (!c) { fails.push(line); if (!BROKEN) assert.ok(c, line); } };
  const browser = await pw[engine].launch({ headless: true, ...(engine === 'webkit' && process.env.QA_WEBKIT ? { executablePath: process.env.QA_WEBKIT } : {}) });
  try {
    const ctx = await browser.newContext({ viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block',
      ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } : {}) });
    await ctx.routeWebSocket('**/*', ws => ws.close());
    await ctx.addInitScript(({ phone }) => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.skin': 'nebula', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
      // The next load finds every open app last used 3 days ago (Tidy: 24 h), none of them beside the chat.
      if (sessionStorage.getItem('qa.age')) {
        sessionStorage.removeItem('qa.age');
        const K = 'wos.skin.layout:ai-apps.used', u = JSON.parse(localStorage.getItem(K) || '{}');
        for (const k of Object.keys(u)) u[k] = Date.now() - 3 * 864e5;
        localStorage.setItem(K, JSON.stringify(u)); localStorage.removeItem('wos.skin.layout:ai-apps.beside');
      }
    }, { phone });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname; if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
      if (p.startsWith(prefix)) { const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html'); if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f }); return r.fulfill({ status: 404, body: 'none' }); }
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const pg = await ctx.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message));
    const shot = async n => { if (out) await pg.screenshot({ path: path.join(out, `${name}-${engine}-${n}.png`) }); };
    const boot = () => pg.waitForFunction(phone => (window.__wux || window.__wos) && window.WosExperience?.state && !window.WosExperience.state.busy && (phone || document.documentElement.dataset.aiApps === 'desktop'), phone, { timeout: 30000 });
    await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html')); await boot();
    await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const T = phone ? '.ah-toast' : '.aad-toast', W = T + '-w';
    const st = () => pg.evaluate(T => { const t = document.querySelector(T), s = getSelection(), r = t?.getBoundingClientRect(); return { shown: !!t && !t.hidden && !!t.getClientRects().length, x: r ? Math.round(r.left) : 0, sel: String(s), collapsed: s.isCollapsed || !String(s).trim(), menu: !!window.WosSelMenu?.state?.open }; }, T);
    const at = () => pg.evaluate(W => { const r = document.querySelector(W).getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; }, W);
    let raise;
    if (phone) {
      // The phone shell does not wear the AI apps view today (desktop only, core/skin-host.js), so its toast is built
      // here as layouts/ai-apps/layout.js builds it: the layout's own CSS and toast part, in the real phone page.
      await pg.evaluate(async () => {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'layouts/ai-apps/layout.css'; document.head.append(css);
        await new Promise(r => { css.onload = r; setTimeout(r, 3000); });
        document.documentElement.dataset.layout = 'ai-apps';
        const { tidyToastAway, tidyWords } = await import(new URL('layouts/ai-apps/parts.js', location.href).href);
        const toast = document.createElement('div'); toast.className = 'ah-toast'; toast.setAttribute('role', 'status'); toast.hidden = true;
        const w = document.createElement('span'); w.className = 'ah-toast-w'; const u = document.createElement('button'); u.className = 'ah-toast-u'; u.type = 'button'; u.textContent = 'Undo';
        toast.append(w, u); (document.getElementById('device') || document.body).append(toast);
        const after = (ms, f) => { const id = setTimeout(f, ms); return () => clearTimeout(id); };
        const t = tidyToastAway ? tidyToastAway(toast, after) : { set: (f, ms) => after(ms, f) };
        window.__qaRaise = () => { w.textContent = tidyWords(1, '24h'); toast.hidden = false; t.set(() => { toast.hidden = true; }, 8000); };
      });
      raise = async () => { await pg.evaluate(() => window.__qaRaise()); await nap(400); };
    } else {
      // The real tidy: an app opened, the chat in front, the next load finds it unused for 3 days and closes it.
      raise = async () => {
        await pg.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP.troubleshooter)); await nap(1200);
        await pg.evaluate(() => __wux.openThread('qa-none')); await nap(1500);
        await pg.evaluate(() => sessionStorage.setItem('qa.age', '1'));
        await pg.reload(); await boot(); await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await pg.waitForSelector(T + ':not([hidden])', { timeout: 20000 }); await nap(400);
      };
    }
    await raise(); await shot('toast');
    const us = await pg.evaluate(T => [...document.querySelectorAll(`${T}, ${T} *`)].map(n => getComputedStyle(n).userSelect || getComputedStyle(n).webkitUserSelect), T);
    check(us.length && us.every(v => v === 'none'), 'the toast and its words have user-select: none', us);
    // 1. a 120 px drag (mouse; a finger on the phone) across its words
    const a = await at(), s0 = await st(); let mid = null; const during = [];
    const touch = phone ? await ctx.newCDPSession(pg) : null, finger = (type, pts) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    if (phone) await finger('touchStart', [{ x: a.x, y: a.y }]); else { await pg.mouse.move(a.x, a.y); await pg.mouse.down(); }
    for (let i = 1; i <= 10; i++) {
      if (phone) await finger('touchMove', [{ x: a.x + 12 * i, y: a.y }]); else await pg.mouse.move(a.x + 12 * i, a.y);
      await nap(16); const s = await st(); during.push(s); if (i === 5) { mid = s; await shot('mid-drag'); }
    }
    if (phone) await finger('touchEnd', []); else await pg.mouse.up();
    const t0 = Date.now(); let goneMs = Infinity;
    while (Date.now() - t0 < 1000) { const s = await st(); during.push(s); if (!s.shown) { goneMs = Date.now() - t0; break; } await nap(20); }
    check(mid && mid.x > s0.x + 30, 'the toast follows the drag', { from: s0.x, mid: mid?.x });
    check(goneMs <= 500, 'a 120 px drag puts it away: hidden within 500 ms of release', { ms: goneMs });
    await nap(600); during.push(await st());
    check(during.every(s => s.collapsed), 'no words are selected at any point', during.filter(s => !s.collapsed)[0]);
    check(during.every(s => !s.menu), 'the selection menu never opens', during.filter(s => s.menu)[0]);
    // 2. a press that does not move keeps it past its 8 s timer, and it still goes after the release
    await raise(); const h = await at();
    if (phone) { await finger('touchStart', [{ x: h.x, y: h.y }]); await nap(9000); } else { await pg.mouse.move(h.x, h.y); await pg.mouse.down(); await nap(9000); }
    check((await st()).shown, 'a press that does not move keeps it past its 8 s timer');
    if (phone) await finger('touchEnd', []); else await pg.mouse.up();
    await nap(400); check((await st()).shown, 'it is still there right after the release');
    await nap(8800); check(!(await st()).shown, 'it goes on its own after the release (the rest of its 8 s)');
    // 3. Undo still takes a click (desktop: the real Undo reopens the app it closed)
    if (!phone) {
      await raise();
      const b = await pg.evaluate(() => { const r = document.querySelector('.aad-toast-u').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await pg.mouse.click(b.x, b.y); await nap(1200);
      const back = await pg.evaluate(() => Object.values(JSON.parse(localStorage.getItem('wux.desk.wins') || '{}')).some(w => w.appId === 'troubleshooter'));
      check(!(await st()).shown && back, 'Undo still works on click: the toast goes and the app is open again', { back });
    }
    check(!errors.length, 'no page errors', errors);
    await ctx.close();
  } finally { await browser.close(); }
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const name of CASES.filter(n => !n.startsWith('ai-'))) {
      const phone = name.startsWith('phone');
      const check = (c, what, extra) => { const line = `${name}: ${what}${extra === undefined ? '' : ' ' + JSON.stringify(extra)}`; console.log((c ? 'ok   ' : 'FAIL ') + line); if (!c) { fails.push(line); if (!BROKEN) assert.ok(c, line); } };
      const T = { 'qa-a': raw('qa-a', 'Garden plan', now - 3 * M, 'Tomatoes by the wall.'), 'qa-b': raw('qa-b', 'Pay the plumber', now - 9 * M, 'Paid.'), 'qa-c': raw('qa-c', 'Book the dentist', now - 20 * M, 'Tuesday works.') };
      const patches = [];
      const ctx = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } : {}) });
      await ctx.routeWebSocket('**/*', ws => ws.close());
      await ctx.addInitScript(({ phone }) => {
        if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.skin': 'nebula', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
      }, { phone });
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
        check(!!(await box('.ch-undo')), 'a finger held on the Undo keeps it past its 5 s timer');
        // The hold paused the timer: what was left (about 4.8 s) runs from the lift.
        await nap(8600);
        check(!(await box('.ch-undo')), 'after the finger lifts it still goes on its own (the rest of its 5 s)');
        await pg.evaluate(() => __wos.closeSheets?.(true)); await nap(400);
      }
      // ---- the shell toast ----
      const say = (ms = 2200) => pg.evaluate(ms => (window.__wos || window.__wux).toast('✓', 'Saved', ms), ms);
      await say(); await nap(400);
      const t0 = await box(toastSel); await shot('toast');
      if (t0) await drag(t0.cx, t0.cy, 160, 0, { shot: 'toast-mid-swipe' }); await nap(250);
      const tGone = !(await box(toastSel)) || (await box(toastSel)).op < 0.05;
      check(tGone, 'the toast swipes away sideways');
      await nap(500); await say(); await nap(400); const t1 = await box(toastSel);
      await drag(t1.cx, t1.cy, 0, -110); await nap(250);
      const g = await box(toastSel); check(!g || g.op < 0.05, 'the toast swipes away upward');
      await nap(500); await say(1500); await nap(300); const t2 = await box(toastSel);
      await press(t2.cx, t2.cy, 2600);
      const held = await box(toastSel); check(!!held && held.op > 0.5, 'a held finger keeps the toast past its 1.5 s timer');
      await nap(2600); const later = await box(toastSel); check(!later || later.op < 0.05, 'the toast still goes after the finger lifts');
      // ---- a WosNotify banner / card ----
      await pg.evaluate(() => { window.__closed = 0; window.WosNotify.show({ id: 'qa-n', icon: '✦', title: 'Calendar', body: 'Dentist at 3 pm', ms: 2500, onClose: () => { window.__closed++; } }); });
      await nap(500);
      const n0 = await box('.wz-nx'); await shot('notify');
      if (n0) await drag(n0.cx - 40, n0.cy, phone ? 0 : 150, phone ? -110 : 0, { shot: 'notify-mid-swipe' }); await nap(60);
      const nLeft = await pg.evaluate(() => !!document.querySelector('.wz-nx:not(.out)'));
      check(!nLeft, `the notice swipes away (${phone ? 'up' : 'sideways'})`);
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
      check(!errors.length, 'no page errors', errors);
      await ctx.close();
    }
    for (const name of CASES.filter(n => n.startsWith('ai-'))) for (const engine of name === 'ai-desktop' ? ENGINES : ['chromium']) await aiApps(name, engine);
  } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  if (fails.length && !BROKEN) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
