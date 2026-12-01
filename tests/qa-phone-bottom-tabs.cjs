'use strict';
// Chat tabs at the bottom (wizard-ux issues 2220, 2247 and 2270, switch wizard/phone-bottom-tabs, off by default) in a
// real browser on a disposable synthetic box (every write is refused or answered by the fixture) with the real Messenger
// framed in the shell (its static/ from a wizard-messenger checkout, QA_MESSENGER=<checkout>; its API is synthetic).
// Phone QA_W x 915 (default 412). Miguel (2270): "the human chat looks good with the mobile menu but the AI chat looks
// off ... The human one is correct." So AI chats' bottom row is measured against Human chats' own row in the same run.
// QA_SWITCH=on: Human chats (Messenger) is measured first, the switch-off top menu is recorded (flipped off live), then
// with the switch on:
//   1. the AI chats row sits at the bottom, its bottom touching the top of the bottom bar, and looks like Messenger's
//      row: same height, hairline on top, the tabs at the left (first tab within 4 px of Messenger's first filter), same
//      word size and weight, the selected word in Messenger's selected colour, count pills like Messenger's;
//   2. search and filter (and Catch me up) inside that row at its right end, icons the size of Messenger's, the last one
//      ending where Messenger's ⋮ ends; nothing of it at the top (no .ch-aic-notabs row, the first row is a chat);
//   3. the + is round, Messenger's size and colour, at Messenger's distance from the right edge and over the row;
//   4. rows: no card (no rounded container), full width, dividers across the full width, Messenger's row height and
//      circle size;
//   5. one line: every control on the same line inside the 48 px row (also at QA_W=320);
//   6. taps on Sent / Tags / Inbox switch views and the row stays at the bottom; search and filter work from it; an
//      open chat and Human chats draw no shell menu at the bottom; Back returns to the list with it; no ring around the
//      orb (the orb and halo stay); the bar keeps its five items.
//   Then the switch flipped off live: the menu back at the top, pixel-equal to before, the ring back.
// QA_SWITCH=off: the menu at the top, nothing at the bottom, the ring drawn.
// QA_ALSO=a,b: other switches on beside it (e.g. wizard/ai-chats, wizard/phone-chat-bar, wizard/top-tabs).
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_SWITCH=on|off] [QA_ALSO=a,b] [QA_W=390]
//        [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-phone-bottom-tabs.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bottom-tabs-2220.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bottom-tabs-evidence');
const msgRoot = path.resolve(process.env.QA_MESSENGER || path.join(repo, '..', 'wizard-messenger'), 'static');
if (!fs.existsSync(path.join(msgRoot, 'unified.js'))) { console.error('QA_MESSENGER must point at a wizard-messenger checkout (no ' + msgRoot + ')'); process.exit(2); }
const SWITCH = process.env.QA_SWITCH !== 'off', ID = 'wizard/phone-bottom-tabs';
const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean), TAG = (ALSO.length ? '-' + ALSO.map(a => a.split('/').pop()).join('+') : '') + '-' + (process.env.QA_W || 412);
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
  const context = await browser.newContext({ viewport: { width: +(process.env.QA_W || 412), height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { ...(SWITCH ? { [ID]: true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/twin-chats)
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
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}${TAG}-${name}.png`) }); };
    // On screen: drawn, and inside the viewport (a section's desk slides sideways out of it).
    const seen = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).visibility === 'hidden') return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.right > 0 && r.left < innerWidth; };
    const look = () => page.evaluate(seenSrc => {
      const seen = eval(seenSrc), box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) }; };
      const dock = document.querySelector('#dock'), ring = document.querySelector('#orbWrap .orb-ring');
      const list = [...document.querySelectorAll('.ch-list')].find(seen);
      const menu = list ? [...list.children].find(n => n.dataset.morphKey === 'tbar' && seen(n)) : null;
      const scroll = list?.querySelector(':scope > .ch-scroll');
      const kids = list ? [...list.children].filter(seen) : [];
      const idx = n => kids.indexOf(n);
      // The menu's items, in order, with the look a person sees.
      const items = menu ? [...menu.querySelectorAll('button, h2')].filter(seen).map(b => { const cs = getComputedStyle(b), r = box(b);
        return { cls: b.className, k: b.dataset.chtab || b.getAttribute('aria-label') || b.textContent.trim(), text: b.textContent.trim(), sel: b.getAttribute('aria-selected'), w: r.w, h: r.h, l: r.l,
          font: cs.font, color: cs.color, bg: cs.backgroundColor + cs.backgroundImage, border: cs.border, radius: cs.borderRadius, shadow: cs.boxShadow }; }) : [];
      const firstRow = list?.querySelector('.ch-scroll [data-chopen]');
      // The list's last row in the flow (the moved menu's last part with the switch on): not the floating New chat button.
      const flow = kids.filter(n => !/^(absolute|fixed)$/.test(getComputedStyle(n).position));
      const last = flow.at(-1);
      return { rows: document.querySelectorAll('.ch-btabs').length, menu: menu ? { ...box(menu), cls: menu.className, html: menu.outerHTML.length, bg: getComputedStyle(menu).backgroundColor, border: getComputedStyle(menu).borderBottom + '|' + getComputedStyle(menu).borderTop } : null,
        menuAfterScroll: !!(menu && scroll && idx(menu) > idx(scroll)), last: last ? { ...box(last), cls: last.className } : null, items, scroll: scroll ? box(scroll) : null, firstRow: firstRow && seen(firstRow) ? box(firstRow) : null,
        dock: box(dock), tiles: [...dock.querySelectorAll('.sec-tile, #orbWrap')].filter(seen).map(n => n.dataset.sec || n.id), inDock: !!dock.querySelector('[data-chtab]'),
        ring: ring ? seen(ring) && getComputedStyle(ring).display !== 'none' : false, orb: seen(document.querySelector('#orb')),
        halo: !!document.querySelector('#orbWrap .orb-halo') && getComputedStyle(document.querySelector('#orbWrap .orb-halo')).display !== 'none',
        fab: (() => { const f = list?.querySelector(':scope > .ch-fab'); return f && seen(f) ? box(f) : null; })(),
        thread: [...document.querySelectorAll('.ch-thread')].some(seen), sec: window.WizCore.phoneSections.current() };
    }, seen.toString());
    // The menu's own pixels: the row is see-through, so the orb's glow under the bar would show through it at the bottom
    // (the shell's backdrop, not the menu); it is hidden for the two shots only.
    const menuPng = async () => {
      const tag = await page.addStyleTag({ content: '#orbWrap, #orbWrap *, .orb-halo { visibility: hidden !important; } body, #device, .device, .win, .ch-list { background-image: none !important; }' }); await nap(200);
      try { return await page.locator('.ch-list > [data-morph-key="tbar"]').filter({ visible: true }).first().screenshot({ animations: 'disabled' }); }
      finally { await tag.evaluate(n => n.remove()); }
    };
    // Pixel compare in the page (canvas): the largest channel difference and how many pixels differ by more than 32
    // (the see-through row shows the skin's starfield behind it, which twinkles by a few levels; any text, icon, count,
    // colour or position change is far above that).
    const pixDiff = (a, b) => page.evaluate(async ([a, b]) => {
      const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + src; });
      const [x, y] = await Promise.all([load(a), load(b)]);
      if (x.width !== y.width || x.height !== y.height) return { size: [x.width, x.height, y.width, y.height], max: 255, over: x.width * x.height };
      const data = img => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const p = data(x), q = data(y); let max = 0, over = 0;
      for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); if (d > max) max = d; if (d > 32) over++; }
      return { max, over };
    }, [a.toString('base64'), b.toString('base64')]);
    const same = (a, b) => { const k = x => x.items.map(({ l, ...i }) => i); return JSON.stringify(k(a)) === JSON.stringify(k(b)) && a.menu.h === b.menu.h && a.menu.w === b.menu.w && a.menu.cls === b.menu.cls && a.menu.bg === b.menu.bg && a.menu.border === b.menu.border; };
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1200); };
    const flip = async () => { await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500); };
    await tap('chats');
    await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(800);
    if (!SWITCH) {
      const A = report.steps.ai = await look(); await shot('1-ai');
      assert.equal(A.rows, 0, 'off: no restyled bottom row ' + JSON.stringify(A));
      assert.ok(A.menu && !A.menuAfterScroll && A.menu.t < A.scroll.t, 'off: the menu at the top as today ' + JSON.stringify(A.menu));
      assert.ok(A.ring, 'off: the ring around the orb is drawn as today');
    } else {
      // Human chats' own row, + and rows (Messenger in its frame), measured first.
      await tap('slot');
      await page.frameLocator('.desk iframe').first().locator('.u-person', { hasText: 'Ana Silva' }).first().waitFor({ timeout: 20000 }); await nap(1200);
      await shot('0-humans');
      const HU = report.steps.messenger = await page.frames().find(f => f.url().includes('/messenger/')).evaluate(() => {
        const box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) }; };
        const shown = n => n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
        const row = document.querySelector('#unified-inbox .u-hc-row'), cs = getComputedStyle(row);
        const tabs = [...row.querySelectorAll('.u-seg-btn')].filter(shown), sel = tabs.find(t => t.getAttribute('aria-checked') === 'true') || tabs[0], other = tabs.find(t => t !== sel);
        const count = [...row.querySelectorAll('.u-seg-btn:not([aria-checked="true"]) .u-seg-count')].find(shown);
        const acts = [...row.querySelectorAll('.u-hc-actions .icon-button')].filter(shown), fab = document.querySelector('#unified-inbox .u-fab');
        const person = [...document.querySelectorAll('.u-list .u-person')].find(shown), av = person.querySelector('.u-av-wrap, .u-avatar'), list = document.querySelector('#unified-inbox .u-list');
        // Messenger's row is drawn with underlined tabs (its phone bar / twin look, the one the issue describes) or, with
        // neither of those switches on, as a segmented control; the AI chats row takes the underlined look either way.
        const underline = getComputedStyle(sel, '::after').content !== 'none';
        return { underline, row: { ...box(row), borderTop: cs.borderTopWidth, borderBottom: cs.borderBottomWidth, frameW: innerWidth },
          tab: { l: box(tabs[0]).l, font: getComputedStyle(other).fontSize + ' ' + getComputedStyle(other).fontWeight, color: getComputedStyle(other).color, sel: getComputedStyle(sel).color, h: box(tabs[0]).h },
          count: count ? { bg: getComputedStyle(count).backgroundColor, color: getComputedStyle(count).color, h: box(count).h } : null,
          acts: acts.map(n => ({ ...box(n), svg: box(n.querySelector('svg')).w, color: getComputedStyle(n).color })),
          fab: { ...box(fab), radius: getComputedStyle(fab).borderRadius, bg: getComputedStyle(fab).backgroundColor, color: getComputedStyle(fab).color },
          person: box(person), av: box(av), list: box(list) };
      });
      await tap('chats');
      // The switch-off top menu, for the comparison (flipped off live, then on again).
      await flip();
      const O0 = report.steps.offTop = await look(); const offPng = await menuPng(); fs.writeFileSync(path.join(out, `menu-off${TAG}.png`), offPng);
      assert.ok(O0.menu && !O0.menuAfterScroll, 'reference: the menu at the top with the switch off ' + JSON.stringify(O0.menu));
      await flip();
      const A = report.steps.ai = await look(); await shot('1-ai');
      const onPng = await menuPng(); fs.writeFileSync(path.join(out, `menu-on${TAG}.png`), onPng);
      const M = report.steps.match = await page.evaluate(() => {
        const box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) }; };
        const shown = n => n && n.getClientRects().length && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
        const list = [...document.querySelectorAll('.ch-list.ch-menu-bottom')].find(shown), row = list?.querySelector(':scope > .ch-top.ch-aic');
        if (!row) return null;
        const cs = getComputedStyle(row), tabs = [...row.querySelectorAll('.ch-ttab')].filter(shown), sel = tabs.find(t => t.getAttribute('aria-selected') === 'true'), other = tabs.find(t => t !== sel);
        const count = [...row.querySelectorAll('.ch-ttab:not([aria-selected="true"]) i')].find(shown);
        const ctrls = [...row.children].filter(n => !n.matches('nav') && shown(n)).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        const all = [...tabs, ...ctrls].map(box), fab = list.querySelector(':scope > .ch-fab');
        const wrap = list.querySelector('.ch-scroll .ch-ib-wrap'), rowEl = wrap?.querySelector(':scope > .ch-row'), av = wrap?.querySelector('.ch-ib-av'), card = wrap?.parentElement;
        const second = list.querySelectorAll('.ch-scroll .ch-ib-wrap')[1], div = second ? getComputedStyle(second, '::before') : null;
        return { vw: innerWidth, row: { ...box(row), borderTop: cs.borderTopWidth, borderBottom: cs.borderBottomWidth, wraps: cs.flexWrap },
          tab: { l: box(tabs[0]).l, font: getComputedStyle(other).fontSize + ' ' + getComputedStyle(other).fontWeight, color: getComputedStyle(other).color, sel: getComputedStyle(sel).color, h: box(tabs[0]).h },
          under: { content: getComputedStyle(sel, '::after').content, bg: getComputedStyle(sel, '::after').backgroundColor, h: getComputedStyle(sel, '::after').height },
          count: count ? { bg: getComputedStyle(count).backgroundColor, color: getComputedStyle(count).color, h: box(count).h } : null,
          ctrls: ctrls.map(n => ({ k: n.getAttribute('aria-label') || n.className, ...box(n), svg: n.querySelector('svg') ? box(n.querySelector('svg')).w : 0, color: getComputedStyle(n).color, bg: getComputedStyle(n).backgroundColor })),
          oneLine: all.every(r => r.t >= box(row).t - 1 && r.b <= box(row).b + 1), overflow: row.scrollWidth > row.clientWidth + 1 && getComputedStyle(row).overflow !== 'hidden' ? row.scrollWidth : 0,
          inRow: all.every(r => r.l >= -1 && r.r <= innerWidth + 1),
          notabs: [...document.querySelectorAll('.ch-aic-notabs')].some(shown),
          fab: fab ? { ...box(fab), radius: getComputedStyle(fab).borderRadius, bg: getComputedStyle(fab).backgroundColor, color: getComputedStyle(fab).color } : null,
          card: card ? { bg: getComputedStyle(card).backgroundColor, radius: getComputedStyle(card).borderRadius, ...box(card) } : null,
          person: rowEl ? box(rowEl) : null, av: av ? box(av) : null, list: box(list),
          divider: div ? { content: div.content, left: div.left, right: div.right, w: Math.round(parseFloat(div.width) || 0) } : null };
      });
      const near = (a, b, d = 2) => Math.abs(a - b) <= d;
      // 1. At the bottom, right above the bar, the row shaped like Messenger's.
      assert.equal(A.rows, 0, '1. no second, restyled tab row ' + JSON.stringify(A));
      assert.ok(A.menu && A.menuAfterScroll && M, '1. the AI chats row is drawn after the list rows ' + JSON.stringify(A.menu));
      assert.ok(Math.abs(A.last.b - A.dock.t) <= 2 && A.menu.t >= A.scroll.b - 1, '1. directly above the bottom bar ' + JSON.stringify({ menu: A.menu, last: A.last, dock: A.dock }));
      assert.ok(near(M.row.h, 48, 1) && M.row.borderTop === '1px' && M.row.borderBottom === '0px' && M.row.borderTop === HU.row.borderTop && M.row.borderBottom === HU.row.borderBottom, '1. the row: 48 px, Messenger\'s hairline on top ' + JSON.stringify({ ai: M.row, messenger: HU.row }));
      assert.ok(M.under.content !== 'none' && M.under.h === '3px' && M.tab.sel === M.under.bg && M.tab.sel !== M.tab.color, '1. the selected tab: accent word, underlined ' + JSON.stringify(M));
      if (HU.underline) {
        assert.ok(near(M.row.h, HU.row.h, 4), '1. the row: Messenger\'s height (its matched-pair look pads 3 px more) ' + JSON.stringify({ ai: M.row, messenger: HU.row }));
        assert.ok(near(M.tab.l, HU.tab.l, 4), '1. first tab within 4 px of Messenger\'s first filter ' + JSON.stringify({ ai: M.tab.l, messenger: HU.tab.l }));
        const fsz = f => parseFloat(f), fw = f => f.split(' ')[1]; // (Messenger's matched-pair look draws 13.5 px words in 38 px tabs)
        assert.ok(Math.abs(fsz(M.tab.font) - fsz(HU.tab.font)) <= .5 && fw(M.tab.font) === fw(HU.tab.font) && M.tab.color === HU.tab.color && M.tab.sel === HU.tab.sel && near(M.tab.h, HU.tab.h, 7), '1. the tabs: Messenger\'s word size, colour and selected colour ' + JSON.stringify({ ai: M.tab, messenger: HU.tab }));
        if (M.count && HU.count) assert.ok(M.count.bg === HU.count.bg && M.count.color === HU.count.color && near(M.count.h, HU.count.h), '1. count pills like Messenger\'s ' + JSON.stringify({ ai: M.count, messenger: HU.count }));
      } else assert.ok(M.tab.l <= 8, '1. the tabs start at the left ' + JSON.stringify(M.tab));
      // 2. Search and filter inside the row at its right end, Messenger's icons; nothing at the top.
      const ks = M.ctrls.map(c => c.k);
      assert.ok(ks.includes('Search chats') && ks.includes('Filter and sort'), '2. search and filter in the bottom row ' + JSON.stringify(ks));
      assert.ok(ks.indexOf('Search chats') < ks.indexOf('Filter and sort'), '2. search, then filter, as in Messenger ' + JSON.stringify(ks));
      assert.ok(near(M.ctrls.at(-1).r, HU.acts.at(-1).r, 4) && M.ctrls.every(c => c.l > M.tab.l + 100), '2. the icons at the right end, ending where Messenger\'s end ' + JSON.stringify({ ai: M.ctrls, messenger: HU.acts }));
      assert.ok(M.ctrls.every(c => c.svg === HU.acts[0].svg && c.color === HU.acts[0].color && /rgba\(0, 0, 0, 0\)|transparent/.test(c.bg)), '2. plain icons the size and colour of Messenger\'s ' + JSON.stringify({ ai: M.ctrls, messenger: HU.acts }));
      assert.ok(!M.notabs, '2. no separate top row of search and filter');
      assert.ok(A.scroll.t < O0.scroll.t && A.scroll.b <= A.menu.t + 1, '2. nothing at the top, the list ends at the row ' + JSON.stringify({ off: O0.scroll, on: A.scroll, menu: A.menu }));
      // 3. The + : round, Messenger's size, colour and place.
      assert.ok(M.fab && M.fab.radius === HU.fab.radius && near(M.fab.w, HU.fab.w) && near(M.fab.h, HU.fab.h) && M.fab.bg === HU.fab.bg && M.fab.color === HU.fab.color, '3. the + is Messenger\'s round button ' + JSON.stringify({ ai: M.fab, messenger: HU.fab }));
      assert.ok(near(M.vw - M.fab.r, HU.row.frameW - HU.fab.r) && near(M.row.t - M.fab.b, HU.row.t - HU.fab.b), '3. the + sits where Messenger\'s does over the row ' + JSON.stringify({ ai: [M.vw - M.fab.r, M.row.t - M.fab.b], messenger: [HU.row.frameW - HU.fab.r, HU.row.t - HU.fab.b] }));
      // 4. Plain rows: no card, full width, full-width dividers, Messenger's height and circle.
      assert.ok(M.card && /rgba\(0, 0, 0, 0\)|transparent/.test(M.card.bg) && M.card.radius === '0px' && near(M.card.w, M.list.w), '4. no rounded card around the rows ' + JSON.stringify(M.card));
      assert.ok(near(M.person.w, M.list.w) && near(M.person.h, HU.person.h) && near(M.av.w, HU.av.w) && near(M.av.l, HU.av.l + (HU.list.l || 0), 3), '4. full-width rows at Messenger\'s height and circle size ' + JSON.stringify({ ai: [M.person, M.av], messenger: [HU.person, HU.av] }));
      assert.ok(M.divider && M.divider.left === '0px' && near(M.divider.w, M.list.w), '4. dividers across the full width ' + JSON.stringify(M.divider));
      // 5. One line, never a second row.
      assert.ok(M.oneLine && M.inRow && !M.overflow && M.row.wraps === 'nowrap', '5. every control on one line inside the row ' + JSON.stringify(M));
      assert.ok(!A.fab || A.fab.b <= A.menu.t, '3. the New chat button sits over the row, not on it ' + JSON.stringify({ fab: A.fab, menu: A.menu }));
      // 6. The bar stays five items; no ring around the orb.
      assert.ok(!A.inDock && A.tiles.length === 5, '6. five items in the bar, no tab inside it ' + JSON.stringify(A.tiles));
      assert.ok(!A.ring && A.orb && A.halo, '6. no ring, the orb and its halo stay ' + JSON.stringify({ ring: A.ring, orb: A.orb, halo: A.halo }));
      // 6. Taps in the moved menu switch views; it stays at the bottom.
      const tabs = A.items.filter(i => /^(inbox|sent|tags)$/.test(i.k)).map(i => i.k);
      for (const k of ['sent', 'tags', 'inbox'].filter(k => tabs.includes(k))) {
        await page.locator(`.ch-list > [data-morph-key="tbar"] [data-chtab="${k}"]`).filter({ visible: true }).first().click(); await nap(900);
        const S = report.steps[k] = await look(); await shot('2-' + k);
        assert.ok(S.menu && S.menuAfterScroll && Math.abs(S.last.b - S.dock.t) <= 2 && S.items.find(i => i.k === k)?.sel === 'true', `3. ${k}: opens, the menu stays at the bottom ` + JSON.stringify(S));
      }
      // 3. Search and filter from the moved menu: the field opens with the menu at the bottom, the filter menu opens.
      if (A.items.some(i => i.k === 'Search chats')) {
        await page.locator('.ch-list > [data-morph-key="tbar"] [data-chtbsearch]').filter({ visible: true }).first().click(); await nap(900);
        const Q = report.steps.search = await page.evaluate(() => { const i = [...document.querySelectorAll('.ch-list [data-chsearch]')].find(n => n.getClientRects().length), d = document.querySelector('#dock').getBoundingClientRect(), s = document.querySelector('.ch-list .ch-scroll').getBoundingClientRect();
          if (!i) return null; const r = i.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), dockT: Math.round(d.top), scrollB: Math.round(s.bottom), focus: document.activeElement === i }; });
        await shot('2-search');
        assert.ok(Q && Q.t >= Q.scrollB - 1 && Q.b <= Q.dockT + 1, '3. the search field opens down with the menu, above the bar ' + JSON.stringify(Q));
        await page.locator('.ch-list > [data-morph-key="tbar"] [data-chtbsearch]').filter({ visible: true }).first().click(); await nap(900);
      }
      if (A.items.some(i => i.k === 'Filter and sort')) {
        await page.locator('.ch-list > [data-morph-key="tbar"] [data-chfbtn]').filter({ visible: true }).first().click(); await nap(900);
        const sheet = await page.locator('.ch-list [data-chfsheet] .ch-fcard').filter({ visible: true }).count(); await shot('2-filter');
        assert.ok(sheet === 1, '3. the filter menu opens from the moved menu');
        await page.locator('.ch-list > [data-morph-key="tbar"] [data-chfbtn]').filter({ visible: true }).first().click({ force: true }).catch(() => {}); await nap(900);
        await page.evaluate(() => { const c = document.querySelector('.ch-list [data-chfsheet]'); if (c) c.click(); }); await nap(600);
      }
      // 3. An open chat draws no list menu.
      await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().click(); await nap(1500);
      const T = report.steps.thread = await look(); await shot('3-thread');
      assert.ok(T.thread && !T.menu, '3. an open chat shows no list menu ' + JSON.stringify({ thread: T.thread, menu: T.menu }));
      await page.evaluate(() => __wos.onBack()); await nap(900);
      const B = await look();
      assert.ok(!B.thread && B.menu && B.menuAfterScroll && B.sec === 'chats', '3. Back returns to the list with its menu at the bottom ' + JSON.stringify(B));
      // 3. Another app (Human chats in Messenger) draws no shell menu.
      await tap('slot');
      await page.frameLocator('.desk iframe').first().locator('.u-person', { hasText: 'Ana Silva' }).first().waitFor({ timeout: 20000 }); await nap(1200);
      const H = report.steps.humans = await look(); await shot('4-humans');
      assert.ok(!H.menu && H.rows === 0, '3. no shell menu over another app ' + JSON.stringify(H));
      assert.ok(!H.ring, '4. no ring on Humans either');
      await tap('chats');
      // Off, live: the menu back at the top, as it was.
      await flip();
      const O = report.steps.flippedOff = await look(); await shot('5-flipped-off');
      assert.ok(O.menu && !O.menuAfterScroll && O.ring && same(O0, O), 'flipped off live: the menu back at the top, the ring back ' + JSON.stringify(O));
      const D2 = await pixDiff(offPng, await menuPng());
      assert.equal(D2.over, 0, 'flipped off live: the top menu pixel-identical to before ' + JSON.stringify(D2));
    }
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
    report.pass = true;
  } catch (e) { report.pass = false; report.failure = e.stack; if (page) await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}${TAG}-failure.png`) }).catch(() => {}); }
  finally { report.entry = entry; fs.writeFileSync(path.join(out, `report-${SWITCH ? 'on' : 'off'}${TAG}.json`), JSON.stringify(report, null, 2)); await context.close(); await browser.close(); }
  console.log(JSON.stringify({ switch: SWITCH, also: ALSO, pass: report.pass, failure: report.failure ? String(report.failure).split('\n')[0] : undefined, out }));
  if (!report.pass) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
