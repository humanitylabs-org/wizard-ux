'use strict';
// Alerts and drafts in every built-in Look (wizard-ux issue 3217), in the real phone and desktop shells on a synthetic
// box (every write answered and recorded here, never sent anywhere). The owner has two alerts waiting in Chats (from the
// Notifications app) and two unsent drafts (a new chat's, and one in the chat "Weekend plans"), as Classic's Inbox shows.
// Per Look and window (phone 390x844, desktop 1440x900, narrow desktop 900x800):
//  - the Look shows both alerts (by title) and both drafts (a "New chat" and "Weekend plans") as rows on screen;
//  - a draft's words never reach the Look (no chats.read);
//  - tapping an alert opens it over the Look; tapping the new chat's draft opens Wizard's composer holding its words,
//    and tapping the chat's draft opens that chat (QA_OPEN=terminal,simple picks the Looks that also tap; default all).
// QA_WEB=<dir>/web serves another build (QA_EXPECT=broken then expects no rows), QA_OUT=<dir> keeps screenshots,
// QA_CASES=phone,desktop,narrow, QA_LOOKS=terminal,simple picks Looks. QA_MANY=1: 25 alerts and 23 drafts; then every chat
// row and each "Show all N" stays reachable (scrolled to, it is the element under the finger), and Show all lists them all.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://looks-inbox-3217.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const broken = process.env.QA_EXPECT === 'broken';
const LOOK_CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; sandbox allow-scripts";
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: 'reply text', ...(s.attention ? { wizard_attention: s.attention } : {}) });
const ROWS = [
  { id: 'qa-n1', title: 'Pick a launch date', at: now - 30 * 6e4, attention: { state: 'needs_you', ask: 'Which day?' } },
  { id: 'qa-r1', title: 'Weekend plans', at: now - 60 * 6e4 },
  { id: 'qa-r2', title: 'Press notes', at: now - 2 * 36e5 },
].map(shape);
const MANY = process.env.QA_MANY === '1';
const NOTES = [
  { id: 'qa-alert', title: 'Backup did not finish', message: 'The disk is 96% full.', time: sec - 5 * 60, source: 'agent', priority: 4, read: false, archived: false },
  { id: 'qa-sniper', title: 'Sniper: price dropped', message: 'The flight is 20% cheaper.', time: sec - 40 * 60, source: 'agent', priority: 3, read: false, archived: false },
];
const DRAFTS = { 'new:qadraft1': { text: 'DRAFTWORDS remind me to call the plumber', files: [], at: now - 10 * 6e4 }, 'direct:qa-r1': { text: 'DRAFTWORDS maybe Saturday', files: [], at: now - 20 * 6e4 } };
if (MANY) {
  for (let i = 0; i < 23; i++) NOTES.push({ id: 'qa-more-' + i, title: 'More alert ' + i, message: 'm', time: sec - (60 + i) * 60, source: 'agent', priority: 3, read: false, archived: false });
  for (let i = 0; i < 21; i++) DRAFTS['new:qamore' + String(i).padStart(3, '0')] = { text: 'DRAFTWORDS more ' + i, files: [], at: now - (30 + i) * 6e4 };
}
// Scrolled into view, is it the element a tap there hits?
const reach = (f, sel) => f.evaluate(sel => [...document.querySelectorAll(sel)].map(b => {
  b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
  return !!hit && (hit === b || b.contains(hit));
}), sel);
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const VARIANTS = { phone: { w: 390, h: 844, phone: true }, phone412: { w: 412, h: 892, phone: true }, desktop: { w: 1440, h: 900 }, narrow: { w: 900, h: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const LOOKS = process.env.QA_LOOKS ? process.env.QA_LOOKS.split(',') : JSON.parse(fs.readFileSync(path.join(web, 'looks/index.json'), 'utf8')).looks;
const OPEN = process.env.QA_OPEN ? process.env.QA_OPEN.split(',') : LOOKS;
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';

async function shell(browser, name, look) {
  const v = VARIANTS[name], phone = !!v.phone;
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ phone, look, drafts }) => {
    if (window !== top || sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/looks': true } }) })) localStorage.setItem(k, v);
    localStorage.setItem('wos.look.v1', JSON.stringify({ id: look, at: 1, options: {} }));
    localStorage.setItem('wos.chat.drafts.v1', JSON.stringify(drafts));
  }, { phone, look, drafts: DRAFTS });
  const log = { writes: [], errors: [] };
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      log.writes.push(method + ' ' + p);
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ json: { version: 'v' + log.writes.length } });
      return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.length, needs: 0 } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p.endsWith('/store-install/_updates')) return r.fulfill({ json: { installed: '0.9.1', latest: '0.9.1', update_available: false } });
    if (p.endsWith('/store-install/_backup-health')) return r.fulfill({ status: 404, json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      let rel; try { rel = decodeURIComponent(p.slice(prefix.length) || 'index.html'); } catch (_) { return r.fulfill({ status: 404, body: 'none' }); }
      const abs = path.resolve(web, rel);
      if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'none' });
      const headers = p.startsWith(prefix + 'looks/') ? { 'content-security-policy': LOOK_CSP } : {};
      return r.fulfill({ body: fs.readFileSync(abs), contentType: type(abs), headers });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
    if (p === '/wizard/v1/looks') return r.fulfill({ json: { looks: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} }); return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'hi', timestamp: sec - 4000 }, { role: 'assistant', content: 'hello', timestamp: sec - 3900 }] } : { session: s } }); }
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const page = await context.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosSettings && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await page.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); });
  await page.waitForFunction(() => window.WizLive?.ok, null, { timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 2, null, { timeout: 15000 }).catch(() => {});
  return { context, page, log, phone };
}
const lookFrame = page => page.frames().find(f => f !== page.mainFrame() && /\/looks\//.test(f.url()));
const shot = async (page, name) => { if (out) await page.screenshot({ path: path.join(out, name) }); };
// The rows a person can see in the Look: in the frame, with a box, inside the frame's window (scrolled into view first).
const seen = f => f.evaluate(() => {
  const vis = b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), c = getComputedStyle(b); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && c.visibility !== 'hidden'; };
  const rows = sel => [...document.querySelectorAll(sel)].filter(vis).map(b => b.textContent.replace(/\s+/g, ' ').trim());
  return { alerts: rows('button[data-alert]'), drafts: rows('button[data-draft]'), text: document.body.textContent };
});
async function backToLook(page) {
  for (let i = 0; i < 5; i++) {
    if (await page.evaluate(() => !document.documentElement.dataset.lookAway)) return true;
    if (await page.evaluate(() => !!window.__wos)) await page.evaluate(() => window.__wos.onBack()); else await page.keyboard.press('Escape');
    await nap(700);
  }
  return page.evaluate(() => !document.documentElement.dataset.lookAway);
}

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const check = async (label, fn) => { try { await fn(); console.log('ok   ' + label); } catch (e) { failed++; console.log('FAIL ' + label + ': ' + e.message.split('\n')[0]); } };
  try {
    for (const look of LOOKS) for (const name of cases) {
      await check(`${look} ${name}: alerts and drafts ${broken ? 'missing (old build)' : 'shown and opened'}`, async () => {
        const { context, page, log } = await shell(browser, name, look);
        try {
          await page.waitForFunction(id => window.WosLooks?.active === id, look, { timeout: 15000 });
          let f; for (let i = 0; i < 40 && !(f = lookFrame(page)); i++) await nap(250);
          assert.ok(f, 'the Look frame');
          await f.waitForFunction(() => document.querySelectorAll('button[data-id]').length >= 3, null, { timeout: 15000 });
          if (!broken) await f.waitForFunction(() => document.querySelectorAll('button[data-alert]').length >= 2 && document.querySelectorAll('button[data-draft]').length >= 2, null, { timeout: 15000 }).catch(() => {});
          await nap(800);
          const s = await seen(f);
          await f.evaluate(() => window.scrollTo(0, 0)); await nap(200);
          await shot(page, `${look}-${name}.png`);
          if (MANY) {
            const chats = await reach(f, 'button[data-id]');
            assert.ok(chats.length >= 3 && chats.every(Boolean), 'every chat row reachable with many alerts: ' + JSON.stringify(chats));
            const more = await reach(f, 'button[data-more]');
            assert.equal(more.length, 2, 'a Show all for alerts and one for drafts'); assert.ok(more.every(Boolean), 'Show all reachable: ' + JSON.stringify(more));
            for (const k of ['alerts', 'drafts']) { const b = f.locator(`button[data-more="${k}"]`); await b.scrollIntoViewIfNeeded(); await b.click(); }
            assert.equal(await f.evaluate(() => document.querySelectorAll('button[data-alert]').length), 25);
            assert.equal(await f.evaluate(() => document.querySelectorAll('button[data-draft]').length), 23);
            const last = await reach(f, 'button[data-alert="qa-more-22"]');
            assert.deepEqual(last, [true], 'the 25th alert reachable after Show all');
            const chats2 = await reach(f, 'button[data-id]');
            assert.ok(chats2.every(Boolean), 'chats still reachable after Show all: ' + JSON.stringify(chats2));
            await f.evaluate(() => window.scrollTo(0, 0)); await nap(200); await shot(page, `${look}-${name}-many.png`);
            return;
          }
          if (broken) {
            assert.equal(s.alerts.length + s.drafts.length, 0, 'the old build shows no alert or draft rows');
            assert.ok(!/Backup did not finish|Sniper/.test(s.text), 'no alert title anywhere in the Look');
            return;
          }
          assert.equal(s.alerts.length, 2, 'two alert rows on screen: ' + JSON.stringify(s.alerts));
          assert.ok(s.alerts.some(t => /Backup did not finish/.test(t)) && s.alerts.some(t => /Sniper: price dropped/.test(t)), JSON.stringify(s.alerts));
          assert.equal(s.drafts.length, 2, 'two draft rows on screen: ' + JSON.stringify(s.drafts));
          assert.ok(s.drafts.some(t => /New chat/.test(t)) && s.drafts.some(t => /Weekend plans/.test(t)), JSON.stringify(s.drafts));
          assert.ok(!/DRAFTWORDS/.test(s.text), 'a draft\'s words never reach the Look');
          if (OPEN.includes(look)) {
            // An alert: opened over the Look, as its Chats row opens it.
            await f.locator('button[data-alert="qa-alert"]').click();
            await page.waitForFunction(() => document.documentElement.dataset.lookAway === 'true', null, { timeout: 8000 });
            await page.waitForFunction(() => [...document.querySelectorAll('*')].some(n => n.getClientRects().length && n.children.length === 0 && /The disk is 96% full/.test(n.textContent)), null, { timeout: 8000 });
            await nap(500); await shot(page, `${look}-${name}-alert.png`);
            assert.ok(await backToLook(page), 'closing the alert brings the Look back');
            // The new chat's draft: Wizard's composer holding its words.
            f = lookFrame(page);
            await f.locator('button[data-draft="new:qadraft1"]').click();
            await page.waitForFunction(() => document.documentElement.dataset.lookAway === 'true' && [...document.querySelectorAll('textarea')].some(t => t.getClientRects().length && /call the plumber/.test(t.value)), null, { timeout: 8000 });
            await nap(500); await shot(page, `${look}-${name}-draft.png`);
            assert.ok(await backToLook(page), 'closing the draft brings the Look back');
            // The chat's draft: that chat, its composer holding the words.
            f = lookFrame(page);
            await f.waitForFunction(() => !!document.querySelector('button[data-draft="direct:qa-r1"]'), null, { timeout: 8000 });
            await f.locator('button[data-draft="direct:qa-r1"]').click();
            await page.waitForFunction(() => document.documentElement.dataset.lookAway === 'true' && [...document.querySelectorAll('textarea')].some(t => t.getClientRects().length && /maybe Saturday/.test(t.value)), null, { timeout: 8000 });
            assert.ok(await backToLook(page), 'closing the chat brings the Look back');
          }
          assert.deepEqual(log.errors, []);
          assert.deepEqual(log.writes.filter(w => !/thread-seen|ui-preferences|wizard-look|notifications\/api\/mark/.test(w)), [], 'nothing else written');
        } finally { await context.close(); }
      });
    }
  } finally { await browser.close(); }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
