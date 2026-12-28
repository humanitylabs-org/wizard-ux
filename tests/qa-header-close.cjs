'use strict';
// wizard-ux issue 3307 (switch wizard/header-close): the AI apps desktop's app header has a × (Close) right of the —
// (Hide). — hides the app and it keeps running; × does what Close in the app's right-click menu does: the app closes,
// its open dot clears, a pin stays (in Split View the other side then stays alone, as after —). Switch off: only —, as before. Wide (1440) and narrow (900) window, alone and in
// Split View, by mouse and keyboard; the phone never gets it. Synthetic box (tests/qa-desktop-boot.cjs), Importer.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-header-close.cjs   (QA_SKINS=nebula,sepia,...)
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out, origin } = require('./qa-desktop-boot.cjs');
const APPS = [['importer', 'Importer'], ['notes', 'Notes'], ['messenger', 'Messenger']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' }));
const SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const HEAD = '#stage > .wsp[data-aad-role="app"] > .aad-ptop';

async function start(browser, { on, width, height, skin = 'nebula', pinned = true }) {
  const init = `if (window === top && !sessionStorage.getItem('qaPins')) { sessionStorage.setItem('qaPins', '1'); localStorage.setItem('wos.skin', '${skin}'); localStorage.setItem('wos.skin.layout:ai-apps.pinsSeeded', '["importer","notes","messenger"]'); localStorage.setItem('wos.skin.layout:ai-apps.pins', '${JSON.stringify(pinned ? ['importer', 'notes'] : ['notes'])}'); }`;
  const b = await boot(browser, { view: 'ai-apps', width, height, init, more: on ? { 'wizard/header-close': true } : {} });
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/importer/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Importer</title><body style="margin:0;padding:32px;font:16px system-ui;background:#14141c;color:#eee"><h1>Importer</h1><input id="field" value="">' }));
  await b.page.reload();
  await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.apps?.('desktop')?.APP?.importer);
  await nap(1200);
  return b;
}
const open = async (p, id) => { await p.evaluate(id => window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), id); await nap(1300); };
// the header's buttons on screen, left to right
const buttons = p => p.evaluate(h => [...document.querySelectorAll(h + ' button')].filter(b => b.getClientRects().length && b.getBoundingClientRect().width).map(b => {
  const r = b.getBoundingClientRect(); return { cls: b.className, label: b.getAttribute('aria-label'), title: b.title, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), tab: b.tabIndex };
}).sort((a, b) => a.x - b.x), HEAD);
// what is on screen and open, for comparing × with the sidebar's Close
const look = p => p.evaluate(() => {
  const x = window.__wux, de = document.documentElement, idOf = n => { const d = n && x.ws[Number(n.dataset.ws)], w = d && x.wins[d.focus || d.wins[0]]; return w ? w.appId || w.app : null; };
  const row = document.querySelector('.aad-vtab[data-app="importer"]');
  return { open: Object.values(x.wins).map(w => w.appId || w.app).sort(), row: row ? { run: row.classList.contains('is-run'), pinned: row.classList.contains('is-pinned'), label: row.getAttribute('aria-label') } : null,
    app: idOf(document.querySelector('#stage > .wsp[data-aad-role="app"]')), app2: idOf(document.querySelector('#stage > .wsp[data-aad-role="app2"]')),
    split: !!de.dataset.aadSplit, chat: !!de.dataset.aadChat, one: de.dataset.aadOne || '', rail: window.WosAppRail?.state?.split || false, home: x.home ?? null, pins: localStorage.getItem('wos.skin.layout:ai-apps.pins') };
});
async function menuClose(p) {
  await p.evaluate(() => { const b = document.querySelector('.aad-vtab[data-app="importer"]'); const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 8, clientY: r.y + 8 })); });
  await p.locator('.aad-appmenu [data-act="close"]').click(); await nap(1300);
}
const X = `${HEAD} .aad-pclose`, HIDE = `${HEAD} .aad-px`;
const arrange = {
  alone: async p => { await open(p, 'importer'); },
  'split with Notes': async p => { await open(p, 'importer'); await p.evaluate(() => window.WosAppRail.openSplit('notes')); await nap(1800); },
  'split with AI Chats': async p => { await open(p, 'importer'); await p.evaluate(() => window.WosAppRail.openSplit('wizard')); await nap(1800); },
};

(async () => {
  const browser = await chromium.launch(); let b;
  try {
    for (const [width, height] of [[1440, 900], [900, 800]]) for (const skin of SKINS) {
      const at = `${skin} ${width}`, shot = n => b.page.screenshot({ path: path.join(out, `${skin}-${width}-${n}.png`) });
      // off: only —
      b = await start(browser, { on: false, width, height, skin }); await open(b.page, 'importer');
      const off = await buttons(b.page); assert.match(off.at(-1).cls, /aad-px/, `${at} off: — is last`); assert.ok(!off.some(x => /aad-pclose/.test(x.cls)), `${at} off: no ×`);
      await shot('off');
      // flipped on without a reload: × right of —, same size and row, its own words; — as it was
      await b.page.evaluate(() => document.documentElement.setAttribute('data-tweaks', (document.documentElement.dataset.tweaks || '') + ' wizard/header-close')); await nap(300);
      assert.match((await buttons(b.page)).at(-1).cls, /aad-pclose/, `${at}: flipped on at once`);
      await b.context.close();

      b = await start(browser, { on: true, width, height, skin }); let p = b.page; await open(p, 'importer');
      const on = await buttons(p), [hide, x] = on.slice(-2);
      assert.match(hide.cls, /aad-px/); assert.match(x.cls, /aad-pclose/);
      assert.deepEqual([x.y, x.w, x.h], [hide.y, hide.w, hide.h], `${at}: same size and row`);
      assert.ok(x.x - (hide.x + hide.w) >= 0 && x.x - (hide.x + hide.w) <= 10, `${at}: right beside — ${JSON.stringify([hide, x])}`);
      assert.ok(x.x + x.w <= width, `${at}: on screen`);
      assert.deepEqual([hide.label, hide.title], [off.at(-1).label, off.at(-1).title], `${at}: — keeps its words`);
      assert.match(x.label, /^Close Importer/); assert.match(x.title, /^Close Importer/); assert.equal(x.tab, 0);
      await p.locator(X).hover(); await nap(300); await shot('on');
      // —: hidden, still running, what was typed stays
      const field = p.frameLocator('iframe[src*="/importer/"]').locator('#field'); await field.fill('kept');
      await p.locator(HIDE).click(); await nap(1200);
      let l = await look(p); assert.ok(l.open.includes('importer') && !l.app, `${at}: — hides, keeps it open ${JSON.stringify(l)}`); if (l.row) assert.ok(l.row.run, `${at}: the dot stays after —`);
      await open(p, 'importer'); assert.equal(await field.inputValue(), 'kept');
      // ×, by keyboard: Tab from — reaches it, with a ring; Enter closes
      await p.locator(HIDE).focus(); await p.keyboard.press('Tab');
      const ring = await p.evaluate(() => { const a = document.activeElement, s = getComputedStyle(a); return { cls: a.className, outline: s.outlineStyle, w: parseFloat(s.outlineWidth) }; });
      assert.match(ring.cls, /aad-pclose/, `${at}: Tab from — lands on ×`); assert.ok(ring.outline !== 'none' && ring.w >= 2, `${at}: focus ring ${JSON.stringify(ring)}`);
      await shot('focus'); await p.keyboard.press('Enter'); await nap(1300);
      l = await look(p); assert.ok(!l.open.includes('importer'), `${at}: Enter on × closes it`);
      assert.ok(JSON.parse(l.pins).includes('importer'), `${at}: still pinned`); if (l.row) assert.ok(!l.row.run && l.row.pinned, `${at}: dot gone, pin kept ${JSON.stringify(l.row)}`);
      await shot('closed');
      await open(p, 'importer'); assert.equal(await field.inputValue(), '', `${at}: opens fresh after ×`);
      assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
    }
    // alone, × leaves exactly what the sidebar's Close leaves, pinned or not; in Split View it leaves what — leaves (the
    // other side alone), with the app closed
    for (const [width, height] of [[1440, 900], [900, 800]]) for (const pinned of [true, false]) for (const [name, go] of Object.entries(arrange)) {
      const split = name !== 'alone'; if (width < 1100 && split) continue; // (one app at a time there)
      const seen = [];
      for (const how of [split ? 'hide' : 'menu', 'x']) {
        b = await start(browser, { on: true, width, height, pinned }); await go(b.page);
        const before = await look(b.page); assert.equal(before.app, 'importer', `${name}: Importer is the app panel ${JSON.stringify(before)}`);
        if (before.row) assert.equal(before.row.pinned, pinned, 'the fixture pins as asked');
        if (split) assert.ok(before.rail, `${name}: really split`);
        if (how === 'menu') await menuClose(b.page); else { await b.page.locator(how === 'x' ? X : HIDE).click(); await nap(1300); }
        const l = await look(b.page); if (how === 'hide') { assert.ok(l.open.includes('importer'), 'Hide keeps it running'); l.open = l.open.filter(x => x !== 'importer'); }
        if (split) delete l.row; seen.push(l);
        await b.page.screenshot({ path: path.join(out, `same-${width}-${pinned ? 'pinned' : 'unpinned'}-${name.replaceAll(' ', '-')}-${how}.png`) });
        assert.deepEqual(b.entry.errors, []); await b.context.close();
      }
      assert.deepEqual(seen[1], seen[0], `${width} ${name}: what × leaves`); assert.ok(!seen[1].open.includes('importer'));
      console.log('PASS × leaves', width, pinned ? 'pinned' : 'unpinned', name, JSON.stringify(seen[1]));
    }
    // the phone, switch on: an app open, no ×
    b = await boot(browser, { view: 'ai-apps', width: 390, height: 844, more: { 'wizard/header-close': true } });
    await b.page.evaluate(() => { localStorage.setItem('wos.shell', 'phone'); localStorage.setItem('wux.shell', 'phone'); });
    await b.page.goto(origin + '/wizard-os-home/index.html'); await b.page.waitForFunction(() => window.__wos && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await nap(1000); await b.page.evaluate(() => window.__wos.openApp?.(window.WizCore.apps('phone').APP.notes)); await nap(1500);
    const ph = await b.page.evaluate(() => ({ shell: document.documentElement.dataset.shell, tweaks: document.documentElement.dataset.tweaks, x: document.querySelectorAll('.aad-pclose').length }));
    await b.page.screenshot({ path: path.join(out, 'phone.png') });
    assert.equal(ph.shell, 'phone'); assert.match(ph.tweaks, /wizard\/header-close/); assert.equal(ph.x, 0, 'the phone has no ×'); await b.context.close(); console.log('PASS phone');
    console.log('ok', out, origin);
  } catch (e) { await b?.page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error(e); process.exitCode = 1; }
  finally { await browser.close(); }
})();
