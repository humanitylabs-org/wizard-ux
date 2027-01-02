'use strict';
// A photo still uploading belongs to the unsent message it was added to (wizard-ux issue 3441): another unsent chat, or
// any other chat, opened meanwhile never loses it or gets it. Real phone shell at 375 px (browser boundary off and on)
// and desktop at 1440 and 900 px in headless Chromium, synthetic routes only, every upload held until the run lets go.
// QA_WEB=<main's web dir> QA_EXPECT=broken: the checks must fail there. QA_OUT=<dir> saves screenshots.
process.env.QA_WIDTH ||= '375';
const path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, BASE, nap, shellPage, openApp, waitFor } = require('./qa-app-orb-chats.cjs');
const fails = [], ok = (pass, what, got) => { console.log((pass ? 'ok   ' : 'FAIL ') + what + (pass ? '' : ' ' + JSON.stringify(got))); if (!pass) fails.push(what); };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, got);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');

async function boot(browser, { width = 0, height = 0, boundary = false } = {}) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} }, held = [];
  const ctx = await context(browser, { skin: 'nebula', entry, boundary });
  await ctx.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: [{ ...CAL, kind: 'wizard', source: 'apps.json' }] } }));
  await ctx.route('**/wizard/files/upload', r => held.push(r));
  await ctx.route('**/wizard/files/*/content', r => r.fulfill({ contentType: 'image/png', body: PNG }));
  let p, errors = [];
  if (!width) ({ p, errors } = await shellPage(ctx));
  else {
    p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
    await ctx.addInitScript(() => { if (window === top) { localStorage.setItem('wos.shell', 'desktop'); localStorage.setItem('wux.shell', 'desktop'); localStorage.setItem('wos.desktop-view.v1', 'classic'); } });
    await p.setViewportSize({ width, height });
    await p.goto('https://app-orb-2273.test/wizard-os-home/desktop.html');
    await p.waitForFunction(() => window.__wux?.chats && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 }); await nap(1500);
  }
  const box = () => p.locator('[data-chats]:has(.ch-compose textarea)').filter({ visible: true }).last();
  return { ctx, p, entry, errors, held,
    // The box on screen: its words, its photos ('up' = still uploading) and the toast.
    screen: () => box().evaluate(el => [el.querySelector('.ch-compose textarea').value, [...el.querySelectorAll('.ch-tray [data-attkey]')].map(n => n.classList.contains('up') ? 'up' : 'done').join()]),
    stored: () => p.evaluate(() => Object.entries(WosChat.drafts.all()).map(([, d]) => [d.text, (d.files || []).map(f => f.id).join()]).sort()),
    toast: () => p.evaluate(() => [...document.querySelectorAll('#toast, .toast')].map(n => n.textContent).join(' ')),
    async chats() { await p.locator('.sec-tile[data-sec="chats"]').filter({ visible: true }).tap(); await nap(1000); },
    async back() { await p.evaluate(() => __wosNativeBack()); await nap(700); },
    async fresh(words) { await p.locator('[data-chnew]').filter({ visible: true }).first().tap(); await nap(900); if (words) await this.type(words); },
    async type(words) { const ta = box().locator('.ch-compose textarea'); await ta.fill(words); await nap(200); },
    async attach() { const n = held.length, pick = p.waitForEvent('filechooser'); await box().locator('[data-chattach]').click(); await (await pick).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG }); await waitFor(() => held.length > n, 8000); if (held.length === n) throw new Error('no upload started'); await nap(300); },
    async done(i, id) { await held[i].fulfill({ json: { file: { id, filename: 'photo.png', mime: 'image/png', bytes: PNG.length } } }).catch(() => {}); await nap(900); },
    async fail(i) { await held[i].fulfill({ status: 413, body: '' }).catch(() => {}); await nap(700); },
    async open(words) { await p.locator('.ch-row', { hasText: words }).filter({ visible: true }).first().evaluate(n => n.click()); await nap(900); },
    async app() { await openApp(p, CAL); },
    async ask(id) {
      const f = p.frames().find(f => f.url().includes(CAL.url));
      if (!await f.evaluate(async id => { await WizardApp.ready(); return WizardApp.nav.openContextDraft({ id, title: 'Card ' + id, message: 'about ' + id, draft: { text: 'Words ' + id } }); }, id)) throw new Error('no draft ' + id);
      await nap(900);
    },
    async send() { const n = entry.runs.length; await box().locator('.ch-send').evaluate(n => n.click()); await waitFor(() => entry.runs.length > n, 8000); await nap(800); return JSON.stringify(entry.runs.slice(n)); },
    async shot(name) { if (process.env.QA_OUT) await p.screenshot({ path: path.join(process.env.QA_OUT, name + (boundary ? '-boundary' : '') + '.png') }); },
    async end() { ok(!errors.length, 'no page errors', errors); await ctx.close(); } };
}
async function phone(browser, boundary) {
  console.log('-- phone, boundary ' + (boundary ? 'on' : 'off'));
  let w = await boot(browser, { boundary }); // the issue's steps
  await w.chats(); await w.fresh('Words A'); await w.attach();
  same(await w.screen(), ['Words A', 'up'], 'A has its photo, still uploading');
  await w.app(); await w.ask('B'); same(await w.screen(), ['Words B', ''], 'B, started from the app, has no photo');
  await w.done(0, 'photo-a');
  same(await w.screen(), ['Words B', ''], 'the photo never goes on B'); same(await w.stored(), [['Words A', 'photo-a'], ['Words B', '']], 'the upload ended on A');
  await w.chats(); same(await w.screen(), ['Words B', ''], 'AI Chats shows B without it'); await w.back();
  await w.open('Words A'); await w.shot('a-reopened'); same(await w.screen(), ['Words A', 'done'], 'A opens from the list with its photo');
  let run = await w.send(); ok(/Words A/.test(run) && /photo-a/.test(run), 'Send sends A with the photo', run); await w.end();

  w = await boot(browser, { boundary }); // all in AI Chats, one after the other
  await w.chats(); await w.fresh('Words A'); await w.attach(); await w.back(); await w.fresh('Words C');
  same(await w.screen(), ['Words C', ''], 'a New chat in the same window has no photo');
  await w.back(); await w.open('Words A'); same(await w.screen(), ['Words A', 'up'], 'A opened early shows the photo still uploading');
  await w.shot('a-still-uploading'); await w.done(0, 'photo-a'); same(await w.screen(), ['Words A', 'done'], 'and then the photo');
  await w.back(); await w.open('Words C'); run = await w.send(); ok(/Words C/.test(run) && !/photo-a/.test(run), 'C is sent without it', run); await w.end();

  w = await boot(browser, { boundary }); // a reply, left for another chat
  await w.chats(); await w.open('Weekend plans'); await w.type('Reply words'); await w.attach(); await w.back(); await w.fresh('Words A'); await w.done(0, 'photo-r');
  same(await w.screen(), ['Words A', ''], 'a photo for another chat stays out of A'); await w.back(); await w.open('Weekend plans');
  same(await w.screen(), ['Reply words', 'done'], 'a reply keeps the photo that was uploading when its chat was left'); await w.end();

  w = await boot(browser, { boundary }); // no words, a failure, a discard, a photo taken off
  await w.chats(); await w.fresh(); await w.attach(); await w.back(); await w.fresh('Words D'); await w.done(0, 'photo-only');
  same(await w.stored(), [['', 'photo-only'], ['Words D', '']], 'a chat with only a photo is kept too');
  await w.attach(); await w.back(); await w.fresh('Words E'); await w.fail(1);
  ok(/too large|not attached/i.test(await w.toast()), 'a failed upload says so, whichever chat is open', await w.toast());
  await w.attach(); await w.back(); await w.fresh('Words F'); await w.back();
  await w.p.evaluate(() => { const k = Object.entries(WosChat.drafts.all()).find(([, d]) => d.text === 'Words E')[0]; document.querySelector(`[data-chdraftx="${k}"]`).click(); }); await nap(500); await w.done(2, 'photo-gone');
  ok(!JSON.stringify(await w.stored()).includes('photo-gone'), 'a discarded chat does not come back with its photo', await w.stored());
  await w.open('Words F'); await w.attach(); await w.p.locator('.ch-tray [data-attrm]').filter({ visible: true }).first().tap(); await w.done(3, 'photo-off');
  same(await w.screen(), ['Words F', ''], 'a photo taken off while it uploads stays off'); await w.end();
}
async function desktop(browser, width, height) {
  console.log(`-- desktop ${width}x${height}`);
  const w = await boot(browser, { width, height }), p = w.p;
  const act = (fn, arg) => p.evaluate(fn, arg).then(r => nap(600).then(() => r));
  const ids = await act(async () => {
    const C = window.__wux.chats, rest = () => new Promise(r => setTimeout(r, 400)), chats = () => Object.values(window.__wux.wins || {}).filter(w => w.app === 'chats').map(w => w.id);
    window.__wux.openApp(WizCore.apps('desktop').APP.chats); await rest(); return chats();
  });
  if (!ids.length) throw new Error('no Chats window');
  const id = ids[0], see = () => act(id => { const c = __wux.chats.ch(id); return [c.draft, (c.files || []).map(f => f.uploading ? 'up' : 'done').join()]; }, id);
  const draft = (key, text) => act(([id, key, text]) => { __wux.chats.openNewDraft(id, key); if (text) { __wux.chats.insertText(id, text); } }, [id, key, text]);
  await draft('', 'Words A'); await w.attach(); same(await see(), ['Words A', 'up'], 'A has its photo, still uploading'); await draft('', 'Words B');
  same(await see(), ['Words B', ''], 'B has no photo'); await w.done(0, 'photo-a'); same(await w.stored(), [['Words A', 'photo-a'], ['Words B', '']], 'the upload ended on A');
  await p.locator('.ch-row', { hasText: 'Words A' }).filter({ visible: true }).first().click().catch(async () => act(id => __wux.chats.openNewDraft(id, Object.keys(WosChat.drafts.all()).find(k => k !== 'new')), id)); await nap(900);
  await w.shot('desktop-' + width); same(await see(), ['Words A', 'done'], 'A opens with its photo'); await w.end();
}
(async () => {
  const browser = await chromium.launch();
  const step = async f => { try { await f(); } catch (e) { ok(false, 'the run finished', String(e).slice(0, 300)); } };
  for (const boundary of [false, true]) await step(() => phone(browser, boundary));
  for (const [x, y] of [[1440, 900], [900, 800]]) await step(() => desktop(browser, x, y));
  await browser.close();
  if (process.env.QA_EXPECT === 'broken') { console.log(fails.length ? `EXPECTED: ${fails.length} checks fail` : 'UNEXPECTED: all pass'); process.exit(fails.length ? 0 : 1); }
  console.log(fails.length ? `${fails.length} FAILED` : 'PASS'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
