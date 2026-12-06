'use strict';
// wizard-ux issue 2496: typing in an app opened from its own home-screen icon (an installed app, as Messenger on the
// phone: index.html?app-session=<app>) must turn the floating orb blue (type mode), like the main phone shell's orb,
// so a tap dictates into that field instead of sending a voice message to the agent.
// Real phone shell in headless Chromium at 412 px (fake microphone) on the made-up box and apps of
// tests/qa-app-orb-chats.cjs (synthetic routes only, never a live API). For three apps (a plain input, a textarea and a
// contenteditable), for the input with the browser boundary on (the app frame sandboxed), and for each app opened the way
// an installed web PWA opens it (its install page /wizard-os-home/install/<id>/?launch=1, which frames the one-app page;
// a tap there moves focus differently), it checks: focusing the
// field turns the orb to type mode; one tap records and a second tap puts the transcribed words in the field, with
// nothing sent to the agent (no new chat, no /v1/runs); blurring the field brings the agent orb back, and a tap then
// sends a chat for the app as before. The main phone shell's orb (an app in a window) still goes to type mode.
// QA_EXPECT=broken (with QA_WEB=<a parent build's web dir>) asserts the parent's home-screen orb stays the agent orb.
// QA_OUT=<dir> saves shots.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, NOTES, SEARCH, ORIGIN, PREFIX, BASE, nap, waitFor } = require('./qa-app-orb-chats.cjs');
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const out = process.env.QA_OUT || '', broken = process.env.QA_EXPECT === 'broken';
const SAID = 'Add a dentist appointment next Tuesday at nine';
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
// What each app gets as its text field: Search has its own input; Calendar a textarea, Notes a contenteditable note.
const CASES = [
  { app: SEARCH, sel: '#q' },
  { app: CAL, sel: '#qa-draft', add: '<textarea id="qa-draft" rows="2" style="position:fixed;left:12px;top:120px;width:240px;font-size:18px"></textarea>' },
  { app: NOTES, sel: '#qa-note', add: '<div id="qa-note" contenteditable="true" style="position:fixed;left:12px;top:120px;width:240px;min-height:40px;background:#fff;color:#111;font-size:18px"></div>' },
  { app: SEARCH, sel: '#q', boundary: true },
];
// The installed web PWA (web/install.js): the same apps inside the install page's frame. (A framed one-app page never
// sandboxes its app: core/browser-boundary.js runs only in a top-level shell, so there is no boundary case there.)
for (const c of CASES.slice()) if (!c.boundary) CASES.push({ ...c, pwa: true });
const INSTALL = fs.readFileSync(path.join(__dirname, '..', 'web', 'install.html'), 'utf8');
const orb = h => h.evaluate(() => { const o = document.querySelector('#singleApp > .wapp-orb'); return o && { state: o.dataset.state, dictation: o.classList.contains('dictation'), label: o.getAttribute('aria-label'), mode: o.querySelector('canvas')?.parentElement?.dataset.mode || '' }; });
const value = (fr, sel) => fr.evaluate(sel => { const e = document.querySelector(sel); return e.matches('input, textarea') ? e.value : e.textContent; }, sel);

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const c of CASES) {
      const tag = `${c.app.id}${c.boundary ? '-boundary' : ''}${c.pwa ? '-pwa' : ''}`;
      const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {}, said: SAID };
      const ctx = await context(b, { skin: 'nebula', entry: e, boundary: !!c.boundary });
      // The box's per-app install page (packaging/app-install.py fills web/install.html), as an installed PWA opens it.
      await ctx.route(`${ORIGIN}${PREFIX}install/**`, r => r.fulfill({ status: 200, contentType: 'text/html', body: INSTALL.replace(/\{\{APP_ID\}\}/g, c.app.id).replace(/\{\{APP_NAME\}\}/g, c.app.name)
        .replace(/\{\{APP_BASE\}\}/g, `${PREFIX}install/${c.app.id}/`).replace(/\{\{APP_ICON\}\}/g, `${PREFIX}icon.png`) }));
      const q = await ctx.newPage(), errs = [];
      q.on('pageerror', x => { if (!(c.boundary && /Failed to read the 'serviceWorker' property/.test(String(x)))) errs.push(String(x)); });
      await q.setViewportSize({ width: 412, height: 892 });
      await q.goto(c.pwa ? `${ORIGIN}${PREFIX}install/${c.app.id}/?launch=1` : `${ORIGIN}${PREFIX}index.html?app-session=${c.app.id}`, { waitUntil: 'commit' });
      if (c.pwa) { await q.locator('iframe#session').waitFor({ timeout: 30000 }); await waitFor(() => q.frames().some(f => f.url().includes('app-session=')), 15000); }
      // The one-app page: the tab itself, or the install page's frame.
      const h = c.pwa ? q.frames().find(f => f.url().includes('app-session=')) : q;
      await h.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
      await h.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
      await h.evaluate(() => localStorage.setItem('wos.app-chats.tip.v1', '1'));
      await nap(2500);
      const fr = q.frames().find(f => { try { return new URL(f.url()).pathname.startsWith(c.app.url); } catch (_) { return false; } });
      assert.equal(await h.evaluate(() => document.querySelector('#singleApp > iframe').hasAttribute('sandbox')), !!c.boundary, `${tag}: sandboxed only with the boundary on`);
      if (c.add) await fr.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), c.add);
      const before = await orb(h);
      await fr.locator(c.sel).tap(); await nap(900);
      const focused = await orb(h);
      await shot(q, `${tag}-1-focused`);
      console.log(tag, 'before', JSON.stringify(before), 'focused', JSON.stringify(focused));
      assert.equal(before.dictation, false, `${tag}: the agent orb with no field focused`);
      if (broken) {
        assert.equal(focused.dictation, false, `${tag}: the parent build keeps the agent orb over a focused field`);
        assert.equal(focused.label, `Talk to ${c.app.name}`);
        await ctx.close(); continue;
      }
      assert.equal(focused.dictation, true, `${tag}: a focused field turns the orb to dictation`);
      assert.equal(focused.state, 'idle'); assert.equal(focused.label, 'Dictate into focused text field');
      if (focused.mode) assert.equal(focused.mode, 'type', `${tag}: the orb draws its blue type mode`);
      // One tap records, the second inserts the words; nothing goes to the agent.
      await h.locator('#singleApp > .wapp-orb').tap(); await nap(1900);
      const rec = await orb(h);
      await shot(q, `${tag}-2-dictating`);
      assert.equal(rec.dictation, true); assert.equal(rec.state, 'listen', `${tag}: dictating ${JSON.stringify(rec)}`);
      if (rec.mode) assert.equal(rec.mode, 'typing');
      assert.equal(await h.evaluate(() => document.querySelector('#singleApp > .wapp-rec .wapp-rec-say')?.innerText.replace(/\s+/g, ' ').trim()), 'Dictating Tap the orb to insert');
      await h.locator('#singleApp > .wapp-orb').tap();
      await (async () => { const end = Date.now() + 12000; while (Date.now() < end && !(await value(fr, c.sel)).includes(SAID)) await nap(200); })();
      await nap(800);
      const got = await value(fr, c.sel);
      await shot(q, `${tag}-3-inserted`);
      console.log(tag, 'field', JSON.stringify(got), 'created', e.created.length, 'runs', e.runs.length);
      assert.ok(got.includes(SAID), `${tag}: the words are in the field (${JSON.stringify(got)})`);
      assert.equal(e.created.length, 0, `${tag}: no chat for the agent`);
      assert.equal(e.runs.length, 0, `${tag}: nothing goes to /v1/runs`);
      assert.equal(await h.evaluate(() => document.querySelector('#singleApp > .wapp-rec')), null, `${tag}: the bar goes once it inserted`);
      // Blurred: the agent orb again, and a tap talks to the agent as before.
      await fr.evaluate(() => { document.activeElement?.blur(); });
      await h.evaluate(() => document.activeElement?.blur?.()); await nap(700);
      const blurred = await orb(h);
      console.log(tag, 'blurred', JSON.stringify(blurred));
      assert.equal(blurred.dictation, false, `${tag}: blurred, the orb is the agent's`);
      assert.equal(blurred.label, `Talk to ${c.app.name}`);
      await h.locator('#singleApp > .wapp-orb').tap(); await nap(1900);
      await h.locator('#singleApp > .wapp-orb').tap(); await waitFor(() => e.created.length > 0, 12000); await nap(800);
      assert.equal(e.created.length, 1, `${tag}: a tap with no field focused sends a chat for the app`);
      assert.equal(await value(fr, c.sel), got, `${tag}: the agent take inserts nothing`);
      assert.deepEqual(errs, [], `${tag}: no page errors`);
      await ctx.close();
    }
    // The main phone shell (the app in a window) still turns its orb to type mode over the field.
    for (const boundary of [false, true]) {
      if (broken) break;
      const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
      const ctx = await context(b, { skin: 'nebula', entry: e, boundary });
      const p = await ctx.newPage(); await p.setViewportSize({ width: 412, height: 892 });
      await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
      await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
      await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
      await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), SEARCH.id);
      await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), SEARCH.url, { timeout: 15000 }); await nap(2000);
      await p.frames().find(f => f.url().includes(SEARCH.url)).locator('#q').tap(); await nap(900);
      const s = await p.evaluate(() => ({ field: document.getElementById('device').classList.contains('field-dictation'), label: document.getElementById('orbWrap').getAttribute('aria-label') }));
      console.log('shell', boundary ? 'boundary' : 'same-origin', JSON.stringify(s));
      assert.equal(s.field, true, `main shell${boundary ? ' (boundary)' : ''}: type mode over the app's field`);
      await ctx.close();
    }
    console.log(broken ? 'ok: parent build keeps the agent orb over a focused field (wizard-ux#2496)' : 'ok: home-screen app orb dictates into the focused field (wizard-ux#2496)');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
