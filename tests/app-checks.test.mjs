// Settings → Schedules → App checks (wizard-agent-service issue 1035, switch wizard/scheduled-app-checks): the real
// module over a fake owner door. Off it draws and asks nothing; every request goes to the App Manager's door.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const settle = async (f, what) => { const until = Date.now() + 3000; while (!f()) { if (Date.now() > until) throw Error('did not settle: ' + what); await new Promise(r => setTimeout(r, 5)); } };
const SW = 'wizard/scheduled-app-checks';
const APPS = [{ id: 'money', name: 'Money', actions: [{ tool: 'balance', title: 'Balance', description: 'One account', inputs: [
  { name: 'account', type: 'string', label: 'account', description: '', required: true, account: true, choices: ['demo-1', 'demo-2'] }, { name: 'days', type: 'integer', label: 'days', description: '', required: false, account: false }] }] }];
const FIELDS = [{ path: ['balance'], label: 'Balance', value: 120.5 }, { path: ['who'], label: 'Who', value: '<b>x</b>' }];

function box({ on = true } = {}) {
  const calls = [], checks = [], notes = [], answers = {};
  let feature, renders = 0;
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const s = { console, URL, WeakMap, Date, JSON, Error, Object, String, Number, Promise, setTimeout, clearTimeout, crypto: globalThis.crypto, Math, Set, location: { href: 'https://box.example/wizard-os-home/' }, requestAnimationFrame: f => f(),
    document: { currentScript: { src: 'https://box.example/wizard-os-home/core/app-checks.js' }, documentElement: { dataset: { tweaks: on ? SW : '' } }, activeElement: null },
    WosSchedules: { whenText: w => 'Every day ' + w.cron },
    fetch: async (url, init) => {
      const body = init.method ? JSON.parse(init.body) : { op: new URL(url).searchParams.get('op') }; calls.push({ url: String(url), headers: init.headers, method: init.method, body });
      if (answers[body.op]) return answers[body.op]();
      if (body.op === 'list') return reply(200, { checks: checks.slice(), notifications: true });
      if (body.op === 'actions') return reply(200, { apps: APPS });
      if (body.op === 'preview') return reply(200, { fields: FIELDS });
      if (body.op === 'approve') { const c = { id: 'c1', enabled: true, stopped: null, appName: 'Money', title: 'Balance', nextRun: null, lastRun: null, ...body.check }; checks.splice(0, 1, c); return reply(200, c); }
      if (body.op === 'pause') { checks[0] = { ...checks[0], enabled: false }; return reply(200, checks[0]); }
      if (body.op === 'remove') { checks.length = 0; return reply(200, { deleted: true }); }
      return reply(400, { error: 'x' });
    } };
  s.window = s; s.WosSettings = { register: f => { feature = f; }, refresh: () => {} };
  vm.runInNewContext(read('web/core/app-checks.js'), s);
  const ctx = { render: () => { renders++; }, root: { querySelector: () => null }, toast: (...a) => notes.push(a) };
  const page = () => { const d = createDocument(); d.body.innerHTML = feature.html(ctx); return d.body; };
  const act = (action, id = '') => feature.act(ctx, { closest: sel => sel === '[data-ac]' ? { dataset: { ac: action, acId: id } } : null });
  const type = (field, value) => feature.input(ctx, { closest: sel => sel === '[data-ac-field]' ? { dataset: { acField: field }, value } : null });
  const tick = (path, checked) => feature.input(ctx, { closest: sel => sel === '[data-ac-pick]' ? { dataset: { acPick: JSON.stringify(path) }, checked } : null });
  return { s, ctx, calls, checks, notes, answers, page, act, type, tick, reply, feature: () => feature };
}
const ops = b => b.calls.map(c => c.body.op);

test('off: not on the page and nothing is asked', () => {
  const b = box({ on: false });
  assert.equal(b.feature().page, 'schedules'); assert.equal(b.feature().available(), false);
  b.feature().enter(b.ctx); assert.deepEqual(b.calls, []);
});

test('the owner picks app, account and fields, approves once, and only that scope is sent, through the owner door', async () => {
  const b = box(); assert.equal(b.feature().available(), true);
  b.feature().enter(b.ctx); await settle(() => b.page().textContent.includes('No app checks yet'), 'list');
  b.act('new'); await settle(() => b.page().querySelector('[data-ac-field="app"]'), 'apps');
  b.type('app', 'money'); b.type('tool', 'balance');
  assert.equal(b.page().querySelector('[data-ac="approve"]'), null, 'nothing to approve before a field is picked');
  b.type('in:account', 'demo-1'); b.type('in:days', '7');
  b.act('look'); await settle(() => b.page().querySelectorAll('[data-ac-pick]').length === 2, 'preview');
  assert.equal(b.page().querySelectorAll('.ac-pick b b').length, 0, 'an app\'s words are text, never markup');
  b.tick(['balance'], true); b.type('in:account', 'demo-2');
  assert.equal(b.page().querySelector('[data-ac="approve"]'), null, 'another account is read again before it can be approved');
  assert.equal(b.page().querySelectorAll('[data-ac-pick]').length, 0);
  b.type('in:account', 'demo-1'); b.act('look'); await settle(() => b.page().querySelectorAll('[data-ac-pick]').length === 2, 'second preview');
  b.tick(['balance'], true); b.type('timing', '0 8 * * *'); b.type('notify', 'changed');
  assert.match(b.page().textContent, /You approve only this: read “Balance” from Money and tell you Balance/);
  b.act('approve'); await settle(() => b.checks.length && !b.page().querySelector('.sc-sheet'), 'approved');
  assert.deepEqual(b.calls.find(c => c.body.op === 'approve').body.check, { name: 'Money · Balance', app: 'money', tool: 'balance', input: { account: 'demo-1', days: 7 },
    fields: [{ path: ['balance'], label: 'Balance' }], notify: 'changed', when: { cron: '0 8 * * *' } });
  const door = 'https://box.example/wizard-os-home/store-install/_app-checks';
  for (const c of b.calls) {
    if (['list', 'actions'].includes(c.body.op)) { assert.equal(c.url, door + '?op=' + c.body.op); assert.equal(c.method, undefined, 'a read is a GET: the write guard would answer a repeated POST from its cache'); }
    else { assert.equal(c.url, door); assert.equal(c.method, 'POST'); assert.equal(c.headers['X-Wizard-Store'], '1'); }
  }
  const keys = b.calls.filter(c => c.method).map(c => c.headers['Idempotency-Key']);
  assert.ok(keys.every(Boolean)); assert.equal(new Set(keys).size, keys.length, 'one key per tap');
  b.act('toggle', 'c1'); await settle(() => b.page().querySelector('[data-ac="toggle"]').getAttribute('aria-checked') === 'false', 'paused');
  b.act('remove', 'c1'); assert.ok(b.page().querySelector('[role="alertdialog"]')); assert.equal(b.feature().back(b.ctx), true); assert.equal(b.feature().back(b.ctx), false);
});

test('a stopped check says why and can only be approved again', async () => {
  const b = box();
  b.checks.push({ id: 'c1', name: 'Balance', app: 'money', appName: 'Money', tool: 'balance', title: 'Balance', input: { account: 'demo-1' }, fields: [FIELDS[0]], notify: 'always', when: { cron: '0 9 * * *' }, enabled: false, stopped: 'Stopped: the app changed this action since you approved it', lastRun: null, nextRun: null });
  await b.s.WosAppChecks.load();
  const page = b.page();
  assert.match(page.textContent, /the app changed this action/); assert.match(page.textContent, /Approve again/);
  assert.equal(page.querySelector('[data-ac="toggle"]'), null); assert.equal(page.querySelector('[data-ac="run"]'), null);
});

test('refusals are shown in plain words; an older Wizard is named as such', async () => {
  const b = box();
  b.answers.list = () => b.reply(403, { error: 'changes are refused from this Wizard itself' });
  await b.s.WosAppChecks.load(); assert.match(b.page().textContent, /refused from this Wizard itself/);
  b.answers.list = () => b.reply(400, { error: 'bad app id' });
  b.s.setTimeout = f => { f(); }; await b.s.WosAppChecks.load();
  assert.match(b.page().textContent, /need the newest Wizard/);
  assert.ok(ops(b).every(op => op === 'list'));
});

const slow = () => ({ id: 'c1', name: 'Balance', app: 'money', appName: 'Money', tool: 'balance', title: 'Balance', input: {}, fields: [FIELDS[0]], notify: 'always', when: { cron: '0 9 * * *' }, enabled: true, stopped: null, lastRun: null, nextRun: null });
const fast = b => { b.waits = []; b.s.setTimeout = (f, ms) => { b.waits.push(ms); return setTimeout(f, 1); }; };
test('a slow run is read with growing gaps until it is done, then no more', async () => {
  const b = box(); fast(b); b.checks.push(slow());
  b.feature().enter(b.ctx); await settle(() => b.page().querySelector('[data-ac="run"]'), 'list');
  b.answers.run = () => { b.checks[0] = { ...b.checks[0], lastRun: { scheduledFor: 'x', outcome: 'running' } }; return b.reply(200, b.checks[0]); };
  b.act('run', 'c1');
  await settle(() => ops(b).filter(o => o === 'list').length >= 5, 'polling');
  assert.match(b.page().textContent, /Checking…/); assert.ok(b.page().querySelector('[data-ac="run"]').hasAttribute('disabled'));
  assert.deepEqual(b.waits.slice(0, 3), [700, 1000, 1500]);
  b.checks[0] = { ...b.checks[0], lastRun: { scheduledFor: 'x', finishedAt: '2026-12-27T10:00:00Z', outcome: 'notified', result: [{ label: 'Balance', value: 7 }] } };
  await settle(() => /Balance: 7/.test(b.page().textContent), 'result');
  const n = b.calls.length; await new Promise(r => setTimeout(r, 40)); assert.equal(b.calls.length, n);
});

test('nothing is asked after the page is left; coming back reads it again', async () => {
  const b = box(); fast(b); b.checks.push({ ...slow(), lastRun: { scheduledFor: 'x', outcome: 'running' } });
  b.feature().enter(b.ctx); await settle(() => b.calls.length > 2, 'polling');
  b.feature().leave(b.ctx); await new Promise(r => setTimeout(r, 20));
  const n = b.calls.length; await new Promise(r => setTimeout(r, 40)); assert.equal(b.calls.length, n);
  b.checks[0] = { ...b.checks[0], lastRun: { scheduledFor: 'x', finishedAt: '2026-12-27T10:00:00Z', outcome: 'notified', result: [{ label: 'Balance', value: 9 }] } };
  b.feature().enter(b.ctx); await settle(() => /Balance: 9/.test(b.page().textContent), 'read again');
});

test('a scheduled time that comes while the page is open is read then', async () => {
  const b = box(); fast(b); b.checks.push({ ...slow(), nextRun: new Date(Date.now() + 60000).toISOString() });
  b.feature().enter(b.ctx); await settle(() => b.waits.length, 'armed');
  assert.ok(b.waits[0] > 55000 && b.waits[0] <= 60500);
  b.feature().leave(b.ctx);
});

test('a pause of the shell itself is said in words, and closing a sheet does not wait for a slow app', async () => {
  const b = box(); b.checks.push(slow());
  b.feature().enter(b.ctx); await settle(() => b.page().querySelector('[data-ac="run"]'), 'list');
  b.answers.run = () => b.reply(429, { error: { code: 'write_paused', message: 'Wizard paused this write for 30 s' } });
  b.act('run', 'c1'); await settle(() => /Wizard paused this write for 30 s/.test(b.page().textContent), 'message');
  assert.doesNotMatch(b.page().textContent, /object Object/);
  let answer; b.answers.actions = () => new Promise(r => { answer = r; });
  b.act('new'); await settle(() => answer, 'asked'); b.act('close');
  assert.equal(b.page().querySelector('[data-ac="new"]').hasAttribute('disabled'), false);
  answer(b.reply(500, {})); await new Promise(r => setTimeout(r, 10));
  assert.doesNotMatch(b.page().textContent, /Could not reach/);
});
