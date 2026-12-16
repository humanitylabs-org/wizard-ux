'use strict';
// Hidden navigation (distraction-free, swipe down from the orb) over AI chats on the phone (wizard-ux issue 3003), in a
// real Chromium: the whole phone shell from web/ on a fake origin (Playwright routes, no port), every write refused.
// With 0 px and 34 px bottom safe areas, at rest and during the hide tip: the handle's line and its gesture strip never
// cover or take a touch meant for Inbox, Sent (and its count) or the new-chat +; both tabs and + still answer a real tap;
// a swipe up from the handle brings the navigation back; the normal phone layout keeps the bar and + where they were.
// Env: QA_PLAYWRIGHT or NODE_PATH (playwright), QA_WEB (web/ folder, default ./web), W, H, SAFE (comma list, default
// 0,34), OUT (screenshots dir).
const { createRequire } = require('node:module');
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const pw = process.env.QA_PLAYWRIGHT || path.join(path.resolve(process.env.NODE_PATH || 'node_modules'), 'playwright');
const { chromium } = createRequire(__filename)(pw);
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const MODE = 'on', W = +(process.env.W || 390), H = +(process.env.H || 844), SKIN = process.env.SKIN || 'nebula';
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://zen-pills.invalid', prefix = '/wizard-os-home/';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: 'Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const T = {
  't-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Weather in Lisbon tomorrow?'], ['assistant', 'Sunny, 18 C.']] },
  't-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday or Thursday?' }, msgs: [['user', 'Find a dentist slot'], ['assistant', 'Tuesday 10:00 or Thursday 16:00?']] },
  't-run': { title: 'Booking the train', at: now - 2 * M, status: 'running', msgs: [['user', 'Book the 9:10 train to Porto'], ['assistant', 'Looking at seats.']] },
  't-done': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden'], ['assistant', 'Tomatoes by the wall.']] },
  't-arch': { title: 'Old tax question', at: now - 9 * D, archived: true, msgs: [['user', 'Tax deadline?'], ['assistant', 'The 30th.']] },
  't-arch2': { title: 'Archived trip notes', at: now - 11 * D, archived: true, channel: 'trip', msgs: [['user', 'Trip notes'], ['assistant', 'Saved.']] },
};
for (let i = 0; i < 14; i++) T['t-x' + i] = { title: 'Older chat ' + i, at: now - (4 + i) * D, msgs: [['user', 'question ' + i], ['assistant', 'answer ' + i]] };
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  preview: s.msgs[1][1], latest_message: { role: 'assistant', content: s.msgs[1][1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), archived: !!s.archived,
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [
  { id: 'sent_' + 'a'.repeat(24), at: now - 2 * M, source: 'orb', text: 'Book the 9:10 train to Porto', route: 'agent', decided_by: 'model', state: 'running', thread_id: 't-run', tags: [] },
  { id: 'sent_' + 'b'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden', route: 'agent', decided_by: 'model', state: 'done', thread_id: 't-done', tags: [] }], next: null, check: null });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).filter(([k]) => k !== 't-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 6e4 }])) } });
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };

(async () => {
  const browser = await chromium.launch();
  const errors = [], writes = [], desk = MODE === 'desk';
  const ctx = await browser.newContext(desk ? { viewport: { width: +(process.env.DW || 1440), height: +(process.env.DH || 900) }, serviceWorkers: 'block' }
    : { viewport: { width: W, height: H }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    const mix = { ...Object.fromEntries((process.env.ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // ALSO: other switches on too
    await ctx.addInitScript(({ mix, skin, desk }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      const kv = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) };
      if (!desk) { kv['wos.shell'] = 'phone'; kv['wux.shell'] = 'phone'; }
      kv['wos.chats.view.v1'] = 'channels'; // left on Tags last time (a tab switch had it): the bar's lists still show Inbox
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, desk });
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
    const SAFE = (process.env.SAFE || '0,34').split(',').map(Number);
    const shot = async n => { if (OUT) { await nap(250); await page.screenshot({ path: path.join(OUT, `zen-${W}-${n}.png`) }); } };
    const touchSeq = async pts => { const c = await ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
      for (const p of pts.slice(1)) { await nap(20); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); }
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach(); };
    // Everything the person can touch at the bottom of the list, and the handle (painted line + gesture strip).
    const look = () => page.evaluate(() => {
      const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
      const box = n => { const r = n.getBoundingClientRect(); return { t: Math.round(r.top * 10) / 10, b: Math.round(r.bottom * 10) / 10, l: Math.round(r.left), r: Math.round(r.right) }; };
      const list = [...document.querySelectorAll('.ch-list')].find(seen), bar = list?.querySelector('.ch-pbar'), fab = list?.querySelector(':scope > .ch-fab');
      const edge = document.querySelector('#zenEdge'), line = edge?.querySelector('i'), dev = document.querySelector('#device');
      const targets = [...(bar ? bar.querySelectorAll('[data-chpill]') : []), ...(bar ? bar.querySelectorAll('.ch-pbadge') : []), ...(fab ? [fab] : [])].filter(seen);
      // A touch anywhere on a target lands on it: probe a 5x3 grid over each box.
      const hits = targets.map(n => { const r = n.getBoundingClientRect(), bad = [];
        // (inside the rounded corners; a count badge belongs to its tab, so a touch there landing on the tab is right)
        const own = n.classList.contains('ch-pbadge') ? n.parentElement : n, xs = own === n && n.classList.contains('ch-fab') ? [.3, .5, .7] : [.1, .3, .5, .7, .9];
        for (const fx of xs) for (const fy of [.25, .5, .75]) { const x = r.left + r.width * fx, y = r.top + r.height * fy, h = document.elementFromPoint(x, y);
          if (!h || !(h === own || own.contains(h))) bad.push({ x: Math.round(x), y: Math.round(y), hit: h ? (h.id || h.className || h.tagName) : null }); }
        return { name: n.dataset.chpill || n.dataset.pbadge && 'count:' + n.dataset.pbadge || 'plus', box: box(n), bad }; });
      const over = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
      const lineBox = seen(line) ? box(line) : null, edgeBox = seen(edge) ? box(edge) : null;
      return { zen: dev.classList.contains('zen'), tip: dev.classList.contains('zen-tip'), bar: bar && seen(bar) ? box(bar) : null, fab: fab && seen(fab) ? box(fab) : null,
        line: lineBox, edge: edgeBox, hits, lineOver: targets.filter(n => over(lineBox, box(n))).map(n => n.dataset.chpill || 'plus'),
        stripOver: targets.filter(n => over(edgeBox, box(n))).map(n => n.dataset.chpill || 'plus'), sel: bar?.querySelector('[aria-selected="true"]')?.dataset.chpill || '',
        safe: getComputedStyle(document.documentElement).getPropertyValue('--safe-b').trim() };
    });
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.locator('#dock .sec-tile[data-sec="chats"]').filter({ visible: true }).first().tap(); await nap(1300);
    await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(1200);
    const orbDown = async () => { const orb = await page.evaluate(() => { const r = document.querySelector('#orbWrap').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await touchSeq([orb, { x: orb.x, y: orb.y + 20 }, { x: orb.x, y: orb.y + 45 }, { x: orb.x, y: orb.y + 70 }]); };
    const handleUp = async () => { const L = await look(); const lx = L.line ? (L.line.l + L.line.r) / 2 : W / 2, ly = L.line ? (L.line.t + L.line.b) / 2 : H - 12;
      await touchSeq([{ x: lx, y: ly }, { x: lx, y: ly - 12 }, { x: lx, y: ly - 26 }, { x: lx, y: ly - 40 }, { x: lx, y: ly - 60 }]); await nap(700); };
    const isZen = () => page.evaluate(() => document.querySelector('#device').classList.contains('zen'));
    for (const sb of SAFE) {
      await page.evaluate(sb => { let s = document.querySelector('#qaSafe'); if (!s) { s = document.createElement('style'); s.id = 'qaSafe'; document.head.appendChild(s); } s.textContent = `html:root{--safe-b:${sb}px !important}`; }, sb);
      if (await isZen()) await handleUp(); await nap(900);
      const N = await look(); await shot(`safe${sb}-0-normal`); console.log(`safe ${sb} normal`, JSON.stringify({ bar: N.bar, fab: N.fab, safe: N.safe }));
      ok(!N.zen && N.bar && N.fab && N.hits.every(h => !h.bad.length), `safe ${sb}: normal phone layout, Inbox/Sent/+ all take a touch`, N.hits.filter(h => h.bad.length));
      // Hide the navigation the way a person does: swipe down from the orb.
      await orbDown(); await nap(250);
      const T = await look(); await shot(`safe${sb}-1-tip`); console.log(`safe ${sb} tip`, JSON.stringify(T));
      ok(T.zen, `safe ${sb}: swipe down from the orb hides the navigation`, T.zen);
      ok(T.bar && T.fab && T.edge && T.line, `safe ${sb} tip: the handle is shown and the bar and + are there`, { bar: T.bar, fab: T.fab, line: T.line });
      ok(!T.lineOver.length, `safe ${sb} tip: the handle's line (wide tip) crosses no tab or +`, { line: T.line, over: T.lineOver });
      ok(T.hits.every(h => !h.bad.length), `safe ${sb} tip: every tab, the count and + take a touch (the gesture strip intercepts none)`, T.hits.filter(h => h.bad.length));
      await nap(2600);
      const R = await look(); await shot(`safe${sb}-2-rest`); console.log(`safe ${sb} rest`, JSON.stringify(R));
      ok(R.zen && !R.tip && !R.lineOver.length && !R.stripOver.length, `safe ${sb} rest: the handle and its strip are clear of Inbox, Sent, the count and +`, { line: R.line, edge: R.edge, bar: R.bar, fab: R.fab, over: [R.lineOver, R.stripOver] });
      ok(R.hits.every(h => !h.bad.length), `safe ${sb} rest: every tab, the count and + take a touch`, R.hits.filter(h => h.bad.length));
      ok(R.line && R.bar && R.line.t >= R.bar.b, `safe ${sb} rest: the line sits below the tabs`, { line: R.line, bar: R.bar });
      // Real taps: Sent, then Inbox, then + (opens a new chat), all with hidden navigation.
      const tapAt = async b => { await page.touchscreen.tap((b.l + b.r) / 2, (b.t + b.b) / 2); await nap(1300); };
      const sent = R.hits.find(h => h.name === 'sent'), inbox = R.hits.find(h => h.name === 'inbox');
      await tapAt(sent.box); const S = await look(); await shot(`safe${sb}-3-sent`);
      ok(S.sel === 'sent' && S.zen, `safe ${sb}: a tap on Sent switches to Sent and the navigation stays hidden`, { sel: S.sel, zen: S.zen });
      ok(!S.lineOver.length && !S.stripOver.length && S.hits.every(h => !h.bad.length), `safe ${sb}: on Sent the handle still clears every tab and +`, { over: [S.lineOver, S.stripOver], bad: S.hits.filter(h => h.bad.length) });
      await tapAt(S.hits.find(h => h.name === 'inbox').box); const I = await look();
      ok(I.sel === 'inbox' && I.zen, `safe ${sb}: a tap on Inbox switches back`, { sel: I.sel, zen: I.zen });
      const before = await page.evaluate(() => document.querySelectorAll('.win').length + ':' + !!document.querySelector('.ch-compose'));
      await tapAt(I.fab); const plusOk = await page.evaluate(b => document.querySelectorAll('.win').length + ':' + !!document.querySelector('.ch-compose') !== b || !!document.querySelector('.ch-sheet, .ch-newsheet, [data-chnew]:focus'), before);
      await shot(`safe${sb}-4-plus`); ok(plusOk, `safe ${sb}: a tap on + opens a new chat`, { before, after: await page.evaluate(() => document.querySelectorAll('.win').length + ':' + !!document.querySelector('.ch-compose')) });
      await page.goBack().catch(() => {}); await nap(1200);
      await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().waitFor({ timeout: 8000 }).catch(() => {});
      console.log(`safe ${sb} after back`, JSON.stringify(await page.evaluate(() => ({ zen: document.querySelector('#device').classList.contains('zen'), list: !!document.querySelector('.ch-list .ch-pbar') }))));
      if (!(await isZen())) { await orbDown(); await nap(2700); }
      // Swipe up from the bottom handle brings the navigation back.
      await handleUp();
      const U = await look(); await shot(`safe${sb}-5-restored`);
      ok(!U.zen, `safe ${sb}: a swipe up from the handle brings the navigation back`, U.zen);
      ok(U.bar && N.bar && Math.abs(U.bar.b - N.bar.b) <= 1 && U.fab && Math.abs(U.fab.b - N.fab.b) <= 1, `safe ${sb}: back in normal navigation the bar and + are where they were`, { now: [U.bar, U.fab], before: [N.bar, N.fab] });
    }
    ok(errors.length === 0, 'no page errors', errors);
    ok(writes.length === 0, 'no unexpected writes', writes);
  } catch (e) { fail.push('threw: ' + e.message); console.log('FAIL threw: ' + e.stack); }
  finally { await ctx.close().catch(() => {}); await browser.close().catch(() => {}); }
  console.log(fail.length ? `RESULT FAIL (${fail.length})` : 'RESULT PASS');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
