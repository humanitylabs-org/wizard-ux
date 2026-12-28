'use strict';
// humanitylabs-org/wizard-ux#3296 in a real browser (switch wizard/draft-dividers, off by default). The served shells on
// disposable synthetic drafts and chats (no box is reached), phone and desktop (wide and narrow), Nebula and a light skin:
//   three drafts + chats: a 1 px line at each of the two draft boundaries, from the draft's title to the chat dividers' right
//   edge, none over the first or under the last, and 6 px of bare list before the first chat; one draft: the gap only;
//   no draft and no chats: nothing added. Draft rows keep their height, words, fill and controls. Open, Discard and the Tab order work.
//   Off: no line, no gap. QA_WEB serves another web/ (main's copy); QA_OUT keeps screenshots + report.json; QA_ONLY filters.
// QA_PLAYWRIGHT=<playwright> node tests/qa-draft-dividers.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://draft-dividers-3296.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'draft-dividers-evidence');
fs.mkdirSync(out, { recursive: true });
const SWITCH = 'wizard/draft-dividers', now = Date.now(), M = 6e4, iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const CHATS = [['c1', 'Planning the first workshop', 8], ['c2', 'Newsletter outline and examples', 20], ['c3', 'Phone voice search controls', 44]];
const DRAFTS = [['new:qa32961', 'Outline for the workshop', 1], ['new:qa32962', 'Notes for tomorrow', 2], ['new:qa32963', 'A few ideas for the next team meeting', 3]];
const raw = ([id, title, m]) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(now - m * M), updatedAt: iso(now - m * M), last_active: (now - m * M) / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'Done.', latest_message: { role: 'assistant', content: 'Done.', timestamp: (now - m * M) / 1000 }, last_assistant_at: iso(now - m * M), tags: [] });

async function open(browser, { shell, W, H, skin, on, drafts, chats }) {
  const phone = shell === 'phone', rows = CHATS.slice(0, chats);
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(s => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    const v = { 'wos.shell': s.shell, 'wux.shell': s.shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': s.skin,
      'wos.chat.drafts.v1': JSON.stringify(Object.fromEntries(s.drafts.map(([k, text, m]) => [k, { text, files: [], at: Date.now() - m * 6e4 - 5e3 }]))) };
    if (s.on) v['wos.skin-tweaks.v1'] = JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [s.id]: true } });
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x);
  }, { shell, skin, on, id: SWITCH, drafts: DRAFTS.slice(0, drafts) });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: [], tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') ? [] : rows.map(raw), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const c = rows.find(x => x[0] === decodeURIComponent(m[1])); if (!c) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask', timestamp: now / 1000 - 900 }, { role: 'assistant', content: 'Done.', timestamp: now / 1000 - 600 }] } : { session: raw(c) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await page.waitForFunction(n => window.WizLive?.ok && WizLive.sessions.length >= n, chats, { timeout: 15000 });
  if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
  await page.evaluate(() => document.fonts.ready); await nap(1200);
  await page.mouse.move(W - 4, H / 2); await nap(200);
  return { context, page, errors };
}

// every measured thing of the visible Inbox list
const measure = page => page.evaluate(() => {
  const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length), R = n => n.getBoundingClientRect();
  const line = n => { const g = getComputedStyle(n, '::before'), r = R(n); return g.content === 'none' || g.visibility === 'hidden' ? null : { x: r.x + parseFloat(g.left), r: r.right - parseFloat(g.right), y: r.y + parseFloat(g.top), h: parseFloat(g.height), pointer: g.pointerEvents }; };
  const drafts = [...L.querySelectorAll('.ch-draft')].map(n => { const r = R(n), row = n.querySelector('.ch-row'), x = n.querySelector('.ch-draft-x'), g = getComputedStyle(row);
    return { key: row.dataset.chdraft, text: row.innerText, y: r.y, b: r.bottom, h: r.height, title: R(n.querySelector('.tp b')).x, look: [g.backgroundColor, g.borderRadius, g.padding].join(' '), x: [R(x).x, R(x).y - r.y, R(x).width].join(), line: line(row) }; });
  const chats = [...L.querySelectorAll('.ch-ib-wrap')].map(n => ({ y: R(n).y, h: R(n).height, line: line(n) }));
  const s = L.querySelector('.ch-sec[data-sec="drafts"]');
  const c = L.querySelector('.ch-ib-wrap')?.closest('.ch-sec'); // the chat rows' card, with the 1 px edge a light skin draws on it
  return { drafts, chats, card: c ? R(c).y : null, margin: s ? getComputedStyle(s).marginBottom : null };
});
// The WCAG contrast of a painted line against the fill just under it, from the real pixels.
async function contrast(page, l) {
  const b64 = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ b64, l }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const k = img.width / innerWidth, lum = y => { const [r, gr, b] = [...g.getImageData(Math.round(((l.x + l.r) / 2) * k), Math.round(y * k), 1, 1).data].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * gr + .0722 * b; };
    const a = lum(l.y), b = lum(l.y + 4); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }, { b64, l });
}
// The painted colours down the edge at `y` (2 px above to 6 px under it), at each x.
async function ring(page, y, xs) {
  const b64 = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ b64, y, xs }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const k = img.width / innerWidth; return xs.map(x => Array.from({ length: 8 * k }, (_, i) => [...g.getImageData(Math.round(x * k), Math.round(y * k) - 2 * k + i, 1, 1).data].slice(0, 3).join()));
  }, { b64, y, xs });
}
const near = (a, b, what, by = 0.6) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} vs ${b}`);
const same = d => d.map(({ key, text, h, look, x }) => ({ key, text, h, look, x }));

(async () => {
  const browser = await chromium.launch(), report = [];
  const run = async (stem, opts, fn) => {
    if (process.env.QA_ONLY && !stem.includes(process.env.QA_ONLY)) return;
    const e = { stem }; report.push(e);
    try {
      const { context, page, errors } = await open(browser, opts);
      try { await fn(page, e); assert.deepEqual(errors, [], 'no page errors'); e.pass = true; }
      finally { await page.screenshot({ path: path.join(out, `${stem}.png`) }).catch(() => {}); await context.close(); }
    } catch (err) { e.fail = String(err && err.stack || err); }
    console.log((e.pass ? 'PASS ' : 'FAIL ') + stem + (e.note ? ' ' + e.note : '') + (e.fail ? '\n  ' + e.fail.split('\n').slice(0, 6).join('\n  ') : ''));
  };
  try {
    for (const [shell, W, H] of [['phone', 390, 844], ['desktop', 1440, 900], ['desktop', 900, 800]]) for (const skin of ['nebula', 'obsidian-light']) {
      const at = `${shell}-${W}-${skin}`, base = { shell, W, H, skin, drafts: 3, chats: 3 }; let off, none;
      await run(`${at}-off`, { ...base, on: false }, async page => {
        off = await measure(page); assert.equal(off.drafts.length, 3); assert.equal(off.chats.length, 3);
        assert.ok(off.drafts.every(d => !d.line), 'no line between drafts'); assert.equal(off.margin, '0px', 'no added space');
      });
      await run(`${at}-on`, { ...base, on: true }, async (page, e) => {
        const m = await measure(page), chat = m.chats[1].line;
        assert.equal(m.drafts.length, 3); assert.equal(m.drafts[0].line, null, 'nothing over the first draft');
        for (const i of [1, 2]) {
          const l = m.drafts[i].line; assert.ok(l, `a line over draft ${i + 1}`);
          near(l.x, m.drafts[i].title, 'starts at the title'); near(l.r, chat.r, "ends at the chat dividers' right edge"); near(l.y, m.drafts[i - 1].b, 'on the boundary');
          assert.equal(l.h, 1); assert.equal(l.pointer, 'none', 'the line takes no tap');
        }
        near(m.card - m.drafts[2].b, 6, 'space before the first chat');
        if (off) { assert.deepEqual(same(m.drafts), same(off.drafts), 'the drafts themselves are unchanged'); assert.deepEqual(m.chats.map(c => c.h), off.chats.map(c => c.h), 'chat rows unchanged'); near(m.chats[0].y - off.chats[0].y, 6, 'chats move down 6 px, nothing else'); }
        const a = await contrast(page, m.drafts[1].line), b = await contrast(page, chat); e.note = `contrast draft ${a.toFixed(2)} chat ${b.toFixed(2)}`;
        near(a, b, 'comparable contrast', 0.25); assert.ok(a > 1.1, 'visible');
      });
      await run(`${at}-one-draft`, { ...base, on: true, drafts: 1 }, async page => { const m = await measure(page); assert.equal(m.drafts.length, 1); assert.equal(m.drafts[0].line, null); near(m.card - m.drafts[0].b, 6, 'the gap only'); });
      await run(`${at}-no-drafts-off`, { ...base, on: false, drafts: 0 }, async page => { none = await measure(page); });
      await run(`${at}-no-drafts`, { ...base, on: true, drafts: 0 }, async page => { const m = await measure(page); assert.equal(m.drafts.length, 0); assert.equal(m.chats.length, 3); if (none) assert.deepEqual(m, none, 'no drafts: same as off'); });
      await run(`${at}-no-chats`, { ...base, on: true, chats: 0 }, async page => { const m = await measure(page); assert.equal(m.chats.length, 0); assert.equal(m.drafts.filter(d => d.line).length, 2); assert.equal(m.margin, '0px', 'no trailing gap'); });
      await run(`${at}-use`, { ...base, on: true }, async page => {
        const L = page.locator('.ch-list').filter({ visible: true }).first(), act = () => page.evaluate(() => document.activeElement.dataset.chdraft || 'x:' + document.activeElement.dataset.chdraftx);
        await L.locator('.ch-draft > .ch-row').first().focus(); const seen = [await act()];
        for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); seen.push(await act()); }
        assert.deepEqual(seen, DRAFTS.flatMap(([k]) => [k, 'x:' + k]), 'Tab goes draft, its Discard, next draft');
        for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab'); await nap(200);
        assert.equal(await act(), DRAFTS[1][0]);
        // the ring's top edge is the same colour where the line is and left of it: the line never cuts it
        const f = (await measure(page)).drafts[1]; assert.equal(f.line, null, 'the focused draft drops its line');
        const [over, beside] = await ring(page, f.y, [f.title + 60, f.title - 20]); assert.deepEqual(over, beside, 'the focus ring stays whole');
        assert.ok(over.some(c => c !== over[over.length - 1]), 'a focus ring is there'); await page.screenshot({ path: path.join(out, `${at}-focus.png`) });
        await L.locator('.ch-draft-x').nth(1).click(); await nap(700);
        const m = await measure(page); assert.deepEqual(m.drafts.map(d => d.key), [DRAFTS[0][0], DRAFTS[2][0]], 'Discard takes the middle draft away');
        assert.deepEqual(m.drafts.map(d => !!d.line), [false, true], 'one line for the two left'); near(m.card - m.drafts[1].b, 6, 'the gap stays');
        await L.locator('.ch-draft > .ch-row').nth(1).click(); await nap(900);
        assert.ok(await page.evaluate(t => [...document.querySelectorAll('textarea, [contenteditable="true"]')].some(n => n.getClientRects().length && (n.value ?? n.innerText).includes(t)), DRAFTS[2][1]), 'the draft opens in the composer');
      });
    }
    await run('phone-390-nebula-search', { shell: 'phone', W: 390, H: 844, skin: 'nebula', drafts: 3, chats: 3, on: true }, async page => {
      await page.locator('.ch-tbar button[aria-label*="earch"]').filter({ visible: true }).first().click(); await nap(400);
      await page.locator('[data-chsearch]').filter({ visible: true }).first().fill('o'); await nap(900);
      const n = await page.evaluate(() => [...document.querySelectorAll('.ch-search-results .ch-draft')].map(d => getComputedStyle(d.querySelector('.ch-row'), '::before').content));
      assert.ok(n.length >= 2, 'search lists drafts'); assert.ok(n.every(c => c === 'none'), 'search results keep their look');
    });
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  process.exitCode = report.length && report.every(e => e.pass) ? 0 : 1;
})();
