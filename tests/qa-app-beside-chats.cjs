'use strict';
// wizard-ux issue 3341 (switch wizard/apps-beside-chats, off by default): a click on an app in the Apps sidebar while AI
// Chats is the one thing showing keeps AI Chats on the left, its open chat (or New chat) and draft as they were, and
// opens the app on the right; opened for the first time or already open. Once split, the next app replaces the right
// side. As before: explicit Full screen, a locked side, an app to another app, the narrow window, the switch off.
// Synthetic box (tests/qa-desktop-boot.cjs). QA_ONLY=<part of a case name> runs those alone.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-app-beside-chats.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const ID = 'wizard/apps-beside-chats';
const APPS = [['wizard-mail', 'Mail'], ['notes', 'Notes'], ['messenger', 'Messages']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' }));
const BODY = name => `<!doctype html><title>${name}</title><body style="margin:0;padding:32px;font:16px system-ui;background:#14141c;color:#eee"><h1>${name}</h1><input id="field" value="">`;

async function start(browser, { on = true, width = 1440, height = 900 } = {}) {
  const ids = APPS.map(a => a.id);
  const init = `if (window === top && !sessionStorage.getItem('qaPins')) { sessionStorage.setItem('qaPins', '1'); localStorage.setItem('wos.skin.layout:ai-apps.pinsSeeded', '${JSON.stringify(ids)}'); localStorage.setItem('wos.skin.layout:ai-apps.pins', '${JSON.stringify(ids)}'); }`;
  const b = await boot(browser, { view: 'ai-apps', init, width, height, more: on ? { [ID]: true } : {} });
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  for (const { id, name } of APPS) await b.context.route(`**/${id}/**`, r => r.fulfill({ contentType: 'text/html', body: BODY(name) }));
  await b.page.reload();
  await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.apps?.('desktop')?.APP?.['wizard-mail']);
  await nap(1200); return b;
}
const row = id => `.aad-vt [data-app="${id}"]`;
const click = async (p, id) => { await p.locator(row(id)).first().click(); await nap(1500); };
// what is really on screen: each app's frame and the chat's message box, by their place
const look = p => p.evaluate(() => {
  const box = n => { const r = n?.getBoundingClientRect(); return r && r.width > 40 && r.height > 20 && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' ? { x: Math.round(r.x), w: Math.round(r.width) } : null; };
  const hit = n => { const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height / 2, 200)); return !!t && (n === t || n.contains(t)); };
  const apps = {}; for (const f of document.querySelectorAll('#stage iframe[data-own-app]')) if (box(f) && hit(f)) apps[f.dataset.ownApp] = box(f);
  const form = n => n.closest('[data-chform]') || n, t = [...document.querySelectorAll('#stage textarea')].find(n => box(form(n)) && hit(form(n))), s = window.WosAppRail.state;
  return { apps, chat: t ? { ...box(form(t)), value: t.value } : null, title: [...document.querySelectorAll('.aad-ctop')].find(n => box(n))?.innerText.trim() || '', split: !!s?.split, left: s?.left || null, right: s?.right || null, lock: s?.lock || null, focus: document.activeElement?.dataset?.ownApp || document.activeElement?.tagName };
});
const thread = async p => { await p.evaluate(() => window.__wux.openThread('qa-1')); await nap(1000); };
const draft = async (p, words) => { const t = p.locator('#stage textarea:visible').first(); await t.fill(words); await nap(400); };
const beside = (s, id, words, at) => {
  assert.deepEqual([s.split, s.left, s.right], [true, 'wizard', id], `${at}: AI Chats left, ${id} right ${JSON.stringify(s)}`);
  assert.deepEqual(Object.keys(s.apps), [id], `${at}: one app on screen`); assert.ok(s.chat, `${at}: the chat is on screen`);
  assert.ok(s.chat.x + s.chat.w <= s.apps[id].x && s.apps[id].x + s.apps[id].w === 1440, `${at}: side by side ${JSON.stringify(s)}`);
  assert.equal(s.chat.value, words, `${at}: the draft`);
};
const alone = (s, id, at) => { assert.deepEqual([s.split, Object.keys(s.apps), s.chat], [false, [id], null], `${at}: ${id} alone ${JSON.stringify(s)}`); };

const CASES = {
  'open chat, first open': async (p, shot) => {
    await thread(p); await draft(p, 'half a thought'); await shot('before'); await click(p, 'wizard-mail'); let s = await look(p); await shot('after');
    beside(s, 'wizard-mail', 'half a thought', 'first open'); assert.equal(s.focus, 'wizard-mail', 'the app has the keyboard, as before');
    assert.ok(await p.getByText('Ask about Launch checklist').first().isVisible(), 'the same chat');
    await click(p, 'notes'); beside(await look(p), 'notes', 'half a thought', 'the next app replaces the right side');
    await click(p, 'wizard-mail'); beside(await look(p), 'wizard-mail', 'half a thought', 'and back');
    await p.reload(); await nap(4000); s = await look(p); assert.deepEqual([s.left, s.right], ['wizard', 'wizard-mail'], 'a reload keeps the split');
  },
  'new chat, first open': async (p, shot) => {
    await draft(p, 'a new idea'); await click(p, 'notes'); await shot('after'); beside(await look(p), 'notes', 'a new idea', 'New chat');
  },
  'already open in the background': async (p, shot) => {
    await click(p, 'wizard-mail'); await p.frameLocator('iframe[data-own-app="wizard-mail"]').locator('#field').fill('kept');
    await p.locator('.aad-ptop .aad-px').click(); await nap(1200); await thread(p); await draft(p, 'words');
    assert.deepEqual((await look(p)).apps, {}, 'AI Chats alone'); await click(p, 'wizard-mail'); await shot('after');
    beside(await look(p), 'wizard-mail', 'words', 'open in the background');
    assert.equal(await p.frameLocator('iframe[data-own-app="wizard-mail"]').locator('#field').inputValue(), 'kept', 'the app was not opened again');
  },
  'by keyboard': async p => {
    await thread(p); await p.locator(row('notes')).focus(); await p.keyboard.press('Enter'); await nap(1500); beside(await look(p), 'notes', '', 'Enter on the row');
    await p.locator('.aad-ptop .aad-px').click(); await nap(1200); await p.keyboard.press('Alt+1'); await nap(1500); beside(await look(p), 'wizard-mail', '', '⌥1');
  },
  'the + Add an app sheet': async (p, shot) => {
    await p.evaluate(() => { localStorage.setItem('wos.skin.layout:ai-apps.pins', '["messenger"]'); }); await p.reload(); await nap(3500);
    await thread(p); await draft(p, 'words'); assert.equal(await p.locator(row('notes')).count(), 0, 'Notes is not in the column');
    await p.locator('.aad-vt .aad-vall').click(); await nap(700); await shot('sheet');
    await p.locator('.vc-sheet').getByText('Notes', { exact: true }).first().click(); await nap(1800); await shot('after');
    beside(await look(p), 'notes', 'words', 'picked in the + sheet');
  },
  'app to app': async p => {
    await thread(p); await p.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['wizard-mail'])); await nap(1500);
    alone(await look(p), 'wizard-mail', 'opened another way'); await click(p, 'notes'); alone(await look(p), 'notes', 'AI Chats not showing');
    await click(p, 'wizard'); await click(p, 'notes'); assert.equal((await look(p)).split, true, 'from AI Chats again');
  },
  'full screen': async p => {
    await thread(p); await click(p, 'wizard-mail'); await p.locator('#stage textarea:visible').first().click(); await nap(500);
    await p.locator('.aad-mode[data-mode="full"]').first().click(); await nap(1200); let s = await look(p);
    assert.deepEqual([s.split, Object.keys(s.apps)], [false, []], `AI Chats full screen ${JSON.stringify(s)}`);
    await click(p, 'notes'); alone(await look(p), 'notes', 'an explicit Full screen stays full');
    await click(p, 'wizard'); await click(p, 'notes'); assert.equal((await look(p)).split, true, 'that Full screen is over once an app replaced AI Chats');
  },
  'locks and placement': async p => {
    await thread(p); await click(p, 'wizard-mail'); await p.evaluate(() => window.WosAppRail.lock('right')); await click(p, 'notes');
    let s = await look(p); assert.deepEqual([s.left, s.right, s.lock], ['notes', 'wizard-mail', 'right'], 'Lock right: the click goes left');
    await click(p, 'wizard'); s = await look(p); assert.deepEqual([s.left, s.right, s.lock], ['wizard', 'wizard-mail', 'right']);
    await p.evaluate(() => { window.WosAppRail.lock('right'); window.WosAppRail.swap(); }); await nap(800); await click(p, 'notes');
    s = await look(p); assert.deepEqual([s.left, s.right], ['wizard-mail', 'notes'], 'sides swapped: the click still goes right, as before');
  },
  'right-click Open': async p => {
    await thread(p); await p.locator(row('notes')).click({ button: 'right' }); await p.locator('.aad-appmenu [data-act="open"]').click(); await nap(1500); alone(await look(p), 'notes', 'Open in the menu');
  },
};
(async () => {
  const browser = await chromium.launch(), only = process.env.QA_ONLY || ''; let b;
  const run = async (name, opts, fn) => {
    if (only && !name.includes(only)) return;
    b = await start(browser, opts); const shot = n => b.page.screenshot({ path: path.join(out, `${name.replace(/[^a-z0-9]+/gi, '-')}-${n}.png`) });
    try { await fn(b.page, shot); assert.deepEqual(b.entry.errors, []); } catch (e) { await shot('FAIL').catch(() => {}); e.message = `${name}: ${e.message}`; throw e; }
    await b.context.close(); console.log('PASS', name);
  };
  try {
    for (const [name, fn] of Object.entries(CASES)) await run(name, {}, fn);
    await run('window 1100', { width: 1100 }, async (p, shot) => { await thread(p); await click(p, 'notes'); await shot('after'); const s = await look(p); assert.equal(s.split, true); assert.ok(s.chat.w > 150 && s.apps.notes.w >= 360, JSON.stringify(s)); });
    await run('narrow window', { width: 900, height: 800 }, async (p, shot) => {
      await thread(p); await draft(p, 'words'); await p.getByText('Messages', { exact: true }).last().click(); await nap(1500); await shot('after'); const s = await look(p);
      assert.deepEqual([s.split, Object.keys(s.apps), s.chat], [false, ['messenger'], null], `one thing at a time ${JSON.stringify(s)}`);
      await p.setViewportSize({ width: 1440, height: 900 }); await nap(1500); alone(await look(p), 'messenger', 'wide again');
    });
    await run('switch off', { on: false }, async (p, shot) => { await thread(p); await draft(p, 'words'); await click(p, 'wizard-mail'); await shot('after'); alone(await look(p), 'wizard-mail', 'off: as today'); await click(p, 'wizard'); assert.equal((await look(p)).chat?.value, 'words'); });
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
