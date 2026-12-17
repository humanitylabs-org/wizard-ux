'use strict';
// wizard-ux issue 2186 in a real browser (on for everyone, no switch): the text selection menu is two rows in one
// opaque panel. Top row: the tools (Copy, Share, Save, Look up, Select all) with no sideways overflow, Quote moved out.
// Bottom row (only inside a thread with a reply box): Quote, the owner's shortcuts and +, scrolling sideways. A shortcut
// quotes the selected words in the reply box with its line under them and never sends; Undo in the toast takes back
// only that insert. Settings › Text selection menu edits the list (add, rename, move, remove, reset); it is kept on the
// box, so a second device shows the same list. Save sends the exact words, the thread link and the agent's name to the
// app picked in Settings among the installed apps that answer wizard.saved-text/1; with none, no Save.
// Phone 360 and 412 (touch), desktop 1440 (mouse); Nebula and a light skin; main (Archimedes) and routed (host profile,
// container, restricted) threads. Synthetic transport only: every write is answered here, nothing reaches a box.
// QA_CASES=phone360,phone412,desktop QA_SKINS=nebula,obsidian-light QA_OUT=<dir> keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://reply-shortcuts.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'reply-shortcuts-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_assistant_at: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'The venue' });
const ROWS = [shape({ id: 'qa-m1', title: 'Launch venue', at: now - 300e3 })];
const ROUTED = { host: [shape({ id: 'qa-h1', title: 'Host venue', at: now - 200e3 })], container: [shape({ id: 'qa-k1', title: 'Box venue', at: now - 200e3 })], restricted: [shape({ id: 'qa-x1', title: 'Locked venue', at: now - 200e3 })] };
const ALL = [...ROWS, ...Object.values(ROUTED).flat()];
const AGENT_OF = { 'qa-m1': 'Archimedes', 'qa-h1': 'Host ops', 'qa-k1': 'Box', 'qa-x1': 'Locked' };
const t0 = now / 1000 - 400;
const ANSWER = 'The venue holds the 14th for us until Friday noon, and the caterer confirmed sixty guests.';
const MSGS = [{ id: 11, role: 'user', content: 'Where are we with the venue?', timestamp: t0 }, { id: 12, role: 'assistant', content: ANSWER, timestamp: t0 + 10 }];
const DEFAULT_LABELS = ['Expand', 'Clarify', 'Explain', 'Simplify', 'Example'];
// The top-row Quote icon from before #2186; the Quote pill shows it with no word (wizard-ux#2327).
const QUOTE_PATH = 'M5 18h14M5 6h4M5 12h8M15 6l4 6-4 6';
// Boxes whose list is still an old default list, never edited: the seven from before Counter left them (wizard-ux#2327)
// and the six from before the short phrases (wizard-ux#2545).
const OLD7 = [['expand', 'Expand', 'Expand on this.'], ['clarify', 'Clarify', 'What do you mean here? Plain words, no internal references.'], ['simplify', 'Simplify', 'Say this more simply.'],
  ['evidence', 'Evidence', 'How solid is this? Strongest evidence, real numbers, and whether it has serious pedigree.'], ['source', 'Source', 'Whose idea is this: a named thinker’s words, an existing framework, or your synthesis?'],
  ['example', 'Example', 'Give me a concrete example.'], ['counter', 'Counter', 'What’s the strongest counterpoint?']].map(([id, label, text]) => ({ id, label, text }));
const NEW5 = [['expand', 'Expand', 'Expand on this.'], ['clarify', 'Clarify', 'Please clarify.'], ['explain', 'Explain', 'Explain this.'], ['simplify', 'Simplify', 'Say this more simply.'],
  ['example', 'Example', 'Give me an example.']].map(([id, label, text]) => ({ id, label, text }));
const cases = (process.env.QA_CASES || 'phone360,phone412,desktop').split(','), skins = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const routedThreads = (process.env.QA_ROUTED || 'qa-h1,qa-k1,qa-x1').split(',').filter(Boolean);

// The box: ui-preferences with the Agent Service's reply-shortcut operations (wizard-agent-service server/ui-preferences.mjs),
// and two installed apps: Notes takes saved words (wizard.saved-text/1), Music does not.
function makeBox({ saver = true } = {}) {
  const box = { prefs: { migrations: { 'launcher-seed-v1': '2026-11-01T00:00:00.000Z' } }, saved: [], sends: [], sendBodies: [], patches: [] };
  const move = (list, o) => { const m = list.find(c => c.id === o.item); if (!m) return list; const rest = list.filter(c => c !== m), ix = id => rest.findIndex(c => c.id === id);
    const f = (o.items || []).find(x => ix(x) >= 0), p = (o.after || []).find(x => ix(x) >= 0), at = f ? ix(f) : p ? ix(p) + 1 : rest.length; return [...rest.slice(0, at), m, ...rest.slice(at)]; };
  box.apply = ops => {
    for (const o of ops) {
      const had = Array.isArray(box.prefs.replyShortcuts), list = had ? box.prefs.replyShortcuts : [], chip = /^replyShortcuts\/(.+)$/.exec(o.key);
      if (chip) { box.prefs.replyShortcuts = list.map(c => c.id === chip[1] ? { id: c.id, ...o.item } : c); continue; }
      if (o.key !== 'replyShortcuts') continue;
      if (o.op === 'seed') { if (!had) box.prefs.replyShortcuts = o.items.slice(); }
      else if (o.op === 'reset') box.prefs.replyShortcuts = o.items.slice();
      else if (o.op === 'add') box.prefs.replyShortcuts = list.some(c => c.id === o.item.id) ? list : list.concat(o.item);
      else if (o.op === 'remove') box.prefs.replyShortcuts = list.filter(c => c.id !== o.item);
      else if (o.op === 'move') box.prefs.replyShortcuts = move(list, o);
    }
  };
  // Wizard Search installed: the Search tool shows too, the widest top row there is.
  box.apps = [{ id: 'music', name: 'Music', url: '/music/', kind: 'app', source: 'apps.json' }, { id: 'wizard-search', name: 'Search', url: '/wizard-search/', kind: 'app', source: 'apps.json' }, ...(saver ? [{ id: 'notes', name: 'Notes', url: '/notes/', kind: 'app', source: 'apps.json' }] : [])];
  return box;
}

async function device(browser, box, { shell, skin, entry, w, h, msgs = MSGS }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', ws => ws.close());
  const mix = { 'wizard/desktop-chats': true };
  await context.addInitScript(({ shell, mix, skin }) => {
    if (window !== top) return;
    if (!sessionStorage.getItem('qa-seeded')) {
      sessionStorage.setItem('qa-seeded', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }
  }, { shell, mix, skin });
  let seen = { initializedAt: 1, threads: {} };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p === '/wizard/v1/ui-preferences') {
      if (method === 'PATCH') { const ops = q.postDataJSON().ops; box.patches.push(ops); box.apply(ops); }
      else if (method === 'PUT') Object.assign(box.prefs, q.postDataJSON());
      return r.fulfill({ json: box.prefs });
    }
    if (p === '/notes/api/saved-text' && box.apps.some(a => a.id === 'notes')) {
      if (method === 'POST') { box.saved.push({ body: q.postDataJSON(), headers: q.headers() }); return r.fulfill({ json: { ok: true, id: 'note-' + box.saved.length } }); }
      return r.fulfill({ json: { schema: 'wizard.saved-text/1', name: 'Notes' } });
    }
    if (p.startsWith('/music/') || p.startsWith('/notes/') || p.startsWith('/wizard-search/')) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    if (!['GET', 'HEAD'].includes(method)) {
      if (/\/wizard\/hermes\/|\/v1\/runs|\/messages/.test(p)) { box.sends.push(method + ' ' + p); box.sendBodies.push(q.postData() || ''); }
      entry.writes.push(method + ' ' + p);
      if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(web + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: box.apps } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: msgs } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.evaluate(() => document.fonts.ready);
  return { context, page, phone };
}

// The chat the person reads, and what the menu shows over selected words.
const H = {
  async openThread(page, phone, sid) {
    await page.evaluate(phone => phone ? (__wos.closeSheets?.(true), __wos.openSheet('inbox')) : __wux.openChatsList(), phone); await nap(700);
    await page.locator(`[data-chopen="${sid}"]`).filter({ visible: true }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), null, { timeout: 15000 });
    await nap(900);
  },
  // Select `words` inside the visible reply the way a finished long-press leaves it, and wait for the menu to settle.
  async select(page, words, where = '.ch-msgs .msg.a .bub', again = true) {
    const ok = await page.evaluate(({ words, where }) => {
      const host = [...document.querySelectorAll(where)].filter(n => n.getClientRects().length).pop(); if (!host) return false;
      const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode());) { const i = n.data.indexOf(words); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + words.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; } }
      return false;
    }, { words, where });
    assert.ok(ok, `the words "${words}" are on screen`);
    // As a person would: wait until the menu sits still (the reply box may still be growing from the last insert).
    await page.waitForFunction(() => window.WosSelMenu?.state.open, null, { timeout: 4000 }).catch(() => {});
    await nap(700);
    const still = await page.waitForFunction(() => { const m = document.querySelector('.selmenu'); return !!m && !m.hidden && !m.classList.contains('off') && getComputedStyle(m).opacity === '1'; }, null, { timeout: 4000 }).then(() => true, () => false);
    // A slow machine can still be settling the last insert's scroll: select once more, as a person would.
    if (!still && again) { await page.evaluate(() => window.getSelection().removeAllRanges()); await nap(400); return H.select(page, words, where, false); }
  },
  menu: page => page.evaluate(() => {
    const m = document.querySelector('.selmenu'), open = !!m && !m.hidden && m.getClientRects().length > 0;
    if (!open) return { open: false, tools: [], chips: [], labels: [] };
    const r = m.getBoundingClientRect(), top = m.querySelector('.sm-top') || m, row = m.querySelector('.sm-chips');
    const bg = getComputedStyle(m).backgroundColor, alpha = (/rgba\([^)]*,\s*([\d.]+)\)/.exec(bg) || /\/\s*([\d.]+)\s*\)$/.exec(bg))?.[1];
    const tools = [...top.querySelectorAll(':scope > [data-sm]')];
    return { open, two: m.classList.contains('two'), rect: { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), w: Math.round(r.width) }, vw: innerWidth,
      tools: tools.map(b => b.dataset.sm), toolsInside: tools.every(b => { const q = b.getBoundingClientRect(); return q.left >= r.left - 0.5 && q.right <= r.right + 0.5; }),
      topOverflow: top.scrollWidth - top.clientWidth, bg, opaque: !alpha || Number(alpha) === 1,
      chips: row ? [...row.querySelectorAll('.sm-pill')].map(b => b.dataset.smchip || (b.hasAttribute('data-smadd') ? '+' : b.dataset.sm)) : [],
      labels: row ? [...row.querySelectorAll('.sm-pill')].map(b => b.textContent.trim() || `[${b.getAttribute('aria-label')}]`) : [],
      quote: (() => { const b = row?.querySelector('.sm-pill[data-sm="quote"]'), o = row?.querySelector('.sm-pill[data-smchip]'); if (!b) return null;
        return { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), title: b.getAttribute('title'), path: b.querySelector('svg path')?.getAttribute('d') || '',
          h: Math.round(b.getBoundingClientRect().height), otherH: o ? Math.round(o.getBoundingClientRect().height) : 0, icon: (r => r && r.width > 10 && r.height > 10)(b.querySelector('svg')?.getBoundingClientRect()) }; })(),
      rowScrolls: row ? row.scrollWidth > row.clientWidth && getComputedStyle(row).overflowX === 'auto' : false };
  }),
  caret: page => page.evaluate(() => [...document.querySelectorAll('.ch-compose textarea')].filter(t => t.getClientRects().length).map(t => t.selectionStart).pop() ?? null),
  composer: (page, sid) => page.evaluate(() => [...document.querySelectorAll('.ch-compose textarea')].filter(t => t.getClientRects().length).map(t => t.value).pop() ?? null),
  async tapIn(page, phone, sel) {
    const b = page.locator(sel).filter({ visible: true }).first();
    if (!sel.startsWith('.selmenu')) await b.scrollIntoViewIfNeeded().catch(() => {}); // the menu is fixed: a person taps it where it is
    if (phone) await b.tap(); else await b.click();
    await nap(450);
  },
  toast: page => page.evaluate(() => { const t = document.getElementById('toast'); return t && (t.classList.contains('show') || t.classList.contains('on')) ? { text: t.textContent.replace(/\s+/g, ' ').trim(), undo: !!t.querySelector('[data-smundo]') } : null; }),
  async settings(page, phone) {
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await page.evaluate(() => (window.__wos || window.__wux).openSettings('selection')); await nap(900);
    await page.waitForSelector('[data-selmenu]', { state: 'attached', timeout: 8000 });
    await page.locator('[data-selmenu]').first().scrollIntoViewIfNeeded().catch(() => {});
  },
  async closeSettings(page, phone) { await page.keyboard.press('Escape'); await nap(500); if (phone) await page.evaluate(() => window.__wos.closeSheets?.(true)); await nap(300); },
  chipList: page => page.evaluate(() => [...document.querySelectorAll('[data-selchips] [data-chiprow] .st-tx b')].map(b => b.textContent.trim())),
};

// tests/qa-reply-append-scroll.cjs drives the same box and thread (wizard-ux#3085).
module.exports = { device, H, makeBox, nap };
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [];
  const shared = makeBox();
  try {
    for (const name of cases) for (const skin of skins) {
      const shell = name.startsWith('phone') ? 'phone' : 'desktop', w = shell === 'phone' ? Number(name.slice(5)) || 412 : 1440, h = shell === 'phone' ? 860 : 900;
      const full = skin === skins[0], stem = `on-${name}-${skin}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const box = makeBox();
      const { context, page, phone } = await device(browser, box, { shell, skin, entry, w, h });
      try {
        await H.openThread(page, phone, 'qa-m1');
        // Save shows once this device has asked the installed apps which take saved words (a few seconds after start).
        await page.waitForFunction(() => !!window.WosSelMenu.saveTarget(), null, { timeout: 15000 });
        await H.select(page, 'holds the 14th for us');
        let m = await H.menu(page); entry.got.menu = m;
        await page.screenshot({ path: path.join(out, `${stem}-menu.png`) });
        assert.ok(m.open, `${stem}: the menu opens over the selected words`);
        assert.ok(m.rect.l >= 0 && m.rect.r <= m.vw, `${stem}: the menu is on screen (${JSON.stringify(m.rect)} in ${m.vw})`);
        // 1. Two rows in one opaque menu; the top row fits, the bottom row scrolls; Quote is the first pill.
        assert.ok(m.two, `${stem}: two rows`);
        assert.ok(m.opaque, `${stem}: fully opaque (${m.bg})`);
        assert.ok(m.topOverflow <= 0 && m.toolsInside, `${stem}: the top row fits with no sideways overflow (${m.topOverflow})`);
        assert.deepEqual(m.tools, ['copy', 'share', 'save', 'lookup', 'search', 'all'], `${stem}: the tools act at once, Save among them, Quote not (${m.tools})`);
        assert.deepEqual(m.chips, ['quote', 'expand', 'clarify', 'explain', 'simplify', 'example', '+'], `${stem}: Quote, the five shortcuts, + (${m.chips})`);
        // The Quote pill is the old Quote icon, no word; named Quote for screen readers and the tooltip; as tall as the others.
        assert.ok(m.quote && m.quote.text === '' && m.quote.aria === 'Quote' && m.quote.title === 'Quote' && m.quote.path === QUOTE_PATH && m.quote.icon, `${stem}: the Quote pill is the icon (${JSON.stringify(m.quote)})`);
        assert.ok(m.quote.h === m.quote.otherH && m.quote.h >= 34, `${stem}: the Quote pill keeps the pill height (${m.quote.h} vs ${m.quote.otherH})`);
        assert.ok(m.rowScrolls, `${stem}: the shortcuts row scrolls sideways`);
        if (full) {
          // wizard-ux#2527: a draft with the caret tapped into its first line. The block still goes at the very bottom,
          // one empty line under the draft, the draft untouched, the caret after the block; Undo gives the draft back.
          const draft = 'First line of my reply\nSecond line';
          await page.evaluate(d => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop();
            t.focus(); t.value = d; t.dispatchEvent(new Event('input', { bubbles: true })); t.setSelectionRange(5, 5);
            t.setSelectionRange = () => {}; }, draft); // a phone keyboard holding its own caret: moving the caret from script doesn't stick
          await H.select(page, 'holds the 14th for us');
          await H.tapIn(page, phone, '.selmenu [data-smchip="expand"]');
          const below = draft + '\n\n> holds the 14th for us\n\nExpand on this.\n\n';
          assert.equal(await H.composer(page), below, `${stem}: Expand goes under the draft after one empty line, not at the caret`);
          assert.equal(await H.caret(page), below.length, `${stem}: the caret ends after the block`);
          entry.got.draftShot = path.join(out, `${stem}-under-draft.png`); await page.screenshot({ path: entry.got.draftShot });
          await page.locator('#toast [data-smundo]').click(); await nap(300);
          assert.equal(await H.composer(page), draft, `${stem}: Undo gives the draft back exactly`);
          await page.evaluate(() => { for (const t of document.querySelectorAll('.ch-compose textarea')) delete t.setSelectionRange; });
          // Trailing line breaks in the draft are evened out: always exactly one empty line above the block.
          await page.evaluate(d => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop();
            t.value = d + '\n\n\n\n\n'; t.dispatchEvent(new Event('input', { bubbles: true })); t.setSelectionRange(0, 0); }, draft);
          await H.select(page, 'until Friday noon'); await H.tapIn(page, phone, '.selmenu .sm-pill[data-sm="quote"]');
          assert.equal(await H.composer(page), draft + '\n\n> until Friday noon\n\n', `${stem}: Quote under a draft with extra line breaks: exactly one empty line`);
          await page.evaluate(() => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop(); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
          await H.select(page, 'holds the 14th for us');
          // 3. Expand, then a second selection + Clarify: two quote blocks with their lines, nothing sent; Undo removes only the last.
          await H.tapIn(page, phone, '.selmenu [data-smchip="expand"]');
          // Each shortcut block ends in a blank line, the caret under it, ready to type (wizard-ux#2520).
          const one = '> holds the 14th for us\n\nExpand on this.\n\n';
          assert.equal(await H.composer(page), one, `${stem}: Expand quotes the words with its line and a blank line under it`);
          assert.equal(await H.caret(page), one.length, `${stem}: the caret sits after the blank line`);
          await page.screenshot({ path: path.join(out, `${stem}-one-shortcut.png`) });
          const t1 = await H.toast(page); entry.got.toast = t1;
          assert.ok(t1?.text.includes('Added to your reply') && t1.undo, `${stem}: the toast says Added to your reply · Undo (${JSON.stringify(t1)})`);
          assert.equal((await H.menu(page)).open, false, `${stem}: the menu closes`);
          await H.select(page, 'the caterer confirmed sixty guests');
          await page.evaluate(() => { const r = document.querySelector('.selmenu .sm-chips'); r.scrollLeft = r.scrollWidth; }); await nap(200); // sideways to the end and back
          assert.equal((await H.menu(page)).open, true, `${stem}: scrolling the shortcuts row keeps the menu`);
          await page.evaluate(() => { document.querySelector('.selmenu .sm-chips').scrollLeft = 0; }); await nap(150);
          await H.tapIn(page, phone, '.selmenu [data-smchip="clarify"]');
          // Two empty lines between blocks too (wizard-ux#2527): the first block's own trailing blank line is evened out.
          const two = one.trimEnd() + '\n\n' + '> the caterer confirmed sixty guests\n\nPlease clarify.\n\n';
          assert.equal(await H.composer(page), two, `${stem}: Clarify adds a second block under the first, one empty line between`);
          assert.equal(await H.caret(page), two.length, `${stem}: the caret sits after the second block's blank line`);
          await page.screenshot({ path: path.join(out, `${stem}-two-quotes.png`) });
          await page.locator('#toast [data-smundo]').click(); await nap(300);
          assert.equal(await H.composer(page), one, `${stem}: Undo removes only the last insert, its line breaks too`);
          assert.deepEqual(box.sends, [], `${stem}: nothing was sent`);
          // Plain Quote still quotes, with no line.
          await H.select(page, 'until Friday noon'); await H.tapIn(page, phone, '.selmenu .sm-pill[data-sm="quote"]');
          assert.equal(await H.composer(page), one.trimEnd() + '\n\n> until Friday noon\n\n', `${stem}: Quote is the plain quote, one empty line under the shortcut's`);
          // 2. Outside a thread: the top row only. A reader's text (the media viewer's document page, .mviewer .mv-doc,
          // selectable outside any thread) stands in for Notes or a reader.
          await page.evaluate(() => { const d = document.createElement('div'); d.className = 'mviewer qa-reader'; d.style.cssText = 'position:fixed;left:0;right:0;top:300px;z-index:250;padding:16px;background:#111'; d.innerHTML = '<div class="mv-doc"><p>A reader page with words to select outside any chat.</p></div>'; document.body.append(d); });
          await H.select(page, 'words to select', '.qa-reader .mv-doc');
          m = await H.menu(page); entry.got.outside = m;
          await page.screenshot({ path: path.join(out, `${stem}-outside.png`) });
          assert.ok(m.open && !m.chips.length && !m.tools.includes('save') && !m.tools.includes('quote'), `${stem}: outside a thread, the top row only (${m.tools} / ${m.chips})`);
          await page.evaluate(() => { window.getSelection().removeAllRanges(); document.querySelector('.qa-reader')?.remove(); }); await nap(300);
          await H.settings(page, phone);
          // 5. Settings › Reply shortcuts: add, rename, move, remove; every edit reaches the box.
          assert.deepEqual(await H.chipList(page), DEFAULT_LABELS, `${stem}: the defaults are listed`);
          await page.screenshot({ path: path.join(out, `${stem}-settings.png`), fullPage: false });
          await H.tapIn(page, phone, '[data-chipadd]');
          await page.locator('[data-chipform] [data-chiplabel]').fill('Why');
          await page.locator('[data-chipform] [data-chiptext]').fill('Why does this matter here?');
          await H.tapIn(page, phone, '[data-chipform] [data-chipsave]');
          await H.tapIn(page, phone, '[data-chipedit="expand"]');
          await page.locator('[data-chipform] [data-chiplabel]').fill('More');
          await H.tapIn(page, phone, '[data-chipform] [data-chipsave]');
          await H.tapIn(page, phone, '[data-chipup="example"]');
          await H.tapIn(page, phone, '[data-chipdel="simplify"]');
          await nap(800);
          const want = ['More', 'Clarify', 'Explain', 'Example', 'Why'];
          assert.deepEqual(await H.chipList(page), want, `${stem}: the edited list`);
          assert.deepEqual(box.prefs.replyShortcuts?.map(c => c.label), want, `${stem}: the box holds the same list (${JSON.stringify(box.prefs.replyShortcuts)})`);
          assert.ok(box.patches.every(ops => ops[0].op === 'seed' && ops.length === 2), `${stem}: one item operation per edit (${JSON.stringify(box.patches.map(o => o.map(x => x.op)))})`);
          // 6. Save: the apps that take saved words (Notes, not Music); pick Notes.
          const saveRows = await page.locator('[data-selsave] [data-savepick]').evaluateAll(n => n.map(b => b.dataset.savepick));
          entry.got.saveRows = saveRows;
          assert.deepEqual(saveRows, ['notes', ''], `${stem}: Save offers Notes (and Nowhere), not Music`);
          await H.tapIn(page, phone, '[data-savepick="notes"]');
          assert.equal(box.prefs.saveTo, 'notes', `${stem}: the choice is on the box`);
          await H.closeSettings(page, phone);
          await H.openThread(page, phone, 'qa-m1');
          await H.select(page, 'the caterer confirmed sixty guests');
          m = await H.menu(page);
          assert.deepEqual(m.labels, ['[Quote]', ...want, '+'], `${stem}: the menu shows the edited list`);
          await H.tapIn(page, phone, '.selmenu [data-sm="save"]');
          const saved = box.saved.pop(); entry.got.saved = saved?.body;
          assert.equal(saved?.body.text, 'the caterer confirmed sixty guests', `${stem}: Save sends the exact words`);
          assert.match(saved.body.source.url, /\?session=qa-m1(&agent=hermes)?$/, `${stem}: with the link back to the thread`);
          // The link opens that thread in Wizard (the shell's own deep link).
          const link = await page.evaluate(u => { const d = window.WizCore.deeplink.parse(u); return { own: window.WizCore.deeplink.isOwn(new URL(u)), session: d?.session || '' }; }, saved.body.source.url);
          assert.deepEqual(link, { own: true, session: 'qa-m1' }, `${stem}: the saved link is Wizard's own link to that thread`);
          assert.equal(saved.body.source.agent, 'Archimedes', `${stem}: and the agent's name`);
          assert.equal(saved.headers['x-wizard-save'], '1');
          assert.ok((await H.toast(page))?.text.includes('Saved to Notes'), `${stem}: the toast says Saved to Notes`);
          // +: the add form opens in Settings; the new shortcut is used on the words selected when + was tapped.
          await page.evaluate(() => { const t = [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).pop(); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
          await H.select(page, 'until Friday noon');
          await page.evaluate(() => { const r = document.querySelector('.selmenu .sm-chips'); r.scrollLeft = r.scrollWidth; }); await nap(200);
          await H.tapIn(page, phone, '.selmenu [data-smadd]'); await nap(600);
          await page.locator('[data-chipform] [data-chiplabel]').fill('Deadline');
          await page.locator('[data-chipform] [data-chiptext]').fill('Is this deadline firm?');
          await H.tapIn(page, phone, '[data-chipform] [data-chipsave]');
          await H.closeSettings(page, phone);
          assert.equal(await H.composer(page), '> until Friday noon\n\nIs this deadline firm?\n\n', `${stem}: + adds the shortcut and uses it on those words`);
          assert.equal(box.prefs.replyShortcuts.at(-1).label, 'Deadline');
          // Routed threads: the same row, writing into that thread's own reply box (agent parity).
          for (const sid of routedThreads) {
            await H.openThread(page, phone, sid);
            await H.select(page, 'holds the 14th for us');
            const rm = await H.menu(page); entry.got[sid] = rm.tools;
            assert.ok(rm.two && rm.chips.includes('explain') && rm.tools.includes('save'), `${stem} ${sid}: two rows, Save (${rm.tools}) (${rm.chips})`);
            await H.tapIn(page, phone, '.selmenu [data-smchip="explain"]');
            assert.equal(await H.composer(page), '> holds the 14th for us\n\nExplain this.\n\n', `${stem} ${sid}: Explain into this thread's reply box`);
            await H.select(page, 'sixty guests');
            const sm = await H.menu(page); assert.ok(sm.tools.includes('save'), `${stem} ${sid}: Save on the next selection (${JSON.stringify(sm)})`);
            await H.tapIn(page, phone, '.selmenu [data-sm="save"]');
            const s2 = box.saved.pop(); assert.equal(s2?.body.source.agent, AGENT_OF[sid], `${stem} ${sid}: Save names ${AGENT_OF[sid]}`);
            assert.match(s2.body.source.url, new RegExp(`[?]session=${sid}&agent=${{ 'qa-h1': 'host', 'qa-k1': 'container', 'qa-x1': 'restricted' }[sid]}$`), `${stem} ${sid}: the link names the thread and its agent`);
          }
          assert.deepEqual(box.sends, [], `${stem}: nothing was ever sent`);
          // Sending a draft that ends in the shortcut's blank line sends no trailing whitespace (wizard-ux#2520).
          await H.openThread(page, phone, 'qa-m1');
          await page.locator('.ch-compose textarea').filter({ visible: true }).first().fill('');
          await H.select(page, 'holds the 14th for us');
          await page.evaluate(() => { document.querySelector('.selmenu .sm-chips').scrollLeft = 0; }); await nap(150);
          await H.tapIn(page, phone, '.selmenu [data-smchip="expand"]');
          assert.equal(await H.composer(page), one, `${stem}: Expand again into an empty box`);
          await H.tapIn(page, phone, '.ch-compose .ch-send'); await nap(600);
          const sent = box.sendBodies.map(b => { try { return JSON.parse(b); } catch (e) { return b; } });
          const texts = []; (function walk(v) { if (typeof v === 'string') { if (v.includes('Expand on this.')) texts.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(sent);
          entry.got.sent = texts;
          assert.ok(texts.length && texts.every(t => t === t.trimEnd() && t.endsWith('Expand on this.')), `${stem}: the sent words end at the shortcut's line, no trailing whitespace (${JSON.stringify(texts)})`);
          box.sends.length = 0;
          // 4. Edit on one device, reload on another: the same list (and Reset to defaults from there).
          if (name === cases[0]) {
            Object.assign(shared.prefs, JSON.parse(JSON.stringify(box.prefs)));
            const other = await device(browser, shared, { shell: phone ? 'desktop' : 'phone', skin, entry, w: phone ? 1440 : 412, h: phone ? 900 : 860 });
            try {
              await H.openThread(other.page, other.phone, 'qa-m1');
              await H.select(other.page, 'holds the 14th for us');
              const om = await H.menu(other.page); entry.got.otherDevice = om.labels;
              assert.deepEqual(om.labels, ['[Quote]', ...want, 'Deadline', '+'], `${stem}: the other device shows the same list`);
              await H.settings(other.page, other.phone);
              await H.tapIn(other.page, other.phone, '[data-chipreset]'); await nap(600);
              assert.deepEqual(shared.prefs.replyShortcuts.map(c => c.label), DEFAULT_LABELS, `${stem}: Reset to defaults on the other device reaches the box`);
            } finally { await other.context.close(); }
          }
        } else {
          await page.screenshot({ path: path.join(out, `${stem}-menu.png`) });
        }
        entry.ok = true;
        assert.deepEqual(entry.errors, [], `${stem}: no page errors`);
      } finally { await context.close(); }
    }
    // A box still holding an untouched old list (the seven or the six): the menu and the box get the new five
    // (wizard-ux#2327, #2545); a box whose list was edited keeps it.
    for (const [what, list, after] of [['old-seven', OLD7, NEW5], ['old-six', OLD7.slice(0, 6), NEW5], ['edited', [...OLD7, { id: 'c-why', label: 'Why', text: 'Why?' }], null]]) {
      const entry = { stem: 'on-' + what, errors: [], writes: [], got: {} }; report.push(entry);
      const box = makeBox(); box.prefs.replyShortcuts = JSON.parse(JSON.stringify(list));
      const { context, page, phone } = await device(browser, box, { shell: 'phone', skin: skins[0], entry, w: 360, h: 860 });
      try {
        await H.openThread(page, phone, 'qa-m1'); await nap(1500);
        await H.select(page, 'holds the 14th for us');
        const m = await H.menu(page); entry.got.labels = m.labels; entry.got.box = box.prefs.replyShortcuts.map(c => c.label);
        assert.deepEqual(m.labels, ['[Quote]', ...(after || list).map(c => c.label), '+'], `${what}: the menu (${m.labels})`);
        assert.deepEqual(box.prefs.replyShortcuts, after || list, `${what}: the box's list (${entry.got.box})`);
        if (after) await page.screenshot({ path: path.join(out, `on-${what}-menu.png`) });
        entry.ok = true;
      } finally { await context.close(); }
    }
    // With no installed app that takes saved words, Save is not in the menu.
    {
      const entry = { stem: 'on-no-saver', errors: [], writes: [], got: {} }; report.push(entry);
      const box = makeBox({ saver: false });
      const { context, page, phone } = await device(browser, box, { shell: 'phone', skin: skins[0], entry, w: 412, h: 860 });
      try {
        await H.openThread(page, phone, 'qa-m1'); await page.evaluate(() => window.WosSelMenu.findSavers(true)); await nap(300);
        await H.select(page, 'holds the 14th for us');
        const m = await H.menu(page); entry.got.tools = m.tools;
        assert.ok(m.two && !m.tools.includes('save'), `no saver: Save is hidden (${m.tools})`);
        entry.ok = true;
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got).slice(0, 600));
  }
})().catch(e => { console.error(e); process.exit(1); });
