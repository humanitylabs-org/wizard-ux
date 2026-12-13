/* Browser QA for the kit's busy state (wizard-ux#2879), against the files a box serves: starts this repo's server.py and
 * loads /kit/wizard-tokens.css, /kit/wizard-ui.css and /kit/wizard-busy.js (a box serves them under /wizard-os-home/)
 * into an app page at phone size (412 px). Checks: the same tap disables the button, sets aria-busy, shows "Importing…"
 * and a spinning ring in the button's text colour (not faded); a second tap is ignored; a failure brings the button back
 * with the message under it; the next tap clears it; aria-busy alone draws the same ring.
 * Run: QA_PLAYWRIGHT=<playwright> node tests/qa-busy-button.cjs   Optional: QA_PORT, QA_SHOTS=<dir> (busy.png, error.png),
 * QA_STAGE=baseline (expects the kit without the busy state, for a Before shot). */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const pw = require(process.env.QA_PLAYWRIGHT || 'playwright');
const PORT = Number(process.env.QA_PORT || 28790 + Math.floor(Math.random() * 100));
const base = `http://127.0.0.1:${PORT}`;
const shots = process.env.QA_SHOTS ? path.resolve(process.env.QA_SHOTS) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const baseline = process.env.QA_STAGE === 'baseline';
const page = `<!doctype html><html data-skin="nebula"><meta charset=utf-8><meta name=viewport content="width=device-width">
<link rel=stylesheet href="/kit/wizard-tokens.css"><link rel=stylesheet href="/kit/wizard-ui.css"><body style="margin:0">
<main class="wz-scroll" style="padding:16px"><section class="wz-card"><h2 style="margin-top:0">Connect X</h2>
<p>Type your X username and tap Import.</p>
<div class="wz-actions"><button class="wz-button" id="go" type="button">Import follows</button>
<button class="wz-button secondary" id="plain" type="button">See your feed</button></div></section></main>
<script src="/kit/wizard-busy.js"></script><script>
window.calls = 0;
const go = document.getElementById('go');
go.addEventListener('click', () => {
  const work = () => { window.calls++; return new Promise((ok, no) => { window.answer = { ok, no }; }); };
  if (window.WzBusy) window.WzBusy.run(go, work, { label: 'Importing…' });
  else { go.disabled = true; go.setAttribute('aria-busy', 'true'); work(); } // what an app can do without the kit helper
  window.sameTap = { busy: go.getAttribute('aria-busy'), disabled: go.disabled, text: go.textContent };
});
</script>`;

const fails = [];
const check = (name, ok, detail) => { if (ok) console.log('ok  ', name); else { console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); fails.push(name); } };
function look(id) {
  const b = document.getElementById(id), cs = getComputedStyle(b), ring = getComputedStyle(b, '::before');
  return { text: b.textContent.trim(), disabled: b.disabled, width: b.getBoundingClientRect().width, opacity: cs.opacity, color: cs.color,
    ring: ring.content, ringColor: ring.borderTopColor, ringOpen: ring.borderRightColor, anim: ring.animationName };
}

(async () => {
  const server = spawn('python3', [path.join(__dirname, '..', 'server.py')], { env: { ...process.env, WIZARD_OS_HOME_PORT: String(PORT) }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/kit/wizard-ui.css')).ok) break; } catch (_) {} await new Promise(r => setTimeout(r, 200)); }
    browser = await pw.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 412, height: 520 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.route(base + '/qa-2879-app/', r => r.fulfill({ status: 200, contentType: 'text/html', body: page }));
    await p.goto(base + '/qa-2879-app/');
    const before = await p.evaluate(look, 'go');
    await p.tap('#go');
    const tap = await p.evaluate(() => window.sameTap), busy = await p.evaluate(look, 'go');
    if (shots) await p.screenshot({ path: path.join(shots, baseline ? 'before.png' : 'busy.png') });
    if (baseline) {
      check('baseline: no ring, faded like any disabled button', busy.ring === 'none' && Number(busy.opacity) < 0.5, busy);
    } else {
      check('same tap: disabled, aria-busy, "Importing…"', tap.busy === 'true' && tap.disabled && tap.text === 'Importing…', tap);
      check('spinning ring in the button text colour, open on one side', busy.ring === '""' && busy.ringColor === busy.color && busy.ringOpen === 'rgba(0, 0, 0, 0)' && busy.anim === 'wz-busy-spin', busy);
      check('not faded, width kept', Number(busy.opacity) >= 0.8 && busy.width >= before.width - 0.5, [busy.opacity, before.width, busy.width]);
      await p.locator('#go').dispatchEvent('click');
      check('second tap ignored', (await p.evaluate(() => window.calls)) === 1);
      await p.evaluate(() => window.answer.no(new Error('X did not answer. Try again in a minute.')));
      await p.waitForFunction(() => !document.getElementById('go').hasAttribute('aria-busy'));
      const back = await p.evaluate(look, 'go');
      const err = await p.evaluate(() => { const e = document.querySelector('#go + .wz-busy-error'); return e && { text: e.textContent, role: e.getAttribute('role'), h: e.getBoundingClientRect().height }; });
      check('failure: button back as it was', back.text === 'Import follows' && !back.disabled && back.ring === 'none', back);
      check('failure: message under the button', err && err.text === 'X did not answer. Try again in a minute.' && err.role === 'alert' && err.h > 0, err);
      if (shots) await p.screenshot({ path: path.join(shots, 'error.png') });
      await p.tap('#go');
      check('next tap clears the message', await p.evaluate(() => document.querySelector('.wz-busy-error').textContent === ''));
      await p.evaluate(() => window.answer.ok());
      await p.evaluate(() => document.getElementById('plain').setAttribute('aria-busy', 'true'));
      const plain = await p.evaluate(look, 'plain');
      check('aria-busy alone draws the same ring', plain.anim === 'wz-busy-spin' && plain.ringColor === plain.color, plain);
    }
  } finally { if (browser) await browser.close(); server.kill(); }
  if (fails.length) { console.log(`${fails.length} failed`); process.exit(1); }
  console.log('qa-busy-button: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
