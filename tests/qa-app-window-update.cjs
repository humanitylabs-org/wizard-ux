'use strict';
// wizard-ux issue 2496 (reopened): James's Messenger window still showed the purple orb after the dictation fix went
// live. An app's own window (Android's home-screen window, re-opened from its icon without a reload, or an installed
// web PWA) kept the page it first opened for as long as it lived: it never looked for a new Wizard, so the fix never
// reached it. This checks, in headless Chromium at phone size on the made-up box and apps of tests/qa-app-orb-chats.cjs
// (synthetic routes only, never a live API), that such a window loads a new build by itself when it comes back to the
// front, and never while a field has text in it:
//   1. the Android window (index.html?app-session=<app>) is open on build A; the box moves to build B; the window goes
//      to the background and comes back (visibilitychange + Android's wos-native-resume): it is on build B within a few
//      seconds, and its orb then turns blue over a focused field;
//   2. the same through the installed web PWA's install page (the one-app page in its frame);
//   3. the same with text typed in the app's field: the window stays as it is (nothing typed is lost);
//   4. with the browser boundary on (the app frame sandboxed): the same update, and the same typed-text guard;
//   5. the same while the app holds back updates for unsaved work (WizardApp.update.hold): it stays; once released and
//      the window is hidden, it loads the new build.
// QA_EXPECT=broken (QA_WEB_FROM=<a parent build's web dir>) asserts the parent keeps the old page (the reported bug).
// The browser here never really hides a page, so the test drives document.hidden itself, as Android does when the
// window goes to the background.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert/strict');
const from = path.resolve(process.env.QA_WEB_FROM || path.join(__dirname, '..', 'web'));
const broken = process.env.QA_EXPECT === 'broken';
const root = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'qa-app-window-update-'));
const A = path.join(root, 'a'), B = path.join(root, 'b'), live = path.join(root, 'live');
fs.cpSync(from, A, { recursive: true }); fs.cpSync(from, B, { recursive: true });
fs.writeFileSync(path.join(A, 'ux-version.txt'), 'aaaaaaa1\n'); fs.writeFileSync(path.join(B, 'ux-version.txt'), 'bbbbbbb2\n');
const point = dir => { try { fs.unlinkSync(live); } catch (_) {} fs.symlinkSync(dir, live); };
point(A);
process.env.QA_WEB = live;
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, SEARCH, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const INSTALL = fs.readFileSync(path.join(from, 'install.html'), 'utf8');

// The page's visibility, driven by the test (every frame follows the top window, as in a real browser).
const VIS = () => {
  const state = () => { try { return !!window.top.__qaHidden; } catch (_) { return false; } };
  Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return state(); } });
  Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return state() ? 'hidden' : 'visible'; } });
};
const setHidden = async (q, hidden) => q.evaluate(h => {
  window.__qaHidden = h;
  const all = w => { w.document.dispatchEvent(new Event('visibilitychange')); for (let i = 0; i < w.frames.length; i++) { try { all(w.frames[i]); } catch (_) {} } };
  all(window);
  // Android's MainActivity.onResume (also for a home-screen window): the page hears wos-native-resume.
  if (!h) { const res = w => { w.dispatchEvent(new Event('wos-native-resume')); for (let i = 0; i < w.frames.length; i++) { try { res(w.frames[i]); } catch (_) {} } }; res(window); }
}, hidden);

async function run(b, { pwa = false, typed = '', held = false, boundary = false }) {
  const tag = `${pwa ? 'pwa' : 'android'}${boundary ? '-boundary' : ''}${typed ? '-typed' : ''}${held ? '-held' : ''}`;
  point(A);
  const e = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const ctx = await context(b, { skin: 'nebula', entry: e, boundary });
  await ctx.addInitScript(VIS);
  await ctx.route(`${ORIGIN}${PREFIX}install/**`, r => r.fulfill({ status: 200, contentType: 'text/html', body: INSTALL.replace(/\{\{APP_ID\}\}/g, SEARCH.id).replace(/\{\{APP_NAME\}\}/g, SEARCH.name)
    .replace(/\{\{APP_BASE\}\}/g, `${PREFIX}install/${SEARCH.id}/`).replace(/\{\{APP_ICON\}\}/g, `${PREFIX}icon.png`) }));
  const q = await ctx.newPage(), errs = [];
  q.on('pageerror', x => { if (!(boundary && /Failed to read the 'serviceWorker' property/.test(String(x)))) errs.push(String(x)); });
  await q.setViewportSize({ width: 412, height: 892 });
  await q.goto(pwa ? `${ORIGIN}${PREFIX}install/${SEARCH.id}/?launch=1` : `${ORIGIN}${PREFIX}index.html?app-session=${SEARCH.id}`, { waitUntil: 'commit' });
  const host = async () => {
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      const h = pwa ? q.frames().find(f => f.url().includes('app-session=')) : q;
      if (h) { try { if (await h.evaluate(() => !!document.querySelector('#singleApp > .wapp-orb'))) return h; } catch (_) {} }
      await nap(200);
    }
    throw new Error(`${tag}: the one-app page never showed its orb`);
  };
  let h = await host();
  // Settled on build A: the page has read the box's version once (core/web-update.js, 1.5 s after it starts).
  await nap(3500);
  await h.evaluate(() => { window.__qaBuildA = 1; localStorage.setItem('wos.app-chats.tip.v1', '1'); });
  const app = () => q.frames().find(f => { try { return new URL(f.url()).pathname.startsWith(SEARCH.url); } catch (_) { return false; } });
  if (boundary) assert.equal(await h.evaluate(() => document.querySelector('#singleApp > iframe').hasAttribute('sandbox')), true, `${tag}: the app frame is sandboxed`);
  if (typed) { await app().locator('#q').tap(); await app().locator('#q').fill(typed); await nap(500); }
  // The app holds back updates for unsaved work (WizardApp.update.hold): the window must keep it.
  if (held) { await app().evaluate(() => { window.__qaHold = window.WizardApp.update.hold('Unsaved made-up note'); }); await nap(300); }
  // The box moves to build B while the window is open; the window goes to the background and comes back.
  point(B);
  await setHidden(q, true); await nap(400); await setHidden(q, false);
  let reloaded = false;
  const end = Date.now() + 9000;
  while (Date.now() < end) {
    try { const cur = await host(); if (!(await cur.evaluate(() => window.__qaBuildA === 1))) { reloaded = true; h = cur; break; } } catch (_) {}
    await nap(300);
  }
  console.log(tag, 'reloaded into the new build:', reloaded);
  if (broken) { assert.equal(reloaded, false, `${tag}: the parent build keeps the old page`); await ctx.close(); return; }
  if (typed) {
    assert.equal(reloaded, false, `${tag}: text typed in the app's field: the window stays as it is`);
    assert.equal(await app().locator('#q').inputValue(), typed, `${tag}: the typed text is still there`);
  } else if (held) {
    assert.equal(reloaded, false, `${tag}: an app hold keeps the window as it is`);
    // Released: hidden again, the window loads the new build (nothing is lost any more).
    await app().evaluate(() => window.__qaHold?.release?.()); await nap(300);
    await setHidden(q, true);
    let later = false; const until = Date.now() + 9000;
    while (Date.now() < until) { try { const cur = await host(); if (!(await cur.evaluate(() => window.__qaBuildA === 1))) { later = true; break; } } catch (_) {} await nap(300); }
    console.log(tag, 'after the hold is released and the window is hidden, reloaded:', later);
    assert.equal(later, true, `${tag}: released and hidden, the window loads the new build`);
  } else {
    assert.equal(reloaded, true, `${tag}: back in front, the window loads the new build`);
    // The new build's page works as before: a focused field turns its orb to dictation.
    await nap(2500);
    await app().locator('#q').tap(); await nap(900);
    const orb = await h.evaluate(() => { const o = document.querySelector('#singleApp > .wapp-orb'); return { dictation: o.classList.contains('dictation'), label: o.getAttribute('aria-label') }; });
    console.log(tag, 'after the update, field focused:', JSON.stringify(orb));
    assert.equal(orb.dictation, true, `${tag}: the orb dictates into the focused field`);
    assert.equal(await h.evaluate(() => getComputedStyle(document.getElementById('dvWeb') || document.body).display === 'none' || !document.getElementById('dvWeb')), true, `${tag}: no update banner over the app`);
  }
  assert.deepEqual(errs, [], `${tag}: no page errors`);
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    await run(b, {});
    await run(b, { pwa: true });
    if (!broken) {
      await run(b, { typed: 'half a sentence' }); await run(b, { held: true });
      // The browser boundary on (sandboxed app frames, unreadable from the window): same update, same guard.
      await run(b, { boundary: true }); await run(b, { boundary: true, typed: 'half a thought' });
    }
    console.log(broken ? 'ok: the parent build keeps an open app window on its old page (wizard-ux#2496)' : 'ok: an open app window loads a new Wizard when it comes back to the front (wizard-ux#2496)');
  } finally { await b.close(); fs.rmSync(root, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
