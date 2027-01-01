'use strict';
// Two windows on one unsent new chat (wizard-ux issue 3412): an app's own window and AI Chats both show the live one,
// so the words and the card on screen must always be the same draft's. Real phone shell in headless Chromium at 375 px,
// synthetic routes only, a made-up Calendar that opens its requests with WizardApp.nav.openContextDraft.
// QA_WEB=<main's web dir> QA_EXPECT=broken: the checks must fail there. QA_OUT=<dir> saves screenshots.
process.env.QA_WIDTH ||= '375';
const path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, BASE, nap, shellPage, openApp, waitFor } = require('./qa-app-orb-chats.cjs');
const fails = [], ok = (pass, what, got) => { console.log((pass ? 'ok   ' : 'FAIL ') + what + (pass ? '' : ' ' + JSON.stringify(got))); if (!pass) fails.push(what); };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, got);

async function boot(browser, boundary) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const ctx = await context(browser, { skin: 'nebula', entry, boundary });
  await ctx.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: [{ ...CAL, kind: 'wizard', source: 'apps.json' }] } }));
  const { p, errors } = await shellPage(ctx);
  // The chat on screen: its words, and the title of the card above them.
  const screen = () => p.evaluate(() => {
    const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-chats]'), ta = at?.querySelector('.ch-compose textarea');
    return ta ? [ta.value, at.querySelector('.ch-reply b')?.textContent || ''] : null;
  });
  const stored = () => p.evaluate(() => Object.entries(WosChat.drafts.all()).filter(([k]) => /^new/.test(k)).map(([, d]) => [d.text, d.reply?.title || '']).sort());
  const type = words => p.evaluate(words => { const ta = document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('[data-chats]').querySelector('.ch-compose textarea'); ta.focus(); ta.select(); document.execCommand('insertText', false, words); }, words);
  const w = { ctx, p, entry, errors, screen, stored, type,
    async app() { await openApp(p, CAL); if (await screen()) { await p.evaluate(() => __wosNativeBack()); await nap(700); } },
    async ask(id) {
      const f = p.frames().find(f => f.url().includes(CAL.url));
      const r = await f.evaluate(async id => { await WizardApp.ready(); return WizardApp.nav.openContextDraft({ id, title: 'Card ' + id, message: 'about ' + id, draft: { text: 'Words ' + id } }); }, id);
      if (!r) throw new Error('no draft ' + id); await nap(900);
    },
    async chats() { await p.locator('.sec-tile[data-sec="chats"]').filter({ visible: true }).tap(); await nap(1000); },
    async open(words) { await p.locator('.ch-row.draft', { hasText: words }).filter({ visible: true }).first().tap(); await nap(900); },
    async send() { const n = entry.runs.length; await p.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('[data-chats]').querySelector('.ch-send').click()); await waitFor(() => entry.runs.length > n, 8000); await nap(800); return JSON.stringify(entry.runs.slice(n)); },
    async shot(name) { if (process.env.QA_OUT) await p.screenshot({ path: path.join(process.env.QA_OUT, name + (boundary ? '-boundary' : '') + '.png') }); } };
  // The issue's steps 1 to 3: A started in the app and open in AI Chats, then B started in the app.
  await w.app(); await w.ask('A'); same(await screen(), ['Words A', 'Card A'], 'the app shows A');
  await w.chats(); await w.open('Words A'); same(await screen(), ['Words A', 'Card A'], 'AI Chats shows A');
  await w.app(); await w.ask('B'); same(await screen(), ['Words B', 'Card B'], 'the app shows B');
  return w;
}
(async () => {
  const browser = await chromium.launch();
  for (const boundary of [false, true]) {
    console.log('-- boundary ' + (boundary ? 'on' : 'off'));
    let w = await boot(browser, boundary);
    await w.chats(); await w.shot('ai-chats');
    same(await w.screen(), ['Words B', 'Card B'], 'step 4: AI Chats shows B\'s words beside B\'s card');
    same(await w.stored(), [['Words A', 'Card A'], ['Words B', 'Card B']], 'both stay saved with their own words');
    await w.type('Words B, edited'); await nap(500);
    same(await w.stored(), [['Words A', 'Card A'], ['Words B, edited', 'Card B']], 'typing there changes B only');
    await openApp(w.p, CAL);
    same(await w.screen(), ['Words B, edited', 'Card B'], 'the app\'s window has the edit too');
    await w.chats();
    let run = await w.send();
    ok(/Words B, edited/.test(run) && /Card B/.test(run) && !/Words A|Card A/.test(run), 'Send sends B\'s words with B\'s card', run);
    same(await w.stored(), [['Words A', 'Card A']], 'A is still unsent');
    await openApp(w.p, CAL);
    ok(!/Words/.test((await w.screen())?.[0] || ''), 'the app\'s window does not keep the sent words', await w.screen());
    ok(!w.errors.length, 'no page errors', w.errors); await w.ctx.close();

    w = await boot(browser, boundary); // B sent from the app's window, then A from AI Chats
    run = await w.send(); ok(/Words B/.test(run) && /Card B/.test(run) && !/Words A|Card A/.test(run), 'Send in the app sends B', run);
    await w.chats(); const left = await w.screen();
    ok(!left || !/Words/.test(left[0]), 'AI Chats does not offer sent or other words as a new chat', left);
    if (left) { await w.p.evaluate(() => __wosNativeBack()); await nap(700); }
    await w.open('Words A'); same(await w.screen(), ['Words A', 'Card A'], 'A opens from the list with its own words and card');
    run = await w.send(); ok(/Words A/.test(run) && /Card A/.test(run) && !/Words B|Card B/.test(run), 'Send sends A', run);
    same(await w.stored(), [], 'nothing unsent is left');
    ok(!w.errors.length, 'no page errors', w.errors); await w.ctx.close();
  }
  // Desktop, wide and narrow: two Chats windows side by side on the new chat.
  for (const [width, height] of [[1440, 900], [900, 800]]) {
    console.log(`-- desktop ${width}x${height}`);
    const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
    const ctx = await context(browser, { skin: 'nebula', entry });
    const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
    await ctx.addInitScript(() => { if (window === top) { localStorage.setItem('wos.shell', 'desktop'); localStorage.setItem('wux.shell', 'desktop'); localStorage.setItem('wos.desktop-view.v1', 'classic'); } });
    await p.setViewportSize({ width, height });
    await p.goto('https://app-orb-2273.test/wizard-os-home/desktop.html');
    await p.waitForFunction(() => window.__wux?.chats && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 }); await nap(1500);
    const got = await p.evaluate(async () => {
      const X = __wux, C = X.chats, rest = () => new Promise(r => setTimeout(r, 500)), a = X.newWin({ app: 'chats', thread: null }), b = X.newWin({ app: 'chats', thread: null });
      const see = w => { const el = document.querySelector(`[data-chats="${w.id}"]`); return [el?.querySelector('.ch-compose textarea')?.value, el?.querySelector('.ch-reply b')?.textContent || '']; };
      const ask = (w, id) => C.openContextDraft(w.id, 'qa-calendar:' + id, { title: 'Card ' + id, message: 'about ' + id }, 'Words ' + id);
      ask(a, 'A'); C.openChat(b.id, '__new__'); await rest(); const first = [see(a), see(b)];
      ask(a, 'B'); await rest(); const turned = [see(a), see(b)];
      const ta = document.querySelector(`[data-chats="${b.id}"] .ch-compose textarea`); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      for (const ch of ', go') document.execCommand('insertText', false, ch); await rest();
      return { first, turned, typed: [see(a), see(b)], focus: document.activeElement === document.querySelector(`[data-chats="${b.id}"] .ch-compose textarea`), caret: document.activeElement.selectionStart, ...await (async () => {
        C.openContextDraft(a.id, 'qa-calendar:C', { title: 'Card C', message: 'c' }); await rest(); C.openContextDraft(a.id, 'qa-calendar:D', { title: 'Card D', message: 'd' }); await rest(); const bare = [see(a), see(b)];
        document.querySelector(`[data-chats="${a.id}"] [data-chreplyx]`).click(); await rest(); return { bare, dropped: [see(a), see(b)] };
      })() };
    });
    if (process.env.QA_OUT) await p.screenshot({ path: path.join(process.env.QA_OUT, `desktop-${width}.png`) });
    same(got.first, [['Words A', 'Card A'], ['Words A', 'Card A']], 'both windows show A');
    same(got.turned, [['Words B', 'Card B'], ['Words B', 'Card B']], 'B opened in one: both show B');
    same(got.bare, [['', 'Card D'], ['', 'Card D']], 'a card without words changes in both');
    same(got.dropped, [['', ''], ['', '']], 'a card removed in one leaves the other');
    same(got.typed, [['Words B, go', 'Card B'], ['Words B, go', 'Card B']], 'typing in one shows in the other');
    ok(got.focus && got.caret === 11, 'the window typed in keeps its cursor', got);
    ok(!errors.length, 'no page errors', errors); await ctx.close();
  }
  await browser.close();
  if (process.env.QA_EXPECT === 'broken') { console.log(fails.length ? `EXPECTED: ${fails.length} checks fail` : 'UNEXPECTED: all pass'); process.exit(fails.length ? 0 : 1); }
  console.log(fails.length ? `${fails.length} FAILED` : 'PASS'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
