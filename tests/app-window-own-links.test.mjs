// Wizard's own links in an app's own window (wizard-ux issue 3410): core/deeplink.js has no shell handlers there, so the
// window answers them (WizCore.oneAppLink, core/single-app-session.js). The real code of both files, with stand-in sheets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read = f => readFileSync(new URL('../web/core/' + f, import.meta.url), 'utf8');
const APP = { tasks: { id: 'tasks', url: '/tasks/' }, notes: { id: 'notes', url: '/notes/' }, far: { id: 'far', url: 'https://far.example/app/' } };

function world({ oneApp = true } = {}) {
  const calls = [], location = new URL('https://wizard.example/wizard-os-home/index.html');
  const window = { WizCore: {}, WizLinks: { popup: url => { calls.push(['popup', url]); return !/^https:\/\/far/.test(url); } }, __wosSessionGo: p => calls.push(['go', p]) };
  const ctx = vm.createContext({ window, location, URL, URLSearchParams, document: {}, history: {}, console, setTimeout, Set, Object,
    links: { state: () => ({ open: false, url: '' }), open: u => calls.push(['sheet', u]), close: () => calls.push(['close']) },
    registry: { APP }, app: APP.tasks, id: 'tasks', notHere: () => { calls.push(['says so']); } });
  vm.runInContext(read('deeplink.js'), ctx);
  const s = read('single-app-session.js'), from = s.indexOf('  const openOther = '), to = s.indexOf('  // EXTEND the single-app host');
  assert.ok(from > 0 && to > from);
  if (oneApp) vm.runInContext(s.slice(from, to), ctx);
  return { calls, route: href => window.WizCore.deeplink.route(href), handle: h => window.WizCore.deeplink.handle(h) };
}

test('an app link opens that app, at its page, or this window\'s own page in place', () => {
  for (const [href, want] of [['/?open=notes', [['popup', '/notes/']]], ['/wizard-os-home/?open=notes&page=n/8', [['popup', '/notes/n/8']]],
    ['/?open=tasks&page=t/2', [['close'], ['go', '/tasks/t/2']]], ['/?open=tasks', [['close']]],
    ['/?open=far', [['popup', 'https://far.example/app/'], ['sheet', 'https://far.example/app/']]]]) {
    const w = world(); assert.equal(w.route(href), true, href); assert.deepEqual(w.calls, want, href);
  }
});

test('Wizard itself, a chat or an app that is not installed is claimed (no reload, no Wizard in the sheet) and says so', () => {
  for (const href of ['/wizard-os-home/', '/wizard-os-home/?session=abc', '/?session=abc', '/?open=gone', '/wizard-os-home/?view=settings']) {
    const w = world(); assert.equal(w.route(href), true, href); assert.deepEqual(w.calls, [['says so']], href);
  }
});

test('another page is not claimed, and a shell with handlers opens its own links as before', () => {
  const w = world(); assert.equal(w.route('/notes/'), false); assert.deepEqual(w.calls, []);
  const shell = world({ oneApp: false }), opened = []; shell.handle({ app: id => opened.push(id) });
  assert.equal(shell.route('/?open=notes'), true); assert.deepEqual(opened, ['notes']);
});
