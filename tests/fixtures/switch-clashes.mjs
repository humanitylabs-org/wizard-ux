// Clashing feature switches (wizard-ux issue 2269): two switches that take over the same spot on screen, so one silently
// does nothing while both read "on". Two signs, read straight from the shipped code:
//  - core: a core read of one switch is decided by another switch's read being off, e.g. chats-listpaint.js
//    `const botOn = ... && !pillOn && ... topTabs.bottomOn?.()` (the AI chats pill bar wins over the bottom tabs);
//  - css: two switches' own rules set the same property of the same element to different values (phone-bar-lit's
//    `#dock .sec-tile::before { content: none }` removes phone-bar-capsule's capsule).
// Used by tests/switch-choices.test.mjs, which wants every pair found here to share a manifest `choice`.
import fs from 'node:fs';
import path from 'node:path';

const SW = /includes\(\s*(?:'([a-z0-9-]+\/[a-z0-9-]+)'|([A-Z_][A-Z0-9_]*))\s*\)/g;
const NOT = /(?<!!)!(?!!)\s*((?:[A-Za-z_$][\w$]*\.)?[A-Za-z_$][\w$]*)/g;
const constsOf = s => { const c = {}; for (const m of s.matchAll(/\b([A-Z_][A-Z0-9_]*)\s*=\s*'([a-z0-9-]+\/[a-z0-9-]+)'/g)) c[m[1]] = m[2]; return c; };
const segs = s => s.split('\n').flatMap((line, i) => line.split(/;\s*(?=(?:const|let)\s)/).map(t => ({ t, i: i + 1 })));
const pair = (a, b) => [a, b].sort().join(' + ');

// sources: { 'file.js': text }. Returns [{ pair: 'a + b', where: 'file.js:66 botOn loses to !pillOn' }].
export function coreClashes(sources) {
  // Shared readers across files: obj.name = () => ... includes(<one switch>) (chats-sent.js topTabs.pillOn).
  const props = new Map();
  for (const s of Object.values(sources)) {
    const c = constsOf(s);
    for (const { t } of segs(s)) {
      const m = /^\s*([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s*=\s*(?:\([^)]*\)|[\w$]+)\s*=>/.exec(t); if (!m) continue;
      const ids = new Set([...t.matchAll(SW)].map(x => x[1] || c[x[2]]).filter(Boolean));
      if (ids.size === 1) props.set(m[1] + '.' + m[2], [...ids][0]);
    }
  }
  const out = [];
  for (const [f, s] of Object.entries(sources)) {
    const c = constsOf(s), local = new Map();
    const idsOf = t => {
      const ids = new Set([...t.matchAll(SW)].map(x => x[1] || c[x[2]]).filter(Boolean));
      for (const [k, v] of props) if (t.includes(k)) ids.add(v);
      for (const [k, v] of local) if (new RegExp(`(?<![\\w$.!])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) ids.add(v);
      return ids;
    };
    for (const { t, i } of segs(s)) {
      const m = /(?:^|[\s{(])(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=(?![=>])(.*)$/.exec(t) || /\btry\s*\{\s*([A-Za-z_$][\w$]*)\s*=(?![=>])(.*)$/.exec(t);
      if (!m) continue;
      const [, n, rhs] = m;
      const pos = idsOf(rhs.replace(NOT, ''));
      if (pos.size !== 1) continue;
      const a = [...pos][0]; local.set(n, a);
      for (const x of rhs.matchAll(NOT)) {
        const b = local.get(x[1]) || props.get(x[1]);
        if (b && b !== a) out.push({ pair: pair(a, b), where: `${f}:${i} ${n} loses to !${x[1]}` });
      }
    }
  }
  return out;
}

// Every web/core/*.js file, read as shipped.
export function coreSources(root) {
  const dir = path.join(root, 'web/core');
  return Object.fromEntries(fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort().map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
}

// css: { '<author>/<id>': tweak.css text }, ids: every shipped switch. A rule that names more than one switch is a rule
// they share on purpose, never a claim. Specificity bumps (:not(#_)) and the html attribute part are ignored.
export function cssClashes(css, ids) {
  const claims = new Map();
  for (const [id, text] of Object.entries(css)) {
    const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const props = [...m[2].matchAll(/(?:^|;)\s*([a-z-]+)\s*:\s*([^;]*)/g)].map(x => [x[1], x[2].trim()]);
      if (!props.length) continue;
      const named = new Set([...m[1].matchAll(/data-tweaks~="([^"]+)"/g)].map(x => x[1]).filter(x => ids.includes(x)));
      if (named.size > 1) continue;
      for (let sel of m[1].split(',')) {
        sel = sel.trim(); if (!sel.includes(`"${id}"`)) continue;
        const target = sel.replace(/html(\[[^\]]*\]|:[a-z-]+\([^)]*\))*/g, 'html').replace(/:not\(#[\w-]+\)/g, '').replace(/\s+/g, ' ').trim();
        if (!claims.has(target)) claims.set(target, new Map());
        const by = claims.get(target); if (!by.has(id)) by.set(id, new Map());
        for (const [p, v] of props) by.get(id).set(p, v);
      }
    }
  }
  const out = [];
  for (const [target, by] of claims) {
    const list = [...by.keys()];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = by.get(list[i]), b = by.get(list[j]);
      const differ = [...a].filter(([p, v]) => b.has(p) && b.get(p) !== v).map(([p]) => p);
      if (differ.length) out.push({ pair: pair(list[i], list[j]), where: `${target} { ${differ.join(', ')} }` });
    }
  }
  return out;
}

export function tweakCss(root, ids) {
  return Object.fromEntries(ids.map(id => [id, path.join(root, 'web/tweaks', id, 'tweak.css')]).filter(([, p]) => fs.existsSync(p)).map(([id, p]) => [id, fs.readFileSync(p, 'utf8')]));
}
