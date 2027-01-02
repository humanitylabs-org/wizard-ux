'use strict';
// wizard-ux issue 2166 in a real browser (on for everyone, no switch): Mark done finishes the job in one tap.
//   one   a thread whose only open ask is a plain needs-you: Mark done clears it and archives the thread (Undo brings it
//         back, Needs you included); the Agent Service gets one quiet owner event; no run starts.
//   two   a thread with two open asks (the status line lists two needs-you items): Mark done on one leaves the thread in
//         Inbox with the other ask on its Needs you line; no run starts.
//   dup   two items that are one ask reworded (issue 3224): one Mark done clears both and archives; Undo brings it back.
//   trio  those two and another ask: the first Mark done leaves only the other ask, the second archives the thread.
//   appr  an approval ask ("Reply ship to send it"): Mark done starts a turn in that thread (one owner message, a
//         reply-button tap "Tapped Mark done · <ask>") and archives it.
// Surfaces: the thread's Needs you line (all), the row menu in the list (QA_SURFACE=menu), the thread's action row
// (QA_SURFACE=row). The phone's row menu (a finger hold) has no Mark done (wizard-ux issue 3290): there QA_SURFACE=menu
// checks its actions, and that Archive (its "waiting on you" stop, Undo) never resolves or approves the request; `fin` is
// a finished chat with nothing to do. Main (Archimedes) and routed (host profile, container, restricted) threads. Phone 412x915 and
// desktop 1440x900 (Classic), Nebula + Grove. Synthetic transport only; writes in memory.
// QA_OUT=<dir> keeps the shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://mark-done.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'mark-done-evidence');
const SURFACE = process.env.QA_SURFACE || 'line';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ASK = { fin: 'The desk lamp is ordered.', one: 'Pick a colour for the desk lamp', two: 'Pick a colour for the desk lamp', appr: 'Phone update for everyone is ready. Reply ship to send it',
  dup: 'Send the updated email so Buddy can sign up', trio: 'Send the updated email so Buddy can sign up' };
const OTHER = 'Choose the sofa fabric';
const ITEMS = { two: [{ id: 'lamp-colour', title: 'Desk lamp colour', ask: ASK.two }, { id: 'sofa-fabric', title: 'Sofa fabric', ask: OTHER }] };
ITEMS.dup = [{ id: 'buddy-email', title: 'Send the updated email', ask: ASK.dup }, { id: 'buddy-cf', title: 'Request a personal Cloudflare', ask: 'Send the updated email.' }];
ITEMS.trio = [...ITEMS.dup, { id: 'sofa-fabric', title: 'Sofa fabric', ask: OTHER }];
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const att = kind => kind === 'fin' ? undefined : ({ state: 'needs_you', ask: ASK[kind], ...(ITEMS[kind] ? { items: ITEMS[kind] } : {}) });
const shape = (id, title, kind, at) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_assistant_at: iso(at), last_active: at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: ASK[kind], wizard_attention: att(kind) });
const SCEN = { ...(SURFACE === 'menu' ? { 'qa-fin': 'fin' } : {}), 'qa-one': 'one', 'qa-two': 'two', 'qa-dup': 'dup', 'qa-trio': 'trio', 'qa-appr': 'appr', 'qa-h1': 'one', 'qa-k1': 'one', 'qa-x1': 'one' };
const ROWS = [...(SURFACE === 'menu' ? [shape('qa-fin', 'Finished chat', 'fin', now - 90e3)] : []), shape('qa-one', 'Desk lamp', 'one', now - 390e3), shape('qa-two', 'Living room', 'two', now - 290e3), shape('qa-dup', 'Buddy email', 'dup', now - 270e3), shape('qa-trio', 'Buddy and sofa', 'trio', now - 250e3), shape('qa-appr', 'Phone update', 'appr', now - 190e3)];
const ROUTED = { host: [shape('qa-h1', 'Host lamp', 'one', now - 380e3)], container: [shape('qa-k1', 'Box lamp', 'one', now - 370e3)], restricted: [shape('qa-x1', 'Locked lamp', 'one', now - 360e3)] };
const AGENT_OF = { 'qa-h1': 'host', 'qa-k1': 'container', 'qa-x1': 'restricted' };
const t0 = now / 1000 - 400;
const msgs = kind => [{ id: 11, role: 'user', content: 'Can you sort out the room?', timestamp: t0 },
  { id: 12, role: 'assistant', content: `Here is where we are.\n\n${ASK[kind]}${kind === 'two' ? `\n\nAlso: ${OTHER}.` : ''}`, ...(kind === 'fin' ? {} : { wizard_ask: ASK[kind], wizard_state: 'needs_you' }), timestamp: t0 + 10 }];
const cases = (process.env.QA_CASES || 'phone,classic').split(','), skins = (process.env.QA_SKINS || 'nebula,grove').split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of skins) for (const sid of (process.env.QA_THREADS || Object.keys(SCEN).join(',')).split(',')) {
      if (shell !== 'phone' && SCEN[sid] === 'fin') continue; // the phone's hold menu only
      const phone = shell === 'phone', kind = SCEN[sid], stem = `${SURFACE}-${shell}-${skin}-${sid}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = { initializedAt: 1, threads: {} };
        const archived = new Set(), events = [];
        const rowsOf = list => list.map(s => {
          const out = { ...s, archived: archived.has(s.id) };
          // The Agent Service's projection: an owner done event newer than the reply takes that ask off the row.
          const done = events.filter(e => e.thread === s.id && !e.undone);
          if (done.length) {
            const a = s.wizard_attention, gone = new Set(done.map(e => e.ask));
            const left = (a.items || []).filter(i => !gone.has(i.ask) && !done.some(e => e.item && e.item === i.id));
            if (gone.has(a.ask)) { if (left.length) out.wizard_attention = { state: 'needs_you', ask: left[0].ask, items: left }; else delete out.wizard_attention; }
          }
          return out;
        });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p + ' ' + (q.postData() || '').slice(0, 2000));
            if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
            const sm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && sm) { const b = q.postDataJSON() || {}; const id = decodeURIComponent(sm[1]); if (b.archived === true) archived.add(id); if (b.archived === false) archived.delete(id); return r.fulfill({ json: { ok: true } }); }
            if (p === '/wizard/v1/thread-done') {
              const b = q.postDataJSON() || {};
              if (b.undo) { for (const e of events) if (e.id === b.undo) e.undone = true; return r.fulfill({ json: { ok: true, undone: true } }); }
              const ev = { id: b.id, thread: b.thread, agent: b.agent || 'hermes', item: b.item || '', ask: b.ask, approval: !!b.approval }; events.push(ev);
              return r.fulfill({ json: { ok: true, event: ev } });
            }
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rowsOf(ROUTED[u.searchParams.get('agent')] || ROWS), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = rowsOf([...ROWS, ...Object.values(ROUTED).flat()]).find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: msgs(SCEN[s.id]) } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        const openList = () => page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await openList();
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const look = () => page.evaluate(({ sid }) => {
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const th = [...document.querySelectorAll('.ch-thread')].find(n => shown(n) && n.querySelector('.ch-msgs'));
          const s = window.WizLive?.session?.(sid);
          return { archived: !!s?.archived, open: !!th, needs: th ? [...th.querySelectorAll('.ch-needs-line .ch-needs-ask, .ch-rcard[data-needs-line] .ch-rcard-sum')].filter(shown).map(n => n.textContent.trim()) : [],
            markDone: th ? [...th.querySelectorAll('[data-chmarkdone]')].filter(shown).length : 0, undo: [...document.querySelectorAll('.ch-undo')].filter(shown).map(n => n.textContent.trim()),
            row: [...document.querySelectorAll(`[data-chopen="${sid}"]`)].filter(shown).length };
        }, { sid });
        // The thread from the list (a routed thread is listed in its agent's view too, the main list unifies them).
        if (SURFACE === 'menu' && phone) {
          const labels = () => page.evaluate(() => [...document.querySelectorAll('.ch-sheet-b button')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
          const hold = async () => { // a finger's hold (the lift is cancelled: this emulation taps whatever is under it)
            const b = await vis(`[data-chopen="${sid}"]`).boundingBox(), c = await context.newCDPSession(page);
            await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] }); await nap(1000);
            await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); await c.detach(); await nap(300);
          };
          await hold();
          entry.got.menu = await labels();
          await page.screenshot({ path: path.join(out, `${stem}-menu.png`), fullPage: false });
          assert.deepEqual(entry.got.menu, ['Rename', 'Pin to top', ...(AGENT_OF[sid] ? [] : ['Send to inbox']), 'Move to channel…', 'Snooze', 'Archive'], `${stem}: the hold menu, without Mark done`);
          assert.equal(await page.locator('.ch-sheet .ch-peek').filter({ visible: true }).count(), 0, `${stem}: no preview of the chat (wizard-os issue 1875)`);
          const isArchived = () => page.evaluate(sid => !!window.WizLive?.session?.(sid)?.archived, sid);
          await vis('[data-rsact="done"]').click(); await nap(400);
          if (kind !== 'fin') { // an open request: the stop asks first, and Cancel keeps the chat
            await page.screenshot({ path: path.join(out, `${stem}-confirm.png`), fullPage: false });
            await vis('[data-archask="no"]').click(); await nap(300);
            assert.equal(await isArchived(), false, `${stem}: Cancel keeps it`);
            await hold(); await vis('[data-rsact="done"]').click(); await vis('[data-archask="yes"]').click(); await nap(400);
          }
          assert.equal(await page.locator('[data-archask]').filter({ visible: true }).count(), 0, `${stem}: nothing left to confirm`);
          await nap(500);
          assert.equal(await isArchived(), true, `${stem}: Archive archives it`);
          await page.screenshot({ path: path.join(out, `${stem}-archived.png`), fullPage: false });
          await vis('.ch-undo [data-chundo]').click(); await nap(900);
          assert.equal(await isArchived(), false, `${stem}: Undo restores it`);
          await openList(); await nap(500); await vis(`[data-chopen="${sid}"]`).click(); await nap(1200);
          const back = entry.got.back = await look();
          await page.screenshot({ path: path.join(out, `${stem}-undone.png`), fullPage: false });
          assert.deepEqual(back.needs, kind === 'fin' ? [] : [ASK[kind]], `${stem}: the request is still open in the chat`);
          assert.equal(back.markDone > 0, kind !== 'fin', `${stem}: the open chat keeps its own Mark done`);
          assert.deepEqual(entry.writes.filter(w => /thread-done|\/runs|approv/.test(w)), [], `${stem}: nothing resolved, approved or started`);
          entry.ok = true; assert.deepEqual(entry.errors, []);
          continue;
        }
        if (SURFACE === 'menu') {
          const row = vis(`[data-chopen="${sid}"]`);
          await row.click({ button: 'right' }).catch(() => {});
          if (!(await page.locator('[data-rsmarkdone]').filter({ visible: true }).count())) { await row.click({ delay: 700 }).catch(() => {}); }
          await page.waitForTimeout(400);
          entry.got.before = await look();
          await page.screenshot({ path: path.join(out, `${stem}-menu.png`), fullPage: false });
          await vis('[data-rsmarkdone]').click();
        } else {
          await vis(`[data-chopen="${sid}"]`).click();
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), null, { timeout: 15000 });
          await nap(1200);
          entry.got.before = await look();
          await page.screenshot({ path: path.join(out, `${stem}-before.png`), fullPage: false });
          assert.deepEqual(entry.got.before.needs, [ASK[kind]], `${stem}: the Needs you line shows the ask`);
          await vis(SURFACE === 'row' ? '.ch-tacts [data-chmarkdone]' : '.ch-needs-line [data-chmarkdone], .ch-rcard [data-chmarkdone]').click();
        }
        await nap(900);
        const after = await look(); entry.got.after = after;
        await page.screenshot({ path: path.join(out, `${stem}-after.png`), fullPage: false });
        const runs = () => entry.writes.filter(w => w.startsWith('POST /wizard/hermes/v1/runs'));
        const doneWrites = () => entry.writes.filter(w => w.startsWith('POST /wizard/v1/thread-done'));
        const copies = ['dup', 'trio'].includes(kind) ? 1 : 0; // one event per item of the ask (issue 3224)
        assert.equal(doneWrites().length, 1 + copies, `${stem}: one owner event (${entry.writes.map(w => w.slice(0, 90)).join(' | ')})`);
        const ev = JSON.parse(doneWrites()[0].replace(/^POST \S+ /, ''));
        assert.equal(ev.thread, sid); assert.equal(ev.ask, ASK[kind]); assert.equal(ev.agent || '', AGENT_OF[sid] || '');
        if (kind === 'trio') {
          assert.equal(after.archived, false, `${stem}: another ask still waits, so the thread stays`);
          if (SURFACE !== 'menu') {
            assert.deepEqual(after.needs, [OTHER], `${stem}: only the other ask is left, never the copy`);
            await nap(2200); assert.deepEqual((await look()).needs, [OTHER], `${stem}: still so after a refresh`);
            await vis(SURFACE === 'row' ? '.ch-tacts [data-chmarkdone]' : '.ch-needs-line [data-chmarkdone], .ch-rcard [data-chmarkdone]').click(); await nap(900);
            assert.equal((await look()).archived, true, `${stem}: the second Mark done finishes the thread`);
            await page.screenshot({ path: path.join(out, `${stem}-after2.png`), fullPage: false });
          }
        } else if (kind === 'two') {
          assert.equal(ev.item, 'lamp-colour', `${stem}: the event names the ask's item`);
          assert.equal(after.archived, false, `${stem}: another ask still waits, so the thread stays`);
          if (SURFACE !== 'menu') assert.deepEqual(after.needs, [OTHER], `${stem}: the other ask is on the Needs you line`);
          assert.equal(runs().length, 0, `${stem}: no run starts`);
          await nap(2200); // a list refresh from the box keeps the other ask
          if (SURFACE !== 'menu') assert.deepEqual((await look()).needs, [OTHER], `${stem}: still the other ask after a refresh`);
        } else {
          assert.equal(after.archived, true, `${stem}: Mark done archives the thread`);
          assert.equal(after.undo.length, 1, `${stem}: Undo is offered`);
          if (kind === 'appr') {
            assert.equal(ev.approval, true, `${stem}: an approval`);
            assert.equal(runs().length, 1, `${stem}: an approval starts a turn (${entry.writes.map(w => w.slice(0, 90)).join(' | ')})`);
            assert.match(runs()[0], /Tapped Mark done · Phone update for everyone is ready/, `${stem}: the turn carries the marked-done line`);
            assert.match(runs()[0], /WIZARD_TAPS_V1.*mark-done/, `${stem}: as a reply-button tap`);
          } else {
            assert.ok(!ev.approval, `${stem}: not an approval`);
            assert.equal(runs().length, 0, `${stem}: no run starts`);
            await vis('.ch-undo [data-chundo]').click(); await nap(900);
            if (SURFACE !== 'menu' && !phone) { /* desktop keeps the next thread open: reopen ours */ }
            const undone = await page.evaluate(sid => !!window.WizLive?.session?.(sid)?.archived, sid);
            entry.got.undone = undone;
            assert.equal(undone, false, `${stem}: Undo restores the thread`);
            assert.ok(entry.writes.some(w => w.startsWith('POST /wizard/v1/thread-done') && w.includes('"undo"')), `${stem}: Undo withdraws the owner event`);
            assert.equal(doneWrites().filter(w => w.includes('"undo"')).length, 1 + copies, `${stem}: every one of them`);
            await openList(); await nap(500);
            await vis(`[data-chopen="${sid}"]`).click(); await nap(1200);
            const back = await look(); entry.got.back = back;
            await page.screenshot({ path: path.join(out, `${stem}-undone.png`), fullPage: false });
            assert.deepEqual(back.needs, [ASK[kind]], `${stem}: Undo brings Needs you back`);
          }
        }
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } catch (e) { entry.error = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify({ before: e.got.before, after: e.got.after, writes: e.writes.map(w => w.slice(0, 70)) }));
  }
})().catch(e => { console.error(e); process.exit(1); });
