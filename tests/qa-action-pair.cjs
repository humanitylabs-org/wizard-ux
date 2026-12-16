/* Browser QA for side-by-side action pairs (wizard-ux#3012), against the files a box serves: starts this repo's
 * server.py and loads /kit/wizard-tokens.css + /kit/wizard-ui.css into an app page, and /kit/shell-tokens.css +
 * /kit/controls.css + /core/update-banner.css into a shell sheet, the way the shell paints its confirm sheets.
 * Checks, in Nebula and Signal, at phone 390x844, desktop 1440x900 and desktop 900x800:
 *  - a pair (filled primary + .secondary or .quiet beside it) draws the second choice quiet: no fill, no border,
 *    secondary ink, same 44 px target; the primary keeps its accent fill;
 *  - a lone .secondary button (no primary beside it) still looks as it did (filled, bordered);
 *  - the shell's confirm sheet (Cancel + Archive anyway) gets the same quiet Cancel.
 * Run: QA_PLAYWRIGHT=<playwright> node tests/qa-action-pair.cjs   Optional: QA_PORT, QA_SHOTS=<dir>,
 * QA_STAGE=baseline (expects the old boxed second button, for a Before shot). */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const pw = require('../tools/qa-playwright.cjs');
const PORT = Number(process.env.QA_PORT || 28890 + Math.floor(Math.random() * 100));
const base = `http://127.0.0.1:${PORT}`;
const shots = process.env.QA_SHOTS ? path.resolve(process.env.QA_SHOTS) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const baseline = process.env.QA_STAGE === 'baseline';
const app = skin => `<!doctype html><html data-skin="${skin}"><meta charset=utf-8><meta name=viewport content="width=device-width">
<link rel=stylesheet href="/kit/wizard-tokens.css"><link rel=stylesheet href="/kit/wizard-ui.css"><body style="margin:0">
<main class="wz-scroll" style="padding:16px"><section class="wz-card"><h2 style="margin-top:0">Edit note</h2>
<textarea class="wz-input" style="width:100%;min-height:80px">Shopping list</textarea>
<div class="wz-actions" style="justify-content:flex-end"><button class="wz-button secondary" id="no" type="button">Discard</button>
<button class="wz-button" id="yes" type="button">Save</button></div>
<div class="wz-actions"><button class="wz-button quiet" id="qno" type="button">Not now</button><button class="wz-button" id="qyes" type="button">Allow</button></div>
<div class="wz-actions"><button class="wz-button secondary" id="lone" type="button">Check for updates</button></div>
</section></main>`;
const shell = skin => `<!doctype html><html data-skin="${skin}"><meta charset=utf-8><meta name=viewport content="width=device-width">
<link rel=stylesheet href="/core/base.css"><link rel=stylesheet href="/core/update-banner.css"><link rel=stylesheet href="/kit/shell-tokens.css"><link rel=stylesheet href="/kit/controls.css">
<body><dialog class="wz-sheet osu-sheet ch-archask" open><h2>This is waiting on you. Archive anyway?</h2><p class="osu-sheet-p">Trip plan</p>
<div class="osu-sheet-act"><button type="button" class="wz-button secondary" id="no">Cancel</button><button type="button" class="wz-button" id="yes">Archive anyway</button></div></dialog>`;

const fails = [];
const check = (name, ok, detail) => { if (ok) console.log('ok  ', name); else { console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); fails.push(name); } };
function look(id) {
  const b = document.getElementById(id), cs = getComputedStyle(b), r = b.getBoundingClientRect();
  const probe = document.createElement('i'); probe.style.color = 'var(--wz-text-secondary)'; document.body.appendChild(probe);
  const ink2 = getComputedStyle(probe).color; probe.remove();
  return { bg: cs.backgroundColor, bgImage: cs.backgroundImage, border: cs.borderTopColor, borderW: cs.borderTopWidth, color: cs.color, ink2, h: r.height, w: r.width, weight: cs.fontWeight };
}
const clear = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
const quiet = l => clear(l.bg) && l.bgImage === 'none' && (clear(l.border) || l.borderW === '0px') && l.color === l.ink2 && l.h >= 44;
const boxed = l => !clear(l.bg) && !clear(l.border) && l.borderW !== '0px';

(async () => {
  const server = spawn('python3', [path.join(__dirname, '..', 'server.py')], { env: { ...process.env, WIZARD_OS_HOME_PORT: String(PORT) }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/kit/wizard-ui.css')).ok) break; } catch (_) {} await new Promise(r => setTimeout(r, 200)); }
    browser = await pw.chromium.launch();
    const sizes = [['phone', 390, 844, true], ['desktop-wide', 1440, 900, false], ['desktop-narrow', 900, 800, false]];
    for (const skin of ['nebula', 'signal']) for (const [name, width, height, mobile] of sizes) {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      await p.route(base + '/qa-3012-app/', r => r.fulfill({ status: 200, contentType: 'text/html', body: app(skin) }));
      await p.route(base + '/qa-3012-shell/', r => r.fulfill({ status: 200, contentType: 'text/html', body: shell(skin) }));
      const tag = `${skin} ${name}`;
      await p.goto(base + '/qa-3012-app/');
      const no = await p.evaluate(look, 'no'), yes = await p.evaluate(look, 'yes'), qno = await p.evaluate(look, 'qno'), lone = await p.evaluate(look, 'lone');
      if (shots && skin === 'nebula') await p.screenshot({ path: path.join(shots, `${baseline ? 'before' : 'after'}-app-${name}.png`) });
      check(`${tag} app: Save keeps its accent fill`, !clear(yes.bg) && yes.h >= 44, yes);
      check(`${tag} app: lone .secondary still boxed`, boxed(lone), lone);
      if (baseline) check(`${tag} baseline: Discard boxed like Save's equal`, boxed(no), no);
      else {
        check(`${tag} app: Discard (.secondary) beside Save is quiet text, 44 px`, quiet(no), no);
        check(`${tag} app: Not now (.quiet) beside Allow is quiet text`, quiet(qno), qno);
      }
      await p.goto(base + '/qa-3012-shell/');
      const sno = await p.evaluate(look, 'no'), syes = await p.evaluate(look, 'yes');
      if (shots && skin === 'nebula') await p.screenshot({ path: path.join(shots, `${baseline ? 'before' : 'after'}-shell-${name}.png`) });
      check(`${tag} shell sheet: Archive anyway keeps its fill`, !clear(syes.bg), syes);
      if (baseline) check(`${tag} baseline shell: Cancel boxed`, boxed(sno), sno);
      else check(`${tag} shell sheet: Cancel is quiet text`, quiet(sno), sno);
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'PASS: action pairs');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
