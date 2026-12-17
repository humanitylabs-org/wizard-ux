'use strict';
// wizard-ux#3085 in a real browser: after Quote or a reply shortcut adds a block taller than the reply box, the box
// shows its bottom (the block's last lines and the empty line with the caret), not the top of the text. With an empty
// box and under a multi-line draft; Undo on the toast still takes out exactly the block. Phone 412 and 360 (touch),
// desktop wide 1440 and narrow 900 (below the phone-bar point). Same box and thread as tests/qa-reply-shortcuts.cjs.
// QA_CASES=phone412,phone360,desktop1440,desktop900 QA_OUT=<dir> keeps shots. QA_WEB=<older web/> shows the bug.
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs');
const repo = path.resolve(__dirname, '..');
const out = process.env.QA_OUT || (process.env.QA_OUT = path.join(repo, 'reply-append-scroll-evidence'));
const { chromium } = require('../tools/qa-playwright.cjs');
const { device, H, makeBox, nap } = require('./qa-reply-shortcuts.cjs');
fs.mkdirSync(out, { recursive: true });

const t0 = Date.now() / 1000 - 400;
const LONG = ['The venue holds the 14th for us until Friday noon, and the caterer confirmed sixty guests.',
  'Parking is on the north side; the gate code goes out the day before.', 'The band wants a sound check at four, so the room has to be free from three.',
  'Flowers arrive at two and need water and the cool room.', 'Chairs come from the venue, tables from the caterer, linens from us.',
  'The photographer arrives at five and needs a list of the group shots by Thursday.', 'Rain plan: the terrace tent is booked and can go up the morning of.',
  'The last bus leaves at eleven, so the taxis are booked for half past.', 'Music has to stop at midnight; the venue charges for every quarter hour after.',
  'The deposit is paid; the balance is due a week after the event.'].join(' ');
const MSGS = [{ id: 11, role: 'user', content: 'Where are we with the venue?', timestamp: t0 }, { id: 12, role: 'assistant', content: LONG, timestamp: t0 + 10 }];
const PASSAGE = LONG.slice(LONG.indexOf('the caterer confirmed'), LONG.indexOf(' The deposit'));
const DRAFT = ['Thanks, a few things:', 'one', 'two', 'three', 'four', 'five'].join('\n');

const box = page => page.evaluate(() => {
  const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop(); if (!t) return null;
  const r = t.getBoundingClientRect(), vh = window.visualViewport?.height || innerHeight;
  return { top: Math.round(t.scrollTop), client: t.clientHeight, height: t.scrollHeight, caret: t.selectionStart, len: t.value.length, value: t.value,
    focused: document.activeElement === t, onScreen: r.top >= 0 && r.bottom <= vh + 1, atBottom: t.scrollTop + t.clientHeight >= t.scrollHeight - 2 };
});
const setDraft = (page, v) => page.evaluate(v => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop();
  t.focus(); t.value = v; t.dispatchEvent(new Event('input', { bubbles: true })); t.setSelectionRange(0, 0); t.scrollTop = 0; }, v);

(async () => {
  const cases = (process.env.QA_CASES || 'phone412,phone360,desktop1440,desktop900').split(','), report = [];
  const browser = await chromium.launch();
  try {
    for (const name of cases) {
      const phone = name.startsWith('phone'), w = Number(name.replace(/\D/g, '')) || (phone ? 412 : 1440), h = phone ? 860 : w < 1100 ? 800 : 900;
      const entry = { stem: name, errors: [], writes: [], got: {} }; report.push(entry);
      const { context, page } = await device(browser, makeBox(), { shell: phone ? 'phone' : 'desktop', skin: 'nebula', entry, w, h, msgs: MSGS });
      try {
        await H.openThread(page, phone, 'qa-m1');
        for (const [step, draft, pill] of [['empty-quote', '', '.selmenu .sm-pill[data-sm="quote"]'], ['draft-expand', DRAFT, '.selmenu [data-smchip="expand"]']]) {
          await setDraft(page, draft);
          await H.select(page, PASSAGE);
          await H.tapIn(page, phone, pill);
          const b = await box(page); entry.got[step] = { ...b, value: undefined };
          await page.screenshot({ path: path.join(out, `${name}-${step}.png`) });
          assert.ok(b.height > b.client + 20, `${name} ${step}: the block is taller than the reply box (${b.height} vs ${b.client})`);
          assert.equal(b.caret, b.len, `${name} ${step}: the caret ends after the block`);
          assert.ok(b.focused, `${name} ${step}: the reply box has focus`);
          assert.ok(b.atBottom, `${name} ${step}: the reply box shows its bottom, the caret line in view (scrollTop ${b.top} + ${b.client} vs ${b.height})`);
          assert.ok(b.onScreen, `${name} ${step}: the reply box itself is on screen`);
          await page.locator('#toast [data-smundo]').click(); await nap(300);
          assert.equal((await box(page)).value, draft, `${name} ${step}: Undo takes out exactly the block`);
        }
        // The share sheet's quote into an agent's new chat ends the same way.
        await page.evaluate(() => window.getSelection().removeAllRanges());
        await page.evaluate(text => { window.__shared = window.WosShareSheet.show({ text }, () => 'native'); }, LONG);
        await H.tapIn(page, phone, '[data-shs-agent="hermes"]'); await nap(1200);
        const s = await box(page); entry.got.share = { ...s, value: undefined };
        await page.screenshot({ path: path.join(out, `${name}-share.png`) });
        assert.ok(s.value.includes('The deposit is paid') && s.height > s.client + 20, `${name} share: the quote is in the new chat's box and taller than it (${s.height} vs ${s.client})`);
        assert.ok(s.atBottom, `${name} share: the box shows its bottom (scrollTop ${s.top} + ${s.client} vs ${s.height})`);
        assert.deepEqual(entry.errors, [], `${name}: no page errors`);
        entry.ok = true;
      } catch (e) { entry.fail = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL ' + (e.fail || ''), JSON.stringify(e.got).slice(0, 500));
  }
})().catch(e => { console.error(e.message); process.exit(1); });
