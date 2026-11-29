// One orb take puts its words into an app page's text field exactly once (wizard-ux#2132: James's Messenger Message
// box sometimes held the whole message twice). Drives the shell's real dictation insert (web/app-transcribe.js and
// the real insert() of web/core/focused-field.js) into a Messenger-like textarea through a normal stop, a double
// stop, and a reload after the insert but before the take's cleanup. Inserts are idempotent per take id.
// The Android Everywhere keyboard half of the fix is covered by android/.../InsertPolicyTest.java.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ff = read('web/core/focused-field.js');
const WORDS = 'Hi Sam, I will be there at eight.';

// A textarea in an app page (Messenger's composer), with the browser's own setRangeText semantics.
function textarea() {
  const el = { value: '', selectionStart: 0, selectionEnd: 0, inputs: 0, matches: s => /textarea/.test(s), contains: () => true,
    setRangeText(t, a, b) { el.value = el.value.slice(0, a) + t + el.value.slice(b); el.selectionStart = el.selectionEnd = a + t.length; },
    dispatchEvent(e) { if (e.type === 'input') el.inputs++; } };
  const doc = { defaultView: { InputEvent: class { constructor(type) { this.type = type; } } } };
  return { el, doc };
}
// The real focused-field insert(), with the field still in its app page (validContext true).
function fields() {
  const ctx = { insertRemote: () => false, validContext: (seal, el) => !!el, refresh() {} };
  vm.createContext(ctx);
  vm.runInContext(`${ff.slice(ff.indexOf('    function insert(seal, text) {'), ff.indexOf('    bind(topDoc);'))}\nthis.insert = insert;`, ctx);
  return { insert: (seal, text) => ctx.insert(seal, text) };
}
function seal(f) { return { el: f.el, doc: f.doc, value: f.el.value, start: f.el.value.length, end: f.el.value.length, changed: false, released: false, release() { this.released = true; } }; }
// One page load of the phone shell's dictation part. `storage` survives a reload, like localStorage.
function page(storage, { slow = 0, FIELDS = fields() } = {}) {
  const log = [];
  const localStorage = { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); } };
  const window = { WizCore: {}, localStorage, WosCancelled: { retainWeb: async () => (log.push('retained'), true) },
    WizConfig: { transcribe: () => new Promise(r => setTimeout(() => r({ text: WORDS }), slow)), voicePrompt: () => '' } };
  vm.runInNewContext(read('web/app-transcribe.js'), { window, setTimeout, clearTimeout, AbortController, Blob, Promise, String, JSON, Object, Date });
  const V = { captureEpoch: 1, acc: 2400, field: null };
  const T = window.WizCore.appParts.transcribe({ V, FIELDS, OUTBOX: { TRANSCRIBE_TIMEOUT_MS: 2000, remove: async () => {} },
    recDone: id => log.push('done:' + id), setVoice: v => log.push('voice:' + v), showDictationCopy: () => log.push('copy'), toast() {}, txHide() {} });
  return { V, log, take: (f, id) => { V.field = f ? seal(f) : null; return T.transcribeDictation([new Blob(['x'.repeat(4000)])], id); } };
}
const count = (s, w) => s.split(w).length - 1;

test('(a) a normal stop puts the words in the field once', async () => {
  const f = textarea(), p = page({});
  await p.take(f, 'take-a');
  assert.equal(f.el.value, WORDS);
  assert.equal(f.el.inputs, 1, 'one input event: the app sees one change');
  assert.ok(p.log.includes('done:take-a') && !p.log.includes('copy'));
});

test('(b) a double stop (tap plus auto-stop) still puts the words in once', async () => {
  // Both stops reach the insert for the same take, one after the other...
  const f = textarea(), p = page({});
  await p.take(f, 'take-b');
  await p.take(f, 'take-b');
  assert.equal(count(f.el.value, WORDS), 1, f.el.value);
  assert.ok(!p.log.includes('copy'), 'no copy card for words already in the box');
  // ...and at the same time, with a slow transcription.
  const g = textarea(), q = page({}, { slow: 20 });
  await Promise.all([q.take(g, 'take-b2'), q.take(g, 'take-b2')]);
  assert.equal(count(g.el.value, WORDS), 1, g.el.value);
});

test('(c) a reload after the insert but before cleanup never inserts the take again', async () => {
  const storage = {}, f = textarea();
  const before = page(storage);
  await before.take(f, 'take-c'); // words land; the page goes away before the native take is released
  assert.equal(f.el.value, WORDS);
  // The page comes back and the recovered take (same id) reaches the insert again, the box focused once more.
  const after = page(storage);
  await after.take(f, 'take-c');
  assert.equal(count(f.el.value, WORDS), 1, f.el.value);
  assert.ok(after.log.includes('done:take-c'), 'the leftover take is cleaned up');
  assert.ok(!after.log.includes('copy') && !after.log.includes('retained'), 'no copy card, nothing kept twice');
  // A recovered take with no field (the usual case after a reload) is cleaned up the same way.
  const third = page(storage);
  await third.take(null, 'take-c');
  assert.deepEqual(third.log, ['done:take-c', 'voice:idle']);
  // A new take still types as before.
  await after.take(f, 'take-d');
  assert.equal(count(f.el.value, WORDS), 2);
});

test('a take whose words did not land is not marked, so its copy card still comes', async () => {
  const storage = {}, p = page(storage);
  await p.take(null, 'take-e'); // no field: copy card
  assert.ok(p.log.includes('copy'));
  assert.ok(!JSON.parse(storage['wos.dictation-landed.v1'] || '{}')['take-e']);
});

test('a sandboxed field that answers later: a second stop waits for it and finishes only once the words landed', async () => {
  const later = v => new Promise(r => setTimeout(() => r(v), 30));
  for (const first of [true, false]) {
    const calls = [];
    const FIELDS = { insert: () => { calls.push('insert'); return calls.length === 1 ? later(first) : true; } };
    const p = page({}, { FIELDS });
    const one = p.take(textarea(), 'take-s');
    await new Promise(r => setTimeout(r, 5)); // the first insert is still answering
    const two = p.take(textarea(), 'take-s');
    await new Promise(r => setTimeout(r, 10));
    assert.ok(!p.log.includes('done:take-s'), 'the take is not released while its first insert is unanswered');
    await Promise.all([one, two]);
    // Landed: no second insert. Refused: the second stop inserts it itself, so the words are not lost.
    assert.deepEqual(calls, first ? ['insert'] : ['insert', 'insert'], `first insert answered ${first}`);
    assert.ok(p.log.includes('done:take-s'));
  }
});
