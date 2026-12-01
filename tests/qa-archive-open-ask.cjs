'use strict';
// wizard-ux issue 2179: Archive never hides a chat that waits on the owner by accident, and every archive names its
// source. Disposable synthetic transport only: no real owner API reads or writes, ever.
// Desktop AI apps (Nebula, Grove), as the owner does it:
//   key      a Needs you chat open, the empty message box focused, ⌥E          → nothing archives, the chat stays open
//   ask      the header Archive on that chat                                    → "This is waiting on you. Archive anyway?"
//            Cancel                                                             → no write, the chat stays open
//            Archive anyway                                                     → archived, header source owner-tap
//   check    a Your call (check) chat, ⌥E with no field focused                → asks first too
//   done     a finished chat, ⌥E with no field focused                         → archives at once (no ask), source owner-key
// Phone (412 px, first skin): the Inbox row's Archive icon asks on a Needs you chat (source row), a finished one archives
// at once; Sent says archived chats are under Archived, and its button opens the Archived list.
// QA_EXPECT=broken: record what main does (no assertions on the fix), for the baseline.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://archive-ask.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'archive-ask-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',').filter(Boolean), now = Date.now();
const report = { origin, web, broken, cases: [] };
const ASK = 'This is waiting on you. Archive anyway?';
const fresh = () => [
  ['qa-ask', 'Catch-up 30 Nov', { state: 'needs_you', ask: 'Approve the catch-up plan?' }],
  ['qa-check', 'Orb double paste bug', { state: 'check', ask: 'Does the fix look right?' }],
  ['qa-done', 'Lunch spots', { state: 'done', ask: 'Booked the table for two.' }],
  ['qa-other', 'Old notes', { state: 'fyi', ask: 'Nothing needed.' }],
].map(([id, title, attention], i) => ({ id, title, runtime: 'direct', status: 'completed', wizard_attention: attention, updated_at: new Date(now - i * 60000).toISOString(), updatedAt: new Date(now - i * 60000).toISOString(), message_count: 2, messageCount: 2, archived: false }));

async function run(browser, { phone, skin }) {
  const stem = `${phone ? 'phone' : 'desktop-ai-apps'}-${skin}`, entry = { stem, errors: [], refused: [], writes: [], seen: {} };
  report.cases.push(entry);
  const rows = fresh();
  const context = await browser.newContext({ viewport: phone ? { width: 412, height: 860 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ phone, skin }) => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.chats.afterAction.v1': 'stay' })) localStorage.setItem(k, v);
    }, { phone, skin });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (!['GET', 'HEAD'].includes(method)) {
        let body = null; try { body = q.postDataJSON(); } catch (_) {}
        const target = /^\/wizard\/hermes\/api\/sessions\/(qa-[a-z]+)$/.exec(p);
        if (method === 'PATCH' && target && body && typeof body.archived === 'boolean') {
          entry.writes.push({ id: target[1], archived: body.archived, source: q.headers()['x-wizard-archive-source'] || '', body });
          const s = rows.find(x => x.id === target[1]); if (s) s.archived = body.archived;
          return r.fulfill({ json: { ok: true } });
        }
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: body } });
        entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, chatAfterAction: 'stay' } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows, has_more: false } }); // archived rows too, as the box's archive window lists them
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { sort: 'az', channels: [], tags: true } }); // Tags on for everyone (agent-service 608)
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [{ id: 'sent-1', at: now - 5 * 60000, source: 'orb', text: 'Catch me up', route: 'thread', decided_by: 'owner_words', rules_matched: [], tags: [], urgent: false, thread_id: 'qa-done', record_id: null, state: 'done', wants_reply: true }], next: null, check: null } });
      const m = /^\/wizard\/hermes\/api\/sessions\/(qa-[a-z]+)(\/messages)?$/.exec(p);
      if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic question', timestamp: now / 1000 }, { role: 'assistant', content: 'Answer for ' + m[1], timestamp: now / 1000 + 1 }] } : { session: rows.find(s => s.id === m[1]) } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
    await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && !window.WosExperience?.state.busy);
    const nap = ms => page.waitForTimeout(ms);
    const archivedOf = id => entry.writes.filter(w => w.id === id && w.archived === true);
    const dialog = () => page.locator('dialog.ch-archask[open]');
    if (phone) {
      // Sent: archived chats have a plain way there.
      await page.evaluate(() => __wos.openSheet('inbox'));
      // The Inbox row's Archive (its sheet since slim rows, issue 2225) on a Needs you chat asks too (source row); a finished one archives at once.
      const rowArchive = async id => { await page.locator(`.ch-list [data-chopen="${id}"]`).filter({ visible: true }).first().click({ button: 'right', timeout: 10000 }); await page.locator('.ch-sheet [data-rsact="done"]').filter({ visible: true }).first().click(); };
      await rowArchive('qa-ask');
      if (!broken) {
        await dialog().waitFor({ timeout: 3000 });
        assert.equal(archivedOf('qa-ask').length, 0, 'phone: nothing archived while it asks');
        await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, stem + '-ask.png') });
        await dialog().locator('[data-archask="yes"]').click(); await nap(900);
        assert.equal(archivedOf('qa-ask')[0]?.source, 'row', 'the Inbox row icon says row');
        await rowArchive('qa-done'); await nap(900);
        assert.equal(await dialog().count(), 0, 'phone: a finished chat archives without asking');
        assert.equal(archivedOf('qa-done')[0]?.source, 'row');
      } else { await nap(900); entry.seen.rowIcon = archivedOf('qa-ask').length; }
      // Inbox ▾ → Sent, as the owner picks it
      const sw = page.locator('[data-chswitch]').filter({ visible: true }).first();
      await sw.waitFor({ timeout: 10000 }); await sw.click(); await nap(500);
      await page.locator('[data-csview="sent"]').filter({ visible: true }).first().click({ timeout: 5000 }).catch(() => page.getByText('Sent', { exact: true }).filter({ visible: true }).first().click());
      await nap(1200);
      const line = page.locator('.ch-st-arch').filter({ visible: true });
      entry.seen.sentLine = await line.count() ? await line.first().innerText() : '';
      await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, stem + '-sent.png') });
      if (!broken) {
        assert.match(entry.seen.sentLine, /Archived/, 'Sent names where archived chats are');
        if (process.env.QA_DEBUG) console.log(await page.evaluate(() => { const b = [...document.querySelectorAll('.ch-st-arch [data-chtgarch]')].find(n => n.getClientRects().length); const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { top: top?.outerHTML?.slice(0, 200), inList: !!b.closest('.ch-list'), win: b.closest('[data-chats]')?.dataset.chats }; }));
        await line.locator('[data-chtgarch]').click(); await nap(900);
        if (process.env.QA_DEBUG) console.log('AFTER', await page.evaluate(() => Object.values(window.__wos.wins).filter(w => w.app === 'chats').map(w => ({ id: w.id, thread: w.thread, chan: w.chan && { id: w.chan.id, name: w.chan.name } }))), await page.evaluate(() => document.title));
        entry.seen.afterOpen = await page.evaluate(() => [...document.querySelectorAll('[data-chswitch]')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()).join('|'));
        await page.screenshot({ path: path.join(out, stem + '-sent-open-archived.png') });
        assert.match(entry.seen.afterOpen, /Archived/, 'the button opens Archived: ' + entry.seen.afterOpen);
      }
    } else {
      await page.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop');
      const open = async sid => {
        await page.locator(`.ch-list [data-chopen="${sid}"]`).filter({ visible: true }).first().click();
        await page.getByText('Answer for ' + sid, { exact: true }).filter({ visible: true }).waitFor();
        await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).first().waitFor();
      };
      const blur = () => page.evaluate(() => document.activeElement?.blur?.());
      const openThread = () => page.evaluate(() => Object.values((window.__wux || window.__wos).wins).filter(w => w.app === 'chats' && w.thread).map(w => w.thread));
      // key: ⌥E in the empty, focused message box of a Needs you chat
      await open('qa-ask');
      const box = page.locator('.ch-thread textarea').filter({ visible: true }).first();
      await box.click(); await box.fill('');
      entry.seen.focused = await page.evaluate(() => document.activeElement?.tagName + ':' + (document.activeElement?.value || ''));
      await page.keyboard.press('Alt+KeyE'); await nap(900);
      entry.seen.keyInBox = { archived: archivedOf('qa-ask').length, open: await openThread() };
      if (!broken) {
        assert.equal(entry.seen.keyInBox.archived, 0, '⌥E in the empty message box archives nothing');
        assert.deepEqual(entry.seen.keyInBox.open, ['qa-ask'], '⌥E in the empty message box keeps the chat open');
        assert.equal(await dialog().count(), 0, '⌥E in a field asks nothing either');
        // ask: the header Archive on the Needs you chat
        await blur();
        await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).first().click();
        await dialog().waitFor({ timeout: 3000 });
        entry.seen.ask = await dialog().innerText();
        assert.ok(entry.seen.ask.includes(ASK), 'the ask names it: ' + entry.seen.ask);
        assert.equal(archivedOf('qa-ask').length, 0, 'nothing archived while it asks');
        await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, stem + '-ask.png') });
        await dialog().locator('[data-archask="no"]').click(); await nap(500);
        assert.equal(await dialog().count(), 0, 'Cancel closes the ask');
        assert.equal(archivedOf('qa-ask').length, 0, 'Cancel archives nothing');
        assert.deepEqual(await openThread(), ['qa-ask'], 'Cancel keeps the chat open');
        // Esc is Cancel too
        await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).first().click();
        await dialog().waitFor({ timeout: 3000 });
        await page.keyboard.press('Escape'); await nap(500);
        entry.seen.esc = { dialogs: await dialog().count(), open: await openThread(), archived: archivedOf('qa-ask').length };
        assert.equal(entry.seen.esc.dialogs, 0, 'Esc closes the ask');
        assert.equal(entry.seen.esc.archived, 0, 'Esc archives nothing');
        if (!entry.seen.esc.open.includes('qa-ask')) await open('qa-ask');
        await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).first().click();
        await dialog().waitFor({ timeout: 3000 });
        await dialog().locator('[data-archask="yes"]').click(); await nap(900);
        assert.equal(archivedOf('qa-ask').length, 1, 'Archive anyway archives');
        assert.equal(archivedOf('qa-ask')[0].source, 'owner-tap', 'the header Archive says owner-tap');
        assert.ok(!('source' in archivedOf('qa-ask')[0].body), 'the source rides in the header, never the body (an older Service hands the body to Hermes)');
        // check: ⌥E with no field focused on a Your call chat asks first too
        await open('qa-check'); await blur();
        await page.keyboard.press('Alt+KeyE');
        await dialog().waitFor({ timeout: 3000 });
        assert.equal(archivedOf('qa-check').length, 0, 'a Your call chat asks before ⌥E archives');
        await dialog().locator('[data-archask="yes"]').click(); await nap(900);
        assert.equal(archivedOf('qa-check')[0]?.source, 'owner-key', '⌥E says owner-key');
        // done: a finished chat archives on ⌥E at once
        await open('qa-done'); await blur();
        await page.keyboard.press('Alt+KeyE'); await nap(900);
        assert.equal(await dialog().count(), 0, 'a finished chat archives without asking');
        assert.equal(archivedOf('qa-done').length, 1, 'a finished chat archives in one press');
        assert.equal(archivedOf('qa-done')[0].source, 'owner-key', '⌥E says owner-key');
        // Sent on the desktop: the same line, and its button opens Archived in the list (Inbox ▾ → Sent)
        await page.locator('[data-chswitch]').filter({ visible: true }).first().click(); await nap(500);
        await page.locator('[data-csview="sent"]').filter({ visible: true }).first().click(); await nap(1200);
        const line = page.locator('.ch-st-arch').filter({ visible: true }).first();
        entry.seen.sentLine = await line.innerText();
        await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, stem + '-sent.png') });
        await line.locator('[data-chtgarch]').click(); await nap(1200);
        entry.seen.afterOpen = await page.evaluate(() => [...document.querySelectorAll('[data-chswitch]')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()).join('|'));
        await page.screenshot({ path: path.join(out, stem + '-sent-open-archived.png') });
        assert.match(entry.seen.afterOpen, /Archived/, 'desktop: the button opens Archived: ' + entry.seen.afterOpen);
        await page.getByText('Catch-up 30 Nov').filter({ visible: true }).first().waitFor({ timeout: 5000 }); // the chat he lost is there
      }
    }
    entry.unexpected = entry.refused.filter(x => x.reason === 'unexpected-write');
    if (!broken) {
      assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
      assert.equal(entry.unexpected.length, 0, 'no unexpected writes: ' + JSON.stringify(entry.unexpected));
    }
    entry.pass = true;
  } catch (e) { entry.failure = e.stack; const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); throw e; }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) await run(browser, { phone: false, skin });
    await run(browser, { phone: true, skin: SKINS[0] });
  } finally { await browser.close(); }
  console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, seen: c.seen, writes: c.writes.map(w => `${w.id}:${w.archived}:${w.source || '-'}`) })), null, 1));
})().catch(e => { console.error(e); process.exitCode = 1; });
