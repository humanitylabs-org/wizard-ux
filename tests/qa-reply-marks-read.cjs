'use strict';
// wizard-ux issue 2711 in a real browser: replying means the owner is caught up. A reply that sits above the owner's
// own latest message never counts in the ↑ / ↓ New pills and never makes the thread unread (bold row, unread count),
// even when it was never on screen here (answered by voice, from a notification, the Inbox or another device).
//   answered: reply A (unread by the read record), then the owner's message, nothing after it: no pill, not unread.
//   after:    reply A, the owner's message, then replies B and C: only B (above the view) counts: "↑ 1 New".
// Main (Archimedes) and every routed kind (a host profile, a container, a restricted agent), each with both threads.
// Phone 412x915 and desktop 1440x900, Nebula. Synthetic transport only; writes are answered in memory.
// QA_WEB=<main>/web QA_EXPECT=broken runs the baseline (A still counts, the answered thread is unread).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chat-activity.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-read-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const ROUTES = ['host', 'container', 'restricted'];
for (const id of ROUTES) AGENTS.push({ id, label: id[0].toUpperCase() + id.slice(1), harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const para = (n, w) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}: the Mac app needs a clean reinstall, its old login item removed and the keychain entry checked before it opens again.`).join('\n\n');
const S = 1000, T0 = now / S - 9000; // seconds
const OLD = []; // read history: three questions and answers
for (let i = 0; i < 3; i++) OLD.push({ role: 'user', content: 'Step ' + (i + 1) + '?', timestamp: T0 + i * 600 }, { role: 'assistant', content: para(3, 'Answer'), timestamp: T0 + 10 + i * 600 });
const readAt = iso((T0 + 10 + 2 * 600) * S); // the read record: through the third answer
const A = { role: 'assistant', content: 'Reply A: ' + para(3, 'Reply A'), timestamp: now / S - 1800 }; // unread by the record
const OWN = { role: 'user', content: 'Thanks, I did that. ' + para(6, 'My note'), timestamp: now / S - 1200 }; // answered elsewhere
const B = { role: 'assistant', content: 'Reply B: ' + para(2, 'Reply B'), timestamp: now / S - 600 };
const C = { role: 'assistant', content: 'Reply C: ' + para(14, 'Reply C'), timestamp: now / S - 300 }; // a later message: its own turn
const kindOf = id => id.split('-')[1]; // qa-ans[-<route>] answered, qa-aft[-<route>] replies after
const MSG = { ans: [...OLD, A, OWN], aft: [...OLD, A, OWN, B, C] };
const row = (id, title, last, user) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(last * S), last_assistant_at: iso(last * S), last_user_at: iso(user * S), last_active: last, message_count: MSG[kindOf(id)].length, preview: 'Done.' });
const pair = (sfx, tag) => [row('qa-ans' + sfx, 'Mac app reinstall' + tag, A.timestamp, OWN.timestamp), row('qa-aft' + sfx, 'Keychain fix' + tag, C.timestamp, OWN.timestamp)];
const LISTS = { '': pair('', ''), ...Object.fromEntries(ROUTES.map(r => [r, pair('-' + r, ' · ' + r)])) };
const ALL = Object.values(LISTS).flat();
const SEEN = { initializedAt: 1, threads: Object.fromEntries(Object.entries(LISTS).flatMap(([r, rows]) => rows.map(x => [(r ? `agent/${r}/` : '') + 'direct:' + x.id, { messageCount: 7, status: 'completed', updatedAt: readAt, assistantActivityAt: readAt, seenAt: now - 864e5 }]))) };
const WANT = { ans: { unread: false, up: '', down: '' }, aft: { unread: true, up: '↑ 1 New', down: '' } };
// (main opens the unread answered thread on reply A, so A is seen there; its row is still unread)
const BROKEN = { ans: { unread: true }, aft: { up: '↑ 2 New' } };
const cases = (process.env.QA_CASES || 'phone,desktop').split(','), expectBroken = process.env.QA_EXPECT === 'broken';
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const sid of (process.env.QA_THREADS ? process.env.QA_THREADS.split(',') : ALL.map(x => x.id))) {
      const phone = shell === 'phone', stem = `${shell}-${sid}`, entry = { stem, errors: [], writes: [] }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
        }, { phone });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = structuredClone(SEEN);
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push(method + ' ' + p);
            if (method === 'PUT' && p === '/wizard/thread-seen') { const next = q.postDataJSON(); seen = next?.threads ? next : seen; return r.fulfill({ json: { ok: true, state: seen } }); }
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: LISTS[u.searchParams.get('agent') || ''] || [], has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: MSG[kindOf(s.id)] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        // The list's read state before the thread opens (opening it marks it read).
        // the list row the owner sees (a routed thread's row comes from its agent's list)
        const rowOf = id => [window.WizLive?.session?.(id), ...Object.values(window.WizLive?.agentSessions || {}).flat()].find(x => x?.id === id);
        await page.waitForFunction(`(${rowOf})(${JSON.stringify(sid)})`, null, { timeout: 15000 });
        entry.unread = await page.evaluate(`(id => { const r = (${rowOf})(id); return !!window.WizLive.isNew(r); })(${JSON.stringify(sid)})`);
        await page.screenshot({ path: path.join(out, `${stem}-list.png`) });
        await page.locator(`[data-chopen="${sid}"]`).filter({ visible: true }).first().click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].filter(n => n.getClientRects().length).length >= 4, null, { timeout: 15000 });
        await nap(3600); // through the opening settle
        const pills = () => page.evaluate(() => Object.fromEntries(['up', 'down'].map(d => { const b = [...document.querySelectorAll(`[data-chjump="${d}"]`)].find(n => !n.hidden && n.getClientRects().length); return [d, b ? [...b.children].map(c => c.textContent.trim()).join(' ') : '']; })));
        Object.assign(entry, await pills());
        await page.screenshot({ path: path.join(out, `${stem}-thread.png`) });
        if (expectBroken) { entry.ok = Object.entries(BROKEN[kindOf(sid)]).every(([k, v]) => entry[k] === v); continue; }
        assert.deepEqual({ unread: entry.unread, up: entry.up, down: entry.down }, WANT[kindOf(sid)], stem);
        if (kindOf(sid) === 'aft') { // the one New is reply B, and a tap lands on it
          await page.locator('[data-chjump="up"]').filter({ visible: true }).first().click(); await nap(600);
          entry.landed = await page.evaluate(() => { const n = [...document.querySelectorAll('.ch-msgs .msg.a')].find(x => x.getClientRects().length && x.textContent.includes('Reply B')); const r = n.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; });
          assert.equal(entry.landed, true, `${stem}: the tap lands on reply B`);
          entry.after = await pills(); assert.deepEqual(entry.after, { up: '', down: '' }, `${stem}: after the tap`);
        }
        assert.deepEqual(entry.errors, []);
        entry.ok = true;
      } finally { await context.close(); }
    }
    if (expectBroken) assert.ok(report.every(e => e.ok), 'baseline: expected the bug (A counted, answered thread unread)');
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify({ unread: e.unread, up: e.up, down: e.down, landed: e.landed, after: e.after, errors: e.errors }));
  }
})().catch(e => { console.error(e); process.exit(1); });
