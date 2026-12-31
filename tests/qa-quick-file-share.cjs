'use strict';
// Chat files to people in fewer taps (humanitylabs-org/wizard-os#1856, switch wizard/quick-file-share).
//  1. A file card in Chats has Share beside Download: the same share list as the viewer's Share.
//  2. In the real Messenger, + offers From AI chats and From Wizard Files: the picked file waits in the message box.
//  3. Switch off: no Share on the card and the + menu as it was.
// The real shells (phone, desktop wide and narrow) and the real Messenger page in a real browser; synthetic boxes only.
//   QA_PLAYWRIGHT=<path to playwright> QA_MESSENGER=<wizard-messenger checkout> node tests/qa-quick-file-share.cjs
//   QA_BOUNDARY=1: the same with Messages sandboxed. QA_OUT=<dir>: screenshots. QA_SHELLS=phone,desktop,narrow
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), origin = 'https://quick-file-share.test', prefix = '/wizard-os-home/', web = path.join(repo, 'web');
const messenger = path.join(path.resolve(process.env.QA_MESSENGER), 'static'), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const APP = { id: 'messenger', name: 'Messages', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const PDF = Buffer.from('%PDF-1.4 synthetic invoice'), PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const file = (c, name, mime, body) => ({ id: c.repeat(32), name, mime, body });
const now = Date.now();
const row = (id, title, ago, agent) => { const at = now - ago * 36e5, iso = new Date(at).toISOString(); return { id, title, runtime: 'direct', status: 'completed', updated_at: iso, updatedAt: iso, last_active: at / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Chat', ...(agent ? { agent } : {}) }; };
const CHATS = [
  { row: row('qa-invoice', 'Invoice for Ann', 1), files: [file('a', 'invoice.pdf', 'application/pdf', PDF)] },
  { row: row('qa-quote', 'Paint quote', 3, 'helper'), files: [file('d', 'quote.pdf', 'application/pdf', Buffer.from('%PDF-1.4 helper'))] },
  { row: row('qa-trip', 'Trip plan', 5), files: [file('b', 'map.png', 'image/png', PNG)] },
  { row: row('qa-sealed', 'Lab results', 9, 'private'), files: [file('c', 'lab-results.pdf', 'application/pdf', Buffer.from('%PDF-1.4 sealed lab'))] },
];
const ALL = CHATS.flatMap(c => c.files);
const messages = c => [{ role: 'user', content: 'Send me the file', timestamp: Date.parse(c.row.updated_at) / 1000 - 10 },
  { role: 'assistant', content: `Here it is.\n<helm_attachments>${JSON.stringify({ items: c.files.map(f => ({ id: f.id, name: f.name, mime: f.mime, bytes: f.body.length })) })}</helm_attachments>`, timestamp: Date.parse(c.row.updated_at) / 1000 }];
const FOLDERS = { '': [{ name: 'Contracts', is_dir: true, size: 0 }, { name: 'huge.mov', is_dir: false, size: 90 * 1048576 }], Contracts: [{ name: 'lease.pdf', is_dir: false, size: PDF.length }] };
const agent = (id, label, privacy) => ({ id, label, harness: 'hermes', privacy, is_default: id === 'hermes', status: 'running', appearance: { glyph: 'w', hue: 260 }, model: { provider: 'tinfoil', model: 'glm-5-3' }, permissions: { files: 'own' } });
const AGENTS = [agent('hermes', 'Wizard QA', 'standard'), { ...agent('helper', 'Helper', 'standard'), runtime: { kind: 'external' } }, { ...agent('private', 'Private', 'private'), runtime: { kind: 'container' }, permissions: { files: 'none' } }];
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
const L = require(path.join(messenger, 'app.js'));
// Messenger's own box: one Telegram chat and a small drafts server (staged files upload to the chat's draft).
function messengerBox() {
  const ann = { id: 'ann', display_name: 'Ann Lee', avatar: null, identities: [{ id: 'ann-i', network: 'telegram', kind: 'person', label: 'Ann Lee' }], labels: [], unread: 0, muted: false, low_priority: false, last: { text: 'Hi', timestamp: now - 6e4, outgoing: false }, language: '', peer_read_ts: 0 };
  const key = '11'.repeat(32), drafts = new Map(), sends = [];
  const STATIC = { 'api/view/session': { authenticated: true, csrf_token: 'fixture' }, 'api/status': { state: 'ready', account_configured: true }, 'api/identity': { identity: { account_id: key, npub: L.encodePublic(key), display_name: 'Owner' } },
    'api/contacts': { contacts: [] }, 'api/invites': { invites: [] }, 'api/dms': { dms: [] }, 'api/unified/people': { people: [ann], seq: 5 }, 'api/unified/groups': { groups: [], seq: 5 }, 'api/unified/directory': { people: [ann], groups: [] },
    'api/unified/people/ann': { person: ann, messages: [{ id: '$hi', identity_id: 'ann-i', network: 'telegram', sender: 'Ann Lee', outgoing: false, original: 'Can you send me the invoice?', msgtype: 'm.text', timestamp: now - 6e4, reactions: [] }], has_more: false, next_cursor: null } };
  return { drafts, sends, async serve(route, p, url) {
    const req = route.request(), method = req.method(), ok = result => route.fulfill({ json: { ok: true, result } });
    if (/\/(send|messages)$/.test(p) && method !== 'GET') sends.push(p);
    if (p === 'api/view/switches') return route.fulfill({ json: { contract: 'wizard.app-switches/1', switches: [] } });
    if (STATIC[p]) return ok(STATIC[p]);
    if (p.startsWith('api/unified/updates')) { await new Promise(r => setTimeout(r, 20000)); return ok({ seq: 5 }); }
    if (p === 'api/drafts' && method === 'GET') return ok({ drafts: [...drafts.values()] });
    if (p === 'api/drafts') { const b = JSON.parse(req.postData()), d = { id: 'd' + (drafts.size + 1), person_id: b.person_id, identity_id: b.identity_id, text: b.text, state: 'draft', revision: 1, attachments: [], updated: Date.now() }; drafts.set(d.id, d); return ok({ draft: d }); }
    const d = drafts.get(/^api\/drafts\/(d\d+)/.exec(p)?.[1]);
    if (d) { if (p.endsWith('/attachments') && method === 'PUT') d.attachments.push({ id: 'a' + (d.attachments.length + 1), name: url.searchParams.get('name'), mime: url.searchParams.get('mime'), bytes: req.postDataBuffer()?.length || 0 }); d.revision++; return ok({ draft: d }); }
    if (p.startsWith('api/')) return ok({});
    const f = path.join(messenger, p || 'index.html');
    return fs.existsSync(f) ? route.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : route.fulfill({ status: 404, body: '' });
  } };
}
async function boot(browser, shell, on, open = 'session=qa-invoice') {
  const phone = shell === 'phone', errors = [], box = messengerBox();
  const context = await browser.newContext({ viewport: SIZES[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ app, on }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wux.apps.v1': JSON.stringify([app]), 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/quick-file-share': true } : {} }) })) localStorage.setItem(k, v);
  }, { app: APP, on });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    const sent = ALL.find(f => p.startsWith('/wizard/attachments/' + f.id));
    if (sent) return r.fulfill({ body: sent.body, contentType: sent.mime });
    if (p.startsWith(APP.url)) return box.serve(r, p.slice(APP.url.length), u);
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    if (p === '/wizard/v1/user-files') return r.fulfill({ json: { folder: u.searchParams.get('folder'), entries: FOLDERS[u.searchParams.get('folder')].map(e => ({ ...e, mtime: new Date(now - 864e5).toISOString() })) } });
    if (p === '/wizard/v1/user-files/content') return r.fulfill({ body: PDF, contentType: 'application/pdf' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      // QA_BOUNDARY=1: Messages runs sandboxed, as on a box with the browser boundary on.
      if (process.env.QA_BOUNDARY && /\.html$/.test(abs) && fs.existsSync(abs)) return r.fulfill({ contentType: 'text/html', body: fs.readFileSync(abs, 'utf8').replace('<meta name="wizard-shell-token" content="off">', `<meta name="wizard-shell-token" content="${'a'.repeat(64)}">`) });
      return abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: '' });
    }
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [APP] } });
    if (p.startsWith('/wizard/v1/pages/')) return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS, defaultAgentId: 'hermes' } });
    const scope = u.searchParams.get('agent') || '';
    if (/\/sessions$/.test(p)) return r.fulfill({ json: { sessions: CHATS.map(c => c.row).filter(s => (s.agent || '') === (scope === 'hermes' ? '' : scope)), total: CHATS.length } });
    const m = p.match(/\/sessions\/([^/]+)(\/messages)?$/), chat = m && CHATS.find(c => c.row.id === m[1]);
    if (chat) return r.fulfill({ json: m[2] ? { messages: messages(chat) } : { session: chat.row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone&' : 'index.html?') + open);
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.locator('.mfile .mdl').filter({ visible: true }).last().waitFor({ timeout: 15000 }); await page.waitForTimeout(800);
  const shot = name => out ? page.screenshot({ path: path.join(out, `${on ? 'on' : 'off'}-${shell}-${name}.png`) }) : null;
  return { context, page, errors, box, shot, tap: l => (phone ? l.tap() : l.click()) };
}
async function openAnn({ page, tap }) {
  await page.evaluate(() => window.WizOpenApp('messenger'));
  await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.src.includes('/messenger/')), null, { timeout: 10000 });
  let frame; for (let i = 0; i < 50 && !(frame = page.frames().find(f => f.url().includes('/messenger/'))); i++) await page.waitForTimeout(100);
  const ann = frame.locator('.u-person', { hasText: 'Ann Lee' }).first(); await ann.waitFor({ timeout: 20000 }); await page.waitForTimeout(1200);
  // The first touch after a script opens the app can be lost in headless Chromium; opening the chat isn't what this checks.
  for (let i = 0; i < 3 && !await frame.locator('.u-attach').count(); i++) { await tap(ann); await page.waitForTimeout(1500); }
  await frame.locator('.u-attach').waitFor({ timeout: 10000 }); await page.waitForTimeout(600);
  return frame;
}
const chips = frame => frame.locator('.u-composer .ch-att');
async function plus(s, frame) { await s.tap(frame.locator('.u-attach')); await frame.getByRole('menuitem', { name: 'File', exact: true }).waitFor({ timeout: 5000 }); await s.page.waitForTimeout(300); }
const waitChips = async (frame, n) => { for (let i = 0; i < 80 && await chips(frame).count() < n; i++) await new Promise(r => setTimeout(r, 100)); assert.equal(await chips(frame).count(), n, `${n} file(s) wait in the message box`); };

async function on(browser, shell) {
  const s = await boot(browser, shell, true), { page, tap, shot } = s;
  try {
    const share = page.locator('.mshr').filter({ visible: true }).last(), dl = await page.locator('.mdl').filter({ visible: true }).last().boundingBox(), at = await share.boundingBox();
    assert.ok(Math.abs(at.y - dl.y) < 1 && at.x + at.width <= dl.x && dl.x - at.x < 60, 'Share sits beside Download'); await shot('1-card');
    await tap(share); const sheet = page.locator('.wos-share.on'); await sheet.waitFor({ timeout: 8000 }); await page.waitForTimeout(400);
    assert.equal(await sheet.locator('.shs-prev').textContent(), 'invoice.pdf'); assert.equal(await sheet.locator('[data-shs-agent="hermes"]').count(), 1);
    assert.equal(await sheet.locator('[data-shs-app="messenger"]').count(), 1, 'Messages is listed before it was ever opened');
    await shot('2-share-list'); await page.keyboard.press('Escape'); if (await sheet.count()) await page.evaluate(() => window.WosShareSheet.back());
    const frame = await openAnn(s); await plus(s, frame); await shot('3-plus-menu');
    await tap(frame.getByRole('menuitem', { name: 'From AI chats' }));
    const picker = page.locator('.wos-share.fp.on'); await picker.waitFor({ timeout: 5000 });
    await picker.locator('[data-fpfile]').nth(3).waitFor({ timeout: 8000 }); await page.waitForTimeout(400);
    assert.deepEqual(await picker.locator('[data-fpfile] b').allTextContents(), ['invoice.pdf', 'quote.pdf', 'map.png', 'lab-results.pdf'], 'newest first, from every agent\'s chats'); await shot('4-from-chats');
    await tap(picker.locator('[data-fpfile]', { hasText: 'invoice.pdf' })); await waitChips(frame, 1); assert.equal(await page.locator('.wos-share.fp.on').count(), 0, 'the picker closed'); await shot('5-attached');
    await plus(s, frame); await tap(frame.getByRole('menuitem', { name: 'From Wizard Files' })); await picker.locator('[data-fpdir="Contracts"]').waitFor({ timeout: 5000 });
    assert.equal(await picker.locator('[data-fpfile]', { hasText: 'huge.mov' }).isDisabled(), true); await page.waitForTimeout(300); await shot('6-wizard-files');
    await tap(picker.locator('[data-fpdir="Contracts"]')); const lease = picker.locator('[data-fpfile]', { hasText: 'lease.pdf' }); await lease.waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.WosFiles.pickBack()), 'file-pick-folder'); await picker.locator('[data-fpdir="Contracts"]').waitFor();
    await tap(picker.locator('[data-fpdir="Contracts"]')); await lease.waitFor(); await tap(lease); await waitChips(frame, 2); await page.waitForTimeout(1200); await shot('7-both-waiting');
    for (const [name, n] of [['quote.pdf', 3], ['lab-results.pdf', 4]]) { // a host-profile agent's file and a sealed container agent's
      await plus(s, frame); await tap(frame.getByRole('menuitem', { name: 'From AI chats' })); await tap(picker.locator('[data-fpfile]', { hasText: name })); await waitChips(frame, n); await page.waitForTimeout(800);
    }
    await plus(s, frame); await tap(frame.getByRole('menuitem', { name: 'From AI chats' })); await picker.waitFor(); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    if (shell !== 'phone') assert.equal(await page.locator('.wos-share.fp.on').count(), 0, 'Escape closes the picker');
    assert.deepEqual([...s.box.drafts.values()].flatMap(d => d.attachments.map(a => `${a.name}:${a.bytes}`)), [`invoice.pdf:${PDF.length}`, `lease.pdf:${PDF.length}`, 'quote.pdf:15', 'lab-results.pdf:19'], 'the files themselves are in the chat\'s draft');
    assert.deepEqual(s.box.sends, [], 'nothing is sent'); assert.deepEqual(s.errors, []);
  } catch (e) { await shot('failure'); throw e; } finally { await s.context.close(); }
}
// Share on the card of a routed agent's thread: that file, and for a private agent only that same agent beside Messages.
async function routed(browser, shell) {
  for (const [id, who, name, agents] of [['qa-quote', 'helper', 'quote.pdf', ['hermes', 'helper', 'private']], ['qa-sealed', 'private', 'lab-results.pdf', ['private']]]) {
    const s = await boot(browser, shell, true, `session=${id}&agent=${who}`), { page, tap } = s;
    try {
      await tap(page.locator('.mshr').filter({ visible: true }).last()); const sheet = page.locator('.wos-share.on'); await sheet.waitFor({ timeout: 8000 });
      assert.equal(await sheet.locator('.shs-prev').textContent(), name);
      const offered = await sheet.locator('[data-shs-agent]').evaluateAll(l => l.map(b => b.dataset.shsAgent)); console.log(`     ${shell} ${who}: ${offered}`);
      assert.ok(offered.every(a => agents.includes(a))); assert.equal(await sheet.locator('[data-shs-app="messenger"]').count(), 1);
      await tap(sheet.locator('[data-shs-app="messenger"]').first());
      let frame; for (let i = 0; i < 100 && !(frame = page.frames().find(f => f.url().includes('/messenger/'))); i++) await page.waitForTimeout(100);
      const ann = frame.locator('.u-directory-row', { hasText: 'Ann Lee' }); await ann.waitFor({ timeout: 20000 }); await page.waitForTimeout(500);
      for (let i = 0; i < 3 && !await frame.locator('.u-attach').count(); i++) { await tap(ann); await page.waitForTimeout(1500); }
      await waitChips(frame, 1); await page.waitForTimeout(1200);
      assert.deepEqual([...s.box.drafts.values()].flatMap(d => d.attachments.map(a => `${a.name}:${a.bytes}`)), [`${name}:${ALL.find(f => f.name === name).body.length}`]); assert.deepEqual(s.box.sends, []);
    } catch (e) { await s.shot('failure-' + who); throw e; } finally { await s.context.close(); }
  }
}
async function off(browser, shell) {
  const s = await boot(browser, shell, false);
  try {
    assert.equal(await s.page.locator('.mshr').filter({ visible: true }).count(), 0, 'no Share on the card'); await s.shot('1-card');
    const frame = await openAnn(s); await plus(s, frame); await s.shot('3-plus-menu');
    assert.equal(await frame.getByRole('menuitem', { name: /^From/ }).count(), 0, 'the + menu is unchanged'); assert.deepEqual(s.errors, []);
  } catch (e) { await s.shot('failure'); throw e; } finally { await s.context.close(); }
}
(async () => {
  const browser = await chromium.launch(); let failed = 0;
  for (const shell of (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',')) for (const [name, check] of [['on', on], ['routed', routed], ['off', off]]) {
    try { await check(browser, shell); console.log(`ok   ${shell} ${name}`); } catch (e) { failed++; console.log(`FAIL ${shell} ${name}: ${String(e.message).split('\n').slice(0, 8).join(' | ')}`); }
  }
  await browser.close(); process.exitCode = failed ? 1 : 0;
})();
