// Model in the chat header (wizard-ux issue 2083, switch wizard/header-model, off by default): like TG style, an open
// chat shows its model as a small pill ("Opus 5.5") at the top right of its header and the message box carries no
// model label. Runs the real chat-power.js and the thread paint's own model lines (core/chats-threadpaint.js) with the
// switch off and on, for the main agent and for routed agents (host-profile, container, restricted), and checks that a
// flip repaints every open chat. Browser proof: tests/qa-header-model.cjs.
// Run: node --test tests/header-model.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs';
import { between } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ID = 'wizard/header-model';

function power({ on = false, agent = null, model = 'claude-opus-5-5' } = {}) {
  const OPTS = [{ value: 'claude-opus-5-5', provider: 'anthropic', name: 'Claude Opus', isGlobalDefault: true }, { value: 'gpt-6.1-sol', provider: 'openai-codex', name: 'GPT 6.1 Sol' }];
  const listeners = {}, root = { dataset: { tweaks: on ? `wizard/thread-tracker ${ID}` : 'wizard/thread-tracker' } };
  const AG = agent ? { id: agent.id, label: agent.label, runtime: { kind: agent.kind }, privacy: agent.kind === 'restricted' ? 'private' : 'standard', model: { model, provider: 'anthropic' } } : null;
  const ctx = { console, URL, Intl, Date, File, Blob, Response, setTimeout, clearTimeout, location: { origin: 'https://fixture.invalid', href: 'https://fixture.invalid/', hostname: 'fixture.invalid' }, navigator: {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { documentElement: root, addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    WizCore: { esc: String, clip: s => s }, WizConfig: { agent: () => 'Fixture' }, WizLive: { session: () => null, agentOf: () => (agent ? agent.id : '') },
    WosAgents: { isOther: id => !!agent && id === agent.id, get: () => AG, isPrivate: a => a?.privacy === 'private', modelName: (a, m) => m, lock: () => '<svg class="ag-lock"></svg>', route: () => ({ model, provider: 'anthropic', agent: agent?.id }), mainRoute: () => null },
    WosModels: { ready: true, options: OPTS, load: async () => {}, currentRoute: () => ({ model, provider: OPTS.find(o => o.value === model)?.provider || 'anthropic' }), privateOptions: () => [],
      defaultOption: () => OPTS[0], name: v => (OPTS.find(o => o.value === v) || {}).name || v, short: v => (/opus/.test(v) ? 'Opus' : /sol/.test(v) ? 'GPT 6.1 Sol' : v), ours: () => false, sheetHtml: () => ({ list: OPTS, html: '' }) },
    WosOutbox: { unsent: () => [] } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('web/core/chat-kit.js'), ctx); vm.runInContext(read('web/core/chat-power.js'), ctx);
  const w = { id: 'win', app: 'chats', thread: 'thread-1' }, painted = [];
  const H = { root: () => ({ querySelectorAll: () => [] }), win: id => (id === 'win' ? w : null), recordReply: () => '', recordingFor: () => '', viewContext: () => '', overlay() {} };
  const api = ctx.WosChatPower({ ch: () => ({}), CH: { win: {} }, toast() {}, H, renderChats() {}, renderThreadNow: x => painted.push(x.id), owner: id => id,
    elOf: () => ({ querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML() {}, classList: { remove() {}, add() {} }, style: { removeProperty() {}, setProperty() {} } }),
    MIC_SVG: '<svg ', closeRowSheet() {}, vib() {}, isWorking: () => false, takeComposer: () => ({ text: '', files: [], done() {}, putBack() {} }), leaveAfterSend: () => false, openChat() {},
    winAgent: () => (agent ? agent.id : ''), chanOpen: () => null, chanSpaceOf: () => null, spaceMember() {}, chanBox: () => '', chanModel: () => null, setChanModel: () => false });
  const flip = v => { root.dataset.tweaks = v ? ID : ''; for (const fn of listeners['wos:experience'] || []) fn(); };
  return { api, w, flip, painted };
}
// The thread paint's own model lines (core/chats-threadpaint.js), run as they are.
const pick = between(withParts(read('web/core/chats.js')), '    const msw = PW?.modelSwitch && s !== undefined', '    const fail = PW &&');
const drawn = (PW, w, s = { id: 'thread-1' }) => { const c = { PW, s, w }; vm.runInNewContext(pick + 'this.r = { msw, mlabel, chip };', c); return c.r; };

test('switch off: nothing changes, the model stays a label in the message box and the header has none', () => {
  const { api, w } = power();
  assert.equal(api.headerModel(), false);
  const r = drawn(api, w);
  assert.equal(r.chip, '', 'no header pill');
  assert.match(r.mlabel, /class="ch-mlabel ch-model"/);
  assert.match(r.mlabel, />Opus<\/button>$/, 'the box label is exactly today\'s');
});

test('switch on: the header gets a TG style pill "Opus 5.5" and the box carries no model', () => {
  const { api, w } = power({ on: true });
  assert.equal(api.headerModel(), true);
  const r = drawn(api, w);
  assert.equal(r.mlabel, '', 'no box label'); assert.equal(r.msw, '', 'no slide row');
  assert.match(r.chip, /class="ch-model ch-hmodel"/);
  assert.match(r.chip, /data-chmodel/, 'the same control: tapping it opens the model menu');
  assert.match(r.chip, /<span>Opus 5\.5<\/span><i aria-hidden="true">▾<\/i>/);
  // A name that already carries its version is not doubled; a new chat names its model the same way.
  assert.match(drawn(power({ on: true, model: 'gpt-6.1-sol' }).api, w).chip, /<span>GPT 6\.1 Sol<\/span>/);
  assert.match(drawn(api, { ...w, thread: '__new__' }, null).chip, /<span>Opus 5\.5<\/span>/);
  // The switch is a listed, linked tweak package (off by default) with a help line.
  const cat = JSON.parse(read('web/tweaks/catalog.json')), man = JSON.parse(read('web/tweaks/wizard/header-model/manifest.json'));
  assert.ok(cat.tweaks.includes(ID)); assert.ok(!cat.defaults.includes(ID), 'off by default');
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2083']); assert.equal(man.area, 'chats');
  const help = Object.values(JSON.parse(read('skill/help.json'))).find(v => v && typeof v === 'object' && v[ID])?.[ID];
  assert.match(help?.where || '', /Try new features › Model in the chat header$/);
});

for (const kind of ['host-profile', 'container', 'restricted']) {
  test(`switch on, a routed ${kind} agent's chat: the same pill in the header, the box has none`, () => {
    const { api, w } = power({ on: true, agent: { id: 'qa-' + kind, label: 'QA ' + kind, kind } });
    const off = drawn(power({ agent: { id: 'qa-' + kind, label: 'QA ' + kind, kind } }).api, w);
    assert.match(off.mlabel, /ch-mlabel ch-model agent/, 'off: the agent keeps its box label');
    const r = drawn(api, w);
    assert.equal(r.mlabel, '');
    assert.match(r.chip, /class="ch-model ch-hmodel agent/);
    assert.match(r.chip, /Opus 5\.5/);
    if (kind === 'restricted') assert.match(r.chip, /ag-lock/, 'a private agent keeps its lock');
  });
}

test('flipping the switch repaints every open chat at once (no reload)', () => {
  const { flip, painted } = power();
  flip(true); assert.deepEqual(painted, ['win']);
  flip(true); assert.deepEqual(painted, ['win'], 'no repaint when nothing changed');
  flip(false); assert.deepEqual(painted, ['win', 'win']);
});

