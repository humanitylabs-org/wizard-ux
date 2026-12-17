'use strict';
// The WizardOS folder's own ink (humanitylabs-org/wizard-ux#3075, Robert's approved mockup, on for everyone) in a real
// browser, on the synthetic box of tests/qa-cool-chat-icons.cjs (QA_WOS=1 adds "⚡ WizardOS", "📚 Reading" in the same
// hash slot and "⚡ Power" with the same bolt; no owner's names):
//   1. its name and bolt share one violet: #9B83FF on Nebula (dark), #5230CA on Obsidian Light, readable (>= 4.5:1);
//   2. the name at 700 and the bolt's stroke 1.85 on 1.6 (scaled the same where a list draws a thinner stroke);
//   3. the disc, glow, circle, row height and text place are its slot peer's; the peer and the other bolt keep 600,
//      their slot's colour and stroke;
//   4. the same in Inbox, Sent and the folder's own list on the phone (412 and 320 px), and in the desktop list (1440x900
//      and 900x800, below the point where it shows the phone's bar). The name is never cut at 320 px.
// QA_BEFORE=1 only takes the shots (for a Before picture on origin/main). Shots and report.json go to QA_OUT.
process.env.QA_WOS = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, ROWS_JS, contrast, nap } = require('./qa-cool-chat-icons.cjs');
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'wizardos-folder-ink-3075'), BEFORE = process.env.QA_BEFORE === '1';
fs.mkdirSync(out, { recursive: true });
const INK = { dark: 'rgb(155, 131, 255)', light: 'rgb(82, 48, 202)' };
const report = { cases: [] };
// The name's weight and whether it is cut, for the rows this check names.
const EXTRA_JS = () => Object.fromEntries([...document.querySelectorAll('.ch-list .ch-ib-wrap')].filter(w => w.getClientRects().length).map(w => {
  const b = w.querySelector('.ch-row'), f = w.querySelector('.ch-ib-from');
  return [b.dataset.chopen || b.dataset.chrunopen || '', { weight: f ? getComputedStyle(f).fontWeight : '', cut: f ? f.scrollWidth > f.clientWidth + 1 : false, size: f ? getComputedStyle(f).fontSize : '' }];
}));
async function rowsOf(page) { const r = await page.evaluate(ROWS_JS), x = await page.evaluate(EXTRA_JS); for (const [id, e] of Object.entries(x)) if (r.rows[id]) Object.assign(r.rows[id], e); return r; }
function check(R, where, dark, { needPeers = true } = {}) {
  const r = R.rows, w = r['qa-wos'] || r['qa-wos-sent'];
  assert.ok(w, `${where}: the WizardOS row is drawn ${JSON.stringify(Object.keys(r))}`);
  const ink = dark ? INK.dark : INK.light;
  assert.match(w.cls, /\bch-ti-wos\b/, `${where}: the ink class`);
  assert.equal(w.icon, 'zap', `${where}: the same bolt`);
  assert.equal(w.iconColor, ink, `${where}: the bolt in the violet`);
  assert.equal(w.fromColor, ink, `${where}: the name in the violet`);
  assert.equal(w.weight, '700', `${where}: the name at 700`);
  assert.ok(contrast(w.fromColor, w.rowBg) >= 4.5, `${where}: the name reads (${contrast(w.fromColor, w.rowBg).toFixed(2)}:1 on ${w.rowBg})`);
  assert.ok(!w.cut, `${where}: the name is not cut`);
  if (!needPeers) return w;
  const p = r['qa-peer'], b = r['qa-bolt'];
  assert.ok(p && b, `${where}: the peers are drawn`);
  for (const x of [p, b]) {
    assert.doesNotMatch(x.cls, /ch-ti-wos/, `${where}: a peer has no ink class`);
    assert.equal(x.weight, '600', `${where}: a peer's name stays 600`);
    assert.notEqual(x.fromColor, ink, `${where}: a peer keeps its slot's colour`);
    assert.equal(x.fromColor, x.iconColor, `${where}: a peer's name in its icon's colour`);
  }
  assert.equal(b.icon, 'zap', `${where}: the other folder keeps its bolt`);
  assert.equal(p.fromColor, b.fromColor, `${where}: the peers share the slot colour (same hash slot)`);
  assert.equal(p.stroke, b.stroke, `${where}: the peers share the stroke`);
  const ratio = parseFloat(w.stroke) / parseFloat(p.stroke);
  assert.ok(Math.abs(ratio - 1.85 / 1.6) < 0.03, `${where}: the bolt's stroke ${w.stroke} on ${p.stroke}`);
  if (p.stroke === '1.6px') assert.equal(w.stroke, '1.85px', `${where}: 1.85 on the 24 grid`);
  for (const k of ['avBg', 'glow', 'avW', 'avH', 'iconW', 'rowH', 'textX', 'avX', 'size']) assert.equal(w[k], p[k], `${where}: ${k} as its slot peer's`);
  return w;
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [skin, vw, vh] of [['nebula', 412, 892], ['obsidian-light', 412, 892], ['nebula', 320, 700], ['obsidian-light', 320, 700]]) {
      const dark = !/light/.test(skin), entry = { stem: `phone-${skin}-${vw}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry, { width: vw, height: vh });
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${BEFORE ? 'before' : 'after'}-${skin}-${vw}-${name}.png`) }); };
      try {
        const S = entry.steps;
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(700); };
        const view = async v => { for (let i = 0; i < 3 && await curView() !== v; i++) { await tapAt('.sec-tile[data-sec="chats"]'); if (await page.locator(`#chatsSwitch [data-csview="${v}"]`).filter({ visible: true }).count()) await tapAt(`#chatsSwitch [data-csview="${v}"]`); await nap(700); } assert.equal(await curView(), v, 'the switcher shows ' + v); };
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-wos"]'), null, { timeout: 20000 });
        await view('inbox'); await nap(800); S.inbox = await rowsOf(page); await shot('inbox');
        await view('sent'); await nap(800); S.sent = await rowsOf(page); await shot('sent');
        await view('#wos'); await nap(1000); S.tag = await rowsOf(page); await shot('tag-wizardos');
        if (!BEFORE) {
          const a = check(S.inbox, `${skin} ${vw} Inbox`, dark);
          const s = S.sent.rows['qa-wos-sent'] || Object.values(S.sent.rows).find(x => /ch-ti-wos/.test(x.cls)); assert.ok(s, `${skin} ${vw} Sent: the WizardOS send is drawn ${JSON.stringify(Object.keys(S.sent.rows))}`);
          check({ rows: { 'qa-wos': s } }, `${skin} ${vw} Sent`, dark, { needPeers: false });
          const t = check({ rows: { 'qa-wos': S.tag.rows['qa-wos'] } }, `${skin} ${vw} the folder's list`, dark, { needPeers: false });
          for (const k of ['iconColor', 'fromColor', 'weight', 'stroke', 'avBg', 'glow']) { assert.equal(t[k], a[k], `${skin} ${vw}: the folder's list = Inbox (${k})`); assert.equal(s[k], a[k], `${skin} ${vw}: Sent = Inbox (${k})`); }
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    for (const [skin, vp] of [['nebula', { width: 1440, height: 900 }], ['obsidian-light', { width: 1440, height: 900 }], ['nebula', { width: 900, height: 800 }]]) {
      const dark = !/light/.test(skin), entry = { stem: `desktop-${skin}-${vp.width}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, true, entry, vp);
      try {
        await page.waitForFunction(() => document.querySelector('[data-chopen="qa-wos"] .ch-ib-av'), null, { timeout: 20000 }); await nap(1000);
        await page.mouse.move(vp.width - 200, vp.height / 2); await nap(800);
        entry.steps.side = await rowsOf(page);
        await page.screenshot({ path: path.join(out, `${BEFORE ? 'before' : 'after'}-desktop-${skin}-${vp.width}.png`) });
        if (!BEFORE) check(entry.steps.side, `desktop ${skin} ${vp.width}`, dark);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
