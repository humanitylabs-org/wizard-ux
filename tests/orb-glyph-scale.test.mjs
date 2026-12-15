// wizard-ux issue 3000: inside the resting phone orb, Home's hat, AI Chats' robot and the Messages bubbles (the bar's
// own shapes, core/phone-bar.js orbShape) are drawn smaller so they sit at the optical size of the app glyphs beside
// them. Only those three orb marks change: never Apps, an app sigil, the bar's own tiles or the desktop. The browser
// check measuring the painted ink at 320/393/412 px in a dark and a light skin is tests/qa-orb-glyph-scale.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/phone-bar-filled-extras.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
const scaled = rules.filter(r => /(^|[\s;])scale\s*:/.test(r.body));
const PHONE_ORB = 'html:root:not([data-shell="desktop"]):not([data-layout="two-orb"]) .device:not(.orb-corner) .dock .orb-app ';

test('the orb scales exactly Home, AI Chats and Messages, each by its own amount', () => {
  const by = Object.fromEntries(scaled.map(r => [/\[data-pbf="(\w+)"\]/.exec(r.sel)?.[1], Number(/scale\s*:\s*([\d.]+)/.exec(r.body)[1])]));
  assert.deepEqual(Object.keys(by).sort(), ['chats', 'home', 'slot']);
  for (const [n, k] of Object.entries(by)) assert.ok(k >= .8 && k < 1, `${n} scale ${k}`);
  // AI Chats' robot is the tallest mark, so it gives up the most; Messages (the densest) ends smaller than Home
  assert.ok(by.chats < by.slot && by.slot < by.home, JSON.stringify(by));
});

test('only the phone orb is touched: not the bar tiles, the desktop or the two-orb layout', () => {
  for (const r of scaled) {
    assert.ok(r.sel.startsWith(PHONE_ORB), r.sel);
    assert.match(r.sel, /\.orb-app \.dsg\[data-pbf="(home|chats|slot)"\] > svg$/);
    assert.doesNotMatch(r.sel, /data-pbf-nav|sec-tile|aad-|\.sgi/);
    assert.doesNotMatch(r.body, /width|height|transform|translate|filter|opacity/);
  }
});

test('the orb shapes keep the bar\'s artwork and the data-pbf hook the rules reach them by', () => {
  const src = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
  assert.match(src, /const orbShape = n => [^\n]*data-pbf="\$\{n\}"[^\n]*data-orb-glyph[^\n]*\$\{shapeOf\(n\)\}/);
  // the bar's tiles carry data-pbf-nav and are drawn by core/phone-sections.css, never by these rules
  assert.match(src, /data-pbf-nav=""/);
});
