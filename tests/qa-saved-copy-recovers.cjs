'use strict';
// wizard-ux issue 3221 in a real browser: an open thread that fell back to its saved copy during a short connection drop
// ("Saved copy ... can't reach Wizard right now") drops that label and paints the reply written during the drop within
// 2 s of the first thread read that answers again. Reads hang while the network is gone (a VPN reconnect: nothing
// answers, the browser still says online), then come back with no `online` event. The '409' cases also answer the first
// list read after the drop with 409 (the "session listing snapshot expired" family): an HTTP answer is Wizard reaching
// us, so it never shows "can't reach Wizard". The 'routed' cases do the same for a routed agent's thread (Philosopher, a
// host-profile agent): its list and history are read with ?agent=philosopher, and the main list never names it.
// Phone 412x915, desktop 1440x900 and narrow desktop 900x800.
// Synthetic transport only. QA_EXPECT=broken (with QA_WEB=<main>/web) records the old behaviour instead of asserting.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://saved-copy-recovers.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'saved-copy-recovers-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const T0 = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
];
const CASES = (process.env.QA_CASES || 'phone,phone-409,desktop,narrow-409,phone-routed,desktop-routed').split(',').map(n => {
  const [shell, v] = n.split('-');
  return { name: n, c409: v === '409', routed: v === 'routed', shell: shell === 'phone' ? 'phone' : 'desktop', w: shell === 'phone' ? 412 : shell === 'narrow' ? 900 : 1440, h: shell === 'phone' ? 915 : shell === 'narrow' ? 800 : 900 };
});
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const c of CASES) {
      const phone = c.shell === 'phone', now = Date.now(), SID = c.routed ? 'wizard_agent_p1' : 'qa-drop', OWNER = c.routed ? 'philosopher' : '';
      let agentReads = 0;
      const S = { msgs: [
        { id: 1, role: 'user', content: 'First question', timestamp: (now - 9e5) / 1000 },
        { id: 2, role: 'assistant', content: 'OLD_REPLY is here.', timestamp: (now - 8.9e5) / 1000 },
        { id: 3, role: 'user', content: 'Second question', timestamp: (now - 20e3) / 1000 },
      ], status: 'running' };
      const row = () => {
        const last = S.msgs[S.msgs.length - 1], lu = [...S.msgs].reverse().find(m => m.role === 'user'), la = [...S.msgs].reverse().find(m => m.role === 'assistant');
        return { id: SID, title: 'Dropped thread', runtime: 'direct', source: 'wizard-mobile', status: S.status, updated_at: iso(last.timestamp * 1000), updatedAt: iso(last.timestamp * 1000),
          last_active: last.timestamp, message_count: S.msgs.length, messageCount: S.msgs.length, preview: String(last.content).slice(0, 40),
          wizard_last_user_at: lu.timestamp, wizard_last_assistant_at: la.timestamp, wizard_activity_at: last.timestamp };
      };
      const context = await browser.newContext(phone
        ? { viewport: { width: c.w, height: c.h }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
        : { viewport: { width: c.w, height: c.h }, serviceWorkers: 'block' });
      const entry = { name: c.name, errors: [] };
      let down = false, list409 = 0, firstReadOk = 0; const hung = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ c }) => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': c.shell, 'wux.shell': c.shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { c });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (p.startsWith(prefix)) {
            if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (process.env.QA_TRACE) console.error(((Date.now() - T0) / 1000).toFixed(1), down ? 'HANG' : 'ok', method, p + u.search.slice(0, 60));
          if (down) { hung.push(r); return; } // no path to Wizard: nothing answers
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], has_more: false } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if ((ag === 'hermes' ? '' : ag) !== OWNER) return r.fulfill({ json: { data: [], has_more: false } }); // the other list holds no thread
            if (list409 > 0) { list409--; return r.fulfill({ status: 409, json: { error: { code: 'snapshot_expired', message: 'session listing snapshot expired' } } }); }
            if (!firstReadOk && S.restoredAt) firstReadOk = Date.now(); // Wizard answers again: the Inbox gets the reply
            return r.fulfill({ json: { data: [row()], has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            if (decodeURIComponent(m[1]) !== SID) return r.fulfill({ status: 404, json: { error: 'missing' } });
            if (m[2] && OWNER && u.searchParams.get('agent') === OWNER) agentReads++; // the owning agent's own history
            if (m[2] && !firstReadOk && S.restoredAt) firstReadOk = Date.now();
            return r.fulfill({ json: m[2] ? { data: S.msgs, has_more: false, pagination: { returned: S.msgs.length } } : { session: row() } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
                const open = () => page.evaluate(sid => window.__wos ? __wos.openWizardThread(sid) : __wux.openThread(sid), SID);
        await open();
        const state = () => page.evaluate(() => {
          const n = [...document.querySelectorAll('.ch-thread')].find(x => x.offsetParent || x.getClientRects().length), t = n ? n.innerText : '';
          return { saved: !!n?.querySelector('.ch-saved'), label: n?.querySelector('.ch-saved')?.innerText || '', reply: t.includes('NEW_REPLY'), replies: (t.match(/NEW_REPLY/g) || []).length, old: t.includes('OLD_REPLY') };
        });
        await page.waitForFunction(() => document.body.innerText.includes('OLD_REPLY'), null, { timeout: 15000 });
        await nap(1500); // the copy is kept on this device
        // 1. The path to Wizard drops: reads hang until the shell gives up and shows the saved copy.
        down = true; const dropAt = Date.now();
        await page.waitForFunction(() => !!document.querySelector('.ch-thread .ch-saved'), null, { timeout: 40000, polling: 250 });
        entry.labelAfterMs = Date.now() - dropAt;
        await page.screenshot({ path: path.join(out, `${c.name}-saved.png`) });
        // The path comes back while this open's next thread read is still out on the dead one (James's phone).
        const nHung = hung.length; await page.waitForFunction(() => true); const t1 = Date.now() + 20000;
        while (Date.now() < t1 && !hung.slice(nHung).some(r => /\/messages$/.test(new URL(r.request().url()).pathname))) await nap(100);
        await nap(500);
        // 2. The reply lands on the box during the drop, then the path comes back (no `online` event: a VPN reconnect).
        S.msgs = [...S.msgs, { id: 4, role: 'assistant', content: 'NEW_REPLY arrived during the drop.', timestamp: Date.now() / 1000 - 5 }]; S.status = 'completed';
        if (c.c409) list409 = 1;
        // The open thread's own read already out on the dead path is never answered: it runs into the shell's own
        // deadline, as on James's phone. Everything else out then fails at once, and the shell's next list read (its
        // change beat) answers with the reply: the Inbox has it.
        down = false; S.restoredAt = Date.now();
        for (const r of hung.splice(0)) if (!/\/messages$/.test(new URL(r.request().url()).pathname)) r.abort('connectionreset').catch(() => {}); else hung.push(r);
        await nap(300); void page.evaluate(() => window.WizLive.refresh()).catch(() => {});
        let fixedAt = 0, sawSaved409 = false; const until = Date.now() + 40000;
        while (Date.now() < until) {
          const s = await state();
          if (c.c409 && firstReadOk && s.saved && /can.t reach Wizard/.test(s.label) && Date.now() - firstReadOk > 2000) sawSaved409 = true;
          if (s.reply && !s.saved) { fixedAt = Date.now(); break; }
          await nap(100);
        }
        entry.firstReadAfterMs = firstReadOk ? firstReadOk - S.restoredAt : -1;
        entry.paintedAfterMs = fixedAt ? fixedAt - S.restoredAt : -1;
        entry.paintedAfterFirstReadMs = fixedAt && firstReadOk ? fixedAt - firstReadOk : -1;
        entry.final = await state(); entry.sawSaved409 = sawSaved409;
        if (c.c409) {
          // Wizard keeps answering list reads with 409 for a while: it is there, so an open thread never says it can't be reached.
          list409 = 1000; await page.evaluate(() => window.WizLive.refresh()).catch(() => {}); await nap(500);
          entry.after409 = await page.evaluate(() => ({ error: window.WizLive.error, down: window.WizLive.downKnown(), offline: window.WizLive.offlineKnown() }));
          if (phone) await page.evaluate(() => __wos.onBack()); else await page.evaluate(() => __wux.escStep?.());
          await nap(300); await open(); await nap(1500);
          entry.reopen409 = await state(); list409 = 0;
        }
        entry.listError = await page.evaluate(() => window.WizLive?.error || '');
        if (c.routed) entry.agentReads = agentReads;
        await page.screenshot({ path: path.join(out, `${c.name}-after.png`) });
        if (!broken) {
          assert.ok(entry.firstReadAfterMs >= 0, 'a thread read answers after the drop');
          assert.ok(fixedAt, 'the reply paints and the saved-copy label goes: ' + JSON.stringify(entry.final));
          assert.ok(entry.paintedAfterFirstReadMs <= 2000, 'within 2 s of the first read that answers: ' + JSON.stringify(entry));
          assert.equal(entry.final.replies, 1, 'one copy of the reply');
          if (c.routed) assert.ok(entry.agentReads > 0, 'the routed thread is read from its own agent');
          if (c.c409) {
            assert.equal(entry.after409.down, false, 'a 409 list answer is not "can\'t reach Wizard": ' + JSON.stringify(entry.after409));
            assert.equal(entry.reopen409.saved, false, 'reopened during 409 answers: no saved-copy label ' + JSON.stringify(entry.reopen409));
            assert.equal(entry.reopen409.reply, true, 'and the reply shows');
          }
          assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        }
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, c.name + '-failure.png') }).catch(() => {}); }
      finally { for (const r of hung.splice(0)) r.abort().catch(() => {}); await context.close().catch(() => {}); }
      report.push(entry); console.log(JSON.stringify(entry));
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (!broken && report.some(r => !r.pass)) { console.error('FAIL'); process.exit(1); }
  console.log(broken ? 'baseline recorded' : 'PASS');
})().catch(e => { console.error(e); process.exit(1); });
