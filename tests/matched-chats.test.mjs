// Chats and Messenger as a matched pair (wizard-ux issue 2088): on for everyone since 9 Dec 2026 (James said yes).
// The switch is gone (tests/tweak-packages.test.mjs REMOVED: a saved mix never requests it). The open thread wears the
// TG bubble sizes for everyone, the sizes Messenger's thread uses too. Each case cascades every stylesheet the shell
// page links over the Chats thread markup (tests/fixtures/r8A-skin-paint.mjs), with no switch on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skinPage } from './fixtures/r8A-skin-paint.mjs';

const MSGS = '<div class="ch-msgs"><div class="msg u"><div class="bub">mine</div></div><div class="msg a"><div class="bub">reply<h1>h</h1><code>c</code></div></div></div>';
const BODY = { desktop: `<div class="win app-chats"><div class="wbody"><div class="dchats" data-thread="s1"><div class="pane-main"><div class="chats">${MSGS}</div></div></div></div></div>`,
  phone: `<div class="win app-chats"><div class="wbody"><div class="chats">${MSGS}</div></div></div>` };

for (const shell of ['phone', 'desktop']) test(`${shell}: both sides are TG bubbles with no switch on (15.5 px text, 15 px corners, a 4 px tail corner)`, () => {
  const p = skinPage(null, shell, BODY[shell]), q = s => p.doc.querySelector(s);
  const u = q('.msg.u .bub'), a = q('.msg.a .bub');
  for (const [b, side] of [[u, 'own'], [a, 'reply']]) {
    assert.equal(p.value(b, 'font-size'), '0.96875rem', `${side}: 15.5 px text`);
    assert.equal(p.value(b, 'border-radius'), '15px', `${side}: 15 px corners`);
  }
  assert.equal(p.value(u, 'border-bottom-right-radius'), '4px', 'own: the tail corner');
  assert.equal(p.value(a, 'border-bottom-left-radius'), '4px', 'reply: the tail corner');
  assert.equal(p.value(q('.ch-msgs .bub h1'), 'font-size'), '1.1875rem');
  assert.equal(p.value(q('.ch-msgs .bub code'), 'font-size'), '0.84375rem');
});
