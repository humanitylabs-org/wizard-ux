'use strict';
// Phone bar badges at one height (wizard-ux issue 2538): the Messages unread badge sits as high as the AI chats badge.
// A real browser on a disposable synthetic box (the filled bar's fixture, tests/qa-phone-bar-filled.cjs), at 393 and
// 320 px wide (QA_W). For counts 0, 1 and 2-digit on both tiles and each of AI chats / Messages / Home selected, measured:
// 1. the AI chats and Messages badge centres share one vertical line within 1 px (selected and resting);
// 2. each count is centred in its badge, the badge at its bubble's top right, clear of the orb and the label, the
//    AI chats and Messages counts independent, 0 hides a badge;
// 3. Home, the orb, Apps, the bar's height and every tile's box (tap target) are where they are with no badges.
// Usage: QA_PLAYWRIGHT=<module> [QA_W=393] [QA_H=852] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-phone-bar-badges.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-badges-2538.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-badges-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', PIN = process.env.QA_PIN === '1', SAFE = +(process.env.QA_SAFE || 0);
const IOS = process.env.QA_IOS === '1', BAR = IOS ? 88 : 76;
const W = +(process.env.QA_W || 393), H = +(process.env.QA_H || 852), COUNT = +(process.env.QA_COUNT ?? 3);
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}${SAFE ? '-safe' : ''}`;
const report = { origin, web, skin: SKIN, width: W, pin: PIN, safe: SAFE, count: COUNT, steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: IOS ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, apps, pin }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': pin ? 'wizard-calendar' : '' })) localStorage.setItem(k, v);
    }, { skin: SKIN, apps: APPS, pin: PIN });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          // a phone with a home indicator: the shell's --safe-b is that inset (QA_SAFE px)
          if (SAFE && f === 'index.html') return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(abs, 'utf8').replace('</head>', `<style>html:root{--safe-b:${SAFE}px!important}</style></head>`) });
          return r.fulfill({ path: abs });
        }
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1200);
    const setCount = (id, n) => page.evaluate(([id, n]) => { const A = window.WizCore.apps('mobile').APP; window.WizCore.workspaceNav.setCount(id === 'wizard' ? (A.wizard || { id: 'wizard' }).id : id, n); }, [id, n]);
    const bar = () => page.evaluate(() => {
      const q = el => { if (!el) return null; const x = el.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom, w: x.width, h: x.height, cx: (x.left + x.right) / 2, cy: (x.top + x.bottom) / 2 }; };
      const dockEl = document.querySelector('#dock');
      const tiles = Object.fromEntries([...dockEl.querySelectorAll('.sec-tile')].map(b => {
        const bg = b.querySelector('.sec-bg'), nm = b.querySelector('.sec-nm'), sv = b.querySelector('.dsg svg');
        const ink = sv ? [...sv.querySelectorAll('path,rect,circle,ellipse')].filter(s => getComputedStyle(s).fill !== 'none' && !s.closest('mask,defs,clipPath')).map(s => s.getBoundingClientRect()).reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }) : null;
        let text = null;
        if (bg) { const rg = document.createRange(); rg.selectNodeContents(bg); text = q(rg); }
        return [b.dataset.sec, { on: b.classList.contains('on'), tile: q(b), name: q(nm), ink, icon: q(b.querySelector('.dsg')), badge: bg ? { ...q(bg), text: bg.textContent, textBox: text } : null }];
      }));
      return { dock: q(dockEl), orb: q(document.querySelector('#orbWrap')), tiles };
    });
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready); await nap(300);
      const d = await page.locator('#dock').boundingBox();
      await page.screenshot({ path: path.join(out, `${tag}-${name}-bar.png`), clip: { x: 0, y: Math.max(0, d.y - 30), width: W, height: d.height + 30 } });
    };
    const near = (a, b, d) => Math.abs(a - b) <= d;
    const fixed = b => ({ dock: b.dock, orb: b.orb, home: b.tiles.home.tile, homeIcon: b.tiles.home.icon, apps: b.tiles.apps.tile, appsIcon: b.tiles.apps.icon, chats: b.tiles.chats.tile, slot: b.tiles.slot.tile });
    const same = (a, b, where) => { for (const k of Object.keys(a)) for (const e of ['l', 't', 'w', 'h']) assert.ok(near(a[k][e], b[k][e], .3), `${where} 3. ${k} did not move (${e}: ${a[k][e]} vs ${b[k][e]})`); };
    report.cases = [];
    for (const sec of ['chats', 'slot', 'home']) {
      await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1500);
      await page.evaluate(() => document.activeElement?.blur?.());
      await setCount('wizard', 0); await setCount('messenger', 0); await nap(300);
      const bare = await bar();
      const here = Object.entries(bare.tiles).find(([, t]) => t.on)?.[0] || '';
      assert.equal(here, sec, `a tap on ${sec} selects it`);
      for (const [a, m] of [[0, 0], [1, 0], [0, 1], [3, 7], [12, 4], [2, 37], [12, 99]]) {
        await setCount('wizard', a); await setCount('messenger', m); await nap(250);
        const b = await bar(), where = `${W} px, ${here || 'nothing'} selected, AI chats ${a} Messages ${m}:`;
        const A = b.tiles.chats, M = b.tiles.slot;
        const c = { here, agents: a, messages: m, agentsBadge: A.badge, messagesBadge: M.badge };
        report.cases.push(c);
        // 2. independent counts, 0 hides
        assert.equal(A.badge ? A.badge.text : '', a ? String(a) : '', `${where} 2. the AI chats count`);
        assert.equal(M.badge ? M.badge.text : '', m ? String(m) : '', `${where} 2. the Messages count`);
        for (const [nm, t] of [['AI Chats', A], ['Messages', M]]) {
          if (!t.badge) continue;
          const g = t.badge;
          assert.ok(near(g.textBox.cx, g.cx, .75) && near(g.textBox.cy, g.cy, 1.5), `${where} 2. ${nm} count centred in its badge ` + JSON.stringify(g));
          assert.ok(g.l >= (t.ink.l + t.ink.r) / 2 && g.l <= t.ink.r && g.b <= (t.ink.t + t.ink.b) / 2 + 2, `${where} 2. ${nm} badge at its bubble's top right ` + JSON.stringify({ g, ink: t.ink }));
          assert.ok(g.b <= t.name.t, `${where} 2. ${nm} badge clear of the label`);
          assert.ok(g.t >= b.dock.t, `${where} 2. ${nm} badge inside the bar`);
          if (nm === 'AI Chats') assert.ok(g.r <= b.orb.l - 1, `${where} 2. AI chats badge clear of the orb`);
          else assert.ok(g.l >= b.orb.r + 1 && g.r <= M.tile.r + .5, `${where} 2. Messages badge clear of the orb and inside its tile`);
        }
        // 1. one vertical line
        if (A.badge && M.badge) {
          c.dy = +(M.badge.cy - A.badge.cy).toFixed(2);
          assert.ok(Math.abs(c.dy) <= 1, `${where} 1. badge centres ${A.badge.cy} (AI chats) vs ${M.badge.cy} (Messages)`);
        }
        // 3. nothing else moved
        same(fixed(b), fixed(bare), where);
        if (a === 12 && m === 99) await shot(`${here || 'none'}`);
      }
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    const d = (report.cases || []).filter(c => c.dy != null).map(c => c.dy);
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error && report.error.split('\n')[0], dy: d.length ? [Math.min(...d), Math.max(...d)] : null, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
