// Links open in the installed Wizard app that handles them (humanitylabs-org/wizard-ux#3037, switch wizard/app-links).
// James, 16 Dec 2026: a link to an X post tapped in Messenger opens X; it should open in Wizard Social's X reader.
// The real core/links.js runs in a vm with stand-ins for the DOM, the box's app list (core/apps.js opensLinks) and the
// network: a tapped link goes through the sheet's one open path (sheet.open, used by chat replies, guarded app frames
// such as Messenger, Mail and Notes, and sandboxed apps' link.open).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const origin = 'https://wizard.example';
const X = [{ match: 'https://x.com/*/status/*', open: '/?post={url}' }, { match: 'https://twitter.com/*/status/*', open: '/?post={url}' }];
const social = (more = {}) => ({ id: 'wizard-social', name: 'Wizard Social', kind: 'wizard', url: '/wizard-social/', status: 'running', opensLinks: X, ...more });

function world({ apps = [social()], on = true, answer = 200 } = {}) {
  const calls = [];
  class El {
    constructor() { this.handlers = {}; this.nodes = {}; this.style = {}; this.hidden = false; this.attrs = {}; this.textContent = ''; const cls = new Set(); this.cls = cls;
      this.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, v) => { if (v ?? !cls.has(c)) cls.add(c); else cls.delete(c); return cls.has(c); } };
      this.contentWindow = { location: { replace(u) { calls.push(['load', u]); } } }; }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } hasAttribute(k) { return k in this.attrs; }
    set src(v) { calls.push(['src', v]); this._src = v; } get src() { return this._src || ''; }
    replaceWith() {} removeEventListener() {} appendChild() {} remove() {} querySelector(q) { return this.nodes[q] ||= new El(); } addEventListener(n, fn) { (this.handlers[n] ||= []).push(fn); }
    get offsetWidth() { return 0; }
  }
  const made = [];
  const document = { body: new El(), createElement: () => { const e = new El(); made.push(e); return e; }, documentElement: { dataset: { tweaks: on ? 'wizard/app-links' : '' } } };
  const w = { open: url => calls.push(['browser', url]), WizConfig: { raw: {}, localURL: (h, b) => new URL(h, b) },
    WizCore: { apps: () => ({ APPS: apps }) },
    WizAppServices: { attach: (frame, o) => { calls.push(['attach', o.appId]); return () => {}; } } };
  const fetch = async href => { calls.push(['fetch', href]); return { ok: answer >= 200 && answer < 300, status: answer }; };
  vm.runInNewContext(readFileSync(new URL('../web/core/links.js', import.meta.url), 'utf8'), { window: w, location: new URL(origin + '/wizard-os-home/'), navigator: { userAgent: 'fixture' },
    localStorage: { getItem: () => null, setItem() {} }, document, URL, console, setTimeout, clearTimeout, AbortController, fetch, performance: { now: () => 0 }, Date, JSON, Object, Set, Map, RegExp, Promise });
  const L = w.WizLinks.mount({ readerApp: () => null });
  const sheet = made[0];
  const tap = async (href, ...rest) => { L.open(href, ...rest); await new Promise(r => setTimeout(r, 5)); };
  return { w, L, calls, sheet, tap };
}
const post = link => '/wizard-social/?post=' + encodeURIComponent(link);

test('switch on: an X post link opens Wizard Social\'s post view in the shell\'s sheet, and ↗ opens X', async () => {
  const { L, calls, sheet, tap } = world();
  await tap('https://x.com/jack/status/20');
  assert.deepEqual(calls, [['fetch', post('https://x.com/jack/status/20')], ['src', origin + post('https://x.com/jack/status/20')], ['attach', 'wizard-social']]);
  assert.equal(L.isOpen(), true);
  assert.equal(L.state().title, 'Wizard Social');
  const out = sheet.nodes['.ls-out'];
  assert.equal(out.textContent, 'x.com ↗');
  assert.equal(out.getAttribute('aria-label'), 'Open on x.com');
  calls.length = 0;
  for (const fn of sheet.handlers.click) fn({ target: { closest: () => ({ dataset: { ls: 'out' }, classList: { contains: () => false } }) } });
  assert.deepEqual(calls, [['browser', 'https://x.com/jack/status/20']], 'the original site, not the app page');
});

test('the share link\'s query is ignored, twitter.com and http:// links match too', async () => {
  for (const link of ['https://x.com/jack/status/20?s=20&t=abc', 'https://twitter.com/jack/status/20/', 'http://x.com/jack/status/20']) {
    const { calls, tap } = world();
    await tap(link);
    assert.deepEqual(calls.slice(0, 1), [['fetch', post(link)]], link);
    assert.ok(calls.some(c => c[0] === 'attach'), link);
  }
});

test('ordinary links, and links the app does not claim, open exactly as today', async () => {
  for (const link of ['https://example.com/a', 'https://x.com/jack', 'https://x.com/jack/status/20/photo/1', 'https://www.x.com/jack/status/20', 'https://evilx.com/jack/status/20']) {
    const { calls, tap } = world();
    await tap(link);
    assert.deepEqual(calls, [['browser', link]], link);
  }
});

test('switch off (everyone\'s default): nothing changes', async () => {
  const { calls, tap } = world({ on: false });
  await tap('https://x.com/jack/status/20');
  assert.deepEqual(calls, [['browser', 'https://x.com/jack/status/20']]);
});

test('Social stopped, uninstalled or not answering: the link opens X as today', async () => {
  for (const [name, opts] of [['stopped', { apps: [social({ status: 'stopped' })] }], ['uninstalled', { apps: [] }], ['503', { answer: 503 }], ['404', { answer: 404 }]]) {
    const { calls, tap } = world(opts);
    await tap('https://x.com/jack/status/20');
    assert.deepEqual(calls.filter(c => c[0] !== 'fetch'), [['browser', 'https://x.com/jack/status/20']], name);
  }
});

test('a link tapped inside the app itself (its own "Open in X") goes to X, never back to the app', async () => {
  const { calls, tap } = world();
  await tap('https://x.com/jack/status/20', null, null, origin + post('https://x.com/jack/status/20'));
  assert.deepEqual(calls, [['browser', 'https://x.com/jack/status/20']]);
});

test('a declaration that would leave the app, or is malformed, is ignored', async () => {
  for (const open of ['//evil.example/?u={url}', '/../other/?u={url}', 'https://evil.example/', 'post']) {
    const { calls, tap } = world({ apps: [social({ opensLinks: [{ match: 'https://x.com/*/status/*', open }] })] });
    await tap('https://x.com/jack/status/20');
    assert.deepEqual(calls, [['browser', 'https://x.com/jack/status/20']], open);
  }
  for (const match of ['https://*.x.com/*/status/*', 'ftp://x.com/*', 'x.com/*/status/*']) {
    const { calls, tap } = world({ apps: [social({ opensLinks: [{ match, open: '/?post={url}' }] })] });
    await tap('https://x.com/jack/status/20');
    assert.deepEqual(calls, [['browser', 'https://x.com/jack/status/20']], match);
  }
});

test('when two apps claim a link, the more specific pattern wins', async () => {
  const reader = { id: 'x-reader', name: 'X reader', kind: 'wizard', url: '/x-reader/', status: 'running', opensLinks: [{ match: 'https://x.com/*/*/*', open: '/?u={url}' }] };
  const { calls, tap } = world({ apps: [reader, social()] });
  await tap('https://x.com/jack/status/20');
  assert.equal(calls[0][1], post('https://x.com/jack/status/20'));
});

test('Back or close while the app is being checked drops that link: nothing opens afterwards', async () => {
  for (const step of ['back', 'close']) {
    const { L, calls } = world();
    L.open('https://x.com/jack/status/20'); L[step]();
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(calls, [['fetch', post('https://x.com/jack/status/20')]], step);
    assert.equal(L.isOpen(), false, step);
  }
});

test('a newer link wins over one still being checked', async () => {
  const { calls, L } = world();
  L.open('https://x.com/jack/status/20'); L.open('https://example.com/a');
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(calls.filter(c => c[0] !== 'fetch'), [['browser', 'https://example.com/a']]);
});
