import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withShellParts } from './fixtures/shell-parts.mjs';
const source = withShellParts(fs.readFileSync(new URL('../web/desktop/desktop.js', import.meta.url), 'utf8'));
const block = source.slice(source.indexOf("    let ex = document.getElementById('exitFull');"), source.indexOf('    const configuredMax', source.indexOf("let ex = document.getElementById('exitFull')")));
function harness() {
  let button, exits = 0;
  const ctx = { full: false, MOD: 'Ctrl+', ws: [{ mono: true }], cur: 0, toggleMono: () => { exits++; ctx.ws[0].mono = false; },
    document: { getElementById: () => button, createElement: () => ({ setAttribute(k,v) { this[k]=v; }, addEventListener(_k,fn) { this.click=fn; } }), body: { appendChild: b => button=b } } };
  vm.createContext(ctx); return { ctx, render(full) { ctx.full=full; vm.runInContext('{'+block+'}',ctx);return button; }, exits: () => exits };
}
test('visible fullscreen exit is created once, hidden off-mode, and has an accessible name', () => {
  const h=harness(), b=h.render(false);assert.equal(b.hidden,true);assert.equal(b.type,'button');assert.equal(b['aria-label'],'Exit full screen');
  assert.equal(h.render(true),b);assert.equal(b.hidden,false);assert.match(b.title,/Esc/);assert.equal(h.render(false).hidden,true);
});
test('exit button uses mono toggle only while fullscreen is active', () => {
  const h=harness(), b=h.render(true);b.click();assert.equal(h.exits(),1);b.click();assert.equal(h.exits(),1);
});
test('a layout that arranges its own panes takes Full screen (the palette, a command, ⌥F) itself: the desk is left as it was (wizard-ux issue 3237)', () => {
  const src = fs.readFileSync(new URL('../web/desktop/desktop-resize.js', import.meta.url), 'utf8');
  const at = src.indexOf('  function toggleMono() {'), fn = src.slice(at, src.indexOf('\n  }\n', at) + 4);
  const run = (routeOpen, homeOpen = false) => {
    const asked = [], ctx = { desktopVars: { homeOpen, cur: 0, ws: [{ mono: false, wins: [1] }] }, hudHasFocus: () => false, save() {}, layout() {}, MOD: 'Alt+',
      store: { get: () => true, set() {} }, toast() {}, window: { WosSkinHost: routeOpen ? { routeOpen: k => { asked.push(k); return routeOpen(k); } } : undefined } };
    ctx.globalThis = ctx.window; vm.createContext(ctx); vm.runInContext(fn + '; toggleMono();', ctx);
    return { mono: ctx.desktopVars.ws[0].mono, asked };
  };
  assert.deepEqual(run(() => ({ value: undefined })), { mono: false, asked: ['fullscreen'] }, 'the layout took it: no desk full screen, no Exit pill');
  assert.deepEqual(run(() => null), { mono: true, asked: ['fullscreen'] }, 'nobody took it: the desk full screen as before');
  assert.deepEqual(run(null), { mono: true, asked: [] }, 'no layout host: as before');
  assert.deepEqual(run(() => ({ value: undefined }), true), { mono: false, asked: [] }, 'Home open: never asked, never changed');
});
