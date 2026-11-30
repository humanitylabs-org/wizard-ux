'use strict';
// wizard-ux issue 2197 in a real browser: on the phone, a same-origin link tapped in a chat thread opens in the Apps
// section (the Apps tile lit, showing that app), not as a Review view beside the thread. Switch wizard/link-apps
// (QA_SWITCH=on|off, default on). A synthetic box with Messenger, Notes, Music and Calendar installed and one thread
// whose last reply links a Notes page, a non-app preview, Calendar by ?open= and Messenger. It taps each link the way
// a finger does and checks: the app in Apps (tile lit, its name on the tile, the current app, the old one a flip away),
// no review chrome, one Back to the thread at its reading place, Chats then Apps returns without a reload, the same
// app reused, Messenger goes to its own section, Back never exits, nothing opens beside the thread by itself.
// A link inside an app's frame that leaves its path follows the same rule. QA_SWITCH=off checks today's review desk. Synthetic transport only. Shots and a report go to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-link-apps.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-link-apps-evidence');
const SW = 'wizard/link-apps', ON = process.env.QA_SWITCH !== 'off';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const W = +(process.env.QA_W || 412), H = +(process.env.QA_H || 915);
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes'], ['wizard-music', 'Music'], ['wizard-calendar', 'Calendar']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const now = Math.floor(Date.now() / 1000);
const THREAD = { id: 'qa-link-apps-1', title: 'Link apps thread', source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - 600, last_active: now - 300, wizard_last_user_at: now - 400, wizard_last_assistant_at: now - 300, preview: 'Links' };
const THREAD2 = { ...THREAD, id: 'qa-link-apps-2', title: 'Another thread', last_active: now - 900, preview: 'Other' };
const filler = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of the reply, so the thread scrolls and has a reading place.`).join('\n\n');
const REPLY = `${filler}\n\nThe [Notes page](/notes/page/2), the [Clips preview](/morning-previews/clips-ux-overhaul/), [Calendar](/wizard-os-home/?open=wizard-calendar) and [Messenger](/messenger/).\n\n${filler}`;
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const report = [];
const ok = (c, name, extra) => { (c ? pass++ : fail++); report.push({ ok: !!c, name, extra }); console.log(c ? 'PASS' : 'FAIL', name, c || extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); };

async function boot(browser, skin) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: ANDROID });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, SW, ON, APPS }) => {
    if (window !== top) return;
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.rvCoached': 'true', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: ON ? { [SW]: true } : {} }) };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { skin, SW, ON, APPS });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (APPS.some(a => p.startsWith(a.url))) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width"><title>${p.split('/')[1]}</title><body style="margin:0;background:#26324d;color:#fff;font:22px system-ui"><h1 style="margin:24px">${p.split('/')[1]}</h1><p style="margin:24px">${p}</p><p style="margin:24px"><a id="qa-out" style="color:#9cf" href="/wizard-calendar/day/3">Calendar day 3</a></p><div style="height:3000px"></div></body>` });
    if (p.startsWith('/morning-previews/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width"><title>Clips redesign preview</title><body style="margin:0;background:#3a2a4d;color:#fff;font:22px system-ui"><h1 style="margin:24px">Clips redesign preview</h1><div style="height:3000px"></div></body>' });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences' && method === 'PUT') { Object.assign(prefs, JSON.parse(q.postData() || '{}')); return r.fulfill({ json: prefs }); }
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: [THREAD, THREAD2], has_more: false, limit: 100, offset: 0, snapshot: 'qa-link-apps' } });
    if (/^\/wizard\/hermes\/api\/sessions\/[^/]+\/messages$/.test(p)) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: THREAD.id, role: 'user', content: 'Show me the links', timestamp: now - 400 }, { id: 2, session_id: THREAD.id, role: 'assistant', content: REPLY, timestamp: now - 300 }] } });
    if (/^\/wizard\/hermes\/api\/sessions\/[^/]+$/.test(p)) return r.fulfill({ json: { session: p.endsWith(THREAD2.id) ? THREAD2 : THREAD } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => document.querySelector('.sec-tile'));
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors };
}

const state = page => page.evaluate(() => {
  const P = WizCore.phoneSections, d = __wos.desks[__wos.idx], w = d && __wos.wins[d.focus], el = w && document.querySelector(`.win[data-win="${w.id}"]`);
  let loc = ''; try { loc = el?.querySelector('iframe')?.contentWindow.location.pathname || ''; } catch (_) {}
  return { cur: P.current(), secs: P.sections(), apps: P.apps(), idx: __wos.idx, deskId: d?.id, sheet: __wos.sheet,
    front: d?.home ? 'home' : w ? (w.appId || w.app) + (w.thread ? ':' + w.thread : '') : '', title: el?.querySelector('.wbar .wt')?.textContent || '', loc,
    review: !!(el && (el.classList.contains('reviewing') || el.querySelector('.rv-tag') || el.querySelector('[data-wact="detach"]') || el.closest('.desk.review-desk'))), from: !!w?.from,
    bound: Object.values(__wos.wins).filter(x => x.bound).length, frames: Object.values(__wos.wins).filter(x => x.app === 'frame').map(x => x.appId + (x.from ? '*' : '')).sort(),
    tiles: [...document.querySelectorAll('.sec-tile')].map(b => ({ sec: b.dataset.sec, label: b.querySelector('.sec-nm').textContent, on: b.classList.contains('on') })),
    log: (__wos.back.log || []).slice(-3) };
});
const appsTile = s => s.tiles.find(t => t.sec === 'apps') || {};

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const { page, errors } = await boot(browser, skin), tag = `${W}-${skin}-${ON ? 'on' : 'off'}`;
      const cdp = await page.context().newCDPSession(page);
      const shot = s => page.screenshot({ path: path.join(out, `${tag}-${s}.png`) });
      const tap = async sec => { const b = await page.$(`.sec-tile[data-sec="${sec}"]`); const r = await b.boundingBox(); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await nap(800); };
      const chatsWid = () => page.evaluate(id => Object.values(__wos.wins).find(w => w.app === 'chats' && w.thread === id)?.id, THREAD.id);
      const scroller = async () => page.evaluate(wid => { const m = document.querySelector(`[data-chats="${wid}"] .ch-msgs`); let e = m; while (e && e !== document.body) { if (e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) return Math.round(e.scrollTop); e = e.parentElement; } return -1; }, await chatsWid());
      const tapLink = async text => {
        const loc = page.locator(`[data-chats="${await chatsWid()}"] .ch-msgs .msg.a a`, { hasText: text }).last();
        // scrolled to it by a finger (a touch scroll gesture), the way a person reads down to it
        for (let i = 0; i < 12; i++) {
          const b = await loc.boundingBox(); if (b && b.y > 160 && b.y < H - 260) break;
          const dy = b ? b.y - H * 0.45 : 400; if (process.env.QA_DEBUG) console.log("finger", i, b && Math.round(b.y), await scroller()); const d = Math.max(-420, Math.min(420, Math.round(dy))), x = Math.round(W / 2), y0 = Math.round(H * 0.55);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
          for (let k = 1; k <= 8; k++) { await nap(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - d * k / 8 }] }); }
          await nap(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(350);
        }
        await nap(250);
        const at = await scroller(), r = await loc.boundingBox(); await page.touchscreen.tap(r.x + Math.min(12, r.width / 2), r.y + r.height / 2); await nap(1500);
        return at;
      };
      const mark = () => page.evaluate(() => { for (const f of document.querySelectorAll('iframe.appframe')) try { f.contentWindow.__qaMark ||= Math.random(); } catch (_) {} });
      const marks = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('iframe.appframe')].map(f => { try { return [f.closest('[data-win]').dataset.win, f.contentWindow.__qaMark || '']; } catch (_) { return ['?', '']; } })));
      const back = async () => { await page.evaluate(() => __wos.onBack()); await nap(800); };
      try {
        // Music is the Apps section's app before any link is tapped (opened from the App selector, no trail).
        await page.evaluate(() => WizCore.deeplink.route(location.pathname + '?open=wizard-music')); await nap(1200);
        const s0 = await state(page); ok(s0.cur === 'apps' && s0.front === 'wizard-music', `${tag}: Music is in Apps first`, s0);
        await page.evaluate(id => __wos.openWizardThread(id), THREAD.id);
        await page.waitForFunction(id => { const w = Object.values(__wos.wins).find(x => x.app === 'chats' && x.thread === id); return w && document.querySelector(`[data-chats="${w.id}"] .ch-msgs .msg.a a`); }, THREAD.id, { timeout: 20000 });
        await nap(1500);
        const s1 = await state(page);
        ok(s1.cur === 'chats' && s1.front === 'chats:' + THREAD.id, `${tag}: the thread is open in Chats`, s1);
        if (ON) ok(s1.bound === 0, `${tag}: nothing opened beside the thread by itself`, s1);
        await shot('1-thread');
        const at = await tapLink('Notes page'); await mark();
        const s2 = await state(page); await shot('2-notes-link');
        if (!ON) {
          ok(['notes', 'link'].includes(s2.front) && s2.loc === '/notes/page/2' && s2.from && s2.review, `${tag}: switch off: the link opens today's review desk`, s2);
          ok(s2.cur === 'chats', `${tag}: switch off: the bar still lights Chats`, s2);
          await back(); const s3 = await state(page);
          ok(s3.front === 'chats:' + THREAD.id, `${tag}: switch off: Back lands on the thread`, s3);
          ok(errors.length === 0, `${tag}: no page errors`, errors.slice(0, 3));
          await page.context().close(); continue;
        }
        ok(s2.cur === 'apps' && s2.front === 'notes', `${tag}: 1 the Notes link opens Notes in the Apps section`, s2);
        ok(s2.loc === '/notes/page/2', `${tag}: 1 at the linked page`, s2);
        ok(appsTile(s2).on && appsTile(s2).label === 'Notes', `${tag}: 1 the Apps tile is lit and shows Notes`, s2.tiles);
        ok(!s2.from && !s2.review, `${tag}: 1 no review chrome (no REVIEW tag, amber edge, Open app)`, s2);
        ok(s2.secs.apps === s2.deskId, `${tag}: 1 Notes is the Apps section's current app`, s2);
        await back();
        const s3 = await state(page), at3 = await scroller();
        ok(s3.cur === 'chats' && s3.front === 'chats:' + THREAD.id, `${tag}: 1 one Back lands on the thread`, s3);
        ok(Math.abs(at3 - at) <= 4, `${tag}: 1 at its reading place (${at} -> ${at3})`, { at, at3 });
        await shot('3-back-thread');
        const m1 = await marks();
        await tap('apps'); const s4 = await state(page);
        ok(s4.front === 'notes' && JSON.stringify(await marks()) === JSON.stringify(m1), `${tag}: 1 Chats then Apps: Notes again, not reloaded`, s4);
        await page.evaluate(() => WizCore.phoneSections.flip()); await nap(900);
        const s5 = await state(page);
        ok(s5.front === 'wizard-music' && s5.cur === 'apps', `${tag}: 1 the tile flip goes back to Music`, s5);
        await page.evaluate(() => WizCore.phoneSections.flip()); await nap(900);
        // 2. a non-app page (a preview) opens as a plain page window in Apps, titled from the page
        await tap('chats'); await tapLink('Clips preview'); await nap(800);
        const s6 = await state(page); await shot('4-preview-link');
        ok(s6.cur === 'apps' && s6.front === 'link' && !s6.review && appsTile(s6).on, `${tag}: 2 the preview opens in Apps, no review chrome`, s6);
        ok(/clips redesign preview/i.test(s6.title) && /clips redesign preview/i.test(appsTile(s6).label), `${tag}: 2 titled from the page`, { title: s6.title, tile: appsTile(s6) });
        ok(!s6.frames.includes('wizard-music'), `${tag}: 2 keep-two: the oldest app (Music) closed`, s6.frames);
        await back(); const s7 = await state(page);
        ok(s7.front === 'chats:' + THREAD.id, `${tag}: 2 one Back lands on the thread`, s7);
        // 3. the same app again: its window is reused, at the linked page
        await tapLink('Notes page'); const s8 = await state(page);
        ok(s8.front === 'notes' && s8.frames.filter(x => x.startsWith('notes')).length === 1, `${tag}: 3 the same link reuses Notes' window`, s8);
        // Chats shows another thread meanwhile (a notification reuses its window): Back still lands on the link's thread
        await page.evaluate(id => __wos.openWizardThread(id), THREAD2.id); await nap(1200);
        await tap('apps'); await back(); const s8b = await state(page);
        ok(s8b.front === 'chats:' + THREAD.id, `${tag}: 3 Back lands on the thread the link was in, after Chats showed another`, s8b);
        await page.waitForFunction(id => { const w = Object.values(__wos.wins).find(x => x.app === 'chats' && x.thread === id); return w && document.querySelector(`[data-chats="${w.id}"] .ch-msgs .msg.a a`); }, THREAD.id, { timeout: 20000 }).catch(() => {}); await nap(600);
        // 4. ?open= an app (deep link) opens it in Apps too
        await tapLink('Calendar'); const s9 = await state(page); await shot('5-calendar-link');
        ok(s9.cur === 'apps' && s9.front === 'wizard-calendar' && !s9.review && appsTile(s9).label === 'Calendar', `${tag}: 4 ?open= Calendar opens in Apps`, s9);
        await back(); const s10 = await state(page);
        ok(s10.front === 'chats:' + THREAD.id, `${tag}: 4 one Back lands on the thread`, s10);
        // 5. a link inside an app's own frame that leaves its path: the same rule (Calendar's page in Apps), Back to Notes
        await tap('apps'); if ((await state(page)).front !== 'notes') await page.evaluate(() => WizCore.phoneSections.flip()); await nap(700);
        const notesWin = (await state(page)).front === 'notes';
        await page.evaluate(() => { const d = __wos.desks[__wos.idx]; const f = document.querySelector(`.win[data-win="${d.focus}"] iframe`); f.contentWindow.document.getElementById('qa-out').click(); }); await nap(1500);
        const s9b = await state(page);
        ok(notesWin && s9b.cur === 'apps' && s9b.front === 'wizard-calendar' && s9b.loc === '/wizard-calendar/day/3' && !s9b.review, `${tag}: 5 a link in Notes' frame to Calendar opens Calendar's page in Apps`, s9b);
        await back(); const s9c = await state(page);
        ok(s9c.front === 'notes' && s9c.cur === 'apps', `${tag}: 5 one Back lands on Notes, where it was tapped`, s9c);
        await tap('chats');
        // 6. the pinned slot app: its own section
        await tapLink('Messenger'); const s11 = await state(page);
        ok(s11.cur === 'slot' && s11.front === 'messenger' && !s11.review, `${tag}: 6 a Messenger link goes to the Messenger section`, s11);
        // Back never exits
        for (let i = 0; i < 5; i++) await back();
        const s12 = await state(page);
        ok(s12.front === 'home' && await page.evaluate(() => !!window.__wos && document.visibilityState === 'visible'), `${tag}: Back never exits`, s12);
        ok(errors.length === 0, `${tag}: no page errors`, errors.slice(0, 3));
      } catch (e) { ok(false, `${tag}: crashed`, String(e).split('\n')[0]); await shot('crash').catch(() => {}); }
      await page.context().close();
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, `report-${ON ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2));
  console.log(`\nphone-link-apps (${ON ? 'on' : 'off'}): ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
