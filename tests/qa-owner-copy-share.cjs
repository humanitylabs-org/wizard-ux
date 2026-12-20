'use strict';
// Copy and Share under the owner's own messages (humanitylabs-org/wizard-ux#3177): the owner's text bubble carries the
// same Copy and Share as agent replies. Copy puts the exact typed text on the clipboard (text/markdown = the source);
// Share opens Wizard's share sheet with that text (no "From Wizard:" line: these are his words), and Other apps hands
// it to navigator.share. A photo-only owner message has no text buttons; agent reply Copy/Share are unchanged.
// Real browser, synthetic transport (no box is read or written): phone 412x915, desktop 1440x900, the desktop
// narrow phone-bar window (900x900), in Nebula (dark) and Obsidian Light. Agent parity: the same thread routed to a
// host profile, a container and a restricted agent (served by /sessions?agent=, opened from the Chats list as the owner
// does) on phone and desktop copies and shares the same way.
// QA_EXPECT=broken (QA_WEB=<main checkout>/web) asserts main has no Copy/Share under the owner's message.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://owner-copy-share.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'owner-copy-share-evidence');
const EXPECT = process.env.QA_EXPECT || 'fixed';
const APP = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const PAGE = '<!doctype html><meta charset="utf-8"><title>Messenger</title><body><h1>Messenger (stand-in)</h1></body>';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROW = { id: 'qa-t3177', title: 'Shopping', runtime: 'direct', status: 'completed', updated_at: iso(now - 36e5), updatedAt: iso(now - 36e5), last_active: (now - 36e5) / 1000, message_count: 5, messageCount: 5, archived: false, preview: 'Chat' };
const MINE = 'Remind me to **call Ana** at 5 🚀\n\n- milk\n- eggs (OWN-3177)';
const PLAIN = 'Pick up the parcel, then call Ana at 5.\nPLAIN-3177 ok?';
const REPLY = 'Done: I will remind you at **5 pm**. REPLY-3177';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const MESSAGES = [
  { role: 'user', content: [{ type: 'image_url', image_url: { url: PNG } }], timestamp: now / 1000 - 700 },
  { role: 'assistant', content: 'Nice photo.', timestamp: now / 1000 - 690 },
  { role: 'user', content: MINE, timestamp: now / 1000 - 600 },
  { role: 'assistant', content: REPLY, timestamp: now / 1000 - 590 },
  { role: 'user', content: PLAIN, timestamp: now / 1000 - 500 },
  { role: 'assistant', content: 'Noted.', timestamp: now / 1000 - 490 },
];
const KINDS = [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']];
const AGENTS = [{ id: 'hermes', label: 'Wizard QA', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  ...KINDS.map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }))];
const routedRow = id => ({ ...ROW, id: 'qa-ocs-' + id, title: 'Shopping via ' + id });
const SPY = () => {
  window.__clip = []; window.__shared = [];
  const set = DataTransfer.prototype.setData; DataTransfer.prototype.setData = function (t, v) { window.__clip.push([t, String(v)]); return set.call(this, t, v); };
  Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.__shared.push(d); } });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
};
const report = { origin, web, expect: EXPECT, cases: [] };
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');

async function boot(browser, entry, shell, skin, kind) {
  const phone = shell === 'phone';
  const vp = phone ? { width: 412, height: 915 } : shell === 'narrow' ? { width: 900, height: 900 } : { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ app, skin }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    localStorage.setItem('wux.apps.v1', JSON.stringify([app]));
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, { app: APP, skin });
  await context.addInitScript(SPY);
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
    const agent = u.searchParams.get('agent'), routedList = KINDS.find(([id]) => id === agent);
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: routedList ? [routedRow(agent)] : [ROW], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    const routed = m && KINDS.find(([id]) => decodeURIComponent(m[1]) === 'qa-ocs-' + id);
    if (routed) { entry.routedReads.push(routed[0] + ':' + (agent || '')); return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: routedRow(routed[0]) } }); }
    if (m) { if (decodeURIComponent(m[1]) !== ROW.id) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: MESSAGES } : { session: ROW } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (kind ? (phone ? 'index.html?phone' : 'desktop.html') : (phone ? 'index.html?phone&' : 'index.html?') + 'session=' + ROW.id));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 20000 });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}
const clip = page => page.evaluate(() => { const c = window.__clip.splice(0), last = t => (c.filter(x => x[0] === t).pop() || [])[1]; return { md: last('text/markdown'), text: last('text/plain') || '' }; });
const tap = (phone, l) => (phone ? l.tap() : l.click());
async function share(page, phone, btn) {
  await tap(phone, btn);
  const other = page.locator('[data-shs-other]').filter({ visible: true }).first();
  await other.waitFor({ timeout: 5000 });
  const sheet = await page.locator('.shs, [class*="shs"]').filter({ visible: true }).first().innerText().catch(() => '');
  await other.click(); await nap(400);
  return { sheet, shared: await page.evaluate(() => window.__shared.splice(0)) };
}
async function run(browser, shell, skin, kind) {
  const phone = shell === 'phone', stem = `${shell}-${skin}${kind ? '-' + kind : ''}-${EXPECT}`, entry = { stem, errors: [], refused: [], routedReads: [] }; report.cases.push(entry);
  const { context, page } = await boot(browser, entry, shell, skin, kind);
  try {
    if (kind) {
      // A routed thread is opened from its row in the Chats list, as the owner does.
      await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
      const row = page.locator(`.ch-list [data-chopen="qa-ocs-${kind}"]`).filter({ visible: true }).first();
      await row.waitFor({ timeout: 15000 }); await row.click();
    }
    const mine = page.locator('.msg.u').filter({ hasText: 'OWN-3177' }).filter({ visible: true }).last();
    await mine.waitFor({ timeout: 15000 }); await nap(800);
    await mine.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, stem + '-0-thread.png') });
    const own = { copy: mine.locator('.mmeta [data-mcopy]'), share: mine.locator('.mmeta [data-mshare]') };
    if (EXPECT === 'broken') {
      assert.equal(await own.copy.count() + await own.share.count(), 0, 'main: no Copy/Share under the owner message');
      entry.pass = true; return;
    }
    assert.equal(await own.copy.count(), 1, 'one Copy under the owner message');
    assert.equal(await own.share.count(), 1, 'one Share under the owner message');
    assert.ok(await own.copy.isVisible() && await own.share.isVisible(), 'owner Copy and Share are visible');
    assert.equal((await own.copy.innerText()).trim(), 'Copy'); assert.equal((await own.share.innerText()).trim(), 'Share');
    // Same look as the reply's buttons: same icon, same computed style.
    const reply = page.locator('.msg.a').filter({ hasText: 'REPLY-3177' }).filter({ visible: true }).last();
    const look = l => l.evaluate(b => { const s = getComputedStyle(b); return { svg: b.querySelector('svg')?.outerHTML, font: s.fontSize + ' ' + s.fontWeight, pad: s.padding, color: s.color }; });
    assert.deepEqual(await look(own.copy), await look(reply.locator('[data-mcopy]')), 'owner Copy looks like reply Copy');
    assert.deepEqual(await look(own.share), await look(reply.locator('[data-mshare]')), 'owner Share looks like reply Share');
    // Right-aligned under the owner bubble: the meta row (time, Copy, Share, Reply) ends at the bubble's right edge.
    const bb = await mine.locator('.bub').boundingBox(), last = await mine.locator('.mmeta > :last-child').boundingBox(), sb = await own.share.boundingBox();
    assert.ok(Math.abs((bb.x + bb.width) - (last.x + last.width)) < 16 && sb.x > bb.x + bb.width / 2 - 200, `meta row ends at the bubble's right edge: bubble ${bb.x + bb.width}, row ${last.x + last.width}`);
    // Copy: the exact text, Markdown source included; then paste into the composer.
    await clip(page); await tap(phone, own.copy); await nap(300); entry.copy = await clip(page);
    assert.equal(entry.copy.md, MINE, 'owner Copy: text/markdown is the typed text byte for byte');
    assert.ok(/call Ana/.test(entry.copy.text) && !/\*\*/.test(entry.copy.text), 'owner Copy: text/plain is the readable version: ' + entry.copy.text);
    await page.waitForFunction(() => /Copied/.test(document.body.innerText), null, { timeout: 3000 });
    await page.screenshot({ path: path.join(out, stem + '-1-copied.png') });
    // Share: Wizard's sheet with the text, Other apps -> navigator.share with exactly that text.
    entry.share = await share(page, phone, own.share);
    assert.equal(entry.share.shared.length, 1, 'navigator.share called once'); assert.equal(entry.share.shared[0].text, MINE, 'owner Share: the typed text, no From line');
    // A plain owner message: Copy, then paste into the composer with the keyboard, gives the exact words.
    const plain = page.locator('.msg.u').filter({ hasText: 'PLAIN-3177' }).filter({ visible: true }).last();
    await plain.scrollIntoViewIfNeeded(); await tap(phone, plain.locator('.mmeta [data-mcopy]')); await nap(400);
    const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
    await ta.click(); await ta.fill(''); await page.keyboard.press('Control+V'); await nap(300);
    entry.pasted = await ta.inputValue();
    assert.equal(entry.pasted, PLAIN, 'pasted into the composer: the exact message text');
    await ta.fill('');
    // Photo-only owner message: no text buttons.
    const photo = page.locator('.msg.u').filter({ has: page.locator('img') }).filter({ hasNotText: 'OWN-3177' }).first();
    if (await photo.count()) assert.equal(await photo.locator('[data-mcopy],[data-mshare]').count(), 0, 'photo-only owner message has no Copy/Share');
    else entry.photoNote = 'photo-only owner message not drawn as .msg.u with img';
    // Agent reply Copy/Share unchanged.
    await clip(page); await tap(phone, reply.locator('[data-mcopy]')); await nap(300);
    assert.equal((await clip(page)).md, REPLY, 'reply Copy unchanged');
    const rs = await share(page, phone, reply.locator('[data-mshare]'));
    assert.ok(/^From .+:\n\n/.test(rs.shared[0]?.text || '') && rs.shared[0].text.endsWith(REPLY), 'reply Share unchanged (From line): ' + JSON.stringify(rs.shared));
    if (kind) assert.ok(entry.routedReads.includes(kind + ':' + kind), 'the thread was read through its routed agent: ' + entry.routedReads.join(','));
    assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
  finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) await run(browser, shell, skin, null);
    for (const shell of SHELLS.filter(s => s !== 'narrow')) for (const [kind] of KINDS) await run(browser, shell, SKINS[0], kind);
  }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' | ')) }));
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
