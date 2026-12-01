'use strict';
// Desktop keys refresh (wizard-ux issue 2227, switch wizard/desktop-keys-refresh) in a real browser, on a synthetic box (no
// owner reads or writes reach a real one) with a synthetic Messenger (buttons and a search marked data-wz-key) and Notes.
// 1. The hold-left-⌥ guide: dock top / bottom / left / right x Desks / Chats + Messenger x 1280 / 1440 / 1920: no card,
//    no two chips overlap, every chip and the legend on screen, the legend never over a window, dock chips on the side of
//    the dock control that faces the screen, both columns' chips (I N ↓ on the left, M on the right, ⇧I ⇧M with the dials).
// 2. The keys: ⌥I / ⌥M (and again), ⌥[ ] across the columns and the desk, ⌥F, ⌥⇧I / ⌥⇧M, ⌥L / ⌥R, ⌥E / ⌥B, ⌥↓, ⌥D, ⌥G.
// 3. Switch off: the old meanings (⌥L folds with the dials, ⌥M nothing, no column chips).
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-keys-refresh.cjs   (QA_WEB=<web> another build;
// QA_ONLY=guide|keys|off; QA_SHOTS=0 no screenshots)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-keys-2227.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-keys-refresh-evidence');
fs.mkdirSync(out, { recursive: true });
const SWITCH = 'wizard/desktop-keys-refresh', SHOTS = process.env.QA_SHOTS !== '0';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [
  { id: 'qa-1', title: 'Launch checklist', at: now - 5 * 36e5, preview: 'Which date works?' },
  { id: 'qa-2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
  { id: 'qa-3', title: 'Old notes', at: now - 30 * 36e5, preview: 'Done.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview, model: 'synthetic-keys', provider: 'openai-codex' }));
const MESSENGER = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Messenger</title><style>
body{margin:0;font:15px system-ui;background:#101018;color:#eee}header{display:flex;gap:8px;padding:12px}input{flex:1}
.row{display:block;width:100%;text-align:left;padding:12px;border:0;border-bottom:1px solid #333;background:none;color:inherit}
</style></head><body><header><input id="find" type="search" placeholder="Search" data-wz-key="/" data-wz-key-label="Search"><button id="compose">New</button></header>
<button class="row">Anna</button><button class="row">Ben</button></body></html>`;
const NOTES = '<!doctype html><html><head><title>Notes</title></head><body style="margin:0;font:15px system-ui;background:#fdf6e3"><h3>Notes</h3><button>Add</button></body></html>';

async function boot(browser, { on = true, dials = { dock: 'top', pinned: 'both' }, width = 1440, height = 900, voice = true }) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [], posts: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, 'wizard/desktop-dials': true, 'wizard/chats-messenger-view': true, ...(on ? { [SWITCH]: true } : {}),
    ...Object.fromEntries((process.env.QA_EXTRA || '').split(',').filter(Boolean).map(id => [id, true])) }; // QA_EXTRA: other switches on too (e.g. wizard/centre-dock)
  await context.addInitScript(({ mix, dials }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: '' } }), 'wos.desktop-view.cm.v1': '1', 'wos.desktop-dials.v1': JSON.stringify(dials) })) localStorage.setItem(k, v);
  }, { mix, dials });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
    if (!['GET', 'HEAD'].includes(method)) {
      entry.posts.push(method + ' ' + p);
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: voice ? { voice: true } : {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', repo: 'humanitylabs-org/wizard-notes' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: MESSENGER, contentType: 'text/html' });
    if (p.startsWith('/notes/')) return r.fulfill({ body: NOTES, contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask about ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => document.querySelector('#twinLayer > .win[data-twin="right"] iframe') || document.documentElement.dataset.pinned === 'none', null, { timeout: 15000 }).catch(() => {});
  await nap(1800);
  return { context, page, entry };
}

// Hold left ⌥ (the guide shows after 300 ms; 700 ms as an owner would), read every chip, then let go.
async function holdGuide(page, shot) {
  await page.keyboard.down('Alt'); await nap(700);
  // (a busy machine can fire the guide's timer late: read it once it shows and its chips have popped in)
  await page.waitForFunction(() => !document.getElementById('keyHints').hidden && document.getAnimations().every(a => !a.effect?.target?.closest?.('#keyHints') || a.playState !== 'running'), null, { timeout: 5000 }).catch(() => {});
  const g = await page.evaluate(() => {
    const R = n => { const b = n.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const within = (c, n) => { if (!n || !n.getClientRects().length || n.hidden) return false; const b = n.getBoundingClientRect(); const cx = (c.x + c.r) / 2, cy = (c.y + c.b) / 2; return cx >= b.left && cx <= b.right && cy > b.top && cy <= b.bottom; };
    const chips = [...document.querySelectorAll('#keyHints .kh-chip')].map(c => ({ k: c.querySelector('kbd')?.textContent || c.textContent, words: c.querySelector('kbd') ? c.textContent.slice(c.querySelector('kbd').textContent.length) : '', label: c.getAttribute('aria-label'), ...R(c) }));
    const legend = document.querySelector('#keyHints .kh-legend'), bar = document.getElementById('bar').getBoundingClientRect(), stage = document.getElementById('stage').getBoundingClientRect();
    const L = document.querySelector('#twinLayer > .win[data-twin="left"]:not([hidden])'), Rt = document.querySelector('#twinLayer > .win[data-twin="right"]:not([hidden])');
    const ready = L && [...L.querySelectorAll('.pane-list .ch-row')].find(r => r.closest('.ch-sec')?.querySelector('[data-sectoggle="ready"]') || r.matches('[data-ready], .ready'));
    const dockOf = sel => { const n = document.querySelector(sel); return n && n.getClientRects().length ? R(n) : null; };
    return { chips, cards: document.querySelectorAll('.kh-card').length, foot: !!document.querySelector('#keyHints .kh-foot'),
      legend: legend && { ...R(legend), text: legend.textContent, inBar: legend.classList.contains('in-bar') }, bar: { y: Math.round(bar.top), b: Math.round(bar.bottom) }, stageTop: Math.round(stage.top),
      inLeft: L ? chips.filter(c => within(c, L)).map(c => c.k) : null, inRight: Rt ? chips.filter(c => within(c, Rt)).map(c => c.k) : null,
      logo: dockOf('#logo'), add: dockOf('#wsList [data-newdesk]'), vw: innerWidth, vh: innerHeight,
      dock: document.documentElement.dataset.dock || '', pinned: document.documentElement.dataset.pinned || '',
      folds: [...document.querySelectorAll('#twinLayer .wbar [data-wact="twin-fold"]')].map(b => { const r = b.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Math.round(r.left) + ',' + Math.round(r.top) + ' ' + (h === b || b.contains(h) ? 'self' : (h?.tagName || '') + '.' + String(h?.className || '').slice(0, 30) + '#' + (h?.id || '')); }) };
  });
  if (shot && SHOTS) await page.screenshot({ path: path.join(out, shot) });
  await page.keyboard.up('Alt'); await nap(150);
  return g;
}
function checkGuide(g, name, { cols }) {
  assert.equal(g.cards, 0, name + ': no card');
  const ov = []; for (let i = 0; i < g.chips.length; i++) for (let j = i + 1; j < g.chips.length; j++) { const a = g.chips[i], b = g.chips[j]; if (a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b) ov.push(a.k + '/' + b.k); }
  assert.deepEqual(ov, [], name + ': chips overlap');
  const off = g.chips.filter(c => c.x < 0 || c.y < 0 || c.r > g.vw || c.b > g.vh).map(c => c.k); assert.deepEqual(off, [], name + ': chips off screen');
  if (g.legend) {
    assert.ok(g.legend.inBar && g.legend.y >= g.bar.y && g.legend.b <= g.bar.b && g.legend.x >= 0 && g.legend.r <= g.vw, name + ': legend in the top bar, on screen: ' + JSON.stringify(g.legend));
    const hit = g.chips.filter(c => c.x < g.legend.r && g.legend.x < c.r && c.y < g.legend.b && g.legend.y < c.b).map(c => c.k); assert.deepEqual(hit, [], name + ': a chip on the legend');
  }
  assert.equal(g.foot, false, name + ': no box under the bar');
  assert.deepEqual(g.chips.filter(c => c.words).map(c => c.k + c.words), [], name + ': chips are bare keycaps');
  // the dock's chips on the side facing the screen
  const home = g.chips.find(c => c.k === '`');
  assert.ok(home && g.logo, name + ': ` on Home');
  const side = { top: home.y >= g.logo.b - 2, bottom: home.b <= g.logo.y + 2, left: home.x >= g.logo.r - 2, right: home.r <= g.logo.x + 2 }[g.dock || 'top'];
  assert.ok(side, name + ': ` faces the screen from the ' + (g.dock || 'top') + ' dock: ' + JSON.stringify({ home, logo: g.logo }));
  if (cols) {
    assert.ok(g.inLeft && g.inLeft.includes('I') && g.inLeft.includes('N') && g.inLeft.includes('↓'), name + ': AI chats column chips I N ↓: ' + g.inLeft);
    assert.ok(g.inRight && g.inRight.includes('M'), name + ': human chats column chip M: ' + g.inRight);
    assert.ok(g.inLeft.includes('⇧I') && g.inRight.includes('⇧M'), name + ': fold chips ⇧I ⇧M: ' + JSON.stringify({ L: g.inLeft, R: g.inRight, folds: g.folds }));
  }
}
async function caseGuide(browser, report) {
  for (const dock of (process.env.QA_DOCKS || 'top,bottom,left,right').split(',')) for (const pinned of ['none', 'both']) for (const width of (process.env.QA_WIDTHS || '1280,1440,1920').split(',').map(Number)) {
    const name = `${dock}/${pinned === 'both' ? 'chats-messenger' : 'desks'}/${width}`;
    const { context, page, entry } = await boot(browser, { dials: { dock, pinned }, width, height: width === 1920 ? 1080 : 900 });
    const r = { case: 'guide', name }; report.push(r);
    try {
      // the desk shows Notes in the centre (a window in front, title-bar keys too)
      await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1200);
      let g = await holdGuide(page, width === 1440 || process.env.QA_SHOT_ALL ? `guide-${dock}-${pinned}-notes.png` : '');
      r.chips = g.chips.map(c => c.k); r.legend = g.legend?.text; r.inLeft = g.inLeft; r.inRight = g.inRight;
      checkGuide(g, name + ' (Notes in front)', { cols: pinned === 'both' });
      // Home in the centre, nothing focused
      await page.keyboard.press('Alt+Backquote'); await nap(700); await page.mouse.click(Math.round(width / 2), 300); await nap(200);
      g = await holdGuide(page, width === 1440 || process.env.QA_SHOT_ALL ? `guide-${dock}-${pinned}-home.png` : '');
      checkGuide(g, name + ' (Home)', { cols: pinned === 'both' });
      if (pinned === 'both') {
        // a chat open in the AI chats column, the keyboard in it: X/E/B-side keys and F on its ⤢
        await page.evaluate(() => window.__wux.openThread('qa-2')); await nap(1200);
        g = await holdGuide(page, width === 1440 || process.env.QA_SHOT_ALL ? `guide-${dock}-${pinned}-thread.png` : '');
        r.thread = g.inLeft;
        checkGuide({ ...g, inLeft: [...g.inLeft, 'N', '↓'] }, name + ' (chat open)', { cols: true });
        for (const k of ['E', 'B', 'F', 'I']) assert.ok(g.inLeft.includes(k), name + ': open chat has ' + k + ': ' + g.inLeft);
      }
    } finally { r.errors = entry.errors; await context.close(); }
    assert.deepEqual(r.errors, [], name + ': page errors');
  }
}
const where = page => page.evaluate(() => { const a = document.activeElement, tw = a?.closest?.('#twinLayer > .win'), w = a?.closest?.('#stage .win');
  return { col: tw?.dataset.twin || '', win: !tw && w ? w.querySelector('.wbar .t')?.textContent || '?' : '', tag: a?.tagName || '', search: a?.matches?.('[data-chsearch]') || false, row: !!a?.closest?.('.pane-list'), ta: a?.tagName === 'TEXTAREA', inner: a?.tagName === 'IFRAME' ? (() => { try { const d = a.contentDocument.activeElement; return d?.id || d?.tagName; } catch (_) { return 'x'; } })() : '' }; });
const colState = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#twinLayer > .win.twin')].map(e => [e.dataset.twin, { full: e.classList.contains('twin-full'), fold: e.classList.contains('twin-fold'), thread: e.querySelector('.dchats')?.dataset.thread ?? null, w: Math.round(e.getBoundingClientRect().width) }])));
async function caseKeys(browser, report) {
  const { context, page, entry } = await boot(browser, { dials: { dock: process.env.QA_KEYS_DOCK || 'left', pinned: 'both' } });
  const r = { case: 'keys' }; report.push(r);
  const press = async (k, ms = 600) => { await page.keyboard.press(k); await nap(ms); return where(page); };
  try {
    await page.mouse.click(720, 300); await nap(200);
    // 1. ⌥I: the AI chats column's list; again: its search
    r.i1 = await press('Alt+KeyI'); assert.ok(r.i1.col === 'left' && r.i1.row, '⌥I: the AI chats list: ' + JSON.stringify(r.i1));
    r.i2 = await press('Alt+KeyI'); assert.ok(r.i2.col === 'left' && r.i2.search, '⌥I again: search: ' + JSON.stringify(r.i2));
    // 2. ⌥M: the human chats column's app; again: its marked search
    r.m1 = await press('Alt+KeyM'); assert.equal(r.m1.col, 'right', '⌥M: human chats');
    r.m2 = await press('Alt+KeyM'); assert.ok(r.m2.col === 'right' && r.m2.inner === 'find', '⌥M again: the app\'s search: ' + JSON.stringify(r.m2));
    // 3. ⌥[ ] across the screen: left column, the desk's window, right column, no wrap
    await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1200);
    await press('Alt+KeyI'); r.walk = [];
    for (const k of ['Alt+BracketRight', 'Alt+BracketRight', 'Alt+BracketLeft', 'Alt+BracketLeft']) { const w = await press(k); r.walk.push(w.col || w.win); }
    assert.deepEqual(r.walk, ['Notes', 'right', 'Notes', 'left'], '⌥[ ] walk left column → desk → right column and back: ' + r.walk);
    // 4. ⌥F on a column: full width; again back
    await press('Alt+KeyM'); await press('Alt+KeyF', 700); r.full = await colState(page); assert.ok(r.full.right.full, '⌥F: the focused column full width');
    await press('Alt+KeyF', 700); assert.ok(!(await colState(page)).right.full, '⌥F again: back');
    // 5. ⌥⇧I / ⌥⇧M fold; ⌥L Dark/Light; ⌥R no fold
    await press('Alt+Shift+KeyI', 700); await press('Alt+Shift+KeyM', 700); r.fold = await colState(page);
    assert.ok(r.fold.left.fold && r.fold.right.fold, '⌥⇧I / ⌥⇧M fold both: ' + JSON.stringify(r.fold));
    if (SHOTS) await page.screenshot({ path: path.join(out, 'keys-folded.png') });
    await press('Alt+Shift+KeyI', 700); await press('Alt+Shift+KeyM', 700); assert.ok(!(await colState(page)).left.fold && !(await colState(page)).right.fold, 'unfold both');
    await page.evaluate(() => window.WosSkin.set('obsidian')); await nap(600);
    await press('Alt+KeyL', 900); r.skin = await page.evaluate(() => window.WosSkin.current);
    assert.equal(r.skin, 'obsidian-light', '⌥L flips Dark / Light'); assert.ok(!(await colState(page)).left.fold, '⌥L does not fold');
    await press('Alt+KeyL', 900);
    await press('Alt+KeyR', 900); assert.ok(!(await colState(page)).right.fold, '⌥R does not fold');
    // 7. ⌥↓ from Home: the first Ready chat opens in the AI chats column, composer focused; no Chats window on the desk
    await press('Alt+Backquote', 700); await page.mouse.click(720, 300); await nap(200);
    r.deskChats0 = await page.evaluate(() => [...document.querySelectorAll('#stage .win')].filter(w => w.querySelector('.dchats') && !w.closest('#twinLayer')).map(w => (w.parentElement.className || w.parentElement.id) + ':' + w.parentElement.hidden + ':' + (w.querySelector('.wbar .t')?.textContent || '')));
    await press('Alt+Shift+KeyI', 700); assert.ok((await colState(page)).left.fold, 'folded before ⌥↓');
    r.down = await press('Alt+ArrowDown', 900); r.downCols = await colState(page);
    assert.ok(!r.downCols.left.fold, '⌥↓ unfolds the AI chats column it opens Ready in');
    r.deskChats = await page.evaluate(() => [...document.querySelectorAll('#stage .win')].filter(w => w.querySelector('.dchats') && !w.closest('#twinLayer')).map(w => (w.parentElement.className || w.parentElement.id) + ':' + w.parentElement.hidden + ':' + (w.querySelector('.wbar .t')?.textContent || ''))).then(a => a.filter(x => !r.deskChats0.includes(x)));
    assert.ok(r.down.col === 'left' && r.down.ta && r.downCols.left.thread, '⌥↓: Ready opens in the AI chats column: ' + JSON.stringify(r.down));
    assert.deepEqual(r.deskChats, [], '⌥↓: no Chats window on the desk');
    // 6. ⌥E Archive / ⌥B Snooze the open chat (the box is asked; this synthetic box refuses writes)
    await page.mouse.click(720, 300); await nap(200);
    const n0 = entry.posts.length; await press('Alt+KeyE', 900); r.archive = entry.posts.slice(n0);
    assert.ok(r.archive.some(p => /sessions|archive|thread/.test(p)), '⌥E: the open chat is archived: ' + r.archive);
    await page.evaluate(() => window.__wux.openThread('qa-1')); await nap(900); await page.mouse.click(720, 300); await nap(200);
    const n1 = entry.posts.length; await press('Alt+KeyB', 900); r.snooze = entry.posts.slice(n1); r.snoozeUi = await page.evaluate(() => [...document.querySelectorAll('.ch-sheet, [role="menu"], [role="dialog"]')].filter(n => n.getClientRects().length && /snooze|tomorrow|later/i.test(n.textContent)).length > 0);
    if (SHOTS) await page.screenshot({ path: path.join(out, 'keys-snooze.png') });
    assert.ok(r.snooze.length || r.snoozeUi, '⌥B: Snooze on the open chat');
    await page.keyboard.press('Escape'); await nap(300);
    // ⌥N lands in the AI chats column; ⌥D (not typing) puts the recording's target in its message box
    await page.mouse.click(720, 300); await nap(200);
    r.n = await press('Alt+KeyN', 800); assert.ok(r.n.col === 'left' && r.n.ta, '⌥N: a new chat in the AI chats column');
    await page.mouse.click(720, 300); await nap(200);
    r.d = await press('Alt+KeyD', 900); assert.ok(r.d.col === 'left' && r.d.ta, '⌥D: dictation goes to the AI chats column: ' + JSON.stringify(r.d));
    await page.keyboard.press('Escape'); await nap(400);
    // 11. ⌥G letters the buttons inside the human chats app too
    await page.mouse.click(720, 300); await nap(200);
    await page.keyboard.press('Alt+KeyG'); await nap(700);
    r.pick = await page.evaluate(() => { const R = document.querySelector('#twinLayer > .win[data-twin="right"]').getBoundingClientRect(), bar = R.top + 48;
      const c = [...document.querySelectorAll('#pickHints .pick-chip')].filter(x => !x.hidden).map(x => x.getBoundingClientRect()); return { all: c.length, inApp: c.filter(b => b.left >= R.left && b.top >= bar).length }; });
    if (SHOTS) await page.screenshot({ path: path.join(out, 'keys-pick.png') });
    await page.keyboard.press('Escape');
    assert.ok(r.pick.inApp >= 3, '⌥G letters the app in the right column: ' + JSON.stringify(r.pick));
    // bar words follow the keys
    r.titles = await page.evaluate(() => [...document.querySelectorAll('#twinLayer .wbar [data-wact]')].map(b => b.getAttribute('aria-keyshortcuts') || ''));
    assert.ok(r.titles.includes('Alt+Shift+I') && r.titles.includes('Alt+Shift+M') && r.titles.includes('Alt+F'), 'title bars name the new keys: ' + r.titles);
  } finally { r.errors = entry.errors; await context.close(); }
  assert.deepEqual(r.errors, [], 'keys: page errors');
}
async function caseOff(browser, report) {
  const { context, page, entry } = await boot(browser, { on: false, dials: { dock: 'left', pinned: 'both' } });
  const r = { case: 'off' }; report.push(r);
  try {
    await page.mouse.click(720, 300); await nap(200);
    const g = await holdGuide(page, 'off-left-both.png'); r.inLeft = g.inLeft; r.inRight = g.inRight;
    assert.deepEqual([g.inLeft.length, g.inRight.length], [0, 0], 'off: no column chips, as before');
    r.m = await (async () => { await page.keyboard.press('Alt+KeyM'); await nap(500); return where(page); })();
    assert.notEqual(r.m.col, 'right', 'off: ⌥M does nothing');
    await page.keyboard.press('Alt+KeyL'); await nap(700); r.fold = await colState(page);
    assert.ok(r.fold.left.fold, 'off: ⌥L still folds the left side with the dials');
    r.titles = await page.evaluate(() => [...document.querySelectorAll('#twinLayer .wbar [data-wact]')].map(b => b.getAttribute('aria-keyshortcuts') || ''));
    assert.ok(r.titles.includes('Alt+L') && !r.titles.includes('Alt+F'), 'off: title bars as before: ' + r.titles);
  } finally { r.errors = entry.errors; await context.close(); }
  assert.deepEqual(r.errors, [], 'off: page errors');
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [], only = process.env.QA_ONLY || '';
  try {
    if (!only || only === 'off') await caseOff(browser, report);
    if (!only || only === 'keys') await caseKeys(browser, report);
    if (!only || only === 'guide') await caseGuide(browser, report);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report.map(r => ({ ...r, chips: r.chips?.join(' ') })), null, 1)); }
})().catch(e => { console.error(e); process.exit(1); });
module.exports = { boot, holdGuide };
