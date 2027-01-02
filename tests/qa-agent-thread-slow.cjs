'use strict';
// wizard-ux issue 3185 in a real Chromium: an agent's thread (Philosopher, a standard-privacy agent) opened while Wizard
// is up but slow (the reachability probe /wizard/health answers after QA_HEALTH_MS, default 1500 ms; the thread's own
// read after QA_READ_MS, default 1500 ms, like 5G + Tailscale during an Agent Service stall) must never show the
// "aren't saved on this device" line: it keeps loading and paints its messages with no tap. A thread opened once keeps a
// saved copy on the device: offline (device offline), reopening it shows that copy, labelled. A private agent's thread
// is still never stored: offline it shows its one line and IndexedDB holds no copy of it.
// The whole shell from web/ on a fake origin (Playwright routes, no port), synthetic threads only, writes refused.
// Restarted out of reach with the private chat open (issue 3362), nothing of it reaches the device.
// Layouts: phone 412x915, desktop 1440x900 and 900x800 (MODE=phone|desk|narrow, default all three).
// Env: QA_PLAYWRIGHT, QA_WEB (another web/ dir), OUT (screenshots), QA_EXPECT=broken (exit 0 only when it still fails).
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://agent-thread-slow.invalid', prefix = '/wizard-os-home/';
const HEALTH_MS = Number(process.env.QA_HEALTH_MS || 1500), READ_MS = Number(process.env.QA_READ_MS || 1500);
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
  { id: 'private', label: 'Private', route: 'container', harness: 'hermes', privacy: 'private', status: 'running', appearance: { glyph: 'v', hue: 300 } },
];
const T = {
  '': { 't-main': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Weather in Lisbon tomorrow?'], ['assistant', 'Sunny, 18 C.']] } },
  philosopher: { 'wizard_agent_p1': { title: 'Philosophy · Levi and Misak', at: now - 5 * M, msgs: [['user', 'Levi or Misak on truth?'], ['assistant', 'PHILO_ANSWER: both, in a sense.']] } },
  private: { 'wizard_agent_v1': { title: 'Diary note', at: now - 9 * M, msgs: [['user', 'Note this in my diary'], ['assistant', 'PRIVATE_ANSWER: noted.']] } },
};
const owners = Object.fromEntries(Object.entries(T).flatMap(([a, m]) => Object.keys(m).map(id => [id, a])));
const thread = id => T[owners[id]]?.[id];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  preview: s.msgs[1][1], latest_message: { role: 'assistant', content: s.msgs[1][1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), startedAt: iso(s.at - 6e5), tags: [] });
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };
const MODES = (process.env.MODE ? [process.env.MODE] : ['phone', 'desk', 'narrow']);

async function run(browser, MODE) {
  const desk = MODE !== 'phone', vp = MODE === 'narrow' ? { width: 900, height: 800 } : desk ? { width: 1440, height: 900 } : { width: 412, height: 915 };
  const errors = [];
  const ctx = await browser.newContext(desk ? { viewport: vp, serviceWorkers: 'block' }
    : { viewport: vp, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let offline = false, slow = true, agentDown = false, agentMs = 0;
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(({ desk }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': desk ? 'desktop' : 'phone', 'wux.shell': desk ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
    }, { desk });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p.startsWith(prefix)) {
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(web + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
      }
      if (offline) return r.abort('internetdisconnected');
      if (q.method() !== 'GET' && !/thread-seen|ui-preferences/.test(p)) return r.fulfill({ status: 403, json: { error: { message: 'qa: writes refused' } } });
      if (p === '/wizard/health') { if (slow) await nap(HEALTH_MS); return r.fulfill({ json: { ok: true } }).catch(() => {}); }
      if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: [], tags: true } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
      if (p === '/wizard/hermes/api/sessions') {
        const ag = u.searchParams.get('agent') || '', key = ag === 'hermes' ? '' : ag;
        if (agentMs && key) await nap(agentMs);
        if (agentDown && key) return r.fulfill({ status: 502, json: {} });
        return r.fulfill({ json: { data: Object.entries(T[key] || {}).map(([k, s]) => raw(k, s)), has_more: false } });
      }
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const id = decodeURIComponent(m[1]), s = thread(id); if (!s) return r.fulfill({ status: 404, json: {} });
        const t0 = s.at / 1000 - 600;
        if (m[2] && slow) await nap(READ_MS);
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content], i) => ({ id: i + 1, role, content, timestamp: t0 + i * 30 })) } : { session: raw(id, s) } }).catch(() => {});
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
    const shot = async name => { if (OUT) { await nap(300); await page.screenshot({ path: path.join(OUT, `${MODE}-${name}.png`) }); } };
    if (desk) {
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 });
      await page.evaluate(() => window.__wux.openChatsList()); await nap(2500);
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      await page.waitForFunction(() => document.querySelector('.sec-tile')); await nap(900);
      await page.locator('.sec-tile[data-sec="chats"]').click(); await nap(1200);
    }
    await page.waitForFunction(() => document.querySelector('[data-chopen="wizard_agent_p1"]') && document.querySelector('[data-chopen="wizard_agent_v1"]'), null, { timeout: 20000 }); await nap(800);
    // Watch the open thread every 50 ms: whether the line ever shows, and when the answer paints.
    const watch = () => page.evaluate(() => { window.__qa = { nosaved: 0, saved: 0, t0: performance.now(), shown: 0 }; clearInterval(window.__qaT);
      window.__qaT = setInterval(() => { const q = window.__qa, vis = s => [...document.querySelectorAll(s)].some(n => n.getClientRects().length);
        if (vis('.ch-nosaved')) q.nosaved++; if (vis('.ch-saved')) q.saved++;
        if (!q.shown && [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length && /PHILO_ANSWER|PRIVATE_ANSWER/.test(n.innerText))) q.shown = Math.round(performance.now() - q.t0); }, 50); });
    const seen = () => page.evaluate(() => window.__qa);
    const open = async id => { await watch(); await page.locator(`[data-chopen="${id}"]`).filter({ visible: true }).first().click(); };
    const back = async () => { if (desk) await page.keyboard.press('Escape'); else await page.evaluate(() => history.back()); await nap(900); };
    const body = () => page.evaluate(() => [...document.querySelectorAll('.ch-msgs')].filter(n => n.getClientRects().length).map(n => n.innerText.replace(/\s+/g, ' ')).join(' | ').slice(0, 300));

    // 1. Slow probe and slow read, online: never the line; the answer paints by itself.
    let reads = 0; page.on('request', q => { if (/wizard_agent_p1\/messages/.test(q.url())) reads++; });
    await open('wizard_agent_p1'); await nap(Math.max(HEALTH_MS, READ_MS) + 2500); if (READ_MS > 12000) await page.waitForFunction(() => window.__qa.shown, null, { timeout: 30000 }).catch(() => {});
    console.log(`${MODE}: thread reads ${reads}`); await shot('1-slow-online');
    let q = await seen();
    ok(q.nosaved === 0, `${MODE}: slow Wizard (probe ${HEALTH_MS} ms, read ${READ_MS} ms): no "aren't saved" line while it loads`, { q, body: await body() });
    ok(q.shown > 0, `${MODE}: the Philosopher thread paints its messages with no tap`, { q, body: await body() });
    await back();
    // The private agent's thread, opened online once.
    slow = false; await open('wizard_agent_v1'); await nap(2000);
    q = await seen(); ok(q.shown > 0, `${MODE}: the private agent's thread opens online`, q);
    await back();
    const kept = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('wos-thread-cache', 1);
      r.onsuccess = () => { try { const g = r.result.transaction('t').objectStore('t').getAll(); g.onsuccess = () => res(g.result.map(v => ({ id: v.id, agent: v.agent || '' }))); g.onerror = () => res([]); } catch (_) { res([]); } }; r.onerror = () => res([]); }));
    ok(kept.some(v => v.id === 'wizard_agent_p1'), `${MODE}: the opened Philosopher thread has a copy on this device`, kept);
    ok(!kept.some(v => v.id === 'wizard_agent_v1'), `${MODE}: the private agent's thread is never stored`, kept);
    // 2. Offline: the Philosopher thread shows its saved copy; the private one its line.
    const look = () => page.evaluate(() => { const vis = s => [...document.querySelectorAll(s)].some(n => n.getClientRects().length);
      const text = [...document.querySelectorAll('.ch-msgs')].filter(n => n.getClientRects().length).map(n => n.innerText.replace(/\s+/g, ' ')).join(' | ');
      return { saved: vis('.ch-saved'), nosaved: vis('.ch-nosaved'), philo: /PHILO_ANSWER/.test(text), priv: /PRIVATE_ANSWER/.test(text), text: text.slice(0, 200) }; });
    const offlineChecks = async when => {
      await open('wizard_agent_p1'); await nap(2500); await shot(`${when}-offline-saved`);
      let v = await look();
      ok(v.philo && v.saved && !v.nosaved, `${MODE} (${when}): offline, the Philosopher thread opened before shows its saved copy, labelled`, v);
      await back();
      await open('wizard_agent_v1'); await nap(2500); await shot(`${when}-offline-private`);
      v = await look();
      ok(!v.priv && v.nosaved, `${MODE} (${when}): offline, the private agent's thread has no copy and says so`, v);
      await back();
    };
    offline = true; await ctx.setOffline(true); await nap(1500);
    await offlineChecks('2-same-page');
    // 3. Relaunched while the box is out of reach and the device itself is online (Tailscale off, wizard-ux issue 3360): the
    // Philosopher row is still listed and opens its saved copy; the private agent's thread left nothing on the device.
    await ctx.setOffline(false);
    const relaunch = async () => {
      await page.reload();
      if (desk) { await page.waitForFunction(() => window.__wux, null, { timeout: 30000 }); await nap(2500); await page.evaluate(() => window.__wux.openChatsList()); await nap(2500); }
      else { await page.waitForFunction(() => window.__wos && document.querySelector('.sec-tile'), null, { timeout: 30000 }); await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
        if (!await page.locator('[data-chopen]').filter({ visible: true }).count()) { await page.locator('.sec-tile[data-sec="chats"]').click(); await nap(1500); } } // (it reopens where it was)
    };
    await relaunch();
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-chopen]')].filter(n => n.getClientRects().length).map(n => n.dataset.chopen));
    await shot('3-relaunched-list');
    ok(rows.includes('wizard_agent_p1') && rows.includes('t-main'), `${MODE} (3-relaunched): Philosopher's and the main thread are listed`, rows);
    ok(!rows.includes('wizard_agent_v1'), `${MODE} (3-relaunched): the private agent's rows were never kept`, rows);
    ok(await page.evaluate(() => navigator.onLine && window.WizLive.downKnown()), `${MODE} (3-relaunched): the device is online, the box out of reach`);
    if (rows.includes('wizard_agent_p1')) {
      const t0 = Date.now(); await open('wizard_agent_p1');
      await page.waitForFunction(() => [...document.querySelectorAll('.ch-saved')].some(n => n.getClientRects().length), null, { timeout: 8000 }).catch(() => {});
      const took = Date.now() - t0, v = await look(); await shot('3-relaunched-saved');
      ok(v.philo && v.saved && !v.nosaved && took < 2500, `${MODE} (3-relaunched): the Philosopher thread shows its saved copy, labelled, in ${took} ms`, v); await back();
      await open('t-main'); await nap(1500); const m = await look();
      ok(m.saved && /Sunny, 18 C/.test(m.text), `${MODE} (3-relaunched): the main thread shows its saved copy, as before`, m); await back();
    }
    const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    ok(!/PRIVATE_ANSWER|Diary note/.test(stored), `${MODE}: nothing of the private agent's thread in localStorage`);
    if (!desk) { // Philosopher's own list, from the AI Chats menu
      await page.locator('.sec-tile[data-sec="chats"]').click(); await nap(700); await page.getByText('Philosopher', { exact: true }).last().click(); await nap(1500); await shot('3-relaunched-own-list');
      ok(await page.locator('[data-chopen="wizard_agent_p1"]').filter({ visible: true }).count() > 0 && !await page.locator('[data-chopen="t-main"]').filter({ visible: true }).count(), `${MODE} (3-relaunched): Philosopher's own list holds its thread`);
    }
    if (!desk) { // a tapped notification (Android) for that thread, still out of reach
      await relaunch(); await page.evaluate(() => window.__wosHandoff({ action: 'thread', id: 'wizard_agent_p1' })); await nap(3000);
      const v = await look(); ok(v.philo && v.saved, `${MODE} (4-notification): its notification opens the saved copy too`, v);
      // Wizard answers, the other agents' lists don't: a main chat's notification still opens it.
      offline = false; agentDown = true; await relaunch(); await page.evaluate(() => window.__wosHandoff({ action: 'thread', id: 't-main' })); await nap(3000);
      const m = await look(); ok(/Sunny, 18 C/.test(m.text) && !m.saved, `${MODE} (4-notification): a main chat's notification opens while another agent's list fails`, m); agentDown = false;
    }
    offline = false; await ctx.setOffline(false);
    // 5. The private agent's chat open, the app restarted while Wizard is out of reach, Wizard back (wizard-ux issue 3362):
    // its title, preview and messages reach no store of this device, before nor after the agents' lists are in.
    await relaunch(); if (desk) await open('wizard_agent_v1'); else await page.evaluate(() => window.__wosHandoff({ action: 'thread', id: 'wizard_agent_v1' })); await nap(2500);
    offline = true; await page.reload(); await nap(5000); agentMs = 6000; offline = false;
    const onDevice = () => page.evaluate(async () => { dispatchEvent(new Event('pagehide')); await new Promise(r => setTimeout(r, 200));
      const idb = await new Promise(res => { const q = indexedDB.open('wos-thread-cache', 1); q.onsuccess = () => { try { const g = q.result.transaction('t').objectStore('t').getAll(); g.onsuccess = () => res(g.result); } catch (_) { res([]); } }; q.onerror = () => res([]); });
      const all = [...Object.entries(localStorage), ...idb.map(v => ['copy ' + v.id, JSON.stringify(v)])];
      return { bad: all.filter(([k, v]) => /Diary note|PRIVATE_ANSWER|Note this in my diary/.test(v) || (/chats\.(agents-)?snapshot|^copy/.test(k) && /wizard_agent_v1/.test(k + v))).map(([k]) => k), main: all.some(([k, v]) => /chats\.snapshot/.test(k) && /Weather tomorrow/.test(v)) }; });
    if (desk) await page.evaluate(() => { void window.WizLive.refresh(); void window.WizLive.messages('wizard_agent_v1').catch(() => {}); }); // (the desktop does not reopen a chat by itself)
    await page.waitForFunction(() => window.WizLive.at && !window.WizLive.cached && window.WizLive.session('wizard_agent_v1'), null, { timeout: 30000 }).catch(() => {}); await nap(800);
    let kept5 = await onDevice(); await shot('5-back-before-agents'); ok(kept5.main && !kept5.bad.length, `${MODE} (5-restart): Wizard back, the agents' lists not in yet: nothing of the private chat is stored`, kept5);
    await nap(9000); agentMs = 0; kept5 = await onDevice(); await shot('5-back');
    ok(kept5.main && !kept5.bad.length, `${MODE} (5-restart): all lists in: nothing of the private chat is stored`, kept5);
    const own = await page.evaluate(() => ({ main: window.WizLive.sessions.some(s => s.id === 'wizard_agent_v1'), agent: window.WizLive.session('wizard_agent_v1')?.agent }));
    ok(!own.main && own.agent === 'private', `${MODE} (5-restart): the chat is the private agent's, not in the main list`, own);
    if (!desk) ok(/PRIVATE_ANSWER/.test(await body()), `${MODE} (5-restart): the reopened chat shows its messages`);
    ok(!errors.length, `${MODE}: no page errors`, errors);
  } catch (e) { ok(false, `${MODE}: the steps ran to the end: ` + String(e.message).split('\n')[0]); } finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try { for (const m of MODES) await run(browser, m); } finally { await browser.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  console.log(fail.length ? `${fail.length} failed` : 'all passed');
  process.exitCode = broken ? (fail.length ? 0 : 1) : (fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exitCode = 1; });
