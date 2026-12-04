'use strict';
// Inbox as catch-up cards (wizard-ux issue 2380, switch wizard/inbox-cards, off by default) in a real browser,
// disposable synthetic box only. Phone 412x915 (QA_W x QA_H; Android), Nebula (QA_SKINS for more):
//   1. switch off: today's Inbox, slim rows, no card markup, no greeting;
//   2. on (Try new features' own toggle, live): the same items in the same order as cards under "Good morning, Robert"
//      (the time-of-day word) with Show less; each card shows its tag icon and name, the time, the title, the summary
//      already open (two or more lines for a long one, never clipped to one) and Open; the Inbox / Sent / Archived bar
//      and + stay on screen and are not covered;
//   3. Show less folds them into one deck (the newest card on top, "Show all N"); a tap on the deck opens them again;
//   4. swipe a card right: that chat is archived (one archive write naming it) and leaves, the others stay; swipe
//      another left: that chat is marked unread (one write naming it), it stays; an alert card swiped right is Done;
//      Open opens the card's chat;
//   5. folding, opening and flipping the switch (on and off again) write nothing; off brings back today's Inbox.
// QA_STAGE=baseline (QA_WEB=<origin/main's web>): the off walk only, for the Before shot. Shots + report.json in QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-cards-2380.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-cards-evidence');
const SW = process.env.QA_STAGE !== 'baseline', ID = 'wizard/inbox-cards';
const SKINS = (process.env.QA_SKINS || 'nebula').split(',').filter(Boolean);
const VW = Number(process.env.QA_W || 412), VH = Number(process.env.QA_H || 915);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'launch', agent: 'hermes', name: '🚀 WizardOS', order: 0 }, { id: 'home', agent: 'hermes', name: '🏠 Home', order: 1 },
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const LONG = 'Five fixes and one new setting, written up and ready to post in Releases. The setting is the new quiet hours switch; the fixes cover the orb, the photo picker and three chat list glitches.';
const fresh = () => ({
  'qa-rel': { title: 'Release notes for 0.3.531 are ready', at: now - 8 * M, channel: 'launch', msgs: [['user', 'Write up the release notes', 0], ['assistant', LONG, 30]] },
  'qa-ferry': { title: 'Book Saturday\u2019s ferry to Vancouver', at: now - 20 * M, channel: 'home', msgs: [['user', 'Find a ferry for Saturday', 0], ['assistant', 'The 9:00 sailing has four car spots left, $86 return. The 11:00 is full.', 30]] },
  'qa-plain': { title: 'WHOOP recovery check', at: now - 40 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%. You slept 7h 12m with two short wake-ups.', 30]] },
  'qa-old': { title: 'Old launch notes', at: now - 6 * D, archived: true, channel: 'launch', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
});
const NOTES = () => [{ id: 'qa-n-agent', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK: Calendar 0.9.1 and Mail 0.7.4.', time: sec - 30 * 60, source: 'agent', priority: 3, read: false, archived: false }];
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  last_assistant_at: iso(s.at), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const report = { origin, web, stage: SW ? 'candidate' : 'baseline', cases: [] };

// What a person sees in the Inbox list: cards (or rows), the greeting, the fold and the bottom bar.
const VIEW_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const list = [...document.querySelectorAll('.ch-list')].find(seen); if (!list) return null;
  const box = n => { const r = n.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width) }; };
  const idOf = b => b?.dataset.chopen || b?.dataset.chrunopen || (b?.dataset.chnotif ? 'n:' + b.dataset.chnotif : '');
  const cards = [...list.querySelectorAll('.ch-ibc[data-ibc]')].filter(seen).map(n => {
    const b = n.querySelector(':scope > .ch-row'), sum = n.querySelector('.ch-ibc-sum'), lh = sum ? parseFloat(getComputedStyle(sum).lineHeight) || 20 : 0;
    return { id: idOf(b), kind: n.dataset.ibc, from: n.querySelector('.ch-ib-from')?.textContent.trim() || '', time: n.querySelector('.ch-ib-meta time')?.textContent || '', title: n.querySelector('.ch-ib-t')?.textContent || '',
      sum: sum?.textContent || '', sumLines: sum ? Math.round(sum.getBoundingClientRect().height / lh) : 0, icon: !!n.querySelector('.ch-ib-av svg, .ch-ib-av .ag-sig, .ch-ib-av'), open: n.querySelector('.ch-ibc-act')?.textContent.trim() || '',
      bg: getComputedStyle(n).backgroundImage + ' ' + getComputedStyle(n).backgroundColor, radius: parseFloat(getComputedStyle(n).borderTopLeftRadius), box: box(n) };
  });
  const rows = [...list.querySelectorAll('.ch-ib-wrap')].filter(n => seen(n) && !n.classList.contains('ch-ibc')).map(n => idOf(n.querySelector('.ch-row')));
  const deck = list.querySelector('.ch-ibc-deck'), pbar = list.querySelector('.ch-pbar'), plus = [...document.querySelectorAll('[data-chnew]')].find(seen);
  const hit = n => { if (!n) return false; const r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, t = document.elementFromPoint(x, y); return !!t && (n === t || n.contains(t)); };
  return { cards, rows, hi: list.querySelector('.ch-ibc-hi')?.textContent || '', less: list.querySelector('[data-ibcfold="less"]')?.textContent.trim() || '',
    deck: deck && seen(deck) ? { label: deck.getAttribute('aria-label'), more: deck.querySelector('.ch-ibc-more')?.textContent.trim(), top: deck.querySelector('.ch-ib-t')?.textContent || '', edges: deck.querySelectorAll('.ch-ibc-edge').length, box: box(deck) } : null,
    pbar: pbar && seen(pbar) ? { box: box(pbar), hit: hit(pbar.querySelector('[data-chpill="sent"]')) } : null, plus: plus ? { box: box(plus), hit: hit(plus) } : null,
    title: document.querySelector('.ch-tbar, .ch-list .ch-tb')?.textContent.trim().slice(0, 40) || '' };
};

async function boot(browser, skin, entry) {
  const threads = fresh(), notes = NOTES(), writes = [];
  const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
  }, { skin });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      writes.push({ method, path: p, body: q.postData() || '', at: Date.now() });
      // The fake box keeps what was written: an alert's marks, a chat's archive.
      if (p === '/notifications/api/mark') { const b = q.postDataJSON() || {}; for (const n of notes) if ((b.ids || []).includes(n.id)) { if ('read' in b) n.read = !!b.read; if ('archived' in b) n.archived = !!b.archived; } }
      const pm = method === 'PATCH' && /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p); if (pm && threads[decodeURIComponent(pm[1])]) { const b = q.postDataJSON() || {}; if ('archived' in b) threads[decodeURIComponent(pm[1])].archived = !!b.archived; }
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: notes.filter(n => !n.archived) } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: notes.filter(n => !n.read && !n.archived).length, needs: 0 } });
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
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: k === 'qa-rel' ? 0 : s.at + 60e3 }])) } } });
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
      const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
      const t0 = s.at / 1000 - 600;
      return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
    }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, writes };
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const entry = { stem: `phone-${skin}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page, writes } = await boot(browser, skin, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${SW ? 'candidate' : 'baseline'}-${skin}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps, view = () => page.evaluate(VIEW_JS);
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(800); };
        const writesNow = () => writes.filter(w => !/\/wizard\/v1\/ui-preferences|\/look\.json|skin-tweaks|\/wizard\/v1\/pages\//.test(w.path));
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-rel"]'), null, { timeout: 20000 }); await nap(900);
        // 1. Off: today's Inbox.
        S.off = await view(); await shot('1-off');
        A.equal(S.off.cards.length, 0, 'off: no cards'); A.equal(S.off.hi, '', 'off: no greeting'); A.equal(S.off.deck, null);
        A.ok(S.off.rows.length >= 4, 'off: the slim rows ' + JSON.stringify(S.off.rows));
        if (!SW) { entry.pass = true; continue; }
        const offOrder = S.off.rows;
        // 2. On (the switch's own toggle, live).
        const w0 = writesNow().length;
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
        S.on = await view(); await shot('2-on');
        A.deepEqual(S.on.cards.map(c => c.id), offOrder, 'on: the same items in the same order, as cards');
        A.equal(S.on.rows.length, 0, 'on: no slim rows left in Inbox');
        A.match(S.on.hi, /^(Good (morning|afternoon|evening)|Up late), Robert$/, 'the greeting names the owner: ' + S.on.hi);
        A.match(S.on.less, /^Show less/, 'Show less is on the greeting line');
        const rel = S.on.cards.find(c => c.id === 'qa-rel'), ferry = S.on.cards.find(c => c.id === 'qa-ferry'), note = S.on.cards.find(c => c.id === 'n:qa-n-agent');
        A.ok(rel && ferry && note, 'thread and alert cards drawn');
        A.equal(rel.from, 'WizardOS', 'the tag name on the card'); A.equal(ferry.from, 'Home');
        A.match(rel.sum, /^Five fixes and one new setting/, 'the summary is the agent\u2019s words'); A.ok(rel.sumLines >= 2, 'a long summary is open on several lines, not one: ' + rel.sumLines);
        A.match(ferry.sum, /four car spots left/); A.match(note.sum, /updates waiting for your OK/);
        for (const c of S.on.cards) { A.equal(c.open, 'Open', c.id + ': Open'); A.ok(c.time, c.id + ': a time'); A.ok(c.title, c.id + ': a title'); A.ok(c.radius >= 16, c.id + ': rounded'); A.ok(c.box.left >= 8 && c.box.right <= VW - 8, c.id + ': inside the screen'); }
        A.ok(S.on.pbar && S.on.pbar.hit, 'the Inbox / Sent / Archived bar is on screen and not covered ' + JSON.stringify(S.on.pbar));
        A.ok(S.on.plus && S.on.plus.hit, 'the new-chat + is on screen and not covered ' + JSON.stringify(S.on.plus));
        // Scrolled to the end, the last card clears the bar (nothing is left under it).
        await page.evaluate(() => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(n => n.getClientRects().length); if (s) s.scrollTop = s.scrollHeight; }); await nap(500);
        S.end = await view(); await shot('2b-on-end');
        const last = S.end.cards.at(-1); A.ok(last && S.end.pbar && last.box.bottom <= S.end.pbar.box.top + 2, 'the last card scrolls clear of the bottom bar ' + JSON.stringify({ last: last?.box, bar: S.end.pbar?.box }));
        await page.evaluate(() => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(n => n.getClientRects().length); if (s) s.scrollTop = 0; }); await nap(300);
        // The list scrolls vertically, never sideways.
        A.equal(await page.evaluate(() => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(n => n.getClientRects().length); return s ? s.scrollWidth > s.clientWidth + 1 : true; }), false, 'no sideways scroll');
        // 3. Show less, then open again.
        await tapAt('[data-ibcfold="less"]'); S.fold = await view(); await shot('3-folded');
        A.equal(S.fold.cards.length, 0, 'folded: the cards are put away'); A.ok(S.fold.deck, 'folded: one deck');
        A.equal(S.fold.deck.top, S.on.cards[0].title, 'the deck shows the top card'); A.equal(S.fold.deck.more, `Show all ${offOrder.length}`); A.equal(S.fold.deck.edges, 2, 'the others peek under it');
        await tapAt('[data-ibcfold="open"]'); S.reopen = await view(); await shot('4-reopened');
        A.deepEqual(S.reopen.cards.map(c => c.id), offOrder, 'tap on the deck: all cards again');
        A.equal(writesNow().length, w0, 'turning it on, folding and opening wrote nothing ' + JSON.stringify(writesNow().slice(w0)));
        // 4. Swipes. Right on the ferry card: archived; left on the WHOOP card: kept unread.
        const cdp = await context.newCDPSession(page);
        const swipe = async (id, dir) => {
          const b = await page.evaluate(id => { const n = [...document.querySelectorAll('.ch-ibc[data-ibc]')].find(x => x.dataset.ibcId === id); n.scrollIntoView({ block: 'center' }); const r = n.querySelector('.ch-ib-t').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; }, id);
          const x0 = dir > 0 ? 70 : VW - 70;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: b.y }] });
          for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * i * 24, y: b.y }] }); await nap(16); if (i === 7) await shot(`5-swipe-${dir > 0 ? 'right' : 'left'}`); }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(1400);
        };
        const w1 = writesNow().length;
        await swipe('qa-ferry', 1); S.archived = await view(); await shot('6-after-archive');
        const aw = writesNow().slice(w1);
        A.ok(aw.length >= 1 && aw.every(x => /qa-ferry/.test(x.path + x.body)), 'right swipe: the archive write names only that chat ' + JSON.stringify(aw));
        A.ok(!S.archived.cards.some(c => c.id === 'qa-ferry'), 'the archived card left Inbox');
        A.deepEqual(S.archived.cards.map(c => c.id), offOrder.filter(x => x !== 'qa-ferry'), 'the others stay, in order');
        const w2 = writesNow().length;
        await swipe('qa-plain', -1); S.unread = await view();
        const uw = writesNow().slice(w2);
        A.ok(uw.length >= 1 && uw.every(x => /qa-plain/.test(x.path + x.body)), 'left swipe: the unread write names only that chat ' + JSON.stringify(uw));
        A.ok(S.unread.cards.some(c => c.id === 'qa-plain'), 'kept unread: the card stays');
        A.equal(await page.evaluate(() => !!document.querySelector('.ch-ibc[data-ibc-id="qa-plain"] > .ch-row.unread')), true, 'and reads as unread (bold title)');
        const w3 = writesNow().length;
        await swipe('qa-n-agent', 1); S.noteDone = await view();
        const nw = writesNow().slice(w3);
        A.ok(nw.length >= 1 && nw.every(x => /qa-n-agent/.test(x.path + x.body)), 'right swipe on an alert: Done for only that alert ' + JSON.stringify(nw));
        A.ok(!S.noteDone.cards.some(c => c.id === 'n:qa-n-agent'), 'the alert card left Inbox');
        // Open on a card opens its chat.
        await tapAt('.ch-ibc[data-ibc-id="qa-rel"] .ch-ibc-act');
        S.opened = await page.evaluate(() => !!document.querySelector('[data-part="thread"]') && /Five fixes/.test(document.querySelector('[data-part="thread"]')?.textContent || ''));
        A.ok(S.opened, 'Open shows that chat');
        await page.goBack().catch(() => {}); await nap(1200);
        // 5. Off again: today's rows, nothing written by the flip.
        const w4 = writesNow().length;
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
        S.offAgain = await view(); await shot('7-off-again');
        A.equal(S.offAgain.cards.length, 0, 'off again: no cards'); A.equal(S.offAgain.hi, '');
        A.ok(S.offAgain.rows.includes('qa-rel') && S.offAgain.rows.includes('qa-plain') && !S.offAgain.rows.includes('qa-ferry'), 'off again: the same Inbox as rows ' + JSON.stringify(S.offAgain.rows));
        A.equal(writesNow().slice(w4).filter(x => x.path !== '/wizard/thread-seen').length, 0, 'switching off wrote nothing to a chat ' + JSON.stringify(writesNow().slice(w4)));
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { entry.writes = writes; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ stage: report.stage, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 3).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
