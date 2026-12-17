// The shell taking an open app to one of its pages is never the owner's Back (wizard-ux issue 3104). On the phone the
// Sent bar's Open chat takes Messenger's open window to `#chat=…` (app-opening.js framePage); a page change inside
// the document fires a popstate in the app's frame, and the frame's Back listener (app-cards.js) used to take that for
// a Back press while Messenger's tab was not yet in front, closing the AI chat the owner shared from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { between } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const opening = read('web/app-opening.js'), cards = read('web/app-cards.js');
const framePageSrc = between(opening, '  function framePage(w, rel) {', '  return { framePage');
const listenerSrc = 'win.addEventListener(' + between(cards, "win.addEventListener('popstate', e => {", '}, true); } catch (e) {}').slice('win.addEventListener('.length) + '}, true);';

// A frame whose location.replace to a new #hash fires its popstate listener at once, as a browser does.
function frameWorld(now = 1000) {
  const log = [], listeners = [];
  const win = { location: { pathname: '/messenger/', search: '', hash: '', get href() { return 'https://box.test' + this.pathname + this.search + this.hash; },
    replace(url) { log.push(['replace', url, win.__wosShellNav]); this.hash = new URL(url, 'https://box.test').hash; for (const l of listeners) l({ state: null, stopImmediatePropagation() { log.push(['stopped']); } }); } },
  addEventListener: (type, fn) => { if (type === 'popstate') listeners.push(fn); } };
  const f = { isConnected: true, contentWindow: win, closest: () => ({ dataset: { win: 'm1' } }) };
  const w = { id: 'm1', appId: 'messenger', url: '/messenger/' };
  const ctx = { win, f, id: 'm1', w, log, Date: { now: () => now },
    appVars: { W: { m1: w }, desks: [{ focus: 'c1', wins: ['c1'] }, { focus: 'm1', wins: ['m1'] }], idx: 0, dropUntil: 0, sheet: null, menuFor: null },
    V: { state: 'idle' }, history: { state: null }, document: { querySelector: () => null },
    takeSelfPop: () => false, onBack: () => log.push(['onBack']), ensureGuard: () => {}, save: () => {},
    winEl: () => ({ querySelector: () => f }), winApp: () => ({ id: 'messenger' }), window: { WizAppServices: { expectLoad: () => log.push(['expectLoad']) } } };
  vm.createContext(ctx);
  vm.runInContext(listenerSrc, ctx);
  vm.runInContext(framePageSrc + '\nglobalThis.framePage = framePage;', ctx);
  return ctx;
}

test('the shell taking an app to a #page is not the owner pressing Back (issue 3104)', () => {
  const c = frameWorld();
  assert.equal(c.framePage(c.w, '/messenger/#chat=wa-miguel'), true);
  assert.equal(c.w.url, '/messenger/#chat=wa-miguel');
  const rep = c.log.find(x => x[0] === 'replace');
  assert.ok(rep && rep[1] === '/messenger/#chat=wa-miguel' && rep[2] === 1000, 'marked as the shell\'s own page change before it happens ' + JSON.stringify(c.log));
  assert.ok(!c.log.some(x => x[0] === 'onBack'), 'the popstate it fires is no Back: the AI chat stays open ' + JSON.stringify(c.log));
  assert.equal(c.win.__wosShellNav, 0, 'the mark is used once');
});

test('a popstate in a frame that is not in front is still the owner\'s Back', () => {
  const c = frameWorld();
  c.win.location.replace('/messenger/#chat=other'); // the app's own navigation, no shell mark
  assert.ok(c.log.some(x => x[0] === 'onBack'), 'the shell takes the step as before ' + JSON.stringify(c.log));
});

test('an old mark (over 2 s) never swallows a later Back', () => {
  const c = frameWorld(10000);
  c.win.__wosShellNav = 5000;
  c.win.location.replace('/messenger/#x');
  assert.ok(c.log.some(x => x[0] === 'onBack'));
});
