'use strict';
// wizard-ux issue 2492 in a real browser, disposable synthetic box only: a scheduled-job notification whose body has a
// `MEDIA:/abs/path.png` line (the cron job's picture) showed that line as raw text in Chats. It must show the picture
// as a tappable thumbnail (served by the Notifications app's /notifications/media/<absolute path> route) that opens in
// the shell's picture viewer, in the plain notification view and in the quiet stack / alert cards; a missing picture
// or a non-image MEDIA line shows "Picture unavailable"; the list row's one-line preview never shows a MEDIA line.
// Phone 412x915 and Classic desktop 1440x960.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-notification-media.cjs   (QA_WEB=<web> for another build;
// QA_EXPECT=broken asserts the bug instead, for the baseline on main)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://notification-media-2492.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'notification-media-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
const QUIET = process.env.QA_QUIET === '1'; // the quiet stack (alert cards on) instead of the plain view
fs.mkdirSync(out, { recursive: true });
const PNG = fs.readFileSync(path.join(repo, 'icon.png'));
const sec = Math.floor(Date.now() / 1000), nap = ms => new Promise(r => setTimeout(r, ms));
const PIC = '/home/owner/.hermes/cache/images/ai-events-week-2026-12-07.png';
const notesFresh = () => [
  { id: 'qa-pic', title: 'Thailand AI events — Sunday weekly', message: `**Thailand AI events this week**\n\nThree meetups in Bangkok, one in Chiang Mai.\n\nMEDIA:${PIC}\n\nFull list in the calendar.`, time: sec - 5 * 60, source: 'cron', priority: 3, read: false, archived: false },
  { id: 'qa-gone', title: 'Old chart', message: 'Last week\'s chart:\nMEDIA:/home/owner/.hermes/cache/images/deleted.png\nMEDIA:/home/owner/report.pdf', time: sec - 50 * 60, source: 'cron', priority: 3, read: !QUIET, archived: false },
];
const report = { origin, web, expect: BROKEN ? 'broken' : 'fixed', quiet: QUIET, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}${QUIET ? '-quiet' : ''}`;
      const entry = { stem, errors: [], refused: [], media: [] }; report.cases.push(entry);
      const NOTES = notesFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(QUIET ? { 'wizard/alert-cards': true } : {}) };
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/notifications/api/mark') return r.fulfill({ json: { ok: true } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          // The Notifications app's picture route: only the one picture exists (like the real allowlisted route).
          if (p.startsWith('/notifications/media/')) { entry.media.push(p); return decodeURIComponent(p.slice('/notifications/media'.length)) === PIC ? r.fulfill({ body: PNG, contentType: 'image/png' }) : r.fulfill({ status: 404, json: { error: 'not found' } }); }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES.filter(n => !n.archived) } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.filter(n => !n.archived && !n.read).length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(web + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 2, null, { timeout: 15000 }).catch(() => {});
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis('.ch-list [data-chnotif="qa-pic"]').waitFor({ timeout: 15000 });
        await nap(500);
        // 3. The list row's one-line preview: no MEDIA line.
        entry.listText = await page.evaluate(() => [...document.querySelectorAll('.ch-list')].filter(n => n.getClientRects().length).map(n => n.innerText).join('\n'));
        await shot('list');
        // 1. Open the notification: the picture in place, no raw path.
        await vis('.ch-list [data-chnotif="qa-pic"]').click();
        await vis('.ch-notif .bub, .ch-acard.is-open .bub').waitFor({ timeout: 15000 });
        await nap(800);
        const bubble = () => page.evaluate(() => {
          const b = [...document.querySelectorAll('.ch-acard.is-open .bub, .ch-notif.is-open .bub, .ch-notif .bub')].find(n => n.getClientRects().length);
          if (!b) return null;
          const img = b.querySelector('img');
          return { text: b.innerText, img: img ? { src: img.getAttribute('src'), w: img.naturalWidth, shownW: Math.round(img.getBoundingClientRect().width), shownH: Math.round(img.getBoundingClientRect().height) } : null, unavailable: [...b.querySelectorAll('.nmedia-x')].map(n => n.textContent.trim()) };
        });
        entry.open = await bubble();
        await shot('open');
        if (!BROKEN && entry.open?.img) {
          await vis('.ch-acard.is-open .bub [data-nmedia], .ch-notif .bub [data-nmedia]').click();
          await nap(600);
          entry.viewer = await page.evaluate(() => { const v = document.querySelector('.mv:not([hidden]), .mviewer:not([hidden]), [class*="mv-"][role="dialog"]:not([hidden])'); const i = document.querySelector('.mv-stage img'); return { open: !!(i && i.getClientRects().length), src: i?.getAttribute('src') || '' }; });
          await shot('viewer');
          await page.keyboard.press('Escape'); await nap(400);
        }
        // 2. The missing picture and the non-image MEDIA line.
        // Both come from the same place, so the second is in the "More from" list (or the quiet stack) under the first.
        entry.moreText = await page.evaluate(() => [...document.querySelectorAll('[data-chnotif-go]')].filter(n => n.getClientRects().length).map(n => n.innerText).join('\n'));
        await vis('[data-chnotif-go="qa-gone"]').click();
        await nap(1200);
        entry.gone = await bubble();
        await shot('gone');
        if (BROKEN) {
          assert.match(entry.open.text, /MEDIA:\//, 'baseline: the raw MEDIA path shows');
          assert.equal(entry.open.img, null, 'baseline: no picture');
        } else {
          assert.doesNotMatch(entry.listText, /MEDIA:/, 'the list preview has no MEDIA line');
          assert.doesNotMatch(entry.moreText, /MEDIA:/, 'the More from / stack previews have no MEDIA line');
          assert.ok(entry.open, 'the notification opened');
          assert.doesNotMatch(entry.open.text, /MEDIA:/, 'no raw MEDIA path in the opened notification');
          assert.ok(entry.open.img, 'the picture is in the notification');
          assert.equal(entry.open.img.src, '/notifications/media' + PIC.split('/').map(encodeURIComponent).join('/'));
          assert.ok(entry.open.img.w > 0 && entry.open.img.shownW > 40 && entry.open.img.shownH > 40, 'the picture loaded and is shown at thumbnail size');
          assert.match(entry.open.text, /Three meetups/); assert.match(entry.open.text, /Full list in the calendar/);
          assert.ok(entry.viewer?.open, 'tapping the thumbnail opens the picture viewer');
          assert.ok(entry.gone, 'the second notification opened');
          assert.doesNotMatch(entry.gone.text, /MEDIA:/, 'no raw MEDIA path for a missing picture');
          assert.equal(entry.gone.img, null, 'a missing picture leaves no broken image');
          assert.deepEqual(entry.gone.unavailable, ['Picture unavailable', 'Picture unavailable'], 'missing picture and non-image line each say so');
          assert.deepEqual(entry.errors, []);
        }
        entry.pass = true;
      } finally { await context.close(); }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, open: c.open, gone: c.gone, viewer: c.viewer, errors: c.errors })), null, 1));
})().catch(e => { console.error(e); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); process.exit(1); });
