/* Robert's ten early-November UX fixes, as an owner meets them (wizard-ux issue 3474, by mynebularobot):
 * every case drives the real shells on a fake box and checks what is on screen.
 *   QA_PLAYWRIGHT=<playwright> node tests/qa-roberts-ux-fixes.cjs        QA_WEB=<web dir> QA_CASES=pages,files QA_SHOTS=<dir> */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');

const WEB = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web'));
const SHOTS = process.env.QA_SHOTS || '';
const ONLY = (process.env.QA_CASES || '').split(',').filter(Boolean);
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const ok = (pass, what, seen) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass ? '' : ' · saw ' + JSON.stringify(seen)}`); };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/wizard-os-home\//, '') || 'index.html';
  const file = path.join(WEB, rel);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file));
});

const iso = min => new Date(Date.now() - min * 60000).toISOString();
const chat = (id, title, more = {}) => ({ id, title, source: 'api_server', status: 'completed', message_count: 2, wizard_attention: null, started_at: iso(60), last_active: iso(5), ...more,
  latest_message: { role: 'assistant', content: more.preview || `${title} is done`, timestamp: more.last_active || iso(5) } });
const REPORT = '[AUTO] Please share the complete Daily Brief report exactly as saved.';
const APPS = {
  files: { id: 'files', name: 'Files', url: '/files/', source: 'apps.json', type: 'view', category: 'system', provides: ['files'] },
  provider: { id: 'wizard-files', name: 'Wizard Files', url: '/wizard-files/', source: 'apps.json', type: 'service', category: 'system', provides: ['files'] },
  notifications: { id: 'notifications', name: 'Notifications', url: '/notifications/', source: 'apps.json', type: 'view' },
  google: { id: 'wizard-google', name: 'Google', url: '/wizard-google/', source: 'apps.json', type: 'view', icon: '/wizard-google/icon.png' },
  ytm: { id: 'wizard-youtube-music', name: 'YouTube Music', url: '/wizard-youtube-music/', source: 'apps.json', type: 'view', icon: '/wizard-youtube-music/icon.png' },
};

async function box(browser, origin, shell, o = {}) {
  const phone = shell === 'phone', state = { apps: [], sessions: [], messages: {}, native: [], ai: true, firstRun: false, skin: 'nebula', width: 393, ...o };
  const context = await browser.newContext({ viewport: phone ? { width: state.width, height: 852 } : { width: o.width || 1440, height: o.height || 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await context.addInitScript(([name, skin]) => {
    const set = (k, v) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); };
    set('wos.skin', skin); set('wux.shell', name); set('wos.tour.v1', 'true'); set('wos.tour.done', '1'); set('wos.coached', 'true'); set('wos.rvCoached', 'true'); set('wos.welcome.v1', 'done');
  }, [shell, state.skin]);
  await context.route('**/*', route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.startsWith('/wizard-os-home')) return route.continue();
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: { owner: { name: 'Owner', place: '' }, agent: { name: 'Main' }, clock: { timezone: 'UTC', day_starts_at: '00:00' }, voice: { language: '', vocabulary: [] } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps', sessions: '/wizard/hermes/api/sessions' } });
    if (p === '/wizard/v1/setup') return json({ first_run: state.firstRun });
    if (p === '/wizard/hermes/api/model/options') return json({ provider: 'openai-codex', model: 'm', providers: [{ slug: 'openai-codex', authenticated: state.ai, models: ['m'] }] });
    if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': true }, launcher: { nativeLinks: state.native } });
    if (p === '/wizard/v1/apps') return json({ apps: state.apps });
    if (p === '/wizard/v1/agents') return json({ agents: [{ id: 'hermes', label: 'Main', is_default: true, status: 'running' }] });
    if (p === '/wizard/v1/pages') return json({ pages: [{ slug: 'brief', title: 'Morning brief', updated: iso(5), status: 'published' }] });
    if (p === '/wizard/thread-seen') return json({ state: { initializedAt: 1, threads: {} } });
    if (p === '/wizard/hermes/api/sessions') return json({ data: u.searchParams.get('agent') || +(u.searchParams.get('offset') || 0) ? [] : state.sessions, has_more: false });
    const m = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages/);
    if (m) return json({ data: state.messages[m[1]] || [], messages: state.messages[m[1]] || [], has_more: false });
    if (p.startsWith('/wizard')) return p.startsWith('/wizard/') ? json(req.method() === 'GET' ? {} : { ok: true }) : route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title>app' });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title>app' });
  });
  const page = await context.newPage();
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  page.box = state;
  page.start = async () => {
    await page.goto(`${origin}/wizard-os-home/${phone ? '?shell=phone&myskin=off' : 'desktop.html?shell=desktop&myskin=off'}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.WizCore?.apps && window.WosAppKinds && window.WizLauncher?.settled && window.WizLive?.ok && window.WosPages?.available !== undefined, null, { timeout: 90000 });
    await page.evaluate(() => window.WizCore.refreshApps({ afterPending: true })); await sleep(700);
  };
  await page.start();
  return page;
}
const shot = (page, name) => SHOTS ? page.screenshot({ path: path.join(SHOTS, name + '.png') }) : null;
const openApps = async page => { await page.evaluate(() => window.__wos.openSheet('launcher')); await sleep(700); };
const sheetOpen = page => page.evaluate(() => document.querySelector('#launcher').classList.contains('open'));
const openChats = async (page, shell) => {
  await page.evaluate(s => s === 'phone' ? window.__wos.openApp(window.WizCore.apps('mobile').APP.wizard) : (document.querySelector('.ch-list .ch-row') || window.__wux?.openApp?.('wizard')), shell);
  await page.waitForSelector('.ch-list .ch-row', { timeout: 15000 }); await sleep(600);
};


const WORD = { phone: 'mobile', desktop: 'desktop' };
// The app groups and the rows each shell draws from them.
const groups = (page, shell) => page.evaluate(name => {
  const { APPS, APP } = window.WizCore.apps(name), K = window.WosAppKinds.kinds(APPS, APP);
  return Object.fromEntries(['apps', 'wiz', 'agents', 'conns'].map(k => [k, K[k].map(a => a.id)]));
}, WORD[shell]);
// What the Apps sheet and New desk draw.
const openIds = page => page.evaluate(() => [...document.querySelectorAll('#launcher .lapp, #launcher .lrow, .new-desk .lapp')].map(b => b.dataset.app || b.dataset.appinfo).filter(Boolean));

const CASES = {
  // #798, #979: what the owner uses sits in Apps, and Pages opens its library (never a settings sheet).
  async apps(browser, origin) {
    for (const shell of ['phone', 'desktop']) {
      const page = await box(browser, origin, shell, { apps: [APPS.notifications] }), g = await groups(page, shell);
      ok(['wizard', 'pages', 'notifications'].every(id => g.apps.includes(id) && !g.wiz.includes(id) && !g.agents.includes(id)), `${shell}: main agent, Pages and Notifications are in Apps`, g);
      if (shell === 'phone') {
        await page.evaluate(() => window.__wos.openOverview()); await sleep(900); await page.locator('[data-ovadd]').first().click(); await sleep(900);
        const at = await page.evaluate(() => { const b = [...document.querySelectorAll('.new-desk .kg-apps .lapp')].filter(t => t.querySelector('.nm').textContent === 'Pages').map(t => t.getBoundingClientRect()).find(r => r.left >= 0 && r.right <= innerWidth); return b && [b.x + b.width / 2, b.y + b.height / 2]; });
        await shot(page, 'pages-new-desk'); await page.touchscreen.tap(...at);
      } else { await page.evaluate(() => window.__wux.openPicker()); await sleep(700); await page.keyboard.type('Pages'); await sleep(500); await shot(page, 'pages-picker'); await page.keyboard.press('Enter'); }
      await sleep(1500);
      const seen = await page.evaluate(() => ({ list: [...document.querySelectorAll('.pg-host')].some(h => h.getBoundingClientRect().width > 0 && /Morning brief/.test(h.textContent)), sheet: !!window.WosAppRoute?.isOpen?.() }));
      ok(seen.list && !seen.sheet, `${shell}: Pages opens its library`, seen); await shot(page, `pages-open-${shell}`);
      ok(!page.errors.length, `${shell}: no page error`, page.errors); await page.context().close();
    }
  },
  // #911: a scheduled report's own request is not the owner talking.
  async reports(browser, origin) {
    for (const shell of ['phone', 'desktop']) {
      const t = iso(5), rows = [{ id: 'm1', role: 'user', content: REPORT, timestamp: t }, { id: 'm2', role: 'assistant', content: 'Morning brief. Today is clear.', timestamp: t }];
      const own = '[AUTO] Keep this one visible.';
      const page = await box(browser, origin, shell, { messages: { daily: rows, mine: [{ id: 'm3', role: 'user', content: own, timestamp: t }, { id: 'm4', role: 'assistant', content: 'Kept.', timestamp: t }] },
        sessions: [chat('daily', 'Daily Brief'), chat('mine', 'My words'), { ...chat('running', 'Report running', { status: 'running', wizard_started_at: t }), latest_message: { role: 'user', content: REPORT, timestamp: t }, last_user_message: { role: 'user', content: REPORT, timestamp: t }, preview: REPORT }] });
      const list = await page.evaluate(() => window.WizLive.unified().map(s => [s.id, s.preview, s.request]));
      ok(!list.some(r => /Please share the complete/.test(r[1] || '')), `${shell}: no chat row previews the report request`, list);
      for (const [id, want, not] of [['daily', 'Today is clear', 'Please share the complete'], ['mine', 'Keep this one visible', '\u0000']]) {
        await openThread(page, shell, id); await sleep(900);
        const text = await page.evaluate(() => [...document.querySelectorAll('.ch-msgs')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.innerText).join('\n'));
        ok(text.includes(want) && !text.includes(not), `${shell}: chat ${id} shows the right messages`, text.slice(0, 300)); await shot(page, `reports-${id}-${shell}`);
      }
      await page.context().close();
    }
  },
  // #977: the whole visual row takes the right click, its pin and edge included.
  async rows(browser, origin) {
    const page = await box(browser, origin, 'desktop', { skin: 'sepia', sessions: [chat('a', 'First chat'), chat('b', 'Second chat')] }); await openChats(page, 'desktop');
    ok(await page.locator('.ch-list .ch-row-wrap').count() === 2, 'desktop: both chat rows are drawn', 0); 
    for (const at of ['.ch-row', '.ch-row-wrap']) {
      const r = await page.evaluate(at => { const native = document.querySelector('.ch-list ' + at).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })); return { native, sheet: !!document.querySelector('.ch-sheet') }; }, at);
      ok(!r.native && r.sheet, `desktop: right click on the ${at === '.ch-row' ? 'row' : "row's edge"} opens the chat's actions`, r); await shot(page, 'rows' + at);
      await sleep(900); await page.evaluate(() => document.querySelector('.ch-sheet')?.click()); await sleep(300);
    }
    // A control beside the row's button: Sign in, while that subscription is out (today's shells show no pin on a row).
    await page.evaluate(() => { window.WosModels.reconnect = s => s.id === 'a' ? { name: 'ChatGPT', appId: 'wizard-chatgpt' } : null; });
    page.box.sessions[0].status = 'failed'; await page.evaluate(() => window.WizLive.refresh?.()); await sleep(800);
    await page.mouse.click(370, 74); await sleep(500); await page.keyboard.type('chat'); await sleep(2000);
    for (const [sel, what] of [['.ch-row-signin', 'Sign in']]) {
      const c = page.locator('.ch-list .ch-row-wrap ' + sel).last(); await c.locator('xpath=..').hover().catch(() => {}); const q = await c.boundingBox().catch(() => null);
      if (!q?.width) { ok(false, `desktop: the row shows its ${what} button`, q); await shot(page, 'rows-' + what); continue; }
      await page.mouse.click(q.x + q.width / 2, q.y + q.height / 2, { button: 'right' }); await sleep(400);
      ok(await page.locator('.ch-sheet').count() === 1, `desktop: right click on the row's ${what} button opens the chat's actions`, 0); await shot(page, 'rows-' + what);
      await sleep(900); await page.evaluate(() => document.querySelector('.ch-sheet')?.click()); await sleep(300);
    }
    await page.context().close();
  },
  // #978: a chat still Working never adds to Chats' unread number.
  async counts(browser, origin) {
    for (const shell of ['phone', 'desktop']) {
      const page = await box(browser, origin, shell, { sessions: [chat('done', 'Finished'), chat('busy', 'Busy', { status: 'running' })] });
      const n = await page.evaluate(() => ({ chats: window.WizCore.workspaceNav.chatsCount(window.WizLive), working: window.WizLive.workGroups(window.WizLive.unified()).working.map(s => s.id) }));
      ok(n.chats === 1 && n.working.join() === 'busy', `${shell}: 1 unread, 1 working, counted apart`, n); await page.context().close();
    }
  },
  // #980: an owner whose Wizard is set up can leave the Welcome, and it stays away until the AI was back once.
  async welcome(browser, origin) {
    for (const shell of ['phone', 'desktop']) {
      const page = await box(browser, origin, shell, { ai: false }), up = () => page.locator('.wl-card').count();
      ok(await up() === 1, `${shell}: signed-out AI opens Reconnect`, 0); await shot(page, `welcome-${shell}`);
      const x = page.getByRole('button', { name: 'Not now' });
      if (!(await x.count())) { ok(false, `${shell}: Reconnect has a way out on screen`, await page.locator('.wl-card').innerText()); await page.context().close(); continue; }
      await x.click(); await sleep(400); ok(await up() === 0, `${shell}: Not now closes it`, 1);
      await page.start(); await sleep(800); ok(await up() === 0, `${shell}: it stays closed after a reload`, 1);
      page.box.ai = true; await page.start(); await sleep(800); page.box.ai = false; await page.start(); await sleep(800);
      ok(await up() === 1, `${shell}: signed in, then out again: it asks again`, 0); await page.context().close();
      const fresh = await box(browser, origin, shell, { ai: false, firstRun: true });
      ok(await fresh.locator('.wl-card').count() === 1 && await fresh.getByRole('button', { name: 'Not now' }).count() === 0, `${shell}: a new Wizard's Welcome is unchanged`, 0); await fresh.context().close();
    }
  },
  // #981: one Files for the owner; the provider behind it stays reachable, and is the fallback without Files.
  async files(browser, origin) {
    const native = [{ id: 'files', name: 'Files', href: 'intent://files' }];
    for (const shell of ['phone', 'desktop']) for (const [mode, o, hidden] of [['with Files', { apps: [APPS.files, APPS.provider] }, true], ['without Files', { apps: [APPS.provider] }, false], ['with a phone shortcut named Files', { apps: [APPS.provider], native }, false]]) {
      const page = await box(browser, origin, shell, o), g = await groups(page, shell);
      const known = await page.evaluate(n => !!window.WizCore.apps(n).APP['wizard-files'], WORD[shell]);
      ok(known && g.apps.includes('wizard-files') === !hidden, `${shell}, ${mode}: Wizard Files is ${hidden ? 'not ' : ''}in Apps`, g.apps);
      if (mode === 'with Files') ok(g.apps.includes('files'), `${shell}, ${mode}: Files is in Apps`, g.apps);
      if (shell === 'phone') { await openApps(page); const ids = await openIds(page); ok(ids.includes('wizard-files') === !hidden, `${shell}, ${mode}: the Apps sheet agrees`, ids); await shot(page, `files-${mode.replace(/\W+/g, '-')}`); }
      await page.context().close();
    }
  },
  // #982: the status dots never sit under the unread number, at rest or while the orb listens.
  async dots(browser, origin) {
    for (const skin of ['nebula', 'grove', 'tide', 'ember', 'signal', 'obsidian', 'landscapes']) {
      const page = await box(browser, origin, 'phone', { skin, width: 320 }); const hits = [], seen = {};
      for (let n = 1; n <= 8; n++) for (const mode of ['idle', 'listen']) {
        const r = await page.evaluate(async ([n, mode]) => {
          const L = window.WizLive, now = new Date().toISOString();
          L.sessions = Array.from({ length: n }, (_, i) => ({ id: 's' + i, title: 'S' + i, runtime: 'direct', status: i % 2 ? 'running' : 'completed', updatedAt: now, previewAt: now, lastAssistantAt: now, previewRole: 'assistant', preview: 'x', messageCount: 2 }));
          L.ok = true; L.at = Date.now(); L.seen = { initializedAt: 1, threads: {} }; L.emit(); window.WizCore.workspaceNav.setCount('wizard', n > 4 ? 12 : 1);
          const orb = document.querySelector('#orbWrap'), was = orb.dataset.mode, b = document.querySelector('#orbBadge'); orb.dataset.mode = mode;
          await new Promise(r => setTimeout(r, 120)); b.hidden = false; if (!b.textContent) b.textContent = n > 4 ? '12' : '1';
          const q = b.getBoundingClientRect(), moons = document.querySelector('#moons'), hits = [], spins = mode === 'listen' && getComputedStyle(moons).animationName !== 'none';
          const dots = [...moons.children].map(d => d.getBoundingClientRect()).filter(d => d.width);
          dots.forEach((d, i) => { if (d.left < q.right && d.right > q.left && d.top < q.bottom && d.bottom > q.top) hits.push(i); });
          orb.dataset.mode = was; return { hits, spins, dots: dots.length, badge: [q.left, q.top, q.width, q.height] };
        }, [n, mode]);
        seen[n] = r.dots; if (r.hits.length || (r.spins && r.dots)) hits.push([n, mode, r]);
        if (n === 8 && mode === 'idle') await shot(page, `dots-${skin}`);
      }
      ok(!hits.length, `${skin}: 1 to 8 dots stay clear of the unread number (${JSON.stringify(seen)})`, hits.slice(0, 3)); await page.context().close();
    }
  },
  // #983: the bar on top of Apps closes it, by a tap or by pulling it down.
  async grip(browser, origin) {
    const page = await box(browser, origin, 'phone', { apps: [APPS.files] }); await openApps(page); await shot(page, 'grip');
    const b = await page.locator('#launcher .sheet-grip').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 60, { steps: 4 }); await page.mouse.move(x, y + 160, { steps: 4 }); await page.mouse.up(); await sleep(500);
    ok(!(await sheetOpen(page)), 'phone: pulling the bar down closes Apps', true);
    await openApps(page); ok(await sheetOpen(page), 'phone: Apps opens again', false);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 20, { steps: 3 }); await sleep(300); await page.mouse.up(); await sleep(400);
    ok(await sheetOpen(page), 'phone: a small slow pull springs back', false);
    await page.touchscreen.tap(x, y); await sleep(500); ok(!(await sheetOpen(page)), 'phone: a tap on the bar closes Apps', true);
    await page.context().close();
  },
  // #986: Google and YouTube Music wear their product marks, and every other product its own, on every screen that
  // draws them: the phone's Apps sheet and bar, the desktop's picker, Apps column, app header and search, wide and narrow.
  async marks(browser, origin) {
    const MARK = { 'wizard-google': 'google', 'wizard-youtube-music': 'youtube-music', 'wizard-claude': 'claude', 'wizard-chatgpt': 'chatgpt', 'wizard-cloudflare': 'cloudflare', 'wizard-tinfoil': 'tinfoil' };
    const PLAIN = { search: 'google', music: 'youtube-music', burst: 'claude', spark: 'chatgpt', cloud: 'cloudflare', shield: 'tinfoil' };
    const brands = [APPS.google, APPS.ytm, ...[['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['cloudflare', 'Cloudflare'], ['tinfoil', 'Tinfoil']].map(([k, name]) => ({ id: `wizard-${k}`, name, url: `/wizard-${k}/`, source: 'apps.json', type: 'view' }))];
    // Every drawn icon inside `sel`: the product marks it shows, and any product still drawn as its plain glyph.
    const look = (page, sel) => page.evaluate(([sel, PLAIN]) => {
      const icons = [...document.querySelectorAll(sel)].flatMap(x => [...x.querySelectorAll('.sgi')]).filter(i => i.getBoundingClientRect().width > 6 && getComputedStyle(i).visibility !== 'hidden');
      const mark = i => /sgb-([a-z-]+)/.exec(i.className)?.[1], real = i => { const c = getComputedStyle(i), m = c.maskImage || c.webkitMaskImage; return /^url/.test(m) && m === c.getPropertyValue('--sgb').trim().replace(/url\((["']?)(.*?)\1\)/, (_, q, u) => `url("${new URL(u, location.href).href}")`) || /^url\("data:/.test(m); };
      return { marks: [...new Set(icons.filter(i => mark(i) && real(i)).map(mark))], plain: [...new Set(icons.filter(i => !mark(i)).map(i => PLAIN[/sg-([a-z-]+)/.exec(i.className)?.[1]]).filter(Boolean))] };
    }, [sel, PLAIN]);
    const all = Object.values(MARK), check = async (page, where, sel, want = all) => { const r = await look(page, sel); ok(want.every(m => r.marks.includes(m)) && !r.plain.length, `${where}: product marks, no plain glyph`, r); };
    for (const skin of process.env.QA_SKINS?.split(',') || ['nebula', 'tide', 'obsidian', 'obsidian-light', 'landscapes', 'landscapes-light', 'sepia']) {
      const phone = await box(browser, origin, 'phone', { skin, apps: brands }); await openApps(phone);
      await check(phone, `${skin}, phone Apps sheet`, '#launcher'); await shot(phone, `marks-${skin}-phone`); await phone.context().close();
      for (const [width, height] of [[1440, 900], [900, 800]]) {
        const page = await box(browser, origin, 'desktop', { skin, width, height, apps: brands }), at = `${skin}, ${width}px`, wide = width > 1100;
        if (wide && await page.locator('.aad-vall').count()) {
          await page.evaluate(() => document.querySelector('.aad-vall').click()); await page.waitForSelector('.vc-pick .vc-app'); await sleep(700);
          await check(page, `${at} app picker`, '.vc-pick'); await shot(page, `marks-${skin}-${width}-picker`); await page.click('.vc-pick .vc-x'); await sleep(400);
        }
        for (const id of Object.keys(MARK)) { await page.evaluate(i => window.__wux.openApp(window.WizCore.apps('desktop').APP[i]), id); await sleep(450); }
        await shot(page, `marks-${skin}-${width}-open`);
        if (wide) await check(page, `${at} Apps column`, '.aad-vt');
        for (const id of ['wizard-google', 'wizard-youtube-music']) { await page.evaluate(i => window.__wux.openApp(window.WizCore.apps('desktop').APP[i]), id); await sleep(450); await check(page, `${at} ${id} open: header and orb`, '.aad-ptop, .aad-orb', [MARK[id]]); await shot(page, `marks-${skin}-${width}-${id}`); }
        if (!wide) { await page.getByRole('button', { name: /^Home/ }).last().click(); await sleep(900); await check(page, `${at} Home and its bar`, 'body', ['youtube-music']); await shot(page, `marks-${skin}-${width}-home`); }
        await page.context().close();
      }
    }
  },
};
async function openThread(page, shell, id) { await page.evaluate(([s, t]) => s === 'phone' ? window.__wos.openWizardThread(t) : window.__wux.openThread(t), [shell, id]); await page.waitForSelector('.ch-msgs', { timeout: 10000 }); }

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ headless: true, ...(process.env.QA_CHROME ? { executablePath: process.env.QA_CHROME } : {}) });
  for (const [name, run] of Object.entries(CASES)) if (!ONLY.length || ONLY.includes(name)) { console.log('== ' + name); try { await run(browser, `http://127.0.0.1:${server.address().port}`); } catch (e) { ok(false, name + ' ran', String(e.message).slice(0, 400)); } }
  await browser.close(); server.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
})();
