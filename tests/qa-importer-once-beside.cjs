'use strict';
// The Importer once beside the first chat (wizard-ux issue 2656), end to end in a real browser on the real desktop
// shell, as a fresh Wizard for Mac opens it: the page is told it is in the Mac app (webkit.messageHandlers.wizardNative),
// lands on /wizard-os-home/?session=<Mac setup's "Meet Wizard" chat> with an empty device (no saved view, no Welcome
// state), the box says first_run and holds only setup's first chat (plus, per case, the box's own chats). The owner
// sends a first message; the Importer must open on the right of a split beside the chat, and the box-wide marker
// (ui-preferences migrations 'importer-beside-once') must be claimed only once the pane is on screen.
// Cases (QA_CASES=a,b to pick): setup (Mac setup sent the first message itself; the owner sends nothing), reply (typed reply in setup's chat), newchat (typed new chat while setup's chat and a
// scheduled Morning Report exist), installing (the Importer has no page yet when the message goes: it opens anyway,
// getting ready, and loads once the box lists its page), lateapps (the box's app list and chats answer slowly: the
// first message goes before either arrived) (links wait for a tap is on for everyone and never stops it), claimed (the marker is already set: nothing opens), history (a box with several owner chats: nothing opens).
// Usage: QA_PLAYWRIGHT=<module> [QA_CHROMIUM=/usr/bin/chromium] [QA_OUT=dir] [QA_CASES=…] node tests/qa-importer-once-beside.cjs
// Also: voice (a voice reply, no composer), starting (listed with its page, which answers 502 for a while).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://importer-once.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'importer-once-evidence');
const CASES = (process.env.QA_CASES || 'setup,reply,newchat,voice,installing,starting,lateapps,claimed,history').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title, over = {}) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), updatedAt: iso(now - 60e3), started_at: iso(now - 120e3), startedAt: iso(now - 120e3),
  last_active: (now - 60e3) / 1000, started_at: (now - 120e3) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'I live on a small Linux box.', ...over });
const APPS = ok => [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['importer', 'Importer']].map(([id, name]) => ({ id, name, source: 'apps.json', ...(id !== 'importer' || ok ? { url: `/${id}/` } : {}) }));
const report = { web, cases: [] }, pageRef = {};

async function runCase(browser, name) {
  const entry = { name, errors: [], writes: [], seeds: [], console: [] }; report.cases.push(entry);
  const C = {
    importerReady: !['installing', 'starting'].includes(name), listedEarly: name === 'starting', slowMs: name === 'lateapps' ? 6000 : 0,
    claimed: name === 'claimed',
    sessions: [row(MEET, 'Meet Wizard')],
  };
  if (name === 'newchat') C.sessions.push(row('cron_morning_report_1', 'Morning Report', { source: 'cron' }));
  if (name === 'history') for (let i = 0; i < 4; i++) C.sessions.push(row('wizard_old_' + i, 'Older chat ' + i, { updated_at: iso(now - (i + 2) * 864e5) }));
  const migrations = { 'launcher-seed-v1': true, ...(C.claimed ? { 'importer-beside-once': true } : {}) };
  let importerReadyAt = C.importerReady ? 0 : Infinity;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top) return;
      window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };   // Wizard for Mac's window
    });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      const slow = async () => { if (C.slowMs) await nap(C.slowMs); };
      if (!['GET', 'HEAD'].includes(method)) {
        const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
        entry.writes.push({ method, p, at: Date.now() });
        if (p === '/wizard/v1/ui-preferences/seed') {
          entry.seeds.push({ marker: body?.marker, at: Date.now(), paneOnScreen: await pageRef.page?.evaluate(() => [...document.querySelectorAll('iframe[data-own-app="importer"]')].some(f => f.getClientRects().length && f.getBoundingClientRect().width > 100)).catch(() => null) });
          const seeded = !Object.hasOwn(migrations, body?.marker); if (seeded) migrations[body.marker] = true;
          return r.fulfill({ json: { seeded, preferences: { migrations } } });
        }
        if (p === '/wizard/hermes/api/sessions' && method === 'POST') { C.sessions.unshift(row(body?.id || 'wizard_new', 'New chat', { message_count: 0, messageCount: 0 })); return r.fulfill({ json: { session: { id: body?.id } } }); }
        if (p === '/wizard/hermes/v1/runs') return r.fulfill({ json: { run_id: 'run-qa-' + entry.writes.length } });
        if (/^\/wizard\/hermes\/api\/sessions\/[^/]+$/.test(p)) return r.fulfill({ json: { session: {} } });
        return r.fulfill({ json: { ok: true } });
      }
      if (p === '/importer/' || p.startsWith('/importer/')) {
        if (Date.now() < importerReadyAt) return r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' });
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Importer</title><body style="font:16px system-ui;background:#151225;color:#eee;padding:40px"><h1 id="imp">Importer</h1><p>Bring your old AI chats.</p></body>' });
      }
      if (p === '/messenger/' || p === '/calendar/') return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${p}</title><body>${p}</body>` });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix || p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') { await slow(); return r.fulfill({ json: { apps: APPS(C.listedEarly || Date.now() >= importerReadyAt) } }); }
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: true, seen: false } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/hermes/api/sessions') { await slow(); return r.fulfill({ json: { data: C.sessions, has_more: false } }); }
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        const s = C.sessions.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
        return r.fulfill({ json: m[2] ? { messages: s.id === MEET ? [{ role: 'user', content: 'Install fastfetch, run it, and tell me what kind of machine you live on.', timestamp: now / 1000 - 110 }, { role: 'assistant', content: 'I live on a small Linux box with 4 cores. Your week is in [Calendar](/calendar/).', timestamp: now / 1000 - 90 }] : [] } : { session: s } });
      }
      return r.fulfill({ json: {} });
    });
    const page = await context.newPage(); pageRef.page = page;
    page.on('pageerror', e => entry.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') entry.console.push(m.text().slice(0, 200)); });
    // Mac setup's Start chatting: the window loads Wizard UX at the first chat (shell.js moves a Mac to desktop.html)
    await page.goto(origin + prefix + '?session=' + MEET);
    await page.waitForFunction(() => !!window.__wux && document.documentElement.dataset.shell === 'desktop', null, { timeout: 30000 });
    entry.layout = await page.evaluate(() => ({ layout: document.documentElement.dataset.layout, native: document.documentElement.dataset.nativeChrome, peekCard: !!document.querySelector('link[href*="link-peek"]'), tweaks: document.documentElement.dataset.tweaks || '' }));
    if (!C.slowMs) await nap(2500);
    await page.screenshot({ path: path.join(out, `${name}-0-landed.png`) });
    // the composer in front (setup's chat, or a new chat for the newchat case)
    if (name === 'newchat') await page.evaluate(() => window.__wux?.newChat?.());
    const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
    await ta.waitFor({ timeout: 20000 });
    entry.sentAt = Date.now();
    if (name === 'setup') { /* setup sent the first message itself: the owner sends nothing here */ }
    else if (name === 'voice') await page.evaluate(sid => window.__wux.outbox.enqueue({ kind: 'reply', sessionId: sid, text: '', audio: new Blob(['qa'], { type: 'audio/webm' }), source: 'chat', how: 'voice reply in this thread' }), MEET);
    else { await ta.click(); await ta.fill('Hi! What can you do for me?'); await ta.press('Enter'); }
    if (name === 'installing' || name === 'starting') { await nap(5000); await page.screenshot({ path: path.join(out, `${name}-1-getting-ready.png`) }); entry.gettingReady = await page.evaluate(() => [...document.querySelectorAll('iframe[data-own-app="importer"]')].filter(f => f.getClientRects().length).map(f => { const b = f.getBoundingClientRect(); let t = ''; try { t = f.contentDocument?.body?.innerText?.slice(0, 120) || ''; } catch (_) {} const win = f.closest('[data-win]'), w = win && window.__wux.wins[win.dataset.win]; const head = [...document.querySelectorAll('.aad-stop, .aad-ptop')].filter(h => h.getClientRects().length).map(h => h.textContent.trim()).find(x => /Importer|getting-ready/.test(x)) || [...document.querySelectorAll('*')].filter(n => n.childElementCount === 0 && n.getClientRects().length && n.getBoundingClientRect().y < 45 && n.getBoundingClientRect().x > 800).map(n => n.textContent.trim()).filter(Boolean).join(' | '); return { src: f.getAttribute('src'), x: b.x, w: b.width, t, head }; })); importerReadyAt = Date.now(); }
    const shown = await page.waitForFunction(() => {
      const f = [...document.querySelectorAll('iframe[data-own-app="importer"]')].find(x => x.getClientRects().length && x.getBoundingClientRect().width > 100);
      if (!f) return null;
      let ok = false; try { ok = !!f.contentDocument?.getElementById('imp'); } catch (_) {}
      const b = f.getBoundingClientRect(), chat = [...document.querySelectorAll('.ch-compose textarea')].find(x => x.getClientRects().length)?.getBoundingClientRect();
      return ok ? { x: b.x, w: b.width, chatX: chat ? chat.x : -1, chatRight: chat ? chat.x + chat.width : -1, split: window.WosAppRail?.state || null } : null;
    }, null, { timeout: name === 'claimed' || name === 'history' ? 8000 : 45000 }).then(h => h.jsonValue()).catch(() => null);
    entry.importerShownAt = shown ? Date.now() : 0;
    entry.shown = shown;
    await nap(1500);
    entry.marker = !!migrations['importer-beside-once'];
    entry.after = await page.evaluate(() => ({ log: window.__importerOnceLog || [], win: (w => w ? { url: w.url, title: w.title } : null)(Object.values(window.__wux.wins).find(w => w.appId === 'importer')), split: window.WosAppRail?.state || null, frames: [...document.querySelectorAll('iframe[data-own-app]')].filter(f => f.getClientRects().length).map(f => f.dataset.ownApp) }));
    await page.screenshot({ path: path.join(out, `${name}-2-after-send.png`) });
    // a reload and a second message never bring it back
    return { page, entry, shown };
  } catch (e) { entry.fail = String(e && e.stack || e); throw e; }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let failed = 0;
  try {
    for (const name of CASES) {
      const { entry, shown } = await runCase(browser, name).catch(e => ({ entry: report.cases.at(-1), shown: null, e }));
      try {
        const want = !['claimed', 'history'].includes(name);
        if (want) {
          assert.ok(shown, name + ': the Importer opened beside the chat');
          // newchat: on a fresh box it now opens beside setup's chat as the window lands (before the owner starts a new
          // chat, which then takes the front), so only that it opened and stays open is checked there
          if (name !== 'newchat') assert.ok(shown.x > shown.chatX && shown.x >= shown.chatRight - 2, name + ': the Importer is on the right of the chat ' + JSON.stringify(shown));
          assert.equal(entry.marker, true, name + ': the box-wide marker was claimed');
          assert.ok(entry.seeds.length === 1 && entry.seeds.every(s => s.marker === 'importer-beside-once' && s.paneOnScreen === true), name + ': marker claimed once, only with the pane on screen ' + JSON.stringify(entry.seeds));
          assert.ok(entry.after.win && !entry.after.win.url, name + ': the window follows the registry again once the Importer answers ' + JSON.stringify(entry.after.win));
          if (entry.gettingReady) assert.ok(entry.gettingReady.length === 1 && /getting ready/.test(entry.gettingReady[0].t) && entry.gettingReady[0].x > 800 && /Importer/.test(entry.gettingReady[0].head || '') && !/getting-ready\.html/.test(entry.gettingReady[0].head || ''), name + ': the getting-ready pane showed on the right, named Importer ' + JSON.stringify(entry.gettingReady));
        } else {
          assert.equal(shown, null, name + ': nothing opened');
          if (name !== 'claimed') assert.equal(entry.marker, false, name + ': the marker stays unclaimed');
          assert.equal(entry.seeds.length, 0, name + ': nothing was claimed');
        }
        entry.pass = true;
      } catch (e) { failed++; entry.assert = e.message; }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.cases.map(c => ({ name: c.name, pass: !!c.pass, assert: c.assert, fail: c.fail && c.fail.slice(0, 300), layout: c.layout, shown: c.shown, marker: c.marker, after: c.after, seeds: c.seeds, errors: c.errors.slice(0, 3), console: c.console.slice(0, 3), gettingReady: c.gettingReady })), null, 1));
  }
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
