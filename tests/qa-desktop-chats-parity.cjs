'use strict';
// Desktop AI chats keep the phone's colours (wizard-ux issue 2989) in a real browser, disposable synthetic box only
// (the same fixture as tests/qa-cool-chat-icons.cjs: no owner's chat titles or tag names). For Nebula and Obsidian
// Light, on the phone (412x892), the desktop AI apps pane in a wide window (1440x900) and a narrow one (900x800),
// with Inbox and then Sent selected:
//   1. the Inbox group sits off its own pane the same way on desktop as on the phone (sampled pixels): lighter on a
//      dark skin, darker on a light one, never a dark patch; the group/pane contrast within QA_LIFT_TOL (0.08) of the
//      phone's and at most 1.25:1 (subtle);
//   2. tagged, untagged and alert rows draw the same icon tint and disc on desktop as on the phone, and the tints
//      differ between rows (no all-white fallback);
//   3. the selected and the unselected pill use the phone's ink and fill: text colour equal to the phone's, each label
//      at least 4.5:1 against its sampled background, with the Sent count present.
// QA_ENGINE=webkit runs the same on WebKit (the Mac app's engine; QA_WEBKIT=<pw_run.sh> for a copied build). Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const pw = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { boot, ROWS_JS, rgb, contrast, nap } = require('./qa-cool-chat-icons.cjs');
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'desktop-chats-parity-2989');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const ENGINE = process.env.QA_ENGINE || 'chromium', LIFT_TOL = Number(process.env.QA_LIFT_TOL || 0.08);
const LAYOUTS = (process.env.QA_LAYOUTS || 'phone,wide,narrow').split(',').filter(Boolean);
const VP = { wide: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
fs.mkdirSync(out, { recursive: true });

// A Playwright PNG (8-bit RGB/RGBA, not interlaced) as { w, h, px(x, y) -> [r, g, b] }.
function png(buf) {
  let p = 8, w = 0, h = 0, ch = 4; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = d[9] === 2 ? 3 : 4; }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, img = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? img[y * stride + x - ch] : 0, b = y ? img[(y - 1) * stride + x] : 0, c = x >= ch && y ? img[(y - 1) * stride + x - ch] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pr = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      img[y * stride + x] = (src[x] + pr) & 255;
    }
  }
  return { w, h, px: (x, y) => { const i = Math.round(y) * stride + Math.round(x) * ch; return [img[i], img[i + 1], img[i + 2]]; } };
}
const css = a => `rgb(${a[0]}, ${a[1]}, ${a[2]})`;
const L = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

// Where to sample: a spot of the group with no row content (the right edge, low in the first row), a spot of the pane
// right beside the group, and each pill's background just inside its top edge.
const SPOTS_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const g = [...document.querySelectorAll('.ch-list .ch-sec.ch-ib > .ch-sec-b')].find(seen), w = g?.querySelector('.ch-ib-wrap');
  if (!g || !w) return null;
  const gr = g.getBoundingClientRect(), wr = w.getBoundingClientRect();
  const pane = gr.left >= 6 ? { x: gr.left - 3, y: gr.top + 30 } : { x: gr.left + 30, y: gr.top - 3 };
  const pills = [...document.querySelectorAll('.ch-pbar > .ch-ppill')].filter(seen).map(p => {
    const r = p.getBoundingClientRect();
    return { text: p.textContent.trim(), on: p.classList.contains('on'), ink: getComputedStyle(p).color, weight: getComputedStyle(p).fontWeight,
      badge: !!p.querySelector('.ch-pbadge'), x: r.left + r.width / 2, y: r.top + 4, w: Math.round(r.width), h: Math.round(r.height) };
  });
  return { group: { x: gr.right - 4, y: wr.bottom - 5 }, pane, pills, bg: getComputedStyle(g).backgroundImage };
};

async function measure(page, name, desktop) {
  // Off the app rail (hovering it unfolds the names over the list) and off every row and pill.
  if (desktop) await page.mouse.move(await page.evaluate(() => innerWidth) - 40, 300); await page.evaluate(() => document.activeElement?.blur?.()); await nap(400);
  const s = await page.evaluate(SPOTS_JS); assert.ok(s, `${name}: the Inbox group is drawn`);
  const file = path.join(out, `${ENGINE}-${name}.png`), shot = png(await page.screenshot({ path: file }));
  const dpr = shot.w / (await page.evaluate(() => innerWidth));
  const at = p => css(shot.px(p.x * dpr, p.y * dpr));
  const rows = await page.evaluate(ROWS_JS);
  return { group: at(s.group), pane: at(s.pane), pills: s.pills.map(p => ({ ...p, bgAt: at(p) })), rows: rows.rows, shot: file };
}

(async () => {
  const browser = await pw[ENGINE].launch(ENGINE === 'webkit' && process.env.QA_WEBKIT ? { executablePath: process.env.QA_WEBKIT } : {});
  const report = { engine: ENGINE, cases: [] };
  try {
    for (const skin of SKINS) {
      const R = {};
      for (const lay of LAYOUTS) {
        const entry = { stem: `${skin}-${lay}`, errors: [], steps: {} }; report.cases.push(entry);
        const desktop = lay !== 'phone', { context, page } = await boot(browser, skin, desktop, entry, VP[lay]);
        try {
          const tap = async sel => { const b = await page.evaluate(s => { const n = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); n?.scrollIntoView?.({ block: 'nearest' }); const r = n?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); assert.ok(b, `${lay}: ${sel} is on screen`); if (desktop) await page.mouse.click(b.x, b.y); else await page.touchscreen.tap(b.x, b.y); await nap(800); };
          if (!desktop) { await page.waitForFunction(() => document.querySelector('.sec-tile')); await tap('.sec-tile[data-sec="chats"]'); }
          await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-d1"] .ch-ib-av') && document.querySelector('.ch-list [data-chnotif="qa-n-agent"]'), null, { timeout: 20000 });
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-pbar > .ch-ppill')].some(p => p.getClientRects().length && /Sent/.test(p.textContent)), null, { timeout: 15000 });
          await nap(800);
          entry.steps.inbox = await measure(page, `${skin}-${lay}-inbox`, desktop);
          const sentPill = await page.evaluate(() => { const p = [...document.querySelectorAll('.ch-pbar > .ch-ppill')].find(x => x.getClientRects().length && /Sent/.test(x.textContent)); p.dataset.qaSent = '1'; return true; });
          assert.ok(sentPill);
          await tap('.ch-ppill[data-qa-sent]'); await nap(600);
          entry.steps.sent = await measure(page, `${skin}-${lay}-sent`, desktop);
          assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
          R[lay] = entry.steps; entry.pass = true;
        } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, `${ENGINE}-${entry.stem}-failure.png`) }).catch(() => {}); }
        finally { await context.close(); }
      }
      // The checks, desktop against the phone of the same skin.
      const ph = R.phone; if (!ph) continue;
      for (const lay of LAYOUTS.filter(l => l !== 'phone' && R[l])) {
        const entry = { stem: `${skin}-${lay}-matches-phone`, errors: [] }; report.cases.push(entry);
        try {
          for (const tab of ['inbox', 'sent']) {
            const d = R[lay][tab], p = ph[tab], where = `${skin} ${lay} ${tab}`;
            const step = x => L(x.group) - L(x.pane);
            entry[tab] = { lift: { phone: [p.group, p.pane, +step(p).toFixed(4)], desktop: [d.group, d.pane, +step(d).toFixed(4)] }, pills: d.pills.map(x => ({ text: x.text, on: x.on, ink: x.ink, bg: x.bgAt, cr: +contrast(x.ink, x.bgAt).toFixed(2) })) };
            // 1. The lift: the same direction and about the same step as the phone's.
            assert.ok(Math.sign(step(d)) === Math.sign(step(p)) || Math.abs(step(p)) < 0.002, `${where}: the group is ${step(p) > 0 ? 'lighter' : 'darker'} than its pane, as on the phone ${JSON.stringify(entry[tab].lift)}`);
            const sep = x => contrast(x.group, x.pane);
            assert.ok(Math.abs(sep(d) - sep(p)) <= LIFT_TOL && sep(d) <= 1.25, `${where}: the same subtle separation as the phone (${sep(p).toFixed(3)}:1 phone, ${sep(d).toFixed(3)}:1 desktop) ${JSON.stringify(entry[tab].lift)}`);
            // 3. Pills: the phone's ink for the selected and the unselected one, each readable.
            for (const on of [true, false]) {
              const dp = d.pills.find(x => x.on === on), pp = p.pills.find(x => x.on === on);
              assert.ok(dp && pp, `${where}: a ${on ? 'selected' : 'unselected'} pill on both`);
              assert.equal(dp.ink, pp.ink, `${where}: the ${on ? 'selected' : 'unselected'} pill's ink is the phone's`);
              assert.equal(dp.weight, pp.weight, `${where}: the ${on ? 'selected' : 'unselected'} pill's weight is the phone's`);
              assert.ok(contrast(dp.ink, dp.bgAt) >= 4.5, `${where}: "${dp.text}" reads at ${contrast(dp.ink, dp.bgAt).toFixed(2)}:1`);
            }
            assert.ok(d.pills.some(x => x.badge) === p.pills.some(x => x.badge), `${where}: the Sent count shows on both`);
          }
          // 2. Rows: the same tint and disc per row as the phone, different tints between rows.
          const dr = R[lay].inbox.rows, pr = ph.inbox.rows;
          const ids = Object.keys(pr).filter(id => dr[id] && pr[id].iconColor);
          assert.ok(ids.length >= 6 && ids.some(id => /ch-ti(\s|$)/.test(pr[id].cls)) && ids.some(id => !/ch-ti/.test(pr[id].cls)) && ids.some(id => id.startsWith('n:')), `${skin} ${lay}: tagged, untagged and alert rows compared (${ids})`);
          for (const id of ids) {
            assert.equal(dr[id].iconColor, pr[id].iconColor, `${skin} ${lay}: ${id} icon tint`);
            assert.equal(dr[id].avBgRgb, pr[id].avBgRgb, `${skin} ${lay}: ${id} disc`);
          }
          assert.ok(new Set(ids.map(id => dr[id].iconColor)).size >= 4, `${skin} ${lay}: rows keep different tints`);
          assert.ok(!ids.some(id => /^rgb\((2[3-5]\d), (2[3-5]\d), (2[3-5]\d)\)$/.test(dr[id].iconColor)) || /light/.test(skin), `${skin} ${lay}: no near-white icon`);
          entry.pass = true;
        } catch (e) { entry.failure = e.stack; }
      }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report-${ENGINE}.json`), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ engine: ENGINE, cases: report.cases.length, passed: report.cases.length - failed.length,
    checks: report.cases.filter(c => c.inbox).map(c => ({ c: c.stem, inbox: c.inbox, sent: c.sent })),
    failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
