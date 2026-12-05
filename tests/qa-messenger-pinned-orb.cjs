'use strict';
// wizard-ux issue 2476: Messenger opened from its own home-screen icon (core/single-app-session.js), a chat open on
// the phone. The in-app orb must rest bottom-right, at most just clear above the composer, and never climb into the
// messages: when the chat opens (also a short chat and one still loading), after scrolling up and back down, and with
// a long message typed.
// The real pinned page (index.html?app-session=messenger) with Messenger's real front end (its static/ folder) and a
// made-up API (no container), at phone size (412 px, touch).
// Needs QA_MESSENGER=<humanitylabs-org/wizard-messenger checkout>. Optional: QA_WEB=<web dir> for another build,
// QA_BOUNDARY=1 (browser boundary on: the app sandboxed), QA_OUT=<dir> (shots).
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER) : '';
if (!MSG) { console.log('qa-messenger-pinned-orb: set QA_MESSENGER=<wizard-messenger checkout>; skipped'); process.exit(0); }
const app = path.join(MSG, 'static');
const ORIGIN = 'https://messenger-2476.test', PREFIX = '/wizard-os-home/';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', kind: 'app', source: 'apps.json', home_screen: {} }];
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), min = 60e3;
const person = (id, name, net) => ({ id, display_name: name, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels: [], unread: 0, muted: false, low_priority: false, last: { text: 'See you then', timestamp: now - min, outgoing: false }, language: '', peer_read_ts: 0 });
// Kenji: sixty messages over three days, enough to scroll, with day separators, links and both sides. Ana: three
// messages, too few to scroll. Marco: sixty messages that take 2.5 s to arrive (a slow connection).
const PEOPLE = [person('kenji', 'Kenji Tanaka', 'telegram'), person('ana', 'Ana Silva', 'telegram'), person('marco', 'Marco Bianchi', 'telegram')];
const chat = (who, n) => Array.from({ length: n }, (_, i) => ({
  id: `$${who}${i}`, identity_id: who + '-i', network: 'telegram', sender: i % 3 ? who : 'Owner', outgoing: !(i % 3),
  original: i % 7 === 0 ? `Look at https://example.com/page/${i} when you can` : `Message ${i}: ` + 'words here and there '.repeat(1 + (i % 4)),
  timestamp: now - (n - i) * 90 * min, timeline_order: i + 1, msgtype: 'm.text', reactions: [] }));
const MESSAGES = { kenji: chat('kenji', 60), ana: chat('ana', 3), marco: chat('marco', 60) };

(async () => {
  const b = await chromium.launch({ headless: true });
  try {
    const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' });
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(() => {
      if (window !== top || location.protocol === 'about:') return;
      for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
    });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== ORIGIN) return r.abort();
      const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (p.startsWith('/messenger/')) {
        const rel = p.slice('/messenger/'.length), ok = result => json({ ok: true, result });
        if (rel === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
        if (rel === 'api/status') return ok({ state: 'ready', account_configured: true });
        if (rel === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), display_name: 'Owner' } });
        if (rel === 'api/contacts') return ok({ contacts: [] });
        if (rel === 'api/invites') return ok({ invites: [] });
        if (rel === 'api/dms') return ok({ dms: [] });
        if (rel === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
        if (rel === 'api/unified/groups') return ok({ groups: [], seq: 5 });
        const thread = /^api\/unified\/people\/([^/]+)$/.exec(rel);
        if (thread) {
          const id = decodeURIComponent(thread[1]);
          if (id === 'marco') await nap(2500);
          return ok({ person: PEOPLE.find(x => x.id === id), messages: MESSAGES[id] || [], has_more: false, next_cursor: null, seq: 5, typing: [] });
        }
        if (rel.startsWith('api/unified/updates')) { await nap(20000); return ok({ seq: 5 }); }
        if (rel.startsWith('api/')) return ok({});
        const f = path.resolve(app, rel || 'index.html');
        if (!f.startsWith(app) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
      }
      if (!['GET', 'HEAD'].includes(q.method())) return json({});
      if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
      if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
      if (p === '/wizard/v1/apps') return json({ apps: APPS });
      if (p === PREFIX + 'installed-apps.json') return json({ apps: [] });
      if (p.startsWith(PREFIX)) {
        const rel = decodeURIComponent(p.slice(PREFIX.length)) || 'index.html', f = path.resolve(web, rel);
        if (!f.startsWith(web + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
        let body = fs.readFileSync(f);
        if (process.env.QA_BOUNDARY && rel === 'index.html') body = String(body).replace('<meta name="wizard-shell-token" content="off">', '<meta name="wizard-shell-token" content="' + 'a'.repeat(64) + '">');
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body });
      }
      return json({});
    });
    const pg = await ctx.newPage(), errs = [];
    pg.on('pageerror', e => { if (!/serviceWorker.*sandboxed/.test(e.message)) errs.push(e.message); });
    await pg.goto(`${ORIGIN}${PREFIX}index.html?app-session=messenger`, { waitUntil: 'commit' });
    await pg.waitForSelector('#singleApp > .wapp-orb', { timeout: 20000 });
    const fl = pg.frameLocator('#singleApp iframe');
    const orbTop = () => pg.evaluate(() => Math.round(document.querySelector('#singleApp > .wapp-orb').getBoundingClientRect().top));
    // Opens a chat from the list and records where the orb is drawn every 100 ms for `ms` from the tap on.
    const openChat = async (who, ms) => {
      await fl.locator('.u-person', { hasText: who }).first().click();
      const tops = [];
      for (let t = 0; t < ms; t += 100) { tops.push(await orbTop()); await nap(100); }
      return tops;
    };
    const backToList = async () => { await fl.locator('[aria-label="Back"]').first().click(); await nap(800); };
    const look = async label => {
      await nap(1600);
      const r = await pg.evaluate(() => {
        const o = document.querySelector('#singleApp > .wapp-orb'), ob = o.getBoundingClientRect();
        return { orb: { top: Math.round(ob.top), bottom: Math.round(ob.bottom) }, lift: getComputedStyle(document.querySelector('#singleApp')).getPropertyValue('--wapp-orb-lift'), aside: o.classList.contains('aside'), vh: innerHeight };
      });
      // Page coordinates through Playwright, so it reads the same with the app sandboxed (QA_BOUNDARY=1).
      const at = async sel => { const l = fl.locator(sel).first(); if (!(await l.count()) || !(await l.isVisible())) return null; const bb = await l.boundingBox(); return bb && bb.height ? { top: Math.round(bb.y), bottom: Math.round(bb.y + bb.height) } : null; };
      r.comp = await at('.u-compose-row');
      // Messenger's own round "Scroll to newest" button, shown above the composer while the chat is scrolled up.
      r.down = await at('.u-down');
      r.tl = await fl.locator('.u-timeline').evaluate(t => ({ top: Math.round(t.scrollTop), h: t.scrollHeight, ch: t.clientHeight }));
      console.log(label, JSON.stringify(r));
      if (out) { fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: path.join(out, `messenger-chat-${label}.png`) }); }
      return r;
    };
    const check = (r, label) => {
      // Rests in the bottom part of the screen: at most one step, just clear above the composer bar, or above Messenger's
      // own Scroll to newest button while that shows (it stays tappable), never up into the messages.
      const under = Math.min(r.comp?.top ?? Infinity, r.down?.top ?? Infinity), floor = under === Infinity ? r.vh - 160 : under - 52 - 24;
      if (under !== Infinity) assert.ok(r.orb.bottom <= under, `${label}: the orb does not cover the composer or the Scroll to newest button (orb bottom ${r.orb.bottom}, under ${under})`);
      assert.ok(r.orb.top >= floor, `${label}: the orb stays bottom-right, at most just above the composer (orb top ${r.orb.top}, composer top ${r.comp?.top}, lift ${r.lift})`);
      assert.ok(r.orb.top > r.vh * 0.7, `${label}: the orb is in the bottom 30% of the screen (orb top ${r.orb.top} of ${r.vh})`);
    };
    // The orb's lowest spot over this page: where it is drawn on the chat list.
    await nap(1500);
    const rest = await orbTop();
    const neverUp = (tops, label) => assert.ok(Math.min(...tops) >= rest - 160, `${label}: the orb never climbs into the messages while the chat opens (rest ${rest}, highest ${Math.min(...tops)}: ${tops.join(',')})`);
    neverUp(await openChat('Ana Silva', 2500), 'short chat');
    check(await look('short-chat'), 'short chat (does not scroll)');
    await backToList();
    neverUp(await openChat('Marco Bianchi', 4000), 'slow chat');
    check(await look('slow-chat'), 'slow chat once loaded');
    await backToList();
    neverUp(await openChat('Kenji Tanaka', 2500), 'long chat');
    const opened = await look('open'); check(opened, 'chat just opened');
    await fl.locator('.u-timeline').evaluate(t => { t.scrollTop = Math.round(t.scrollHeight / 3); });
    const up = await look('scrolled-up'); check(up, 'scrolled up');
    await fl.locator('.u-timeline').evaluate(t => { t.scrollTop = t.scrollHeight; });
    const down = await look('scrolled-down'); check(down, 'scrolled back down');
    // A long message typed: the composer grows and scrolls its own text; the orb still sits just clear above it.
    await fl.locator('.u-compose-row textarea').first().fill(Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of a long reply`).join('\n'));
    const typed = await look('long-message'); check(typed, 'long message typed');
    assert.deepEqual(errs, [], 'no page errors');
    console.log('qa-messenger-pinned-orb: ok');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
