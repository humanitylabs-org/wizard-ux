'use strict';
// Filled phone bar (wizard-ux issue 2484, switch wizard/phone-bar-filled, off by default), in a real browser on a
// disposable synthetic box (every write is refused or answered by the fixture). A phone (393 x 852 by default) with 14
// chats, 3 waiting on the main agent, Messenger installed (the third slot's default), the AI chats list in front.
// Measured with the switch on, then flipped off live in the same page:
// 1. the bar is 76 px tall (66 off), the safe area added below it (QA_IOS=1: an iPhone in James's skins, 88 px, 78 off);
// 2. the four icons are filled (no outline), one colour: resting #8F8CA3, the selected one #C4B5FD, the only lit one;
// 3. the labels read Home, Agents, Messages, Apps, none cut; the selected one is the only white label;
// 4. the badge sits at the Agents bubble's top right, a two-digit count touches neither the orb nor the label, 0 hides it;
// 5. the pill bar and the + float 10 px higher than off, nothing overlaps the bar, keyboard open and closed;
// 6. a pinned app in the third slot keeps its own icon and name (QA_PIN=1);
// 7. switch off: today's bar (66 px, Chats, Messenger, outline icons).
// Usage: QA_PLAYWRIGHT=<module> [QA_W=393] [QA_H=852] [QA_SKIN=nebula] [QA_PIN=1] [QA_SAFE=34] [QA_IOS=1] [QA_COUNT=3]
//        [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-phone-bar-filled.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-filled-2484.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-filled-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', PIN = process.env.QA_PIN === '1', SAFE = +(process.env.QA_SAFE || 0);
const IOS = process.env.QA_IOS === '1', BAR = IOS ? 88 : 76, BAR_OFF = IOS ? 78 : 66;
const W = +(process.env.QA_W || 393), H = +(process.env.QA_H || 852), COUNT = +(process.env.QA_COUNT ?? 3);
const ID = 'wizard/phone-bar-filled';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}${PIN ? '-pin' : ''}${SAFE ? '-safe' : ''}${IOS ? '-ios' : ''}-n${COUNT}`;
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
    await context.addInitScript(({ id, skin, apps, pin }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': pin ? 'wizard-calendar' : '',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [id]: true } }) })) localStorage.setItem(k, v);
    }, { id: ID, skin: SKIN, apps: APPS, pin: PIN });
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
    // the main agent's waiting count, as the box's counts would give it (wizard:app-counts repaints the bar)
    const setCount = n => page.evaluate(n => { const A = window.WizCore.apps('mobile').APP; window.WizCore.workspaceNav.setCount((A.wizard || { id: 'wizard' }).id, n); }, n);
    await setCount(COUNT); await nap(600);
    const isOn = () => page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready); await nap(400);
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
      const d = await page.locator('#dock').boundingBox();
      await page.screenshot({ path: path.join(out, `${tag}-${name}-bar.png`), clip: { x: 0, y: Math.max(0, d.y - 90), width: W, height: Math.min(H - Math.max(0, d.y - 90), d.height + 90) } });
    };
    const bar = () => page.evaluate(() => {
      const q = el => { if (!el) return null; const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(1), r: +x.right.toFixed(1), t: +x.top.toFixed(1), b: +x.bottom.toFixed(1), w: +x.width.toFixed(1), h: +x.height.toFixed(1) }; };
      const dockEl = document.querySelector('#dock'), dock = q(dockEl);
      const sp = document.createElement('i'); sp.style.cssText = 'position:absolute;height:var(--safe-b, 0px)'; dockEl.append(sp); const safe = sp.getBoundingClientRect().height; sp.remove();
      const tiles = [...dockEl.querySelectorAll('.sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), bg = b.querySelector('.sec-bg'), sv = ic.querySelector('svg');
        const shown = [...nm.querySelectorAll('span')].filter(x => x.getClientRects().length);
        // the label's baseline: a zero-size inline-block at the end of the text sits on it
        const m = document.createElement('i'); m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; nm.append(m); const base = +m.getBoundingClientRect().top.toFixed(1); m.remove();
        const shapes = sv ? [...sv.querySelectorAll('path,rect,circle,ellipse')].map(s => { const cs = getComputedStyle(s); return { fill: cs.fill, stroke: cs.stroke, sw: cs.strokeWidth }; }) : [];
        const ink = sv ? [...sv.querySelectorAll('path,rect,circle,ellipse')].filter(s => getComputedStyle(s).fill !== 'none' && getComputedStyle(s).display !== 'none' && !s.closest('mask,defs,clipPath')).map(s => s.getBoundingClientRect()).reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }) : null;
        return { sec: b.dataset.sec, on: b.classList.contains('on'), label: (shown.map(s => s.textContent).join('') || nm.textContent).trim(),
          tile: q(b), icon: q(ic), svg: q(sv), ink: ink && ink.r > ink.l ? { l: +ink.l.toFixed(1), t: +ink.t.toFixed(1), w: +(ink.r - ink.l).toFixed(1), h: +(ink.b - ink.t).toFixed(1), cx: +((ink.l + ink.r) / 2).toFixed(1) } : null,
          colour: getComputedStyle(ic).color, nameColour: getComputedStyle(nm).color, nameOpacity: getComputedStyle(nm).opacity, iconOpacity: getComputedStyle(ic).opacity, shapes, sigil: !!ic.querySelector('.sgi, img') || ic.classList.contains('sec-empty'),
          name: q(nm), base, font: parseFloat(getComputedStyle(nm).fontSize), whole: nm.scrollWidth <= nm.clientWidth + .5 && nm.scrollHeight <= nm.clientHeight + .5,
          badge: bg ? { ...q(bg), text: bg.textContent, ring: getComputedStyle(bg).boxShadow } : null };
      });
      const wrap = document.querySelector('#orbWrap');
      const vis = el => !!el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const pills = [...document.querySelectorAll('.ch-pbar')].filter(vis).map(q);
      const fab = [...document.querySelectorAll('.ch-fab')].filter(vis).map(q);
      return { dock, safe, tiles, orb: q(wrap), pills, fab, vh: innerHeight };
    });
    const orbMark = () => page.evaluate(() => { const a = document.querySelector('#orbApp'); if (!a) return null; const cs = getComputedStyle(a, '::after'), r = a.getBoundingClientRect(); return { shown: getComputedStyle(a).display !== 'none' && r.width > 0, after: cs.content, mask: /svg/.test(cs.maskImage || cs.webkitMaskImage || ''), bg: cs.backgroundColor, kids: [...a.children].filter(k => getComputedStyle(k).display !== 'none').length }; });
    const NAMES = ['Home', 'Agents', PIN ? 'Calendar' : 'Messages', 'Apps'];
    const near = (a, b, d = .6) => Math.abs(a - b) <= d;
    const checkOn = (b, where, here) => {
      const top = b.dock.t;
      // 1. 76 px over the safe area, which sits below it
      assert.ok(near(b.dock.h, BAR + b.safe, .2), `${where} 1. the bar is ${BAR} px + the safe area ${b.dock.h} (safe ${b.safe})`);
      assert.ok(near(b.dock.b, b.vh, .2), `${where} 1. the bar ends at the screen's bottom`);
      // 3. labels
      assert.deepEqual(b.tiles.map(t => t.label), NAMES, `${where} 3. the four names`);
      for (const t of b.tiles) {
        assert.ok(t.whole, `${where} 3. ${t.label} shown whole`);
        assert.ok(t.name.l >= t.tile.l - .5 && t.name.r <= t.tile.r + .5, `${where} 3. ${t.label} inside its tile ` + JSON.stringify(t.name));
        assert.ok(t.name.b <= top + BAR + .5, `${where} 1. ${t.label} inside the ${BAR} px, above the safe area`);
        assert.ok(near(t.base, top + 51.2, .6), `${where} 1. ${t.label} baseline 51.2 px under the bar's top ` + (t.base - top));
        if (PIN && t.sec === 'slot') { assert.ok(t.sigil || !t.ink, `${where} 6. the pinned app keeps its own icon`); continue; }
        // 2. filled, one colour
        assert.ok(t.shapes.length && t.shapes.every(x => x.stroke === 'none' && /url\(/.test(x.fill)), `${where} 2. ${t.label} filled, no outline ` + JSON.stringify(t.shapes));
        assert.equal(t.colour, t.on ? 'rgb(196, 181, 253)' : 'rgb(143, 140, 163)', `${where} 2. ${t.label} colour`);
        assert.equal(t.iconOpacity, '1', `${where} 2. ${t.label} at full strength`);
      }
      // 2. the ink sizes and tops (the hat, the two bubbles, the grid)
      const ink = Object.fromEntries(b.tiles.filter(t => t.ink && !(PIN && t.sec === 'slot')).map(t => [t.sec, t]));
      const want = { home: [17.3, 22.3, 16], chats: [19.7, 19.7, 17.3], slot: [18.7, 18.7, 17.3], apps: [20, 21.7, 15] };
      for (const [k, [w, h, dy]] of Object.entries(want)) {
        if (!ink[k]) continue;
        assert.ok(near(ink[k].ink.w, w) && near(ink[k].ink.h, h), `${where} 2. ${k} ink ${w} x ${h}: ` + JSON.stringify(ink[k].ink));
        assert.ok(near(ink[k].ink.t - top, dy), `${where} 2. ${k} ink top ${dy} px under the bar's top: ${ink[k].ink.t - top}`);
        const cx = (ink[k].tile.l + ink[k].tile.r) / 2 + (k === 'chats' ? 2 : 0);
        assert.ok(near(ink[k].ink.cx, cx, .8), `${where} 2. ${k} centred in its column${k === 'chats' ? ' + 2 px' : ''}: ${ink[k].ink.cx} vs ${cx}`);
      }
      // 5. the selected place is the only lit icon and the only white label
      const lit = b.tiles.filter(t => t.on);
      assert.deepEqual(lit.map(t => t.sec), [here], `${where} 5. one selected place`);
      assert.ok(b.tiles.filter(t => !t.on).every(t => t.nameColour !== lit[0].nameColour || +t.nameOpacity < 1), `${where} 5. the only white label`);
      // 4. the badge on the Agents bubble, clear of the orb and the label; 0 hides it
      const a = b.tiles.find(t => t.sec === 'chats');
      if (!COUNT) assert.equal(a.badge, null, `${where} 4. a count of 0 hides the badge`);
      else {
        assert.equal(a.badge.text, String(COUNT > 99 ? '99+' : COUNT), `${where} 4. the count`);
        assert.ok(a.badge.l >= a.ink.cx && a.badge.l <= a.ink.l + a.ink.w && a.badge.b <= a.ink.t + a.ink.h / 2 + 2, `${where} 4. the badge at the bubble's top right ` + JSON.stringify({ badge: a.badge, ink: a.ink }));
        assert.ok(a.badge.r <= b.orb.l - 1, `${where} 4. the badge clear of the orb ` + JSON.stringify({ badge: a.badge, orb: b.orb }));
        assert.ok(a.badge.b <= a.name.t, `${where} 4. the badge clear of the label`);
        assert.match(a.badge.ring, /0px 0px 0px 1.5px/, `${where} 4. the badge keeps its dark ring`);
      }
      // 7. the orb's white mic
    };
    assert.equal(await isOn(), true, 'the switch is on');
    await setCount(COUNT); await nap(300);
    const on = report.steps.on = await bar(); await shot('on');
    checkOn(on, 'on', 'chats');
    const mic = report.mic = await orbMark();
    assert.ok(mic && mic.shown && mic.mask && mic.bg === 'rgb(255, 255, 255)' && mic.kids === 0, '7. a white mic in the orb, no app mark ' + JSON.stringify(mic));
    // the others selected in turn (a tap on each; the slot and Apps open their menu or app)
    for (const sec of ['home', 'apps', 'slot']) {
      await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1100);
      await page.keyboard.press('Escape').catch(() => {}); await setCount(COUNT); await nap(300);
      const st = report.steps['on-' + sec] = await bar();
      const here = st.tiles.find(t => t.on)?.sec;
      if (sec === 'home') assert.equal(here, 'home', 'Home is the selected place after a tap');
      if (here) checkOn(st, 'on, ' + sec + ' tapped', here);
    }
    await page.locator('#dock .sec-tile[data-sec="chats"]').click(); await nap(1200);
    // 2 (pill bar and +): 10 px higher than off, the same gaps, nothing over the bar; keyboard open (the page shrinks)
    const riders = b => ({ pill: b.pills[0], fab: b.fab[0], top: b.dock.t });
    const ron = report.riders = { on: riders(await bar()) };
    await page.setViewportSize({ width: W, height: H - 330 }); await nap(900);
    const kb = report.steps.keyboard = await bar(); await shot('keyboard');
    report.riders.keyboard = riders(kb);
    for (const x of [...kb.pills, ...kb.fab]) assert.ok(x.b <= kb.dock.t + .5, 'keyboard open: nothing over the bar ' + JSON.stringify({ x, dock: kb.dock }));
    await page.setViewportSize({ width: W, height: H }); await nap(900);
    await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1400);
    assert.equal(await isOn(), false, 'flipped off live');
    const off = report.steps.off = await bar(); await shot('off');
    report.riders.off = riders(off);
    assert.ok(near(off.dock.h, BAR_OFF + off.safe, .2), `off: today's ${BAR_OFF} px bar`);
    assert.deepEqual(off.tiles.map(t => t.label), ['Home', 'Chats', PIN ? 'Calendar' : 'Messenger', 'Apps'], 'off: today\'s names');
    assert.ok(off.tiles.every(t => !t.shapes.some(x => /url\(/.test(x.fill))), 'off: no filled shapes');
    const mOff = report.micOff = await orbMark();
    assert.ok(!mOff || mOff.after === 'none' || mOff.after === 'normal', 'off: no mic in the orb ' + JSON.stringify(mOff));
    for (const k of ['pill', 'fab']) {
      const a = ron.on[k], z = report.riders.off[k];
      assert.ok(a && z, `2. the ${k} is there on and off`);
      assert.ok(near(z.b - a.b, 10, .6), `2. the ${k} sits 10 px higher: ${z.b} -> ${a.b}`);
      assert.ok(near(ron.on.top - a.b, z.b < 1e9 ? report.riders.off.top - z.b : 0, .6), `2. the ${k} keeps its gap to the bar`);
      assert.ok(a.b <= ron.on.top + .5, `2. the ${k} is above the bar`);
    }
    report.compare = { dock: `${off.dock.h} -> ${on.dock.h}`, orbTop: `${off.orb.t} -> ${on.orb.t}`, iconTop: on.tiles.map((t, i) => `${t.label} ${off.tiles[i].icon.t} -> ${t.svg && t.svg.t}`), baseline: `${off.tiles[0].base} -> ${on.tiles[0].base}` };
    await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1400);
    assert.equal(await isOn(), true, 'flipped back on live');
    await setCount(COUNT); await nap(300);
    checkOn(await bar(), 'on again', 'chats');
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
