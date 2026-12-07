#!/usr/bin/env node
/* App frame check for Wizard apps (wizard-ux#2544, the shell switch wizard/app-frame): in Wizard's one app frame the
 * shell draws an app's only header (title, Search, one action) and its tabs; the app gives them through
 * WizardApp.titlebar and WizardApp.tabs and draws no header of its own. This hosts the app's page in the real phone
 * shell with the switch on (a stand-in box: every api/ call answers {}; nothing leaves the machine) and fails when the
 * app overrides the frame:
 *   - it asks to draw its own header instead (WizardApp.titlebar.set({own: true}));
 *   - its own title shows again under Wizard's (its name as text in the top 80 px of its page);
 *   - an empty band of its own sits at the top of its page (a full-width box, 24 px or taller, with nothing in it);
 *   - Wizard's header is not the frame's (56 px, the name at 16 px).
 *
 *   node tools/app-frame-check.cjs <app web folder> [--name <App name>] [--shell <wizard-ux checkout>] [--width 393] [--shot <png>]
 *   (Playwright from tools/qa-playwright.cjs.) Exit 0 holds, 1 lists what overrides the frame. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--'))) || '.');
const shell = path.resolve(opt('--shell') || path.join(__dirname, '..'), 'web'), width = Number(opt('--width')) || 393;
const page = fs.existsSync(path.join(dir, 'index.html')) ? dir : ['web', 'static', 'public', 'app/web'].map(d => path.join(dir, d)).find(d => fs.existsSync(path.join(d, 'index.html')));
if (!page) { console.error(`No index.html under ${dir}`); process.exit(2); }
const nameOf = () => {
  const md = [dir, path.dirname(page)].map(d => path.join(d, 'wizard.md')).find(f => fs.existsSync(f));
  const m = md && /^name:\s*["']?([^"'\n]+)/m.exec(fs.readFileSync(md, 'utf8'));
  return m ? m[1].trim() : (/<title>([^<]+)<\/title>/i.exec(fs.readFileSync(path.join(page, 'index.html'), 'utf8')) || [])[1]?.trim() || 'App';
};
const NAME = opt('--name') || nameOf(), APP = { id: 'frame-check-app', name: NAME, url: '/frame-check-app/', source: 'apps.json', kind: 'app' };
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const file = (route, root, rel) => {
  const f = path.resolve(root, rel || 'index.html');
  return f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: '' });
};

(async () => {
  const { chromium } = require('./qa-playwright.cjs');
  const browser = await chromium.launch(), fails = [];
  try {
    const ctx = await browser.newContext({ viewport: { width, height: 852 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.routeWebSocket('**/*', ws => ws.close());
    await ctx.addInitScript(app => {
      if (window !== top) {
        // Note an own-header request on its way to Wizard (the shell refuses it under the frame either way): the app
        // client's WizardApp, seen through an object whose titlebar.set counts {own: true} first.
        let real;
        Object.defineProperty(window, 'WizardApp', { configurable: true, get: () => real, set(v) {
          try {
            const tb = v.titlebar, o = Object.create(v);
            Object.defineProperty(o, 'titlebar', { value: Object.freeze({ ...tb, set: (list, fn) => { if (list && list.own === true) { try { top.__frameOwn = (top.__frameOwn || 0) + 1; } catch (_) {} } return tb.set(list, fn); } }) });
            real = Object.freeze(o);
          } catch (_) { real = v; }
        } });
        return;
      }
      localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.done', '1'); localStorage.setItem('wux.apps.v1', JSON.stringify([app]));
      localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/app-frame': true } }));
    }, APP);
    await ctx.route('https://frame.check/**', route => {
      const p = decodeURIComponent(new URL(route.request().url()).pathname), json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
      if (p.startsWith('/wizard-os-home/')) return file(route, shell, p.slice(16));
      if (p.startsWith(APP.url)) { const rel = p.slice(APP.url.length); return rel.startsWith('api/') ? json({}) : file(route, page, rel); }
      if (p === '/wizard/v1/apps') return json({ apps: [APP] });
      if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
      return json({}, route.request().method() === 'GET' ? 404 : 403);
    });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('https://frame.check/wizard-os-home/index.html?phone');
    await p.waitForFunction(() => !!window.__wos, null, { timeout: 30000 });
    await p.waitForTimeout(2500);
    await p.evaluate(app => window.__wos.openApp(window.WizCore.apps('phone').APP[app.id]), APP);
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) { await p.waitForTimeout(300); frame = p.frames().find(f => f.url().includes(APP.url)); }
    await p.waitForTimeout(4000);
    if (!frame) fails.push('the app did not open in a Wizard window');
    const S = await p.evaluate(() => {
      const vis = e => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none';
      const win = [...document.querySelectorAll('.win.app-frame')].filter(vis).pop(), head = win?.querySelector(':scope > .wbar'), t = head?.querySelector('.wt, .t');
      const r = head?.getBoundingClientRect(), tr = t?.getBoundingClientRect();
      return { own: (window.__frameOwn || 0) > 0 || !!win?.querySelector('iframe[data-app-head]'), head: vis(head) ? { h: r.height } : null, titleX: tr ? tr.x : null };
    });
    if (S.own) fails.push('OWN HEADER: the app asks to draw its own header (WizardApp.titlebar.set({own: true})); give Wizard its title and actions instead');
    if (!S.head || Math.abs(S.head.h - 56) > 0.5 || Math.abs((S.titleX ?? -1) - 16) > 0.5) fails.push(`FRAME: Wizard's header over the app is not the frame's 56 px with the name at 16 px (${JSON.stringify(S)})`);
    if (frame) {
      const A = await frame.evaluate(name => {
        const vis = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0; };
        const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const out = { title: null, band: null, framed: document.documentElement.hasAttribute('data-wz-frame') };
        for (const e of document.body.querySelectorAll('*')) {
          if (!vis(e)) continue;
          const r = e.getBoundingClientRect();
          if (!out.title && r.top < 80 && r.bottom > 0 && [...e.childNodes].some(n => n.nodeType === 3 && norm(n.textContent) === norm(name))) out.title = { tag: e.tagName.toLowerCase(), cls: String(e.className || ''), top: r.top };
          if (!out.band && r.top <= 2 && r.width >= innerWidth * 0.9 && r.height >= 24 && r.height <= 120 && !norm(e.innerText) && ![...e.querySelectorAll('button, a, input, select, img, svg, canvas, video')].some(vis) && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' && !e.contains(document.querySelector('main, [role=main]'))) out.band = { tag: e.tagName.toLowerCase(), cls: String(e.className || ''), h: r.height };
        }
        return out;
      }, NAME);
      if (!A.framed) fails.push('NOT TOLD: the app page did not get html[data-wz-frame] (does it load /wizard-os-home/core/app-client.js?)');
      if (A.title) fails.push(`SECOND TITLE: the app shows its name again under Wizard's header (<${A.title.tag} class="${A.title.cls}"> at ${Math.round(A.title.top)} px); hide it under html[data-wz-frame]`);
      if (A.band) fails.push(`EMPTY BAND: an empty ${Math.round(A.band.h)} px band of the app's own at its top (<${A.band.tag} class="${A.band.cls}">); hide it under html[data-wz-frame]`);
    }
    if (opt('--shot')) await p.screenshot({ path: opt('--shot') });
    console.log(`app frame check: ${NAME} (${path.relative(process.cwd(), page) || '.'}) hosted in the phone shell at ${width} px with wizard/app-frame on`);
    if (errs.length) console.log('page errors (not failures):', errs.slice(0, 3).join(' | '));
  } catch (e) { fails.push('check could not run: ' + e.message); }
  finally { await browser.close(); }
  for (const f of fails) console.log('FAIL ' + f);
  if (!fails.length) console.log('PASS the app keeps to Wizard\'s app frame');
  process.exit(fails.length ? 1 : 0);
})();
