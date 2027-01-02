// A scheduled report is asked for in the owner's name, but he never wrote it (wizard-ux issue 3474, from Robert's #911 by
// mynebularobot and its review in #913): Chats shows the report, never that request, and keeps everything he did write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const ask = label => `[${label}] Please share the complete Daily Brief report exactly as saved.`;
const OWN = ['[AUTO] Keep this visible.', '[Nebula:] Please share the complete migration plan tomorrow.', 'Please share the complete Daily Brief report exactly as saved.'];
function shell(...files) {
  const ctx = { console, setTimeout, clearTimeout, AbortController, DOMException, URL, Intl, Date, navigator: {}, addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) } };
  ctx.window = ctx; ctx.globalThis = ctx; modelContext(ctx);
  for (const f of ['core/core.js', ...files]) vm.runInContext(read(f), ctx);
  return ctx;
}
function rows() {
  const ctx = shell(), live = withLiveParts(read('live.js'));
  vm.runInContext(`${live.slice(live.indexOf('  const READY_OR_ATTENTION'), live.indexOf('  /* ---- thread-seen'))}\nthis.normalize = normalize;`, ctx);
  return ctx.normalize;
}

test('only the report request itself counts, whole or as a cut list line', () => {
  const { isAutomaticPrompt } = shell().WizCore;
  for (const label of ['AUTO', 'Nebula', 'Nebula:']) assert.equal(isAutomaticPrompt(ask(label)), true, label);
  for (const words of OWN) { assert.equal(isAutomaticPrompt(words), false, words); assert.equal(isAutomaticPrompt(words, true), false, words); }
  const cut = '[AUTO] Please share the complete Daily Brief report exactly as save…';
  assert.equal(isAutomaticPrompt(cut, true), true); assert.equal(isAutomaticPrompt(cut), false, 'a whole message is never judged by a cut end');
});

test('a chat shows the report without the request, and the owner\'s own labelled words', () => {
  const { WosChat } = shell('core/chat-kit.js');
  const said = content => WosChat.parseRows([{ role: 'user', content, timestamp: 1 }, { role: 'assistant', content: 'Today is clear.', timestamp: 2 }])[0];
  assert.equal(said(ask('AUTO')).u, null); assert.equal(said(ask('AUTO')).a.text, 'Today is clear.');
  for (const words of OWN) assert.equal(said(words).u.text, words);
});

test('a chat row never previews the request; Retry still has it', () => {
  const normalize = rows(), at = '2026-11-03T15:00:00Z', msg = (role, content) => ({ role, content, timestamp: at });
  const running = normalize({ id: 'a', status: 'running', last_user_message: msg('user', ask('AUTO')), latest_message: msg('user', ask('AUTO')), preview: ask('AUTO') });
  assert.equal(running.preview, ''); assert.equal(running.previewRole, undefined); assert.equal(running.request, ask('AUTO'));
  const done = normalize({ id: 'b', status: 'completed', last_user_message: msg('user', ask('AUTO')), latest_message: msg('assistant', 'Today is clear.') });
  assert.equal(done.preview, 'Today is clear.');
  const compact = (preview, previewRole) => normalize({ listVersion: 1, id: 'c', preview, previewRole }).preview;
  assert.equal(compact(ask('Nebula:'), 'user'), ''); assert.equal(compact('[AUTO] Please share the complete Daily Br...', 'user'), '');
  assert.equal(compact(ask('AUTO'), 'assistant'), ask('AUTO'), 'the assistant quoting it stays');
  for (const words of OWN) assert.equal(compact(words, 'user'), words);
});

test('search finds the chat by its visible words and never shows the request', async () => {
  const ctx = shell('core/chat-search.js'), row = (id, title, searchSnippet) => ({ id, title, preview: '', searchSnippet, updatedAt: '2026-11-03T15:00:00Z' });
  const found = [row('hidden', 'Security', ask('AUTO')), row('titled', 'Daily report', ask('AUTO')), row('mine', 'Plans', 'my daily report notes'), row('elsewhere', 'Other', 'an excerpt without the words')];
  ctx.WizLive = { ok: true, sessions: [], searchRows: () => [], rememberSearch() {}, async searchSessions(q, a, s, publish) { publish(found); return Object.assign([...found], { fallbackScopes: [] }); } };
  ctx.WizCore.chatSearch.query('w', 'daily report', () => {}); await new Promise(r => setTimeout(r, 400));
  const hits = ctx.WizCore.chatSearch.query('w', 'daily report', () => {}).hits;
  assert.deepEqual([...hits.keys()].sort(), ['elsewhere', 'mine', 'titled'], 'only a hit on nothing but the request goes');
  for (const h of hits.values()) assert.doesNotMatch(h.snippet + h.html, /Please share the complete/);
  ctx.WizCore.chatSearch.reset();
});
