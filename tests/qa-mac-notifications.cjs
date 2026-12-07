'use strict';
// Notifications like a Mac (wizard-ux#2528, switch wizard/mac-style-notifications): in the real shell, on a desktop
// (1280 px, inside a stubbed Wizard for Mac window) and on a phone (390 px), with the switch off and on.
//   On: the update banners (#dvWeb, #dvOsu, #dvUpdate, the Home pop-up .osu-pop) and Wizard for Mac's update bar are
//   cards in one stack, top right on the desktop (clear of the window buttons) and full width at the top on a phone;
//   no text is clipped; their buttons still reach their own handlers; the Mac card's buttons call updates.action /
//   updates.later and its × updates.dismiss; the quick toast is a pill top right (desktop) / a banner from the top.
//   Off: nothing docks, no updates.notices call, the toast sits where it does on main.
// Real Chromium, synthetic data, every write refused. QA_OUT=<dir> saves screenshots. QA_WEB=<web dir> runs another
// tree (baseline: git archive origin/main web | tar -x -C <dir>; with QA_EXPECT=broken it proves main has none of it).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://mac-notifications.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const ID = 'wizard/mac-style-notifications';
const nap = ms => new Promise(r => setTimeout(r, ms));
const PW = +process.env.QA_PHONE_W || 390;   // phone width (412 for the show-and-tell shots)
const NOTICE = { text: 'Update 0.8.51 available — ready to restart', state: 'ready', button: 'Update and restart', buttonEnabled: true, later: true, laterEnabled: true };

// The shell's own update code makes every notice, the way it does on a box: the App Manager's `_updates` says WizardOS
// 0.3.669 is ready (by_host on the Mac desktop: Wizard for Mac's #dvOsu; otherwise the Home pop-up .osu-pop), then
// ux-version.txt changes (a new Wizard build: #dvWeb, or the Home pop-up carries it), and on a phone the Android app
// reports its own update (#dvUpdate). Plus one WosNotify card of a plain kind.
const ST = mac => ({ mode: 'ask', chosen: true, channel: 'stable', installed: '0.3.668', latest: '0.3.669', stable: '0.3.669', update_available: true,
  unpinned: false, checked: true, installing: false, interrupted: false, ...(mac ? { by_host: true } : {}) });
// In-page: what notices show (their own code's elements), where they are, and whether any text is cut off.
function notices() {
  const vis = el => el.isConnected && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
  return [...document.querySelectorAll('.dv-update, .osu-pop')].filter(vis).map(el => ({ id: el.id || el.className.split(' ')[0],
    text: (el.querySelector('.dv-um, .osu-pop-tx b')?.textContent || '').trim(), docked: el.parentElement === document.querySelector('.wz-notify') }));
}
// In-page: where everything is and whether any text is cut off.
function measure() {
  const r = el => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width) }; };
  const stack = document.querySelector('.wz-notify');
  const cards = stack ? [...stack.children].filter(c => getComputedStyle(c).display !== 'none') : [];
  const clipped = [];
  for (const c of cards) for (const t of c.querySelectorAll('.dv-um, .osu-pop-tx b, .osu-pop-tx span, .wz-nx-body, .wz-nx-top b, button')) {
    if (getComputedStyle(t).display === 'none' || !t.textContent.trim()) continue;
    if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).overflow !== 'visible') clipped.push(t.textContent.trim().slice(0, 30));
    const cb = c.getBoundingClientRect(), tb = t.getBoundingClientRect();
    if (!t.matches('[aria-label="Dismiss"], .osu-pop-x, .wz-nx-x') && (tb.right > cb.right + 1 || tb.left < cb.left - 1)) clipped.push('outside card: ' + t.textContent.trim().slice(0, 30));
  }
  return { tweaks: document.documentElement.dataset.tweaks || '', stack: stack ? r(stack) : null, cards: cards.map(c => ({ id: c.id || c.className, ...r(c) })),
    clipped, calls: window.__qaCalls || [] };
}

(async () => {
  const browser = await chromium.launch(), report = [], offSeen = {};
  try {
    for (const shell of ['desktop', 'phone']) for (const on of [false, true]) {
      const desk = shell === 'desktop', build = { v: 'aaaaaaa1' };
      const context = await browser.newContext(desk ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }
        : { viewport: { width: PW, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', s => s.close());
        await context.addInitScript(({ desk, on, ID, NOTICE }) => {
          if (window !== top) return;
          if (desk) {
            // Wizard for Mac: the bridge answers updates.notices with a status that carries the bar's notice.
            window.__qaCalls = [];
            window.webkit = { messageHandlers: { wizardNative: { postMessage(m) {
              window.__qaCalls.push(m.method + (m.params && 'on' in m.params ? ':' + m.params.on : ''));
              const result = /^updates\.(notices|action)$/.test(m.method) ? { installed: '0.8.50', notice: NOTICE } : null;
              setTimeout(() => window.wizardNativeReply?.({ id: m.id, result }), 30);
            } } } };
            const set = () => { const s = document.documentElement.style; s.setProperty('--wz-titlebar-left', '80px'); s.setProperty('--wz-titlebar-top', '28px'); };
            if (document.documentElement) set(); else document.addEventListener('readystatechange', set, { once: true });
          }
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          const mix = { 'wizard/desktop-chats': true }; if (on) mix[ID] = true;
          for (const [k, v] of Object.entries({ 'wos.shell': desk ? 'desktop' : 'phone', 'wux.shell': desk ? 'desktop' : 'phone', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true',
            'wos.tour.v1': 'true', 'wos.tour': 'done', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { desk, on, ID, NOTICE });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p === prefix + 'store-install/_updates') return r.fulfill({ json: ST(desk) });
          if (p === prefix + 'ux-version.txt') return r.fulfill({ body: build.v, contentType: 'text/plain' });
          if (p === prefix + 'ux-changes.json') return r.fulfill({ json: { changes: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + prefix + (desk ? 'desktop.html' : 'index.html'));
        await page.waitForFunction(desk ? () => window.__wux && !window.WosWelcome?.active : () => window.__wos && window.WosSkin, null, { timeout: 30000 });
        if (on && !BROKEN) await page.waitForFunction(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID, { timeout: 20000 }).catch(async e => { console.error('tweaks:', await page.evaluate(() => document.documentElement.dataset.tweaks), errors, [...document.querySelectorAll ? [] : []]); throw e; });
        await nap(1200);
        await page.evaluate(() => document.querySelectorAll('.wl-overlay, .tour').forEach(e => e.remove()));
        // the shell's own update code, as on a box (see ST above)
        await page.evaluate(() => window.WizWebUpdate?.check?.(true)); await page.evaluate(() => window.WosUpdates?.load?.(true)); await nap(1500);
        build.v = 'bbbbbbb2'; await page.evaluate(() => window.WizWebUpdate?.check?.(true)); await nap(1200);
        if (!desk) await page.evaluate(() => window.WosDevice?.event?.('update', { state: 'available', version: '1.4.0', versionCode: 140 }));
        await page.evaluate(() => window.WosNotify?.show({ id: 'qa-importer', icon: '✓', title: 'Importer', body: 'Brought in 162 chats and 85 skills from Hermes.' }));
        await nap(1200);
        const seen = await page.evaluate(notices), m = await page.evaluate(measure);
        const c = { shell, on, seen, ...m }; report.push(c);
        if (out) { fs.mkdirSync(out, { recursive: true }); await page.screenshot({ path: path.join(out, `${shell}-${on ? 'on' : 'off'}.png`) }); }
        const texts = seen.map(n => n.text);
        assert.equal(new Set(texts).size, texts.length, `${shell} ${on ? 'on' : 'off'}: no notice shows twice ${JSON.stringify(seen)}`);
        if (!on) {
          offSeen[shell] = seen.map(n => `${n.id}:${n.text}`).sort();
          assert.ok(seen.length >= 2, `${shell} off: the update code made its notices ${JSON.stringify(seen)}`);
        }
        if (on && !BROKEN) {
          // no change in behaviour: the same notices as with the switch off, each one now a card in the stack
          assert.deepEqual(seen.map(n => `${n.id}:${n.text}`).sort(), offSeen[shell], `${shell}: the same notices as with the switch off`);
          assert.ok(seen.every(n => n.docked), `${shell}: every notice is in the stack ${JSON.stringify(seen)}`);
          assert.deepEqual(m.clipped, [], `${shell}: no clipped text ${JSON.stringify(m.clipped)}`);
          const H = desk ? 800 : 844;
          for (const k of m.cards) assert.ok(k.t >= 0 && k.b <= H, `${shell}: ${k.id} fully on screen ${JSON.stringify(k)}`);
          for (let i = 1; i < m.cards.length; i++) assert.ok(m.cards[i].t >= m.cards[i - 1].b, `${shell}: ${m.cards[i].id} does not overlap ${m.cards[i - 1].id}`);
          if (desk) {
            assert.ok(m.stack.r >= 1265 && m.stack.r <= 1275 && m.stack.t <= 14 && m.stack.w <= 340, `desktop: top right, 340 wide ${JSON.stringify(m.stack)}`);
            for (const k of m.cards) assert.ok(k.l > 80 || k.t > 28, `desktop: ${k.id} clear of the window buttons`);
            assert.ok(m.calls.includes('updates.notices:true'), 'Mac: the page claims the bar');
            const mac = await page.evaluate(() => { const n = document.querySelector('.wz-nx[data-id="wizard-for-mac"]'); return n && { title: n.querySelector('.wz-nx-top b').textContent, body: n.querySelector('.wz-nx-body').textContent, buttons: [...n.querySelectorAll('.wz-nx-acts button')].map(b => b.textContent) }; });
            assert.deepEqual(mac, { title: 'Wizard for Mac', body: NOTICE.text, buttons: ['Later', 'Update and restart'] });
            await page.click('.wz-nx[data-id="wizard-for-mac"] .wz-nx-acts button.p'); await nap(200);
            await page.hover('.wz-nx[data-id="wizard-for-mac"]'); await page.click('.wz-nx[data-id="wizard-for-mac"] .wz-nx-x'); await nap(400);
            const calls = await page.evaluate(() => window.__qaCalls);
            assert.ok(calls.includes('updates.action') && calls.includes('updates.dismiss'), `Mac buttons: ${calls}`);
            assert.equal(await page.evaluate(() => !!document.querySelector('.wz-nx[data-id="wizard-for-mac"]')), false, '× closes the card');
            // the banners' own buttons reach their own code: #dvOsu's Later puts it away
            await page.hover('#dvOsu'); await page.click('#dvOsu button.later'); await nap(500);
          } else {
            assert.ok(m.stack.l === 8 && m.stack.r === PW - 8, `phone: full width ${JSON.stringify(m.stack)}`);
            assert.ok(m.stack.t < 80, 'phone: at the top');
            // the banners' own buttons reach their own code: the Home pop-up's × and the app update's × put them away
            for (const sel of ['.osu-pop .osu-pop-x', '#dvUpdate [data-upd="later"]']) if (await page.$(sel)) { await page.click(sel); await nap(500); }
          }
          const left = await page.evaluate(notices);
          assert.deepEqual(left.map(n => n.id).filter(id => id !== 'dvWeb'), [], `${shell}: each × / Later reached its own code ${JSON.stringify(left)}`);
          // the quick toast: a pill top right (desktop) or a banner from the top (phone)
          await page.evaluate(() => { const s = document.querySelector('.wz-notify'); s.querySelectorAll('.wz-nx-dock').forEach(e => e.hidden = true); window.WosNotify.clear(); });
          await nap(400);
          await page.evaluate(desk => { const t = document.getElementById('toast'); t.textContent = 'Copied'; t.classList.add(desk ? 'on' : 'show'); }, desk); await nap(500);
          const t = await page.evaluate(() => { const b = document.getElementById('toast').getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top) }; });
          if (desk) assert.ok(t.r >= 1265 && t.r <= 1275 && t.t <= 14, `desktop toast top right ${JSON.stringify(t)}`);
          else assert.ok(t.l === 8 && t.r === PW - 8 && t.t < 80, `phone toast banner ${JSON.stringify(t)}`);
          c.toast = t;
          if (out) await page.screenshot({ path: path.join(out, `${shell}-on-toast.png`) });
        } else {
          assert.ok(seen.every(n => !n.docked), `${shell} off: nothing docks ${JSON.stringify(seen)}`);
          assert.ok(!m.calls.includes('updates.notices:true'), 'off: the Mac app keeps its bar');
          await page.evaluate(desk => { const t = document.getElementById('toast'); t.textContent = 'Copied'; t.classList.add(desk ? 'on' : 'show'); }, desk); await nap(500);
          const t = await page.evaluate(() => { const b = document.getElementById('toast').getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), mid: Math.round((b.left + b.right) / 2) }; });
          assert.ok(Math.abs(t.mid - (desk ? 640 : PW / 2)) <= 2, `off: the toast stays centred ${JSON.stringify(t)}`);
          c.toast = t;
        }
        assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
      } finally { await context.close(); }
    }
    console.log(JSON.stringify(report.map(c => ({ shell: c.shell, on: c.on, seen: c.seen, stack: c.stack, cards: c.cards, clipped: c.clipped, calls: c.calls, toast: c.toast }))));
    console.log(BROKEN ? 'baseline: nothing docks on this tree' : 'PASS notifications like a Mac, switch off and on');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
