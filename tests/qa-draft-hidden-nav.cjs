'use strict';
// A draft in a phone chat while the navigation is hidden (swipe down from the orb), wizard-ux issue 3348, in a real
// Chromium: the whole phone shell from web/ on a fake origin (Playwright routes, no port), every write refused. The
// swipe-up handle's strip (styles.css .zen-edge, 24 px + the safe area) lay over the message box, so with the keyboard
// up the last line of a wrapped draft, + and Send took no touch. With 0 px and 34 px safe areas, for a draft of 1, 2, 4
// and 12 lines, keyboard up, hidden and up again, and after a reply arrives: every visible line, + and Send answer a
// touch, a tap on the last line puts the caret there and a drag from it selects through it; with the keyboard down the
// handle still brings the navigation back.
// Env: playwright via tools/qa-playwright.cjs, QA_WEB (web/ folder, default ./web), SAFE (default 0,34), W, H, KB
// (keyboard height), LINES (drafts, default 1,2,4,12), QA_ENGINE (chromium or webkit: mouse swipes there), DOC=1 (the Android app's document-scrolled thread), OUT (screenshots dir).
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const ENGINE = process.env.QA_ENGINE || 'chromium', engine = require('../tools/qa-playwright.cjs')[ENGINE];
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const W = +(process.env.W || 393), H = +(process.env.H || 852), KB = +(process.env.KB || 380), OUT = process.env.OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://draft-zen.invalid', prefix = '/wizard-os-home/';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const msgs = [['user', 'Plan the garden'], ['assistant', 'Tomatoes by the wall.']];
const raw = () => ({ id: 't-1', title: 'Garden plan', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5 + msgs.length * 1e4), updatedAt: iso(now - 6e5 + msgs.length * 1e4), last_active: (now - 6e5) / 1000 + msgs.length * 10,
  message_count: msgs.length, messageCount: msgs.length, preview: msgs.at(-1)[1], archived: false, tags: [] });
const L = 'Please move the tomatoes ', DRAFTS = { 1: 'Move them', 2: 'Please move the tomatoes to the sunny side', 4: 'Please move the tomatoes to the sunny side and put the basil next to them, then water it all on Friday and tell me', 12: L.repeat(12).trim() };
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };

(async () => {
  const browser = await engine.launch(), errors = [], writes = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' + (process.env.DOC ? ' WizardOS-DocScroll' : '') });
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(() => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.zenTips': '3', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
    });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        writes.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'fixture refuses writes' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
      }
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [raw()], has_more: false } });
      if (p === '/wizard/hermes/api/sessions/t-1/messages') return r.fulfill({ json: { messages: msgs.map(([role, content], i) => ({ role, content, timestamp: now / 1000 - 600 + i * 10 })) } });
      if (p === '/wizard/hermes/api/sessions/t-1') return r.fulfill({ json: { session: raw() } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    const shot = async n => { if (OUT) await page.screenshot({ path: path.join(OUT, n + '.png') }); };
    const touch = async pts => { const c = await ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
      for (const p of pts.slice(1)) { await nap(20); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); }
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach(); };
    // The swipes that hide and show the navigation; WebKit has no touch-drag emulation, so there the mouse draws them.
    const swipe = async pts => { if (ENGINE === 'chromium') return touch(pts); await page.mouse.move(pts[0].x, pts[0].y); await page.mouse.down(); for (const p of pts.slice(1)) { await nap(20); await page.mouse.move(p.x, p.y); } await page.mouse.up(); };
    const zen = () => page.evaluate(() => document.querySelector('#device').classList.contains('zen'));
    // The message box as the person sees it: each visible line, + and Send, and what a touch there lands on.
    const look = () => page.evaluate(() => {
      const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
      const ta = [...document.querySelectorAll('.ch-compose textarea')].find(seen); if (!ta) return null;
      const f = ta.closest('.ch-compose'), r = ta.getBoundingClientRect(), cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2, pt = parseFloat(cs.paddingTop) + ta.clientTop, pl = parseFloat(cs.paddingLeft) + ta.clientLeft;
      const n = ta.value.length < 20 ? 1 : Math.round((ta.scrollHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / lh), lines = [], what = h => h ? h.id || h.className || h.tagName : null;
      for (let i = 0; i < n; i++) { const y = r.top + pt + (i + .5) * lh - ta.scrollTop; if (y - lh * .4 < r.top || y + lh * .4 > r.bottom) continue; // cut off by the box's own scroll
        const bad = []; for (const fx of [.02, .25, .5, .75, .95]) for (const dy of [-.35, 0, .35]) { const x = r.left + pl + (r.width - 2 * pl) * fx, h = document.elementFromPoint(x, y + dy * lh); if (h !== ta) bad.push(what(h)); }
        lines.push({ i, y, bad: [...new Set(bad)] }); }
      const btn = s => { const b = [...f.querySelectorAll(s)].find(seen); if (!b) return null; const q = b.getBoundingClientRect(), bad = [];
        for (const fy of [.2, .5, .8]) { const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height * fy); if (!(h === b || b.contains(h))) bad.push(what(h)); } return { bad }; };
      const edge = document.querySelector('#zenEdge'), e = edge.getBoundingClientRect();
      return { n, lines, x: r.left + pl + 20, plus: btn('[data-chattach]'), send: btn('.ch-send'), ta: [r.top, r.bottom], form: [f.getBoundingClientRect().top, f.getBoundingClientRect().bottom], edge: seen(edge) ? [e.top, e.bottom] : null, vh: innerHeight,
        focus: document.activeElement === ta, value: ta.value, sel: [ta.selectionStart, ta.selectionEnd] };
    });
    const clear = (s, name) => { ok(s && s.lines.length && s.lines.every(l => !l.bad.length), `${name}: every visible line of the draft takes a touch`, s && { n: s.n, bad: s.lines.filter(l => l.bad.length), ta: s.ta, edge: s.edge });
      ok(s?.plus && s?.send && !s.plus.bad.length && !s.send.bad.length, `${name}: + and Send take a touch`, s && { plus: s.plus, send: s.send, edge: s.edge }); };
    const keyboard = async up => { await page.setViewportSize({ width: W, height: up ? H - KB : H }); await nap(500); };

    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.locator('#dock .sec-tile[data-sec="chats"]').filter({ visible: true }).first().tap(); await nap(1200);
    await page.locator('[data-chopen="t-1"]').filter({ visible: true }).first().tap();
    const box = page.locator('.ch-compose textarea').filter({ visible: true }).first(); await box.waitFor({ timeout: 10000 }); await nap(800);
    for (const sb of (process.env.SAFE || '0,34').split(',').map(Number)) {
      await page.evaluate(sb => { let s = document.querySelector('#qaSafe'); if (!s) { s = document.createElement('style'); s.id = 'qaSafe'; document.head.appendChild(s); } s.textContent = `html:root{--safe-b:${sb}px !important}`; }, sb);
      await nap(400);
      const orb = await page.evaluate(() => { const r = document.querySelector('#orbWrap').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await swipe([orb, { x: orb.x, y: orb.y + 20 }, { x: orb.x, y: orb.y + 45 }, { x: orb.x, y: orb.y + 70 }]); await nap(2800);
      ok(await zen(), `safe ${sb}: a swipe down from the orb hides the navigation`);
      for (const n of (process.env.LINES || Object.keys(DRAFTS).join()).split(',')) {
        const name = `safe ${sb}, ${n}-line draft`;
        await box.tap(); await keyboard(true); await box.fill(DRAFTS[n]); await nap(300);
        let s = await look(); await shot(`safe${sb}-${n}-1-typing`); ok((n > 4 ? s.n : s.lines.length) === +n && s.focus, `${name}: the draft has ${n} lines, keyboard up`, { n: s.n, shown: s.lines.length, focus: s.focus }); clear(s, `${name}, keyboard up`);
        // A tap on the last line puts the caret there; a drag from it selects.
        await box.evaluate(t => t.setSelectionRange(0, 0)); await box.evaluate(t => { t.scrollTop = t.scrollHeight; }); await nap(100); s = await look();
        const last = s.lines.at(-1), lineStart = Math.floor(s.value.length * (s.n - 1) / s.n * .75);
        await page.touchscreen.tap(s.x, last.y); await nap(300); const c = await look();
        ok(c.focus && c.sel[0] === c.sel[1] && c.sel[0] >= lineStart && (+n === 1 || c.sel[0] > 0), `${name}: a tap on the last line puts the caret on it`, { sel: c.sel, from: lineStart });
        // (Chromium's emulated long-press selects nothing in a field, first line included: the drag uses the mouse.)
        await page.mouse.move(s.x + 40, last.y); await page.mouse.down(); await page.mouse.move(s.x + 10, last.y, { steps: 4 }); await page.mouse.move(s.x - 18, s.lines[0].y, { steps: 6 }); await page.mouse.up(); await nap(200); const h = await look();
        ok(h.sel[1] > h.sel[0] && h.sel[1] > lineStart && (s.lines[0].i || h.sel[0] === 0), `${name}: a drag from the last line up selects through it`, { sel: h.sel }); await shot(`safe${sb}-${n}-2-selected`);
        // A slow press on + takes the focus from the draft: the box waits for the release, so the press still counts.
        const at = await page.locator('.ch-compose [data-chattach]').filter({ visible: true }).first().boundingBox(), picker = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false);
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await page.mouse.down(); await nap(600); await page.mouse.up();
        ok(await picker, `${name}: a slow mouse press on + opens the file picker`); await box.evaluate(t => t.focus());
        // A reply arrives while the draft is open.
        msgs.push(['assistant', 'Update ' + msgs.length]); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await nap(900);
        clear(await look(), `${name}, after a chat update`);
        // Keyboard away, then up again by a tap on the last line.
        await box.evaluate(t => t.blur()); await keyboard(false); s = await look(); await shot(`safe${sb}-${n}-3-keyboard-down`);
        clear(s, `${name}, keyboard down`); ok(s.edge && s.edge[1] - s.edge[0] >= 24, `${name}, keyboard down: the swipe-up handle is there`, s.edge);
        await page.touchscreen.tap(s.x, s.lines.at(-1).y); await nap(200); await keyboard(true); s = await look();
        ok(s.focus && s.value === DRAFTS[n], `${name}: a tap on the last line opens the keyboard again, draft intact`, { focus: s.focus }); clear(s, `${name}, keyboard up again`);
        ok(await zen(), `${name}: the navigation stays hidden`);
        await box.evaluate(t => t.blur()); await keyboard(false);
      }
      const s = await look(), y = s.edge[1] - 8; await swipe([0, 12, 26, 40, 60].map(d => ({ x: W / 2, y: y - d }))); await nap(900);
      ok(!(await zen()), `safe ${sb}: a swipe up from the handle brings the navigation back`);
      clear(await look(), `safe ${sb}, normal navigation`);
    }
    ok(!errors.length, 'no page errors', errors); ok(!writes.length, 'nothing sent', writes);
  } catch (e) { fail.push('threw: ' + e.message); console.log('FAIL threw: ' + e.stack); }
  finally { await browser.close().catch(() => {}); }
  console.log(fail.length ? `RESULT FAIL (${fail.length})` : 'RESULT PASS'); process.exit(fail.length ? 1 : 0);
})();
