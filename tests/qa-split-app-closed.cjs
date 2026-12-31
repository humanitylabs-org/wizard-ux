'use strict';
// wizard-ux issue 3311: closing an app of a desktop split for good leaves the other side alone, as — (Hide) on the closed
// side does: it fills the main area and its header has its Hide. Before, the other app stayed beside the chat list with
// no button to hide it. Every way to close (the right-click menu, the column's ✕, a middle click, ⌥W), either app, the
// sides swapped, a third app open, AI chats as a side; what was typed in the app that stays is kept; the narrow window.
// Hidden by a key (Esc, ⌥W on an app kept in the column) ends the same way (wizard-ux issue 3319).
// Home (⌥H, ⌥`) puts both sides away and brings the split back as it was (wizard-ux issue 3323); an app hidden in the
// narrow window leaves no half behind once wide again (issue 3327). A look at AI Chats or Home
// from the narrow window's bar keeps the split (issue 3332). QA_ONLY=home, narrow or look runs those alone.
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
    if (!only || only === 'narrow') {
      // hidden, or Home, in the narrow window: wide again, the other app is not left in half a window
      for (const key of ['Alt+w', 'Escape', 'Alt+h']) {
        b = await start(browser, ['importer', 'notes']); const p = b.page, at = `narrow, ${key}`; await open(p, 'importer'); await p.evaluate(() => window.WosAppRail.openSplit('notes')); await nap(1800);
        await p.setViewportSize({ width: 900, height: 800 }); await nap(1200); assert.equal((await look(p)).app?.id, 'importer', at);
        await p.keyboard.press(key); await nap(1200); await p.screenshot({ path: path.join(out, `narrow-${key}-hidden.png`) });
        await p.setViewportSize({ width: 1440, height: 900 }); await nap(1500); const l = await look(p); await p.screenshot({ path: path.join(out, `narrow-${key}-wide-again.png`) });
        assert.equal(l.app2, null, `${at}: no half app ${JSON.stringify(l)}`); assert.equal(l.app, null, `${at}: the hidden app stays hidden`);
        if (key === 'Alt+h') { await p.keyboard.press(key); await nap(1800); const back = await look(p); assert.deepEqual([back.app?.id, back.app2?.id, back.split], ['importer', 'notes', true], `${at}: back as it was`); }
        assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
      }
    }
    if (!only || only === 'look') {
      // wizard-ux issue 3332: narrow, a look at AI Chats or Home in the bottom bar, the app again, wide: the split as it was
      const tile = sec => p => p.locator(`.aad-vt [data-sec="${sec}"]`).click(), wide = async p => { await p.setViewportSize({ width: 1440, height: 900 }); await nap(1500); };
      const imp = p => open(p, 'importer'), swapLock = p => p.evaluate(() => { window.WosAppRail.swap(); window.WosAppRail.lock('left'); });
      for (const [name, second, sec, prepare, order] of [
        ['AI Chats', 'notes', 'chats', null, 'app first'], ['Home', 'notes', 'home', null, 'app first'],
        ['AI Chats, by the Apps tile', 'notes', 'chats', null, 'tile'], ['AI Chats, a reload there', 'notes', 'chats', null, 'reload'],
        ['Home, swapped and locked', 'notes', 'home', swapLock, 'app first'], ['AI Chats on a side', 'wizard', 'chats', null, 'app first'],
        ['AI Chats, wide first', 'notes', 'chats', null, 'wide first'], ['Home, wide first', 'notes', 'home', null, 'wide first'],
        ['AI Chats on a side, wide first', 'wizard', 'home', null, 'wide first'],
        ['wide, then another app', 'notes', 'chats', null, 'other'], ['second app closed there', 'notes', 'chats', null, 'closed'],
        ['looked, then hidden', 'notes', 'chats', null, 'hidden'],
        ['back, then closed', 'notes', 'chats', null, 'back closed'], ['AI Chats on a side, back, then closed', 'wizard', 'chats', null, 'back closed'],
      ]) {
        b = await start(browser, ['importer', 'notes']); const p = b.page, at = `look, ${name}`, slug = name.replace(/[^a-z]+/gi, '-'), shot = n => p.screenshot({ path: path.join(out, `look-${slug}-${n}.png`) });
        await imp(p); await p.evaluate(id => window.WosAppRail.openSplit(id), second); await nap(1800); if (prepare) { await prepare(p); await nap(500); }
        if (order !== 'reload') await field(p, 'importer').fill('kept');
        const before = await look(p); assert.ok(before.split, `${at}: split`); await shot('before');
        await p.setViewportSize({ width: 900, height: 800 }); await nap(1200); await tile(sec)(p); await nap(1500); await shot('looking');
        let l = await look(p); assert.deepEqual([l.app, l.app2, l.split], [null, null, false], `${at}: the app is away ${JSON.stringify(l)}`);
        if (order === 'reload') { await p.reload(); await p.waitForFunction(() => window.__wux && window.WizCore?.apps?.('desktop')?.APP?.importer); await nap(2500); }
        if (order === 'wide first' || order === 'other') { await wide(p); await nap(2000); l = await look(p); await shot('wide-looking'); assert.deepEqual([l.app, l.app2, l.split], [null, null, false], `${at}: no app in half a window ${JSON.stringify(l)}`); }
        if (order === 'closed') { await p.evaluate(() => { const x = window.__wux; x.closeDesktop(x.ws.findIndex(d => d.wins.some(w => x.wins[w]?.appId === 'notes'))); }); await nap(800); }
        if (order === 'other') await open(p, 'messenger'); else if (order === 'tile') { await tile('apps')(p); await nap(1200); } else await imp(p);
        if (order === 'hidden') { await p.keyboard.press('Escape'); await nap(1000); await imp(p); }
        if (order === 'back closed') {
          // (closed for good while still narrow: wide again, no half is left and it opens alone)
          await p.evaluate(() => { const x = window.__wux; x.closeDesktop(x.ws.findIndex(d => d.wins.some(w => x.wins[w]?.appId === 'importer'))); }); await nap(1000);
          await wide(p); l = await look(p); await shot('closed-wide'); assert.deepEqual([l.app, l.app2, l.app2Id, l.chats, l.split], [null, null, null, null, false], `${at}: no half left ${JSON.stringify(l)}`); await imp(p);
        }
        if (!['wide first', 'other'].includes(order)) await wide(p);
        await p.mouse.move(800, 500); await nap(500); l = await look(p); await shot('after');
        if (['other', 'closed', 'hidden', 'back closed'].includes(order)) assert.deepEqual([l.app?.id, l.app2, l.split], [order === 'other' ? 'messenger' : 'importer', null, false], `${at}: alone ${JSON.stringify(l)}`);
        else { assert.deepEqual(l, before, `${at}: the split as it was`); if (order !== 'reload') assert.equal(await field(p, 'importer').inputValue(), 'kept', at); }
        assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
      }
    }
    if (!only || only === 'home') {
      // [name, the other side, prepare, the key]
      const rail = fn => p => p.evaluate(fn);
      for (const [name, second, prepare, key] of [
        ['two apps', 'notes', null, 'Alt+h'], ['two apps, ⌥`', 'notes', null, 'Alt+Backquote'],
        ['two apps swapped and locked', 'notes', rail(() => { window.WosAppRail.swap(); window.WosAppRail.lock('left'); }), 'Alt+h'],
        ['AI chats on the right', 'wizard', null, 'Alt+h'], ['AI chats swapped to the left', 'wizard', rail(() => { window.WosAppRail.swap(); }), 'Alt+h'],
      ]) {
        b = await start(browser, ['importer', 'notes']); const p = b.page, at = `home, ${name}`, slug = name.replace(/[^a-z]+/gi, '-');
        await open(p, 'importer'); await p.evaluate(id => window.WosAppRail.openSplit(id), second); await nap(1800); if (prepare) { await prepare(p); await nap(500); }
        for (const id of ['importer', second]) if (id !== 'wizard') await field(p, id).fill('kept ' + id);
        const before = await look(p); assert.ok(before.split, `${at}: split`); await p.screenshot({ path: path.join(out, `home-${slug}-before.png`) });
        // (4 s away: AI chats' side was forgotten after 2.5)
        await p.keyboard.press(key); await nap(4000); const home = await look(p); await p.screenshot({ path: path.join(out, `home-${slug}-home.png`) });
        assert.deepEqual([home.app, home.app2, home.chat, home.split], [null, null, null, false], `${at}: everything away ${JSON.stringify(home)}`);
        assert.equal(await p.locator('.aad-vt').isVisible(), false, `${at}: the Apps column too`);
        await p.keyboard.press(key); await nap(1800); await p.screenshot({ path: path.join(out, `home-${slug}-again.png`) });
        assert.deepEqual(await look(p), before, `${at}: back as it was`);
        for (const id of ['importer', second]) if (id !== 'wizard') assert.equal(await field(p, id).inputValue(), 'kept ' + id, `${at}: what was typed in ${id} stays`);
        assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
      }
      // another app opened from Home shows alone; the second app closed while at Home: the first comes back alone
      b = await start(browser, ['importer', 'notes']); const p = b.page; await open(p, 'importer'); await p.evaluate(() => window.WosAppRail.openSplit('notes')); await nap(1800);
      await p.keyboard.press('Alt+h'); await nap(1200); await open(p, 'messenger'); let l = await look(p);
      assert.deepEqual([l.app?.id, l.app2, l.split], ['messenger', null, false], 'home, then another app: alone');
      await p.evaluate(() => { window.WosAppRail.openSplit('notes'); }); await nap(1800); await p.keyboard.press('Alt+h'); await nap(1200);
      await p.evaluate(() => { const x = window.__wux; x.closeDesktop(x.ws.findIndex(d => d.wins.some(w => x.wins[w]?.appId === 'notes'))); }); await nap(800);
      await p.keyboard.press('Alt+h'); await nap(1800); l = await look(p);
      assert.deepEqual([l.app?.id, l.app2, l.app2Id, l.split], ['messenger', null, null, false], 'home, the second app closed there: the first alone'); assert.match(l.hide || '', /^Hide /);
      assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS home, other apps');
    }
    console.log('ok', out);
  } catch (e) { await b?.page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error(e); process.exitCode = 1; }
  finally { await browser.close(); }
})();
