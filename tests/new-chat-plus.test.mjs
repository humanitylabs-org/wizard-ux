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

// Agent parity: the main agent's list and routed agents' lists (host-profile, container, restricted) draw their New chat
// button through the same real line (with "New chat with <agent>"), so the switch acts the same on every kind.
test('agent parity: main, host-profile, container and restricted lists all get the plain plus with the switch on, and the bubble off', () => {
  const AGENTS = { '': 'Wizard', 'hp-ops': 'Ops (host profile)', 'box-dev': 'Dev box (container)', 'locked-1': 'Locked (restricted)' };
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  for (const [AGID, name] of Object.entries(AGENTS)) for (const on of [false, true]) {
    const ctx = { document: { documentElement: { dataset: { tweaks: on ? 'wizard/new-chat-plus' : '' } } }, feed: null, AGID, esc, agentName: () => name };
    vm.createContext(ctx);
    vm.runInContext(`${between(paint, '    const fab = feed ? ', '\n')}\n${between(paint, '    const plusOn = ', '\n')}\n${between(paint, '    const penFab = ', '\n')}\nthis.out = penFab(fab);`, ctx);
    const kind = AGID || 'main';
    assert.match(ctx.out, AGID ? new RegExp(`aria-label="New chat with ${esc(name).replace(/[()]/g, '\\$&')}"`) : /aria-label="New chat"/, `${kind}: label unchanged`);
    assert.match(ctx.out, /class="ch-fab" data-chnew data-chfab/, `${kind}: same button and tap hooks`);
    if (on) { assert.match(ctx.out, /<path d="M12 5v14M5 12h14"\/>/, `${kind}: plain plus`); assert.doesNotMatch(ctx.out, /ch-fab-bub|ch-fab-pen/, `${kind}: no bubble or pen`); }
    else { assert.match(ctx.out, /ch-fab-pen/, `${kind}: switch off keeps the bubble with a pen`); assert.doesNotMatch(ctx.out, /M12 5v14M5 12h14/, `${kind}: off, no plus`); }
  }
});
