// Notifications like a Mac (wizard-ux#2528, on for everyone since try-wizard#335). Runs the real web/core/notify.js on the
// small DOM (tests/fixtures/mini-dom.mjs) and asks the real stylesheets for the cascade (tests/fixtures/mini-css.mjs):
// WosNotify's own cards, the shell's banners docking, Wizard for Mac's update bar as a card, and the saved switch
// choice being cleared. The real browser look at 900, 1280, 1440 and 390 px is tests/qa-mac-notifications.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { parseCss, styleOf } from './fixtures/mini-css.mjs';
import { between } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SRC = read('web/core/notify.js');
const ID = 'wizard/mac-style-notifications';
const nap = ms => new Promise(r => setTimeout(r, ms));

// A page: the mini DOM and (optionally) the Mac bridge.
function page({ mac = null } = {}) {
  const doc = createDocument(), winListeners = {};
  doc.readyState = 'complete';
  doc.body.innerHTML = '<div id="bar"><div class="bar-r"><button id="clock">9:41</button></div></div><div id="device"></div>';
  const calls = [];
  const win = {
    document: doc, setTimeout, clearTimeout, console, Promise,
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

test('the switch is gone: a saved choice of it is cleared', () => {
  const state = { mix: { [ID]: true, 'wizard/other': true }, defaultsOff: [ID] };
  let written = null;
  vm.runInNewContext(between(read('web/core/experience.js'), 'const GONE = [', '// (wizard/app-rail'), { state, Store: { read: () => true, write: v => { written = v; } } });
  assert.deepEqual(JSON.parse(JSON.stringify(written)), { mix: { 'wizard/other': true }, defaultsOff: [] });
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

test('a banner its own code places goes into the stack, and its buttons still reach its own handler', () => {
  const p = page();
  const { el, got } = banner(p.doc);
  assert.equal(p.N.place(el), true);
  assert.equal(el.parentElement, p.stack()); assert.ok(el.classList.contains('wz-nx-dock'));
  for (const b of el.querySelectorAll('button')) b.click();
  assert.deepEqual(got, ['Later', 'Update now', 'Details', '×']);
  const phone = banner(p.doc, 'dvUpdate'); p.N.place(phone.el);
  assert.deepEqual(p.stack().children.map(c => c.id), ['dvUpdate', 'dvOsu'], 'newest on top');
  phone.el.remove();   // removed by its own code: it stays gone
  const pop = p.doc.createElement('div'); pop.className = 'osu-pop'; p.N.place(pop);
  assert.deepEqual(p.stack().children.map(c => c.id || c.className.split(' ')[0]), ['osu-pop', 'dvOsu']);
});

test('the real banners place themselves: #dvUpdate (device.js), #dvOsu (os-update-flow.js), the Home pop-up (os-updates.js); the slim #dvWeb line stays put', () => {
  // Each banner's own code puts it on the page: those lines, cut out of the real files, run with and without WosNotify.
  const slices = {
    'web/device.js': ["const at = $('#device')", "\n      el.addEventListener", '#device', true],
    'web/core/os-update-flow.js': ["const at = shell === 'desktop'", "\n      el.addEventListener", '#bar .bar-r', true],
    'web/core/os-updates.js': ['if (!window.WosNotify?.place?.(popEl', '\n      }', 'body', true],
    'web/core/web-update.js': ['const at = H.mount?.()', "\n      el.addEventListener", '#device', false],
  };
  for (const [file, [from, to, home, docks]] of Object.entries(slices)) {
    const code = between(read(file), from, to);
    for (const loaded of [true, false]) {
      const p = page();
      const doc = p.doc, el = doc.createElement('div'), popEl = el;
      el.className = 'dv-update';
      const env = { window: loaded ? p.win : {}, document: doc, el, popEl, shell: 'desktop', H: { mount: () => doc.getElementById('device'), prepend: true }, $: s => doc.querySelector(s) };
      vm.runInNewContext(code, env);
      if (loaded && docks) assert.equal(el.parentElement, p.stack(), `${file}: in the stack`);
      else assert.equal(el.parentElement, doc.querySelector(home), `${file}: where it always went`);
    }
  }
});

const NOTICE = { text: 'Update 0.8.51 available — ready to restart', state: 'ready', button: 'Update and restart', buttonEnabled: true, later: true, laterEnabled: true };
test('in the Mac window: the bar\'s notice is a "Wizard for Mac" card whose buttons call the bar\'s own', async () => {
  const p = page({ mac: m => (m === 'updates.notices' || m === 'updates.action' ? { installed: '0.8.50', notice: NOTICE } : null) });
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
});

test('an older Mac app (no answer, or no status): nothing shows and its own bar stays', async () => {
  for (const answer of [null, undefined, {}, 'ok']) {
    const p = page({ mac: () => answer }); await nap(10);
    assert.deepEqual(p.calls.map(c => c[0]), ['updates.notices']);
    p.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
    assert.equal(p.cards().length, 0, `answer ${JSON.stringify(answer)}: never claimed, so no card`);
  }
  const fails = page({ mac: () => Promise.reject(new Error('Unknown method')) }); await nap(10);
  fails.emit('wizard:app-update', { installed: '0.8.50', notice: NOTICE });
  assert.equal(fails.cards().length, 0);
});

test('the quick toast is Wizard\'s material, top right on the desktop and a banner on the phone', () => {
  const notify = parseCss(read('web/core/notify.css'));
  for (const [shell, file, cls] of [['desktop', 'web/desktop/desktop.css', 'on'], ['phone', 'web/styles.css', 'show']]) {
    const own = parseCss(read(file)), d = createDocument();
    d.documentElement.setAttribute('data-shell', shell);
    d.body.innerHTML = `<div id="device" class="device"><div id="toast" class="toast ${cls}" role="status">Copied</div></div>`;
    const t = d.getElementById('toast');
    assert.equal(styleOf(t, [own, notify], 'background'), 'var(--wz-nx-bg)', `${shell}: Wizard's material`);
    assert.notEqual(styleOf(t, [own, notify], 'top'), styleOf(t, [own], 'top'), `${shell}: it moves`);
  }
  for (const [file, cls] of [['web/store/store.css', 'toast on'], ['web/setup/setup.css', 'toast']]) {
    const css = parseCss(read(file)), d = createDocument(); d.body.innerHTML = `<div id="toast" class="${cls}">Saved</div>`;
    assert.equal(styleOf(d.getElementById('toast'), [css], 'right'), '10px', `${file}: top right`);
  }
});

test('the docked banners outrank their own placement with no !important; the slim update line keeps its own rules', () => {
  const notify = parseCss(read('web/core/notify.css')), own = parseCss(read('web/core/update-banner.css'));
  const marks = notify.flatMap(r => Object.entries(r.decls).filter(([, d]) => d.important).map(([k]) => k));
  assert.deepEqual(marks, []);
  const d = createDocument(); d.documentElement.setAttribute('data-shell', 'desktop');
  d.body.innerHTML = '<div class="wz-notify"><div id="dvOsu" class="dv-update wz-nx-dock" data-shell="desktop"><span class="dv-um">x</span></div></div>'
    + '<div id="bar"><div class="bar-r"><div id="dvWeb" class="dv-update web" data-shell="desktop"><div class="dv-wtop"><span class="dv-um">Update ready</span></div></div></div></div>';
  const web = d.getElementById('dvWeb'), osu = d.getElementById('dvOsu');
  assert.equal(styleOf(osu, [own, notify], 'position'), 'relative');
  assert.equal(styleOf(osu, [own, notify], 'background'), 'var(--wz-nx-bg)');
  assert.equal(styleOf(web, [own, notify], 'background'), styleOf(web, [own], 'background'));
});

test('a docked banner keeps its icon tile: the ↑ mark, and none while busy', () => {
  const rules = parseCss(read('web/core/notify.css'));
  const content = v => rules.filter(r => r.decls.content?.value === v).map(r => JSON.stringify(r)).join();
  assert.match(content('"↑"'), /dvOsu/);
  assert.match(content('""'), /osu-pill-busy/);
  assert.ok(rules.some(r => r.decls.width?.value === '32px' && /dv-ui/.test(JSON.stringify(r))), 'the tile rule itself');
});

test('a one-app window shows the stack too: its rule that hides the rest of #device leaves the notices', () => {
  const css = parseCss(read('web/core/home-screen-apps.css')), d = createDocument();
  d.documentElement.setAttribute('data-app-session', 'wizard-notes');
  d.body.innerHTML = '<div id="device"><div class="wz-notify"></div><div id="other"></div></div>';
  assert.equal(styleOf(d.querySelector('#other'), [css], 'display'), 'none');
  assert.notEqual(styleOf(d.querySelector('.wz-notify'), [css], 'display'), 'none');
});

test("the phone's toast lies over the cards, so its Undo can be tapped while one waits", () => {
  const notify = parseCss(read('web/core/notify.css'));
  const cards = +notify.find(r => r.decls.position?.value === 'fixed' && r.decls['z-index'])?.decls['z-index'].value;
  for (const session of [false, true]) {
    const d = createDocument(); if (session) d.documentElement.setAttribute('data-app-session', 'wizard-notes');
    d.body.innerHTML = '<div id="device"><div id="toast" class="toast show">Undo</div></div>';
    assert.ok(+styleOf(d.getElementById('toast'), [parseCss(read('web/styles.css')), notify], 'z-index') > cards, `one-app window: ${session}`);
  }
});
