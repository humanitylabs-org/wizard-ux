'use strict';
// Chat Copy keeps the message's Markdown source (humanitylabs-org/wizard-ux#2810): tapping Copy under a reply, and the
// Copy on a quote inside it, puts the exact Markdown on the clipboard as text/markdown and as a
// <!--wizard-markdown:BASE64--> comment at the end of text/html, while text/plain stays the readable "• " version.
// Real browser, phone (412x915) and desktop (1440x900) shells, a disposable synthetic transport (no box is read or
// written). Agent parity: the same reply in a routed thread of each kind (a host profile, a container and a restricted
// agent, served by /sessions?agent=) copies the same way.
// QA_EXPECT=broken (QA_WEB=<main checkout>/web) asserts main carries no Markdown source.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://copy-md-source.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'copy-md-source-evidence');
const EXPECT = process.env.QA_EXPECT || 'fixed';
const APP = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const PAGE = '<!doctype html><meta charset="utf-8"><title>Messenger</title><body style="font:16px system-ui;padding:24px"><h1 id="at">Messenger (stand-in)</h1></body>';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROW = { id: 'qa-t2810', title: 'Inbox reminder', runtime: 'direct', status: 'completed', updated_at: iso(now - 36e5), updatedAt: iso(now - 36e5), last_active: (now - 36e5) / 1000, message_count: 4, messageCount: 4, archived: false, preview: 'Chat' };
const QUOTE = 'Ship the **draft** 🚀\nสวัสดี';
const REPLY = ['## Launch plan 🚀', '', 'Some **bold**, `code` and ภาษาไทย.', '', '- first item', '- second *item*', '  - nested', '', '1. one', '2. two', '', ...QUOTE.split('\n').map(l => '> ' + l), '', 'MARK-2810 end.'].join('\n');
const RECORD = () => { window.__clip = []; const set = DataTransfer.prototype.setData; DataTransfer.prototype.setData = function (t, v) { window.__clip.push([t, String(v)]); return set.call(this, t, v); }; };
const KINDS = [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']];
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  ...KINDS.map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }))];
const routedRow = id => ({ ...ROW, id: 'qa-cmd-' + id, title: 'Reminder from ' + id });
const report = { origin, web, expect: EXPECT, cases: [] };

async function boot(browser, entry, url, phone) {
  const context = await browser.newContext((phone ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' }));
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ app }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    localStorage.setItem('wux.apps.v1', JSON.stringify([app]));
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
  }, { app: APP });
  await context.addInitScript(RECORD);
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
    if (p === APP.url || p === APP.url + 'index.html') return r.fulfill({ body: PAGE, contentType: 'text/html' });
    if (p.startsWith(APP.url)) return r.fulfill({ json: {} });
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
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [APP] } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    const agent = u.searchParams.get('agent'), kind = KINDS.find(([id]) => id === agent);
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: kind ? [routedRow(agent)] : [ROW], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    const routed = m && KINDS.find(([id]) => decodeURIComponent(m[1]) === 'qa-cmd-' + id);
    if (routed) { entry.routedReads.push(routed[0] + ':' + (agent || ''));
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Plan the launch', timestamp: now / 1000 - 600 }, { role: 'assistant', content: REPLY, timestamp: now / 1000 - 590 }] } : { session: routedRow(routed[0]) } }); }
    if (m) { if (decodeURIComponent(m[1]) !== ROW.id) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Plan the launch', timestamp: now / 1000 - 600 }, { role: 'assistant', content: REPLY, timestamp: now / 1000 - 590 }, { role: 'user', content: 'Thanks', timestamp: now / 1000 - 580 }, { role: 'assistant', content: 'You are welcome.', timestamp: now / 1000 - 570 }] } : { session: ROW } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + url);
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 })
    .catch(async e => { console.error(await page.evaluate(() => JSON.stringify({ wos: !!window.__wos, wel: window.WosWelcome?.active, tw: window.WosExperience?.state.tweaks.length, busy: window.WosExperience?.state.busy }))); console.error(JSON.stringify(entry)); throw e; });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}
const clip = page => page.evaluate(() => { const c = window.__clip.splice(0), last = t => (c.filter(x => x[0] === t).pop() || [])[1]; return { md: last('text/markdown'), html: last('text/html') || '', text: last('text/plain') || '' }; });
const decode = html => { const m = /<!--wizard-markdown:([A-Za-z0-9+/=]+)-->$/.exec(html); return m ? Buffer.from(m[1], 'base64').toString('utf8') : null; };
async function run(browser, phone, kind) {
  const stem = `${phone ? 'phone' : 'desk'}${kind ? '-' + kind : ''}-${EXPECT}`, entry = { stem, errors: [], refused: [], routedReads: [] }; report.cases.push(entry);
  const { context, page } = await boot(browser, entry, kind ? (phone ? 'index.html?phone' : 'desktop.html') : 'index.html?' + (phone ? 'phone&' : '') + 'session=' + ROW.id, phone);
  try {
    if (kind) {
      // A routed thread is opened from its row in the Chats list, as the owner does.
      await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
      const row = page.locator(`.ch-list [data-chopen="qa-cmd-${kind}"]`).filter({ visible: true }).first();
      await row.waitFor({ timeout: 15000 }); await row.click();
    }
    const msg = page.locator('.msg').filter({ hasText: 'MARK-2810' }).filter({ visible: true }).last();
    await msg.waitFor({ timeout: 15000 }); await nap(800);
    await page.screenshot({ path: path.join(out, stem + '-0-chat.png') });
    // Message Copy, as the owner taps it.
    await clip(page);
    const copy = msg.locator('[data-mcopy]').first();
    if (phone) await copy.tap(); else await copy.click();
    await nap(300); entry.message = await clip(page);
    // Copy on the quote inside the reply.
    const qc = msg.locator('[data-quotecopy]').first();
    await qc.evaluate(b => b.click()); await nap(300); entry.quote = await clip(page);
    await page.screenshot({ path: path.join(out, stem + '-1-copied.png') });
    for (const [name, c] of [['message', entry.message], ['quote', entry.quote]]) {
      assert.ok(/• first item|Ship the/.test(c.text) && !/\*\*|##|^> /m.test(c.text), `${name} Copy: text/plain is the readable version: ` + JSON.stringify(c.text));
      if (EXPECT === 'broken') { assert.ok(!c.md && decode(c.html) === null, `main: ${name} Copy carries no Markdown: ` + JSON.stringify(c)); continue; }
      const want = name === 'message' ? REPLY : QUOTE;
      assert.equal(c.md, want, `${name} Copy: text/markdown is the source byte for byte`);
      assert.equal(decode(c.html), want, `${name} Copy: the HTML marker decodes to the source: ` + c.html.slice(-200));
      assert.equal(c.html.split('<!--wizard-markdown:').length, 2, `${name} Copy: exactly one marker`);
    }
    if (kind) assert.ok(entry.routedReads.includes(kind + ':' + kind), 'the thread was read through its routed agent: ' + entry.routedReads.join(','));
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try { for (const phone of [true, false]) for (const kind of [null, ...KINDS.map(k => k[0])]) await run(browser, phone, kind); }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
