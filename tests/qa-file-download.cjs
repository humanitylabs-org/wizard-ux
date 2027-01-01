'use strict';
// The ⤓ on a file an agent sent in Chats (humanitylabs-org/wizard-ux#3387): it downloads the original file from the tap
// itself, and nothing says "Saved" unless the client confirmed it. The real shells in a real browser, on a synthetic
// box served over real HTTP, so the browser's own downloads do the work. For each shell and kind of agent:
//  1. the browser keeps the file: same name, same bytes, no "Saved" claim;
//  2. the browser ignores the download: no "Saved" anywhere (card, viewer button, viewer's Share fallback);
//  3. a client that drops a download which starts after the tap has gone cold, on a slow box: the file still arrives.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-file-download.cjs
//   QA_WEB=<another web/ dir, e.g. main's>; QA_OUT=<dir>: screenshots; QA_SHELLS=phone,desktop,narrow
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const prefix = '/wizard-os-home/', web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const now = Date.now(), iso = new Date(now - 36e5).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const chat = (c, id, name, agent) => ({ name, agent, file: c.repeat(32), body: Buffer.from(`# ${name}\n\nThe original file, naïve ✓ ${id}\n`),
  row: { id, title: name, runtime: 'direct', status: 'completed', updated_at: iso, updatedAt: iso, last_active: (now - 36e5) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Chat', ...(agent ? { agent } : {}) } });
const CHATS = [chat('a', 'qa-host', 'launch-plan.md', ''), chat('b', 'qa-helper', 'helper-notes.md', 'helper'), chat('c', 'qa-sealed', 'sealed-notes.md', 'private')];
const agent = (id, label, privacy, runtime) => ({ id, label, harness: 'hermes', privacy, is_default: id === 'hermes', status: 'running', appearance: { glyph: 'w', hue: 260 }, ...(runtime ? { runtime: { kind: runtime } } : {}) });
const AGENTS = [agent('hermes', 'Wizard QA', 'standard'), agent('helper', 'Helper', 'standard', 'external'), agent('private', 'Private', 'private', 'container')];
const messages = c => [{ role: 'user', content: 'Send me the file', timestamp: (now - 361e4) / 1000 },
  { role: 'assistant', content: `Here it is.\n<helm_attachments>${JSON.stringify({ items: [{ id: c.file, name: c.name, mime: 'text/markdown', bytes: c.body.length }] })}</helm_attachments>`, timestamp: (now - 36e5) / 1000 }];
let slow = 0;
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, json = (b, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(b)); };
  const sent = CHATS.find(c => p.startsWith('/wizard/attachments/' + c.file));
  if (sent) { await nap(slow); // the headers Agent Service sends for a Markdown attachment
    r.writeHead(200, { 'content-type': 'text/markdown', 'content-length': sent.body.length, 'content-disposition': `attachment; filename="${sent.name}"`, 'x-content-type-options': 'nosniff' }); return r.end(sent.body); }
  if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': true } });
  if (!['GET', 'HEAD'].includes(q.method)) return json({ error: 'Synthetic fixture refuses this write' }, 405);
  if (p === prefix + 'installed-apps.json' || p === '/wizard/v1/apps') return json({ apps: [] });
  if (p.startsWith(prefix)) {
    const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
    if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(abs)] || 'application/octet-stream' }); return r.end(fs.readFileSync(abs));
  }
  if (p === '/wizard/v1/agents') return json({ agents: AGENTS, defaultAgentId: 'hermes' });
  const scope = u.searchParams.get('agent') || '';
  if (/\/sessions$/.test(p)) return json({ sessions: CHATS.map(c => c.row).filter(s => (s.agent || '') === (scope === 'hermes' ? '' : scope)), total: CHATS.length });
  const m = p.match(/\/sessions\/([^/]+)(\/messages)?$/), c = m && CHATS.find(x => x.row.id === m[1]);
  if (c) return json(m[2] ? { messages: messages(c) } : { session: c.row });
  return json(ownerRead(p));
});
async function boot(browser, base, shell, c, { ignores = false, cold = false } = {}) {
  const phone = shell === 'phone', context = await browser.newContext({ viewport: SIZES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', acceptDownloads: true });
  await context.addInitScript(({ shell, cold }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
    window.__said = []; // every notice the owner was shown
    addEventListener('DOMContentLoaded', () => new MutationObserver(() => { const t = document.querySelector('#toast')?.textContent; if (t && window.__said.at(-1) !== t) window.__said.push(t); }).observe(document.body, { childList: true, subtree: true, characterData: true }));
    if (!cold) return;
    let tap = false; for (const t of ['pointerdown', 'click']) addEventListener(t, e => { if (e.isTrusted) { tap = true; setTimeout(() => { tap = false; }, 0); } }, true);
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && !tap) return; click.call(this); };
  }, { shell: phone ? 'phone' : 'desktop', cold });
  const page = await context.newPage(), errors = [], files = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('download', d => files.push(d));
  await page.goto(`${base}${prefix}index.html?${phone ? 'phone&' : ''}session=${c.row.id}${c.agent ? '&agent=' + c.agent : ''}`);
  const arrow = page.locator('.mfile .mdl').filter({ visible: true }).last();
  await arrow.waitFor({ timeout: 30000 }); await page.waitForTimeout(800);
  if (ignores) { const s = await context.newCDPSession(page); await s.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}); await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: (await s.send('Target.getTargetInfo')).targetInfo.browserContextId }); }
  return { context, page, errors, files, arrow, said: () => page.evaluate(() => window.__said), tap: l => (phone ? l.tap() : l.click()) };
}
const noClaim = (words, where) => assert.ok(!words.some(w => /\bsaved\b/i.test(w)), `${where} must not say Saved: ${JSON.stringify(words)}`);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(); let failed = 0;
  const check = async (name, fn) => { try { console.log(`ok   ${name}: ${await fn()}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 4).join(' | ')}`); } };
  for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',')) {
    const shot = (s, n) => out ? s.page.screenshot({ path: path.join(out, `${shell}-${n}.png`) }) : null;
    for (const c of CHATS) await check(`${shell} ${c.agent || 'host'}: the original file arrives`, async () => {
      slow = 0; const s = await boot(browser, base, shell, c);
      try {
        await s.tap(s.arrow); await nap(700); if (!c.agent) await shot(s, 'arrow'); await nap(500);
        assert.equal(s.files.length, 1, 'one download'); assert.equal(s.files[0].suggestedFilename(), c.name); assert.deepEqual(fs.readFileSync(await s.files[0].path()), c.body);
        const said = await s.said(); noClaim(said, 'the notice'); assert.ok(said.length, 'the tap is answered'); assert.deepEqual(s.errors, []); return JSON.stringify(said);
      } finally { await s.context.close(); }
    });
    await check(`${shell}: a browser that ignores the download never reads Saved`, async () => {
      const s = await boot(browser, base, shell, CHATS[0], { ignores: true }), words = [];
      try {
        await s.tap(s.arrow); await nap(900);
        await s.tap(s.page.locator('.mfile .mcard').filter({ visible: true }).last());
        for (const k of ['save', 'share']) { const b = s.page.locator(`.mviewer [data-mv="${k}"]`).filter({ visible: true }).first(); await b.waitFor({ timeout: 5000 });
          if (k === 'share') await s.page.evaluate(() => { window.WosShareSheet = undefined; navigator.canShare = () => false; });
          await s.tap(b); for (let i = 0; i < 12; i++) { words.push(await b.textContent()); await nap(100); } await shot(s, 'viewer-' + k); await nap(2000); }
        const said = await s.said(); noClaim([...said, ...words], 'a download the browser ignored'); return JSON.stringify([...new Set([...said, ...words])]);
      } finally { await s.context.close(); }
    });
    await check(`${shell}: a client that drops a download started after the tap, slow box`, async () => {
      slow = 1500; const s = await boot(browser, base, shell, CHATS[0], { cold: true });
      try { await s.tap(s.arrow); await nap(3500); noClaim(await s.said(), 'the notice'); assert.equal(s.files.length, 1, 'the file arrives'); assert.deepEqual(fs.readFileSync(await s.files[0].path()), CHATS[0].body); return s.files[0].suggestedFilename(); }
      finally { slow = 0; await s.context.close(); }
    });
  }
  await browser.close(); server.close(); console.log(failed ? `${failed} failed` : 'all checks passed'); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
