'use strict';
// "Back after a restart" in a real browser (wizard-ux issue 3312): the box announces an Agent Service restart over
// /wizard/health and comes back. Phone 412x915 and desktop 1440x900, a synthetic box, real touches, clicks and keys.
//   Chats list: the line is the top pill for 8 s, covers no row, and a tap, a swipe or Back ends it at once; it does not
//   come back in a chat after that. Open chat: the line sits by the message box, stays, and a tap, its x, a swipe or Back
//   ends it. The restart choices on the list keep their own row under it. QA_EXPECT=broken (QA_WEB=<main copy>/web) records main.
//   QA_SKIN=nebula  QA_OUT=<dir>
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://restart-back.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-restart-back-line');
const broken = process.env.QA_EXPECT === 'broken', skin = process.env.QA_SKIN || 'nebula';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const SIZES = { phone: [412, 915], desktop: [1440, 900] };
const now = Date.now() / 1000, SID = 'wizard_1790000000000_aaaaaaaaaaaa';
const AGENTS = [{ id: 'hermes', label: 'Oscar', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'o', hue: 120 }, model: { provider: 'openai-codex', model: 'gpt-6.1-sol' } }];
const rows = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, session_id: SID, role: i % 2 ? 'assistant' : 'user', content: `Message ${i + 1} of a long chat.`, timestamp: now - 900 + i * 10 }));
const session = { id: SID, source: 'wizard-mobile', model: 'gpt-6.1-sol', provider: 'openai-codex', title: 'A long chat', status: 'completed', archived: false, hidden: false, message_count: rows.length, started_at: now - 900, last_active: now - 60,
  wizard_last_user_at: now - 90, wizard_last_assistant_at: now - 60, wizard_activity_at: now - 60, latest_message: { role: 'assistant', content: 'Message 24 of a long chat.', timestamp: now - 60 }, last_user_message: { role: 'user', content: 'Message 23 of a long chat.', timestamp: now - 90 } };
// A list longer than the screen, so a floating line has rows to cover.
const LIST = Array.from({ length: 14 }, (_, i) => ({ ...session, id: i ? `${SID}_${i}` : SID, title: i ? `Chat number ${i + 1}` : 'A long chat', last_active: now - 60 - i * 600, wizard_activity_at: now - 60 - i * 600 }));

async function setup(browser, shell, errors) {
  const phone = shell === 'phone', [width, height] = SIZES[shell];
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(([shell, skin]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, [phone ? 'phone' : 'desktop', skin]);
  const box = { notice: null, down: false }, prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/health') return box.down ? r.abort('connectionrefused') : r.fulfill({ json: { ok: true, status: 'ok', restart_notice: box.notice, ...(box.hold ? { restart: box.hold } : {}) } });
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [{ slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.1-sol'] }] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const agent = u.searchParams.get('agent') || '', of = id => ({ ...session, id });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: agent && agent !== 'hermes' ? [] : LIST, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p), sid = m ? decodeURIComponent(m[1]) : '';
    if (m && sid.startsWith(SID)) return r.fulfill({ json: m[2] ? { object: 'list', data: rows.map(x => ({ ...x, session_id: sid })), pagination: { limit: 500, offset: 0, returned: rows.length } } : { session: of(sid) } });
    if (/^\/wizard\/hermes\/api\/sessions\/[^/]+/.test(p)) return r.fulfill({ status: 404, json: { error: 'missing' } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  return { context, page, box };
}

const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
const poke = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // read the box's health now
const LINE = /Back after a restart \(Agent Service update, 1 min\)/;
async function restart(page, box) {
  box.notice = { what: 'agent-service', reason: 'Agent Service update', expect_s: 60, at: new Date().toISOString() };
  await poke(page); await page.waitForFunction(() => /is restarting/.test(document.getElementById('wxBanners')?.innerText || ''));
  await nap(5300); box.notice = null; // a restart under 5 s says nothing
  await poke(page); await page.waitForFunction(() => /Back after a restart/.test(document.body.innerText)); await nap(400);
}
const look = page => page.evaluate(() => {
  const shown = e => e && e.getClientRects().length > 0, box = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; };
  const pill = document.querySelector('#wxBanners .wx-banner'), note = [...document.querySelectorAll('[data-restart-notice]')].find(shown);
  const list = [...document.querySelectorAll('.ch-scroll')].find(shown), clip = list && box(list);
  const rows = clip ? [...document.querySelectorAll('[data-chopen]')].filter(shown).map(box).map(r => ({ ...r, y: Math.max(r.y, clip.y), b: Math.min(r.b, clip.b) })).filter(r => r.b > r.y) : [];
  const covers = e => { const a = box(e); return rows.filter(r => a.x < r.r && r.x < a.r && a.y < r.b && r.y < a.b).length; };
  return { pill: shown(pill) ? { ...box(pill), text: pill.innerText.replace(/\s+/g, ' ').trim(), covers: covers(pill), whole: pill.querySelector('.wx-s, .wx-m').scrollWidth <= pill.querySelector('.wx-s, .wx-m').clientWidth + 1 } : null,
    note: note ? { ...box(note), text: note.innerText.replace(/\s+/g, ' ').trim(), covers: covers(note) } : null, rows: rows.length, chat: [...document.querySelectorAll('.ch-compose')].some(shown) };
});
const middle = b => [(b.x + b.r) / 2, (b.y + b.b) / 2];
// A finger, not a script: the shared swipe only counts real presses.
async function swipe(page, b, dx, dy) {
  const cdp = await page.context().newCDPSession(page), [x, y] = middle(b), at = (t, p) => cdp.send('Input.dispatchTouchEvent', { type: t, touchPoints: p });
  await at('touchStart', [{ x, y }]);
  for (let i = 1; i <= 6; i++) { await at('touchMove', [{ x: x + dx * i / 6, y: y + dy * i / 6 }]); await nap(16); }
  await at('touchEnd', []); await nap(400);
}
const list = async page => { await page.evaluate(() => { if (window.__wos) { __wos.closeSheets(true); __wos.openSheet('inbox'); } else __wux.openChatsList(); }); await nap(700); };
const openChat = async page => { await vis(page, `[data-chopen="${SID}"]`).click(); await vis(page, '.ch-compose textarea').waitFor(); await nap(700); };
const back = page => page.evaluate(() => history.back()).then(() => nap(700));

(async () => {
  const browser = await chromium.launch(), errors = []; let n = 0;
  const ok = (v, what) => { assert.ok(v, what); n++; console.log('ok  ', what); };
  try {
    const { context, page, box } = await setup(browser, 'phone', errors);
    const shot = name => page.screenshot({ path: path.join(out, `${name}${broken ? '-before' : ''}.png`) });
    await list(page); await restart(page, box);
    let s = await look(page); await shot('phone-list');
    if (broken) {
      ok(s.note && s.note.covers > 0 && !s.pill, 'on this build the line floats over the list');
      await page.touchscreen.tap(...middle(s.note)); await nap(400); ok((await look(page)).note, 'a tap leaves it');
      await nap(9000); ok((await look(page)).note, 'it is still there after 9 s');
      return;
    }
    ok(s.pill && LINE.test(s.pill.text) && s.pill.whole && !s.note && s.rows > 5 && s.pill.covers === 0, 'Chats list: the line is the top pill, whole, and covers no row');
    await page.touchscreen.tap(...middle(s.pill)); await nap(300);
    s = await look(page); ok(!s.pill && !s.note && s.rows > 5, 'Chats list: a tap ends it at once');
    await openChat(page); s = await look(page); ok(!s.note && !s.pill, 'it does not come back in a chat');
    await list(page); await restart(page, box); await swipe(page, (await look(page)).pill, 0, -60);
    s = await look(page); ok(!s.pill && !s.note, 'Chats list: a swipe up ends it');
    await restart(page, box); await swipe(page, (await look(page)).pill, 200, 0);
    s = await look(page); ok(!s.pill && !s.note, 'Chats list: a swipe sideways ends it');
    await restart(page, box); await back(page);
    s = await look(page); ok(!s.pill && !s.note && s.rows > 5, 'Chats list: Back ends it, the list stays');
    await restart(page, box); await nap(8200);
    s = await look(page); ok(!s.pill && !s.note, 'Chats list: untouched, it is gone after 8 s');
    await openChat(page); if ((await look(page)).note) await page.evaluate(() => WizReach.endBack());

    await restart(page, box); await nap(9000); s = await look(page); await shot('phone-chat');
    ok(s.note && LINE.test(s.note.text) && !s.pill, 'open chat: the line sits by the message box and stays past 8 s');
    await page.touchscreen.tap(s.note.x + 60, middle(s.note)[1]); await nap(300);
    s = await look(page); ok(!s.note && !s.pill && s.chat, 'open chat: a tap on the line ends it');
    await restart(page, box); await vis(page, '[data-restart-back-x]').tap(); await nap(300); ok(!(await look(page)).note, 'open chat: its x ends it');
    await restart(page, box); await swipe(page, (await look(page)).note, 200, 0); ok(!(await look(page)).note, 'open chat: a swipe ends it');
    await restart(page, box); await back(page); s = await look(page); ok(!s.note && !s.pill && !s.chat, 'open chat: Back ends it and leaves the chat as always');
    await openChat(page); ok(!(await look(page)).note, 'and it is not there when the chat opens again');

    await list(page); box.hold = { phase: 'overdue', holding: true, reason: 'update', active: 1, held: 0, oldest_active_s: 700, wait_until: new Date().toISOString() };
    await poke(page); await vis(page, '[data-restart-choice="now"]').waitFor(); await nap(600);
    s = await look(page); await shot('phone-list-choices');
    ok(s.note && s.note.covers === 0 && s.rows > 5 && s.note.b <= 846, 'the restart choices on the list cover no row and stay above the bar');
    await page.touchscreen.tap(s.note.x + 30, s.note.y + 12); await nap(300); ok((await look(page)).note, 'a tap on their words does not end them');
    box.hold = null; await poke(page); await nap(700);
    ok(await page.evaluate(() => !document.documentElement.style.getPropertyValue('--rs-h')) && !(await look(page)).note, 'the list gets its room back');
    await context.close();

    const d = await setup(browser, 'desktop', errors); await list(d.page); await openChat(d.page);
    await restart(d.page, d.box); s = await look(d.page); ok(s.note && !s.pill && s.note.covers === 0, 'desktop chat: the line sits by the message box');
    await d.page.screenshot({ path: path.join(out, 'desktop-chat.png') });
    await vis(d.page, '[data-restart-back-x]').click(); await nap(300); ok(!(await look(d.page)).note, 'desktop chat: its x ends it');
    await restart(d.page, d.box); await d.page.keyboard.press('Escape'); await nap(300); ok(!(await look(d.page)).note, 'desktop chat: Escape ends it');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); console.log(`${n} checks passed`); }
})().catch(e => { console.error(e); process.exit(1); });
