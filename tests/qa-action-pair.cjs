/* Browser QA for confirm pairs (wizard-ux#3012), against the files a box serves: starts this repo's server.py and loads
 * /kit/wizard-tokens.css + /kit/wizard-ui.css into a hosted-app page the way WizardApp serves the kit.
 * Pairs: Discard + Save (.dismiss beside the filled one), a genuine equal choice (Week / Month, both .secondary),
 * an unrelated action beside a primary (.secondary), a destructive confirmation (Cancel + Delete .destructive).
 * Checks at 320 and 393 CSS px (touch) and desktop 1440x900 / 900x800, Nebula (dark) and a light theme, normal and
 * larger text: Discard has no fill and Save has, distinct by fill not hue alone; Discard text contrast >= 4.5:1;
 * 44 px targets; visible keyboard focus ring on Discard; no clipping; a tap on Discard does not activate Save; the
 * equal, unrelated and destructive pairs keep their look.
 * Run: QA_PLAYWRIGHT=<playwright> node tests/qa-action-pair.cjs   Optional: QA_PORT, QA_SHOTS=<dir>,
 * QA_STAGE=baseline (main: no .dismiss variant, Discard is boxed; for a Before shot). */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const pw = require('../tools/qa-playwright.cjs');
const PORT = Number(process.env.QA_PORT || 28890 + Math.floor(Math.random() * 100));
const base = `http://127.0.0.1:${PORT}`;
const shots = process.env.QA_SHOTS ? path.resolve(process.env.QA_SHOTS) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const baseline = process.env.QA_STAGE === 'baseline';
// A light theme as the shell sends it to a hosted app (WizardApp applyTheme sets --wz-* on the root).
const LIGHT = 'color-scheme:light;--wz-base:#fbfaf7;--wz-surface:#efece6;--wz-surface-raised:#ffffff;--wz-text:#1d1b22;--wz-text-secondary:#4d4858;--wz-text-muted:#6f6979;--wz-border:#cfc9d6;--wz-accent:#5b3fd0;--wz-on-accent:#ffffff';
const page = (theme, big) => `<!doctype html><html data-skin="nebula"${theme === 'light' ? ` data-color-scheme="light" style="${LIGHT}"` : ''}><meta charset=utf-8><meta name=viewport content="width=device-width">
<link rel=stylesheet href="/kit/wizard-tokens.css"><link rel=stylesheet href="/kit/wizard-ui.css"><body style="margin:0;background:var(--wz-base)${big ? ';font-size:20px' : ''}">
<main class="wz-scroll" style="padding:16px"><section class="wz-card"><h2 style="margin-top:0">Edit task</h2>
<div class="wz-actions" style="justify-content:flex-end"><button class="wz-button dismiss" id="no" type="button">Discard</button>
<button class="wz-button" id="yes" type="button">Save</button></div>
<div class="wz-actions"><button class="wz-button secondary" id="eq1" type="button">Week</button><button class="wz-button secondary" id="eq2" type="button">Month</button></div>
<div class="wz-actions"><button class="wz-button" id="imp" type="button">Import follows</button><button class="wz-button secondary" id="other" type="button">See your feed</button></div>
<div class="wz-actions"><button class="wz-button secondary" id="keep" type="button">Cancel</button><button class="wz-button destructive" id="del" type="button">Delete task</button></div>
</section></main><script>window.hits=[];document.addEventListener('click',e=>{const b=e.target.closest('button');if(b)hits.push(b.id)});</script>`;

const fails = [];
const check = (name, ok, detail) => { if (ok) console.log('ok  ', name); else { console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); fails.push(name); } };
function look(id) {
  const b = document.getElementById(id), cs = getComputedStyle(b), r = b.getBoundingClientRect();
  const rgb = c => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = c => { const [r, g, b] = rgb(c).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const L1 = lum(cs.color), L2 = lum(getComputedStyle(document.body).backgroundColor);
  return { bg: cs.backgroundColor, color: cs.color, h: r.height, w: r.width, left: r.left, right: r.right, top: r.top,
    clipped: b.scrollWidth > b.clientWidth + 1 || r.right > innerWidth + 0.5, contrast: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05) };
}
const clear = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';

(async () => {
  const server = spawn('python3', [path.join(__dirname, '..', 'server.py')], { env: { ...process.env, WIZARD_OS_HOME_PORT: String(PORT) }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/kit/wizard-ui.css')).ok) break; } catch (_) {} await new Promise(r => setTimeout(r, 200)); }
    browser = await pw.chromium.launch();
    const sizes = [['phone-320', 320, 640, true], ['phone-393', 393, 852, true], ['desktop-wide', 1440, 900, false], ['desktop-narrow', 900, 800, false]];
    for (const theme of ['dark', 'light']) for (const big of [false, true]) for (const [name, width, height, mobile] of sizes) {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      await p.route(base + '/qa-3012-app/', r => r.fulfill({ status: 200, contentType: 'text/html', body: page(theme, big) }));
      await p.goto(base + '/qa-3012-app/');
      const tag = `${theme}${big ? ' larger-text' : ''} ${name}`;
      const L = {}; for (const id of ['no', 'yes', 'eq1', 'eq2', 'other', 'keep', 'del']) L[id] = await p.evaluate(look, id);
      if (shots && (name === 'phone-393' || (!big && theme === 'dark'))) await p.screenshot({ path: path.join(shots, `${baseline ? 'before' : 'after'}-${theme}${big ? '-big' : ''}-${name}.png`) });
      check(`${tag}: Save is filled, 44 px`, !clear(L.yes.bg) && L.yes.h >= 44, L.yes);
      check(`${tag}: equal choice Week / Month look the same and stay boxed`, L.eq1.bg === L.eq2.bg && !clear(L.eq1.bg), [L.eq1.bg, L.eq2.bg]);
      check(`${tag}: unrelated See your feed stays boxed`, !clear(L.other.bg), L.other);
      check(`${tag}: destructive pair keeps Cancel boxed and Delete in its danger look`, !clear(L.keep.bg) && L.del.bg !== L.yes.bg, [L.keep.bg, L.del.bg]);
      check(`${tag}: nothing clipped`, Object.values(L).every(l => !l.clipped), Object.entries(L).filter(([, l]) => l.clipped).map(([k]) => k));
      if (baseline) { check(`${tag} baseline: Discard is drawn as a filled button`, !clear(L.no.bg), L.no); await ctx.close(); continue; }
      check(`${tag}: Discard has no fill (fill tells them apart, not hue)`, clear(L.no.bg), L.no);
      check(`${tag}: Discard readable, contrast ${L.no.contrast.toFixed(1)}:1 >= 4.5`, L.no.contrast >= 4.5, L.no);
      check(`${tag}: Discard keeps a full 44 px target`, L.no.h >= 44 && L.no.w >= 44, L.no);
      check(`${tag}: Discard and Save do not overlap`, L.no.right <= L.yes.left + 0.5 || L.no.top + L.no.h <= L.yes.top + 0.5, [L.no, L.yes]);
      await p.evaluate(() => { window.hits = []; });
      const box = await (await p.$('#no')).boundingBox();
      if (mobile) await p.touchscreen.tap(box.x + box.width - 3, box.y + box.height / 2); else await p.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
      const hits = await p.evaluate(() => window.hits);
      check(`${tag}: a tap at Discard's inner edge acts on Discard only`, hits.length === 1 && hits[0] === 'no', hits);
      if (!mobile) {
        await p.click('h2'); // the next Tab starts from the heading, as for a keyboard user reading the card
        await p.keyboard.press('Tab');
        const focus = await p.evaluate(() => [document.activeElement.id, getComputedStyle(document.activeElement).outlineStyle, getComputedStyle(document.activeElement).outlineWidth]);
        check(`${tag}: Tab lands on Discard with a visible focus ring`, focus[0] === 'no' && focus[1] !== 'none' && parseFloat(focus[2]) >= 2, focus);
        if (shots && !big && name === 'desktop-wide') await p.screenshot({ path: path.join(shots, `after-${theme}-focus.png`), clip: { x: 0, y: 0, width: 900, height: 160 } });
      }
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'PASS: confirm pairs');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
