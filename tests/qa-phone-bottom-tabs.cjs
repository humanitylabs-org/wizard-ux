'use strict';
// Chat tabs at the bottom (wizard-ux issue 2220, switch wizard/phone-bottom-tabs, off by default) in a real browser on a
// disposable synthetic box (every write is refused or answered by the fixture) with the real Messenger framed in the
// shell (its static/ from a wizard-messenger checkout, QA_MESSENGER=<checkout>; its API is synthetic). Phone 412x915.
// QA_SWITCH=on: 1. AI chats draws Inbox · Sent · Tags (word plus count) in ONE slim row (<= 48 px) whose bottom touches
// the top of the bottom bar; the tab in front wears the capsule (accent, bold, an accent ring and fill), the others are
// muted; no tab is left at the top, which keeps only Catch me up, search and filter; the list gets the space. A tap on
// Sent moves the capsule and opens Sent (same view as before), Inbox brings it back. 3. the bar is still exactly five
// items (Home · AI/Chats · orb · Humans/Messenger · Apps) with no tab inside it; an open chat shows no tab row, nor does
// Human chats (another app). 4. no ring around the orb (.orb-ring not drawn), the halo and the orb canvas still drawn.
// Then the switch flipped off live: today's tabs and the ring come back.
// QA_SWITCH=off: no bottom row; the tabs where they are today; the ring drawn.
// QA_ALSO=a,b: other switches on beside it (e.g. wizard/phone-chat-bar,wizard/phone-bar-capsule,wizard/top-tabs).
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_SWITCH=on|off] [QA_ALSO=a,b] [QA_WEB=<web dir>]
//        [QA_OUT=dir] node tests/qa-phone-bottom-tabs.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bottom-tabs-2220.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bottom-tabs-evidence');
const msgRoot = path.resolve(process.env.QA_MESSENGER || path.join(repo, '..', 'wizard-messenger'), 'static');
if (!fs.existsSync(path.join(msgRoot, 'unified.js'))) { console.error('QA_MESSENGER must point at a wizard-messenger checkout (no ' + msgRoot + ')'); process.exit(2); }
const SWITCH = process.env.QA_SWITCH !== 'off', ID = 'wizard/phone-bottom-tabs';
const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean);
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
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}${ALSO.length ? '-also' : ''}-${name}.png`) }); };
    // On screen: drawn, and inside the viewport (a section's desk slides sideways out of it).
    const seen = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).visibility === 'hidden') return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.right > 0 && r.left < innerWidth; };
    const look = () => page.evaluate(seenSrc => {
      const seen = eval(seenSrc), box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) }; };
      const p = document.createElement('i'); p.style.color = 'var(--wz-accent, var(--violet-2))'; document.body.append(p); const accent = getComputedStyle(p).color; p.remove();
      const dock = document.querySelector('#dock'), ring = document.querySelector('#orbWrap .orb-ring');
      const rows = [...document.querySelectorAll('.ch-btabs')].filter(seen);
      const row = rows[0];
      const tabs = row ? [...row.querySelectorAll('[data-chtab]')].filter(seen).map(b => { const cs = getComputedStyle(b); return { k: b.dataset.chtab, text: b.textContent.trim(), on: b.getAttribute('aria-selected') === 'true', weight: +cs.fontWeight, color: cs.color, bg: cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)', ring: cs.boxShadow !== 'none', ...box(b) }; }) : [];
      const topTabs = [...document.querySelectorAll('.ch-list [data-chtab]')].filter(n => seen(n) && !n.closest('.ch-btabs')).map(n => n.dataset.chtab);
      const aic = [...document.querySelectorAll('.ch-list > .ch-aic')].find(seen);
      const tiles = [...dock.querySelectorAll('.sec-tile, #orbWrap')].filter(seen).map(n => n.dataset.sec || n.id);
      const scroll = [...document.querySelectorAll('.ch-list .ch-scroll')].find(seen);
      return { accent, rows: rows.length, row: row ? box(row) : null, tabs, topTabs, aic: aic ? { ...box(aic), ctl: [...aic.querySelectorAll('button')].filter(seen).map(b => (b.getAttribute('aria-label') || b.textContent).trim()) } : null,
        dock: box(dock), tiles, inDock: !!dock.querySelector('[data-chtab]'), ring: ring ? seen(ring) && getComputedStyle(ring).display !== 'none' : false,
        orb: seen(document.querySelector('#orb')), halo: !!document.querySelector('#orbWrap .orb-halo') && getComputedStyle(document.querySelector('#orbWrap .orb-halo')).display !== 'none', scroll: scroll ? box(scroll) : null,
        thread: [...document.querySelectorAll('.ch-thread')].some(seen), sec: window.WizCore.phoneSections.current() };
    }, seen.toString());
    const tap = async sec => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1200); };
    await tap('chats');
    await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().waitFor({ timeout: 15000 }); await nap(800);
    const A = report.steps.ai = await look(); await shot('1-ai');
    if (!SWITCH) {
      assert.equal(A.rows, 0, 'off: no bottom tab row ' + JSON.stringify(A));
      assert.ok(A.ring, 'off: the ring around the orb is drawn as today');
      if (ALSO.includes('wizard/top-tabs')) assert.deepEqual(A.topTabs, ['inbox', 'sent', 'tags'], 'off: the tabs at the top as today ' + JSON.stringify(A.topTabs));
    } else {
      // 1. One slim row right above the bar, word plus count, the tab in front in the capsule.
      assert.equal(A.rows, 1, '1. one bottom tab row ' + JSON.stringify(A));
      assert.ok(A.row.h <= 48, '1. slim ' + JSON.stringify(A.row));
      assert.ok(Math.abs(A.row.b - A.dock.t) <= 2, '1. directly above the bottom bar ' + JSON.stringify({ row: A.row, dock: A.dock }));
      assert.deepEqual(A.tabs.map(t => t.k), ['inbox', 'sent', 'tags'], '1. Inbox · Sent · Tags ' + JSON.stringify(A.tabs));
      assert.match(A.tabs[0].text, /^Inbox\s*\d+$/, '1. Inbox with its count ' + JSON.stringify(A.tabs[0]));
      const on = A.tabs.find(t => t.on), off = A.tabs.filter(t => !t.on);
      assert.ok(on?.k === 'inbox' && on.weight >= 700 && on.color === A.accent && on.bg && on.ring, '1. Inbox in the capsule ' + JSON.stringify({ on, accent: A.accent }));
      assert.ok(off.every(t => !t.bg && t.weight < 700 && t.color !== A.accent), '1. the others muted ' + JSON.stringify(off));
      assert.deepEqual(A.topTabs, [], '1. no tab left at the top ' + JSON.stringify(A.topTabs));
      if (A.aic) assert.ok(!A.aic.ctl.some(c => /^(Inbox|Sent|Tags)/.test(c)), '1. the top keeps only its controls ' + JSON.stringify(A.aic));
      assert.ok(A.scroll && A.scroll.b <= A.row.t + 1, '1. the list ends at the row ' + JSON.stringify({ scroll: A.scroll, row: A.row }));
      // 3. The bar stays five items, no tab inside it.
      assert.ok(!A.inDock, '3. no tab inside the bar');
      assert.equal(A.tiles.length, 5, '3. five items in the bar ' + JSON.stringify(A.tiles));
      // 4. No ring around the orb; the orb and its halo stay.
      assert.ok(!A.ring && A.orb && A.halo, '4. no ring, the orb and its halo stay ' + JSON.stringify({ ring: A.ring, orb: A.orb, halo: A.halo }));
      // A tap on Sent moves the capsule and opens Sent; Inbox brings it back.
      await page.locator('.ch-btabs [data-chtab="sent"]').click(); await nap(900);
      const S = report.steps.sent = await look(); await shot('2-sent');
      assert.ok(S.rows === 1 && S.tabs.find(t => t.on)?.k === 'sent' && Math.abs(S.row.b - S.dock.t) <= 2, 'Sent: the capsule moves, the row stays put ' + JSON.stringify(S));
      await page.locator('.ch-btabs [data-chtab="tags"]').click(); await nap(900);
      const G = report.steps.tags = await look(); await shot('3-tags');
      assert.ok(G.rows === 1 && G.tabs.find(t => t.on)?.k === 'tags', 'Tags: the capsule moves ' + JSON.stringify(G.tabs));
      await page.locator('.ch-btabs [data-chtab="inbox"]').click(); await nap(900);
      // 3. An open chat shows no tab row.
      await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().click(); await nap(1500);
      const T = report.steps.thread = await look(); await shot('4-thread');
      assert.ok(T.thread && T.rows === 0, '3. an open chat shows no tab row ' + JSON.stringify({ thread: T.thread, rows: T.rows, row: T.row }));
      await page.evaluate(() => __wos.onBack()); await nap(900);
      const B = await look();
      assert.ok(!B.thread && B.rows === 1 && B.sec === 'chats', 'Back returns to the list with its row ' + JSON.stringify(B));
      // 3. Another app (Human chats in Messenger) draws no shell tab row.
      await tap('slot');
      await page.frameLocator('.desk iframe').first().locator('.u-person', { hasText: 'Ana Silva' }).first().waitFor({ timeout: 20000 }); await nap(1200);
      const H = report.steps.humans = await look(); await shot('5-humans');
      assert.equal(H.rows, 0, '3. no shell tab row over another app ' + JSON.stringify(H));
      assert.ok(!H.ring, '4. no ring on Humans either');
      await tap('chats');
      // Off, live: the tabs and the ring come back.
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
      const O = report.steps.flippedOff = await look(); await shot('6-flipped-off');
      assert.ok(O.rows === 0 && O.ring && (!ALSO.length || O.topTabs.length === 3), 'flipped off live: no bottom row, tabs and ring back ' + JSON.stringify(O));
    }
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
    report.pass = true;
  } catch (e) { report.pass = false; report.failure = e.stack; if (page) await page.screenshot({ path: path.join(out, `${SWITCH ? 'on' : 'off'}${ALSO.length ? '-also' : ''}-failure.png`) }).catch(() => {}); }
  finally { report.entry = entry; fs.writeFileSync(path.join(out, `report-${SWITCH ? 'on' : 'off'}${ALSO.length ? '-also' : ''}.json`), JSON.stringify(report, null, 2)); await context.close(); await browser.close(); }
  console.log(JSON.stringify({ switch: SWITCH, also: ALSO, pass: report.pass, failure: report.failure ? String(report.failure).split('\n')[0] : undefined, out }));
  if (!report.pass) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
