'use strict';
// wizard-ux issue 3454: with the on-screen keyboard up for a field in an app, the app's view switcher (.wapp-tabs) and
// the phone bar step aside and the app gets their height; both are back when the keyboard closes, also while the field
// keeps the focus. Real phone shell in headless Chromium on the made-up box and apps of tests/qa-app-orb-chats.cjs (the
// Calendar stand-in hands Wizard Day / 3 Day / Week / Month). The keyboard is a viewport that loses its height, as Android
// Chrome's interactive-widget=resizes-content does it. Runs with the app's frame readable and sealed (browser boundary).
// QA_WEB=<web dir> tries another build, QA_SKINS=nebula,obsidian-light, QA_OUT=<dir> saves shots. Exit 0 holds, 1 broken.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const path = require('path'), fs = require('fs');
const out = process.env.QA_OUT || '', W = 412, H = 780, KB = 330, fails = [];
const ok = (cond, what, detail) => { if (!cond) fails.push(what); console.log(cond ? 'ok  ' : 'FAIL', what, cond ? '' : JSON.stringify(detail)); };
// Fields in the strip the switcher floats over, one of each kind that opens a keyboard, and a button that doesn't.
const FIELDS = { text: '<input id="f" value="Lunch with Ana">', email: '<input id="f" type="email">', number: '<input id="f" type="number">', rich: '<div id="f" contenteditable="true">Notes</div>' };

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,obsidian-light').split(',')) for (const boundary of [false, true]) {
      const tag = `${skin}${boundary ? ' sealed' : ''}`, errs = [];
      const ctx = await context(b, { skin, entry: { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} }, boundary });
      const p = await ctx.newPage(); p.on('pageerror', e => { if (!(boundary && /serviceWorker/.test(String(e)))) errs.push(String(e)); });
      const size = async (w, h) => { await p.setViewportSize({ width: w, height: h }); await nap(700); };
      const keyboard = up => size(W, up ? H - KB : H);
      const shot = n => out ? p.screenshot({ path: path.join(out, `${tag.replace(' ', '-')}-${n}.png`) }) : null;
      await size(W, H);
      await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
      await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
      await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(1500);
      await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), CAL.id);
      await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), CAL.url, { timeout: 15000 }); await nap(2000);
      const fr = p.frames().find(f => f.url().includes(CAL.url));
      await fr.evaluate(() => { document.querySelector('#primary').remove(); document.body.insertAdjacentHTML('beforeend', '<div id="at" style="position:fixed;left:50px;right:50px;bottom:28px;background:#fff;color:#111"></div><button id="else" style="position:fixed;left:16px;top:120px;height:44px">Else</button><style>#f{display:block;box-sizing:border-box;width:100%;height:34px;font-size:17px;background:#fff;color:#111}</style>');
        return window.WizardApp.tabs.set([{ id: 'day', label: 'Day', on: true }, { id: '3', label: '3 Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }], () => {}); });
      await nap(500);
      // What the person sees: each bar, the app's window, and what a touch on the field's middle lands on.
      const look = async () => {
        const inApp = await fr.evaluate(() => { const r = document.querySelector('#f')?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2, focus: document.activeElement?.id === 'f' }; });
        return p.evaluate(({ url, inApp }) => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && +getComputedStyle(n).opacity > 0.01;
          const f = [...document.querySelectorAll('iframe')].find(x => x.src.includes(url)), r = f.getBoundingClientRect();
          return { tabs: seen(document.querySelector('.win > .wapp-tabs')), dock: seen(document.querySelector('#dock')) && document.querySelector('#dock').getBoundingClientRect().top < innerHeight - 20, app: Math.round(r.height), below: Math.round(innerHeight - r.bottom), focus: inApp?.focus,
            clear: !!inApp && document.elementFromPoint(r.left + inApp.x, r.top + inApp.y) === f, cls: document.querySelector('#device').className };
        }, { url: CAL.url, inApp });
      };
      const field = async kind => { await fr.evaluate(html => { document.activeElement?.blur(); document.querySelector('#at').innerHTML = html; }, FIELDS[kind]); await fr.evaluate(() => document.querySelector('#f').focus()); await nap(400); };
      const both = (s, what) => ok(s.tabs && s.dock, `${tag}: ${what}`, s);
      const gone = (s, what) => ok(!s.tabs && !s.dock && s.clear && s.focus && s.below <= 12, `${tag}: ${what}`, s);

      await fr.evaluate(() => document.querySelector('#f')?.remove()); let s = await look(); const rest = s.app; both(s, 'both bars at rest');
      await fr.evaluate(html => { document.querySelector('#at').innerHTML = html; }, FIELDS.text);
      await fr.locator('#f').focus(); await nap(900); both(await look(), 'a focused field without a keyboard hides nothing'); await shot('1-focused');
      await size(W, H - 60); both(await look(), 'a browser bar (60 px) is no keyboard'); await size(W, H);
      await keyboard(true); s = await look(); await shot('2-keyboard'); gone(s, 'keyboard up: both bars are aside, the field is clear and the app reaches the keyboard'); console.log('     app height with the keyboard up', s.app);
      await keyboard(false); s = await look(); await shot('3-closed'); both(s, 'keyboard closed, field still focused: both are back'); ok(s.focus && s.app === rest, `${tag}: the app has its old height`, { s, rest });
      await keyboard(true); gone(await look(), 'keyboard up again'); 
      for (const kind of ['email', 'number', 'rich']) { await field(kind); gone(await look(), `another field while it is up (${kind})`); await keyboard(false); both(await look(), `closed after ${kind}`); await keyboard(true); gone(await look(), `opened on ${kind}`); }
      // A recording always has the bar (its orb stops it), then it is aside again.
      await p.evaluate(() => { document.querySelector('#device').dataset.voice = 'listen'; }); await nap(1000); s = await look(); ok(s.dock && s.below > 40, `${tag}: a recording brings the bar back, under the app`, s);
      await p.evaluate(() => { document.querySelector('#device').dataset.voice = 'idle'; }); await nap(500); gone(await look(), 'after the recording');
      // A press held on the shell moves nothing until it is over.
      await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown'))); await size(W, H); ok(!(await look()).dock, `${tag}: nothing moves during a press`);
      await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup'))); await nap(700); both(await look(), 'back after the press');
      // The phone turned with the keyboard up, and back.
      await keyboard(true); await size(H + 24, 180); s = await look(); ok(!s.tabs && !s.dock, `${tag}: turned with the keyboard up`, s);
      await size(H + 24, W - 24); both(await look(), 'keyboard closed while turned'); await size(W, H); both(await look(), 'turned back');
      // Nothing focused: a shorter window (split screen) is no keyboard, then or later.
      await fr.evaluate(() => document.activeElement?.blur()); await keyboard(true); both(await look(), 'a shorter window with no field hides nothing');
      await nap(1200); await fr.evaluate(() => document.querySelector('#f').focus()); await nap(400); both(await look(), 'nor does a field focused there later'); await fr.evaluate(() => document.activeElement?.blur()); await size(W, H);
      // Split screen entered while typing: once the field is left, the shorter window is the full height.
      await field('text'); await keyboard(true); await fr.evaluate(() => document.activeElement?.blur()); await nap(1600); both(await look(), 'split screen entered while typing: back once the field is left'); await size(W, H);
      // Hidden navigation: the switcher goes too, and the swipe-up strip doesn't lie over the field.
      await p.evaluate(() => { document.querySelector('#device').classList.add('zen'); }); await field('text'); await keyboard(true); s = await look(); ok(!s.tabs && !s.dock && s.clear, `${tag}: hidden navigation: the switcher steps aside`, s);
      await p.evaluate(() => { document.querySelector('#device').classList.remove('zen'); }); await keyboard(false); both(await look(), 'normal navigation again');
      // Chats' own message box is not an app's field: the bar stays as it was.
      await p.locator('#dock .sec-tile[data-sec="chats"]').tap(); await nap(1000); await p.locator('.ch-fab, [data-chopen]').filter({ visible: true }).first().tap(); await nap(1000);
      const box = p.locator('.ch-compose textarea').filter({ visible: true }).first(); await box.tap(); await keyboard(true); await shot('4-chats');
      ok(await p.evaluate(() => { const d = document.querySelector('#dock'), q = d.getBoundingClientRect(); return q.height > 0 && q.bottom <= innerHeight + 1 && !document.querySelector('#device').classList.contains('app-typing'); }), `${tag}: typing in Chats keeps the bar`);
      ok(!errs.length, `${tag}: no page errors`, errs);
      await ctx.close();
    }
  } catch (e) { fails.push(String(e)); console.error(e); } finally { await b.close(); }
  console.log(fails.length ? `RESULT FAIL (${fails.length})` : 'RESULT PASS'); process.exit(fails.length ? 1 : 0);
})();
