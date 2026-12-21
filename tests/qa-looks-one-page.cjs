'use strict';
// Looks on, Settings has one Look page (wizard-ux issue 3192, switch wizard/looks). Real phone (412 px, touch) and
// desktop shells (1440x900, and the narrow 900x800 that shows the phone's bar) on a synthetic origin; every write is
// refused. Checks with Looks on: no Display page in the list; Look = the Looks grid (Classic first) and Text size last,
// nothing else; Classic's card carries a row of colour dots (one per built-in colour, then Landscapes) and one tap on a
// dot wears that colour (and Classic); the desktop's layout switches are on Chats & app screens; deep links and Settings
// search for display/appearance items land on their new home. With Looks off: Appearance as before, no Display page.
// QA_CASES=phone,desktop,narrow,off  QA_OUT=<dir> saves shots  QA_WEB=<dir>/web serves another build  QA_REPORT=1 only
// reports (no asserts: for a before run on main).
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://looks-one-page.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const only = (process.env.QA_CASES || 'phone,desktop,narrow,off').split(','), reportOnly = !!process.env.QA_REPORT;
const check = (fn, ...a) => { if (!reportOnly) fn(...a); };
const type = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.jpg') ? 'image/jpeg' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const CASES = [
  { name: 'phone', shell: 'phone', w: 412, h: 892, looks: true },
  { name: 'desktop', shell: 'desktop', w: 1440, h: 900, looks: true },
  { name: 'narrow', shell: 'desktop', w: 900, h: 800, looks: true },
  { name: 'off', shell: 'desktop', w: 1440, h: 900, looks: false },
];
(async () => {
  const browser = await chromium.launch({ headless: true }); const report = [];
  try {
    for (const v of CASES.filter(c => only.includes(c.name))) {
      const phone = v.shell === 'phone';
      const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
      await ctx.routeWebSocket('**/*', ws => ws.close());
      const mix = { 'wizard/compact-settings': true, ...(v.looks ? { 'wizard/looks': true } : {}) };
      await ctx.addInitScript(({ shell, mix }) => { if (window !== window.top) return; if (sessionStorage.getItem('qa.boot')) return; sessionStorage.setItem('qa.boot', '1'); for (const [k, val] of Object.entries({ 'wos.shell': shell, 'wos.channel.v1': 'latest', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.desktop-view.v1': 'classic', 'wos.skin': 'nebula', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, val); }, { shell: v.shell, mix });
      const errors = [], writes = [], box = { skins: [{ id: 'work', name: 'Work look', base: 'tide', tweaks: {} }], active: null };
      await ctx.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url()), p = u.pathname, m = q.method();
        if (u.origin !== origin) return r.abort();
        if (p === '/wizard/v1/skins/active' && m === 'PUT') { box.active = JSON.parse(q.postData() || '{}').id || null; writes.push(m + ' ' + p); return r.fulfill({ json: { skins: box.skins, active: box.active } }); }
        if (!['GET', 'HEAD'].includes(m)) { writes.push(m + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused by test' } }); }
        if (p.startsWith('/wizard/v1/my-skin')) { if (u.searchParams.get('format') === 'json') return r.fulfill({ json: { exists: false } }); return r.fulfill({ contentType: 'text/css', body: '' }); }
        if (p === '/wizard/v1/skins') return r.fulfill({ json: { skins: box.skins, active: box.active } });
        if (p.startsWith('/wizard/v1/looks')) return r.fulfill({ json: { looks: [] } });
        if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: type(f), body: fs.readFileSync(f) }); return r.fulfill({ status: 404, body: '' }); }
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
        if (p.endsWith('/v1/setup')) return r.fulfill({ json: { first_run: false } });
        if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
        if (p.startsWith('/wizard/v1/pages/')) return r.fulfill({ status: 404, json: { error: 'file_not_found' } });
        return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
      });
      const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
      await pg.goto(origin + prefix + (phone ? '' : 'desktop.html'));
      await pg.waitForFunction(() => window.WosSettings && (window.__wos || window.__wux) && window.WosSkin);
      await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
      if (v.looks) await pg.waitForFunction(() => window.WosLooks?.on, null, { timeout: 15000 });
      await pg.waitForFunction(() => (window.WosExperience?.state.tweaks || []).some(t => t.setting === 'appearance'), null, { timeout: 15000 });
      const open = id => pg.evaluate(id => { (window.__wos?.openSettings || window.__wux?.openSettings)(id); }, id).then(() => pg.waitForTimeout(700));
      const visible = () => pg.evaluate(() => {
        const page = [...document.querySelectorAll('.st-page')].find(e => e.getClientRects().length);
        return { title: page?.querySelector('.st-page-head h3')?.textContent.trim() || '', sections: [...(page?.querySelectorAll('[data-settings-feature]') || [])].map(n => n.dataset.settingsFeature),
          list: [...document.querySelectorAll('.st-index [data-st-page]')].map(n => n.dataset.stPage), toggles: [...(page?.querySelectorAll('[data-tweak-toggle]') || [])].map(n => n.dataset.tweakToggle) };
      });
      const shot = async name => { if (out) await pg.screenshot({ path: path.join(out, `${v.name}-${name}.png`) }); };
      const r = { case: v.name };
      await open('appearance'); if (v.looks) await pg.waitForFunction(() => document.querySelectorAll('[data-look-pick]').length >= 1, null, { timeout: 15000 }).catch(() => {});
      await pg.waitForTimeout(500);
      r.look = await visible(); await shot('look');
      r.listHasDisplay = r.look.list.includes('display');
      if (!v.looks) {
        check(assert.equal, r.look.title, 'Appearance'); check(assert.ok, !r.listHasDisplay, 'no Display page with Looks off');
        check(assert.ok, r.look.sections.includes('look') && r.look.sections.includes('text-size') || r.look.sections.includes('look'), `Appearance as before ${r.look.sections}`);
        r.offChats = (await (open('chats').then(visible))).toggles;
        check(assert.ok, !r.offChats.includes('wizard/desktop-bottom-bar'), 'Looks off: the desktop switches stay on Appearance');
      } else {
        check(assert.equal, r.look.title, 'Look'); check(assert.ok, !r.listHasDisplay, `no Display page ${r.look.list}`);
        check(assert.deepEqual, r.look.sections, ['looks', 'text-size'], 'Look = the Looks grid, then Text size');
        r.dots = await pg.evaluate(() => [...document.querySelectorAll('.st-page [data-classic-colour]')].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.classicColour, label: n.textContent.trim(), pressed: n.getAttribute('aria-pressed'), w: Math.round(n.getBoundingClientRect().width) })));
        r.firstCard = await pg.evaluate(() => [...document.querySelectorAll('.st-page [data-look-pick]')].filter(n => n.getClientRects().length)[0]?.dataset.lookPick);
        check(assert.equal, r.firstCard, 'classic');
        check(assert.ok, r.dots.length >= 5 && r.dots.some(d => d.id === 'nebula' && d.pressed === 'true') && r.dots.some(d => /Landscapes/.test(d.label)), `Classic's colour dots ${JSON.stringify(r.dots)}`);
        // One tap on Grove wears it, Settings stays on Look.
        const dot = pg.locator('.st-page [data-classic-colour="grove"]:visible').first();
        if (await dot.count()) { if (phone) await dot.tap(); else await dot.click(); await pg.waitForTimeout(700); }
        r.afterTap = await pg.evaluate(() => ({ skin: window.WosSkin.current, look: window.WosLooks?.chosen?.id, pressed: document.querySelector('.st-page [data-classic-colour="grove"]')?.getAttribute('aria-pressed') }));
        r.afterTapPage = (await visible()).title;
        check(assert.equal, r.afterTap.skin, 'grove'); check(assert.equal, r.afterTap.pressed, 'true'); check(assert.equal, r.afterTapPage, 'Look');
        await shot('look-grove');
        // A Landscapes dot.
        const land = pg.locator('.st-page [data-classic-colour^="landscapes"]:visible').first();
        if (await land.count()) { if (phone) await land.tap(); else await land.click(); await pg.waitForTimeout(700); }
        r.afterLand = await pg.evaluate(() => window.WosSkin.current);
        check(assert.match, r.afterLand, /^landscapes/);
        // The owner's own skin is a dot too: one tap wears it.
        await pg.waitForFunction(() => (window.WosMySkin?.recipes || []).length === 1, null, { timeout: 10000 });
        await open('appearance'); await pg.waitForTimeout(400);
        const own = pg.locator('.st-page [data-classic-ownskin="work"]:visible').first();
        r.ownDot = await own.count();
        if (r.ownDot) { if (phone) await own.tap(); else await own.click(); await pg.waitForTimeout(900); }
        r.afterOwn = await pg.evaluate(() => ({ active: window.WosMySkin.active?.id || '', pressed: document.querySelector('.st-page [data-classic-ownskin="work"]')?.getAttribute('aria-pressed') }));
        check(assert.deepEqual, r.afterOwn, { active: 'work', pressed: 'true' }, 'own skin dot wears it');
        await shot('look-own');
        r.chats = await open('chats').then(visible); await shot('chats');
        for (const id of ['wizard/desktop-bottom-bar', 'wizard/two-sidebars', 'miguel/send-and-go', 'wizard/apprail-follows-split']) check(assert.ok, r.chats.toggles.includes(id), `${id} on Chats & app screens ${r.chats.toggles}`);
        r.links = {};
        for (const id of ['display', 'look', 'skin', 'window-glass', 'skin-frame', 'text-size', 'desktop-layout', 'send-and-go']) r.links[id] = (await open(id).then(visible)).title;
        for (const id of ['display', 'look', 'skin', 'window-glass', 'skin-frame', 'text-size']) check(assert.equal, r.links[id], 'Look', `deep link ${id}`);
        for (const id of ['desktop-layout', 'send-and-go']) check(assert.equal, r.links[id], 'Chats & app screens', `deep link ${id}`);
        // Settings search: the desktop switches show under Chats & app screens; "Nebula" finds Look.
        r.search = {};
        for (const q of ['Bottom app bar', 'Nebula', 'Text size', 'Display', 'Skin', 'Appearance', 'Background']) {
          await open('settings');
          const box = pg.locator('.st-index [data-st-search]:visible').first();
          if (!(await box.count())) { r.search[q] = 'no search box'; continue; }
          await box.fill(q); await pg.waitForTimeout(900);
          r.search[q] = await pg.evaluate(() => [...document.querySelectorAll('.st-index [data-st-page]')].filter(n => n.getClientRects().length).map(n => n.dataset.stPage));
          await box.fill(''); await pg.waitForTimeout(300);
        }
        check(assert.ok, r.search['Bottom app bar'].includes('chats') && !r.search['Bottom app bar'].includes('display'), `search Bottom app bar ${r.search['Bottom app bar']}`);
        check(assert.ok, r.search.Nebula.includes('appearance'), `search Nebula ${r.search.Nebula}`);
        check(assert.ok, r.search['Text size'].includes('appearance'), `search Text size ${r.search['Text size']}`);
        for (const q of ['Display', 'Skin', 'Appearance', 'Background']) check(assert.ok, r.search[q].includes('appearance'), `search ${q} finds Look ${r.search[q]}`);
      }
      r.writes = writes; r.errors = errors;
      check(assert.deepEqual, errors, [], 'no page errors');
      check(assert.ok, writes.every(w => /thread-seen|wizard-look\/look\.json|skins\/active/.test(w)), `only the picks were written ${writes}`);
      report.push(r); await ctx.close();
    }
  } finally { await browser.close(); console.log(JSON.stringify(report, null, 1)); }
})().catch(e => { console.error(e); process.exit(1); });
