'use strict';
// humanitylabs-org/telegram issue 80 in a real browser: a long reply shows either its summary card or the full reply, never
// both. On for everyone (no switch, humanitylabs-org/wizard-ux#2665): a long reply opens folded to its card (state,
// full summary, one Mark done, Show more inside the card). Show more hides the card (the summary is nowhere on screen) and
// shows the full reply with its reply buttons, ending in one row: the state, the one Mark done and Show less. Show less
// at the end folds back to the card only and brings it into view. Mark done works from the end row too. A short reply (no
// summary) keeps today's Needs you line. Main (Archimedes) and routed (host profile, container, restricted) threads.
// Phone 412x915 and desktop 1440x900 (Classic), Nebula + Grove. Synthetic transport only; writes in memory.
// Fresh devices: no saved switches. QA_STAGE=baseline (with QA_WEB=<origin/main web>) records the same threads without
// assertions, for the baseline side of the PR's before/after.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://reply-card-swap.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-card-swap-evidence');
const ON = !['baseline', 'fresh'].includes(process.env.QA_STAGE);
// QA_STAGE=fresh: a fresh device with Short answer first off (the default since Miguel, 10 Dec 2026): every long reply
// shows in full, no card, no Show more. Otherwise the device has Short answer first on (miguel/reply-summary).
const FRESH = process.env.QA_STAGE === 'fresh';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
// The full status ask (300 characters) and the chat list's 140-character clip of it, as the Agent Service serves them.
const ASK = ('The launch plan is ready and the venue holds the 14th for us until Friday noon. Reply book to confirm the venue, '
  + 'or pick another date below, and I will send the invitations to the forty people on the guest list the same afternoon.').slice(0, 300);
const clip140 = s => { const cut = s.slice(0, 139), sp = cut.lastIndexOf(' '); return `${(sp > 84 ? cut.slice(0, sp) : cut).trimEnd()}…`; };
const DONE_ASK = 'The press notes are finished and saved in your Notes app, ready to send to the three editors whenever you like.';
const para = n => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything at all.`).join('\n\n');
const GROUP = `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Venue', buttons: [{ id: 'book', label: 'Book the 14th' }, { id: 'later', label: 'Another date' }] })}[/WIZARD_BUTTONS_V1]`;
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'anthropic', model: 'claude-opus-4' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'anthropic', model: 'claude-opus-4' } });
const shape = s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_assistant_at: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2,
  archived: false, preview: s.preview || 'Done.', ...(s.attention ? { wizard_attention: s.attention } : {}) });
const needsRow = (id, title) => ({ id, title, at: now - 390e3, attention: { state: 'needs_you', ask: clip140(ASK) }, preview: clip140(ASK) });
const ROWS = [needsRow('qa-n1', 'Launch plan'),
  { id: 'qa-d1', title: 'Press notes', at: now - 290e3, attention: { state: 'done', ask: DONE_ASK }, preview: DONE_ASK },
  { id: 'qa-s1', title: 'Quick question', at: now - 190e3, attention: { state: 'needs_you', ask: 'Pick a colour' }, preview: 'Pick a colour' }].map(shape);
const ROUTED = { host: [needsRow('qa-h1', 'Host launch')].map(shape), container: [needsRow('qa-k1', 'Box launch')].map(shape), restricted: [needsRow('qa-x1', 'Locked launch')].map(shape) };
const ALL = [...ROWS, ...Object.values(ROUTED).flat()];
const t0 = now / 1000 - 400;
const MSGS = {
  needs: [{ id: 11, role: 'user', content: 'Where are we with the launch?', timestamp: t0 }, { id: 12, role: 'assistant', content: para(8) + '\n\n' + GROUP + '\n\nReply book to confirm.', wizard_ask: ASK, wizard_state: 'needs_you', timestamp: t0 + 10 }],
  done: [{ id: 21, role: 'user', content: 'Write the press notes', timestamp: t0 }, { id: 22, role: 'assistant', content: para(8), wizard_ask: DONE_ASK, wizard_state: 'done', timestamp: t0 + 10 }],
  short: [{ id: 31, role: 'user', content: 'Which colour?', timestamp: t0 }, { id: 32, role: 'assistant', content: 'Red or blue? Pick a colour.', wizard_ask: 'Pick a colour', wizard_state: 'needs_you', timestamp: t0 + 10 }],
};
const SCEN = { 'qa-n1': 'needs', 'qa-d1': 'done', 'qa-s1': 'short', 'qa-h1': 'needs', 'qa-k1': 'needs', 'qa-x1': 'needs' };
const cases = (process.env.QA_CASES || 'phone,classic').split(','), skins = (process.env.QA_SKINS || 'nebula,grove').split(',');
const document_hidden_rdet = o => o.full === false && o.cardShown; // a folded reply has a card and a hidden .rdet
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of skins) for (const sid of (process.env.QA_THREADS || Object.keys(SCEN).join(',')).split(',')) {
      const phone = shell === 'phone', stem = `${FRESH ? 'fresh' : ON ? 'candidate' : 'baseline'}-${shell}-${skin}-${sid}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        // The card comes only with Short answer first on; QA_STAGE=fresh keeps a fresh device with nothing saved.
        const mix = FRESH ? {} : { 'miguel/reply-summary': true };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        const prefs = { migrations: { 'launcher-seed-v1': true } };
        let seen = { initializedAt: 1, threads: {} };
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
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROUTED[u.searchParams.get('agent')] || ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ALL.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
            return r.fulfill({ json: m[2] ? { messages: MSGS[SCEN[s.id]] } : { session: s } }); }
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
        await nap(1500);
        // What the owner sees in the open thread: how often the summary's words show, the visible Mark done buttons,
        // whether the full reply and its buttons are on screen, and whether the card's summary is cut or overflows.
        const look = () => page.evaluate(({ ask, done }) => {
          const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.querySelector('.ch-msgs'));
          if (!th) return { closed: true };
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const head = (done ? 'The press notes are finished' : 'The launch plan is ready');
          const texts = [...th.querySelectorAll('.ch-msgs *')].filter(n => shown(n) && [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.includes(head)));
          const card = [...th.querySelectorAll('.ch-rcard')].find(shown), sum = card?.querySelector('.ch-rcard-sum');
          const cs = sum ? getComputedStyle(sum) : null, r = sum?.getBoundingClientRect(), lh = cs ? parseFloat(cs.lineHeight) || 20 : 0;
          const more = card ? [...card.querySelectorAll('[data-reply-summary]')].find(shown) : null;
          const end = [...th.querySelectorAll('.msg.a .ch-rend')].find(shown), less = end?.querySelector('.rless'), lastP = [...th.querySelectorAll('.msg.a .rdet p')].filter(shown).pop();
          return { summaryShown: texts.length, summaryText: sum ? sum.textContent.trim() : '', cut: sum ? (sum.scrollWidth > sum.clientWidth + 1 || sum.scrollHeight > sum.clientHeight + 1 || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') : null,
            lines: sum ? Math.round(r.height / lh) : 0, inside: card ? (() => { const a = card.getBoundingClientRect(), b = card.closest('.ch-msgs').getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5; })() : null,
            state: card?.querySelector('.ch-rcard-st')?.textContent.trim() || '', markDone: [...th.querySelectorAll('[data-chmarkdone]')].filter(shown).length,
            needsLine: [...th.querySelectorAll('.ch-needs-line')].filter(shown).length, full: [...th.querySelectorAll('.msg.a .rdet')].some(shown),
            buttons: [...th.querySelectorAll('.ch-rb-btn')].filter(shown).map(b => b.textContent.trim()), more: more ? more.textContent.trim() : '', expanded: more?.getAttribute('aria-expanded') || '',
            copy: [...th.querySelectorAll('[data-mcopy]')].filter(shown).length, cardShown: !!card, endLess: less ? less.textContent.trim() : '', lessBelowReply: !!(less && lastP && less.getBoundingClientRect().top >= lastP.getBoundingClientRect().bottom - 1),
            endState: end?.querySelector('.ch-rcard-st')?.textContent.trim() || '', endDone: end ? end.querySelectorAll('[data-chmarkdone]').length : 0,
            cardInView: card ? (() => { const r = card.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })() : false, tacts: [...th.querySelectorAll('.ch-tacts [data-chact]')].filter(shown).length };
        }, { ask: ASK, done: SCEN[sid] === 'done' });
        const opened = await look(); entry.got.opened = opened;
        await page.screenshot({ path: path.join(out, `${stem}-opened.png`), fullPage: false });
        if (FRESH) {
          // Fresh device, Short answer first off: the reply is shown in full, never folded.
          assert.equal(opened.cardShown, false, `${stem}: no summary card`);
          assert.equal(opened.more, '', `${stem}: no Show more`);
          assert.equal(opened.endLess, '', `${stem}: no Show less`);
          assert.ok(!document_hidden_rdet(opened), `${stem}: nothing folded`);
          if (SCEN[sid] !== 'short') assert.ok(await page.evaluate(() => [...document.querySelectorAll('.ch-msgs .msg.a p')].some(n => n.getClientRects().length && !n.closest('[hidden]') && n.textContent.startsWith('Paragraph 8:'))), `${stem}: the reply's last paragraph is on screen`);
          entry.ok = true; continue;
        }
        if (!ON) {
          // Baseline: record what a fresh device shows (no assertions).
          entry.ok = true; continue;
        }
        if (SCEN[sid] === 'short') {
          // No summary: today's Needs you line and reply, no card.
          assert.equal(opened.summaryText, '', `${stem}: no card without a summary`);
          assert.equal(opened.needsLine, 1, `${stem}: the Needs you line stays`);
        } else {
          assert.equal(opened.summaryShown, 1, `${stem}: the summary shows once (${opened.summaryShown})`);
          assert.equal(opened.summaryText, SCEN[sid] === 'done' ? DONE_ASK : ASK, `${stem}: the full summary`);
          assert.ok(!opened.summaryText.endsWith('…'), `${stem}: never cut with …`);
          assert.equal(opened.cut, false, `${stem}: the summary wraps, nothing hidden`);
          assert.equal(opened.inside, true, `${stem}: the card fits the thread`);
          assert.equal(opened.needsLine, 0, `${stem}: no separate Needs you strip`);
          assert.equal(opened.full, false, `${stem}: collapsed by default`);
          assert.deepEqual(opened.buttons, SCEN[sid] === 'needs' ? ['Book the 14th', 'Another date'] : [], `${stem}: reply buttons sit on the folded card (wizard-os issue 1071), none on a done reply`);
          assert.equal(opened.more, 'Show more', `${stem}: Show more`);
          assert.ok(opened.copy >= 1, `${stem}: Copy stays`);
          if (SCEN[sid] === 'needs') {
            assert.equal(opened.state, 'Needs you'); assert.equal(opened.markDone, 1, `${stem}: exactly one Mark done (${opened.markDone})`);
            if (phone) assert.ok(opened.lines >= 3, `${stem}: 300 characters wrap over several lines (${opened.lines})`);
          } else { assert.equal(opened.state, 'Done'); assert.equal(opened.markDone, 0, `${stem}: a done reply has no Mark done`); }
          await vis('.ch-rcard [data-reply-summary]').click(); await nap(400);
          const more = await look(); entry.got.more = more;
          await page.screenshot({ path: path.join(out, `${stem}-more.png`), fullPage: false });
          assert.equal(more.full, true, `${stem}: Show more opens the full reply`);
          assert.equal(more.cardShown, false, `${stem}: the card is gone while the full reply shows`);
          assert.equal(more.summaryShown, 0, `${stem}: the summary is not on screen (${more.summaryShown})`);
          assert.equal(more.endLess, 'Show less', `${stem}: Show less at the end`); assert.equal(more.lessBelowReply, true, `${stem}: Show less sits below the reply's last words`);
          assert.equal(more.endState, SCEN[sid] === 'done' ? 'Done' : 'Needs you');
          if (SCEN[sid] === 'needs') { assert.deepEqual(more.buttons, ['Book the 14th', 'Another date'], `${stem}: reply buttons in the full reply`); assert.equal(more.markDone, 1, `${stem}: one Mark done (${more.markDone})`); assert.equal(more.endDone, 1); }
          else assert.equal(more.markDone, 0);
          await page.screenshot({ path: path.join(out, `${stem}-more-end.png`), fullPage: false }).catch(() => {});
          await vis('.ch-rend .rless').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(out, `${stem}-more-end.png`), fullPage: false });
          await vis('.ch-rend .rless').click(); await nap(500);
          const less = await look(); entry.got.less = less;
          await page.screenshot({ path: path.join(out, `${stem}-less.png`), fullPage: false });
          assert.equal(less.full, false, `${stem}: Show less folds it back`); assert.equal(less.cardShown, true, `${stem}: the card is back`);
          assert.equal(less.summaryShown, 1); assert.equal(less.more, 'Show more'); assert.equal(less.cardInView, true, `${stem}: the card is on screen after Show less`);
          if (SCEN[sid] === 'needs') {
            // Mark done from the end row while the full reply is open.
            await vis('.ch-rcard [data-reply-summary]').click(); await nap(400);
            await vis('.ch-rend [data-chmarkdone]').click();
            // The desktop opens the next chat once one is archived (James, 7 Nov 2026): that one may be another needs-you thread.
            const gone = () => page.evaluate(id => !!window.WizLive.session(id)?.archived, sid);
            let after = await look(); for (let i = 0; i < 16 && !after.closed && after.markDone && !await gone(); i++) { await nap(500); after = await look(); }
            if (await gone()) after = { ...after, closed: true };
            entry.got.markedDone = after;
            // Mark done finishes it (wizard/mark-done-archives, on for everyone): the thread archives and closes, or stays with nothing left to mark.
            assert.ok(after.closed || (after.markDone === 0 && after.endState === ''), `${stem}: Mark done clears it (${JSON.stringify(after)})`);
            await page.screenshot({ path: path.join(out, `${stem}-marked-done.png`), fullPage: false });
          }
        }
        entry.ok = true;
        // Seen marks, and Mark done's own writes (mark-done-archives, on for everyone: done mark, archive, a note to the agent).
        const markDone = w => /^(POST \/wizard\/v1\/thread-done|PATCH \/wizard\/hermes\/api\/sessions\/|POST \/wizard\/hermes\/v1\/runs)/.test(w);
        assert.equal(entry.writes.filter(w => !w.startsWith('PUT /wizard/thread-seen') && !w.startsWith('PUT /wizard/v1/ui-preferences') && !w.startsWith('PATCH /wizard/v1/ui-preferences') && !(SCEN[sid] === 'needs' && markDone(w))).length, 0, 'only seen marks and Mark done are written: ' + entry.writes.join(', '));
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got.opened));
  }
})().catch(e => { console.error(e); process.exit(1); });
