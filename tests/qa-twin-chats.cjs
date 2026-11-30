'use strict';
// AI chats and Human chats as twins (wizard-ux issue 2160, switch wizard/twin-chats, off by default), end to end: the REAL
// phone shell from this tree (and the Classic and AI apps desktops: QA_SHELLS=classic,aiapps) with the REAL Messenger page
// (QA_MESSENGER=<wizard-messenger checkout>/static) at /messenger/ on a synthetic API; nothing leaves this browser.
// Miguel's set: AI chats (wizard/ai-chats), Matched Chats and Messenger's own Human chats header (human-chats-header) on.
// QA_SWITCH=off: today (a window bar with an X over both, and "Messenger" over Messenger's own "Human chats").
// QA_SWITCH=on: 1. no X on either (nor AI apps' Hide); 2. one title per screen (AI chats / Human chats), same place, size and style; 3. all
// the controls on one row under it, the list right after; 4. both headers the same shape (title row and control row
// heights, the tab look). Then the switch is flipped off live and today's headers come back.
// QA_BASE=plain: nothing else on (no AI chats, Matched Chats or Human chats header): the switch alone gives the twins.
// Usage: QA_PLAYWRIGHT=<module> QA_MESSENGER=<messenger>/static [QA_SWITCH=on|off] [QA_BASE=matched|plain]
//   [QA_SHELLS=phone,classic,aiapps] [QA_W=412] [QA_OUT=dir] node tests/qa-twin-chats.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://twin-chats-2160.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'twin-chats-evidence');
const mstatic = process.env.QA_MESSENGER; if (!mstatic || !fs.existsSync(path.join(mstatic, 'unified.js'))) throw new Error('QA_MESSENGER=<wizard-messenger>/static is needed');
const ID = 'wizard/twin-chats', SWITCH = process.env.QA_SWITCH !== 'off', BASE = process.env.QA_BASE || 'matched';
const SHELLS = (process.env.QA_SHELLS || 'phone').split(','), PW = +(process.env.QA_W || 412);
fs.mkdirSync(out, { recursive: true });
const MESSENGER = { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' };
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), M = 60e3, D = 864e5, iso = t => new Date(t).toISOString();
const person = (id, name, net, text, unread, ago) => ({ id, display_name: name, avatar: null, identities: [{ id: id + '-i', network: net, kind: 'person', label: name }], labels: [], unread, muted: false, low_priority: false, last: { text, timestamp: now - ago * M, outgoing: false }, language: '', peer_read_ts: 0 });
const PEOPLE = [person('ana', 'Ana Silva', 'whatsapp', 'Are we still on for dinner tonight?', 2, 1), person('ben', 'Ben Okafor', 'signal', 'Sent you the photos from Saturday', 0, 12), person('chloe', 'Chloe Martin', 'telegram', 'Haha yes exactly', 1, 45)];
const THREADS = {
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, msgs: [['user', 'Tell me the weather in Lisbon tomorrow'], ['assistant', 'Sunny, 18 °C, light wind from the north.']] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds'], ['assistant', 'Tomatoes by the wall, herbs near the door.']] },
  'qa-prio': { title: 'Tax return', at: now - 2 * D, msgs: [['user', 'File the tax return'], ['assistant', 'Drafted; one number to confirm.']] },
};
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at) });
const report = { origin, web, mstatic, switch: SWITCH, base: BASE, cases: [] };

// The header of whatever list is on screen, as a person sees it: the window bar (its title, every visible button), the
// title the screen shows, the row of controls, where the list starts.
function header(kind) {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0;
  const box = (n, dx = 0, dy = 0) => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left + dx), r: Math.round(r.right + dx), t: Math.round(r.top + dy), b: Math.round(r.bottom + dy), h: Math.round(r.height) }; };
  const font = n => { const c = getComputedStyle(n); return { size: c.fontSize, weight: c.fontWeight }; };
  const wins = [...document.querySelectorAll('.win, .dwin, [data-win]')].filter(seen);
  const frameWin = wins.find(w => w.querySelector('iframe[src*="/messenger/"]'));
  // (the AI apps desktop: AI chats is the sidebar under its header, Messenger's pane is headed by the layout's own bar)
  const aside = document.querySelector('.aad-side'), sideList = seen(aside) && [...aside.querySelectorAll('.ch-list')].some(seen);
  const win = kind === 'messenger' ? frameWin : sideList ? aside : wins.find(w => [...w.querySelectorAll('.ch-list')].some(seen) && !w.querySelector('iframe[src*="/messenger/"]'));
  if (!win) return { error: 'no window for ' + kind };
  let bar = [...win.querySelectorAll(':scope > .wbar, :scope > header.wbar, .wbar')].find(n => n.closest('.win, .dwin, [data-win]') === win);
  if (!seen(bar)) bar = win === aside ? aside.querySelector('.aad-sh') : win.parentElement?.querySelector(':scope > .aad-ptop');
  const barSeen = seen(bar);
  const btns = barSeen ? [...bar.querySelectorAll('button')].filter(seen).map(b => b.getAttribute('aria-label') || b.textContent.trim()) : [];
  const tEl = barSeen ? [...bar.querySelectorAll('.wt, .t, .aad-wsn, .aad-ptn')].find(seen) || [...bar.querySelectorAll('[data-agent-titlebar]')].find(seen) : null;
  const titles = [];
  if (tEl) titles.push({ where: 'bar', text: tEl.textContent.trim(), ...box(tEl), ...font(tEl) });
  let row = null, rowCtl = [], first = null, inner = null;
  if (kind === 'messenger') {
    const f = win.querySelector('iframe[src*="/messenger/"]'), fr = f.getBoundingClientRect(), d = f.contentDocument;
    inner = { twin: d.documentElement.hasAttribute('data-twin-chats'), human: d.documentElement.hasAttribute('data-human-chats') };
    const fseen = n => !!n && n.getClientRects().length > 0 && d.defaultView.getComputedStyle(n).display !== 'none' && d.defaultView.getComputedStyle(n).visibility !== 'hidden' && n.getBoundingClientRect().height > 0;
    for (const h of d.querySelectorAll('#unified-inbox h1, .u-pane-list h1')) if (fseen(h)) titles.push({ where: 'app', text: h.textContent.trim(), ...box(h, fr.left, fr.top), size: d.defaultView.getComputedStyle(h).fontSize, weight: d.defaultView.getComputedStyle(h).fontWeight });
    const r = [...d.querySelectorAll('.u-hc-row, .u-mc-row, #u-filters')].find(fseen);
    if (r) { row = box(r, fr.left, fr.top); rowCtl = [...r.querySelectorAll('button')].filter(fseen).map(b => ({ name: (b.getAttribute('aria-label') || b.textContent).trim(), ...box(b, fr.left, fr.top), size: d.defaultView.getComputedStyle(b).fontSize })); }
    const p = [...d.querySelectorAll('.u-list .u-person, .u-list > *')].find(fseen); if (p) first = box(p, fr.left, fr.top);
    const tab = [...d.querySelectorAll('.u-hc-row .u-seg-btn, #u-filters .u-seg-btn')].find(fseen);
    inner.tab = tab ? { h: Math.round(tab.getBoundingClientRect().height), size: d.defaultView.getComputedStyle(tab).fontSize, weight: d.defaultView.getComputedStyle(tab).fontWeight, radius: d.defaultView.getComputedStyle(tab).borderTopLeftRadius, bg: d.defaultView.getComputedStyle(tab).backgroundColor } : null;
  } else {
    const list = [...win.querySelectorAll('.ch-list')].find(seen);
    for (const h of list.querySelectorAll('.ch-twin-t, .ch-tbar-t')) if (seen(h)) titles.push({ where: 'list', text: h.textContent.trim(), ...box(h), ...font(h) });
    const r = [...list.querySelectorAll(':scope > .ch-aic, :scope > .ch-tbar, :scope > .ch-toptabs')].find(seen);
    if (r) { row = { ...box(r), aic: r.classList.contains('ch-aic') }; rowCtl = [...r.querySelectorAll('button')].filter(seen).map(b => ({ name: (b.getAttribute('aria-label') || b.textContent).trim(), ...box(b), size: getComputedStyle(b).fontSize })); }
    const p = [...list.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll .ch-sec-h')].find(seen); if (p) first = box(p);
    const tab = [...list.querySelectorAll('.ch-aic .ch-ttab')].find(seen);
    inner = { tab: tab ? { h: Math.round(tab.getBoundingClientRect().height), size: getComputedStyle(tab).fontSize, weight: getComputedStyle(tab).fontWeight, radius: getComputedStyle(tab).borderTopLeftRadius, bg: getComputedStyle(tab).backgroundColor } : null };
  }
  return { win: box(win), bar: barSeen ? box(bar) : null, btns, titles, row, rowCtl, first, inner, tweaks: document.documentElement.dataset.tweaks || '' };
}

async function run(browser, shell) {
  const phone = shell === 'phone', stem = `${SWITCH ? 'on' : 'off'}-${BASE}-${shell}${phone && PW !== 412 ? '-' + PW : ''}`;
  const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
  const human = { on: BASE !== 'plain' };
  const context = await browser.newContext({ viewport: phone ? { width: PW, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: 'dark',
    ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { 'wizard/desktop-chats': true, ...(BASE === 'plain' ? {} : { 'wizard/matched-chats': true, 'wizard/ai-chats': true }), ...(SWITCH ? { [ID]: true } : {}) };
    await context.addInitScript(({ phone, aiapps, mix, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      localStorage.setItem('wux.apps.v1', JSON.stringify(apps));
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': aiapps ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { phone, aiapps: shell === 'aiapps', mix, apps: [MESSENGER] });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p.startsWith('/contacts/')) return r.fulfill({ json: {} }); // another app's own read (Contacts), not this check's
      if (p.startsWith('/messenger/')) {
        const sub = p.slice('/messenger/'.length), ok = result => r.fulfill({ json: { ok: true, result } });
        if (sub === 'api/view/session') return ok({ authenticated: true, csrf_token: 'fixture' });
        if (sub === 'api/view/switches') {
          if (method === 'POST') { const b = q.postDataJSON() || {}; if (b.id === 'human-chats-header' && 'on' in b) human.on = !!b.on; }
          return r.fulfill({ json: { contract: 'wizard.app-switches/1', switches: [{ id: 'human-chats-header', name: 'Human chats header', description: '', on: human.on, default: false, issues: ['humanitylabs-org/wizard-messenger#514'], tried: false, vote: null }] } });
        }
        if (sub === 'api/status') return ok({ state: 'ready', account_configured: true });
        if (sub === 'api/identity') return ok({ identity: { account_id: '11'.repeat(32), npub: 'npub1qa', display_name: 'Owner' } });
        if (sub === 'api/connectors') return ok({ providers: ['whatsapp', 'signal', 'telegram'].map(n => ({ network: n, label: n, supported: true, state: 'connected' })) });
        if (sub === 'api/unified/people') return ok({ people: PEOPLE, seq: 5 });
        if (sub === 'api/unified/groups') return ok({ groups: [], seq: 5 });
        if (sub.startsWith('api/unified/updates')) { await nap(20000).catch(() => {}); return ok({ seq: 5 }).catch(() => {}); }
        if (sub.startsWith('api/')) return ok({});
        const file = path.join(mstatic, sub || 'index.html');
        if (!file.startsWith(path.resolve(mstatic)) || !fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
        return r.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
        if (/^\/wizard\/v1\/ui-preferences$/.test(p)) return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
        entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [MESSENGER] } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const s = THREADS[decodeURIComponent(m[1])]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } }); return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content], i) => ({ role, content, timestamp: s.at / 1000 - 60 + i })) } : { session: raw(decodeURIComponent(m[1]), s) } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
    await page.waitForFunction(() => (window.__wos || window.__wux) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(5600); // the shell's switch settle (an off is copied to the app only then)
    const shot = async name => { await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
    const frame = () => page.frames().find(f => f.url().startsWith(origin + '/messenger/'));
    // AI chats.
    if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
    await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().waitFor({ timeout: 20000 }); await nap(1200);
    const A = entry.ai = await page.evaluate(header, 'ai'); await shot('1-ai-chats');
    if (process.env.QA_THREADS) { await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).first().click(); await nap(1500); entry.aiThreadBar = await page.evaluate(() => [...document.querySelectorAll('.win .wbar')].filter(b => b.getClientRects().length && b.getBoundingClientRect().height > 0).map(b => b.textContent.trim().slice(0, 40) + ' | ' + [...b.querySelectorAll('button')].filter(x => x.getClientRects().length && getComputedStyle(x).display !== 'none').map(x => x.getAttribute('aria-label')).join(','))); await shot('1b-ai-thread'); await page.evaluate(() => __wos.onBack()); await nap(1200); }
    // Human chats.
    if (phone) await page.locator('text=Messenger').filter({ visible: true }).last().click();
    else await page.evaluate(() => { const r = WizCore.apps('desktop'); __wux.openApp(r.APP.messenger || r.APPS?.find?.(a => a.id === 'messenger')); });
    for (let i = 0; i < 60 && !frame(); i++) await nap(250);
    await frame().waitForSelector('.u-person', { timeout: 20000 }); await nap(1800);
    const H = entry.human = await page.evaluate(header, 'messenger'); await shot('2-human-chats');
    if (process.env.QA_THREADS) { await frame().locator('.u-person', { hasText: 'Ana Silva' }).first().click(); await nap(1500); await shot('2b-human-thread'); await page.evaluate(() => __wos.onBack()); await nap(1200); }
    if (!SWITCH) {
      assert.ok(!A.tweaks.split(' ').includes(ID), 'switch off');
      if (phone) assert.ok(A.btns.includes('Close window') && H.btns.includes('Close window'), 'off: both keep the window bar X ' + JSON.stringify({ A: A.btns, H: H.btns }));
      assert.equal(H.inner.twin, false, 'off: Messenger draws nothing twin');
    } else {
      const titles = x => x.titles.map(t => t.text);
      // 1. No X on either (the phone; the desktop's windows keep their window buttons).
      const xish = b => /^(Close|Hide)\b/.test(b) && !/sidebar/.test(b); // (AI apps' ◫ "Close sidebar" folds the sidebar: not an X)
      assert.ok(!A.btns.some(xish) && !H.btns.some(xish), '1. no X (nor Hide) ' + JSON.stringify({ A: A.btns, H: H.btns }));
      // 2. One title per screen, the same place, size and weight.
      assert.deepEqual(titles(A), ['AI chats'], '2. AI chats: one title ' + JSON.stringify(A.titles));
      assert.deepEqual(titles(H), ['Human chats'], '2. Human chats: one title, no "Messenger" over it ' + JSON.stringify(H.titles));
      const [ta, th] = [A.titles[0], H.titles[0]];
      // (where under its own bar: the desktop places the two windows side by side)
      assert.ok(Math.abs((ta.t - A.bar.t) - (th.t - H.bar.t)) <= 1 && Math.abs((ta.l - A.bar.l) - (th.l - H.bar.l)) <= 1 && ta.size === th.size && String(ta.weight) === String(th.weight), '2. both titles in the same place and style ' + JSON.stringify({ ta, th }));
      // 3. All the controls on one row under the title, the list right after it.
      for (const [n, x] of [['AI chats', A], ['Human chats', H]]) {
        assert.ok(x.row && x.rowCtl.length >= 4, `3. ${n}: a row of controls ` + JSON.stringify(x));
        assert.ok(x.rowCtl.every(c => c.t >= x.row.t - 1 && c.b <= x.row.b + 1 && c.r <= x.row.r + 1 && c.l >= x.row.l - 1), `3. ${n}: every control on the one row ` + JSON.stringify(x.rowCtl));
        for (let i = 1; i < x.rowCtl.length; i++) assert.ok(x.rowCtl[i].l >= x.rowCtl[i - 1].r - 1, `3. ${n}: no control hides another (every word whole) ` + JSON.stringify(x.rowCtl));
        assert.ok(x.first && x.first.t - x.row.b <= 16, `3. ${n}: the list starts right under the row ` + JSON.stringify({ row: x.row, first: x.first }));
      }
      // 4. Twins: the same row top and height, the same tab look.
      assert.ok(Math.abs((A.row.t - A.bar.t) - (H.row.t - H.bar.t)) <= 1 && Math.abs(A.row.h - H.row.h) <= 1, '4. the rows sit at the same height ' + JSON.stringify({ A: A.row, H: H.row }));
      // (a list 300 px or narrower, like the AI apps sidebar, tightens its tabs to 13 px so every word stays whole)
      const tight = x => x.row.r - x.row.l <= 300;
      assert.ok(A.inner.tab && H.inner.tab && A.inner.tab.h === H.inner.tab.h && (A.inner.tab.size === H.inner.tab.size || tight(A) !== tight(H)) && A.inner.tab.weight === H.inner.tab.weight, '4. the same tabs ' + JSON.stringify({ A: A.inner.tab, H: H.inner.tab }));
      assert.ok(Math.abs((A.first.t - A.bar.t) - (H.first.t - H.bar.t)) <= 2, '4. both lists start at the same height ' + JSON.stringify({ A: A.first, H: H.first }));
      // Off live: today's window bar and title come back.
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(2000);
      const F = entry.flipped = await page.evaluate(header, 'messenger'); await shot('3-human-chats-off');
      assert.ok(F.btns.some(b => /^(Close|Hide)\b/.test(b) && !/sidebar/.test(b)), 'flipped off: the X (Hide on AI apps) is back ' + JSON.stringify(F.btns));
      assert.equal(F.inner.twin, false, 'flipped off: Messenger is back to its own header');
      if (phone) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(1500); }
      const FA = entry.flippedAi = await page.evaluate(header, 'ai'); await shot('4-ai-chats-off');
      if (shell !== 'aiapps') assert.ok(FA.btns.some(b => /^Close\b/.test(b)), 'flipped off: AI chats has its X back ' + JSON.stringify(FA.btns));
      if (BASE === 'plain') assert.ok(!FA.row?.aic && !FA.titles.some(t => t.text === 'AI chats'), 'flipped off (nothing else on): today\'s Chats header and name are back ' + JSON.stringify(FA));
      // And on again, live: both twins come back without a reload.
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(2000);
      const NA = entry.againAi = await page.evaluate(header, 'ai');
      assert.ok(NA.row?.aic && titles(NA).join() === 'AI chats' && !NA.btns.some(b => /^(Close|Hide)\b/.test(b) && !/sidebar/.test(b)), 'on again: AI chats\' twin header is back at once ' + JSON.stringify(NA));
      if (phone) { await page.locator('text=Messenger').filter({ visible: true }).last().click(); await nap(1500); }
      const NH = entry.againHuman = await page.evaluate(header, 'messenger');
      assert.ok(NH.inner.twin && titles(NH).join() === 'Human chats', 'on again: Human chats\' twin header is back at once ' + JSON.stringify(NH));
    }
    entry.pass = true;
    assert.deepEqual(entry.errors, [], 'page errors');
    assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
  } catch (e) { entry.pass = false; entry.failure = e.stack; const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
}
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try { for (const s of SHELLS) await run(browser, s); } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SWITCH, base: BASE, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
