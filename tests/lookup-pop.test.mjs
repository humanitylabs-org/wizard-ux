// AI Look up: static + unit contract for the Chats selection menu entry and the shared popover (core/lookup-pop.js).
// The real-browser behaviour (same-frame paint, abort, Back, retry, copy) is tests/lookup-pop.browser.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
import { pageAssets } from './fixtures/w1-pages.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { withParts } from './fixtures/chats-parts.mjs';
import { withShellParts } from './fixtures/shell-parts.mjs';
const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const menuSrc = read('core/sel-menu.js'), popSrc = read('core/lookup-pop.js'), popCss = read('core/lookup-pop.css'), chatsCss = read('core/chats.css');

function menuIn(store = {}) {
  const w = { getSelection: () => ({ isCollapsed: true }), addEventListener() {}, innerWidth: 400, innerHeight: 800 };
  const ctx = { window: w, document: { readyState: 'complete', addEventListener() {}, documentElement: { dataset: {} } },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }, requestAnimationFrame() {}, getComputedStyle: () => ({ getPropertyValue: () => '' }), console };
  vm.createContext(ctx); vm.runInContext(menuSrc, ctx);
  return { M: w.WosSelMenu, store };
}

test('the selection menu offers Look up between Quote and Search/Select all, on by default', () => {
  const { M } = menuIn();
  assert.deepEqual([...M.ITEMS.map(i => i.id)], ['copy', 'share', 'quote', 'lookup', 'search', 'all']);
  assert.deepEqual([...M.enabled()], ['copy', 'share', 'save', 'quote', 'lookup', 'search', 'all'], 'Save (reply shortcuts, issue 2186) sits after Share');
  assert.equal(M.ITEMS.find(i => i.id === 'lookup').label, 'Ask AI');
  // the menu's real button row (show()'s render), on a page: one control per action, Look up among them
  const row = runRecording(`this.f = ids => ''\n${between(menuSrc, '      + ids.map(id => {', ".join('');")}.join('');`, { ITEMS: M.ITEMS, SAVE_ITEM: { id: 'save', label: 'Save', icon: '' }, svg: () => '<svg></svg>', esc: String });
  const page = createDocument(); page.body.innerHTML = row.f([...M.enabled()]);
  assert.deepEqual(page.querySelectorAll('[data-sm]').map(b => b.dataset.sm), ['copy', 'share', 'save', 'quote', 'lookup', 'search', 'all'], 'one control per action');
  assert.equal(page.querySelector('[data-sm="lookup"]').textContent, 'Ask AI');
});

test('a menu saved before Look up existed gains it; a choice made after respects the toggle', () => {
  const old = menuIn({ 'wos.selmenu': JSON.stringify(['copy', 'quote']) });
  assert.deepEqual([...old.M.enabled()], ['copy', 'save', 'quote', 'lookup'], 'new items (Save, Look up) start on, old choices kept');
  old.M.setEnabled(['copy', 'quote']); // Settings → Text selection menu switching Look up off
  assert.deepEqual([...old.M.enabled()], ['copy', 'quote'], 'switched off stays off');
  assert.deepEqual(JSON.parse(old.store['wos.selmenu.known']), ['copy', 'share', 'save', 'quote', 'lookup', 'search', 'all']);
  assert.match(old.M.html(), /data-smset="lookup"/, 'Settings → Text selection menu has the Look up toggle');
  assert.match(old.M.html(), /Ask AI/, 'its row is named Ask AI (issue 3157), the saved id stays lookup');
  assert.doesNotMatch(old.M.html(), /Look up/, 'no row still says Look up');
});

// The real lookup-pop.js on tests/fixtures/mini-dom.mjs: the popover it draws, and what fetch saw when it was asked.
function popDom({ fetch } = {}) {
  const doc = createDocument(), asked = [];
  const w = { addEventListener() {}, innerWidth: 400, innerHeight: 800, getSelection: () => ({ isCollapsed: true, rangeCount: 0 }) };
  const ctx = { window: w, document: doc, getComputedStyle: () => ({ getPropertyValue: () => '', userSelect: 'text' }), requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    fetch: fetch || ((url, o) => { const el = doc.querySelector('.wos-lookup'); asked.push({ url, painted: el && !el.hidden ? el.querySelector('.lk-body').textContent : null }); return new Promise(() => {}); }),
    AbortController, TextDecoder, setTimeout: () => 0, clearTimeout() {}, console };
  vm.createContext(ctx); vm.runInContext(popSrc, ctx);
  return { L: w.WosLookup, doc, asked, w, ctx };
}
test('Look up is hidden in private/Incognito threads and inside the popover itself; the tap paints before any request', () => {
  // the real lookupOk (sel-menu.js) over the thread scope Chats reports
  const scopes = { pub: { private: false, frame: 'Wizard · Trip', agent: '', session: 's1' }, inc: { private: true } };
  const ok = runRecording(block(menuSrc, '  function lookupOk(c) {') + '\nglobalThis.ok = lookupOk;',
    { window: { WosLookup: { open() {} } }, host: () => ({ chats: { lookupScope: wid => { if (wid === 'boom') throw new Error('x'); return scopes[wid] || null; } } }) }).ok;
  const inMsg = { closest: s => (s === '.msg' ? {} : null) };
  assert.equal(ok({ wid: 'pub', block: inMsg }), true, 'a chat message in an ordinary thread');
  assert.equal(ok({ wid: 'inc', block: inMsg }), false, 'private / Incognito thread');
  assert.equal(ok({ wid: 'gone', block: inMsg }), false, 'unresolved scope fails closed');
  assert.equal(ok({ wid: 'boom', block: inMsg }), false, 'a scope error fails closed');
  assert.equal(ok({ wid: 'pub', block: inMsg, lk: true }), false, 'inside the popover itself');
  assert.equal(ok({ wid: '', block: { closest: () => null } }), false, 'words outside a chat message');
  // chats.js lookupScope: an Incognito window is private
  const chats = withParts(withShellParts(read('core/chats.js')));
  const scope = runRecording(block(chats, '  function lookupScope(id) {') + '\nglobalThis.scope = lookupScope;',
    { W: { a: { thread: 's1' } }, INC: { active: id => id === 'a' }, LIVE: { isPrivate: () => false }, AGS: () => ({ isPrivate: () => false }), winAgent: () => '', agentRec: () => null, agentName: () => 'Wizard', winTitle: () => 'Trip' }).scope;
  assert.equal(scope('a').private, true); assert.equal(scope('missing'), null);
  // the menu's Look up tap (sel-menu.js run): the popover opens on the tap, with no await before it
  const p = popDom(), opened = [];
  const real = p.L.open;
  const menu = runRecording(block(menuSrc, '  async function run(id) {') + '\nglobalThis.run = run;',
    { window: { WosLookup: { contextOf: () => ({ before: 'See ', after: ' next' }), open: o => { opened.push(o.text); return real(o); } } }, cur: { text: 'Timaeus', wid: 'pub', range: null },
      host: () => ({ chats: { lookupScope: wid => scopes[wid] } }) });
  void menu.run('lookup');
  assert.deepEqual(opened, ['Timaeus'], 'open is called synchronously, on the tap');
  assert.equal(p.asked.length, 1, 'then the request');
  assert.equal(p.asked[0].painted, 'Explaining…', 'the popover was painted before the request went out');
  assert.equal(p.L.state.request.frame, 'Wizard · Trip');
  // a private thread, re-checked at the tap: nothing opens
  const priv = runRecording(block(menuSrc, '  async function run(id) {') + '\nglobalThis.run = run;',
    { window: { WosLookup: { contextOf: () => ({ before: '', after: '' }), open: o => opened.push('private:' + o.text) } }, cur: { text: 'x', wid: 'inc', range: null }, host: () => ({ chats: { lookupScope: wid => scopes[wid] } }) });
  void priv.run('lookup'); assert.ok(!opened.includes('private:x'));
});

// A Wisdom lookup stream the test controls: newline-delimited JSON events, sent when the test says so.
function wisdom() {
  const calls = [];
  const fetch = (url, o) => new Promise(resolve => {
    const call = { url, o, body: JSON.parse(o.body), aborted: false };
    // an abort is recorded, but the answer may already be on its way: the popover's own fence must drop it
    o.signal?.addEventListener('abort', () => { call.aborted = true; });
    call.answer = (events, { ok = true, status = 200, json = {} } = {}) => {
      const chunks = events.map(e => new TextEncoder().encode(JSON.stringify(e) + '\n'));
      resolve({ ok, status, json: async () => json, body: { getReader: () => ({ read: async () => (chunks.length ? { value: chunks.shift(), done: false } : { done: true }) }) } });
    };
    calls.push(call);
  });
  return { fetch, calls };
}
const settleAll = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };

test('popover contract: Wisdom endpoint shape, server-picked fast model, abort fences, no storage, no tokens', async () => {
  const g = wisdom(), touched = [];
  const p = popDom({ fetch: g.fetch });
  for (const k of ['localStorage', 'sessionStorage', 'indexedDB']) for (const o of [p.w, p.ctx]) Object.defineProperty(o, k, { get() { touched.push(k); return {}; } });
  const body = () => p.doc.querySelector('.wos-lookup .lk-body').textContent;
  // one POST to the agent service's lookup stream, same-origin cookies only, no credentials of its own
  p.L.open({ text: 'Timaeus', before: 'read the ', after: ' dialogue' });
  assert.equal(g.calls.length, 1);
  const c = g.calls[0];
  assert.equal(c.url, '/wizard/v1/lookup/stream'); assert.equal(c.o.method, 'POST'); assert.equal(c.o.credentials, 'same-origin');
  assert.deepEqual(Object.keys(c.o.headers), ['Content-Type'], 'no Authorization header');
  assert.equal(c.body.text, 'Timaeus'); assert.equal(c.body.before, 'read the '); assert.equal(c.body.after, ' dialogue');
  c.answer([{ type: 'delta', text: 'A dialogue ' }, { type: 'done', model: 'claude-haiku-4-5', text: 'A dialogue by Plato.' }]); await settleAll();
  assert.equal(body(), 'A dialogue by Plato.', 'the fast model\'s answer is shown');
  assert.match(p.doc.querySelector('.wos-lookup').textContent, /AI explanation/);
  // a done with no model or a malformed model id, or an empty answer, is refused
  for (const done of [{ type: 'done', text: 'Plato wrote it.' }, { type: 'done', model: 'bad model!', text: 'Plato wrote it.' }, { type: 'done', model: 'claude-haiku-4-5', text: ' ' }]) {
    p.L.open({ text: 'Critias' }); g.calls.at(-1).answer([done]); await settleAll();
    assert.equal(body().replace(/\s*Retry$/, ''), 'AI explanation unavailable.', JSON.stringify(done).slice(0, 60));
    assert.ok(p.doc.querySelector('[data-lk-retry]'), 'with Retry');
  }
  // wizard-agent-service issue 1027: an answer over the limits is trimmed to its last full sentence, never thrown away
  const line = 'Plato wrote this late dialogue about the making of the world. ';
  p.L.open({ text: 'Phaedo' }); g.calls.at(-1).answer([{ type: 'delta', text: line.repeat(12) }, { type: 'done', model: 'claude-haiku-4-5', text: line.repeat(12) }]); await settleAll();
  assert.equal(p.L.state.status, 'done'); assert.equal(body(), line.repeat(6).trim());
  assert.equal(p.doc.querySelector('.lk-note'), null, 'no note when nobody took over');
  // another subscription took over part-way: one line says so; the next lookup does not carry it
  const took = 'Claude stopped part-way; answered by ChatGPT';
  p.L.open({ text: 'Meno' }); g.calls.at(-1).answer([{ type: 'delta', text: 'Half an ans' }, { type: 'reset' }, { type: 'done', model: 'gpt-5.4-mini', provider: 'chatgpt', text: 'A dialogue on virtue.', note: took }]); await settleAll();
  assert.equal(p.doc.querySelector('.lk-note').textContent, took);
  p.L.open({ text: 'Phaedo' }); await settleAll(); assert.equal(p.doc.querySelector('.lk-note'), null, 'the next lookup carries no old note');
  // issue 885: the server picks the fast model (the owner's primary subscription, or the next one): any model id is shown,
  // and a `reset` after a failed route drops the partial text before the next route's answer
  p.L.open({ text: 'Hermocrates' }); g.calls.at(-1).answer([{ type: 'delta', text: 'Half an ans' }, { type: 'reset' }, { type: 'done', model: 'gpt-5.4-mini', provider: 'chatgpt', text: 'A general in the dialogue.' }]); await settleAll();
  assert.equal(body(), 'A general in the dialogue.', 'the server-picked model\'s answer is shown');
  assert.equal(p.L.state.model, 'gpt-5.4-mini');
  assert.match(p.doc.querySelector('.wos-lookup').textContent, /AI explanation · gpt-5\.4-mini/);
  // no route left: the server's plain reason is shown (what is missing), with Retry, never the generic line
  p.L.open({ text: 'Timaeus of Locri' });
  g.calls.at(-1).answer([], { ok: false, status: 503, json: { error: 'lookup_no_provider', detail: 'Ask AI needs a connected Claude or ChatGPT subscription. Connect one in the Claude or ChatGPT app, then tap Retry.' } }); await settleAll();
  assert.equal(body().replace(/\s*Retry$/, ''), 'Ask AI needs a connected Claude or ChatGPT subscription. Connect one in the Claude or ChatGPT app, then tap Retry.');
  assert.ok(p.doc.querySelector('[data-lk-retry]'), 'with Retry');
  // a newer lookup aborts the older request, and the older answer never paints over it
  p.L.open({ text: 'Atlantis' }); const older = g.calls.at(-1);
  p.L.open({ text: 'Solon' }); const newer = g.calls.at(-1);
  assert.equal(older.aborted, true, 'the superseded request is aborted');
  newer.answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'An Athenian lawmaker.' }]); await settleAll();
  older.answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'A lost island.' }]); await settleAll();
  assert.equal(body(), 'An Athenian lawmaker.');
  // closing aborts too; an empty selection is never sent
  p.L.open({ text: 'Critias' }); const open = g.calls.at(-1); p.L.close(); assert.equal(open.aborted, true);
  const n = g.calls.length;
  p.L.open({ text: ' “ ” ' });
  assert.equal(g.calls.length, n, 'nothing to explain: nothing asked');
  assert.equal(body(), 'Select a word or short phrase to explain.');
  assert.deepEqual(touched, [], 'nothing stored in the browser');
});

// Issue 2991 (James: "I just want a way to highlight something and have the AI explain it to me briefly"): one word, one
// sentence and a full paragraph are each sent whole; past the server's limits the first paragraph-sized part is explained,
// the rest leads the after-context, and the small line says so.
const SENTENCE = "The demiurge appears in Plato's Timaeus as a craftsman who shapes the world from an eternal model.";
const PARAGRAPH = `${SENTENCE} ${'He looks to the unchanging forms and makes the visible cosmos as good a likeness of them as matter allows. '.repeat(8)}`.trim();
test('Look up explains a word, a sentence or a whole paragraph, and the first part of anything longer', async () => {
  assert.ok(PARAGRAPH.length > 900 && PARAGRAPH.length <= 1200 && PARAGRAPH.split(/\s+/).length <= 200);
  const g = wisdom(), p = popDom({ fetch: g.fetch });
  const small = () => p.doc.querySelector('.wos-lookup small').textContent;
  for (const text of ['demiurge', SENTENCE, PARAGRAPH]) {
    p.L.open({ text, before: 'Earlier words. ', after: ' Later words.' });
    const call = g.calls.at(-1);
    assert.equal(call.body.text, text.replace(/[.]$/, ''), `${text.length} characters sent whole`);
    assert.equal(p.L.state.cut, false); assert.equal(small(), 'AI explanation');
    call.answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'The craftsman god shapes the world after a perfect pattern.' }]); await settleAll();
    assert.equal(p.doc.querySelector('.wos-lookup .lk-body').textContent, 'The craftsman god shapes the world after a perfect pattern.');
  }
  // Two paragraphs: still offered, never refused; the first ≤1,200 characters / ≤200 words, ending on a sentence.
  const long = `${PARAGRAPH} ${PARAGRAPH}`;
  p.L.open({ text: long, before: 'Earlier words. ', after: ' Later words.' });
  const call = g.calls.at(-1);
  assert.ok(call.body.text.length <= 1200 && call.body.text.split(/\s+/).length <= 200, 'within the server limits');
  assert.ok(call.body.text.length > 900, 'about a paragraph, not a phrase');
  assert.ok(long.startsWith(call.body.text) && /[.]$/.test(call.body.text), 'the first part, ending on a sentence');
  assert.ok(call.body.after.length <= 800 && long.slice(call.body.text.length).trim().startsWith(call.body.after.trim().slice(0, 40)), 'the rest leads the after-context, ≤800');
  assert.equal(call.body.before, 'Earlier words. ');
  assert.equal(p.L.state.cut, true); assert.equal(small(), 'AI explanation · first part only');
  call.answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'The craftsman god shapes the world after a perfect pattern.' }]); await settleAll();
  assert.equal(small(), 'AI explanation · first part only', 'the answer keeps saying so');
  // One endless word is cut at the character limit.
  p.L.open({ text: 'x'.repeat(1500) }); assert.equal(g.calls.at(-1).body.text.length, 1200);
  p.L.close(); p.L.open({ text: 'logos' }); assert.equal(p.L.state.cut, false, 'a newer short lookup is whole again');
});

// Issue 885, chat parity: a lookup from a main, host-profile, container or restricted thread carries that thread's agent and
// session, and the server-picked fallback answer (after a reset), the server's no-route reason and Retry behave the same.
test('per agent kind: server-picked fallback answer, reset, plain no-route reason and Retry are the same for every thread', async () => {
  for (const kind of ['main', 'host-profile', 'container', 'restricted']) {
    const g = wisdom(), p = popDom({ fetch: g.fetch });
    const body = () => p.doc.querySelector('.wos-lookup .lk-body').textContent;
    const agent = kind === 'main' ? '' : `qa-${kind}`, session = `s-${kind}`;
    p.L.open({ text: 'Timaeus', before: 'read the ', after: ' dialogue', agent, session, frame: `QA ${kind} · Title` });
    const first = g.calls.at(-1);
    assert.equal(first.body.agent, agent || undefined, kind); assert.equal(first.body.session, session, kind);
    first.answer([{ type: 'delta', text: 'Half an ans' }, { type: 'reset' }, { type: 'done', model: 'gpt-5.4-mini', provider: 'chatgpt', text: 'A dialogue by Plato.', note: 'Claude stopped part-way; answered by ChatGPT' }]); await settleAll();
    assert.equal(p.doc.querySelector('.lk-note').textContent, 'Claude stopped part-way; answered by ChatGPT', `${kind}: the takeover is said`);
    assert.equal(body(), 'A dialogue by Plato.', `${kind}: fallback answer shown`);
    assert.equal(p.L.state.model, 'gpt-5.4-mini', kind);
    p.L.open({ text: 'Critias', agent, session });
    g.calls.at(-1).answer([], { ok: false, status: 503, json: { error: 'lookup_provider_failed', detail: 'Ask AI could not get an answer: Claude is signed out. Tap Retry to try again.' } }); await settleAll();
    assert.equal(body().replace(/\s*Retry$/, ''), 'Ask AI could not get an answer: Claude is signed out. Tap Retry to try again.', `${kind}: reason shown`);
    p.L.retry(); const again = g.calls.at(-1);
    assert.equal(again.body.session, session, `${kind}: Retry asks again for the same thread`);
    again.answer([{ type: 'done', model: 'claude-haiku-4-5', provider: 'claude', text: 'A dialogue about Atlantis.' }]); await settleAll();
    assert.equal(body(), 'A dialogue about Atlantis.', `${kind}: Retry answered`);
  }
});

test('popover is opaque, skinned by --wz-* tokens, selectable, and owns one Back layer', () => {
  const p = popDom({ fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  p.L.open({ text: 'Timaeus' });
  const pop = p.doc.querySelector('.wos-lookup'), sheets = [popCss, chatsCss].join('\n');
  const won = cascade(pop, sheets);
  assert.equal(won.background.value, 'var(--wz-panel)', 'opaque panel');
  assert.equal(won.color.value, 'var(--wz-text)'); assert.equal(won.border.value, '1px solid var(--wz-border)');
  assert.equal(won['border-radius'].value, 'var(--wz-radius)'); assert.equal(won['font-family'].value, 'var(--wz-font-ui)');
  assert.equal(won['backdrop-filter'], undefined, 'no glass');
  const literal = /#[0-9a-f]{3,8}\b|rgba?\(/i;
  for (const el of [pop, ...pop.querySelectorAll('*')]) for (const [prop, d] of Object.entries(cascade(el, popCss)))
    assert.doesNotMatch(d.value, literal, `${el.className || el.localName} ${prop}: tokens only (the kit defaults are the dark standalone fallback)`);
  assert.equal(cascade(pop.querySelector('.lk-body'), sheets)['font-size'].value, 'var(--wz-text-lg)');
  assert.equal(cascade(pop.querySelector('.lk-body'), sheets)['user-select'].value, 'text', 'its words are selectable');
  return new Promise(r => setTimeout(r, 0)).then(() => {
    const retry = pop.querySelector('.lk-retry'); assert.ok(retry, 'the error state offers Retry');
    assert.equal(cascade(retry, sheets)['user-select'].value, 'none', 'the Retry button is not');
    assert.equal(cascade(retry, sheets).color.value, 'var(--wz-accent)');
    // the shared Back catalog (escape-back.js): one press closes the popover, the next has nothing to close
    const ctx = vm.createContext({ window: p.w, document: { documentElement: {} }, MutationObserver: class { observe() {} disconnect() {} }, queueMicrotask() {} });
    vm.runInContext(read('core/escape-back.js'), ctx);
    const stack = p.w.WizEscapeBack.create(); p.w.WizEscapeBack.installOwners(stack, { chats: () => ({}), links: () => null });
    assert.equal(stack.run(), 'lookup'); assert.equal(p.L.isOpen, false); assert.equal(stack.run(), '');
    for (const page of ['index.html', 'desktop.html']) {
      const { srcs, styles } = pageAssets(page);
      assert.ok(styles.includes('core/lookup-pop.css'), page);
      assert.ok(srcs.indexOf('core/sel-menu.js') >= 0 && srcs.indexOf('core/sel-menu.js') < srcs.indexOf('core/lookup-pop.js'), page);
    }
  });
});

// static-rule: the components inventory (docs/COMPONENTS.md) names the shared lookup popover (a docs check)
test('docs/COMPONENTS.md lists WosLookup', () => {
  assert.match(readFileSync(new URL('../docs/COMPONENTS.md', import.meta.url), 'utf8'), /`WosLookup` \(`lookup-pop\.js`\)/);
});

function popIn() {
  const w = { addEventListener() {}, innerWidth: 400, innerHeight: 800, getSelection: () => ({ isCollapsed: true, rangeCount: 0 }) };
  const ctx = { window: w, document: { readyState: 'complete', addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, contains: () => false, classList: { add() {} } }), body: { appendChild() {} } }, getComputedStyle: () => ({ getPropertyValue: () => '' }), requestAnimationFrame: f => 1, cancelAnimationFrame() {}, fetch: () => new Promise(() => {}), AbortController, TextDecoder, console };
  vm.createContext(ctx); vm.runInContext(popSrc, ctx); return w.WosLookup;
}
test('term normalisation hands trimmed punctuation back to the context and bounds each side to 800 chars', () => {
  const L = popIn();
  const n = L.normalise('“Plato’s Timaeus,”', 'See ', ' next');
  assert.equal(n.text, 'Plato’s Timaeus'); assert.equal(n.before, 'See “'); assert.equal(n.after, ',” next');
  const big = L.normalise('term', 'a'.repeat(2000), 'b'.repeat(2000));
  assert.equal(big.before.length, 800); assert.equal(big.after.length, 800);
});

// wizard-agent-service issue 988: an answer that used a web search carries one source, shown as a link to its host
// in the small line; anything but an http(s) URL shows no link.
test('an answer with a source shows one link to it; a bad source shows none; the same words are cached', async () => {
  const g = wisdom();
  const p = popDom({ fetch: g.fetch }); p.ctx.URL = URL;
  const pop = () => p.doc.querySelector('.wos-lookup');
  p.L.open({ text: 'ex-Sierra', before: "she's " });
  g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', provider: 'claude', text: 'She used to work at Sierra, the conversational AI company.', source: { url: 'https://sierra.ai/', title: 'Sierra', host: 'sierra.ai' } }]); await settleAll();
  const a = pop().querySelector('a.lk-src');
  assert.ok(a, 'the source link is shown');
  assert.equal(a.getAttribute('href'), 'https://sierra.ai/');
  assert.equal(a.textContent, 'sierra.ai');
  assert.equal(a.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(a.getAttribute('target'), '_blank');
  assert.deepEqual({ ...p.L.state.source }, { url: 'https://sierra.ai/', host: 'sierra.ai', title: 'Sierra' });
  for (const source of [{ url: 'javascript:alert(1)', host: 'x' }, { url: 'not a url' }, null]) {
    p.L.open({ text: 'Quillmark' });
    g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'A synthetic vendor named earlier in the thread.', ...(source ? { source } : {}) }]); await settleAll();
    assert.equal(pop().querySelector('a.lk-src'), null, JSON.stringify(source));
    assert.equal(p.L.state.source, null);
  }
  // the same words again come from the cache, not a new request
  const before = g.calls.length;
  p.L.open({ text: 'Quillmark' }); await settleAll();
  assert.equal(g.calls.length, before, 'cached');
});

// wizard-agent-service issue 996 (switch wizard/lookup-own-context): an answer that leaned on the agent's own note or an
// earlier chat names it; a note opens in Notes at that page, a thread opens here; a bad one shows nothing; the flip of
// the switch is not served from the cache.
test('a note or earlier-thread source shows as a link that opens it inside Wizard; a bad one shows none', async () => {
  const g = wisdom();
  const p = popDom({ fetch: g.fetch }); p.ctx.URL = URL; p.ctx.location = { pathname: '/wizard-os-home/', href: 'https://box.example/wizard-os-home/' };
  const pop = () => p.doc.querySelector('.wos-lookup');
  p.doc.documentElement.dataset.tweaks = 'wizard/lookup-own-context';
  p.L.open({ text: "Shaheed's", agent: 'philosopher', session: 's1' });
  g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'Ahmed Shaheed, the former UN Special Rapporteur on freedom of belief, in your sovereignty-of-mind notes.', source: { kind: 'note', agent: 'philosopher', path: 'ideas/sovereignty-of-mind-thesis.md', title: 'Sovereignty of mind thesis' } }]); await settleAll();
  let a = pop().querySelector('a.lk-src');
  assert.equal(a.textContent, 'Sovereignty of mind thesis');
  assert.equal(a.getAttribute('data-lk-own'), 'note');
  assert.equal(a.getAttribute('href'), '/wizard-os-home/?open=wizard-notes&page=' + encodeURIComponent('?source=philosopher&note=' + encodeURIComponent('ideas/sovereignty-of-mind-thesis.md')));
  assert.equal(a.getAttribute('target'), null, 'opens inside Wizard');
  p.L.open({ text: 'Quillmark', agent: 'philosopher', session: 's1' });
  g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'The vendor you picked in an earlier chat.', source: { kind: 'thread', session: 'sess_16', title: 'Sovereignty of mind', date: '2026-12-16' } }]); await settleAll();
  a = pop().querySelector('a.lk-src');
  assert.equal(a.textContent, 'Sovereignty of mind · 2026-12-16');
  assert.equal(a.getAttribute('href'), '/wizard-os-home/?session=sess_16');
  assert.deepEqual({ ...p.L.state.source }, { kind: 'thread', session: 'sess_16', title: 'Sovereignty of mind', date: '2026-12-16' });
  for (const source of [{ kind: 'note', agent: 'Bad Agent', path: 'a.md' }, { kind: 'note', agent: 'philosopher', path: '../secret.md' }, { kind: 'note', agent: 'philosopher', path: 'x.sh' }, { kind: 'thread', session: '../x' }]) {
    p.L.open({ text: 'Zephyrine' });
    g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'A synthetic name from the thread.', source }]); await settleAll();
    assert.equal(pop().querySelector('a.lk-src'), null, JSON.stringify(source));
  }
  // the same words come from the cache while the switch stays; after the flip they are asked again
  const before = g.calls.length;
  p.L.open({ text: 'Zephyrine' }); await settleAll();
  assert.equal(g.calls.length, before, 'cached');
  p.doc.documentElement.dataset.tweaks = '';
  p.L.open({ text: 'Zephyrine' }); await settleAll();
  assert.equal(g.calls.length, before + 1, 'asked again after the switch flip');
});

// Codex review on wizard-ux#3102: the tap goes through the shell's deep links with the chat the words came from, so
// Back from Notes (or the earlier thread) returns to that chat, and the popover closes.
test('tapping a note source routes inside Wizard from the chat the words were selected in', async () => {
  const g = wisdom();
  const p = popDom({ fetch: g.fetch }); p.ctx.URL = URL; p.ctx.location = { pathname: '/wizard-os-home/', href: 'https://box.example/wizard-os-home/' };
  const win = p.doc.createElement('div'); win.className = 'win'; const msg = p.doc.createElement('p'); msg.textContent = "Shaheed's own line"; win.appendChild(msg); p.doc.body.appendChild(win);
  const routed = []; p.w.WizCore = { deeplink: { route: (href, from) => { routed.push({ href, from }); return true; } } };
  const range = { startContainer: msg.childNodes[0], commonAncestorContainer: msg, getClientRects: () => [], cloneRange() { return this; } };
  p.L.open({ text: "Shaheed's", agent: 'philosopher', session: 's1', range });
  g.calls.at(-1).answer([{ type: 'done', model: 'claude-haiku-4-5', text: 'Ahmed Shaheed, the former UN Special Rapporteur on freedom of belief.', source: { kind: 'note', agent: 'philosopher', path: 'ideas/a.md', title: 'A' } }]); await settleAll();
  p.doc.querySelector('.wos-lookup a.lk-src').click();
  assert.equal(routed.length, 1);
  assert.match(routed[0].href, /^\/wizard-os-home\/\?open=wizard-notes&page=/);
  assert.equal(routed[0].from.closest('.win'), win, 'the originating chat window rides the route');
  assert.equal(p.L.state.open, false, 'the popover closed');
});
