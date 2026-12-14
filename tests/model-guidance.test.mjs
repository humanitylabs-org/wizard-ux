// wizard-os#1629 (switch wizard/model-guidance, off by default): every model in the model menus gets a short "Best for"
// line and some a small tag, from one maintained list (web/core/model-guidance.json). The box's Store data adapter serves
// that list from wizard-ux main (tools/model-guidance-feed.mjs) so it changes with no release; the shipped copy is the
// fallback. Off, the menus are byte-for-byte what they were and nothing is fetched.
// Run: node --test tests/model-guidance.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createModelGuidanceFeed, MODEL_GUIDANCE_URL } from '../tools/model-guidance-feed.mjs';
import { createStoreDataRoutes } from '../tools/store-data-origin.mjs';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const LIST = JSON.parse(read('web/core/model-guidance.json'));
const ID = 'wizard/model-guidance';
const SHIPPED = 'https://box.test/core/model-guidance.json';

// The real chat-models.js with Claude, ChatGPT and Tinfoil connected. feed: what the box's adapter answers (null = down).
function models({ on = true, feed = LIST, shipped = LIST, agents } = {}) {
  const asked = [];
  const document = { documentElement: { dataset: { skin: 'nebula', tweaks: on ? `wizard/other ${ID}` : 'wizard/other' } }, currentScript: { src: 'https://box.test/core/chat-models.js' } };
  const answer = body => body ? { ok: true, json: async () => JSON.parse(JSON.stringify(body)) } : { ok: false, json: async () => ({}) };
  const fetch = async url => { asked.push(String(url)); return String(url) === SHIPPED ? answer(shipped) : String(url).endsWith('/wizard/v1/model-guidance') ? answer(feed) : answer(null); };
  const window = { WosAgents: agents || { lock: () => '<svg class="ag-lock"></svg>' } };
  const ctx = vm.createContext({ window, document, URL, AbortSignal, localStorage: { getItem: () => null }, fetch });
  vm.runInContext(read('web/core/chat-models.js'), ctx);
  const M = window.WosModels;
  const payload = { provider: 'claude-subscription-directsdk-experimental', model: 'claude-opus-5-5', providers: [
    { slug: 'claude-subscription-directsdk-experimental', authenticated: true, models: ['claude-fable-5-1', 'claude-opus-5-5', 'claude-sonnet-5', 'claude-haiku-4-5'] },
    { slug: 'openai-codex', authenticated: true, models: ['gpt-6.3-astra', 'gpt-6.1-sol', 'gpt-6-luna'] },
    { slug: 'wizard-tinfoil', is_user_defined: true, authenticated: true, models: ['glm-5-3', 'kimi-k3', 'deepseek-v4-1-flash'] },
  ] };
  M.providers = payload.providers;
  M.tinfoil = { provider: 'tinfoil', credentialStored: true };
  M.claudeAccounts = { accounts: [{ id: 'a1', status: 'ready' }] };
  M.options = M.normalize(payload);
  M.ready = true;
  return { M, asked, document };
}
// Each row of a menu: [name, tag, best-for line].
const rows = html => [...html.matchAll(/<button type="button" class="mrow[^"]*" data-mpick[^>]*><span class="mn"><b>(?:<svg[^>]*><\/svg>)?([^<]+)(?: <i class="mtag[^"]*">([^<]+)<\/i>)?<\/b>(?:<small class="mguide">([^<]+)<\/small>)?/g)].map(m => [m[1], m[2] || '', m[3] || '']);
const line = match => LIST.models.find(m => m.match === match).best_for;

test('on: the compact menu shows a Best for line under every model, Opus tagged Recommended, private models by privacy', async () => {
  const { M, asked } = models();
  await M.guideLoad();
  assert.equal(M.guideSrc, 'feed');
  assert.deepEqual(asked, ['/wizard-os-home/store-data/wizard/v1/model-guidance']);
  const got = rows(M.popHtml({ mode: 'new', cur: null }).html);
  assert.deepEqual(got.map(r => r[0]), ['Fable', 'Opus', 'Sonnet', 'Haiku', 'Astra', 'Sol', 'Luna', 'GLM', 'Kimi', 'DeepSeek Flash'], 'same models, same order: guidance never picks or reorders');
  const by = Object.fromEntries(got.map(r => [r[0], r]));
  assert.deepEqual(by.Opus, ['Opus', 'Recommended', line('claude:opus')]);
  assert.match(by.Opus[2], /^Best overall/);
  assert.equal(by.Fable[2], 'Best for writing');
  assert.match(by.Astra[2], /drawing with code/);
  for (const n of ['GLM', 'Kimi', 'DeepSeek Flash']) assert.deepEqual(by[n], [n, 'Private', line('private')]);
  assert.ok(got.every(r => r[2]), 'every row has its line');
  assert.equal(got.filter(r => r[1] === 'Recommended').length, 1, 'one recommendation only');
});

test('on: the full model sheet shows the same line, above the account line it already had', async () => {
  const { M } = models();
  await M.guideLoad();
  const html = M.sheetHtml({ mode: 'thread', cur: { model: 'claude-opus-5-5', provider: 'claude-subscription-directsdk-experimental' } }).html;
  const got = Object.fromEntries(rows(html).map(r => [r[0], r]));
  assert.deepEqual(got['Claude Opus'], ['Claude Opus', 'Recommended', line('claude:opus')]);
  assert.match(html, /<small class="mguide">Best overall[^<]*<\/small><small>Claude subscription · Default<\/small>/);
  assert.equal(got['GPT 6.3 Astra'][2], line('gpt:astra'));
});

test('off: both menus are exactly what main draws, and nothing is fetched', async () => {
  const a = models({ on: false });
  await a.M.guideLoad(); await a.M.load().catch(() => {});
  assert.equal(a.asked.some(u => /model-guidance/.test(u)), false, 'no guidance read while off');
  const pop = a.M.popHtml({ mode: 'new', cur: null }).html, sheet = a.M.sheetHtml({ mode: 'new', cur: null }).html;
  assert.doesNotMatch(pop + sheet, /mguide|mtag/);
  // The same list loaded earlier (switch turned off later) still shows nothing.
  const b = models({ on: true });
  await b.M.guideLoad();
  b.document.documentElement.dataset.tweaks = 'wizard/other';
  assert.equal(b.M.popHtml({ mode: 'new', cur: null }).html, pop);
  assert.equal(b.M.sheetHtml({ mode: 'new', cur: null }).html, sheet);
});

test('feed down: the shipped copy is used; a broken or hostile feed is never shown as HTML', async () => {
  const down = models({ feed: null });
  await down.M.guideLoad();
  assert.equal(down.M.guideSrc, 'shipped');
  assert.deepEqual(down.asked, ['/wizard-os-home/store-data/wizard/v1/model-guidance', SHIPPED]);
  assert.equal(rows(down.M.popHtml({ mode: 'new', cur: null }).html).find(r => r[0] === 'Opus')[2], line('claude:opus'));

  const bad = models({ feed: { schema: 'other', models: [] } });
  await bad.M.guideLoad();
  assert.equal(bad.M.guideSrc, 'shipped', 'wrong schema falls back');

  const hostile = models({ feed: { schema: 'wizard.model-guidance/1', models: [
    { match: 'claude:opus', best_for: '<img src=x onerror=alert(1)>', tag: '<b>x</b>' },
    { match: 'gpt:astra', best_for: 'x'.repeat(81) },
    { match: 'bad match!', best_for: 'ignored' },
  ] } });
  await hostile.M.guideLoad();
  const html = hostile.M.popHtml({ mode: 'new', cur: null }).html;
  assert.doesNotMatch(html, /<img|<b>x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /x{81}/, 'over-long lines are dropped');
  assert.equal(rows(html).find(r => r[0] === 'Opus')[1], '', 'a tag that is not plain words is dropped');

  const none = models({ feed: null, shipped: null });
  await none.M.guideLoad();
  assert.doesNotMatch(none.M.popHtml({ mode: 'new', cur: null }).html, /mguide/, 'no list at all: menus as before');
});

test('main chats vs routed agents (host-profile, container, restricted): private agents read private, others by model', async () => {
  const agent = { id: 'priv', label: 'Private', privacy: 'private', model: { provider: 'custom' } };
  const agents = {
    ready: true, lock: () => '<svg class="ag-lock"></svg>', others: () => [agent], isPrivate: a => a.privacy === 'private',
    modelOptions: () => [{ value: 'glm-5-3', provider: 'custom', name: 'GLM 5.3', description: '', agent: 'priv' }],
  };
  const { M } = models({ agents });
  await M.guideLoad();
  // Main Chats: the Private group (unified Chats) lists the private agent's model with the privacy line.
  const main = rows(M.sheetHtml({ mode: 'thread', cur: null, priv: M.privateOptions() }).html);
  assert.deepEqual(main.find(r => r[0] === 'GLM 5.3'), ['GLM 5.3', 'Private', line('private')]);
  // The agent's own chats (restricted to its models): same line in the sheet and the compact menu.
  assert.deepEqual(rows(M.sheetHtml({ mode: 'thread', cur: null, agent }).html), [['GLM 5.3', 'Private', line('private')]]);
  assert.deepEqual(rows(M.popHtml({ mode: 'thread', cur: null, agent }).html), [['GLM 5.3', 'Private', line('private')]]);
  // A standard (non-private) agent on a Claude model gets that family's line, not the privacy one.
  // Every routed runtime kind (host-profile, container, restricted) reads the same: the line follows the model and the
  // agent's privacy, never its runtime.
  for (const harness of ['host-profile', 'container', 'restricted']) {
    const std = { id: `std-${harness}`, label: 'Helper', harness, privacy: 'standard', model: { provider: 'anthropic' } };
    const priv = { ...agent, id: `priv-${harness}`, harness };
    const kinds = { ...agents, others: () => [std, priv], modelOptions: a => a === std ? [{ value: 'claude-opus-5-5', provider: 'anthropic', name: 'Claude Opus', description: '' }] : agents.modelOptions(a) };
    const S = models({ agents: kinds }).M;
    await S.guideLoad();
    assert.deepEqual(rows(S.popHtml({ mode: 'thread', cur: null, agent: std }).html), [['Claude Opus', 'Recommended', line('claude:opus')]], harness);
    assert.deepEqual(rows(S.sheetHtml({ mode: 'thread', cur: null, agent: priv }).html), [['GLM 5.3', 'Private', line('private')]], harness);
  }
});

test('the shipped list itself: valid, every line short, Miguel\u2019s calls kept', () => {
  assert.equal(LIST.schema, 'wizard.model-guidance/1');
  for (const m of LIST.models) {
    assert.match(m.match, /^(?:private|[a-z]+:[a-z0-9-]+)$/);
    assert.ok(m.best_for.length <= 80, m.match);
    if (m.tag) assert.ok(m.tag.length <= 12 && /^[\w -]+$/.test(m.tag), m.match);
  }
  assert.deepEqual(LIST.models.filter(m => m.tag === 'Recommended').map(m => m.match), ['claude:opus']);
  const { M } = models();
  // Every curated menu family has a line (a new family without one shows a bare name until the list is edited).
  for (const f of ['claude:fable', 'claude:opus', 'claude:sonnet', 'claude:haiku', 'gpt:astra', 'gpt:sol', 'gpt:luna']) assert.ok(LIST.models.some(m => m.match === f), f);
  assert.equal(typeof M.guideFor, 'function');
});

test('box adapter: serves the list from wizard-ux main, caches it an hour, keeps the last good copy, 502 when never read', async () => {
  let t = 0, calls = 0, up = true;
  const fetchImpl = async (url, opts) => {
    calls++; assert.equal(url, MODEL_GUIDANCE_URL); assert.equal(opts.redirect, 'error');
    if (!up) throw new Error('offline');
    return new Response(JSON.stringify(LIST), { status: 200 });
  };
  const feed = createModelGuidanceFeed({ fetchImpl, now: () => t });
  const a = await feed();
  assert.equal(a.status, 200); assert.deepEqual(a.body.models, LIST.models);
  t = 30 * 60e3; await feed(); assert.equal(calls, 1, 'cached');
  t = 61 * 60e3; up = false;
  const b = await feed(); assert.equal(b.status, 200); assert.equal(b.stale, true); assert.equal(calls, 2);
  const cold = createModelGuidanceFeed({ fetchImpl: async () => new Response('nope', { status: 404 }) });
  assert.equal((await cold()).status, 502);
  const big = createModelGuidanceFeed({ fetchImpl: async () => new Response('x'.repeat(70000), { status: 200 }) });
  assert.equal((await big()).status, 502, 'over 64 KB refused');
  assert.match(MODEL_GUIDANCE_URL, /^https:\/\/raw\.githubusercontent\.com\/humanitylabs-org\/wizard-ux\/main\/web\/core\/model-guidance\.json$/);
});

test('box adapter route: GET /wizard-os-home/store-data/wizard/v1/model-guidance answers the feed; a query is refused', async () => {
  const route = createStoreDataRoutes({ modelGuidance: async () => ({ status: 200, body: LIST }), appLogos: { list: () => [], get: () => null }, routerOwner: async () => false });
  const call = url => new Promise(resolve => {
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { resolve({ status: this.status, body: JSON.parse(String(body)) }); } };
    route({ method: 'GET', url, headers: {} }, res);
  });
  const ok = await call('/wizard-os-home/store-data/wizard/v1/model-guidance');
  assert.equal(ok.status, 200); assert.equal(ok.body.schema, 'wizard.model-guidance/1');
  assert.equal((await call('/wizard-os-home/store-data/wizard/v1/model-guidance?x=1')).status, 400);
});

// Codex P1 on PR 2917: the real chat-power picker path, main vs routed threads. The menu opens before the list has
// arrived; once it arrives the open menu repaints with the lines, and picking a row routes exactly as before.
function powered(kind, { on = true } = {}) {
  const document = { documentElement: { dataset: { skin: 'nebula', tweaks: on ? ID : '' } }, addEventListener() {}, currentScript: { src: 'https://box.test/core/chat-models.js' } };
  const agent = kind === 'main' ? null : { id: `ag-${kind}`, label: `Agent ${kind}`, kind, model: { provider: 'custom', default: 'claude-sonnet-5' } };
  const AG = { ready: true, lock: () => '', isOther: id => !!agent && id === agent.id, get: id => (agent && id === agent.id ? agent : null),
    others: () => (agent ? [agent] : []), isPrivate: () => false, modelName: (_a, m) => m,
    modelOptions: a => [{ value: 'claude-sonnet-5', provider: 'custom', name: 'Sonnet', agent: a.id, isGlobalDefault: true }],
    route: (a, want) => ({ model: want || 'claude-sonnet-5', provider: a.model.provider, agent: a.id }), allows: () => true };
  const state = {}, w = { id: 'win', thread: '__new__', ...(agent ? { agent: agent.id } : {}) };
  let html = '', release;
  const arrived = new Promise(r => { release = r; });
  const asked = [];
  const el = { querySelectorAll: () => [], querySelector: () => null, insertAdjacentHTML: (_p, h) => { html = h; }, classList: { add() {}, remove() {} }, style: { setProperty() {}, removeProperty() {} } };
  const fetch = async url => { asked.push(String(url)); await arrived; return { ok: true, json: async () => JSON.parse(JSON.stringify(LIST)) }; };
  const ctx = { setTimeout, clearTimeout, console, URL, AbortSignal, AbortController, document, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} },
    fetch, WizCore: { esc: String, clip: String }, WizConfig: { agent: () => 'Wizard' },
    WizLive: { session: () => null, agentOf: () => '' }, WosAgents: AG, Event: class {},
    ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: () => 0, cancelAnimationFrame() {} };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(read('web/core/chat-models.js'), ctx);
  const M = ctx.WosModels;
  const payload = { provider: 'anthropic', model: 'claude-opus-5-5', providers: [{ slug: 'anthropic', authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5'] }] };
  M.providers = payload.providers; M.claudeAccounts = { accounts: [{ id: 'a1', status: 'ready' }] };
  M.options = M.normalize(payload); M.ready = true; M.at = Date.now(); M.load = async () => M.options;
  vm.runInContext(read('web/core/chat-power.js'), ctx);
  const api = ctx.WosChatPower({ ch: () => state, CH: { win: state }, H: { win: () => w, root: () => el, overlay() {} },
    owner: id => id, winAgent: win => win.agent || '', elOf: () => el, closeRowSheet() {}, vib() {}, toast() {}, renderThreadNow() {} });
  const tap = sel => api.click({ target: { closest: s => (s === sel ? { dataset: { mpick: '0' } } : s === '.ch-mlabel' ? {} : null) } }, 'win');
  return { M, state, agent, asked, html: () => html, arrive: () => release(), open: () => tap('[data-chmodel]'), pick: () => tap('[data-mpick]') };
}
const settle = () => new Promise(r => setTimeout(r, 0));
for (const kind of ['main', 'host-profile', 'container', 'restricted']) {
  test(`picker path, ${kind}: the open menu gains its lines when the list arrives, and the pick routes as before`, async () => {
    const h = powered(kind);
    h.open();
    assert.doesNotMatch(h.html(), /mguide/, 'opened before the list arrived: names only');
    h.arrive(); await settle(); await settle(); await settle();
    const got = rows(h.html());
    if (kind === 'main') assert.deepEqual(got, [['Opus', 'Recommended', line('claude:opus')], ['Sonnet', '', line('claude:sonnet')]]);
    else assert.deepEqual(got, [['Sonnet', '', line('claude:sonnet')]]);
    h.pick();
    if (kind === 'main') assert.deepEqual({ ...h.state.newModel }, { model: 'claude-opus-5-5', provider: 'anthropic' });
    else assert.deepEqual({ ...h.state.newModel }, { model: 'claude-sonnet-5', provider: 'custom', agent: h.agent.id });
  });
  test(`picker path, ${kind}, switch off: no list read, no lines`, async () => {
    const h = powered(kind, { on: false });
    h.open(); h.arrive(); await settle(); await settle();
    assert.equal(h.asked.length, 0);
    assert.doesNotMatch(h.html(), /mguide|mtag/);
  });
}
