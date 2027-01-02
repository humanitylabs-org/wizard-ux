'use strict';
// The AI usage meter at the foot of the desktop Apps column (wizard-ux issue 3326).
// Real desktop shell in Chromium, AI apps view, a synthetic box (tests/qa-desktop-boot.cjs) with a made-up AI reading.
//   states 70 / 20 / 6 / 0 %, stale, no reading, a failed read: words, colour, fill; never empty bars without a reading
//   look   both rail states in dark and light skins, at Default and Larger text: inside the column, above Settings, no overlap
//   use    click and keyboard open Settings › AI usage; the column's width and the Settings and Tidy rows do not change
//   split  AI chats beside Notes (the strip keeps its lock and ✕) and an app alone
//   level  (issue 3370) the eight segments sit on the four bars' centre line all the way through the hover, the collapse
//          and the keyboard's way in, in AI chats and in a split, at every text size, in tall and low windows; Settings stays
//   flat   (issue 3381) checked wherever the column is slid out: the eight segments have the four bars' top and bottom edges
//          and their 3 px gap, and "AI usage" and the reading share one line
//   live   the window crossing 1100 px both ways, with no reload
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> [QA_ONLY=states] node tests/qa-rail-usage-meter.cjs   (about 3 min)
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const ONLY = process.env.QA_ONLY || '';
const at = () => new Date().toISOString();
const usage = (left, more = {}) => ({ fetchedAt: at(), providers: [{ id: 'openai-codex', name: 'ChatGPT', status: 'ok', fetchedAt: at(), limits: [{ id: 'w', label: 'Weekly', usedPercent: 100 - left, remainingPercent: left }], ...more }] });
async function start(browser, { feed = usage(70), seed = {}, width = 1440, height = 900 } = {}) {
  const init = `if (window === top && !sessionStorage.getItem('qaMeter')) { sessionStorage.setItem('qaMeter', '1'); for (const [k, v] of Object.entries(${JSON.stringify(seed)})) localStorage.setItem(k, v); }`;
  const b = await boot(browser, { view: 'ai-apps', width, height, init });
  await b.context.route('**/wizard/ai-usage', r => feed ? r.fulfill({ json: feed }) : r.fulfill({ status: 500, body: 'no' }));
  await b.page.reload();
  await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.notes, null, { timeout: 15000 }).catch(() => {});
  await b.page.waitForFunction(() => window.WosResources?.state?.ai || window.WosResources?.state?.aiError, null, { timeout: 15000 });
  await rest(b.page); await nap(900);
  return b;
}
const rest = async page => { await page.mouse.move(Math.min(900, page.viewportSize().width - 60), 500); await nap(600); };
const hover = async page => { await page.mouse.move(28, 480); await nap(700); };
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });
const look = page => page.evaluate(() => {
  const q = s => document.querySelector(s), box = n => { if (!n || !n.getClientRects().length) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const m = q('.aad-vtf .aad-vmeter'), sets = m ? [...m.querySelectorAll('.aad-vm-cells')] : [], op = n => Number(getComputedStyle(n).opacity);
  const cells = n => ({ op: op(n), h: n.children[0].getBoundingClientRect().height, box: box(n), first: box(n.children[0]), all: [...n.children].map(box), last: box(n.lastElementChild), f: [...n.children].map(i => parseFloat(i.style.getPropertyValue('--f'))) });
  return { vt: box(q('.aad-vt')), foot: box(q('.aad-vtf')), list: box(q('.aad-vtl')), first: box(q('.aad-vchats')), set: box(q('.aad-vset')), tidy: box(q('.aad-tidy')), kids: [...q('.aad-vtf').children].map(n => n.className.split(' ')[0]),
    strip: box(q('.aad-sh')), inbox: box(q('.aad-chan')), ring: box(q('.aad-sh .aad-fring')), gbar: box(q('.aad-gbar')), line: box(q('.aad-vmline')),
    meter: m && { ...box(m), s: m.dataset.s, label: m.getAttribute('aria-label'), title: m.title, say: q('.aad-vm-say').textContent, text: q('.aad-vm-words').textContent, wordTops: [...q('.aad-vm-words').children].map(n => n.getBoundingClientRect().y), words: box(q('.aad-vm-words')), wordsOver: q('.aad-vm-words').scrollWidth - q('.aad-vm-words').clientWidth, wordsOp: op(q('.aad-vm-words')), mini: cells(sets[0]), full: cells(sets[1]), on: getComputedStyle(m).getPropertyValue('--vm-on'), pale: op(sets[0].children[0]) < 1 && op(sets[1].children[0]) < 1 } };
});
const settingsPage = page => page.evaluate(() => window.WizDesktop?.host?.settings?.isOpen?.() ? document.querySelector('#dsettings')?.innerText || '' : '');
const closeSettings = async page => { for (let i = 0; i < 4 && await settingsPage(page); i++) { await page.keyboard.press('Escape'); await nap(500); } };
const near = (a, b, why, by = 1) => assert.ok(Math.abs(a - b) <= by, `${why}: ${a} vs ${b}`);
// (issue 3381) slid out, the bars only get wider: the four bars' top and bottom edges, the same 3 px between all eight
function flat(m, why) {
  for (const c of m.full.all) { near(c.y, m.mini.first.y, why + ': the same top edge', 0.05); near(c.b, m.mini.first.b, why + ': the same bottom edge', 0.05); }
  for (const set of [m.mini.all, m.full.all]) set.slice(1).forEach((c, i) => near(c.x - set[i].r, 3, `${why}: gap ${i + 1} of ${set.length - 1}`, 0.05));
  near(m.full.first.x, 16, why + ': starts where it did', 0.05); near(m.full.last.r, m.words.r, why + ': ends under the words', 0.05);
}
// the meter on the strip, then slid out: where it sits and that nothing overlaps
function placed(a, slid, why) {
  const m = a.meter; assert.ok(m, why + ': a meter in the column');
  assert.ok(m.y >= a.foot.y - 1 && a.list.b <= a.foot.y + 1 && m.b <= a.line.y && a.line.b + 5 <= a.set.y && a.set.b <= a.tidy.y + 1 && a.tidy.b <= a.vt.b, why + ': apps, meter, line, room, Settings, Tidy ' + JSON.stringify([a.list, m, a.line, a.set, a.tidy]));
  assert.equal(m.title, '', why + ': no pop-up tip');
  if (slid) {
    assert.deepEqual([m.mini.op, m.full.op, m.wordsOp, m.full.f.length], [0, 1, 1, 8], why + ': eight segments and the words');
    assert.ok(m.words.x >= a.vt.x && m.words.r <= a.vt.r - 8 && m.full.last.r <= a.vt.r - 8 && m.wordsOver <= 0 && m.words.b <= m.full.first.y, why + ': inside the column ' + JSON.stringify([a.vt, m.words, m.full.last]));
    near(m.wordTops[0], m.wordTops[1], why + ': "AI usage" and the reading on one line', 0.05);
    flat(m, why);
  } else {
    assert.deepEqual([m.mini.op, m.full.op, m.wordsOp, m.mini.f.length], [1, 0, 0, 4], why + ': four bars alone');
    near((m.mini.first.x + m.mini.last.r) / 2, 28, why + ': centred on the strip');
    assert.ok(m.s === 'none' || m.mini.first.h > m.mini.first.w * 2, why + ': upright');
  }
}

const cases = {
  async states(browser) {
    const list = [
      ['70', usage(70), 'ok', '70% left', [100, 100, 80, 0]], ['100', usage(100), 'ok', '100% left', [100, 100, 100, 100]], ['20', usage(20), 'tight', '20% left', [80, 0, 0, 0]],
      ['6', usage(6), 'no', '6% left', [24, 0, 0, 0]], ['0', usage(0), 'no', '0% left', [0, 0, 0, 0]], ['stale', usage(70, { status: 'stale' }), 'ok', '70% left', [100, 100, 80, 0]],
      ['none', { fetchedAt: at(), providers: [{ id: 'openai-codex', name: 'ChatGPT', status: 'unavailable', fetchedAt: at(), limits: [] }] }, 'none', 'No reading', null], ['failed', null, 'none', 'No reading', null],
    ];
    const seen = {};
    for (const [name, feed, s, say, mini] of list) {
      const { context, page } = await start(browser, { feed });
      try {
        const a = await look(page); await shot(page, 'state-' + name); placed(a, false, name);
        await hover(page); const h = await look(page); await shot(page, `state-${name}-open`); placed(h, true, name);
        assert.deepEqual([h.meter.s, h.meter.say], [s, say], name); assert.ok(h.meter.label.startsWith('AI usage: ') && /Settings$/.test(h.meter.label));
        if (mini) assert.deepEqual(h.meter.mini.f, mini, name); else assert.ok(h.meter.full.h <= 2 && h.meter.mini.h <= 2 && !/\d/.test(h.meter.text), name + ': dashes, no number');
        if (name === '70') assert.deepEqual(h.meter.full.f, [100, 100, 100, 100, 100, 60, 0, 0]);
        assert.equal(/last reading/.test(h.meter.label), name === 'stale', name); assert.equal(h.meter.pale, name === 'stale', name + ': paler bars only for an old reading');
        if (name === 'none' || name === '100') { await page.evaluate(() => window.WosSkin.setTextSize('larger')); await nap(500); placed(await look(page), true, name + ' larger'); await shot(page, `state-${name}-open-larger`); }   // (the longest words)
        seen[s] = h.meter.on;
      } finally { await context.close(); }
    }
    assert.equal(new Set([seen.ok, seen.tight, seen.no]).size, 3, 'green, amber and red');
  },
  async look(browser) {
    for (const skin of ['nebula', 'sepia', 'obsidian', 'obsidian-light', 'landscapes-light', 'grove']) for (const size of ['default', 'larger']) {
      const { context, page } = await start(browser, { feed: usage(100), seed: { 'wos.skin': skin }, height: size === 'larger' ? 640 : 900 });
      try {
        if (size === 'larger') { await page.evaluate(() => window.WosSkin.setTextSize('larger')); await nap(500); }
        const why = `${skin} ${size}`, a = await look(page); await shot(page, `look-${skin}-${size}`); placed(a, false, why);
        assert.equal(a.strip, null, why + ': no strip'); near(a.inbox.y, a.gbar.b, why + ': Inbox at the top'); assert.ok(a.first.y - a.gbar.b <= 12, why + ': the apps at the top');
        await hover(page); const h = await look(page); await shot(page, `look-${skin}-${size}-open`); placed(h, true, why);
        near(h.vt.w, 200, why + ': width'); near(h.set.y, a.set.y, why + ': Settings stays'); near(h.first.y, a.first.y, why + ': the apps stay');
      } finally { await context.close(); }
    }
  },
  async use(browser) {
    const { context, page, entry } = await start(browser);
    try {
      const a = await look(page);
      await page.mouse.click(28, a.meter.y + a.meter.h / 2); await nap(1000); await shot(page, 'use-click');
      assert.match(await settingsPage(page), /AI resources[^]*70% left/, 'a click opens the usage details'); await closeSettings(page); await rest(page);
      await page.evaluate(() => document.querySelector('.aad-vset').focus()); await page.keyboard.press('Shift+Tab'); await nap(500);
      assert.equal(await page.evaluate(() => document.activeElement.className), 'aad-vmeter', 'Shift+Tab from Settings reaches it');
      placed(await look(page), true, 'keyboard'); await shot(page, 'use-keyboard');
      await page.keyboard.press('Enter'); await nap(1000); assert.match(await settingsPage(page), /AI resources[^]*70% left/, 'Enter opens the usage details');
      await closeSettings(page); assert.deepEqual(entry.errors, []);
    } finally { await context.close(); }
  },
  async split(browser) {
    const { context, page } = await start(browser);
    try {
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500); await rest(page);
      placed(await look(page), false, 'an app alone'); await shot(page, 'split-app-alone');
      await page.evaluate(() => window.WosAppRail.openSplit('wizard')); await nap(1500); await rest(page);
      const a = await look(page); await shot(page, 'split'); placed(a, false, 'split');
      assert.ok(a.strip && !a.ring && await page.evaluate(() => !!document.querySelector('.aad-sh [data-rail-lock]')?.getClientRects().length), 'the strip stays for the lock, without the ring');
      await hover(page); placed(await look(page), true, 'split'); await shot(page, 'split-open');
    } finally { await context.close(); }
  },
  async level(browser) {
    const mid = c => c.first.y + c.first.h / 2, seen = [];
    // every frame of 400 ms from the moment the column starts to move: the middle of the bars that show
    const frames = (page, go) => page.evaluate(() => { window.__mids = []; const t0 = performance.now(), m = document.querySelector('.aad-vmeter'); (function step() { for (const c of m.querySelectorAll('.aad-vm-cells')) if (Number(getComputedStyle(c).opacity) > 0.01) { const r = c.children[0].getBoundingClientRect(); window.__mids.push(r.y + r.height / 2); } if (performance.now() - t0 < 400) requestAnimationFrame(step); })(); }).then(go).then(() => nap(700)).then(() => page.evaluate(() => window.__mids));
    for (const where of ['chats', 'split']) for (const size of ['small', 'default', 'large', 'larger']) for (const height of [900, 560]) {
      const { context, page } = await start(browser, { feed: usage(98), height }), why = `${where} ${size} ${height}`;
      try {
        if (where === 'split') { await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1200); await page.evaluate(() => window.WosAppRail.openSplit('wizard')); await nap(1200); }
        await page.evaluate(s => window.WosSkin.setTextSize(s), size); await rest(page);
        const a = await look(page); placed(a, false, why); await shot(page, `level-${where}-${size}-${height}`);
        const line = mid(a.meter.mini), level = (list, how) => { assert.ok(list.length > 3, why + how); for (const y of list) near(y, line, `${why} ${how}: the bars' centre line`); };
        level(await frames(page, () => page.mouse.move(28, 300)), 'hover');
        const h = await look(page); placed(h, true, why); await shot(page, `level-${where}-${size}-${height}-open`);
        near(mid(h.meter.full), line, why + ': open');
        assert.ok(h.meter.words.y >= h.foot.y && h.meter.words.y >= h.list.b, why + ': the words clear of the app list');
        for (const k of ['set', 'tidy', 'line', 'list']) near(h[k].y, a[k].y, `${why}: ${k} stays`, 0.01);
        level(await frames(page, () => page.mouse.move(900, 500)), 'collapse');
        await page.evaluate(() => document.querySelector('.aad-vset').focus()); await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur()); await nap(400);
        await page.evaluate(() => document.querySelector('.aad-vset').focus());
        level(await frames(page, () => page.keyboard.press('Shift+Tab')), 'keyboard'); placed(await look(page), true, why + ' keyboard'); await shot(page, `level-${where}-${size}-${height}-keys`);
        seen.push([why, +(a.meter.mini.first.h).toFixed(2) + '/' + +(h.meter.full.first.h).toFixed(2), +line.toFixed(2), +mid(h.meter.full).toFixed(2), +a.set.y.toFixed(2), +a.foot.y.toFixed(2), +(h.meter.words.y - h.foot.y).toFixed(2)].join(' '));
      } finally { await context.close(); }
    }
    console.log('level: bar and segment height, bars, segments, Settings, foot, words below the foot\'s top\n' + seen.join('\n'));
  },
  async live(browser) {
    const { context, page, entry } = await start(browser);
    try {
      let a = await look(page); placed(a, false, 'wide'); assert.equal(a.strip, null);
      await page.setViewportSize({ width: 900, height: 800 }); await nap(1500); a = await look(page); await shot(page, 'narrow'); assert.equal(a.meter, null, 'the app bar has no meter');
      await page.setViewportSize({ width: 1440, height: 900 }); await nap(1500); a = await look(page); placed(a, false, 'wide again');
      assert.deepEqual(entry.errors, []);
    } finally { await context.close(); }
  },
};
(async () => {
  const browser = await chromium.launch(); let failed = 0;
  try { for (const [name, fn] of Object.entries(cases)) { if (ONLY && ONLY !== name) continue; try { await fn(browser); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack}`); } } }
  finally { await browser.close(); }
  if (failed) process.exit(1); console.log('PASS');
})();
