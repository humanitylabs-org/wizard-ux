'use strict';
// wizard-os issue 1071 in a real browser: reply buttons on the folded reply. With no switch (the summary card and its
// buttons are on for everyone, humanitylabs-org/wizard-ux#2665), a long needs-you reply's quick reply buttons ('Send likes to YouTube' / 'Keep likes
// private') sit on the collapsed card under the Needs you summary, above Mark done and Show more, with no Show more tap.
// A tap there sends the same one tap message as the full reply's button, and shows picked. Show more opens the full
// reply with its buttons in place and the card's copy hidden (never two sets on screen); Show less brings them back.
// Main (Archimedes) and routed (host profile, container, restricted) threads. Phone 412x915 and desktop 1440x900
// (Classic). Synthetic transport only; writes in memory. QA_STAGE=baseline with QA_WEB=<origin/main web> records only.
// QA_OUT=<dir> keeps shots.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://reply-card-buttons.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'reply-card-buttons-evidence');
const ON = process.env.QA_STAGE !== 'baseline'; // QA_STAGE=baseline QA_WEB=<origin/main web>: record only
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
// The full status ask (300 characters) and the chat list's 140-character clip of it, as the Agent Service serves them.
const ASK = ('The launch plan is ready and the venue holds the 14th for us until Friday noon. Reply book to confirm the venue, '
  + 'or pick another date below, and I will send the invitations to the forty people on the guest list the same afternoon.').slice(0, 300);
const clip140 = s => { const cut = s.slice(0, 139), sp = cut.lastIndexOf(' '); return `${(sp > 84 ? cut.slice(0, sp) : cut).trimEnd()}…`; };
const DONE_ASK = 'The press notes are finished and saved in your Notes app, ready to send to the three editors whenever you like.';
const para = n => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}: the launch needs a date, a venue and a short list of people to invite before we can print anything at all.`).join('\n\n');
const GROUP = `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Likes', buttons: [{ id: 'send', label: 'Send likes to YouTube' }, { id: 'keep', label: 'Keep likes private' }] })}[/WIZARD_BUTTONS_V1]`;
const LABELS = ['Send likes to YouTube', 'Keep likes private'];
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
const SCEN = { 'qa-n1': 'needs', 'qa-h1': 'needs', 'qa-k1': 'needs', 'qa-x1': 'needs' };
const cases = (process.env.QA_CASES || 'phone,classic').split(','), skins = (process.env.QA_SKINS || 'nebula').split(',');
(async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const shell of cases) for (const skin of skins) for (const sid of (process.env.QA_THREADS || Object.keys(SCEN).join(',')).split(',')) {
      const phone = shell === 'phone', stem = `${ON ? 'candidate' : 'baseline'}-${shell}-${skin}-${sid}`, entry = { stem, errors: [], writes: [], got: {} }; report.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        // One reply card is on in both runs (the issue's setup); only the new switch differs.
        const mix = {}; // a fresh device: the card and its buttons need no switch (humanitylabs-org/wizard-ux#2665)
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
            entry.writes.push(method + ' ' + p + ' ' + (q.postData() || '').slice(0, 4000));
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
          const shown = n => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
          const head = (done ? 'The press notes are finished' : 'The launch plan is ready');
          const texts = [...th.querySelectorAll('.ch-msgs *')].filter(n => shown(n) && [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.includes(head)));
          const card = [...th.querySelectorAll('.ch-rcard')].find(shown), sum = card?.querySelector('.ch-rcard-sum');
          const cs = sum ? getComputedStyle(sum) : null, r = sum?.getBoundingClientRect(), lh = cs ? parseFloat(cs.lineHeight) || 20 : 0;
          const more = card ? [...card.querySelectorAll('[data-reply-summary]')].find(shown) : null;
          return { summaryShown: texts.length, summaryText: sum ? sum.textContent.trim() : '', cut: sum ? (sum.scrollWidth > sum.clientWidth + 1 || sum.scrollHeight > sum.clientHeight + 1 || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') : null,
            lines: sum ? Math.round(r.height / lh) : 0, inside: card ? (() => { const a = card.getBoundingClientRect(), b = card.closest('.ch-msgs').getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5; })() : null,
            state: card?.querySelector('.ch-rcard-st')?.textContent.trim() || '', markDone: [...th.querySelectorAll('[data-chmarkdone]')].filter(shown).length,
            needsLine: [...th.querySelectorAll('.ch-needs-line')].filter(shown).length, full: [...th.querySelectorAll('.msg.a .rdet')].some(shown),
            buttons: [...th.querySelectorAll('.ch-rb-btn')].filter(shown).map(b => b.textContent.trim()), onCard: card ? [...card.querySelectorAll('.ch-rb-btn')].filter(shown).map(b => b.textContent.trim()) : [],
            order: card ? (() => { const y = q => { const n = [...card.querySelectorAll(q)].find(shown); return n ? Math.round(n.getBoundingClientRect().top) : -1; }; return [y('.ch-rcard-sum'), y('.ch-rb-btn'), y('[data-reply-summary]')]; })() : [], more: more ? more.textContent.trim() : '', expanded: more?.getAttribute('aria-expanded') || '',
            copy: [...th.querySelectorAll('[data-mcopy]')].filter(shown).length, tacts: [...th.querySelectorAll('.ch-tacts [data-chact]')].filter(shown).length };
        }, { ask: ASK, done: SCEN[sid] === 'done' });
        const opened = await look(); entry.got.opened = opened;
        await page.screenshot({ path: path.join(out, `${stem}-opened.png`), fullPage: false });
        if (!ON) { entry.ok = true; continue; } // baseline: record only
        // 1. The buttons are on the collapsed card, under the summary, above Mark done / Show more; nothing else moved.
        assert.equal(opened.full, false, `${stem}: collapsed`); assert.equal(opened.state, 'Needs you'); assert.equal(opened.more, 'Show more');
        assert.deepEqual(opened.buttons, LABELS, `${stem}: the reply buttons show without Show more`);
        assert.deepEqual(opened.onCard, LABELS, `${stem}: on the card`);
        assert.ok(opened.order[0] < opened.order[1] && opened.order[1] < opened.order[2], `${stem}: summary, buttons, then Show more (${opened.order})`);
        assert.equal(opened.markDone, 1, `${stem}: one Mark done`); assert.equal(opened.summaryShown, 1); assert.equal(opened.inside, true);
        // Show more: the full reply with its buttons in place, the card's copy hidden (one set on screen).
        await vis('.ch-rcard [data-reply-summary]').click(); await nap(400);
        const more = await look(); entry.got.more = more;
        await page.screenshot({ path: path.join(out, `${stem}-more.png`), fullPage: false });
        assert.equal(more.full, true); assert.deepEqual(more.buttons, LABELS, `${stem}: one set of buttons when open`); assert.deepEqual(more.onCard, [], `${stem}: the card's copy hides`);
        await vis('.ch-rend .rless').click(); await nap(400); // Show less ends the full reply (Summary or full reply)
        const less = await look(); entry.got.less = less;
        assert.equal(less.full, false); assert.deepEqual(less.onCard, LABELS, `${stem}: back on the card after Show less`);
        // 2. A tap on the card answers like the full reply's button: picked at once, one tap message a few seconds later.
        await vis('.ch-rcard .ch-rb-btn[data-rb="keep"]').click(); await nap(300);
        const picked = await page.evaluate(() => [...document.querySelectorAll('.ch-rcard .ch-rb-btn')].filter(n => n.getClientRects().length).map(n => `${n.getAttribute('aria-pressed')}:${n.textContent.trim()}`));
        entry.got.picked = picked;
        assert.deepEqual(picked, ['false:Send likes to YouTube', 'true:✓ Keep likes private'], `${stem}: picked on the card`);
        await page.screenshot({ path: path.join(out, `${stem}-tapped.png`), fullPage: false });
        await nap(4500);
        const sent = entry.writes.filter(w => w.includes('WIZARD_TAPS_V1'));
        entry.got.sent = sent.map(w => w.slice(0, 200));
        assert.equal(sent.length, 1, `${stem}: one tap message (${entry.writes.map(w => w.slice(0, 80)).join(' | ')})`);
        assert.ok(['Keep likes private', 'WIZARD_TAPS_V1', 'Likes', 'keep'].every(x => sent[0].includes(x)), `${stem}: the tap names the button and its group`);
        entry.ok = true;
        assert.equal(entry.writes.filter(w => !w.startsWith('PUT /wizard/thread-seen') && !w.startsWith('PUT /wizard/v1/ui-preferences') && !w.startsWith('PATCH /wizard/v1/ui-preferences') && !w.includes('WIZARD_TAPS_V1')).length, 0, 'only seen marks and the tap are written: ' + entry.writes.map(w => w.slice(0, 80)).join(', '));
        assert.deepEqual(entry.errors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const e of report) console.log(e.stem, e.ok ? 'OK' : 'FAIL', JSON.stringify(e.got.opened));
  }
})().catch(e => { console.error(e); process.exit(1); });
