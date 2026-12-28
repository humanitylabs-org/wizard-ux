// A channel's message box (wizard/chat-channels, wizard-ux issue 1258): its mic and model label run through the real
// core/chat-power.js. A box-mic take is a new chat filed into the channel it STARTED in, even if James leaves the
// channel before Send; main, host-profile, container and restricted channels each keep their own agent. The box's
// model menu offers only that channel's agent's models (never a private agent's, whose chat could not be filed there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withAppParts } from './fixtures/app-parts.mjs';
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)
import { withShellParts } from './fixtures/shell-parts.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
const kit = withShellParts(readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8'));
const power = withShellParts(readFileSync(new URL('../web/core/chat-power.js', import.meta.url), 'utf8'));

function harness({ agent = '', thread = null, projects = null, chan = { id: 'launch', name: 'Launch', agent: agent || 'hermes' } } = {}) {
  const sent = [], filed = [], recorded = [], privAsked = [], opened = [], state = {};
  const w = { id: 'win', app: 'chats', thread, focus: chan ? { kind: 'space', key: chan.id } : null };
  const view = { chan };
  const ctx = { console, URL, Intl, Date, File, Blob, Response, setTimeout, clearTimeout, location: { origin: 'https://fixture.invalid', href: 'https://fixture.invalid/', hostname: 'fixture.invalid' }, navigator: {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) }, addEventListener() {},
    WizCore: { esc: String, clip: s => s }, WizConfig: { agent: () => 'Fixture' }, WizLive: { session: () => null },
    WosAgents: { isOther: a => !!a && a !== 'hermes', get: id => ({ id, label: id }), route: () => ({ model: 'agent-model', provider: 'agent-provider' }), isPrivate: a => a?.id === 'restricted' },
    WosModels: { currentRoute: () => ({ model: '', provider: '' }), load: async () => {}, ready: true, privateOptions: () => [{ value: 'tinfoil', agent: 'restricted', private: true }], sheetHtml: opt => { privAsked.push(opt.priv); return { list: [], html: '' }; }, defaultOption: () => ({ value: 'default-model', provider: 'default-provider' }), visible: () => [], snapshot: () => null },
    WosOutbox: { unsent: () => [], enqueue: async it => { sent.push(it); return { ...it, sessionId: 'wizard_new_' + sent.length, durable: true }; } } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(kit, ctx); vm.runInContext(power, ctx);
  const H = { win: () => w, recordReply: (id, sid) => { recorded.push([id, sid]); return 'recording'; }, recordingFor: () => '', viewContext: () => '', overlay() {} };
  const chanSpaceOf = x => !x.thread && view.chan ? (view.chan.id === '__general__' ? '' : view.chan.id) : null;
  const api = ctx.WosChatPower({ ch: () => state, CH: { win: state }, toast() {}, H, renderChats() {}, renderThreadNow() {}, owner: id => id, elOf: () => ({ querySelectorAll: () => [], insertAdjacentHTML() {} }), MIC_SVG: '<svg ', closeRowSheet() {}, vib() {},
    isWorking: () => false, takeComposer: () => ({ text: '', files: [], done() {}, putBack() {} }), leaveAfterSend: () => false, openChat: (...a) => opened.push(a), projects,
    winAgent: () => agent, chanOpen: x => !x.thread ? view.chan : null, chanSpaceOf, spaceMember: (...a) => filed.push(a) });
  const click = sel => api.click({ target: { closest: s => s === sel ? {} : null } }, 'win');
  return { api, w, view, state, sent, opened, filed, recorded, privAsked, click };
}

test('box mic in a channel records a new chat and files it into the channel it started in, even after leaving', async () => {
  const h = harness();
  assert.match(h.api.micBtn('win'), /data-chmic/);
  h.click('[data-chmic]');
  assert.deepEqual(h.recorded, [['win', '__new__']], 'the box mic records a new chat, not a reply');
  h.view.chan = { id: 'voice', name: 'Voice', agent: 'hermes' }; // James opened another channel before Send
  const it = await h.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false);
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].kind, 'new'); assert.equal(h.sent[0].space, false, 'the outbox does not file it by what is in front now');
  assert.deepEqual(h.filed, [['launch', it.sessionId, true]], 'filed into the channel the take started in');
});

test('General box mic: a new chat in no Space; a New chat thread mic never pins a channel', async () => {
  const g = harness({ chan: { id: '__general__', name: 'General', general: true } });
  g.click('[data-chmic]'); await g.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false);
  assert.equal(g.sent[0].space, false); assert.equal(g.filed.length, 0, 'General = unfiled');
  const n = harness({ thread: '__new__' });
  n.click('[data-chmic]'); assert.deepEqual(n.recorded, [['win', '__new__']]);
  await n.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false);
  assert.equal('space' in n.sent[0], false, 'an ordinary New chat keeps the outbox filing by what is in front'); assert.equal(n.filed.length, 0);
});

for (const agent of ['host', 'container', 'restricted']) test(`${agent} channel: the box-mic chat goes to ${agent} and into ${agent}'s Space`, async () => {
  const h = harness({ agent, chan: { id: agent + '-ops', name: 'Ops', agent } });
  h.click('[data-chmic]');
  const it = await h.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false);
  assert.equal(h.sent[0].agent, agent); assert.deepEqual(h.filed, [[agent + '-ops', it.sessionId, true]]);
});

test('the box model label opens the new-chat model menu without private-agent models; a New chat still lists them', () => {
  const h = harness();
  h.click('[data-chmodel]');
  assert.equal(h.privAsked.length, 1, 'the box label opens the model menu'); assert.equal(h.privAsked[0], null, 'a main channel box never offers a private agent\'s model');
  const n = harness({ thread: '__new__' });
  n.click('[data-chmodel]');
  assert.equal(n.privAsked[0]?.length, 1, 'the main New chat keeps unified Chats\' private models');
});

// The real composer seal helpers from core/chats.js: a take pinned to channel A's box takes A's box (never channel B's
// in front by Send, never the New chat draft) and gives it back to A when the take is dropped.
const chats = withParts(withShellParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8')));
function seals(d = {}) {
  const a = chats.indexOf('  const composerKey = sid =>'), b = chats.indexOf('  // Typed words first, then what was said');
  assert.ok(a > 0 && b > a);
  const w = { id: 'win', thread: null }, c = {}, view = { box: 'chan:hermes:launch' };
  const out = {}, ctx = { winAgent: () => out.agent || '', crypto: { randomUUID: () => 'aaaa-bbbb' }, INC: null, PEND: null, W: { win: w }, ch: () => c, elOf: () => ({ querySelector: () => null }), chanDraftKey: () => view.box,
    KIT: { drafts: { all: () => ({ ...d }), get: k => d[k] || { text: '', files: [] }, set: (k, text, files = []) => { d[k] = { text, files }; }, clear: k => { delete d[k]; }, setReply() {} } },
    OUTBOX: { recoveryComplete: true, ownsSeal: () => false },
    pendRef: f => f, growTa() {}, syncSend() {}, refreshCompose() {}, refreshReply() {}, setDraft: (wid, text, files) => { c.draft = text; c.files = files; }, renderChats() {}, Promise };
  vm.createContext(ctx); vm.runInContext(chats.slice(a, b) + ';this.api={takeComposer,peekComposer,restoreSealed};', ctx);
  return Object.assign(out, ctx.api, { d, w, c, view });
}
test('a channel take seals the box of the channel it started in, and gives the words back there', () => {
  const s = seals();
  s.d['chan:hermes:launch'] = { text: 'launch words', files: [] }; s.d['chan:hermes:voice'] = { text: 'voice words', files: [] }; s.d.new = { text: 'new chat draft', files: [] };
  s.view.box = 'chan:hermes:voice'; // James is on # Voice by Send
  const t = s.takeComposer('win', '__new__', 'chan:hermes:launch');
  assert.equal(t.text, 'launch words'); assert.equal(s.d['chan:hermes:voice'].text, 'voice words', 'the box in front is left alone');
  assert.equal(s.d.new.text, 'new chat draft', 'never the New chat draft');
  t.putBack(); assert.equal(s.d['chan:hermes:launch'].text, 'launch words', 'a dropped take gives the words back to its own channel');
  // Pinned to "no channel" (a New chat mic), a channel in front by Send is not taken either.
  const n = seals(); n.d['chan:hermes:launch'] = { text: 'launch words', files: [] }; n.d.new = { text: 'new words', files: [] };
  assert.equal(n.takeComposer('win', '__new__', '').text, 'new words');
  // The page dies after the seal, before the outbox has the take: on the next start the words go back to # Launch.
  const c1 = seals(); c1.view.box = 'chan:hermes:voice'; c1.d['chan:hermes:launch'] = { text: 'launch words', files: [] };
  c1.takeComposer('win', '__new__', 'chan:hermes:launch'); assert.equal(c1.d['chan:hermes:launch'].text, '');
  const after = seals({ ...c1.d }); after.restoreSealed();
  assert.equal(after.d['chan:hermes:launch']?.text, 'launch words'); assert.equal(after.d.new, undefined, 'not into the New chat draft');
  // No pin (an older take): whatever box is in front, as before.
  const o = seals(); o.d['chan:hermes:launch'] = { text: 'launch words', files: [] };
  assert.equal(o.peekComposer('win', '__new__').here, true);
});

// The model is still read at Send (wizard-ux#1218), but a channel take keeps the agent it started with: by Send another
// agent's channel may be in front, and its chat is filed into the channel it started in (Codex P1).
test('phone and desktop: a channel take never re-routes to the agent of the channel in front by Send', async () => {
  const app = withAppParts(withShellParts(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'))), desk = withShellParts(readFileSync(new URL('../web/desktop/desktop.js', import.meta.url), 'utf8'));
  const tap = app.slice(app.indexOf('  function sendTapRoute('), app.indexOf('  // A take that sends nothing'));
  let live = { model: 'b-model', provider: 'b', agent: 'container' };
  const ctx = { CHATS: { modelRoute: () => live }, window: { WosModels: { snapshot: () => null } } };
  vm.createContext(ctx); vm.runInContext(tap + ';this.sendTapRoute=sendTapRoute;', ctx);
  const start = { model: 'a-model', provider: 'a', agent: 'host' };
  const snap = { view: { id: 'win', thread: '__new__', space: 'host-ops' }, route: start };
  assert.equal(ctx.sendTapRoute(snap, { wid: 'win', sid: '__new__' }).model, 'a-model', 'another agent in front: the starting route');
  live = { model: 'a-newer', provider: 'a', agent: 'host' };
  assert.equal(ctx.sendTapRoute(snap, { wid: 'win', sid: '__new__' }).model, 'a-newer', 'same agent: the model picked while recording');
  live = { model: 'b-model', provider: 'b', agent: 'container' };
  assert.equal(ctx.sendTapRoute({ view: { id: 'win', thread: '__new__' }, route: start }, { wid: 'win', sid: '__new__' }).model, 'b-model', 'not a channel take: as before');
  const line = desk.slice(desk.indexOf('  const chanRoute ='), desk.indexOf('\n', desk.indexOf('  const chanRoute =')));
  const d = {}; vm.createContext(d); vm.runInContext(line.replace('const chanRoute', 'this.chanRoute'), d);
  assert.equal(d.chanRoute(() => ({ model: 'b', agent: 'container' }), () => start)().model, 'a-model');
  assert.equal(d.chanRoute(() => ({ model: 'a2', agent: 'host' }), () => start)().model, 'a2');
  // The desktop voice key (real desktop.js) started in a channel: by Send another agent is in front, the take keeps its own.
  const route = { now: start };
  const CHATS = { modelRoute: () => route.now, chanBox: () => 'chan:host:launch', takeComposer: (...took) => (route.took = took, null) };
  const keyTake = runRecording(line + '\n' + between(desk, '        const resolveRoute = () => vFeedback', '\n        if (!vConversation && !vRoute)'), {
    CHATS, window: { WosModels: { snapshot: () => null } }, vFeedback: null, forceNew: false, f: { id: 'win', app: 'chats' }, vTarget: 'win', vSnapshot: { thread: '__new__' }, vConversation: null, vSpace: 'launch' });
  route.now = { model: 'b-model', agent: 'container' }; assert.equal(keyTake.vRouteAt().model, 'a-model', 'voice key: the starting agent\'s route');
  route.now = { model: 'a2', agent: 'host' }; assert.equal(keyTake.vRouteAt().model, 'a2', 'voice key: same agent, the newer model');
  keyTake.vSpace = null; route.now = start; vm.runInContext('{' + between(desk, '        const resolveRoute = () => vFeedback', '\n        if (!vConversation && !vRoute)') + '\n}', keyTake);
  route.now = { model: 'b-model', agent: 'container' }; assert.equal(keyTake.vRouteAt().model, 'b-model', 'voice key outside a channel: read at Send, as before');
  // The channel box's own mic (real desktop.js reply take): the same.
  route.now = start;
  const boxTake = runRecording(line + '\nthis.run = async () => {\n' + between(desk, "    const box = sid === '__new__' ? CHATS.chanBox", '    vFiles?.close();') + '};', { CHATS, wid: 'win', sid: '__new__', toast() {} });
  await boxTake.run(); route.now = { model: 'b-model', agent: 'container' };
  assert.equal(boxTake.vRouteAt().model, 'a-model', 'box mic: the starting agent\'s route');
  // Send takes the words from the box the take started in.
  const seal = runRecording(between(desk, '    const t = sealAt ? CHATS.takeComposer(', '\n'), { CHATS, sealAt: { wid: 'win', sid: '__new__', box: 'chan:host:launch' } });
  assert.deepEqual([...route.took], ['win', '__new__', 'chan:host:launch'], 'the sealed words come from the take\'s own box'); assert.ok(seal);
});

test('a box-mic take resumed after a reload (no tap pin left) still files into the channel carried by the take', async () => {
  const h = harness(); // no mic tap in this page: the pin comes with the take (phone replyTake, desktop vReply)
  const it = await h.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false, null, null, null, undefined, '', 'launch');
  assert.equal(h.sent[0].space, false); assert.deepEqual(h.filed, [['launch', it.sessionId, true]]);
  const app = withAppParts(withShellParts(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')));
  // The phone's reply-take record (real app.js replyTake) keeps box and Space over a reload ...
  const store = new Map();
  const rec = runRecording(block(app, '  function replyTake(') + '\nthis.replyTake = replyTake;', { W: { win: {} }, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } });
  rec.replyTake('take-1', { wid: 'win', sid: '__new__', box: 'chan:hermes:launch', space: 'launch' });
  const back = { ...rec.replyTake('take-1') };
  assert.equal(back.box, 'chan:hermes:launch'); assert.equal(back.space, 'launch', 'the reply-take record keeps box and Space over a reload');
  assert.equal(rec.replyTake('take-2'), null, 'another take: no pin');
  // ... and the resumed take sends with that Space (real app.js reply branch).
  const sends = [];
  const resumed = runRecording(`this.run = async function () {\n${block(app, '    if (rt) {\n      const files = takeFiles();')}\n};`, {
    rt: back, audio: 'AUDIO', snap: { seal: false, route: { model: 'm' }, custodyId: 'c1' }, takeFiles: () => [], V: {},
    CHATS: { sendVoiceTo: async (...a) => { sends.push(a); } }, releaseNative() {}, unhold() {}, OUTBOX: { transition: async () => {} } });
  await resumed.run();
  assert.equal(sends.length, 1); assert.deepEqual([sends[0][0], sends[0][1], sends[0].at(-1)], ['win', '__new__', 'launch'], 'filed into the channel carried by the take');
});

// The real addFiles from core/chats.js: an upload that finishes after another channel opened is saved with its own
// channel (its parked tray), and a failed one leaves that tray; the box in front is never written with it.
test('an upload finishing in a parked channel tray is saved to that channel; a failed one leaves it', async () => {
  const a = chats.indexOf('  async function addFiles(wid, list) {'), b = chats.indexOf('  const UPLOAD_ABORT = new Map();');
  const d = {}, c = { files: [], chanTrays: new Map() }, saves = [];
  let release; const gate = new Promise(r => { release = r; });
  const ctx = { INC: null, PEND: null, PREVIEW: {}, ch: () => c, refreshCompose() {}, paintUpload() {}, toast() {}, saveDraft: () => saves.push('front'), AbortController, URL: { createObjectURL: () => 'blob:x' },
    UPLOAD_ABORT: new Map(), KIT: { drafts: { get: k => d[k] || { text: '', files: [] }, set: (k, text, files = []) => { d[k] = { text, files: files.filter(f => f.id && !f.uploading) }; } } },
    uploadFile: async file => { await gate; if (file.name === 'bad.png') throw new Error('nope'); return { id: 'up-' + file.name, name: file.name, mime: file.type, bytes: 1 }; } };
  vm.createContext(ctx); vm.runInContext(chats.slice(a, b) + ';this.addFiles=addFiles;', ctx);
  d['chan:hermes:launch'] = { text: 'launch words', files: [] };
  const run = ctx.addFiles('win', [{ name: 'ok.png', type: 'image/png', size: 1 }, { name: 'bad.png', type: 'image/png', size: 1 }]);
  const parked = c.files; c.chanTrays.set('chan:hermes:launch', parked); c.files = []; // # Voice opened meanwhile
  release(); await run;
  assert.deepEqual(d['chan:hermes:launch'].files.map(f => f.id), ['up-ok.png'], 'saved with # Launch, the failed one gone');
  assert.equal(d['chan:hermes:launch'].text, 'launch words');
  assert.deepEqual(parked.map(f => f.name), ['ok.png'], 'the failed upload left the parked tray');
  assert.equal(c.files.length, 0, 'the box in front never got it');
});

test('#3317 a voice note in a new chat started in a project joins it and goes to its agent, sent from there or after leaving (main and routed)', async () => {
  for (const agent of ['', 'host', 'container', 'restricted']) for (const left of [false, true]) {
    const rec = { id: 'garden', agent: agent || 'hermes' }, h = harness({ thread: '__new__', projects: { rec: id => (id === 'garden' ? rec : null), agentOf: () => agent } });
    if (left) { h.w.thread = null; h.view.chan = { id: 'voice', name: 'Voice', agent: 'hermes' }; }
    const it = await h.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false, { model: 'm', provider: 'p', agent }, null, null, undefined, '', 'garden');
    assert.equal(h.sent[0].agent || '', agent); assert.equal(h.sent[0].model, 'm'); assert.deepEqual(h.filed.map(x => x.slice(0, 3)), [['garden', it.sessionId, true]]); assert.equal(h.filed[0][3] || '', agent);
    assert.deepEqual(JSON.parse(JSON.stringify(h.opened)), left ? [] : [['win', it.sessionId, { keepTrail: true }]], 'Back is the project');
  }
  const none = harness({ thread: '__new__', projects: { rec: () => null } });
  await none.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false); assert.equal(none.filed.length, 0, 'None: a one-off chat');
});

test('#3317 with Projects on a take takes and gives back the words of the very draft it started in, never another new chat\'s', () => {
  const h = seals({ 'agentnew:host': { text: 'for the host', files: [] }, new: { text: 'main words', files: [] } });
  h.view.box = ''; h.w.thread = '__new__'; h.agent = 'host'; h.c.draft = 'on screen in host'; // another project's new chat is open by Send
  const t = h.takeComposer('win', '__new__', 'new');
  assert.equal(t.text, 'main words'); assert.equal(h.c.draft, 'on screen in host');
  t.putBack(); assert.equal(h.d.new.text, 'main words'); assert.equal(h.c.draft, 'on screen in host');
  assert.equal(h.takeComposer('win', '__new__', 'agentnew:host').text, 'on screen in host', 'its own draft: what the box shows');
  // The routed draft was left, and the page dies before the outbox has the take: its words go back to that agent's slot.
  const g = seals({ 'agentnew:host': { text: 'for the host', files: [] } }); g.view.box = '';
  assert.match(g.takeComposer('win', '__new__', 'agentnew:host').key, /^sealed:agentnew:host:/);
  const after = seals({ ...g.d }); after.restoreSealed(); assert.equal(after.d['agentnew:host'].text, 'for the host'); assert.equal(after.d.new, undefined);
});

test('#3317 a private agent\'s model is refused in a project\'s new chat (it stays with the project\'s agent), and taken with no project', async () => {
  for (const [project, want] of [['trip', undefined], ['', 'restricted']]) {
    const h = harness({ thread: '__new__', chan: null, projects: { spaceNew: () => project } });
    await h.api.tweakModel('win', { id: 'tinfoil', agent: 'restricted' }).catch(() => {});
    assert.equal(h.state.newModel?.agent, want, project || 'none');
  }
});

test('#3317 a voice note started in a one-off new chat stays a one-off on its own agent, with another agent\'s project draft open by Send', async () => {
  const projects = { on: () => true, rec: () => null, spaceNew: () => 'garden', agentOf: () => 'host' };
  // the box mic (real chat-power.js)
  const h = harness({ thread: '__new__', agent: 'host', projects });
  await h.api.sendVoiceTo('win', '__new__', new Blob(['a']), [], false, { model: 'm', provider: 'p', agent: '' });
  assert.equal(h.sent[0].agent || '', ''); assert.equal(h.filed.length, 0);
  // the orb (real chats-send.js sendChat): voice brings its own project or none; typed words go where the box says
  const src = readFileSync(new URL('../web/core/chats-send.js', import.meta.url), 'utf8'), a = src.indexOf('  async function sendChat('), body = src.slice(a, src.indexOf('\n  }\n', a) + 4);
  const send = async opts => {
    const out = {}, ctx = runRecording(body + '\nthis.sendChat = sendChat;', { projects, W: { w: { id: 'w', app: 'chats', thread: '__new__' } }, ch: () => ({ draft: '', files: [] }), focusOf: () => null, winAgent: () => 'host', newKeyOf: () => 'agentnew:host',
      MAX_FILES: 10, window: {}, OUTBOX: { enqueue: async it => { out.sent = it; return { ...it, sessionId: 's9', durable: true }; } }, joinWords: (x, y) => [x, y].filter(Boolean).join(' '),
      KIT: { drafts: { get: () => ({}), clear() {}, set() {} } }, isWorking: () => false, pendRef: f => f, spaceMember: (...x) => { out.filed = x; } });
    await ctx.sendChat('w', 'hello', 'x', null, { sid: '__new__', ...opts }); return [out.sent.agent || '', out.filed?.[0] || ''];
  };
  assert.deepEqual(await send({ seal: null, route: { model: 'm', provider: 'p', agent: '' } }), ['', ''], 'voice');
  assert.deepEqual(await send({}), ['host', 'garden'], 'typed');
  // the route it is sent on (real app-voicesend.js): the agent it started with, not the one in front
  const ctx = { CHATS: { modelRoute: () => ({ model: 'b', agent: 'host' }) }, LIVE: null, V: {} }; ctx.window = ctx; ctx.WosModels = { snapshot: () => null }; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/app-voicesend.js', import.meta.url), 'utf8'), ctx);
  const { sendTapRoute } = ctx.WizCore.appParts.voicesend({ CHATS: ctx.CHATS, V: {} });
  assert.equal(sendTapRoute({ view: { id: 'w', thread: '__new__', box: 'new', chanAgent: '' }, route: { model: 'a', agent: '' } }, null).model, 'a');
});
