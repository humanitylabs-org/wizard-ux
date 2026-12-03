'use strict';
// wizard-ux issue 2351: the floating orb showed the old glossy picture (robert-thread-orb.png) instead of the live
// orb. Every fallback must now look like the live orb's resting frame, white mic included: the page with a canvas that
// draws nothing, the page after its GPU context is lost for good, and the native layer under the page (orb-still-wide
// + orb-mic, composed here as the Android FrameLayout does: both on the whole window).
// Real Chromium, the real overlay pages (Android asset and web copy), transparent background like the overlay window.
//   node tests/qa-everywhere-orb-still.cjs                                      candidate (this checkout)
//   QA_ROOT=<old checkout> QA_EXPECT=broken node tests/qa-everywhere-orb-still.cjs   baseline (the old picture)
//   QA_SHOTS=<dir> also saves each case (and a 412 px wide strip of them).
const {chromium} = require('../tools/qa-playwright.cjs');
const path = require('node:path'), fs = require('node:fs'), {pathToFileURL} = require('node:url');
const ROOT = path.resolve(process.env.QA_ROOT || path.join(__dirname, '..'));
const SHOTS = process.env.QA_SHOTS || '';
const EXPECT = process.env.QA_EXPECT || 'fixed';
const PAGES = [['android', 'android/app/src/main/assets/assist/everywhere.html'], ['web', 'web/assist/everywhere.html']];
const W = 76, DPR = 3; // the overlay window: ORB_DP 76 at a phone's density
const MAX_DIFF = 40;   // mean per-channel difference over the sphere, 0..255

// Mean colour difference from the live frame over the sphere (radius .6 of the half box) and the white (mic) share.
async function compare(page, live, shot) {
  return page.evaluate(async ([a, b]) => {
    const load = async s => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode();
      const c = new OffscreenCanvas(i.width, i.height), x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height); };
    const A = await load(a), B = await load(b), w = A.width, R = w / 2;
    let n = 0, diff = 0, white = 0;
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      if ((x - R) ** 2 + (y - R) ** 2 > (R * .6) ** 2) continue;
      const k = (y * w + x) * 4; n++;
      for (let c = 0; c < 3; c++) diff += Math.abs(A.data[k + c] - B.data[k + c]) / 3;
      if (B.data[k] > 225 && B.data[k + 1] > 225 && B.data[k + 2] > 225 && B.data[k + 3] > 225) white++;
    }
    return {diff: diff / n, white: white / n};
  }, [live, shot]);
}

(async () => {
  const browser = await chromium.launch({args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
  const rows = []; let bad = 0; const strip = [];
  if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});
  const bg = '<style>html,body{margin:0;background:#1e1a28}</style>';
  for (const [name, rel] of PAGES) {
    const page = await browser.newPage({viewport: {width: W, height: W}, deviceScaleFactor: DPR});
    await page.goto(pathToFileURL(path.join(ROOT, rel)).href);
    await page.waitForFunction(() => window.E && window.Orb);
    await page.evaluate(() => { E.look({skin: 'nebula', filter: 'none'}); E.state({mode: 'idle'}); document.body.style.background = '#1e1a28'; });
    await page.waitForTimeout(2500); // settled into the still resting frame
    const snap = async label => { const b = await page.screenshot(); if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${name}-${label}.png`), b); strip.push(b); return b.toString('base64'); };
    const live = await snap('live');
    const webgl = await page.evaluate(() => Orb.webgl);
    const cases = {};
    await page.evaluate(() => { document.getElementById('orb').style.visibility = 'hidden'; });
    cases.canvasNotDrawn = await compare(page, live, await snap('canvas-not-drawn'));
    await page.evaluate(() => { document.getElementById('orb').style.visibility = ''; });
    // Lost for good, as on a phone whose GPU never comes back: orb.js's retries get no context, so the page shows its picture.
    await page.evaluate(() => {
      const ext = Orb.canvas.getContext('webgl').getExtension('WEBGL_lose_context');
      HTMLCanvasElement.prototype.getContext = () => null;
      Orb.sleep(true); ext.loseContext(); Orb.sleep(false);
    });
    await page.waitForFunction(() => !Orb.webgl && !document.getElementById('orbFallback').hidden, null, {timeout: 8000});
    await page.waitForTimeout(400);
    cases.contextLost = await compare(page, live, await snap('context-lost'));
    // The native layer under the page (EverywhereService.buildWindow): what shows when the page draws nothing at all.
    const dir = pathToFileURL(path.join(ROOT, 'android/app/src/main/assets/assist/')).href;
    const nat = fs.existsSync(path.join(ROOT, 'android/app/src/main/assets/assist/orb-still-wide.png'))
      ? `<img src="${dir}orb-still-wide.png" style="position:absolute;inset:0;width:100%;height:100%"><img src="${dir}orb-mic.png" style="position:absolute;inset:0;width:100%;height:100%">`
      : `<img src="${dir}robert-thread-orb.png" style="position:absolute;left:20%;top:20%;width:60%;height:60%;border-radius:50%">`;
    await page.setContent(bg + nat);
    await page.waitForTimeout(200);
    cases.nativeLayer = await compare(page, live, await snap('native-layer'));
    const ok = webgl && Object.values(cases).every(c => c.diff < MAX_DIFF && c.white > .02);
    if (!ok) bad++;
    rows.push({page: name, liveWebgl: webgl, ...Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, `diff ${v.diff.toFixed(1)} · mic ${(v.white * 100).toFixed(1)}%`])), ok});
    await page.close();
  }
  if (SHOTS) {
    // One 412 px wide strip: live, canvas not drawn, context lost, native layer (android page row).
    const p = await browser.newPage({viewport: {width: 412, height: 103}});
    await p.setContent('<body style="margin:0;background:#1e1a28;display:flex">' + strip.slice(0, 4).map(b => `<img style="width:103px;height:103px" src="data:image/png;base64,${b.toString('base64')}">`).join('') + '</body>');
    await p.screenshot({path: path.join(SHOTS, 'strip-412.png')});
  }
  await browser.close();
  console.table(rows);
  if (EXPECT === 'broken') {
    if (!bad) { console.error('expected the baseline to show the old picture, but every case looks like the live orb'); process.exit(1); }
    console.log(`baseline: ${bad}/${rows.length} pages show a fallback that does not look like the live orb (as reported)`);
  } else {
    if (bad) { console.error(`${bad}/${rows.length} pages show a fallback that does not look like the live orb`); process.exit(1); }
    console.log(`candidate: every fallback looks like the live orb, mic included, on all ${rows.length} pages`);
  }
})().catch(e => { console.error(e); process.exit(1); });
