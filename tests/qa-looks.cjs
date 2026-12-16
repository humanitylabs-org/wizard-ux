'use strict';
// Looks (wizard-ux issue 3044, switch wizard/looks) in the real phone and desktop shells on a synthetic box. Every write
// except thread-seen is answered and recorded, never sent anywhere. Checks, per window (phone 412x892, desktop 1440x900
// and 900x800):
//  off: Settings › Look is the skins page as before (no Looks section), no Look frame, no Look file or /wizard/v1/looks read.
//  on:  the Looks grid sits first (Classic, Pasture, Office, the owner's Garden); picking Pasture mounts ONE
//       <iframe sandbox="allow-scripts"> (no allow-same-origin) served with the Look CSP; it draws one sheep per chat,
//       its chats.list rows carry no message text; apps.list (not in its permissions) is refused; tapping a sheep opens the
//       real thread in the shell with the Look stepped aside and the door saying "‹ Pasture"; the door brings it back;
//       the owner's Garden waits for Turn on and then runs; a Look that never says ready falls back to Classic with a
//       notice after 5 s; ?look=classic loads Classic; the door's Back to Classic puts Classic back.
// QA_WEB=<dir>/web serves another build, QA_OUT=<dir> keeps screenshots, QA_CASES=phone,desktop,narrow picks windows,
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
const VARIANTS = { phone: { w: 412, h: 892, phone: true }, desktop: { w: 1440, h: 900 }, narrow: { w: 900, h: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';

async function shell(browser, name, { on, look = null, consent = null, query = '' }) {
  const v = VARIANTS[name], phone = !!v.phone;
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  const mix = on ? { 'wizard/looks': true } : {};
  await context.addInitScript(({ phone, mix, look, consent }) => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (look) localStorage.setItem('wos.look.v1', JSON.stringify({ id: look, at: 1, options: {} }));
    if (consent) localStorage.setItem('wos.look.consent.v1', JSON.stringify(consent));
  }, { phone, mix, look, consent });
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
  await page.waitForFunction(() => [...document.querySelectorAll('[data-settings-feature="look"]')].some(n => n.getClientRects().length), null, { timeout: 15000 });
  await nap(700);
}
const sectionIds = page => page.evaluate(() => { const box = [...document.querySelectorAll('.st-page, .st-inner')].find(n => n.querySelector('[data-settings-feature="look"]') && n.getClientRects().length) || document; return [...box.querySelectorAll('[data-settings-feature]')].filter(n => n.getClientRects().length).map(n => n.dataset.settingsFeature); });
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };

(async () => {
  const browser = await chromium.launch({ headless: true }), report = [];
  try {
    for (const name of cases) {
      const r = { variant: name }; report.push(r);
      // ---- switch off: today's Settings › Look and boot ----
      {
        const s = await shell(browser, name, { on: false, look: 'pasture' });
        await nap(800); await shot(s.page, `looks-${name}-off-home.png`);
        await openLook(s.page);
        r.offSections = await sectionIds(s.page);
        assert.ok(!r.offSections.includes('looks'), `${name} off: no Looks section ${r.offSections}`);
        assert.equal(await s.page.locator('.wos-look').count(), 0, `${name} off: no Look frame even with a stored Pasture choice`);
        await nap(1500);
        r.offLookReads = s.log.reads.filter(x => /wizard-os-home\/looks\/|\/wizard\/v1\/looks/.test(x));
        assert.deepEqual(r.offLookReads, [], `${name} off: nothing Look-related is read`);
        assert.equal(await s.page.evaluate(() => document.documentElement.dataset.look || ''), '');
        await shot(s.page, `looks-${name}-off-settings.png`);
        r.offErrors = s.log.errors; await s.context.close();
      }
      // ---- switch on: the grid, Pasture, a thread, the door ----
      {
        const s = await shell(browser, name, { on: true });
        await openLook(s.page);
        await s.page.waitForFunction(() => document.querySelectorAll('[data-look-pick]').length >= 4, null, { timeout: 15000 });
        r.onSections = await sectionIds(s.page);
        assert.equal(r.onSections[0], 'looks', `${name} on: Looks first ${r.onSections}`);
        assert.ok(r.onSections.includes('look'), `${name} on: skins stay below`);
        r.cards = await s.page.evaluate(() => [...document.querySelectorAll('[data-look-pick]')].filter(n => n.getClientRects().length).map(n => n.dataset.lookPick));
        assert.deepEqual(r.cards, ['classic', 'pasture', 'office', 'garden', 'broken'], `${name} cards`);
        assert.equal(await s.page.locator('[data-look-pick="classic"][aria-pressed="true"]:visible').count(), 1);
        await shot(s.page, `looks-${name}-on-settings.png`);
        // Pick Pasture.
        await s.page.locator('[data-look-pick="pasture"]:visible').click();
        await s.page.waitForSelector('.wos-look iframe.wos-look-frame', { timeout: 5000 });
        r.frame = await s.page.evaluate(() => { const f = document.querySelector('.wos-look-frame'); return { n: document.querySelectorAll('.wos-look-frame').length, sandbox: f.getAttribute('sandbox'), src: f.getAttribute('src'), rect: f.getBoundingClientRect().toJSON(), vw: innerWidth, vh: innerHeight }; });
        assert.equal(r.frame.n, 1); assert.equal(r.frame.sandbox, 'allow-scripts', 'sandbox is exactly allow-scripts (no allow-same-origin)');
        assert.ok(r.frame.rect.width >= r.frame.vw - 1 && r.frame.rect.height >= r.frame.vh - 1, `${name}: the Look fills the window ${JSON.stringify(r.frame)}`);
        const res = await s.page.request.get(origin + new URL(r.frame.src, origin).pathname).catch(() => null);
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator('.sheep').first().waitFor({ timeout: 6000 });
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
        await nap(5500);
        assert.equal(await s.page.locator('.wos-look-frame').count(), 1, `${name}: a ready Look stays past 5 s`);
        await shot(s.page, `looks-${name}-pasture.png`);
        // Tap the sheep that needs you: the shell opens the real thread over the Look.
        await fr.locator('.sheep[data-id="qa-n1"]').dispatchEvent('click'); // it hops: a person taps it mid-air
        await s.page.waitForFunction(() => document.querySelector('.wos-look')?.dataset.away === 'true', null, { timeout: 4000 });
        r.door = await s.page.locator('.wos-look-door').innerText();
        assert.match(r.door, /Pasture/);
        r.thread = await s.page.waitForFunction(() => [...document.querySelectorAll('.win, .dw, [data-win]')].some(w => w.getClientRects().length && /Pick a launch date/.test(w.textContent || '')), null, { timeout: 8000 }).then(() => true, () => false);
        assert.ok(r.thread, `${name}: the real thread is on screen`);
        await shot(s.page, `looks-${name}-thread-over.png`);
        await s.page.locator('.wos-look-door').click();
        await s.page.waitForFunction(() => document.querySelector('.wos-look') && !document.querySelector('.wos-look').dataset.away, null, { timeout: 3000 });
        // Door menu: Back (the shell's shared overlay order, what phone Back and desktop Esc run) closes it first.
        await s.page.locator('.wos-look-door').click();
        await s.page.waitForSelector('.wos-look-menu', { timeout: 3000 });
        r.backClosedMenu = await s.page.evaluate(() => window.WosSkinHost.back() && !document.querySelector('.wos-look-menu') && !!document.querySelector('.wos-look-frame'));
        assert.ok(r.backClosedMenu, `${name}: Back closes the Look menu and keeps the Look`);
        // Door menu: Back to Classic.
        await s.page.locator('.wos-look-door').click();
        await s.page.locator('[data-look-menu="classic"]').click();
        await s.page.waitForFunction(() => !document.querySelector('.wos-look'), null, { timeout: 3000 });
        r.choiceAfterExit = await s.page.evaluate(() => WosLooks.chosen.id);
        assert.equal(r.choiceAfterExit, 'classic');
        r.syncWrites = s.log.writes.filter(w => w.includes('wizard-look/look.json')).length;
        assert.ok(r.syncWrites >= 1, `${name}: the pick syncs through look.json`);
        r.onErrors = s.log.errors; await s.context.close();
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
        const s = await shell(browser, name, { on: true, look: 'office' });
        const fr = s.page.frameLocator('.wos-look-frame');
        await fr.locator('.desk').first().waitFor({ timeout: 8000 });
        r.desks = await fr.locator('.desk').count();
        assert.equal(r.desks, ROWS.length);
        await fr.locator('.door').first().waitFor({ timeout: 5000 });
        r.doorIcons = await fr.locator('.door img').evaluateAll(n => n.map(i => ({ src: (i.getAttribute('src') || '').slice(0, 30), ok: i.complete && i.naturalWidth > 0 })));
        assert.ok(r.doorIcons.some(i => i.ok) && r.doorIcons.every(i => !i.src || i.ok), `${name}: app doors show real icon images (never markup) ${JSON.stringify(r.doorIcons)}`);
        await nap(600); await shot(s.page, `looks-${name}-office.png`);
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
