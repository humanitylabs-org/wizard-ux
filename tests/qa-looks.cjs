'use strict';
// Looks (wizard-ux issues 3044 and 3095, switch wizard/looks) in the real phone and desktop shells on a synthetic box.
// Every write except thread-seen is answered and recorded, never sent anywhere. Checks, per window (phone 390x844,
// desktop 1440x900 classic and AI apps, narrow 900x800):
//  off: Settings › Appearance is the skins page as before (no Looks section), no Look frame, no Look file or
//       /wizard/v1/looks read.
//  on:  the page is titled Look and holds only the Looks gallery (Classic, the built-ins, the owner's Garden); Text
//       size and Classic's skins moved to Display. Picking Pasture closes Settings and mounts ONE <iframe sandbox="allow-scripts"> (no
//       allow-same-origin) served with the Look CSP; the shell's Settings cog sits over it in exactly the place of the
//       shell's own cog (no corner door); it draws one sheep per chat, its chats.list rows carry no message text;
//       apps.list (not in its permissions) is refused; tapping a sheep puts exactly that thread on screen in the Look's
//       colours, and closing it (phone Back / desktop Esc) brings the Look back; the cog opens Settings › Look and
//       closing Settings brings the Look back; the Look stays after a reload; picking Classic in Settings › Look ends it.
//       The owner's Garden waits for Turn on and then runs; a Look that never says ready falls back to Classic with a
//       notice after 5 s; ?look=classic loads Classic. Every built-in Look draws and keeps the cog at every size.
//       From a fresh load with the Look on, each way of closing a tapped chat (phone Back, Android Back, browser Back,
//       the chat's ‹; desktop Esc, browser Back, the chat's ×) brings the Look back, three times each (QA_WAYS picks).
//       Phone (wizard-messenger issue 905): the shell's Home (bottom left) and cog (bottom right) are over every Look, each
//       Look's app switcher and main action sit in its fixed bottom menu clear of those corners, and Home scrolls it back up.
//       Guild Hall, Simple and Starship (issue 3096) put each chat in its Needs you / Working / Done group, a real tap
//       opens exactly that thread in the Look's colours and closing it returns, an app opens and returns, Simple's box
//       opens the composer.
//       A chat opened from a Look that draws the chats is alone (no Classic chat list, the chat in its room); from one
//       that also draws the apps, no Classic app switcher either; Pasture keeps Classic's (try-wizard issue 450).
// QA_WEB=<dir>/web serves another build, QA_OUT=<dir> keeps screenshots, QA_CASES=phone,desktop,narrow picks windows,
// QA_LOOKS=<id,id> picks the built-in Looks the per-Look checks run on,
// QA_ORIGIN=http://127.0.0.1:<port> takes the shell's own files (and their headers) from a running wizard-ux image.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://looks.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
const real = process.env.QA_ORIGIN || '';
if (out) fs.mkdirSync(out, { recursive: true });
const LOOK_CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; sandbox allow-scripts";
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: s.preview || 'SECRET reply text', ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) });
const ROWS = [
  { id: 'qa-w1', title: 'Drafting the newsletter', status: 'running', at: now - 3 * 6e4 },
  { id: 'qa-w2', title: 'Booking flights', status: 'running', at: now - 9 * 6e4 },
  { id: 'qa-n1', title: 'Pick a launch date', at: now - 30 * 6e4, attention: { state: 'needs_you', ask: 'Which day?' } },
  { id: 'qa-r1', title: 'Weekend plans', at: now - 60 * 6e4 },
  { id: 'qa-r2', title: 'Press notes', at: now - 2 * 36e5 },
  { id: 'qa-r3', title: 'Invoice for March', at: now - 5 * 36e5 },
].map(shape);
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
// The owner's Looks (the Agent Service's /wizard/v1/looks): Garden works, Broken never says ready.
const OWN = {
  garden: { files: { 'index.html': '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="g.css"><h1>Garden</h1><ul id="l"></ul><script src="look-api.js"></script><script src="g.js"></script>',
    'g.css': 'body{margin:0;padding:70px 20px;background:#e8f5e0;font:16px system-ui}', 'g.js': 'WizardLook.chats.list().then(r=>{document.getElementById("l").innerHTML=r.map(x=>"<li>"+x.title.replace(/</g,"")+"</li>").join("");WizardLook.ready();});',
    'look-api.js': fs.readFileSync(path.join(web, 'looks/look-api.js'), 'utf8') },
    look: { look: 1, id: 'garden', name: 'Garden', author: 'Miguel’s agent', api: 'wizard.look/1', entry: 'index.html', permissions: ['chats.list', 'chats.read'], shells: ['desktop', 'phone'], hash: 'sha256-garden-1' } },
  broken: { files: { 'index.html': '<!doctype html><meta charset="utf-8"><p>Never ready</p>' },
    look: { look: 1, id: 'broken', name: 'Broken', author: 'test', api: 'wizard.look/1', entry: 'index.html', permissions: [], shells: ['desktop', 'phone'], hash: 'sha256-broken-1' } },
};
// The built-in Looks (web/looks/index.json order): what one chat is drawn as, the app row, and for the issue 3096
// Looks the Needs you / Working / Done groups, and Simple's writing box.
const theme = id => JSON.parse(fs.readFileSync(path.join(web, 'looks', id, 'look.json'), 'utf8')).theme.bg;
// humanitylabs-org/morning-report#48: the curated pre-installed list (Board, Glass, Video Call, Retro 98 and Paper are new)
// and Guild Hall, a gallery Look (Settings › Look lists it last, under More Looks).
const BUILTIN = {
  simple: { item: '.card', app: '.app', main: '#write', groups: { needs: '[data-group="needs"]', working: '[data-group="working"]', done: '[data-group="done"]' }, write: '#write' },
  pasture: { item: '.sheep', main: '#new' },
  office: { item: '.desk', app: '.door', main: '#talk' },
  starship: { item: '.ship', app: '.console', main: '#channel', groups: { needs: '#f-hail', working: '#f-flight', done: '#f-dock' } },
  board: { item: '.card', app: '.app', groups: { needs: '#col-needs', working: '#col-working', done: '#col-done' }, write: '#new' },
  glass: { item: '.pane', app: '.app', groups: { needs: '#g-needs', working: '#g-working', done: '#g-done' }, write: '#new' },
  'video-call': { item: '.tile', app: '.app', groups: { needs: '#g-hands', working: '#g-talking', done: '#g-done' }, write: '#new' },
  'retro-98': { item: '.row', app: '.app', groups: { needs: '#w-needs', working: '#w-working', done: '#w-done' }, write: '#new' },
  paper: { item: '.story', app: '.app', groups: { needs: '#s-needs', working: '#s-working', done: '#s-done' }, write: '#new' },
  'guild-hall': { item: '.hero', app: '.stall', main: '#post', groups: { needs: '#z-needs', working: '#z-working', done: '#z-done' } },
  // humanitylabs-org/wizard-os#1743: Guild Hall pre-installed again, and nine more after it.
  'mission-control': { item: '.feed', app: '.console', groups: { needs: '[data-group="alert"]', working: '[data-group="live"]', done: '[data-group="nominal"]' }, write: '#transmit' },
  catppuccin: { item: '.card', app: '.pill', groups: { needs: '[data-group="needs"]', working: '[data-group="working"]', done: '[data-group="done"]' }, write: '#write' },
  nord: { item: '.chat', app: '.app', groups: { needs: '[data-group="needs"]', working: '[data-group="working"]', done: '[data-group="done"]' }, write: '#write' },
  islands: { item: '.chat', app: '.app', groups: { needs: '[data-group="needs"]', working: '[data-group="working"]', done: '[data-group="done"]' }, write: '#new' },
  'code-editor': { item: '.f', app: '.ap', groups: { needs: '[data-group="needs"]', working: '[data-group="working"]', done: '[data-group="done"]' }, write: '#new' },
  'rpg-party': { item: '.hero', app: '.slot', groups: { needs: '#b-need', working: '#b-quest', done: '#b-camp' }, write: '#recruit' },
  terminal: { item: '.ln', menuApps: '#apps button[data-app]', groups: { needs: '#l-wait', working: '#l-run', done: '#l-done' }, write: '#new' },
  'team-chat': { item: '.msg', app: '.app', groups: { needs: '#g-needs', working: '#g-working', done: '#g-done' }, write: '#compose' },
  omarchy: { item: '.tile[data-id]', app: '.app', groups: { needs: '#ws-needs', working: '#ws-working', done: '#ws-done' }, write: '#new' },
};
const GALLERY = [];
// QA_LOOKS=terminal,omarchy runs the per-Look checks for those built-ins only (the Settings grid still lists them all).
const pick = id => !process.env.QA_LOOKS || process.env.QA_LOOKS.split(',').includes(id);
for (const id of Object.keys(BUILTIN)) BUILTIN[id].bg = theme(id);
// Issue 3127: what each built-in's look.json `windows` asks of a chat it opens (placement per shell, the owner's bubble,
// the title bar, the type), checked in the computed style. ownApps: it draws the apps too, so Classic's app switcher
// stays out of what it opens (try-wizard issue 450).
const WINDOWED = {
  pasture: { desktop: 'center-card', phone: 'sheet', own: 'rgb(124, 195, 92)', bar: 'banner', accent: 'rgb(124, 195, 92)', font: /Nunito|ui-rounded/, compose: '#new' },
  office: { desktop: 'side-right', phone: 'sheet', own: 'rgb(227, 164, 76)', bar: 'tab', font: /monospace/, ownApps: true },
  simple: { desktop: 'full', phone: 'full', own: 'rgb(47, 111, 214)', bar: 'plain', font: /system-ui/, compose: '#write', ownApps: true },
  starship: { desktop: 'side-left', phone: 'sheet', own: 'rgb(56, 225, 198)', bar: 'tab', font: /monospace/, compose: '#channel', ownApps: true },
  board: { desktop: 'side-right', phone: 'sheet', own: 'rgb(36, 83, 201)', bar: 'tab', font: /system-ui/, compose: '#new', ownApps: true },
  glass: { desktop: 'center-card', phone: 'sheet', own: 'rgb(94, 224, 230)', bar: 'plain', font: /system-ui/, compose: '#new', ownApps: true },
  'video-call': { desktop: 'side-right', phone: 'sheet', own: 'rgb(60, 207, 122)', bar: 'plain', font: /system-ui/, compose: '#new', ownApps: true },
  'retro-98': { desktop: 'center-card', phone: 'full', own: 'rgb(0, 0, 128)', bar: 'banner', accent: 'rgb(0, 0, 128)', font: /system-ui/, compose: '#new', ownApps: true },
  paper: { desktop: 'center-card', phone: 'sheet', own: 'rgb(26, 26, 26)', bar: 'plain', font: /Georgia/, compose: '#new', ownApps: true },
  'mission-control': { desktop: 'side-right', phone: 'sheet', own: 'rgb(61, 255, 134)', bar: 'tab', font: /monospace/, compose: '#transmit', ownApps: true },
  catppuccin: { desktop: 'center-card', phone: 'sheet', own: 'rgb(203, 168, 244)', bar: 'plain', font: /Nunito|ui-rounded/, compose: '#write', ownApps: true },
  nord: { desktop: 'side-right', phone: 'sheet', own: 'rgb(140, 195, 219)', bar: 'plain', font: /system-ui/, compose: '#write', ownApps: true },
  islands: { desktop: 'center-card', phone: 'sheet', own: 'rgb(47, 98, 214)', bar: 'plain', font: /system-ui/, compose: '#new', ownApps: true },
  'code-editor': { desktop: 'side-right', phone: 'full', own: 'rgb(31, 111, 139)', bar: 'tab', font: /monospace/, compose: '#new', ownApps: true },
  'rpg-party': { desktop: 'center-card', phone: 'sheet', own: 'rgb(255, 154, 61)', bar: 'banner', accent: 'rgb(255, 154, 61)', font: /monospace/, compose: '#recruit', ownApps: true },
  terminal: { desktop: 'side-right', phone: 'full', own: 'rgb(18, 61, 32)', bar: 'plain', font: /monospace/, compose: '#new', ownApps: true },
  'team-chat': { desktop: 'side-right', phone: 'full', own: 'rgb(90, 72, 214)', bar: 'plain', font: /system-ui/, compose: '#compose', ownApps: true },
  omarchy: { desktop: 'side-right', phone: 'full', own: 'rgb(122, 215, 168)', bar: 'plain', font: /monospace/, compose: '#new', ownApps: true },
};
const VARIANTS = { phone: { w: 390, h: 844, phone: true }, desktop: { w: 1440, h: 900 }, apps: { w: 1440, h: 900, view: 'ai-apps' }, narrow: { w: 900, h: 800 }, appsnarrow: { w: 900, h: 800, view: 'ai-apps', noCog: true } }; // AI apps below 1100 px: the phone's bar, no cog in Classic (the Look draws its own top right)
const cases = (process.env.QA_CASES || 'phone,desktop,apps,narrow,appsnarrow').split(',');
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';

async function shell(browser, name, { on, look = null, consent = null, query = '' }) {
  const v = VARIANTS[name], phone = !!v.phone;
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  const mix = on ? { 'wizard/looks': true } : {};
  await context.addInitScript(({ phone, mix, look, consent, view }) => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': view, 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (look) localStorage.setItem('wos.look.v1', JSON.stringify({ id: look, at: 1, options: {} }));
    if (consent) localStorage.setItem('wos.look.consent.v1', JSON.stringify(consent));
  }, { phone, mix, look, consent, view: v.view || 'classic' });
  const log = { reads: [], writes: [], errors: [], frameErrors: [] };
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    log.reads.push(method + ' ' + p);
    if (!['GET', 'HEAD'].includes(method)) {
      log.writes.push(method + ' ' + p);
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ json: { version: 'v' + log.writes.length } });
      return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      if (real) { const res = await r.fetch({ url: real + p + u.search }); return r.fulfill({ response: res }); }
      let rel; try { rel = decodeURIComponent(p.slice(prefix.length) || 'index.html'); } catch (_) { return r.fulfill({ status: 404, body: 'none' }); }
      const abs = path.resolve(web, rel);
      if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'none' });
      // nginx (packaging/look-static.conf) serves web/looks/ with the Look CSP.
      const headers = p.startsWith(prefix + 'looks/') ? { 'content-security-policy': LOOK_CSP } : {};
      return r.fulfill({ body: fs.readFileSync(abs), contentType: type(abs), headers });
    }
    if (p === '/wizard/v1/looks') return r.fulfill({ json: { looks: Object.values(OWN).map(o => o.look) } });
    const own = /^\/wizard\/v1\/looks\/([a-z0-9-]+)\/(.+)$/.exec(p);
    if (own) { const f = OWN[own[1]]?.files[own[2]]; return f ? r.fulfill({ body: f, contentType: type(own[2]), headers: { 'content-security-policy': LOOK_CSP } }) : r.fulfill({ status: 404, body: '' }); }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { let sid = ''; try { sid = decodeURIComponent(m[1]); } catch (_) {} const s = ROWS.find(x => x.id === sid); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const page = await context.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html') + (query ? '?' + query : ''));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.waitForFunction(() => window.WizLive?.ok, null, { timeout: 15000 }).catch(() => {});
  return { context, page, log, phone };
}
async function openLook(page) {
  await page.evaluate(() => (window.__wos?.openSettings || window.__wux?.openSettings)('appearance'));
  await page.waitForFunction(() => [...document.querySelectorAll('[data-settings-feature="look"], [data-settings-feature="looks"]')].some(n => n.getClientRects().length), null, { timeout: 15000 });
  await nap(700);
}
const sectionIds = page => page.evaluate(() => { const box = [...document.querySelectorAll('.st-page, .st-inner')].find(n => n.querySelector('[data-settings-feature="look"], [data-settings-feature="looks"]') && n.getClientRects().length) || document; return [...box.querySelectorAll('[data-settings-feature]')].filter(n => n.getClientRects().length).map(n => n.dataset.settingsFeature); });
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };
// The shell's own Settings button (under a Look, or in Classic) and the Look's cog, as rects.
// cx/cy: the centre of the cog icon inside it (the button's own centre when it has no drawn icon).
const shellCog = page => page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-label^="Settings"], #settingsBtn')].find(x => !x.closest('.wos-look, .st-root, [hidden], [inert]') && x.getBoundingClientRect().width >= 12 && getComputedStyle(x).visibility !== 'hidden'); if (!b) return null; const r = b.getBoundingClientRect(); const i = b.querySelector('svg')?.getBoundingClientRect(); const ic = i && i.width >= 4 ? i : r; return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(ic.x + ic.width / 2), cy: Math.round(ic.y + ic.height / 2) }; });
const lookCog = page => page.evaluate(() => { const c = document.querySelector('.wos-look-cog'); if (!c || c.hidden) return null; const r = c.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const cs = getComputedStyle(c); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2), round: cs.borderRadius === '50%', parts: c.querySelectorAll('svg').length, text: c.textContent.trim(), onTop: top === c || c.contains(top), label: c.getAttribute('aria-label') }; });
// The cog over a Look is one compact round button holding only the cog icon (no bar, label or tinted box; try-wizard
// issue 451), 32 to 44 px, centred where the shell's own cog icon is.
// Phone: the cog on Classic's gear, top right of Home (wizard-ux issue 3174, never bottom right), and Home bottom left
// (wizard-messenger issue 905), both on top, in the same spot in every Look; a desktop keeps the cog centred where the
// shell keeps its own, with Home right beside it.
const lookHome = page => page.evaluate(() => { const c = document.querySelector('.wos-look-home'); if (!c || c.hidden) return null; const r = c.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, onTop: top === c || c.contains(top), label: c.getAttribute('aria-label') }; });
async function cogSpot(name, page, cog, shellAt) {
  if (!VARIANTS[name.split(' ')[0]].phone) {
    compactCog(name, cog, shellAt);
    const home = await lookHome(page);
    assert.ok(home && home.onTop && home.label === 'Home' && home.w === cog.w && home.y === cog.y && Math.abs(home.x - cog.x) === cog.w + 8, `${name}: Home sits right beside the cog ${JSON.stringify([home, cog])}`);
    return;
  }
  compactCog(name, cog, shellAt);
  const home = await lookHome(page), vw = home?.vw, vh = home?.vh;
  assert.ok(home && home.onTop && home.label === 'Home' && home.w === 44 && home.h === 44, `${name}: the shell's Home is over the Look ${JSON.stringify(home)}`);
  assert.ok(home.x <= 14 && home.y + home.h >= vh - 14, `${name}: Home sits bottom left ${JSON.stringify(home)}`);
  assert.ok(cog.x + cog.w >= vw - 24 && cog.y <= 24, `${name}: the cog sits top right ${JSON.stringify(cog)}`);
  // The cog is painted like Home (never Classic's unlit bar grey: 2.3:1 on Retro 98's grey disc, issue 905).
  const ink = await page.evaluate(() => Object.fromEntries(['cog', 'home'].map(k => [k, [...new Set([...document.querySelectorAll(`.wos-look-${k} svg *`)].map(n => { const s = getComputedStyle(n); return s.stroke !== 'none' ? s.stroke : s.fill; }))]])));
  assert.ok(ink.cog.length && JSON.stringify(ink.cog) === JSON.stringify(ink.home), `${name}: the cog wears Home's ink ${JSON.stringify(ink)}`);
}
const compactCog = (name, cog, shellAt) => {
  assert.ok(cog.round && cog.w === cog.h && cog.w >= 32 && cog.w <= 44 && cog.parts === 1 && !cog.text, `${name}: the cog is a compact round icon button ${JSON.stringify(cog)}`);
  if (shellAt) assert.ok(Math.abs(cog.cx - shellAt.cx) <= 1 && Math.abs(cog.cy - shellAt.cy) <= 1, `${name}: the cog is centred where the shell keeps its cog ${JSON.stringify([cog, shellAt])}`);
};
// Desktop ways to close the app a door opened: Esc, browser Back, the focused window's × (Classic) or the panel's hide (AI apps).
const DESK_WAYS = ['esc', 'browser', 'x'];
async function deskClose(page, way) {
  if (way === 'esc') return page.keyboard.press('Escape');
  if (way === 'browser') return page.goBack({ timeout: 3000 }).catch(() => {});
  return page.evaluate(() => { const b = [...document.querySelectorAll('.win.focus .wbar [data-wact="close"], .aad-px')].find(x => x.getClientRects().length && !x.closest('[hidden]')); b?.click(); return !!b; });
}
const front = page => page.evaluate(() => { const sh = window.WosSkinHost.looksShell, el = document.querySelector('.wos-look'); return { look: el?.dataset.look || '', away: el?.dataset.away === 'true', settings: sh.settingsOpen(), route: sh.route() }; });
// Close what is in front the way a person does: phone Back, desktop Esc (each press is one step back).
async function closeFront(page) {
  const back = t => page.waitForFunction(() => document.querySelector('.wos-look') && document.querySelector('.wos-look').dataset.away !== 'true', null, { timeout: t }).then(() => true, () => false);
  for (let i = 0; i < 4; i++) {
    if (await back(50)) return true;
    // Phone: Back. Desktop: the Esc key, then the window's × when Esc has nothing left to step back.
    if (await page.evaluate(() => !!window.__wos)) await page.evaluate(() => window.__wos.onBack());
    else if (i < 2) await page.keyboard.press('Escape');
    else {
      const x = page.locator('button[aria-label^="Close"]:visible').first();
      if (await x.count()) await x.click(); else await page.evaluate(() => window.__wux.closeCurrent());
    }
    if (await back(2000)) return true;
  }
  return back(2000);
}

(async () => {
  const browser = await chromium.launch({ headless: true }), report = [];
  try {
    for (const name of cases) {
      const r = { variant: name }; report.push(r);
      // ---- switch off: today's Settings › Look and boot ----
      {
        const s = await shell(browser, name, { on: false, look: 'pasture' });
        await nap(800); await shot(s.page, `looks-${name}-off-home.png`);
        r.offCog = await shellCog(s.page);
        if (!VARIANTS[name].noCog) assert.ok(r.offCog, `${name} off: the shell has its Settings cog`);
        if (VARIANTS[name].phone) assert.equal(await s.page.locator('#dock .sec-cog').count(), 0, `${name} off: Classic's bar is as before (no Settings tile)`);
        await openLook(s.page);
        r.offSections = await sectionIds(s.page);
        assert.ok(!r.offSections.includes('looks'), `${name} off: no Looks section ${r.offSections}`);
        assert.ok(r.offSections.includes('look'), `${name} off: the skins are on the page as before ${r.offSections}`);
        r.offTitle = await s.page.locator('.st-page-head h3:visible').innerText();
        assert.equal(r.offTitle, 'Appearance');
        assert.equal(await s.page.locator('.wos-look').count(), 0, `${name} off: no Look frame even with a stored Pasture choice`);
        await nap(1500);
        r.offLookReads = s.log.reads.filter(x => /wizard-os-home\/looks\/|\/wizard\/v1\/looks/.test(x));
        assert.deepEqual(r.offLookReads, [], `${name} off: nothing Look-related is read`);
        assert.equal(await s.page.evaluate(() => document.documentElement.dataset.look || ''), '');
        await shot(s.page, `looks-${name}-off-settings.png`);
        r.offErrors = s.log.errors; await s.context.close();
      }
      // ---- switch on: the gallery, Pasture, the cog, a thread, Settings, a reload, Classic ----
      {
        const s = await shell(browser, name, { on: true });
        // Classic on a phone with Looks on (wizard-ux issue 3174): exactly as with Looks off, the gear top right of Home,
        // on top, and no Settings tile in the bar; a tap opens Settings.
        if (VARIANTS[name].phone) {
          await s.page.waitForSelector('#device .gear', { timeout: 8000 }); await nap(600);
          r.classicCog = await s.page.evaluate(() => { const t = [...document.querySelectorAll('#device .gear')].find(x => x.getClientRects().length), b = t.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
            const tiles = [...document.querySelectorAll('#dock .sec-tile')].filter(x => x.getClientRects().length).map(x => x.dataset.sec);
            return { x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.right), b: Math.round(b.bottom), vw: innerWidth, vh: innerHeight, onTop: t.contains(hit), label: t.getAttribute('aria-label'), tiles,
              gears: [...document.querySelectorAll('#device .gear')].filter(x => x.getClientRects().length).length }; });
          const c = r.classicCog, o = r.offCog;
          assert.ok(c.onTop && /^Settings/.test(c.label) && c.r >= c.vw - 24 && c.y <= 24, `${name} on: Classic's Settings gear sits top right ${JSON.stringify(c)}`);
          assert.ok(o && c.x === o.x && c.y === o.y, `${name} on: the gear is exactly where it is with Looks off ${JSON.stringify([c, o])}`);
          assert.deepEqual(c.tiles, ['home', 'chats', 'slot', 'apps'], `${name} on: Classic's bar is the four tabs, no Settings tile`);
          assert.equal(c.gears, 1, `${name} on: one Settings gear`);
          await shot(s.page, `looks-${name}-on-classic.png`);
          await s.page.locator('#device .gear:visible').click();
          await s.page.waitForFunction(() => window.WosSkinHost.looksShell.settingsOpen(), null, { timeout: 5000 });
        }
        await openLook(s.page);
        await s.page.waitForFunction(() => document.querySelectorAll('[data-look-pick]').length >= 4, null, { timeout: 15000 });
        r.onSections = await sectionIds(s.page);
        assert.deepEqual(r.onSections, ['looks'], `${name} on: the Look page is the gallery alone ${r.onSections}`);
        r.onTitle = await s.page.locator('.st-page-head h3:visible').innerText();
        assert.equal(r.onTitle, 'Look');
        r.cards = await s.page.evaluate(() => [...document.querySelectorAll('[data-look-pick]')].filter(n => n.getClientRects().length).map(n => n.dataset.lookPick));
        assert.deepEqual(r.cards, ['classic', ...Object.keys(BUILTIN).filter(id => !GALLERY.includes(id)), 'garden', 'broken', ...GALLERY], `${name} cards: the curated Looks, then More Looks`);
        assert.equal(await s.page.locator('[data-look-pick="classic"][aria-pressed="true"]:visible').count(), 1);
        await shot(s.page, `looks-${name}-on-settings.png`);
        // Text size is not a Look: it moved to Display, not deleted.
        r.display = await s.page.evaluate(() => { (window.__wos?.openSettings || window.__wux?.openSettings)('display'); return new Promise(res => setTimeout(() => res([...document.querySelectorAll('[data-settings-feature]')].filter(n => n.getClientRects().length).map(n => n.dataset.settingsFeature)), 700)); });
        assert.ok(r.display.includes('text-size'), `${name}: Text size is on Display ${r.display}`);
        assert.ok(r.display.includes('look'), `${name}: Classic's skins and colours are on Display, not hidden ${r.display}`);
        await openLook(s.page);
        // Pick Pasture: Settings closes and the Look is what is on screen.
        await s.page.locator('[data-look-pick="pasture"]:visible').click();
        await s.page.waitForSelector('.wos-look iframe.wos-look-frame', { timeout: 5000 });
        await s.page.waitForFunction(() => !window.WosSkinHost.looksShell.settingsOpen(), null, { timeout: 5000 });
        r.frame = await s.page.evaluate(() => { const f = document.querySelector('.wos-look-frame'); return { n: document.querySelectorAll('.wos-look-frame').length, sandbox: f.getAttribute('sandbox'), src: f.getAttribute('src'), rect: f.getBoundingClientRect().toJSON(), vw: innerWidth, vh: innerHeight }; });
        assert.equal(r.frame.n, 1); assert.equal(r.frame.sandbox, 'allow-scripts', 'sandbox is exactly allow-scripts (no allow-same-origin)');
        assert.ok(r.frame.rect.width >= r.frame.vw - 1 && r.frame.rect.height >= r.frame.vh - 1, `${name}: the Look fills the window ${JSON.stringify(r.frame)}`);
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator('.sheep').first().waitFor({ timeout: 6000 });
        await nap(600);
        // The cog: the shell's own, in exactly its place, on top; no corner door.
        assert.equal(await s.page.locator('.wos-look-door, .wos-look-menu').count(), 0, `${name}: no corner door`);
        r.cog = await lookCog(s.page);
        assert.ok(r.cog && r.cog.onTop && r.cog.label === 'Settings', `${name}: the cog is over the Look ${JSON.stringify(r.cog)}`);
        await cogSpot(name, s.page, r.cog, r.offCog);
        // ... and the Look's cog is in Classic's Settings spot: one place in every Look.
        if (r.classicCog) { const c = r.classicCog, cx = r.cog.x + r.cog.w / 2, cy = r.cog.y + r.cog.h / 2; assert.ok(cx >= c.x && cx <= c.r && cy >= c.y - 12 && cy <= c.b, `${name}: the Look's cog sits where Classic's Settings is ${JSON.stringify([r.cog, c])}`); }
        r.sheep = await fr.locator('.sheep').count();
        assert.equal(r.sheep, ROWS.length, `${name}: one sheep per chat`);
        r.states = await fr.locator('.sheep').evaluateAll(n => n.map(x => x.dataset.status).sort());
        assert.ok(r.states.includes('working') && r.states.includes('needs-you') && r.states.includes('sleeping'), `${name} sheep states ${r.states}`);
        // From inside the Look: no message text, apps.list refused, opaque origin.
        const inside = s.page.frames().find(f => f !== s.page.mainFrame() && f.url().includes('/looks/pasture/'));
        r.inside = await inside.evaluate(async () => {
          const rows = await WizardLook.chats.list();
          let refused = ''; try { await WizardLook.apps.list(); } catch (e) { refused = e.code; }
          let cookie = 'readable'; try { void document.cookie; } catch (_) { cookie = 'blocked'; }
          let storage = 'readable'; try { void localStorage.length; } catch (_) { storage = 'blocked'; }
          let parentDom = 'readable'; try { void parent.document.title; } catch (_) { parentDom = 'blocked'; }
          let net = 'allowed'; try { await fetch('/wizard/v1/agents'); } catch (_) { net = 'blocked'; }
          return { keys: [...new Set(rows.flatMap(x => Object.keys(x)))].sort(), text: JSON.stringify(rows).includes('SECRET'), refused, origin: self.origin, cookie, storage, parentDom, net };
        });
        assert.deepEqual(r.inside.keys, ['id', 'status', 'time', 'title', 'unread']);
        assert.equal(r.inside.text, false, 'no message text without chats.read');
        assert.equal(r.inside.refused, 'permission', 'an op not in look.json is refused');
        // Every sheep is its own tap target (no sheep under another one's name or body), on every window size.
        r.tapTargets = await inside.evaluate(() => [...document.querySelectorAll('.sheep')].map(el => { const b = el.querySelector('svg').getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height * 0.6)?.closest('.sheep') === el; }));
        assert.ok(r.tapTargets.every(Boolean), `${name}: each sheep can be tapped ${JSON.stringify(r.tapTargets)}`);
        assert.equal(r.inside.origin, 'null'); assert.equal(r.inside.storage, 'blocked'); assert.equal(r.inside.parentDom, 'blocked'); assert.equal(r.inside.net, 'blocked');
        await nap(5000);
        assert.equal(await s.page.locator('.wos-look-frame').count(), 1, `${name}: a ready Look stays past 5 s`);
        await shot(s.page, `looks-${name}-pasture.png`);
        // Tap the sheep that needs you: exactly that thread is in front, in the Look's colours, Settings is not open.
        await fr.locator('.sheep[data-id="qa-n1"]').dispatchEvent('click'); // it hops: a person taps it mid-air
        await s.page.waitForFunction(() => document.querySelector('.wos-look')?.dataset.away === 'true', null, { timeout: 4000 });
        r.thread = await s.page.waitForFunction(() => window.WosSkinHost.looksShell.route().thread === 'qa-n1' && [...document.querySelectorAll('.ch-head, .ch-thread')].some(w => w.getClientRects().length && /Pick a launch date/.test(w.textContent || '')), null, { timeout: 8000 }).then(() => true, () => false);
        assert.ok(r.thread, `${name}: the tapped thread is the one on screen`);
        r.afterSheep = await front(s.page);
        assert.equal(r.afterSheep.settings, false, `${name}: no Settings left open with the thread`);
        r.themeBg = await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
        assert.equal(r.themeBg, '#13261a', `${name}: the thread wears Pasture's colours`);
        await shot(s.page, `looks-${name}-thread-over.png`);
        r.threadClosed = await closeFront(s.page);
        assert.ok(r.threadClosed, `${name}: closing the thread brings Pasture back ${JSON.stringify(await front(s.page))}`);
        { // the cog is back in Classic's spot and on top (never left where a sliding or scrolled-aside tab had it)
          let c = null;
          for (let t = 0; t < 30 && !c?.onTop; t++) { c = await lookCog(s.page); if (!c?.onTop) await nap(150); }
          assert.ok(c?.onTop, `${name}: the cog is back over the Look ${JSON.stringify(c)}`);
        }
        // The cog opens real Settings on Look; closing Settings brings the Look back.
        await s.page.locator('.wos-look-cog').click();
        await s.page.waitForFunction(() => window.WosSkinHost.looksShell.settingsOpen() && [...document.querySelectorAll('.st-page-head h3')].some(h => h.getClientRects().length && h.textContent === 'Look'), null, { timeout: 5000 });
        r.cogSettings = await sectionIds(s.page);
        await shot(s.page, `looks-${name}-cog-settings.png`);
        r.settingsClosed = await closeFront(s.page);
        assert.ok(r.settingsClosed, `${name}: closing Settings brings Pasture back ${JSON.stringify(await front(s.page))}`);
        // A reload keeps the Look.
        await s.page.reload();
        await s.page.waitForFunction(() => window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
        await s.page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await s.page.waitForSelector('.wos-look iframe.wos-look-frame', { timeout: 15000 });
        await fr.locator('.sheep').first().waitFor({ timeout: 8000 });
        r.afterReload = (await front(s.page)).look;
        assert.equal(r.afterReload, 'pasture', `${name}: the Look stays after a reload`);
        // Classic first in Settings › Look ends it.
        await s.page.locator('.wos-look-cog').click();
        await s.page.waitForSelector('[data-look-pick="classic"]:visible', { timeout: 8000 });
        await s.page.locator('[data-look-pick="classic"]:visible').click();
        await s.page.waitForFunction(() => !document.querySelector('.wos-look'), null, { timeout: 3000 });
        r.choiceAfterExit = await s.page.evaluate(() => WosLooks.chosen.id);
        assert.equal(r.choiceAfterExit, 'classic');
        r.classicBg = await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
        assert.notEqual(r.classicBg, '#13261a', `${name}: Classic wears the skin's colours again`);
        r.syncWrites = s.log.writes.filter(w => w.includes('wizard-look/look.json')).length;
        assert.ok(r.syncWrites >= 1, `${name}: the pick syncs through look.json`);
        r.onErrors = s.log.errors; await s.context.close();
      }
      // ---- phone, fresh load with the Look already on: a real tap on a sheep, then the browser's Back stays in Wizard ----
      if (VARIANTS[name].phone) {
        const s = await shell(browser, name, { on: true, look: 'pasture' });
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator('.sheep').first().waitFor({ timeout: 8000 }); await nap(1200);
        await fr.locator('.sheep[data-id="qa-r1"] svg').tap({ force: true });
        await s.page.waitForFunction(() => window.WosSkinHost.looksShell.route().thread === 'qa-r1', null, { timeout: 5000 });
        await nap(600);
        const at = s.page.url();
        await s.page.goBack().catch(() => null); await nap(1500);
        r.browserBack = { url: s.page.url() === at, look: await s.page.evaluate(() => document.querySelector('.wos-look')?.dataset.away !== 'true').catch(() => false) };
        assert.deepEqual(r.browserBack, { url: true, look: true }, `${name}: browser Back from a chat a Look opened returns to the Look`);
        await s.context.close();
      }
      // ---- fresh load with the Look on: every way a person closes a chat it opened brings the Look back, every time
      // (phone: Back, Android Back, browser Back, the chat's ‹; desktop and AI apps: Esc, browser Back, the chat's ×) ----
      {
        const s = await shell(browser, name, { on: true, look: 'pasture' });
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator('.sheep').first().waitFor({ timeout: 8000 }); await nap(1200);
        // The synthetic box has no AI signed in, so the first-run Welcome comes back once live data loads (hidden here):
        // close it, or it takes the first Back/Esc as Classic's would.
        await s.page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close(); });
        assert.equal(await s.page.evaluate(() => !!window.WosWelcome?.active), false, `${name}: no Welcome left to take a Back`);
        const ways = VARIANTS[name].phone ? ['back', 'native', 'browser', 'x'] : ['escape', 'browser', 'x'];
        const ids = ['qa-r1', 'qa-r2', 'qa-r3'];
        r.closeWays = {};
        for (const way of (process.env.QA_WAYS ? process.env.QA_WAYS.split(',') : ways)) {
          const got = [];
          for (const id of ids) {
            await fr.locator(`.sheep[data-id="${id}"]`).dispatchEvent('click');
            const open = await s.page.waitForFunction(i => window.WosSkinHost.looksShell.route().thread === i && document.querySelector('.wos-look')?.dataset.away === 'true', id, { timeout: 5000 }).then(() => true, () => false);
            await nap(500);
            const act = await s.page.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + String(a.className || '').slice(0, 40) : ''; });
            if (way === 'back') await s.page.evaluate(() => window.__wos.onBack());
            else if (way === 'native') await s.page.evaluate(() => window.__wosNativeBack());
            else if (way === 'escape') await s.page.keyboard.press('Escape');
            else if (way === 'browser') await s.page.goBack().catch(() => null);
            else {
              const x = s.page.locator('button[aria-label="Close the chat (Esc)"]:visible, .ch-back:visible, button[aria-label^="Back"]:visible, button[aria-label^="Close"]:visible').first();
              await x.click();
            }
            const back = await s.page.waitForFunction(() => document.querySelector('.wos-look') && document.querySelector('.wos-look').dataset.away !== 'true', null, { timeout: 2500 }).then(() => true, () => false);
            const inWizard = /looks\.test/.test(s.page.url());
            const wlog = await s.page.evaluate(() => (window.__wuxLog || window.__backLog || []).slice(-2).join(' ')).catch(() => '');
            got.push(open && back && inWizard ? 'ok' : `fail(act=${act},log=${wlog},open=${open},back=${back},wizard=${inWizard},${JSON.stringify((await front(s.page).catch(() => ({}))).route || {})})`);
            if (!inWizard) break;
            if (!back) { await shot(s.page, `looks-${name}-fail-${way}.png`); await s.page.evaluate(() => { const sh = window.WosSkinHost.looksShell; if (document.querySelector('.wos-look')?.dataset.away === 'true') window.__wux?.closeCurrent?.(); }); await nap(1500); }
          }
          r.closeWays[way] = got;
        }
        assert.ok(Object.values(r.closeWays).every(g => g.every(x => x === 'ok')), `${name}: every close way returns to the Look ${JSON.stringify(r.closeWays)}`);
        r.closeWaysErrors = s.log.errors; await s.context.close();
      }
      // ---- every built-in Look draws at this size, keeps the cog, and opens what it is asked to ----
      for (const id of Object.keys(BUILTIN).filter(pick)) {
        const B = BUILTIN[id], s = await shell(browser, name, { on: true, look: id });
        await s.page.waitForSelector('.wos-look iframe.wos-look-frame', { timeout: 15000 });
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator(B.item).first().waitFor({ timeout: 8000 });
        await nap(900);
        const cog = await lookCog(s.page);
        assert.ok(cog && cog.onTop, `${name} ${id}: the cog is over the Look`);
        await cogSpot(`${name} ${id}`, s.page, cog, r.offCog);
        if (VARIANTS[name].phone) { // the Look's own menu (its app switcher and main action) is the fixed bar at the bottom, clear of Home and Settings
          r[id + 'Menu'] = await fr.locator('body').evaluate((b, sel) => {
            const box = el => { const q = el.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), r: Math.round(q.right), b: Math.round(q.bottom) }; };
            const main = document.querySelector(sel.main), apps = sel.app ? [...document.querySelectorAll(sel.app)].slice(0, 3) : [];
            scrollTo(0, 400); for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = 400;
            return { vw: innerWidth, vh: innerHeight, main: box(main), apps: apps.map(box), fixed: (() => { for (let el = main; el && el !== document.body; el = el.parentElement) if (getComputedStyle(el).position === 'fixed') return 'fixed'; return getComputedStyle(main).position; })() };
          }, { main: B.main || B.write, app: B.menuApps || B.app });
          const m = r[id + 'Menu'], corner = q => q.x < 64 && q.b > m.vh - 64;
          assert.equal(m.fixed, 'fixed', `${name} ${id}: the menu is fixed`);
          for (const q of [m.main, ...m.apps]) assert.ok(q.y >= m.vh * 0.6 && q.b <= m.vh, `${name} ${id}: the menu sits at the bottom, scrolled too ${JSON.stringify(m)}`);
          assert.ok(!corner(m.main), `${name} ${id}: the main action leaves Home its corner ${JSON.stringify(m)}`);
          if (B.app || B.menuApps) assert.ok(m.apps.length > 0, `${name} ${id}: the apps are in the menu`);
          // Home brings the Look back to its main view: scrolled back to the top.
          await s.page.locator('.wos-look-home').click(); await nap(300);
          r[id + 'Home'] = await fr.locator('body').evaluate(() => Math.max(scrollY, ...[...document.querySelectorAll('*')].map(el => el.scrollTop)));
          assert.equal(r[id + 'Home'], 0, `${name} ${id}: Home scrolls the Look back to the top`);
          // Nothing of the Look sits under the cog at the top right (wizard-ux issue 3174): no words, no control.
          const fTop = await s.page.evaluate(() => document.querySelector('.wos-look-frame').getBoundingClientRect().top);
          r[id + 'UnderCog'] = await fr.locator('body').evaluate((b, c) => {
            const over = q => q.width > 0 && q.height > 0 && q.right > c.x && q.left < c.x + c.w && q.bottom > c.y && q.top < c.y + c.h, hit = [];
            const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) { if (!n.textContent.trim() || getComputedStyle(n.parentElement).visibility === 'hidden') continue; const g = document.createRange(); g.selectNodeContents(n); if ([...g.getClientRects()].some(over)) hit.push(n.textContent.trim().slice(0, 24)); }
            const backdrop = q => q.width * q.height > innerWidth * innerHeight / 2; // (a scene drawn behind everything, e.g. RPG Party's world)
            for (const el of document.querySelectorAll('button, a, input, img, svg, canvas, [role=button]')) { const q = el.getBoundingClientRect(); if (el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && over(q) && !backdrop(q)) hit.push('<' + el.tagName.toLowerCase() + '>'); }
            return hit;
          }, { ...cog, y: cog.y - fTop }); // (the cog in the frame's own pixels)
          assert.deepEqual(r[id + 'UnderCog'], [], `${name} ${id}: nothing of the Look is under the top right cog`);
          // A phone's status bar (wizard-ux issue 3174): with a 32 px top inset (the Android app's --nat-t; iOS gives the
          // same through env(safe-area-inset-top)) the Look's frame and the cog both start below it, and the strip above
          // is the Look's own background, never its content.
          await s.page.evaluate(() => document.documentElement.style.setProperty('--nat-t', '32px'));
          await nap(1600); await shot(s.page, `looks-${name}-${id}-status-bar.png`); // (the cog follows Classic's gear on its next beat)
          r[id + 'StatusBar'] = await s.page.evaluate(async () => {
            const html = document.documentElement;
            const f = document.querySelector('.wos-look-frame').getBoundingClientRect(), c = document.querySelector('.wos-look-cog').getBoundingClientRect(), hit = document.elementFromPoint(200, 12);
            const out = { frameTop: Math.round(f.top), frameBottom: Math.round(f.bottom), vh: innerHeight, cogTop: Math.round(c.top), strip: hit?.className || hit?.tagName || '' };
            html.style.removeProperty('--nat-t'); await new Promise(res => setTimeout(res, 1600));
            out.frameTopAfter = Math.round(document.querySelector('.wos-look-frame').getBoundingClientRect().top); out.cogTopAfter = Math.round(document.querySelector('.wos-look-cog').getBoundingClientRect().top);
            return out;
          });
          { const t = r[id + 'StatusBar']; assert.ok(t.frameTop === 32 && t.frameBottom === t.vh && t.cogTop >= 32 && t.strip === 'wos-look' && t.frameTopAfter === 0 && t.cogTopAfter < 32, `${name} ${id}: the Look and its cog start below the status bar ${JSON.stringify(t)}`); }
        }
        r[id + 'Fits'] = await s.page.frameLocator('.wos-look-frame').locator('body').evaluate(b => ({ w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }));
        assert.ok(r[id + 'Fits'].sw <= r[id + 'Fits'].w + 1, `${name} ${id}: no sideways scroll ${JSON.stringify(r[id + 'Fits'])}`);
        await shot(s.page, `looks-${name}-${id}.png`);
        if (B.groups) { // issue 3096: one item per chat, each in its state's group; a real tap opens exactly that chat
          r[id] = { items: await fr.locator(B.item).count() };
          assert.equal(r[id].items, ROWS.length, `${name} ${id}: one item per chat`);
          for (const [g, sel] of Object.entries(B.groups)) r[id][g] = await fr.locator(`${sel} ${B.item}`).evaluateAll(n => n.map(x => x.dataset.id));
          assert.deepEqual([r[id].needs, r[id].working, r[id].done], [['qa-n1'], ['qa-w1', 'qa-w2'], ['qa-r1', 'qa-r2', 'qa-r3']], `${name} ${id}: chats sit in Needs you / Working / Done`);
          // A keyboard user's focus survives a chat update: another chat changing, and the focused chat moving group.
          r[id].focus = await fr.locator('body').evaluate(async (b, sel) => {
            const L = window.WizardLook, rows = await L.chats.list(), push = data => window.dispatchEvent(new MessageEvent('message', { source: window.parent, data: { api: L.api, event: 'chats', data } }));
            const on = () => document.activeElement?.dataset?.id || '';
            document.querySelector(`${sel}[data-id="qa-w1"]`).focus({ preventScroll: true }); const start = on();
            push(rows.map(x => x.id === 'qa-w2' ? { ...x, title: x.title + ' (2)' } : x)); await new Promise(f => setTimeout(f, 50)); const other = on();
            push(rows.map(x => x.id === 'qa-w1' ? { ...x, status: 'needs-you' } : x)); await new Promise(f => setTimeout(f, 50)); const moved = on();
            push(rows); await new Promise(f => setTimeout(f, 50)); document.activeElement?.blur();
            return { start, other, moved };
          }, B.item);
          assert.deepEqual(r[id].focus, { start: 'qa-w1', other: 'qa-w1', moved: 'qa-w1' }, `${name} ${id}: the focused chat keeps focus through updates`);
          await fr.locator(`${B.item}[data-id="qa-r2"]`).click();
          r[id].thread = await s.page.waitForFunction(() => window.WosSkinHost.looksShell.route().thread === 'qa-r2' && document.querySelector('.wos-look')?.dataset.away === 'true', null, { timeout: 6000 }).then(() => true, () => false);
          assert.ok(r[id].thread, `${name} ${id}: tapping a chat puts exactly that thread in front ${JSON.stringify(await front(s.page))}`);
          r[id].threadBg = await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
          assert.equal(r[id].threadBg, B.bg, `${name} ${id}: the thread wears the Look's colours`);
          await shot(s.page, `looks-${name}-${id}-thread.png`);
          r[id].threadClosed = await closeFront(s.page);
          assert.ok(r[id].threadClosed, `${name} ${id}: closing the thread brings the Look back ${JSON.stringify(await front(s.page))}`);
          // The closing thread slides out for a moment; the cog must be on top once it has gone (up to 4.5 s on a busy machine).
          let cogBack = null;
          for (let t = 0; t < 30 && !cogBack?.onTop; t++) { cogBack = await lookCog(s.page); if (!cogBack?.onTop) await nap(150); }
          assert.ok(cogBack?.onTop, `${name} ${id}: the cog is back over the Look ${JSON.stringify(cogBack)}`);
          if (B.write) { // Simple's one writing box opens Wizard's own composer, which stays until it is closed
            await fr.locator(B.write).click();
            const composing = () => document.querySelector('.wos-look')?.dataset.away === 'true' && window.WosSkinHost.looksShell.route().thread === '__new__';
            r[id].compose = await s.page.waitForFunction(composing, null, { timeout: 6000 }).then(() => true, () => false);
            await nap(3500); r[id].composeStays = await s.page.evaluate(composing);
            assert.ok(r[id].compose && r[id].composeStays, `${name} ${id}: the writing box opens the composer and it stays ${JSON.stringify(await front(s.page))}`);
            await shot(s.page, `looks-${name}-${id}-compose.png`);
            r[id].composeClosed = await closeFront(s.page);
            assert.ok(r[id].composeClosed, `${name} ${id}: closing the composer brings the Look back ${JSON.stringify(await front(s.page))}`);
          }
        }
        if (B.app) {
          if (id === 'office') { r.desks = await fr.locator('.desk').count(); assert.equal(r.desks, ROWS.length); }
          await fr.locator(B.app).first().waitFor({ timeout: 5000 });
          r[id + 'Icons'] = await fr.locator(`${B.app} img`).evaluateAll(n => n.map(i => ({ src: (i.getAttribute('src') || '').slice(0, 30), ok: i.complete && i.naturalWidth > 0 })));
          assert.ok(r[id + 'Icons'].some(i => i.ok) && r[id + 'Icons'].every(i => !i.src || i.ok), `${name} ${id}: apps show real icon images (never markup) ${JSON.stringify(r[id + 'Icons'])}`);
          // An app opens that app; closing it brings the Look back.
          const door = fr.locator(`${B.app}:not([data-app="wizard"])`).first(), app = await door.getAttribute('data-app');
          await door.dispatchEvent('click');
          r.appOpen = await s.page.waitForFunction(a => { const x = window.WosSkinHost.looksShell.route(); return (x.app === a || x.panelApp === a) && document.querySelector('.wos-look')?.dataset.away === 'true'; }, app, { timeout: 6000 }).then(() => true, () => false);
          await nap(3500); // still in front after the Look's grace time
          r.appStays = await s.page.evaluate(a => { const x = window.WosSkinHost.looksShell.route(); return (x.app === a || x.panelApp === a) && document.querySelector('.wos-look')?.dataset.away === 'true'; }, app);
          assert.ok(r.appStays, `${name} ${id}: the app (${app}) stays in front until it is closed`);
          assert.ok(r.appOpen, `${name} ${id}: the tapped app (${app}) is in front`);
          r.appBg = await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
          assert.equal(r.appBg, B.bg, `${name} ${id}: the app wears the Look's colours`);
          // try-wizard issue 450: the Look brings its own chats and apps, so the app is alone: no other window (the chats
          // window the desk already had, another app) on screen beside it, no Classic chat list.
          r.appAlone = await s.page.evaluate(() => { const vis = n => { const b = n.getBoundingClientRect(); if (b.width < 20 || b.height < 20 || n.classList.contains('gone')) return false; const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!at && n.contains(at); };
            return { wins: [...document.querySelectorAll('.win')].filter(vis).length, lists: [...document.querySelectorAll('.ch-list .ch-row, .aad-side .ch-row')].filter(vis).length }; });
          assert.ok(r.appAlone.wins <= 1 && r.appAlone.lists === 0, `${name} ${id}: the app is alone ${JSON.stringify(r.appAlone)}`);
          await shot(s.page, `looks-${name}-${id}-app.png`);
          r.appClosed = await closeFront(s.page);
          assert.ok(r.appClosed, `${name} ${id}: closing the app brings the Look back ${JSON.stringify(await front(s.page))}`);
          // Phone: every app (door, stall, console), closed with Android Back and with the Home tab, lands on the Look (never bare Home).
          // Desktop: Esc, browser Back and the window's own × / hide, and the Home tab where the phone's bar shows (900 px).
          const homeTab = await s.page.locator('.sec-tile[data-sec="home"]:visible').count();
          {
            const apps = (await fr.locator(`${B.app}:not([data-app="wizard"])`).evaluateAll(n => n.map(d => d.dataset.app))).slice(0, 4);
            r.doorWays = {};
            for (const way of VARIANTS[name].phone ? ['native', 'home'] : [...(homeTab ? ['home'] : []), ...DESK_WAYS]) for (const a of apps) {
              await nap(400);
              await fr.locator(`${B.app}[data-app="${a}"]`).dispatchEvent('click');
              const open = await s.page.waitForFunction(() => document.querySelector('.wos-look')?.dataset.away === 'true', null, { timeout: 4000 }).then(() => true, () => false);
              await nap(1200);
              if (way === 'native') await s.page.evaluate(() => window.__wosNativeBack());
              else if (way !== 'home') await deskClose(s.page, way);
              else await s.page.locator('.sec-tile[data-sec="home"]:visible').first().click();
              const back = await s.page.waitForFunction(() => document.querySelector('.wos-look') && document.querySelector('.wos-look').dataset.away !== 'true', null, { timeout: 2500 }).then(() => true, () => false);
              r.doorWays[way + ':' + a] = open && back ? 'ok' : `fail(open=${open},back=${back},${JSON.stringify((await front(s.page)).route)})`;
              if (!back) { await shot(s.page, `looks-${name}-${id}-fail-door-${way}-${a}.png`); await s.page.evaluate(() => window.__wos?.onBack ? window.__wos.onBack() : window.__wux?.escStep?.()); await nap(1000); }
            }
            assert.ok(Object.values(r.doorWays).every(x => x === 'ok'), `${name} ${id}: every app closes back to the Look ${JSON.stringify(r.doorWays)}`);
          }
        }
        await s.context.close();
      }
      // ---- issue 3127: a chat opened from a Look wears its look.json `windows` style and sits where it says, the Look
      // visible and alive around it; closing it gives the whole window back to the Look ----
      for (const [id, want] of Object.entries(WINDOWED).filter(([id]) => pick(id))) {
        const s = await shell(browser, name, { on: true, look: id });
        const fr = s.page.frameLocator('.wos-look-frame'), B = BUILTIN[id];
        await fr.locator(B.item).first().waitFor({ timeout: 8000 }); await nap(900);
        await s.page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close(); });
        await fr.locator(`${B.item}[data-id="qa-r1"]`).dispatchEvent('click');
        await s.page.waitForFunction(() => window.WosSkinHost.looksShell.route().thread === 'qa-r1' && document.querySelector('.wos-look')?.dataset.away === 'true', null, { timeout: 6000 });
        await nap(700);
        // A side panel keeps the wide desktop (1100 px) and room for the Look beside it: below 1400 px it is a card.
        const place = VARIANTS[name].phone ? want.phone : VARIANTS[name].w < 1400 && /^side/.test(want.desktop) ? 'center-card' : want.desktop;
        const w = await s.page.evaluate(() => {
          // The real window is <html>'s: while placed, the shell's innerWidth / innerHeight are the placed window's.
          const b = document.body.getBoundingClientRect(), f = document.querySelector('.wos-look-frame'), fs = getComputedStyle(f), VW = document.documentElement.clientWidth, VH = document.documentElement.clientHeight;
          const head = [...document.querySelectorAll('.ch-head, .aad-ctop')].find(n => n.getClientRects().length), hs = head && getComputedStyle(head);
          const own = [...document.querySelectorAll('.msg.u .bub')].find(n => n.getClientRects().length);
          // A spot of the Look around the window: the frame is what is there.
          const out = [[4, VH - 4], [VW - 4, VH / 2], [VW / 2, 4]].find(([x, y]) => x < b.left || x > b.right || y < b.top || y > b.bottom);
          // Nothing of the shell spills out of the placed window (its panes are laid out for the window it is in).
          const spill = [...document.body.querySelectorAll('*')].filter(n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > b.right + 2 || r.left < b.left - 2) && getComputedStyle(n).visibility !== 'hidden' && !n.closest('[hidden], .wos-look-notice'); }).length;
          return { place: document.documentElement.dataset.lookPlace || 'full', body: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }, vw: VW, vh: VH, spill, sized: innerWidth === Math.round(b.width) || innerWidth === document.body.clientWidth,
            lookShows: out ? document.elementFromPoint(out[0], out[1]) === f && fs.visibility === 'visible' : null,
            head: hs ? { bg: hs.backgroundColor, line: hs.borderBottomWidth } : null, own: own ? getComputedStyle(own).backgroundColor : '', font: getComputedStyle(document.body).fontFamily,
            // try-wizard issue 450: Classic's chat list rows and app switcher entries still on screen, and how much of the
            // window the chat has (the chats window's thread pane, or the AI apps main area).
            ...(() => { const seen = q => [...document.querySelectorAll(q)].filter(n => { const r = n.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(n).visibility !== 'hidden'; }).length;
              const dc = [...document.querySelectorAll('.dchats')].find(n => n.getClientRects().length), pm = dc?.querySelector('.pane-main'), top = [...document.querySelectorAll('.aad-ctop')].find(n => n.getClientRects().length);
              return { lists: seen('.ch-list .ch-row, .aad-side .ch-row, .aad-side [data-sid]'), switcher: seen('#wsList .ws, .aad-vt > :is(.aad-vth, .aad-vone, .aad-vtl, .aad-vtf), .sec-side .sec-tile:not([data-sec="home"])'),
                fill: dc && pm ? +(pm.getBoundingClientRect().width / dc.getBoundingClientRect().width).toFixed(2) : top ? +(top.getBoundingClientRect().width / b.width).toFixed(2) : null }; })() };
        });
        r['windows-' + id] = w;
        await shot(s.page, `looks-${name}-windows-${id}.png`);
        assert.equal(w.place, place, `${name} ${id}: the chat sits where the Look says ${JSON.stringify(w)}`);
        if (place === 'full') assert.ok(w.body.w >= w.vw - 1 && w.body.h >= w.vh - 1, `${name} ${id}: full fills the window`);
        else {
          assert.ok(w.body.w < w.vw - 20 || w.body.y > 40, `${name} ${id}: the window is a ${place}, not the whole screen ${JSON.stringify(w.body)}`);
          assert.ok(w.body.x >= 0 && w.body.y >= 0 && w.body.x + w.body.w <= w.vw + 1 && w.body.y + w.body.h <= w.vh + 1, `${name} ${id}: the window fits on screen ${JSON.stringify(w)}`);
          assert.equal(w.lookShows, true, `${name} ${id}: the Look is visible around the window`);
          assert.equal(w.sized, true, `${name} ${id}: the shell lays out for the placed window ${JSON.stringify(w)}`);
          if (place === 'side-right') assert.ok(w.body.x > 200 && w.body.x + w.body.w > w.vw - 24, `${name} ${id}: side-right is on the right, the Look beside it ${JSON.stringify(w.body)}`);
          if (place === 'side-left') assert.ok(w.body.x < 40 && w.body.x + w.body.w < w.vw - 200, `${name} ${id}: side-left is on the left, the Look beside it ${JSON.stringify(w.body)}`);
          if (place === 'sheet') assert.ok(w.body.y > w.vh / 6 && w.body.y + w.body.h >= w.vh - 1, `${name} ${id}: a sheet rises from the bottom`);
        }
        assert.equal(w.own, want.own, `${name} ${id}: the owner's bubble wears the Look's colour`);
        if (want.bar === 'banner') assert.equal(w.head?.bg, want.accent, `${name} ${id}: the title bar is the Look's banner`);
        if (want.bar === 'tab') assert.equal(w.head?.line, '3px', `${name} ${id}: the title bar has the Look's tab line`);
        assert.match(w.font, want.font, `${name} ${id}: the window wears the Look's type`);
        // try-wizard issue 450: one chat list and one app switcher. Every built-in Look draws the chats, so the chat it
        // opened is alone (no Classic list beside it, the chat in its room); Pasture has no app switcher of its own, so
        // Classic's stays; the others bring their own, so Classic's is gone.
        assert.equal(w.lists, 0, `${name} ${id}: no Classic chat list beside the chat ${JSON.stringify(w)}`);
        if (w.fill !== null && !VARIANTS[name].phone) assert.ok(w.fill >= 0.9, `${name} ${id}: the chat takes the list's room ${JSON.stringify(w)}`);
        if (want.ownApps) assert.equal(w.switcher, 0, `${name} ${id}: no Classic app switcher beside the Look's own ${JSON.stringify(w)}`);
        else assert.ok(w.switcher > 0, `${name} ${id}: the Look has no app switcher, so Classic's stays ${JSON.stringify(w)}`);
        // The Look stays alive around a placed window: tapping another chat opens that one, still placed.
        if (place !== 'full' && !VARIANTS[name].phone) {
          await fr.locator(`${B.item}[data-id="qa-r2"]`).dispatchEvent('click');
          r['windows-' + id].next = await s.page.waitForFunction(p => window.WosSkinHost.looksShell.route().thread === 'qa-r2' && document.documentElement.dataset.lookPlace === p, place, { timeout: 6000 }).then(() => true, () => false);
          assert.ok(r['windows-' + id].next, `${name} ${id}: another chat tapped in the Look opens in the window`);
        }
        assert.ok(await closeFront(s.page), `${name} ${id}: closing the window brings the Look back ${JSON.stringify(await front(s.page))}`);
        // Settings (the cog) and the composer open inside the placed window, wholly on it, and close back to the Look.
        const inside = sel => s.page.evaluate(q => { const b = document.body.getBoundingClientRect(); const n = [...document.querySelectorAll(q)].find(x => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden' && !x.closest('[hidden]')); if (!n) return 'none'; const r = n.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 ? 'in' : `out ${JSON.stringify([r.left, r.right, b.left, b.right])}`; }, sel);
        for (let t = 0; t < 30 && !(await lookCog(s.page))?.onTop; t++) await nap(150);
        await s.page.locator('.wos-look-cog').click();
        await s.page.waitForFunction(() => window.WosSkinHost.looksShell.settingsOpen() && [...document.querySelectorAll('.st-page-head h3')].some(h => h.getClientRects().length && h.textContent === 'Look'), null, { timeout: 6000 });
        await nap(700);
        r['windows-' + id].settings = await inside('.st-page-head');
        await shot(s.page, `looks-${name}-windows-${id}-settings.png`);
        assert.equal(r['windows-' + id].settings, 'in', `${name} ${id}: Settings opens wholly inside the window`);
        assert.ok(await closeFront(s.page), `${name} ${id}: closing Settings brings the Look back ${JSON.stringify(await front(s.page))}`);
        if (want.compose) {
          await nap(400);
          await fr.locator(want.compose).click();
          await s.page.waitForFunction(() => document.querySelector('.wos-look')?.dataset.away === 'true' && window.WosSkinHost.looksShell.route().thread === '__new__', null, { timeout: 6000 });
          await nap(700);
          r['windows-' + id].compose = await inside('textarea');
          await shot(s.page, `looks-${name}-windows-${id}-compose.png`);
          assert.equal(r['windows-' + id].compose, 'in', `${name} ${id}: the composer opens wholly inside the window`);
          assert.ok(await closeFront(s.page), `${name} ${id}: closing the composer brings the Look back ${JSON.stringify(await front(s.page))}`);
        }
        await nap(600); // past the window's grow (300 ms)
        r['windows-' + id].after = await s.page.evaluate(() => { const b = document.body.getBoundingClientRect(); return { place: document.documentElement.dataset.lookPlace || '', w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, pos: getComputedStyle(document.body).position }; });
        const a = r['windows-' + id].after;
        assert.ok(a.place === '' && a.w >= a.vw - 1 && a.h >= a.vh - 1 && a.pos !== 'fixed', `${name} ${id}: closed, the shell is its whole self under the Look again ${JSON.stringify(a)}`);
        r['windows-' + id].errors = s.log.errors; await s.context.close();
      }
      // ---- the owner's Look waits for Turn on; Office; a broken Look; ?look=classic ----
      {
        const s = await shell(browser, name, { on: true, look: 'garden' });
        await nap(1200);
        assert.equal(await s.page.locator('.wos-look').count(), 0, `${name}: an owner's Look does not run before Turn on`);
        await openLook(s.page);
        await s.page.waitForSelector('[data-look-consent-go="garden"]', { timeout: 8000 });
        r.consentText = await s.page.locator('[data-look-consent="garden"]:visible').innerText();
        assert.match(r.consentText, /Can read your chats/);
        await shot(s.page, `looks-${name}-consent.png`);
        await s.page.locator('[data-look-consent-go="garden"]:visible').click();
        await s.page.frameLocator('.wos-look-frame').locator('li').first().waitFor({ timeout: 6000 });
        r.garden = await s.page.frameLocator('.wos-look-frame').locator('li').count();
        assert.equal(r.garden, ROWS.length);
        await s.context.close();
      }
      {
        const s = await shell(browser, name, { on: true, look: 'broken', consent: { broken: 'sha256-broken-1' } });
        await s.page.waitForSelector('.wos-look-frame', { timeout: 6000 });
        await s.page.waitForFunction(() => !document.querySelector('.wos-look'), null, { timeout: 8000 });
        r.brokenNotice = await s.page.locator('.wos-look-notice').innerText();
        assert.match(r.brokenNotice, /Broken did not start/);
        assert.equal(await s.page.evaluate(() => WosLooks.chosen.id), 'broken', 'the choice is kept');
        await shot(s.page, `looks-${name}-broken.png`);
        await s.context.close();
      }
      {
        const s = await shell(browser, name, { on: true, look: 'pasture', query: 'look=classic' });
        await nap(2500);
        assert.equal(await s.page.locator('.wos-look').count(), 0, `${name}: ?look=classic shows Classic`);
        await s.context.close();
      }
    }
    console.log(JSON.stringify(report, null, 1));
    console.log(`PASS ${report.length} windows`);
  } catch (e) { console.log(JSON.stringify(report, null, 1)); console.error('FAIL', e.stack || e.message); process.exitCode = 1; }
  finally { await browser.close(); }
})();
