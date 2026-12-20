// The rules every Look meets (docs/LOOKS.md "Rules every Look meets", wizard-messenger issue 905), checked on every
// built-in Look folder in web/looks/: readable theme colours (WCAG AA), small and self-contained (relative paths only, no
// outside URL), and the guide that states them, each with its reason. The phone's bottom Home and Settings and each
// Look's bottom menu are checked in the real shell by tests/qa-looks.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../tools/build-looks-doc.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const looksDir = path.join(root, 'web/looks');
const looks = fs.readdirSync(looksDir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(looksDir, d.name, 'look.json'))).map(d => d.name);
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]);
const MAX_BYTES = 250 * 1024;

// WCAG 2 relative luminance and contrast ratio of two #rgb / #rrggbb colours.
function luminance(hex) {
  let h = hex.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// static-rule: every Look index.json lists has its folder (an inventory, not a feature)
test('every index.json Look has a folder, and there are built-in Looks to check', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(looksDir, 'index.json'), 'utf8')).looks;
  assert.ok(looks.length >= 5, looks.join());
  for (const id of idx) assert.ok(looks.includes(id), `${id} listed in index.json has a folder`);
});

// static-rule: each built-in Look's theme colours pass WCAG AA (data the shell paints, checked as numbers)
test('readable in every Look: theme ink on bg at least 4.5:1, accent on bg at least 3:1 (WCAG AA)', () => {
  for (const id of looks) {
    const t = JSON.parse(fs.readFileSync(path.join(looksDir, id, 'look.json'), 'utf8')).theme;
    if (!t) continue; // no theme: the shell's windows keep the owner's own colours
    assert.ok(contrast(t.ink, t.bg) >= 4.5, `${id}: theme ink ${t.ink} on ${t.bg} is ${contrast(t.ink, t.bg).toFixed(2)}:1`);
    assert.ok(contrast(t.accent, t.bg) >= 3, `${id}: theme accent ${t.accent} on ${t.bg} is ${contrast(t.accent, t.bg).toFixed(2)}:1`);
  }
});

// static-rule: each built-in Look folder is small and links nothing outside itself (a content rule, not a feature)
test('small and self-contained: relative paths only, no outside URL or tracker, under 250 KB per Look', () => {
  // An SVG's own namespace (xmlns="http://www.w3.org/...") names a format, it loads nothing.
  const outside = /\b(?:https?|wss?):\/\/(?!www\.w3\.org\/)[a-z0-9-]+(?:\.[a-z0-9-]+)+/i; // a real address; a protocol-relative src/href is caught below
  for (const id of looks) {
    let bytes = 0;
    for (const f of files(path.join(looksDir, id))) {
      bytes += fs.statSync(f).size;
      if (!/\.(html|css|js|mjs|json|svg)$/.test(f)) continue;
      const text = fs.readFileSync(f, 'utf8'), m = text.match(outside);
      assert.equal(m, null, `${path.relative(root, f)} links outside the Look: ${m?.[0]}`);
      for (const [, a, b] of text.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)/g)) for (const ref of [a || b]) assert.ok(!/^(\/|[a-z]+:)/i.test(ref) || ref.startsWith('data:'), `${path.relative(root, f)}: ${ref} is not a relative path`);
    }
    assert.ok(bytes <= MAX_BYTES, `${id} is ${Math.round(bytes / 1024)} KB, over ${MAX_BYTES / 1024} KB`);
  }
});

test('LOOKS.md opens the rules with the principle and gives every rule its reason', () => {
  const doc = render(); // the guide tools/build-looks-doc.mjs writes (looks.test.mjs checks both copies are up to date)
  const rules = doc.slice(doc.indexOf('## Rules every Look meets'), doc.indexOf('## Failures'));
  assert.match(rules, /You can change anything about how Wizard looks/);
  assert.match(rules, /never\s+sees two of the same control/);
  for (const name of ['Home and Settings never move', 'The phone menu is at the bottom', 'Every screen size', 'The whole experience', 'One chat list, one app switcher', 'No split screen from Classic', 'Readable in every Look', 'Small and self-contained']) {
    const at = rules.indexOf(`**${name}.**`);
    assert.ok(at > 0, `rule "${name}" is in LOOKS.md`);
    const next = rules.slice(at + 4).search(/\n\d+\. \*\*/);
    assert.match(next < 0 ? rules.slice(at) : rules.slice(at, at + 4 + next), /\*Why:\*/, `rule "${name}" gives its reason`);
  }
  assert.match(rules, /4\.5:1/); assert.match(rules, /3:1/);
  assert.match(rules, /On a phone the Settings cog sits top right, exactly where Classic's Home keeps its gear, and never bottom right;\s+Home sits bottom left/, 'on a phone Settings is top right (wizard-ux issue 3174), Home bottom left');
});
