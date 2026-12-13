// A chat link to `/?open=<app>` (the link the app builder hands the owner, issue 1875) opens that app through the
// shell's deep link router, never Wizard inside a link window titled with the bare host.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const src = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');

function deeplink(origin = 'https://wizard.example') {
  const location = new URL(origin + '/wizard-os-home/'), calls = [];
  const window = {WizCore: {}, location, history: {replaceState() {}}};
  vm.runInNewContext(src('core/deeplink.js'), {window, location, URL, URLSearchParams, console, document: {}, history: window.history});
  const D = window.WizCore.deeplink;
  D.handle({app: (id, s, o, j, page) => calls.push(page ? ['app', id, page] : ['app', id]), view: (v, s, i) => calls.push(['view', v, i]), thread: s => calls.push(['thread', s])});
  return {D, calls};
}

test('/?open=<app> is the shell’s own route, never a link window', () => {
  const {D, calls} = deeplink();
  for (const href of ['/?open=galaxy-calc', '/wizard/?open=galaxy-calc', 'https://wizard.example/?open=galaxy-calc']) {
    assert.equal(D.route(href), true, href);
    assert.deepEqual(calls.at(-1)?.slice(0, 2), ['app', 'galaxy-calc'], href);
  }
  const n = calls.length;
  assert.equal(D.route('/'), false);   // the bare root stays not ours
  for (const href of ['/?open=bad_id!', '/other/?open=galaxy-calc', 'https://other.example/?open=galaxy-calc']) assert.equal(D.route(href), false, href);
  assert.equal(calls.length, n);
});

test('a link window to the bare origin is never titled with the host', () => {
  const window = {WizCore: {}};
  vm.runInNewContext(src('app-linkdesk.js'), {window, URL, console});
  const {linkTitle} = window.WizCore.appParts.linkdesk({APPS: [{id: 'files', name: 'Files', url: '/files/'}], appVars: {}});
  assert.equal(linkTitle(new URL('http://127.0.0.1:47000/?open=galaxy-calc')), 'Wizard');
  assert.equal(linkTitle(new URL('https://wizard.example/')), 'Wizard');
  assert.equal(linkTitle(new URL('https://wizard.example/files/a.txt')), 'Files');
  assert.equal(linkTitle(new URL('https://wizard.example/some-page/')), 'Some Page');
});

// wizard-social#24: Social's "Switch on YouTube" asks the shell for the Google app at its Switch on YouTube step. Only
// the shell knows where Google lives (/wizard-google/, an owner route like /google/, or its own port), so the link
// names the app and the page inside it: `?open=wizard-google&page=?start=service%26service=youtube`.
test('?open=<app>&page=<rel> opens that app at that page, resolved against the app’s own address', () => {
  const {D, calls} = deeplink();
  const page = '?start=service&service=youtube';
  const href = '/wizard-os-home/?open=wizard-google&page=' + encodeURIComponent(page);
  assert.equal(D.route(href), true);
  assert.deepEqual(calls.at(-1), ['app', 'wizard-google', page]);
  assert.equal(D.parse(href).page, page);
  // wherever the box serves Google, the step stays on
  assert.equal(D.pageOf({url: '/google/'}, page), '/google/?start=service&service=youtube');
  assert.equal(D.pageOf({url: '/wizard-google/'}, page), '/wizard-google/?start=service&service=youtube');
  assert.equal(D.pageOf({url: '/wizard-google/index.html'}, page), '/wizard-google/index.html?start=service&service=youtube');
  assert.equal(D.pageOf({url: 'https://box.example:8445/'}, page), 'https://box.example:8445/?start=service&service=youtube');
  assert.equal(D.pageOf({url: '/google/'}, 'settings/#yt'), '/google/settings/#yt');
  // never outside the app: another app, another site, a step up, an encoded slash; no page: the app's home as before
  for (const bad of ['/files/', '//evil.example/', 'https://evil.example/', '../files/', 'a/../../files/', '%2e%2e/files/', 'javascript:alert(1)', '\\\\evil.example'])
    assert.equal(D.pageOf({url: '/google/'}, bad), '', bad);
  for (const bad of ['/files/', '//evil.example/x', 'https://evil.example/', '../files/', 'javascript:alert(1)', 'a b'])
    assert.equal(D.parse('/wizard-os-home/?open=wizard-google&page=' + encodeURIComponent(bad)).page, undefined, bad);
  assert.equal(D.pageOf({url: '/google/'}, ''), '');
  assert.equal(D.parse('/wizard-os-home/?open=wizard-google').page, undefined);
});
