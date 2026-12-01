'use strict';
// wizard-ux issue 2262: after the overlay WebView was paused, a lost GPU context left the floating orb a flat picture
// for good. Real Chromium, the real overlay pages (Android asset and web copy): pause/resume with a forced context
// loss, a loss without any event, a loss while awake, and a GPU that stays unavailable.
//   node tests/qa-everywhere-orb-revive.cjs                      candidate (this checkout)
//   QA_ROOT=<old checkout> QA_EXPECT=broken node tests/qa-everywhere-orb-revive.cjs   baseline
//   QA_CYCLES=<n> (default 20), QA_SHOTS=<dir> saves a phone-size shot after the last cycle.
const {chromium} = require('../tools/qa-playwright.cjs');
const path = require('node:path'), fs = require('node:fs'), {pathToFileURL} = require('node:url');
const ROOT = path.resolve(process.env.QA_ROOT || path.join(__dirname, '..'));
const EXPECT = process.env.QA_EXPECT || 'fixed';
const CYCLES = +process.env.QA_CYCLES || 20;
const SHOTS = process.env.QA_SHOTS || '';
const PAGES = [['android', 'android/app/src/main/assets/assist/everywhere.html'], ['web', 'web/assist/everywhere.html']];

// Share of the orb's ring (between the icon and the edge) the live canvas paints, read from a real screenshot with the
// picture disc and the picture orb taken away, so only the WebGL canvas can paint it.
async function liveCover(page) {
  await page.evaluate(() => { for (const id of ['orbDisc', 'orbFallback']) document.getElementById(id).style.visibility = 'hidden'; });
  const png = (await page.screenshot({omitBackground: true})).toString('base64');
  await page.evaluate(() => { for (const id of ['orbDisc', 'orbFallback']) document.getElementById(id).style.visibility = ''; });
  return page.evaluate(async png => {
    const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data, cx = img.width / 2, cy = img.height / 2, R = img.width / 2;
    let n = 0, on = 0;
    for (let a = 0; a < 360; a += 10) for (const f of [.36, .42, .48]) {
      const px = Math.round(cx + Math.cos(a * Math.PI / 180) * R * f), py = Math.round(cy + Math.sin(a * Math.PI / 180) * R * f);
      n++; if (d[(py * img.width + px) * 4 + 3] > 153) on++;
    }
    return on / n;
  }, png);
}
const state = page => page.evaluate(() => {
  const c = document.querySelectorAll('canvas#orb');
  return {webgl: Orb.webgl, canvases: c.length, canvasShown: !c[0].hidden, pictureShown: !document.getElementById('orbFallback').hidden, frames: Orb.frames};
});
const live = s => s.webgl && s.canvasShown && !s.pictureShown && s.canvases === 1;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.QA_CHROME || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
  let bad = 0;
  const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
  if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});
  for (const [name, rel] of PAGES) {
    const page = await browser.newPage({viewport: {width: 76, height: 76}, deviceScaleFactor: 3});
    const warnings = []; page.on('console', m => { if (/^orb/.test(m.text())) warnings.push(m.text()); });
    await page.goto(pathToFileURL(path.join(ROOT, rel)).href);
    await page.waitForFunction(() => window.E && window.Orb);
    await page.evaluate(() => { E.look({skin: 'nebula', filter: 'none'}); E.state({mode: 'idle'}); });
    await page.waitForTimeout(700);
    check(live(await state(page)) && await liveCover(page) > .9, `${name}: live orb at start`);

    // 1. What the phone does (syncOrbSleep): pause, the GPU context is dropped while paused, resume.
    let back = 0, painted = 0;
    for (let i = 0; i < CYCLES; i++) {
      await page.evaluate(() => {
        Orb.sleep(true);
        const g = document.getElementById('orb').getContext('webgl'), ext = g && g.getExtension('WEBGL_lose_context');
        if (ext && !g.isContextLost()) ext.loseContext();
      });
      await page.waitForTimeout(60);
      await page.evaluate(() => Orb.sleep(false));
      await page.waitForTimeout(250);
      const s = await state(page);
      if (live(s)) back++;
      if (await liveCover(page) > .9) painted++;
    }
    check(back === CYCLES && painted === CYCLES, `${name}: live canvas back and painting after ${back}/${CYCLES} (painted ${painted}) pause/resume cycles with a forced context loss`);
    if (SHOTS) await page.screenshot({path: path.join(SHOTS, `${name}-after-${CYCLES}-cycles.png`), omitBackground: true});

    // 2. The wizard-ux#1706 case: the context reads lost with no webglcontextlost event at all.
    await page.evaluate(() => {
      const g = document.getElementById('orb').getContext('webgl');
      g.isContextLost = () => true; // this one context only; a fresh one (or a fresh canvas) reads normally
      Orb.sleep(true); Orb.sleep(false);
    });
    await page.waitForTimeout(900);
    check(live(await state(page)), `${name}: lost without any event, live again`);

    // 3. Lost while awake and on screen (no sleep/wake from the host): it comes back on its own.
    await page.evaluate(() => document.getElementById('orb').getContext('webgl').getExtension('WEBGL_lose_context')?.loseContext());
    await page.waitForTimeout(1200);
    check(live(await state(page)), `${name}: lost while awake, live again without a wake`);

    // 4. The GPU stays unavailable: the picture stays (never a blank canvas) and it says why, after a few tries.
    await page.evaluate(() => {
      window.__gc = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, o) { return t === 'webgl' ? null : window.__gc.call(this, t, o); };
      window.__gc.call(document.getElementById('orb'), 'webgl').getExtension('WEBGL_lose_context')?.loseContext();
    });
    await page.waitForTimeout(6500);
    let s = await state(page);
    check(!s.webgl && s.pictureShown && !s.canvasShown, `${name}: no GPU: the picture orb shows`);
    check(warnings.some(w => /still no WebGL after 3 tries/.test(w)), `${name}: no GPU: logged why (${warnings.slice(-1)[0] || 'nothing'})`);
    // ...and the next wake, with the GPU back, is the live orb again.
    await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = window.__gc; Orb.sleep(true); Orb.sleep(false); });
    await page.waitForTimeout(500);
    s = await state(page);
    check(live(s) && await liveCover(page) > .9, `${name}: GPU back on the next wake: live orb`);
    await page.close();
  }
  await browser.close();
  if (EXPECT === 'broken') { console.log(bad ? `baseline broken as expected (${bad} failures)` : 'baseline unexpectedly passes'); process.exit(bad ? 0 : 1); }
  console.log(bad ? `${bad} failures` : 'all checks passed');
  process.exit(bad ? 1 : 0);
})();
