'use strict';
// wizard-os issue 1688 in a real browser (a bug, on for everyone): a thread whose reply leaves eight open items keeps
// the answer on screen. Since wizard-ux issue 3224 the Needs you line (short reply) and the reply card (long reply,
// Short answer first on) show no item rows at all, only one "+7 more" chip; opened, each item is one line, and a title
// the Agent Service cut at 40 characters ("…") gives way to the item's full ask. Phone 412x915 and desktop 1440x900 + 900x800. Synthetic transport
// only; writes in memory. QA_OUT=<dir> keeps shots. Run: node tests/qa-needs-you-compact.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://needs-source.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'needs-compact-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
const ASK8 = 'Pick which provider the picker adds first and confirm the sign-in order';
const ITEMS8 = Array.from({ length: 8 }, (_, i) => ({ id: 'it' + i, title: ['Picker: sign in with Claude and add pro…', 'Best ChatGPT model as default', 'Accept Korean Tutor repo invite', 'Accept Thai (Astra) repo invite', 'Choose the private chat model', 'Approve the calendar sync change', 'Pick a colour for the desk lamp', 'Confirm the backup schedule'][i], ask: i === 0 ? ASK8 : 'Ask number ' + i + ' about the open item' }));
const att = () => ({ state: 'needs_you', ask: ASK8, items: ITEMS8 });
const shape = (id, title, at) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_assistant_at: iso(at), last_active: at / 1000, message_count: 16, messageCount: 16,
  archived: false, preview: 'Nothing needed from you.', wizard_attention: att(id) });
const ROWS = [shape('qa8line', 'Eight short', now - 20e3), shape('qa8card', 'Eight long', now - 10e3)];
const NEW = now / 1000 - 600;
const LONG = Array.from({ length: 14 }, (_, i) => `Step ${i + 1}: the Thai deck search now matches tone marks and partial words, checked on the full deck.`).join('\n\n');
// A short reply (the Needs you line above it) and a long one (its reply card).
const msgs = sid => [{ id: 61, role: 'user', content: 'Where are we on the picker?', timestamp: NEW - 60 }, { id: 62, role: 'assistant', content: sid === 'qa8card' ? `Pick which provider the picker adds first, then I can finish the sign-in rows.\n\n${LONG}` : 'Pick which provider the picker adds first, then I can finish the sign-in rows. The rest is done and tested on the phone and the desktop.', wizard_ask: ASK8, wizard_state: 'needs_you', timestamp: NEW }];
const WINDOWS = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const THREADS = (process.env.QA_THREADS || 'qa8line,qa8card').split(',');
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
        const mix = { 'wizard/desktop-chats': true, ...(sid === 'qa8card' ? { 'miguel/reply-summary': true } : {}) };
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
          const m = [...document.querySelectorAll('.ch-msgs .msg.a')].filter(shown).at(-1);
          const card = m && [...m.querySelectorAll('.ch-rcard')].find(shown), line = [...document.querySelectorAll('.ch-needs-line')].find(shown);
          const box = card || line, b = n => n ? (r => ({ top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }))(n.getBoundingClientRect()) : null;
          const answer = card ? card.querySelector('.ch-rcard-sum') : m?.querySelector('.bub');
          const comp = [...document.querySelectorAll('.ch-compose')].find(shown);
          return { box: b(box), answer: b(answer), composeTop: comp ? Math.round(comp.getBoundingClientRect().top) : innerHeight,
            rows: [...box.querySelectorAll('.ch-needs-also')].filter(shown).length, more: [...box.querySelectorAll('.ch-needs-more')].filter(shown).map(n => n.textContent.trim()),
            cut: [...box.querySelectorAll('.ch-needs-also')].filter(shown).map(n => n.textContent.trim()).filter(t => t.endsWith('…')), ih: innerHeight };
        });
        const d = await dims(); entry.got.folded = d;
        assert.equal(d.rows, 0, `${stem}: no item rows by default (${JSON.stringify(d)})`);
        assert.deepEqual(d.more, ['+7 more'], `${stem}: the others fold behind one chip`);
        assert.deepEqual(d.cut, [], `${stem}: no title cut off with …`);
        assert.ok(d.box.h <= 320, `${stem}: the open items stay compact (${d.box.h}px)`);
        assert.ok(d.answer && d.answer.top < d.composeTop - 40, `${stem}: the answer starts on screen above the composer (${JSON.stringify(d)})`);
        await vis('.ch-needs-more').click(); await nap(500);
        const o = await dims(); entry.got.open = o;
        await page.screenshot({ path: path.join(out, `${stem}-open.png`), fullPage: false });
        assert.equal(o.rows, 7, `${stem}: one tap shows every other item`);
        assert.deepEqual(o.cut, [], `${stem}: opened, a cut title gives way to its full ask`);
        assert.deepEqual(o.more, ['Show fewer'], `${stem}`);
        await vis('.ch-needs-more').click(); await nap(500);
        const f2 = await dims(); entry.got.refolded = f2;
        assert.equal(f2.rows, 0, `${stem}: Show fewer folds them again`);
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } catch (e) { entry.error = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got), e.error || '');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
