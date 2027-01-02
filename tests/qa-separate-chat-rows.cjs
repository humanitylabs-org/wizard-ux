'use strict';
// Separate chat rows in Nebula (humanitylabs-org/wizard-ux#3477; on for everyone) in the real shells on
// synthetic chats (the box of tests/qa-nebula-inbox-surfaces.cjs; no box is reached): the phone at 393 and 320 px and the
// desktop at 1440x900 and 900x800. Each screen is measured as painted, against the same screen
// with core/nebula-chat-rows.css turned off:
//   rows    60 px high, 12 px corners, exactly 1 px of page between two, no divider; text where it was; the colours of the
//           issue at the row's top, a little darker at its bottom; chats of other agents (host-profile, container,
//           restricted) drawn the same;
//   circles 48 -> 44 px (phone) and 40 -> 37 px (desktop; 48 -> 37 in a folder open in the wide area), on the same centre, the symbol two thirds of it, a fine rim;
//   tabs    #666174 / #17151E with an outline, readable; 2 px lower with the + on the phone; the dock where it was;
//   use     opening an unread chat that needs you lowers the count and keeps its amber dot; hover, press, focus differ;
//   same    drafts and the pin mark, Sent's rows, other skins and a worn Look.
// QA_PLAYWRIGHT=<playwright> [QA_OUT=<dir>] [QA_ONLY=phone-393] node tests/qa-separate-chat-rows.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { open, pixels, tapAt, toFolder, hex, dist, contrast, T, SEEN, AGENTS, ROUTED, out, iso, now } = require('./qa-nebula-inbox-surfaces.cjs');
const M = 6e4, nap = ms => new Promise(r => setTimeout(r, ms));
const rgb = h => h.slice(1).match(/../g).map(x => parseInt(x, 16));
const chat = (into, id, title, min, more = {}) => {
  const { key = 'direct:' + id, ...s } = more; into[id] = { title, at: now - min * M, tags: [], ...s };
  if (s.read) SEEN.threads[key] = { messageCount: 2, status: 'completed', updatedAt: iso(into[id].at), assistantActivityAt: iso(into[id].at), seenAt: now };
};
['Poster colour options', 'Gallery opening hours', 'Ferry times for Saturday', 'Weekend stargazing', 'New print proofs', 'Exhibition invitations', 'Studio floor plan', 'Moon map for the class', 'Seeds for spring', 'Paint order', 'Concert tickets']
  .forEach((title, i) => chat(T, 'x' + i, title, 130 + i * 10, { tags: i % 3 ? ['trip'] : [], read: i > 8 }));
for (const [i, harness] of ['host-profile', 'container', 'restricted'].entries()) {
  const id = 'qa-' + harness; AGENTS.push({ id, label: 'Agent ' + (i + 1), harness: 'hermes', kind: harness, privacy: 'standard', status: 'running', appearance: { glyph: 'b', hue: 40 * i } });
  ROUTED[id] = {}; chat(ROUTED[id], 'r' + i, `Routed chat ${i + 1}`, 5 + i);
}
const list = page => page.evaluate(() => {
  const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length), B = n => { if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const rows = [...L.querySelectorAll('.ch-ib-wrap')].filter(n => n.getClientRects().length).map(w => {
    const av = w.querySelector('.ch-ib-av'), g = getComputedStyle(w), k = getComputedStyle(w.querySelector('.ch-row')), t = w.querySelector('.ch-ib-t');
    return { id: w.querySelector('[data-chopen]')?.dataset.chopen || w.querySelector('.ch-row').dataset.chsentthread || '', u: w.classList.contains('ch-ib-cu'), cur: w.classList.contains('cur'), box: B(w), tap: B(w.querySelector('.ch-row')), prev: !!w.previousElementSibling?.matches('.ch-ib-wrap'),
      av: B(av), ic: B(av?.firstElementChild), rim: av && getComputedStyle(av).boxShadow, glow: av?.querySelector('svg.ch-ti-ic') && getComputedStyle(av.querySelector('svg.ch-ti-ic')).filter, t: B(t), weight: +getComputedStyle(t).fontWeight, ink: getComputedStyle(t).color,
      radius: [g.borderRadius, k.borderRadius], line: getComputedStyle(w, '::before').content, shadow: g.boxShadow, dot: !!w.querySelector('.ch-chan-dot'), pin: !!w.querySelector('.ch-ib-pin') };
  });
  const bar = L.querySelector('.ch-pbar'), fab = [...document.querySelectorAll('.ch-list > .ch-fab, .aad-foot > *')].find(n => n.getClientRects().length), on = bar?.querySelector('.ch-ppill.on'), off = bar?.querySelector('.ch-ppill:not(.on)');
  const ink = n => n && [getComputedStyle(n).color, getComputedStyle(n).backgroundColor];
  return { rows, list: B(L), draft: B(L.querySelector('.ch-draft')), draftBg: L.querySelector('.ch-draft > .ch-row') && getComputedStyle(L.querySelector('.ch-draft > .ch-row')).background, bar: B(bar), barBg: bar && getComputedStyle(bar).backgroundColor, barEdge: bar && getComputedStyle(bar).boxShadow, fab: B(fab), dock: B(document.querySelector('#dock')),
    on: ink(on), off: ink(off), count: L.querySelector('.ch-tbar-n')?.textContent || '', fits: [...bar?.children || []].every(n => n.scrollWidth <= n.clientWidth) };
});
const col = c => { const m = c.match(/[\d.]+/g).map(Number); return c.startsWith('color(') ? m.slice(0, 3).map(v => Math.round(v * 255)) : m.slice(0, 3); };
const scrollTo = (page, y) => page.evaluate(y => { const n = [...document.querySelectorAll('.ch-list .ch-scroll')].find(x => x.getClientRects().length); n.scrollTop = y; return n.scrollTop; }, y);
const SIZES = [['phone', 393, 852], ['phone', 320, 700], ['desktop', 1440, 900], ['desktop', 900, 800]];

(async () => {
  const browser = await chromium.launch(), report = [];
  const run = async (stem, fn) => {
    if (process.env.QA_ONLY && !stem.includes(process.env.QA_ONLY)) return;
    const e = { stem }, pages = []; report.push(e);
    const go = async (opts, on) => { const o = await open(browser, { skin: 'nebula', pins: ['t2'], ...opts }); pages.push(o); if (!on) { await o.page.evaluate(() => { document.querySelector('link[href$="core/nebula-chat-rows.css"]').disabled = true; }); await nap(300); } return o.page; };
    try { await fn(go, e); for (const o of pages) assert.deepEqual(o.errors, [], 'no page errors'); e.pass = true; } catch (err) { e.fail = String(err && err.stack || err); await pages.at(-1)?.page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
    for (const o of pages) await o.context.close();
  };
  const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} / ${b}`);
  for (const [shell, W, H] of SIZES) {
    const phone = shell === 'phone', base = { shell, W, H }, tag = `${shell}-${W}`, AV = phone ? 44 : 37, WAS = phone ? 48 : 40;
    const openT4 = async page => { if (phone) return; await tapAt(page, false, '.ch-list [data-chopen="t4"]'); await page.mouse.move(W - 4, H / 2); await nap(300); };
    const check = async (page, off, on, where, was = WAS) => {
      assert.deepEqual(on.rows.map(r => r.id), off.rows.map(r => r.id), where + ': same chats, same order');
      const pts = [], at = [];
      for (const [i, r] of on.rows.entries()) {
        const o = off.rows[i], n = `${where} ${r.id}`;
        assert.equal(r.box.h, 60, n + ': 60 px'); assert.ok(r.tap.h === 60 && r.tap.w === o.tap.w, n + ': the tap target');
        assert.deepEqual(r.radius, ['12px', '12px'], n + ': four 12 px corners'); assert.equal(r.line, 'none', n + ': no divider'); assert.equal(r.shadow, 'none', n);
        if (r.prev) near(r.box.y - on.rows[i - 1].box.b, 1, .01, n + ': 1 px of page above');
        near(r.t.x, o.t.x, .01, n + ': text x'); near(r.t.y - r.box.y, o.t.y - o.box.y, .01, n + ': text y'); near(r.t.w, o.t.w, .01, n + ': text width');
        near(o.av.w, was, .01, n + ': circle before'); near(r.av.w, AV, .01, n + ': circle'); near(r.av.h, AV, .01, n + ': circle');
        near(r.av.x + AV / 2 - r.box.x, o.av.x + was / 2 - o.box.x, .01, n + ': same centre'); near(r.av.y + AV / 2, r.box.y + 30, .01, n + ': centred in the row');
        near(r.ic.x + r.ic.w / 2, r.av.x + AV / 2, .05, n + ': symbol centred'); near(r.ic.w / r.av.w, o.ic.w / o.av.w, .01, n + ': symbol scales with its circle');
        assert.match(r.rim, /inset/, n + ': rim'); assert.equal(r.glow, o.glow, n + ': the same glow'); assert.equal(r.dot, o.dot, n + ': dot'); assert.equal(r.pin, o.pin, n + ': pin');
        assert.ok(r.u ? r.weight >= 700 : r.weight < 600, n + ': title weight'); if (r.u) assert.ok(col(r.ink).every(v => v >= 235), n + ': white title ' + r.ink);
        if (r.box.b < on.bar?.y - 70 || !on.bar && r.box.b < on.list.b - 120) { at.push([r, 'top'], [r, 'bottom'], ...(r.prev ? [[r, 'gap']] : [])); const x = r.box.r - 30; pts.push([x, r.box.y + 1], [x, r.box.b - 2], ...(r.prev ? [[x, r.box.y - 1]] : [])); }
      }
      const px = await pixels(page, pts), seen = {};
      at.forEach(([r, k], i) => {
        const want = rgb(r.cur ? '#281e42' : r.u ? (phone ? '#1b1533' : '#1f1939') : '#120c26'); (seen[r.id] ||= {})[k] = hex(px[i]);
        if (k === 'top') assert.ok(dist(px[i], want) <= 3, `${where} ${r.id} top ${hex(px[i])} / ${hex(want)}`);
        if (k === 'bottom') { const sum = c => c[0] + c[1] + c[2]; assert.ok(sum(px[i]) < sum(want) - 2 && dist(px[i], want) < 14, `${where} ${r.id}: a little darker below ${hex(px[i])}`); }
        if (k === 'gap') assert.ok(dist(px[i], [11, 7, 23]) <= 3, `${where} ${r.id}: page between rows ${hex(px[i])}`);
      });
      return seen;
    };
    await run(`${tag}-inbox`, async (go, e) => {
      const a = await go(base, false); await openT4(a); const off = await list(a); await a.screenshot({ path: path.join(out, `${tag}-off.png`) });
      const b = await go(base, true); await openT4(b); const on = await list(b); await b.screenshot({ path: path.join(out, `${tag}-on.png`) });
      e.px = await check(b, off, on, 'Inbox'); const ids = on.rows.map(r => r.id);
      for (const id of ['r0', 'r1', 'r2']) assert.ok(!phone || ids.includes(id), `another agent's chat ${id} is a row too: ${ids}`);
      assert.ok(on.rows.some(r => r.pin), 'a pinned chat'); assert.ok(on.rows.some((r, i) => r.u && on.rows[i + 1]?.u), 'two unread in a row'); if (!phone) assert.ok(on.rows.some(r => r.cur), 'an open chat');
      assert.deepEqual([on.draft, on.draftBg], [off.draft, off.draftBg], 'the draft is the same');
      // the tabs, the + and the dock
      const dy = phone ? 2 : 0; assert.deepEqual([on.bar, on.fab].map(r => [r.x, r.y, r.w, r.h]), [off.bar, off.fab].map(r => [r.x, r.y + dy, r.w, r.h]), 'tabs and +'); assert.deepEqual(on.dock, off.dock, 'the dock stays');
      assert.deepEqual([col(on.on[1]), col(on.barBg)], [rgb('#666174'), rgb('#17151e')], 'grey-violet tabs'); assert.match(on.barEdge, /inset/, 'outline'); assert.ok(on.fits, 'no cut-off tab');
      assert.ok(contrast(col(on.on[0]), rgb('#666174')) >= 4.5 && contrast(col(on.off[0]), rgb('#17151e')) >= 4.5, 'readable tabs');
      // the fade: a row behind and below the tabs is still told from the page, dimmer the lower it is
      await scrollTo(b, Math.max(0, on.rows.find(r => r.id === 'x4').box.y - on.bar.y + 90)); await nap(400); const m = await list(b), end = m.list.b, strip = [];
      await b.screenshot({ path: path.join(out, `${tag}-scrolled.png`) });
      for (const r of m.rows.filter(r => r.u)) { const y = r.box.y + 14; if (y < end - 4 && y > m.bar.y - 130) strip.push([y, [r.box.x + 3, y]]); }
      const lum = (await pixels(b, strip.map(s => s[1]))).map((c, i) => [Math.round(end - strip[i][0]), c[0] + c[1] + c[2]]); e.fade = lum;
      assert.ok(lum.length >= 3, 'rows down there'); lum.slice(1).forEach((v, i) => assert.ok(v[1] <= lum[i][1] + 2, 'ever dimmer: ' + JSON.stringify(lum)));
      assert.ok(lum.at(-1)[1] > 22, 'the lowest row still shows: ' + JSON.stringify(lum));
      await scrollTo(b, 1e5); await nap(300); const last = (await list(b)); assert.ok(last.rows.at(-1).box.b <= last.bar.y, 'the last row clears the tabs');
    });
    if (W === 320) continue;
    await run(`${tag}-folder`, async (go, e) => {
      const a = await go(base, false); await toFolder(a, phone); const b = await go(base, true); await toFolder(b, phone);
      e.px = await check(b, await list(a), await list(b), 'folder', 48); await b.screenshot({ path: path.join(out, `${tag}-folder-on.png`) });
    });
    await run(`${tag}-open-unread`, async (go, e) => {
      const page = await go(base, true), before = await list(page), was = before.rows.find(r => r.id === 't3'); assert.ok(was.u && was.dot, 'unread, needs you');
      await tapAt(page, phone, '.ch-list [data-chopen="t3"]'); await nap(900);
      if (phone) { await page.evaluate(() => history.back()); await nap(900); } else await page.mouse.move(W - 4, H / 2);
      await nap(600); const after = await list(page), is = after.rows.find(r => r.id === 't3'); e.count = [before.count, after.count];
      await page.screenshot({ path: path.join(out, `${tag}-opened.png`) });
      assert.equal(+after.count, +before.count - 1, 'the count drops by one'); assert.ok(!is.u && is.dot, 'read, still with its decision dot');
    });
    if (!phone) await run(`${tag}-hover-press-focus`, async (go, e) => {
      const page = await go(base, true), row = page.locator('.ch-list [data-chopen="t1"]').filter({ visible: true }).first(), b = await row.boundingBox(), px = async () => hex((await pixels(page, [[b.x + b.width - 30, b.y + b.height - 6]]))[0]);
      e.rest = await px(); await page.mouse.move(b.x + 80, b.y + 30); await nap(300); e.hover = await px(); await page.mouse.down(); await nap(200); e.press = await px(); await page.mouse.move(W - 4, H / 2); await page.mouse.up(); await nap(200);
      // the tab that is not on still lightens under the mouse
      const tab = page.locator('.ch-list .ch-ppill:not(.on)').filter({ visible: true }).first(), ink = () => tab.evaluate(n => getComputedStyle(n).color), calm = await ink();
      await tab.hover(); await nap(400); e.tab = [calm, await ink()]; await page.mouse.move(W - 4, H / 2); assert.ok(contrast(col(e.tab[1]), rgb('#17151e')) > contrast(col(calm), rgb('#17151e')) + 1, 'the tab lightens on hover: ' + e.tab);
      await row.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await nap(200); e.focus = await row.evaluate(n => n.matches(':focus-visible') && getComputedStyle(n).outlineStyle);
      await page.screenshot({ path: path.join(out, `${tag}-focus.png`) });
      assert.equal(new Set([e.rest, e.hover, e.press]).size, 3, 'hover and press show'); assert.ok(e.focus && e.focus !== 'none', 'focus ring');
    });
    await run(`${tag}-sent`, async (go) => {
      const got = []; for (const on of [false, true]) { const page = await go(base, on); await tapAt(page, phone, '.ch-list [data-chpill="sent"]'); await page.mouse.move(W - 4, H / 2); await nap(400); const m = await list(page); await page.screenshot({ path: path.join(out, `${tag}-sent-${on ? 'on' : 'off'}.png`) }); got.push(m); }
      assert.ok(got[0].rows.length, 'Sent has a row'); assert.deepEqual(got[1].rows, got[0].rows, 'the same rows'); near(got[1].bar.y - got[0].bar.y, phone ? 2 : 0, .01, 'the tabs where the Inbox has them');
    });
    await run(`${tag}-triage`, async (go, e) => { // Attention triage draws its rows inside its own two groups
      const page = await go({ ...base, mix: { 'wizard/attention-triage': true }, first: null }, true); await page.locator('.ch-list .ch-at-top .ch-ib-wrap').filter({ visible: true }).first().waitFor({ timeout: 8000 });
      await tapAt(page, phone, '.ch-list [data-chattmore]'); const m = await list(page); await page.screenshot({ path: path.join(out, `${tag}-triage.png`) });
      assert.ok(m.rows.length > 3); for (const [i, r] of m.rows.entries()) { assert.ok(r.radius[0] === '12px' && r.line === 'none' && r.box.h === 60, r.id); near(r.av.w, AV, .01, r.id + ': circle'); if (r.prev) near(r.box.y - m.rows[i - 1].box.b, 1, .01, r.id + ': gap'); }
    });
    for (const [name, opts] of [['grove', { skin: 'grove' }], ['obsidian-light', { skin: 'obsidian-light' }]]) await run(`${tag}-${name}`, async go => {
      const got = []; for (const on of [false, true]) got.push(await list(await go({ ...base, ...opts }, on))); assert.deepEqual(got[1], got[0], 'another skin is the same');
    });
    await run(`${tag}-look`, async go => {
      const got = []; for (const on of [false, true]) { const page = await go(base, on); await page.evaluate(() => { document.documentElement.dataset.look = 'qa'; }); await nap(300); got.push(await list(page)); } assert.deepEqual(got[1], got[0], 'a worn Look is the same');
    });
    await run(`${tag}-projects`, async (go, e) => {
      const page = await go({ ...base, mix: { 'wizard/projects': true }, first: null }, true); await tapAt(page, phone, '.ch-list [data-chpill="inbox"]'); await nap(500); const m = await list(page);
      await page.screenshot({ path: path.join(out, `${tag}-projects.png`) }); assert.ok(m.fits && m.rows.length > 3, 'three tabs fit'); assert.ok(m.rows.every(r => r.box.h === 60 && r.radius[0] === '12px')); e.count = m.count;
    });
  }
  await browser.close();
  for (const e of report) console.log((e.pass ? 'PASS ' : 'FAIL ') + e.stem + ' ' + JSON.stringify({ ...e, stem: undefined, pass: undefined, fail: undefined }).slice(0, 700) + (e.fail ? '\n  ' + e.fail.split('\n').slice(0, 4).join('\n  ') : ''));
  process.exitCode = report.length && report.every(e => e.pass) ? 0 : 1;
})();
