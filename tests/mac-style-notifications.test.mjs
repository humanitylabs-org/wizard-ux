// Notifications like a Mac (wizard-ux#2528, switch wizard/mac-style-notifications, off by default). Runs the real
// web/core/notify.js on the small DOM (tests/fixtures/mini-dom.mjs) and asks the real stylesheets for the cascade
// (tests/fixtures/mini-css.mjs): WosNotify's own cards, the shell's banners docking (switch on) and going back (off),
// Wizard for Mac's update bar as a card, and nothing at all while the switch is off. The real browser look at 1280 and
// 390 px is tests/qa-mac-notifications.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { parseCss, styleOf } from './fixtures/mini-css.mjs';
import { coreFeatures } from './fixtures/core-features.mjs';
import { between } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SRC = read('web/core/notify.js');
const ID = 'wizard/mac-style-notifications';
const nap = ms => new Promise(r => setTimeout(r, ms));

// A page: the mini DOM, a MutationObserver the test flushes by hand, and (optionally) the Mac bridge.
function page({ on = false, mac = null } = {}) {
  const doc = createDocument(), observers = [], winListeners = {};
  doc.readyState = 'complete';
  doc.body.innerHTML = '<div id="bar"><div class="bar-r"><button id="clock">9:41</button></div></div><div id="device"></div>';
  if (on) doc.documentElement.dataset.tweaks = 'wizard/other ' + ID;
  class MutationObserver {
    constructor(cb) { this.cb = cb; }
    observe(target, opts) { this.target = target; this.opts = opts; observers.push(this); }
    disconnect() { const i = observers.indexOf(this); if (i >= 0) observers.splice(i, 1); }
  }
  const calls = [];
  const win = {
    document: doc, MutationObserver, setTimeout, clearTimeout, console, Promise,
    addEventListener: (t, f) => (winListeners[t] ||= []).push(f),
  };
  if (mac) win.WizCore = { bridge: { native: () => 'mac', call: (m, p) => { calls.push(JSON.parse(JSON.stringify([m, p ?? {}]))); return Promise.resolve(mac(m, p)); } } };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC, win, { filename: 'web/core/notify.js' });
  return {
    win, doc, calls, N: win.WosNotify,
    stack: () => doc.querySelector('.wz-notify'),
    cards: () => doc.querySelectorAll('.wz-nx:not(.out)'),
    // the browser's MutationObserver, delivered: <html data-tweaks> changed
    tweaks: v => { doc.documentElement.dataset.tweaks = v; for (const o of [...observers]) if (o.opts.attributes) o.cb([{ attributeName: 'data-tweaks' }]); },
    emit: (t, detail) => (winListeners[t] || []).forEach(f => f({ detail })),
  };
}
// The shell's update banner, the way its own code makes it (core/os-update-flow.js renderBanner): one click listener.
function banner(doc, id = 'dvOsu') {
  const el = doc.createElement('div'); el.id = id; el.className = 'dv-update'; el.setAttribute('role', 'status'); el.dataset.shell = 'desktop';
  el.innerHTML = '<span class="dv-um">WizardOS 0.3.669 is ready</span><button type="button" class="later" data-osuf="later">Later</button><button type="button" data-osuf="go">Update now</button><button type="button" class="details">Details</button><button type="button" aria-label="Dismiss">×</button>';
  const got = [];
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) got.push(b.textContent); });
  return { el, got };
}

// (that the skin host's loader takes its module from core/ is tests/tweak-packages.test.mjs 'core features: ...', which runs the loader for every core feature)
test('the switch is a core feature, off by default, linked to its issue', () => {
  const m = coreFeatures[ID];
  assert.equal(m.id, ID); assert.equal(m.default, false); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2528']);
});

test('WosNotify: the same id replaces the card in place', async () => {
  const p = page();
  p.N.show({ id: 'u', title: 'Update', body: 'Downloading…', progress: 0.2 });
  p.N.show({ id: 'u', title: 'Update', body: 'Ready to restart' });
  assert.equal(p.cards().length, 1);
  assert.equal(p.cards()[0].querySelector('.wz-nx-body').textContent, 'Ready to restart');
  assert.equal(p.cards()[0].querySelector('.wz-nx-meter'), null, 'the replaced card has the new options only');
  const h = p.N.show({ id: 'u', title: 'Update', body: 'x', progress: true });
  assert.ok(p.cards()[0].querySelector('.wz-nx-meter.busy'), 'true = indeterminate');
  h.update({ progress: 0.5 }); assert.equal(p.cards()[0].querySelector('.wz-nx-meter').getAttribute('aria-valuenow'), '50');
});

test('WosNotify: a fourth plain notice drops the oldest plain one, never one waiting for an answer', () => {
  const p = page();
  p.N.show({ id: 'ask', title: 'Ask', actions: [{ label: 'OK' }] });
  p.N.show({ id: 'a', title: 'A' }); p.N.show({ id: 'b', title: 'B' }); p.N.show({ id: 'c', title: 'C' });
  assert.deepEqual(p.cards().map(c => c.dataset.id), ['c', 'b', 'ask'], 'newest on top, at most three, the oldest plain one gone');
});

test('WosNotify: ms closes it by itself; a run returning keep leaves it open, any other run closes it; × closes it', async () => {
  const p = page();
  p.N.show({ id: 't', title: 'Copied', ms: 20 });
  await nap(40); assert.equal(p.cards().length, 0, 'closed after ms');
  let ran = 0;
  p.N.show({ id: 'k', title: 'Keep', actions: [{ label: 'Again', run: () => { ran++; return 'keep'; } }, { label: 'Done', run: () => { ran++; } }] });
  p.cards()[0].querySelector('[data-a="0"]').click();
  assert.equal(ran, 1); assert.equal(p.cards().length, 1, "'keep' keeps it open");
  p.cards()[0].querySelector('[data-a="1"]').click();
  assert.equal(ran, 2); assert.equal(p.cards().length, 0, 'closed');
  let closed = 0;
  p.N.show({ id: 'x', title: 'X', onClose: () => closed++ });
  p.cards()[0].querySelector('.wz-nx-x').click();
  assert.equal(p.cards().length, 0); assert.equal(closed, 1);
  await nap(300); assert.equal(p.doc.querySelectorAll('.wz-nx').length, 0, 'gone from the page after its slide-out');
});

test('switch on: a banner its own code places goes into the stack, and its buttons still reach its own handler', async () => {
  const p = page({ on: true }); await nap(5);
  const bar = p.doc.querySelector('#bar .bar-r'), device = p.doc.getElementById('device');
  const { el, got } = banner(p.doc);
  assert.equal(p.N.place(el, bar, { first: true }), true);
  assert.equal(el.parentElement, p.stack()); assert.ok(el.classList.contains('wz-nx-dock'));
  for (const b of el.querySelectorAll('button')) b.click();
  assert.deepEqual(got, ['Later', 'Update now', 'Details', '×']);
  const web = banner(p.doc, 'dvWeb'); p.N.place(web.el, device);
  assert.deepEqual(p.stack().children.map(c => c.id), ['dvWeb', 'dvOsu'], 'newest on top');
  // placed and removed again by its own code in one go (web-update.js when the Home pop-up carries the reload): it
  // stays gone, also when the switch is turned later, never brought back as a second card
  const gone = banner(p.doc, 'dvUpdate'); p.N.place(gone.el, device); gone.el.remove();
  p.tweaks('wizard/other'); p.tweaks(ID);
  assert.equal(gone.el.parentElement, null); assert.equal(p.stack().querySelectorAll('.dv-update').length, 2);
  // switched off: each goes back where its own code put it (first in the top bar, at the end of the device)
  let moved = [];
  const pop = p.doc.createElement('div'); pop.className = 'osu-pop'; p.N.place(pop, p.doc.body, { moved: on => moved.push(on) });
  assert.equal(pop.parentElement, p.stack()); assert.deepEqual(moved, [true], 'its own code is told where it went');
  p.tweaks('wizard/other');
  assert.equal(el.parentElement, bar); assert.equal(bar.firstElementChild, el);
  assert.equal(web.el.parentElement, device); assert.equal(pop.parentElement, p.doc.body);
  assert.ok(!el.classList.contains('wz-nx-dock')); assert.deepEqual(moved, [true, false]);
  // switched on again: back in the stack
  p.tweaks(ID); assert.equal(el.parentElement, p.stack()); assert.equal(pop.parentElement, p.stack());
});

test('the real banners place themselves: #dvUpdate (device.js), #dvOsu (os-update-flow.js), #dvWeb (web-update.js), the Home pop-up (os-updates.js)', () => {
  // Each banner's own code calls WosNotify.place where it used to append, with a fallback when WosNotify is absent:
  // those lines, cut out of the real files, run with the switch on, off, and without WosNotify; off and without, each
  // lands where it always did.
  const slices = {
    'web/device.js': ["const at = $('#device')", "\n      el.addEventListener", '#device'],
    'web/core/os-update-flow.js': ["const at = shell === 'desktop'", "\n      el.addEventListener", '#bar .bar-r'],
    'web/core/web-update.js': ['const at = H.mount?.()', "\n      el.addEventListener", '#device'],
    'web/core/os-updates.js': ['if (!window.WosNotify?.place?.(popEl', '\n      }', 'body'],
  };
  for (const [file, [from, to, home]] of Object.entries(slices)) {
    const code = between(read(file), from, to);
    for (const on of [true, false, null]) {
      const p = page({ on: !!on });
      const doc = p.doc, el = doc.createElement('div'), popEl = el;
      el.className = 'dv-update';
      const env = { window: on === null ? {} : p.win, document: doc, el, popEl, shell: 'desktop', H: { mount: () => doc.getElementById('device'), prepend: true }, place: () => {}, makeRoom: () => {}, $: s => doc.querySelector(s) };
      vm.runInNewContext(code, env);
      if (on) assert.equal(el.parentElement, p.stack(), `${file} on: in the stack`);
      else assert.equal(el.parentElement, doc.querySelector(home), `${file} ${on === null ? 'without WosNotify' : 'off'}: where it always went`);
    }
  }
});

const NOTICE = { text: 'Update 0.8.51 available — ready to restart', state: 'ready', button: 'Update and restart', buttonEnabled: true, later: true, laterEnabled: true };
test('switch on, in the Mac window: the bar\'s notice is a "Wizard for Mac" card whose buttons call the bar\'s own', async () => {
  const p = page({ on: true, mac: m => (m === 'updates.notices' || m === 'updates.action' ? { installed: '0.8.50', notice: NOTICE } : null) });
  await nap(10);
  assert.deepEqual(p.calls[0], ['updates.notices', { on: true }]);
  const card = p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]');
  assert.equal(card.querySelector('.wz-nx-top b').textContent, 'Wizard for Mac');
  assert.equal(card.querySelector('.wz-nx-body').textContent, NOTICE.text);
  assert.deepEqual(card.querySelectorAll('.wz-nx-acts button').map(b => b.textContent), ['Later', 'Update and restart']);
  card.querySelector('.wz-nx-acts button.p').click(); await nap(5);
  assert.deepEqual(p.calls.at(-1), ['updates.action', {}]);
  assert.ok(p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]:not(.out)'), 'kept open: the app answers with its next notice');
  card.querySelector('.wz-nx-acts button').click(); await nap(5);
  assert.deepEqual(p.calls.at(-1), ['updates.later', {}]);
  // the app's next status (wizard:app-update): with a notice it shows again, without one the card closes
  p.emit('wizard:app-update', { installed: '0.8.50', notice: { ...NOTICE, text: 'Downloading 0.8.51…', state: 'downloading', button: '', later: false } });
  assert.equal(p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]:not(.out) .wz-nx-body').textContent, 'Downloading 0.8.51…');
  p.emit('wizard:app-update', { installed: '0.8.50' });
  assert.equal(p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]:not(.out)'), null, 'no notice: closed');
  p.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
  p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]:not(.out) .wz-nx-x').click(); await nap(5);
  assert.deepEqual(p.calls.at(-1), ['updates.dismiss', {}]);
  // switched off: the card goes and the bar is handed back to the app
  p.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
  p.tweaks(''); await nap(5);
  assert.deepEqual(p.calls.at(-1), ['updates.notices', { on: false }]);
  assert.equal(p.doc.querySelector('.wz-nx[data-id="wizard-for-mac"]:not(.out)'), null);
});

test('switch on, an older Mac app (no answer, or no status): nothing shows and its own bar stays', async () => {
  for (const answer of [null, undefined, {}, 'ok']) {
    const p = page({ on: true, mac: () => answer }); await nap(10);
    assert.deepEqual(p.calls.map(c => c[0]), ['updates.notices']);
    p.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
    assert.equal(p.cards().length, 0, `answer ${JSON.stringify(answer)}: never claimed, so no card`);
  }
  const fails = page({ on: true, mac: () => Promise.reject(new Error('Unknown method')) }); await nap(10);
  fails.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
  assert.equal(fails.cards().length, 0);
});

test('switch off: no docking, no updates.notices call, and the toasts keep today\'s rules', async () => {
  const p = page({ mac: () => ({ installed: '0.8.50', notice: NOTICE }) }); await nap(10);
  assert.deepEqual(p.calls, [], 'the Mac app keeps its bar');
  const { el } = banner(p.doc); p.N.place(el, p.doc.querySelector('#bar .bar-r'), { first: true });
  assert.equal(el.parentElement, p.doc.querySelector('#bar .bar-r')); assert.equal(p.stack(), null, 'off: nothing docks, no stack');
  assert.ok(!el.classList.contains('wz-nx-dock'));
  p.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
  assert.equal(p.cards().length, 0);
  // the cascade: every toast property is main's with the switch off, and Wizard's material with it on
  const notify = parseCss(read('web/core/notify.css'));
  const cases = [
    ['desktop', 'web/desktop/desktop.css', '#device', 'on'], ['phone', 'web/styles.css', '#device', 'show'],
  ];
  for (const [shell, file, wrap, cls] of cases) {
    const own = parseCss(read(file)), d = createDocument();
    d.documentElement.setAttribute('data-shell', shell);
    d.body.innerHTML = `<div id="${wrap.slice(1)}" class="device"><div id="toast" class="toast ${cls}" role="status">Copied</div></div>`;
    const t = d.getElementById('toast');
    for (const prop of ['left', 'right', 'top', 'transform', 'background', 'border-radius', 'z-index'])
      assert.equal(styleOf(t, [own, notify], prop), styleOf(t, [own], prop), `${shell} off: toast ${prop} as on main`);
    d.documentElement.setAttribute('data-tweaks', ID);
    assert.equal(styleOf(t, [own, notify], 'background'), 'var(--wz-nx-bg)', `${shell} on: Wizard's material`);
    assert.notEqual(styleOf(t, [own, notify], 'top'), styleOf(t, [own], 'top'), `${shell} on: it moves`);
  }
  for (const [file, cls] of [['web/store/store.css', 'toast on'], ['web/setup/setup.css', 'toast']]) {
    const css = parseCss(read(file)), d = createDocument(); d.body.innerHTML = `<div id="toast" class="${cls}">Saved</div>`;
    const t = d.getElementById('toast'), before = ['left', 'right', 'top', 'transform', 'background'].map(k => styleOf(t, [css], k));
    d.documentElement.setAttribute('data-tweaks', ID);
    assert.equal(styleOf(t, [css], 'right'), '10px', `${file} on: top right`);
    d.documentElement.removeAttribute('data-tweaks');
    assert.deepEqual(['left', 'right', 'top', 'transform', 'background'].map(k => styleOf(t, [css], k)), before);
    assert.ok(!/\bright: 10px/.test(before.join(' ')), `${file} off: not top right`);
  }
});

test('the docked banners outrank their own placement with no !important, and only inside the stack with the switch on', () => {
  const notify = parseCss(read('web/core/notify.css')), own = parseCss(read('web/core/update-banner.css'));
  const marks = notify.flatMap(r => Object.entries(r.decls).filter(([, d]) => d.important).map(([k]) => k));
  assert.deepEqual(marks, [], 'no !important: the Home pop-up drops its own inline bottom while docked');
  const d = createDocument(); d.documentElement.setAttribute('data-shell', 'desktop'); d.documentElement.setAttribute('data-tweaks', ID);
  d.body.innerHTML = '<div class="wz-notify"><div id="dvWeb" class="dv-update web wz-nx-dock" data-shell="desktop"><div class="dv-wtop"><span class="dv-um">Wizard update ready</span><button data-web="go">Update</button></div></div></div>'
    + '<div id="bar"><div class="bar-r"><div id="dvOsu" class="dv-update" data-shell="desktop"><span class="dv-um">x</span></div></div></div>';
  const web = d.getElementById('dvWeb'), osu = d.getElementById('dvOsu');
  assert.equal(styleOf(web, [own, notify], 'position'), 'relative');
  assert.equal(styleOf(web, [own, notify], 'background'), 'var(--wz-nx-bg)');
  assert.equal(styleOf(web, [own, notify], 'flex-direction'), 'column');
  assert.equal(styleOf(osu, [own, notify], 'position'), styleOf(osu, [own], 'position'), 'not docked: its own rules');
  d.documentElement.removeAttribute('data-tweaks');
  assert.equal(styleOf(web, [own, notify], 'background'), styleOf(web, [own], 'background'), 'switch off: no restyle');
});
