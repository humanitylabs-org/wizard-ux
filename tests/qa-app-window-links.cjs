'use strict';
// A link to another Wizard app, tapped in an app's own window (wizard-ux issue 3410). The real one-app page
// (index.html?app-session=<app>, kept by an Android bridge that has no openAppInWizard) in headless Chromium at phone
// size, synthetic routes only, made-up apps, with the browser boundary off and on. Every kind of app link opens the
// other app over this one, a link inside that app opens the next, Back returns one step at a time with each app's own
// services, and a link this window can't open says so.
// QA_WEB=<main's web dir> QA_EXPECT=broken: the checks must fail there. QA_OUT=<dir> saves screenshots.
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, NOTES, SEARCH, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const page = (name, links) => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app" style="padding:16px"><h1>${name}</h1>
${links.map(([id, href, more = '']) => `<p><a id="${id}" href="${href}" ${more}>Made-up link: ${id}</a></p>`).join('')}</main></body></html>`;
const PAGES = {
  [CAL.url]: page('Calendar', [['path', '/qa-notes/note/7?x=1#t'], ['tab', '/qa-notes/', 'target="_blank"'], ['open', '/?open=qa-notes'], ['openpage', '/wizard-os-home/?open=qa-notes&page=note/8'],
    ['site', 'https://example.com/a'], ['chat', '/wizard-os-home/?session=qa-chat-1'], ['gone', '/?open=not-installed'], ['self', '/?open=qa-calendar&page=day/2']]),
  [NOTES.url]: page('Notes', [['next', '/qa-search/']]),
  [SEARCH.url]: page('Search', []),
};
const fails = [], ok = (pass, what) => { console.log((pass ? 'ok   ' : 'FAIL ') + what); if (!pass) fails.push(what); };
const until = async fn => { for (let i = 0; i < 60; i++) { try { const v = await fn(); if (v) return v; } catch (_) {} await nap(100); } return null; };

async function boot(browser, boundary, appWindows = false) {
  const ctx = await context(browser, { skin: 'nebula', entry: { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} }, boundary });
  await ctx.route(u => u.origin === ORIGIN && Object.keys(PAGES).some(k => u.pathname.startsWith(k)), r => {
    const p = new URL(r.request().url()).pathname; return r.fulfill({ contentType: 'text/html', body: PAGES[Object.keys(PAGES).find(k => p.startsWith(k))] });
  });
  await ctx.addInitScript(appWindows => {
    if (window !== top) return;
    window.__opened = []; window.__windows = []; window.open = u => { window.__opened.push(String(u)); return null; };
    window.WizardOSNative = { insetTop: () => 0, cutoutTop: () => 0, platform: () => 'android:qa', knownWizards: () => '[]', immersive() {}, pinRelease() {}, pinShown() {},
      ...(appWindows ? { openAppWindow: (...a) => { window.__windows.push(a); return true; } } : {}) };
  }, appWindows);
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
  const frame = at => until(() => p.frames().find(f => f.url().startsWith(ORIGIN + at)));
  await frame(CAL.url);
  await until(() => p.evaluate(() => !!(window.__wos?.chats && window.WizAndroidRelay && window.WizCore.deeplink))); // the slim page's late scripts
  await nap(800);
  // A page is connected once its own shell client says so: with another app's services it never is.
  const connected = async at => { const f = await frame(at); return !!f && !!(await until(() => f.evaluate(() => window.WizardApp?.ready?.().then(() => true)))); };
  const tap = async (at, id) => { const f = await frame(at); await f.locator('#' + id).tap(); await nap(900); };
  const sheet = () => p.evaluate(() => __wos.links.state());
  return { ctx, p, errors, frame, connected, tap, sheet };
}

(async () => {
  const browser = await chromium.launch();
  for (const boundary of [false, true]) {
    const say = boundary ? 'boundary on: ' : 'boundary off: ';
    for (const [id, want] of [['path', '/qa-notes/note/7?x=1#t'], ['tab', '/qa-notes/'], ['open', '/qa-notes/'], ['openpage', '/qa-notes/note/8']]) {
      const w = await boot(browser, boundary); await w.tap(CAL.url, id);
      const s = await w.sheet();
      ok(s.open && s.url === ORIGIN + want && s.depth === 1, `${say}${id} opens Notes at ${want} ${JSON.stringify(s)}`);
      if (s.open) {
        ok(await w.connected(NOTES.url), `${say}${id}: Notes has its services`);
        if (process.env.QA_OUT) await w.p.screenshot({ path: path.join(process.env.QA_OUT, `${id}-${boundary ? 'on' : 'off'}.png`) });
      }
      if (id === 'path' && s.open) {
        await w.tap(NOTES.url, 'next');
        ok((await w.sheet()).url === ORIGIN + SEARCH.url, say + 'a link inside Notes opens Search');
        await w.p.evaluate(() => __wosNativeBack()); await nap(900);
        ok((await w.sheet()).url === ORIGIN + want && await w.connected(NOTES.url), say + 'Back returns to Notes, with its own services');
        await w.tap(NOTES.url, 'next');
        ok((await w.sheet()).url === ORIGIN + SEARCH.url, say + 'the link works again after Back');
        await w.p.evaluate(() => __wosNativeBack()); await nap(600); await w.p.evaluate(() => __wosNativeBack()); await nap(600);
        ok(!(await w.sheet()).open && !!(await w.frame(CAL.url)), say + 'Back again returns to Calendar');
      }
      ok(!w.errors.length, `${say}${id}: no page errors ${w.errors.join()}`);
      await w.ctx.close();
    }
    const w = await boot(browser, boundary);
    await w.tap(CAL.url, 'site');
    ok((await w.p.evaluate(() => __opened)).join() === 'https://example.com/a', say + 'another website opens in the browser');
    for (const id of ['chat', 'gone']) {
      await w.p.evaluate(() => { const t = document.getElementById('toast'); t.textContent = ''; t.classList.remove('show'); });
      await w.tap(CAL.url, id);
      ok(!(await w.sheet()).open && /switch apps/.test(await w.p.evaluate(() => document.getElementById('toast').textContent)), `${say}${id}: nothing to open here, and it says so`);
    }
    // The same link from this window's own pages (a chat reply, Look up) goes through the deep link, never a reload.
    ok(await w.p.evaluate(() => WizCore.deeplink.route('/?open=qa-notes')) && (await until(w.sheet).then(() => w.sheet())).url === ORIGIN + NOTES.url, say + 'a chat reply\'s app link opens the app too');
    await w.p.evaluate(() => __wosNativeBack()); await nap(600);
    await w.tap(CAL.url, 'self');
    ok(!(await w.sheet()).open && !!(await w.frame('/qa-calendar/day/2')), say + 'a link to this window\'s own app opens that page in place');
    await w.ctx.close();
    const a = await boot(browser, boundary, true);
    await a.tap(CAL.url, 'path'); await a.tap(CAL.url, 'openpage');
    const wins = await a.p.evaluate(() => __windows.map(x => x.slice(0, 2)));
    assert.ok(Array.isArray(wins));
    ok(JSON.stringify(wins) === JSON.stringify([[NOTES.id, '/qa-notes/note/7?x=1#t'], [NOTES.id, '/qa-notes/note/8']]) && !(await a.sheet()).open, `${say}Android opens the other app's own window ${JSON.stringify(wins)}`);
    await a.ctx.close();
  }
  await browser.close();
  if (process.env.QA_EXPECT === 'broken') { console.log(fails.length ? `EXPECTED: ${fails.length} checks fail` : 'UNEXPECTED: all pass'); process.exit(fails.length ? 0 : 1); }
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
