'use strict';
// wizard-ux#2582: an app's chats list on the phone keeps its header below the Android status bar. Since wizard-ux
// issue 2584 (on for everyone) that list is the AI chats list itself over the app, not a separate panel. Real phone
// shell in headless Chromium with the native shell reporting a 24 px status bar (window.WizardOSNative.insetTop), a
// made-up Calendar app (tests/qa-app-orb-chats.cjs fixture), opened in the phone shell and from its own home-screen
// icon (?app-session). Checks, per skin: the list's header starts no higher than the app's own header and below the
// status bar, and the list still covers the status bar strip (no app showing through above it).
// QA_SKINS=nebula,grove picks skins, QA_OUT=<dir> saves screenshots, QA_WIDTH=412 for other phone widths.
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, nap } = require('./qa-app-orb-chats.cjs');
const out = process.env.QA_OUT || '';
const SB = 24;
const measure = p => p.evaluate(() => {
  const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
  const cs = getComputedStyle(document.documentElement);
  return { safeT: cs.getPropertyValue('--safe-t'), natT: document.documentElement.style.getPropertyValue('--nat-t'),
    panel: r('.hosted-thread.app-chats-list'), head: r('.hosted-thread.app-chats-list .ch-tbar'), title: r('.hosted-thread.app-chats-list .ch-tbar-t'),
    wbar: r('.win.app-frame > .wbar') || r('#singleApp > .wbar'), win: r('.win.app-frame') || r('#singleApp') };
});
(async () => {
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const res = {};
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,grove,obsidian').split(',')) {
      for (const mode of ['phone', 'session']) {
        const entry = { writes: [], routes: [], created: [], runs: [], rows: [], routed: {} };
        const ctx = await context(b, { skin, entry });
        await ctx.addInitScript(sb => { if (window === top) window.WizardOSNative = Object.assign(window.WizardOSNative || {}, { insetTop: () => sb, cutoutTop: () => 0 }); }, SB);
        const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
        if (mode === 'phone') {
          await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
          await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
          await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
          await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), CAL.id);
          await nap(2500);
        } else {
          await p.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
          await p.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 }); await nap(3000);
        }
        await p.locator('[data-wact="appchats"]').first().tap().catch(() => {});
        await nap(900);
        if (!(await p.$('.hosted-thread.app-chats-list'))) { await p.locator('[data-wact="appchats"]').first().tap().catch(() => {}); await nap(900); }
        const m = res[`${skin}-${mode}`] = { ...(await measure(p)), errs };
        const at = `${skin}, ${mode === 'phone' ? 'phone shell' : 'home-screen app'}: ${JSON.stringify(m)}`;
        assert.ok(m.panel && m.head && m.wbar, `${at}: the AI chats list opens over the app`);
        assert.ok(m.head.top >= SB, `${at}: the list's header starts below the status bar`);
        assert.ok(m.head.top >= m.wbar.top, `${at}: the list's header starts where the app's header does, not above it`);
        assert.ok(m.panel.top <= m.wbar.top, `${at}: the list still covers the app's header band`);
        assert.deepEqual(errs, [], `${at}: no page errors`);
        if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, `${skin}-${mode}.png`) }); }
        await ctx.close();
      }
    }
  } finally { await b.close(); }
  console.log(JSON.stringify(res, null, 1));
  console.log('ok: app chats list clears the status bar (issue 2582)');
})().catch(e => { console.error(e); process.exit(1); });
