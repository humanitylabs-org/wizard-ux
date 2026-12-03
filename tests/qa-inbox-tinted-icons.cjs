'use strict';
// Tinted tag icons in Chats (wizard-ux issue 2324, switch wizard/inbox-tinted-icons, off by default; variant C of Jan's
// board) in a real browser, disposable synthetic box only. Phone 390x844 (QA_W x QA_H; Android) on Nebula, the Light skin and Grove,
// plus the desktop AI apps sidebar on Nebula. With the switch on (QA_SWITCH=on, the default):
//   1. a 📅 Daily row shows a calendar outline in a faint tinted circle, its sender line "Daily" in the same colour;
//      🚀 WizardOS Launch a rocket in another colour; two Daily chats have the identical colour; ⚠️ Alerts is the skin's
//      danger colour; 🦄 Ideas (no icon for 🦄) keeps 🦄 on its tinted wash;
//   2. Sent, Archived, the tag's own list and the desktop AI apps sidebar draw the same rows as Inbox;
//   3. an untagged chat keeps the agent's sigil (QA_ALSO=wizard/chat-avatars: the icon for its subject emoji); a routed
//      agent's (Claude's) tagged chat in the same Inbox gets the same icon and colour as the main agent's;
//   4. an alert from the agent shows a bell in the tinted circle and no second bell before the name; an app's alert
//      keeps the app's sigil;
//   5. the sender-line colour reads on the skin (contrast >= 3:1 against the row) and follows a live skin change;
//   6. flipping the switch off repaints to today's rows at once.
// QA_SWITCH=off: every row is exactly today's (the tag emoji on the plain circle, the accent sender line, the bell).
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-tinted-icons-2324.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-tinted-icons-evidence');
const ID = 'wizard/inbox-tinted-icons', SW = (process.env.QA_SWITCH || 'on') !== 'off';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light,grove').split(',').filter(Boolean);
const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean);
const DESKTOP = process.env.QA_DESKTOP !== '0', VW = Number(process.env.QA_W || 390), VH = Number(process.env.QA_H || 844);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: '📅 Daily', order: 0 }, { id: 'launch', agent: 'hermes', name: '🚀 WizardOS Launch', order: 1 },
  { id: 'alerts', agent: 'hermes', name: '⚠️ Alerts', order: 2 }, { id: 'ideas', agent: 'hermes', name: '🦄 Ideas', order: 3 },
  // A routed agent's own Daily tag (agent parity: its list draws the same tinted rows).
  { id: 'claude-daily', agent: 'claude', name: '📅 Daily', order: 4 },
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } }];
const fresh = () => ({
  'qa-d1': { title: 'Morning sweep', at: now - 10 * M, channel: 'daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Three things today.', 30]] },
  'qa-d2': { title: 'Evening sweep', at: now - 12 * M, channel: 'daily', msgs: [['user', 'Sweep my evening', 0], ['assistant', 'All clear.', 30]] },
  'qa-launch': { title: 'Launch checklist', at: now - 14 * M, channel: 'launch', msgs: [['user', 'What is left for launch?', 0], ['assistant', 'The press kit.', 30]] },
  'qa-alert': { title: 'Disk almost full', at: now - 16 * M, channel: 'alerts', msgs: [['user', 'Check the disk', 0], ['assistant', '92% used.', 30]] },
  'qa-idea': { title: 'Unicorn ideas', at: now - 18 * M, channel: 'ideas', msgs: [['user', 'Ideas for the weekend', 0], ['assistant', 'Three ideas.', 30]] },
  'qa-plain': { title: 'WHOOP recovery check', at: now - 20 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%.', 30]] },
  'qa-old': { title: 'Old launch notes', at: now - 6 * D, archived: true, channel: 'launch', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
  'qa-sent': { title: 'Book the launch venue', at: now - 2 * 3600e3, channel: 'launch', msgs: [['user', 'Book the launch venue', 0]] },
});
const ROUTED = { 'qa-claude-d': { title: 'Claude morning sweep', at: now - 11 * M, channel: 'claude-daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Two things.', 30]] },
  'qa-claude-plain': { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [{ id: 'sent_' + 'e'.repeat(24), at: now - 2 * 3600e3, source: 'orb', text: 'Book the launch venue', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-sent', tags: ['launch'] }], next: null, check: null });
const NOTES = () => [
  { id: 'qa-n-agent', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 25 * 60, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-n-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting.', time: sec - 30 * 60, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const report = { origin, web, switch: SW ? 'on' : 'off', also: ALSO, cases: [] };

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
      from: ownText, fromColor: f ? getComputedStyle(f).color : '', bell: !!f?.querySelector('.ch-al-mk'), rowBg: bg, place: w.querySelector('.ch-ib-st')?.textContent || '' };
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
  const mix = { ...(SW ? { [ID]: true } : {}), ...Object.fromEntries(ALSO.map(t => [t, true])) };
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

function checkOn(R, where, A) {
  const r = R.rows, need = id => { A.ok(r[id], `${where}: row ${id} is drawn ${JSON.stringify(Object.keys(r))}`); return r[id]; };
  const d1 = need('qa-d1'), d2 = need('qa-d2'), la = need('qa-launch'), al = need('qa-alert'), id = need('qa-idea'), pl = need('qa-plain');
  A.equal(d1.icon, 'calendar', `${where}: Daily shows a calendar outline`); A.equal(d1.from, 'Daily');
  A.equal(d1.iconColor, d1.fromColor, `${where}: the icon and the sender line are the same colour`);
  A.ok(alphaOf(d1.avBg) > 0 && alphaOf(d1.avBg) < 0.5, `${where}: the circle is a faint wash ${d1.avBg}`);
  A.notEqual(d1.fromColor, R.accent, `${where}: the sender line is no longer the accent`);
  A.equal(d1.fromColor, d2.fromColor, `${where}: two Daily chats have the identical colour`); A.equal(d1.avBg, d2.avBg);
  A.equal(la.icon, 'rocket', `${where}: WizardOS Launch shows a rocket`); A.notEqual(la.fromColor, d1.fromColor, `${where}: in another colour`);
  A.equal(al.icon, 'triangle-alert'); A.equal(al.fromColor, R.danger, `${where}: Alerts is in the danger colour`); A.equal(al.iconColor, R.danger);
  A.equal(id.icon, ''); A.equal(id.avText, '🦄', `${where}: 🦄 Ideas keeps 🦄`); A.ok(alphaOf(id.avBg) > 0 && alphaOf(id.avBg) < 0.5, `${where}: 🦄 on its tinted wash ${id.avBg}`);
  for (const x of [d1, la, al, id]) {
    A.equal(x.avHidden, 'true', `${where}: the circle stays aria-hidden`);
    A.ok(contrast(x.fromColor, x.rowBg) >= 3, `${where}: the sender line reads on the row (${x.fromColor} on ${x.rowBg}: ${contrast(x.fromColor, x.rowBg).toFixed(2)})`);
  }
  if (ALSO.includes('wizard/chat-avatars')) A.equal(pl.icon, 'heart', `${where}: with subject avatars the untagged WHOOP chat shows a heart outline`);
  else A.ok(pl.sig && !pl.icon, `${where}: an untagged chat keeps the agent sigil ${JSON.stringify(pl)}`);
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const entry = { stem: `phone-${skin}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${SW ? 'on' : 'off'}-${skin}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps, rows = () => page.evaluate(ROWS_JS);
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(700); };
        const view = async v => { for (let i = 0; i < 3 && await curView() !== v; i++) { await tapAt('.sec-tile[data-sec="chats"]'); if (await page.locator(`#chatsSwitch [data-csview="${v}"]`).filter({ visible: true }).count()) await tapAt(`#chatsSwitch [data-csview="${v}"]`); await nap(700); } A.equal(await curView(), v, 'the switcher shows ' + v); };
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-d1"]') && document.querySelector('.ch-list [data-chnotif="qa-n-agent"]'), null, { timeout: 20000 });
        await view('inbox'); await nap(800);
        S.inbox = await rows(); await shot('inbox');
        const inb = S.inbox.rows;
        if (SW) {
          checkOn(S.inbox, `${skin} Inbox`, A);
          // 4. Alerts: the agent's (no app mark) a bell in the tinted circle, no second bell; the app's keeps its sigil.
          const na = inb['n:qa-n-agent'], nm = inb['n:qa-n-mail'];
          A.ok(na && na.icon === 'bell' && !na.bell && na.iconColor === na.fromColor, 'an agent alert: bell in the circle, no second bell ' + JSON.stringify(na));
          A.ok(nm && nm.appSig && nm.bell && !nm.icon, 'an app alert keeps its sigil and its bell ' + JSON.stringify(nm));
        } else {
          for (const k of ['qa-d1', 'qa-launch', 'qa-alert', 'qa-idea']) A.ok(inb[k] && !inb[k].icon && !/\bch-ti\b/.test(inb[k].cls) && inb[k].fromColor === S.inbox.accent, `off: ${k} is today's row ` + JSON.stringify(inb[k]));
          A.equal(inb['qa-d1'].avText, '📅'); A.ok(inb['n:qa-n-agent']?.bell, 'off: the agent alert keeps its small bell');
          A.equal(await page.evaluate(() => document.querySelectorAll('.ch-ti, .ch-ib-ti, svg.ch-ti-ic').length), 0, 'off: no new markup anywhere');
        }
        // 2. Sent, Archived and the tag's list: the same rows.
        await view('sent'); await nap(800); S.sent = await rows(); await shot('sent');
        await view('archived'); await nap(800); S.arch = await rows(); await shot('archived');
        await view('#launch'); await nap(1000); S.tag = await rows(); await shot('tag-launch');
        const same = (a, b, what) => { A.ok(a && b, what + ' drawn'); for (const k of ['icon', 'iconColor', 'avBg', 'avText', 'fromColor', 'avW']) A.equal(a[k], b[k], `${what}: ${k}`); };
        same(S.sent.rows['qa-sent'] || S.sent.rows['s:qa-sent'], S.tag.rows['qa-sent'], `${skin}: Sent's launch row = the tag list's`);
        same(S.arch.rows['qa-old'], inb['qa-launch'], `${skin}: Archived's launch row = Inbox's launch row`);
        same(S.tag.rows['qa-launch'], inb['qa-launch'], `${skin}: the tag list's row = Inbox's`);
        A.equal(S.tag.rows['qa-launch'].place, 'Inbox');
        // Agent parity (main vs routed): the routed agent's chats are rows of the same Inbox; its own 📅 Daily tag draws
        // the same calendar in the same colour, its untagged chat keeps its own avatar.
        const rd = inb['qa-claude-d'], rp = inb['qa-claude-plain'];
        if (SW) {
          A.ok(rd && rd.icon === 'calendar' && rd.from === 'Daily' && rd.fromColor === inb['qa-d1'].fromColor && rd.avBg === inb['qa-d1'].avBg, 'routed: its Daily row has the main agent\'s calendar and colour ' + JSON.stringify(rd));
          A.ok(rp && !rp.icon && !/\bch-ti\b/.test(rp.cls), 'routed: an untagged chat keeps its own avatar ' + JSON.stringify(rp));
        } else A.ok(rd && !rd.icon && rd.avText === '📅' && !/\bch-ti\b/.test(rd.cls), 'off: the routed row is today\'s ' + JSON.stringify(rd));
        // 5. A live skin change: the colours follow (the light skin darkens the ink, the dark one doesn't).
        const other = skin === 'obsidian-light' ? 'nebula' : 'obsidian-light';
        await view('inbox'); await nap(500);
        await page.evaluate(id => WosSkin.set(id), other).catch(() => {}); await nap(1200);
        S.live = await rows(); await shot('inbox-live-' + other);
        if (SW) { checkOn(S.live, `${skin}→${other} live`, A); A.notEqual(S.live.rows['qa-d1'].fromColor === inb['qa-d1'].fromColor && S.live.rows['qa-d1'].rowBg === inb['qa-d1'].rowBg, true, 'the row repainted for the new skin'); }
        await page.evaluate(id => WosSkin.set(id), skin).catch(() => {}); await nap(900);
        // 6. Flip the switch live (Try new features / the Tracker's Try it): repainted at once.
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
        S.flipped = await rows();
        const f = S.flipped.rows['qa-d1'];
        A.ok(SW ? !f.icon && f.avText === '📅' && f.fromColor === S.flipped.accent : f.icon === 'calendar', 'flipping the switch repaints the list at once ' + JSON.stringify(f));
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    if (DESKTOP) {
      const entry = { stem: 'desktop-ai-apps', errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, 'nebula', true, entry);
      try {
        await page.waitForFunction(() => document.querySelector('[data-chopen="qa-d1"] .ch-ib-av'), null, { timeout: 20000 }); await nap(1000);
        await page.mouse.move(900, 450); await nap(800); // (off the app rail: hovering it unfolds the names over the list)
        entry.steps.side = await page.evaluate(ROWS_JS);
        await page.screenshot({ path: path.join(out, `${SW ? 'on' : 'off'}-desktop-ai-apps.png`) });
        if (SW) checkOn(entry.steps.side, 'desktop AI apps sidebar', assert);
        else assert.ok(!entry.steps.side.rows['qa-d1'].icon && entry.steps.side.rows['qa-d1'].avText === '📅', 'off: the sidebar row is today\'s');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: report.switch, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
