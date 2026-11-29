'use strict';
// Subject avatars in Chats (wizard-ux issue 2078, switch wizard/chat-avatars, off by default): like TG style, every
// chat row shows a tinted disc with an emoji for its subject (heart for WHOOP, money bag for Amex, target for Sniper,
// wizard for WizardOS, a chat bubble when nothing matches) instead of the same agent icon. Checks Chats › Inbox and
// Sent on the phone (412 px) and the desktop AI apps sidebar, switch off and on, and flipping it live.
// Synthetic origin only: every owner endpoint is a fixture, nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_SWITCH=on|off] [QA_OUT=dir] node tests/qa-chat-avatars.cjs
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.QA_PLAYWRIGHT || '../tools/qa-playwright.cjs');
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'chat-avatars-2078');
const SWITCH = (process.env.QA_SWITCH || 'on') === 'on';
const ID = 'wizard/chat-avatars';
const origin = 'https://chat-avatars-2078.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], failures = [];
const check = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); };
const CHATS = [['qa-av-whoop', 'WHOOP recovery check', '❤️'], ['qa-av-amex', 'Amex statement November', '💰'], ['qa-av-sniper', 'Sniper Kakao scan', '🎯'],
  ['qa-av-wos', 'WizardOS desktop skins', '🧙'], ['qa-av-plain', 'Random question about lunch', '💬'], ['qa-av-tokyo', 'Tokyo trip planning', '✈️'],
  // The owner picked 🐙 for this one (Chats' Choose emoji, wos.chats.topicEmoji.v1): his pick beats the topic list.
  ['qa-av-picked', 'Amex card, picked by hand', '🐙']];

function rows() {
  const t = Date.now() / 1000;
  return CHATS.map(([id, title], i) => ({ id, title, source: 'wizard-mobile', status: 'completed', hidden: false, archived: false, message_count: 2, started_at: t - 600 - i * 60, last_active: t - 60 - i * 60,
    wizard_last_user_at: t - 90 - i * 60, wizard_last_assistant_at: t - 60 - i * 60, preview: 'Synthetic reply for ' + title, preview_role: 'assistant', wizard_run_id: 'run-' + id }));
}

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
    if (msgs) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: msgs[1], role: 'user', content: 'Synthetic question', timestamp: Date.now() / 1000 - 90 }, { id: 2, session_id: msgs[1], role: 'assistant', content: 'Synthetic answer', timestamp: Date.now() / 1000 - 60 }] } });
    // Sent: three sends into loaded chats, one into a thread this list has not loaded (its own send row).
    if (u.pathname === '/wizard/v1/sent') return r.fulfill({ json: { rows: CHATS.slice(0, 3).map(([id, title], i) => ({ id: 'sent_' + String(i + 1).repeat(24), thread_id: id, text: 'About ' + title, route: 'thread', state: 'done', at: Date.now() - (i + 2) * 60e3, tags: [] }))
      .concat([{ id: 'sent_' + 'a'.repeat(24), thread_id: 'qa-av-unloaded', text: 'Check my Amex card limit', route: 'agent', state: 'running', at: Date.now() - 30e3, tags: [] }]) } });
    if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { spaces: [], pinnedChats: [], migrations: { 'launcher.v1': true, 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (u.pathname === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    return r.fulfill({ json: {} });
  });
  const mix = SWITCH ? { [ID]: true } : {};
  await ctx.addInitScript(({ desktop, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.shell': desktop ? 'desktop' : 'phone',
      'wos.channel.v1': 'latest', 'wos.chats.topicEmoji.v1': JSON.stringify({ 'thread:qa-av-picked': '🐙' }), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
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
// The avatar of each chat row on screen: its class, emoji text and painted background.
const avatars = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-chopen] .ch-ib-av, [data-chsent] .ch-ib-av')].filter(n => n.getBoundingClientRect().width > 0)
  .map(n => { const b = n.closest('[data-chopen], [data-chsent]'); return [b.dataset.chopen || 'send:' + b.dataset.chsent, { subj: n.classList.contains('ch-ib-subj'), sig: !!n.querySelector('.ag-sig'), text: n.textContent.trim(), bg: getComputedStyle(n).backgroundColor, w: Math.round(n.getBoundingClientRect().width) }]; })));

async function scenario(browser, desktop) {
  const shell = desktop ? 'desktop' : 'phone', label = `${shell}/${SWITCH ? 'on' : 'off'}`;
  const { ctx, page, errors } = await open(browser, desktop);
  try {
    await page.screenshot({ path: path.join(OUT, `${shell}-${SWITCH ? 'on' : 'off'}-inbox.png`) });
    const av = await avatars(page);
    if (SWITCH) {
      for (const [id, title, emoji] of CHATS) check(av[id]?.subj && av[id].text === emoji && !av[id].sig, `${label}: "${title}" shows ${emoji} on a disc, not the agent icon`, av[id]);
      check(new Set(CHATS.map(c => av[c[0]]?.bg)).size >= 4, `${label}: the discs are tinted in different colours`, CHATS.map(c => av[c[0]]?.bg));
      check(CHATS.every(c => av[c[0]]?.w >= 40), `${label}: avatars keep their round 48 px size`, CHATS.map(c => av[c[0]]?.w));
    } else {
      check(CHATS.every(c => av[c[0]]?.sig && !av[c[0]].subj), `${label}: every row keeps the agent icon (nothing changes with the switch off)`, av);
    }
    // Sent: the same row, the same avatars (desktop: the Sent tab; phone: the title's ▾ switcher, wizard-ux#1957).
    const go = async view => {
      const tab = page.locator(`[data-chtab="${view}"]`).filter({ visible: true }).first();
      if (await tab.count()) { await tab.click(); return true; }
      const sw = page.locator('[data-chswitch]').filter({ visible: true }).first();
      if (!await sw.count()) return false;
      await sw.click(); await sleep(500);
      const pick = page.locator(`[data-csview="${view}"]`).filter({ visible: true }).first();
      if (!await pick.count()) return false;
      await pick.click(); return true;
    };
    if (await go('sent')) {
      await page.waitForFunction(() => document.querySelector('[data-chsent] .ch-ib-av, .ch-st-row .ch-ib-av'), null, { timeout: 15000 }).catch(() => {});
      await sleep(1000);
      const sv = await avatars(page), ids = Object.keys(sv);
      check(ids.length >= 2 && ids.every(id => SWITCH ? sv[id].subj && !sv[id].sig : sv[id].sig && !sv[id].subj), `${label}: Sent rows ${SWITCH ? 'show subject avatars' : 'keep the agent icon'}`, sv);
      const own = sv['send:sent_' + 'a'.repeat(24)];
      check(own && (SWITCH ? own.text === '💰' : own.sig), `${label}: a send whose thread isn't loaded ${SWITCH ? 'shows 💰 for "Check my Amex card limit"' : 'keeps the agent icon'}`, own);
      await page.screenshot({ path: path.join(OUT, `${shell}-${SWITCH ? 'on' : 'off'}-sent.png`) });
      await go('inbox'); await sleep(1000);
    } else check(false, `${label}: Sent view reachable`);
    // Flip the switch live (Try new features / the Tracker's Try it): the list repaints without a reload.
    await page.evaluate(({ id, on }) => window.WosExperience?.toggle ? window.WosExperience.toggle(id) : null, { id: ID });
    await sleep(1500);
    const flipped = await avatars(page);
    check(CHATS.every(c => SWITCH ? flipped[c[0]]?.sig : flipped[c[0]]?.subj), `${label}: flipping the switch ${SWITCH ? 'off brings the agent icons back' : 'on draws the subject avatars'} at once`, flipped);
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
