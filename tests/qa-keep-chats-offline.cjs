'use strict';
// Keep chats on this device (wizard-ux issue 3132, switch wizard/keep-chats-offline, off by default), in a real browser
// on a disposable synthetic box (every write is refused). Runs the shell as served, phone 412 and desktop 1440/900:
//   off:  switch off, the page's requests, storage keys, IndexedDB names and caches are recorded; then the box goes away
//         (every /wizard/* read fails, as on a plane) and the page reloads: only chats this device happened to read open.
//   on:   switch on, Settings › Chats › "Keep chats on this device" turned on (Recent or All), wait for "Saved", the box
//         goes away, reload: every chat in the list opens with its messages and its picture; a chat not kept says so in
//         one line instead of grey bars. The storage line and the cap are checked too.
// QA_MODE=off|on|late, comma separated, or both (default: all three). QA_SHELLS=phone,desktop,narrow. QA_SKINS=nebula,obsidian-light (dark, light).
// Shots and report.json go to QA_OUT.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-keep-chats-offline.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://keep-chats-3132.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'keep-chats-offline-evidence');
// late: the switch is turned on after the page loaded (as Try new features does), then the setting.
const MODES = (process.env.QA_MODE || 'both') === 'both' ? ['off', 'on', 'late'] : process.env.QA_MODE.split(',');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const N = Number(process.env.QA_CHATS || 60), TWEAK = 'wizard/keep-chats-offline';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const now = Math.floor(Date.now() / 1000);
const IMG = 'a'.repeat(31) + '1';
// QA_PIC_MB=13: every chat carries a picture that size (the cap round: the oldest go, the panel stays under 200 MB).
const PIC_MB = Number(process.env.QA_PIC_MB || 0), picOf = i => i.toString(16).padStart(32, 'b');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sessions = Array.from({ length: N }, (_, i) => ({ id: 'qa-k' + i, title: `Kept chat ${i}`, source: 'webui', started_at: now - i * 3600 - 60, last_active: now - i * 3600, message_count: 2, preview: `Answer for chat ${i}` }));
const rowsOf = i => [
  { id: 1, role: 'user', content: `Question ${i}`, timestamp: now - i * 3600 - 60 },
  { id: 2, role: 'assistant', content: `Answer for chat ${i}` + (i === 0 && !PIC_MB ? `\n<helm_attachments>${JSON.stringify({ inline: true, items: [{ id: IMG, name: 'pic.png', mime: 'image/png', bytes: PNG.length }] })}</helm_attachments>` : '')
    + (PIC_MB ? `\n<helm_attachments>${JSON.stringify({ inline: true, items: [{ id: picOf(i), name: 'pic.png', mime: 'image/png', bytes: PIC_MB * 1e6 }] })}</helm_attachments>` : ''), timestamp: now - i * 3600 },
];
const report = { web, cases: [] };

async function boot(browser, { w, h, shell, skin, mode, keep }) {
  const phone = shell === 'phone';
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, serviceWorkers: 'allow', reducedMotion: 'reduce' });
  const state = { down: false, reqs: [], errors: [] };
  await context.routeWebSocket('**/*', x => x.close());
  await context.addInitScript(({ shell, skin, mode, tweak, keep }) => {
    if (window !== top) return;
    // The phone is on mobile data (issue 3186: James on 5G): saving must still reach Saved with no other toggle.
    if (shell === 'phone') { const link = Object.assign(new EventTarget(), { type: 'cellular', effectiveType: '4g', saveData: false }); Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => link }); }
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const base = { 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest' };
    if (shell !== 'phone') base['wos.desktop-view.v1'] = 'ai-apps';
    if (mode === 'on') base['wos.skin-tweaks.v1'] = JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [tweak]: true } });
    if (keep) base['wos.keep-chats.v1'] = JSON.stringify(keep);
    for (const [k, v] of Object.entries(base)) localStorage.setItem(k, v);
  }, { shell, skin, mode, tweak: TWEAK, keep: keep || null });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!p.startsWith(prefix)) state.reqs.push(method + ' ' + p + (p.includes('/messages') ? '' : u.search));
    if (state.down && (state.real || !p.startsWith(prefix))) return r.abort('internetdisconnected'); // really offline: the shell only from its worker
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (abs.startsWith(path.resolve(web) + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/attachments/' + IMG || (PIC_MB && /^\/wizard\/attachments\/b*[0-9a-f]+$/.test(p))) return r.fulfill({ contentType: 'image/png', body: PNG });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) {
      const i = sessions.findIndex(s => s.id === decodeURIComponent(m[1]));
      if (i < 0) return r.fulfill({ status: 404, json: { error: 'not_found' } });
      if (m[2]) return r.fulfill({ json: Number(u.searchParams.get('offset')) ? { data: [], pagination: { returned: 0 } } : { data: rowsOf(i), pagination: { returned: 2 } } });
      return r.fulfill({ json: { session: sessions[i] } });
    }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => state.errors.push(e.message));
  state.failed = []; page.on('requestfailed', q => { if (state.real) state.failed.push(new URL(q.url()).pathname); });
  const ready = async () => {
    if (phone) {
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections, null, { timeout: 45000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    } else {
      await page.waitForFunction(() => window.__wux && window.WosExperience && !window.WosExperience.state.busy && window.WizLive, null, { timeout: 45000 });
      await page.mouse.move(w / 2, h / 2);
    }
    await nap(800);
  };
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await ready();
  return { context, page, state, ready, phone };
}
const storage = page => page.evaluate(async () => ({
  local: Object.keys(localStorage).filter(k => k !== 'qaBoot').sort(),
  idb: (await indexedDB.databases?.() || []).map(d => d.name).sort(),
  caches: (await caches.keys()).sort(),
}));
const openChat = (page, phone, sid) => page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, sid]);
const threadText = page => page.evaluate(() => [...document.querySelectorAll('[data-chats]')].filter(n => n.getClientRects().length).map(n => n.innerText).join('\n'));
async function chatShows(page, phone, i) {
  await openChat(page, phone, 'qa-k' + i);
  for (let t = 0; t < 30; t++) {
    const txt = await threadText(page);
    if (txt.includes(`Answer for chat ${i}`)) return { i, shown: true };
    if (/No saved copy on this device/i.test(txt)) return { i, shown: false, line: true };
    await nap(100);
  }
  const txt = await threadText(page);
  return { i, shown: false, line: false, skeleton: await page.evaluate(() => !!document.querySelector('[data-chats] .ch-skel, [data-chats] .skel, [data-chats] [class*="skel"]')), text: txt.slice(-200) };
}
async function openKeepSetting(page, phone) {
  await page.evaluate(phone => phone ? __wos.openSettings('keep-chats') : __wux.openSettings('keep-chats'), phone);
  await page.waitForSelector('[data-keep-chats]', { timeout: 15000 });
  await nap(400);
}
async function run() {
  const browser = await chromium.launch();
  const sizes = { phone: [412, 915], desktop: [1440, 900], narrow: [900, 800] };
  try {
    for (const mode of MODES) for (const shell of SHELLS) for (const skin of (shell === 'phone' ? SKINS : SKINS.slice(0, 1))) {
      const [w, h] = sizes[shell], tag = `${mode}-${shell}-${skin}`, c = { tag };
      const b = await boot(browser, { w, h, shell, skin, mode });
      const { page, state, phone } = b;
      if (mode === 'late') await page.evaluate(t => window.WosExperience.toggle(t), TWEAK);
      await nap(2500);
      // The box goes away; for the All round the whole browser goes offline too (context.setOffline, the shell from its worker).
      const offlineRound = async (name, step, real) => {
        if (real) c.shellCache = await page.evaluate(async () => { const k = await (await caches.open('wos-shell-v1')).keys(); const have = new Set(k.map(r => r.url)); return { n: k.length, page: k.some(r => /desktop\.html$|index\.html$|wizard-os-home\/$/.test(r.url)), ctl: !!navigator.serviceWorker.controller, scriptsMissing: [...document.scripts].filter(x => x.src && !have.has(x.src)).length }; });
        if (real) assert.equal(c.shellCache.page, true, tag + ': the shell worker holds this page before it goes offline');
        if (real) assert.equal(c.shellCache.scriptsMissing, 0, tag + ': and every script it loaded');
        state.down = true;
        if (real) { state.real = true; await b.context.setOffline(true); }
        state.failed = [];
        await page.reload();
        await b.ready().catch(async e => { console.log(tag, name, 'did not start offline:', JSON.stringify({ shell: c.shellCache, failed: state.failed.filter(x => x.startsWith(prefix)), probe: await page.evaluate(() => ({ wos: !!window.__wos, welcome: !!window.WosWelcome?.active, tweaks: window.WosExperience?.state.tweaks.length, busy: window.WosExperience?.state.busy, sections: !!window.WizCore?.phoneSections, shell: document.documentElement.dataset.shell })).catch(e => String(e)), nFailed: state.failed.length, text: (await page.evaluate(() => document.body.innerText).catch(() => '')).slice(0, 300) })); throw e; });
        await nap(1200);
        if (real) c.shellFailed = [...new Set(state.failed.filter(x => x.startsWith(prefix) && /\.(m?js|css)$|\/[^/]+\/.*\.json$/.test(x)))].slice(0, 10);
        const res = [];
        for (let i = 0; i < N; i += step) res.push(await chatShows(page, phone, i));
        c[name] = { opened: res.filter(r => r.shown).map(r => r.i), line: res.filter(r => r.line).map(r => r.i), neither: res.filter(r => !r.shown && !r.line).slice(0, 3) };
        await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
      };
      const pick = async (sel, label) => {
        await openKeepSetting(page, phone);
        await page.click(sel);
        await page.waitForFunction(() => /Saved/.test(document.querySelector('[data-keep-chats]')?.innerText || ''), null, { timeout: 90000 })
          .catch(async e => { console.log(tag, label, 'never Saved:', JSON.stringify(await page.evaluate(async () => { const c = await caches.open('wos-shell-v1'), have = new Set((await c.keys()).map(r => r.url)); const need = performance.getEntriesByType('resource').map(x => x.name).filter(n => /\/wizard-os-home\/.*\.(m?js|css|json)$/.test(n.split('?')[0])); return { page: [...have].filter(u => /html$/.test(u)), missing: [...new Set(need)].filter(n => !have.has(n)).slice(0, 15), text: document.querySelector('[data-keep-chats]')?.innerText.slice(0, 200) }; }))); throw e; });
        await nap(300);
        c[label] = await page.evaluate(() => document.querySelector('[data-keep-chats]').innerText.split('\n').slice(0, 3).join(' | '));
        await page.screenshot({ path: path.join(out, `${tag}-${label}.png`) });
        return page.evaluate(n => Array.from({ length: n }, (_, i) => !!window.WizLive.savedMessages('qa-k' + i)).filter(Boolean).length, N);
      };
      if (PIC_MB && mode !== 'off') {
        // the cap round: the preload has read the newest chats with the setting off; then All
        await pick('[data-keep-chats-on]', 'savedRecent'); c.keptCap = await pick('[data-keep-chats-scope="all"]', 'savedAll');
        c.keptIds = await page.evaluate(n => Array.from({ length: n }, (_, i) => i).filter(i => !!window.WizLive.savedMessages('qa-k' + i)), N);
        c.capMB = Number((/About (\d+) MB/.exec(c.savedAll) || [])[1] || 0);
        report.cases.push(c); console.log(JSON.stringify(c)); await b.context.close();
        assert.deepEqual(c.keptIds, Array.from({ length: Math.floor(200 / PIC_MB) }, (_, i) => i), tag + ': the newest that fit under 200 MB stay');
        assert.ok(c.capMB > 0 && c.capMB <= 200, tag + ': the panel says under the cap: ' + c.savedAll);
        continue;
      }
      if (mode !== 'off') {
        // switch on, setting off: same as today (the 12 Ready chats the preload reads, nothing more)
        c.settingOffReads = new Set(state.reqs.filter(r => r.includes('/messages'))).size;
        await openKeepSetting(page, phone);
        await page.screenshot({ path: path.join(out, `${tag}-setting-off.png`) });
        c.panel = await page.evaluate(() => { const g = document.querySelector('[data-keep-chats]'); let n = g, bg = ''; while (n && n !== document.documentElement) { const v = getComputedStyle(n).backgroundColor; if (v && !/rgba\(0, 0, 0, 0\)|transparent/.test(v)) { bg = v; break; } n = n.parentElement; } return { text: g.innerText, bg, color: getComputedStyle(g.querySelector('b')).color }; });
        if (shell === 'phone') {
          c.keptRecent = await pick('[data-keep-chats-on]', 'savedRecent');
          c.link = await page.evaluate(() => navigator.connection?.type);
          c.wifiRow = await page.evaluate(() => { const r = document.querySelector('[data-keep-chats-wifi]'); return r ? { text: r.innerText.replace(/\s+/g, ' ').trim(), on: r.getAttribute('aria-checked') } : null; });
          c.picture = await page.evaluate(async id => !!(await (await caches.open('wos-chat-keep-v1')).match('/wizard/attachments/' + id)), IMG);
          // A fresh browser goes really offline right after its first visit and Saved (the tester's case): the shell
          // must start from its worker alone, with every script it needs.
          await offlineRound('offlineRecent', 1, process.env.QA_REAL_OFFLINE !== '0');
          state.down = false; state.real = false; await b.context.setOffline(false); await page.reload(); await b.ready(); await nap(1500);
          c.keptAll = await pick('[data-keep-chats-scope="all"]', 'savedAll');
        } else c.keptAll = await pick('[data-keep-chats-on]', 'savedAll') && await pick('[data-keep-chats-scope="all"]', 'savedAll');
        // keyboard: Tab reaches both choices, Enter picks one, and the focus stays on it
        await page.focus('[data-keep-chats-scope="all"]'); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter'); await nap(400);
        const kb1 = await page.evaluate(() => ({ checked: document.querySelector('[data-keep-chats-scope][aria-checked="true"]')?.dataset.keepChatsScope, focus: document.activeElement?.dataset?.keepChatsScope }));
        await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await nap(400);
        const kb2 = await page.evaluate(() => ({ checked: document.querySelector('[data-keep-chats-scope][aria-checked="true"]')?.dataset.keepChatsScope, focus: document.activeElement?.dataset?.keepChatsScope }));
        c.keyboard = [kb1, kb2];
        await page.waitForFunction(() => /Saved/.test(document.querySelector('[data-keep-chats]')?.innerText || ''), null, { timeout: 30000 })
          .catch(async e => { console.log('panel', await page.evaluate(() => JSON.stringify([WizLive.keepChats.status(), localStorage.getItem('wos.keep-chats.v1'), WizLive.ok, WizLive.cached, document.activeElement?.outerHTML?.slice(0,200)])), JSON.stringify(c.keyboard)); throw e; });
        await offlineRound('offlineAll', 1, process.env.QA_REAL_OFFLINE !== '0');
        await openChat(page, phone, 'qa-k0'); await nap(1500);
        c.pictureOffline = await page.evaluate(() => { const im = [...document.querySelectorAll('[data-chats] img')].find(x => /attachments/.test(x.src) || x.dataset.keptCopy); return im ? { ok: im.complete && im.naturalWidth > 0 } : null; });
        await page.screenshot({ path: path.join(out, `${tag}-picture-offline.png`) });
      } else {
        c.reqs = [...new Set(state.reqs)].sort();
        c.storage = await storage(page);
        await page.evaluate(phone => phone ? __wos.openSettings('chats') : __wux.openSettings('chats'), phone); await nap(1200);
        c.panel = await page.evaluate(() => !!document.querySelector('[data-keep-chats]'));
        await page.screenshot({ path: path.join(out, `${tag}-settings.png`) });
        await page.keyboard.press('Escape').catch(() => {});
        await offlineRound('offline', 10);
      }
      c.errors = state.errors.slice(0, 5);
      report.cases.push(c); console.log(JSON.stringify(c).slice(0, 1500));
      await b.context.close();
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  for (const c of report.cases) {
    if (c.tag.startsWith('off-')) assert.equal(c.panel, false, c.tag + ': switch off, no new UI');
    if (c.tag.startsWith('off-')) continue;
    if (c.keptCap !== undefined) continue; // the cap round, checked above
    assert.ok(c.settingOffReads <= 16, c.tag + ': switch on, setting off reads like today');
    assert.match(c.panel.text, /Keep chats on this device/, c.tag);
    assert.ok(c.panel.bg, c.tag + ': panel is opaque');
    if (/^(on|late)-phone/.test(c.tag)) {
      assert.equal(c.keptRecent, 50, c.tag + ': Recent keeps the last 50');
      assert.equal(c.link, 'cellular', c.tag + ': on mobile data');
      assert.deepEqual(c.wifiRow, { text: 'Wi-Fi only Off, saves on mobile data too.', on: 'false' }, c.tag + ': Wi-Fi only is the opt-out, off');
      assert.equal(c.picture, true, c.tag + ': the picture is kept');
      assert.deepEqual(c.offlineRecent.opened, Array.from({ length: 50 }, (_, i) => i), c.tag + ': the 50 kept chats open offline');
      assert.deepEqual(c.offlineRecent.line, Array.from({ length: N - 50 }, (_, i) => 50 + i), c.tag + ': the others say so in one line');
    }
    assert.equal(c.keptAll, N, c.tag + ': All keeps every chat');
    assert.deepEqual(c.keyboard, [{ checked: 'recent', focus: 'recent' }, { checked: 'all', focus: 'all' }], c.tag + ': Tab and Enter pick Recent / All');
    assert.equal(c.offlineAll.opened.length, N, c.tag + ': every chat opens offline');
    assert.deepEqual(c.pictureOffline, { ok: true }, c.tag + ': its picture shows offline');
  }
  console.log('PASS', report.cases.map(c => c.tag).join(' '));
}
run().catch(e => { console.error(e); process.exit(1); });
