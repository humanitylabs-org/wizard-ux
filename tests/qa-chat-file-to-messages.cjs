'use strict';
// A PDF or photo an agent sent in Chats goes to Messages (humanitylabs-org/wizard-os#1855), in a browser that has never
// opened Messages: open the file, Share, Messages is listed, tap it, and the file itself arrives in Messages' own
// "Send to…" step. Messenger's old share-files switch is gone from the switch catalog, as on every current box.
// The real shells (phone, desktop wide, desktop narrow) in a real browser; synthetic transport, no box is read or written.
// The Messages page is a stand-in that registers through the real app-client.js exactly as Messenger does.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-chat-file-to-messages.cjs   (QA_OUT=<dir>: screenshots)
//   QA_WEB=<main checkout>/web QA_EXPECT=broken: asserts main never lists Messages for the file.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-file-to-messages.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || '';
const EXPECT = process.env.QA_EXPECT || 'fixed';
if (out) fs.mkdirSync(out, { recursive: true });
const APP = { id: 'messenger', name: 'Messages', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const PAGE = `<!doctype html><meta charset="utf-8"><title>Messages</title><script src="${prefix}core/app-client.js"></script>
<body style="font:16px system-ui;padding:16px;background:#fff;color:#111"><h3>Messages</h3><div id="to"></div><div id="tray"></div><script>
window.got = null;
WizardApp.share.receive({ accepts: ['text', 'url', 'image', 'file'], receive: item => new Promise(done => {
  const to = document.getElementById('to'); to.innerHTML = '<p>Send to…</p><button type="button" id="ana">Ana</button>';
  document.getElementById('ana').onclick = async () => { to.innerHTML = '<p>Ana</p>'; const b = new Uint8Array(await item.file.arrayBuffer());
    window.got = { kind: item.kind, name: item.name, mime: item.mime, bytes: [...b] }; document.getElementById('tray').textContent = '📎 ' + item.name; done(true); };
}) });
WizardApp.ready?.();
</script></body>`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const FILES = [{ id: 'a'.repeat(32), name: 'invoice.pdf', kind: 'file', mime: 'application/pdf', body: PDF, open: '.mcard' }, { id: 'b'.repeat(32), name: 'receipt.png', kind: 'image', mime: 'image/png', body: PNG, open: '.mimg' }];
const now = Date.now(), iso = new Date(now - 36e5).toISOString();
const ROW = { id: 'qa-t1855', title: 'Invoice', runtime: 'direct', status: 'completed', updated_at: iso, updatedAt: iso, last_active: (now - 36e5) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Chat' };
const MESSAGES = [
  { role: 'user', content: 'Send me the invoice', timestamp: now / 1000 - 600 },
  { role: 'assistant', content: `Here it is.\n<helm_attachments>${JSON.stringify({ items: FILES.map(f => ({ id: f.id, name: f.name, mime: f.mime, bytes: f.body.length })) })}</helm_attachments>`, timestamp: now / 1000 - 590 },
];
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };

async function run(browser, shell, file) {
  const phone = shell === 'phone', errors = [], writes = [];
  const context = await browser.newContext({ viewport: SIZES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(app => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    localStorage.setItem('wux.apps.v1', JSON.stringify([app]));
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
  }, APP);
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    const sent = FILES.find(f => p.startsWith('/wizard/attachments/' + f.id));
    if (sent) return r.fulfill({ body: sent.body, contentType: sent.mime });
    if (p === APP.url) return r.fulfill({ body: PAGE, contentType: 'text/html' });
    if (p.startsWith(APP.url)) return r.fulfill({ json: {} });
    if (!['GET', 'HEAD'].includes(method)) {
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      writes.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p === prefix + 'store-install/_feature-switches') return r.fulfill({ json: { switches: [{ id: 'messenger:forward-to-chat', kind: 'app', app: 'messenger', on: false }], apps: [{ id: 'messenger', name: 'Messages', ok: true }] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
    }
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [APP] } });
    if (p.startsWith('/wizard/v1/pages/')) return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS, defaultAgentId: 'hermes' } });
    if (/\/sessions$/.test(p)) return r.fulfill({ json: { sessions: [ROW], total: 1 } });
    const m = p.match(/\/sessions\/([^/]+)(\/messages)?$/);
    if (m) return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: ROW } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  const shot = name => out ? page.screenshot({ path: path.join(out, `${EXPECT}-${shell}-${file.kind}-${name}.png`) }) : null;
  const tap = l => (phone ? l.tap() : l.click());
  try {
    await page.goto(origin + prefix + (phone ? 'index.html?phone&' : 'index.html?') + 'session=' + ROW.id);
    await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    const card = page.locator(file.open).filter({ visible: true }).last(); await card.waitFor({ timeout: 15000 });
    await page.waitForTimeout(800); await shot('1-chat'); await tap(card);
    const share = page.locator('[data-mv="share"]'); await share.waitFor({ timeout: 8000 }); await page.waitForTimeout(800); await shot('2-open');
    await tap(share); await page.waitForTimeout(1500); await shot('3-share');
    const target = page.locator('.wos-share.on [data-shs-app="messenger"]').first(), listed = await target.count();
    if (EXPECT === 'broken') { assert.equal(listed, 0, 'main: Messages is not in the share list'); return; }
    assert.equal(listed, 1, 'Messages is in the share list');
    await tap(target);
    await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.src.includes('/messenger/')), null, { timeout: 10000 });
    const frame = page.frames().find(f => f.url().includes('/messenger/')), ana = frame.locator('#ana');
    await ana.waitFor({ timeout: 10000 }); await page.waitForTimeout(600); await shot('4-send-to');
    await tap(ana); await frame.waitForFunction(() => window.got); await shot('5-attached');
    const got = await frame.evaluate(() => window.got);
    assert.deepEqual({ ...got, bytes: Buffer.from(got.bytes).toString('base64') }, { kind: file.kind, name: file.name, mime: file.mime, bytes: file.body.toString('base64') }, 'the file itself arrived');
    assert.deepEqual(errors, [], 'no page errors');
  } catch (e) { await shot('failure'); console.error(writes.join(' ')); throw e; } finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch(); let failed = 0;
  for (const shell of Object.keys(SIZES)) for (const file of FILES) {
    try { await run(browser, shell, file); console.log(`ok   ${shell} ${file.name} (${EXPECT})`); } catch (e) { failed++; console.log(`FAIL ${shell} ${file.name}: ${String(e.message).split('\n').slice(0, 6).join(' | ')}`); }
  }
  await browser.close(); process.exitCode = failed ? 1 : 0;
})();
