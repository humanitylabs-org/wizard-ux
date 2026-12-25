// Indented radio lists for stacked chat questions (humanitylabs-org/wizard-ux#3255, switch
// wizard/stacked-question-lists, off by default): the real chat-kit.js and action-cards.js draw and tap a reply's
// groups. Browser proof: tests/qa-stacked-question-lists.cjs. Run: node --test tests/stacked-question-lists.test.mjs
import { modelContext } from './fixtures/chats-list-model.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SWITCH = 'wizard/stacked-question-lists';
const GROUP = (group, ...labels) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: labels.map(l => typeof l === 'string' ? { id: l.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: l } : l) })}[/WIZARD_BUTTONS_V1]`;
const DAY = `**Which day?**\n${GROUP('Day', 'Monday', 'Tuesday', 'Friday')}`, ROOM = `**Where?**\n${GROUP('Room', 'Garden', 'Studio', 'Library', 'Online')}`, PAIR = `**Invites**\n${GROUP('Invites', 'Yes', 'No')}`;

function world({ on = true, shell = 'phone' } = {}) {
  const docEl = { dataset: { shell, tweaks: on ? SWITCH : '' } }, listeners = {};
  const ctx = { URL, Intl, Date, JSON, Promise, Map, Set, navigator: {}, setTimeout, clearTimeout, CSS: { escape: s => String(s) },
    location: { origin: 'https://box.example', href: 'https://box.example/wizard-os-home/' },
    document: { documentElement: docEl, activeElement: null, visibilityState: 'visible', addEventListener(t, fn) { listeners[t] = fn; }, querySelector: () => null, querySelectorAll: () => [] },
    addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  ctx.window = ctx; modelContext(ctx); vm.createContext(ctx);
  for (const f of ['chat-kit', 'action-cards']) vm.runInContext(read(`web/core/${f}.js`), ctx);
  const history = content => [{ role: 'user', timestamp: 1, content: 'Plan it' }, { id: 41, role: 'assistant', timestamp: 2, content }];
  // The reply as the thread draws it, in a document: name -> its group's element.
  const draw = (rows, sid = 'a') => {
    const turns = ctx.WosChat.parseRows(rows), a = turns[0].a, doc = createDocument();
    const html = ctx.WosActionCards.replyHtml(a.btext, a.buttons, t => `<p>${t}</p>`, ctx.WosActionCards.replyPicks(turns, sid));
    doc.body.innerHTML = `<div class="msg a">${html}</div>`;
    const g = name => [...doc.querySelectorAll('.ch-rb')].find(n => n.dataset.rbGroup === name);
    return { html, g, opts: name => [...g(name).querySelectorAll('[data-rb]')], kind: name => g(name).getAttribute('role') };
  };
  return { ctx, AC: ctx.WosActionCards, listeners, history, draw };
}

test('a reply with several questions: three or more answers are a radio list, a short pair stays buttons', () => {
  const w = world(), d = w.draw(w.history([DAY, ROOM, PAIR].join('\n\n')));
  assert.deepEqual(['Day', 'Room', 'Invites'].map(d.kind), ['radiogroup', 'radiogroup', 'group']);
  assert.equal(d.g('Room').getAttribute('aria-label'), 'Room');
  assert.deepEqual(d.opts('Room').map(b => [b.getAttribute('role'), b.getAttribute('aria-checked'), b.getAttribute('tabindex'), b.textContent]),
    [['radio', 'false', '0', 'Garden'], ['radio', 'false', '-1', 'Studio'], ['radio', 'false', '-1', 'Library'], ['radio', 'false', '-1', 'Online']]);
  assert.ok(!d.g('Day').querySelector('.ch-rb-ask'), '"Which day?" is right above: no second "Day"');
  assert.equal(d.g('Room').querySelector('.ch-rb-ask').textContent, 'Room', '"Where?" does not say Room: the caption stays');
  assert.equal(w.draw(w.history([DAY, PAIR].join('\n\n'))).kind('Day'), 'radiogroup', 'one list beside a pair');
});

test('a caption goes only when the text above says the same or asks with its words', () => {
  const w = world(), caption = (said, group) => !!w.draw(w.history(`${said}\n${GROUP(group, 'A', 'B', 'C')}\n\n${DAY}`)).g(group).querySelector('.ch-rb-ask');
  assert.equal(caption('2. **Dinner place**', 'Dinner place'), false);
  assert.equal(caption('**Which rooms work?**\nAll are free.', 'Room'), false);
  assert.equal(caption('I looked at each room.', 'Room'), true, 'a statement is not the question');
  assert.equal(caption('**Anything else?**', 'Room'), true);
});

test('standalone, recommended, app-action and reminder rows keep their buttons', () => {
  const w = world();
  assert.equal(w.draw(w.history(ROOM)).kind('Room'), 'group');
  const more = { pri: GROUP('Go', 'Later', { id: 'go', label: 'Start', primary: true }, 'Ask more'), act: GROUP('Log', { id: 'l', label: 'Log', action: { app: 'habits', tool: 'log', args: {} } }, 'Skip', 'Half'), rem: GROUP('Draft', 'Send', 'Drop', 'Set a reminder') };
  const d = w.draw(w.history([DAY, ROOM, more.pri, more.act, more.rem].join('\n\n')));
  assert.deepEqual(['Day', 'Room', 'Go', 'Log', 'Draft'].map(d.kind), ['radiogroup', 'radiogroup', 'group', 'group', 'group']);
  assert.equal(w.draw(w.history([ROOM, more.pri].join('\n\n'))).kind('Room'), 'group', 'one question beside an action row is standalone');
});

test('switch off, and the desktop with it on: the same buttons', () => {
  const text = [DAY, ROOM, PAIR].join('\n\n'), off = world({ on: false }), desk = world({ shell: 'desktop' });
  const a = off.draw(off.history(text)), b = desk.draw(desk.history(text));
  assert.equal(a.html, b.html);
  assert.deepEqual(['Day', 'Room', 'Invites'].map(a.kind), ['group', 'group', 'group']);
  assert.ok(a.opts('Room').every(o => o.getAttribute('aria-pressed') === 'false' && o.className === 'ch-rb-btn'));
});

// Main and a routed agent's thread: the list hands the same tap to the same send.
for (const agent of ['', 'gardener']) test(`picks in a list: one per question, changeable, sent once when all are answered (${agent || 'main'})`, async () => {
  const w = world(), rows = w.history([DAY, ROOM].join('\n\n')), sent = [];
  const ctx = { sid: 'a', agent, repaint() {}, toast() {}, send: async t => { sent.push(t); return { id: 1 }; } };
  const checked = (d, g) => d.opts(g).filter(o => o.getAttribute('aria-checked') === 'true').map(o => o.textContent);
  const tap = (g, label) => assert.equal(w.AC.replyTap(w.draw(rows).opts(g).find(b => b.textContent === label), ctx), true);
  tap('Room', 'Studio'); tap('Room', 'Library');
  const d = w.draw(rows); assert.deepEqual(checked(d, 'Room'), ['Library']);
  assert.equal(d.opts('Room')[2].getAttribute('tabindex'), '0', 'Tab lands on the pick');
  assert.equal(sent.length, 0); assert.match(d.html, /Send 1 of 2/);
  tap('Day', 'Friday'); await new Promise(r => setTimeout(r));
  assert.equal(sent.length, 1); assert.match(sent[0], /^Tapped Library · Room\nTapped Friday · Day\n\[WIZARD_TAPS_V1\]/);
  // Answered: read back from the history on another device, locked.
  rows.push({ role: 'user', timestamp: 3, content: sent[0] }, { id: 42, role: 'assistant', timestamp: 4, content: 'Done.' });
  const done = world().draw(rows);
  assert.deepEqual(checked(done, 'Room'), ['Library']); assert.ok(done.opts('Room').every(o => o.hasAttribute('disabled')));
});

test('arrow keys move inside the list without picking and never reach the shell', () => {
  const w = world(), opts = [0, 1, 2].map(i => ({ i, tabIndex: i ? -1 : 0, focus() { w.at = i; } }));
  const box = { querySelectorAll: () => opts }; for (const o of opts) o.closest = q => q === '.ch-rb-list' ? box : o;
  const key = (i, k, extra) => { const e = { key: k, target: opts[i], stopped: 0, preventDefault() {}, stopPropagation() { this.stopped++; }, ...extra }; w.at = null; w.listeners.keydown(e); return [w.at, e.stopped]; };
  assert.deepEqual(key(0, 'ArrowDown'), [1, 1]); assert.deepEqual(key(2, 'ArrowDown'), [0, 1]); assert.deepEqual(key(0, 'ArrowUp'), [2, 1]);
  assert.deepEqual(key(2, 'Home'), [0, 1]); assert.deepEqual(key(0, 'End'), [2, 1]);
  assert.deepEqual(key(0, ' '), [null, 0], 'Space is the button’s own click'); assert.deepEqual(key(0, 'ArrowDown', { altKey: true }), [null, 0]);
});
