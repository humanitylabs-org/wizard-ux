'use strict';
// Links open in the installed Wizard app that handles them (humanitylabs-org/wizard-ux#3037, switch wizard/app-links).
// James, 16 Dec 2026: "When I'm in Wizard Messenger and someone sends a link to an X post and I tap it, it opens X.
// Could it open in our Wizard Social X reader instead?"
//
// Real browser, synthetic origin (no box is read or written), in the three layouts: phone 412x915, desktop 1440x900
// and desktop 900x800 (below ONE.from). The box's app list holds a stand-in Wizard Social that declares X post links
// (wizard.md opens_links -> /wizard/v1/apps opens_links) and a stand-in Messenger whose message links are plain
// target=_blank links, as the real Messenger draws them. window.open is recorded (the owner's browser).
//   on      : a chat reply's X post link and Messenger's X post link open Social's post page beside the chat (the
//             shell's sheet/pane), never the browser; its "x.com ↗" opens X; Social's own "Open in X" goes to X; an
//             ordinary link still goes to the browser.
//   off     : (everyone's default) the X link goes to the browser, as today.
//   stopped : Social's address answers 503 (a stopped app): the X link goes to the browser.
// QA_CASES=on,off,stopped  QA_LAYOUTS=phone,wide,narrow  QA_WEB=<other build>/web  QA_OUT=<dir> keeps screenshots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://app-links-3037.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'app-links-3037-evidence');
const CASES = (process.env.QA_CASES || 'on,off,stopped').split(',');
const LAYOUTS = { phone: { width: 412, height: 915 }, wide: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const ONLY = (process.env.QA_LAYOUTS || 'phone,wide,narrow').split(',');
fs.mkdirSync(out, { recursive: true });
const POST = 'https://x.com/jack/status/20', PLAIN = 'https://example.com/a';
const SOCIAL = { id: 'wizard-social', name: 'Wizard Social', url: '/wizard-social/', source: 'apps.json', type: 'service', status: 'running',
  opens_links: [{ match: 'https://x.com/*/status/*', open: '/?post={url}' }, { match: 'https://twitter.com/*/status/*', open: '/?post={url}' }] };
const MESSENGER = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', status: 'running' };
const SOCIAL_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wizard Social</title>
<body style="font:16px system-ui;margin:0;padding:20px;background:#15121f;color:#eee"><h2 id="who">Post</h2><p id="text"></p>
<a id="out" target="_blank" rel="noopener noreferrer" style="color:#b9a4ff">Open in X ↗</a><script>
const u = new URLSearchParams(location.search).get('post') || '';
document.getElementById('who').textContent = u ? 'Wizard Social · @' + (u.split('/')[3] || '') : 'Wizard Social feed';
document.getElementById('text').textContent = u ? 'just setting up my twttr' : '';
document.getElementById('out').href = u;
</script></body>`;
const MESSENGER_PAGE = `<!doctype html><meta charset="utf-8"><title>Messages</title><body style="font:16px system-ui;margin:0;padding:20px;background:#101418;color:#eee">
<h2>Anna</h2><p class="msg">Look at this: <a id="xpost" href="${POST}" target="_blank" rel="noopener noreferrer" style="color:#7cc4ff">${POST}</a></p></body>`;
const REAL = (process.env.QA_SOCIAL || '').replace(/\/$/, '');
const nap = ms => new Promise(r => setTimeout(r, ms)), iso = t => new Date(t).toISOString();
const report = [];

async function run(browser, caseName, layout) {
  const phone = layout === 'phone', stem = `${caseName}-${layout}`, entry = { stem, errors: [] }; report.push(entry);
  const now = Date.now();
  const row = { id: 'qa-3037', title: 'Jack\'s post', runtime: 'direct', status: 'completed', updated_at: iso(now - 4e5), updatedAt: iso(now - 4e5), last_active: now / 1000 - 390, message_count: 2, messageCount: 2, archived: false, preview: 'Here is the post' };
  const msgs = [{ role: 'user', content: 'Find the first post', timestamp: now / 1000 - 400 },
    { role: 'assistant', content: `Here it is: [the first post](${POST}). More on [the example page](${PLAIN}).`, timestamp: now / 1000 - 390 }];
  const context = await browser.newContext({ viewport: LAYOUTS[layout], isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ phone, on }) => {
      if (window !== top) return;
      window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; };
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/app-links': true } : {} }) })) localStorage.setItem(k, v);
    }, { phone, on: caseName !== 'off' });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? { migrations: { 'launcher-seed-v1': true } } : { ok: true } });
      if (p.startsWith(SOCIAL.url)) {
        if (caseName === 'stopped') return r.fulfill({ status: 503, contentType: 'text/html', body: '<p>Wizard Social is stopped</p>' });
        // QA_SOCIAL=http://127.0.0.1:<port>: the real Wizard Social (SOCIAL_BASE='' as installed) answers instead.
        if (REAL) return r.fulfill({ response: await r.fetch({ url: REAL + p.slice(SOCIAL.url.length - 1) + u.search }) });
        return p === SOCIAL.url ? r.fulfill({ contentType: 'text/html', body: SOCIAL_PAGE }) : r.fulfill({ json: {} });
      }
      if (p.startsWith(MESSENGER.url)) return p === MESSENGER.url ? r.fulfill({ contentType: 'text/html', body: MESSENGER_PAGE }) : r.fulfill({ json: {} });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [SOCIAL, MESSENGER] } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { version: 1, threads: {} } } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: {} });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { if (decodeURIComponent(m[1]) !== row.id) return r.fulfill({ status: 404, json: {} }); return r.fulfill({ json: m[2] ? { messages: msgs } : { session: row } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    const boot = async q => {
      await page.goto(origin + prefix + (phone ? 'index.html?phone&' : 'desktop.html?') + q);
      await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !WosExperience.state.busy, null, { timeout: 30000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      await page.waitForFunction(() => (window.WizCore?.apps?.('mobile')?.APPS || []).some(a => a.id === 'wizard-social' && a.opensLinks?.length), null, { timeout: 15000 });
      await nap(700);
    };
    // The Social page shown in the shell, its top bar's original-site button, and what went to the browser.
    const state = () => page.evaluate(() => {
      const f = [...document.querySelectorAll('iframe')].find(x => x.getClientRects().length && /^\/wizard-social\//.test((() => { try { return x.contentWindow.location.pathname; } catch (_) { return ''; } })()));
      let who = '', search = ''; try { who = f?.contentDocument?.getElementById('who')?.textContent || f?.contentDocument?.body?.innerText?.slice(0, 400) || ''; search = f?.contentWindow.location.search || ''; } catch (_) {}
      const sheet = f?.closest('.linksheet'), out = sheet?.querySelector('.ls-out');
      const r = f?.getBoundingClientRect();
      return { social: f ? { who, search, mode: sheet ? (sheet.classList.contains('pane') ? 'pane' : 'sheet') : 'other', left: Math.round(r.left), width: Math.round(r.width) } : null,
        out: out && out.getClientRects().length ? { text: out.textContent, label: out.getAttribute('aria-label') } : null, opened: window.__opened.slice(), tweaks: document.documentElement.dataset.tweaks || '' };
    });
    const until = async (ok, ms = 8000) => { let s; for (let t = 0; t < ms; t += 150) { s = await state(); if (ok(s)) return s; await nap(150); } return s; };
    const closeSheet = () => page.evaluate(() => { const b = [...document.querySelectorAll('.linksheet .ls-x')].find(x => x.getClientRects().length); b?.click(); });

    // 1. A chat reply's X post link.
    await boot('session=' + row.id);
    const link = text => page.locator('.bub a[href]').filter({ visible: true, hasText: text }).first();
    await link('the first post').waitFor({ timeout: 15000 }); await nap(500);
    await page.screenshot({ path: path.join(out, `${stem}-0-chat.png`) });
    if (phone) await link('the first post').tap(); else await link('the first post').click();
    if (caseName === 'on') {
      entry.chat = await until(s => s.social?.who.includes('@jack') && s.out);
      await nap(400); entry.chat = await state();
      await page.screenshot({ path: path.join(out, `${stem}-1-chat-link-in-social.png`) });
      assert.ok(entry.chat.social, `${stem}: the chat's X link opens Wizard Social in Wizard: ` + JSON.stringify(entry.chat));
      assert.equal(new URLSearchParams(entry.chat.social.search).get('post'), POST, 'at the declared address, with the tapped link');
      assert.deepEqual(entry.chat.opened, [], 'nothing went to the browser');
      assert.deepEqual(entry.chat.out, { text: 'x.com ↗', label: 'Open on x.com' }, 'the view offers the original site');
      // ↗ opens X itself
      await page.locator('.linksheet .ls-out').filter({ visible: true }).first().click(); await nap(300);
      assert.deepEqual((await state()).opened, [POST], 'x.com ↗ opens the post on X');
      await page.evaluate(() => { window.__opened.length = 0; });
      // Social's own "Open in X" (a plain target=_blank link in its page) goes to X, never back into Social.
      await page.frameLocator('.linksheet iframe >> visible=true').getByText('Open in X').first().click(); await nap(400);
      assert.deepEqual((await state()).opened, [POST], 'Social\'s own Open in X goes to X');
      await page.evaluate(() => { window.__opened.length = 0; });
      await closeSheet(); await nap(500);
      // An ordinary link still opens the way it did.
      if (phone) await link('the example page').tap(); else await link('the example page').click();
      entry.plain = await until(s => s.opened.length > 0, 4000);
      assert.deepEqual(entry.plain.opened, [PLAIN], 'an ordinary link opens as today');
      assert.equal(entry.plain.social, null, 'and no app');

      // 2. Messenger's X post link (its own target=_blank link, handed to the shell).
      await page.evaluate(() => { window.__opened.length = 0; });
      await boot('open=messenger');
      const msgr = page.frameLocator('iframe[src*="/messenger/"] >> visible=true');
      await msgr.locator('#xpost').waitFor({ timeout: 15000 }); await nap(400);
      await page.screenshot({ path: path.join(out, `${stem}-2-messenger.png`) });
      if (phone) await msgr.locator('#xpost').tap(); else await msgr.locator('#xpost').click();
      entry.messenger = await until(s => s.social?.who.includes('@jack'));
      await nap(400); entry.messenger = await state();
      await page.screenshot({ path: path.join(out, `${stem}-3-messenger-link-in-social.png`) });
      assert.ok(entry.messenger.social, `${stem}: Messenger's X link opens Wizard Social in Wizard: ` + JSON.stringify(entry.messenger));
      assert.deepEqual(entry.messenger.opened, [], 'nothing went to the browser');
    } else {
      entry.chat = await until(s => s.opened.length > 0, 6000);
      await page.screenshot({ path: path.join(out, `${stem}-1-chat-link.png`) });
      assert.deepEqual(entry.chat.opened, [POST], `${stem}: the X link opens X as today: ` + JSON.stringify(entry.chat));
      assert.equal(entry.chat.social, null, 'no Social view');
    }
    assert.deepEqual(entry.errors, [], 'browser errors');
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; await context.pages()[0]?.screenshot({ path: path.join(out, `${stem}-failure.png`) }).catch(() => {}); }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try { for (const c of CASES) for (const l of ONLY) await run(browser, c, l); }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
  const failed = report.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.length, passed: report.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 3).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
