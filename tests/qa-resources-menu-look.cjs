'use strict';
// humanitylabs-org/wizard-ux#2863 in a real browser: the Resources sheet looks like the AI chats folder menu, on for
// everyone. Synthetic box only (no writes, no external hosts). For each skin (Nebula and a light skin) at 320 px,
// 393 px (phone, touch) and desktop it opens Resources › AI accounts and checks, as a person would see it:
//   the sheet is the menu's panel (opaque --wz-panel fill, 18 px corners, 1 px border); the visible ink of
//   the back arrow, the "Resources" title and the refresh icon share one vertical centre (canvas-measured
//   glyph ink against the real baseline, SVG path boxes); Devices · Health · AI accounts, each label's ink
//   centred in its tab and all three on one line, the chosen one an accent pill; usage rows are unboxed with
//   a hairline between rows; nothing clipped, values and reset lines all there, every target >= 40 px;
//   normal, loading, unavailable, disconnected, long-account, zero and many-row states; Back (touch),
//   tap outside, Escape, both refresh buttons and scrolling still work; Settings › AI usage keeps its rows.
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://resources-menu-2863.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), ref = process.env.QA_REF || '';
const out = process.env.QA_OUT || path.join(repo, 'resources-menu-look-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SIZES = [{ name: '320', w: 320, h: 700, phone: true }, { name: '393', w: 393, h: 852, phone: true }, { name: 'desktop', w: 1280, h: 820, phone: false }, { name: 'desktop-900', w: 900, h: 800, phone: false }]
  .concat(process.env.QA_SHOTS ? [{ name: '412', w: 412, h: 915, phone: true }] : []); // QA_SHOTS=1: also 412 px for the pitch's shots
fs.mkdirSync(out, { recursive: true });
const iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const LONG = 'a-very-long-subscription-account-name-for-the-team@example.test';
const win = (id, label, rem, h) => ({ id, label, remainingPercent: rem, resetsAt: iso(Date.now() + h * 36e5) });
const STATES = {
  normal: () => ({ fetchedAt: iso(Date.now()), providers: [
    { id: 'claude', name: 'Claude', status: 'ok', plan: 'Max', fetchedAt: iso(Date.now()), limits: [win('session', 'Session', 88, 1), win('weekly', 'Weekly · All models', 70, 30), win('opus', 'Weekly · Opus', 8, 30)] },
    { id: 'chatgpt', name: 'ChatGPT', status: 'ok', fetchedAt: iso(Date.now()), limits: [win('5h', '5 hour', 22, 2), win('weekly', 'Weekly', 64, 90)] }] }),
  long: () => ({ fetchedAt: iso(Date.now()), providers: [{ id: 'claude:long', provider: 'claude', name: LONG, email: LONG, status: 'ok', fetchedAt: iso(Date.now()), limits: [win('session', 'Session', 75, 2), win('weekly', 'Weekly · All models with a long window name too', 40, 50)] }] }),
  many: () => ({ fetchedAt: iso(Date.now()), providers: Array.from({ length: 6 }, (_, i) => ({ id: 'claude:' + i, provider: 'claude', name: 'Claude ' + (i + 1), status: 'ok', fetchedAt: iso(Date.now()), limits: [win('session', 'Session', 90 - i * 12, 1 + i), win('weekly', 'Weekly', 60 - i * 9, 40 + i)] })) }),
  zero: () => ({ fetchedAt: iso(Date.now()), providers: [{ id: 'claude', name: 'Claude', status: 'ok', fetchedAt: iso(Date.now()), limits: [] }] }),
  disconnected: () => ({ fetchedAt: iso(Date.now()), providers: [
    { id: 'claude', name: 'Claude', status: 'ok', fetchedAt: iso(Date.now()), limits: [win('weekly', 'Weekly', 55, 30)] },
    { id: 'chatgpt', name: 'ChatGPT', status: 'unavailable', fetchedAt: iso(Date.now()), limits: [], error: { code: 'signed_out', message: "ChatGPT isn't signed in." } }] }),
  // Issue 3154: service first. Two accounts on one service, an address-only account of a known service, a provider
  // nothing identifies, model windows, shared and differing resets, unavailable next to disconnected.
  services: () => { const at = iso(Date.now() + 90 * 36e5), now = iso(Date.now()), w = (id, label, rem, r) => ({ id, label, remainingPercent: rem, resetsAt: r });
    return { fetchedAt: now, providers: [
      { id: 'chatgpt', name: 'ChatGPT', accounts: [
        { id: 'chatgpt:a', name: 'owner@example.test', email: 'owner@example.test', status: 'ok', fetchedAt: now, limits: [win('5h', '5 hour', 80, 2), win('weekly', 'Weekly', 60, 90)] },
        { id: 'chatgpt:b', name: 'ChatGPT subscription', email: 'work@example.test', status: 'ok', fetchedAt: now, limits: [w('weekly', 'Weekly', 90, at), w('codex', 'Weekly · GPT-5 Codex', 95, at)] }] },
      { id: 'claude', name: 'Claude', accounts: [
        { id: 'claude:x', name: 'me@example.test', email: 'me@example.test', plan: 'Max', status: 'ok', fetchedAt: now, limits: [win('session', 'Session', 70, 1), win('fable', 'Weekly · Fable', 40, 30)] },
        { id: 'claude:y', name: 'Claude', status: 'unavailable', limits: [], error: { code: 'provider_error', message: 'Usage unavailable' } }] },
      { id: 'acct-77', name: 'someone@example.test', status: 'ok', fetchedAt: now, limits: [win('weekly', 'Weekly', 50, 30)] },
      { id: 'tinfoil', name: 'Tinfoil', status: 'unavailable', limits: [], error: { code: 'signed_out', message: "Tinfoil isn't signed in." } }] }; },
  unavailable: null, // the read fails (503)
  loading: 'hang', // the read never answers
};
// Ink centre of an element's text (canvas glyph metrics on the real baseline) or of its SVG paths.
const inkFn = () => {
  window.__ink = el => {
    const svg = el.querySelector('svg');
    if (svg) { let t = Infinity, b = -Infinity, l = Infinity, r = -Infinity; for (const p of svg.querySelectorAll('path')) { const q = p.getBoundingClientRect(); t = Math.min(t, q.top); b = Math.max(b, q.bottom); l = Math.min(l, q.left); r = Math.max(r, q.right); } return { y: (t + b) / 2, x: (l + r) / 2, top: t, bottom: b }; }
    const text = el.textContent.trim(), cs = getComputedStyle(el);
    const mark = document.createElement('span'); mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;padding:0;margin:0;border:0';
    el.append(mark); const base = mark.getBoundingClientRect().bottom; mark.remove();
    const range = document.createRange(); range.selectNodeContents(el); const box = range.getBoundingClientRect();
    const ctx = (window.__inkCtx ||= document.createElement('canvas').getContext('2d'));
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; const m = ctx.measureText(text);
    const top = base - m.actualBoundingBoxAscent, bottom = base + m.actualBoundingBoxDescent;
    // The range's left edge is the pen origin; the ink runs from -actualBoundingBoxLeft to actualBoundingBoxRight.
    return { y: (top + bottom) / 2, x: box.left + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, top, bottom, base };
  };
};
(async () => {
  const browser = await pw.chromium.launch(), report = [], fails = [];
  const check = (ok, what, data) => { report.push({ ok: !!ok, what, ...(data ? { data } : {}) }); if (!ok) fails.push(what + ' ' + JSON.stringify(data || '')); };
  try {
    for (const skin of SKINS) for (const size of SIZES) {
      const tag = `${skin}-${size.name}`;
      let state = 'normal', aiReads = 0;
      const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.phone, hasTouch: size.phone, serviceWorkers: 'block' });
      const errors = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin, phone }) => {
          if (window !== top) return;
          if (!sessionStorage.getItem('qa.seeded')) {
            sessionStorage.setItem('qa.seeded', '1');
            const shell = phone ? 'phone' : 'desktop';
            for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': skin }))
              localStorage.setItem(k, v);
          }
        }, { skin, phone: size.phone });
        const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/ai-usage') {
            aiReads++; const s = STATES[state];
            if (s === 'hang') return; // never answers: the sheet shows Loading…
            if (!s) return r.fulfill({ status: 503, json: { error: 'down' } });
            return r.fulfill({ json: s() });
          }
          if (p === '/api/system/load') return r.fulfill({ json: { cpuLoad: 12, percentUsedMemory: 40, percentUsed: 55, memoryTotal: 16, diskUsed: 110, diskSize: 200 } });
          if (p === '/api/system/health') return r.fulfill({ json: { available: true, checkedAt: iso(Date.now()), status: 'ok', counts: { ok: 2 }, checks: [{ key: 'services', label: 'Services', status: 'ok', value: '0 failed' }, { key: 'disk-runway', label: 'Disk runway', status: 'ok', value: '90 days' }] } });
          if (p === '/api/system/devices') return r.fulfill({ json: { devices: [{ id: 'this', kind: 'this', group: 'agent', name: 'Wizard box', status: 'online', cpus: 4, memoryTotalGB: 16, disks: [] }] } });
          if (p === '/v1/setup' || p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(inkFn);
        await page.goto(origin + prefix + (size.phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosResources && window.WosUsage && window.WosExperience && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.evaluate(() => window.WosResources.update(true)); await nap(900);
        // The desktop's Resources: the palette's Resources command (goHome, then a click on Home's readings, shown or not:
        // the AI apps layout keeps Home behind its panels).
        const opener = async () => { if (!size.phone) { await page.evaluate(() => window.__wux.goHome()); await page.waitForFunction(() => document.querySelector('#desktopHome [data-res-open]')); }
          return page.evaluate(() => { const b = [...document.querySelectorAll('[data-res-open]')].find(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
            || document.querySelector('#desktopHome [data-res-open]'); b?.click(); return !!b; }); };
        const shot = name => page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
        // The sheet's box, its empty space under the content, the dock's top (phone) and the window band it may use.
        const geom = () => page.evaluate(() => {
          const sh = document.querySelector('.rs-sheet'), b = sh.querySelector('[data-res-body]'), r = sh.getBoundingClientRect(), br = b.getBoundingClientRect();
          const head = sh.querySelector('.rs-detail-head').getBoundingClientRect(), tabs = sh.querySelector('.rs-tabs').getBoundingClientRect();
          const dock = document.querySelector('#dock'), d = dock && dock.getClientRects().length ? dock.getBoundingClientRect().top : null;
          const cs = getComputedStyle(sh), bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) || 0;
          const r1 = v => Math.round(v * 10) / 10;
          return { l: r1(r.left), r: r1(r.right), t: r1(r.top), b: r1(r.bottom), w: r1(r.width), h: r1(r.height), vw: innerWidth, vh: innerHeight, dock: d == null ? null : r1(d),
            slack: r1(r.bottom - parseFloat(cs.borderBottomWidth) - (br.top + b.scrollHeight)), scroll: b.scrollHeight > b.clientHeight + 1,
            headIn: head.top >= r.top - 0.5 && tabs.bottom <= br.top + 0.5, top0: bar + 16, bottom0: innerHeight - 16 };
        });
        const openAi = async () => {
          await page.evaluate(() => window.WosResources.back());
          if (!(await opener())) { await shot('no-opener'); assert.fail('a Resources opener on Home'); }
          await page.waitForFunction(() => !!window.WosResources.state.panel);
          await page.evaluate(() => document.querySelector('.rs-sheet [data-res-tab="ai"]').click()); await nap(500);
        };

        await openAi();
        const look = await page.evaluate(() => {
          const sh = document.querySelector('.rs-sheet'), cs = getComputedStyle(sh), head = sh.querySelector('.rs-detail-head');
          const back = head.querySelector('[data-res-close]'), title = head.querySelector('h2'), refresh = head.querySelector('[data-res-refresh]');
          const box = e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, l: r.left, r: r.right, t: r.top, b: r.bottom }; };
          const tabs = [...sh.querySelectorAll('[data-res-tab]')].map(b => { const lab = b.querySelector('span') || b; return { id: b.dataset.resTab, text: b.textContent, sel: b.classList.contains('selected'), box: box(b), ink: window.__ink(lab), clip: lab.scrollWidth > lab.clientWidth + 1 || b.scrollWidth > b.clientWidth + 1, bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color }; });
          const rows = [...sh.querySelectorAll('.us-row')].map(r => { const c = getComputedStyle(r); return { bg: c.backgroundColor, bw: c.borderLeftWidth, bt: c.borderTopWidth, radius: c.borderRadius, label: r.querySelector('.us-t b').textContent, pct: r.querySelector('.us-p').textContent, reset: (r.querySelector('.us-r') || r.closest('.us-acct')?.querySelector('.us-r-all'))?.textContent || '', first: !r.previousElementSibling?.classList.contains('us-row'),
            pctIn: (() => { const p = r.querySelector('.us-p').getBoundingClientRect(), s = sh.getBoundingClientRect(); return p.width > 0 && p.right <= s.right + 0.5 && p.left >= s.left; })(), overlap: (() => { const a = r.querySelector('.us-t b').getBoundingClientRect(), p = r.querySelector('.us-p').getBoundingClientRect(); return a.right > p.left + 0.5 && a.bottom > p.top + 0.5; })(), bar: getComputedStyle(r.querySelector('.us-bar i')).backgroundColor }; });
          const usageRefresh = sh.querySelector('[data-usage-refresh]');
          return { menu: sh.classList.contains('rs-menu'), html: sh.innerHTML.slice(0, sh.innerHTML.indexOf('<div class="rs-detail-body"')), radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, bgImage: cs.backgroundImage, bgColor: cs.backgroundColor,
            sheet: box(sh), back: { box: box(back), ink: window.__ink(back) }, title: { box: box(title), ink: window.__ink(title), text: title.textContent }, refresh: { box: box(refresh), ink: window.__ink(refresh) },
            tabs, rows, usageRefresh: usageRefresh ? box(usageRefresh) : null, notes: sh.querySelector('.us-notes')?.textContent || '', fix: [...sh.querySelectorAll('.us-fix button')].map(b => b.textContent) };
        });
        await shot('ai');
        for (const t of ['server', 'health']) { await page.evaluate(t => document.querySelector(`.rs-sheet [data-res-tab="${t}"]`).click(), t); await nap(400); await shot(t);
          check(await page.evaluate(t => !!document.querySelector(t === 'server' ? '.rs-sheet :is(.rs-device, .rs-dv-wrap)' : '.rs-sheet .rs-health li'), t), `${tag}: ${t} tab keeps its content`); }
        // wizard-ux#3153: compact and content-height on every tab, centred (phone: on the dock edge, ~3/4 wide).
        for (const t of ['server', 'health', 'ai']) {
          await page.evaluate(t => document.querySelector(`.rs-sheet [data-res-tab="${t}"]`).click(), t); await nap(300);
          const g = await geom();
          report.push({ tag, tab: t, geom: g });
          check(g.scroll || g.slack <= 2, `${tag}: ${t} panel is as tall as its content (slack ${g.slack} px)`, g);
          check(Math.abs(g.l - (g.vw - g.r)) <= 1, `${tag}: ${t} panel centred across`, g);
          if (size.phone) {
            check(g.w >= Math.min(320, g.vw - 20) - 1 && g.w >= g.vw * 0.74 && g.w <= g.vw - 19, `${tag}: ${t} about three quarters wide, all the width at 320 px (${g.w}/${g.vw})`, g);
            check(g.dock != null && g.b <= g.dock + 0.5 && g.dock - g.b <= 16, `${tag}: ${t} sits just above the dock`, g);
          } else {
            check(g.w <= 460 && Math.abs((g.t - g.top0) - (g.bottom0 - g.b)) <= 1.5, `${tag}: ${t} compact and centred in the window`, g);
          }
        }
        await page.evaluate(() => document.querySelector('.rs-sheet [data-res-tab="ai"]').click()); await nap(300);
        report.push({ tag, look: { ...look, html: undefined } });
        const hc = [look.back.ink.y, look.title.ink.y, look.refresh.ink.y], spread = Math.max(...hc) - Math.min(...hc);
        const tabYs = look.tabs.map(t => t.ink.y), tabSpread = Math.max(...tabYs) - Math.min(...tabYs);
        const tabOff = Math.max(...look.tabs.map(t => Math.abs(t.ink.y - t.box.y))), tabOffX = Math.max(...look.tabs.map(t => Math.abs(t.ink.x - t.box.x)));
        report.push({ tag, headerInkSpread: +spread.toFixed(2), tabInkSpread: +tabSpread.toFixed(2), tabInkOffY: +tabOff.toFixed(2), tabInkOffX: +tabOffX.toFixed(2) });
        check(look.tabs.map(t => t.text).join('|') === 'Devices|Health|AI accounts', `${tag}: three tabs, exact labels`, look.tabs.map(t => t.text));
        check(look.title.text === 'Resources', `${tag}: title`);
        check(look.rows.every(r => r.pct && r.reset && r.pctIn), `${tag}: every row has its percent (in the sheet) and reset line`, look.rows);
        check(look.menu, `${tag}: sheet carries the menu look`);
        check(look.radius === '18px' && look.border === '1px', `${tag}: 18 px corners and a 1 px edge`, [look.radius, look.border]);
        check(!/none/.test(look.bgImage) && !/rgba\([^)]*, 0\)$/.test(look.bgColor), `${tag}: opaque panel fill`, [look.bgImage, look.bgColor]);
        check(spread <= 1, `${tag}: back, title and refresh ink on one centre (spread ${spread.toFixed(2)} px)`, hc);
        check(tabSpread <= 0.5 && tabOff <= 1 && tabOffX <= 1.5, `${tag}: tab labels centred and on one line`, { tabSpread, tabOff, tabOffX });
        check(look.tabs.filter(t => t.sel).length === 1 && look.tabs.find(t => t.sel).id === 'ai' && look.tabs.find(t => t.sel).bg !== look.tabs.find(t => !t.sel).bg, `${tag}: the chosen tab is a visible pill`, look.tabs.map(t => [t.sel, t.bg, t.color]));
        check(look.tabs.every(t => !t.clip), `${tag}: no tab label clipped`);
        check([look.back.box, look.refresh.box, ...look.tabs.map(t => t.box), look.usageRefresh].every(b => b && b.w >= 40 && b.h >= 40), `${tag}: targets >= 40 px`);
        check(look.rows.length === 5 && look.rows.every(r => /rgba\(0, 0, 0, 0\)|transparent/.test(r.bg) && r.bw === '0px' && r.radius === '0px'), `${tag}: rows unboxed`, look.rows.map(r => [r.bg, r.bw, r.radius]));
        check(look.rows.every(r => r.bt === (r.first ? '0px' : '1px')), `${tag}: hairlines between rows only`, look.rows.map(r => r.bt));
        check(look.rows.every(r => !r.overlap), `${tag}: names and percents never collide`);
        // States: nothing goes missing.
        for (const s of ['services', 'long', 'many', 'zero', 'disconnected', 'unavailable', 'loading']) {
          state = s; await page.evaluate(() => { window.WosUsage.snap = null; window.WosUsage.error = ''; }); await page.evaluate(() => window.WosResources.back());
          if (s !== 'loading') { await page.evaluate(() => window.WosResources.update(true)); await nap(500); }
          await openAi(); if (s === 'loading') { await page.evaluate(() => { window.WosUsage.snap = null; window.WosUsage.error = ''; }); await page.evaluate(() => window.WosResources.sync()); await nap(300); }
          const v = await page.evaluate(() => { const sh = document.querySelector('.rs-sheet'), b = sh.querySelector('[data-res-body]'), s = sh.getBoundingClientRect();
            const over = [...b.querySelectorAll('.us-t b, .us-p, .us-r, .st-note, .st-empty, .us-fix button')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > s.right + 0.5 || r.left < s.left - 0.5); }).map(e => e.className || e.tagName);
            return { rows: b.querySelectorAll('.us-row').length, text: b.innerText, over, scroll: b.scrollHeight > b.clientHeight, sh: b.scrollHeight, ch: b.clientHeight }; });
          await shot('state-' + s);
          const want = { services: t => (t.match(/% used/g) || []).length === 7 && /Account status/.test(t), long: t => t.includes(LONG) && /Session/.test(t) && t.includes('All models with a long window name too'), many: t => (t.match(/% used/g) || []).length === 12, zero: t => /no quota windows/i.test(t), disconnected: t => /disconnected/i.test(t) && /Reconnect ChatGPT/.test(t) && /45% used/.test(t), unavailable: t => /unavailable/i.test(t), loading: t => /Loading/.test(t) };
          check(want[s](v.text), `${tag}: ${s} state shows what it should`, v.text.slice(0, 300));
          check(!v.over.length, `${tag}: ${s} state nothing spills out of the sheet`, v.over);
          if (s === 'services') {
            const g = await page.evaluate(() => { const b = document.querySelector('.rs-sheet [data-res-body]'), acct = [...b.querySelectorAll('.us-acct')];
              const st = [...b.querySelectorAll('.us-status .us-st')].map(e => ({ id: e.dataset.usageStatus, text: e.innerText }));
              return { svc: acct.map(a => a.querySelector('.us-svc').textContent), who: acct.map(a => a.querySelector('.us-who')?.textContent || ''),
                rows: acct.map(a => [...a.querySelectorAll('.us-row')].map(r => ({ label: r.querySelector('.us-t b').textContent, pct: r.querySelector('.us-p').textContent, own: !!r.querySelector('.us-r'), bar: !!r.querySelector('.us-bar i') }))),
                all: acct.map(a => a.querySelectorAll('.us-r-all').length), head: b.querySelector('.us-status h5')?.textContent, st, foot: [...b.querySelectorAll(':scope .st-usage > .st-note')].pop()?.textContent || '',
                fix: [...b.querySelectorAll('.us-fix button')].map(x => x.textContent) }; });
            report.push({ tag, services: g });
            await page.evaluate(() => { const b = document.querySelector('.rs-sheet [data-res-body]'); b.scrollTop = b.scrollHeight; }); await shot('state-services-end');
            check(JSON.stringify(g.svc) === JSON.stringify(['ChatGPT', 'ChatGPT', 'Claude', 'Unknown service']), `${tag}: each account led by its service, never an address`, g.svc);
            check(JSON.stringify(g.who) === JSON.stringify(['owner@example.test', 'work@example.test', 'me@example.test · Max', 'someone@example.test']), `${tag}: account identifier below the service`, g.who);
            check(g.rows.flat().every(r => r.pct && r.bar) && g.rows[1].some(r => r.label === 'Weekly · GPT-5 Codex') && g.rows[2].some(r => r.label === 'Weekly · Fable'), `${tag}: windows keep percent and bar; model windows under their service`, g.rows);
            check(g.all[1] === 1 && g.rows[1].every(r => !r.own) && g.all[0] === 0 && g.rows[0].every(r => r.own), `${tag}: one reset line when all windows reset together, else one each`, { all: g.all, rows: g.rows });
            check(g.head === 'Account status' && g.st.length === 2, `${tag}: non-reading accounts under Account status`, g.st);
            const un = g.st.find(x => x.id === 'claude:y')?.text || '', out = g.st.find(x => x.id === 'tinfoil')?.text || '';
            check((un.match(/usage unavailable|couldn.t read usage/gi) || []).length === 1 && /^Claude/.test(un), `${tag}: Usage unavailable said once`, un);
            check(/Disconnected/.test(out) && !/Usage unavailable/i.test(out) && g.fix.includes('Reconnect Tinfoil'), `${tag}: Disconnected reads differently and keeps Reconnect`, { out, fix: g.fix });
            check(/Updated/.test(g.foot) && !/times in|\//.test(g.foot), `${tag}: footer keeps freshness, drops the zone id`, g.foot);
            const opened = await page.evaluate(() => { const was = window.WizOpenApp; let got = null; window.WizOpenApp = (a, p) => { got = [a, p]; return true; }; document.querySelector('.rs-sheet .us-fix button').click(); window.WizOpenApp = was; return got; });
            check(opened && opened[0] === 'wizard-tinfoil' && opened[1] === '/wizard-tinfoil/?connect=1', `${tag}: Reconnect opens the connection app as before`, opened);
            await openAi();
          }
          if (s === 'many') {
            const moved = await page.evaluate(() => { const b = document.querySelector('.rs-sheet [data-res-body]'); b.scrollTop = 9999; return b.scrollTop; });
            check(!v.scroll || moved > 0, `${tag}: many rows scroll inside the sheet`, { moved, ...v, text: undefined });
            const g = await geom(); // wizard-ux#3153: long content scrolls in the body, header and tabs stay in view
            check(g.scroll && g.headIn && g.t >= 0 && (size.phone ? g.b <= g.dock + 0.5 : g.b <= g.vh), `${tag}: many rows scroll under a visible header and tabs`, g);
          }
        }
        // Close and refresh paths.
        state = 'normal'; await page.evaluate(() => window.WosResources.update(true)); await nap(400);
        await openAi();
        let before = aiReads; await page.evaluate(() => document.querySelector('.rs-sheet [data-res-refresh]').click()); await nap(500);
        check(aiReads > before, `${tag}: header refresh reads again`);
        before = aiReads; await page.evaluate(() => document.querySelector('.rs-sheet [data-usage-refresh]').click()); await nap(500);
        check(aiReads > before, `${tag}: AI usage refresh reads again`);
        await page.keyboard.press('Escape'); await nap(300);
        check(!(await page.evaluate(() => window.WosResources.state.panel)), `${tag}: Escape closes`);
        if (size.phone) {
          await openAi(); const b = await page.evaluate(() => { const r = document.querySelector('.rs-sheet [data-res-close]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          await page.touchscreen.tap(b.x, b.y); await nap(400);
          check(!(await page.evaluate(() => window.WosResources.state.panel)), `${tag}: touch on back closes`);
          await openAi(); const s = await page.locator('.rs-sheet').boundingBox();
          await page.touchscreen.tap(size.w / 2, s.y > 8 ? s.y / 2 : Math.min(size.h - 2, s.y + s.height + 4)); await nap(400);
          check(!(await page.evaluate(() => window.WosResources.state.panel)), `${tag}: touch outside closes`);
        } else {
          await openAi(); await page.click('.rs-sheet [data-res-close]'); await nap(300);
          check(!(await page.evaluate(() => window.WosResources.state.panel)), `${tag}: back closes`);
        }
        // The shared usage rows outside Resources (Settings › AI usage on the phone) keep their own look.
        if (size.phone && size.name === '393') {
          await page.evaluate(() => window.__wos.openSettings('usage')); await nap(900);
          const st = await page.evaluate(() => { const r = [...document.querySelectorAll('.us-row')].find(e => !e.closest('.rs-sheet') && e.getClientRects().length); if (!r) return null; const c = getComputedStyle(r); return { bg: c.backgroundColor, b: c.borderBottomWidth, radius: c.borderRadius, pad: c.padding, bar: getComputedStyle(r.querySelector('.us-bar')).height }; });
          report.push({ tag, settingsRow: st });
          if (st) fs.writeFileSync(path.join(out, `${tag}-settings-row.json`), JSON.stringify(st));
        }
        check(!errors.length, `${tag}: no page errors`, errors);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  for (const r of report) if (r.headerInkSpread !== undefined) console.log(JSON.stringify(r));
  if (fails.length) { console.log('FAIL\n' + fails.join('\n')); process.exit(1); }
  console.log(`ok: ${report.filter(r => r.what).length} checks, Resources on ${SKINS.join(', ')} at ${SIZES.map(s => s.name).join(', ')}`);
})().catch(e => { console.error(e); process.exit(1); });
