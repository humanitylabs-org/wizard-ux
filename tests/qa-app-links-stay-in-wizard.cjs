'use strict';
// A link to an installed app, tapped inside Wizard, opens that app inside Wizard (humanitylabs-org/wizard-signal#10).
// James (30 Nov, Wizard Android): a chat link to https://<box>/wizard-signal/#shorts, and the in-Wizard link
// /wizard-os-home/?open=wizard-signal, moved Signal out into its own Android app window (the home-screen pin's
// single-app window, ?app-session=wizard-signal): no Wizard bar and no Back to the chat. Wanted: opening an app from
// chat or from Wizard itself keeps it inside Wizard; only a home-screen pin (and a link arriving from outside Wizard,
// a notification's Open) opens the app's own window.
//
// Real browser, phone shell at 412x915 with a stand-in Android bridge (window.WizardOSNative.openAppWindow records
// what it is asked and says yes, as the Android app does right after a tap), a disposable synthetic transport (no box
// is read or written) and a stand-in Signal page that records its #hash. The links sit in an earlier reply, so Desks
// opens no view beside the thread.
//   chat  : tap the path link (with #shorts) and the ?open= link in a chat reply -> Signal opens in Wizard's own app
//           view at #shorts, the Android app is never asked for a window, and Back lands on the same chat again.
//   outside: Wizard opened with …/wizard-os-home/?open=wizard-signal (a notification's Open): the app's own window
//           is still asked for, once (wizard-os issue 650 keeps notifications in app windows).
// QA_EXPECT=broken (QA_WEB=<main checkout>/web) asserts main hands the chat taps to the Android app window.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://app-links-in-wizard.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'app-links-in-wizard-evidence');
const EXPECT = process.env.QA_EXPECT || 'fixed';
const SIGNAL = { id: 'wizard-signal', name: 'Signal', url: '/wizard-signal/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const PAGE = `<!doctype html><meta charset="utf-8"><title>Signal</title><body style="font:16px system-ui;padding:24px;background:#111;color:#eee">
<h1>Signal (stand-in)</h1><p id="at"></p><script>
window.seen = [{ on: 'load', hash: location.hash }];
const show = () => { document.getElementById('at').textContent = location.hash === '#shorts' ? 'Shorts' : 'Feed'; };
addEventListener('hashchange', () => { seen.push({ on: 'hashchange', hash: location.hash }); show(); }); show();
</script></body>`;
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROW = { id: 'qa-t10', title: 'Signal shorts', runtime: 'direct', status: 'completed', updated_at: iso(now - 36e5), updatedAt: iso(now - 36e5), last_active: (now - 36e5) / 1000, message_count: 4, messageCount: 4, archived: false, preview: 'Shorts' };
const PATH_LINK = origin + '/wizard-signal/#shorts', OPEN_LINK = '/wizard-os-home/?open=wizard-signal';
const REPLY = `Shorts are ready: [Signal Shorts](${PATH_LINK}). Or open [Signal](${OPEN_LINK}).`;
const report = { origin, web, expect: EXPECT, cases: [] };

async function boot(browser, entry, url) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ app }) => {
    if (window !== top) return;
    // The Android app's bridge, reduced to the one call this is about: it opens the app's window and says yes.
    window.__nativeOpens = [];
    window.WizardOSNative = { openAppWindow: (id, path, name) => { window.__nativeOpens.push([id, path, name]); return true; } };
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    localStorage.setItem('wux.apps.v1', JSON.stringify([app]));
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
  }, { app: SIGNAL });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
    if (p === SIGNAL.url || p === SIGNAL.url + 'index.html') return r.fulfill({ body: PAGE, contentType: 'text/html' });
    if (p.startsWith(SIGNAL.url)) return r.fulfill({ json: {} });
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [SIGNAL] } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [ROW], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { if (decodeURIComponent(m[1]) !== ROW.id) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Show me Signal Shorts', timestamp: now / 1000 - 600 }, { role: 'assistant', content: REPLY, timestamp: now / 1000 - 590 }, { role: 'user', content: 'Thanks', timestamp: now / 1000 - 580 }, { role: 'assistant', content: 'You are welcome.', timestamp: now / 1000 - 570 }] } : { session: ROW } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + url);
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}
// Where things are: the Android windows asked for, the Signal frames in Wizard (hash, shown), the chat in front.
const state = page => page.evaluate(sigUrl => {
  const shown = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const front = [...document.querySelectorAll('.desk')].find(d => { const r = d.getBoundingClientRect(); return r.width && Math.abs(r.left) < 5; });
  const frames = [...document.querySelectorAll('iframe')].filter(f => { try { return f.contentWindow.location.pathname === sigUrl; } catch (_) { return false; } })
    .map(f => ({ hash: f.contentWindow.location.hash, text: f.contentDocument?.getElementById('at')?.textContent || '', front: !!front && front.contains(f) }));
  const chats = Object.values(window.__wos.wins).find(w => w.app === 'chats');
  const thread = front?.querySelector('.ch-thread'), link = front?.querySelector('.bub a[href]');
  return { opens: window.__nativeOpens, frames, thread: chats?.thread || null, chatInFront: shown(thread) && shown(link), url: location.pathname + location.search };
}, SIGNAL.url);
const until = async (page, ok, ms = 6000) => { let s; for (let t = 0; t < ms; t += 150) { s = await state(page); if (ok(s)) return s; await nap(150); } return s; };

async function chatCase(browser, which) {
  const label = which === 'path' ? 'Signal Shorts' : 'Signal', stem = `chat-${which}-${EXPECT}`;
  const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
  const { context, page } = await boot(browser, entry, 'index.html?phone&session=' + ROW.id);
  try {
    const link = page.locator('.bub a[href]').filter({ visible: true, hasText: new RegExp('^' + label + '$') }).first();
    await link.waitFor({ timeout: 15000 }); await nap(800);
    entry.before = await state(page);
    await page.screenshot({ path: path.join(out, stem + '-0-chat.png') });
    await link.tap();
    if (EXPECT === 'broken') {
      entry.after = await until(page, s => s.opens.length > 0);
      assert.deepEqual(entry.after.opens.map(o => o[0]), ['wizard-signal'], 'main: the tap is handed to the Android app window: ' + JSON.stringify(entry.after));
      entry.pass = true; return;
    }
    const want = which === 'path' ? '#shorts' : '';
    entry.after = await until(page, s => s.frames.some(f => f.front && f.hash === want && f.text));
    await nap(400); entry.after = await state(page);
    await page.screenshot({ path: path.join(out, stem + '-1-signal-in-wizard.png') });
    assert.deepEqual(entry.after.opens, [], 'no Android app window is asked for: ' + JSON.stringify(entry.after));
    assert.ok(entry.after.frames.some(f => f.front && f.hash === want), `Signal is open inside Wizard${want ? ' on ' + want : ''}: ` + JSON.stringify(entry.after));
    if (want) assert.equal(entry.after.frames.find(f => f.front).text, 'Shorts', 'Signal shows its Shorts view');
    // Back (the Android Back key calls the shell's __wosNativeBack): one Back lands on the same chat again.
    entry.back = await page.evaluate(() => window.__wosNativeBack ? window.__wosNativeBack() : (window.__wos.onBack(), 'onBack'));
    entry.afterBack = await until(page, s => s.chatInFront && !s.frames.some(f => f.front));
    await page.screenshot({ path: path.join(out, stem + '-2-back-to-chat.png') });
    assert.equal(entry.afterBack.thread, ROW.id, 'Back lands on the same chat: ' + JSON.stringify(entry.afterBack));
    assert.ok(entry.afterBack.chatInFront, 'the chat is in front again: ' + JSON.stringify(entry.afterBack));
    assert.deepEqual(entry.afterBack.opens, [], 'still no Android app window');
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
  finally { await context.close(); }
}

async function outsideCase(browser) {
  const stem = `outside-${EXPECT}`, entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
  const { context, page } = await boot(browser, entry, 'index.html?phone&open=wizard-signal');
  try {
    entry.after = await until(page, s => s.opens.length > 0);
    assert.deepEqual(entry.after.opens, [['wizard-signal', '', 'Signal']], 'a link from outside Wizard (a notification) still opens the app window, once: ' + JSON.stringify(entry.after));
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await chatCase(browser, 'path');
    await chatCase(browser, 'open');
    if (EXPECT !== 'broken') await outsideCase(browser);
  } finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
