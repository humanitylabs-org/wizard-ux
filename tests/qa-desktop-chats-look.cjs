'use strict';
// humanitylabs-org/wizard-ux#3040 in a real browser: Lighter desktop Chats (switch wizard/desktop-chats-look, off by
// default). The AI apps desktop (desktop.html) at 1440x900, 1120x800 and 900x800 (below ONE.from) in Nebula and Light
// (obsidian-light), and every other skin at 1440x900 (QA_SKINS=a,b picks some), switch off and on, on disposable synthetic chats (no box is reached): unread, read, selected and a
// saved Draft row in Inbox, a running send in Sent (so Sent shows its count). With the switch on:
//   circles ~0.82x (0.78..0.86) of the off run, row height the same, a finer glyph stroke, glyph shape the same;
//   the hairline starts at the text column; the Draft fill differs from a selected row's and from a plain row's;
//   the Inbox / Sent bar sits centred before the + (gaps within 2 px, >= 8 px) and never overlaps it;
//   both tab words read at >= 4.5:1 on their own fill, with and without Sent's count;
//   keyboard: Shift+F10 on a focused row opens its actions; clicking Sent / Inbox switches the list.
// The phone (index.html?phone, 412x915): the rows, the circles and the bar compute the same with the switch on and off.
// QA_PLAYWRIGHT=<playwright> node tests/qa-desktop-chats-look.cjs; QA_OUT=<dir> keeps the screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-chats-look-3040.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-chats-look-evidence');
fs.mkdirSync(out, { recursive: true });
const SWITCH = 'wizard/desktop-chats-look';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SPACES = [{ id: 'ws', name: 'Workspace', emoji: '⚡', agent: 'hermes', threads: ['t1', 't3', 't5', 't6'], createdAt: iso(now - 9e8) },
  { id: 'st', name: 'Studio', emoji: '🌙', agent: 'hermes', threads: ['t2'], createdAt: iso(now - 9e8) }];
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'Done.', ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}) });
const ROWS = [
  { id: 't1', title: 'Project launch checklist', at: now - 60e3 },
  { id: 't2', title: 'Newsletter outline and examples', at: now - 18 * 6e4 },
  { id: 't3', title: 'Plan a reusable design system', at: now - 28 * 6e4, attention: { state: 'needs_you', ask: 'Pick one' } },
  { id: 't4', title: 'Daily Brief · Wednesday', at: now - 36e5 },
  { id: 't5', title: 'Menu text selection and actions', at: now - 2 * 36e5 },
  { id: 't8', title: 'Phone voice search controls', at: now - 5 * 36e5, quiet: true, status: 'running' },
].map(shape);
const S = (c, min, thread, text, extra) => ({ id: 'sent_' + c.repeat(24), at: now - min * 6e4, source: 'orb', text, route: 'thread', decided_by: 'owner_words', rules_matched: [], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'done', wants_reply: false, quiet: true, ...extra });
const SENT = count => [S('b', 300, 't8', 'Fix voice search', count ? { state: 'running' } : {})];
const ratio = (a, b) => { const L = ([r, g, b2]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b2); }; const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function open(browser, { shell = 'desktop', skin, on, W, H, count = true }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, mix, spaces, phone, now }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.chats.spaces.v1': JSON.stringify(spaces), 'wos.chat.drafts.v1': JSON.stringify({ 'new:qa3040': { text: 'Ideas for the next review', files: [], at: now } }),
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, defaultsOff: [] }) })) localStorage.setItem(k, v);
  }, { skin, mix: on ? { [SWITCH]: true } : {}, spaces: SPACES, phone, now });
  const prefs = { migrations: { 'launcher-seed-v1': true }, spaces: structuredClone(SPACES) }, refused = [];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      refused.push(method + ' ' + p); return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT(count), next: null, check: null } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const rows = ROWS.map(x => x.id === 't8' && !count ? { ...x, status: 'completed' } : x);
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') || u.searchParams.has('channel') ? [] : rows, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = rows.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask', timestamp: now / 1000 - 600 }, { role: 'assistant', content: 'Done.', timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await page.waitForFunction(() => window.WizLive?.ok && WizLive.sessions.length >= 3, null, { timeout: 15000 });
  if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
  await page.evaluate(() => document.fonts.ready); await nap(1000);
  await page.mouse.move(W - 4, H / 2); await nap(300);
  return { context, page, errors, refused };
}
// pixels of the page at viewport points, read back through a canvas
async function pixels(page, pts) {
  const b64 = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ b64, pts }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    return pts.map(([px, py]) => Array.from(x.getImageData(Math.round(px), Math.round(py), 1, 1).data.slice(0, 3)));
  }, { b64, pts });
}
const rgb = (page, color) => page.evaluate(color => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3)); }, color);
// the desktop pane, measured
const measure = page => page.evaluate(() => {
  const pane = document.querySelector('.aad-chan'), q = s => pane.querySelector(s), box = (n, what = '') => { if (!n) throw new Error('missing ' + what); const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const wrap = q('.ch-ib-wrap.ch-ib-slim:not(.cur) + .ch-ib-wrap.ch-ib-slim.ch-ti:not(.cur)'), row = wrap.querySelector('.ch-ib-row'), av = row.querySelector('.ch-ib-av'), svg = av.querySelector('svg');
  const bar = q('.ch-pbar'), fab = [...document.querySelectorAll('.aad-foot .aad-new, .aad-foot button')].find(n => n.getClientRects().length && /new/i.test(n.getAttribute('aria-label') || n.title || n.className));
  const draft = q('.ch-draft > .ch-row'), cur = q('.ch-ib-wrap.cur > .ch-ib-row');
  return { pane: box(pane, 'pane'), row: box(row, 'row'), av: box(av, 'av'), wrap: box(wrap, 'wrap'), bd: box(row.querySelector('.ch-ib-bd'), 'bd'), line: getComputedStyle(wrap, '::before').left,
    stroke: getComputedStyle(svg).strokeWidth, glyph: svg.innerHTML, bar: box(bar, 'bar'), fab: fab && box(fab), draft: draft && box(draft), draftEmo: draft && box(draft.querySelector(':scope > :is(.emo, .ch-topic-mark)'), 'draft picture'), cur: cur && box(cur),
    pills: [...bar.querySelectorAll('.ch-ppill')].map(p => ({ k: p.dataset.chpill, on: p.classList.contains('on'), box: box(p), color: getComputedStyle(p).color, badge: !!p.querySelector('.ch-pbadge') })) };
});

(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    const CASES = (process.env.QA_SKINS || '').split(',').filter(Boolean).map(k => [1440, 900, k]);
    if (!CASES.length) {
      for (const [W, H] of [[1440, 900], [1120, 800], [900, 800]]) for (const skin of ['nebula', 'obsidian-light']) CASES.push([W, H, skin]);
      for (const skin of ['grove', 'tide', 'ember', 'signal', 'novairecito', 'sepia', 'obsidian', 'landscapes', 'landscapes-light']) CASES.push([1440, 900, skin]);
    }
    for (const [W, H, skin] of CASES) {
      const entry = { stem: `desktop-${W}-${skin}`, errors: [] }; report.push(entry);
      try {
        const m = {};
        for (const on of [false, true]) {
          const { context, page, errors } = await open(browser, { skin, on, W, H });
          try {
            assert.equal((await page.evaluate(() => document.documentElement.dataset.tweaks || '')).split(' ').includes(SWITCH), on, 'the switch is ' + (on ? 'on' : 'off'));
            await page.locator('.aad-chan [data-chopen="t2"]').filter({ visible: true }).first().click(); await nap(900);
            await page.mouse.move(W - 4, H / 2); await nap(300);
            m[on] = await measure(page);
            const t = m[on];
            const [plain, selPx, draftPx, ...pillPx] = await pixels(page, [[t.row.x + 4, t.row.y + 4], t.cur ? [t.cur.x + 4, t.cur.y + t.cur.h / 2] : [0, 0], t.draft ? [t.draftEmo.x - 6, t.draft.y + t.draft.h / 2] : [0, 0],
              ...t.pills.map(p => [p.box.x + 8, p.box.y + p.box.h / 2])]);
            t.px = { plain, sel: selPx, draft: draftPx, pills: pillPx };
            t.contrast = [];
            for (const [i, p] of t.pills.entries()) t.contrast.push({ k: p.k, on: p.on, ratio: +ratio(await rgb(page, p.color), pillPx[i]).toFixed(2) });
            await page.screenshot({ path: path.join(out, `${entry.stem}-${on ? 'on' : 'off'}.png`) });
            if (on) {
              // keyboard: a focused row's Shift+F10 opens its actions; Escape closes them
              await page.locator('.aad-chan [data-chopen="t4"]').first().focus(); await page.keyboard.press('Shift+F10'); await nap(500);
              entry.sheet = await page.locator('.ch-sheet').filter({ visible: true }).count(); assert.ok(entry.sheet > 0, 'Shift+F10 opens the row\'s actions');
              await page.keyboard.press('Escape'); await nap(400);
              // tabs: Sent, then Inbox
              await page.locator('.aad-chan [data-chpill="sent"]').first().click(); await nap(600);
              assert.ok(await page.locator('.aad-chan [data-chsentthread="t8"]').filter({ visible: true }).count(), 'Sent lists its row');
              const sent = await page.evaluate(() => [...document.querySelectorAll('.aad-chan .ch-ppill')].map(p => { const r = p.getBoundingClientRect(); return { k: p.dataset.chpill, on: p.classList.contains('on'), x: r.x, y: r.y + r.height / 2, color: getComputedStyle(p).color }; }));
              const spx = await pixels(page, sent.map(p => [p.x + 8, p.y]));
              entry.sentContrast = [];
              for (const [i, p] of sent.entries()) entry.sentContrast.push({ k: p.k, on: p.on, ratio: +ratio(await rgb(page, p.color), spx[i]).toFixed(2) });
              assert.ok(entry.sentContrast.find(c => c.k === 'sent').on, 'Sent is the active tab');
              for (const c of entry.sentContrast) assert.ok(c.ratio >= 4.5, `on Sent: tab ${c.k} ${c.ratio}:1`);
              await page.screenshot({ path: path.join(out, `${entry.stem}-on-sent.png`) });
              const sentAv = await page.locator('.aad-chan [data-chsentthread="t8"] .ch-ib-av').first().boundingBox();
              entry.sentAv = sentAv && Math.round(sentAv.width); assert.equal(entry.sentAv, 40, 'Sent rows wear the same smaller circle');
              await page.locator('.aad-chan [data-chpill="inbox"]').first().click(); await nap(600);
              assert.ok(await page.locator('.aad-chan [data-chopen="t1"]').filter({ visible: true }).count(), 'back on Inbox');
            }
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        }
        const off = m.false, on = m.true;
        entry.av = [off.av.w, on.av.w]; entry.rowH = [off.row.h, on.row.h]; entry.stroke = [off.stroke, on.stroke];
        const k = on.av.w / off.av.w; entry.ratio = +k.toFixed(3);
        assert.ok(k >= 0.78 && k <= 0.86, 'circle about 0.82x: ' + k);
        assert.equal(Math.round(on.row.h), Math.round(off.row.h), 'row height unchanged');
        assert.ok(parseFloat(on.stroke) < parseFloat(off.stroke), 'finer glyph stroke');
        assert.equal(on.glyph, off.glyph, 'same glyph');
        entry.line = [on.line, Math.round(on.bd.x - on.wrap.x)];
        assert.equal(Math.round(parseFloat(on.line)), Math.round(on.bd.x - on.wrap.x), 'hairline starts at the text column');
        assert.ok(on.bd.x < off.bd.x, 'text moves left with the circle');
        assert.ok(on.draft && on.cur, 'a Draft and a selected row');
        assert.ok(Math.abs(on.draftEmo.x + on.draftEmo.w + 12 - on.bd.x) <= 2, 'the Draft text lines up with the rows');
        entry.fills = on.px; entry.draftVsSel = +dist(on.px.draft, on.px.sel).toFixed(1); entry.draftVsPlain = +dist(on.px.draft, on.px.plain).toFixed(1);
        assert.ok(entry.draftVsSel >= 18 && entry.draftVsPlain >= 30, 'the Draft fill stands apart from a selected row and a plain one: ' + JSON.stringify(on.px));
        const gapL = on.bar.x - on.pane.x, gapR = on.fab ? on.fab.x - on.bar.r : null;
        entry.gaps = [Math.round(gapL), gapR == null ? null : Math.round(gapR)];
        assert.ok(on.fab, 'the New chat + is there');
        assert.ok(gapR >= 8 && gapL >= 8, 'bar and + never overlap: ' + entry.gaps);
        assert.ok(Math.abs(gapL - gapR) <= 2, 'the bar is centred before the +: ' + entry.gaps);
        entry.contrast = on.contrast;
        for (const c of on.contrast) assert.ok(c.ratio >= 4.5, `tab ${c.k} (${c.on ? 'active' : 'other'}) ${c.ratio}:1`);
        assert.ok(on.pills.find(p => p.k === 'sent').badge, 'Sent shows its running count');
        entry.pass = true;
      } catch (e) { entry.fail = String(e && e.stack || e); }
    }
    // Sent with no count: the tab words still read
    {
      const entry = { stem: 'desktop-1440-nebula-nocount', errors: [] }; report.push(entry);
      try {
        const { context, page } = await open(browser, { skin: 'nebula', on: true, W: 1440, H: 900, count: false });
        try {
          const t = await measure(page), px = await pixels(page, t.pills.map(p => [p.box.x + 8, p.box.y + p.box.h / 2]));
          assert.ok(!t.pills.some(p => p.badge), 'no count');
          entry.contrast = [];
          for (const [i, p] of t.pills.entries()) entry.contrast.push({ k: p.k, on: p.on, ratio: +ratio(await rgb(page, p.color), px[i]).toFixed(2) });
          for (const c of entry.contrast) assert.ok(c.ratio >= 4.5, `tab ${c.k} ${c.ratio}:1`);
          entry.pass = true;
        } finally { await context.close(); }
      } catch (e) { entry.fail = String(e && e.stack || e); }
    }
    // The phone: nothing changes.
    for (const skin of ['nebula', 'obsidian-light']) {
      const entry = { stem: `phone-${skin}`, errors: [] }; report.push(entry);
      try {
        const got = {};
        for (const on of [false, true]) {
          const { context, page, errors } = await open(browser, { shell: 'phone', skin, on, W: 412, H: 915 });
          try {
            got[on] = await page.evaluate(() => {
              const pick = (n, ps) => { if (!n) return null; const g = getComputedStyle(n); return ps.map(p => g[p]).join('|'); };
              const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
              return ['.ch-ib-av', '.ch-ib-row', '.ch-ib-wrap', '.ch-sec.ch-ib > .ch-sec-b', '.ch-draft > .ch-row', '.ch-draft .emo', '.ch-pbar', '.ch-ppill.on', '.ch-ppill:not(.on)', '.ch-ib-av > svg']
                .map(s => [s, pick(list?.querySelector(s), ['width', 'height', 'left', 'right', 'background', 'color', 'strokeWidth', 'borderRadius', 'boxShadow', 'padding'])]);
            });
            await page.screenshot({ path: path.join(out, `${entry.stem}-${on ? 'on' : 'off'}.png`) });
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        }
        assert.ok(got.false.filter(([, v]) => v).length >= 6, 'the phone list painted');
        assert.deepEqual(got.true, got.false, 'the phone computes the same with the switch on');
        entry.pass = true;
      } catch (e) { entry.fail = String(e && e.stack || e); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  for (const e of report) console.log((e.pass ? 'PASS ' : 'FAIL ') + e.stem + ' ' + JSON.stringify({ ratio: e.ratio, rowH: e.rowH, gaps: e.gaps, contrast: e.contrast?.map(c => c.k + (c.on ? '*' : '') + ':' + c.ratio).join(' '), sentTab: e.sentContrast?.map(c => c.k + (c.on ? '*' : '') + ':' + c.ratio).join(' '), draftVsSel: e.draftVsSel }) + (e.fail ? '\n  ' + e.fail.split('\n').slice(0, 3).join('\n  ') : ''));
  process.exitCode = report.every(e => e.pass) ? 0 : 1;
})();
