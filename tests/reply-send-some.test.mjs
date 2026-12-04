// Send N of M under a reply's buttons (wizard-ux issue 2413, switch wizard/reply-send-some, off). With the switch on, a
// reply with several button groups and some picks waiting shows "Send N of M" right under its last row; tapping it
// sends the picks so far as ONE owner message (Tapped lines + one [WIZARD_TAPS_V1] line), the open groups stay open,
// and a later answer there goes at once as its own message. Switch off: issue 2334's form, unchanged.
// Runs the real chat-kit.js and action-cards.js.
import { modelContext } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withLiveParts } from './fixtures/live-parts.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GROUP = (group, ...labels) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: labels.map(l => ({ id: l.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: l })) })}[/WIZARD_BUTTONS_V1]`;
const REPLY = `Three things.\n${GROUP('Desk', 'Grid', 'List')}\nMiddle words.\n${GROUP('Digest', 'Keep', 'Off')}\n${GROUP('Map', 'Yes', 'No')}\nThat's all.`;
const rows = content => [{ role: 'user', timestamp: 1, content: 'What is up?' }, { id: 41, role: 'assistant', timestamp: 2, content }];
const md = s => `<p>${s.replace(/\n+/g, ' ')}</p>`;
const SWITCH = 'wizard/reply-send-some';
const storage = (m = new Map()) => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m });

function world(tweaks, localStorage = storage()) {
  const docEl = { dataset: { tweaks } };
  const ctx = { URL, Intl, Date, JSON, Promise, Map, Set, navigator: {}, setTimeout, clearTimeout, CSS: { escape: s => String(s) },
    location: { origin: 'https://box.example', href: 'https://box.example/wizard-os-home/' },
    document: { documentElement: docEl, activeElement: null, visibilityState: 'visible', addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] },
    addEventListener() {}, localStorage };
  ctx.window = ctx; modelContext(ctx);
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chat-kit.js'), ctx);
  vm.runInContext(read('web/core/action-cards.js'), ctx);
  return { KIT: ctx.WosChat, AC: ctx.WosActionCards, docEl };
}
// A reply on screen as core/chats-bind.js sees it: its rows inside one message, plus its Send N of M button.
function onScreen(msg, groups) {
  const el = { querySelectorAll: q => (q === '.ch-rb[data-rb-group]' || q === '.ch-rb[data-rb-msg]') ? boxes : [] };
  const boxes = groups.map(group => { const cls = new Set(['ch-rb']); return { cls, dataset: { rbMsg: msg, rbGroup: group }, classList: { contains: c => cls.has(c) }, closest: q => q === '.msg' ? el : null }; });
  const tap = (group, id, label) => {
    const box = boxes.find(b => b.dataset.rbGroup === group);
    return { dataset: { rb: id }, textContent: label, disabled: false, getAttribute: a => a === 'aria-pressed' ? 'false' : null, closest: q => q === '.ch-rb' ? box : null };
  };
  tap.send = () => ({ dataset: { rbSend: msg }, disabled: false, getAttribute: () => null, closest: q => q === '.msg' ? el : null });
  tap.picked = group => boxes.find(b => b.dataset.rbGroup === group).cls.add('picked');
  return tap;
}
const tapsOf = (KIT, s) => JSON.parse(JSON.stringify(KIT.tapsOf(s).taps)).map(t => `${t.group}=${t.button}`);
const draw = (A, sid) => { const [tn] = A.KIT.parseRows(rows(REPLY)); return A.AC.replyHtml(tn.a.btext, tn.a.buttons, md, A.AC.replyPicks([tn], sid)); };

test('switch on: three groups, one pick shows "Send 1 of 3" right under the last row; tapping it sends ONE message with that tap', async () => {
  const A = world(SWITCH), sent = [], painted = [];
  const ctx = { sid: 's1', send: async text => { sent.push(text); return { id: 'ob' }; }, repaint: () => painted.push(1) };
  assert.doesNotMatch(draw(A, 's1'), /data-rb-send/, 'nothing picked: no button');
  const tap = onScreen('41', ['Desk', 'Digest', 'Map']);
  A.AC.replyTap(tap('Desk', 'grid', 'Grid'), ctx);
  assert.equal(sent.length, 0, 'the pick only selects');
  const html = draw(A, 's1');
  assert.match(html, /data-rb-group="Map"[^]*?<\/div><button type="button" class="ch-rb-send" data-rb-send="41" data-morph-key="rbs:41">Send 1 of 3<\/button><p>That's all\.<\/p>/, 'right under the last row, before the words after it');
  assert.equal((html.match(/data-rb-send/g) || []).length, 1, 'one button per reply');
  assert.match(html, /1 of 3 answered/, 'the waiting note stays');
  A.AC.replyTap(tap('Digest', 'off', 'Off'), ctx);
  assert.match(draw(A, 's1'), />Send 2 of 3</, 'the count follows the picks');
  A.AC.replyTap(tap('Digest', 'keep', 'Keep'), ctx);
  assert.match(draw(A, 's1'), />Send 2 of 3</, 'a changed pick is still one');
  assert.equal(A.AC.replyTap(tap.send(), ctx), true);
  assert.equal(sent.length, 1, 'one owner message');
  assert.match(sent[0], /^Tapped Grid · Desk\nTapped Keep · Digest\n\[WIZARD_TAPS_V1\].*\[\/WIZARD_TAPS_V1\]$/);
  assert.deepEqual(tapsOf(A.KIT, sent[0]), ['Desk=grid', 'Digest=keep']);
  const after = draw(A, 's1');
  assert.doesNotMatch(after, /data-rb-send|ch-rb-wait/, 'nothing waits: no button, no note');
  assert.match(after, /data-rb-group="Map"[^]*?class="ch-rb-btn" data-rb="yes" aria-pressed="false">Yes</, 'Map stays open and tappable');
  assert.doesNotMatch(after.slice(after.indexOf('data-rb-group="Map"')), /disabled/);
  // A later answer goes at once, as its own message.
  A.AC.replyTap(tap('Map', 'no', 'No'), ctx);
  assert.equal(sent.length, 2);
  assert.deepEqual(tapsOf(A.KIT, sent[1]), ['Map=no']);
  assert.ok(painted.length >= 4);
});

test('switch on: skipped survives a reload; a later answer with two groups still open sends at once; other replies keep waiting', () => {
  const store = storage(), A = world(SWITCH, store), sent = [];
  const ctx = { sid: 's2', send: async text => { sent.push(text); return { id: 'ob' }; } };
  const tap = onScreen('41', ['Desk', 'Digest', 'Map']), other = onScreen('77', ['A', 'B']);
  A.AC.replyTap(other('A', 'x', 'X'), ctx); // another reply in the same thread, waiting for B
  A.AC.replyTap(tap('Desk', 'list', 'List'), ctx);
  A.AC.replyTap(tap.send(), ctx);
  assert.equal(sent.length, 1);
  assert.deepEqual(tapsOf(A.KIT, sent[0]), ['Desk=list'], 'only this reply\'s picks go');
  const B = world(SWITCH, store); // reload on the same device
  assert.equal(B.AC.replyTake('s2')?.taps.length, 1, 'the other reply\'s pick still waits');
  const again = onScreen('41', ['Desk', 'Digest', 'Map']); again.picked('Desk');
  B.AC.replyTap(again('Digest', 'keep', 'Keep'), ctx);
  assert.equal(sent.length, 2, 'Map is open, but the rest was skipped: sent at once');
  assert.deepEqual(tapsOf(B.KIT, sent[1]), ['Digest=keep']);
});

test('switch off: no button, and the reply keeps waiting for every group (issue 2334 unchanged)', () => {
  const A = world(''), sent = [];
  const ctx = { sid: 's3', send: async text => { sent.push(text); return { id: 'ob' }; } };
  const tap = onScreen('41', ['Desk', 'Digest', 'Map']);
  A.AC.replyTap(tap('Desk', 'grid', 'Grid'), ctx);
  const html = draw(A, 's3');
  assert.doesNotMatch(html, /data-rb-send|ch-rb-send|Send 1 of 3/);
  assert.match(html, /1 of 3 answered · sends when all are answered, or with your next message/);
  assert.equal(A.AC.replyTap(tap.send(), ctx), true, 'a stale button from before the switch went off');
  assert.equal(sent.length, 0, 'sends nothing with the switch off');
  A.AC.replyTap(tap('Digest', 'off', 'Off'), ctx);
  assert.equal(sent.length, 0);
  A.AC.replyTap(tap('Map', 'yes', 'Yes'), ctx);
  assert.equal(sent.length, 1);
  assert.deepEqual(tapsOf(A.KIT, sent[0]), ['Desk=grid', 'Digest=off', 'Map=yes']);
});

test('switch on: a one-group reply never shows the button; the switch is listed, linked and off by default', () => {
  const A = world(SWITCH), sent = [];
  const [tn] = A.KIT.parseRows(rows(`One.\n${GROUP('Ship', 'Go')}`));
  A.AC.replyTap(onScreen(tn.a.buttons[0].msg, ['Ship'])('Ship', 'go', 'Go'), { sid: 's4', send: async t => (sent.push(t), {}) });
  assert.equal(sent.length, 1);
  assert.doesNotMatch(A.AC.replyHtml(tn.a.btext, tn.a.buttons, md, A.AC.replyPicks([tn], 's4')), /data-rb-send/);
  const m = JSON.parse(read('web/tweaks/wizard/reply-send-some/manifest.json')), cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.equal(m.id, SWITCH); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2413']);
  assert.ok(cat.tweaks.includes(SWITCH)); assert.ok(!cat.defaults.includes(SWITCH));
});

test('switch on: the last open group of a skipped reply sends only that reply, never another reply\'s waiting pick', () => {
  const A = world(SWITCH), sent = [];
  const ctx = { sid: 's5', send: async text => { sent.push(text); return { id: 'ob' }; } };
  const tap = onScreen('41', ['Desk', 'Digest']), other = onScreen('77', ['A', 'B']);
  A.AC.replyTap(other('A', 'x', 'X'), ctx);
  A.AC.replyTap(tap('Desk', 'grid', 'Grid'), ctx);
  A.AC.replyTap(tap.send(), ctx);
  tap.picked('Desk'); // drawn picked from the history now
  A.AC.replyTap(tap('Digest', 'off', 'Off'), ctx); // the last open group of the skipped reply
  assert.equal(sent.length, 2);
  assert.deepEqual(tapsOf(A.KIT, sent[1]), ['Digest=off'], 'the other reply\'s pick is not swept along');
  assert.deepEqual(JSON.parse(JSON.stringify(A.AC.replyTake('s5').taps.map(t => `${t.group}=${t.button}`))), ['A=x'], 'it still waits');
});

// Agent chat parity (AGENTS.md; wizard-agent-service qa/agent-parity/features.json "chat-reply-buttons"): main and the
// routed kinds (host-profile, container, restricted) draw the same Send N of M, send the same message through their own
// thread (core/chats-bind.js hands the thread's own agent to sendChat for this button exactly as for a reply button),
// keep the same groups open and preview the sent message the same way.
const ROUTES = { main: ['wizard_1793157258294_34b4a71ae61a', ''], 'host-profile': ['20261028_101500_ab12cd', 'qa-host-profile'],
  container: ['agent-research:20261028_101501_ef34', 'agent-research'], restricted: ['restricted.vault_20261028-101502', 'restricted.vault'] };
function listNormalizer() {
  const live = withLiveParts(read('web/live.js')), a = live.indexOf('  const READY_OR_ATTENTION'), b = live.indexOf('  /* ---- thread-seen');
  assert.ok(a > 0 && b > a, 'live.js normalizer block found');
  const context = modelContext({});
  vm.runInContext(`${live.slice(a, b)}\nthis.normalize = normalize;`, context);
  return context.normalize;
}
test('parity: main and routed threads (host-profile, container, restricted) get the same Send N of M, message, open groups and preview', () => {
  const normalize = listNormalizer(), buttons = new Set(), msgs = new Set(), opened = new Set(), previews = new Set();
  for (const [kind, [sid, agent]] of Object.entries(ROUTES)) {
    const A = world(SWITCH), sent = [];
    const ctx = { sid, send: async t => { sent.push(t); return {}; } };
    const [tn] = A.KIT.parseRows(rows(REPLY).map(r => ({ ...r, session_id: sid, ...(agent ? { agent } : {}) })));
    const tap = onScreen('41', ['Desk', 'Digest', 'Map']);
    A.AC.replyTap(tap('Desk', 'grid', 'Grid'), ctx);
    const html = A.AC.replyHtml(tn.a.btext, tn.a.buttons, md, A.AC.replyPicks([tn], sid));
    buttons.add(/<button type="button" class="ch-rb-send"[^>]*>[^<]*<\/button>/.exec(html)?.[0]);
    A.AC.replyTap(tap.send(), ctx);
    assert.equal(sent.length, 1, kind);
    assert.ok(A.KIT.tapsOf(sent[0]).taps.every(t => t.thread === sid), `${kind}: its own thread`);
    msgs.add(JSON.stringify(A.KIT.tapsOf(sent[0]).taps.map(({ thread, ...t }) => t)));
    const after = A.AC.replyHtml(tn.a.btext, tn.a.buttons, md, A.AC.replyPicks([tn], sid));
    opened.add(after.slice(after.indexOf('data-rb-group="Digest"')));
    A.AC.replyTap(tap('Map', 'no', 'No'), ctx);
    assert.equal(sent.length, 2, `${kind}: a later answer goes at once`);
    const row = normalize({ id: sid, title: 'Synthetic', status: 'completed', ...(agent ? { agent } : {}), latest_message: { role: 'user', content: sent[0], timestamp: 3 } });
    assert.equal(row.agent, agent, `${kind}: row keeps its agent`);
    previews.add(row.preview);
  }
  assert.deepEqual([...buttons], ['<button type="button" class="ch-rb-send" data-rb-send="41" data-morph-key="rbs:41">Send 1 of 3</button>']);
  assert.equal(msgs.size, 1, 'the same message for every runtime kind');
  assert.equal(opened.size, 1, 'the same open groups for every runtime kind');
  assert.deepEqual([...previews], ['Tapped Grid · Desk']);
});
