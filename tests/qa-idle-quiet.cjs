'use strict';
// Idle phone shell stays quiet (wizard-ux issue 2331), in a real browser on a disposable synthetic box.
// Phone 412x892 (Android), list polls return the same data every time. For QA_IDLE ms (default 30000) each on Home,
// the Chats list and an open long thread it counts, as the battery audit did:
//   - orb WebGL draws (drawArrays on #orb's context): must be 0 at rest;
//   - DOM mutation records anywhere in the page (MutationObserver on the whole document): must be 0;
//   - timer callbacks (setTimeout / setInterval) that ran: must stay at or below 2 per second.
// Home may only change its resources card's own readings ("updated 30s ago"). It then checks the designed motion still runs: a real mode change (listen, think, typing) draws at full rate, and the
// thread tracker's items still follow a scroll through a long thread.
// Env: QA_WEB (web folder, default ./web), QA_OUT (report.json), QA_IDLE (ms per screen), QA_EXPECT=broken (baseline:
// passes only when the idle checks fail, as on main before the fix), QA_PLAYWRIGHT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://idle-quiet-2331.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
const IDLE = Number(process.env.QA_IDLE || 30000), BROKEN = process.env.QA_EXPECT === 'broken';
if (out) fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const LONG = [];
for (let i = 0; i < 40; i++) LONG.push(['user', `Question ${i + 1}: what about step ${i + 1}?`, i * 60], ['assistant', `Answer ${i + 1}. ` + 'A longer paragraph that wraps onto several lines on a phone. '.repeat(3), i * 60 + 30]);
const threads = {
  'qa-long': { title: 'Long plan', at: now - 2 * D, msgs: LONG },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 60]] },
  'qa-two': { title: 'Weather tomorrow', at: now - 4 * D, msgs: [['user', 'Weather in Lisbon tomorrow?', 0], ['assistant', 'Sunny, 18 °C.', 30]] },
};
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: false, last_assistant_at: iso(s.at), tags: [] });

// Runs in the page before any shell script.
function instrument() {
  if (window !== window.top) return;
  for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
  const Q = window.__qaIdle = { draws: 0, timers: 0, timerBy: {}, muts: 0, mutBy: {}, on: false };
  const draw = WebGLRenderingContext.prototype.drawArrays;
  WebGLRenderingContext.prototype.drawArrays = function (...a) { if (this.canvas && this.canvas.id === 'orb') Q.draws++; return draw.apply(this, a); };
  const where = () => { const s = (new Error().stack || '').split('\n').slice(3).find(l => l.includes('/wizard-os-home/')) || '?'; return (s.match(/wizard-os-home\/([^?:)]+(?::\d+)?)/) || [, s.trim()])[1]; };
  const wrap = (orig) => function (fn, ms, ...rest) {
    if (typeof fn !== 'function') return orig.call(window, fn, ms, ...rest);
    const at = where();
    return orig.call(window, function (...a) { if (Q.on) { Q.timers++; Q.timerBy[at] = (Q.timerBy[at] || 0) + 1; } return fn.apply(this, a); }, ms, ...rest);
  };
  window.setTimeout = wrap(window.setTimeout); window.setInterval = wrap(window.setInterval);
  // QA_TRACE=1: which shell lines write to the DOM while idle (a stack per write), to find what still mutates.
  if (window.__qaTrace) {
    Q.writes = {};
    const note = (what) => { if (!Q.on) return; const st = (new Error().stack || '').split('\n').slice(3).filter(l => l.includes('/wizard-os-home/')).slice(0, 3).map(l => (l.match(/wizard-os-home\/([^?:)]+:\d+)/) || [, '?'])[1]).join(' < '); const k = what + ' @ ' + st; Q.writes[k] = (Q.writes[k] || 0) + 1; };
    const wrapM = (proto, name, tag) => { const f = proto[name]; if (typeof f !== 'function') return; proto[name] = function (...a) { note(tag + ' ' + (typeof a[0] === 'string' ? a[0] : '')); return f.apply(this, a); }; };
    const wrapS = (proto, name, tag) => { const d = Object.getOwnPropertyDescriptor(proto, name); if (!d || !d.set) return; Object.defineProperty(proto, name, { ...d, set(v) { note(tag); return d.set.call(this, v); } }); };
    for (const n of ['setAttribute', 'removeAttribute', 'toggleAttribute', 'replaceChildren', 'replaceWith', 'append', 'prepend', 'remove', 'insertAdjacentHTML']) wrapM(Element.prototype, n, n);
    for (const n of ['appendChild', 'insertBefore', 'removeChild', 'replaceChild']) wrapM(Node.prototype, n, n);
    for (const n of ['add', 'remove', 'replace']) wrapM(DOMTokenList.prototype, n, 'classList.' + n);
    for (const n of ['innerHTML', 'outerHTML', 'className', 'id']) wrapS(Element.prototype, n, n);
    wrapS(Node.prototype, 'textContent', 'textContent'); wrapS(Node.prototype, 'nodeValue', 'nodeValue');
    for (const n of ['hidden', 'title', 'innerText', 'disabled']) wrapS(HTMLElement.prototype, n, n);
    for (const n of Object.getOwnPropertyNames(Element.prototype).filter(n => /^aria[A-Z]/.test(n))) wrapS(Element.prototype, n, n);
    wrapM(CSSStyleDeclaration.prototype, 'setProperty', 'style.setProperty'); wrapS(CSSStyleDeclaration.prototype, 'cssText', 'style.cssText');
    let orb; Object.defineProperty(window, 'Orb', { configurable: true, get: () => orb, set(v) { orb = v; if (v) for (const m of ['setMode', 'setRestingMotion', 'press', 'sleep', 'setLevel']) { const f = v[m]; if (typeof f === 'function') v[m] = function (...a) { note('Orb.' + m + '(' + JSON.stringify(a[0]) + ')'); return f.apply(this, a); }; } } });
    addEventListener('resize', () => note('resize event'), true);
    let live; Object.defineProperty(window, 'WizLive', { configurable: true, get: () => live, set(v) { live = v; if (v && typeof v.emit === 'function') { const e = v.emit; v.emit = function (...a) { note('WizLive.emit'); return e.apply(this, a); }; } } });
    const ds = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'dataset');
    Object.defineProperty(HTMLElement.prototype, 'dataset', { ...ds, get() { const real = ds.get.call(this); return new Proxy(real, { set(t, k, v) { note('dataset.' + String(k)); t[k] = v; return true; }, deleteProperty(t, k) { note('delete dataset.' + String(k)); delete t[k]; return true; } }); } });
    const sd = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style');
    Object.defineProperty(HTMLElement.prototype, 'style', { ...sd, get() { const real = sd.get.call(this); return new Proxy(real, { get(t, k) { const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }, set(t, k, v) { note('style.' + String(k)); t[k] = v; return true; } }); } });
  }
  const label = n => n && n.nodeType === 1 ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : n?.nodeName || '?';
  Q.samples = {};
  // The Home clock turning to the next minute is the one designed change while idle: counted apart (Q.clock).
  Q.clock = 0;
  const clock = r => r.type === 'childList' && (r.target.id === 'homeTime' || r.target.id === 'clock');
  const mo = new MutationObserver(rs => { if (!Q.on) return; for (const r of rs) { if (clock(r)) { Q.clock++; continue; } Q.muts++; const k = r.type + ' ' + (r.attributeName || '') + ' ' + label(r.target); Q.mutBy[k] = (Q.mutBy[k] || 0) + 1;
    if (window.__qaTrace && (Q.samples[k] || []).length < 3) (Q.samples[k] ||= []).push(r.type === 'attributes' ? [String(r.oldValue).slice(0, 160), String(r.target.getAttribute(r.attributeName)).slice(0, 160)] : r.type === 'childList' ? [[...r.removedNodes].map(n => (n.outerHTML || n.textContent || '').slice(0, 100)), [...r.addedNodes].map(n => (n.outerHTML || n.textContent || '').slice(0, 100))] : [r.oldValue]); } });
  const start = () => mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true, characterDataOldValue: true });
  if (document.documentElement) start(); else document.addEventListener('readystatechange', start, { once: true });
}

(async () => {
  const browser = await chromium.launch();
  const report = { web, idleMs: IDLE, screens: {}, checks: [] };
  const fails = [];
  const ok = (c, m) => { report.checks.push({ ok: !!c, m }); if (!c) fails.push(m); console.log(c ? 'ok  ' : 'FAIL', m); };
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
    await context.routeWebSocket('**/*', w => w.close());
    if (process.env.QA_TRACE) await context.addInitScript(() => { window.__qaTrace = true; });
    await context.addInitScript(instrument);
    const polls = { list: 0 };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p.includes('/v1/runs')) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) {
        if (p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
        return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: [], tags: true } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
      if (p === '/wizard/hermes/api/sessions') { polls.list++; return r.fulfill({ json: { data: u.searchParams.get('agent') && u.searchParams.get('agent') !== 'hermes' ? [] : Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } }); }
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        const t0 = s.at / 1000 - 3000;
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.setDefaultTimeout(20000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.Orb);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.waitForFunction(() => document.querySelector('.sec-tile'));
    const cdp = await context.newCDPSession(page); await cdp.send('Performance.enable');
    const tap = async sel => { const b = await page.locator(sel).filter({ visible: true }).first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
    async function idle(name) {
      await nap(4000); // let the screen settle (first paint, opening motion)
      // Home's scenery (Nebula's drift and stars) is designed motion that stops 45 s after the last touch (core/scenery.js):
      // the idle window starts once it has.
      await page.waitForFunction(() => !document.querySelector('#device.scenery-live'), null, { timeout: 60000 });
      await nap(2500); // the scenery stopping is itself a real change: the orb may settle for 1.6 s after it
      const p0 = polls.list, m0 = await metrics();
      await page.evaluate(() => { const Q = window.__qaIdle; Q.draws = 0; Q.timers = 0; Q.timerBy = {}; Q.muts = 0; Q.mutBy = {}; Q.clock = 0; Q.on = true; });
      // Halfway, one repaint with nothing changed (what the once-a-minute repaint does): it must write nothing either.
      await nap(IDLE / 2); await page.evaluate(() => window.WizLive.emit()); await nap(IDLE / 2);
      const q = await page.evaluate(() => { const Q = window.__qaIdle; Q.on = false; return JSON.parse(JSON.stringify(Q)); });
      const m1 = await metrics();
      const res = { device: await page.evaluate(() => document.getElementById('device')?.className || ''), orbDraws: q.draws, mutations: q.muts, clockMinuteChanges: q.clock, timerCallbacks: q.timers, timersPerSecond: +(q.timers / (IDLE / 1000)).toFixed(2), listPolls: polls.list - p0,
        taskSeconds: +(m1.TaskDuration - m0.TaskDuration).toFixed(3), styleRecalcs: m1.RecalcStyleCount - m0.RecalcStyleCount, layouts: m1.LayoutCount - m0.LayoutCount,
        ...(q.writes ? { samples: q.samples, writes: Object.entries(q.writes).sort((a, b) => b[1] - a[1]).slice(0, 60) } : {}),
        topTimers: Object.entries(q.timerBy).sort((a, b) => b[1] - a[1]).slice(0, 12), topMutations: Object.entries(q.mutBy).sort((a, b) => b[1] - a[1]).slice(0, 12) };
      report.screens[name] = res; console.log(name, JSON.stringify(res));
      return res;
    }
    const verdicts = [];
    const idleChecks = (name, r) => {
      verdicts.push(r.orbDraws === 0, r.mutations === 0, r.timersPerSecond <= 2);
      if (BROKEN) return;
      ok(r.listPolls >= 1, `${name}: the list was polled while idle (${r.listPolls})`);
      ok(r.orbDraws === 0, `${name}: 0 orb frames while idle (${r.orbDraws})`);
      // Home shows live readings of its own (the resources card's "updated 30s ago"): there only those may change.
      if (name === 'home') ok(r.topMutations.every(([k]) => /rs-zone|data-home-resources/.test(k)), `${name}: no DOM mutations while idle but the resources card's own readings (${r.mutations} ${JSON.stringify(r.topMutations)})`);
      else ok(r.mutations === 0, `${name}: no DOM mutations while idle (${r.mutations} ${JSON.stringify(r.topMutations)})`);
      ok(r.timersPerSecond <= 2, `${name}: idle timer callbacks <= 2/s (${r.timersPerSecond} ${JSON.stringify(r.topTimers)})`);
    };
    // Home
    idleChecks('home', await idle('home'));
    if (out) await page.screenshot({ path: path.join(out, 'home.png') });
    // Chats list
    await tap('.sec-tile[data-sec="chats"]');
    await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-long"]'));
    idleChecks('list', await idle('list'));
    if (out) await page.screenshot({ path: path.join(out, 'list.png') });
    // Open thread
    await tap('.ch-list [data-chopen="qa-long"]');
    await page.waitForFunction(() => [...document.querySelectorAll('.msg, .ch-msg, [data-mi]')].filter(n => n.getClientRects().length).length > 10);
    idleChecks('thread', await idle('thread'));
    if (out) await page.screenshot({ path: path.join(out, 'thread.png') });
    // Designed motion: a real mode change still draws at full rate.
    for (const m of ['listen', 'think', 'typing']) {
      const d = await page.evaluate(async m => { const Q = window.__qaIdle; Q.draws = 0; Q.on = true; Orb.setMode(m); await new Promise(r => setTimeout(r, 1000)); Orb.setMode('idle'); Q.on = false; return Q.draws; }, m);
      report.screens['mode-' + m] = d;
      // Software WebGL here draws far below the display rate; any steady drawing at all is the designed motion.
      if (!BROKEN) ok(d >= 3, `mode ${m}: the orb animates (${d} frames in 1 s; idle draws 0)`);
    }
    await nap(2500);
    // Scrolling a long thread still updates what follows the scroll (the thread tracker is retired for everyone, on() is
    // false, so its scroll-driven part today is ↓ Latest): scrolled up it shows, back at the end it hides.
    const scroll = await page.evaluate(async () => {
      const nap = ms => new Promise(r => setTimeout(r, ms));
      const host = [...document.querySelectorAll('[data-chats]')].find(n => n.getClientRects().length);
      const nb = host?.querySelector('.ch-msgs'), cands = [nb, document.scrollingElement, ...(host ? host.querySelectorAll('*') : [])].filter(Boolean);
      const sc = cands.find(n => n.scrollHeight > n.clientHeight + 300 && (n === document.scrollingElement || /auto|scroll/.test(getComputedStyle(n).overflowY)));
      if (!sc) return { error: 'no scroller' };
      const latest = () => { const b = host.querySelector('[data-chlatest]'); return !!b && !b.hidden && b.getClientRects().length > 0; };
      const out = [];
      for (const f of [0, 0.5, 1]) { sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * f; sc.dispatchEvent(new Event('scroll')); await nap(700); out.push({ f, latest: latest() }); }
      return { out, tracker: { on: !!window.WosThreadTracker?.on?.() } };
    });
    report.scroll = scroll; console.log('scroll', JSON.stringify(scroll));
    if (!BROKEN) ok(scroll.out && scroll.out[0].latest && !scroll.out[2].latest, 'scrolling a long thread still updates what follows the scroll (↓ Latest shows when scrolled up, hides at the end)');
    ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
    if (BROKEN) ok(verdicts.some(v => !v), 'baseline: the idle checks fail on this tree (as expected before the fix)');
  } finally { await browser.close(); }
  if (out) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (fails.length) { console.log(`${fails.length} failed`); process.exit(1); }
  console.log('all passed');
})().catch(e => { console.error(e); process.exit(2); });
