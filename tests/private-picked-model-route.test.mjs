import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { between } from './fixtures/source-slice.mjs';

// wizard-ux issue 3060: James picked DeepSeek in his Private agent's model picker and the reply came from GLM, the
// agent's default. The outbox rebuilt the picked choice without the agent it was picked for, so chat-models.js's
// agentRoute (which ignores a main-agent route riding along, the Philosopher/Fable case) dropped it for the default.
// Runs the real outbox.js, chat-models.js and agents.js together against a fake box and reads the run request.
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const OUTBOX = read('../web/outbox.js'), MODELS = read('../web/core/chat-models.js'), AGENTS = read('../web/core/agents.js'), LIVE = read('../web/live.js');
const PRIVATE = { id: 'private', label: 'Private', privacy: 'private', status: 'running', model: { provider: 'tinfoil', model: 'glm-5-3', allowed_models: ['glm-5-3', 'deepseek-v4-1-flash'], fallback: false } };
const PHIL = { id: 'philosopher', label: 'Philosopher', status: 'running', model: { provider: 'anthropic', model: 'claude-fable-5-1', allowed_models: ['claude-fable-5-1', 'claude-opus-5-5'] } };
const HERMES = { id: 'hermes', label: 'Hermes', is_default: true, status: 'running', model: { provider: 'anthropic', model: 'claude-opus-5-5' } };
const SETUPS = {
  'private beside the main agent': [HERMES, { ...PRIVATE }, PHIL],
  'private first (private is the default agent)': [{ ...HERMES, is_default: false, hidden: true }, { ...PRIVATE, is_default: true }, PHIL],
};

async function box(t, agents) {
  const runs = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString();
    if (req.url.startsWith('/wizard/hermes/v1/runs')) runs.push({ path: req.url, body: JSON.parse(body || '{}') });
    const json = req.url === '/wizard/v1/agents' ? { agents } : req.url.startsWith('/wizard/hermes/v1/runs') ? { run_id: 'run_1', status: 'running' } : {};
    res.writeHead(req.url.startsWith('/wizard/hermes/v1/runs') ? 202 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const timers = new Set(), rows = new Map();
  const indexedDB = { open() {
    const r = {};
    queueMicrotask(() => {
      r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction() {
        const tx = { objectStore() { return {
          getAll() { return { result: [...rows.values()].map(x => structuredClone(x)) }; },
          put(value) { rows.set(value.id, structuredClone(value)); return {}; },
          delete(id) { rows.delete(id); return {}; },
        }; } };
        setImmediate(() => tx.oncomplete?.()); return tx;
      } }; r.onsuccess();
    }); return r;
  } };
  const ctx = { console, Blob, URL, AbortController, AbortSignal, indexedDB, crypto: { randomUUID }, Promise, Headers, Response,
    document: { documentElement: { dataset: {} }, body: null, hidden: false, addEventListener() {}, querySelectorAll: () => [], dispatchEvent() {} },
    location: { pathname: '/', origin, search: '' },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, Event: class { constructor(type) { this.type = type; } }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    clearTimeout, clearInterval, setInterval: () => 0,
    setTimeout(fn, ms) { const h = setTimeout(fn, ms); h.unref(); timers.add(h); return h; },
    fetch: (path, init) => fetch(String(path).startsWith('http') ? path : origin + path, init),
    EventSource: function EventSource() {},
    WizLive: { session: () => null, agentOf: () => '', pinAgent() {} },
    WizConfig: { voicePrompt: () => '' },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(AGENTS, ctx); vm.runInNewContext(MODELS, ctx); vm.runInNewContext(OUTBOX, ctx);
  await ctx.WosAgents.load();
  ctx.WosModels.ready = true;
  t.after(async () => { for (const h of timers) clearTimeout(h); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const run = async () => { for (let i = 0; i < 400; i++) { if (runs.length) return runs[runs.length - 1]; await new Promise(r => setTimeout(r, 5)); } return null; };
  return { ctx, runs, run };
}

for (const [name, agents] of Object.entries(SETUPS)) {
  test(`${name}: a new private chat on picked DeepSeek is sent on DeepSeek`, async t => {
    const { ctx, run } = await box(t, agents);
    // The picker's option for the Private agent (its own picker, or the main Chats' Private group).
    const pick = ctx.WosAgents.modelOptions(ctx.WosAgents.get('private')).find(o => o.value === 'deepseek-v4-1-flash');
    assert.equal(pick.agent, 'private');
    const it = await ctx.WosOutbox.enqueue({ kind: 'new', sessionId: '', text: 'hello', source: 'chat', model: pick.value, provider: pick.provider, pickedFor: pick.agent, agent: 'private' });
    assert.equal(it.state === 'failed' ? it.error : '', '');
    assert.equal(it.model, 'deepseek-v4-1-flash', 'the saved item keeps the pick');
    const r = await run();
    assert.ok(r, 'a run was posted');
    assert.match(r.path, /agent=private/);
    assert.equal(r.body.model, 'deepseek-v4-1-flash');
  });

  test(`${name}: a reply in a private thread switched to DeepSeek is sent on DeepSeek`, async t => {
    const { ctx, run } = await box(t, agents);
    ctx.WizLive.agentOf = id => (id === 'wizard_p' ? 'private' : '');
    ctx.WizLive.session = id => (id === 'wizard_p' ? { id, agent: 'private', model: 'glm-5-3', provider: 'tinfoil' } : null);
    ctx.WosModels.selections.set('wizard_p', { model: 'deepseek-v4-1-flash', provider: 'tinfoil', version: 2 }); // the thread picker's change
    await ctx.WosOutbox.enqueue({ kind: 'reply', sessionId: 'wizard_p', text: 'again', source: 'chat' });
    const r = await run();
    assert.match(r.path, /agent=private/);
    assert.equal(r.body.model, 'deepseek-v4-1-flash');
  });

  test(`${name}: a model the agent can't use fails visibly and is never swapped for GLM`, async t => {
    const { ctx, runs } = await box(t, agents);
    const it = await ctx.WosOutbox.enqueue({ kind: 'new', sessionId: '', text: 'hello', source: 'chat', model: 'kimi-k3-1-pro', provider: 'tinfoil', pickedFor: 'private', agent: 'private' });
    assert.equal(it.state, 'failed');
    assert.match(it.error, /can’t use that model/);
    assert.equal(it.text, 'hello', 'the message is kept');
    await new Promise(r => setTimeout(r, 50));
    assert.equal(runs.length, 0, 'nothing was sent on GLM');
  });

  test(`${name}: a main-agent route riding along an agent send still falls back to the agent default`, async t => {
    const { ctx, run } = await box(t, agents);
    await ctx.WosOutbox.enqueue({ kind: 'new', sessionId: '', text: 'think', source: 'orb', model: 'claude-opus-5-5', provider: 'anthropic', agent: 'philosopher' });
    const r = await run();
    assert.match(r.path, /agent=philosopher/);
    assert.equal(r.body.model, 'claude-fable-5-1');
  });
}

// WizLive.send / reply (live.js), cut out and run with a WosModels that records the choice it is handed.
test('WizLive.send / reply carry the agent a picked model was made for', async () => {
  const seen = [];
  const ctx = { otherAgent: id => !!id && id !== 'hermes' };
  ctx.window = ctx;
  ctx.WosModels = { snapshot: (sid, choice, agent) => { seen.push({ sid, choice, agent }); throw new Error('stop'); } };
  vm.createContext(ctx);
  vm.runInContext(`this.L = {\n${between(LIVE, '    async send(input, opts = {}) {', '    /* Reply inside an existing thread')}${between(LIVE, '    async reply(id, input, opts = {}) {', '    /* Full message history of one thread')}};`, ctx);
  await assert.rejects(ctx.L.send('hi', { agent: 'private', model: 'deepseek-v4-1-flash', provider: 'tinfoil', pickedFor: 'private' }), /stop/);
  await assert.rejects(ctx.L.reply('wizard_1', 'hi', { model: 'deepseek-v4-1-flash', provider: 'tinfoil', pickedFor: 'private' }), /stop/);
  await assert.rejects(ctx.L.send('hi', { agent: 'philosopher', model: 'claude-opus-5-5', provider: 'anthropic' }), /stop/);
  assert.equal(seen[0].choice.agent, 'private');
  assert.equal(seen[0].agent, 'private');
  assert.equal(seen[1].choice.agent, 'private');
  assert.equal(seen[2].choice.agent, undefined, 'a main route riding along is not a pick');
});
