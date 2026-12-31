'use strict';
// The model name never covers the composer's text (humanitylabs-org/wizard-ux#2992) in a real browser, disposable
// synthetic box only (every write is answered locally, nothing leaves). An alert open in Chats, its composer empty:
// "Message Wizard about the open alert…" wraps at phone width, and the model label (a 40px tap target in the box's
// bottom-right corner) used to sit over the first line because only the short last line was measured. Cases
// (QA_CASES): phone-320, phone-393, phone-393-long (a long agent name), desktop-900 (the narrow desktop window, under
// the 1100px point) and desktop-1440. For each: every placeholder word and every typed line is measured against the
// label's rect; a wrapped placeholder moves the name to its own strip below the text; the name stays visible and is
// what a tap on it hits; a typed multi-line draft stays clear too; a plain chat's one-line "Message Wizard" keeps
// the name in the corner (no taller box). QA_STAGE=baseline (QA_WEB=<a pre-fix web tree>): same walk, shots, no
// assertions. Run: QA_PLAYWRIGHT=<playwright> node tests/qa-alert-composer-model.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://alert-composer-2992.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-composer-evidence');
const SW = process.env.QA_STAGE !== 'baseline';
const CASES = (process.env.QA_CASES || 'phone-320,phone-393,phone-393-long,desktop-900,desktop-1440').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const fresh = () => ({
  'qa-plain': { title: 'WHOOP recovery check', at: now - 20 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%.', 30]] },
  'qa-plain2': { title: 'Weekend plan', at: now - 50 * M, msgs: [['user', 'Plan my weekend', 0], ['assistant', 'Three ideas.', 30]] },
});
const ROUTED = {};
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), tags: [] });
const SENT = () => ({ rows: [], next: null, check: null });
const NOTES = () => [
  { id: 'qa-n-agent', title: 'Disk almost full', message: 'The disk is 92% full.', time: sec - 10 * 60, source: 'agent', tags: [], priority: 4, read: false, archived: false },
  { id: 'qa-n-cron', title: 'Firecrawl credit watch', message: 'Credits are low: 120 left.', time: sec - 25 * 60, source: 'cron', tags: ['cron'], priority: 4, read: false, archived: false },
  { id: 'qa-n-sys', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 30 * 60, source: 'agent', tags: [], priority: 3, read: false, archived: false },
  { id: 'qa-n-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting.', time: sec - 40 * 60, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const report = { origin, web, stage: SW ? 'candidate' : 'baseline', cases: [] };


async function boot(browser, skin, desktop, entry, vw, vh) {
  const threads = fresh(), notes = NOTES();
  const context = await browser.newContext(desktop ? { viewport: { width: vw, height: vh }, serviceWorkers: 'block' }
    : { viewport: { width: vw, height: vh }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, desktop }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
    if (desktop) { localStorage.setItem('wos.desktop-view.v1', 'classic'); localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } })); }
  }, { skin, desktop });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: notes } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: notes.length, needs: 0 } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'wizard-mail', name: 'Mail', type: 'app', source: 'apps.json', url: '/wizard-mail/' }] } });
    if (/^\/wizard-mail\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).map(([k, s]) => [`direct:${k}`, k === 'qa-sent' ? { updatedAt: iso(s.at), messageCount: s.msgs.length, status: 'completed', seenAt: s.at + 60e3 } : { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: k === 'qa-d1' ? 0 : s.at + 60e3 }])) } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.channel === c.id).length })), tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
    if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')] || ROUTED[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
      const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
      return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
    }
    if (p === '/wizard/hermes/api/sessions') {
      const ag = u.searchParams.get('agent') || '';
      if (ag && ag !== 'hermes') return r.fulfill({ json: { data: ag === 'claude' ? Object.entries(ROUTED).map(([k, s]) => raw(k, s)) : [], has_more: false } });
      return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
    }
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) {
      const sid = decodeURIComponent(m[1]), s = threads[sid] || ROUTED[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
      const t0 = s.at / 1000 - 600;
      return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
    }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'));
  await page.waitForFunction(desktop => (desktop ? window.__wux : window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, desktop)
    .catch(async e => { throw new Error(e.message + ' ' + JSON.stringify(await page.evaluate(() => ({ wos: !!window.__wos, welcome: window.WosWelcome?.active, tweaks: window.WosExperience?.state?.tweaks?.length, busy: window.WosExperience?.state?.busy, url: location.href })))); });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}


// Every placeholder word (or typed word) box inside the visible textarea vs the label's rect.
const GEO = () => {
  const seen = n => !!n && n.getClientRects().length > 0;
  const ta = [...document.querySelectorAll('.ch-compose:not(.ch-chan-compose) .ch-field textarea')].find(seen); if (!ta) return { none: true };
  const field = ta.parentElement, lab = field.querySelector('.ch-mlabel');
  const cs = getComputedStyle(ta), tr = ta.getBoundingClientRect();
  const m = document.createElement('div'); document.body.appendChild(m);
  m.style.cssText = `position:fixed;left:${tr.left + ta.clientLeft}px;top:${tr.top + ta.clientTop - ta.scrollTop}px;width:${ta.clientWidth}px;box-sizing:border-box;padding:${cs.padding};font:${cs.font};letter-spacing:${cs.letterSpacing};line-height:${cs.lineHeight};white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;visibility:hidden;pointer-events:none`;
  for (const part of (ta.value || ta.placeholder).split(/(\s+)/)) { const s = document.createElement('span'); s.textContent = part; m.appendChild(s); }
  const words = [...m.children].filter(s => s.textContent.trim()).flatMap(s => [...s.getClientRects()].map(r => ({ t: s.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom })));
  m.remove();
  const inBox = words.filter(w => w.b > tr.top + ta.clientTop + 1 && w.top < tr.top + ta.clientTop + ta.clientHeight - 1);
  const L = seen(lab) ? lab.getBoundingClientRect() : null;
  const hit = L ? inBox.filter(w => w.r > L.left + 1 && w.l < L.right - 1 && w.b > L.top + 1 && w.top < L.bottom - 1).map(w => w.t) : ['no label'];
  const top = L ? document.elementFromPoint(L.left + L.width / 2, L.top + L.height / 2) : null;
  const fits = !!L && Math.max(...words.map(w => w.r)) + L.width + 4 <= tr.right; // the whole name has room beside the words
  return { fits, ph: ta.placeholder, value: ta.value.length, row: field.classList.contains('lab-row'), lines: new Set(words.map(w => Math.round(w.top))).size,
    ta: [tr.left, tr.top, tr.width, tr.height].map(Math.round), fieldH: Math.round(field.getBoundingClientRect().height), label: L && [L.left, L.top, L.width, L.height].map(Math.round),
    labelText: lab?.textContent.trim() || '', labelTop: !!top && !!lab && lab.contains(top), hit };
};

(async () => {
  const browser = await chromium.launch();
  try {
    for (const name of CASES) {
      const [shell, w, long] = name.split('-'), desktop = shell === 'desktop', vw = Number(w), vh = desktop ? (vw < 1100 ? 800 : 900) : (vw <= 320 ? 640 : 852);
      AGENTS[0].label = long ? 'Archimedes Bartholomew' : 'Wizard';
      const entry = { stem: name, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, 'nebula', desktop, entry, vw, vh);
      const shot = async n => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${SW ? 'candidate' : 'baseline'}-${name}-${n}.png`) }); };
      const vis = sel => page.locator(sel).filter({ visible: true }).first();
      const ta = '.ch-compose:not(.ch-chan-compose) .ch-field textarea';
      try {
        const A = assert, S = entry.steps;
        if (desktop) { await nap(1500); await page.evaluate(() => window.__wux.openChatsList?.()); }
        else { await page.waitForFunction(() => document.querySelector('.sec-tile')); await vis('.sec-tile[data-sec="chats"]').tap(); }
        await nap(900);
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-list [data-chnotif="qa-n-agent"]')].some(n => n.getClientRects().length), null, { timeout: 20000 });
        // 1. The alert, composer empty.
        await vis('.ch-list [data-chnotif="qa-n-agent"]').click(); await nap(1200);
        await vis(ta).waitFor({ timeout: 10000 }); await page.evaluate(() => document.fonts.ready); await nap(300);
        S.alert = await page.evaluate(GEO); await shot('alert-empty');
        if (SW) {
          A.match(S.alert.ph, /about the open alert/, 'the alert placeholder, not shortened');
          A.ok(S.alert.label && S.alert.labelText, 'the model name is shown ' + JSON.stringify(S.alert));
          A.deepEqual(S.alert.hit, [], 'no placeholder word under the model label ' + JSON.stringify(S.alert));
          if (S.alert.lines >= 2) A.equal(S.alert.row, true, 'a wrapped placeholder puts the name on its own row ' + JSON.stringify(S.alert));
          A.ok(S.alert.labelTop, 'the model name is what a tap on it hits');
        }
        // 2. A typed draft that wraps naturally over several lines.
        await vis(ta).click(); await page.keyboard.type('Please look at this alert and tell me which folders take the most room so I can clear them out today');
        await nap(500); S.draft = await page.evaluate(GEO); await shot('alert-draft');
        if (SW) {
          A.ok(S.draft.lines >= 2, 'the draft wraps ' + JSON.stringify(S.draft));
          A.deepEqual(S.draft.hit, [], 'no typed word under the model label ' + JSON.stringify(S.draft));
          A.equal(S.draft.row, true, 'a draft has the name on its own row');
          A.ok(S.draft.labelTop, 'the model name stays tappable with a draft');
        }
        // The model menu still opens from the name.
        await vis('.ch-compose:not(.ch-chan-compose) .ch-mlabel').click(); await nap(600);
        S.menu = await page.evaluate(() => [...document.querySelectorAll('.ch-mpop .ch-sheet-b')].some(n => n.getClientRects().length));
        if (SW) A.ok(S.menu, 'tapping the name opens the model menu');
        await page.keyboard.press('Escape'); await nap(300);
        await page.evaluate(s => { const n = [...document.querySelectorAll('.ch-mpop')].find(x => x.getClientRects().length); n?.click(); }, '');
        await nap(300);
        await vis(ta).fill(''); await vis(ta).dispatchEvent('input'); await nap(400);
        S.cleared = await page.evaluate(GEO);
        if (SW) A.deepEqual(S.cleared.hit, [], 'cleared again: no word under the label ' + JSON.stringify(S.cleared));
        // 3. A plain chat: a one-line placeholder keeps the name in the corner (no taller box).
        if (desktop) await page.evaluate(() => window.__wux.openChatsList?.()); else await page.goBack().catch(() => {});
        await nap(900);
        const plain = vis('.ch-list [data-chopen="qa-plain"]');
        if (await plain.count()) {
          await plain.click(); await nap(1200); await vis(ta).waitFor({ timeout: 10000 });
          S.plain = await page.evaluate(GEO); await shot('plain-empty');
          if (SW) {
            A.deepEqual(S.plain.hit, [], 'plain chat: no word under the label ' + JSON.stringify(S.plain));
            // Where "Message Wizard" would run into the whole name (it is never cut, issue 3386), the strip is right.
            if (S.plain.lines === 1 && S.plain.fits) A.equal(S.plain.row, false, 'a one-line placeholder keeps the name in the corner ' + JSON.stringify(S.plain));
          }
        }
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ stage: report.stage, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  for (const c of report.cases) console.log(c.stem, JSON.stringify({ alert: c.steps.alert && { lines: c.steps.alert.lines, row: c.steps.alert.row, hit: c.steps.alert.hit }, draft: c.steps.draft && { lines: c.steps.draft.lines, hit: c.steps.draft.hit }, plain: c.steps.plain && { lines: c.steps.plain.lines, row: c.steps.plain.row } }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
