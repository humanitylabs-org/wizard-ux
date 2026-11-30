'use strict';
// Chats always shows a visible Back (James, 12 Nov 2026, the Mac app window at ~600 px: "I am missing a back button here
// at smaller width, so there's no way to go back to the channel list. Make sure the user always has a back button in
// chats. It either takes them back to the channels or the chats list, wherever is one level above where they were
// last."). Real browser, AI apps desktop, Channels on, two skins, widths 1440 / 760 / 600, the disposable synthetic
// transport of tests/qa-desktop-channel-back-view.cjs (no box is read or written). Per width:
//   - a chat from the list: "‹ Inbox" (the list's name since wizard-ux#2097) in its header only where the list is not beside it (600; full screen at 1440);
//     Back (button, then Esc) closes it and shows the list over the page; Esc again closes the list; the root stays.
//   - a channel: its feed "‹ Inbox" where the list is not beside; a post in it "‹ # Launch" at every width; Back
//     there is the feed; Back on the feed is the Inbox list (the tag is picked from the title ▾ since wizard-ux#2097).
//     The page never navigates.
//   - a link trail (wizard-ux#2172, switch wizard/desktop-link-back): in thread A a link to B shows "‹ A" beside B's
//     title at every width (sidebar open, folded, one app at a time, full screen); Back (button or Esc) is A again at
//     its reading place; A → B → C walks back one thread at a time, then the list's own Back as before; a post opened
//     from a feed, then a link in it: "‹ <post>" first, then "‹ # channel". QA_LINK_BACK=off checks the switch off
//     changes nothing (no trail Back).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-back.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-back-narrow-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',');
const WIDTHS = (process.env.QA_WIDTHS || '1440,760,600').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MANY = Array.from({ length: 24 }, (_, i) => ({ id: 'qa-p' + String(i).padStart(2, '0'), title: 'Launch post ' + i, status: 'completed', at: now - (20 + i) * 36e5, preview: 'Done ' + i }));
const SPACES = [
  { id: 'launch', name: 'Launch', agent: 'hermes', threads: ['qa-l1', 'qa-l2', 'qa-l3', ...MANY.map(r => r.id)], createdAt: iso(now - 9e8) },
  { id: 'voice', name: 'Voice', agent: 'hermes', threads: ['qa-v1'], createdAt: iso(now - 8e8) },
  { id: 'ideas', name: 'Ideas and a much longer channel name for the sidebar', agent: 'hermes', threads: [], createdAt: iso(now - 7e8) },
];
const FIRST = 'Can you get the launch checklist ready for Friday? I want the press notes, the store listing, the screenshots for both phones and the release notes in one place, and a short list of what is still open so I can decide what slips.';
const PNG = fs.readFileSync(path.join(repo, 'web', 'robert-thread-orb.png'));
const ROWS = [
  { id: 'qa-l1', title: 'Launch checklist', status: 'completed', at: now - 5 * 36e5, attention: { state: 'needs_you', ask: 'Pick a date' }, preview: 'Which date works?' },
  { id: 'qa-l2', title: 'Press notes', status: 'running', at: now - 30 * 6e4, preview: 'Drafting…' },
  { id: 'qa-l3', title: 'Old launch idea', status: 'completed', at: now - 3 * 864e5, archived: true, preview: 'Done.' },
  { id: 'qa-v1', title: 'Voice keys', status: 'completed', at: now - 2 * 36e5, preview: 'Shipped.' },
  ...MANY,
  { id: 'qa-g1', title: 'Weekend plans with a long title that has to fit the sidebar row', status: 'completed', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status, updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 4, messageCount: 4, archived: !!s.archived, preview: s.preview,
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) }));
// the link trail's threads (wizard-ux#2172): A (qa-g1) is long and links to B (qa-v1) half way down, B links to C
// (qa-l1), and a channel post (qa-p02) links to B; the links are Hermes session references (chat-kit sessionHtml)
const LINK_ON = process.env.QA_LINK_BACK !== 'off';
const TALK = {
  'qa-g1': [...Array.from({ length: 9 }, (_, i) => [`Plan step ${i + 1}?`, `Step ${i + 1}: ` + 'a longer answer so the thread scrolls. '.repeat(6)]),
    ['And the voice part?', 'The keys are in @session:default/qa-v1 for the details.'],
    ...Array.from({ length: 6 }, (_, i) => [`Later step ${i + 1}?`, `Later ${i + 1}: ` + 'more words to read further down. '.repeat(6)])],
  'qa-v1': [['Which keys?', 'They ship with the launch, see @session:default/qa-l1 for the list.']],
  'qa-p02': [['Synthetic ask for Launch post 2', 'Done 2. The voice keys: @session:default/qa-v1']],
};
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const width of WIDTHS) {
      const stem = `chats-back-${skin}-${width}`, entry = { stem, errors: [], refused: [], writes: [], steps: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: { width, height: 820 }, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(LINK_ON ? { 'wizard/desktop-link-back': true } : {}) };
        await context.addInitScript(({ skin, mix, spaces }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { skin, mix, spaces: SPACES });
        let prefs = { migrations: { 'launcher-seed-v1': true }, spaces: structuredClone(SPACES) };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'POST' && p === '/wizard/files/upload') { const id = 'qa-up-' + entry.writes.length; return r.fulfill({ json: { file: { id, filename: q.headers()['x-wizard-filename'], mime: q.headers()['x-wizard-mime'], bytes: PNG.length } } }); }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; entry.created = b; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs = (entry.runs || []).concat(q.postData() || ''); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') {
              for (const op of q.postDataJSON()?.ops || []) { const m = /^spaces\/([a-z0-9-]+)\/threads$/.exec(op.key); if (m && op.op === 'add') prefs.spaces = prefs.spaces.map(s => s.id === m[1] && !s.threads.includes(op.item) ? { ...s, threads: s.threads.concat(op.item) } : s); }
              return r.fulfill({ json: prefs });
            }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (/^\/wizard\/files\/qa-up-\d+\/content$/.test(p)) return r.fulfill({ body: PNG, contentType: 'image/png' });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const ask = s.id === 'qa-l1' ? FIRST : 'Synthetic ask for ' + s.title;
            const talk = TALK[s.id] ? [['Synthetic ask for ' + s.title, s.preview], ...TALK[s.id]] : [[ask, s.preview]];
            const msgs = talk.flatMap(([u, a], i) => [{ role: 'user', content: u, timestamp: now / 1000 - 6000 + i * 20 }, { role: 'assistant', content: a, timestamp: now / 1000 - 5990 + i * 20 }]);
            return r.fulfill({ json: m[2] ? { messages: msgs } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        await page.waitForFunction(() => true, null, { timeout: 15000 });
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const startUrl = page.url(), hist = await page.evaluate(() => history.length);
        await page.evaluate(() => { window.__qaSameDocument = true; }); // a real navigation (Back leaving Wizard) drops it
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const side = () => page.evaluate(() => document.documentElement.dataset.aadSide || '');
        const back = () => page.evaluate(() => { const b = [...document.querySelectorAll('.aad-cback, .aad-oneback')].find(b => !b.hidden && b.getClientRects().length); return b && !b.hidden && b.getClientRects().length ? b.textContent : ''; });
        const thread = () => page.evaluate(() => { const t = [...document.querySelectorAll('.ch-thread')].find(t => t.getClientRects().length); return t ? t.innerText.slice(0, 400) : ''; });
        const step = async (name, extra = {}) => { const s = { name, side: await side(), back: await back(), ...extra }; entry.steps.push(s); await page.screenshot({ path: path.join(out, `${stem}-${String(entry.steps.length).padStart(2, '0')}-${name}.png`) }); return s; };
        const listBeside = width >= 680; // DOCKED_FROM: the sidebar open beside the chat (no app beside it here)
        // one app at a time under 1100 px (James, 12 Nov 2026): below 680 the list fills the window ('full'), the chat alone
        // ('none') after it; Back shows the list again in place (no list over the page), and at the list it stays
        const oneW = width < 1100, over = oneW ? 'full' : 'over';
        const showList = async () => { const v = await side(); if (v !== 'open' && v !== 'full') { await vis(oneW ? '.aad-cback, .aad-oneback' : '.aad-rtog').click(); await nap(500); } };
        // 1. A chat from the list (Inbox).
        await showList();
        await vis(`.aad-side [data-chopen="qa-g1"]`).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread')].some(t => t.getClientRects().length && /Synthetic ask for Weekend plans/.test(t.innerText)), null, { timeout: 8000 });
        await nap(700);
        let s = await step('list-thread');
        assert.equal(s.back, listBeside ? '' : '‹ Inbox', `${stem}: a list chat ${listBeside ? 'beside the list: no Back' : 'shows ‹ Inbox'}`);
        if (!listBeside) {
          assert.equal(s.side, oneW ? 'none' : 'rail', 'the list is not beside it');
          await vis('.aad-cback, .aad-oneback').click(); await nap(700);
          s = await step('list-thread-back', { thread: await thread() });
          assert.equal(s.side, over, 'Back shows the list'); assert.equal(s.back, '', 'the chat closed');
          assert.ok(await vis(`.aad-side [data-chopen="qa-g1"]`).isVisible(), 'the list it came from');
          await page.keyboard.press('Escape'); await nap(500); assert.equal(await side(), oneW ? 'full' : 'rail', oneW ? 'at the list Esc stays' : 'Esc closes the list');
          // Esc instead of the button: the same one level
          await showList(); await vis(`.aad-side [data-chopen="qa-g1"]`).click(); await nap(900);
          assert.equal(await back(), '‹ Inbox');
          await page.keyboard.press('Escape'); await nap(700);
          s = await step('list-thread-esc'); assert.equal(s.side, over, 'Esc: the list'); assert.equal(s.back, '');
          await page.keyboard.press('Escape'); await nap(400);
        } else if (width >= 1200) {
          // full screen hides the list: the chat's Back shows it over the page, still full screen
          // (one window open: no arrangement buttons since wizard-ux issue 1813; its ⌥⇧F key stays)
          await page.keyboard.press('Alt+Shift+KeyF'); await nap(900);
          s = await step('list-thread-full'); assert.equal(s.back, '‹ Inbox', 'full screen: Back to the list');
          await page.keyboard.press('Escape'); await nap(700);
          s = await step('list-thread-full-esc', { mode: await page.evaluate(() => document.documentElement.dataset.aadMode || '') });
          assert.equal(s.side, 'over', 'the list over the page'); assert.equal(s.mode, 'full', 'still full screen');
          const box = await vis(`.aad-side [data-chopen="qa-g1"]`).boundingBox();
          assert.ok(box && box.height > 20 && box.width > 150, 'the list really shows: ' + JSON.stringify(box));
          await page.keyboard.press('Escape'); await nap(500);
          assert.notEqual(await side(), 'over', 'Esc again closes the list');
          if ((await page.evaluate(() => document.documentElement.dataset.aadMode || '')) === 'full') { await page.keyboard.press('Escape'); await nap(500); }
        }
        // root: more Esc presses never leave Wizard
        for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await nap(200); }
        assert.equal(page.url(), startUrl, 'root Back stays in Wizard'); assert.ok(await page.evaluate(() => !!window.__wux));
        // 4. A link trail (wizard-ux#2172): A → B → C, each Back one thread up, then the list's own Back as before.
        {
          const A = 'Weekend plans with a long title that has to fit the sidebar row', listName = listBeside ? '' : '‹ Inbox';
          const shows = (re, timeout = 8000) => page.waitForFunction(src => [...document.querySelectorAll('.ch-thread')].some(t => t.getClientRects().length && new RegExp(src).test(t.innerText)), re.source, { timeout });
          // (scrolled to the link with the mouse wheel, as a person reads: a scroll by code while the thread settles is not his place)
          const link = async sid => {
            const a = page.locator(`.ch-thread a[data-session="${sid}"]`).filter({ visible: true }).last();
            const m = await page.locator('.ch-thread .ch-msgs').filter({ visible: true }).first().boundingBox(), b = await a.boundingBox();
            if (m && b && (b.y < m.y + 40 || b.y > m.y + m.height - 40)) { await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2); await page.mouse.wheel(0, Math.round(b.y - (m.y + m.height / 2))); await nap(600); }
            await a.scrollIntoViewIfNeeded(); await nap(300); return a;
          };
          // the scroller of the thread on screen and its place (the reading position Back must keep)
          const place = () => page.evaluate(() => { const t = [...document.querySelectorAll('.ch-thread')].find(t => t.getClientRects().length), m = t?.querySelector('.ch-msgs'); return m ? Math.round(m.scrollTop) : -1; });
          const trailCase = async full => {
            await showList();
            await vis(`.aad-side [data-chopen="qa-g1"]`).click(); await shows(/Plan step 3/); await nap(900);
            if (full) { await page.keyboard.press('Alt+Shift+KeyF'); await nap(900); }
            const aBack = full ? '‹ Inbox' : listName;
            assert.equal(await back(), aBack, `${stem}: A from the list: its usual Back only`);
            const aLink = await link('qa-v1'), at = await place(); assert.ok(at > 0, `${stem}: A scrolled to the link (${at})`);
            await aLink.click();
            await shows(/They ship with the launch/); await nap(800);
            let s = await step(full ? 'link-b-full' : 'link-b');
            assert.equal(s.back, LINK_ON ? '‹ ' + A : aBack, `${stem}: B opened from A's link ${LINK_ON ? 'shows ‹ A' : 'switch off: as before'}`);
            if (!LINK_ON) { for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await nap(250); } return; }
            assert.equal(await page.evaluate(() => [...document.querySelectorAll('.aad-cback, .aad-oneback')].filter(b => !b.hidden && b.getClientRects().length).length), 1, `${stem}: one Back control in the header`);
            const btn = await page.evaluate(() => { const b = [...document.querySelectorAll('.aad-cback')].find(b => !b.hidden && b.getClientRects().length); return b && { label: b.getAttribute('aria-label'), left: Math.round(b.getBoundingClientRect().left), title: Math.round(document.querySelector('.aad-ctop .aad-tt')?.getBoundingClientRect().left || 0), w: Math.round(b.getBoundingClientRect().width) }; });
            assert.equal(btn.label, `Back to ${A} (Esc)`, 'the tooltip names A'); assert.ok(btn.left < btn.title, 'Back sits left of the title: ' + JSON.stringify(btn));
            // C from B: "‹ B"; Esc on C is B (with "‹ A"); the button on B is A at the place it was left
            await (await link('qa-l1')).click(); await shows(/press notes, the store listing/); await nap(800);
            s = await step(full ? 'link-c-full' : 'link-c'); assert.equal(s.back, '‹ Voice keys', `${stem}: C shows ‹ B`);
            await page.keyboard.press('Escape'); await shows(/They ship with the launch/); await nap(800);
            s = await step(full ? 'link-c-esc-full' : 'link-c-esc'); assert.equal(s.back, '‹ ' + A, `${stem}: Esc on C is B, ‹ A`);
            await vis('.aad-cback').click(); await shows(/Plan step 3/); await nap(1200);
            s = await step(full ? 'link-a-full' : 'link-a', { place: await place() });
            assert.equal(s.back, aBack, `${stem}: back on A: the trail is spent, its usual Back`);
            assert.ok(Math.abs(s.place - at) <= 40, `${stem}: A at the place it was left (${at} → ${s.place})`);
            if (full) assert.equal(await page.evaluate(() => document.documentElement.dataset.aadMode || ''), 'full', 'still full screen');
            for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await nap(250); }
            if ((await page.evaluate(() => document.documentElement.dataset.aadMode || '')) === 'full') { await page.keyboard.press('Escape'); await nap(500); }
          };
          await trailCase(false);
          if (width >= 1200) await trailCase(true);
          assert.equal(page.url(), startUrl, 'trail Back never leaves Wizard');
        }
        // 2. A channel: its feed, a post, Back to the feed, Back to the channel list.
        await showList();
        // (the sidebar's title ▾ is the way to a tag since wizard-ux#2097: no bottom Tags tab on the desktop)
        const pickTag = async id => { await vis('.aad-chan [data-chswitch]').click(); await vis(`#chatsSwitch [data-csview="#${id}"]`).click(); };
        const inboxList = () => page.evaluate(() => [...document.querySelectorAll('.aad-chan .ch-tbar [data-chswitch]')].some(b => b.getClientRects().length && /^Inbox/.test(b.innerText.trim())));
        await pickTag('launch');
        await vis('.aad-feed .ch-post-b[data-chopen="qa-p02"]').waitFor({ timeout: 8000 }); await nap(800);
        s = await step('feed'); assert.notEqual(s.side, 'over', 'the feed in front');
        assert.equal(s.back, listBeside ? '' : '‹ Inbox', `${stem}: the feed ${listBeside ? 'beside the channel list' : 'shows ‹ Inbox'}`);
        await vis('.aad-feed .ch-post-b[data-chopen="qa-p02"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread')].some(t => t.getClientRects().length && /Synthetic ask for Launch post 2/.test(t.innerText)), null, { timeout: 8000 }); await nap(700);
        s = await step('post'); assert.equal(s.back, '‹ 💬 Launch', 'a post: back to its channel at every width');
        await vis('.aad-cback, .aad-oneback').click();
        await vis('.aad-feed .ch-chan-feed').waitFor({ timeout: 5000 }); await nap(800);
        s = await step('post-back'); assert.equal(s.back, listBeside ? '' : '‹ Inbox', 'Back from the post: the feed');
        // Esc on the post too
        await vis('.aad-feed .ch-post-b[data-chopen="qa-p02"]').click(); await nap(900); assert.equal(await back(), '‹ 💬 Launch');
        await page.keyboard.press('Escape'); await vis('.aad-feed .ch-chan-feed').waitFor({ timeout: 5000 }); await nap(600);
        // 4b. (wizard-ux#2172) a post opened from the feed, then a link inside it: "‹ <post>" first, then "‹ # channel"
        if (LINK_ON) {
          await vis('.aad-feed .ch-post-b[data-chopen="qa-p02"]').click(); await nap(900); assert.equal(await back(), '‹ 💬 Launch');
          const a = page.locator('.ch-thread a[data-session="qa-v1"]').filter({ visible: true }).last(); await a.scrollIntoViewIfNeeded(); await a.click();
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread')].some(t => t.getClientRects().length && /They ship with the launch/.test(t.innerText)), null, { timeout: 8000 }); await nap(800);
          s = await step('post-link'); assert.equal(s.back, '‹ Launch post 2', `${stem}: a link in a post: ‹ <post> first`);
          await vis('.aad-cback').click();
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread')].some(t => t.getClientRects().length && /Synthetic ask for Launch post 2/.test(t.innerText)), null, { timeout: 8000 }); await nap(800);
          s = await step('post-link-back'); assert.equal(s.back, '‹ 💬 Launch', `${stem}: then ‹ # channel`);
          await page.keyboard.press('Escape'); await vis('.aad-feed .ch-chan-feed').waitFor({ timeout: 5000 }); await nap(600);
        }
        // Back from the feed: the Inbox list (as on the phone, wizard-ux#2097)
        if (!listBeside) await vis('.aad-cback, .aad-oneback').click(); else await page.keyboard.press('Escape');
        await nap(800);
        s = await step('feed-back');
        assert.ok(await inboxList(), 'the Inbox list');
        assert.equal(await page.locator('.aad-feed .ch-chan-feed').filter({ visible: true }).count(), 0, 'the feed closed');
        if (!listBeside) assert.equal(s.side, over, 'the list');
        // 3. (wizard-ux issue 1452) a channel left open on a wide window, then the window narrows: the list fills it, and
        // a channel picked there opens (it used to stay on the list: the feed behind it was already "seen")
        if (oneW) {
          const feedShows = (name, timeout = 8000) => page.waitForFunction(n => [...document.querySelectorAll('.aad-feed')].some(f => f.getClientRects().length && f.getBoundingClientRect().width > 200 && f.innerText.includes('Synthetic ask for ' + n)), name, { timeout });
          // (one more click if a list repaint swallowed the first, 1 run in ~20 here; the broken build never opens at all)
          const pick = async (id, name) => {
            await pickTag(id);
            if (!(await feedShows(name, 3000).then(() => true, () => false))) { await pickTag(id); await feedShows(name); }
          };
          await page.setViewportSize({ width: 1440, height: 820 }); await nap(900);
          await pick('launch', 'Launch post 2'); await nap(600);
          await page.setViewportSize({ width, height: 820 }); await nap(1000);
          await showList();
          s = await step('narrowed-list'); assert.equal(s.side, listBeside ? 'open' : 'full', `${stem}: the list after narrowing`);
          await pick('voice', 'Voice keys'); await nap(700);
          s = await step('narrowed-feed');
          assert.equal(s.side, listBeside ? 'open' : 'none', `${stem}: the channel picked after narrowing opens (the list does not stay over it)`);
          assert.equal(s.back, listBeside ? '' : '‹ Inbox', `${stem}: its Back names the Inbox list`);
          if (!listBeside) {
            await vis('.aad-cback, .aad-oneback').click(); await nap(700);
            s = await step('narrowed-feed-back'); assert.equal(s.side, 'full', 'Back: the list');
            assert.ok(await inboxList(), 'the Inbox list');
            await pick('launch', 'Launch post 2'); await nap(700);
            s = await step('narrowed-feed-again'); assert.equal(s.side, 'none', 'another channel opens too'); assert.equal(s.back, '‹ Inbox');
            await vis('.aad-cback, .aad-oneback').click(); await nap(700);
          }
        }
        for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await nap(200); }
        assert.equal(page.url(), startUrl, 'root Back stays in Wizard');
        // (the shell arms one guard entry on the first tap, app-services.js, so the browser's Back never leaves Wizard)
        assert.ok(await page.evaluate(() => history.length) <= hist + 1, 'no history steps beyond the shell\'s own guard');
        assert.equal(await page.evaluate(() => window.__qaSameDocument === true), true, 'the page never navigated');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 3).join(' | ')), steps: report.cases.map(c => ({ stem: c.stem, steps: c.steps.map(x => [x.name, x.side, x.back]) })) }));
  if (failed.length || report.cases.length !== SKINS.length * WIDTHS.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
