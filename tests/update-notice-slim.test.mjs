// owner-correction: humanitylabs-org/wizard-ux#3301 · 2026-12-28 · "Too many big popups blocking the view here, can we make this more subtle and elegant?"
// The interface's update notice: one slim line that covers no app; why it waits and the choices only after a tap; never
// Open <app> for the app on screen; × until the next build. The real web/core/web-update.js on a mini-dom page.
// Browser run of the same on both shells: tests/qa-update-notice-slim.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { sheets } from './fixtures/w5-css.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const FREE = { ok: true, blocking: [], capture: { safe: true } };
const work = (...apps) => ({ ok: false, capture: { safe: true }, blocking: apps.map(a => ({ source: 'frame', appId: a, kind: 'work', reason: 'Draft' })) });

async function page({ shell = 'phone', plan = FREE, visible = [], takes = [], safe = false, tweaks = [], deploy = true } = {}) {
  const doc = createDocument({ url: 'https://synthetic.invalid/wizard-os-home/' });
  doc.documentElement.setAttribute('data-shell', shell);
  doc.body.innerHTML = '<div id="device" class="device"></div>';
  doc.currentScript = { src: 'https://synthetic.invalid/wizard-os-home/core/web-update.js' };
  const f = { plan, visible, reloads: 0, toasts: [], commits: [], timers: [], ticks: [], opened: [], rev: 'a'.repeat(40), doc, late: 0, changes: [], tweaks, heard: {}, fire: name => (f.heard[name] || []).forEach(fn => fn()) };
  const window = { WIZ_SAFE: safe, WosExperience: { get state() { return { tweaks: f.tweaks }; } }, WizAppCapture: { staleTakes: () => takes }, WizOpenApp: id => { f.opened.push(id); }, WizCanOpen: () => true,
    WizCore: { apps: () => ({ APPS: [{ id: 'notes', name: 'Notes' }, { id: 'wisdom', name: 'Wisdom' }] }) },
    WizAppServices: { update: { announce() {}, reloadPlan: () => f.plan, commitReload: (p, anyway) => f.commits.push([...anyway]),
      frames: () => ['notes', 'wisdom'].map(appId => ({ appId, visible: f.visible.includes(appId) })) } } };
  vm.runInNewContext(read('web/core/web-update.js'), { window, document: doc, URL, Date: class extends Date { static now() { return super.now() + f.late; } }, navigator: { onLine: true }, sessionStorage: { getItem: () => null, setItem() {} },
    location: { href: 'https://synthetic.invalid/wizard-os-home/index.html', pathname: '/wizard-os-home/index.html', reload() { f.reloads++; } },
    fetch: async () => ({ ok: true, text: async () => f.rev, json: async () => ({ updates: f.changes }) }),
    setInterval: (fn, ms) => { f.ticks.push({ fn, ms }); return f.ticks.length; }, clearInterval() {}, setTimeout: (fn, ms) => { f.timers.push({ fn, ms }); return f.timers.length; }, clearTimeout() {}, addEventListener: (name, fn) => { (f.heard[name] ||= []).push(fn); } });
  f.web = window.WizWebUpdate;
  f.web.init({ shell, mount: () => doc.getElementById('device'), busy: () => !!f.busy, toast: (...a) => f.toasts.push(a) });
  f.deploy = async c => { f.rev = c.repeat(40); await f.web.check(true); };
  await f.web.check(true); if (deploy) await f.deploy('b');
  f.el = () => doc.getElementById('dvWeb');
  f.labels = () => (f.el()?.querySelectorAll('button') || []).map(b => b.textContent);
  f.reason = () => f.el()?.querySelector('.wos-reload-reason')?.textContent || '';
  f.tap = sel => f.el().querySelector(sel).click();
  f.settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  f.burst = async () => { f.timers.filter(t => t.ms === 900).at(-1).fn(); await f.settle(); };
  f.second = async () => { for (const t of f.ticks.filter(x => x.ms === 1000)) t.fn(); await f.settle(); };
  return f;
}

for (const shell of ['phone', 'desktop']) test(`${shell}: one line until Update is tapped, then the reason and the choices`, async () => {
  const f = await page({ shell, plan: work('notes'), visible: ['notes'] });
  assert.equal(f.el().querySelector('.dv-um').textContent, 'Update ready');
  assert.deepEqual(f.labels(), ['Update', '×']); assert.equal(f.reason(), '');
  f.tap('[data-web="go"]');
  assert.equal(f.reason(), 'Notes has unsaved work.');
  assert.deepEqual(f.labels(), ['Update', '×', 'Once saved', 'Update anyway'], 'no Open Notes: Notes is the app on screen');
  assert.equal(f.toasts.length, 0, 'said once, in the notice, never in a second pop-up'); assert.equal(f.reloads, 0);
  f.plan = FREE; f.web.render();
  assert.equal(f.reason(), '', 'saved: one line again'); assert.deepEqual(f.labels(), ['Update', '×']);
});

test('an app that is not on screen still gets Open <app>; it goes once the app is in front', async () => {
  const f = await page({ plan: work('wisdom'), visible: ['notes'] });
  f.tap('[data-web="go"]'); assert.ok(f.labels().includes('Open Wisdom'));
  f.visible = ['wisdom']; await f.second(); assert.ok(!f.labels().includes('Open Wisdom'));
});

test('Once saved: waits on one line, updates by itself when the app has saved, once', async () => {
  const f = await page({ plan: work('notes'), visible: ['notes'] });
  f.tap('[data-web="go"]'); f.tap('[data-web-rescue="wait"]');
  assert.equal(f.el().querySelector('.dv-um').textContent, 'Updates once saved'); assert.deepEqual(f.labels(), ['Cancel']);
  await f.second(); assert.equal(f.reloads, 0, 'not while the work is unsaved');
  // However long that takes: no time-out, and never in the moment an app saves between two keystrokes.
  f.late += 30 * 60e3; await f.second(); assert.deepEqual(f.labels(), ['Cancel']); assert.equal(f.reloads, 0);
  f.plan = FREE; await f.second(); f.plan = work('notes'); f.late += 5000; await f.second(); assert.equal(f.reloads, 0, 'typing went on');
  f.plan = FREE; await f.second(); assert.equal(f.reloads, 0); f.late += 2100; await f.second(); assert.equal(f.reloads, 1);
});

test('every skin: a see-through button in the notice never takes the words of a filled one', async () => {
  const js = read('web/core/skins.js'), base = ['web/styles.css', 'web/core/update-banner.css', 'web/core/skins.css'].map(read);
  const skins = [...js.matchAll(/\{ id: '([a-z-]+)',(?: pkg: \{[^}]*dir: '([a-z]+)' \},)? name: '[^']*', who: '[^']*',\s*(?:orb|bg|t):/g)].map(m => [m[1], m[2]]);
  assert.ok(skins.some(s => s[0] === 'obsidian-light' && s[1] === 'obsidian') && skins.length >= 11, JSON.stringify(skins));
  const take = { id: 't', appId: 'recorder', startedAt: 1 }, stale = { ok: false, capture: { safe: false }, blocking: [{ source: 'capture', kind: 'capture', appId: 'recorder', reason: 'recording' }] };
  for (const shell of ['phone', 'desktop']) for (const state of ['asked', 'armed', 'details', 'rescue']) {
    const f = await page({ shell, plan: state === 'details' ? FREE : state === 'rescue' ? stale : work('wisdom'), visible: ['notes'], takes: state === 'rescue' ? [take] : [] });
    if (state === 'details') {
      f.changes = [{ before: 'a'.repeat(40), changes: [{ thread: '1', title: 'One' }, { thread: '2', title: 'Two' }] }];
      await f.deploy('c'); f.tap('[data-web="list"]'); assert.ok(f.el().querySelector('.dv-wr'));
    } else if (state !== 'rescue') f.tap('[data-web="go"]');
    if (state === 'armed') f.tap('[data-web-rescue="wait"]');
    if (state === 'rescue') { f.tap('[data-web="go"]'); await f.settle(); assert.ok(f.labels().includes('Discard')); }
    for (const [id, dir] of skins) {
      f.doc.documentElement.setAttribute('data-skin', id);
      const css = sheets([...base, ...(dir ? [read(`web/skins/${dir}/skin.css`)] : [])]);
      for (const b of f.el().querySelectorAll('button')) {
        const got = cascade(b, css), fill = got.background?.value, words = got.color?.value;
        if (fill === 'transparent') assert.doesNotMatch(words, /^var\(--(bg|wz-on-accent)/, `${shell} ${state} ${id}: ${b.textContent}`);
        else assert.match(words, /^var\(--(bg|wz-on-accent)/, `${shell} ${state} ${id}: ${b.textContent}`);
      }
    }
  }
});

test('Update anyway leaves only the named app\'s work behind', async () => {
  const f = await page({ plan: work('notes'), visible: ['notes'] });
  f.tap('[data-web="go"]'); f.tap('[data-web-rescue="anyway"]'); await f.settle(); await f.burst();
  assert.equal(f.reloads, 1); assert.deepEqual(f.commits, [['notes']]);
  // Another app's work, or a recording, that turns up after the tap still stops it.
  for (const later of [work('notes', 'wisdom'), { ok: false, capture: { safe: false }, blocking: [{ source: 'capture', kind: 'capture', appId: 'notes', reason: 'recording' }] }]) {
    const g = await page({ plan: work('notes'), visible: ['notes'] });
    g.tap('[data-web="go"]'); g.tap('[data-web-rescue="anyway"]'); await g.settle(); g.plan = later; await g.burst();
    assert.equal(g.reloads, 0); assert.deepEqual(g.commits, []);
  }
});

test('two apps with unsaved work are both named before either can be left behind', async () => {
  const f = await page({ plan: work('notes', 'wisdom') }); f.tap('[data-web="go"]');
  assert.equal(f.reason(), 'Notes and Wisdom have unsaved work.');
});

test('a recording, a save or send in flight and the shell\'s own work never offer the choices', async () => {
  const hold = (kind, reason, safe = true) => ({ ok: false, capture: { safe }, blocking: [{ source: 'frame', appId: 'notes', kind, reason }] });
  for (const plan of [hold('capture', 'Recording'), hold('work', 'Saving'), hold('work', 'Sending'), hold('work', 'voice note'), hold('work', 'Draft', false)]) {
    const f = await page({ plan }); f.tap('[data-web="go"]');
    assert.ok(f.reason(), JSON.stringify(plan)); assert.ok(!f.labels().some(l => /Once saved|anyway/.test(l)), JSON.stringify(plan));
  }
  const f = await page({ plan: work('notes') }); f.busy = true; f.tap('[data-web="go"]');
  assert.match(f.reason(), /^Wizard is sending audio/); assert.ok(!f.labels().some(l => /Once saved|anyway/.test(l)));
});

test('Details and the reason take turns: one thing open under the line at a time', async () => {
  const f = await page({ shell: 'desktop', plan: work('notes'), visible: ['notes'] });
  f.changes = [{ before: 'a'.repeat(40), changes: [{ thread: '1', title: 'One' }, { thread: '2', title: 'Two' }] }]; await f.deploy('c');
  const open = () => [!!f.el().querySelector('.dv-wl'), !!f.reason()];
  f.tap('[data-web="go"]'); assert.deepEqual(open(), [false, true]);
  f.tap('[data-web="list"]'); assert.deepEqual(open(), [true, false]);
  f.tap('[data-web="go"]'); assert.deepEqual(open(), [false, true]);
});

test('× hides it until the next build', async () => {
  const f = await page(); f.tap('[data-web="x"]');
  assert.equal(f.el(), null); f.web.render(); assert.equal(f.el(), null);
  await f.deploy('c'); assert.ok(f.el(), 'a newer build shows again');
});

test('the next build starts as one line again, whatever was tapped for the one before', async () => {
  const f = await page({ plan: work('notes'), visible: ['notes'] });
  f.tap('[data-web="go"]'); assert.ok(f.reason()); f.tap('[data-web="x"]');
  await f.deploy('c'); assert.equal(f.reason(), ''); assert.deepEqual(f.labels(), ['Update', '×']);
  f.tap('[data-web="x"]'); f.web.reload('tap');   // Settings' Update while the notice is hidden
  await f.deploy('d'); assert.equal(f.reason(), ''); assert.deepEqual(f.labels(), ['Update', '×']);
});

test('the phone makes room: the notice\'s height joins the inset every surface starts below, and leaves with it', async () => {
  const f = await page(), root = f.doc.documentElement;
  Object.defineProperty(f.el(), 'offsetHeight', { value: 34 }); f.web.render();
  assert.equal(root.style.getPropertyValue('--upd-h'), '40px'); assert.equal(root.dataset.updRow, '');
  const css = sheets([read('web/styles.css'), read('web/core/update-banner.css')]);
  assert.match(cascade(root, css)['--upd-top']?.value || '', /--nat-t/);
  f.tap('[data-web="x"]');
  assert.equal(root.style.getPropertyValue('--upd-h'), ''); assert.equal(root.dataset.updRow, undefined);
});

// Safe mode's sign (wizard-ux issue 3469, switch wizard/safe-mode-sign): the same line, with its own words.
const SIGN = [{ id: 'wizard/safe-mode-sign', on: true }];
const text = f => f.el()?.querySelector('.dv-um')?.textContent;

test('safe mode with the switch on: a lasting line with Start normally, no × and never a second line for an update', async () => {
  for (const shell of ['phone', 'desktop']) {
    const f = await page({ shell, safe: true, tweaks: SIGN, deploy: false });
    assert.equal(f.web.pending, false); assert.equal(text(f), 'Safe mode'); assert.deepEqual(f.labels(), ['Start normally']);
    f.changes = [{ before: 'a'.repeat(40), changes: [{ thread: '1', title: 'One' }] }]; await f.deploy('b');
    assert.equal(f.web.pending, true); assert.equal(f.doc.querySelectorAll('#dvWeb').length, 1);
    assert.equal(text(f), 'Safe mode'); assert.deepEqual(f.labels(), ['Start normally']);
    f.tap('[data-web="go"]'); assert.match(f.doc.querySelector('.wb-text').textContent, /^Starting/);
    await f.burst(); assert.equal(f.reloads, 1);
  }
});

test('Start normally loses nothing: it waits for unsaved work and for a recording, in its own words', async () => {
  const f = await page({ safe: true, tweaks: SIGN, deploy: false, plan: work('notes'), visible: ['notes'] });
  f.tap('[data-web="go"]'); assert.equal(f.reloads, 0);
  assert.equal(f.reason(), 'Notes has unsaved work.'); assert.deepEqual(f.labels(), ['Start normally', 'Once saved', 'Start anyway']);
  f.plan = FREE; await f.second(); assert.equal(f.reason(), '', 'saved: the reason goes by itself, with no update waiting');
  const r = await page({ safe: true, tweaks: SIGN, deploy: false, plan: { ok: false, recording: true, capture: { safe: false, waitForEnd: true }, blocking: [{ source: 'capture', kind: 'capture', appId: 'notes', reason: 'recording' }] } });
  r.tap('[data-web="go"]'); assert.equal(text(r), 'Starts after your recording'); assert.deepEqual(r.labels(), ['Cancel']);
  r.tap('[data-web="go"]'); assert.equal(text(r), 'Safe mode'); assert.equal(r.reloads, 0);
});

test('no sign with the switch off, or on a normal page; it follows the switch', async () => {
  assert.equal((await page({ safe: true, tweaks: [{ ...SIGN[0], on: false }], deploy: false })).el(), null);
  assert.equal((await page({ safe: false, tweaks: SIGN, deploy: false })).el(), null);
  const off = await page({ safe: true }); assert.equal(text(off), 'Update ready'); assert.deepEqual(off.labels(), ['Update', '×']);
  const f = await page({ safe: true, tweaks: [], deploy: false }); assert.equal(f.el(), null);
  f.tweaks = SIGN; f.fire('wos:experience'); assert.equal(text(f), 'Safe mode');
  f.tweaks = []; f.fire('wos:experience'); assert.equal(f.el(), null);
});
