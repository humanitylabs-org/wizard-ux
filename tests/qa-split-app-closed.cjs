'use strict';
// wizard-ux issue 3311: closing an app of a desktop split for good leaves the other side alone, as — (Hide) on the closed
// side does: it fills the main area and its header has its Hide. Before, the other app stayed beside the chat list with
// no button to hide it. Every way to close (the right-click menu, the column's ✕, a middle click, ⌥W), either app, the
// sides swapped, a third app open, AI chats as a side; what was typed in the app that stays is kept; the narrow window.
// Hidden by a key (Esc, ⌥W on an app kept in the column) ends the same way (wizard-ux issue 3319).
// Synthetic box (tests/qa-desktop-boot.cjs). Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-split-app-closed.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const APPS = [['importer', 'Importer'], ['notes', 'Notes'], ['messenger', 'Messenger']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' }));
const BODY = id => `<!doctype html><title>${id}</title><body style="margin:0;padding:32px;font:16px system-ui;background:#14141c;color:#eee"><h1>${id}</h1><input id="field" value="">`;

async function start(browser, pins) {
  const init = `if (window === top && !sessionStorage.getItem('qaPins')) { sessionStorage.setItem('qaPins', '1'); localStorage.setItem('wos.skin.layout:ai-apps.pinsSeeded', '["importer","notes","messenger"]'); localStorage.setItem('wos.skin.layout:ai-apps.pins', '${JSON.stringify(pins)}'); }`;
  const b = await boot(browser, { view: 'ai-apps', init });
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  for (const { id } of APPS) await b.context.route(`**/${id}/**`, r => r.fulfill({ contentType: 'text/html', body: BODY(id) }));
  await b.page.reload();
  await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.apps?.('desktop')?.APP?.importer);
  await nap(1200); return b;
}
const open = async (p, id) => { await p.evaluate(id => window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), id); await nap(1200); };
const look = p => p.evaluate(() => {
  const x = window.__wux, at = r => { const n = document.querySelector(`#stage > .wsp[data-aad-role="${r}"]`); if (!n || !n.getClientRects().length) return null;
    const d = x.ws[Number(n.dataset.ws)], w = d && x.wins[d.focus || d.wins[0]], b = n.getBoundingClientRect(); return { id: w ? w.appId || w.app : '', x: Math.round(b.x), w: Math.round(b.width) }; };
  const m = window.WizCore.panes.get(), s = JSON.parse(localStorage.getItem('wos.app-rail.state.v1') || '{}'), hide = document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop .aad-px');
  return { app: at('app'), app2: at('app2'), chat: at('chat'), hide: hide?.getClientRects().length ? hide.getAttribute('aria-label') : null, split: window.WosAppRail.state.split, slots: m.slots.join(), app2Id: m.app2 || null, chats: s.chats || null, lock: s.alock || null };
});
const row = id => `.aad-vtab[data-app="${id}"]`;
const CLOSE = {
  menu: async (p, id) => { await p.locator(row(id)).click({ button: 'right' }); await p.locator('.aad-appmenu [data-act="close"]').click(); },
  '✕': async (p, id) => { await p.locator(row(id)).hover(); await nap(400); await p.locator(row(id) + ' .aad-vtx').click(); },
  middle: async (p, id) => { await p.locator(row(id)).click({ button: 'middle' }); },
  '⌥W': async p => { await p.keyboard.press('Alt+w'); },
  // (hidden by a key, not closed: wizard-ux issue 3319; ⌥W hides an app kept in the Apps column)
  Esc: async p => { await p.keyboard.press('Escape'); },
  '⌥W, kept': async p => { await p.keyboard.press('Alt+w'); },
};
const field = (p, id) => p.frameLocator(`iframe[src*="/${id}/"]`).locator('#field');
// — (or ✕) in the header of the side showing id
const hideSide = (p, id) => p.evaluate(id => { const s = window.WosAppRail.state, side = s.left === id ? 'left' : 'right', x = document.querySelector(`[data-rail-close="${side}"]`); (x || document.querySelector('#stage > .wsp[data-aad-role="app"] .aad-px')).click(); }, id);

(async () => {
  const browser = await chromium.launch(); let b;
  const only = process.env.QA_ONLY || '';
  // [name, second app or AI chats, the app that closes, the ways, prepare]
  const cases = [
    ['left app', 'notes', 'importer', ['menu', '✕', 'middle', '⌥W', 'Esc', '⌥W, kept']],
    ['right app', 'notes', 'notes', ['menu', '✕', 'middle']],
    ['left app, locked', 'notes', 'importer', ['menu'], p => p.evaluate(() => window.WosAppRail.lock('left'))],
    ['right app, sides swapped', 'notes', 'importer', ['menu', 'Esc', '⌥W, kept'], p => p.evaluate(() => window.WosAppRail.swap())],
    ['left app, a third app open', 'notes', 'importer', ['menu'], null, 'messenger'],
    ['app beside AI chats', 'wizard', 'importer', ['menu', '✕', 'Esc', '⌥W, kept']],
  ];
  try {
    for (const [name, second, gone, ways, prepare, third] of cases) {
      if (only && !name.includes(only)) continue;
      const stays = second === 'wizard' ? 'wizard' : gone === 'importer' ? 'notes' : 'importer';
      let want = null;
      for (const how of ['hide', ...ways]) {
        b = await start(browser, ['menu', 'hide', 'Esc', '⌥W, kept'].includes(how) ? ['importer', 'notes'] : ['messenger']); const p = b.page, at = `${name}, ${how}`;
        if (third) await open(p, third);
        await open(p, 'importer'); await p.evaluate(id => window.WosAppRail.openSplit(id), second); await nap(1800);
        if (prepare) { await prepare(p); await nap(400); }
        assert.ok((await look(p)).split, `${at}: split`);
        if (stays !== 'wizard') await field(p, stays).fill('kept');
        const slug = at.replace(/[^a-z✕⌥W]+/gi, '-'), shot = n => p.screenshot({ path: path.join(out, `${slug}-${n}.png`) });
        if (how === 'menu') await shot('split');
        if (how === 'hide') await hideSide(p, gone); else await CLOSE[how](p, gone);
        await nap(1500); await p.mouse.move(800, 500); await nap(400); const now = await look(p);
        if (stays !== 'wizard') {
          assert.equal(now.app?.id, stays, `${at}: ${stays} is the one app ${JSON.stringify(now)}`); assert.ok(now.app.x < 80 && now.app.x + now.app.w === 1440, `${at}: it fills the main area ${JSON.stringify(now.app)}`);
          assert.match(now.hide || '', /^Hide /, `${at}: its header has Hide`); assert.equal(await field(p, stays).inputValue(), 'kept', `${at}: what was typed stays`);
        }
        if (how === 'hide') want = now; else assert.deepEqual(now, want, `${at}: as after Hide`);
        await shot('after');
        if (how !== 'hide') {
          // the split is over for good: the closed app opened again shows alone, no half comes back
          await open(p, 'importer'); await nap(400); const again = await look(p);
          assert.equal(again.split, false, `${at}: no split comes back`); assert.equal(again.app?.id, 'importer'); assert.equal(again.app2, null);
          if (stays !== 'wizard') { await p.locator('#stage > .wsp[data-aad-role="app"] .aad-px').click(); await nap(1000); assert.equal((await look(p)).app, null, `${at}: Hide hides it`); }
        }
        assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
      }
    }
    if (!only || only === 'narrow') {
      // split, then the narrow window (one app at a time): the app in front is closed; wide again, no half is left behind
      b = await start(browser, ['importer', 'notes']); const p = b.page; await open(p, 'importer'); await p.evaluate(() => window.WosAppRail.openSplit('notes')); await nap(1800);
      await p.setViewportSize({ width: 900, height: 800 }); await nap(1200); await p.screenshot({ path: path.join(out, 'narrow-before.png') });
      await p.evaluate(() => window.__wux.ws.findIndex(d => d.wins.some(w => window.__wux.wins[w]?.appId === 'importer'))).then(i => p.evaluate(i => window.__wux.closeDesktop(i), i));
      await nap(1200); await p.screenshot({ path: path.join(out, 'narrow-after.png') });
      await p.setViewportSize({ width: 1440, height: 900 }); await nap(1500); const l = await look(p); await p.screenshot({ path: path.join(out, 'narrow-wide-again.png') });
      assert.equal(l.app2, null, `narrow: no half app ${JSON.stringify(l)}`); assert.equal(l.app2Id, null); assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS narrow');
    }
    console.log('ok', out);
  } catch (e) { await b?.page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error(e); process.exitCode = 1; }
  finally { await browser.close(); }
})();
