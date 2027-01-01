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
    reply: bg(a), ownerPaint: paint(u), replyPaint: paint(a) };
}));
let memo; const all = () => (memo ||= cases());
test('the owner bubble is painted by the opaque --wz-owner-message token on every skin', () => {
  assert.ok(SKINS.length >= 11, 'every built-in skin');
  for (const c of all()) {
    assert.ok(c.token, `${c.name}: the token is set`);
    assert.equal(c.owner, c.token, `${c.name}: no skin package puts another wash on his bubbles`);
    assert.equal(colour(c.owner)[3], 1, `${c.name}: opaque`);
    assert.ok(c.reply === 'none' || colour(c.reply)[3] === 0, `${c.name}: agent replies keep the window surface (${c.reply})`);
  }
});

const check = c => {
  const text = over(colour(c.ink), c.ownerPaint);
  assert.ok(contrast(text, c.ownerPaint) >= 4.5, `${c.name}: text contrast ${contrast(text, c.ownerPaint).toFixed(2)}`);
  assert.ok(contrast(c.ownerPaint, c.replyPaint) >= 1.4, `${c.name}: owner vs reply surface ${contrast(c.ownerPaint, c.replyPaint).toFixed(2)}`);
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
// ux#3389: a voice note's play button is the bubble turned inside out, so its glyphs read on every skin, and the pause
// mark takes no room while paused (it used to push the triangle up). Painted pixels: tests/qa-voice-note-play.cjs.
test('voice note: play, pause and progress read on every skin, and only one glyph shows at a time', () => {
  const note = on => `<div class="ch-msgs"><div class="msg u"><div class="bub"><button class="vnote${on}"><span class="vp"><svg></svg><i></i></span><span class="vw"><span class="vbar"><b></b></span></span></button></div></div></div>`;
  for (const shell of ['phone', 'desktop']) for (const skin of [null, ...SKINS]) for (const on of ['', ' playing']) {
    const p = skinPage(skin, shell, BODY[shell].replace(MSGS, note(on))), v = (s, prop) => p.value(p.doc.querySelector(s), prop), name = `${shell} ${skin}${on}`;
    const circle = colour(v('.vnote .vp', 'background')), bubble = colour(v('.msg.u .bub', 'background'));
    assert.ok(contrast(colour(v('.vnote .vp svg', 'fill')), circle) >= 4.5, `${name}: the triangle on its circle`);
    assert.ok(contrast(colour(v('.vnote .vp i', 'border').replace(/^solid /, '')), circle) >= 4.5, `${name}: the bars on their circle`);
    assert.ok(contrast(circle, bubble) >= 4.5, `${name}: the circle on the bubble`);
    assert.ok(contrast(colour(v('.vnote .vbar b', 'background')), bubble) >= 4.5, `${name}: the progress line on the bubble`);
    assert.equal(v('.vnote .vp i', 'display') === 'none', !on, `${name}: the pause mark`); assert.equal(v('.vnote .vp svg', 'display') === 'none', !!on, `${name}: the triangle`);
  }
});
