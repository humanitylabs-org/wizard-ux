'use strict';
// wizard-ux issue 2719 in a real browser (switch wizard/context-chat-actions; QA_SWITCH=off draws today's shell):
//   bg   work still underway (a background helper runs) while the reply asks him something: no Mark done anywhere in
//        the thread; the actions row is Snooze · Archive for now. Archive for now archives without telling the agent
//        it is done (no thread-done event, no run, no stop), and the helper's result brings the chat back with it.
//   fu   a follow-up watcher still owes a result: same, and the watcher is not stopped.
//   q    a settled answer to a direct question he asked ("What time does the pharmacy close today?"): no Didn't need me.
//   req  a settled reply to a plain request ("Book the table for 8"): Didn't need me is still offered.
// Switch off: Mark done shows on bg and fu, Didn't need me on q (today's shell). Main and routed (host) threads.
// Phone 412x915 and desktop 1440x900 (Classic). Synthetic transport only; writes in memory. QA_OUT=<dir> keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://context-actions.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'context-actions-evidence');
const ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/context-chat-actions';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ASK = 'Pick a colour for the desk lamp';
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } },
  { id: 'host', label: 'Host ops', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'h', hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const t0 = now / 1000 - 400;
const SAID = {
  bg: ['Find me the three cheapest desk lamps', `A helper is pulling prices now; I'll post them here when it's done.\n\nMeanwhile: ${ASK}`],
  fu: ['Tell me when the parcel arrives', `I'm watching the tracking page and will write here when it lands.\n\n${ASK}`],
  q: ['What time does the pharmacy close today?', 'It closes at 9 pm today.'],
  req: ['Book the table for 8 at Rosa', 'Booked: Rosa, 8 pm, two people.'],
};
const shape = (id, kind, at) => ({ id, title: { bg: 'Desk lamps', fu: 'Parcel', q: 'Pharmacy', req: 'Rosa' }[kind], runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at),
  last_assistant_at: iso(at), last_active: at / 1000, message_count: 2, messageCount: 2, archived: false, preview: SAID[kind][1],
  ...(kind === 'bg' || kind === 'fu' ? { wizard_attention: { state: 'needs_you', ask: ASK } } : {}),
  ...(kind === 'bg' ? { wizard_background: 'helper', wizard_helper_status: { phase: 'running', pending: 1 } } : {}),
  ...(kind === 'fu' ? { wizard_follow_up: { active: true, count: 1, names: ['Parcel tracking'] } } : {}) });
const SCEN = { 'qa-bg': 'bg', 'qa-fu': 'fu', 'qa-q': 'q', 'qa-req': 'req', 'qa-hbg': 'bg', 'qa-hq': 'q' };
const ROWS = [shape('qa-bg', 'bg', now - 390e3), shape('qa-fu', 'fu', now - 290e3), shape('qa-q', 'q', now - 190e3), shape('qa-req', 'req', now - 90e3)];
const ROUTED = { host: [shape('qa-hbg', 'bg', now - 380e3), shape('qa-hq', 'q', now - 180e3)] };
const AGENT_OF = { 'qa-hbg': 'host', 'qa-hq': 'host' };
const cases = (process.env.QA_CASES || 'phone,classic').split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const sid of (process.env.QA_THREADS || Object.keys(SCEN).join(',')).split(',')) {
      const phone = shell === 'phone', kind = SCEN[sid], stem = `${ON ? 'on' : 'off'}-${shell}-${sid}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(ON ? { [ID]: true } : {}) };
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = { initializedAt: 1, threads: {} };
        const archived = new Set(), result = new Map(); // sid -> the result's time once the work finished
        const rowsOf = list => list.map(s => {
          const o = { ...s, archived: archived.has(s.id) };
          const at = result.get(s.id);
          if (at) { // the work finished: its result is the agent's newest reply, the box un-archives the chat
            delete o.wizard_background; delete o.wizard_helper_status; delete o.wizard_follow_up; delete o.wizard_attention;
            Object.assign(o, { updated_at: iso(at), updatedAt: iso(at), last_assistant_at: iso(at), last_active: at / 1000, message_count: 3, messageCount: 3, preview: 'Here are the results.' });
          }
          return o;
        });
        const msgs = s => [{ id: 11, role: 'user', content: SAID[kind][0], timestamp: t0 }, { id: 12, role: 'assistant', content: SAID[kind][1], timestamp: t0 + 10,
          ...(kind === 'bg' || kind === 'fu' ? { wizard_ask: ASK, wizard_state: 'needs_you' } : {}) },
          ...(result.get(s.id) ? [{ id: 13, role: 'assistant', content: 'Here are the results.', timestamp: result.get(s.id) / 1000 }] : [])];
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p + ' ' + (q.postData() || '').slice(0, 300));
            if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
            const sm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && sm) { const b = q.postDataJSON() || {}; const id = decodeURIComponent(sm[1]); if (b.archived === true) archived.add(id); if (b.archived === false) archived.delete(id); return r.fulfill({ json: { ok: true } }); }
            return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: seen } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p.startsWith('/wizard/v1/attention-votes')) return r.fulfill({ json: { votes: [] } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rowsOf(ROUTED[u.searchParams.get('agent')] || ROWS), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = rowsOf([...ROWS, ...Object.values(ROUTED).flat()]).find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: msgs(s) } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        // The clock runs on its own; it is only moved forward past the archive's 60 s hold below.
        await page.clock.install({ time: now });
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        const openList = () => page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await openList();
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const look = () => page.evaluate(({ sid, agent }) => {
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const th = [...document.querySelectorAll('.ch-thread')].find(n => shown(n) && n.querySelector('.ch-msgs'));
          const s = agent ? window.WizLive?.sessionFor?.(sid, agent) : window.WizLive?.session?.(sid);
          const row = th ? [...th.querySelectorAll('.ch-tacts')].filter(shown).pop() : null;
          return { archived: !!s?.archived, open: !!th, markDone: th ? [...th.querySelectorAll('[data-chmarkdone]')].filter(shown).length : 0,
            row: row ? [...row.querySelectorAll('button')].filter(shown).map(b => b.textContent.trim()) : [],
            vote: th ? [...th.querySelectorAll('.ch-avote-b')].filter(shown).map(b => b.textContent.trim()) : [],
            listed: [...document.querySelectorAll(`[data-chopen="${sid}"]`)].filter(shown).length };
        }, { sid, agent: AGENT_OF[sid] || '' });
        await page.screenshot({ path: path.join(out, `${stem}-list.png`), fullPage: false });
        if (process.env.QA_DEBUG) console.log(await page.evaluate(sid => [...document.querySelectorAll('[data-chopen]')].map(n => n.dataset.chopen + ':' + (n.getClientRects().length > 0)).join(' '), sid));
        // A chat still working is listed under Sent (Working).
        // The tab a chat is listed in: the phone's Inbox / Sent pills, or the desktop title's view switcher.
        const tabTo = async name => {
          const tab = page.locator(`[data-chpill="${name.toLowerCase()}"], [data-chtab="${name.toLowerCase()}"]`).filter({ visible: true });
          if (await tab.count()) { await tab.first().click().catch(() => {}); await nap(600); return; }
          const pick = page.locator('[data-chswitch]').filter({ visible: true });
          if (await pick.count()) { await pick.first().click().catch(() => {}); await nap(500);
            await page.locator('button, [role=option], [role=menuitem], [role=tab]', { hasText: name }).filter({ visible: true }).first().click().catch(() => {}); await nap(600); }
        };
        // A chat still working is listed under Sent (Working).
        const find = async () => { if (!(await page.locator(`[data-chopen="${sid}"]`).filter({ visible: true }).count())) await tabTo('Sent'); };
        await find();
        if (kind === 'bg' || kind === 'fu') { // the row menu (long press / right click) says the same
          const row = vis(`[data-chopen="${sid}"]`);
          await row.click({ button: 'right' }).catch(() => {});
          if (!(await page.locator('.ch-sheet [data-rsact]').filter({ visible: true }).count())) await row.click({ delay: 700 }).catch(() => {});
          await nap(400);
          const menu = entry.got.menu = await page.evaluate(() => ({ markDone: [...document.querySelectorAll('.ch-sheet [data-rsmarkdone]')].filter(n => n.getClientRects().length).length,
            archive: [...document.querySelectorAll('.ch-sheet [data-rsact="done"]')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()) }));
          await page.screenshot({ path: path.join(out, `${stem}-menu.png`), fullPage: false });
          if (ON) { assert.equal(menu.markDone, 0, `${stem}: no Mark done in the row menu`); assert.deepEqual(menu.archive, ['Archive for now'], `${stem}: the menu archives for now`); }
          await page.keyboard.press('Escape'); await nap(300);
          if (await page.locator('.ch-sheet').filter({ visible: true }).count()) await page.mouse.click(5, 5);
          await nap(300); await find();
        }
        await vis(`[data-chopen="${sid}"]`).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), null, { timeout: 15000 });
        await nap(1400);
        const before = entry.got.before = await look();
        await page.screenshot({ path: path.join(out, `${stem}.png`), fullPage: false });
        const notDone = /Didn.t need me/;
        if (kind === 'bg' || kind === 'fu') {
          if (!ON) { assert.ok(before.markDone > 0, `${stem}: today Mark done shows while work is underway (${JSON.stringify(before)})`); entry.ok = true; continue; }
          assert.equal(before.markDone, 0, `${stem}: no Mark done while work is underway (${JSON.stringify(before)})`);
          assert.ok(before.row.includes('Archive for now'), `${stem}: Archive for now on the row (${before.row})`);
          assert.ok(before.row.includes('Snooze'), `${stem}: Snooze stays (${before.row})`);
          const from = entry.writes.length;
          await vis('.ch-tacts [data-chact="done"]').click(); await nap(900);
          const after = entry.got.after = await look();
          assert.equal(after.archived, true, `${stem}: Archive for now archives the chat`);
          const extra = entry.writes.slice(from).filter(w => !/^PUT \/wizard\/thread-seen|^(POST|PUT) \/wizard\/v1\/ui-preferences/.test(w));
          assert.ok(!extra.some(w => /thread-done|follow-ups\/stop|\/runs|stop/.test(w)), `${stem}: nothing cancels or finishes the work (${extra})`);
          assert.ok(extra.some(w => /^PATCH \/wizard\/hermes\/api\/sessions\/.*"archived":true/.test(w)), `${stem}: the archive is written (${extra})`);
          // The work finishes later: its result comes back to the same chat, and the chat comes back to the list.
          result.set(sid, now + 120e3); archived.delete(sid);
          await page.clock.fastForward('02:05');
          await page.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
          await page.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
          await openList(); await nap(800); if (!(await page.locator(`[data-chopen="${sid}"]`).filter({ visible: true }).count())) await tabTo('Inbox');
          const back = entry.got.back = await look();
          await page.screenshot({ path: path.join(out, `${stem}-result.png`), fullPage: false });
          assert.equal(back.archived, false, `${stem}: the result brings the chat back (${JSON.stringify(back)})`);
          assert.ok(back.listed > 0, `${stem}: listed again`);
          assert.ok(!entry.writes.slice(from).some(w => /thread-done|follow-ups\/stop/.test(w)), `${stem}: never told done or stopped`);
        } else if (kind === 'q') {
          if (!ON) assert.ok(before.vote.some(v => notDone.test(v)), `${stem}: today Didn't need me shows on an answer (${before.vote})`);
          else assert.ok(!before.vote.some(v => notDone.test(v)), `${stem}: no Didn't need me on the answer to his question (${before.vote})`);
        } else {
          assert.ok(before.vote.some(v => notDone.test(v)), `${stem}: Didn't need me still offered on a plain request (${before.vote})`);
        }
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } catch (e) { entry.error = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL ' + e.error, JSON.stringify(e.got));
  }
})().catch(e => { console.error(e.message); process.exit(1); });
