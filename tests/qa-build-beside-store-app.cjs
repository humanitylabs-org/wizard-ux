'use strict';
// The agent changed Health, which is installed from the App Store (humanitylabs-org/wizard-health#42), in a real
// browser on a synthetic box: Health is already open, the chat with the build link opens, the build shows next to the
// chat as its own copy with Save, and saving keeps it. The App Manager's answers are its own (wam/agent_builds.py).
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-build-beside-store-app.cjs  (QA_WEB=<web>)
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const ID = 'wizard-health', COPY = 'wizard-health-preview', SHA = 'cd'.repeat(32), now = Date.now();
const LINK = `/wizard-os-home/?view=install&build=${ID}&sha256=${SHA}`;
const app = (id, name) => ({ id, name, url: '/' + id + '/', source: 'apps.json' });
const body = (title, bg) => ({ contentType: 'text/html', body: `<!doctype html><title>${title}</title><body style="margin:0;padding:24px;font:18px system-ui;background:${bg};color:#111"><h2>${title}</h2></body>` });
(async () => {
  const browser = await chromium.launch(), shot = (page, name) => page.screenshot({ path: path.join(out, 'beside-' + name + '.png') });
  try {
    const b = await boot(browser, { view: 'ai-apps', width: 1440 }), { page, context } = b, posts = [];
    let state = 'none', polls = 0;
    const job = () => ({ app: ID, state: polls ? 'installed' : 'installing', selection: { source: 'build', repo: 'local/' + ID, commit: SHA.slice(0, 40), operation: 'preview' } });
    await context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: [app('messenger', 'Messenger'), app(ID, 'Health'), ...(state === 'none' ? [] : [app(COPY, 'Health (your build)')])] } }));
    await context.route('**/store-install/_previews', r => r.fulfill({ json: { previews: state === 'running' ? { [COPY]: { session: 'qa-1', sha256: SHA, of: ID } } : {} } }));
    await context.route('**/store-install/_previews/*/save', r => { posts.push(new URL(r.request().url()).pathname.split('/').at(-2)); state = 'saved'; return r.fulfill({ json: { app: COPY, state: 'saved' } }); });
    await context.route(`**/store-install/_builds/${ID}`, r => r.fulfill({ json: { id: ID, name: 'Health', summary: 'Your recovery, sleep and activity.', sha256: SHA, check: 'ok', installed: false, other_install: true,
      copy: { id: COPY, name: 'Health (your build)', installed: state === 'none' ? false : { sha256: SHA }, ...(state === 'running' ? { preview: { session: 'qa-1' } } : {}) } } }));
    await context.route(`**/store-install/${ID}`, r => {
      if (r.request().method() === 'POST') { posts.push(r.request().postDataJSON()); return r.fulfill({ status: 202, json: job() }); }
      polls++; state = 'running'; return r.fulfill({ json: job() });
    });
    await context.route(u => u.pathname.startsWith(`/${ID}/`), r => r.fulfill(body('Health from the App Store', '#dfe7ff')));
    await context.route(u => u.pathname.startsWith(`/${COPY}/`), r => r.fulfill(body('Health with your agent’s change', '#dff5e1')));
    await context.route(u => u.pathname === '/wizard/hermes/api/sessions/qa-1/messages', r => r.fulfill({ json: { messages: [{ role: 'user', content: 'Change Health for me', timestamp: now / 1000 - 600 }, { role: 'assistant', content: `Health now shows your change.\n\n${LINK}\nIt opens next to this chat as a preview; save it to your apps when you like it.`, timestamp: now / 1000 - 590 }] } }));
    await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.waitForFunction(id => window.WizCore?.apps?.('desktop')?.APP?.[id], ID, { timeout: 15000 });
    const shown = () => page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => f.getClientRects().length).map(f => new URL(f.src, location.href).pathname));
    await page.evaluate(id => window.WizCore.deeplink.route(location.pathname + '?open=' + id), ID); await nap(1500);
    assert.deepEqual(await shown(), [`/${ID}/`], 'Health from the Store is open first');
    await page.evaluate(() => window.WizCore.deeplink.route(location.pathname + '?session=qa-1'));
    await page.locator('[data-pv-bar] .ch-pvrow').waitFor({ timeout: 20000 }); await nap(7000);
    await shot(page, 'chat');
    const row = await page.locator('[data-pv-bar]').innerText(); console.log(JSON.stringify({ row, shown: await shown(), posts }));
    assert.match(row, /Health \(your build\) · preview/);
    assert.ok((await shown()).includes(`/${COPY}/`), 'the build is on screen, not the installed Health');
    assert.equal(posts.length, 1); assert.equal(posts[0].session, 'qa-1');
    await page.locator('[data-pv-save]').click(); await page.waitForFunction(() => /in your apps/.test(document.querySelector('[data-pv-bar]').innerText));
    assert.equal(posts[1], COPY);
    await shot(page, 'saved');
    assert.deepEqual(b.entry.errors, []);
    console.log('qa-build-beside-store-app: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
