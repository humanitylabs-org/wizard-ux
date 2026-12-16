'use strict';
// An app's own tabs in the phone shell sit centred in the app's window (wizard-ux issue 3004), in a real browser: the
// real phone shell (this checkout's web/, or QA_WEB) with a real Messenger (QA_MESSENGER = a wizard-messenger checkout)
// over a stand-in Messenger API, all inside Playwright (no ports). For each width (QA_WIDTHS, default 393,320), skin
// (QA_SKINS, default nebula,obsidian-light) and text size (normal, larger) it opens Messages from the phone bar, picks
// the label "Family Friends" from the Messages tile menu and measures Wizard's tab bar: its left and right gaps to the
// window are equal (within 1 px), it is at least 288 px wide (or the window less 16 px each side), one 36 px row, 25 px
// above the window's bottom, no word clipped (All, Unread with a 2-digit count, the label and its chevron), and the
// page never scrolls sideways. Before-shots: QA_WEB=<main checkout>/web. QA_OUT=dir saves a shot per case.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<wizard-messenger checkout> [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-app-tabs-centre.cjs     (exit 0 holds, 1 broken, 77 cannot run)
const fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('../tools/qa-playwright.cjs')); } catch (e) { console.log('no playwright: ' + e.message); process.exit(77); }
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER, 'static') : '';
if (!MSG || !fs.existsSync(path.join(MSG, 'unified.js'))) { console.log('QA_MESSENGER has no static/unified.js'); process.exit(77); }
const WIDTHS = (process.env.QA_WIDTHS || '393,320').split(',').map(Number), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SIZES = (process.env.QA_SIZES || 'normal,larger').split(','), H = 852, out = process.env.QA_OUT || '';
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const now = Date.now(), LABEL = 'Family Friends';
const person = (id, name, net, text, unread, ago, labels = []) => ({ id, display_name: name, avatar: null, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels, unread, unread_mentions: 0, muted: false, low_priority: false, last: { text, timestamp: now - ago * 60e3, outgoing: false }, language: '', peer_read_ts: 0 });
// 14 unread chats: a two-digit count beside Unread.
const PEOPLE = Array.from({ length: 16 }, (_, i) => person('p' + i, 'Person ' + i, ['signal', 'whatsapp', 'telegram'][i % 3], 'Message ' + i, i < 14 ? 1 + (i % 3) : 0, 10 + i * 7, i % 2 ? [LABEL] : []));
const LABELS = [{ name: LABEL, chats: PEOPLE.filter((p, i) => i % 2).map(p => p.id) }];
const APP = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', kind: 'wizard', provides: ['messaging'], colors: ['#3f8cff', '#1b4ab8'] };
const fails = [], seen = [], report = [];
const ok = (cond, what, detail) => (cond ? seen : fails).push(what + (detail !== undefined ? ' ' + JSON.stringify(detail) : ''));
const serveFile = (route, file) => fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
async function messenger(route, rel) {
  const json = result => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result }) });
  if (rel === 'api/view/session') return json({ authenticated: true, csrf_token: 'fixture' });
  if (rel === 'api/view/switches') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ contract: 'wizard.app-switches/1', switches: [] }) });
  if (rel === 'api/status') return json({ state: 'ready', account_configured: true });
  if (rel === 'api/identity') return json({ identity: { account_id: '11'.repeat(32), npub: 'npub1fixture', display_name: 'Owner' } });
  if (['api/contacts', 'api/invites', 'api/dms'].includes(rel)) return json({ contacts: [], invites: [], dms: [] });
  if (rel === 'api/unified/people') return json({ people: PEOPLE, seq: 5 });
  if (rel === 'api/unified/groups') return json({ groups: [], seq: 5 });
  if (rel === 'api/unified/labels') return json({ labels: LABELS, rev: 1 });
  if (rel === 'api/unified/connectors') return json({ providers: ['signal', 'whatsapp', 'telegram'].map(network => ({ network, supported: true, state: 'connected' })) });
  if (rel.startsWith('api/unified/updates')) { await new Promise(r => setTimeout(r, 15000)); return json({ seq: 5 }).catch(() => {}); }
  if (rel.startsWith('api/')) return json({});
  return serveFile(route, path.join(MSG, rel || 'index.html'));
}
const nap = ms => new Promise(r => setTimeout(r, ms));
async function run(browser, W, skin, size) {
  const name = `${W}-${skin}-${size}`, errs = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  try {
    await ctx.addInitScript(([apps, skin, larger]) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wux.apps.v1': JSON.stringify(apps), 'wos.skin': skin,
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }), 'wos.channel.v1': 'latest', 'wos.tweaks.expect': JSON.stringify([]) })) localStorage.setItem(k, v);
      if (larger) localStorage.setItem('wos.text-size.v1', 'larger');
    }, [[APP], skin, size === 'larger']);
    await ctx.route('https://x.test/**', async route => {
      const pn = decodeURIComponent(new URL(route.request().url()).pathname);
      if (pn.startsWith('/wizard-os-home/')) return serveFile(route, path.join(web, pn.slice(16) || 'index.html'));
      if (pn.startsWith('/messenger/')) return messenger(route, pn.slice(11));
      const j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (pn === '/wizard/v1/apps') return j({ apps: [APP] });
      if (pn === '/wizard/hermes/api/sessions') return j({ sessions: [] });
      return j({}, route.request().method() === 'GET' ? 404 : 403);
    });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto('https://x.test/wizard-os-home/index.html?phone');
    await p.waitForFunction(() => !!window.__wos, null, { timeout: 30000 }); await nap(2500);
    const tile = () => p.locator('#dock .sec-tile[data-sec=slot]').first();
    await tile().click();
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await nap(400); frame = p.frames().find(f => f.url().includes('/messenger/')); }
    if (!frame) throw new Error('no Messenger frame');
    await frame.waitForSelector('#unified-inbox .u-ml-row', { timeout: 20000 }); await nap(1500);
    // The label from the Messages tile menu (the bar tile that holds Messages in front).
    await tile().click(); await nap(800);
    const pick = p.locator('#appsPanel [data-apmenu]', { hasText: LABEL }).first();
    if (await pick.count()) { await pick.click(); await nap(1200); } else ok(false, `${name}: the tile menu offers ${LABEL}`);
    if (await p.locator('#appsPanel').isVisible().catch(() => false)) { await p.keyboard.press('Escape'); await nap(500); }
    await nap(800);
    const measure = () => p.evaluate(() => {
      const dock = document.querySelector('.win > .wapp-tabs'), bar = dock?.querySelector('.ch-pbar'), win = dock?.closest('.win');
      if (!bar || !win) return null;
      const r = bar.getBoundingClientRect(), w = win.getBoundingClientRect();
      const pills = [...bar.children].map(b => {
        const t = b.querySelector('.wapp-tab-t'), n = b.querySelector('.wapp-tab-n'), c = b.querySelector('.wapp-tab-chev'), br = b.getBoundingClientRect();
        const inside = el => { if (!el) return true; const e = el.getBoundingClientRect(); return e.left >= br.left - 0.5 && e.right <= br.right + 0.5; };
        return { id: b.dataset.tab, text: b.textContent.trim(), w: Math.round(br.width), on: b.classList.contains('on'), clipped: !!t && t.scrollWidth > t.clientWidth + 0.5, lowCut: !!t && t.scrollHeight > t.clientHeight + 0.5, countIn: inside(n), chevIn: inside(c), top: Math.round(br.top) };
      });
      return { left: r.left - w.left, right: w.right - r.right, width: r.width, height: r.height, bottom: w.bottom - r.bottom, winW: w.width, pills, rows: new Set(pills.map(x => x.top)).size,
        sideScroll: document.documentElement.scrollWidth > innerWidth || bar.scrollWidth > bar.clientWidth + 0.5 };
    });
    const check = async (tag, want) => {
      const m = await measure(), at = `${name} ${tag}`;
      if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, `tabs-${name}-${tag}.png`) }); }
      report.push({ name: at, ...m });
      if (!m) { ok(false, `${at}: Wizard draws the tabs`); return; }
      const min = Math.min(288, m.winW - 32);
      ok(Math.abs(m.left - m.right) <= 1, `${at}: centred in the window (left ${m.left.toFixed(1)} / right ${m.right.toFixed(1)})`);
      ok(m.width >= min - 0.5 && m.left >= 15.5, `${at}: at least ${min} px wide inside 16 px gutters (${m.width.toFixed(1)})`);
      ok(m.height === 36 && m.rows === 1, `${at}: one 36 px row`, { h: m.height, rows: m.rows });
      ok(Math.abs(m.bottom - 25) <= 1, `${at}: 25 px above the window's bottom (${m.bottom.toFixed(1)})`);
      ok(JSON.stringify(m.pills.map(x => x.text.replace(/\s+/g, ''))) === JSON.stringify(want.texts.map(x => x.replace(/\s+/g, ''))), `${at}: the tabs' words`, m.pills.map(x => x.text));
      const cut = m.pills.filter(x => x.clipped).map(x => x.id);
      ok(JSON.stringify(cut) === JSON.stringify(want.cut || []) && m.pills.every(x => x.countIn && x.chevIn && !x.lowCut), `${at}: cut off: ${JSON.stringify(want.cut || [])} only`, m.pills);
      ok(!m.sideScroll, `${at}: no sideways scrolling`);
    };
    await check('messages', { texts: ['All', 'Unread 14'] });
    // A tap still picks the tab in Messenger.
    await p.locator('.wapp-tabs button[data-tab=unread]').tap(); await nap(700);
    ok(await frame.evaluate(() => document.querySelector('#u-ml-tabs .u-ml-tab.on')?.dataset.tab) === 'unread', `${name}: a tap on Unread selects Unread`);
    // Messages' tabs with a filter chosen (its Filter tab named and lit, a chevron), and a label too long to fit at all.
    const tabs = (third, extra) => frame.evaluate(([third, extra]) => window.WizardApp.tabs.set([{ id: 'all', label: 'All' }, { id: 'unread', label: 'Unread', count: extra ? 1234 : 14 }, { id: 'filter', label: third, on: true, menu: true }], () => {}), [third, extra]);
    // A short label (the reported screenshot's length) is whole everywhere; Family Friends too, but with Larger text at
    // 320 px it can't fit and only it is shortened; a 24-letter label (the most a tab holds) is shortened alone.
    await tabs('Family', false); await nap(400);
    await check('filter', { texts: ['All', 'Unread 14', 'Family'] });
    await tabs(LABEL, false); await nap(400);
    await check('filter2', { texts: ['All', 'Unread 14', LABEL], cut: W < 393 && size === 'larger' ? ['filter'] : [] });
    const LONG = 'Extended family abroad x';
    await tabs(LONG, true); await nap(400);
    await check('long', { texts: ['All', 'Unread 1234', LONG], cut: ['filter'] });
    const name24 = await p.evaluate(() => document.querySelector('.wapp-tabs [data-tab=filter]')?.textContent || '');
    ok(name24.replace(/\s+/g, '') === LONG.replace(/\s+/g, ''), `${name}: a shortened label keeps its whole name in the button`, name24);
    ok(!errs.length, `${name}: no page errors`, errs.slice(0, 3));
  } finally { await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { for (const W of WIDTHS) for (const skin of SKINS) for (const size of SIZES) { try { await run(browser, W, skin, size); } catch (e) { fails.push(`${W}-${skin}-${size}: probe ran: ${e.message}`); } } }
  finally { await browser.close(); }
  if (out) fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(report, null, 1));
  for (const s of seen) console.log('ok  ' + s);
  for (const f of fails) console.log('NOT ' + f);
  console.log(fails.length ? 'app tabs centred: broken' : 'app tabs centred: ok');
  process.exit(fails.length ? 1 : 0);
})();
