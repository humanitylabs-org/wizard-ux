// The update banner's Open <app> way out of an app's unsaved-work hold (wizard-ux issue 2192, switch
// wizard/update-hold-open, off by default): the real web/core/web-update.js in node:vm with a synthetic document.
// Browser run of the same on both shells: tests/qa-update-hold-open.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ID = 'wizard/update-hold-open';
function fixture({ on = true, canOpen = true } = {}) {
  const els = new Map(), intervals = new Map(), timeouts = []; let id = 0;
  const f = { busy: false, revision: 'a'.repeat(40), plan: { ok: true, blocking: [], capture: { safe: true } }, reloads: 0, opened: [], toasts: [] };
  const element = () => ({ dataset: {}, classList: { toggle() {} }, setAttribute() {}, addEventListener() {},
    remove() { els.delete(this.id); }, set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html || ''; } });
  const body = { appendChild(e) { if (e.id) els.set(e.id, e); }, prepend(e) { this.appendChild(e); } };
  const document = { currentScript: { src: 'https://synthetic.invalid/wizard-os-home/core/web-update.js' }, body, documentElement: { dataset: { tweaks: on ? 'wizard/other ' + ID : 'wizard/other' } },
    querySelector: () => null, querySelectorAll: () => [], getElementById: n => els.get(n), createElement: element, addEventListener() {} };
  const window = { WizAppServices: { update: { announce() {}, reloadPlan: () => f.plan } }, WizAppCapture: { staleTakes: () => f.takes || [] },
    WizCore: { apps: () => ({ APPS: [{ id: 'wisdom', name: 'Wisdom' }, { id: 'recorder', name: 'Recorder' }] }) },
    WizCanOpen: id => canOpen && id === 'wisdom', WizOpenApp: id => { f.opened.push(id); return true; } };
  const context = { window, document, URL, Date, navigator: { onLine: true }, location: { href: 'https://synthetic.invalid/wizard-os-home/', reload() { f.reloads++; } },
    fetch: async () => ({ ok: true, text: async () => f.revision, json: async () => ({ updates: [] }) }),
    setInterval(fn, ms) { const n = ++id; intervals.set(n, { fn, ms }); return n; }, clearInterval(n) { intervals.delete(n); },
    setTimeout(fn, ms) { timeouts.push({ fn, ms }); return ++id; }, clearTimeout() {}, addEventListener() {} };
  vm.runInNewContext(readFileSync(new URL('../web/core/web-update.js', import.meta.url), 'utf8'), context);
  f.web = window.WizWebUpdate; f.doc = document;
  f.web.init({ shell: 'phone', mount: () => body, busy: () => f.busy, toast: (...a) => f.toasts.push(a) });
  f.show = async () => { await f.web.check(true); f.revision = 'b'.repeat(40); await f.web.check(true); };
  f.html = () => els.get('dvWeb')?.innerHTML || '';
  f.hold = reason => { f.plan = { ok: false, blocking: [{ source: 'frame', appId: 'wisdom', kind: 'work', reason, keepable: false }], capture: { safe: true } }; f.web.render(); };
  return f;
}

test('switch off: today\'s banner, no Open button, the app\'s reason is not shown', async () => {
  const f = fixture({ on: false }); await f.show();
  f.hold('Wisdom discussion draft or reply');
  assert.equal(f.web.reloadStatus().reason, 'Wisdom has unsaved work.');
  assert.equal(f.web.reloadStatus().openApp, '');
  assert.doesNotMatch(f.html(), /data-web-rescue="open"|Open Wisdom/);
  assert.equal(f.web.rescueHtml('osu'), '');
});

test('switch on: a background app\'s Draft hold gets Open <App>; tapping it opens that app; Reload stays held', async () => {
  const f = fixture(); await f.show();
  f.hold('Draft');
  assert.equal(f.web.reloadStatus().reason, 'Wisdom has unsaved work.');
  assert.match(f.html(), /<button type="button" data-web-rescue="open"[^>]*>Open Wisdom<\/button>/);
  assert.match(f.web.rescueHtml('osu'), /data-osu="rescue-open"[^>]*>Open Wisdom</);
  assert.equal(await f.web.rescue('open'), true);
  assert.deepEqual(f.opened, ['wisdom']);
  assert.equal(f.web.reload('tap'), false); assert.equal(f.reloads, 0, 'the hold is never dropped');
  // 2. The app releases: the next tap reloads, as today.
  f.plan = { ok: true, blocking: [], capture: { safe: true } }; f.web.render();
  assert.doesNotMatch(f.html(), /Open Wisdom/);
  assert.equal(f.web.reload('tap'), true);
  await new Promise(r => setTimeout(r, 0));
});

test('switch on: the hold\'s own plain words are said; generic and technical reasons keep the plain line', async () => {
  const f = fixture(); await f.show();
  const cases = [
    ['Wisdom discussion draft or reply', 'Wisdom has unsaved work: discussion draft or reply.'],
    ['Wisdom unsent request', 'Wisdom has unsaved work: unsent request.'],
    ['Wisdom library import/update', 'Wisdom has unsaved work: library import/update.'],
    ['Unsaved note', 'Wisdom has unsaved work: Unsaved note.'],
    ['Draft', 'Wisdom has unsaved work.'], ['Unsaved work', 'Wisdom has unsaved work.'], ['', 'Wisdom has unsaved work.'],
    ['task_save:42', 'Wisdom has unsaved work.'], ['draftState pending', 'Wisdom has unsaved work.'], ['https://x.test/a', 'Wisdom has unsaved work.'],
    ['<b>x</b>', 'Wisdom has unsaved work.'], ['x'.repeat(80), 'Wisdom has unsaved work.'], ['id 123456', 'Wisdom has unsaved work.'],
  ];
  for (const [reason, line] of cases) { f.hold(reason); assert.equal(f.web.reloadStatus().reason, line, JSON.stringify(reason)); }
});

test('switch on: recordings, saves, sends, the host\'s own work and unopenable apps get no Open button', async () => {
  const f = fixture(); await f.show();
  const none = (plan, why) => { f.plan = plan; f.web.render(); assert.equal(f.web.reloadStatus().openApp, '', why); assert.doesNotMatch(f.html(), /Open Wisdom/, why); };
  none({ ok: false, blocking: [{ source: 'frame', appId: 'wisdom', kind: 'capture', reason: 'Recording' }], capture: { safe: true } }, 'a recording hold');
  none({ ok: false, blocking: [{ source: 'capture', appId: 'recorder', kind: 'capture', reason: 'capture' }, { source: 'frame', appId: 'wisdom', kind: 'work', reason: 'Draft' }], capture: { safe: false } }, 'a recording first');
  none({ ok: false, blocking: [{ source: 'frame', appId: 'wisdom', kind: 'work', reason: 'Saving' }], capture: { safe: true } }, 'a save in flight');
  none({ ok: false, blocking: [{ source: 'frame', appId: 'wisdom', kind: 'work', reason: 'Sending' }], capture: { safe: true } }, 'a send in flight');
  f.busy = true; none({ ok: false, blocking: [{ source: 'frame', appId: 'wisdom', kind: 'work', reason: 'Draft' }], capture: { safe: true } }, 'the host\'s own work');
  f.busy = false;
  const g = fixture({ canOpen: false }); await g.show(); g.hold('Draft');
  assert.equal(g.web.reloadStatus().openApp, ''); assert.equal(g.web.reloadStatus().reason, 'Wisdom has unsaved work.');
});

test('the Home update pop-up\'s Open button runs the same action', async () => {
  const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
  const calls = [], web = { rescue: a => { calls.push(a); return true; }, reloadStatus: () => ({}), rescueHtml: () => '' };
  const window = { innerHeight: 874, localStorage: { getItem: () => null, setItem() {} }, WizWebUpdate: web, __wos: { idx: 1, sheet: null, desks: [{ wins: [] }], toast() {} } };
  const document = { body: { appendChild() {} }, hidden: false, currentScript: { src: 'https://box/wizard-os-home/core/os-updates.js' },
    createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, addEventListener() {}, remove() {} }), querySelector: () => null, addEventListener() {} };
  const fetch = async () => ({ ok: true, json: async () => ({}) });
  new Function('window', 'document', 'fetch', 'location', 'setInterval', 'clearInterval', src)(window, document, fetch, { href: 'https://box/wizard-os-home/', reload() {} }, () => 0, () => {});
  const tap = what => window.WosUpdates.act({ closest: s => s === '[data-osu]' ? { dataset: { osu: what } } : null }, {});
  assert.equal(tap('rescue-open'), true);
  assert.deepEqual(calls, ['open']);
});
