'use strict';
// wizard-ux issue 3358: the AI Chats row in the Apps column draws no empty dot while no chat waits; with a count its
// number shows, and a click on the number does exactly what a click on the name does. Wide window and the narrow
// window (where the phone's bar stands in for the column, core/phone-bar.js), on a synthetic box (tests/qa-desktop-boot.cjs).
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> [QA_ENGINE=webkit] node tests/qa-ai-chats-no-count-dot.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const engine = require('../tools/qa-playwright.cjs')[process.env.QA_ENGINE || 'chromium'];
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const iso = new Date(Date.now() - 6e5).toISOString();
const WAITING = ['w-1', 'w-2'].map((id, i) => ({ id, title: `Waiting ${i + 1}`, runtime: 'direct', status: 'completed', updated_at: iso, updatedAt: iso, last_active: Date.now() / 1000 - 600, message_count: 2, messageCount: 2, archived: false, preview: 'Yes or no?', model: 'synthetic', provider: 'openai-codex', wizard_attention: { state: 'needs_you', ask: 'Yes or no?' } }));
const look = p => p.evaluate(() => {
  const row = document.querySelector('.aad-vt .aad-vchats'), b = row.querySelector('.aad-vtb'), r = b.getBoundingClientRect();
  return { tabs: document.documentElement.dataset.aadTabs, text: b.textContent, hidden: b.hidden, display: getComputedStyle(b).display, w: r.width, h: r.height, label: row.getAttribute('aria-label'), rowW: row.getBoundingClientRect().width,
    ghosts: [...document.querySelectorAll('.aad-vt [hidden]')].filter(n => n.getClientRects().length).map(n => n.className) };
});
// what a click left on screen
const after = p => p.evaluate(() => ({ route: location.hash, on: !!document.querySelector('.aad-vchats.is-on, .sec-tile.on[data-sec="chats"]'), rail: JSON.stringify(window.WosAppRail?.state || null),
  apps: [...document.querySelectorAll('#stage iframe')].filter(f => f.getClientRects().length).map(f => f.dataset.ownApp || f.src), picked: document.querySelectorAll('[aria-selected="true"], .is-picked, .is-selected').length,
  text: document.querySelector('.aad-side')?.innerText.replace(/\d+ ?(m|min|s)\b/g, '') || '' }));
// (the wide window's column slides out under the pointer, its words and badges with it)
const point = async p => { if (await p.evaluate(() => document.documentElement.dataset.aadTabs === 'open')) { await p.mouse.move(28, 400); await nap(600); } };
(async () => {
  const browser = await engine.launch();
  try {
    for (const [name, width, height] of [['wide', 1440, 900], ['narrow', 900, 800]]) for (const count of [0, 2]) {
      const open = async () => {
        const b = await boot(browser, { view: 'ai-apps', width, height });
        await b.context.route('**/wizard/hermes/api/sessions*', r => r.fulfill({ json: { data: WAITING.slice(0, count), has_more: false } }));
        await b.page.reload(); await nap(4000); await point(b.page); return b;
      };
      const b = await open(), s = await look(b.page); console.log(name, count, JSON.stringify(s));
      await b.page.screenshot({ path: path.join(out, `${name}-${count}.png`) });
      if (!process.env.QA_LOOK) {
        assert.deepEqual(s.ghosts, [], `${name}: nothing hidden is drawn in the column`);
        if (!count) assert.deepEqual([s.text, s.display, s.w], ['', 'none', 0], `${name}: no count, no dot`);
        else assert.ok(s.text === '2' && s.display !== 'none' && (name === 'narrow' || s.w >= 16), `${name}: the number shows`);
      }
      if (count) {
        const ends = [], wide = name === 'wide', row = wide ? '.aad-vchats' : '.sec-tile[data-sec="chats"]';
        for (const at of wide ? ['.aad-vtn', '.aad-vtb'] : ['.sec-nm', '.sec-bg']) {
          const c = !ends.length ? b : await open(), p = c.page;
          await p.locator(wide ? '.aad-vt [data-app="messenger"]' : '.sec-tile[data-sec="slot"]').first().click(); await nap(1500); await point(p);
          const { x, y, width: w, height: h } = await p.locator(`${row} ${at}`).boundingBox();
          await p.mouse.click(x + w / 2, y + h / 2); await nap(1500);
          ends.push(await after(p)); await p.screenshot({ path: path.join(out, `${name}-click${at}.png`) });
          assert.deepEqual(c.entry.errors, []); await c.context.close();
        }
        assert.ok(ends[0].on, `${name}: AI Chats is in front`); assert.deepEqual(ends[1], ends[0], `${name}: the badge opens what the name opens`);
        console.log(name, 'click same', ends[0].route, ends[0].rail);
      } else await b.context.close();
    }
  } finally { await browser.close(); }
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
