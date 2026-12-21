'use strict';
// wizard-ux issue 3139 in a real browser: offline, every thread this phone already opened paints its saved copy at
// once (labelled), never the grey skeleton, both when Wizard's reads fail at once (airplane mode, setOffline) and when
// they hang (an Android VPN still up: nothing answers). A thread never opened on this device says so in one line once Wizard is known down (issue 3185: not on a missed probe alone).
// Back online, the thread refreshes to the live copy with no duplicate turns.
// Phone 412x915 (Nebula), desktop 1440x900 and narrow desktop 900x800. Synthetic transport only.
// Each case also reloads the shell while offline (the app relaunched in airplane mode: static files still load from
// the app's own copy) and reopens the threads there.
// QA_EXPECT=broken (with QA_WEB=<main>/web) records the old behaviour instead of asserting the fix.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://offline-saved-threads.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'offline-saved-threads-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const IDS = ['qa-t1', 'qa-t2', 'qa-t3', 'qa-t4', 'qa-long'], NEVER = 'qa-never'; // qa-long: over the 2.5 MB keep cap
const MSGS = Object.fromEntries([...IDS, NEVER].map((id, i) => [id, [
  { id: 1, role: 'user', content: `Question number ${i + 1}`, timestamp: (now - 9e5 + i * 1000) / 1000 },
  { id: 2, role: 'assistant', content: `ANSWER_${id.toUpperCase()} is here.`, timestamp: (now - 8e5 + i * 1000) / 1000 },
]]));
MSGS['qa-long'] = [...Array.from({ length: 30 }, (_, i) => ({ id: 10 + i, role: i % 2 ? 'assistant' : 'user', content: `Long part ${i} ` + 'x'.repeat(100000), timestamp: (now - 9.5e5 + i) / 1000 })), ...MSGS['qa-long']];
const raw = (id, i) => ({ id, title: `Thread ${id}`, runtime: 'direct', source: 'wizard-mobile', status: 'completed', updated_at: iso(now - 8e5 + i * 1000), updatedAt: iso(now - 8e5 + i * 1000),
  last_active: (now - 8e5 + i * 1000) / 1000, message_count: MSGS[id].length, messageCount: MSGS[id].length, preview: 'is here.',
  wizard_last_user_at: MSGS[id][0].timestamp, wizard_last_assistant_at: MSGS[id][1].timestamp, wizard_activity_at: MSGS[id][1].timestamp });
const ROWS = [...IDS, NEVER].map(raw);
const CASES = (process.env.QA_CASES || 'phone-fail,phone-hang,phone-silent,phone-cold,desktop-fail,narrow-hang').split(',').map(n => {
  const [shell, mode] = n.split('-'); // mode: fail | hang | cold (hang, nothing known before the relaunch) | silent (hang, reopened at once)
  return { name: n, mode, shell: shell === 'phone' ? 'phone' : 'desktop', w: shell === 'phone' ? 412 : shell === 'narrow' ? 900 : 1440, h: shell === 'phone' ? 915 : shell === 'narrow' ? 800 : 900 };
});
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const c of CASES) {
      const phone = c.shell === 'phone';
      const context = await browser.newContext(phone
        ? { viewport: { width: c.w, height: c.h }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
        : { viewport: { width: c.w, height: c.h }, serviceWorkers: 'block' });
      const entry = { name: c.name, errors: [], opens: {} };
      let down = false; const hung = [];
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ c }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaCold')) { sessionStorage.removeItem('qaCold'); localStorage.removeItem('wos.wizard-unreachable.v1'); }
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': c.shell, 'wux.shell': c.shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { c });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (p.startsWith(prefix)) {
            if (p === prefix + 'installed-apps.json') return down ? r.abort('internetdisconnected') : r.fulfill({ json: { apps: [] } });
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (down) { if (c.mode !== 'fail') { hung.push(r); return; } return r.abort('internetdisconnected'); }
          if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], has_more: false } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), i = ROWS.findIndex(x => x.id === sid);
            if (i < 0) return r.fulfill({ status: 404, json: { error: 'missing' } });
            if (sid === NEVER && m[2]) return r.abort('connectionrefused'); // the background preload never keeps a copy of it
            return r.fulfill({ json: m[2] ? { data: MSGS[sid], has_more: false, pagination: { returned: MSGS[sid].length } } : { session: ROWS[i] } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        const boot = async () => {
          await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
          await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        };
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const list = async () => { if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList()); };
        const back = async () => { if (phone) await page.evaluate(() => __wos.onBack()); else await page.evaluate(() => __wux.escStep?.()); await nap(250); };
        const thread = () => page.locator('.ch-thread').filter({ visible: true }).first();
        const openRow = async sid => {
          await list(); await vis(`.ch-list [data-chopen="${sid}"]`).waitFor({ timeout: 15000 });
          await vis(`.ch-list [data-chopen="${sid}"]`).click();
        };
        // What the open thread shows, sampled for `ms`: the first time its answer shows, and whether grey bars ever showed.
        const watch = (sid, ms) => page.evaluate(async ({ sid, ms }) => {
          const t0 = performance.now(), want = `ANSWER_${sid.toUpperCase()}`; let shownAt = -1, skelSeen = false, text = '';
          const th = () => [...document.querySelectorAll('.ch-thread')].find(n => n.offsetParent || n.getClientRects().length);
          while (performance.now() - t0 < ms) {
            const n = th(); text = n ? n.innerText : '';
            if (n && n.querySelector('.skel, .ch-skel, [class*="skel"]')) skelSeen = true;
            if (shownAt < 0 && text.includes(want)) shownAt = Math.round(performance.now() - t0);
            await new Promise(r => setTimeout(r, 50));
          }
          const n = th();
          return { shownAt, skelSeen, saved: !!n?.querySelector('.ch-saved'), skelNow: !!n?.querySelector('[class*="skel"]'), answers: (text.match(new RegExp(want, 'g')) || []).length, tail: text.replace(/\s+/g, ' ').slice(-220) };
        }, { sid, ms });
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html')); await boot();
        // 1. Online: open each of the five threads once, so this device keeps its copy.
        for (const sid of IDS) { await openRow(sid); await thread().getByText(`ANSWER_${sid.toUpperCase()}`).waitFor({ timeout: 10000 }); await back(); }
        await nap(800); // the IndexedDB writes have landed
        // 2. Offline on the same page: reopen each.
        down = true;
        if (c.mode === 'fail') await context.setOffline(true); // airplane mode: the device says offline too
        else if (c.mode === 'silent') {} // reads hang and the shell hasn't noticed yet: reopen at once
        else {
          // Reads hang (a VPN still up): the list read gives up after its own 30 s deadline, then Wizard is known down.
          await page.evaluate(() => window.WizLive.refresh());
          await page.waitForFunction(() => window.WizLive.error === 'offline', null, { timeout: 40000, polling: 500 });
        }
        for (const sid of IDS) { await openRow(sid); entry.opens['same-' + sid] = await watch(sid, 1500); await back(); }
        await openRow(NEVER); await nap(1500);
        entry.never = (await thread().innerText()).replace(/\s+/g, ' ').slice(-300);
        entry.neverSkel = await thread().evaluate(n => !!n.querySelector('[class*="skel"]'));
        await page.screenshot({ path: path.join(out, `${c.name}-never.png`) });
        await back();
        await openRow(IDS[0]); await nap(400); await page.screenshot({ path: path.join(out, `${c.name}-saved.png`) }); await back();
        // 3. Relaunched offline: the shell reloads with no Wizard behind it. 'cold': this device never saw Wizard
        // fail before the relaunch, so nothing is known until reads have hung for a moment (the copy shows within 1 s).
        if (c.mode === 'cold') await page.evaluate(() => sessionStorage.setItem('qaCold', '1')); // cleared as the new page starts
        await page.reload(); await boot();
        for (const sid of IDS) { await openRow(sid); entry.opens['reload-' + sid] = await watch(sid, 1500); if (sid === IDS[0]) await page.screenshot({ path: path.join(out, `${c.name}-reload.png`) }); await back(); }
        // 4. Back online: the open thread refreshes to the live copy, no duplicate turns.
        await openRow(IDS[1]); await nap(300);
        down = false; if (c.mode === 'fail') await context.setOffline(false); for (const r of hung.splice(0)) r.abort('internetdisconnected').catch(() => {});
        MSGS[IDS[1]] = [...MSGS[IDS[1]], { id: 3, role: 'user', content: 'Follow up', timestamp: now / 1000 - 60 }, { id: 4, role: 'assistant', content: 'LIVE_FRESH_REPLY', timestamp: now / 1000 - 30 }];
        ROWS[1] = raw(IDS[1], 1);
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await thread().getByText('LIVE_FRESH_REPLY').waitFor({ timeout: 20000 }).catch(() => {});
        entry.online = await watch(IDS[1], 300); entry.onlineFresh = (await thread().innerText()).includes('LIVE_FRESH_REPLY');
        await page.screenshot({ path: path.join(out, `${c.name}-online.png`) });
        MSGS[IDS[1]] = MSGS[IDS[1]].slice(0, 2); ROWS[1] = raw(IDS[1], 1);
        await back();
        // 5. Online relaunch: unchanged, threads open from Wizard with no saved-copy label.
        await page.reload(); await boot();
        await openRow(IDS[2]); entry.onlineReload = await watch(IDS[2], 1500); await back();
        if (!broken) {
          for (const [k, o] of Object.entries(entry.opens)) {
            assert.ok(o.shownAt >= 0 && o.shownAt <= 1000, `${k}: saved copy within 1 s ${JSON.stringify(o)}`);
            // Nothing known yet ('cold' relaunch, 'silent' hang): a thread with no current copy cached may show grey bars until
            // the probe gets no answer (0.9 s); a long chat's partial copy is never painted as current.
            if (!((c.mode === 'cold' && k.startsWith('reload-')) || (c.mode === 'silent' && k.startsWith('same-')) || (k.endsWith('qa-long') && c.mode === 'silent'))) assert.equal(o.skelSeen, false, `${k}: never the grey skeleton ${JSON.stringify(o)}`);
            assert.equal(o.skelNow, false, `${k}: no grey bars left ${JSON.stringify(o)}`);
            assert.equal(o.saved, true, `${k}: labelled as a saved copy ${JSON.stringify(o)}`);
            assert.equal(o.answers, 1, `${k}: one copy of the answer`);
          }
          // 'silent': reads hang but nothing says Wizard is down yet (the device is online, the list hasn't failed): a
          // missed probe alone is not an outage (wizard-ux issue 3185), so a never-opened thread keeps loading, no line.
          if (c.mode === 'silent') assert.doesNotMatch(entry.never, /No saved copy on this device yet/, 'only a missed probe: still loading, no line: ' + entry.never);
          else {
            assert.equal(entry.neverSkel, false, 'a never-opened thread shows no grey bars: ' + entry.never);
            assert.match(entry.never, /No saved copy on this device yet/, 'it says so in one line: ' + entry.never);
          }
          assert.equal(entry.onlineFresh, true, 'back online the live copy paints: ' + entry.online.tail);
          assert.equal(entry.online.saved, false, 'and drops the saved-copy label');
          assert.equal(entry.online.answers, 1, 'no duplicate turns');
          assert.ok(entry.onlineReload.shownAt >= 0 && !entry.onlineReload.saved, 'online relaunch opens from Wizard, unlabelled: ' + JSON.stringify(entry.onlineReload));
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
