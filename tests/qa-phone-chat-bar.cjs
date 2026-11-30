'use strict';
// AI and Humans in the phone bar (wizard-ux issue 2163, switch wizard/phone-chat-bar, off by default) in a real browser
// on a disposable synthetic box (every write is refused or answered by the fixture) with the real Messenger app framed
// in the shell (its static/ from a wizard-messenger checkout, QA_MESSENGER=<checkout>; its API is synthetic).
// Phone 412x915, then 360, 320 and 280 px wide.
// QA_SWITCH=on: 1. the bar reads Home · AI · (orb) · Humans · Apps; the tile in front has one accent capsule behind its icon and label (the same size on every tile),
// the accent colour and a bold label, the others are muted; tapping AI / Humans switches lists in place (the frame
// is not reloaded). 2./3. neither list has a window title bar, a title ("AI chats", "Human chats", "Messenger", the
// agent's name) or an X. 4. one row at the top with only the controls, the list right under it. 5. both rows are twins:
// the same top, height, side padding and control order (tabs, the app's own action, search, filter, ⋯). 6. at every
// width the row is one line with no sideways scroll; words shrink to icons first, then controls move into ⋯ in the
// fixed order (search, filter and ⋯ stay), a moved control with a count puts a dot on ⋯, its menu item does the
// control's tap, and Back closes the menu without leaving the list. Then the switch flipped off live: today's bar,
// window bars and Human chats title come back.
// QA_SWITCH=off: today's Chats · Messenger bar, both window bars with their X, Messenger's "Human chats" title.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_SWITCH=on|off] [QA_ALSO=a,b] [QA_WEB=<web dir>]
//        [QA_OUT=dir] node tests/qa-phone-chat-bar.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-chat-bar-2163.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-chat-bar-evidence');
const msgRoot = path.resolve(process.env.QA_MESSENGER || path.join(repo, '..', 'wizard-messenger'), 'static');
if (!fs.existsSync(path.join(msgRoot, 'unified.js'))) { console.error('QA_MESSENGER must point at a wizard-messenger checkout (no ' + msgRoot + ')'); process.exit(2); }
const SWITCH = process.env.QA_SWITCH !== 'off';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [{ id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false }];
const THREADS = {
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-plumb': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'The kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
};
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
// Messenger's synthetic box (copied from wizard-messenger tests/human_chats_header_browser.cjs).
const person = (id, name, net, text, unread, ago) => ({ id, display_name: name, avatar: null, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels: [], unread, muted: false, low_priority: false, last: { text, timestamp: now - ago * M, outgoing: false }, language: '', peer_read_ts: 0 });
const PEOPLE = [person('ana', 'Ana Silva', 'whatsapp', 'Are we still on for dinner tonight?', 2, 1), person('ben', 'Ben Okafor', 'signal', 'Sent you the photos from Saturday', 0, 12),
  person('chloe', 'Chloe Martin', 'telegram', 'Haha yes exactly', 1, 45), person('dan', 'Dan Wu', 'line', 'See you tomorrow', 0, 120)];
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
const report = { origin, web, messenger: msgRoot, switch: SWITCH, steps: {} };
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { ...(SWITCH ? { 'wizard/phone-chat-bar': true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/twin-chats)
    await context.addInitScript(({ mix }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
        'wux.apps.v1': JSON.stringify([{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', kind: 'wizard' }]),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p.startsWith('/messenger/')) {
        const sub = p.slice('/messenger/'.length);
        const ok = result => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result }) });
        if (sub === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
        if (sub === 'api/view/switches') return r.fulfill({ json: { contract: 'wizard.app-switches/1', switches: [] } });
        if (sub === 'api/status') return ok({ state: 'ready', account_configured: true });
        if (sub === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), npub: 'npub1qa', display_name: 'Owner' } });
        if (sub === 'api/contacts') return ok({ contacts: [] });
        if (sub === 'api/invites') return ok({ invites: [] });
        if (sub === 'api/dms') return ok({ dms: [] });
        if (sub === 'api/connectors') return ok({ providers: ['whatsapp', 'signal', 'telegram', 'line'].map(n => ({ network: n, label: n, supported: true, state: 'connected' })) });
        if (sub === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
        if (sub === 'api/unified/groups') return ok({ groups: [], seq: 5 });
        if (sub.startsWith('api/unified/updates')) { await nap(20000).catch(() => {}); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result: { seq: 5 } }) }).catch(() => {}); }
        if (sub.startsWith('api/')) { if (method !== 'GET') entry.refused.push({ method, path: p, reason: 'messenger-write' }); return ok({}); }
        const file = path.join(msgRoot, sub || 'index.html');
        if (!file.startsWith(msgRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (p.startsWith('/contacts/')) { entry.refused.push({ method, path: p, reason: 'messenger-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } }); } // (Messenger's own call)
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }] } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS, tags: true } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
        const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
        return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
      }
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } }); const t0 = s.at / 1000 - 600; return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}-${name}.png`) }); };
    // The bar: each tile's words and how the one in front looks against the others.
    const bar = () => page.evaluate(() => {
      const tiles = [...document.querySelectorAll('#dock .sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), ic = b.querySelector('.dsg'), cs = getComputedStyle(nm), ics = getComputedStyle(ic), cap = getComputedStyle(b, '::before');
        // The capsule (Miguel, 30 Nov 2026): one shape behind the icon AND the label, centred on the tile, shown only in front.
        const r = b.getBoundingClientRect(), px = v => parseFloat(v) || 0, box = { l: r.left + px(cap.left), r: r.right - px(cap.right), t: r.top + px(cap.top), b: r.bottom - px(cap.bottom) };
        const inside = el => { const q = el.getBoundingClientRect(); return q.left >= box.l - .5 && q.right <= box.r + .5 && q.top >= box.t - .5 && q.bottom <= box.b + .5; };
        const pill = +cap.opacity > .5 && cap.backgroundImage !== 'none' && inside(ic) && inside(nm) && Math.abs(px(cap.left) - px(cap.right)) < 1 ? 'capsule' : 'rgba(0, 0, 0, 0)';
        const shown = [...nm.querySelectorAll('span')].filter(x => x.getClientRects().length).map(x => x.textContent).join('') || nm.textContent;
        return { sec: b.dataset.sec, label: shown.trim(), on: b.classList.contains('on'), weight: +cs.fontWeight, color: cs.color, opacity: +getComputedStyle(nm).opacity, pill, capW: Math.round(box.r - box.l), aria: b.getAttribute('aria-label') };
      });
      const p = document.createElement('i'); p.style.color = 'var(--wz-accent, var(--violet-2))'; document.body.append(p); const accent = getComputedStyle(p).color; p.remove();
      return { tiles, accent, current: window.WizCore.phoneSections.current() };
    });
    const seen = 'n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden" && n.getBoundingClientRect().width > 0';
    // The section in front: its window's bar and X, any title, the top row and its controls, the first row under it.
    const front = () => page.evaluate(seenSrc => {
      const seen = eval(seenSrc), box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) }; };
      const desk = [...document.querySelectorAll('.desk')].find(d => { const r = d.getBoundingClientRect(); return r.width && Math.abs(r.left) < 5; });
      const win = desk && [...desk.querySelectorAll('.win')].find(seen);
      const wbar = win?.querySelector(':scope > .wbar'), x = [...(win?.querySelectorAll('[data-wact="close"]') || [])].find(seen);
      const res = { win: win ? box(win) : null, wbar: seen(wbar) ? { ...box(wbar), text: wbar.textContent.trim() } : null, x: !!x, xs: [...(win?.querySelectorAll('[aria-label*="Close" i]') || [])].filter(n => seen(n) && !n.closest('.ch-thread, .ch-fsheet')).map(n => n.getAttribute('aria-label')) };
      const frame = win?.querySelector('iframe');
      if (!frame) {
        const row = [...win.querySelectorAll('.ch-list > .ch-aic')].find(seen);
        const ctl = row ? [...row.querySelectorAll('button')].filter(seen).map(n => ({ name: (n.getAttribute('aria-label') || n.textContent).trim().replace(/, \d+$/, ''), ...box(n) })) : [];
        const first = [...win.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll .ch-sec-h')].find(seen);
        const cs = row && getComputedStyle(row);
        return { ...res, kind: 'ai', row: row ? { ...box(row), sw: row.scrollWidth, cw: row.clientWidth, pl: cs.paddingLeft, pr: cs.paddingRight, icons: row.classList.contains('fit-icons'), wrapped: ctl.some(c => c.t > ctl[0].b - 4) } : null, ctl, first: first ? box(first) : null,
          titles: [...win.querySelectorAll('h1, h2, [data-agent-titlebar], .wt')].filter(seen).map(n => n.textContent.trim()), more: (() => { const m = row?.querySelector('[data-fit-more]'); return seen(m) ? { dot: m.classList.contains('fit-dot') } : null; })(), out: row ? [...row.querySelectorAll('[data-fit-out]')].map(n => (n.getAttribute('aria-label') || n.textContent).trim().replace(/, \d+$/, '')) : [] };
      }
      const fr = box(frame), d = frame.contentDocument; if (!d) return { ...res, kind: 'frame', noDoc: true };
      const fseen = n => !!n && n.getClientRects().length > 0 && d.defaultView.getComputedStyle(n).visibility !== 'hidden' && n.getBoundingClientRect().width > 0;
      const fbox = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left + fr.l), r: Math.round(r.right + fr.l), t: Math.round(r.top + fr.t), b: Math.round(r.bottom + fr.t), h: Math.round(r.height), w: Math.round(r.width) }; };
      const row = [...d.querySelectorAll('.u-hc-row')].find(fseen);
      const ctl = row ? [...row.querySelectorAll('button')].filter(fseen).map(n => ({ name: (n.querySelector('.u-seg-text')?.textContent || n.getAttribute('aria-label') || n.textContent).trim(), ...fbox(n) })) : [];
      const first = [...d.querySelectorAll('.u-list .u-person')].find(fseen), cs = row && d.defaultView.getComputedStyle(row);
      return { ...res, kind: 'messenger', attrs: { phoneBar: d.documentElement.hasAttribute('data-phone-chat-bar'), humanChats: d.documentElement.hasAttribute('data-human-chats') }, boot: frame.contentWindow.__qaBoot || (frame.contentWindow.__qaBoot = Math.random().toString(36).slice(2)),
        row: row ? { ...fbox(row), sw: row.scrollWidth, cw: row.clientWidth, pl: cs.paddingLeft, pr: cs.paddingRight, wrapped: ctl.some(c => c.t > ctl[0].b - 4) } : null, ctl, first: first ? fbox(first) : null,
        titles: [...d.querySelectorAll('h1, h2')].filter(fseen).map(n => n.textContent.trim()), more: (() => { const m = row?.querySelector('.u-hc-more'); return fseen(m) ? { dot: m.classList.contains('fit-dot') } : null; })(), out: row ? [...row.querySelectorAll('[data-fit-out]')].map(n => (n.querySelector('.u-seg-text')?.textContent || n.getAttribute('aria-label') || '').trim()) : [] };
    }, seen);
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1200); };
    await tap('chats');
    await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(800);
    const A = report.steps.ai = await front(), BA = report.steps.barAi = await bar(); await shot('1-ai');
    await tap('slot');
    await page.frameLocator('.desk iframe').first().locator('.u-person', { hasText: 'Ana Silva' }).first().waitFor({ timeout: 20000 }); await nap(1500);
    const H = report.steps.humans = await front(), BH = report.steps.barHumans = await bar(); await shot('2-humans');
    if (!SWITCH) {
      assert.deepEqual(BA.tiles.map(t => t.label), ['Home', 'Chats', 'Messenger', 'Apps'], 'off: today\'s bar ' + JSON.stringify(BA.tiles));
      assert.ok(A.wbar && A.x && H.wbar && H.x, 'off: both windows keep their title bar and X ' + JSON.stringify({ A: A.wbar, H: H.wbar }));
      assert.ok(H.titles.includes('Human chats') || !H.attrs.humanChats, 'off: Messenger as today ' + JSON.stringify(H));
      assert.ok(!H.attrs.phoneBar, 'off: Messenger sees no phone bar');
    } else {
      // 1. The bar.
      const lab = b => b.tiles.map(t => t.label);
      assert.deepEqual(lab(BA), ['Home', 'AI', 'Humans', 'Apps'], '1. Home · AI · Humans · Apps ' + JSON.stringify(BA.tiles));
      for (const [b, sec] of [[BA, 'chats'], [BH, 'slot']]) {
        const on = b.tiles.find(t => t.on), off = b.tiles.filter(t => !t.on);
        assert.equal(on?.sec, sec, '1. the tile in front is ' + sec + ' ' + JSON.stringify(b.tiles));
        assert.ok(on.weight >= 700 && on.color === b.accent && on.pill !== 'rgba(0, 0, 0, 0)', '1. in front: bold, accent, a filled pill ' + JSON.stringify({ on, accent: b.accent }));
        assert.ok(off.every(t => t.weight < 700 && t.opacity < 0.7 && t.pill === 'rgba(0, 0, 0, 0)'), '1. the others are muted ' + JSON.stringify(off));
      }
      assert.deepEqual(BA.tiles.filter(t => t.sec === 'chats' || t.sec === 'slot').map(t => t.aria.split(',')[0]), ['AI chats', 'Human chats'], '1. screen readers hear the long names');
      // 2./3. No window bar, no title, no X.
      for (const [S, n] of [[A, 'AI'], [H, 'Humans']]) {
        assert.equal(S.wbar, null, `2. ${n}: no window title bar ` + JSON.stringify(S.wbar));
        assert.ok(!S.x && !S.xs.length, `3. ${n}: no X ` + JSON.stringify(S.xs));
        assert.ok(!S.titles.some(t => /AI chats|Human chats|Messenger|Agent|Hermes/i.test(t)), `2. ${n}: no title ` + JSON.stringify(S.titles));
      }
      // 4. One row at the top of the screen with the controls, the list right under it.
      for (const [S, n] of [[A, 'AI'], [H, 'Humans']]) {
        assert.ok(S.row && S.row.t - S.win.t <= 6, `4. ${n}: the row is the top of the list ` + JSON.stringify({ row: S.row, win: S.win }));
        assert.ok(S.row.h <= 52 && !S.row.wrapped && S.row.sw <= S.row.cw + 1, `4. ${n}: one line, no sideways scroll ` + JSON.stringify(S.row));
        assert.ok(S.first && S.first.t - S.row.b <= 16, `4. ${n}: the list starts right under it ` + JSON.stringify({ row: S.row, first: S.first }));
      }
      assert.deepEqual(A.ctl.map(c => c.name), ['Inbox', 'Sent', 'Tags', 'Catch me up', 'Search chats', 'Filter and sort'], '4. AI: the controls ' + JSON.stringify(A.ctl));
      assert.deepEqual(H.ctl.map(c => c.name), ['All', 'Unread', 'Medium', 'Low', 'My QR codes', 'Search', 'Filters', 'Inbox options'], '4. Humans: the controls ' + JSON.stringify(H.ctl));
      // 5. Twins: same top, height, side padding; the same order (tabs, the app's own action, search, filter, ⋯).
      assert.ok(Math.abs(A.row.t - H.row.t) <= 1 && Math.abs(A.row.h - H.row.h) <= 1 && A.row.pl === H.row.pl && A.row.pr === H.row.pr, '5. twin rows ' + JSON.stringify({ A: A.row, H: H.row }));
      assert.ok(Math.abs(A.ctl.at(-1).h - H.ctl.at(-1).h) <= 1 && Math.abs(A.ctl.at(-1).w - H.ctl.at(-1).w) <= 1, '5. twin icon buttons ' + JSON.stringify([A.ctl.at(-1), H.ctl.at(-1)]));
      // Tapping switches in place: Messenger's frame is the same page.
      const boot = H.boot; await tap('chats'); await tap('slot');
      const H2 = await front();
      assert.equal(H2.boot, boot, '1. AI ⇄ Humans switches in place, Messenger is not reloaded');
      report.steps.widths = {};
      // 6. Narrower phones and columns: one line, words to icons first, then ⋯ in the fixed order.
      for (const width of [360, 320, 280, 240, 200]) {
        await page.setViewportSize({ width, height: 915 }); await nap(900);
        await tap('chats'); const a = await front(); await tap('slot'); const h = await front();
        report.steps.widths[width] = { ai: { row: a.row, out: a.out, more: a.more, ctl: a.ctl.map(c => c.name) }, humans: { row: h.row, out: h.out, more: h.more, ctl: h.ctl.map(c => c.name) } };
        for (const [S, n] of [[a, 'AI'], [h, 'Humans']]) {
          assert.ok(S.row && S.row.h <= 52 && !S.row.wrapped && S.row.sw <= S.row.cw + 1, `6. ${width}px ${n}: one line, no sideways scroll ` + JSON.stringify(S.row));
          assert.ok(S.ctl.every(c => c.r <= S.row.r + 1 && c.l >= S.row.l - 1), `6. ${width}px ${n}: every control inside the row ` + JSON.stringify(S.ctl));
          for (let i = 1; i < S.ctl.length; i++) assert.ok(S.ctl[i].l >= S.ctl[i - 1].r - 1, `6. ${width}px ${n}: no overlap ` + JSON.stringify(S.ctl));
          assert.ok(S.out.length === 0 || S.more, `6. ${width}px ${n}: what moved is behind a visible ⋯`);
        }
        // search, filter and ⋯ never move; the order of moving is fixed.
        assert.ok(['Search chats', 'Filter and sort'].every(k => a.ctl.some(c => c.name === k)), `6. ${width}px AI: search and filter stay ` + JSON.stringify(a.ctl));
        assert.ok(['Search', 'Filters', 'Inbox options'].every(k => h.ctl.some(c => c.name === k)), `6. ${width}px Humans: search, filter and ⋯ stay ` + JSON.stringify(h.ctl));
        const AI_ORDER = ['Catch me up', 'Tags', 'Sent', 'Inbox'], HU_ORDER = ['My QR codes', 'Low', 'Medium', 'Unread', 'All'];
        assert.deepEqual(a.out.slice().sort((x, y) => AI_ORDER.indexOf(x) - AI_ORDER.indexOf(y)), AI_ORDER.slice(0, a.out.length), `6. ${width}px AI: moved in order ` + JSON.stringify(a.out));
        assert.deepEqual(h.out.slice().sort((x, y) => HU_ORDER.indexOf(x) - HU_ORDER.indexOf(y)), HU_ORDER.slice(0, h.out.length), `6. ${width}px Humans: moved in order ` + JSON.stringify(h.out));
        if (a.out.length && !a.row.icons) assert.fail(`6. ${width}px AI: words shrink to icons before anything moves`);
        if (width === 320) await shot('3-humans-320');
        if (width === 240) { await tap('chats'); await shot('4-ai-240'); }
        if (width === 200) await shot('4-humans-200');
      }
      // c. A moved control with a count puts a dot on ⋯ (Messenger's Unread 2, AI's Inbox count), and the menu does its tap.
      const narrow = report.steps.widths[200];
      assert.ok(narrow.humans.out.includes('Unread') && narrow.humans.more.dot, '6c. Humans 200px: Unread (2) moved, ⋯ has a dot ' + JSON.stringify(narrow.humans));
      await tap('chats');
      const a240 = await front(); await shot('4-ai-200');
      assert.ok(a240.out.length && a240.more?.dot === (a240.out.includes('Inbox') || a240.out.includes('Tags')), '6. AI 200px: something moved into ⋯ ' + JSON.stringify(a240));
      await page.locator('.ch-aic [data-fit-more]').filter({ visible: true }).click(); await nap(400);
      const menu = report.steps.menu = await page.evaluate(() => [...document.querySelectorAll('.wz-fit-menu [role=menuitem]')].map(b => b.textContent.trim()));
      await shot('5-ai-menu');
      assert.ok(menu.length === a240.out.length, '6b. ⋯ lists what moved ' + JSON.stringify({ menu, out: a240.out }));
      await page.evaluate(() => __wos.onBack()); await nap(500);
      const afterBack = await page.evaluate(() => ({ menu: !!document.querySelector('.wz-fit-menu'), sec: window.WizCore.phoneSections.current(), list: !!document.querySelector('.ch-list .ch-aic') }));
      assert.ok(!afterBack.menu && afterBack.sec === 'chats' && afterBack.list, 'Back closes ⋯ and stays on the list ' + JSON.stringify(afterBack));
      if (a240.out.includes('Tags')) {
        await page.locator('.ch-aic [data-fit-more]').filter({ visible: true }).click(); await nap(300);
        await page.locator('.wz-fit-menu [role=menuitem]', { hasText: 'Tags' }).click(); await nap(900);
        const sel = await page.evaluate(() => document.querySelector('.ch-aic [data-chtab="tags"]')?.getAttribute('aria-selected'));
        assert.equal(sel, 'true', '6b. the menu\'s Tags is the Tags tab\'s tap');
        await page.evaluate(() => document.querySelector('.ch-aic [data-chtab="inbox"]')?.click()); await nap(700);
      }
      await tap('slot');
      const fr = page.frameLocator('.desk iframe').first();
      await fr.locator('.u-hc-more').click(); await nap(600);
      const hmenu = report.steps.humansMenu = await fr.locator('[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]').allTextContents();
      await shot('6-humans-menu');
      assert.ok(hmenu.some(t => /Unread/.test(t)) && hmenu.some(t => /QR/.test(t)), 'Humans ⋯ lists the moved controls first ' + JSON.stringify(hmenu));
      await page.keyboard.press('Escape'); await nap(400);
      // Where there is room (a tablet-wide phone shell) the bar spells them out.
      await page.setViewportSize({ width: 720, height: 1000 }); await nap(800);
      const BW = report.steps.barWide = await bar(); await shot('9-wide-bar');
      assert.deepEqual(BW.tiles.filter(t => t.sec === 'chats' || t.sec === 'slot').map(t => t.label), ['AI chats', 'Human chats'], '1. wide: AI chats · Human chats ' + JSON.stringify(BW.tiles));
      // An open chat keeps its own header with Back (the window bar was never its way back), and Back returns to the list.
      await page.setViewportSize({ width: 412, height: 915 }); await nap(600);
      await tap('chats');
      await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().click(); await nap(1500);
      const T = report.steps.thread = await page.evaluate(() => { const seen = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0; const th = [...document.querySelectorAll('.ch-thread')].find(seen); const back = th && [...th.querySelectorAll('button')].find(b => seen(b) && /back/i.test(b.getAttribute('aria-label') || b.textContent)); return { thread: !!th, back: back ? back.getAttribute('aria-label') || back.textContent.trim() : null, top: back ? Math.round(back.getBoundingClientRect().top) : null }; });
      await shot('8-ai-thread');
      assert.ok(T.thread && T.back && T.top >= 0, 'an open chat shows its own Back ' + JSON.stringify(T));
      await page.evaluate(() => __wos.onBack()); await nap(900);
      const TB = await front();
      assert.ok(TB.kind === 'ai' && TB.row && !TB.wbar, 'Back from the chat returns to the list with its one row ' + JSON.stringify(TB.row));
      // Off, live: everything back as today.
      await page.evaluate(() => window.WosExperience.toggle('wizard/phone-chat-bar')); await nap(1500);
      const AO = report.steps.offAi = await front(); await shot('7-flipped-off'); // (still on AI: the list repaints by itself)
      const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean); // (another header switch on beside it keeps its own row and bar)
      if (!ALSO.length) assert.ok(!AO.row, 'flipped off live: AI chats drops the fitted row without a tap ' + JSON.stringify(AO.row));
      else assert.ok(AO.wbar, 'flipped off live with ' + ALSO + ': the window bar is back ' + JSON.stringify(AO.wbar));
      await tap('slot'); const HO = report.steps.offHumans = await front(), BO = await bar();
      assert.deepEqual(BO.tiles.map(t => t.label), ['Home', 'Chats', 'Messenger', 'Apps'], 'flipped off: today\'s bar');
      if (!ALSO.length) assert.ok(AO.wbar && AO.x && HO.wbar && HO.x && !HO.attrs.phoneBar, 'flipped off: window bars and X back, Messenger as today ' + JSON.stringify({ AO: AO.wbar, HO: HO.wbar, attrs: HO.attrs }));
      else assert.ok(AO.wbar && HO.wbar && !HO.attrs.phoneBar, 'flipped off with ' + ALSO + ': window bars back, Messenger leaves the phone bar mode ' + JSON.stringify({ AO: AO.wbar, HO: HO.wbar, attrs: HO.attrs }));
    }
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
    report.pass = true;
  } catch (e) { report.pass = false; report.failure = e.stack; if (page) await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}-failure.png`) }).catch(() => {}); }
  finally { report.entry = entry; fs.writeFileSync(path.join(out, `report-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); await browser.close(); }
  console.log(JSON.stringify({ switch: SWITCH, pass: report.pass, failure: report.failure ? String(report.failure).split('\n')[0] : undefined, out }));
  if (!report.pass) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
