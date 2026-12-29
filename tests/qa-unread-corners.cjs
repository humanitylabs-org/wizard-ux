'use strict';
// humanitylabs-org/wizard-ux#3340 in a real browser: the unread highlight in the AI Chats Inbox is round on all four
// corners, at the selected row's 12 px, wherever the row sits. The served shells (index.html?phone at 393x852,
// desktop.html at 1440x900 and 900x800), made-up chats only: an unread chat marked Draft on top, a read chat (selected
// on desktop) under it, two unread chats together (one with a Draft), a read one, an unread one last. For each unread row it reads painted pixels
// at every corner: the fill stops at the same place on all four. Rows stay the same height with no gap, a mouse
// hover keeps the shape, keyboard focus still shows its ring, and opening an unread chat clears its look and lowers the count.
// QA_WEB=<a main checkout's web> shows the old corners; QA_OUT keeps the shots; QA_ONLY=<phone|nebula|...> picks cases.
// QA_PLAYWRIGHT=<playwright> node tests/qa-unread-corners.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), origin = 'https://unread-corners-3340.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 6e4, SCALE = 2;
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const T = {
  c1: { title: 'Weekend trip ideas', at: now - 1 * M, draft: true },
  c2: { title: 'Newsletter outline', at: now - 18 * M, read: true },
  c3: { title: 'Project launch checklist', at: now - 28 * M },
  c4: { title: 'Garden plan for spring', at: now - 60 * M, draft: true },
  c5: { title: 'Pick a paint colour', at: now - 90 * M, read: true },
  c6: { title: 'Menu for Saturday', at: now - 120 * M },
};
const DRAFTS = Object.fromEntries(Object.entries(T).filter(([, s]) => s.draft).map(([id]) => ['direct:' + id, { text: 'Half a thought', files: [], at: now }]));
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Done.',
  latest_message: { role: 'assistant', content: 'Done.', timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), tags: [] });
const seen = () => ({ initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([, s]) => s.read).map(([id, s]) => ['direct:' + id, { messageCount: 2, status: 'completed', updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 6e4 }])) });

async function open(browser, { phone, W, H, skin }) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, shell, drafts }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.chat.drafts.v1': drafts })) localStorage.setItem(k, v);
  }, { skin, shell: phone ? 'phone' : 'desktop', drafts: JSON.stringify(DRAFTS) });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, json = j => r.fulfill({ json: j });
    if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) {
      if (p === '/wizard/thread-seen') return json({ ok: true, state: seen() });
      return p === '/wizard/v1/ui-preferences' ? json(prefs) : r.fulfill({ status: 405, json: { error: 'Made-up data only' } });
    }
    if (p === prefix + 'installed-apps.json') return json({ apps: [] });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/sent') return json({ rows: [], next: null, check: null });
    if (p === '/wizard/v1/agent-inbox') return json({ records: [], check: null, stay: [] });
    if (p === '/wizard/thread-seen') return json({ state: seen() });
    if (p === '/wizard/v1/ui-preferences') return json(prefs);
    if (p === '/wizard/v1/setup') return json({ first_run: false, seen: true });
    if (p === '/wizard/v1/agents') return json({ agents: AGENTS });
    if (p === '/wizard/v1/channels') return json({ schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: [], tags: true });
    if (p === '/wizard/v1/channels/read') return json({ schema: 'wizard.channel-reads/1', at: {} });
    if (p === '/wizard/v1/channels/tags') return json({ sessionId: u.searchParams.get('sessionId'), tags: [] });
    if (p === '/wizard/v1/boomerangs') return json({ reminders: [] });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/hermes/api/sessions') return json({ data: u.searchParams.get('agent') ? [] : Object.entries(T).map(([k, s]) => raw(k, s)), has_more: false });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p), s = m && T[decodeURIComponent(m[1])];
    if (m) return !s ? r.fulfill({ status: 404, json: {} }) : json(m[2] ? { messages: [{ role: 'user', content: 'Ask', timestamp: s.at / 1000 - 60 }, { role: 'assistant', content: 'Done.', timestamp: s.at / 1000 }] } : { session: raw(m[1], s) });
    return json(ownerRead(p));
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.waitForFunction(() => window.WizLive?.ok && WizLive.sessions.length >= 6, null, { timeout: 20000 });
  if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
  await row(page, 'c6').waitFor({ timeout: 15000 });
  await page.evaluate(() => document.fonts.ready); await nap(1000);
  return { context, page, errors };
}
const row = (page, id) => page.locator(`.ch-list .ch-ib-wrap > [data-chopen="${id}"]`).filter({ visible: true }).first();
const rows = page => page.evaluate(() => [...document.querySelectorAll('.ch-list .ch-ib-wrap')].filter(n => n.getClientRects().length).map(w => {
  const r = w.getBoundingClientRect(), b = w.firstElementChild;
  return { id: b.dataset.chopen, unread: w.classList.contains('ch-ib-cu'), cur: w.classList.contains('cur'), draft: !!w.querySelector('.ch-draft-tag'), x: r.x, y: r.y, w: r.width, h: r.height };
}));
const count = page => page.evaluate(() => [...document.querySelectorAll('.ch-tbar, .aad-ctop')].filter(n => n.getClientRects().length).map(n => +(/Inbox\s*(\d+)/.exec(n.innerText) || [])[1]).find(n => n >= 0)); // the header's "Inbox 4"
/* How far (CSS px) each corner's fill starts from the row's side, on the row's pixel lines just inside its top and
 * bottom (3 px in: clear of the 1 px divider). A 12 px round corner starts about 4 px in there; a square one at 0. */
async function corners(page, box) {
  const b64 = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ b64, box, S }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = (x, y) => [...g.getImageData(Math.floor(x * S), Math.floor(y * S), 1, 1).data.slice(0, 3)], o = {};
    for (const [v, y] of [['top', box.y + 3], ['bottom', box.y + box.h - 3.5]]) for (const side of ['left', 'right']) {
      const at = d => px(side === 'left' ? box.x + d : box.x + box.w - d - 1 / S, y), fill = at(20); let d = 0;
      while (d < 20 && Math.max(...at(d).map((n, i) => Math.abs(n - fill[i]))) > 2) d += 1 / S;
      o[v + '-' + side] = d;
    }
    return o;
  }, { b64, box, S: SCALE });
}
const round = (c, what) => { for (const [k, d] of Object.entries(c)) assert.ok(d >= 2.5 && d <= 5.5, `${what}: ${k} corner starts ${d} px in, a 12 px round one about 4: ${JSON.stringify(c)}`); };

(async () => {
  const browser = await chromium.launch(); let bad = 0;
  for (const [shell, W, H] of [['phone', 393, 852], ['desktop', 1440, 900], ['desktop', 900, 800]]) for (const skin of ['nebula', 'obsidian-light', 'signal']) {
    const stem = `${shell}-${W}-${skin}`, phone = shell === 'phone'; if (process.env.QA_ONLY && !stem.includes(process.env.QA_ONLY)) continue;
    const { context, page, errors } = await open(browser, { phone, W, H, skin }), fails = [], seenCorners = {};
    const check = async fn => { try { await fn(); } catch (e) { fails.push(e.message.split('\n')[0]); } };
    const away = async () => { if (!phone) { await page.mouse.move(W - 4, H / 2); await nap(300); } };
    try {
      if (!phone) await row(page, 'c2').click(); await nap(900); await away();
      const list = await rows(page), by = id => list.find(r => r.id === id);
      if (out) await page.screenshot({ path: path.join(out, stem + '.png') });
      await check(() => { assert.deepEqual(list.map(r => r.id), Object.keys(T)); assert.deepEqual(list.filter(r => r.unread).map(r => r.id), ['c1', 'c3', 'c4', 'c6']); assert.deepEqual(list.filter(r => r.draft).map(r => r.id), ['c1', 'c4']); if (!phone) assert.ok(by('c2').cur, 'c2 selected'); });
      await check(() => { for (const [i, r] of list.entries()) { assert.ok(Math.abs(r.h - list[0].h) < .1, 'same row height'); if (i) assert.ok(Math.abs(r.y - list[i - 1].y - list[i - 1].h) < .1, 'no gap between rows'); } });
      for (const r of list.filter(r => r.unread)) await check(async () => { seenCorners[r.id] = await corners(page, r); round(seenCorners[r.id], r.id); });
      if (!phone) {
        await check(async () => { const c = await corners(page, by('c2')); seenCorners.selected = c; assert.deepEqual(seenCorners.c3, c, 'the selected highlight has the same corners'); });
        await check(async () => { await page.mouse.move(by('c3').x + 80, by('c3').y + 30); await nap(300);
          // (the hover tint's own box: in a light skin the hovered fill is the read row's grey, so pixels can't tell)
          assert.deepEqual(await row(page, 'c3').evaluate(n => [n.matches(':hover'), getComputedStyle(n).borderRadius, getComputedStyle(n.parentElement).borderRadius]), [true, '12px', '12px'], 'hovered c3'); });
        await away();
        await check(async () => { await row(page, 'c1').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); const f = await row(page, 'c1').evaluate(n => ({ on: n.matches(':focus-visible'), o: getComputedStyle(n).outline })); seenCorners.focus = f.o; assert.ok(f.on && /(solid|auto)/.test(f.o), 'focus ring: ' + JSON.stringify(f)); if (out) await page.screenshot({ path: path.join(out, stem + '-focus.png') }); });
      }
      await check(async () => {
        const before = await count(page);
        if (phone) { await row(page, 'c1').tap(); await nap(900); await page.goBack(); } else await row(page, 'c1').click();
        await nap(900); const r = (await rows(page)).find(x => x.id === 'c1');
        assert.equal(before, 4, 'four unread, not ' + before); assert.equal(await count(page), 3, 'opening one lowers the count'); assert.equal(r.unread, false, 'and clears its look');
      });
      await check(() => assert.deepEqual(errors, []));
    } catch (e) { fails.push(String(e.stack || e)); } finally { await context.close(); }
    bad += !!fails.length; console.log((fails.length ? 'FAIL ' : 'PASS ') + stem + ' ' + JSON.stringify(seenCorners) + fails.map(f => '\n  ' + f).join(''));
  }
  await browser.close(); process.exitCode = bad ? 1 : 0;
})();
