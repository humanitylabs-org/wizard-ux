// Plain plus on New chat (wizard-ux issue 2502, on for everyone since its switch wizard/new-chat-plus went). Runs
// the real lines of web/core/chats-listpaint.js that draw the phone Agents list's New chat button in vm: the button
// always keeps its plain plus, with its class, data hooks and label unchanged; no bubble or pen (wizard-ux issue
// 2483) is ever drawn again. The browser proof (sizes, colours, both skins, taps) is tests/qa-inbox-sent-tabs.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { between } from './fixtures/source-slice.mjs';

const paint = readFileSync(new URL('../web/core/chats-listpaint.js', import.meta.url), 'utf8');
const BTN = '<button type="button" class="ch-fab" data-chnew data-chfab aria-label="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>';

function draw(fabAt0) {
  const ctx = { fabAt0 };
  vm.createContext(ctx);
  vm.runInContext(`${between(paint, '    const fabAt = ', '\n')}\nthis.out = fabAt;`, ctx);
  return ctx.out;
}

test('the New chat button keeps its plain centred plus, no bubble or pen', () => {
  const h = draw(BTN);
  assert.equal(h, BTN, 'same class, data-chnew/data-chfab hooks, label and the plus path');
  assert.doesNotMatch(h, /ch-fab-bub|ch-fab-pen/);
});

// Agent parity: the main agent's list and routed agents' lists (host-profile, container, restricted) draw their New chat
// button through the same real line (with "New chat with <agent>"), so every kind keeps the same plain plus.
test('agent parity: main, host-profile, container and restricted lists all get the plain plus, never the bubble', () => {
  const AGENTS = { '': 'Wizard', 'hp-ops': 'Ops (host profile)', 'box-dev': 'Dev box (container)', 'locked-1': 'Locked (restricted)' };
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  for (const [AGID, name] of Object.entries(AGENTS)) {
    const ctx = { feed: null, agL: null, pillView: false, AGID, esc, agentName: () => name };
    vm.createContext(ctx);
    vm.runInContext(`${between(paint, '    const fab = ', '\n')}\n${between(paint, '    const fabAt0 = ', '\n')}\n${between(paint, '    const fabAt = ', '\n')}\nthis.out = fabAt;`, ctx);
    const kind = AGID || 'main';
    assert.ok(ctx.out.includes(AGID ? `aria-label="New chat with ${esc(name)}"` : 'aria-label="New chat"'), `${kind}: label unchanged`);
    assert.match(ctx.out, /class="ch-fab" data-chnew data-chfab/, `${kind}: same button and tap hooks`);
    assert.match(ctx.out, /<path d="M12 5v14M5 12h14"\/>/, `${kind}: plain plus`);
    assert.doesNotMatch(ctx.out, /ch-fab-bub|ch-fab-pen/, `${kind}: no bubble or pen`);
  }
});
