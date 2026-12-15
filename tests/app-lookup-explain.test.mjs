// WizardApp.lookup.explain (wizard-agent-service issue 885): an app (Wisdom) uses the system AI Look up instead of its own
// copy. App side: web/core/app-client.js; shell side: web/core/app-services.js -> WosLookup.explain (core/lookup-pop.js)
// -> Agent Service POST /wizard/v1/lookup/stream. Only the words and their passage cross; never an agent or a thread.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { appClient } from './fixtures/app-client-harness.mjs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';

const services = withServicesParts(readFileSync(new URL('../web/core/app-services.js', import.meta.url), 'utf8'));
const pop = readFileSync(new URL('../web/core/lookup-pop.js', import.meta.url), 'utf8');

function frameFixture(WosLookup) {
  const replies = [], location = new URL('https://wizard.example/wizard-os-home/'); let listener;
  const child = { location: new URL('/wisdom/', location), document: {}, addEventListener() {}, postMessage(m) { replies.push(m); } };
  const frame = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, addEventListener() {}, removeEventListener() {} };
  const window = { WizCore: { apps: () => ({ APPS: [{ id: 'wisdom', kind: 'wizard', url: '/wisdom/' }] }) }, dispatchEvent() {}, WizConfig: {}, ...(WosLookup ? { WosLookup } : {}) };
  vm.runInNewContext(services, { window, location, URL, addEventListener(n, fn) { if (n === 'message') listener = fn; }, setInterval() {}, setTimeout, clearTimeout, document: { hidden: false, readyState: 'loading', addEventListener() {} }, CustomEvent: class {}, navigator: {} });
  const detach = window.WizAppServices.attach(frame, { appId: 'wisdom', path: '/wisdom/', isVisible: () => true });
  return { child, detach, replies, service: window.WizAppServices.connect(child, {}), message: e => listener(e) };
}

// The real lookup-pop.js with a stand-in Agent Service.
function popWith(respond) {
  const sent = [];
  const window = { addEventListener() {}, getSelection: () => null };
  const enc = new TextEncoder();
  const fetch = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    const r = await respond(JSON.parse(init.body));
    if (r.status !== 200) return { ok: false, status: r.status, json: async () => r.json };
    const chunks = [enc.encode(r.lines.map(l => JSON.stringify(l)).join('\n') + '\n')];
    return { ok: true, status: 200, body: { getReader: () => ({ read: async () => chunks.length ? { value: chunks.shift(), done: false } : { done: true } }) } };
  };
  vm.runInNewContext(pop, { window, document: { readyState: 'complete', addEventListener() {} }, fetch, TextDecoder, AbortController, setTimeout, clearTimeout, requestAnimationFrame() {}, cancelAnimationFrame() {}, getComputedStyle: () => ({}) });
  return { L: window.WosLookup, sent };
}

test('the system Look up answers an app with the fast model the server picked, from the words and passage only', async () => {
  const { L, sent } = popWith(() => ({ status: 200, lines: [{ type: 'delta', text: 'A maker' }, { type: 'reset' }, { type: 'done', text: ' A creator god of the material world. ', model: 'gpt-5.4-mini', provider: 'chatgpt' }] }));
  const r = await L.explain({ text: ' “demiurge,” ', before: 'In Plato the', after: 'shapes matter.', agent: 'main', session: 's1', frame: 'x' });
  assert.deepEqual({ ...r }, { text: 'A creator god of the material world.', model: 'gpt-5.4-mini' });
  assert.equal(sent[0].url, '/wizard/v1/lookup/stream');
  assert.deepEqual(Object.keys(sent[0].body), ['text', 'before', 'after'], 'no agent, session or frame from an app');
  assert.equal(sent[0].body.text, 'demiurge'); assert.equal(sent[0].body.before, 'In Plato the “'); assert.equal(sent[0].body.after, ',” shapes matter.');
});

test('no usable subscription: the server\'s plain reason comes back, never a generic "unavailable"; bad input rejects', async () => {
  const { L } = popWith(() => ({ status: 503, json: { error: 'lookup_no_provider', detail: 'Look up needs a connected Claude, ChatGPT or Tinfoil subscription. Connect one in its app, then tap Retry.' } }));
  const r = await L.explain({ text: 'logos' });
  assert.equal(r.unavailable, true); assert.match(r.reason, /needs a connected Claude, ChatGPT or Tinfoil subscription/);
  await assert.rejects(L.explain({ text: ' “ ” ' }), /short phrase/);
  // Issue 2991: a sentence goes whole; longer than a paragraph is cut to its first part, never refused.
  const whole = popWith(() => ({ status: 200, lines: [{ type: 'done', text: 'It says the maker copies a perfect model.', model: 'claude-haiku-4-5' }] }));
  const sentence = 'The demiurge shapes the world from an eternal model that never changes';
  assert.equal((await whole.L.explain({ text: sentence })).text, 'It says the maker copies a perfect model.');
  assert.equal(whole.sent[0].body.text, sentence);
  await whole.L.explain({ text: 'word '.repeat(400) });
  assert.equal(whole.sent[1].body.text.split(/\s+/).length, 200);
  const bad = popWith(() => ({ status: 200, lines: [{ type: 'done', text: '- a\n- b', model: '' }] }));
  assert.equal((await bad.L.explain({ text: 'logos' })).unavailable, true, 'an invalid answer is not shown');
});

test('a verified app frame reaches the system Look up, two at a time; stale or detached documents cannot', async () => {
  const asked = [], waits = [];
  const f = frameFixture({ explain: q => { asked.push(q); return new Promise(resolve => waits.push(resolve)); } });
  const a = f.service.lookup.explain({ text: 'logos', before: 'In the beginning was the', after: '.', agent: 'main' });
  const b = f.service.lookup.explain({ text: 'logos' });
  const c = await f.service.lookup.explain({ text: 'logos' });
  assert.equal(c.unavailable, true); assert.match(c.reason, /busy/);
  assert.deepEqual(Object.keys(asked[0]), ['text', 'before', 'after']);
  waits.forEach(w => w({ text: 'The divine word or reason.', model: 'claude-haiku-4-5' }));
  assert.equal((await a).text, 'The divine word or reason.'); await b;
  await assert.rejects(f.service.lookup.explain({ text: 5 }), /Invalid Look up text/);
  const g = frameFixture({ explain: async () => ({ text: 'x', model: 'm' }) }); g.child.document = {};
  await assert.rejects(g.service.lookup.explain({ text: 'logos' }));
  const h = frameFixture({ explain: async () => ({ text: 'x', model: 'm' }) }); h.detach();
  await assert.rejects(h.service.lookup.explain({ text: 'logos' }));
  assert.equal((await frameFixture(null).service.lookup.explain({ text: 'logos' })).unavailable, true, 'an older shell says so');
});

test('postMessage transport admits lookup.explain and the app SDK sends only the three strings', async () => {
  const f = frameFixture({ explain: async q => ({ text: 'Reason. ' + q.text, model: 'claude-haiku-4-5' }) });
  await f.message({ origin: 'https://wizard.example', source: f.child, data: { type: 'wizard:app:request', version: 1, id: 'lk-1', op: 'lookup.explain', args: { text: 'logos' } } });
  assert.equal(f.replies.at(-1).value.text, 'Reason. logos');
  const app = appClient(); await app.hello();
  assert.ok(Object.isFrozen(app.api.lookup), 'apps cannot swap the Look up API');
  const asked = app.api.lookup.explain({ text: 'logos', before: 'b', after: 'a', agent: 'main', session: 'x' });
  const [req] = app.requests('lookup.explain');
  assert.deepEqual(Object.keys(req.args), ['text', 'before', 'after']);
  assert.ok(app.delays.includes(60000));
  app.reply(req, { text: 'words', model: 'm' }); assert.equal((await asked).text, 'words');
});
