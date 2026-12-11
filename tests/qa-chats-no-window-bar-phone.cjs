'use strict';
// Phone Chats never shows the window bar (wizard-ux issue 2814): list and open thread; desktop keeps it (MODE=desk).
// Env as tests/qa-ai-chats-pill-bar.cjs: QA_PLAYWRIGHT, MODE=on|desk, W, H, SKIN, OUT.
// AI chats pill bar (wizard-ux issue 2235, on for everyone since its switch wizard/ai-chats-pill-bar went; phone and desktop), in a real
// Chromium: the whole phone shell from web/ on a fake origin (Playwright routes, no port), every write refused.
// On: Inbox · Sent · Archived float at the bottom centred between the left edge and the new-chat button, on its row, in one opaque rounded container (plain
// words, the selected pill flush with its left edge), the list fades under it, a tap and a sideways swipe on the list
// both switch lists with the pill in sync, rows have no swipe (long press still opens their sheet), the title has no
// ▾, Sent shows Working and Done, Inbox no Working section. Desktop (MODE=desk): the AI apps pane, below.
// Show-and-tell changes (James, 2 Dec 2026): no window title bar above the list, the bar slim (centred left of the +, issue 2348),
// Archived switches exactly like Inbox ⇄ Sent (no slide).
// Env: QA_PLAYWRIGHT or NODE_PATH (playwright), QA_WEB (web/ folder, default ./web), MODE=on|desk, SKIN, W, H,
// ALSO (comma-separated other switches to turn on), OUT (screenshots dir).
const { createRequire } = require('node:module');
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const pw = process.env.QA_PLAYWRIGHT || path.join(path.resolve(process.env.NODE_PATH || 'node_modules'), 'playwright');
const { chromium } = createRequire(__filename)(pw);
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const MODE = process.env.MODE || 'on', W = +(process.env.W || 390), H = +(process.env.H || 844), SKIN = process.env.SKIN || 'nebula';
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://chats-wbar.invalid', prefix = '/wizard-os-home/';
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
    const shot = async n => { if (OUT) { await nap(300); await page.screenshot({ path: path.join(OUT, `${desk ? 'desk' : 'phone-' + W}-${SKIN}-${n}.png`) }); } };
    // Every Chats window bar on screen, and the thread header's top edge.
    const look = () => page.evaluate(() => {
      const seen = n => { if (!n || !n.getClientRects().length) return false; const cs = getComputedStyle(n); if (cs.visibility === 'hidden' || cs.display === 'none') return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
      const wins = [...document.querySelectorAll('.win.app-chats')].filter(seen);
      const bars = wins.map(w => w.querySelector(':scope > .wbar')).filter(seen);
      const win = wins[0], body = win?.querySelector(':scope > .wbody');
      const thead = [...document.querySelectorAll('.win.app-chats [data-chback], .win.app-chats .ch-thread-head, .win.app-chats .ch-th')].find(seen);
      return { wins: wins.length, wbar: bars.length > 0, barText: bars.map(b => b.textContent.replace(/\s+/g, ' ').trim()).join(' | '), acts: bars.flatMap(b => [...b.querySelectorAll('[data-wact]')].map(a => a.dataset.wact)),
        winTop: win ? Math.round(win.getBoundingClientRect().top) : null, bodyTop: body ? Math.round(body.getBoundingClientRect().top) : null, head: thead ? Math.round(thead.getBoundingClientRect().top) : null,
        list: [...document.querySelectorAll('.win.app-chats .ch-list')].some(seen), thread: [...document.querySelectorAll('.win.app-chats [data-chopen="t-needs"]')].some(seen) ? 'row' : '' };
    });
    if (desk) {
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 });
      await page.evaluate(() => window.__wux.openChatsList()); await nap(2500);
      await page.locator('[data-chopen="t-needs"]').filter({ visible: true }).first().click(); await nap(2000);
      // The desktop's Chats windows keep their bar (display not none; the AI apps layout parks it as a 1 px strip).
      // (the AI apps layout shows Chats in its pane, not a window: a bare Chats window is added to read the shell's rules)
      const D = await page.evaluate(() => { const real = [...document.querySelectorAll('.win.app-chats > .wbar')];
        if (!real.length) { const w = document.createElement('div'); w.className = 'win app-chats'; w.innerHTML = '<header class="wbar"><span class="wt">Agent</span></header><div class="wbody"></div>'; document.body.append(w); real.push(w.firstChild); }
        return { shell: document.documentElement.dataset.shell, bars: real.map(b => ({ display: getComputedStyle(b).display })) }; });
      await shot('thread'); console.log('desk', JSON.stringify(D));
      ok(D.shell === 'desktop' && D.bars.every(b => b.display !== 'none'), 'desktop: a Chats window keeps its window bar', D);
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 30000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      const tap = async sel => { const l = page.locator(sel).filter({ visible: true }).first(); await l.tap(); await nap(1300); };
      await tap('#dock .sec-tile[data-sec="chats"]');
      await page.locator('.ch-list [data-chopen="t-needs"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(1200);
      const L = await look(); await shot('1-list'); console.log('list', JSON.stringify(L));
      ok(L.wins && !L.wbar, 'phone list: no window bar', L);
      await tap('.ch-list [data-chopen="t-needs"]'); await nap(800);
      const T = await look(); await shot('2-thread'); console.log('thread', JSON.stringify(T));
      ok(T.wins && !T.wbar, 'phone open thread: no window bar (agent name, Full screen, ×) above the thread header', T);
      ok(T.head !== null && T.winTop !== null && T.head - T.winTop <= 24, 'phone open thread: the thread header sits at the top of the window', T);
      await page.evaluate(() => __wos.onBack()); await nap(1300);
      const B = await look(); console.log('back', JSON.stringify(B));
      ok(B.list && !B.wbar, 'Back: the list again, still no window bar', B);
      // An app window on the phone keeps its own bar (only Chats windows lose theirs).
      const appBar = await page.evaluate(() => { const w = document.createElement('div'); w.className = 'win app-frame'; w.innerHTML = '<header class="wbar"><span class="wt">App</span></header><div class="wbody"></div>'; document.body.append(w); const d = getComputedStyle(w.firstChild).display; w.remove(); return d; });
      ok(appBar !== 'none', 'phone: an app window keeps its bar', appBar);
    }
    ok(errors.length === 0, 'no page errors', errors);
    ok(writes.length === 0, 'no unexpected writes', writes);
  } catch (e) { fail.push('threw: ' + e.message); console.log('FAIL threw: ' + e.stack); }
  finally { await ctx.close().catch(() => {}); await browser.close().catch(() => {}); }
  console.log(fail.length ? `RESULT FAIL (${fail.length})` : 'RESULT PASS');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
