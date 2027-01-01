'use strict';
// Cool glowing tag icons in AI chats (humanitylabs-org/wizard-ux#2852, on for everyone since Oscar's yes on Robert's
// behalf, 14 Dec 2026; the switch wizard/cool-chat-icons is gone) in a real browser, disposable synthetic box only
// (no owner's chat titles or tag names). Phone 412x892 (QA_W x QA_H) on Nebula (dark) and Obsidian Light, plus the
// desktop AI apps sidebar:
//   1. a tag shows its symbol (🌙 Night owl a crescent, 🏡 Homestead a house, 🦄 Ideas a lightbulb from its word),
//      🐙 Octopus keeps the folder; the same symbol and colour in Inbox, Sent and the tag's own list, on phone and desktop;
//   2. dark skin: every tint is one of the seven cool ones, the disc a dark deeper shade of it, the outline glows
//      (a drop-shadow in its own tint), the folder name is the icon's colour; light skin: no glow, a light wash, and the
//      name still reads (contrast >= 3:1);
//   3. the Inbox count's baseline is the word Inbox's (within 1 px);
//   4. the 48 px circle, the row height and the row's text keep their places (QA_GEOM_OUT writes them,
//      QA_GEOM_REF compares to another run's file).
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://cool-chat-icons-2852.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'cool-chat-icons-2852');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const ALSO = (process.env.QA_ALSO || '').split(',').filter(Boolean);
const NO_LIGHT_DARK = process.env.QA_NO_LIGHT_DARK === '1';
const DESKTOP = process.env.QA_DESKTOP !== '0', VW = Number(process.env.QA_W || 412), VH = Number(process.env.QA_H || 892);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const WOS = process.env.QA_WOS === '1';
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: '📅 Daily', order: 0 }, { id: 'night', agent: 'hermes', name: '🌙 Night owl', order: 1 },
  { id: 'home', agent: 'hermes', name: '🏡 Homestead', order: 2 }, { id: 'ideas', agent: 'hermes', name: '🦄 Ideas', order: 3 },
  { id: 'octo', agent: 'hermes', name: '🐙 Octopus', order: 4 }, { id: 'launch', agent: 'hermes', name: '🚀 WizardOS Launch', order: 5 },
  // A routed agent's own tag (agent parity: its list draws the same rows).
  { id: 'claude-night', agent: 'claude', name: '🌙 Night owl', order: 6 },
  // QA_WOS=1 (tests/qa-wizardos-folder-ink.cjs, wizard-ux#3075): the WizardOS folder, a folder in its hash slot and
  // another folder with the bolt.
  ...(WOS ? [{ id: 'wos', agent: 'hermes', name: '⚡ WizardOS', order: 7 }, { id: 'peer', agent: 'hermes', name: '📚 Reading', order: 8 }, { id: 'bolt', agent: 'hermes', name: '⚡ Power', order: 9 }] : []),
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } }];
const fresh = () => ({
  'qa-d1': { title: 'Morning sweep', at: now - 10 * M, channel: 'daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Three things today.', 30]] },
  'qa-n1': { title: 'Late thoughts', at: now - 12 * M, channel: 'night', msgs: [['user', 'Thoughts', 0], ['assistant', 'Noted.', 30]] },
  'qa-n2': { title: 'Wind down list', at: now - 13 * M, channel: 'night', msgs: [['user', 'Wind down', 0], ['assistant', 'Done.', 30]] },
  'qa-home': { title: 'Fix the gate', at: now - 14 * M, channel: 'home', msgs: [['user', 'Gate?', 0], ['assistant', 'Hinge.', 30]] },
  'qa-idea': { title: 'Unicorn ideas', at: now - 16 * M, channel: 'ideas', msgs: [['user', 'Ideas for the weekend', 0], ['assistant', 'Three ideas.', 30]] },
  'qa-octo': { title: 'Octopus plans', at: now - 18 * M, channel: 'octo', msgs: [['user', 'Plans', 0], ['assistant', 'Two plans.', 30]] },
  'qa-wiz': { title: 'WizardOS desktop skins', at: now - 19 * M, msgs: [['user', 'Skins?', 0], ['assistant', 'Three skins.', 30]] },
  'qa-plain': { title: 'WHOOP recovery check', at: now - 20 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%.', 30]] },
  'qa-lunch': { title: 'Random question about lunch', at: now - 21 * M, msgs: [['user', 'Lunch?', 0], ['assistant', 'Noodles.', 30]] },
  'qa-old': { title: 'Old night notes', at: now - 6 * D, archived: true, channel: 'night', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
  'qa-sent': { title: 'Book the cabin', at: now - 2 * 3600e3, channel: 'home', msgs: [['user', 'Book the cabin', 0]] },
  ...(WOS ? { 'qa-wos': { title: 'Phone layout review', at: now - 2 * M, channel: 'wos', msgs: [['user', 'Review the phone layout', 0], ['assistant', 'Two fixes.', 30]] },
    'qa-peer': { title: 'Chapter two', at: now - 3 * M, channel: 'peer', msgs: [['user', 'Chapter two', 0], ['assistant', 'Read.', 30]] },
    'qa-bolt': { title: 'Solar panels', at: now - 4 * M, channel: 'bolt', msgs: [['user', 'Panels?', 0], ['assistant', 'Six kW.', 30]] },
    'qa-wos-sent': { title: 'Ship the folder ink', at: now - 3600e3, channel: 'wos', msgs: [['user', 'Ship the folder ink', 0]] } } : {}),
});
const ROUTED = { 'qa-claude-n': { title: 'Claude late thoughts', at: now - 11 * M, channel: 'claude-night', msgs: [['user', 'Thoughts', 0], ['assistant', 'Two things.', 30]] },
  'qa-claude-plain': { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [{ id: 'sent_' + 'e'.repeat(24), at: now - 2 * 3600e3, source: 'orb', text: 'Book the cabin', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-sent', tags: ['home'] }, ...(WOS ? [{ id: 'sent_' + 'f'.repeat(24), at: now - 3600e3, source: 'orb', text: 'Ship the folder ink', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-wos-sent', tags: ['wos'] }] : [])], next: null, check: null });
const NOTES = () => [
  { id: 'qa-n-agent', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 25 * 60, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-n-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting.', time: sec - 30 * 60, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const report = { origin, web, stage: 'candidate', also: ALSO, cases: [] };

// Every visible row of the visible list as a person sees it: icon, colours, sender line.
const ROWS_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const L = [...document.querySelectorAll('.ch-list')].filter(seen);
  const probe = (el, v) => { const p = document.createElement('span'); p.style.color = v; el.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const host = L[0] || document.body;
  // Any computed colour (oklch, color(srgb), rgb) as rgb(r, g, b), through a canvas, for the contrast maths.
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const toRgb = c => { if (!c) return c; cv.clearRect(0, 0, 1, 1); cv.fillStyle = 'black'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]}, ${d[1]}, ${d[2]})`; };
  const out = { danger: probe(host, 'var(--wz-danger)'), accent: probe(host, 'var(--wz-accent)'), rows: {} };
  for (const list of L) for (const w of list.querySelectorAll('.ch-ib-wrap')) {
    if (!seen(w)) continue;
    const b = w.querySelector('.ch-row'), av = w.querySelector('.ch-ib-av'), f = w.querySelector('.ch-ib-from'), svg = av?.querySelector('svg.ch-ti-ic');
    const id = b.dataset.chopen || b.dataset.chrunopen || (b.dataset.chnotif ? 'n:' + b.dataset.chnotif : '') || (b.dataset.chsent ? 's:' + b.dataset.chsentthread : '');
    // The row's own background (walk up to the first painted one) for the contrast check.
    let bgEl = w, bg = 'rgba(0, 0, 0, 0)'; while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
    const ownText = f ? [...f.childNodes].filter(n => !(n.classList?.contains('ch-ib-st') || n.classList?.contains('ch-ib-pin'))).map(n => n.textContent).join('').trim() : '';
    out.rows[id] = { cls: w.className, icon: svg?.dataset.icon || '', wos: !!svg?.classList.contains('ch-wos-ic'), stroke: svg ? getComputedStyle(svg).strokeWidth : '',
      filled: !!svg && [svg, ...svg.querySelectorAll('path, circle, rect, line, polyline')].some(n => getComputedStyle(n).fill !== 'none'),
      rowH: Math.round(w.querySelector('.ch-row')?.getBoundingClientRect().height || 0), iconH: svg ? Math.round(svg.getBoundingClientRect().height) : 0, avH: av ? Math.round(av.getBoundingClientRect().height) : 0, iconColor: svg ? toRgb(getComputedStyle(svg).color) : '', glow: svg ? getComputedStyle(svg).filter : '', avBgRgb: av ? toRgb(getComputedStyle(av).backgroundColor) : '', avX: av ? Math.round(av.getBoundingClientRect().left) : 0, textX: Math.round(w.querySelector('.ch-ib-t')?.getBoundingClientRect().left || 0), tag: av?.dataset.tagIcon || '', iconW: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
      avText: av ? av.textContent.trim() : '', avBg: av ? getComputedStyle(av).backgroundColor : '', avW: av ? Math.round(av.getBoundingClientRect().width) : 0, avHidden: av?.getAttribute('aria-hidden') || '',
      sig: !!av?.querySelector('.ag-sig, .wz-sigil, i[class*="sigil"], svg:not(.ch-ti-ic)') && !svg, appSig: !!av?.classList.contains('ch-al-av'),
      from: ownText, fromColor: f ? toRgb(getComputedStyle(f).color) : '', bell: !!f?.querySelector('.ch-al-mk'), rowBg: bg, place: w.querySelector('.ch-ib-st')?.textContent || '' };
  }
  // The Inbox title bar: the baselines of the word and of its count (a zero-size inline-block sits on the baseline).
  const t = [...document.querySelectorAll('.ch-tbar-t')].find(seen), n = t?.querySelector('.ch-tbar-n'), word = t && [...t.querySelectorAll('span')].find(x => /Inbox/.test(x.textContent) && !x.querySelector('span'));
  const base = el => { const i = document.createElement('i'); i.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; el.append(i); const y = i.getBoundingClientRect().bottom; i.remove(); return y; };
  out.bar = n && word ? { word: base(word), count: base(n), text: n.textContent, size: getComputedStyle(n).fontSize, wordTop: word.getBoundingClientRect().top, barH: t.closest('.ch-tbar')?.getBoundingClientRect().height } : null;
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

async function boot(browser, skin, desktop, entry, vp) {
  const threads = fresh(), notes = NOTES();
  const context = await browser.newContext(desktop ? { viewport: vp || { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: vp || { width: VW, height: VH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  const mix = Object.fromEntries(ALSO.map(t => [t, true]));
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
      // QA_NO_LIGHT_DARK=1: an engine without CSS light-dark() (WebKit before Safari 17.5, wizard-ux issue 2989).
      if (NO_LIGHT_DARK && abs.endsWith('.css') && fs.existsSync(abs)) return r.fulfill({ contentType: 'text/css', body: fs.readFileSync(abs, 'utf8').replace(/light-dark\(/g, 'no-light-dark(') });
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'wizard-mail', name: 'Mail', type: 'app', source: 'apps.json', url: '/wizard-mail/' }] } });
    if (/^\/wizard-mail\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).map(([k, s]) => [`direct:${k}`, /^qa-(wos-)?sent$/.test(k) ? { updatedAt: iso(s.at), messageCount: s.msgs.length, status: 'completed', seenAt: s.at + 60e3 } : { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: k === 'qa-d1' ? 0 : s.at + 60e3 }])) } } });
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

const near = (a, b, d = 0.02) => Math.abs(a - b) <= d;
const COOL = ['#9fb0fa', '#95c5fb', '#b9a7fd', '#8ba89c', '#86bfc4', '#cfa8ea', '#a9b8cc'].map(h => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`);
const DISC = ['#1c1f3d', '#1d2742', '#282049', '#222e2d', '#1b2f33', '#30223d', '#232a35'].map(h => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`);
const WANT = { 'qa-d1': 'calendar', 'qa-n1': 'moon', 'qa-n2': 'moon', 'qa-home': 'house', 'qa-idea': 'lightbulb', 'qa-octo': 'folder' };
// `desk`: the AI apps sidebar's lighter row pictures (wizard-ux#3040): 40 px, a 1.3 line, a wash for a disc.
function checkRows(R, where, A, dark, desk = false) {
  const r = R.rows, need = id => { A.ok(r[id], `${where}: row ${id} is drawn ${JSON.stringify(Object.keys(r))}`); return r[id]; };
  for (const [id, x] of Object.entries(r)) {
    A.ok(x.wos && !x.avText && !x.filled && x.stroke === (desk ? '1.3px' : '1.6px'), `${where}: ${id} an outline, nothing filled ${JSON.stringify(x)}`);
    A.ok(x.avW === (desk ? 40 : 48) && x.avH === x.avW, `${where}: ${id} keeps its circle's size`);
  }
  for (const [id, icon] of Object.entries(WANT)) if (r[id]) A.equal(r[id].icon, icon, `${where}: ${id} draws ${icon}`);
  const n1 = need('qa-n1'), n2 = need('qa-n2');
  A.equal(n1.iconColor, n2.iconColor, `${where}: the same tag keeps its colour`);
  for (const id of Object.keys(WANT)) {
    const x = r[id]; if (!x) continue;
    A.equal(x.iconColor, x.fromColor, `${where}: ${id} folder name in its icon's colour`);
    A.ok(contrast(x.fromColor, x.rowBg) >= 3, `${where}: ${id} the name reads (${contrast(x.fromColor, x.rowBg).toFixed(2)})`);
    if (dark) {
      A.ok(COOL.includes(x.iconColor), `${where}: ${id} a cool tint ${x.iconColor}`);
      if (!desk) A.ok(DISC.includes(x.avBgRgb) && DISC.indexOf(x.avBgRgb) === COOL.indexOf(x.iconColor), `${where}: ${id} its dark disc ${x.avBgRgb}`);
      A.match(x.glow, /^drop-shadow\(color\(srgb [\d. ]+ \/ 0\.13\) 0px 0px 1\.25px\)$/, `${where}: ${id} one barely-there glow (wizard-ux#3385) ${x.glow}`);
    } else {
      A.ok(!/drop-shadow\([^)]*rgb\(\d/.test(x.glow.replace(/rgba\([^)]*, 0\)/g, '')) || /rgba\(0, 0, 0, 0\)|transparent/.test(x.glow), `${where}: ${id} no glow on a light skin (${x.glow})`);
      A.ok(alphaOf(x.avBg) < 0.5, `${where}: ${id} a light wash, not a dark disc (${x.avBg})`);
    }
  }
  // Untagged rows: their sender line in the disc's tint too.
  const pl = need('qa-plain'); A.equal(pl.iconColor, pl.fromColor, `${where}: an untagged row's name in its disc's colour`);
  if (dark) for (const [id, x] of Object.entries(r)) if (!/ch-ti-danger/.test(x.cls)) A.ok(COOL.includes(x.iconColor), `${where}: ${id} cool tint ${x.iconColor}`);
}
const geom = R => Object.fromEntries(Object.entries(R.rows).map(([id, x]) => [id, { rowH: x.rowH, avW: x.avW, avX: x.avX, textX: x.textX }]));

// Shared with tests/qa-desktop-chats-parity.cjs (wizard-ux issue 2989): the same synthetic box, run only when called.
module.exports = { boot, ROWS_JS, rgb, contrast, COOL, DISC, nap };
if (require.main === module) (async () => {
  const browser = await chromium.launch();
  const G = {};
  try {
    for (const skin of SKINS) {
      const dark = !/light/.test(skin);
      const entry = { stem: `phone-${skin}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `on-${skin}-${name}.png`) }); };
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
        checkRows(S.inbox, `${skin} Inbox`, A, dark);
        G[`${skin}-inbox`] = geom(S.inbox);
        const b = S.inbox.bar; A.ok(b, `${skin}: the Inbox title bar with its count`);
        S.baseline = b.count - b.word;
        A.ok(Math.abs(S.baseline) <= 1, `${skin}: the count sits on the word's baseline (${S.baseline.toFixed(2)} px)`);
        G[`${skin}-bar`] = { wordTop: Math.round(b.wordTop), barH: Math.round(b.barH), size: b.size, text: b.text };
        // Sent and the tag's own list: the same symbol and colour as Inbox.
        await view('sent'); await nap(800); S.sent = await rows(); await shot('sent');
        await view('#night'); await nap(1000); S.tag = await rows(); await shot('tag-night');
        const same = (a, c, what) => { A.ok(a && c, what + ' drawn'); for (const k of ['icon', 'iconColor', 'avBg', 'fromColor', 'avW', 'glow']) A.equal(a[k], c[k], `${what}: ${k}`); };
        same(S.tag.rows['qa-n1'], S.inbox.rows['qa-n1'], `${skin}: the tag list's row = Inbox's`);
        await view('#home'); await nap(1000); S.tagHome = await rows();
        same(S.sent.rows['qa-sent'] || S.sent.rows['s:qa-sent'], S.tagHome.rows['qa-sent'], `${skin}: Sent's home row = the tag list's`);
        A.equal(S.tagHome.rows['qa-sent'].icon, 'house', `${skin}: Sent's home row is a house`);
        // Agent parity: the routed agent's Night owl row draws the same symbol and colour.
        const rd = S.inbox.rows['qa-claude-n'];
        A.ok(rd && rd.icon === S.inbox.rows['qa-n1'].icon && rd.fromColor === S.inbox.rows['qa-n1'].fromColor && rd.avBg === S.inbox.rows['qa-n1'].avBg, 'routed: same symbol and colour ' + JSON.stringify(rd));
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    if (DESKTOP) {
      const entry = { stem: 'desktop-ai-apps', errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, 'nebula', true, entry);
      try {
        await page.waitForFunction(() => document.querySelector('[data-chopen="qa-n1"] .ch-ib-av'), null, { timeout: 20000 }); await nap(1000);
        await page.mouse.move(900, 450); await nap(800); // (off the app rail: hovering it unfolds the names over the list)
        entry.steps.side = await page.evaluate(ROWS_JS);
        await page.screenshot({ path: path.join(out, 'on-desktop-ai-apps.png') });
        checkRows(entry.steps.side, 'desktop AI apps sidebar', assert, true, true);
        const db = entry.steps.side.bar; assert.ok(db, 'desktop: the Inbox title bar with its count'); entry.steps.baseline = db.count - db.word;
        assert.ok(Math.abs(entry.steps.baseline) <= 1, `desktop: the count sits on the word's baseline (${entry.steps.baseline.toFixed(2)} px)`);
        G['desktop'] = geom(entry.steps.side);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    if (process.env.QA_GEOM_OUT) fs.writeFileSync(process.env.QA_GEOM_OUT, JSON.stringify(G, null, 1));
    if (process.env.QA_GEOM_REF) {
      const ref = JSON.parse(fs.readFileSync(process.env.QA_GEOM_REF, 'utf8')), entry = { stem: 'geometry-unchanged', errors: [] }; report.cases.push(entry);
      try { for (const k of Object.keys(ref)) { if (/-bar$/.test(k)) { assert.equal(G[k].size, ref[k].size, k + ' count size'); assert.equal(G[k].text, ref[k].text, k + ' count'); assert.equal(G[k].barH, ref[k].barH, k + ' bar height'); } else assert.deepEqual(G[k], ref[k], k); } entry.pass = true; }
      catch (e) { entry.failure = e.stack; }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, baseline: report.cases.map(c => c.steps?.baseline).filter(x => x !== undefined), failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
