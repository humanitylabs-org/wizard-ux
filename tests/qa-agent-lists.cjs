'use strict';
// An agent's section is the Inbox list filtered to that agent (humanitylabs-org/wizard-ux#2786), in a real Chromium:
// the whole shell from web/ on a fake origin (Playwright routes, no port), every write refused, synthetic threads only.
// James: "They should display the normal inbox list. And I feel like we should have an inbox and sent for each agent.
// So keep it the same as the inbox view, it's just a filter."
// Phone (MODE=phone, 412x915) and the desktop's AI apps view (MODE=desk). Agents: the main one, Philosopher (a
// host-profile agent) and Private (a private, container agent). For each other agent, opened from the AI chats menu
// (phone) or the title's ▾ popover (desktop):
//   - no channel posts (".ch-post"), the same thread rows as Inbox ([data-chopen]) and the pill bar Inbox · Sent;
//   - its Inbox lists exactly the main Inbox's chats that are that agent's, its Sent exactly the main Sent's;
//   - the title names the agent; Back from its Sent is its Inbox, Back from its Inbox is the main Inbox.
// Env: QA_PLAYWRIGHT or NODE_PATH (playwright), QA_WEB (another web/ dir), MODE=phone|desk, OUT (screenshots dir),
// QA_EXPECT=broken (exit 0 only when the agent's list still fails, for a before run).
const { createRequire } = require('node:module');
const path = require('node:path'), fs = require('node:fs');
const SRC = path.resolve(__dirname, '..');
const pw = process.env.QA_PLAYWRIGHT || path.join(path.resolve(process.env.NODE_PATH || 'node_modules'), 'playwright');
const { chromium } = createRequire(__filename)(pw);
const { ownerRead } = require(path.join(SRC, 'tools/qa-desktop-frame-fixture.cjs'));
const MODE = process.env.MODE || 'phone', desk = MODE === 'desk', SKIN = process.env.SKIN || 'nebula';
const OUT = process.env.OUT || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const web = path.resolve(process.env.QA_WEB || path.join(SRC, 'web')), origin = 'https://agent-lists-2786.invalid', prefix = '/wizard-os-home/';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
  { id: 'private', label: 'Private', route: 'container', harness: 'hermes', privacy: 'private', status: 'running', appearance: { glyph: 'v', hue: 300 } },
];
// Threads per agent ('' = the main agent). `seen`: read; `sent`: a Sent log row for it.
const T = {
  '': {
    't-new': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Weather in Lisbon tomorrow?'], ['assistant', 'Sunny, 18 C.']] },
    't-run': { title: 'Booking the train', at: now - 2 * M, status: 'running', sent: 'running', seen: true, msgs: [['user', 'Book the 9:10 train to Porto'], ['assistant', 'Looking at seats.']] },
    't-done': { title: 'Garden plan', at: now - 3 * D, sent: 'done', seen: true, msgs: [['user', 'Plan the garden'], ['assistant', 'Tomatoes by the wall.']] },
  },
  philosopher: {
    'p-new': { title: 'Free will question', at: now - 30 * M, msgs: [['user', 'Can an agent have free will?'], ['assistant', 'In a sense.']] },
    'p-run': { title: 'Stoics reading list', at: now - 4 * M, status: 'running', sent: 'running', seen: true, msgs: [['user', 'Make me a Stoics reading list'], ['assistant', 'Collecting titles.']] },
    'p-done': { title: 'Kant summary', at: now - 2 * D, sent: 'done', seen: true, msgs: [['user', 'Summarise Kant'], ['assistant', 'Duty first.']] },
    'p-arch': { title: 'Old ethics chat', at: now - 9 * D, archived: true, seen: true, msgs: [['user', 'Ethics?'], ['assistant', 'Many.']] },
  },
  private: {
    'v-new': { title: 'Recording summary', at: now - 40 * M, msgs: [['user', 'This recording just finished, tell me what matters'], ['assistant', 'Three decisions.']] },
    'v-run': { title: 'Transcribing the call', at: now - 6 * M, status: 'running', sent: 'running', seen: true, msgs: [['user', 'Transcribe the call'], ['assistant', 'On it.']] },
    'v-done': { title: 'Diary note', at: now - 3 * D, sent: 'done', seen: true, msgs: [['user', 'Note this in my diary'], ['assistant', 'Noted.']] },
  },
};
const owners = Object.fromEntries(Object.entries(T).flatMap(([a, m]) => Object.keys(m).map(id => [id, a])));
const thread = id => T[owners[id]]?.[id];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  preview: s.msgs[1][1], latest_message: { role: 'assistant', content: s.msgs[1][1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at), startedAt: iso(s.at - 6e5), archived: !!s.archived, tags: [] });
let n = 0;
const SENT = () => ({ rows: Object.entries(T).flatMap(([a, m]) => Object.entries(m).filter(([, s]) => s.sent).map(([id, s]) => ({ id: 'sent_' + String(++n).padStart(24, '0'), at: s.at, source: 'orb', text: s.msgs[0][1], route: 'agent', decided_by: 'model', state: s.sent, thread_id: id, ...(a ? { agent: a } : {}), tags: [] }))), next: null, check: null });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.values(T).flatMap(m => Object.entries(m)).filter(([, s]) => s.seen).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 6e4 }])) } });
const fail = [], ok = (c, m, d) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c || d === undefined ? '' : ' ' + JSON.stringify(d))); };
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

(async () => {
  const browser = await chromium.launch();
  const errors = [], writes = [];
  const ctx = await browser.newContext(desk ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(({ skin, desk }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      const kv = { 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) };
      if (!desk) { kv['wos.shell'] = 'phone'; kv['wux.shell'] = 'phone'; }
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, { skin: SKIN, desk });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p.includes('/v1/runs')) return r.abort();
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
      if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: [], tags: true } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
      if (p === '/wizard/hermes/api/sessions') {
        const ag = u.searchParams.get('agent') || '', key = ag === 'hermes' ? '' : ag;
        return r.fulfill({ json: { data: Object.entries(T[key] || {}).map(([k, s]) => raw(k, s)), has_more: false } });
      }
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const id = decodeURIComponent(m[1]), s = thread(id); if (!s) return r.fulfill({ status: 404, json: {} }); const t0 = s.at / 1000 - 600;
        return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content], i) => ({ role, content, timestamp: t0 + i * 30 })) } : { session: raw(id, s) } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
    const shot = async name => { if (OUT) { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(OUT, `${MODE}-${name}.png`) }); } };
    // The list a person sees: the phone's Chats list, the desktop's AI apps pane, or (an agent opened from the pane) the
    // main column's list.
    const LIST = desk ? '.aad-chan > .ch-list, .ch-list.ch-side-feed' : '.ch-list';
    const look = (sel = LIST) => page.evaluate(sel => {
      const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
      const lists = [...document.querySelectorAll(sel)].filter(seen), list = lists.at(-1);
      if (!list) return { none: true };
      const pills = [...list.querySelectorAll('[data-chpill]')].filter(seen).map(b => ({ k: b.dataset.chpill, text: b.textContent.trim(), sel: b.getAttribute('aria-selected') === 'true' }));
      return { lists: lists.length, posts: [...list.querySelectorAll('.ch-post')].filter(seen).length, composer: !!list.querySelector('.ch-chancomp, [data-chchansend], .ch-chan-compose'),
        ids: [...new Set([...list.querySelectorAll('[data-chopen]')].filter(seen).map(n => n.dataset.chopen))], pills,
        title: (list.querySelector('.ch-tbar-t') || list.querySelector('.ch-chan-head, .ch-chanhead'))?.innerText.replace(/\s+/g, ' ').trim() || '',
        text: list.innerText.replace(/\s+/g, ' ').slice(0, 400) };
    }, sel);
    const pill = async k => { await page.locator(`${LIST.split(',').map(s => s + ' [data-chpill="' + k + '"]').join(', ')}`).filter({ visible: true }).last().click(); await nap(900); };
    const back = async () => { if (desk) await page.keyboard.press('Escape'); else await page.evaluate(() => history.back()); await nap(900); };
    if (desk) {
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.__wux, null, { timeout: 30000 });
      await page.evaluate(() => window.__wux.openChatsList()); await nap(2500);
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      await page.waitForFunction(() => document.querySelector('.sec-tile')); await nap(900);
      await page.locator('.sec-tile[data-sec="chats"]').click(); await nap(1200);
    }
    await page.waitForFunction(sel => [...document.querySelectorAll(sel)].some(l => l.querySelector('[data-chopen]')), LIST, { timeout: 15000 }); await nap(1500);
    // The main list: its Inbox and its Sent.
    const mainIn = await look(); await shot('0-main-inbox');
    await pill('sent'); const mainSent = await look(); await shot('0-main-sent');
    await pill('inbox');
    console.log('main inbox', JSON.stringify(mainIn.ids), 'sent', JSON.stringify(mainSent.ids));
    ok(mainIn.ids.length && mainSent.ids.length, 'the main list has chats in Inbox and in Sent', { mainIn, mainSent });
    ok(mainIn.ids.some(id => owners[id] === 'philosopher') && mainIn.ids.some(id => owners[id] === 'private'), 'the main Inbox holds other agents\' chats (unified Chats)', mainIn.ids);
    for (const a of AGENTS.slice(1)) {
      // Open the agent the way a person does: the AI chats menu (phone: tap Chats again) or the title's ▾ (desktop).
      if (desk) await page.locator('.aad-chan [data-chswitch]').filter({ visible: true }).first().click();
      else await page.locator('.sec-tile[data-sec="chats"]').click();
      await nap(700);
      await page.locator(`#chatsSwitch [data-csview="#@agent:${a.id}"]`).filter({ visible: true }).first().click(); await nap(1500);
      const L = await look(); await shot(`${a.id}-1-inbox`);
      console.log(a.id, 'inbox', JSON.stringify(L));
      const want = id => owners[id] === a.id;
      ok(L.posts === 0 && !L.composer, `${a.label}: no channel posts, no message box (the old Channels feed)`, L);
      ok(L.pills.map(p => p.k).join('|') === 'inbox|sent' && L.pills.find(p => p.sel)?.k === 'inbox', `${a.label}: the Inbox · Sent tabs, Inbox selected`, L.pills);
      ok(new RegExp(a.label).test(L.title), `${a.label}: the title names the agent`, L.title);
      ok(L.ids.length > 0 && same(L.ids, mainIn.ids.filter(want)), `${a.label}: its Inbox is exactly the main Inbox's ${a.label} chats`, { got: L.ids, want: mainIn.ids.filter(want) });
      const fab = await page.evaluate(sel => [...document.querySelectorAll(sel)].filter(l => l.getClientRects().length).at(-1)?.querySelector('[data-chfab]')?.getAttribute('aria-label') || '', LIST);
      ok(desk || fab === 'New chat with ' + a.label, `${a.label}: its + starts a new chat with ${a.label}`, fab);
      await pill('sent'); const S = await look(); await shot(`${a.id}-2-sent`);
      console.log(a.id, 'sent', JSON.stringify(S));
      ok(S.pills.find(p => p.sel)?.k === 'sent' && new RegExp(a.label).test(S.title), `${a.label}: Sent selected, still ${a.label}'s list`, { pills: S.pills, title: S.title });
      ok(S.ids.length > 0 && same(S.ids, mainSent.ids.filter(want)), `${a.label}: its Sent is exactly the main Sent's ${a.label} chats`, { got: S.ids, want: mainSent.ids.filter(want) });
      // Sent's last row, Archived N: that agent's archived chats only; Back is its Sent again.
      if (a.id === 'philosopher') {
        await page.locator(`${LIST.split(',').map(x => x + ' [data-chtgarch]').join(', ')}`).filter({ visible: true }).last().click(); await nap(1200);
        const A = await look(); await shot(`${a.id}-3-archived`);
        ok(same(A.ids, ['p-arch']), `${a.label}: Archived from its Sent lists only its archived chats`, A);
        await back(); const AB = await look();
        ok(AB.pills.find(p => p.sel)?.k === 'sent' && new RegExp(a.label).test(AB.title) && same(AB.ids, S.ids), `${a.label}: Back from its Archived is its Sent`, AB);
      }
      await back(); const B1 = await look();
      ok(B1.pills.find(p => p.sel)?.k === 'inbox' && new RegExp(a.label).test(B1.title) && same(B1.ids, L.ids), `${a.label}: Back from its Sent is its Inbox`, B1);
      await back(); const B2 = await look();
      if (desk) ok(same((await look('.aad-chan > .ch-list')).ids, mainIn.ids), `${a.label}: the pane still shows the main Inbox`, B2);
      else ok(B2.pills.find(p => p.sel)?.k === 'inbox' && same(B2.ids, mainIn.ids), `${a.label}: Back from its Inbox is the main Inbox`, B2);
    }
    ok(!errors.length, 'no page errors', errors);
    ok(!writes.length, 'no refused writes', writes);
  } catch (e) { ok(false, 'the steps ran to the end: ' + String(e.message).split('\n')[0]); } finally { await browser.close(); }
  const broken = process.env.QA_EXPECT === 'broken';
  console.log(fail.length ? `${fail.length} failed` : 'all passed');
  process.exitCode = broken ? (fail.length ? 0 : 1) : (fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exitCode = 1; });
