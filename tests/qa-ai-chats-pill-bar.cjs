'use strict';
// AI chats pill bar (wizard-ux issue 2235, switch wizard/ai-chats-pill-bar, off by default; phone and desktop), in a real
// Chromium: the whole phone shell from web/ on a fake origin (Playwright routes, no port), every write refused.
// On: Inbox · Sent · Archived float bottom right beside the new-chat button, on its row, in one opaque rounded container (plain
// words, the selected pill flush with its left edge), the list fades under it, a tap and a sideways swipe on the list
// both switch lists with the pill in sync, rows have no swipe (long press still opens their sheet), the title has no
// ▾, Sent shows Working and Done, Inbox no Working section. Off: today's list. Desktop (MODE=desk): the AI apps pane, below.
// Show-and-tell changes (James, 2 Dec 2026): no window title bar above the list, the bar slim and right-aligned beside
// the +, Archived switches exactly like Inbox ⇄ Sent (no slide).
// Env: QA_PLAYWRIGHT or NODE_PATH (playwright), QA_WEB (web/ folder, default ./web), MODE=on|off|desk|deskoff, SKIN, W, H,
// ALSO (comma-separated other switches to turn on), OUT (screenshots dir).
const { createRequire } = require('node:module');
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const pw = process.env.QA_PLAYWRIGHT || path.join(path.resolve(process.env.NODE_PATH || 'node_modules'), 'playwright');
const { chromium } = createRequire(__filename)(pw);
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const MODE = process.env.MODE || 'on', W = +(process.env.W || 390), H = +(process.env.H || 844), SKIN = process.env.SKIN || 'nebula';
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const ID = 'wizard/ai-chats-pill-bar', web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://pill-bar.invalid', prefix = '/wizard-os-home/';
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
  const errors = [], writes = [], desk = MODE === 'desk' || MODE === 'deskoff';
  const ctx = await browser.newContext(desk ? { viewport: { width: +(process.env.DW || 1440), height: +(process.env.DH || 900) }, serviceWorkers: 'block' }
    : { viewport: { width: W, height: H }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    const mix = { ...(MODE === 'off' || MODE === 'deskoff' ? {} : { [ID]: true }), ...Object.fromEntries((process.env.ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // ALSO: other switches on too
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
    const shot = async n => { if (OUT) { await nap(300); await page.screenshot({ path: path.join(OUT, `${MODE}-${desk ? 1440 : W}-${SKIN}${process.env.ALSO ? '-also' : ''}-${n}.png`) }); } };
    if (desk) {
      // The desktop's AI apps view (James, 1 Dec 2026, the issue's scope addition): the chats pane at 384 px with Inbox ·
      // Sent · Archived and the sidebar's + on one row at its foot, the cog in the pane header, no ▾ dropdown. Off: today.
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 });
      await page.evaluate(() => window.__wux.openChatsList()); await nap(2500);
      const look = () => page.evaluate(id => {
        const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
        const box = n => { const r = n.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width) }; };
        const panel = document.querySelector('.aad-panel'), list = document.querySelector('.aad-chan > .ch-list'), bar = list?.querySelector('.ch-pbar');
        const plus = document.querySelector('.aad-panel .aad-new'), cog = document.querySelector('.aad-panel .aad-set'), foot = document.querySelector('.aad-panel > .aad-foot');
        const scroll = list?.querySelector(':scope > .ch-scroll'), title = list?.querySelector('.ch-tbar-t');
        const pills = bar ? [...bar.querySelectorAll('[data-chpill]')].map(b => ({ k: b.dataset.chpill, text: b.textContent.trim(), sel: b.getAttribute('aria-selected') === 'true', clipped: b.scrollWidth > b.clientWidth + 1, box: box(b) })) : [];
        const secs = scroll ? [...scroll.querySelectorAll('.ch-sec-h > span:first-child')].filter(seen).map(n => n.textContent.trim()) : [];
        const ids = scroll ? [...scroll.querySelectorAll('[data-chopen]')].filter(seen).map(n => n.dataset.chopen) : [];
        const bg = bar ? getComputedStyle(bar).backgroundColor : '';
        return { on: (document.documentElement.dataset.tweaks || '').split(' ').includes(id), paneW: panel ? Math.round(panel.getBoundingClientRect().width) : 0,
          bar: bar && seen(bar) ? box(bar) : null, pills, plus: plus && seen(plus) ? box(plus) : null, bg, secs, ids, title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '',
          pick: !!list?.querySelector('[data-chswitch]'), cogIn: cog?.parentElement?.className || '', cogSeen: seen(cog), footH: foot ? Math.round(foot.getBoundingClientRect().height) : 0,
          rows: [...document.querySelectorAll('.aad-chan [data-chopen]')].filter(seen).length, backRow: !!list && [...list.querySelectorAll('[data-chchanback]')].some(seen), fade: list?.querySelector('.ch-pdock') ? getComputedStyle(list.querySelector('.ch-pdock')).backgroundImage.slice(0, 40) : '' };
      }, ID);
      // (DW, DH: another desktop size; under 1100 px the one-app layout puts its app bar under the pane, and the pane is at
      // most a third of the window)
      const DW = +(process.env.DW || 1440), DH = +(process.env.DH || 900), PANE = Math.min(384, Math.floor(DW * .32));
      const click = async sel => { await page.locator(sel).filter({ visible: true }).first().click(); await nap(1300); };
      const A = await look(); await shot('desk'); console.log('desk', JSON.stringify(A));
      if (MODE === 'deskoff') {
        ok(!A.on && !A.bar && A.rows > 3, 'desktop off: no pill bar, the list as today', A);
        ok(A.pick, 'desktop off: the title ▾ stays', A.title);
        ok(A.paneW === 288 && /aad-foot/.test(A.cogIn), 'desktop off: the pane at 288 px, the cog in the foot', { w: A.paneW, cogIn: A.cogIn });
      } else {
        ok(A.on && A.paneW === PANE, `the chats pane opens at ${PANE} px`, A.paneW);
        ok(A.bar && A.pills.map(p => p.text).join('|') === 'Inbox|Sent|Archived' && A.pills.find(p => p.sel)?.k === 'inbox', 'one bar of Inbox, Sent, Archived, Inbox selected', A.pills);
        ok(A.pills.length === 3 && A.pills.every(p => !p.clipped && p.box.r <= A.bar.r + 1), 'no pill text clipped', A.pills);
        ok(A.bar && A.plus && A.bar.h === 48 && A.plus.h === 48 && Math.abs((A.bar.t + A.bar.b) / 2 - (A.plus.t + A.plus.b) / 2) <= 1 && A.bar.r < A.plus.l, 'the bar and the round + on one row at the foot (both 48 px)', { bar: A.bar, plus: A.plus });
        ok(A.bar && (DW < 1100 || A.bar.b >= DH - 20), 'at the bottom of the pane', A.bar);
        const m = /^rgba?\(([^)]+)\)$/.exec(A.bg), alpha = m ? (m[1].split(',')[3] === undefined ? 1 : +m[1].split(',')[3]) : 0;
        ok(alpha === 1, 'bar background alpha 1', A.bg);
        ok(/gradient/.test(A.fade), 'the list fades behind the bar', A.fade);
        ok(/aad-sh/.test(A.cogIn) && A.cogSeen && A.footH <= 50, 'the cog is in the pane header; the foot strip is gone (only the +)', { cogIn: A.cogIn, footH: A.footH });
        ok(!A.pick && /^Inbox/.test(A.title), 'the title names Inbox, no ▾ dropdown', A.title);
        ok(!A.secs.includes('Working') && !A.ids.includes('t-run'), 'Inbox has no Working section (it is in Sent)', A.secs);
        const clip = A.bar ? { x: A.bar.l + A.bar.h / 2, y: A.bar.t + 1, width: A.bar.w - A.bar.h, height: A.bar.h - 2 } : null;
        if (clip) {
          const p1 = await page.screenshot({ clip });
          for (const dy of [37, 113]) {
            await page.evaluate(dy => { document.querySelector('.aad-chan > .ch-list > .ch-scroll').scrollTop += dy; }, dy); await nap(350);
            ok(Buffer.compare(p1, await page.screenshot({ clip })) === 0, `bar pixels unchanged with the list scrolled ${dy} px under it`);
          }
          await page.evaluate(() => { document.querySelector('.aad-chan > .ch-list > .ch-scroll').scrollTop = 0; }); await nap(300);
        }
        await click('.aad-chan .ch-pbar [data-chpill="sent"]'); const S = await look(); await shot('desk-2-sent'); console.log('sent', JSON.stringify(S));
        ok(S.pills.find(p => p.sel)?.k === 'sent' && /^Sent/.test(S.title) && !S.pick, 'click Sent: the Sent pill, title Sent, no ▾', { pills: S.pills.map(p => p.k + ':' + p.sel), title: S.title });
        ok(S.secs[0] === 'Working' && S.secs.includes('Done') && S.ids.includes('t-run') && S.ids.includes('t-done'), 'Sent shows Working and Done', { secs: S.secs, ids: S.ids });
        await click('.aad-chan .ch-pbar [data-chpill="archived"]'); const R = await look(); await shot('desk-3-archived'); console.log('archived', JSON.stringify(R));
        ok(R.pills.find(p => p.sel)?.k === 'archived' && R.ids.includes('t-arch') && !R.ids.includes('t-needs') && !R.pick && /^Archived/.test(R.title), 'click Archived: archived chats, plain title, Archived pill', { pills: R.pills.map(p => p.k + ':' + p.sel), ids: R.ids, title: R.title });
        ok(R.plus && R.bar && Math.abs((R.bar.t + R.bar.b) / 2 - (R.plus.t + R.plus.b) / 2) <= 1, 'Archived: the + still beside the bar', { bar: R.bar, plus: R.plus });
        ok(!R.backRow, 'Archived: no ‹ Archived back row under its title (a sibling of Inbox and Sent)', R.backRow);
        await click('.aad-chan .ch-pbar [data-chpill="inbox"]'); const I = await look();
        ok(I.pills.find(p => p.sel)?.k === 'inbox' && I.ids.includes('t-needs'), 'click Inbox: back to Inbox', I.ids.slice(0, 4));
        await click('.aad-sh .aad-set'); const st = await page.evaluate(() => [...document.querySelectorAll('h1, h2, h3')].some(h => h.textContent.trim() === 'Settings' && h.getClientRects().length > 0));
        await shot('desk-4-settings'); ok(st, 'the header cog opens Settings', st);
        await page.keyboard.press('Escape'); await nap(800);
        // Switch off live: today's pane comes back (288 px, the foot with its cog, the ▾).
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1800); const O = await look(); await shot('desk-5-off-again'); console.log('off', JSON.stringify(O));
        ok(!O.bar && O.paneW === 288 && /aad-foot/.test(O.cogIn) && O.pick, 'switch off live: no bar, 288 px, the cog back in the foot, the ▾ back', { bar: O.bar, w: O.paneW, cogIn: O.cogIn, pick: O.pick });
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1800); const N = await look();
        ok(N.bar && N.paneW === PANE && /aad-sh/.test(N.cogIn), `switch on again live: the bar, ${PANE} px, the cog in the header`, { bar: N.bar, w: N.paneW, cogIn: N.cogIn });
      }
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 30000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      const look = () => page.evaluate(() => {
        const seen = n => { if (!n || !n.getClientRects().length) return false; const cs = getComputedStyle(n); if (cs.visibility === 'hidden' || cs.display === 'none') return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
        const box = n => { const r = n.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), w: Math.round(r.width) }; };
        const list = [...document.querySelectorAll('.ch-list')].find(seen), bar = list?.querySelector('.ch-pbar'), fab = list?.querySelector('.ch-fab'), dock = document.querySelector('#dock'), scroll = list?.querySelector(':scope > .ch-scroll');
        const pills = bar ? [...bar.querySelectorAll('[data-chpill]')].map(b => ({ k: b.dataset.chpill, text: b.textContent.trim(), sel: b.getAttribute('aria-selected') === 'true', on: b.classList.contains('on'), box: box(b), svg: !!b.querySelector('svg, img'), font: getComputedStyle(b).fontSize })) : [];
        const secs = scroll ? [...scroll.querySelectorAll('.ch-sec-h > span:first-child')].filter(seen).map(n => n.textContent.trim()) : [];
        const ids = scroll ? [...scroll.querySelectorAll('[data-chopen]')].filter(seen).map(n => n.dataset.chopen) : [];
        const bcs = bar ? getComputedStyle(bar) : null, dcs = list?.querySelector('.ch-pdock') ? getComputedStyle(list.querySelector('.ch-pdock')) : null;
        const title = list?.querySelector('.ch-tbar-t');
        return { bar: bar && seen(bar) ? box(bar) : null, pills, fab: fab && seen(fab) ? box(fab) : null, dock: dock ? box(dock) : null, scroll: scroll ? box(scroll) : null, secs, ids,
          barBg: bcs ? bcs.backgroundColor : '', barImg: bcs ? bcs.backgroundImage.slice(0, 80) : '', fade: dcs ? dcs.backgroundImage.slice(0, 60) : '', title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '',
          pick: !!list?.querySelector('[data-chswitch]'), sheet: !!document.querySelector('.ch-sheet'), wbar: [...document.querySelectorAll('.win.app-chats > .wbar')].some(seen), backRow: !!list && [...list.querySelectorAll('[data-chchanback]')].some(seen), view: window.CHATS?.switcher?.view?.(Object.values(window.__wos?.W?.() || {}).find(x => x && !x.thread)) || '' };
      });
      const tap = async sel => { const l = page.locator(sel).filter({ visible: true }).first(); await l.tap(); await nap(1300); };
      // A real finger on the list: CDP touch events from (x0, y) to (x1, y).
      const swipe = async (x0, x1, y, steps = 10) => {
        const c = await ctx.newCDPSession(page), t = (type, x) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        await t('touchStart', x0); for (let i = 1; i <= steps; i++) { await t('touchMove', x0 + (x1 - x0) * i / steps); await nap(16); } await t('touchEnd', x1); await c.detach(); await nap(1400);
      };
      const hold = async (x, y) => { const c = await ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await nap(800); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach(); await nap(700); };
      await tap('#dock .sec-tile[data-sec="chats"]');
      await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(1200);
      const A = await look(); await shot('1-inbox'); console.log('inbox', JSON.stringify(A));
      if (MODE === 'off') {
        ok(!A.bar && A.pills.length === 0, 'off: no pill bar', A.bar);
        ok(A.pick, 'off: the title keeps its ▾ dropdown', A.title);
        ok(A.wbar, 'off: the window bar (agent name, ×) stays', A.wbar);
        await tap('[data-chswitch]'); await tap('[data-csview="sent"]'); const S = await look(); await shot('2-sent'); console.log('sent', JSON.stringify(S));
        ok(S.secs.includes('Processed') && !S.secs.includes('Done'), 'off: Sent sections as today (Working, Processed)', S.secs);
      } else {
        const [pi, ps, pa] = A.pills;
        ok(A.bar && A.pills.map(p => p.text).join('|') === 'Inbox|Sent|Archived', 'one bar of exactly Inbox, Sent, Archived', A.pills.map(p => p.text));
        ok(A.pills.every(p => !p.svg), 'plain words, no icons');
        ok(pi?.sel && pi.on && !ps.sel && !pa.sel, 'Inbox is the selected pill');
        ok(A.bar && Math.abs(pi.box.l - A.bar.l) <= 1 && Math.abs(pi.box.h - A.bar.h) <= 1, 'the selected pill lines up with the container (left edge, full height)', { pill: pi?.box, bar: A.bar });
        ok(A.bar && A.fab && Math.abs((A.bar.t + A.bar.b) / 2 - (A.fab.t + A.fab.b) / 2) <= 2 && A.bar.r < A.fab.l, 'bar and new-chat button on one row, bar left of it', { bar: A.bar, fab: A.fab });
        // James at show-and-tell (2 Dec 2026): slimmer, right-aligned hugging the +, and no agent title bar above the list.
        ok(A.bar && A.fab && A.fab.l - A.bar.r >= 4 && A.fab.l - A.bar.r <= 12 && A.bar.l > 40, 'the bar is right-aligned, hugging the + (not from the left edge)', { bar: A.bar, fab: A.fab });
        ok(A.bar && A.bar.h <= 38 && pi && parseFloat(pi.font) <= 13.5, 'the bar is slim: at most 38 px tall, words at most 13.5 px', { h: A.bar?.h, font: pi?.font });
        ok(!A.wbar, 'no window title bar (agent name, ×) above the list; the list header is the only header', A.wbar);
        ok(A.fab && A.dock && A.fab.b <= A.dock.t && A.dock.t - A.fab.b <= 20, 'the new-chat button keeps its place above the bottom bar (not pushed up)', { fab: A.fab, dock: A.dock });
        ok(A.scroll && A.bar && A.scroll.b >= A.bar.b, 'no extra row: the list runs on under the bar', { scroll: A.scroll, bar: A.bar });
        ok(/^rgb\(/.test(A.barBg) && /gradient/.test(A.barImg), 'the bar is opaque (solid base colour)', { bg: A.barBg, img: A.barImg });
        ok(/gradient/.test(A.fade), 'a fade behind and below the bar', A.fade);
        ok(!A.pick && (/^Inbox/.test(A.title) || (!!process.env.ALSO && !A.title)), 'the title names Inbox, no ▾ dropdown (an AI chats row has no title)', A.title);
        ok(!A.secs.includes('Working') && !A.ids.includes('t-run'), 'Inbox has no Working section (it is in Sent)', A.secs);
        // Opaque: the bar's pixels are the same whatever list text scrolls under it.
        // (inside the rounded ends: the corners outside the curve are the fade's)
        const clip = A.bar ? { x: A.bar.l + A.bar.h / 2, y: A.bar.t + 1, width: A.bar.w - A.bar.h, height: A.bar.h - 2 } : null;
        if (clip) {
          const p1 = await page.screenshot({ clip });
          for (const dy of [23, 57, 131]) {
            await page.evaluate(dy => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(n => n.getClientRects().length); s.scrollTop += dy; }, dy); await nap(350);
            const p2 = await page.screenshot({ clip });
            ok(Buffer.compare(p1, p2) === 0, `bar pixels unchanged with the list scrolled ${dy} px under it (no list text through it)`);
          }
          await shot('1b-scrolled');
          await page.evaluate(() => { const s = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(n => n.getClientRects().length); s.scrollTop = 0; }); await nap(400);
        }
        // Archived switches exactly like Inbox ⇄ Sent (James, 2 Dec 2026): no slide, no fade, no extra frame on the list.
        const moved = k => page.evaluate(k => new Promise(res => { const b = [...document.querySelectorAll('.ch-pbar [data-chpill="' + k + '"]')].find(n => n.getClientRects().length), seen = new Set(), t0 = performance.now();
          b.click(); const tick = () => { const c = [...document.querySelectorAll('.win.app-chats .chats')].find(n => n.getClientRects().length); if (c && (c.style.transform || c.style.opacity || c.style.transition)) seen.add([c.style.transform, c.style.opacity, c.style.transition].join('|')); if (performance.now() - t0 < 500) requestAnimationFrame(tick); else res([...seen]); }; tick(); }), k);
        const mv = {}; for (const k of ['sent', 'archived', 'inbox', 'archived', 'sent', 'inbox']) mv[k] = [...(mv[k] || []), ...(await moved(k))];
        await nap(600); ok(Object.values(mv).every(v => v.length === 0), 'tapping Inbox, Sent and Archived: the list cuts in place every time, no slide or fade (Archived as Inbox ⇄ Sent)', mv);
        await tap('.ch-pbar [data-chpill="sent"]'); const S = await look(); await shot('2-sent'); console.log('sent', JSON.stringify(S));
        ok(S.pills.find(p => p.sel)?.k === 'sent', 'tap Sent: the Sent pill is selected', S.pills);
        ok(S.secs[0] === 'Working' && S.secs.includes('Done') && !S.secs.includes('Processed'), 'Sent shows Working and Done', S.secs);
        ok(S.ids.includes('t-run') && S.ids.includes('t-done'), 'Sent lists the running chat and the done one', S.ids);
        ok(!S.pick && (/^Sent/.test(S.title) || (!!process.env.ALSO && !S.title)), 'title Sent, no ▾', S.title);
        await tap('.ch-pbar [data-chpill="archived"]'); const R = await look(); await shot('3-archived'); console.log('archived', JSON.stringify(R));
        ok(R.pills.find(p => p.sel)?.k === 'archived' && R.ids.includes('t-arch') && !R.ids.includes('t-needs'), 'tap Archived: archived chats, the Archived pill selected', { pills: R.pills.map(p => p.k + ':' + p.sel), ids: R.ids });
        ok(!R.pick && /^Archived/.test(R.title) && R.fab, 'Archived: plain title, the new-chat button still beside the bar', R.title);
        ok(!R.backRow && !R.wbar, 'Archived: its title is the only header (no ‹ Archived back row, no window bar), as Inbox and Sent', { backRow: R.backRow, wbar: R.wbar });
        await tap('.ch-pbar [data-chpill="inbox"]'); const I = await look();
        ok(I.pills.find(p => p.sel)?.k === 'inbox' && I.ids.includes('t-needs'), 'tap Inbox: back to Inbox', I.ids);
        // Swipe on the list: left steps forward, right steps back, the pill follows; nothing past the ends.
        const y = Math.round((I.scroll.t + I.bar.t) / 2), seq = [];
        for (const [x0, x1, want] of [[330, 60, 'sent'], [330, 60, 'archived'], [330, 60, 'archived'], [60, 330, 'sent'], [60, 330, 'inbox'], [60, 330, 'inbox']]) {
          await swipe(x0, x1, y); const L = await look(); const sel = L.pills.find(p => p.sel)?.k; seq.push(sel);
          const listOk = sel === 'sent' ? L.secs.includes('Done') : sel === 'archived' ? L.ids.includes('t-arch') : L.ids.includes('t-needs');
          ok(sel === want && listOk && L.pills.filter(p => p.on).length === 1 && L.pills.find(p => p.on)?.k === want, `swipe ${x1 < x0 ? 'left' : 'right'} -> ${want} (pill and list in sync)`, { sel, on: L.pills.filter(p => p.on).map(p => p.k), secs: L.secs, ids: L.ids.slice(0, 4) });
          if (seq.length === 1) await shot('4-swiped-to-sent');
        }
        // A sideways drag that starts on a row is the list's step too, never a row action; long press still opens the row's sheet.
        const row = await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().boundingBox();
        await swipe(row.x + row.width - 30, row.x + 40, Math.round(row.y + row.height / 2)); const RS = await look();
        ok(!RS.sheet && RS.pills.find(p => p.sel)?.k === 'sent', 'swipe on a row: no row sheet or tray, the list steps to Sent', { sheet: RS.sheet, sel: RS.pills.find(p => p.sel)?.k });
        await tap('.ch-pbar [data-chpill="inbox"]');
        const row2 = await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().boundingBox();
        await hold(Math.round(row2.x + row2.width / 2), Math.round(row2.y + row2.height / 2)); const LP = await look(); await shot('5-long-press');
        ok(LP.sheet, 'long press on a row still opens its actions sheet', LP.sheet);
        await page.evaluate(() => __wos.onBack()); await nap(800);
        // Open a chat: no bar in the thread; Back: the bar is back.
        await tap('.ch-list [data-chopen="t-needs"]'); await nap(600); const Th = await look();
        ok(!Th.bar, 'an open chat has no pill bar', Th.bar);
        ok(Th.wbar, 'an open chat keeps its window bar', Th.wbar);
        await page.evaluate(() => __wos.onBack()); await nap(1300); const B = await look();
        ok(B.bar && B.pills.find(p => p.sel)?.k === 'inbox', 'Back to the list: the bar is back on Inbox', B.pills);
        ok(!B.wbar, 'Back to the list: no window bar again', B.wbar);
        // Full screen (the corner-orb layout moves and lifts the +): the bar still hugs it, on its row.
        await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, true)); await nap(1200); const F = await look(); await shot('7-full');
        const corner = await page.evaluate(() => document.querySelector('.device')?.classList.contains('orb-corner'));
        ok(corner && F.bar && F.fab && F.fab.l - F.bar.r >= 4 && F.fab.l - F.bar.r <= 12 && Math.abs((F.bar.t + F.bar.b) / 2 - (F.fab.t + F.fab.b) / 2) <= 2, 'full screen (corner orb): the bar still hugs the + on its row', { corner, bar: F.bar, fab: F.fab });
        await page.evaluate(() => __wos.setFull(__wos.desks[__wos.idx].focus, false)); await nap(900);
        // Switch off live: today's list comes back.
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1600); const O = await look(); await shot('6-off-again');
        ok(!O.bar && (O.pick || !!process.env.ALSO), 'switch off live: no bar, the title ▾ is back', { bar: O.bar, pick: O.pick });
        ok(O.wbar, 'switch off live: the window bar is back', O.wbar);
      }
    }
    ok(errors.length === 0, 'no page errors', errors);
    ok(writes.length === 0, 'no unexpected writes', writes);
  } catch (e) { fail.push('threw: ' + e.message); console.log('FAIL threw: ' + e.stack); }
  finally { await ctx.close().catch(() => {}); await browser.close().catch(() => {}); }
  console.log(fail.length ? `RESULT FAIL (${fail.length})` : 'RESULT PASS');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
