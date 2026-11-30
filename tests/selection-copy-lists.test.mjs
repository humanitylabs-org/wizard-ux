// wizard-ux#2180: a copied selection keeps its list numbers and bullets. Static contract for CI; the real-browser proof
// (menu Copy/Share/Quote, Ctrl+C, mid-list numbers, <ol start>, bullets, hidden text) is tests/selection-copy-lists.browser.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const kit = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../web/core/sel-menu.js', import.meta.url), 'utf8');

test('chat-kit serializes a selection through the same rich-copy cleanup as the message Copy', () => {
  assert.match(kit, /function selectionParts\(range\)/);
  assert.match(kit, /function richParts\(src\)[\s\S]*?return richBox\(box,/, 'message Copy and selection copy share one cleanup');
  assert.match(kit, /const parts = richBox\(box, fallback\)/);
  assert.match(kit, /LI: \['value'\]/, 'a selected item keeps its own number');
  assert.match(kit, /window\.WosChat = \{[^}]*\bselectionParts\b[^}]*\bcopyParts\b|window\.WosChat = \{[^}]*\bcopyParts\b[^}]*\bselectionParts\b/);
});

test('the selection menu copies, shares and quotes the list-keeping text, and Ctrl+C in a message does too', () => {
  assert.match(menu, /selectionParts\?\.\(range\)/);
  assert.match(menu, /id === 'copy' \|\| id === 'share' \|\| id === 'quote' \? richOf\(c\.range, KIT\)/);
  assert.match(menu, /KIT\.copyParts\(rich\)/);
  assert.match(menu, /KIT\.shareText\(words\) : KIT\.shareAssistantText\(words\)/);
  assert.match(menu, /const q = words\.split/);
  assert.match(menu, /addEventListener\('copy', e => \{[\s\S]*?e\.defaultPrevented[\s\S]*?\.msg \.bub[\s\S]*?setData\('text\/plain', rich\.text\)/);
});
