'use strict';
// Chats sized like TG style (wizard-ux issue 2084, switch wizard/tg-sizing, off by default): the Chats list rows and
// the open thread take TG style's sizes (telegram web/tg-view.js): a 54 px avatar, the title with the time on its right,
// one preview line under it, tighter rows, and Telegram-like bubbles for both sides. Measures the phone (412 px) and the
// desktop AI apps sidebar with the switch off and on, flips it live, and checks every thread control stays.
// Synthetic origin only: every owner endpoint is a fixture, nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_SWITCH=on|off] [QA_EXTRA=<ids>] [QA_OUT=dir] node tests/qa-tg-sizing.cjs
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.QA_PLAYWRIGHT || '../tools/qa-playwright.cjs');
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'tg-sizing-2084');
const SWITCH = (process.env.QA_SWITCH || 'on') === 'on';
const ID = 'wizard/tg-sizing';
const origin = 'https://tg-sizing-2084.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], failures = [];
const check = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); };
const CHATS = [['qa-tg-whoop', 'WHOOP recovery check'], ['qa-tg-amex', 'Amex statement November'], ['qa-tg-sniper', 'Sniper Kakao scan'],
  ['qa-tg-wos', 'WizardOS desktop skins'], ['qa-tg-lunch', 'Random question about lunch'], ['qa-tg-tokyo', 'Tokyo trip planning'], ['qa-tg-long', 'A much longer chat title that never fits on one line of a phone']];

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

async function open(browser, desktop) {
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
  // QA_EXTRA: other Chats switches on at the same time (e.g. wizard/chat-avatars,wizard/single-agent-names).
  const mix = Object.fromEntries((SWITCH ? [ID] : []).concat((process.env.QA_EXTRA || '').split(',').filter(Boolean)).map(k => [k, true]));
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
// Each visible chat row's geometry: avatar size, row height, title and time positions, the preview's line count.
const measureRows = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-chopen].ch-ib-row')].filter(n => n.getBoundingClientRect().width > 0).map(b => {
  const r = n => n && n.getBoundingClientRect(), av = b.querySelector('.ch-ib-av'), t = b.querySelector('.ch-ib-t'), tm = b.querySelector('time'), pv = b.querySelector('.ch-ib-pv'), from = b.querySelector('.ch-ib-from');
  const cs = getComputedStyle(t), ps = getComputedStyle(pv);
  return [b.dataset.chopen, { h: Math.round(r(b).height), av: Math.round(r(av).width), titleSize: parseFloat(cs.fontSize), titleTop: Math.round(r(t).top), titleRight: Math.round(r(t).right),
    timeTop: tm ? Math.round(r(tm).top) : null, timeLeft: tm ? Math.round(r(tm).left) : null, timeRight: tm ? Math.round(r(tm).right) : null, rowRight: Math.round(r(b).right),
    pvTop: Math.round(r(pv).top), pvLines: Math.round(r(pv).height / parseFloat(ps.lineHeight)), pvSize: parseFloat(ps.fontSize),
    from: from && r(from).width ? { text: from.textContent.trim(), top: Math.round(r(from).top) } : null }];
})));
const measureThread = page => page.evaluate(() => {
  const box = [...document.querySelectorAll('.ch-msgs')].find(n => n.getBoundingClientRect().width > 0);
  if (!box) return null;
  const bubs = [...box.querySelectorAll('.msg')].filter(m => m.getBoundingClientRect().height > 0).map(m => {
    const b = m.querySelector('.bub'), s = b && getComputedStyle(b);
    return { side: m.classList.contains('u') ? 'u' : m.classList.contains('a') ? 'a' : '?', bg: s && s.backgroundColor, size: s && parseFloat(s.fontSize), radius: s && s.borderTopLeftRadius,
      tail: s && (m.classList.contains('u') ? s.borderBottomRightRadius : s.borderBottomLeftRadius), w: b && Math.round(b.getBoundingClientRect().width), boxW: Math.round(box.getBoundingClientRect().width) };
  });
  // Every control in the open thread (reply buttons, the reply card, copy, the message box) by its label.
  const scope = box.closest('.ch-thread, [data-chthread], .ch-view') || box.parentElement;
  const controls = [...scope.querySelectorAll('button, textarea, [role="button"]')].filter(n => n.getBoundingClientRect().width > 0).map(n => n.getAttribute('aria-label') || n.title || n.dataset.part || n.className).sort();
  return { bubs, controls };
});

async function scenario(browser, desktop) {
  const shell = desktop ? 'desktop' : 'phone', state = SWITCH ? 'on' : 'off', label = `${shell}/${state}`;
  const { ctx, page, errors } = await open(browser, desktop);
  try {
    await page.screenshot({ path: path.join(OUT, `${shell}-${state}-list.png`) });
    const m = await measureRows(page), ids = CHATS.map(c => c[0]), all = ids.map(id => m[id]);
    check(all.every(Boolean), `${label}: every chat row is on screen`, Object.keys(m));
    if (SWITCH) {
      check(all.every(x => x.av === 54), `${label}: avatars are 54 px like TG style`, all.map(x => x.av));
      check(all.every(x => x.titleSize === 16), `${label}: titles are 16 px`, all.map(x => x.titleSize));
      check(all.every(x => x.timeTop !== null && Math.abs(x.timeTop - x.titleTop) <= 4 && x.timeLeft >= x.titleRight), `${label}: the time sits on the title's line, to its right`, all.map(x => [x.titleTop, x.timeTop, x.titleRight, x.timeLeft]));
      check(all.every(x => x.pvLines === 1 && x.pvTop > x.titleTop), `${label}: one preview line under the title`, all.map(x => [x.pvLines, x.pvTop]));
      check(all.every(x => x.pvSize === 15), `${label}: previews are 15 px`, all.map(x => x.pvSize));
      check(all.every(x => x.h <= 72), `${label}: rows are at most 72 px tall (tighter)`, all.map(x => x.h));
      // The sender line's name (the agent, or a tag) is not lost: it starts the preview line, under the title.
      check(all.every(x => !x.from || x.from.top > x.titleTop + 4 && Math.abs(x.from.top - x.pvTop) <= 4), `${label}: the sender name starts the preview line`, all.map(x => [x.from, x.pvTop]));
    } else {
      check(all.every(x => x.av === 48), `${label}: avatars stay 48 px (nothing changes with the switch off)`, all.map(x => x.av));
      check(all.every(x => x.timeTop !== null && x.timeTop < x.titleTop - 4), `${label}: the time stays on the sender line above the title`, all.map(x => [x.titleTop, x.timeTop]));
    }
    // The open thread.
    await page.locator(`[data-chopen="${ids[0]}"]`).filter({ visible: true }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a .bub')].filter(n => n.getBoundingClientRect().height > 0).length >= 2, null, { timeout: 20000 });
    await sleep(1000);
    await page.screenshot({ path: path.join(OUT, `${shell}-${state}-thread.png`) });
    const t = await measureThread(page), a = t.bubs.filter(b => b.side === 'a'), u = t.bubs.filter(b => b.side === 'u');
    if (SWITCH) {
      check(a.length >= 2 && a.every(b => b.bg !== 'rgba(0, 0, 0, 0)' && b.w < b.boxW), `${label}: the agent's replies sit in their own bubble`, a);
      check(t.bubs.every(b => b.size === 15.5 && b.radius === '15px' && b.tail === '4px'), `${label}: bubbles are 15.5 px text, 15 px corners with a 4 px tail corner`, t.bubs);
    } else {
      check(a.every(b => b.bg === 'rgba(0, 0, 0, 0)'), `${label}: the agent's replies stay plain text (nothing changes with the switch off)`, a);
      check(u.every(b => b.radius === '18px'), `${label}: own bubbles keep 18 px corners`, u);
    }
    // Flip the switch live: the thread repaints, every control stays.
    await page.evaluate(id => window.WosExperience?.toggle?.(id), ID);
    await sleep(1500);
    const t2 = await measureThread(page);
    check(JSON.stringify(t2.controls) === JSON.stringify(t.controls), `${label}: flipping the switch keeps every thread control (reply buttons, card, message box)`, { before: t.controls, after: t2.controls });
    check(t2.bubs.filter(b => b.side === 'a').every(b => SWITCH ? b.bg === 'rgba(0, 0, 0, 0)' : b.bg !== 'rgba(0, 0, 0, 0)'), `${label}: flipping the switch ${SWITCH ? 'off restores plain replies' : 'on draws reply bubbles'} at once`, t2.bubs);
    check(errors.length === 0, `${label}: no page errors`, errors);
  } catch (e) { check(false, `${label}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, `${shell}-error.png`) }); } catch {} }
  finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try { await Promise.all([scenario(browser, false), scenario(browser, true)]); } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, `results-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify({ tree: TREE, results }, null, 2));
  console.log(`${results.filter(r => r.ok).length} passed, ${failures.length} failed`);
  process.exitCode = failures.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
