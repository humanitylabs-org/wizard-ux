'use strict';
// Chats and Messenger as a matched pair (wizard-ux issue 2088, switch wizard/matched-chats, off by default), the Chats
// half: the one switch wears the TG style Chats switches together (catalog `bundles`), so the list has the title with
// its actions on top, a full-width search bar, the tabs across the top, 54 px avatars on rows of at most 72 px, the open
// chat has its actions at the top right and TG bubbles. With the switch off none of it is there. Phone (412 px) and the
// desktop AI apps sidebar; flips the switch live. The Messenger half: wizard-messenger tests/matched_chats_browser.cjs.
// Synthetic origin only: every owner endpoint is a fixture, nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_SWITCH=on|off] [QA_OUT=dir] node tests/qa-matched-chats.cjs
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.QA_PLAYWRIGHT || '../tools/qa-playwright.cjs');
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'matched-chats-2088');
const SWITCH = (process.env.QA_SWITCH || 'on') === 'on';
const ID = 'wizard/matched-chats';
const BUNDLE = JSON.parse(fs.readFileSync(path.join(TREE, 'web/tweaks/catalog.json'), 'utf8')).bundles?.[ID] || [];
const origin = 'https://matched-chats-2088.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], failures = [];
const check = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); };
const CHATS = [['qa-mc-whoop', 'WHOOP recovery check'], ['qa-mc-amex', 'Amex statement November'], ['qa-mc-sniper', 'Sniper Kakao scan'],
  ['qa-mc-wos', 'WizardOS desktop skins'], ['qa-mc-lunch', 'Random question about lunch'], ['qa-mc-tokyo', 'Tokyo trip planning'], ['qa-mc-long', 'A much longer chat title that never fits on one line of a phone']];

function rows() {
  const t = Date.now() / 1000;
  return CHATS.map(([id, title], i) => ({ id, title, source: 'wizard-mobile', status: 'completed', hidden: false, archived: false, message_count: 2, started_at: t - 600 - i * 60, last_active: t - 60 - i * 60,
    wizard_last_user_at: t - 90 - i * 60, wizard_last_assistant_at: t - 60 - i * 60, preview: 'Synthetic reply for ' + title + ', long enough to need clipping on a phone', preview_role: 'assistant', wizard_run_id: 'run-' + id }));
}
const MSGS = sid => [
  { id: 1, session_id: sid, role: 'user', content: 'How did I sleep last night?', timestamp: Date.now() / 1000 - 300 },
  { id: 2, session_id: sid, role: 'assistant', content: 'You slept **7 h 12 min** with 88% recovery.\n\n- Deep: 1 h 40\n- REM: 1 h 55\n\nWant me to compare it with last week?', timestamp: Date.now() / 1000 - 280 },
  { id: 3, session_id: sid, role: 'user', content: 'Yes please', timestamp: Date.now() / 1000 - 120 },
  { id: 4, session_id: sid, role: 'assistant', content: 'Last week you averaged 6 h 50 min, so last night was 22 minutes better.', timestamp: Date.now() / 1000 - 100 }];

// Issue 2117: the owner's shared set (look.json) has the pair on and two members switched off himself (the header model
// pill, dropped feature 2083, and the TG sizing), as on Miguel's phone. Those stay off while the pair is on.
const LOOK = { version: 1, tweaks: { [ID]: { on: true, at: 5 }, 'wizard/header-model': { on: false, at: 9 }, 'wizard/tg-sizing': { on: false, at: 9 } } };
async function open(browser, desktop, { look = null } = {}) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const errors = [], list = rows();
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    if (u.origin !== origin) return r.abort();
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (u.pathname.startsWith(prefix)) {
      const rel = decodeURIComponent(u.pathname.slice(prefix.length) || (desktop ? 'desktop.html' : 'index.html')), abs = path.resolve(TREE, 'web', rel);
      if (!abs.startsWith(path.join(TREE, 'web') + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'missing' });
      return r.fulfill({ body: fs.readFileSync(abs), contentType: mime(rel) });
    }
    if (look && u.pathname === '/wizard/v1/pages/wizard-look/look.json') return m === 'PUT' ? r.fulfill({ json: { ok: true, version: 'v2' } }) : r.fulfill({ json: { text: JSON.stringify(look), version: 'v1' } });
    if (m !== 'GET' && m !== 'HEAD') return r.fulfill({ json: { ok: true } });
    if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: list, has_more: false, limit: 100, offset: 0 } });
    const msgs = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages$/);
    if (msgs) return r.fulfill({ json: { object: 'list', has_more: false, data: MSGS(msgs[1]) } });
    if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { spaces: [], pinnedChats: [], migrations: { 'launcher.v1': true, 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (u.pathname === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    return r.fulfill({ json: {} });
  });
  const mix = SWITCH && !look ? { [ID]: true } : {};
  await ctx.addInitScript(({ desktop, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.shell': desktop ? 'desktop' : 'phone',
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
  }, { desktop, mix });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'), { waitUntil: 'load' });
  await page.waitForFunction(ids => window.WizLive?.ok && ids.every(id => window.WizLive.session?.(id)), CHATS.map(c => c[0]));
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  if (!desktop) await page.evaluate(() => window.__wos.openSheet('inbox'));
  await page.waitForFunction(ids => ids.every(id => document.querySelector(`[data-chopen="${id}"] .ch-ib-av`)), CHATS.map(c => c[0]), { timeout: 20000 });
  await sleep(800);
  return { ctx, page, errors };
}
// What a person sees: the list chrome top to bottom, the rows, then the open chat's header and bubbles.
const measureList = page => page.evaluate(() => {
  const seen = n => n && n.getClientRects().length && n.getBoundingClientRect().width > 0;
  const list = [...document.querySelectorAll('.ch-list')].find(l => seen(l) && l.querySelector('[data-chopen]'));
  if (!list) return null;
  const r = n => seen(n) ? n.getBoundingClientRect() : null, lr = list.getBoundingClientRect();
  const title = r(list.querySelector('.ch-tbar .ch-tbar-t')), search = r(list.querySelector('.ch-search')), tabs = r(list.querySelector('.ch-toptabs')), bottomTabs = r(list.querySelector('.ch-tabbar'));
  const rows = [...list.querySelectorAll('[data-chopen].ch-ib-row')].filter(seen).map(b => ({ h: Math.round(r(b).height), av: Math.round(r(b.querySelector('.ch-ib-av')).width) }));
  return { listW: Math.round(lr.width), title: title && Math.round(title.top), search: search && { top: Math.round(search.top), w: Math.round(search.width) }, tabs: tabs && Math.round(tabs.top), bottomTabs: !!bottomTabs,
    tabWords: [...list.querySelectorAll('.ch-toptabs .ch-ttab')].filter(seen).map(t => t.textContent.replace(/\d+/g, '').trim()), rows,
    tweaks: document.documentElement.dataset.tweaks || '' };
});
const measureThread = page => page.evaluate(() => {
  const seen = n => n && n.getClientRects().length && n.getBoundingClientRect().width > 0;
  const head = [...document.querySelectorAll('.ch-head')].find(seen);
  const acts = [...document.querySelectorAll('.ch-hacts .ch-hact, .aad-hacts .ch-hact')].filter(seen).map(b => { const x = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), right: Math.round(x.right), top: Math.round(x.top), w: Math.round(x.width) }; });
  const bubs = [...document.querySelectorAll('.ch-msgs .msg .bub')].filter(seen).map(b => { const s = getComputedStyle(b); return { size: parseFloat(s.fontSize), radius: s.borderTopLeftRadius }; });
  const hr = head && head.getBoundingClientRect();
  return { head: hr && { top: Math.round(hr.top), bottom: Math.round(hr.bottom), right: Math.round(hr.right) }, acts, bubs };
});

async function scenario(browser, desktop) {
  const shell = desktop ? 'desktop' : 'phone', state = SWITCH ? 'on' : 'off', label = `${shell}/${state}`;
  const { ctx, page, errors } = await open(browser, desktop);
  try {
    await page.screenshot({ path: path.join(OUT, `${shell}-${state}-list.png`) });
    const m = await measureList(page);
    check(m && m.rows.length === CHATS.length, `${label}: every chat row is on screen`, m);
    const tw = m.tweaks.split(' ');
    if (SWITCH) {
      check(BUNDLE.length >= 5 && BUNDLE.every(id => tw.includes(id)), `${label}: the one switch wears every TG style Chats switch`, { BUNDLE, tweaks: m.tweaks });
      check(m.title !== null && m.search && m.tabs !== null && m.title < m.search.top && m.search.top < m.tabs, `${label}: title, then a search bar, then the tabs, top to bottom`, m);
      check(m.search && m.search.w >= m.listW - 80, `${label}: the search bar runs the width of the list (beside the filter button)`, m);
      check(JSON.stringify(m.tabWords) === JSON.stringify(['Inbox', 'Sent', 'Tags']) && !m.bottomTabs, `${label}: Inbox / Sent / Tags are tabs at the top, none at the bottom`, m);
      check(m.rows.every(x => x.av === 54 && x.h <= 72), `${label}: 54 px avatars on rows of at most 72 px`, m.rows);
    } else {
      check(BUNDLE.every(id => !tw.includes(id)) && !tw.includes(ID), `${label}: nothing of the pair is on`, m.tweaks);
      check(m.rows.every(x => x.av === 48) && m.tabs === null, `${label}: rows and tabs stay as they were`, m);
    }
    await page.locator(`[data-chopen="${CHATS[0][0]}"]`).filter({ visible: true }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a .bub')].filter(n => n.getBoundingClientRect().height > 0).length >= 2, null, { timeout: 20000 });
    await sleep(1000);
    await page.screenshot({ path: path.join(OUT, `${shell}-${state}-thread.png`) });
    const t = await measureThread(page);
    if (SWITCH) {
      check(t.acts.length >= 2 && t.acts.every(a => a.top < (t.head?.bottom ?? 200)), `${label}: Snooze and Archive sit in the header at the top right`, t);
      check(t.bubs.length >= 4 && t.bubs.every(b => b.size === 15.5 && b.radius === '15px'), `${label}: TG bubbles (15.5 px text, 15 px corners)`, t.bubs);
    } else {
      check(t.acts.length === 0, `${label}: no header action buttons (as before)`, t);
    }
    // Flip it live: the whole set follows at once.
    await page.evaluate(id => window.WosExperience?.toggle?.(id), ID);
    await page.waitForFunction(([ids, want]) => ids.every(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id) === want), [BUNDLE, !SWITCH], { timeout: 15000 }).then(() => check(true, `${label}: flipping the switch ${SWITCH ? 'off drops' : 'on wears'} the whole set at once`), e => check(false, `${label}: flipping the switch follows at once`, String(e)));
    check(errors.length === 0, `${label}: no page errors`, errors);
  } catch (e) { check(false, `${label}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, `${shell}-error.png`) }); } catch {} }
  finally { await ctx.close(); }
}

async function ownerOffs(browser) {
  const label = 'phone/owner-offs';
  const { ctx, page, errors } = await open(browser, false, { look: LOOK });
  try {
    const on = (id, want) => page.waitForFunction(([id, want]) => (document.documentElement.dataset.tweaks || '').split(' ').includes(id) === want, [id, want], { timeout: 20000 });
    await on(ID, true);
    await sleep(800);
    const tw = await page.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' '));
    check(!tw.includes('wizard/header-model'), `${label}: the header model pill's own off wins (not worn)`, tw);
    check(!tw.includes('wizard/tg-sizing'), `${label}: a member he switched off stays off while the pair is on`, tw);
    check(BUNDLE.filter(id => id !== 'wizard/tg-sizing').every(id => tw.includes(id)), `${label}: the rest of the pair is worn`, { BUNDLE, tw });
    await page.locator(`[data-chopen="${CHATS[6][0]}"]`).filter({ visible: true }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a .bub')].filter(n => n.getBoundingClientRect().height > 0).length >= 2, null, { timeout: 20000 });
    await sleep(1000);
    await page.screenshot({ path: path.join(OUT, 'phone-owner-offs-thread.png') });
    const pill = await page.evaluate(() => [...document.querySelectorAll('.ch-head .ch-hmodel')].filter(n => n.getBoundingClientRect().width > 0).length);
    check(pill === 0, `${label}: no model pill in the chat header`, pill);
    check(errors.length === 0, `${label}: no page errors`, errors);
  } catch (e) { check(false, `${label}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, 'phone-owner-offs-error.png') }); } catch {} }
  finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try { await Promise.all([scenario(browser, false), scenario(browser, true), ...(SWITCH ? [ownerOffs(browser)] : [])]); } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, `results-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify({ tree: TREE, results }, null, 2));
  console.log(`${results.filter(r => r.ok).length} passed, ${failures.length} failed`);
  process.exitCode = failures.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
