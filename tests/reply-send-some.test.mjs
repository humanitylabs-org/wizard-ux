// Send N of M under a reply's buttons (wizard-ux issue 2413, on for everyone; switch wizard/reply-send-some removed).
// A reply with several button groups and some picks waiting shows "Send N of M" right under its last row; tapping it
// sends the picks so far as ONE owner message (Tapped lines + one [WIZARD_TAPS_V1] line), the open groups stay open,
// and a later answer there goes at once as its own message.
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
const storage = (m = new Map()) => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m });

function world(localStorage = storage()) {
  const docEl = { dataset: {} };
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

test('three groups, one pick shows "Send 1 of 3" right under the last row; tapping it sends ONE message with that tap', async () => {
  const A = world(), sent = [], painted = [];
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

test('skipped survives a reload; a later answer with two groups still open sends at once; other replies keep waiting', () => {
  const store = storage(), A = world(store), sent = [];
  const ctx = { sid: 's2', send: async text => { sent.push(text); return { id: 'ob' }; } };
  const tap = onScreen('41', ['Desk', 'Digest', 'Map']), other = onScreen('77', ['A', 'B']);
  A.AC.replyTap(other('A', 'x', 'X'), ctx); // another reply in the same thread, waiting for B
  A.AC.replyTap(tap('Desk', 'list', 'List'), ctx);
  A.AC.replyTap(tap.send(), ctx);
  assert.equal(sent.length, 1);
  assert.deepEqual(tapsOf(A.KIT, sent[0]), ['Desk=list'], 'only this reply\'s picks go');
  const B = world(store); // reload on the same device
  assert.equal(B.AC.replyTake('s2')?.taps.length, 1, 'the other reply\'s pick still waits');
  const again = onScreen('41', ['Desk', 'Digest', 'Map']); again.picked('Desk');
  B.AC.replyTap(again('Digest', 'keep', 'Keep'), ctx);
  assert.equal(sent.length, 2, 'Map is open, but the rest was skipped: sent at once');
  assert.deepEqual(tapsOf(B.KIT, sent[1]), ['Digest=keep']);
});

test('a one-group reply never shows the button', () => {
  const A = world(), sent = [];
  const [tn] = A.KIT.parseRows(rows(`One.\n${GROUP('Ship', 'Go')}`));
  A.AC.replyTap(onScreen(tn.a.buttons[0].msg, ['Ship'])('Ship', 'go', 'Go'), { sid: 's4', send: async t => (sent.push(t), {}) });
  assert.equal(sent.length, 1);
  assert.doesNotMatch(A.AC.replyHtml(tn.a.btext, tn.a.buttons, md, A.AC.replyPicks([tn], 's4')), /data-rb-send/);
});

test('the last open group of a skipped reply sends only that reply, never another reply\'s waiting pick', () => {
  const A = world(), sent = [];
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
    const A = world(), sent = [];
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

// wizard-ux issue 2455: the skipped mark is the route's own. A main thread and a routed thread can share one thread id
// (live.js sessionFor) and a message id; Send N of M in one must never make a tap in the other go at once.
test('Send N of M in a main thread never makes a routed thread with the same thread and message ids send at once', () => {
  const store = storage(), A = world(store), mainSent = [], routedSent = [];
  const main = { sid: 'shared', agent: '', send: async t => { mainSent.push(t); return {}; } };
  const routed = { sid: 'shared', agent: 'qa-host-profile', send: async t => { routedSent.push(t); return {}; } };
  const inMain = onScreen('41', ['Desk', 'Digest', 'Map']), inRouted = onScreen('41', ['Desk', 'Digest', 'Map']);
  A.AC.replyTap(inMain('Desk', 'grid', 'Grid'), main);
  A.AC.replyTap(inMain.send(), main);
  assert.equal(mainSent.length, 1, 'Send 1 of 3 in main');
  A.AC.replyTap(inRouted('Desk', 'list', 'List'), routed);
  assert.equal(routedSent.length, 0, 'the routed reply still waits for its other groups');
  A.AC.replyTap(inRouted('Digest', 'keep', 'Keep'), routed);
  assert.equal(routedSent.length, 0, 'still waiting');
  A.AC.replyTap(inRouted('Map', 'yes', 'Yes'), routed);
  assert.equal(routedSent.length, 1, 'all answered: one message');
  assert.deepEqual(tapsOf(A.KIT, routedSent[0]), ['Desk=list', 'Digest=keep', 'Map=yes']);
  // The main thread's own mark still holds, also after a reload; the routed one's Send N of M marks only itself.
  const B = world(store), again = onScreen('41', ['Desk', 'Digest', 'Map']); again.picked('Desk');
  B.AC.replyTap(again('Digest', 'off', 'Off'), main);
  assert.equal(mainSent.length, 2, 'main: the skipped reply\'s later answer goes at once');
  const r2 = onScreen('41', ['Desk', 'Digest', 'Map']);
  B.AC.replyTap(r2('Desk', 'grid', 'Grid'), { ...routed, sid: 'other' });
  B.AC.replyTap(r2.send(), { ...routed, sid: 'other' });
  const m2 = onScreen('41', ['Desk', 'Digest', 'Map']);
  B.AC.replyTap(m2('Desk', 'grid', 'Grid'), { ...main, sid: 'other' });
  assert.equal(mainSent.length, 2, 'a routed skip never leaks into main either');
});

// wizard-ux issue 2455, through the real core/chats-bind.js click handler (its other parts left out) and the real
// live.js session/sessionFor/ownerOf: the mark follows the agent the window sends the reply's taps to.
function liveRows(pinned) {
  const live = read('web/live.js'), a = live.indexOf('    session(id) {'), b = live.indexOf('    chatUrl(id)');
  assert.ok(a > 0 && b > a, 'live.js session/sessionFor/ownerOf found');
  const ctx = vm.createContext({ DETAIL: new Map(), SPACE_ROWS: new Map(), otherAgent: x => !!x && x !== 'hermes' });
  const L = vm.runInContext(`({ sessions: [], agentSessions: {}, chanStore: null,\n${live.slice(a, b)}\n })`, ctx);
  L.sessions = [{ id: 'shared', title: 'Main' }]; L.agentSessions = { pi: [{ id: 'shared', title: 'Routed', agent: 'pi' }] };
  L.agentOf = () => pinned; // live.js's id-only pin: '' until the routed list has loaded, then the routed agent
  return L;
}
function bindClick(L, AC, sent) {
  const ctx = { Date, Map, Set, JSON, Promise, setTimeout, clearTimeout, addEventListener() {},
    document: { addEventListener() {}, hidden: false, querySelector: () => null, querySelectorAll: () => [] }, WosActionCards: AC };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('web/core/chats-bind.js'), ctx);
  const W = { main: { id: 'main', thread: 'shared' }, routed: { id: 'routed', thread: 'shared', agent: 'pi' } };
  const deps = { W, chatVars: { rowSheet: null }, LIVE: L, H: { win: id => W[id] }, owner: id => id, winAgent: w => w?.agent || '', toast() {}, renderThreadNow() {},
    sendChat: (id, text, how, x, o) => { sent.push({ id, agent: o.agent || '' }); return Promise.resolve({}); } };
  const parts = ctx.WizCore.chatsParts.bind(new Proxy(deps, { has: () => true, get: (t, k) => t[k] }));
  return (win, btn) => parts.click({ target: { closest: q => (q === '.ch-rb [data-rb], [data-rb-send]' ? btn : null) } }, win);
}
test('chats-bind: a main window and a routed window on one thread id keep their own Send N of M marks', () => {
  for (const [first, second] of [['main', 'routed'], ['routed', 'main']]) {
    const X = world(), sent = [], click = bindClick(liveRows(''), X.AC, sent);
    const a = onScreen('41', ['Desk', 'Digest', 'Map']), b = onScreen('41', ['Desk', 'Digest', 'Map']);
    assert.equal(click(first, a('Desk', 'grid', 'Grid')), true);
    assert.equal(click(first, a.send()), true);
    assert.deepEqual(sent.map(x => x.agent), [first === 'main' ? '' : 'pi'], `Send 1 of 3 in the ${first} window, to its own agent`);
    assert.equal(click(second, b('Desk', 'list', 'List')), true);
    assert.equal(sent.length, 1, `the ${second} window's reply still waits for its other groups`);
    a.picked('Desk');
    click(first, a('Digest', 'off', 'Off'));
    assert.equal(sent.length, 2, `the ${first} window's own skipped reply still sends a later answer at once`);
  }
});
test('chats-bind: once the shared id is pinned to the routed agent, a main window sending there shares that route\'s mark', () => {
  // The desktop Inbox row: a main window whose taps go to the routed agent (agentOf) is in that route, so the mark
  // set there is its own; never the main row's scope, which would make the routed reply's tap go at once.
  const X = world(), sent = [], click = bindClick(liveRows('pi'), X.AC, sent);
  const inRouted = onScreen('41', ['Desk', 'Digest', 'Map']), inInbox = onScreen('41', ['Desk', 'Digest', 'Map']);
  click('routed', inRouted('Desk', 'grid', 'Grid')); click('routed', inRouted.send());
  inInbox.picked('Desk');
  click('main', inInbox('Digest', 'keep', 'Keep'));
  assert.deepEqual(sent.map(x => x.agent), ['pi', 'pi'], 'the same route: its later answer goes at once, to pi');
  const Y = world(), sent2 = [], click2 = bindClick(liveRows('pi'), Y.AC, sent2), m = onScreen('41', ['Desk', 'Digest', 'Map']);
  click2('main', m('Desk', 'grid', 'Grid')); click2('main', m.send());
  const r = onScreen('41', ['Desk', 'Digest', 'Map']); r.picked('Desk');
  click2('routed', r('Digest', 'off', 'Off'));
  assert.deepEqual(sent2.map(x => x.agent), ['pi', 'pi'], 'and the other way round');
});
