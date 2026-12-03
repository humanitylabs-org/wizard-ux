#!/usr/bin/env node
/* Renders the orb's fallback pictures from the live orb itself (wizard-ux issue 2351), so a fallback can't be told
   apart from the resting live orb. It opens the floating orb's own page (android assist/everywhere.html, Nebula, no
   skin filter: every host tints the picture with the skin's filter itself) in headless Chromium with SwiftShader
   WebGL, waits for orb.js's still resting frame, and writes:
     orb-still-wide.png  the floating orb's whole box: sphere (64% across), rim and glow, as the page draws it;
     orb-still.png       the sphere alone, edge to edge like the old picture, for the other fallbacks;
     orb-mic.png         the white mic the five James skins draw on the orb, on the same box as orb-still-wide.png.
   The white mic sits on the orb while it is captured (orb.js then drops its centre dot and top-left shine, as on the
   phone), but is clipped out of the orb pictures.
   Usage: QA_PLAYWRIGHT=<playwright module> node tools/render-orb-still.cjs [outdir]
   Then copy orb-still*.png to web/ and android/app/src/main/assets/assist/, orb-mic.png to the Android assets. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('./qa-playwright.cjs');

const repo = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || '.');
const page = 'file://' + path.join(repo, 'android/app/src/main/assets/assist/everywhere.html');
const BOX = 192; // CSS px; orb.js draws at devicePixelRatio 2 at most, so 384 px pictures

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.QA_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const ctx = await browser.newContext({ viewport: { width: BOX, height: BOX }, deviceScaleFactor: 2 });
  const shot = async (css, file) => {
    const p = await ctx.newPage();
    p.on('console', m => console.log('page:', m.text()));
    await p.goto(page);
    await p.addStyleTag({ content: css });
    await p.waitForTimeout(3000); // orb.js settles for 1.6 s, then holds its resting frame
    const st = await p.evaluate(() => ({ webgl: Orb.webgl, frames: Orb.frames, mode: Orb.mode }));
    if (!st.webgl || !st.frames) throw new Error('the live orb did not draw: ' + JSON.stringify(st));
    await p.locator('#orbBox').screenshot({ path: file, omitBackground: true });
    console.log(file, JSON.stringify(st));
    await p.close();
  };
  const quiet = '#orbDisc,#orbFallback,#mic,#timer,#badge,#processing{visibility:hidden!important}';
  const wide = path.join(out, 'orb-still-wide.png');
  await shot(quiet + '.orb-app svg{clip-path:inset(50%)}', wide);
  await shot(quiet + '#orb{visibility:hidden!important}', path.join(out, 'orb-mic.png'));
  await browser.close();
  // The sphere alone: R = .64 of the half box, with the old picture's margin (7 of 268 px each side).
  const py = `
from PIL import Image
im = Image.open(${JSON.stringify(wide)})
w = im.size[0]
d = round(w * .64 * 268 / 254)
o = (w - d) // 2
im.crop((o, o, o + d, o + d)).save(${JSON.stringify(path.join(out, 'orb-still.png'))}, optimize=True)
`;
  require('child_process').execFileSync('python3', ['-c', py], { stdio: 'inherit' });
  for (const f of ['orb-still-wide.png', 'orb-still.png', 'orb-mic.png']) console.log(f, fs.statSync(path.join(out, f)).size, 'bytes');
})().catch(e => { console.error(e); process.exit(1); });
