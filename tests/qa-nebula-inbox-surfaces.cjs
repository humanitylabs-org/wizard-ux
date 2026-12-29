'use strict';
// humanitylabs-org/wizard-ux#3146 in a real browser (on for everyone since show-and-tell 18 Dec 2026, switch
// wizard/nebula-inbox-surfaces removed). The served shells (index.html?phone at 393x852, desktop.html at 1440x900
// and 900x800) on disposable synthetic chats (no box is reached): unread, read, an unread Needs you and a read
// Needs you chat, a saved Draft, a running send in Sent, and a folder (Trip). In Nebula the Inbox and the Trip
// folder measure:
//   header  = Base #05030C;   window behind the rows = #0C081A at 82% over Base (pixel #0B0717);
//   read row = #100B21;       unread row (ch-ib-cu, also the unread Needs you one and an alert group) = #231A45, or
//   #201A34 with the switch wizard/soft-unread-rows on (wizard-ux#3338, QA_SOFT=1); unread titles bold.
// Selected (desktop) and Draft rows stay distinct from both fills; Needs you keeps its status dot.
// Unchanged controls: Sent still shows its running row; Inbox in obsidian-light and grove, and Nebula with a worn
// Look, never paint the Nebula fills. QA_OUT keeps screenshots + report.json.
// QA_PLAYWRIGHT=<playwright> [QA_SOFT=1] node tests/qa-nebula-inbox-surfaces.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://nebula-inbox-3146.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'nebula-inbox-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 6e4;
const SOFT = process.env.QA_SOFT === '1', UNREAD = SOFT ? '#201a34' : '#231a45', UNREAD_RGB = SOFT ? [32, 26, 52] : [35, 26, 69];
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const T = {
  t1: { title: 'Project launch checklist', at: now - 1 * M, tags: ['trip'] },
  t2: { title: 'Newsletter outline and examples', at: now - 18 * M, tags: ['trip'], read: true },
  t3: { title: 'Plan a reusable design system', at: now - 28 * M, tags: [], attention: { state: 'needs_you', ask: 'Pick one' } },
  t4: { title: 'Daily Brief · Wednesday', at: now - 60 * M, tags: [], read: true },
  t5: { title: 'Pick a hotel for the trip', at: now - 90 * M, tags: ['trip'], read: true, attention: { state: 'needs_you', ask: 'Which one?' } },
  t6: { title: 'Menu text selection and actions', at: now - 120 * M, tags: [] },
  t8: { title: 'Phone voice search controls', at: now - 300 * M, tags: [], quiet: true, status: 'running' },
};
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'Done.', latest_message: { role: 'assistant', content: 'Done.', timestamp: s.at / 1000 }, last_assistant_at: iso(s.at),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.tags[0] ? { channel: s.tags[0] } : {}), tags: s.tags.slice() });
const SEEN = { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([, s]) => s.read).map(([id, s]) => ['direct:' + id, { messageCount: 2, status: 'completed', updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) };
// three unread alerts from one agent: one group row
const ALERTS = ['Backup finished late', 'Calendar restarted twice', 'Two new sign-ins'].map((title, i) => ({ id: 'qa-a' + i, title, message: title + '.', time: Math.floor(now / 1000) - 3600 * (i + 1), source: 'agent', priority: 3, read: false, archived: false }));
const SENT = [{ id: 'sent_' + 'b'.repeat(24), at: now - 300 * M, source: 'orb', text: 'Fix voice search', route: 'thread', decided_by: 'owner_words', rules_matched: [], tags: [], urgent: false, thread_id: 't8', record_id: null, state: 'running', wants_reply: false, quiet: true }];
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function open(browser, { shell, W, H, skin, look, alerts }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, phone, now, soft }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, ...(soft ? { 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/soft-unread-rows': true } }) } : {}),
      'wos.chat.drafts.v1': JSON.stringify({ 'new:qa3146': { text: 'Ideas for the next review', files: [], at: now } }) })) localStorage.setItem(k, v);
  }, { skin, phone, now, soft: SOFT });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: SEEN } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (alerts && p === '/notifications/api/items') return r.fulfill({ json: { items: ALERTS } });
    if (alerts && p === '/notifications/api/count') return r.fulfill({ json: { unread: ALERTS.length, needs: 0 } });
    if (alerts && p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (alerts && p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (alerts && p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: SEEN } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return look ? r.fulfill({ json: look }) : r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: CHANNELS.map(c => ({ ...c, count: Object.values(T).filter(t => t.tags.includes(c.id)).length })), tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
    if (p === '/wizard/v1/channels/tags') { const t = T[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t ? t.tags : [] } }); }
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
      const id = u.searchParams.get('channel'), data = Object.entries(T).filter(([, s]) => s.tags.includes(id)).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
      return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
    }
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') ? [] : Object.entries(T).map(([k, s]) => raw(k, s)), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const id = decodeURIComponent(m[1]), s = T[id]; if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask', timestamp: s.at / 1000 - 60 }, { role: 'assistant', content: 'Done.', timestamp: s.at / 1000 }] } : { session: raw(id, s) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await page.waitForFunction(() => window.WizLive?.ok && WizLive.sessions.length >= 5, null, { timeout: 15000 });
  if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
  await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="t6"]'), null, { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready); await nap(1200);
  await page.mouse.move(W - 4, H / 2); await nap(300);
  return { context, page, errors };
}
async function pixels(page, pts) {
  const b64 = (await page.screenshot()).toString('base64');
  return page.evaluate(async ({ b64, pts }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    return pts.map(([px, py]) => Array.from(x.getImageData(Math.round(px), Math.round(py), 1, 1).data.slice(0, 3)));
  }, { b64, pts });
}
// what the visible list paints: header, window, each row's empty right-bottom corner, titles, dots
const measure = async page => {
  const t = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('.ch-list')].filter(n => n.getClientRects().length), L = vis.find(n => n.querySelector('.ch-sec.ch-ib-tag')) || vis[0], box = n => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
    const bar = L.querySelector(':scope > .ch-tbar') || L.closest('.aad-feed')?.parentElement?.querySelector(':scope > .aad-ctop'), wraps = [...L.querySelectorAll('.ch-ib-wrap')].filter(n => n.getClientRects().length);
    const rows = wraps.map(w => { const row = w.querySelector(':scope > .ch-row'), g = getComputedStyle(w); return { id: row?.dataset.chopen || row?.dataset.chsentthread || (w.classList.contains('ch-al-wrap') ? 'alerts' : ''), u: w.classList.contains('ch-ib-cu'), needs: !!row?.classList.contains('needs'), cur: w.classList.contains('cur'),
      box: box(w), wrapBg: g.backgroundColor, rowBg: row && getComputedStyle(row).backgroundColor, weight: row?.querySelector('.ch-ib-t') && getComputedStyle(row.querySelector('.ch-ib-t')).fontWeight,
      dot: (d => d && getComputedStyle(d).backgroundColor)(row?.querySelector('.ch-ib-mk .ch-chan-dot, .ch-ib-mk span')) }; });
    const sec = wraps[0]?.closest('.ch-sec-b'), last = wraps.at(-1), lb = box(L), sb = sec && box(sec);
    const draft = L.querySelector('.ch-draft > .ch-row');
    const lg = getComputedStyle(L), bg = bar && getComputedStyle(bar), sg = sec && getComputedStyle(sec);
    return { list: lb, listBg: lg.backgroundColor + ' ' + lg.backgroundImage, bar: bar && box(bar), barBg: bg && bg.backgroundColor + ' ' + bg.backgroundImage, sec: sb, secBg: sg && sg.backgroundColor + ' ' + sg.backgroundImage,
      rows, below: last ? box(last).b : 0, probe: (() => { const o = []; let n = L; for (let i = 0; i < 4 && n; i++, n = n.parentElement) o.push(n.className + ' > ' + [...n.children].map(k => k.tagName + '.' + k.className + ':' + Math.round(k.getBoundingClientRect().height)).join(' | ')); return o; })(), draft: draft && box(draft), view: window.WizCore?.chatsSwitcher?.view?.() || '' };
  });
  const pts = [], at = [];
  const add = (k, p) => { at.push(k); pts.push(p); };
  if (t.bar) add('header', [t.bar.x + 3, t.bar.y + 3]);
  // the window: under the last row inside the list (empty list area), else beside the rows
  if (t.below + 24 < t.list.b - 110) add('window', [t.list.x + t.list.w / 2, t.below + 16]);
  else if (t.sec && t.sec.x - t.list.x >= 4) add('window', [t.list.x + 2, t.sec.y + 20]);
  for (const r of t.rows) add('row:' + r.id, [r.box.r - 24, r.box.b - 6]);
  if (t.draft) add('draft', [t.draft.x + 4, t.draft.y + t.draft.h / 2]);
  const px = await pixels(page, pts);
  t.px = Object.fromEntries(at.map((k, i) => [k, hex(px[i])]));
  return t;
};
const center = (page, sel) => page.evaluate(s => { const n = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); n?.scrollIntoView?.({ block: 'nearest' }); const r = n.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
const tapAt = async (page, phone, sel) => { const p = await center(page, sel); if (phone) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await nap(800); };
async function toFolder(page, phone) {
  const view = () => page.evaluate(() => window.WizCore?.chatsSwitcher?.view?.() || '');
  for (let i = 0; i < 4 && await view() !== '#trip'; i++) {
    if (phone) await tapAt(page, phone, '.sec-tile[data-sec="chats"]').catch(() => {});
    else await tapAt(page, phone, '.ch-list .ch-tbar [data-chswitch]').catch(() => {});
    await page.locator('#chatsSwitch [data-csview="#trip"]').filter({ visible: true }).first().waitFor({ timeout: 4000 }).catch(() => {});
    if (await page.locator('#chatsSwitch [data-csview="#trip"]').filter({ visible: true }).count()) await tapAt(page, phone, '#chatsSwitch [data-csview="#trip"]');
    await nap(900);
  }
  await page.waitForFunction(() => document.querySelector('.ch-list .ch-sec.ch-ib-tag [data-chopen="t2"]'), null, { timeout: 8000 });
  await page.mouse.move(5, 890); await nap(400);
}
const SIZES = [['phone', +(process.env.QA_PHONE_W || 393), 852], ['desktop', 1440, 900], ['desktop', 900, 800]];
const ROLES = ['#100b21', '#231a45', '#201a34'];

(async () => {
  const browser = await chromium.launch(), report = [];
  const run = async (stem, opts, fn) => {
    if (process.env.QA_ONLY && !stem.includes(process.env.QA_ONLY)) return;
    const entry = { stem, ...opts }; report.push(entry);
    try {
      const { context, page, errors } = await open(browser, opts);
      try { await fn(page, entry); entry.errors = errors; assert.deepEqual(errors, [], 'no page errors'); entry.pass = true; }
      finally { await context.close(); }
    } catch (e) { entry.fail = String(e && e.stack || e); }
  };
  try {
    for (const [shell, W, H] of SIZES) {
      const phone = shell === 'phone', base = { shell, W, H };
      await run(`${shell}-${W}-nebula`, { ...base, skin: 'nebula' }, async (page, e) => {
        if (!phone) { await page.locator('.ch-list [data-chopen="t4"]').filter({ visible: true }).first().click(); await nap(900); await page.mouse.move(W - 4, H / 2); await nap(300); }
        e.inbox = await measure(page); await page.screenshot({ path: path.join(out, `${e.stem}-inbox.png`) });
        // a worn Look (html[data-look], core/looks.js) keeps its own treatment: no Nebula role colours
        await page.evaluate(() => { document.documentElement.dataset.look = 'qa-look'; }); await nap(300);
        e.look = await measure(page);
        await page.evaluate(() => { delete document.documentElement.dataset.look; }); await nap(300);
        await toFolder(page, phone);
        e.folder = await measure(page); await page.screenshot({ path: path.join(out, `${e.stem}-folder.png`) });
      });
      await run(`${shell}-${W}-nebula-sent`, { ...base, skin: 'nebula' }, async (page, e) => {
        await tapAt(page, phone, '.ch-list [data-chpill="sent"]'); await page.mouse.move(W - 4, H / 2); await nap(600);
        e.sent = await measure(page); await page.screenshot({ path: path.join(out, `${e.stem}.png`) });
      });
      // wizard-ux#3278: after a tap and Back on a touch screen the read row is at its normal fill again (the hover
      // tint stuck to it and outshone the unread rows); a mouse still gets the hover tint.
      await run(`${shell}-${W}-nebula-after-tap`, { ...base, skin: 'nebula' }, async (page, e) => {
        const sel = '.ch-list [data-chopen="t2"]';
        if (phone) {
          await tapAt(page, phone, sel); await page.goBack(); await nap(900);
          const m = await measure(page);
          e.row = m.px['row:t2']; e.unread = m.px['row:t1'];
          // iOS keeps :hover on the last tapped row; hold a pointer there to stand in for it
          const b = await page.locator(sel).filter({ visible: true }).first().boundingBox(), at = [b.x + b.width - 24, b.y + b.height - 6];
          await page.mouse.move(...at); await nap(400);
          assert.equal(hex((await pixels(page, [at]))[0]), '#100b21', 'a read row under a stuck :hover keeps its normal fill');
          assert.equal(e.row, '#100b21', 'the tapped read row is back to Panel'); assert.equal(e.unread, UNREAD, 'the unread row keeps its fill');
        } else {
          const p = await center(page, sel); await page.mouse.move(p.x, p.y); await nap(400);
          assert.notEqual(await page.locator(sel).filter({ visible: true }).first().evaluate(n => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)', 'a mouse still gets the hover tint');
        }
      });
      // an unread alert group wears the same unread fill; on the desktop hover, press and focus still show on an unread row
      await run(`${shell}-${W}-nebula-alerts`, { ...base, skin: 'nebula', alerts: true }, async (page, e) => {
        await page.locator('.ch-list .ch-al-wrap').filter({ visible: true }).first().waitFor({ timeout: 10000 });
        const m = await measure(page); await page.screenshot({ path: path.join(out, `${e.stem}.png`) }); e.alerts = m.px['row:alerts'];
        assert.equal(m.rows.filter(x => x.id === 'alerts').length, 1, 'one group row');
        assert.equal(e.alerts, UNREAD, 'alert group = unread fill'); assert.equal(m.px['row:t1'], UNREAD, 'unread chat = the same fill');
        if (phone) return;
        const row = page.locator('.ch-list [data-chopen="t1"]').filter({ visible: true }).first(), b = await row.boundingBox(), at = [b.x + b.width - 24, b.y + b.height - 6];
        const px = async () => hex((await pixels(page, [at]))[0]);
        await page.mouse.move(b.x + 80, b.y + b.height / 2); await nap(400); e.hover = await px();
        await page.mouse.down(); await nap(250); e.press = await px(); await page.mouse.move(W - 4, H / 2); await page.mouse.up(); await nap(300);
        await row.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await nap(300);
        e.focus = await row.evaluate(n => { const g = getComputedStyle(n); return { on: document.activeElement === n, ring: n.matches(':focus-visible'), outline: g.outline, shadow: g.boxShadow }; });
        assert.ok(new Set([UNREAD, e.hover, e.press]).size === 3, 'hover and press each still show: ' + JSON.stringify(e));
        assert.ok(e.focus.on && e.focus.ring && !/ 0px$|none/.test(e.focus.outline), 'keyboard focus ring: ' + JSON.stringify(e.focus));
      });
      for (const skin of ['obsidian-light', 'grove']) {
        await run(`${shell}-${W}-${skin}`, { ...base, skin }, async (page, e) => { e.inbox = await measure(page); await page.screenshot({ path: path.join(out, `${e.stem}.png`) }); });
      }
    }
    const by = s => report.find(e => e.stem === s);
    const ok = (stem, what, fn) => { const e = { stem, what }; report.push(e); try { fn(e); e.pass = true; } catch (err) { e.fail = String(err && err.stack || err); } };
    for (const [shell, W] of SIZES) {
      const phone = shell === 'phone', nebula = by(`${shell}-${W}-nebula`);
      for (const where of ['inbox', 'folder']) ok(`${shell}-${W}-${where}-roles`, 'the four Nebula roles', e => {
        const t = nebula?.[where]; assert.ok(t, 'measured'); e.px = t.px; e.view = t.view;
        assert.equal(t.px.header, '#05030c', 'header = Base');
        assert.ok(t.px.window, 'a window point was measured'); assert.ok(dist(JSON.parse('[' + t.px.window.slice(1).match(/../g).map(h => parseInt(h, 16)) + ']'), [11, 7, 23]) <= 2, `window = #0C081A 82% over Base (#0b0717), got ${t.px.window}`);
        assert.match(t.listBg, /rgba\(12, 8, 26, 0\.82\)/, 'the window is the 82% material: ' + t.listBg); assert.match(t.listBg, /^rgba\(0, 0, 0, 0\)|rgb\(5, 3, 12\)/, 'over Base: ' + t.listBg);
        const plain = t.rows.filter(r => !r.cur);
        const read = plain.filter(r => !r.u), unread = plain.filter(r => r.u);
        assert.ok(read.length >= 1 && unread.length >= 1, 'both kinds of rows: ' + JSON.stringify(t.rows.map(r => [r.id, r.u])));
        for (const r of read) { assert.equal(t.px['row:' + r.id], '#100b21', `read row ${r.id} = Panel`); assert.ok(+r.weight < 600, `read ${r.id} not bold`); }
        for (const r of unread) { assert.equal(t.px['row:' + r.id], UNREAD, `unread row ${r.id} = unread fill`); assert.ok(+r.weight >= 600, `unread ${r.id} bold`); }
        if (where === 'inbox') {
          const n3 = t.rows.find(r => r.id === 't3'), n5 = t.rows.find(r => r.id === 't5');
          assert.ok(n3?.u && n3.needs, 'the unread Needs you row is ch-ib-cu'); assert.equal(t.px['row:t3'], UNREAD, 'unread Needs you = unread fill');
          if (n5 && !n5.cur) assert.equal(t.px['row:t5'], '#100b21', 'read Needs you = Panel');
          assert.ok(n3.dot, 'Needs you keeps a status dot colour');
          if (t.draft) { const d = t.px.draft, hx = h => h.slice(1).match(/../g).map(x => parseInt(x, 16)); e.draft = d; assert.ok(dist(hx(d), [16, 11, 33]) >= 12 && dist(hx(d), UNREAD_RGB) >= 8, 'Draft stays distinct: ' + d); }
          if (!phone) { const cur = t.rows.find(r => r.cur); assert.ok(cur, 'a selected row'); e.sel = t.px['row:' + cur.id]; const hx = h => h.slice(1).match(/../g).map(x => parseInt(x, 16));
            assert.ok(dist(hx(e.sel), [16, 11, 33]) >= 8 && dist(hx(e.sel), UNREAD_RGB) >= (SOFT ? 4 : 6), 'selected stays distinct: ' + e.sel);
            assert.equal(e.sel, '#221a39', 'the selected read row keeps its own wash'); assert.ok(+cur.weight < 600, 'and its regular title'); }
        }
      });
      ok(`${shell}-${W}-look-unchanged`, 'a worn Look: no Nebula role colours', () => {
        const t = nebula?.look; assert.ok(t, 'measured');
        for (const r of t.rows) { const px = hex((r.wrapBg.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number)); assert.ok(!ROLES.includes(px), 'a worn Look does not paint the Nebula fills: ' + px); }
      });
      ok(`${shell}-${W}-sent-unchanged`, 'Sent: still shows its running row, no Nebula row fills', () => {
        const t = by(`${shell}-${W}-nebula-sent`)?.sent; assert.ok(t, 'measured');
        assert.ok(t.rows.length >= 1, 'Sent shows its row');
        for (const r of t.rows) assert.ok(!ROLES.includes(hex((r.wrapBg.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number))), 'Sent rows keep their own look: ' + r.wrapBg);
      });
      for (const skin of ['obsidian-light', 'grove']) ok(`${shell}-${W}-${skin}-unchanged`, 'other skin: no Nebula role colours in the Inbox', () => {
        const t = by(`${shell}-${W}-${skin}`)?.inbox; assert.ok(t, 'measured');
        for (const r of t.rows) { const px = t.px['row:' + r.id]; assert.ok(px, 'measured: ' + r.id); assert.ok(!ROLES.includes(px), 'other skins keep their own fill: ' + JSON.stringify({ id: r.id, px })); }
      });
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  for (const e of report) console.log((e.pass ? 'PASS ' : 'FAIL ') + e.stem + (e.px ? ' ' + JSON.stringify(e.px) : '') + (e.alerts ? ' ' + JSON.stringify({ alerts: e.alerts, hover: e.hover, press: e.press, focus: e.focus }) : '') + (e.fail ? '\n  ' + e.fail.split('\n').slice(0, 3).join('\n  ') : ''));
  process.exitCode = report.every(e => e.pass) ? 0 : 1;
})();
