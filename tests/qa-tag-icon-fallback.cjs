'use strict';
// Outline icons for every tag (wizard-ux issue 2515, switch wizard/tag-icon-fallback) in a real browser, disposable
// synthetic box only. Extends issue 2324's tinted tag icons so a row's circle never shows a raw emoji. Phone 412x860
// (QA_W x QA_H; Android) on Nebula and the Light skin, plus the desktop AI apps sidebar on Nebula.
// QA_SWITCH=on (default): the switch is on, and
//   1. 🌏 HS shows a globe outline, 💀 AXM a skull, 📧 Mail an envelope, each in its tag's own tint on a faint wash
//      (icon colour = sender-line colour); 📅 Daily keeps its calendar and ⚠️ Alerts its danger colour;
//   2. 🦄 Ideas (an emoji no icon was made for) shows the neutral tag outline on its tinted wash, never 🦄;
//   3. no row circle in Inbox, Sent, Archived, a tag's list or the desktop sidebar holds emoji text;
//   4. an emoji the owner typed in a chat title stays in the title (🐙 Octopus plans);
//   5. the sender line reads on the skin (contrast >= 3:1), circle and icon sizes equal the mapped ones;
//   6. QA_ALSO=wizard/chat-avatars: the untagged 🐙 chat's subject circle is the tag outline too.
// QA_SWITCH=off, or QA_STAGE=baseline (QA_WEB=<origin/main's web>): the switch is off; 🦄, 🌏, 💀 and 📧 stay emoji (as on
// main) and every mapped icon is unchanged. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tag-icon-fallback-2515.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tag-icon-fallback-evidence');
const ID = 'wizard/tag-icon-fallback';
const SW = process.env.QA_STAGE !== 'baseline' && process.env.QA_SWITCH !== 'off';
const STAGE = process.env.QA_STAGE === 'baseline' ? 'baseline' : SW ? 'on' : 'off';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean);
const DESKTOP = process.env.QA_DESKTOP !== '0', VW = Number(process.env.QA_W || 412), VH = Number(process.env.QA_H || 860);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'hs', agent: 'hermes', name: '🌏 HS', order: 0 }, { id: 'axm', agent: 'hermes', name: '💀 AXM', order: 1 },
  { id: 'mailtag', agent: 'hermes', name: '📧 Mail', order: 2 }, { id: 'ideas', agent: 'hermes', name: '🦄 Ideas', order: 3 },
  { id: 'daily', agent: 'hermes', name: '📅 Daily', order: 4 }, { id: 'alerts', agent: 'hermes', name: '⚠️ Alerts', order: 5 },
  { id: 'claude-axm', agent: 'claude', name: '💀 AXM', order: 6 },
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } }];
const fresh = () => ({
  'qa-hs': { title: 'HS weekly plan', at: now - 10 * M, channel: 'hs', msgs: [['user', 'Plan the HS week', 0], ['assistant', 'Three things.', 30]] },
  'qa-axm': { title: 'AXM numbers', at: now - 12 * M, channel: 'axm', msgs: [['user', 'AXM numbers?', 0], ['assistant', 'Up 4%.', 30]] },
  'qa-mail': { title: 'Reply to the landlord', at: now - 13 * M, channel: 'mailtag', msgs: [['user', 'Draft the reply', 0], ['assistant', 'Draft ready.', 30]] },
  'qa-idea': { title: 'Unicorn ideas', at: now - 14 * M, channel: 'ideas', msgs: [['user', 'Ideas for the weekend', 0], ['assistant', 'Three ideas.', 30]] },
  'qa-d1': { title: 'Morning sweep', at: now - 16 * M, channel: 'daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Three things today.', 30]] },
  'qa-alert': { title: 'Disk almost full', at: now - 18 * M, channel: 'alerts', msgs: [['user', 'Check the disk', 0], ['assistant', '92% used.', 30]] },
  'qa-plain': { title: '🐙 Octopus plans', at: now - 20 * M, msgs: [['user', 'Octopus plans?', 0], ['assistant', 'Eight of them.', 30]] },
  'qa-old': { title: 'Old AXM notes', at: now - 6 * D, archived: true, channel: 'axm', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
  'qa-sent': { title: 'Book the HS venue', at: now - 2 * 3600e3, channel: 'hs', msgs: [['user', 'Book the HS venue', 0]] },
});
const ROUTED = { 'qa-claude-axm': { title: 'Claude AXM check', at: now - 11 * M, channel: 'claude-axm', msgs: [['user', 'AXM check', 0], ['assistant', 'Fine.', 30]] } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [{ id: 'sent_' + 'e'.repeat(24), at: now - 2 * 3600e3, source: 'orb', text: 'Book the HS venue', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-sent', tags: ['hs'] }], next: null, check: null });
const NOTES = () => [{ id: 'qa-n-agent', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 25 * 60, source: 'agent', priority: 3, read: false, archived: false }];
const report = { origin, web, stage: STAGE, also: ALSO, cases: [] };
const EMOJI = /\p{Extended_Pictographic}/u;

// Every visible row of the visible list as a person sees it: icon, colours, sender line.
const ROWS_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const L = [...document.querySelectorAll('.ch-list')].filter(seen);
  const probe = (el, v) => { const p = document.createElement('span'); p.style.color = v; el.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const host = L[0] || document.body;
  const out = { danger: probe(host, 'var(--wz-danger)'), accent: probe(host, 'var(--wz-accent)'), rows: {} };
  for (const list of L) for (const w of list.querySelectorAll('.ch-ib-wrap')) {
    if (!seen(w)) continue;
    const b = w.querySelector('.ch-row'), av = w.querySelector('.ch-ib-av'), f = w.querySelector('.ch-ib-from'), svg = av?.querySelector('svg.ch-ti-ic');
    const id = b.dataset.chopen || b.dataset.chrunopen || (b.dataset.chnotif ? 'n:' + b.dataset.chnotif : '') || (b.dataset.chsent ? 's:' + b.dataset.chsentthread : '');
    // The row's own background (walk up to the first painted one) for the contrast check.
    let bgEl = w, bg = 'rgba(0, 0, 0, 0)'; while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
    const ownText = f ? [...f.childNodes].filter(n => !(n.classList?.contains('ch-ib-st') || n.classList?.contains('ch-ib-pin'))).map(n => n.textContent).join('').trim() : '';
    out.rows[id] = { cls: w.className, icon: svg?.dataset.icon || '', iconColor: svg ? getComputedStyle(svg).color : '', iconW: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
      avText: av ? av.textContent.trim() : '', avBg: av ? getComputedStyle(av).backgroundColor : '', avW: av ? Math.round(av.getBoundingClientRect().width) : 0, avHidden: av?.getAttribute('aria-hidden') || '',
      sig: !!av?.querySelector('.ag-sig, .wz-sigil, i[class*="sigil"], svg:not(.ch-ti-ic)') && !svg, appSig: !!av?.classList.contains('ch-al-av'),
      from: ownText, fromColor: f ? getComputedStyle(f).color : '', bell: !!f?.querySelector('.ch-al-mk'), rowBg: bg, place: w.querySelector('.ch-ib-st')?.textContent || '', title: w.querySelector('.ch-ib-t')?.textContent || '' };
  }
  return out;
};
// [r, g, b(, a)] 0-255 from a computed colour: rgb(a)(…) or color(srgb r g b / a) (what color-mix computes to).
const rgb = c => {
  const s = /color\(srgb ([^)]+)\)/.exec(c);
  if (s) { const [v, a] = s[1].split('/'); const p = v.trim().split(/\s+/).map(x => Number(x) * 255); return a === undefined ? p : [...p, Number(a)]; }
  return (/rgba?\(([^)]+)\)/.exec(c) || [, '0,0,0'])[1].split(',').map(Number);
};
const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const alphaOf = c => { const v = rgb(c); return v.length > 3 ? v[3] : 1; };

async function boot(browser, skin, desktop, entry) {
  const threads = fresh(), notes = NOTES();
  const context = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: { width: VW, height: VH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  const mix = Object.fromEntries([...ALSO, ...(SW ? [ID] : [])].map(t => [t, true]));
  await context.addInitScript(({ skin, mix, desktop }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
  }, { skin, mix, desktop });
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
  await page.waitForFunction(desktop => (desktop || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, desktop)
    .catch(async e => { throw new Error(e.message + ' ' + JSON.stringify(await page.evaluate(() => ({ wos: !!window.__wos, welcome: window.WosWelcome?.active, tweaks: window.WosExperience?.state?.tweaks?.length, busy: window.WosExperience?.state?.busy, url: location.href })))); });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}

function check(R, where, A) {
  const r = R.rows, need = id => { A.ok(r[id], `${where}: row ${id} is drawn ${JSON.stringify(Object.keys(r))}`); return r[id]; };
  const hs = need('qa-hs'), ax = need('qa-axm'), ml = need('qa-mail'), id = need('qa-idea'), d1 = need('qa-d1'), al = need('qa-alert'), pl = need('qa-plain');
  A.equal(d1.icon, 'calendar', `${where}: Daily keeps its calendar`); A.equal(al.icon, 'triangle-alert'); A.match(al.cls, /\bch-ti-danger\b/, `${where}: Alerts keeps its warning colour`); A.equal(al.iconColor, al.fromColor);
  if (!SW) {
    for (const [x, e] of [[hs, '🌏'], [ax, '💀'], [ml, '📧'], [id, '🦄']]) { A.equal(x.icon, '', `${where}: switch off, ${e} has no icon`); A.equal(x.avText, e, `${where}: switch off, ${e} stays itself`); }
    return;
  }
  for (const [x, n] of [[hs, 'globe'], [ax, 'skull'], [ml, 'mail'], [id, 'tag']]) {
    A.equal(x.icon, n, `${where}: ${x.from} shows ${n}`); A.equal(x.avText, '', `${where}: ${x.from} circle holds no emoji`);
    A.equal(x.iconColor, x.fromColor, `${where}: ${x.from} icon is its tag's colour`);
    A.ok(alphaOf(x.avBg) > 0 && alphaOf(x.avBg) < 0.5, `${where}: ${x.from} on a faint wash ${x.avBg}`);
    A.equal(x.avW, d1.avW, `${where}: ${x.from} circle size`); A.equal(x.iconW, d1.iconW, `${where}: ${x.from} icon size`);
    A.equal(x.avHidden, 'true'); A.ok(contrast(x.fromColor, x.rowBg) >= 3, `${where}: ${x.from} sender line reads (${contrast(x.fromColor, x.rowBg).toFixed(2)})`);
  }
  A.ok(new Set([hs, ax, ml, id].map(x => x.fromColor)).size >= 2, `${where}: tags keep their own hashed tints`);
  A.match(pl.title, /🐙/, `${where}: the typed title emoji stays in the title`);
  if (ALSO.includes('wizard/chat-avatars')) A.equal(pl.icon, 'tag', `${where}: the 🐙 subject circle is the tag outline`);
  for (const [k, x] of Object.entries(r)) A.ok(!EMOJI.test(x.avText), `${where}: row ${k} circle holds no emoji (${x.avText})`);
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const entry = { stem: `phone-${skin}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${STAGE}-${skin}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps, rows = () => page.evaluate(ROWS_JS);
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(700); };
        const view = async v => { const pill = `.ch-pbar [data-chpill="${v}"]`; if (await page.locator(pill).filter({ visible: true }).count()) { await tapAt(pill); await nap(600); if (await page.locator(pill + '.sel, ' + pill + '[aria-selected="true"], ' + pill + '[aria-pressed="true"]').count() || await curView() === v) return; } for (let i = 0; i < 3 && await curView() !== v; i++) { await tapAt('.sec-tile[data-sec="chats"]'); if (await page.locator(`#chatsSwitch [data-csview="${v}"]`).filter({ visible: true }).count()) await tapAt(`#chatsSwitch [data-csview="${v}"]`); await nap(700); } A.equal(await curView(), v, 'the switcher shows ' + v); };
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-hs"]'), null, { timeout: 20000 });
        await view('inbox'); await nap(800);
        S.inbox = await rows(); await shot('inbox');
        if (STAGE !== 'baseline') check(S.inbox, `${skin} Inbox`, assert);
        const inb = S.inbox.rows;
        if (SW) { const rc = inb['qa-claude-axm']; A.ok(rc && rc.icon === 'skull' && rc.fromColor === inb['qa-axm'].fromColor, 'routed agent: its 💀 AXM row has the same skull and colour ' + JSON.stringify(rc)); }
        await view('sent'); await nap(800); S.sent = await rows(); await shot('sent');
        await view('sent'); await nap(600); await tapAt('.ch-list [data-chtgarch]'); await nap(1000); S.arch = await rows(); await shot('archived');
        await view('#axm'); await nap(1000); S.tag = await rows(); await shot('tag-axm');
        if (STAGE !== 'baseline') {
          const same = (a, b, what) => { A.ok(a && b, what + ' drawn'); for (const k of ['icon', 'iconColor', 'avBg', 'avText', 'fromColor', 'avW']) A.equal(a[k], b[k], `${what}: ${k}`); };
          same(S.sent.rows['qa-sent'] || S.sent.rows['s:qa-sent'], inb['qa-hs'], `${skin}: Sent's HS row = Inbox's HS row`);
          same(S.arch.rows['qa-old'], inb['qa-axm'], `${skin}: Archived's AXM row = Inbox's`);
          same(S.tag.rows['qa-axm'], inb['qa-axm'], `${skin}: the AXM list's row = Inbox's`);
          if (SW) for (const st of [S.sent, S.arch, S.tag]) for (const [k, x] of Object.entries(st.rows)) A.ok(!EMOJI.test(x.avText), `${skin}: row ${k} circle holds no emoji (${x.avText})`);
        }
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    if (DESKTOP) {
      const entry = { stem: 'desktop-ai-apps', errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, 'nebula', true, entry);
      try {
        await page.waitForFunction(() => document.querySelector('[data-chopen="qa-hs"] .ch-ib-av'), null, { timeout: 20000 }); await nap(1000);
        await page.mouse.move(900, 450); await nap(800);
        entry.steps.side = await page.evaluate(ROWS_JS);
        await page.screenshot({ path: path.join(out, `${STAGE}-desktop-ai-apps.png`) });
        if (STAGE !== 'baseline') check(entry.steps.side, 'desktop AI apps sidebar', assert);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ stage: report.stage, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
