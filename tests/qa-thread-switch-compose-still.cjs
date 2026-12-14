'use strict';
// wizard-ux issue 2910: on the AI apps desktop a chat switch slides in only the new chat's messages; the message bar
// (+, the field, the model chip, the orb) and the chat header stay exactly where they are, and with Reduce motion
// nothing slides. Records .ch-compose / .ch-head / .ch-msgs left edges every frame across real row clicks.
// Disposable synthetic transport only. No real owner API reads or writes, ever.
// Run: [QA_BROWSER=webkit] QA_PLAYWRIGHT=<playwright> node tests/qa-thread-switch-compose-still.cjs   (QA_WEB=<old web/> to compare)
const assert = require('node:assert/strict');
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://thread-switch.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'thread-switch-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), names = ['north', 'middle', 'south'], report = { web, cases: [] };
const rows = names.map((name, i) => ({ id: 'qa-' + name, title: 'Synthetic ' + name, runtime: 'direct', status: 'completed', updated_at: new Date(now - i * 1000).toISOString(), updatedAt: new Date(now - i * 1000).toISOString(), message_count: 2, messageCount: 2, archived: false }));
// 'end': the chats sidebar on the right (the mirrored slide); set on <html> the way desktop-panes.js sets it
const CASES = [['nebula', 'no-preference'], ['grove', 'no-preference'], ['nebula', 'reduce'], ['nebula', 'no-preference', 'end'], ['nebula', 'reduce', 'end']];

(async () => {
  const browser = await pw[process.env.QA_BROWSER || 'chromium'].launch();   // QA_BROWSER=webkit: the Mac app's engine
  try {
    for (const [skin, motion, side] of CASES) {
      const stem = `ai-apps-${skin}-${motion}${side ? '-' + side : ''}`, entry = { stem, errors: [], switches: [] };
      report.cases.push(entry);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: motion });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(skin => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
        }, skin);
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/(qa-[a-z]+)(\/messages)?$/.exec(p);
          if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Question for ' + m[1], timestamp: now / 1000 }, { role: 'assistant', content: 'Answer for ' + m[1], timestamp: now / 1000 + 1 }] } : { session: rows.find(s => s.id === m[1]) } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && !window.WosExperience?.state.busy);
        await page.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop');
        const row = id => page.locator(`.aad-rw[data-sid="${id}"] .aad-row, button[data-chopen="${id}"]`).filter({ visible: true }).first();
        // open each chat once first, so every measured switch has its messages at hand (as on a box that has read them)
        for (const id of ['qa-south', 'qa-middle', 'qa-north']) {
          await row(id).click();
          await page.getByText('Answer for ' + id, { exact: true }).filter({ visible: true }).waitFor();
        }
        await page.waitForTimeout(500);
        for (const id of ['qa-middle', 'qa-south', 'qa-north']) {
          // the mirrored CSS keys on <html data-aad-pane-side="end">; the layout repaints it from the saved arrangement, so
          // hold it there for this case (only the slide's CSS is under test, not how the arrangement is chosen)
          if (side) await page.evaluate(side => {
            const h = document.documentElement, pin = () => { if (h.dataset.aadPaneSide !== side) h.dataset.aadPaneSide = side; };
            pin(); new MutationObserver(pin).observe(h, { attributes: true, attributeFilter: ['data-aad-pane-side'] });
          }, side);
          await page.evaluate(() => {
            const vis = sel => [...document.querySelectorAll(sel)].find(n => n.getClientRects().length);
            const left = sel => { const n = vis(sel); return n ? Math.round(n.getBoundingClientRect().left * 10) / 10 : null; };
            const tf = sel => { const n = vis(sel); return n ? getComputedStyle(n).transform : null; };
            const s = window.__switch = { frames: [], done: false }, t0 = performance.now();
            const tick = () => {
              s.frames.push({ t: Math.round(performance.now() - t0), compose: left('.ch-thread .ch-compose'), plus: left('.ch-thread .ch-compose .ch-att, .ch-thread .ch-compose [data-chatt], .ch-thread .ch-compose button'), head: left('.ch-thread .ch-head'), msgs: left('.ch-thread .ch-msgs'), threadTf: tf('.ch-thread'), msgsTf: tf('.ch-thread .ch-msgs'), msgsAnim: (vis('.ch-thread .ch-msgs') && getComputedStyle(vis('.ch-thread .ch-msgs')).animationName) || null });
              if (performance.now() - t0 < 600) requestAnimationFrame(tick); else s.done = true;
            };
            requestAnimationFrame(tick);
          });
          await row(id).click();
          await page.waitForFunction(() => window.__switch.done);
          await page.getByText('Answer for ' + id, { exact: true }).filter({ visible: true }).waitFor();
          const frames = await page.evaluate(() => window.__switch.frames);
          if (side) assert.equal(await page.evaluate(() => document.documentElement.dataset.aadPaneSide), side, stem + ': still mirrored');
          const spread = k => { const v = frames.map(f => f[k]).filter(x => x != null); return v.length ? Math.max(...v) - Math.min(...v) : null; };
          const sw = { to: id, frames: frames.length, composeMove: spread('compose'), plusMove: spread('plus'), headMove: spread('head'), msgsMove: spread('msgs'), threadMoved: frames.some(f => f.threadTf && f.threadTf !== 'none'), msgsSlid: frames.some(f => f.msgsTf && f.msgsTf !== 'none'), msgsAnim: frames.find(f => f.msgsAnim && f.msgsAnim !== 'none')?.msgsAnim || null };
          entry.switches.push(sw);
          if (id === 'qa-south') await page.screenshot({ path: path.join(out, stem + '.png') });
          await page.waitForTimeout(400);
        }
        for (const sw of entry.switches) {
          assert.ok(sw.frames > 10, `${stem} ${sw.to}: sampled every frame`);
          assert.equal(sw.composeMove, 0, `${stem} ${sw.to}: the message bar never moves (moved ${sw.composeMove} px)`);
          assert.equal(sw.plusMove, 0, `${stem} ${sw.to}: the + never moves`);
          assert.equal(sw.headMove ?? 0, 0, `${stem} ${sw.to}: the chat header never moves`);
          assert.equal(sw.threadMoved, false, `${stem} ${sw.to}: the whole thread is never transformed`);
          if (motion === 'reduce') assert.equal(sw.msgsSlid, false, `${stem} ${sw.to}: Reduce motion: nothing slides`);
          else {
            assert.ok(sw.msgsSlid && sw.msgsMove > 0, `${stem} ${sw.to}: the new chat's messages still slide in`);
            assert.equal(sw.msgsAnim, side === 'end' ? 'aad-swap-thread-in' : 'aad-in-left', `${stem} ${sw.to}: from the chats list's side`);
          }
        }
        assert.deepEqual(entry.errors, [], 'no browser errors');
        entry.pass = true;
      } catch (e) { entry.failure = e.message; throw e; }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, switches: c.switches }))));
})().catch(e => { console.error(e.message); console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, switches: c.switches })))); process.exitCode = 1; });
