// humanitylabs-org/wizard-ux#3055: the paused reply capsule (switch wizard/paused-reply-capsule, off by default) runs
// the real web/app-arc.js in node:vm over a small fake DOM: it appears only for a paused take in a full-screen phone
// Chats thread with the switch on, sits 16 px above the Snooze / Mark done row with Mark done's right edge, keeps the
// last Copy / Share / Reply row clear of it, and its fan opens and closes without touching the take.
// The real browser run (layout, taps, Back, Attach, Resume, Cancel, the orb) is tests/qa-paused-reply-capsule.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/app-arc.js', import.meta.url), 'utf8');

function el(tag, { id = '', cls = '', rect = null, parent = null } = {}) {
  const classes = new Set(cls.split(' ').filter(Boolean)), attrs = {}, props = {}, listeners = {};
  const n = {
    tagName: tag.toUpperCase(), id, children: [], parentElement: parent, dataset: {}, hidden: false, textContent: '', innerHTML: '', offsetWidth: 112, offsetHeight: 34,
    scrollHeight: 0, clientHeight: 0, scrollTop: 0, rect,
    classList: { contains: c => classes.has(c), toggle(c, on) { on = on === undefined ? !classes.has(c) : !!on; if (on) classes.add(c); else classes.delete(c); return on; }, add: c => classes.add(c), remove: c => classes.delete(c) },
    get className() { return [...classes].join(' '); }, set className(v) { classes.clear(); for (const c of String(v).split(' ').filter(Boolean)) classes.add(c); },
    style: { getPropertyValue: k => props[k] || '', setProperty: (k, v) => { if (v === '') delete props[k]; else props[k] = v; }, props },
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => (k in attrs ? attrs[k] : null), attrs,
    addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, fire: t => (listeners[t] || []).forEach(f => f({ preventDefault() {}, stopPropagation() {}, target: n })),
    append: (...k) => { for (const c of k) { c.parentElement = n; n.children.push(c); } },
    getBoundingClientRect: () => n.rect, getClientRects: () => (n.rect && !n.hidden ? [n.rect] : []), matches: () => false,
    querySelector: sel => n.querySelectorAll(sel)[0] || (sel === '.rec-cap-t' && n.innerHTML.includes('rec-cap-t') ? (n.time ||= el('span')) : null), // innerHTML is not parsed here
    querySelectorAll: sel => { const out = [], walk = x => { for (const c of x.children) { if (c.matchSel?.(sel)) out.push(c); walk(c); } }; walk(n); return out; },
  };
  return n;
}
const box = (l, t, w, h) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h });

function shell({ tweaks = '', acts = true, metaLeft = 16 } = {}) {
  const device = el('div', { id: 'device', cls: 'device', rect: box(0, 0, 393, 852) });
  const win = el('div', { cls: 'win full' }), th = el('div', { cls: 'ch-thread' }), sc = el('div', { cls: 'ch-msgs', rect: box(0, 100, 393, 680) });
  const msg = el('div', { cls: 'msg a' }), meta = el('div', { cls: 'mmeta', rect: box(metaLeft, 703 + 300, 377 - metaLeft, 24) });
  const tacts = el('div', { cls: 'ch-tacts', rect: box(16, 739 + 300, 365, 34) }), md = el('button', { rect: box(251, 739 + 300, 126, 34) });
  const comp = el('form', { cls: 'ch-compose', rect: box(0, 787, 393, 65) });
  // the thread is scrolled 300 px short of its end: its last rows sit 300 px lower now than once it is scrolled down
  Object.assign(sc, { scrollHeight: 1280, clientHeight: 680, scrollTop: 300 });
  const sel = { '.win.full .ch-thread': th, '.ch-msgs': sc, '.ch-compose': comp, '.ch-tacts': tacts, '.msg .mmeta': meta, button: md };
  for (const [s, n] of Object.entries(sel)) n.matchSel = q => q === s;
  device.append(win); win.append(th); th.append(sc, comp); sc.append(msg); msg.append(meta); if (acts) { sc.append(tacts); tacts.append(md); }
  device.querySelector = s => (s === '.win.full .ch-thread' ? th : null);
  const ids = { '#device': device, '#timer': Object.assign(el('span', { id: 'timer' }), { textContent: '0:07' }) };
  for (const id of ['#voice', '#arcCancel', '#arcPause', '#arcAttach']) ids[id] = el('button', { id: id.slice(1) });
  const $ = s => ids[s] || null, made = [];
  const document = { documentElement: { dataset: { tweaks } }, createElement: t => { const n = el(t); made.push(n); return n; } };
  const window = { WizCore: {}, addEventListener() {} };
  const c = { window, document, MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: f => f(), console };
  vm.createContext(c); vm.runInContext(src, c);
  const V = { state: 'paused', kind: 'reply', files: [], parts: [] };
  window.WizCore.appParts.arc({ $, appVars: {}, cancelVoice() {}, DEV: () => null, openRec: async () => {}, pauseNativeTake() {}, replyTake() {}, saveVoiceRoute() {}, setVoice() {}, tick() {}, toast() {}, uploadVoiceFile() {}, V, vib() {}, voicePicker: { click() {} }, voiceTake() {} });
  const api = window.WizCore.recCapsule;
  const paused = (on = true) => { device.dataset.voice = on ? 'paused' : 'listen'; for (const k of ['orb-corner', 'orb-lift']) device.classList.add(k); api.sync(); };
  return { device, document, made, api, V, paused, cap: () => made.find(n => n.id === 'recCap'), scrim: () => made.find(n => n.className === 'rec-scrim'), ids, meta };
}

test('switch off: a paused take in a full-screen thread makes no capsule and writes nothing', () => {
  const s = shell();
  s.paused();
  assert.equal(s.made.length, 0);
  assert.equal(s.device.classList.contains('rec-cap'), false);
  assert.deepEqual({ ...s.device.style.props }, {});
});

test('switch on: one capsule, 16 px above Snooze / Mark done where the row rests, right edge with Mark done', () => {
  const s = shell({ tweaks: 'wizard/x wizard/paused-reply-capsule' });
  s.paused();
  assert.equal(s.device.classList.contains('rec-cap'), true);
  assert.equal(s.cap().hidden, false);
  assert.match(s.cap().innerHTML, /rec-cap-t/);
  // row top 1039 - 300 still to scroll = 739; 16 px above it = 723; 852 - 723 = 129 from the bottom
  assert.equal(s.device.style.props['--cap-b'], '129px');
  assert.equal(s.device.style.props['--cap-r'], '16px'); // Mark done ends at 377
  // the last Copy / Share / Reply row stops 4 px short of the capsule: 393 - 16 - 112 - 4 - 16
  assert.equal(s.device.style.props['--cap-meta-w'], '245px');
  assert.equal(s.device.style.props['--cap-scrim-b'], '65px'); // the message bar is left as it is
  assert.match(s.cap().getAttribute('aria-label'), /paused at 0:07/);
  assert.equal(s.cap().time.textContent, '0:07'); // the take's own time
  assert.equal(s.cap().getAttribute('aria-expanded'), 'false');
});

test('no action row: the capsule centres on the last Copy / Share / Reply row', () => {
  const s = shell({ tweaks: 'wizard/paused-reply-capsule', acts: false });
  s.paused();
  // the row rests at 703..727 (centre 715); the 34 px capsule's bottom 732 is 120 px above the device's bottom
  assert.equal(s.device.style.props['--cap-b'], '120px');
  assert.equal(s.device.style.props['--cap-r'], '12px');
});

test('only a paused reply take: listening, dictation or a thread that is not full screen show no capsule', () => {
  const s = shell({ tweaks: 'wizard/paused-reply-capsule' });
  s.paused(false);
  assert.equal(s.device.classList.contains('rec-cap'), false);
  s.V.kind = 'dictation'; s.paused();
  assert.equal(s.device.classList.contains('rec-cap'), false);
  s.V.kind = 'reply'; s.device.classList.remove('orb-lift'); s.device.dataset.voice = 'paused'; s.api.sync();
  assert.equal(s.device.classList.contains('rec-cap'), false);
});

test('the fan opens and closes without touching the take; leaving the paused state folds everything away', () => {
  const s = shell({ tweaks: 'wizard/paused-reply-capsule' });
  s.paused();
  s.cap().fire('click');
  assert.equal(s.api.open, true);
  assert.equal(s.device.classList.contains('rec-fan'), true);
  assert.equal(s.scrim().hidden, false);
  assert.equal(s.cap().getAttribute('aria-expanded'), 'true');
  assert.equal(s.V.state, 'paused');
  s.scrim().fire('click'); // an outside tap
  assert.equal(s.api.open, false);
  assert.equal(s.scrim().hidden, true);
  s.cap().fire('click'); s.api.close(); // Back
  assert.equal(s.api.open, false);
  s.cap().fire('click'); s.cap().fire('click'); // the capsule again
  assert.equal(s.api.open, false);
  s.cap().fire('click');
  s.device.dataset.voice = 'listen'; s.api.sync(); // Resume
  assert.equal(s.api.open, false);
  assert.equal(s.device.classList.contains('rec-cap'), false);
  assert.equal(s.cap().hidden, true);
  s.cap().fire('click'); // a stale click on the hidden capsule opens nothing
  assert.equal(s.api.open, false);
});

test('switching it off mid-take folds the capsule away', () => {
  const s = shell({ tweaks: 'wizard/paused-reply-capsule' });
  s.paused(); s.cap().fire('click');
  s.document.documentElement.dataset.tweaks = ''; s.api.sync();
  assert.equal(s.device.classList.contains('rec-cap'), false);
  assert.equal(s.device.classList.contains('rec-fan'), false);
  assert.equal(s.cap().hidden, true);
  assert.equal(s.scrim().hidden, true);
});
