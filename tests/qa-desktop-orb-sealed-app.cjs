'use strict';
// wizard-ux issue 2536 (James, 7 Dec 2026): "a huge orb sits at the bottom centre of the screen, on top of Messenger's
// message input box". The AI apps desktop floats its orb at the bottom centre of the app in front; with the browser
// boundary on (the installer turns it on for boxes) the app runs sealed and the shell never found a free spot for the
// orb, so it sat on the app's message box. Real browser, synthetic box (no owner reads or writes reach a real one), a
// synthetic Messenger with a thread and its message box along the bottom, boundary on and off, a wide window (the orb
// over the app) and a narrow one (the orb in the bar below it). Each case: no orb's disc overlaps the message box's
// field or buttons, the
// orb is no bigger than designed (60 px wide, 44 px in the bar), and the message box takes a click and typing.
// QA_EXPECT=broken checks the orb rises mid-window over the tall app (main before issue 2657's fix); default checks it is gone. Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-orb-sealed-app.cjs   (QA_WEB=<web> for another build)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-dials.cjs');
const web = process.env.QA_WEB || path.join(__dirname, '..', 'web');
const out = process.env.QA_OUT || path.join(__dirname, '..', 'desktop-orb-sealed-evidence');
const BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
// a Messenger-like thread: header, messages, the message box (+, field, mic) along the bottom edge
const APP = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Messenger</title>
<script src="/wizard-os-home/core/app-client.js"></script><style>
html,body{margin:0;height:100%}body{display:flex;flex-direction:column;font:15px system-ui;background:black;color:white}
header{padding:14px 18px;border-bottom:1px solid gray}main{flex:1;overflow:auto;padding:12px 18px}
.u-composer{display:flex;gap:10px;align-items:center;padding:8px 12px;border-top:1px solid gray}
.u-composer textarea{flex:1;height:40px;border-radius:20px;padding:8px 14px;resize:none}.u-composer button{width:44px;height:44px;border-radius:22px}
</style></head><body><header>Ana Souza</header><main>${'<p>Line</p>'.repeat(6)}</main>
<div class="u-composer"><button aria-label="Attach">+</button><textarea id="box" aria-label="Message"></textarea><button aria-label="Record">mic</button></div></body></html>`;
// (wizard-ux issue 2657) an app whose controls stack up high from the bottom (four full-width rows): the orb rises over
// its bottom row only, never into the middle of the window; with more to clear it steps aside
const TALL = APP.replace(/<div class="u-composer">[\s\S]*?<\/div><\/body>/, '<div class="u-stack">' + ['Reply', 'Forward', 'Archive', 'Delete'].map(w =>
  `<div class="u-composer"><button aria-label="${w}" style="flex:1">${w}</button></div>`).join('') + '</div></body>');
const CASES = [['boundary', true, 1440, 900], ['boundary', true, 900, 800], ['same-origin', false, 1440, 900], ['same-origin', false, 900, 800], ['boundary-tall', true, 1440, 900, TALL]];
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const report = { web, expect: BROKEN ? 'broken' : 'fixed', cases: [] };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [mode, sealed, width, height, page = APP] of CASES) {
      const name = `${mode}-${width}`, entry = { name }; report.cases.push(entry);
      const b = await boot(browser, { view: 'ai-apps', on: false, width, height });
      try {
        await b.context.route('**/messenger/**', r => r.fulfill({ body: page, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' } }));
        if (sealed) {   // the box's nginx writes the shell-only token into the page when the boundary is on
          const html = fs.readFileSync(path.join(web, 'desktop.html'), 'utf8').replace('content="off"', `content="${'ab'.repeat(32)}"`);
          await b.context.route('**/wizard-os-home/desktop.html', r => r.fulfill({ body: html, contentType: 'text/html' }));
          await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1500);
        }
        assert.equal(await b.page.evaluate(() => !!window.WizShellBoundary), sealed, name + ': boundary ' + (sealed ? 'on' : 'off'));
        await b.page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.messenger));
        const frame = () => b.page.frames().find(f => /\/messenger\//.test(f.url()));
        await b.page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => /\/messenger\//.test(f.src) && f.getClientRects().length));
        await nap(800); await frame().locator('.u-composer').last().waitFor(); await b.page.mouse.move(width / 2, 200); await nap(2500);
        entry.sealed = await b.page.evaluate(() => { const f = [...document.querySelectorAll('iframe')].find(i => /\/messenger\//.test(i.src)); try { return !f.contentDocument; } catch (_) { return true; } });
        assert.equal(entry.sealed, sealed, name + ': the app frame is ' + (sealed ? 'sealed' : 'readable'));
        const bb = await frame().locator('.u-composer').last().boundingBox();
        entry.composer = { x: Math.round(bb.x), y: Math.round(bb.y), w: Math.round(bb.width), h: Math.round(bb.height) };
        // every orb disc the page shows (the glow canvas around it is masked to the disc's edge and takes no clicks)
        entry.orbs = await b.page.evaluate(() => [...document.querySelectorAll('.aad-orbbtn, .aad-orb, .wapp-orb, #orb, #orbWrap')].filter(n => {
          if (!n.getClientRects().length) return false; for (let e = n; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false; } return true;
        }).map(n => { const r = n.getBoundingClientRect(); return { cls: n.className || n.id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }));
        // the message box's own controls (+, the field, the mic): a readable app may give the orb a free spot at the end
        // of that row (round 6), so the controls are what must stay clear, the field above all
        entry.controls = [];
        for (const c of await frame().locator('.u-composer textarea, .u-composer button').all()) { const r = await c.boundingBox(); entry.controls.push({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }); }
        entry.over = entry.orbs.filter(o => entry.controls.some(c => hit(o, c)));
        await b.page.screenshot({ path: path.join(out, name + '.png') });
        // the app's frame: an orb over it rests no higher than its bottom row (its own 60 px spot + 2.5 x 60 px of lift)
        entry.frame = await b.page.evaluate(() => { const f = [...document.querySelectorAll('iframe')].find(i => /\/messenger\//.test(i.src)).getBoundingClientRect(); return { y: Math.round(f.y), b: Math.round(f.bottom) }; });
        entry.high = entry.orbs.filter(o => o.y + o.h <= entry.frame.b && o.y < entry.frame.b - 10 - 60 - 150 - 4);
        if (BROKEN) {
          assert.ok(entry.orbs.length, name + ': the orb is shown');
          // (main before issue 2657's fix; the message box overlap of issue 2536 was fixed before it)
          if (page === TALL) assert.ok(entry.high.length, name + ': broken build: the orb rises into the middle of the window ' + JSON.stringify(entry));
          continue;
        }
        assert.deepEqual(entry.high, [], name + ': no orb above the app\'s bottom row ' + JSON.stringify(entry));
        assert.deepEqual(entry.over, [], name + ': no orb on the app\'s controls ' + JSON.stringify(entry));
        if (page === TALL) continue;   // (more to clear than its bottom row: the orb steps aside; no message box to type in)
        assert.ok(entry.orbs.length, name + ': the orb is shown');
        assert.deepEqual(entry.over, [], name + ': no orb on the message box\'s field or buttons ' + JSON.stringify(entry));
        for (const o of entry.orbs) assert.ok(o.w <= 60 && o.h <= 60, name + ': the orb keeps its designed size ' + JSON.stringify(o));
        // the message box is free: a click lands on it and typing goes in
        await b.page.mouse.click(entry.composer.x + entry.composer.w / 2, entry.composer.y + entry.composer.h / 2); await nap(200);
        await b.page.keyboard.type('hi Ana'); await nap(200);
        entry.typed = await frame().locator('#box').inputValue();
        assert.equal(entry.typed, 'hi Ana', name + ': the middle of the message box takes a click and typing');
        assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], name + ': no page errors');
      } finally { await b.context.close(); }
    }
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify(report.cases.map(c => ({ name: c.name, composer: c.composer, orbs: c.orbs, over: c.over?.length, typed: c.typed }))));
  console.log('PASS desktop orb clear of a sealed app\'s message box (' + report.expect + ')');
})().catch(e => { console.error(e); process.exit(1); });
