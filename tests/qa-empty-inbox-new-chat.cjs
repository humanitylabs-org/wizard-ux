'use strict';
// wizard-ux issue 2954 in a real browser: the wide desktop Chats view (AI apps, 1440 px) with an empty Inbox ("Nothing
// needs you") and no chat selected always shows the one New chat composer in the right pane, never the bare list's blank
// pane: on entry, after a thread, after Back, after archiving the last Inbox chat, after Wizard for Mac's "Inbox"
// (wizard:open /inbox, which steps the Chats window back to its list) and after a reload. Nothing is created by showing
// the composer. Synthetic transport only (no box is reached; writes answered in memory). QA_WEB=<main>/web
// QA_EXPECT=broken runs the baseline and asserts the blank pane is there; QA_OUT=<dir> keeps the screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://empty-inbox.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'empty-inbox-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const layout = 'ai-apps', broken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch();
  const ROWS = [
    { id: 'qa-old', title: 'Synthetic archived', runtime: 'direct', status: 'completed', updated_at: iso(now - 9e5), updatedAt: iso(now - 9e5), message_count: 2, messageCount: 2, archived: true, preview: 'Old.' },
    { id: 'qa-last', title: 'Synthetic last', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), message_count: 2, messageCount: 2, archived: false, preview: 'Done.' },
  ];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ layout }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wos.desktop-view.v1': layout, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, { layout });
  const prefs = { migrations: { 'launcher-seed-v1': true } }, writes = [];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      writes.push(method + ' ' + p);
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
      if (method === 'PATCH' && m) { const s = ROWS.find(x => x.id === m[1]); const b = q.postDataJSON(); if (s && b) Object.assign(s, b); return r.fulfill({ json: { ok: true } }); }
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Hi', timestamp: now / 1000 - 60 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 50 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  const results = [];
  // What the owner sees: visible message boxes in the right pane (right of the sidebar), the Inbox's empty words, the thread.
  const state = () => page.evaluate(() => {
    const seen = e => !!e && e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden';
    const side = document.querySelector('.aad-side, .aad-chan')?.getBoundingClientRect().right || 440;
    const boxes = [...document.querySelectorAll('textarea')].filter(seen).filter(e => e.getBoundingClientRect().left >= side - 1);
    const h = window.__wux || window.__wos, w = Object.values(h.wins || {}).find(x => x.app === 'chats');
    return { layout: document.documentElement.dataset.layout || '', composers: boxes.length, thread: w?.thread ?? null,
      empty: [...document.querySelectorAll('.ch-ib-empty')].filter(seen).map(e => e.querySelector('b')?.textContent || '') };
  });
  const step = async (name, want) => {
    await nap(1200); const s = await state(); await page.screenshot({ path: path.join(out, `${layout}-${name}.png`) });
    const ok = Object.entries(want).every(([k, v]) => JSON.stringify(s[k]) === JSON.stringify(v));
    results.push({ name, ok, state: s, want }); console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(s));
  };
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && !window.WosExperience?.state.busy);
  await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
  await nap(1500);
  await step('1-entry', { composers: 1, thread: '__new__' });
  const row = page.locator('[data-chopen="qa-last"]').filter({ visible: true }).first();
  await row.click(); await step('2-thread', { composers: 1, thread: 'qa-last' });
  // Wizard for Mac's Back (wizard:back): one step back from the thread
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('wizard:back')));
  await step('3-back-from-thread', { composers: 1, thread: '__new__' });
  await row.click(); await nap(800);
  await page.locator('.ch-msgs, .ch-thread').filter({ visible: true }).first().click({ position: { x: 20, y: 20 } }).catch(() => {});
  await page.keyboard.press('Alt+KeyE');   // archive the last Inbox chat
  await step('4-archived-last', { composers: 1, thread: '__new__', empty: ['Nothing needs you'] });
  // Wizard for Mac's "Inbox" (wizard:open /inbox): the Chats window steps back to its list
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('wizard:open', { detail: { path: '/inbox' } })));
  await step('5-mac-open-inbox', { composers: 1, thread: '__new__', empty: ['Nothing needs you'] });
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
  await step('6-reload', { composers: 1, thread: '__new__', empty: ['Nothing needs you'] });
  const created = writes.filter(w => /^POST /.test(w));
  results.push({ name: 'no conversation created', ok: !created.length, created });
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ results, errors, writes }, null, 1));
  await browser.close();
  if (broken) { assert.ok(failed.some(r => r.name === '5-mac-open-inbox'), 'baseline should show the blank pane'); console.log('baseline: blank pane reproduced'); }
  else { assert.deepEqual(failed.map(r => r.name), [], 'every step shows one New chat composer'); assert.deepEqual(errors, []); console.log('PASS'); }
})().catch(e => { console.error(e); process.exit(1); });
