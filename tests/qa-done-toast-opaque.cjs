'use strict';
// The long-task "Done" toast, a first-run tip and the phone banner are fully opaque over the Chats list in the real
// phone shell (humanitylabs-org/wizard-ux#2840). Disposable synthetic box, no network, every write answered locally.
// For each skin (QA_SKINS, default nebula,obsidian-light): boot index.html?phone at 412x915, open Chats, show the
// celebration toast (WosFirstRun._celebrate), a tip and the "Wizard on your phone" banner, then compare each panel's
// interior with the chat list behind it and with everything behind it hidden: the pixels must be identical.
// QA_WEB=<web dir> (default this checkout), QA_OUT=<shots dir>, QA_EXPECT=see-through flips the assertion (baseline).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://done-toast-2840.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'done-toast-2840');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const EXPECT_SEE_THROUGH = process.env.QA_EXPECT === 'see-through';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const TITLES = ['Philosophy of mind reading list', 'Stoicism and modern work', 'Plato cave summary', 'Kant categorical imperative',
  'Free will debate notes', 'Existentialism for beginners', 'Ethics of AI agents', 'Descartes meditations recap', 'Hume on causation', 'Nietzsche quotes'];
const threads = Object.fromEntries(TITLES.map((title, i) => [`qa-p${i}`, { title, at: now - (i + 1) * 6e4 }]));
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: 2, messageCount: 2, preview: 'A long answer about ' + s.title, latest_message: { role: 'assistant', content: 'A long answer about ' + s.title, timestamp: s.at / 1000 },
  startedAt: iso(s.at - 6e5), archived: false, last_assistant_at: iso(s.at), tags: [] });

// A chat title is drawn inside the viewport (the phone keeps closed views in the DOM off-screen).
const ON_SCREEN_ROWS = () => [...document.querySelectorAll('.ch-list *')].some(n => {
  if (n.children.length || !/Philosophy|Stoicism|Plato/.test(n.textContent)) return false;
  const r = n.getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && getComputedStyle(n).visibility !== 'hidden';
});

async function boot(browser, skin) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(skin => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done',
      'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
  }, skin);
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin || p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: [{ id: 'hermes', label: 'Wizard', harness: 'hermes', is_default: true, status: 'running' }] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') && u.searchParams.get('agent') !== 'hermes' ? [] : Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && window.WosFirstRun && !window.WosWelcome?.active);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important} *,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  return { context, page };
}

// Show one panel over the visible chat list and compare its inside with and without the list behind it.
async function compare(page, skin, name, show) {
  await page.evaluate(show);
  const sel = { toast: '.wfr-cele', tip: '.wfr-tip', banner: '.pb-banner' }[name];
  const panel = page.locator(sel).first(); await panel.waitFor({ state: 'visible' });
  // Park the panel over the middle of the chat rows so list text is right behind it (position only, never its fill).
  await panel.evaluate(e => { e.style.top = '300px'; e.style.left = '50%'; e.style.right = 'auto'; e.style.bottom = 'auto'; e.style.willChange = 'transform'; });
  await page.evaluate(() => document.fonts.ready); await nap(300);
  const b = await panel.boundingBox(); assert(b && b.width > 60 && b.height > 24, `${name} visible ${JSON.stringify(b)}`);
  const inset = Math.min(10, b.height / 4), clip = { x: b.x + 16, y: b.y + inset, width: b.width - 32, height: b.height - inset * 2 };
  await page.screenshot({ path: path.join(out, `${EXPECT_SEE_THROUGH ? 'before' : 'after'}-${skin}-${name}.png`) });
  const over = await page.screenshot({ clip });
  const listed = await page.evaluate(ON_SCREEN_ROWS);
  // Hide everything except the panel and its ancestors; the panel paints alone over an empty page.
  await panel.evaluate(e => { for (let n = e; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement.children) if (s !== n) s.style.visibility = 'hidden'; e.style.visibility = 'visible'; });
  const bare = await page.screenshot({ clip });
  await page.evaluate(() => document.querySelectorAll('[style*="visibility"]').forEach(e => e.style.removeProperty('visibility')));
  const material = await panel.evaluate(e => ({ bg: getComputedStyle(e).backgroundColor, blur: getComputedStyle(e).backdropFilter }));
  await panel.evaluate(e => e.remove());
  return { skin, panel: name, listBehind: listed, opaque: over.equals(bare), material };
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const skin of SKINS) {
      const { context, page } = await boot(browser, skin);
      try {
        // Open AI Chats from the bottom bar, as a person does, and wait for its rows on screen.
        await page.getByText('AI Chats', { exact: true }).filter({ visible: true }).first().tap();
        await page.waitForFunction(ON_SCREEN_ROWS, null, { timeout: 15000 });
        results.push(await compare(page, skin, 'toast', () => window.WosFirstRun._celebrate('Done: about 4 min of work handled for you. Keep on wizarding.')));
        results.push(await compare(page, skin, 'tip', () => { const t = document.createElement('div'); t.className = 'wfr-tip'; t.innerHTML = '<span>Tap a chat to keep talking. Long-press for more.</span><button class="wfr-ok">Got it</button>'; document.body.appendChild(t); }));
        results.push(await compare(page, skin, 'banner', () => { const t = document.createElement('div'); t.className = 'pb-banner'; t.innerHTML = '<button class="pb-open">Wizard on your phone · get the app</button><button class="pb-x">×</button>'; document.body.appendChild(t); }));
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results));
  for (const r of results) {
    assert.ok(r.listBehind, `${r.skin} ${r.panel}: the Chats list is on screen behind it`);
    if (EXPECT_SEE_THROUGH) continue;
    assert.ok(r.opaque, `${r.skin} ${r.panel}: nothing behind shows through (${JSON.stringify(r.material)})`);
  }
  if (EXPECT_SEE_THROUGH) assert.ok(results.some(r => r.panel === 'toast' && !r.opaque), 'baseline: the Done toast is see-through');
  console.log(`PASS done toast, tip and banner are opaque over Chats (${out})`);
})().catch(e => { console.error(e); process.exitCode = 1; });
