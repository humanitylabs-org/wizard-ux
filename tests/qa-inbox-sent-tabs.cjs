'use strict';
// AI chats list on the phone as two tabs, Inbox and Sent (wizard-ux issue 2483, on for everyone since its switch
// wizard/inbox-sent-tabs went), in a real browser on a disposable synthetic box (every write answered locally,
// nothing leaves the page). Phone 393x852 and 320x700 (QA_SIZES), Nebula and Light (QA_SKINS). Threads (Smart inbox off):
//   i-needs   finished, asks him (WizardOS tag)          Inbox
//   i-new     finished, unread result (Home tag)          Inbox
//   i-read    finished, read, he sent into it             Inbox only
//   i-long    finished, unread, a very long title         Inbox (ellipsis before the time)
//   s-run     running, he sent into it                    Sent, first, with the turning arc
//   s-run2    running, the agent started it               Sent, with the arc
//   a-old1/2  archived                                    only behind Sent's folded "Archived 2" row
//   a snoozed alert (read)                                Inbox's folded "Snoozed 1" row
//   a sent-only command (no thread)                       Sent, finished, no mark
//   one urgent alert record (agent inbox, kind alert)     the thin strip under the top bar on both tabs
// Asserts the issue's "Done when". Shots and report.json in QA_OUT.
// One list on desktop and phone (wizard-ux issue 2725, James, 9 Dec 2026: "Desktop and mobile UXes should update
// together"): then the desktop shell (desktop.html, the AI apps view's chats pane, windows QA_DESK_SIZES, default
// 420x800 and 1200x800) must draw the same tabs, the same Inbox and Sent rows and folds, the strip, and the same
// picture and row sizes as the phone at 393 px; any difference fails. QA_DESK_SIZES= skips it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-sent-tabs-2483.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-sent-tabs-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const SIZES = (process.env.QA_SIZES || '393x852,320x700').split(',').map(s => s.split('x').map(Number));
const ALERT = process.env.QA_ALERT !== '0';
const DESK_SIZES = (process.env.QA_DESK_SIZES ?? '420x800,1200x800').split(',').filter(Boolean).map(s => s.split('x').map(Number));
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'launch', agent: 'hermes', name: '🚀 WizardOS', order: 0 }, { id: 'home', agent: 'hermes', name: '🏠 Home', order: 1 },
  { id: 'alerts', agent: 'hermes', name: '🔔 Alerts', order: 2, kind: 'alerts' },
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const needs = ask => ({ state: 'needs_you', ask }), fyi = ask => ({ state: 'fyi', ask });
const LONG_T = 'A very long chat title about the spring launch plan, the venue, the guest list and the catering order for Saturday';
const T = {
  'i-needs': { title: 'Release notes for 0.3.531', at: now - 8 * M, channel: 'launch', attention: needs('Which date goes on the notes?'), msgs: [['user', 'Write the release notes', 0], ['assistant', 'Which date goes on the notes?', 30]], unseen: true },
  'i-new': { title: 'Book Saturday\u2019s ferry', at: now - 20 * M, channel: 'home', attention: fyi('The 9:00 sailing has four spots.'), msgs: [['user', 'Find a ferry', 0], ['assistant', 'The 9:00 sailing has four spots.', 30]], unseen: true },
  'i-read': { title: 'Grocery order for Saturday', at: now - 50 * M, attention: fyi('Ordered.'), msgs: [['user', 'Order groceries', 0], ['assistant', 'Ordered.', 30]] },
  'i-long': { title: LONG_T, at: now - 30 * M, attention: fyi('Here is the plan.'), msgs: [['user', 'Plan the launch', 0], ['assistant', 'Here is the plan.', 30]], unseen: true },
  's-run': { title: 'Booking the dentist', at: now - 3 * M, status: 'running', msgs: [['user', 'Book the dentist', 0]] },
  's-run2': { title: 'Morning scan of the news', at: now - 90 * M, status: 'running', msgs: [['user', 'Scan', 0]] },
  'a-old1': { title: 'Old launch notes', at: now - 6 * D, archived: true, channel: 'launch', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
  'a-old2': { title: 'Old ferry times', at: now - 7 * D, archived: true, msgs: [['user', 'Ferry', 0], ['assistant', 'Old ferry', 60]] },
};
const sid = c => 'sent_' + c.repeat(24);
const SENT = [['s-run', 'a', 'running'], ['i-read', 'b', 'done'], ['i-needs', 'c', 'done']].map(([t, c, state]) => ({ id: sid(c), at: T[t].at, source: 'typed', text: T[t].msgs[0][1], route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: t, record_id: null, state, wants_reply: true }))
  .concat([{ id: sid('d'), at: now - 40 * M, source: 'orb', text: 'Turn off the hallway lights', route: 'command', decided_by: 'owner_words', rules_matched: ['command'], tags: [], urgent: false, thread_id: null, record_id: null, state: 'done', wants_reply: false }]);
const NOTES = () => [{ id: 'qa-n-later', title: 'Parcel arrives tomorrow', message: 'The parcel from the bike shop arrives tomorrow between 9 and 12.', time: sec - 3 * 3600, source: 'agent', priority: 3, read: true, archived: false }];
const ALERTS = () => ALERT ? [{ id: 'inbox_' + 'e'.repeat(24), kind: 'alert', agent: 'hermes', thread_id: '', title: 'Front door left unlocked', ask: 'The front door has been unlocked for 20 minutes.', severity: 'high', state: 'new', created_at: sec - 120, updated_at: sec - 120 }] : [];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], archived: !!s.archived, startedAt: iso(s.at - 6e5),
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.attention ? { wizard_attention: s.attention } : {}),
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const seenRec = s => ({ updatedAt: iso(s.at), assistantActivityAt: iso(s.unseen ? s.at - M : s.at), seenAt: s.unseen ? 0 : now, messageCount: s.msgs.length, status: s.status || 'completed' });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).map(([id, s]) => [`direct:${id}`, seenRec(s)])) } });
const report = { origin, web, cases: [] };

// What a person sees: the top bar, the strip, every row and which list it is in, the folds and the bottom bar.
const VIEW_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const list = [...document.querySelectorAll('.ch-list')].find(seen); if (!list) return null;
  const box = n => { const r = n.getBoundingClientRect(); return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1), h: +r.height.toFixed(1), w: +r.width.toFixed(1) }; };
  const hit = n => { if (!n) return false; const r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, t = document.elementFromPoint(x, y); return !!t && (n === t || n.contains(t)); };
  const rows = [...list.querySelectorAll('[data-chopen], [data-chsent]')].filter(seen).map(b => {
    const wrap = b.closest('.ch-row-wrap') || b, t = wrap.querySelector('.ch-ib-t'), tm = wrap.querySelector('.ch-ib-meta time, time');
    return { id: b.dataset.chopen || 'sent:' + b.dataset.chsent, sec: b.closest('section.ch-sec[data-sec]')?.dataset.sec || '', arc: !!wrap.querySelector('svg.ch-sm-arc, .ch-spin'), mark: wrap.querySelector('.ch-ib-mk')?.dataset.mark ?? '',
      title: t ? { box: box(t), sw: t.scrollWidth, cw: t.clientWidth, ov: getComputedStyle(t).textOverflow, ws: getComputedStyle(t).whiteSpace } : null, time: tm ? box(tm) : null };
  });
  const secHeads = [...list.querySelectorAll('.ch-sec-h')].filter(seen).map(h => h.textContent.trim());
  const bar = list.querySelector('.ch-pbar'), pills = bar ? [...bar.querySelectorAll('[data-chpill]')].filter(seen).map(p => ({ k: p.dataset.chpill, text: p.textContent.trim(), box: box(p), sw: p.scrollWidth, cw: p.clientWidth })) : [];
  const fab = [...list.querySelectorAll(':scope > .ch-fab')].find(seen), tbar = list.querySelector(':scope > .ch-tbar');
  const strip = list.querySelector('.ch-alstrip'), cnt = tbar?.querySelector('.ch-tbar-n');
  const folds = [...list.querySelectorAll('.ch-sec-h')].filter(f => seen(f) && (f.dataset.chfold || /^(snoozed|archived)$/.test(f.dataset.sectoggle || ''))).map(f => ({ k: f.dataset.chfold || f.dataset.sectoggle, text: f.textContent.trim().replace(/\s+/g, ' '), box: box(f), cls: f.className, h: f.getBoundingClientRect().height, color: getComputedStyle(f).color, font: getComputedStyle(f).font }));
  const agentBar = [...document.querySelectorAll('[data-agent-titlebar]')].find(n => seen(n) && n.closest('.win, [data-win]')?.contains(list));
  return {
    rows, secHeads, folds, pills, bar: bar && seen(bar) ? { box: box(bar), hit: hit(bar.querySelector('[data-chpill]')) } : null,
    fab: fab ? { box: box(fab), radius: getComputedStyle(fab).borderTopLeftRadius, bg: getComputedStyle(fab).backgroundColor, ink: getComputedStyle(fab).color, path: fab.querySelector('svg')?.innerHTML || '' } : null,
    tbar: tbar ? { box: box(tbar), title: tbar.querySelector('.ch-tbar-t > span')?.textContent || tbar.querySelector('.ch-tbar-t')?.textContent.trim() || '', titleBox: box(tbar.querySelector('.ch-tbar-t > span') || tbar.querySelector('.ch-tbar-t')),
      count: cnt ? { text: cnt.textContent.trim(), box: box(cnt), bg: getComputedStyle(cnt).backgroundColor, color: getComputedStyle(cnt).color, h: cnt.getBoundingClientRect().height } : null,
      buttons: [...tbar.querySelectorAll('button')].filter(seen).map(b => b.getAttribute('aria-label') || b.textContent.trim()) } : null,
    strip: strip && seen(strip) ? { box: box(strip), text: strip.textContent.trim(), bg: getComputedStyle(strip).backgroundColor, color: getComputedStyle(strip).color } : null,
    agentBar: !!agentBar, view: bar?.dataset.pbarView || '',
    scrollTop: (() => { const s = list.querySelector(':scope > .ch-scroll'); return s ? box(s).top : 0; })(),
    listBg: getComputedStyle(list).backgroundColor, bodyBg: getComputedStyle(document.body).backgroundColor,
    dock: (() => { const d = list.querySelector('.ch-pdock'); return d ? getComputedStyle(d).backgroundImage : ''; })(),
  };
};

// What must be the same in both shells (wizard-ux issue 2725): the AI chats list that holds the pill bar.
const SAME_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const lists = [...document.querySelectorAll('.ch-list')].filter(seen), list = lists.find(l => l.querySelector(':scope > .ch-pdock .ch-pbar')) || lists[0];
  if (!list) return null;
  const px = n => Math.round(n.getBoundingClientRect().height), uniq = a => [...new Set(a)].sort((x, y) => x - y);
  const pills = [...list.querySelectorAll('.ch-pbar [data-chpill]')].filter(seen);
  const rows = [...list.querySelectorAll('.ch-ib-wrap.ch-ib-slim > .ch-row')].filter(seen), avs = [...list.querySelectorAll('.ch-ib-wrap.ch-ib-slim .ch-ib-av')].filter(seen);
  const from = [...list.querySelectorAll('.ch-ib-from')].filter(seen).map(n => n.textContent.trim() + ':' + getComputedStyle(n).color);
  return {
    ist: list.classList.contains('ch-ist'), view: list.querySelector('.ch-pbar')?.dataset.pbarView || '',
    tabs: pills.map(p => p.dataset.chpill + (p.getAttribute('aria-selected') === 'true' ? '*' : '')),
    equalTabs: pills.length === 2 && Math.abs(pills[0].getBoundingClientRect().width - pills[1].getBoundingClientRect().width) <= 0.5,
    clipped: pills.filter(p => p.scrollWidth > p.clientWidth + 1).map(p => p.dataset.chpill),
    title: (t => { if (!t) return ''; const c = t.cloneNode(true); c.querySelectorAll('.ch-tbar-n').forEach(n => n.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); })(list.querySelector(':scope > .ch-tbar .ch-tbar-t')),
    count: (n => n && seen(n) ? n.textContent.trim() + ':' + getComputedStyle(n).backgroundColor : '')(list.querySelector(':scope > .ch-tbar .ch-tbar-n')),
    tools: [...list.querySelectorAll(':scope > .ch-tbar button')].filter(seen).map(b => b.getAttribute('aria-label') || '').filter(l => /^(Search chats|Filter and sort)$/.test(l)),
    strip: (n => n && seen(n) ? n.textContent.trim() + ':' + px(n) : '')(list.querySelector(':scope > .ch-alstrip')),
    rows: [...list.querySelectorAll('[data-chopen], [data-chsent]')].filter(seen).map(b => (b.closest('section.ch-sec[data-sec]')?.dataset.sec || '') + ':' + (b.dataset.chopen || 'sent')),
    folds: [...list.querySelectorAll('.ch-sec-h[data-chfold], .ch-sec-h[data-sectoggle]')].filter(seen).map(f => (f.dataset.chfold || f.dataset.sectoggle) + ' ' + f.textContent.trim().replace(/\s+/g, ' ')),
    lastIsArchived: !!list.querySelector(':scope > .ch-scroll > :last-child [data-chfold="archived"]'),
    pictures: uniq(avs.map(px)), pictureW: uniq(avs.map(n => Math.round(n.getBoundingClientRect().width))), rowH: uniq(rows.map(px)), tints: from,
  };
};

async function boot(browser, skin, [vw, vh], entry, desk = false) {
  const threads = JSON.parse(JSON.stringify(T)), writes = [];
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, serviceWorkers: 'block', colorScheme: skin.includes('light') ? 'light' : 'dark', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  // Smart inbox off in Nebula (a finished chat he sent into is Inbox's), on in Light (Inbox holds only what blocks him).
  const mix = { ...(entry.smart ? { 'wizard/smart-inbox': true } : {}) };
  await context.addInitScript(({ skin, mix, shell }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
  }, { skin, mix, shell: desk ? 'desktop' : 'phone' });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      writes.push({ method, path: p, body: q.postData() || '' });
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES() } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: 0, needs: 0 } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { owner: { name: 'Robert Example' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: u.searchParams.get('kind') === 'alert' ? { records: ALERTS() } : { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.channel === c.id).length })), tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
    if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
      const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
      return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
    }
    if (p === '/wizard/hermes/api/sessions') {
      const ag = u.searchParams.get('agent') || '';
      if (ag && ag !== 'hermes') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
    }
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) {
      const id = decodeURIComponent(m[1]), s = threads[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
      const t0 = s.at / 1000 - 600;
      return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
    }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
  if (desk) {
    await page.goto(origin + prefix + 'desktop.html');
    await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    return { context, page, writes };
  }
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, writes };
}

(async () => {
  const browser = await chromium.launch(), PHONE = {};
  try {
    for (const size of SIZES) for (const skin of SKINS) {
      const stem = `${size.join('x')}-${skin}`, entry = { stem, smart: skin.includes('light'), errors: [], steps: {} }; report.cases.push(entry);
      const { context, page, writes } = await boot(browser, skin, size, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps, view = () => page.evaluate(VIEW_JS), [VW] = size;
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const tap = async sel => { await vis(sel).scrollIntoViewIfNeeded(); const b = await vis(sel).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await nap(900); };
        await page.evaluate(() => __wos.openSheet('inbox'));
        await vis('[data-chopen="i-needs"]').waitFor({ timeout: 20000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && window.WizLive?.agentInbox?.alerts, null, { timeout: 15000 }); await nap(1500);
        S.inbox = await view(); await shot('1-inbox');
        // New chat button: always the plain plus (wizard-ux issue 2502, on for everyone).
        const fabPath = () => page.evaluate(() => [...document.querySelectorAll('.ch-list > .ch-fab')].find(n => n.getClientRects().length)?.querySelector('svg')?.innerHTML || '');
        A.ok(/^<path d="M12 5v14M5 12h14"><\/path>$/.test(await fabPath()), 'the New chat button draws a plain centred plus ' + (await fabPath()));
        await tap('[data-chpill="sent"]'); await vis('[data-chopen="s-run"]').waitFor({ timeout: 8000 }).catch(() => {}); await nap(700);
        S.sent = await view(); await shot('2-sent');
        const ids = v => v.rows.map(r => r.id), sr0 = x => x.sent.rows;
        // 1. Two equal tabs, no label cut, clear of the +, centred between the left edge and the +.
        for (const [k, v] of [['inbox', S.inbox], ['sent', S.sent]]) {
          A.deepEqual(v.pills.map(p => p.k), ['inbox', 'sent'], `${k}: Inbox and Sent only`);
          A.ok(v.bar && v.bar.hit, `${k}: the bar is on screen and not covered`);
          const [a, b] = v.pills; A.ok(Math.abs(a.box.w - b.box.w) <= 0.5, `${k}: two equal tabs ${a.box.w} ${b.box.w}`);
          for (const p of v.pills) A.ok(p.sw <= p.cw + 1, `${k}: "${p.text}" not cut`);
          A.ok(v.fab && v.bar.box.right <= v.fab.box.left - 4, `${k}: the bar never touches the + ${JSON.stringify([v.bar.box, v.fab?.box])}`);
          if (VW >= 393) { A.ok(Math.abs(v.bar.box.w - 224) <= 1 && Math.abs(v.bar.box.h - 36) <= 1, `${k}: bar 224 x 36 ${JSON.stringify(v.bar.box)}`); A.ok(Math.abs(a.box.w - 112) <= 1, `${k}: 112 px tabs`); }
          A.ok(Math.abs(v.bar.box.left - (v.fab.box.left - v.bar.box.right)) <= 1.5, `${k}: centred between the edge and the + ${v.bar.box.left} vs ${v.fab.box.left - v.bar.box.right}`);
          // New chat: round, 52 px, pale face, dark ink, a plain centred plus.
          A.ok(Math.abs(v.fab.box.w - 52) <= 0.5 && Math.abs(v.fab.box.h - 52) <= 0.5, `${k}: 52 px + ${JSON.stringify(v.fab.box)}`);
          A.ok(/^<path d="M12 5v14M5 12h14"><\/path>$/.test(v.fab.path), `${k}: plain plus, no bubble or pen ${v.fab.path}`);
          // Chrome may report a color(srgb ...) function (core/inbox-sent-tabs.css) instead of rgb(); accept either.
          A.match(v.fab.bg, /^(rgb\(229, 220, 255\)|color\(srgb 0\.898[0-9]* 0\.862[0-9]* 1\))$/, `${k}: pale face ${v.fab.bg}`);
          A.match(v.fab.ink, /^(rgb\(23, 18, 31\)|color\(srgb 0\.090[0-9]* 0\.070[0-9]* 0\.121[0-9]*\))$/, `${k}: dark ink ${v.fab.ink}`);
          // One top bar: the title, search and filter; no agent title row over it.
          A.ok(v.tbar, `${k}: the top bar`); A.equal(v.agentBar, false, `${k}: no agent title row above the list`);
          A.ok(v.tbar.buttons.includes('Search chats') && v.tbar.buttons.includes('Filter and sort'), `${k}: search and filter at the top right ${JSON.stringify(v.tbar.buttons)}`);
          // The strip under the top bar while an urgent alert waits.
          if (ALERT) { A.ok(v.strip, `${k}: the urgent alert strip`); A.ok(Math.abs(v.strip.box.h - 33) <= 1, `${k}: 33 px strip ${v.strip.box.h}`); A.ok(Math.abs(v.strip.box.top - v.tbar.box.bottom) <= 1, `${k}: directly under the top bar`); A.equal(v.strip.box.w, VW, `${k}: full width`); A.match(v.strip.text, /Front door left unlocked/); }
          else { A.equal(v.strip, null, `${k}: no strip without an urgent alert`); A.ok(Math.abs(v.scrollTop - v.tbar.box.bottom) <= 1, `${k}: the list starts right under the top bar`); }
        }
        A.equal(S.inbox.tbar.title, 'Inbox'); A.equal(S.sent.tbar.title, 'Sent');
        A.ok(S.inbox.tbar.count, 'Inbox shows its count'); A.equal(S.sent.tbar.count, null, 'Sent shows no count');
        A.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(S.inbox.tbar.count.bg), 'a plain number, no pill ' + S.inbox.tbar.count.bg);
        A.ok(Math.abs(S.inbox.tbar.count.box.left - S.inbox.tbar.titleBox.right - 6) <= 1, `6 px after the title ${S.inbox.tbar.count.box.left - S.inbox.tbar.titleBox.right}`);
        A.ok(S.inbox.tbar.count.h < 24, 'the count never wraps ' + S.inbox.tbar.count.h);
        // 2. No chat in both lists.
        const both = ids(S.inbox).filter(x => ids(S.sent).includes(x)); A.deepEqual(both, [], 'no chat is listed in both Inbox and Sent');
        if (!entry.smart) A.ok(ids(S.inbox).includes('i-read'), 'a read chat he sent into stays in Inbox (Smart inbox off)');
        else A.ok(ids(S.sent).includes('i-new') && sr0(S).some(r => !r.arc), 'Smart inbox on: a finished chat it sends out of Inbox is in Sent, after the working ones');
        A.equal(S.inbox.folds[0] && S.sent.folds[0] && S.inbox.folds[0].cls === S.sent.folds[0].cls && S.inbox.folds[0].font === S.sent.folds[0].font && S.inbox.folds[0].color === S.sent.folds[0].color, true, 'Archived drawn like Snoozed');
        // 3. Sent: no Working or Done heading; working rows first with the arc, finished rows no mark.
        A.deepEqual(S.sent.secHeads.filter(h => /^(Working|Done|Processed)/.test(h)), [], 'Sent has no Working or Done heading ' + JSON.stringify(S.sent.secHeads));
        const sr = S.sent.rows, firstDone = sr.findIndex(r => !r.arc), lastRun = sr.map(r => r.arc).lastIndexOf(true);
        A.ok(sr.find(r => r.id === 's-run')?.arc && sr.find(r => r.id === 's-run2')?.arc, 'working chats show the arc ' + JSON.stringify(sr));
        A.ok(lastRun < firstDone || firstDone < 0, 'working rows sort above finished ones ' + JSON.stringify(sr.map(r => [r.id, r.arc])));
        A.ok(sr.filter(r => !r.arc).every(r => !r.mark), 'finished rows carry no mark');
        // 4. Folded rows: Snoozed at the foot of Inbox only, Archived at the foot of Sent only.
        A.deepEqual(S.inbox.folds.map(f => f.k), ['snoozed'], 'Inbox: only the Snoozed fold ' + JSON.stringify(S.inbox.folds));
        A.deepEqual(S.sent.folds.map(f => f.k), ['archived'], 'Sent: only the Archived fold ' + JSON.stringify(S.sent.folds));
        A.match(S.inbox.folds[0].text, /^Snoozed\s*1/); A.match(S.sent.folds[0].text, /^Archived\s*2/);
        A.ok(!ids(S.sent).some(x => x.startsWith('a-')) && !ids(S.inbox).some(x => x.startsWith('a-')), 'archived chats are folded away');
        // 5. A long title ends in an ellipsis before the time.
        const lg = S.inbox.rows.concat(S.sent.rows).find(r => r.id === 'i-long');
        A.ok(lg && lg.title.ov === 'ellipsis' && lg.title.sw > lg.title.cw, 'long title ends in an ellipsis ' + JSON.stringify(lg?.title));
        A.ok(!lg.time || lg.title.box.right <= lg.time.left + 1 || lg.title.box.top >= lg.time.bottom - 1, 'the title stops before the time');
        // 6. One page colour; the fade behind the bar ends in it.
        A.ok(!/--wz-panel/.test(S.inbox.dock), 'the fade ends in the page colour');
        // The urgent strip opens the alerts; Archived opens the archived list from Sent's fold.
        if (ALERT) {
          await tap('.ch-alstrip'); S.alerts = await view(); await shot('4-alerts');
          A.ok(await page.evaluate(() => /Front door left unlocked/.test([...document.querySelectorAll('.ch-list .ch-alerts')].find(n => n.getClientRects().length)?.textContent || '')), 'a tap on the strip opens the alerts (the Alerts tag, its waiting alerts on top)');
          A.equal(await page.evaluate(() => [...document.querySelectorAll('.ch-list .ch-empty')].some(n => n.getClientRects().length)), false, 'no "No chats in Alerts" under the alerts');
          await page.evaluate(() => history.back()); await nap(900);
          if (!(await page.locator('[data-chpill="sent"]').filter({ visible: true }).count())) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(900); }
          await tap('[data-chpill="sent"]');
        }
        await tap('[data-chfold="archived"]'); S.arch = await view(); await shot('5-archived');
        A.ok(ids(S.arch).includes('a-old1') && ids(S.arch).includes('a-old2'), 'Archived row opens the archived list ' + JSON.stringify(ids(S.arch)));
        A.deepEqual(S.arch.pills.map(p => p.k), ['inbox', 'sent'], 'Archived keeps the two tabs');
        // Back from Archived (opened from Sent) returns to Sent; so does a swipe to the right.
        await page.evaluate(() => history.back()); await nap(1000); S.back = await view();
        A.equal(S.back.tbar?.title, 'Sent', 'Back from Archived: Sent ' + JSON.stringify(S.back.tbar)); A.ok(ids(S.back).includes('s-run'));
        await tap('[data-chfold="archived"]');
        const cdp = await context.newCDPSession(page), y = Math.round(size[1] / 3);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 40, y }] });
        for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 40 + i * 22, y }] }); await nap(16); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(1200);
        S.swiped = await view(); await shot('6-swiped-back');
        A.equal(S.swiped.tbar?.title, 'Sent', 'a swipe right on Archived goes back to Sent ' + JSON.stringify(S.swiped.tbar));
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.writes = writes.filter(w => !/ui-preferences|thread-seen|channels\/read/.test(w.path));
        A.deepEqual(entry.writes, [], 'looking around wrote nothing');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    // The desktop shell draws the very same list (wizard-ux issue 2725). Only where the bar and its + sit may differ.
    // The phone's list at 393 px, read once per skin: Inbox, Sent, then Sent's Archived row.
    if (DESK_SIZES.length) for (const skin of SKINS) {
      const { context, page } = await boot(browser, skin, [393, 852], { smart: skin.includes('light'), errors: [] });
      try {
        const tap = async sel => { const l = page.locator(sel).filter({ visible: true }).first(); await l.tap(); await nap(1200); };
        await page.evaluate(() => __wos.openSheet('inbox'));
        await page.locator('[data-chopen="i-needs"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && window.WizLive?.agentInbox?.alerts, null, { timeout: 15000 }); await nap(1500);
        const same = { inbox: await page.evaluate(SAME_JS) };
        await tap('[data-chpill="sent"]'); same.sent = await page.evaluate(SAME_JS);
        await tap('[data-chfold="archived"]'); same.archived = await page.evaluate(SAME_JS);
        PHONE[skin] = same;
      } finally { await context.close(); }
    }
    for (const size of DESK_SIZES) for (const skin of SKINS) {
      const stem = `desktop-${size.join('x')}-${skin}`, entry = { stem, smart: skin.includes('light'), errors: [], steps: {} }; report.cases.push(entry);
      const { context, page, writes } = await boot(browser, skin, size, entry, true);
      entry.phone = PHONE[skin];
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
      try {
        const S = entry.steps, look = () => page.evaluate(SAME_JS), click = async sel => { await page.locator(sel).filter({ visible: true }).first().click(); await nap(1200); };
        await page.evaluate(() => window.__wux.openChatsList()); await page.mouse.move(size[0] - 20, size[1] / 2); // (no Apps strip hover over the pane)
        await page.locator('.aad-chan [data-chopen="i-needs"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && window.WizLive?.agentInbox?.alerts, null, { timeout: 15000 }); await nap(1500);
        S.inbox = await look(); await shot('1-inbox');
        // The strip opens the Alerts tag (in the main column here) with the waiting alerts on top, as on the phone.
        if (ALERT) {
          await click('.aad-chan .ch-alstrip'); await shot('1b-alerts');
          assert.ok(await page.evaluate(() => [...document.querySelectorAll('.ch-list .ch-alerts')].some(n => n.getClientRects().length && /Front door left unlocked/.test(n.textContent))), 'a click on the strip opens the waiting alerts');
          await page.keyboard.press('Escape'); await nap(800);
        }
        await click('.aad-chan .ch-pbar [data-chpill="sent"]'); S.sent = await look(); await shot('2-sent');
        await click('.aad-chan [data-chfold="archived"]'); S.archived = await look(); await shot('3-archived');
        for (const k of ['inbox', 'sent', 'archived']) {
          const d = S[k], ph = PHONE[skin][k];
          assert.ok(d && ph, `${k}: a list in both shells`);
          for (const f of ['ist', 'view', 'tabs', 'equalTabs', 'clipped', 'title', 'count', 'tools', 'strip', 'rows', 'folds', 'lastIsArchived', 'pictures', 'pictureW', 'rowH', 'tints'])
            assert.deepEqual(d[f], ph[f], `${k}: the desktop's ${f} differs from the phone's: ${JSON.stringify(d[f])} vs ${JSON.stringify(ph[f])}`);
        }
        assert.deepEqual(S.inbox.tabs, ['inbox*', 'sent'], 'Inbox and Sent tabs'); assert.equal(S.sent.lastIsArchived, true, 'Sent ends in Archived N');
        assert.deepEqual(S.inbox.pictures, [48], '48 px pictures'); assert.deepEqual(S.inbox.rowH, [60], '60 px rows');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.deepEqual(writes.filter(w => !/ui-preferences|thread-seen|channels\/read/.test(w.path)), [], 'looking around wrote nothing');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
