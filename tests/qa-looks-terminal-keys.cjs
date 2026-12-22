'use strict';
// Terminal Look (wizard-ux issue 3206, switch wizard/looks) in the real phone and desktop shells on a synthetic box:
//  1. `apps --open` lists the apps with a window now and `apps --all` the other installed ones, alphabetical, none
//     twice, `no apps open.` when none is; opening and closing apps updates both blocks (apps.watch).
//  2. With the Look's frame holding the keyboard (desktop, Classic and AI apps, wide and narrow): ⌥N puts the composer
//     in front, the Settings key opens Settings, ⌥↓ walks the Ready list, ⌥1 opens the first waiting chat, a plain
//     letter changes nothing in the shell; holding ⌥ shows keycaps on the Look's Home and Settings and numbers on the
//     waiting chats; ↓ / Enter walk and open Terminal's own lines.
// QA_WEB=<dir>/web serves another build, QA_OUT=<dir> keeps screenshots, QA_CASES=phone,desktop,apps,narrow picks windows.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://looks.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const LOOK_CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; sandbox allow-scripts";
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'reply text', ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + s.id, wizard_assigned_at: iso(s.at) } : {}) });
const ROWS = [
  { id: 'qa-w1', title: 'Drafting the newsletter', status: 'running', at: now - 3 * 6e4 },
  { id: 'qa-n1', title: 'Pick a launch date', at: now - 30 * 6e4, attention: { state: 'needs_you', ask: 'Which day?' } },
  { id: 'qa-n2', title: 'Approve the invoice', at: now - 40 * 6e4, attention: { state: 'needs_you', ask: 'OK?' } },
  { id: 'qa-r1', title: 'Weekend plans', at: now - 60 * 6e4 },
  { id: 'qa-r2', title: 'Press notes', at: now - 2 * 36e5 },
].map(shape);
// Ten installed apps; the test opens three of them.
const APPS = ['atlas', 'beacon', 'canvas', 'drift', 'ember', 'falcon', 'grove', 'harbor', 'iris', 'juniper'];
const OPEN3 = ['grove', 'beacon', 'iris'];
// Two alerts in Ready (the Notifications app): ⌥↓ from a Look must reach both, as on Classic.
const sec = Math.floor(now / 1000);
const NOTES = [
  { id: 'qa-backup', title: 'Backup finished', message: 'The nightly backup finished.', time: sec - 600, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-disk', title: 'Disk almost full', message: 'The disk is 92% full.', time: sec - 1200, source: 'agent', priority: 4, read: false, archived: false },
];
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const VARIANTS = { phone: { w: 412, h: 860, phone: true }, desktop: { w: 1440, h: 900 }, apps: { w: 1440, h: 900, view: 'ai-apps' }, narrow: { w: 900, h: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,apps,narrow').split(',');
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';

async function shell(browser, name, classic = false) {
  const v = VARIANTS[name], phone = !!v.phone;
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ phone, view, apps, classic }) => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': view, 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/looks': true, 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
    if (!classic) localStorage.setItem('wos.look.v1', JSON.stringify({ id: 'terminal', at: 1, options: {} }));
    localStorage.setItem('wux.apps.v1', JSON.stringify([{ id: 'notifications', name: 'Notifications', url: '/notifications/', source: 'apps.json', kind: 'wizard' }, ...apps.map(i => ({ id: i, name: i[0].toUpperCase() + i.slice(1), url: `/${i}/`, source: 'apps.json', kind: 'wizard' }))]));
  }, { phone, view: v.view || 'classic', apps: APPS, classic });
  const log = { errors: [] };
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ json: { version: 'v1' } });
      return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      let rel; try { rel = decodeURIComponent(p.slice(prefix.length) || 'index.html'); } catch (_) { return r.fulfill({ status: 404, body: 'none' }); }
      const abs = path.resolve(web, rel);
      if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'none' });
      const headers = p.startsWith(prefix + 'looks/') ? { 'content-security-policy': LOOK_CSP } : {};
      return r.fulfill({ body: fs.readFileSync(abs), contentType: type(abs), headers });
    }
    const app = /^\/([a-z]+)\/$/.exec(p);
    if (app && APPS.includes(app[1])) return r.fulfill({ body: `<!doctype html><meta charset="utf-8"><title>${app[1]}</title><h1>${app[1]}</h1>`, contentType: 'text/html' });
    if (p === '/wizard/v1/looks') return r.fulfill({ json: { looks: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, ...APPS.map(i => ({ id: i, name: i[0].toUpperCase() + i.slice(1), url: `/${i}/`, source: 'apps.json' }))] } });
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.length, needs: 0 } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { let sid = ''; try { sid = decodeURIComponent(m[1]); } catch (_) {} const s = ROWS.find(x => x.id === sid); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask for ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const page = await context.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.waitForFunction(() => window.WizLive?.ok, null, { timeout: 15000 }).catch(() => {});
  if (classic) { await nap(4000); return { context, page, log, phone, frame: () => null }; }
  await page.waitForFunction(() => document.querySelector('.wos-look-frame') && window.WosLooks?.active === 'terminal', null, { timeout: 15000 });
  const frame = () => page.frames().find(f => /looks\/terminal\//.test(f.url()));
  await page.waitForFunction(() => !!document.querySelector('.wos-look-frame'), null, { timeout: 10000 });
  for (let i = 0; i < 50 && !(frame() && await frame().locator('.ln').count().catch(() => 0)); i++) await nap(200);
  return { context, page, log, phone, frame };
}
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };
const blocks = fr => fr.evaluate(() => ({
  open: [...document.querySelectorAll('#apps-open button[data-app]')].map(b => b.dataset.app),
  all: [...document.querySelectorAll('#apps button[data-app]')].map(b => b.dataset.app),
  none: document.querySelector('#apps-open .none')?.textContent || '',
  cmds: [...document.querySelectorAll('#appsbox .cmd')].map(p => p.textContent.replace(/\s+/g, ' ').trim()),
}));
const sorted = a => [...a].sort();
const route = page => page.evaluate(() => ({ ...window.WosSkinHost.looksShell.route(), away: document.querySelector('.wos-look')?.dataset.away === 'true', st: window.WosSkinHost.looksShell.settingsOpen() }));
// Close what is in front the way a person does (as tests/qa-looks.cjs closeFront): phone Back; desktop Esc, then the
// window's × when Esc has nothing left to step back (AI apps rests on its empty composer).
async function backToLook(page) {
  const back = t => page.waitForFunction(() => document.querySelector('.wos-look') && document.querySelector('.wos-look').dataset.away !== 'true', null, { timeout: t }).then(() => true, () => false);
  for (let i = 0; i < 4; i++) {
    if (await back(50)) return true;
    if (await page.evaluate(() => !!window.__wos)) await page.evaluate(() => window.__wos.onBack());
    else if (i < 2) await page.keyboard.press('Escape');
    else { const x = page.locator('button[aria-label^="Close"]:visible').first(); if (await x.count()) await x.click(); else await page.evaluate(() => window.__wux.closeCurrent()); }
    if (await back(2000)) return true;
  }
  return back(50);
}
async function focusLook(page, fr) {
  await page.evaluate(() => document.querySelector('.wos-look-frame').focus());
  await fr.evaluate(() => { document.getElementById('count').tabIndex = -1; document.getElementById('count').focus(); });
  await nap(150);
  assert.ok(await page.evaluate(() => document.activeElement === document.querySelector('.wos-look-frame')), 'the Look frame has the keyboard');
}

async function run(browser, name) {
  const s = await shell(browser, name), { page } = s, desk = !s.phone, aiApps = VARIANTS[name].view === 'ai-apps';
  const fr = s.frame(); assert.ok(fr, `${name}: Terminal is mounted`);
  const r = {};
  // 1. Nothing open yet: every app under --all, `no apps open.` under --open.
  let b = await blocks(fr);
  assert.deepEqual(b.cmds.map(c => c.replace(/^.*\$ ?/, '').replace(/^wizard@home:~\s*/, '')).map(c => c.trim()).filter(Boolean).length, 2, `${name}: two app commands ${JSON.stringify(b.cmds)}`);
  assert.ok(b.cmds[0].endsWith('apps --open') && b.cmds[1].endsWith('apps --all'), `${name}: apps --open then apps --all ${JSON.stringify(b.cmds)}`);
  assert.equal(b.none, 'no apps open.', `${name}: empty open block says so ${JSON.stringify(b)}`);
  for (const a of APPS) assert.ok(b.all.includes(a), `${name}: ${a} listed under --all ${JSON.stringify(b.all)}`);
  assert.deepEqual(b.all.filter(x => APPS.includes(x)), APPS.filter(x => b.all.includes(x)), `${name}: --all alphabetical`);
  await shot(page, `${name}-0-none-open.png`);
  // Open three apps the way a person does (tap the bracket), each time coming back to the Look (phone Back, desktop Esc).
  for (const id of OPEN3) {
    await fr.locator(`#appsbox button[data-app="${id}"]`).click(); await nap(900);
    const at = await route(page);
    assert.ok(at.away && (at.app === id || at.panelApp === id), `${name}: tapping [${id}] opens it ${JSON.stringify(at)}`);
    assert.ok(await backToLook(page), `${name}: back to the Look after opening ${id}`);
  }
  await nap(900);
  b = await blocks(fr);
  r.afterOpen = b;
  // What the shell itself has open (the phone keeps one desk per app it still holds) is exactly the --open block.
  const shellOpen = sorted((await page.evaluate(() => window.WosSkinHost.looksShell.openApps())).filter(x => APPS.includes(x)));
  r.shellOpen = shellOpen;
  assert.deepEqual(b.open, shellOpen, `${name}: --open is the shell's own open apps, alphabetical ${JSON.stringify([b, shellOpen])}`);
  if (desk) assert.deepEqual(b.open, sorted(OPEN3), `${name}: the three open apps under --open ${JSON.stringify(b)}`);
  else assert.ok(b.open.length >= 2, `${name}: open apps listed ${JSON.stringify(b)}`);
  assert.ok(b.open.every(a => !b.all.includes(a)), `${name}: no open app repeated under --all ${JSON.stringify(b)}`);
  assert.deepEqual(sorted([...b.open, ...b.all.filter(x => APPS.includes(x))]), APPS, `${name}: every app exactly once`);
  assert.equal(new Set([...b.open, ...b.all]).size, b.open.length + b.all.length, `${name}: no app twice`);
  assert.equal(b.none, '', `${name}: no empty line once apps are open`);
  await shot(page, `${name}-1-three-open.png`);
  if (!desk) { await s.context.close(); assert.deepEqual(s.log.errors, [], `${name}: no page errors`); return r; }

  // 2. Keys, with the Look's frame holding the keyboard.
  await focusLook(page, fr);
  // ⌥ held: keycaps on Home and Settings, numbers on the waiting chats.
  await page.keyboard.down('Alt'); await nap(600);
  r.caps = await page.evaluate(() => ({ on: document.querySelector('.wos-look')?.dataset.keys === 'true', cog: document.querySelector('.wos-look-cog')?.dataset.key || '', home: document.querySelector('.wos-look-home')?.dataset.key || '' }));
  r.nums = await fr.evaluate(() => ({ on: document.body.dataset.keys === 'true', keys: [...document.querySelectorAll('#l-wait .ln')].map(b => b.dataset.key || '') }));
  await shot(page, `${name}-2-alt-held.png`);
  await page.keyboard.up('Alt'); await nap(200);
  assert.ok(r.caps.on && r.caps.cog === (aiApps ? 'S' : ',') && r.caps.home === (aiApps ? 'H' : '`'), `${name}: ⌥ held shows the Settings and Home keys ${JSON.stringify(r.caps)}`);
  assert.ok(r.nums.on && r.nums.keys.join(',') === '1,2', `${name}: waiting chats numbered ${JSON.stringify(r.nums)}`);
  assert.equal(await page.evaluate(() => document.querySelector('.wos-look')?.dataset.keys || ''), '', `${name}: keycaps go when ⌥ is let go`);
  // A plain letter stays with the Look.
  const r0 = await route(page);
  await page.keyboard.press('n'); await nap(500);
  const r1 = await route(page);
  assert.ok(!r1.away && !r1.st && r1.thread === r0.thread && r1.app === r0.app, `${name}: a plain letter does nothing in the shell ${JSON.stringify([r0, r1])}`);
  // ⌥N: the composer in front.
  r.preN = await route(page);
  await page.keyboard.press('Alt+KeyN'); await nap(900);
  r.altN = await route(page);
  r.altNField = await page.evaluate(() => { const a = document.activeElement; return !!a && /TEXTAREA|INPUT/.test(a.tagName) && !a.closest('.wos-look'); });
  await shot(page, `${name}-3-alt-n.png`);
  assert.ok(r.altN.away && (r.altN.thread === '__new__' || r.altNField), `${name}: ⌥N puts the composer in front of the Look ${JSON.stringify(r.altN)}`);
  assert.ok(await backToLook(page), `${name}: Esc brings the Look back after ⌥N ${JSON.stringify([r.preN, r.altN, await route(page), await page.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + a.className + ':' + (a.value || '') : ''; })])}`);
  // Settings key.
  await focusLook(page, fr);
  r.preSettings = await route(page);
  await page.keyboard.press(aiApps ? 'Alt+KeyS' : 'Alt+Comma'); await nap(900);
  r.settings = await route(page);
  r.settingsFocus = await page.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + a.className : ''; });
  await shot(page, `${name}-4-settings.png`);
  assert.ok(r.settings.st && r.settings.away, `${name}: the Settings key opens Settings over the Look ${JSON.stringify(r.settings)}`);
  assert.ok(await backToLook(page), `${name}: Esc closes Settings and the Look comes back ${r.settingsFocus} ${JSON.stringify([r.preSettings, r.settings, await route(page)])}`);
  // ⌥K: Classic's chat search, with the list it lives in on screen (the Look owns a chat list of its own, but a key asks
  // for Classic's: rethink of the second receipt). Classic desktop has no ⌥K; ⌥O opens its apps palette there.
  await focusLook(page, fr);
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.keyboard.press(aiApps ? 'Alt+KeyK' : 'Alt+KeyO'); await nap(1200);
  r.find = await page.evaluate(() => { const a = document.activeElement, box = a?.getBoundingClientRect?.(); return { away: document.documentElement.dataset.lookAway === 'true', own: document.documentElement.dataset.lookOwn || '', tag: a?.tagName || '', search: !!a?.matches?.('[data-chsearch]'), pal: !!a?.closest?.('#palette'), seen: !!box && box.width > 20 && box.height > 10 && a.checkVisibility?.() !== false }; });
  await shot(page, `${name}-4b-${aiApps ? 'alt-k' : 'alt-o'}.png`);
  assert.ok(r.find.away && r.find.seen && (aiApps ? r.find.search : r.find.pal) && r.find.own === '', `${name}: ${aiApps ? '⌥K focuses the chat search' : '⌥O opens the apps palette'} on screen, as on Classic ${JSON.stringify(r.find)}`);
  assert.ok(await backToLook(page), `${name}: the Look comes back after ${aiApps ? '⌥K' : '⌥O'}`);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.lookOwn || ''), 'chats apps', `${name}: the Look's own list and switcher again once it is back`);
  if (aiApps) {
    // ⌥O: the Wizards menu (a pop with no focus or route change) comes in front; Esc closes it and the Look is back.
    await focusLook(page, fr);
    await page.keyboard.press('Alt+KeyO'); await nap(1200);
    r.altO = await page.evaluate(() => ({ away: document.documentElement.dataset.lookAway === 'true', pop: [...document.querySelectorAll('.aad-pop')].some(p => p.getBoundingClientRect().width > 20) }));
    await shot(page, `${name}-4c-alt-o.png`);
    assert.ok(r.altO.away && r.altO.pop, `${name}: ⌥O puts the Wizards menu in front of the Look ${JSON.stringify(r.altO)}`);
    await page.keyboard.press('Escape');
    assert.ok(await page.waitForFunction(() => document.querySelector('.wos-look')?.dataset.away !== 'true', null, { timeout: 3000 }).then(() => true, () => false), `${name}: Esc closes the menu and the Look comes back`);
  }
  // ⌥↓ walks Ready as on Classic: both alerts, then the Ready chats (the Look hides Classic's list meanwhile).
  await focusLook(page, fr);
  const front = () => page.evaluate(() => { const w = document.querySelector('.win.focus, .win:not([hidden])'); const n = w?.querySelector('.ch-notif-thread'); const r = window.WosSkinHost.looksShell.route(); return n ? 'alert:' + (n.textContent.match(/Backup finished|Disk almost full/) || ['?'])[0] : r.thread || ''; });
  r.walk = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Alt+ArrowDown'); await nap(900); r.walk.push(await front()); }
  r.down = await route(page);
  await shot(page, `${name}-5-alt-down.png`);
  assert.ok(r.down.away, `${name}: ⌥↓ puts Ready in front of the Look ${JSON.stringify(r.down)}`);
  if (process.env.QA_WALK) console.log(name, 'walk', JSON.stringify(r.walk), await page.evaluate(() => ({ notif: document.querySelectorAll('[data-chnotif]').length, bell: typeof window.WosBell, items: window.WosBell?.items?.()?.length, apps: (JSON.parse(localStorage.getItem('wux.apps.v1') || '[]')).length })));
  // Classic's own order (both alerts first, then the chats): the Look hiding Classic's list must not drop the second alert.
  assert.deepEqual(r.walk.slice(0, 2), ['alert:Backup finished', 'alert:Disk almost full'], `${name}: ⌥↓ walks both alerts ${JSON.stringify(r.walk)}`);
  assert.ok(/^qa-/.test(r.walk[2] || ''), `${name}: then the chats ${JSON.stringify(r.walk)}`);
  assert.ok(await backToLook(page), `${name}: the Look comes back after ⌥↓`);
  // ⌥1: Terminal's own key for the first waiting chat.
  await focusLook(page, fr);
  await page.keyboard.press('Alt+Digit1'); await nap(1000);
  r.one = await route(page);
  assert.ok(r.one.away && r.one.thread === 'qa-n1', `${name}: ⌥1 opens the first waiting chat ${JSON.stringify(r.one)}`);
  assert.ok(await backToLook(page), `${name}: the Look comes back after ⌥1`);
  // ↓ then Enter: Terminal's own lines.
  await focusLook(page, fr);
  await page.keyboard.press('ArrowDown'); await nap(150);
  r.focused = await fr.evaluate(() => document.activeElement?.dataset?.id || document.activeElement?.dataset?.app || document.activeElement?.id || '');
  await page.keyboard.press('Enter'); await nap(1000);
  r.enter = await route(page);
  assert.ok(r.focused === 'qa-n1' && r.enter.away && r.enter.thread === 'qa-n1', `${name}: ↓ focuses the first line and Enter opens it ${JSON.stringify([r.focused, r.enter])}`);
  assert.ok(await backToLook(page), `${name}: the Look comes back after Enter`);
  await s.context.close();
  assert.deepEqual(s.log.errors, [], `${name}: no page errors`);
  return r;
}

const panels = page => page.evaluate(() => {
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 20 && r.height > 20 && el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false && !el.closest('.wos-look'); };
  const out = new Set();
  for (const el of document.querySelectorAll('body *')) { const c = typeof el.className === 'string' ? el.className.split(/\s+/)[0] : ''; if (!c && !el.id) continue; if (!/pop|pal|menu|side|list|search|all|grid|vt|ws/i.test(c + ' ' + el.id)) continue; if (vis(el)) out.add((el.id ? '#' + el.id : '') + '.' + c); }
  const a = document.activeElement; const f = a && a !== document.body && !a.closest('.wos-look') ? a.tagName + '.' + (typeof a.className === 'string' ? a.className.split(/\s+/)[0] : '') + (vis(a) ? '' : ' (hidden)') : '';
  for (const el of document.querySelectorAll('[data-chsearch]')) if (vis(el)) out.add('[data-chsearch]' + (el === a ? ':focus' : ''));
  return { focus: f, panels: [...out].sort() };
});
// QA_PARITY=Alt+KeyK,Alt+KeyO,...: each key on a fresh Classic page and a fresh Terminal page (the Look's frame holding the
// keyboard); what the shell shows after it (the focused field, the lists, menus and palettes that appeared or went) must be the same.
async function parity(browser, name) {
  let diff = 0;
  for (const key of process.env.QA_PARITY.split(',')) {
    const got = {};
    for (const classic of [true, false]) {
      const s = await shell(browser, name, classic), { page } = s;
      await nap(2000); await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
      if (!classic) await focusLook(page, s.frame()); else { await page.mouse.click(Math.round(VARIANTS[name].w * .7), 300); await nap(300); }
      const b = await panels(page); await page.keyboard.press(key); await nap(1500); const a = await panels(page);
      got[classic ? 'classic' : 'look'] = { focus: a.focus === b.focus ? '' : a.focus, plus: a.panels.filter(x => !b.panels.includes(x)), minus: b.panels.filter(x => !a.panels.includes(x)) };
      await shot(page, `${name}-parity-${key}-${classic ? 'classic' : 'look'}.png`);
      await s.context.close();
    }
    const same = JSON.stringify(got.classic) === JSON.stringify(got.look);
    if (!same) diff++;
    console.log(same ? 'SAME' : 'DIFF', name, key, same ? JSON.stringify(got.classic) : JSON.stringify(got));
  }
  return diff;
}
(async () => {
  const browser = await chromium.launch();
  if (process.env.QA_PARITY) { let diff = 0; for (const n of cases) diff += await parity(browser, n); await browser.close(); if (diff) process.exit(1); console.log('qa-looks-terminal-keys: every key as on Classic'); return; }
  const results = {};
  let failed = 0;
  try {
    for (const name of cases) {
      try { results[name] = await run(browser, name); console.log(`ok ${name}`); }
      catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
    }
  } finally { await browser.close(); }
  if (out) fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
  if (failed) process.exit(1);
  console.log('qa-looks-terminal-keys: all checks passed');
})();
