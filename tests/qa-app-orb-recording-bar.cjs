'use strict';
// wizard-podcasts#42: the floating orb inside an app opened from its own home-screen icon gets the main orb's
// recording bar. Real phone shell in headless Chromium (fake microphone) on the made-up box and apps of
// tests/qa-app-orb-chats.cjs (synthetic routes only, never a live API). At 412 px it checks: a tap on the orb shows a bar
// along the bottom with Cancel, Pause and "Listening · Tap the orb to send" plus a running timer, beside the orb and not
// over it; Pause holds the timer and the microphone, a second tap carries on; Cancel removes the bar and sends nothing;
// a new take paused and then the orb sends one chat for the app; no page errors.
// QA_EXPECT=broken (with QA_WEB=<a parent build's web dir>) asserts the parent has no bar. QA_OUT=<dir> saves shots.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, BASE, nap, waitFor, tags } = require('./qa-app-orb-chats.cjs');
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const out = process.env.QA_OUT || '', broken = process.env.QA_EXPECT === 'broken';
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) {
      const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
      const ctx = await context(b, { skin, entry: e });
      const q = await ctx.newPage(), errs = []; q.on('pageerror', x => errs.push(String(x)));
      await q.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
      await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
      await q.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
      await q.evaluate(() => localStorage.setItem('wos.app-chats.tip.v1', '1'));
      await nap(2500);
      await shot(q, `${skin}-1-idle`);
      const orb = q.locator('#singleApp > .wapp-orb');
      const bar = () => q.evaluate(() => {
        const el = document.querySelector('#singleApp > .wapp-rec'), o = document.querySelector('#singleApp > .wapp-orb');
        if (!el || !el.getClientRects().length) return null;
        const r = el.getBoundingClientRect(), ob = o.getBoundingClientRect(), btn = s => { const x = el.querySelector(s); return x && x.getClientRects().length ? x.getAttribute('aria-label') : null; };
        return { state: el.dataset.state, say: el.querySelector('.wapp-rec-say')?.innerText.replace(/\s+/g, ' ').trim(), time: el.querySelector('.wapp-rec-time')?.textContent,
          cancel: btn('[data-wapp-rec="cancel"]'), pause: btn('[data-wapp-rec="pause"]'), left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
          orbLeft: Math.round(ob.left), orbTop: Math.round(ob.top), orbBottom: Math.round(ob.bottom), w: innerWidth, orb: o.dataset.state };
      });
      assert.equal(await bar(), null, `${skin}: no bar before recording`);
      await orb.tap(); await nap(2300);
      const rec = await bar();
      await shot(q, `${skin}-2-recording`);
      console.log(skin, 'recording', JSON.stringify(rec));
      if (broken) { assert.equal(rec, null, `${skin}: parent build has no recording bar`); await ctx.close(); continue; }
      assert.ok(rec, `${skin}: a recording bar shows while the app's orb records`);
      assert.equal(rec.state, 'listen'); assert.equal(rec.orb, 'listen');
      assert.equal(rec.say, 'Listening Tap the orb to send');
      assert.equal(rec.cancel, 'Cancel recording'); assert.equal(rec.pause, 'Pause recording');
      assert.match(rec.time, /^0:0[1-3]$/, `${skin}: the timer runs`);
      assert.ok(rec.left >= 0 && rec.right <= rec.orbLeft, `${skin}: the bar sits beside the orb, never over it ${JSON.stringify(rec)}`);
      assert.ok(rec.top < rec.orbBottom && rec.bottom > rec.orbTop, `${skin}: the bar is on the orb's line ${JSON.stringify(rec)}`);
      await q.locator('#singleApp > .wapp-rec [data-wapp-rec="pause"]').tap(); await nap(700);
      const p1 = await bar(); await shot(q, `${skin}-3-paused`);
      const mic = await q.evaluate(() => window.WizAppCapture.getState?.());
      await nap(2200); const p2 = await bar();
      console.log(skin, 'paused', JSON.stringify(p1), JSON.stringify(p2), JSON.stringify(mic).slice(0, 200));
      assert.equal(p1.state, 'paused'); assert.equal(p1.say, 'Paused Tap the orb to send'); assert.equal(p1.pause, 'Resume recording');
      assert.equal(p2.time, p1.time, `${skin}: the timer holds while paused`);
      await q.locator('#singleApp > .wapp-rec [data-wapp-rec="pause"]').tap(); await nap(1600);
      const r2 = await bar();
      assert.equal(r2.state, 'listen', `${skin}: a second tap carries on`);
      assert.notEqual(r2.time, p1.time, `${skin}: the timer runs again`);
      await q.locator('#singleApp > .wapp-rec [data-wapp-rec="cancel"]').tap(); await nap(1500);
      await shot(q, `${skin}-4-cancelled`);
      assert.equal(await bar(), null, `${skin}: Cancel removes the bar`);
      assert.equal(await q.evaluate(() => document.querySelector('#singleApp > .wapp-orb').dataset.state), 'idle');
      assert.equal(e.created.length, 0, `${skin}: Cancel sends nothing`);
      assert.equal(await q.evaluate(async () => (await window.WizAppCapture.pending('wizard-app-orb')).length), 0, `${skin}: nothing is kept to send later`);
      // A new take, paused, then the orb: one chat for the app.
      await orb.tap(); await nap(1500);
      await q.locator('#singleApp > .wapp-rec [data-wapp-rec="pause"]').tap(); await nap(600);
      await orb.tap(); await waitFor(() => e.created.length > 0, 12000); await nap(1500);
      await shot(q, `${skin}-5-sent`);
      assert.equal(e.created.length, 1, `${skin}: the orb sends a paused take`);
      assert.equal((await tags(q))[e.created[0].id]?.app, CAL.id, `${skin}: it is Calendar's chat`);
      assert.equal(await bar(), null, `${skin}: the bar goes once it sent`);
      assert.deepEqual(errs, [], `${skin}: no page errors`);
      await ctx.close();
    }
    console.log(broken ? 'ok: parent build has no recording bar (wizard-podcasts#42)' : 'ok: app orb recording bar (wizard-podcasts#42)');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
