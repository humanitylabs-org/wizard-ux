'use strict';
// Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars, off by default) in a real Chromium: the
// whole desktop shell from web/ on a fake origin (Playwright routes, no port), every write refused, synthetic chats,
// Sent log, tags and apps (Messenger, Notes, Calendar).
// On, 1440x900 AI apps view: Chats sidebar on the left (open), the open chat and the app side by side in the centre,
// Apps on the right edge as a 56 px icon strip; hover slides it out to 200 px with names over the content (nothing
// moves); its pin keeps it open (laid out, kept over a reload); the pin again collapses it at once. The Chats pane's
// bar at its foot: Inbox · Tags · Working · Sent, each showing its list. Below 1100 px (the narrow-desktop breakpoint)
// and on the phone: the same as with the switch off. Off: today's layout (Apps strip on the left, Inbox · Sent ·
// Archived).
// Env: QA_PLAYWRIGHT (playwright), QA_WEB (web/ folder, default ./web), QA_OUT (screenshots dir), QA_SKIN (nebula),
// QA_CASES (on,off,narrow,phone).
const { createRequire } = require('node:module');
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const pw = process.env.QA_PLAYWRIGHT || path.join(path.resolve(process.env.NODE_PATH || 'node_modules'), 'playwright');
const { chromium } = createRequire(__filename)(pw);
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const SKIN = process.env.QA_SKIN || 'nebula', OUT = process.env.QA_OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const CASES = (process.env.QA_CASES || 'on,fresh,off,split,narrow,phone').split(',').filter(Boolean);
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://two-sidebars.invalid', prefix = '/wizard-os-home/';
const SWITCH = 'wizard/two-sidebars';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: 'Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const T = {
  't-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Weather in Lisbon tomorrow?'], ['assistant', 'Sunny, 18 C.']] },
  't-run': { title: 'Booking the train', at: now - 2 * M, status: 'running', msgs: [['user', 'Book the 9:10 train to Porto'], ['assistant', 'Looking at seats.']] },
  't-done': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden'], ['assistant', 'Tomatoes by the wall.']] },
};
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  preview: s.msgs[1][1], latest_message: { role: 'assistant', content: s.msgs[1][1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), archived: false,
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [
  { id: 'sent_' + 'a'.repeat(24), at: now - 2 * M, source: 'orb', text: 'Book the 9:10 train to Porto', route: 'agent', decided_by: 'model', state: 'running', thread_id: 't-run', tags: [] },
  { id: 'sent_' + 'b'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden', route: 'agent', decided_by: 'model', state: 'done', thread_id: 't-done', tags: [] }], next: null, check: null });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([k]) => k !== 't-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 6e4 }])) } });
const APPS = [['messenger', 'Messenger', '#101018'], ['notes', 'Notes', '#fdf6e3'], ['calendar', 'Calendar', '#e8f0ff']];
const page0 = (name, bg) => `<!doctype html><title>${name}</title><body style="margin:0;font:15px system-ui;background:${bg};color:#777"><h3>${name}</h3></body>`;
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };

async function start(browser, { on, phone = false, width = 1440, height = 900 }) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width, height }, serviceWorkers: 'block' });
  const errors = [], writes = [];
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ mix, skin, phone }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const kv = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
    kv['wos.shell'] = kv['wux.shell'] = phone ? 'phone' : 'desktop';
    if (!phone) kv['wos.desktop-view.v1'] = 'ai-apps';
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
  }, { mix: on ? { [SWITCH]: true } : {}, skin: SKIN, phone });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      writes.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'fixture refuses writes' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' })) } });
    for (const [id, name, bg] of APPS) if (p.startsWith(`/${id}/`)) return r.fulfill({ body: page0(name, bg), contentType: 'text/html' });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS, tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
    if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
      const id = u.searchParams.get('channel'), data = Object.entries(T).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
      return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 's', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
    }
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(T).map(([k, s]) => raw(k, s)), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const id = decodeURIComponent(m[1]), s = T[id]; if (!s) return r.fulfill({ status: 404, json: {} }); const t0 = s.at / 1000 - 600;
      return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content], i) => ({ role, content, timestamp: t0 + i * 30 })) } : { session: raw(id, s) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  if (!phone) await page.waitForFunction(() => window.__wux && window.WizCore?.apps?.('desktop')?.APP?.notes, null, { timeout: 20000 }).catch(() => {});
  await nap(2500);
  return { ctx, page, errors, writes };
}
const shot = async (page, n) => { if (OUT) { await nap(300); await page.screenshot({ path: path.join(OUT, `${n}.png`) }); } };
// What the desktop shows: the chats sidebar, the docked chat, the app panel, the Apps column, the pane's foot bar.
const look = page => page.evaluate(() => {
  const r = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).display === 'none') return null; const b = n.getBoundingClientRect(); return b.width < 1 ? null : { x: Math.round(b.x), w: Math.round(b.width), r: Math.round(b.right) }; };
  const de = document.documentElement, vt = document.querySelector('.aad-vt'), bar = document.querySelector('.aad-chan > .ch-list .ch-pbar');
  const seenTxt = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).opacity !== '0' && n.getBoundingClientRect().left < (vt?.getBoundingClientRect().right || 0) && n.getBoundingClientRect().right > (vt?.getBoundingClientRect().left || 0) + 2;
  const names = vt ? [...vt.querySelectorAll('.aad-vtab .aad-vtn')].filter(n => { for (let e = n; e && e !== vt; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false; return seenTxt(n) && n.getBoundingClientRect().right <= vt.getBoundingClientRect().right; }).map(n => n.textContent.trim()) : [];
  const icons = vt ? [...vt.querySelectorAll('.aad-vtab .aad-tile')].filter(n => { for (let e = n; e && e !== vt; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false; const b = n.getBoundingClientRect(), v = vt.getBoundingClientRect(); return b.width > 0 && b.left >= v.left - 1 && b.right <= v.right + 1; }).length : 0;
  const pills = bar ? [...bar.querySelectorAll('[data-chpill]')].map(b => ({ k: b.dataset.chpill, text: b.textContent.trim(), sel: b.getAttribute('aria-selected') === 'true', clipped: b.scrollWidth > b.clientWidth + 1 })) : [];
  const list = document.querySelector('.aad-chan > .ch-list'), scroll = list?.querySelector(':scope > .ch-scroll');
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  return { layout: de.dataset.layout || '', tabs: de.dataset.aadTabs || '', edge: de.dataset.aadDockEdge || '', one: de.dataset.aadOne || '', pinned: 'aadAppsPinned' in de.dataset,
    side: r(document.querySelector('.aad-side')), app: r(document.querySelector('#stage > .wsp[data-aad-role="app"]')), chat: r(document.querySelector('#stage > .wsp[data-aad-role="chats"]')) || r(document.querySelector('.aad-dock')),
    vt: r(vt), names, icons, pin: (() => { const b = vt?.querySelector('.aad-vtpin'); return b ? { pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label') } : null; })(),
    pills, title: list?.querySelector('.ch-tbar-t')?.textContent.replace(/\s+/g, ' ').trim() || '', secs: scroll ? [...scroll.querySelectorAll('.ch-sec-h > span:first-child')].filter(seen).map(n => n.textContent.trim()) : [],
    rows: scroll ? [...scroll.querySelectorAll('[data-chopen], [data-chsent], .ch-chan')].filter(seen).map(n => (n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)) : [],
    empty: scroll?.querySelector('.ch-empty')?.textContent.trim() || '', railChats: !!document.querySelector('.aad-vt .aad-vchats:not([hidden])') && !!document.querySelector('.aad-vone:not([hidden])') };
});
const pick = async (page, k) => { await page.locator(`.aad-chan .ch-pbar [data-chpill="${k}"]`).click(); await nap(1300); return look(page); };

async function caseOn(browser) {
  const { ctx, page, errors, writes } = await start(browser, { on: true });
  try {
    await page.mouse.move(700, 450);
    // a chat open, then Notes: the two centre panels
    await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500);
    await page.locator('.aad-chan [data-chopen="t-done"]').first().click().catch(() => {}); await nap(1500); await page.mouse.move(700, 450); await nap(500);
    const a = await look(page); console.log('on', JSON.stringify(a)); await shot(page, 'on-1-layout');
    ok(a.layout === 'ai-apps' && a.edge === 'end' && a.tabs === 'open' && !a.one, '1. the wide AI apps layout, Apps on the right edge, not the one-app layout', a);
    ok(a.side && a.side.x === 0 && a.side.w >= 300, '1. Chats is open on the left', a.side);
    ok(a.app && a.app.x > a.side.r && a.app.r === 1440 - 56, '1. the app panel in the centre, up to the Apps strip', a.app);
    ok(a.app && a.app.x - a.side.r >= 300, '1. the open chat in the centre between Chats and the app', [a.side, a.app]);
    ok(!a.railChats, '1. no AI chats rail item (the chats have their own sidebar)');
    ok(a.vt && a.vt.x === 1440 - 56 && a.vt.w === 56, '2. Apps collapsed by default: a 56 px strip on the right edge', a.vt);
    ok(a.names.length === 0 && a.icons >= 2, '2. collapsed: icons only, no names', [a.names, a.icons]);
    // 2. hover: slides out over the content, nothing else moves
    await page.mouse.move(1440 - 28, 300); await nap(700);
    const h = await look(page); console.log('hover', JSON.stringify(h)); await shot(page, 'on-2-hover');
    ok(h.vt && h.vt.w === 200 && h.vt.r === 1440, '2. hover: the column slides out to 200 px on the right edge', h.vt);
    ok(JSON.stringify([h.side, h.app]) === JSON.stringify([a.side, a.app]), '2. hover: Chats and the app panel do not move', [h.side, h.app]);
    ok(['Messenger', 'Notes', 'Calendar'].filter(x => h.names.includes(x)).length >= 2, '3. expanded: each app\'s icon and name', h.names);
    ok(h.pin && h.pin.pressed === 'false' && /Keep Apps open/.test(h.pin.label), '2. the header\'s pin', h.pin);
    await page.mouse.move(700, 450); await nap(700);
    const back = await look(page); ok(back.vt.w === 56, '2. pointer away: collapsed again', back.vt);
    // 2. the pin keeps it open (laid out), over a reload; again collapses it at once
    await page.mouse.move(1440 - 28, 300); await nap(600); await page.locator('.aad-vt .aad-vtpin').click(); await nap(900); await page.mouse.move(700, 450); await nap(700);
    const p = await look(page); console.log('pinned', JSON.stringify(p)); await shot(page, 'on-3-pinned');
    ok(p.pinned && p.vt.w === 200 && p.vt.r === 1440 && p.pin.pressed === 'true', '2. pinned: open with the pointer away', [p.vt, p.pin]);
    ok(p.app && p.app.r === 1440 - 200, '2. pinned: it takes its room, the app panel ends at it', p.app);
    ok(['Messenger', 'Notes', 'Calendar'].filter(x => p.names.includes(x)).length >= 2, '3. pinned: icons and names', p.names);
    await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 }); await nap(2500); await page.mouse.move(700, 450); await nap(500);
    const pr = await look(page); ok(pr.pinned && pr.vt.w === 200, '2. pinned stays over a reload', pr.vt);
    await page.mouse.move(1440 - 100, 300); await nap(500); await page.locator('.aad-vt .aad-vtpin').click(); await nap(900);
    const u = await look(page); ok(!u.pinned && u.vt.w === 56 && u.pin.pressed === 'false', '2. the pin again: collapsed at once, under the pointer', u.vt);
    await page.mouse.move(700, 450); await nap(600); await page.mouse.move(1440 - 28, 300); await nap(700);
    ok((await look(page)).vt.w === 200, '2. after un-pinning, hover slides it out again');
    await page.mouse.move(700, 450); await nap(600);
    // 4. the pane's foot bar: Inbox · Tags · Working · Sent
    const i = await look(page); await shot(page, 'on-4-inbox');
    ok(i.pills.map(x => x.text).join('|') === 'Inbox|Tags|Working|Sent' && i.pills.find(x => x.sel)?.k === 'inbox', '4. the bar: Inbox, Tags, Working, Sent; Inbox selected', i.pills);
    ok(i.pills.every(x => !x.clipped), '4. no word clipped', i.pills);
    const tg = await pick(page, 'tags'); console.log('tags', JSON.stringify(tg)); await shot(page, 'on-5-tags');
    ok(tg.pills.find(x => x.sel)?.k === 'tags' && /^Tags/.test(tg.title) && tg.rows.some(x => /Trip/.test(x)), '4. Tags: the tags list', tg);
    // a tag opens its chats in the centre panel; the sidebar stays on Tags
    await page.locator('.aad-chan .ch-scroll .ch-chan').filter({ hasText: 'Trip' }).first().click(); await nap(1500);
    const tt = await look(page); await shot(page, 'on-5b-tag');
    const centre = await page.evaluate(() => [...document.querySelectorAll('#stage [data-chopen]')].filter(n => !n.closest('.aad-chan') && n.getClientRects().length && n.getBoundingClientRect().left > 384).map(n => n.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)));
    console.log('tag', JSON.stringify([tt.title, tt.pills, centre]));
    ok(centre.some(x => /Weather tomorrow/.test(x)) && tt.pills.find(x => x.sel)?.k === 'tags', '4. Tags: a tag opens its chats in the centre, the sidebar stays on Tags', [centre, tt.title]);
    const wk = await pick(page, 'working'); console.log('working', JSON.stringify(wk)); await shot(page, 'on-6-working');
    ok(wk.pills.find(x => x.sel)?.k === 'working' && /^Working/.test(wk.title), '4. Working: its own title and pill', [wk.title, wk.pills]);
    ok(wk.rows.some(x => /train/i.test(x)) && !wk.rows.some(x => /Garden/.test(x)), '4. Working: what is still being worked on only', wk.rows);
    const se = await pick(page, 'sent'); console.log('sent', JSON.stringify(se)); await shot(page, 'on-7-sent');
    ok(se.pills.find(x => x.sel)?.k === 'sent' && /^Sent/.test(se.title) && se.rows.some(x => /Garden/.test(x)) && se.rows.some(x => /train/i.test(x)), '4. Sent: all of Sent (Working and Done)', se);
    const ib = await pick(page, 'inbox'); ok(ib.pills.find(x => x.sel)?.k === 'inbox' && /^Inbox/.test(ib.title), '4. back to Inbox', ib.title);
    // 4. every word of the bar reads in full at every width this layout applies (the pane is narrowest just over 1100 px)
    const clip = {};
    for (const wd of [1100, 1120, 1140, 1160, 1200, 1280, 1440]) {
      await page.setViewportSize({ width: wd, height: 900 }); await nap(900);
      const q = await page.evaluate(() => { const b = document.querySelector('.aad-chan .ch-pbar'); return b ? { bar: Math.round(b.getBoundingClientRect().width), pane: Math.round(document.querySelector('.aad-chan').getBoundingClientRect().width), cut: [...b.querySelectorAll('[data-chpill]')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.trim()), n: b.querySelectorAll('[data-chpill]').length } : null; });
      clip[wd] = q; if (wd === 1100) await shot(page, 'on-4b-1100');
    }
    console.log('widths', JSON.stringify(clip));
    ok(Object.values(clip).every(q => q && q.n === 4 && !q.cut.length), '4. Inbox, Tags, Working, Sent read in full from 1100 px up', clip);
    await page.setViewportSize({ width: 1440, height: 900 }); await nap(900);
    // 5. the narrow-desktop breakpoint: the one-app layout with the app bar, as with the switch off
    await page.setViewportSize({ width: 1000, height: 900 }); await nap(1500);
    const n = await look(page); console.log('narrow-on', JSON.stringify(n)); await shot(page, 'on-8-narrow');
    ok(n.tabs === 'bar' && !n.pinned && !n.pin, '5. below 1100 px: the app bar, no pin, no mark', n);
    await page.evaluate(() => window.__wux.openChatsList?.()); await nap(1500);
    const nc = await page.evaluate(() => [...document.querySelectorAll('.ch-pbar [data-chpill]')].map(b => b.textContent.trim() + (b.getClientRects().length ? '' : '(hidden)')));
    await shot(page, 'on-8b-narrow-chats'); ok(nc.join('|').replace(/\(hidden\)/g, '') === 'Inbox|Sent|Archived', '5. below 1100 px: the chats bar is Inbox, Sent, Archived as with the switch off', nc);
    // switching off at once gives today's layout back
    await page.setViewportSize({ width: 1440, height: 900 }); await nap(1200);
    await page.evaluate(id => window.WosExperience.toggle(id), SWITCH); await nap(2000); await page.mouse.move(700, 450); await nap(500);
    const off = await look(page); console.log('flipped-off', JSON.stringify(off));
    ok(off.edge === 'start' && off.vt.x === 0 && off.vt.w === 56 && !off.pinned && !off.pin, 'switched off: the Apps strip back on the left, no pin', off);
    ok(off.pills.map(x => x.text).join('|') === 'Inbox|Sent|Archived', 'switched off: Inbox, Sent, Archived', off.pills);
    ok(errors.length === 0, 'no page errors', errors); ok(writes.length === 0, 'no unexpected writes', writes);
  } finally { await ctx.close(); }
}
// Off (and the narrow window / phone, with the switch on): what the shell shows today.
// A split made with the switch off (the Apps column's Open in split view) is kept while the switch is on and comes
// back when it goes off (the switch never clears it).
async function caseSplit(browser) {
  const { ctx, page, errors } = await start(browser, { on: false });
  try {
    await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500);
    await page.mouse.move(28, 400); await nap(500);
    await page.locator('.aad-vt .aad-vtab[data-app="calendar"]').click({ button: 'right' }); await nap(400);
    await page.locator('.aad-appmenu [role="menuitem"]').filter({ hasText: 'Open in split view' }).first().click(); await nap(1500); await page.mouse.move(700, 450); await nap(500);
    const state = () => page.evaluate(() => ({ s: window.WosAppRail?.state || null, two: !!document.querySelector('#stage > .wsp[data-aad-role="app2"]'), locks: document.querySelectorAll('[data-rail-lock]').length }));
    const a = await state(); console.log('split-off', JSON.stringify(a));
    ok(a.s?.split && a.two && a.locks === 2, 'split: Notes and Calendar side by side with the switch off', a);
    await page.evaluate(id => window.WosExperience.toggle(id), SWITCH); await nap(2000); await page.mouse.move(700, 450); await nap(500);
    const b = await state(), l = await look(page); console.log('split-on', JSON.stringify([b, l])); await shot(page, 'split-on');
    ok(b.locks === 0 && l.edge === 'end' && l.vt.w === 56, 'split, switch on: Chats left, Apps right, no lock buttons', [b, l]);
    await page.evaluate(id => window.WosExperience.toggle(id), SWITCH); await nap(2000); await page.mouse.move(700, 450); await nap(500);
    const c = await state(); console.log('split-back', JSON.stringify(c));
    ok(c.s?.split && c.two && c.locks === 2, 'split, switch off again: the split is back as it was', c);
    ok(errors.length === 0, 'split: no page errors', errors);
  } finally { await ctx.close(); }
}
// Freshly loaded just over the breakpoint (the narrowest panes): the four words read in full.
async function caseFresh(browser) {
  for (const width of [1100, 1140]) {
    const { ctx, page, errors } = await start(browser, { on: true, width });
    try {
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500);
      const q = await page.evaluate(() => { const b = document.querySelector('.aad-chan .ch-pbar'); return b ? { pane: Math.round(document.querySelector('.aad-chan').getBoundingClientRect().width), words: [...b.querySelectorAll('[data-chpill]')].map(x => x.textContent.trim()), cut: [...b.querySelectorAll('[data-chpill]')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.trim()) } : null; });
      console.log('fresh', width, JSON.stringify(q)); await shot(page, `fresh-${width}`);
      ok(q && q.words.join('|') === 'Inbox|Tags|Working|Sent' && !q.cut.length, `4. a fresh load at ${width} px: the four words in full`, q);
      ok(errors.length === 0, `fresh ${width}: no page errors`, errors);
    } finally { await ctx.close(); }
  }
}
async function caseOff(browser) {
  const { ctx, page, errors } = await start(browser, { on: false });
  try {
    await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500); await page.mouse.move(700, 450); await nap(600);
    const a = await look(page); console.log('off', JSON.stringify(a)); await shot(page, 'off-1-layout');
    ok(a.edge === 'start' && a.vt && a.vt.x === 0 && a.vt.w === 56 && a.one === 'app' && !a.pin && !a.pinned, 'off: today\'s Apps strip on the left, one app at a time, no pin', a);
    await page.evaluate(() => window.__wux.openChatsList?.()); await nap(1500);
    const c = await look(page); await shot(page, 'off-2-chats');
    ok(c.pills.map(x => x.text).join('|') === 'Inbox|Sent|Archived', 'off: the bar is Inbox, Sent, Archived', c.pills);
    ok(errors.length === 0, 'off: no page errors', errors);
  } finally { await ctx.close(); }
}
const narrowSig = page => page.evaluate(() => { const de = document.documentElement, b = n => { const r = n?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null; };
  return { pills: [...document.querySelectorAll('.ch-pbar [data-chpill]')].map(b => b.textContent.trim()).join('|'), tabs: de.dataset.aadTabs, one: de.dataset.aadOne || '', edge: de.dataset.aadDockEdge, pinned: 'aadAppsPinned' in de.dataset, vt: b(document.querySelector('.aad-vt')), side: b(document.querySelector('.aad-side')), app: b(document.querySelector('#stage > .wsp[data-aad-role="app"]')), pin: !!document.querySelector('.aad-vtpin') }; });
async function caseNarrow(browser) {
  const sigs = {};
  for (const on of [false, true]) {
    const { ctx, page, errors } = await start(browser, { on, width: 1000 });
    try {
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500); await page.mouse.move(500, 450); await nap(500);
      sigs[on] = await narrowSig(page); await shot(page, `narrow-${on ? 'on' : 'off'}`);
      ok(errors.length === 0, `narrow ${on ? 'on' : 'off'}: no page errors`, errors);
    } finally { await ctx.close(); }
  }
  console.log('narrow', JSON.stringify(sigs));
  ok(JSON.stringify(sigs[true]) === JSON.stringify(sigs[false]) && sigs[true].tabs === 'bar', '5. the narrow desktop (1000 px): the same with the switch on as off', sigs);
}
async function casePhone(browser) {
  const sigs = {};
  for (const on of [false, true]) {
    const { ctx, page, errors } = await start(browser, { on, phone: true });
    try {
      const s = await page.evaluate(() => { const b = document.querySelector('.ch-pbar'); return { pills: b ? [...b.querySelectorAll('[data-chpill]')].map(x => x.textContent.trim()) : [], tabs: document.documentElement.dataset.aadTabs || '', shell: document.documentElement.dataset.shell }; });
      sigs[on] = s; await shot(page, `phone-${on ? 'on' : 'off'}`);
      ok(errors.length === 0, `phone ${on ? 'on' : 'off'}: no page errors`, errors);
    } finally { await ctx.close(); }
  }
  console.log('phone', JSON.stringify(sigs));
  ok(JSON.stringify(sigs[true]) === JSON.stringify(sigs[false]) && sigs[true].pills.join('|') === 'Inbox|Sent|Archived', '5. the phone: the same with the switch on as off', sigs);
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const k of CASES) await ({ on: caseOn, fresh: caseFresh, off: caseOff, split: caseSplit, narrow: caseNarrow, phone: casePhone })[k](browser);
  } catch (e) { fail.push(String(e && e.stack || e)); console.log('FAIL ' + (e && e.stack || e)); } finally { await browser.close(); }
  console.log(fail.length ? 'RESULT FAIL ' + fail.length : 'RESULT PASS');
  process.exit(fail.length ? 1 : 0);
})();
