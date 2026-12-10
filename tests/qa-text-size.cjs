'use strict';
// wizard-ux issue 2660 in a real browser: the switch wizard/text-size. The real shell on a synthetic origin (every
// write answered locally, no box reached). Cases:
//   desktop  1440x900 (and 1280x800 at Larger), AI apps layout, Nebula + Light: message text 17px / line height
//            >= 1.5 at Default, a long reply wraps at <= ~70 characters, the chat list title >= 16px, preview >= 14px,
//            time >= 13px; Text size in Settings › Look rescales messages, the list and Settings at once; at Larger
//            nothing scrolls sideways and no Settings button is clipped.
//   phone    412x915, Nebula + Light: message text at Default stays what it was (17px; Light keeps its own 15px);
//            Larger rescales the thread, the chat list and Settings without sideways scroll.
//   off      the switch off: every measured size equals origin/main's (QA_SWITCH=off; compare with QA_WEB=<main web>).
// QA_OUT=<dir> keeps the screenshots and report.json. QA_PROBE=1 prints every visible text size instead.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://text-size.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'text-size-evidence');
const switchOn = process.env.QA_SWITCH !== 'off', probe = !!process.env.QA_PROBE;
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const LONG = 'Here is the plan for the weekend, written out in full so that the reply runs long enough to fill a wide desktop pane from one edge to the other. ' +
  'We start on Saturday morning with the market, then walk along the river to the old bridge, stop for lunch at the small place with the garden, ' +
  'and keep the afternoon free for reading, a nap, or whatever the weather allows. Sunday is slower: breakfast late, a call with the family, and an early night.';
const REPLY = '## Weekend plan\n\n' + LONG + '\n\n- Inline `code` stays readable\n\n```\nconst plan = "weekend";\n```\n\n| Day | Plan |\n|---|---|\n| Sat | Market |';
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: s.preview, wizard_attention: { subject: s.subject } });
const ROWS = [
  { id: 'qa-a1', title: 'Weekend plans', subject: 'Home', at: now - 5 * 6e4, preview: 'Here is the plan for the weekend.' },
  { id: 'qa-a2', title: 'Launch checklist', subject: 'Launch', at: now - 60 * 6e4, preview: 'Which date works?' },
  { id: 'qa-a3', title: 'Voice keys', subject: 'Launch', at: now - 2 * 36e5, preview: 'Mapped the keys.' },
].map(shape);
// One routed agent of each runtime kind (host-profile, container, restricted: wizard-agent-service qa/agent-parity), each
// with its own thread carrying the same long reply: every agent's thread is drawn by the same .ch-msgs renderer.
const ROUTED = [['host-ops', 'Host ops', 'host-profile'], ['box', 'Box', 'container'], ['locked', 'Locked', 'restricted']];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'wizard' }, model: {} },
  ...ROUTED.map(([id, label], i) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 40 + 90 * i }, model: {} }))];
const ROUTED_ROWS = ROUTED.map(([agent, label, kind], i) => ({ ...shape({ id: 'qa-' + kind, title: label + ' plan', subject: 'Home', at: now - (3 + i) * 36e5, preview: 'Here is the plan.' }), agent }));
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const CASES = (process.env.QA_CASES || 'desktop,phone').split(',');

async function boot(browser, { shell, skin, size, vp }) {
  const context = await browser.newContext({ viewport: vp, serviceWorkers: 'block', reducedMotion: 'reduce', ...(shell === 'phone' ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
  const errors = [];
  await context.routeWebSocket('**/*', w => w.close());
  const mix = switchOn ? { 'wizard/text-size': true } : {};
  await context.addInitScript(({ shell, skin, mix, size }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    const seed = { 'wos.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
    if (shell === 'desktop') seed['wos.desktop-view.v1'] = 'ai-apps';
    if (size) seed['wos.text-size.v1'] = size;
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { shell, skin, mix, size });
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, endpoints: { apps: '/wizard/v1/apps', transcribe: 'api/transcribe', route: 'api/route' },
      capabilities: { voice: true, router: true, files: true, approvals: true, steer: true }, settings: { agent: { name: 'Wizard' } } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const ag = u.searchParams.get('agent') || '', mine = s => (s.agent || '') === (ag === 'hermes' ? '' : ag);
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [...ROWS, ...ROUTED_ROWS].filter(mine), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = [...ROWS, ...ROUTED_ROWS].find(x => x.id === decodeURIComponent(m[1])); if (!s || !mine(s)) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Plan my weekend please', timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.id === 'qa-a1' || s.agent ? REPLY : s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (shell === 'desktop' ? 'desktop.html' : 'index.html?phone'));
  await page.waitForFunction(() => !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await page.waitForFunction(() => window.WizLive?.ok && WizLive.sessions.length >= 3, null, { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready); await nap(800);
  return { context, page, errors };
}

const measure = page => page.evaluate(() => {
  const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const fs = n => n ? parseFloat(getComputedStyle(n).fontSize) : 0;
  const bubs = [...document.querySelectorAll('.ch-msgs .msg.a .bub')].filter(shown);
  const bub = bubs[bubs.length - 1];
  let cpl = 0;
  const p = bub && [...bub.querySelectorAll('p')].find(x => x.textContent.length > 300);
  if (p) {
    // characters per line: walk the text and count characters between line breaks (by top position)
    const r = document.createRange(), t = p.firstChild; let lines = new Map();
    for (let i = 0; i < t.length; i++) { r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects()[0]; if (!b) continue; const k = Math.round(b.top); lines.set(k, (lines.get(k) || 0) + 1); }
    const counts = [...lines.values()]; cpl = Math.max(...counts.slice(0, -1));
  }
  const cs = bub ? getComputedStyle(bub) : null;
  const row = [...document.querySelectorAll('.ch-row[data-chopen]')].filter(shown)[0];
  const q = s => row && [...row.querySelectorAll(s)].find(shown);
  const de = document.documentElement;
  return {
    bub: fs(bub), lh: cs ? parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) : 0, bubW: bub ? Math.round(bub.getBoundingClientRect().width) : 0, cpl,
    h2: fs(bub?.querySelector('h2')), code: fs(bub?.querySelector('p code, li code')), pre: fs(bub?.querySelector('pre')), table: fs(bub?.querySelector('table')),
    title: fs(q('.aad-row-t, .ch-ib-t, .ch-t')), preview: fs(q('.aad-row-p, .aad-pv, .ch-ib-pv, .ch-pv')), time: fs(q('time, .aad-time')),
    body: fs(document.body), compose: fs([...document.querySelectorAll('.ch-compose textarea')].find(shown)), sideScroll: de.scrollWidth > de.clientWidth + 1 || document.body.scrollWidth > document.body.clientWidth + 1,
    textSize: de.dataset.textSize || '', scale: getComputedStyle(de).getPropertyValue('--wz-text-scale').trim(),
  };
});
const probeAll = page => page.evaluate(() => {
  const out = new Map();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode());) {
    const n = t.parentElement; if (!n || !t.textContent.trim() || !n.getClientRects().length || n.closest('[hidden],script,style')) continue;
    const s = parseFloat(getComputedStyle(n).fontSize); const key = s + 'px ' + n.tagName.toLowerCase() + '.' + [...n.classList].slice(0, 2).join('.');
    if (!out.has(key)) out.set(key, t.textContent.trim().slice(0, 40));
  }
  return [...out].sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
});

async function openThread(page, shell) {
  if (shell === 'desktop') {
    await page.mouse.move(900, 400); await nap(300);
    await page.locator('.ch-row[data-chopen="qa-a1"]').first().click();
  }
  else await page.evaluate(() => __wos.openWizardThread('qa-a1'));

  await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a .bub')].some(n => n.getClientRects().length && /old bridge/.test(n.textContent)), null, { timeout: 10000 });
  await nap(500);
}
async function openLook(page, shell) {
  if (shell === 'desktop') await page.evaluate(() => window.__wux?.openSettings ? __wux.openSettings('appearance') : window.WosSettings?.open?.('appearance'));
  else await page.evaluate(() => window.__wos.openSettings());
  await nap(800);
  const idx = page.locator('.st-index [data-st-page="appearance"]').first();
  if (await idx.count()) { await idx.click().catch(() => {}); await nap(600); }
}

(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of CASES) for (const skin of SKINS) {
      const stem = `${shell}-${skin}-${switchOn ? 'on' : 'off'}`, entry = { stem }; report.push(entry);
      const vp = shell === 'desktop' ? { width: 1440, height: 900 } : { width: 412, height: 915 };
      const { context, page, errors } = await boot(browser, { shell, skin, vp });
      try {
        await openThread(page, shell);
        if (probe) { console.log(stem, JSON.stringify(await probeAll(page), null, 0)); }
        entry.def = await measure(page); await page.screenshot({ path: path.join(out, `${stem}-default.png`) });
        console.log(stem, 'default', JSON.stringify(entry.def));
        if (!switchOn) {
          // Look with the switch off: no Text size row (the screenshot shows the Windows part of the page)
          await openLook(page, shell);
          await page.evaluate(() => [...document.querySelectorAll('[data-settings-feature="window-glass"]')].find(n => n.getClientRects().length)?.scrollIntoView({ block: 'center' })); await nap(300);
          await page.screenshot({ path: path.join(out, `${stem}-look.png`) });
          assert.equal(await page.locator('[data-text-size-group]').count(), 0, 'no Text size with the switch off');
          entry.pass = true; continue;
        }
        if (shell === 'desktop') {
          assert.equal(entry.def.bub, 17, 'desktop message text is 17px at Default');
          assert.ok(entry.def.lh >= 1.5 - 1e-6, 'line height >= 1.5: ' + entry.def.lh);
          assert.ok(entry.def.cpl > 40 && entry.def.cpl <= 75, 'a long reply wraps at about 70 characters: ' + entry.def.cpl);
          assert.ok(entry.def.title >= 16 && (!entry.def.preview || entry.def.preview >= 14) && entry.def.time >= 13, 'chat list sizes: ' + JSON.stringify(entry.def));
          assert.ok(entry.def.body >= 15, 'shell body text >= 15px');
          // Every agent kind's thread reads the same (main vs routed: host-profile, container, restricted)
          for (const [, , kind] of ROUTED) {
            await page.locator(`.ch-row[data-chopen="qa-${kind}"]`).first().click();
            await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a .bub')].filter(n => n.getClientRects().length && /old bridge/.test(n.textContent)).length === 1, null, { timeout: 10000 });
            await nap(400);
            const m = await measure(page); (entry.routed ||= {})[kind] = { bub: m.bub, lh: m.lh, cpl: m.cpl };
            assert.ok(m.bub === 17 && m.lh >= 1.5 - 1e-6 && m.cpl > 40 && m.cpl <= 75, kind + ' thread: same 17px text and line length ' + JSON.stringify(m));
          }
          await page.locator('.ch-row[data-chopen="qa-a1"]').first().click(); await nap(600);
        } else assert.equal(entry.def.bub, /^(obsidian|landscapes|sepia|novairecito)/.test(skin) ? 15 : 17, 'phone message text at Default is what the skin had (17px; Miguel\'s compact skins keep 15px)');
        // My skin stays on top: a rule in the last stylesheet (where core/my-skin.js keeps the owner's CSS), as specific
        // as the shell's own, still sets the message size over this switch.
        // (on a skin with its own phone sizes the owner's rule names that skin too, as it must on main to beat the skin)
        const mine = shell === 'phone' && /^(obsidian|landscapes|sepia|novairecito)/.test(skin) ? `html[data-skin="${skin}"][data-shell="phone"]` : `html[data-shell="${shell}"]`;
        const mySkinTag = await page.addStyleTag({ content: `${mine} .ch-msgs .msg .bub { font-size: 22px; }` }); await nap(200);
        entry.mySkin = await page.evaluate(() => { const b = [...document.querySelectorAll('.ch-msgs .msg.a .bub')].find(n => n.getClientRects().length); return parseFloat(getComputedStyle(b).fontSize); });
        await mySkinTag.evaluate(n => n.remove());
        assert.equal(entry.mySkin, 22, 'an owner rule in My skin still wins');
        // Settings › Look › Text size: Larger rescales the thread, the list and Settings at once
        await openLook(page, shell);
        const ctl = page.locator('[data-text-size]').filter({ hasText: 'Larger' }).first();
        assert.ok(await ctl.count(), 'Settings › Look shows Text size');
        const stBefore = await page.evaluate(() => parseFloat(getComputedStyle([...document.querySelectorAll('.st-root .st-tx b')].find(n => n.getClientRects().length)).fontSize));
        await ctl.click(); await nap(500);
        await page.evaluate(() => [...document.querySelectorAll('[data-text-size-group]')].find(n => n.getClientRects().length)?.scrollIntoView({ block: 'center' })); await nap(300);
        const stAfter = await page.evaluate(() => parseFloat(getComputedStyle([...document.querySelectorAll('.st-root .st-tx b')].find(n => n.getClientRects().length)).fontSize));
        entry.settings = { stBefore, stAfter };
        await page.screenshot({ path: path.join(out, `${stem}-larger-settings.png`) });
        assert.ok(stAfter >= stBefore * 1.25, 'Settings itself rescales: ' + JSON.stringify(entry.settings));
        const clipped = await page.evaluate(() => [...document.querySelectorAll('.st-root button')].filter(b => b.getClientRects().length && b.scrollWidth > b.clientWidth + 2 && getComputedStyle(b).overflow !== 'visible' && getComputedStyle(b).textOverflow !== 'ellipsis').map(b => b.textContent.trim().slice(0, 30)));
        entry.clipped = clipped;
        assert.deepEqual(clipped, [], 'no clipped Settings buttons at Larger');
        assert.equal(await page.evaluate(() => localStorage.getItem('wos.text-size.v1')), 'larger', 'remembered on this device');
        await page.evaluate(() => window.__wux ? __wux.closeSettings() : __wos.closeSheets?.(true)); await nap(500);
        entry.larger = await measure(page);
        console.log(stem, 'larger', JSON.stringify(entry.larger), JSON.stringify(entry.settings));
        assert.ok(entry.larger.bub >= entry.def.bub * 1.25, 'messages rescale: ' + entry.larger.bub);
        assert.ok(entry.larger.compose >= entry.def.compose * 1.25, 'the composer rescales: ' + entry.def.compose + ' -> ' + entry.larger.compose);
        if (shell === 'desktop') assert.ok(entry.larger.title >= entry.def.title * 1.25 && entry.larger.time >= entry.def.time * 1.25 && entry.larger.preview >= entry.def.preview * 1.25, 'the chat list rescales: ' + JSON.stringify(entry.larger));
        assert.ok(!entry.larger.sideScroll, 'no sideways scrolling at Larger');
        await page.screenshot({ path: path.join(out, `${stem}-larger.png`) });
        // App windows zoom by the same scale (a stand-in window body with a page inside, like an app window's frame).
        entry.app = await page.evaluate(async shell => {
          const host = document.createElement('div'); host.className = shell === 'desktop' ? 'wbody' : 'frame-wrap';
          host.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px;z-index:-1';
          const f = document.createElement('iframe'); if (shell !== 'desktop') f.className = 'appframe';
          f.srcdoc = '<p style="font:16px sans-serif">app</p>'; host.append(f); document.body.append(host);
          await new Promise(r => f.onload = r);
          const r = { zoom: getComputedStyle(f).zoom, box: Math.round(f.getBoundingClientRect().width), inner: f.contentWindow.innerWidth }; host.remove(); return r;
        }, shell);
        assert.ok(Math.abs(parseFloat(entry.app.zoom) - 1.3) < 1e-6 && entry.app.box === 400 && entry.app.inner < 320, 'app windows zoom by the scale and keep their box: ' + JSON.stringify(entry.app));
        if (shell === 'phone') {
          // the phone's chat list at Larger: its 15 px titles grow by 1.3, nothing scrolls sideways
          await page.evaluate(() => { __wos.closeSheets?.(true); __wos.openSheet('inbox'); }); await nap(900);
          entry.phoneList = await page.evaluate(() => { const t = [...document.querySelectorAll('.ch-list .ch-ib-t')].find(n => n.getClientRects().length && n.getBoundingClientRect().left >= 0 && n.getBoundingClientRect().right <= innerWidth); const de = document.documentElement; return { title: t ? parseFloat(getComputedStyle(t).fontSize) : 0, sideScroll: de.scrollWidth > de.clientWidth + 1 }; });
          await page.screenshot({ path: path.join(out, `${stem}-larger-list.png`) });
          assert.ok(entry.phoneList.title >= 15 * 1.3 - 0.1 && !entry.phoneList.sideScroll, 'the phone chat list rescales: ' + JSON.stringify(entry.phoneList));
        }
        if (shell === 'desktop') {
          await page.setViewportSize({ width: 1280, height: 800 }); await nap(600);
          const m = await measure(page); entry.larger1280 = m;
          assert.ok(!m.sideScroll, 'no sideways scrolling at Larger on 1280px');
          const cut = await page.evaluate(() => [...document.querySelectorAll('.ch-pbar > .ch-ppill, .aad-chan button, .ch-row .ch-ib-t')].filter(n => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1).map(n => n.textContent.trim().slice(0, 30)));
          entry.cut1280 = cut;
          assert.deepEqual(cut.filter(t => /^(Inbox|Sent|Archived)/.test(t)), [], 'the pill bar keeps whole words at Larger on 1280px: ' + JSON.stringify(cut));
          await page.screenshot({ path: path.join(out, `${stem}-larger-1280.png`) });
        }
        // a reload keeps it (per device)
        await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 }); await nap(800);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.textSize), 'larger', 'Larger sticks after a reload');
        assert.deepEqual(errors, [], 'no page errors');
        entry.pass = true;
      } finally { await context.close(); }
    }
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(`PASS text size (${switchOn ? 'switch on' : 'switch off'}): ${CASES.join(', ')}`);
  } catch (e) { fs.writeFileSync(path.join(out, 'partial-report.json'), JSON.stringify(report, null, 2)); throw e; } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
