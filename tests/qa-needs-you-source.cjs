'use strict';
// wizard-ux issue 3058 in a real browser (a bug, on for everyone): a thread's Needs you line always says what the ask is
// about and where it came from.
//   stale  James's thread: an older reply raised two items with the same ask ("Accept the GitHub invite to open the
//          repo": Korean Tutor and Thai (Astra) repo invites); the newest reply is done ("Nothing needed from you").
//          The line names the item's title beside the ask, says it came from an earlier reply with its age, lists the
//          second item on its own with its own title, and a tap on "From an earlier reply" goes to that reply. The
//          newest reply's own card never turns into Needs you.
//   card   the same, with a long newest reply that opens as a reply card (Done): the card keeps Done.
//   fresh  the newest reply raised the ask itself: title and ask, no "earlier reply".
//   freshcard  the same as a long reply's card: the card names both items.
// Phone 412x915 and desktop 1440x900 + 900x800. Synthetic transport only; writes in memory. QA_OUT=<dir> keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://needs-source.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'needs-source-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ASK = 'Accept the GitHub invite to open the repo';
const ITEMS = [{ id: 'korean-repo-access', title: 'Accept Korean Tutor repo invite', ask: ASK }, { id: 'astra-repo-access', title: 'Accept Thai (Astra) repo invite', ask: ASK }];
const FRESH = { ask: 'Pick a colour for the desk lamp', items: [{ id: 'lamp-colour', title: 'Desk lamp colour', ask: 'Pick a colour for the desk lamp' }] };
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
// owner-correction: humanitylabs-org/wizard-ux#3093 · 2026-12-17 · "just make the summary panel work how it did before."
// Issue 3093: a fresh reply card with three open items (a third with its own ask) stacks the rows above the summary.
const ITEMS3 = [...ITEMS, { id: 'chatgpt-default', title: 'Best ChatGPT model as default', ask: 'Pick the ChatGPT model new chats start with' }];
const att = sid => sid === 'qa-fresh' ? { state: 'needs_you', ask: FRESH.ask, items: FRESH.items } : { state: 'needs_you', ask: ASK, items: sid === 'qa-freshcard' ? ITEMS3 : ITEMS };
const shape = (id, title, at) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_assistant_at: iso(at), last_active: at / 1000, message_count: 16, messageCount: 16,
  archived: false, preview: 'Nothing needed from you.', wizard_attention: att(id) });
const ROWS = [shape('qa-stale', 'Language apps architecture', now - 300e3), shape('qa-card', 'Language apps cards', now - 200e3), shape('qa-fresh', 'Desk lamp', now - 100e3), shape('qa-freshcard', 'Language repos', now - 50e3)];
const OLD = now / 1000 - 10 * 3600, NEW = now / 1000 - 600;
const LONG = Array.from({ length: 14 }, (_, i) => `Step ${i + 1}: the Thai deck search now matches tone marks and partial words, checked on the full deck.`).join('\n\n');
const msgs = sid => sid === 'qa-freshcard'
  ? [{ id: 51, role: 'user', content: 'Set up the Korean and Thai repos', timestamp: NEW - 60 }, { id: 52, role: 'assistant', content: `Both repos exist and I invited you to each.\n\n${LONG}\n\n${ASK}`, wizard_ask: ASK, wizard_state: 'needs_you', timestamp: NEW }]
  : sid === 'qa-fresh'
  ? [{ id: 31, role: 'user', content: 'Sort out the lamp?', timestamp: NEW - 60 }, { id: 32, role: 'assistant', content: `Two options are in.\n\n${FRESH.ask}`, wizard_ask: FRESH.ask, wizard_state: 'needs_you', timestamp: NEW }]
  : [{ id: 21, role: 'user', content: 'Set up the Korean and Thai repos', timestamp: OLD - 60 },
    { id: 22, role: 'assistant', content: `Both repos exist and I invited you to each.\n\n${ASK}`, wizard_ask: ASK, wizard_state: 'needs_you', timestamp: OLD },
    // Turns in between, so the reply that raised it is far above the newest one (the tap has to scroll to it).
    ...Array.from({ length: 6 }, (_, i) => [{ id: 100 + 2 * i, role: 'user', content: `Progress on deck ${i + 1}?`, timestamp: OLD + 600 * (i + 1) },
      { id: 101 + 2 * i, role: 'assistant', content: `${LONG.slice(0, 400)}\n\nDeck ${i + 1} is coming along.`, wizard_ask: `Deck ${i + 1} is coming along`, wizard_state: 'fyi', timestamp: OLD + 600 * (i + 1) + 30 }]).flat(),
    { id: 23, role: 'user', content: 'Fix the Thai deck search', timestamp: NEW - 60 },
    { id: 24, role: 'assistant', content: sid === 'qa-card' ? `Thai deck search is fixed.\n\n${LONG}\n\nNothing needed from you.` : 'Thai deck search is fixed. Nothing needed from you.',
      ...(sid === 'qa-card' ? { wizard_ask: 'Thai deck search is fixed; nothing needed from you' } : {}), wizard_state: 'done', timestamp: NEW }];
const WINDOWS = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const cases = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const THREADS = (process.env.QA_THREADS || 'qa-stale,qa-card,qa-fresh,qa-freshcard').split(',');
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
        const mix = { 'wizard/desktop-chats': true, ...(['qa-card', 'qa-freshcard'].includes(sid) ? { 'miguel/reply-summary': true } : {}) };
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
        const look = () => page.evaluate(() => {
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const th = [...document.querySelectorAll('.ch-thread')].find(n => shown(n) && n.querySelector('.ch-msgs'));
          const line = th && [...th.querySelectorAll('.ch-needs-line')].find(shown);
          const msgsA = th ? [...th.querySelectorAll('.ch-msgs .msg.a')].filter(shown) : [];
          const lastMsg = msgsA.at(-1);
          const rcard = lastMsg?.querySelector('.ch-rcard');
          const r = line?.getBoundingClientRect();
          return {
            text: line ? line.innerText.replace(/\s+/g, ' ').trim() : '',
            ask: line ? [...line.querySelectorAll('.ch-needs-ask')].filter(shown).map(n => n.textContent.trim()) : [],
            titles: line ? [...line.querySelectorAll('.ch-needs-ti')].filter(shown).map(n => n.textContent.trim()) : [],
            from: line ? [...line.querySelectorAll('.ch-needs-from')].filter(shown).map(n => n.textContent.replace(/\s+/g, ' ').trim()) : [],
            markDone: line ? line.querySelectorAll('[data-chmarkdone]').length : 0,
            lastCard: rcard ? rcard.querySelector('.ch-rcard-st')?.textContent.trim() || '' : null,
            fits: !!r && r.left >= 0 && r.right <= innerWidth + 1,
          };
        });
        const got = await look(); entry.got.before = got;
        await page.screenshot({ path: path.join(out, `${stem}.png`), fullPage: false });
        if (sid === 'qa-freshcard') {
          // A long newest reply that raised it opens as one card: the card names both items.
          const cardTi = await page.evaluate(() => [...document.querySelectorAll('.ch-rcard[data-needs-line] .ch-needs-ti')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
          entry.got.cardTi = cardTi;
          assert.deepEqual(cardTi, ITEMS3.map(i => i.title), `${stem}: the card names each item (${JSON.stringify(cardTi)})`);
          // Issue 3093: each item row holds its own text, the rows sit above the summary and the summary above Mark done
          // (no blank gap, no overlap).
          const box = await page.evaluate(() => {
            const card = [...document.querySelectorAll('.ch-rcard[data-needs-line]')].find(n => n.getClientRects().length);
            const r = n => { const b = n.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
            const also = [...card.querySelectorAll('.ch-needs-also')], first = card.querySelector('.ch-rcard-needs > .ch-needs-ti');
            return { also: also.map(n => ({ ...r(n), text: (l => Math.round(Math.max(...l.map(x => x.bottom)) - Math.min(...l.map(x => x.top))))([...n.querySelectorAll('.ch-needs-ti, .ch-needs-oask')].map(x => x.getBoundingClientRect())), over: n.scrollHeight > n.clientHeight + 1 })),
              first: r(first), needs: r(card.querySelector('.ch-rcard-needs')), sum: r(card.querySelector('.ch-rcard-sum')), acts: r(card.querySelector('.ch-rcard-acts')), card: r(card) };
          });
          entry.got.box = box;
          assert.equal(box.also.length, 2, `${stem}: two other items on the card`);
          for (const a of box.also) {
            assert.ok(!a.over, `${stem}: an item row holds its own text (${JSON.stringify(a)})`);
            assert.ok(a.h <= a.text + 12, `${stem}: an item row is no taller than its text (${JSON.stringify(a)})`);
          }
          assert.ok(box.also[0].top - box.first.bottom <= 12, `${stem}: no blank gap under the first item (${JSON.stringify(box)})`);
          assert.ok(box.needs.bottom >= box.also.at(-1).bottom && box.sum.top >= box.also.at(-1).bottom, `${stem}: the summary starts below the last item (${JSON.stringify(box)})`);
          assert.ok(box.acts.top >= box.sum.bottom && box.acts.bottom <= box.card.bottom + 1, `${stem}: Mark done row below the summary, inside the card (${JSON.stringify(box)})`);
          assert.deepEqual(got.from, [], `${stem}: no "earlier reply"`);
        } else if (sid === 'qa-fresh') {
          assert.deepEqual(got.titles, ['Desk lamp colour'], `${stem}: the item's title is on the line`);
          assert.deepEqual(got.from, [], `${stem}: the newest reply raised it, so no "earlier reply"`);
        } else {
          assert.deepEqual(got.titles, ITEMS.map(i => i.title), `${stem}: each open item shows with its own title (${got.text})`);
          assert.match(got.from.join(' '), /earlier reply/i, `${stem}: the line says it came from an earlier reply (${got.text})`);
          assert.match(got.from.join(' '), /\b10h\b|\d+\s*h/, `${stem}: with its age (${got.text})`);
          assert.equal(got.markDone, 1, `${stem}: one Mark done`);
          if (sid === 'qa-card') assert.equal(got.lastCard, 'Done', `${stem}: the newest reply's card keeps Done (${JSON.stringify(got)})`);
          // A tap on "From an earlier reply" goes to the reply that raised it (off screen before the tap).
          const rect = () => page.evaluate(() => {
            const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
            const th = [...document.querySelectorAll('.ch-thread')].find(n => shown(n) && n.querySelector('.ch-msgs'));
            const m = [...th.querySelectorAll('.ch-msgs .msg.a')].find(n => n.textContent.includes('Both repos exist'));
            const r = m?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom, h: innerHeight } : null;
          });
          entry.got.pre = await rect();
          assert.ok(!entry.got.pre || entry.got.pre.bottom < 0 || entry.got.pre.top > entry.got.pre.h, `${stem}: the raising reply starts off screen (${JSON.stringify(entry.got.pre)})`);
          await vis('.ch-needs-line .ch-needs-from').click(); await nap(1200);
          const at = await rect();
          entry.got.jump = at;
          await page.screenshot({ path: path.join(out, `${stem}-jumped.png`), fullPage: false });
          assert.ok(at && at.bottom > 0 && at.top < at.h, `${stem}: the raising reply is on screen after the tap (${JSON.stringify(at)})`);
        }
        if (sid !== 'qa-freshcard') assert.ok(got.fits, `${stem}: the line fits the window`);
        entry.ok = true;
        assert.deepEqual(entry.errors, []);
      } catch (e) { entry.error = e.message; throw e; } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got), e.error || '');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
