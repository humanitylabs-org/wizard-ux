// Plain plus on New chat (wizard-ux issue 2502, switch wizard/new-chat-plus, off by default). Runs the real lines of
// web/core/chats-listpaint.js that draw the phone Agents list's New chat button in vm: off, the button keeps the
// bubble with a pen (wizard-ux issue 2483); on, the same button keeps its plain plus, with its class, data hooks and
// label unchanged. The browser proof (sizes, colours, both skins, taps) is tests/qa-inbox-sent-tabs.cjs QA_PLUS=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { between } from './fixtures/source-slice.mjs';

const paint = readFileSync(new URL('../web/core/chats-listpaint.js', import.meta.url), 'utf8');
const BTN = '<button type="button" class="ch-fab" data-chnew data-chfab aria-label="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>';

function draw(tweaks) {
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, BTN };
  vm.createContext(ctx);
  vm.runInContext(`${between(paint, '    const plusOn = ', '\n')}\n${between(paint, '    const penFab = ', '\n')}\nthis.out = penFab(BTN);`, ctx);
  return ctx.out;
}

test('switch off: the New chat button draws the bubble with a pen, as today', () => {
  for (const tweaks of ['', 'wizard/smart-inbox', 'wizard/new-chat-plus-x']) {
    const h = draw(tweaks);
    assert.match(h, /class="ch-fab-bub"/); assert.match(h, /class="ch-fab-pen"/);
    assert.doesNotMatch(h, /M12 5v14M5 12h14/);
  }
});

test('switch on: the same button keeps its plain centred plus, no bubble or pen', () => {
  for (const tweaks of ['wizard/new-chat-plus', 'wizard/smart-inbox wizard/new-chat-plus']) {
    const h = draw(tweaks);
    assert.equal(h, BTN, 'same class, data-chnew/data-chfab hooks, label and the plus path');
    assert.doesNotMatch(h, /ch-fab-bub|ch-fab-pen/);
  }
});

test('no document: the switch reads as off', () => {
  const ctx = { BTN }; vm.createContext(ctx);
  vm.runInContext(`${between(paint, '    const plusOn = ', '\n')}\n${between(paint, '    const penFab = ', '\n')}\nthis.out = penFab(BTN);`, ctx);
  assert.match(ctx.out, /ch-fab-pen/);
});
