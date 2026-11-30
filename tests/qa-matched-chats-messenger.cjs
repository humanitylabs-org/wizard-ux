'use strict';
// Chats and Messenger as a matched pair (wizard-ux issue 2088, switch wizard/matched-chats, off by default), end to end:
// the REAL phone shell from this tree with the REAL Messenger page (QA_MESSENGER=<wizard-messenger checkout>/static) at
// /messenger/ on a synthetic API. With the switch on the shell wears the TG style Chats set and Messenger, reading the
// same switch from the shell page, draws Chats' header (title, actions, a full-width search bar, the tab row) at the top
// and Chats' bubbles in the skin's colours (the theme the shell pushes); with it off Messenger is as before (controls
// in the window's title bar and the folders at the bottom, its own blue bubbles). Nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<messenger>/static [QA_OUT=dir] node tests/qa-matched-chats-messenger.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://matched-chats-messenger-2088.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'matched-chats-messenger-evidence');
const mstatic = process.env.QA_MESSENGER; if (!mstatic || !fs.existsSync(path.join(mstatic, 'unified.js'))) throw new Error('QA_MESSENGER=<wizard-messenger>/static is needed');
const ID = 'wizard/matched-chats';
fs.mkdirSync(out, { recursive: true });
const MESSENGER = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now();

function agentBox() {
  const box = { seq: 0, read_at: 0, reports_read_at: 0, entries: [] };
  const state = () => ({ entries: box.entries, unread: 0, urgent: false, reports_unread: 0, sweep_open: false, read_at: box.read_at,
    agent: { woken: true, checked: box.entries.some(e => e.seen) } });
  return { box, state,
    owner(p, body) {
      if (p === '' && body) box.entries.push({ id: 'n' + ++box.seq, kind: 'note', by: 'owner', text: body.text, at: Date.now() + box.seq, seen: null });
      if (p === '/read') box.read_at = Math.max(0, ...box.entries.map(e => e.at));
      return state();
    },
    ack(text) { const e = box.entries.find(x => x.text === text); e.seen = { at: Date.now(), by: 'Oscar' }; } };
}


const base = (id, name, net, text, unread, ago) => ({id, display_name: name, avatar: null, identities: [{id: id + '-i', network: net, kind: 'person', label: name}], labels: [], unread, muted: false, low_priority: false, last: {text, timestamp: now - ago * 60e3, outgoing: false}, language: '', peer_read_ts: 0});
const PEOPLE = [base('ana', 'Ana Silva', 'whatsapp', 'Are we still on for dinner tonight?', 2, 1), base('ben', 'Ben Okafor', 'signal', 'Sent you the photos from Saturday', 0, 12), base('chloe', 'Chloe Martin', 'telegram', 'Haha yes exactly', 1, 45)];
const MSGS = p => [{id: '$1', identity_id: p.id + '-i', network: p.identities[0].network, sender: p.display_name, outgoing: false, original: 'Hey! How was the trip?', timestamp: now - 1800e3, timeline_order: 1, reactions: []},
  {id: '$2', identity_id: p.id + '-i', network: p.identities[0].network, sender: 'Owner', outgoing: true, original: 'Great, the weather was perfect', timestamp: now - 1500e3, timeline_order: 2, reactions: []}];
async function run(browser, { label, on, apps }) {
  const entry = { label, errors: [], wizardWrites: [], native: [] };
  const box = agentBox();
  const context = await browser.newContext({ viewport: { width: +(process.env.QA_W || 412), height: +(process.env.QA_H || 915) }, isMobile: process.env.QA_MOBILE !== '0', hasTouch: process.env.QA_MOBILE !== '0', serviceWorkers: 'block', colorScheme: 'dark',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => { if (window === top) return; const log = (top.__frameEvents ||= []); for (const ev of ['popstate', 'hashchange']) addEventListener(ev, () => log.push(ev + ' ' + location.pathname + location.hash), true); });
    await context.addInitScript(({ on, apps }) => {
      if (window !== top) return;
      window.__native = [];
      window.WizardOSNative = { assistNoteSwitch: v => window.__native.push(v) };
      localStorage.setItem('wux.apps.v1', JSON.stringify(apps));
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/matched-chats': true } : {} }) })) localStorage.setItem(k, v);
    }, { on, apps });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p.startsWith('/messenger/')) {
        const sub = p.slice('/messenger/'.length);
        const ok = result => r.fulfill({ json: { ok: true, result } });
        if (sub === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
        if (sub === 'api/view/switches') return r.fulfill({ json: { contract: 'wizard.app-switches/1', switches: [] } });
        if (sub === 'api/status') return ok({ state: 'ready', account_configured: true });
        if (sub === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), npub: 'npub1qa', display_name: 'Owner' } });
        if (sub.startsWith('api/unified/agent-chat')) {
          const body = method === 'POST' ? JSON.parse(q.postData() || '{}') : null;
          return ok(method === 'POST' ? box.owner(sub.slice('api/unified/agent-chat'.length), body) : box.state());
        }
        if (sub === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
        const one = PEOPLE.find(x => sub === 'api/unified/people/' + x.id); if (one) return ok({ person: one, messages: MSGS(one), has_more: false, next_cursor: null, seq: 5, typing: [] });
        if (sub === 'api/unified/groups') return ok({ groups: [], seq: 5 });
        if (sub.startsWith('api/unified/updates')) { await nap(20000).catch(() => {}); return ok({ seq: 5 }).catch(() => {}); }
        if (sub.startsWith('api/')) return ok({});
        const file = path.join(mstatic, sub || 'index.html');
        if (!file.startsWith(path.resolve(mstatic)) || !fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (/^\/wizard\/hermes\/(api\/sessions|v1\/runs)/.test(p)) { entry.wizardWrites.push(method + ' ' + p); return r.fulfill({ status: 405, json: {} }); }
        if (p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(5600); // the shell's switch settle (an off is copied to the app only then)

    const frame = () => page.frames().find(f => f.url().startsWith(origin + '/messenger/'));
    entry.tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks);
    await page.locator('text=Messenger').filter({ visible: true }).last().click();
    for (let i = 0; i < 40 && !frame(); i++) await nap(250);
    await frame().waitForSelector('.u-person', { timeout: 20000 });
    await nap(1500);
    entry.matched = await frame().evaluate(() => document.documentElement.hasAttribute('data-matched-chats'));
    entry.geo = await frame().evaluate(() => { const g = s => { const n = document.querySelector(s); if (!n || !n.getClientRects().length) return null; const b = n.getBoundingClientRect(); return { top: Math.round(b.top), h: Math.round(b.height), w: Math.round(b.width) }; }; return { head: g('#unified-inbox > .u-header'), search: g('.u-mc-search'), seg: g('#u-filters'), wzBase: getComputedStyle(document.documentElement).getPropertyValue('--wz-base'), wzAccent: getComputedStyle(document.documentElement).getPropertyValue('--wz-accent'), bar: document.documentElement.hasAttribute('data-bar-tools') }; });
    await page.screenshot({ path: path.join(out, label + '-messenger-list.png') });
    await frame().locator('.u-person', { hasText: 'Ana Silva' }).first().click();
    await frame().waitForSelector('.u-row.outgoing .u-message', { timeout: 15000 }); await nap(800);
    entry.bubble = await frame().evaluate(() => { const c = getComputedStyle(document.querySelector('.u-row.outgoing .u-message')); return { bg: c.backgroundColor, size: getComputedStyle(document.querySelector('.u-row .u-message p')).fontSize }; });
    await page.screenshot({ path: path.join(out, label + '-messenger-thread.png') });
    if (on) {
      assert.ok(entry.tweaks.split(' ').includes(ID), 'the shell has the switch on');
      assert.equal(entry.matched, true, 'Messenger reads the switch from the shell');
      assert.ok(entry.geo.head?.top === 0 && entry.geo.head.h === 56 && entry.geo.search?.h === 44 && entry.geo.search.top >= 56 && entry.geo.seg.top > entry.geo.search.top && entry.geo.seg.top < 200, 'title, search bar and tabs at the top: ' + JSON.stringify(entry.geo));
      assert.equal(entry.geo.bar, false, 'its tools stay in its own header, not the window title bar');
      assert.equal(entry.bubble.size, '15.5px', 'Chats-sized messages');
      assert.notEqual(entry.bubble.bg, 'rgb(44, 107, 237)', 'own bubbles in the skin colours');
    } else {
      assert.equal(entry.matched, false, 'off: Messenger not matched');
      assert.ok(entry.geo.search === null && entry.geo.seg.top > 400, 'off: folders stay at the bottom, no search bar: ' + JSON.stringify(entry.geo));
      assert.equal(entry.bubble.bg, 'rgb(44, 107, 237)', 'off: own bubbles keep their blue');
    }
    assert.deepEqual(entry.errors, [], label + ': page errors');
    return entry;
  } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try { for (const on of [true, false]) console.log('PASS', JSON.stringify(await run(browser, { label: on ? 'on' : 'off', on, apps: [MESSENGER] }))); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
