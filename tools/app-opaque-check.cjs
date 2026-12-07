#!/usr/bin/env node
/* Opaque pop-ups check for Wizard apps (wizard-ux#2523; standing rule since 28 Oct 2026: every floating text panel is
 * fully opaque in every skin). Runs on any app repo, from the shell's own checkout, and never runs app code: it reads
 * the app's pages and stylesheets only.
 *
 *   node tools/app-opaque-check.cjs <app repo or web folder> [--shell <wizard-ux checkout>] [--shots <dir>] [--json <file>]
 *   (Playwright from tools/qa-playwright.cjs: `npm install --no-save playwright && npx playwright install chromium`)
 *
 * For every app page (an .html file that links a local stylesheet) it builds a probe page: the page's own stylesheets
 * in their order, the shell's live app client, and one element for every pop-up rule in those stylesheets (dialogs,
 * [role=dialog|menu|status|tooltip], classes named sheet, toast, menu, popover, popup, modal, dialog, drawer, tooltip,
 * snackbar or dropdown, and anything sticky or fixed that paints a background, like a sticky header or action bar).
 * The probe is hosted the way a box hosts it: in a shell window, themed by the shell's real Appearance host
 * (core/appearance-host.js) in Nebula and one light skin, so the hosted kit swap and the hosted tokens apply. Each
 * element is screenshot over loud content and over nothing; the interiors must be identical. A sticky or fixed box
 * that paints nothing at all is a container, not a panel, and is skipped. Exit 1 lists every see-through panel. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const PANEL_WORD = /(^|[-_])(sheet|toast|menu|popover|popup|modal|dialog|drawer|tooltip|snackbar|dropdown)$/i;
const NOT_PANEL = /scrim|backdrop|veil|shade|mask|dimmer|grip|spinner|skeleton/i;
const PANEL_ROLE = /^(dialog|alertdialog|menu|status|tooltip)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'tests', 'test', '__tests__', 'fixtures', 'docs', 'qa', 'evidence', 'dist-test']);
const SKINS = ['nebula', 'sepia'];

/* One compound selector (`dialog.wz-sheet[open]`) as {tag, id, classes, attrs}, or null when it cannot be built as a
 * plain element (pseudo-elements, :has, structural pseudo-classes other than first/last/only child). */
function parseCompound(c) {
  if (!c || /::|:has\(|:nth-|:(before|after)\b/.test(c)) return null;
  const out = { tag: '', id: '', classes: [], attrs: [] };
  let rest = c.replace(/:(not|is|where)\((?:[^()]|\([^()]*\))*\)/g, (m, fn) => fn === 'not' ? '' : m);
  if (/:(is|where)\(/.test(rest)) return null;
  rest = rest.replace(/:(hover|focus|focus-visible|focus-within|active|visited|link|checked|disabled|enabled|empty|first-child|last-child|only-child|first-of-type|last-of-type|only-of-type|target|open|popover-open|modal|defined|placeholder-shown|read-only|read-write|any-link|lang\([^)]*\)|dir\([^)]*\))/g, '');
  if (/:/.test(rest.replace(/\[[^\]]*\]/g, ''))) return null;
  const re = /([.#]?)(-?[_a-zA-Z][\w-]*|\*)|\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*("([^"]*)"|'([^']*)'|[^\]\s]+)\s*)?(?:\s[is])?\]/g;
  let m, i = 0;
  while ((m = re.exec(rest))) {
    if (m.index !== i) return null;
    i = re.lastIndex;
    if (m[3]) {
      const v = m[6] ?? m[7] ?? (m[5] || '');
      if (m[4] && m[4] !== '=' && m[4] !== '~=') return null;
      out.attrs.push([m[3], v]);
    } else if (m[1] === '.') out.classes.push(m[2]);
    else if (m[1] === '#') out.id = m[2];
    else if (m[2] !== '*') out.tag = m[2].toLowerCase();
  }
  if (i !== rest.length) return null;
  return out;
}
/* A complex selector (`.wz-sheet > .actions:last-child`) as a chain of compounds, or null. Sibling combinators and
 * selectors that depend on the page root (html / :root / body attributes: skin or scheme variants) are not built. */
function parseSelector(sel) {
  const s = sel.trim();
  if (!s || /[+~]/.test(s.replace(/\[[^\]]*\]|\([^)]*\)/g, '')) || /(^|[\s>])(html|:root|body)\b/.test(s)) return null;
  const parts = s.replace(/\s*>\s*/g, '>').split(/(?=[ >])|(?<=[ >])/).filter(p => p !== ' ');
  const chain = [];
  for (const p of parts) {
    if (p === '>') continue;
    const c = parseCompound(p.trim()); if (!c) return null;
    chain.push(c);
  }
  return chain.length ? chain : null;
}
const isPanel = last => {
  const names = [...last.classes, last.id].filter(Boolean);
  if (names.some(n => NOT_PANEL.test(n))) return false;
  return last.tag === 'dialog' || names.some(n => PANEL_WORD.test(n)) || last.attrs.some(([k, v]) => k === 'role' && PANEL_ROLE.test(v)) || names.includes('wz-sheet-x');
};
/* Every pop-up candidate in a list of CSS rules (serialised from the browser's own parser, so the cascade text is
 * exactly what the page sees): [{selector, chain}] without duplicates. */
function candidates(rules, controls = null) {
  // Pass 2 adds the same element in its other contexts (`#app .day` paints the sticky `.day` its real colours).
  const seen = new Set(), out = [], lasts = new Set(), painted = new Set();
  // Custom properties a stylesheet defines. A background made of one no stylesheet defines (and the shell does not
  // send) gets its value at run time from the app's script, which this check never runs: it is left out, not failed.
  const defined = new Set(rules.flatMap(r => [...r.style.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:/g)].map(m => m[1])));
  const runtime = style => [...style.matchAll(/(?:^|;)\s*(?:background|background-color|background-image)\s*:([^;]*)/g)]
    .some(m => [...m[1].matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].some(v => !defined.has(v[1]) && !v[1].startsWith('--wz-')));
  const selectors = r => r.selector.split(/,(?![^()]*\))/);
  const floatsIn = style => /(^|;)\s*position\s*:\s*(sticky|fixed)/.test(style);
  // An element made sticky or fixed by one rule and painted by another (`.topbar { position: sticky }` then
  // `.topbar { background: … }`) floats in both: positioning is gathered per element first.
  // A layer that covers the whole window (inset: 0) is a scrim or a viewer; the card inside it is the panel.
  const covers = style => /(^|;)\s*inset\s*:\s*0(px)?\s*(;|$)/.test(style) && /(^|;)\s*position\s*:\s*(fixed|absolute)/.test(style);
  const floating = new Set(), covering = new Set(), lastOf = sel => { const chain = parseSelector(sel); return chain && JSON.stringify(chain[chain.length - 1]); };
  for (const r of rules) for (const sel of selectors(r)) {
    const key = lastOf(sel); if (!key) continue;
    if (floatsIn(r.style)) floating.add(key);
    if (covers(r.style)) covering.add(key);
  }
  for (const pass of [1, 2]) for (const r of rules) {
    const paints = /(^|;)\s*(background|background-color|background-image|backdrop-filter|-webkit-backdrop-filter)\s*:/.test(r.style);
    if (paints && runtime(r.style)) continue;
    for (const sel of selectors(r)) {
      const chain = parseSelector(sel); if (!chain) continue;
      const last = chain[chain.length - 1];
      const floats = floatsIn(r.style) || (paints && floating.has(JSON.stringify(last)));
      if (!(isPanel(last) ? paints || floats : paints && floats) && !(paints && pass === 2 && lasts.has(JSON.stringify(last)))) continue;
      if (covering.has(JSON.stringify(last))) continue;
      if (controls && last.classes.some(n => controls.has(n)) && !last.attrs.some(([k]) => k === 'role')) continue;
      if ([...last.classes, last.id].some(n => n && NOT_PANEL.test(n))) continue;
      const key = JSON.stringify(chain);
      if (pass === 1) lasts.add(JSON.stringify(last));
      if (paints) painted.add(JSON.stringify(last));
      if (!seen.has(key)) { seen.add(key); out.push({ selector: sel.trim().replace(/\s+/g, ' '), chain, panel: isPanel(last), last: JSON.stringify(last) }); }
    }
  }
  for (const c of out) c.declared = painted.has(c.last);   // its own rules give it a background
  return out;
}
const esc = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/* The element chain as markup: every ancestor is display:contents (it matches the selector but paints no box), the
 * last element is the panel, with readable text. */
function markup(chain, n) {
  let html = '';
  chain.forEach((c, i) => {
    const last = i === chain.length - 1, tag = c.tag || (last ? 'section' : 'div');
    const attrs = [...c.attrs.map(([k, v]) => `${esc(k)}="${esc(v)}"`), c.id ? `id="${esc(c.id)}"` : '', c.classes.length ? `class="${esc(c.classes.join(' '))}"` : '', tag === 'dialog' || tag === 'details' ? 'open' : '',
      last ? `data-wz-probe="${n}"` : 'data-wz-probe-wrap'].filter(Boolean).join(' ');
    html += `<${tag} ${attrs}>` + (last ? `<strong>Readable panel ${n}</strong><p>Nothing behind this panel should show through. WWWW</p>` : '');
  });
  for (let i = chain.length - 1; i >= 0; i--) html += `</${chain[i].tag || (i === chain.length - 1 ? 'section' : 'div')}>`;
  return html;
}

/* Classes the app puts on controls (a "⋯ menu" button is not a menu): read from its markup and scripts as text. */
function controlClasses(root) {
  const out = new Set(), walk = (dir, depth) => {
    if (depth > 6) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(p, depth + 1); continue; }
      if (!/\.(html?|m?js|tsx?|jsx|py|svelte|vue)$/i.test(e.name) || fs.statSync(p).size > 2e6) continue;
      for (const m of fs.readFileSync(p, 'utf8').matchAll(/<(button|a|input|select|textarea|label|summary|img|svg|span)\b[^>]*?\bclass(?:Name)?\s*=\s*["'`]([^"'`]*)["'`]/gi)) for (const c of m[2].split(/\s+/)) if (/^[\w-]+$/.test(c)) out.add(c);
    }
  };
  walk(root, 0);
  return out;
}
/* App pages: .html files (outside tests, docs, node_modules) that link at least one stylesheet the repo holds. */
function linkHrefs(html) {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0]; if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) continue;
    const h = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag); if (h) out.push(h[2] ?? h[3] ?? h[4]);
  }
  return out;
}
function appPages(root) {
  const pages = [], walk = (dir, depth) => {
    if (depth > 6) return;   // every page is checked: a pop-up on a page left out would pass unseen
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') && e.name !== '.') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p, depth + 1); continue; }
      if (!/\.html?$/i.test(e.name)) continue;
      const sheets = linkHrefs(fs.readFileSync(p, 'utf8')).map(h => resolveSheet(root, p, h)).filter(Boolean);
      if (sheets.some(s => s.local)) pages.push({ file: path.relative(root, p), sheets });
    }
  };
  walk(root, 0);
  return pages;
}
/* A stylesheet href as the probe loads it: the shell's own (/wizard-os-home/…) from the shell, the app's from the app.
 * An absolute app path (/static/app.css) is looked up from the page's folder upwards. Other origins are left out. */
function resolveSheet(root, page, href) {
  if (!href || /^(https?:)?\/\//i.test(href) || /^data:/i.test(href)) return null;
  const clean = href.split(/[?#]/)[0];
  if (clean.startsWith('/wizard-os-home/')) return { url: clean, local: false };
  if (clean.startsWith('/')) {
    for (let dir = path.dirname(page); dir.startsWith(root); dir = path.dirname(dir)) {
      const f = path.join(dir, clean); if (fs.existsSync(f)) return { url: '/app/' + path.relative(root, f).split(path.sep).join('/'), local: true };
      if (dir === root) break;
    }
    return null;
  }
  const f = path.resolve(path.dirname(page), clean);
  if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return null;
  return { url: '/app/' + path.relative(root, f).split(path.sep).join('/'), local: true };
}

const LOUD = Array.from({ length: 40 }, (_, i) => `<div style="color:${i % 2 ? '#fff' : '#ff0'};background:${i % 2 ? '#f0f' : '#00f'}">BEHIND TEXT WWWWW ${i}</div>`).join('');
function hostPage(skin) {
  // The shell side: its base look, skins and the real Appearance host, with the probe registered as an app window.
  return `<!doctype html><html data-skin="${skin}"><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/wizard-os-home/core/base.css"><link rel="stylesheet" href="/wizard-os-home/core/skins.css">
<style>html,body{margin:0;height:100%;background:var(--bg)} .win{position:fixed;inset:0} iframe{border:0;width:100%;height:100%;background:transparent}</style>
<script>window.WizCore = { apps: () => ({ APPS: [{ url: '/app/' }] }) };</script>
<script src="/wizard-os-home/core/appearance-host.js"></script></head>
<body><div class="win"><iframe id="app" src="about:blank"></iframe></div></body></html>`;
}
function probePage(sheets, panels) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/wizard-os-home/core/app-client.js"></script>
${sheets.map(s => `<link rel="stylesheet" href="${esc(s.url)}">`).join('\n')}
<style data-wz-probe-css>
*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}
#wz-behind{position:fixed;inset:0;z-index:0;font:900 26px/30px sans-serif;overflow:hidden}
#wz-stage{position:fixed;inset:0;z-index:2147483000;background:none}
[data-wz-probe-wrap]{display:contents!important}
[data-wz-probe]{will-change:transform;position:absolute!important;display:block!important;inset:200px auto auto 16px!important;width:358px!important;height:220px!important;min-width:0!important;max-width:none!important;min-height:0!important;max-height:none!important;margin:0!important;padding:24px!important;box-sizing:border-box!important;transform:none!important;translate:none!important;rotate:none!important;scale:1!important;visibility:visible!important;overflow:hidden!important;z-index:1!important;border-radius:16px!important}
[data-wz-probe]:not([data-wz-on]){display:none!important}
</style></head><body><div id="wz-behind">${LOUD}</div><div id="wz-stage">${panels}</div>
<script>WizardApp.ready({ name: 'opaque-check' });</script></body></html>`;
}

async function checkPage(browser, shellWeb, appRoot, page, opts) {
  const results = [];
  for (const skin of SKINS) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    let probe = probePage(page.sheets, '');
    await ctx.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.origin !== 'http://opaque-check.test' || r.request().method() !== 'GET') return r.abort();
      if (u.pathname === '/host.html') return r.fulfill({ contentType: 'text/html', body: hostPage(skin) });
      if (u.pathname === '/app/__probe__.html') return r.fulfill({ contentType: 'text/html', body: probe });
      const [base, rel] = u.pathname.startsWith('/wizard-os-home/') ? [shellWeb, u.pathname.slice(16)] : u.pathname.startsWith('/app/') ? [appRoot, u.pathname.slice(5)] : [null, ''];
      const f = base && path.resolve(base, decodeURIComponent(rel));
      if (!f || !f.startsWith(base + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
      const types = { '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
      return r.fulfill({ contentType: types[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const tab = await ctx.newPage();
    await tab.goto('http://opaque-check.test/host.html');
    const open = async () => {
      await tab.evaluate(() => { const f = document.getElementById('app'); return new Promise(res => { f.onload = res; f.src = '/app/__probe__.html'; }); });
      const frame = tab.frames().find(f => f.url().endsWith('/__probe__.html'));
      // Hosted: the shell themed it (and swapped any vendored kit) before anything is measured.
      await frame.waitForFunction(() => document.documentElement.hasAttribute('data-wz-hosted'), null, { timeout: 15000 });
      await frame.waitForFunction(() => ![...document.querySelectorAll('link[rel="stylesheet"]')].some(l => l.dataset.wzKitCopy === 'checking' || (l.dataset.wzShared && !l.sheet)), null, { timeout: 15000 });
      await tab.waitForTimeout(150);
      return frame;
    };
    let frame = await open();
    // Pop-up rules, read through the browser's own CSS parser after the hosted swap (switched-off sheets drop out).
    const rules = await frame.evaluate(() => {
      const out = [], walk = list => { for (const r of list) { if (r.selectorText !== undefined && r.style) out.push({ selector: r.selectorText, style: r.style.cssText }); if (r.cssRules) walk(r.cssRules); } };
      for (const s of document.styleSheets) { if (s.disabled || s.ownerNode?.hasAttribute('data-wz-probe-css')) continue; try { walk(s.cssRules); } catch (_) {} }
      return out;
    });
    const found = candidates(rules, opts.controls);
    probe = probePage(page.sheets, found.map((c, i) => markup(c.chain, i)).join(''));
    frame = await open();
    const box = await tab.locator('#app').boundingBox();
    for (const [i, c] of found.entries()) {
      const el = frame.locator(`[data-wz-probe="${i}"]`);
      const state = await el.evaluate(e => {
        document.querySelectorAll('[data-wz-on]').forEach(x => x.removeAttribute('data-wz-on')); e.setAttribute('data-wz-on', '');
        document.getElementById('wz-behind').style.visibility = 'visible';
        const s = getComputedStyle(e);
        if (Number(s.opacity) === 0) e.style.setProperty('opacity', '1', 'important');   // its closed state
        const clear = /^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) && s.backgroundImage === 'none' && s.backdropFilter === 'none' && (s.webkitBackdropFilter || 'none') === 'none';
        return { paints: !clear, material: { color: s.backgroundColor, image: s.backgroundImage.slice(0, 120), blur: s.backdropFilter, opacity: s.opacity } };
      });
      // A box that paints nothing is a container (or takes its look from another class); a pop-up whose own rules
      // give it a background that ends up as nothing is see-through.
      if (!state.paints && !(c.panel && c.declared)) continue;
      const b = await el.boundingBox();
      const clip = { x: Math.max(box.x, b.x + 24), y: Math.max(box.y, b.y + 24), width: b.width - 48, height: b.height - 48 };
      const over = await tab.screenshot({ clip });
      await frame.evaluate(() => { document.getElementById('wz-behind').style.visibility = 'hidden'; });
      const bare = await tab.screenshot({ clip });
      const opaque = over.equals(bare);
      if (!opaque && opts.shots) { fs.mkdirSync(opts.shots, { recursive: true }); fs.writeFileSync(path.join(opts.shots, `${page.file.replace(/[\\/]/g, '_')}-${skin}-${i}.png`), over); }
      results.push({ page: page.file, skin, selector: c.selector, opaque, material: state.material, last: c.last, context: c.chain.length > 1 });
    }
    await ctx.close();
  }
  return results;
}

async function main(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) args[a.slice(2)] = argv[++i]; else args._.push(a); }
  const appRoot = path.resolve(args._[0] || '.'), shellWeb = path.resolve(args.shell || path.join(__dirname, '..'), 'web');
  if (!fs.existsSync(path.join(shellWeb, 'core/app-client.js'))) throw new Error(`no shell at ${shellWeb} (--shell <wizard-ux checkout>)`);
  const pages = appPages(appRoot); args.controls = controlClasses(appRoot);
  if (!pages.length) { console.log(`opaque pop-ups: no app pages with stylesheets under ${appRoot}; nothing to check`); return 0; }
  const { chromium } = require('./qa-playwright.cjs');
  const browser = await chromium.launch({ headless: true, args: ['--disable-lcd-text', '--disable-gpu', '--font-render-hinting=none'] });
  const results = [];
  try { for (const p of pages) results.push(...await checkPage(browser, shellWeb, appRoot, p, args)); }
  finally { await browser.close(); }
  // A bare `.day` that fails while `#app .day` passes only lacked the ancestor that gives it its colours.
  const passedInContext = new Set(results.filter(r => r.opaque && r.context).map(r => r.page + r.skin + r.last));
  const failed = results.filter(r => !r.opaque && (r.context || !passedInContext.has(r.page + r.skin + r.last)));
  if (args.json) fs.writeFileSync(args.json, JSON.stringify({ checked: results.length, see_through: failed }, null, 2) + '\n');
  console.log(`opaque pop-ups: ${pages.length} page(s), ${results.length} panel check(s) hosted in ${SKINS.join(' + ')}`);
  for (const f of failed) console.log(`  SEE-THROUGH ${f.page} [${f.skin}] ${f.selector}  background: ${f.material.color}${f.material.image !== 'none' ? ' + ' + f.material.image : ''}${f.material.blur !== 'none' ? ', backdrop-filter: ' + f.material.blur : ''}${f.material.opacity !== '1' ? ', opacity: ' + f.material.opacity : ''}`);
  if (failed.length) {
    console.log('FAIL: text behind these pop-ups shows through when the app runs in WizardOS. Paint them with var(--wz-panel) (sent opaque by the shell; standalone it comes from the kit tokens), or put a tint over it: linear-gradient(<tint>, <tint>), var(--wz-panel). No backdrop blur, no --wz-overlay or --wz-surface alone.');
    return 1;
  }
  console.log('PASS: every pop-up is opaque hosted');
  return 0;
}

module.exports = { parseCompound, parseSelector, candidates, markup, linkHrefs, appPages, controlClasses };
if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e); process.exitCode = 2; });
