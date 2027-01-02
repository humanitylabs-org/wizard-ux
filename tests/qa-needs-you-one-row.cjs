'use strict';
// wizard-ux issue 3224 in a real browser (a bug, on for everyone; Miguel: "so many words on the screen"): a short reply
// whose status is needs_you with three open items (two of them the same ask reworded) shows ONE compact Needs you row:
// the chip, the ask on one line, a small "+1 more" chip and Mark done. Items whose ask is the main ask are not listed;
// "+1 more" opens the other item's title on one line. Exactly one Mark done is on screen per thread (the bottom actions
// row drops its own). The reply card (long reply, Short answer first on) follows the same rule. Phone 412x915 and desktop
// 1440x900 + 900x800. Synthetic transport only; writes in memory. QA_OUT=<dir> keeps shots.
// Run: node tests/qa-needs-you-one-row.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://needs-source.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'needs-one-row-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const ASK = 'Send the updated email so Buddy can set up his own Cloudflare account';
const ITEMS = [{ id: 'buddy-email', title: 'Send the updated email', ask: ASK }, { id: 'buddy-cf', title: 'Request Buddy\'s personal Cloudflare', ask: 'Send the updated email so Buddy can set up his own Cloudflare account.' },
  { id: 'oscar-rec', title: 'Send Oscar\'s recommendation', ask: 'Open Mail Drafts and send the updated reply' }];
const att = () => ({ state: 'needs_you', ask: ASK, items: ITEMS });
const shape = (id, title, at) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_assistant_at: iso(at), last_active: at / 1000, message_count: 16, messageCount: 16,
  archived: false, preview: 'Nothing needed from you.', wizard_attention: att(id) });
const ROWS = [shape('qa1line', 'Buddy Cloudflare', now - 20e3), shape('qa1card', 'Buddy Cloudflare long', now - 10e3)];
const NEW = now / 1000 - 600;
const LONG = Array.from({ length: 14 }, (_, i) => `Step ${i + 1}: the Thai deck search now matches tone marks and partial words, checked on the full deck.`).join('\n\n');
// A short reply (the Needs you line above it) and a long one (its reply card).
const msgs = sid => [{ id: 61, role: 'user', content: 'Where are we on the picker?', timestamp: NEW - 60 }, { id: 62, role: 'assistant', content: sid === 'qa1card' ? `The email draft is updated.\n\n${LONG}` : 'The email draft is updated. Send it and Buddy can sign up.', wizard_ask: ASK, wizard_state: 'needs_you', timestamp: NEW }];
const WINDOWS = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const THREADS = (process.env.QA_THREADS || 'qa1line,qa1card').split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const sid of THREADS) {
      const phone = shell === 'phone', stem = `${shell}-${sid}`, entry = { stem, errors: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: WINDOWS[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        // The card comes only with Short answer first on (miguel/reply-summary).
        const mix = { 'wizard/desktop-chats': true, ...(sid === 'qa1card' ? { 'miguel/reply-summary': true } : {}) };
        await context.addInitScript(({ phone, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, mix });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = { initializedAt: 1, threads: {} };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: u.searchParams.get('agent') && u.searchParams.get('agent') !== 'hermes' ? [] : ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: msgs(s.id) } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), phone);
        await page.evaluate(() => document.fonts.ready); await nap(600);
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis(`[data-chopen="${sid}"]`).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs .msg.a')].some(n => n.getClientRects().length), null, { timeout: 15000 });
        await nap(1200);
        await page.screenshot({ path: path.join(out, `${stem}.png`), fullPage: false });
        const dims = () => page.evaluate(() => {
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const th = [...document.querySelectorAll('.ch-thread')].find(shown);
          const m = [...th.querySelectorAll('.ch-msgs .msg.a')].filter(shown).at(-1);
          const card = m && [...m.querySelectorAll('.ch-rcard')].find(shown), line = [...th.querySelectorAll('.ch-needs-line')].find(shown);
          const box = card || line, r = n => n.getBoundingClientRect();
          const ask = card ? null : box.querySelector('.ch-needs-ask');
          const lh = ask ? parseFloat(getComputedStyle(ask).lineHeight) || 18 : 0;
          return { kind: card ? 'card' : 'line', h: Math.round(r(box).height),
            askLines: ask ? Math.round(r(ask).height / lh) : 0, askFull: ask ? ask.getAttribute('title') : null,
            titles: [...box.querySelectorAll('.ch-needs-ti')].filter(shown).map(n => n.textContent.trim()),
            rows: [...box.querySelectorAll('.ch-needs-also')].filter(shown).map(n => n.textContent.trim()),
            rowLines: [...box.querySelectorAll('.ch-needs-also')].filter(shown).map(n => Math.round(r(n).height)),
            more: [...box.querySelectorAll('[data-needs-more].ch-needs-more')].filter(shown).map(n => n.textContent.trim()),
            markDone: [...th.querySelectorAll('[data-chmarkdone]')].filter(shown).length,
            words: (card ? [...card.querySelectorAll('.ch-rcard-needs')].map(n => n.innerText).join(' ') : line.innerText).split(/\s+/).filter(Boolean).length,
            tacts: [...th.querySelectorAll('.ch-tacts button')].filter(shown).map(n => n.textContent.trim()) };
        });
        const d = await dims(); entry.got.folded = d;
        assert.equal(d.markDone, 1, `${stem}: exactly one Mark done on screen (${JSON.stringify(d)})`);
        assert.deepEqual(d.titles, [], `${stem}: no item titles by default`);
        assert.deepEqual(d.rows, [], `${stem}: no per-item rows by default`);
        assert.deepEqual(d.more, ['+1 more'], `${stem}: the other open item only as "+1 more" (the reworded asks are not listed)`);
        if (d.kind === 'line') {
          assert.equal(d.askLines, 1, `${stem}: the ask on one line`); assert.equal(d.askFull, ASK, `${stem}: full ask on hover`);
          assert.ok(d.h <= 48, `${stem}: one compact row (${d.h}px)`);
        }
        assert.ok(d.tacts.some(t => /Snooze/.test(t)), `${stem}: Snooze stays (${d.tacts})`);
        await vis('[data-needs-more].ch-needs-more').click(); await nap(500);
        const o = await dims(); entry.got.open = o;
        await page.screenshot({ path: path.join(out, `${stem}-open.png`), fullPage: false });
        assert.deepEqual(o.rows, ['Send Oscar\'s recommendation'], `${stem}: one tap lists the other item by its title`);
        assert.ok(o.rowLines.every(h => h <= 30), `${stem}: one line each (${o.rowLines})`);
        assert.equal(o.markDone, 1, `${stem}: still one Mark done`);
        if (o.kind === 'line') assert.ok(o.askLines >= 1, `${stem}`);
        // A tap on that row shows its whole ask (touch and keyboard have no hover), a second tap folds it.
        await vis('[data-needs-row]').click(); await nap(400);
        assert.deepEqual((await dims()).rows, ['Send Oscar\'s recommendation: Open Mail Drafts and send the updated reply'], `${stem}: a tap on the row shows its whole ask`);
        await page.screenshot({ path: path.join(out, `${stem}-row.png`), fullPage: false });
        await vis('[data-needs-row]').click(); await nap(400);
        assert.deepEqual((await dims()).rows, o.rows, `${stem}: a second tap folds it`);
        await vis('[data-needs-more].ch-needs-more').click(); await nap(500);
        const f2 = await dims(); entry.got.refolded = f2;
        assert.deepEqual(f2.rows, [], `${stem}: tapping again folds them`);
        // Mark done: the line or card now names the ask that still waits, never the one just done (nor its copy).
        const md = () => page.locator('.ch-needs-line [data-chmarkdone], .ch-rcard [data-chmarkdone], .ch-rend [data-chmarkdone]').filter({ visible: true }).first();
        const OTHER = ITEMS[2].ask;
        const now2 = () => page.evaluate(() => { const shown = n => n.getClientRects().length > 0; return [...document.querySelectorAll('.ch-needs-line .ch-needs-ask, .ch-rcard-sum, .ch-rend-ask')].filter(shown).map(n => n.textContent.trim()); });
        await md().click(); await nap(900);
        const d3 = await dims(); entry.got.afterDone = { ...d3, asks: await now2() };
        await page.screenshot({ path: path.join(out, `${stem}-done1.png`), fullPage: false });
        assert.deepEqual(entry.got.afterDone.asks.map(t => t.replace(/\.$/, '')), [OTHER], `${stem}: after Mark done the other ask shows`);
        assert.equal(d3.markDone, 1, `${stem}: one Mark done`); assert.deepEqual(d3.more, [], `${stem}: nothing more waits`);
        if (d3.kind === 'card') { // the full reply's end row names it too
          await vis('.ch-rcard-more').click(); await nap(700); await page.locator('.ch-rend').filter({ visible: true }).first().scrollIntoViewIfNeeded(); await nap(300);
          assert.deepEqual(await now2(), [OTHER], `${stem}: opened, the ask beside Mark done`);
          await page.screenshot({ path: path.join(out, `${stem}-done1-full.png`), fullPage: false });
        }
        await md().click(); await nap(900);
        assert.equal(await page.evaluate(sid => !!window.WizLive?.session?.(sid)?.archived, sid), true, `${stem}: the last Mark done archives the thread`);
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } catch (e) { entry.error = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got), e.error || '');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
