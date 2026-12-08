'use strict';
// Narrow desktop window: Archive on the open chat lands on the chats list when only one pane shows (wizard-ux issue
// 2626, James 9 Dec 2026); with the list and the chat side by side it still opens the next chat (issue 1068, 7 Nov).
// Desktop shell, Classic and AI apps, single-pane and two-pane widths, plus a resize across the breakpoint.
// Disposable synthetic transport only. No real owner API reads or writes, ever.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-archive-narrow-list.cjs   (QA_WEB=<web> for another build)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://archive-narrow.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'archive-narrow-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), report = { web, cases: [] };
// [layout, start width, width at Archive, expect]: 'list' = no chat open, 'next' = the next chat in the list opened.
const CASES = (process.env.QA_CASES ? process.env.QA_CASES.split(',') : null);
const ALL = [
  ['ai-apps', 600, 600, 'list'], ['ai-apps', 1440, 1440, 'next'], ['ai-apps', 1000, 1000, 'next'],
  ['ai-apps', 1440, 600, 'list'], ['ai-apps', 600, 1440, 'next'],
  ['classic', 600, 600, 'list'], ['classic', 1440, 1440, 'next'],
].filter(c => !CASES || CASES.includes(c.slice(0, 3).join('-')));
const shown = () => {
  const h = window.__wux || window.__wos, vis = n => n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
  const rows = [...document.querySelectorAll('.aad-rw[data-sid], .aad-chan [data-chopen], .ch-list [data-chopen]')].filter(vis).map(r => r.dataset.sid || r.dataset.chopen);
  // (the AI apps view keeps its main chats window on a new chat, '__new__', when no chat is open)
  const done = [...document.querySelectorAll('.ch-thread [data-chact="done"]')].filter(vis).length;
  return { threads: Object.values(h.wins).filter(w => w.app === 'chats' && w.thread && w.thread !== '__new__').map(w => w.thread), rows, archiveShown: done > 0 };
};
(async () => {
  const browser = await chromium.launch();
  try {
    for (const [layout, w0, w1, want] of ALL) {
      const stem = `${layout}-${w0}-${w1}`, entry = { stem, want, errors: [], refused: [] };
      report.cases.push(entry);
      const context = await browser.newContext({ viewport: { width: w0, height: 860 }, serviceWorkers: 'block' });
      const rows = ['north', 'middle', 'south'].map((name, i) => ({ id: 'qa-' + name, title: 'Synthetic ' + name, runtime: 'direct', status: 'completed', updated_at: new Date(now - i * 1000).toISOString(), updatedAt: new Date(now - i * 1000).toISOString(), message_count: 2, messageCount: 2, archived: false }));
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ layout }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wos.desktop-view.v1': layout, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        }, { layout });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            const body = q.postDataJSON(), target = /^\/wizard\/hermes\/api\/sessions\/(qa-(?:north|middle|south))$/.exec(p);
            if (method === 'PATCH' && target && body.archived === true) { rows.find(s => s.id === target[1]).archived = true; return r.fulfill({ json: { ok: true } }); }
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: body } });
            if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/(qa-(?:north|middle|south))(\/messages)?$/.exec(p);
          if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic question', timestamp: now / 1000 }, { role: 'assistant', content: 'Answer for ' + m[1], timestamp: now / 1000 + 1 }] } : { session: rows.find(s => s.id === m[1]) } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && !window.WosExperience?.state.busy);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.shell), 'desktop');
        if (layout === 'ai-apps') await page.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop');
        else await page.evaluate(() => __wux.openChatsList());
        const rowSel = layout === 'ai-apps' ? '.aad-rw[data-sid="qa-middle"] .aad-row, .aad-chan [data-chopen="qa-middle"]' : '.ch-list [data-chopen="qa-middle"]';
        if (layout === 'ai-apps' && w0 < 1100) {
          // one app at a time: Chats from the app bar shows its list first
          const vis = await page.locator(rowSel).filter({ visible: true }).count();
          if (!vis) await page.evaluate(() => document.querySelector('[data-app="wizard"], [data-aad-chats]')?.click());
        }
        await page.locator(rowSel).filter({ visible: true }).first().click();
        await page.getByText('Answer for qa-middle', { exact: true }).filter({ visible: true }).waitFor();
        entry.before = await page.evaluate(shown);
        if (w1 !== w0) {
          // across the breakpoint: the chat may give way to the list (one pane), so open it again there
          await page.setViewportSize({ width: w1, height: 860 }); await page.waitForTimeout(1500);
          entry.resized = await page.evaluate(shown);
          // (one pane: the list comes to the front; open another chat there and Archive that one)
          if (w1 < w0) { // (the list lies over the chat: Playwright still counts the chat's buttons as visible)
            await page.locator(rowSel.replaceAll('qa-middle', 'qa-north')).filter({ visible: true }).first().click();
            await page.getByText('Answer for qa-north', { exact: true }).filter({ visible: true }).waitFor();
          }
        }
        await page.screenshot({ path: path.join(out, stem + '-before.png') });
        await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).click();
        await page.waitForTimeout(600);
        entry.after = await page.evaluate(shown);
        await page.screenshot({ path: path.join(out, stem + '-after.png') });
        if (want === 'list') {
          assert.deepEqual(entry.after.threads, [], stem + ': no chat open after Archive');
          assert.equal(entry.after.archiveShown, false, stem + ': no chat on screen');
          assert.ok(entry.after.rows.includes('qa-south') && entry.after.rows.length >= 2, stem + ': the chats list is on screen');
        } else assert.deepEqual(entry.after.threads, ['qa-south'], stem + ': the next chat opened');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = String(e.stack || e); const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  for (const c of report.cases) console.log(c.pass ? 'PASS' : 'FAIL', c.stem, 'want', c.want, JSON.stringify(c.after || null), c.failure ? c.failure.split('\n')[0] : '');
  if (report.cases.some(c => !c.pass) || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
