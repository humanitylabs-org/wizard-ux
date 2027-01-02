'use strict';
// humanitylabs-org/wizard-ux#3146 in a real browser (on for everyone since show-and-tell 18 Dec 2026, switch
// wizard/nebula-inbox-surfaces removed). The served shells (index.html?phone at 393x852, desktop.html at 1440x900
// and 900x800) on disposable synthetic chats (no box is reached): unread, read, an unread Needs you and a read
// Needs you chat, a saved Draft, a running send in Sent, and a folder (Trip). In Nebula the Inbox and the Trip
// folder measure:
//   header  = Base #05030C;   window behind the rows = #0C081A at 82% over Base (pixel #0B0717);
//   read row = #120C26 at its top;  unread row (ch-ib-cu, also the unread Needs you one and an alert group) = #1B1533 on
//   the phone, #1F1939 on the desktop (separate chat rows, wizard-ux#3477, on for everyone); unread titles bold.
// Selected (desktop) and Draft rows stay distinct from both fills; Needs you keeps its status dot.
// Unchanged controls: Sent still shows its running row; Inbox in obsidian-light and grove, and Nebula with a worn
// Look, never paint the Nebula fills. QA_OUT keeps screenshots + report.json.
// QA_PART=open-chat checks only the open chat's bar and fill (wizard-ux#3424), see openChatPart below: #281E42 in the AI
// apps Inbox, #312451 in Desks.
// QA_PLAYWRIGHT=<playwright> node tests/qa-nebula-inbox-surfaces.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://nebula-inbox-3146.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'nebula-inbox-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 6e4;
const READ = '#120c26', UNREAD = { phone: '#1b1533', desktop: '#1f1939' }, OPEN = '#281e42';
const rgbOf = h => h.slice(1).match(/../g).map(x => parseInt(x, 16)), like = (a, b) => dist(rgbOf(a), rgbOf(b)) <= 3;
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
const ROUTED = {}; // another agent's chats by agent id (tests/qa-separate-chat-rows.cjs fills it)
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function open(browser, { shell, W, H, skin, look, alerts, view = 'ai-apps', mix, first = 't6', pins = [], scale = 1 }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: W, height: H }, isMobile: phone, hasTouch: phone, deviceScaleFactor: scale, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, phone, now, view, mix }) => {
    if (window !== top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': view, ...(mix ? { 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) } : {}), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.chat.drafts.v1': JSON.stringify({ 'new:qa3146': { text: 'Ideas for the next review', files: [], at: now } }) })) localStorage.setItem(k, v);
  }, { skin, phone, now, view, mix });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: pins };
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
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') ? Object.entries(ROUTED[u.searchParams.get('agent')] || {}).map(([k, s]) => raw(k, s)) : Object.entries(T).map(([k, s]) => raw(k, s)), has_more: false } });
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
  else if (view === 'classic') await page.evaluate(() => __wux.openChatsList());
  if (first) await page.waitForFunction(id => document.querySelector(`.ch-list [data-chopen="${id}"]`), first, { timeout: 15000 });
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
      box: box(w), wrapBg: g.backgroundColor, wrapImg: g.backgroundImage, rowBg: row && getComputedStyle(row).backgroundColor, weight: row?.querySelector('.ch-ib-t') && getComputedStyle(row.querySelector('.ch-ib-t')).fontWeight,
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
  if (t.below + 24 < t.list.b - 150) add('window', [t.list.x + t.list.w / 2, t.below + 16]);
  else if (t.sec && t.sec.x - t.list.x >= 4) add('window', [t.list.x + 2, t.sec.y + 20]);
  for (const r of t.rows) add('row:' + r.id, [r.box.r - 24, r.box.y + 1.5]); // a row's named colour is its top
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
/* The open chat's bar (wizard-ux#3424), at 1440 and 900 px in the AI apps layout and in Desks. Measured as
 * painted, against the same page with its rules in core/chats.css set aside: the open row, and no other, has the bar (2 x 22 px, 4 px in, centred),
 * the stronger fill and a lighter icon rim; it follows the open chat through a click, never hover or keyboard focus; it is
 * there in Inbox, a folder, Sent, search and on an open draft; every other pixel of the list, and the phone, is the same. */
const rgb = h => h.slice(1).match(/../g).map(x => parseInt(x, 16));
const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
async function shots(page) {
  // one page with and without the open chat's own rules (the desktop `.cur` rules of core/chats.css)
  const set = on => page.evaluate(on => { const sheet = [...document.styleSheets].find(s => s.href?.endsWith('core/chats.css')); const rules = window.__ocb ||= [...sheet.cssRules].filter(r => /^html\[data-shell="desktop"\].*\.cur\b/.test(r.selectorText || '')).map(r => [r, r.selectorText]); for (const [r, sel] of rules) r.selectorText = on ? sel : 'x-none'; return rules.length; }, on);
  const shot = async () => (await page.screenshot({ animations: 'disabled' })).toString('base64');
  const on = await shot(); const rules = await set(false); assert.ok(rules >= 4 || !rules && !await page.evaluate(() => document.documentElement.dataset.shell === 'desktop'), 'the open-chat rules are found'); await nap(350); const off = await shot(); await set(true); await nap(350);
  return { on, off };
}
async function openRow(page) {
  const { on, off } = await shots(page);
  return page.evaluate(async ({ on, off }) => {
    const px = async b64 => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height); return { w: c.width, h: c.height, at: (i, j) => [...d.data.slice((Math.round(j) * d.width + Math.round(i)) * 4, (Math.round(j) * d.width + Math.round(i)) * 4 + 3)] }; };
    const A = await px(on), B = await px(off), same = (a, b, by = 1) => a.every((v, i) => Math.abs(v - b[i]) <= by);
    const wraps = [...document.querySelectorAll('.ch-list :is(.ch-row-wrap, .ch-draft)')].filter(n => n.getClientRects().length), bars = wraps.filter(n => getComputedStyle(n, '::after').width === '2px');
    const idOf = n => n.querySelector('[data-chopen], [data-chsentthread], [data-chdraft]')?.dataset, ids = bars.map(n => { const d = idOf(n); return d?.chopen || d?.chsentthread || d?.chdraft || '?'; });
    const r = bars[0]?.getBoundingClientRect(), all = wraps.map(n => n.getBoundingClientRect()); let outside = 0; const where = [];
    for (let j = Math.floor(Math.min(...all.map(q => q.top))); j < Math.min(A.h, Math.max(...all.map(q => q.bottom))); j++) for (let i = Math.floor(all[0].left); i < all[0].right; i++) { if (r && i >= Math.floor(r.left) && i < Math.ceil(r.right) && j >= Math.floor(r.top) && j < Math.ceil(r.bottom)) continue; if (!same(A.at(i, j), B.at(i, j), 8)) { /* (8: a repaint's own noise on round edges) */ outside++; if (where.length < 6) where.push([i, j, ...A.at(i, j), ...B.at(i, j)]); } }
    if (!r) return { ids, outside, where };
    const cy = Math.round(r.top + r.height / 2), fill = A.at(r.left + 7, cy), bar = A.at(r.left + 4, cy);
    const xs = [], ys = []; for (let i = 0; i < 12; i++) if (same(A.at(r.left + i, cy), bar)) xs.push(i);
    for (let j = 8; j < r.height - 8; j++) if (!same(A.at(r.left + 4, r.top + j), A.at(r.left + 7, r.top + j))) ys.push(j); // (a row's fill may shade from top to bottom)
    const av = bars[0].querySelector('.ch-ib-av'), a = av?.getBoundingClientRect();
    const row = bars[0].querySelector(':scope > .ch-row');
    return { ids, outside, where, fill, offFill: B.at(r.left + 7, cy), bar, xs, ys, h: r.height, rim: a && A.at(a.left, a.top + a.height / 2), offRim: a && B.at(a.left, a.top + a.height / 2),
      dots: bars[0].querySelectorAll('.ch-ib-mk .ch-chan-dot').length, time: (c => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); })(getComputedStyle(row.querySelector('time')).color), others: wraps.filter(n => n !== bars[0]).map(n => { const q = n.getBoundingClientRect(); return { u: n.classList.contains('ch-ib-cu'), px: A.at(q.right - 24, q.bottom - 6) }; }) };
  }, { on, off });
}
async function openChatPart(browser) {
  const report = [], skins = (process.env.QA_SKINS || 'nebula,obsidian-light,grove').split(',');
  const vis = (page, sel) => page.locator('.ch-list ' + sel).filter({ visible: true }).first(), hx = c => hex(c);
  for (const view of ['ai-apps', 'classic']) for (const [W, H] of [[1440, 900], [900, 800]]) for (const skin of skins) {
    const stem = `open-chat-${view}-${W}-${skin}`; if (process.env.QA_ONLY && !stem.includes(process.env.QA_ONLY)) continue;
    const e = { stem }; report.push(e); let ctx;
    try {
      const { context, page, errors } = await open(browser, { shell: 'desktop', W, H, skin, view }); ctx = context;
      const away = async () => { await page.mouse.move(W - 4, H / 2); await nap(400); };
      const go = async id => { await vis(page, `:is([data-chopen="${id}"], [data-chsentthread="${id}"])`).click(); await page.waitForFunction(id => [...document.querySelectorAll(`.ch-list .cur > :is([data-chopen="${id}"], [data-chsentthread="${id}"])`)].some(n => n.getClientRects().length), id, { timeout: 8000 }); await nap(700); await away(); };
      const check = async (id, where) => {
        const m = await openRow(page); (e.seen ||= {})[where] = { ids: m.ids, fill: m.fill && hx(m.fill), was: m.offFill && hx(m.offFill), bar: m.bar && hx(m.bar), rim: m.rim && hx(m.rim), rimWas: m.offRim && hx(m.offRim) };
        await page.screenshot({ path: path.join(out, `${stem}-${where}.png`) });
        assert.deepEqual(m.ids, [id], where + ': only the open chat has the bar'); assert.equal(m.outside, 0, where + ': no pixel outside the open row changed ' + JSON.stringify(m.where));
        assert.deepEqual(m.xs, [4, 5], where + ': 2 px wide, 4 px in'); assert.equal(m.ys.length, 22, where + ': 22 px high'); assert.ok(Math.abs((m.ys[0] + m.ys.at(-1) + 1) / 2 - m.h / 2) <= .5, where + ': centred ' + JSON.stringify([m.ys[0], m.ys.at(-1), m.h]));
        assert.ok(contrast(m.bar, m.fill) >= 3, where + ': the bar reads on its fill ' + contrast(m.bar, m.fill));
        if (!where.startsWith('draft')) assert.ok(contrast(m.time, m.fill) >= 4, where + ': the time still reads ' + contrast(m.time, m.fill));
        return m;
      };
      await page.screenshot({ path: path.join(out, `${stem}-none.png`) });
      await go('t4'); const a = await check('t4', 'inbox');
      // the AI apps Inbox draws separate rows (wizard-ux#3477): its open fill is #281E42 at the top, shading down
      const cards = view === 'ai-apps' && skin === 'nebula';
      for (const o of a.others.filter(o => o.u)) assert.ok(dist(a.fill, o.px) >= (cards ? 8 : 24), 'the open fill is clear of the unread one: ' + hx(a.fill) + ' / ' + hx(o.px));
      if (skin === 'nebula') { assert.ok(dist(a.bar, rgb('#b99bff')) <= 2, 'lavender ' + hx(a.bar)); assert.ok(dist(a.fill, rgb(cards ? OPEN : '#312451')) <= (cards ? 5 : 2), 'plum ' + hx(a.fill)); }
      if (view === 'ai-apps') assert.ok(dist(a.rim, a.fill) > dist(a.offRim, a.offFill), 'the rim stands out a little more');
      // hover and keyboard focus on another row leave the bar where it is
      await vis(page, '[data-chopen="t5"]').hover(); await vis(page, '[data-chopen="t6"]').focus(); await nap(300);
      assert.deepEqual((await openRow(page)).ids, ['t4'], 'hover and focus do not move it'); await page.evaluate(() => document.activeElement.blur()); await away();
      await go('t1'); await check('t1', 'moved');
      await go('t3'); assert.equal((await check('t3', 'needs-you')).dots, 1, 'the yellow decision dot stays');
      await vis(page, '[data-chtbsearch]').click(); await vis(page, '[data-chsearch]').fill('Menu'); await nap(900); await go('t6'); await check('t6', 'search');
      { // a new chat that is open is its draft's row
        await vis(page, '[data-chsclear]').click(); await vis(page, '[data-chtbsearch]').click(); await page.locator('[aria-label="New chat"]').filter({ visible: true }).last().click(); await nap(700);
        await page.locator('.pane-main textarea').filter({ visible: true }).first().fill('Packing list for the weekend'); await vis(page, '.ch-draft.cur').waitFor({ timeout: 8000 }); await away(); await check('new', 'draft');
        // a saved draft opened from the list takes the bar at once, not at the next poll
        await go('t1'); await vis(page, '.ch-draft > [data-chdraft]').click(); await vis(page, '.ch-draft.cur').waitFor({ timeout: 1500 });
        assert.equal(await page.locator('.ch-list .ch-row-wrap.cur').filter({ visible: true }).count(), 0, 'the chat left behind loses the bar'); await away(); await check('new', 'draft-opened');
      }
      assert.deepEqual(errors, [], 'no page errors'); e.pass = true;
    } catch (err) { e.fail = String(err && err.stack || err); await ctx?.pages()[0]?.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } finally { await ctx?.close(); }
  }
  // Smart inbox keeps read chats in Sent: the same rows there
  const t = { stem: 'open-chat-sent' }; report.push(t);
  try { const { context, page } = await open(browser, { shell: 'desktop', W: 1440, H: 900, skin: 'nebula', mix: { 'wizard/smart-inbox': true }, first: 't3' });
    await tapAt(page, false, '.ch-list [data-chpill="sent"]'); await vis(page, '[data-chopen="t4"]').click(); await nap(900); await page.mouse.move(1436, 450); await nap(300);
    const m = await openRow(page); await page.screenshot({ path: path.join(out, 'open-chat-sent.png') }); await context.close(); assert.deepEqual(m.ids, ['t4']); assert.equal(hx(m.fill), '#312451'); t.pass = true; } catch (err) { t.fail = String(err && err.stack || err); }
  const e = { stem: 'open-chat-phone' }; report.push(e);
  try { const { context, page } = await open(browser, { shell: 'phone', W: 393, H: 852, skin: 'nebula' }); const m = await openRow(page); await context.close(); assert.deepEqual(m, { ids: [], outside: 0, where: [] }, 'the phone is the same'); e.pass = true; } catch (err) { e.fail = String(err && err.stack || err); }
  return report;
}
const SIZES = [['phone', +(process.env.QA_PHONE_W || 393), 852], ['desktop', 1440, 900], ['desktop', 900, 800]];
// the Nebula row fills (their tops): no other skin, list or worn Look paints them
const ROLES = [READ, UNREAD.phone, UNREAD.desktop, OPEN];

module.exports = { open, pixels, tapAt, toFolder, hex, dist, contrast, T, SEEN, AGENTS, ROUTED, out, iso, now };
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [];
  if (process.env.QA_PART === 'open-chat') {
    const rows = await openChatPart(browser).finally(() => browser.close()); fs.writeFileSync(path.join(out, 'open-chat.json'), JSON.stringify(rows, null, 2));
    for (const e of rows) console.log((e.pass ? 'PASS ' : 'FAIL ') + e.stem + ' ' + JSON.stringify(e.seen || {}) + (e.fail ? '\n  ' + e.fail.split('\n').slice(0, 3).join('\n  ') : ''));
    process.exitCode = rows.every(e => e.pass) ? 0 : 1; return;
  }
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
          const b = await page.locator(sel).filter({ visible: true }).first().boundingBox(), at = [b.x + b.width - 24, b.y + 1.5];
          await page.mouse.move(...at); await nap(400);
          const stuck = hex((await pixels(page, [at]))[0]); assert.ok(like(stuck, READ), 'a read row under a stuck :hover keeps its normal fill: ' + stuck);
          assert.ok(like(e.row, READ), 'the tapped read row is back to its fill: ' + e.row); assert.ok(like(e.unread, UNREAD.phone), 'the unread row keeps its fill: ' + e.unread);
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
        assert.ok(like(e.alerts, UNREAD[shell]), 'alert group = unread fill: ' + e.alerts); assert.ok(like(m.px['row:t1'], UNREAD[shell]), 'unread chat = the same fill: ' + m.px['row:t1']);
        if (phone) return;
        const row = page.locator('.ch-list [data-chopen="t1"]').filter({ visible: true }).first(), b = await row.boundingBox(), at = [b.x + b.width - 24, b.y + 1.5];
        const px = async () => hex((await pixels(page, [at]))[0]);
        await page.mouse.move(b.x + 80, b.y + b.height / 2); await nap(400); e.hover = await px();
        await page.mouse.down(); await nap(250); e.press = await px(); await page.mouse.move(W - 4, H / 2); await page.mouse.up(); await nap(300);
        await row.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await nap(300);
        e.focus = await row.evaluate(n => { const g = getComputedStyle(n); return { on: document.activeElement === n, ring: n.matches(':focus-visible'), outline: g.outline, shadow: g.boxShadow }; });
        assert.ok(new Set([m.px['row:t1'], e.hover, e.press]).size === 3, 'hover and press each still show: ' + JSON.stringify(e));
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
        for (const r of read) { assert.ok(like(t.px['row:' + r.id], READ), `read row ${r.id}: ${t.px['row:' + r.id]}`); assert.ok(+r.weight < 600, `read ${r.id} not bold`); }
        for (const r of unread) { assert.ok(like(t.px['row:' + r.id], UNREAD[shell]), `unread row ${r.id}: ${t.px['row:' + r.id]}`); assert.ok(+r.weight >= 600, `unread ${r.id} bold`); }
        if (where === 'inbox') {
          const n3 = t.rows.find(r => r.id === 't3'), n5 = t.rows.find(r => r.id === 't5');
          assert.ok(n3?.u && n3.needs, 'the unread Needs you row is ch-ib-cu'); assert.ok(like(t.px['row:t3'], UNREAD[shell]), 'unread Needs you = unread fill: ' + t.px['row:t3']);
          if (n5 && !n5.cur) assert.ok(like(t.px['row:t5'], READ), 'read Needs you: ' + t.px['row:t5']);
          assert.ok(n3.dot, 'Needs you keeps a status dot colour');
          if (t.draft) { const d = t.px.draft, hx = h => h.slice(1).match(/../g).map(x => parseInt(x, 16)); e.draft = d; assert.ok(dist(hx(d), [16, 11, 33]) >= 12 && dist(hx(d), rgbOf(UNREAD[shell])) >= 8, 'Draft stays distinct: ' + d); }
          if (!phone) { const cur = t.rows.find(r => r.cur); assert.ok(cur, 'a selected row'); e.sel = t.px['row:' + cur.id]; const hx = h => h.slice(1).match(/../g).map(x => parseInt(x, 16));
            assert.ok(like(e.sel, OPEN), 'the open read row wears the open fill: ' + e.sel); assert.ok(+cur.weight < 600, 'and its regular title'); }
        }
      });
      ok(`${shell}-${W}-look-unchanged`, 'a worn Look: no Nebula role colours', () => {
        const t = nebula?.look; assert.ok(t, 'measured');
        for (const r of t.rows) { assert.equal(r.wrapImg, 'none', 'a worn Look does not paint the Nebula fills: ' + r.wrapImg); }
      });
      ok(`${shell}-${W}-sent-unchanged`, 'Sent: still shows its running row, no Nebula row fills', () => {
        const t = by(`${shell}-${W}-nebula-sent`)?.sent; assert.ok(t, 'measured');
        assert.ok(t.rows.length >= 1, 'Sent shows its row');
        for (const r of t.rows) assert.equal(r.wrapImg, 'none', 'Sent rows keep their own look: ' + r.wrapImg);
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
