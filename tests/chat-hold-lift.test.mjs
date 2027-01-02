// The lift that ends a hold on a chat list row never picks an action in the menu that opened under the finger (wizard-ux
// issue 3356). The real gesture, row menu and click code over a small DOM; the browser run with real touches is
// QA_PART=lift tests/qa-chat-row-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { runPart, scoped } from './fixtures/r5B-parts.mjs';

const ROWS = { // each kind of row: its markup, and one action of the menu it opens
  chat: ['data-chopen="t1"', '<button data-rsact="done"></button>'], rename: ['data-chopen="t1"', '<button data-rsrename></button>'],
  alert: ['class="ch-notif-row" data-chnotif="n1"', '<button data-rsact="snooze"></button>'], task: ['data-chibrecrow="r1"', '<button data-rsrec="r1"></button>'],
  sent: ['data-chsent="s1"', '<button data-rssentfix="inbox" data-id="s1"></button>'], folder: ['data-chchan="trip"', '<button data-rschpin></button>'],
};
function page(kind) {
  const [attrs, action] = ROWS[kind], doc = scoped(createDocument()); doc.documentElement.dataset.shell = 'phone';
  doc.body.innerHTML = `<div data-chats="w"><div class="ch-list"><button ${attrs}></button></div></div>`;
  const root = doc.querySelector('[data-chats]'), row = root.querySelector('button'), timers = new Map(), picked = []; let now = 1000, seq = 0;
  const chatVars = { swipeOpen: null, lp: null, lpHeld: null, lpUntil: 0, rowSheet: null };
  const open = facts => { root.insertAdjacentHTML('beforeend', `<div class="ch-sheet"><div class="ch-sheet-b">${action}</div></div>`); chatVars.rowSheet = { wid: 'w', trigger: row, ...facts }; };
  const ctx = { document: doc, window: { WizCore: { chatsParts: {} }, WizComposerInput: { bind() {} } }, Date: { now: () => now }, Math, String, requestAnimationFrame: f => f(),
    setTimeout: (f, ms) => { const n = ++seq; timers.set(n, { f, at: now + (ms || 0) }); return n; }, clearTimeout: n => { timers.delete(n); } };
  const sheets = { openRowSheet: (wid, sid, nid) => open(nid ? { nid } : { sid }), openRecSheet: (wid, rec) => open({ rec }), openChannelSheet: (wid, chan) => open({ chan }), sentSheet: (wid, sent) => open({ sent }) };
  const { out: acts } = runPart('web/core/chats-rowacts.js', 'chatsParts', 'rowacts', { chatVars, ...sheets, track: { querySelector: () => null }, LIVE: { warm() {} } }, ctx);
  const { out: swipe } = runPart('web/core/chats-swipe.js', 'chatsParts', 'swipe', { chatVars, CH: { w: {} }, ROW_MENU: acts.ROW_MENU, rowMenu: acts.rowMenu, LIVE: { warm() {}, session: () => null }, readGuard: () => ({ touches: new Set() }), openRowSheet: sheets.openRowSheet, vib() {} }, ctx);
  const pick = name => () => { picked.push(name); return true; }, only = (name, sel) => e => (e.target.closest(sel) ? pick(name)() : false);
  const { out: bind } = runPart('web/core/chats-bind.js', 'chatsParts', 'bind', { chatVars, INC: null, PW: null, projects: null, H: { win: () => ({ id: 'w', thread: null }) }, W: { w: { id: 'w' } }, bindGestures: r => swipe.bindGestures(r), closeRowSheet() {},
    sentClick: only('sent', '[data-rssentfix]'), channelClick: only('folder', '[data-rschpin]'), activityClick: only('task', '[data-rsrec]'), threadAct: pick('chat'), noteRowAct: pick('alert'), openRenameSheet: pick('rename') }, ctx);
  swipe.bindLate({ idOf: () => 'w', elOf: () => root }); bind.bind(root);
  const ev = (el, type, more = {}) => el.dispatchEvent({ type, bubbles: true, cancelable: true, button: 0, pointerType: 'touch', pointerId: 7, isTrusted: true, clientX: 200, clientY: 20, preventDefault() {}, ...more });
  const wait = ms => { now += ms; for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.f(); } };
  return { row, action: () => root.querySelector('.ch-sheet-b button'), ev, wait, picked, tap: (el, detail = 1) => bind.click({ target: el, detail, preventDefault() {}, stopPropagation() {} }, 'w') };
}

for (const kind of Object.keys(ROWS)) test(`${kind}: the hold's lift picks nothing, a new press or a key does`, () => {
  const p = page(kind); p.ev(p.row, 'pointerdown'); p.wait(490);
  assert.ok(p.action(), 'the hold opened the menu'); p.ev(p.row, 'pointerup');
  assert.equal(p.tap(p.action()), true); assert.deepEqual(p.picked, [], 'the lift');
  p.wait(800); p.ev(p.action(), 'pointerdown', { pointerId: 8 }); p.tap(p.action()); assert.deepEqual(p.picked, [kind], 'a new press');
  const k = page(kind); k.ev(k.row, 'pointerdown'); k.wait(490); k.ev(k.row, 'pointerup'); k.wait(800); k.tap(k.action(), 0); assert.deepEqual(k.picked, [kind], 'Enter on it');
});
