#!/usr/bin/env node
/* Every floating panel that carries text is fully opaque (James, standing rule; wizard-ux#2840).
 * Static guard over EVERY stylesheet under web/, so a new pop-up cannot skip it the way the hand-kept
 * pixel cases in tools/qa-opaque-overlays.cjs did (the long-task "Done" toast, .wfr-cele, shipped see-through).
 *
 * A rule is floating when its element is position: fixed, or position: absolute with a z-index. Its fill fails when
 * any declaration of background / background-color for the same element resolves to something see-through:
 * a --wz-surface* / --wz-overlay role, glass, color-mix(... transparent), rgba/hsla/#rrggbbaa with alpha below 1,
 * transparent / none (no fill at all), or a backdrop blur. Custom properties are followed through every definition found in web/ (any skin).
 * Scrims (dimmers with no text) and decorative layers belong on ALLOW below, one line each with why.
 *
 * node tools/check-floating-panels.cjs [web dir]      exit 1 and a list on any failure
 */
const fs = require('node:fs');
const path = require('node:path');

// Scrims: the full-screen dimmer behind a sheet or dialog. They carry no text (the panel on top of them does), so
// they may dim and blur what is behind. Selector -> what it dims. Never put a panel that carries text here.
const ALLOW = {
  '.scrim': 'phone shell and Setup sheet dimmer (styles.css, setup/setup.css)',
  'html:root .cs-scrim': 'chats switcher dimmer',
  'html:root .ap-scrim': 'phone app picker dimmer',
  '.wz-workspaces-layer.is-picker.is-drop': 'dimmer behind the Wizard menu under its button; the menu itself is solid',
  'html[data-shell="phone"] .wor-scrim': 'orb switcher dimmer',
  '.pb-scrim': 'behind the phone-banner QR sheet; the sheet itself is solid',
  '.st-confirm-scrim': 'behind the Settings confirm dialog',
  '.dsettings-scrim': 'behind the desktop Settings window',
  '.ch-space-shade': 'dims the chat list while a space menu is open',
  '.home-pin-backdrop': 'behind the Home pin sheet',
  '.wl-overlay': 'dims the shell behind the welcome card (.wl-card)',
  'html[data-shell="desktop"][data-layout="ai-apps"] .aad-shade': 'AI apps sidebar dimmer',
  'html[data-shell="desktop"][data-layout="ai-apps"]:root .aad-chan .ch-list .ch-ib-wrap + .ch-ib-wrap.ch-ib-slim:not(#_)::before': 'the 1 px hairline between desktop chat rows (wizard-ux issue 3040), no text',
  'html:root:root[data-tweaks~="wizard/separate-chat-rows"][data-skin="nebula"]:not([data-look]) .ch-list:is(:has(.ch-ppill.on[data-chpill="inbox"]), :has(.ch-sec.ch-ib-tag)).ch-pills > .ch-pdock:not(#_):not(#_):not(#_):not(#_)': 'the fade of the Inbox behind its tabs (wizard-ux issue 3477), no text; the tab bar on it is solid',
  '.rec-scrim': 'dims and softens the phone thread behind the paused take\'s Cancel / Resume / Attach fan (no text; the fan is opaque)'
};

// Floating rules that were already see-through when this guard went in (wizard-ux#2840), as "file | selector |
// property". Most render opaque anyway because a later rule paints over them (tools/qa-opaque-overlays.cjs proves the
// ones it renders). This list only shrinks: a rule fixed here must leave the list (the guard fails while it is listed),
// and nothing new is ever added. Fix a new pop-up instead: --wz-panel / --wz-panel-raised.
const KNOWN = require('./floating-panels-known.json');

function stripComments(css) { return css.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' ')); }

// Flat list of {sel, decls:[[prop,value]], file, line}; at-rule blocks (@media/@supports/@layer/@container) are entered.
function parse(css, file) {
  const out = [];
  const src = stripComments(css);
  let i = 0;
  const lineAt = n => src.slice(0, n).split('\n').length;
  function block(end) {
    while (i < end) {
      const open = src.indexOf('{', i);
      if (open < 0 || open >= end) { i = end; return; }
      const head = src.slice(i, open).trim();
      // matching brace
      let depth = 1, j = open + 1;
      while (j < src.length && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
      const close = j - 1;
      const headStart = open - src.slice(i, open).replace(/^\s+/, '').length;
      if (head.startsWith('@')) {
        if (/^@(media|supports|layer|container|document)\b/.test(head)) { i = open + 1; block(close); }
      } else if (head) {
        const body = src.slice(open + 1, close);
        if (body.includes('{')) { i = open + 1; block(close); } // nested CSS: treat inner rules on their own
        else {
          const decls = [];
          for (const part of body.split(/;(?![^(]*\))/)) {
            const k = part.indexOf(':');
            if (k < 0) continue;
            decls.push([part.slice(0, k).trim().toLowerCase(), part.slice(k + 1).replace(/!important/i, '').trim()]);
          }
          out.push({ sel: head.replace(/\s+/g, ' '), decls, file, line: lineAt(headStart) });
        }
      }
      i = close + 1;
    }
  }
  block(src.length);
  return out;
}

function splitTop(s, sep = ',') {
  const parts = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--;
    if (ch === sep && !depth) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.map(p => p.trim()).filter(Boolean);
}

// The element a selector styles, as its classes/ids of the last compound (pseudo-elements kept apart).
function subjectKey(sel) {
  let last = sel.split(/\s+|>|\+|~/).filter(Boolean).pop() || '';
  const pseudoEl = /::?(before|after|backdrop)\b/.exec(last);
  last = last.replace(/:(not|is|where|has)\([^)]*\)/g, '').replace(/::?[\w-]+(\([^)]*\))?/g, '').replace(/\[[^\]]*\]/g, '');
  const names = (last.match(/[.#][\w-]+/g) || []).filter(n => !/^\.(on|open|is-[\w-]+|show|shown|active|visible|in)$/.test(n));
  if (!names.length) return null;
  return names.sort().join('') + (pseudoEl ? '::' + pseudoEl[1] : '');
}

// Every var(--name[, fallback]) in a value, outermost first, matched by counting brackets (no backtracking regex).
function varRefs(v) {
  const out = [];
  for (let i = v.indexOf('var('); i >= 0; i = v.indexOf('var(', i + 4)) {
    let depth = 1, j = i + 4;
    for (; j < v.length && depth; j++) { if (v[j] === '(') depth++; else if (v[j] === ')') depth--; }
    const inner = v.slice(i + 4, depth ? v.length : j - 1), comma = inner.indexOf(','); // a name holds no comma or bracket
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    if (/^--[\w-]+$/.test(name)) out.push({ name, fallback: comma < 0 ? '' : inner.slice(comma + 1).trim() });
  }
  return out;
}

function makeResolver(rules) {
  const defs = new Map();
  for (const r of rules) for (const [p, v] of r.decls) if (p.startsWith('--')) {
    if (!defs.has(p)) defs.set(p, []);
    defs.get(p).push(v);
  }
  // Why a value is see-through, or null. Follows var() through every definition (any skin), and the fallback.
  function why(value, seen = new Set()) {
    const v = value.toLowerCase();
    const role = /var\(\s*(--wz-(?:surface|overlay)[\w-]*)/.exec(v);
    if (role) return role[1];
    if (/var\(\s*--[\w-]*glass/.test(v)) return 'glass';
    if (/color-mix\([^;]*\btransparent\b/.test(v)) return 'color-mix with transparent';
    if (/\btransparent\b/.test(v)) return 'transparent';
    if (/^none$/.test(v.trim())) return 'no fill (none)';
    let m;
    const alphaRe = /(rgba?|hsla?)\(([^()]*)\)/g;
    while ((m = alphaRe.exec(v))) {
      const parts = m[2].split(/[\s,/]+/).filter(Boolean);
      if (parts.length === 4) { const a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]); if (a < 1) return m[0]; }
    }
    const hexRe = /#([0-9a-f]{8}|[0-9a-f]{4})\b/g;
    while ((m = hexRe.exec(v))) { const a = m[1].length === 8 ? m[1].slice(6) : m[1][3]; if (!/^f+$/.test(a)) return m[0]; }
    if (/color\(srgb[^)]*\/\s*0?\.\d/.test(v)) return 'color() with alpha';
    for (const { name, fallback } of varRefs(v)) {
      if (/^--wz-(surface|overlay)\b/.test(name)) return name;
      if (seen.has(name)) continue;
      const d = defs.get(name);
      if (d) { seen.add(name); for (const dv of d) { const w = why(dv, seen); if (w) return `${name} -> ${w}`; } }
      else if (fallback) { const w = why(fallback, seen); if (w) return w; }
    }
    return null;
  }
  return why;
}

function cssFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'vendor') out.push(...cssFiles(f)); }
    else if (e.name.endsWith('.css')) out.push(f);
  }
  return out;
}

function check(sheets, allow = ALLOW, known = KNOWN) {
  const rules = sheets.flatMap(([file, css]) => parse(css, file));
  const why = makeResolver(rules);
  // Group every selector's declarations by the element it styles, so position and fill in separate rules still meet.
  const el = new Map();
  for (const r of rules) for (const sel of splitTop(r.sel)) {
    const key = subjectKey(sel);
    if (!key) continue;
    if (!el.has(key)) el.set(key, { fixed: false, abs: false, z: false, fills: [] });
    const e = el.get(key);
    for (const [p, v] of r.decls) {
      if (p === 'position' && /^fixed\b/.test(v)) e.fixed = true;
      if (p === 'position' && /^absolute\b/.test(v)) e.abs = true;
      if (p === 'z-index' && /^-?\d/.test(v) && parseInt(v, 10) > 0) e.z = true;
      if (p === 'background' || p === 'background-color' || p === 'backdrop-filter' || p === '-webkit-backdrop-filter')
        e.fills.push({ sel, p, v, file: r.file, line: r.line });
    }
  }
  const failures = [], seen = new Set(), knownSet = new Set(known);
  for (const [key, e] of el) {
    if (!(e.fixed || (e.abs && e.z))) continue;
    for (const f of e.fills) {
      if (Object.prototype.hasOwnProperty.call(allow, f.sel) || Object.prototype.hasOwnProperty.call(allow, key)) continue;
      let reason = null;
      if (f.p.endsWith('backdrop-filter')) reason = /blur\(/.test(f.v) && !/blur\(\s*0/.test(f.v) ? 'backdrop blur' : null;
      else if (!/^(inherit|initial|unset|currentcolor)$/i.test(f.v)) reason = why(f.v); // none / transparent count too
      const id = `${f.file} | ${f.sel} | ${f.p}`;
      if (!reason || seen.has(id)) continue;
      seen.add(id);
      if (knownSet.has(id)) { knownSet.delete(id); continue; }
      failures.push({ element: key, selector: f.sel, file: f.file, line: f.line, value: f.v, reason, id });
    }
  }
  // A listed rule that no longer fails was fixed or moved: the list must shrink with it.
  for (const id of knownSet) failures.push({ id, reason: 'listed in tools/floating-panels-known.json but no longer see-through (or gone): remove it from the list' });
  return failures;
}

function webSheets(web) {
  return cssFiles(web).map(f => ['web/' + path.relative(web, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]);
}

module.exports = { check, parse, subjectKey, webSheets, ALLOW, KNOWN };

if (require.main === module) {
  const web = path.resolve(process.argv[2] || path.join(__dirname, '..', 'web'));
  const sheets = webSheets(web);
  const failures = check(sheets);
  for (const f of failures) console.log(f.file ? `${f.file}:${f.line}  ${f.selector}  ${f.value}  (${f.reason})` : `${f.id}  (${f.reason})`);
  console.log(JSON.stringify({ stylesheets: sheets.length, failures: failures.length }));
  if (failures.length) {
    console.error('A floating panel paints a see-through fill. Use --wz-panel / --wz-panel-raised; a scrim with no text goes on ALLOW in tools/check-floating-panels.cjs with why.');
    process.exitCode = 1;
  } else console.log('PASS floating panels are opaque');
}
