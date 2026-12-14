'use strict';
// An agent-built app's preview opens beside its chat (humanitylabs-org/wizard-ux#2906) in a real browser, on a
// synthetic box (no owner reads or writes reach a real one): chat qa-1 carries a build link for Galaxy Calc and the
// App Manager runs it as this chat's preview. Wide AI apps desktop (1440x900): the automatic open and the row's Open put
// the preview on the right with AI Chats (the chat still open) on the left; Open again while it is the right side only
// reloads it. Narrow window (900 px, the view's app bar) and the classic desktop: it opens as before (?open=<id>).
// Screenshots in QA_OUT. Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-preview-split.cjs  (QA_WEB=<web>)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const path = require('node:path');
const ID = 'galaxy-calc', SHA = 'cd'.repeat(32), now = Date.now();
const LINK = `/wizard-os-home/?view=install&build=${ID}&sha256=${SHA}`;
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: ID, name: 'Galaxy Calc', url: '/' + ID + '/', source: 'apps.json' }];
const shot = (page, name) => page.screenshot({ path: path.join(out, 'preview-split-' + name + '.png') });
async function start(browser, { view = 'ai-apps', width = 1440, marked = false } = {}) {
  const b = await boot(browser, { view, width, init: marked ? `localStorage.setItem('wz.preview-opened:${SHA}', '1')` : null });
  b.loads = 0;
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/wizard-os-home/store-install/_previews', r => r.fulfill({ json: { previews: { [ID]: { session: 'qa-1', sha256: SHA } } } }));
  await b.context.route(`**/${ID}/**`, r => { if (r.request().resourceType() === 'document') b.loads++; return r.fulfill({ body: '<!doctype html><title>Galaxy Calc</title><body style="margin:0;font:15px system-ui;background:#fff3d6"><h3>Galaxy Calc</h3></body>', contentType: 'text/html' }); });
  await b.context.route(u => u.pathname === '/wizard/hermes/api/sessions/qa-1/messages', r => r.fulfill({ json: { messages: [{ role: 'user', content: 'Build me a calculator', timestamp: now / 1000 - 600 }, { role: 'assistant', content: `Galaxy Calc is ready.\n\n${LINK}\nTry it beside this chat.`, timestamp: now / 1000 - 590 }] } }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(id => window.WizCore?.apps?.('desktop')?.APP?.[id] && window.WizCore.appPreviews()[id], ID, { timeout: 15000 });
  await nap(1200);
  return b;
}
const look = page => page.evaluate(id => {
  const st = window.WosAppRail?.state || null, f = [...document.querySelectorAll('iframe')].filter(n => (n.getAttribute('src') || '').includes('/' + id + '/') && n.getClientRects().length);
  const box = f[0]?.getBoundingClientRect(), side = document.querySelector('.aad-side');
  const sb = side && side.getClientRects().length ? side.getBoundingClientRect() : null;
  return { state: st, frame: box ? { x: Math.round(box.x), w: Math.round(box.width) } : null, side: sb ? { x: Math.round(sb.x), w: Math.round(sb.width) } : null,
    chat: !!document.querySelector('[data-pv-bar]')?.getClientRects().length, search: location.search, wins: Object.values(window.__wux.wins).filter(w => w.appId === id).length };
}, ID);
async function openChat(page) { await page.evaluate(() => window.WizCore.deeplink.route(location.pathname + '?session=qa-1')); }
async function wide(browser, r) {
  const b = await start(browser), { page } = b;
  await openChat(page);
  await page.waitForFunction(id => [...document.querySelectorAll('iframe')].some(n => (n.getAttribute('src') || '').includes('/' + id + '/') && n.getClientRects().length), ID, { timeout: 20000 });
  await nap(2000);
  let a = await look(page); r.auto = a; await shot(page, 'wide-auto');
  assert.ok(a.state?.split && a.state.left === 'wizard' && a.state.right === ID, 'automatic open: AI Chats left, the preview right: ' + JSON.stringify(a));
  assert.ok(a.side && a.frame && a.frame.x > a.side.x && a.chat, 'the chat stays on screen beside the preview: ' + JSON.stringify(a));
  // Open again while it is the right side: only a reload, nothing moves
  const before = b.loads;
  await page.locator(`[data-pv-open]`).first().click(); await nap(2500);
  a = await look(page); r.again = { ...a, loads: b.loads - before };
  assert.ok(a.state?.left === 'wizard' && a.state.right === ID && a.chat, 'Open again: the same split: ' + JSON.stringify(a));
  assert.ok(b.loads - before >= 1, 'Open again reloads the preview');
  assert.equal(a.wins, 1, 'one window for the preview');
  // Notes on the right instead (a click in the Apps column), then the row's Open: the preview replaces it on the right
  await page.evaluate(() => window.WosAppRail.pick('notes')); await nap(1800);
  a = await look(page); assert.ok(a.state?.left === 'wizard' && a.state.right === 'notes', 'Notes on the right: ' + JSON.stringify(a));
  await page.locator(`[data-pv-open]`).first().click(); await nap(2500);
  a = await look(page); r.replace = a;
  assert.ok(a.state?.split && a.state.left === 'wizard' && a.state.right === ID && a.side && a.frame?.x > a.side.x, 'the row\'s Open: the preview back on the right: ' + JSON.stringify(a));
  r.errors = b.entry.errors; await b.context.close();
  // AI Chats alone, the preview already opened once on this device (no automatic open): the row's Open
  const c = await start(browser, { marked: true });
  await openChat(c.page); await c.page.locator(`[data-pv-open]`).first().waitFor({ timeout: 20000 }); await nap(1500);
  a = await look(c.page); assert.ok(!a.state?.split && !a.frame, 'AI Chats alone, no automatic open: ' + JSON.stringify(a));
  await c.page.locator(`[data-pv-open]`).first().click(); await nap(2500);
  a = await look(c.page); r.open = a; await shot(c.page, 'wide-open');
  assert.ok(a.state?.split && a.state.left === 'wizard' && a.state.right === ID && a.side && a.frame?.x > a.side.x, 'the row\'s Open: AI Chats left, the preview right: ' + JSON.stringify(a));
  r.errors.push(...c.entry.errors); await c.context.close();
}
async function narrow(browser, r, view, width, classic = false) {
  const b = await start(browser, { view, width }), { page } = b;
  await openChat(page);
  await page.waitForFunction(id => window.__wux && Object.values(window.__wux.wins).some(w => w.appId === id), ID, { timeout: 20000 });
  await nap(2000);
  const a = await look(page); r[view + width] = a; await shot(page, `${view}-${width}`);
  if (classic) assert.ok(a.state === null && a.frame && a.wins === 1, 'classic desktop: its window, as before: ' + JSON.stringify(a));
  else assert.ok(!a.state?.split && !a.state?.chats && a.frame?.x === 0 && a.frame.w === width, `${view} ${width}: no split, opens as before: ` + JSON.stringify(a));
  await b.context.close();
}
(async () => {
  const browser = await chromium.launch(), r = {};
  try {
    await wide(browser, r);
    await narrow(browser, r, 'ai-apps', 900);
    await narrow(browser, r, 'classic', 1440, true);
    console.log(JSON.stringify(r, null, 1));
    console.log('qa-preview-split: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
