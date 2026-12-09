// James (8 Nov 2026): his own messages must stand out from agent replies on every skin so a thread skims by speaker.
// One Appearance token (--wz-owner-message) paints the bubble: opaque, clearly apart from the reply surface, AA ink.
// Each case runs the real skins.js for the skin (its tokens and the marks it sets on <html>) and cascades every
// stylesheet the shell page links, plus the skin's package sheet where skin-host puts it
// (tests/fixtures/r8A-skin-paint.mjs), over the shell's Chats window markup (desktop: desktop-resize.js bodyHtml).
import test from 'node:test';
import assert from 'node:assert/strict';
import { skinPage, skinsJs, colour, over, contrast } from './fixtures/r8A-skin-paint.mjs';

const MSGS = '<div class="ch-msgs"><div class="msg u"><div class="bub">mine</div></div><div class="msg a"><div class="bub">reply</div></div></div>';
const BODY = { desktop: `<div class="win app-chats"><div class="wbody"><div class="dchats" data-thread="s1"><div class="pane-main"><div class="chats">${MSGS}</div></div></div></div></div>`,
  phone: `<div class="win app-chats"><div class="wbody"><div class="chats">${MSGS}</div></div></div>` };
const SKINS = skinsJs().S.list.map(s => s.id);
const cases = () => ['phone', 'desktop'].flatMap(shell => [null, ...SKINS].map(skin => {
  const p = skinPage(skin, shell, BODY[shell]), q = s => p.doc.querySelector(s);
  const bg = el => p.value(el, 'background') || p.value(el, 'background-color');
  // What shows behind an element: the page colour, then every background from the window down to it.
  const paint = el => { const chain = []; for (let n = el; n && n.tagName !== 'BODY'; n = n.parentNode) chain.unshift(n);
    return chain.reduce((under, n) => { const v = bg(n); return !v || v === 'none' ? under : over(colour(v), under); }, colour(p.value(p.doc.documentElement, '--bg'))); };
  const u = q('.msg.u .bub'), a = q('.msg.a .bub');
  return { name: `${shell} ${skin || 'standalone dark fallback'}`, owner: bg(u), token: p.value(u, '--wz-owner-message'), ink: p.value(u, 'color'),
    reply: bg(a), replyInk: p.value(a, 'color'), ownerPaint: paint(u), replyPaint: paint(a) };
}));
let memo; const all = () => (memo ||= cases());
// ux#2084 (on for everyone since James's yes, 9 Dec 2026): the agent's reply now carries its own faint ink wash
// (TG style bubble), the same fixed wash on every skin, never a skin package's own colour.
test('the owner bubble is painted by the opaque --wz-owner-message token on every skin', () => {
  assert.ok(SKINS.length >= 11, 'every built-in skin');
  for (const c of all()) {
    assert.ok(c.token, `${c.name}: the token is set`);
    assert.equal(c.owner, c.token, `${c.name}: no skin package puts another wash on his bubbles`);
    assert.equal(colour(c.owner)[3], 1, `${c.name}: opaque`);
    assert.ok(c.reply, `${c.name}: the agent's reply bubble carries the TG style wash (${c.reply})`);
    assert.ok(colour(c.reply)[3] > 0, `${c.name}: the wash is visible, not fully transparent (${c.reply})`);
  }
});

const check = c => {
  const text = over(colour(c.ink), c.ownerPaint);
  assert.ok(contrast(text, c.ownerPaint) >= 4.5, `${c.name}: text contrast ${contrast(text, c.ownerPaint).toFixed(2)}`);
  assert.ok(contrast(c.ownerPaint, c.replyPaint) >= 1.4, `${c.name}: owner vs reply surface ${contrast(c.ownerPaint, c.replyPaint).toFixed(2)}`);
  // ux#2084: the agent's own reply text must stay AA on the TG style wash too, not only the owner's text on his bubble.
  const replyText = over(colour(c.replyInk), c.replyPaint);
  assert.ok(contrast(replyText, c.replyPaint) >= 4.5, `${c.name}: agent text contrast ${contrast(replyText, c.replyPaint).toFixed(2)}`);
};
test('every built-in skin and the dark fallback: distinct surface, AA text', () => {
  for (const c of all()) check(c);
});
// ux#1725: on the desktop, image skins paint every .win with --wz-panel (core/skins.css, data-image-background), so
// Landscapes Light's owner bubble must stand apart from a window of ink 10% (it was ink 16%: 1.14:1).
test('desktop Landscapes Light: the owner bubble stands apart from the window it sits on', () => {
  const c = all().find(x => x.name === 'desktop landscapes-light');
  assert.ok(c, 'the case runs'); check(c);
});
