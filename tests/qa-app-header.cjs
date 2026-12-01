// wizard-os issue 1205 (switch wizard/app-header, off by default): the same header in every app on the phone. Real phone
// shell at 390x844 on synthetic routes (never a live API), two apps: one that gives four title-bar buttons through
// WizardApp.titlebar and one that gives none. With QA_MESSENGER=<wizard-messenger checkout> and QA_MUSIC=<wizard-music
// dist> the real Messenger and Music front ends are used instead (made-up chats and songs).
// Checks, switch on: in a phone window the header is 44 px, the name 16 px from the left in 700 20px, no X and no app
// icon, the app's buttons on the right; an app opened from its own home-screen icon (index.html?app-session=<id>) gets
// the same header with its buttons in it and the app right under it; full screen stays bare. (The desktop shell is
// out of scope: every rule is scoped to html:not([data-shell="desktop"]).) Switch off: the window bar is as before and a home-screen app has no header.
// QA_OUT=<dir> saves screenshots; QA_SKINS=nebula,grove picks skins; QA_FONTS=<fonts.conf> e.g. to render in Roboto.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead, seedOwner } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const MSG = process.env.QA_MESSENGER ? path.resolve(process.env.QA_MESSENGER, 'static') : '';
const MUSIC = process.env.QA_MUSIC ? path.resolve(process.env.QA_MUSIC) : '';
const ORIGIN = 'http://app-header.test', SWITCH = 'wizard/app-header';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const A = { id: MSG ? 'messenger' : 'qa-tools', name: MSG ? 'Messenger' : 'Tools', url: MSG ? '/messenger/' : '/qa-tools/' };
const B = { id: MUSIC ? 'wizard-music' : 'qa-plain', name: MUSIC ? 'Music' : 'Plain', url: MUSIC ? '/wizard-music/' : '/qa-plain/' };
const APPS = [A, B].map(a => ({ ...a, kind: 'app', source: 'apps.json' }));
const page = (name, tools) => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app">${tools ? '' : `<header class="wz-head"><h1>${name}</h1></header>`}<div class="wz-scroll"><ul class="wz-list">
<li><button class="wz-row"><span class="wz-main"><b>First row of ${name}</b><small>Made-up data</small></span></button></li></ul></div></main>
<script>${tools ? `setTimeout(() => WizardApp.titlebar.set([{ id: 'qr', kind: 'button', icon: 'qr', label: 'QR' }, { id: 'eye', kind: 'button', text: 'Hide Agent', label: 'Hide Agent' }, { id: 'search', kind: 'button', icon: 'search', label: 'Search' }, { id: 'settings', kind: 'button', icon: 'settings', label: 'Settings' }], () => {}), 300);` : ''}</script></body></html>`;
const now = Date.now(), min = 60e3;
const person = (id, name, net, text, ago) => ({ id, display_name: name, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels: [], unread: 0, muted: false, low_priority: false, last: { text, timestamp: now - ago * min, outgoing: false }, language: '', peer_read_ts: 0 });
const PEOPLE = [person('ana', 'Ana Lima', 'whatsapp', 'See you at 7?', 3), person('kenji', 'Kenji Tanaka', 'line', 'The photos are up', 40), person('marco', 'Marco Bianchi', 'telegram', 'Thanks!', 300)];
const track = (i, title, artist) => ({ id: 'lib:' + i, title, artist, album: 'Demo', duration: 200, source: 'library', stream: '/qa-stream/' + i, art: '' });
const LIB = [track(1, 'Morning Light', 'The Example Band'), track(2, 'Harbour Lights', 'Made-Up Trio'), track(3, 'Slow River', 'Sample Singer')];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function serve(r, root, rel) {
  const f = path.resolve(root, rel || 'index.html');
  if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  return r.fulfill({ status: 404, body: '' });
}
async function transport(ctx) {
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const req = r.request(), u = new URL(req.url()), p = u.pathname;
    if (u.origin !== ORIGIN) return r.abort();
    const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.startsWith(A.url)) {
      if (!MSG) return r.fulfill({ status: 200, contentType: 'text/html', body: page(A.name, true) });
      const q = p.slice(A.url.length), ok = result => json({ ok: true, result });
      if (q === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
      if (q === 'api/status') return ok({ state: 'ready', account_configured: true });
      if (q === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), npub: 'npub1fixture', display_name: 'Owner' } });
      if (['api/contacts', 'api/invites', 'api/dms'].includes(q)) return ok({ contacts: [], invites: [], dms: [] });
      if (q === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
      if (q === 'api/unified/groups') return ok({ groups: [], seq: 5 });
      if (q === 'api/view/switches') return json({ contract: 'wizard.app-switches/1', switches: (process.env.QA_MESSENGER_SWITCHES || '').split(',').filter(Boolean).map(id => ({ id, on: true, name: id, issues: [] })) });
      if (q.startsWith('api/unified/updates')) { await sleep(20000); return ok({ seq: 5 }); }
      if (q.startsWith('api/')) return ok({});
      return serve(r, MSG, q);
    }
    if (p.startsWith(B.url)) {
      if (!MUSIC) return r.fulfill({ status: 200, contentType: 'text/html', body: page(B.name, false) });
      const q = p.slice(B.url.length);
      if (q === 'api/home') return json({ sources: [], vibes: [], liked: [], recent: LIB, library: LIB });
      if (q === 'api/view/switches') return json({ switches: [] });
      if (q.startsWith('api/')) return json({});
      return serve(r, MUSIC, q);
    }
    if (req.method() !== 'GET') return json({});
    if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json({ apps: APPS });
    if (p.includes('/store-data/')) return json({ results: [], installed: [], wam: [], shell: [], complete: true });
    const rel = decodeURIComponent(p.replace(/^\/wizard-os-home\//, '')) || 'index.html', f = path.resolve(web, rel);
    if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    return json(ownerRead(p));
  });
}
async function context(b, { skin, on, shell = 'phone' }) {
  const ctx = await b.newContext(shell === 'phone' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await transport(ctx);
  await ctx.addInitScript(seedOwner, { phone: shell === 'phone' });
  await ctx.addInitScript(([skin, shell, on, SWITCH]) => {
    if (window !== top) return;
    const mix = on ? { [SWITCH]: true } : {};
    for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.shell': shell, 'wos.skin': skin, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }), 'wos.tweaks.expect': JSON.stringify(Object.keys(mix)) })) localStorage.setItem(k, v);
  }, [skin, shell, on, SWITCH]);
  return ctx;
}
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
// What the header of an app's window shows: the bar, its title, X, icon and the app's buttons.
const windowHead = (p, url) => p.evaluate(url => {
  const f = [...document.querySelectorAll('iframe')].find(f => f.getAttribute('src')?.startsWith(url) || f.src.includes(url));
  const bar = f?.closest('.win')?.querySelector(':scope > .wbar'); if (!bar) return null;
  const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
  const r = e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
  const t = bar.querySelector(':scope > .wt'), cs = t && getComputedStyle(t), fr = f.getBoundingClientRect();
  return { shown: vis(bar), bar: r(bar), title: t?.textContent.trim(), at: t && r(t), font: cs && `${cs.fontWeight} ${cs.fontSize}`, cut: t ? t.scrollWidth > t.clientWidth + 1 : null,
    close: vis(bar.querySelector('[data-wact="close"]')), icon: vis(bar.querySelector(':scope > .wic')),
    tools: [...bar.querySelectorAll('.wtools > [data-tool]')].filter(vis).map(b => ({ id: b.dataset.tool, ...r(b) })), frameTop: Math.round(fr.top) };
}, url);
async function openWindow(p, app) {
  await p.evaluate(id => __wos.openApp(WizCore.apps(document.documentElement.dataset.shell === 'phone' ? 'mobile' : 'desktop').APP[id]), app.id);
  await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), app.url, { timeout: 15000 });
  await sleep(MSG || MUSIC ? 3500 : 1500);
}
async function shellPage(ctx, shell) {
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}/wizard-os-home/index.html${shell === 'phone' ? '?phone' : ''}`);
  await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps'), null, { timeout: 20000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await sleep(1500);
  return { p, errors };
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, env: { ...process.env, ...(process.env.QA_FONTS ? { FONTCONFIG_FILE: process.env.QA_FONTS } : {}) } });
  const seen = {};
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) for (const on of [false, true]) {
      const tag = `${skin}-${on ? 'on' : 'off'}`, r = seen[tag] = {};
      // 1. Phone windows.
      let ctx = await context(b, { skin, on });
      const { p, errors } = await shellPage(ctx, 'phone');
      for (const app of [A, B]) {
        await openWindow(p, app); await shot(p, `window-${tag}-${app.id}`);
        const h = r[app.id] = await windowHead(p, app.url);
        assert.ok(h?.shown, `${tag} ${app.id}: the window has a header`);
        assert.equal(h.title, on && MSG && app === A ? 'Messenger' : app.name, `${tag} ${app.id}: the header names the app`);
        if (on) {
          assert.equal(h.bar.h, 44, `${tag} ${app.id}: 44 px header (${h.bar.h})`);
          assert.equal(h.at.x - h.bar.x, 16, `${tag} ${app.id}: name 16 px from the left (${h.at.x - h.bar.x})`);
          assert.equal(h.font, '700 20px', `${tag} ${app.id}: name in 700 20px (${h.font})`);
          assert.equal(h.cut, false, `${tag} ${app.id}: the name is not cut`);
          assert.equal(h.close, false, `${tag} ${app.id}: no X`); assert.equal(h.icon, false, `${tag} ${app.id}: no app icon`);
          for (const t of h.tools) assert.ok(t.w >= 44 && t.h >= 44 && t.right <= h.bar.right && t.x > h.at.right, `${tag} ${app.id}: button ${t.id} is a 44 px target right of the name`);
          if (app === A) assert.deepEqual(h.tools.map(t => t.id), MSG ? ['search', 'more'] : ['qr', 'eye', 'search', 'settings'], `${tag}: the app's own buttons are in the header`);
          assert.ok(h.frameTop >= h.bar.bottom, `${tag} ${app.id}: the app starts under the header`);
        } else {
          assert.notEqual(h.font, '700 20px', `${tag} ${app.id}: off, the bar keeps its own look (${h.font})`);
          assert.equal(h.close, true, `${tag} ${app.id}: off, the X stays`);
        }
      }
      // Full screen stays bare (switch on or off).
      await p.evaluate(url => { const f = [...document.querySelectorAll('iframe')].find(f => f.src.includes(url)); __wos.setFull(f.closest('.win').dataset.win, true); }, B.url); await sleep(900);
      assert.ok(await p.evaluate(() => document.getElementById('device').classList.contains('immersive')), `${tag}: full screen is on`);
      r.full = await windowHead(p, B.url); assert.equal(r.full?.shown, false, `${tag}: full screen shows no header`);
      await shot(p, `full-${tag}`);
      assert.deepEqual(errors, [], `${tag}: no page errors`);
      await ctx.close();
      // 2. Home-screen icons (pinned app sessions).
      for (const app of [A, B]) {
        ctx = await context(b, { skin, on });
        const q = await ctx.newPage(), errs = []; q.on('pageerror', e => errs.push(String(e)));
        await q.goto(`${ORIGIN}/wizard-os-home/index.html?app-session=${app.id}`, { waitUntil: 'commit' });
        await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
        await sleep(MSG || MUSIC ? 4500 : 2500); await shot(q, `pinned-${tag}-${app.id}`);
        const h = r['pinned-' + app.id] = await q.evaluate(() => {
          const head = document.querySelector('#singleApp > .wapp-head'), f = document.querySelector('#singleApp > iframe');
          const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
          let own0 = null; try { const w = f.contentDocument.querySelector('.wz-head'); own0 = w ? getComputedStyle(w).display !== 'none' : null; } catch (_) {}
          if (!head) return { own: own0, head: false, frameTop: Math.round(f.getBoundingClientRect().top) };
          const t = head.querySelector('.wt'), hb = head.getBoundingClientRect(), tb = t.getBoundingClientRect(), cs = getComputedStyle(t);
          let own = null; try { const w = f.contentDocument.querySelector('.wz-head'); own = w ? getComputedStyle(w).display !== 'none' : null; } catch (_) {}
          return { own, head: vis(head), title: t.textContent, h: Math.round(hb.height), x: Math.round(tb.left - hb.left), font: `${cs.fontWeight} ${cs.fontSize}`, bottom: Math.round(hb.bottom),
            frameTop: Math.round(f.getBoundingClientRect().top), tools: [...head.querySelectorAll('.wtools > [data-tool]')].filter(vis).map(b => b.dataset.tool) };
        });
        if (on) {
          assert.ok(h.head, `${tag} pinned ${app.id}: the home-screen app has the header`);
          assert.equal(h.title, app.name, `${tag} pinned ${app.id}: it names the app`);
          assert.deepEqual([h.h, h.x, h.font], [44, 16, '700 20px'], `${tag} pinned ${app.id}: same size and place as in a window`);
          assert.equal(h.frameTop, h.bottom, `${tag} pinned ${app.id}: the app starts right under it`);
          if (h.own !== null) assert.equal(h.own, false, `${tag} pinned ${app.id}: the app's own kit title (.wz-head) hides under the header, so the name shows once`);
          if (app === A) assert.deepEqual(h.tools, MSG ? ['search', 'more'] : ['qr', 'eye', 'search', 'settings'], `${tag} pinned: the app's buttons are in the header`);
        } else {
          assert.equal(h.head, false, `${tag} pinned ${app.id}: off, no header is drawn`);
          // The switch comes on while the app is open (it gave its buttons already): the header comes with them.
          await q.evaluate(id => { const r = document.documentElement; r.dataset.tweaks = ((r.dataset.tweaks || '') + ' ' + id).trim(); }, SWITCH); await sleep(600);
          const late = r['late-' + app.id] = await q.evaluate(() => { const head = document.querySelector('#singleApp > .wapp-head'); return { head: !!head, tools: [...(head?.querySelectorAll('.wtools > [data-tool]') || [])].map(b => b.dataset.tool) }; });
          assert.ok(late.head, `${tag} pinned ${app.id}: switched on later, the header appears`);
          if (app === A) assert.ok(late.tools.length >= 2, `${tag} pinned: switched on later, the app's buttons are in it (${late.tools})`);
        }
        assert.deepEqual(errs, [], `${tag} pinned ${app.id}: no page errors`);
        await ctx.close();
      }
    }
    console.log(JSON.stringify(seen, null, 1));
    console.log('ok: one header in every app on the phone (wizard/app-header)');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
