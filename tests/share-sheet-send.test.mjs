// wizard-ux#3074 (on for everyone): text shared to a Messenger person opens the send sheet, Messenger is asked for
// a preview that can't send (no request id), and only the owner's trusted tap on Send posts the message, once,
// through Messenger's owner route. Runs the real share-sheet.js in a vm with a small fake DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../web/core/share-sheet.js', import.meta.url), 'utf8');
const PEOPLE = [{ id: 'wa-miguel', name: 'Miguel', detail: 'WhatsApp' }, { id: 'wz-ana', name: 'Ana', detail: 'Wizard' },
  { id: 'mg-miguel', name: 'Miguel M', detail: 'Wizard · Telegram · Slack' }, { id: 'mg-ben', name: 'Ben', detail: 'Telegram · Wizard' }];
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function boot({ answer = () => ({ status: 200, body: {} }) } = {}) {
  const els = [], calls = [], opened = [], map = new Map();
  map.set('wos.share.receivers.v1', JSON.stringify({ messenger: { accepts: ['text', 'url', 'image'], targets: PEOPLE } }));
  const mk = () => {
    const h = {}, el = { style: {}, dataset: {}, innerHTML: '', handlers: h, removed: false, cls: new Set(),
      classList: { add: c => el.cls.add(c), remove: c => el.cls.delete(c) }, setAttribute() {}, remove() { el.removed = true; },
      addEventListener: (n, f) => { h[n] = f; }, querySelector(sel) {
        if (sel === '[data-shsn-text]') { el.ta ??= { value: unesc((/<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(el.innerHTML) || [])[1] || ''), focus() {} }; return el.ta; }
        if (sel === '[data-shsn-send]') { el.sendBtn ??= { disabled: true }; return el.sendBtn; }
        return null;
      } };
    els.push(el); return el;
  };
  const window = {
    WizCore: { apps: () => ({ APP: { messenger: { kind: 'wizard', name: 'Messenger', url: '/messenger/' } } }) },
    WizAppServices: { claimShare: o => { window.ops = o; return true; } }, WizConfig: { owner: () => 'James' },
    WosAgents: { get: id => (id === 'archimedes' ? { label: 'Archimedes' } : null) },
    WizOpenApp: (id, p) => { opened.push(p ? id + ' ' + p : id); return true; }, dispatchEvent() {},
    fetch: async (url, o = {}) => { const body = JSON.parse(o.body || '{}'); if (String(url).endsWith('/api/agent-send')) calls.push({ url, body, headers: o.headers }); const a = String(url).endsWith('/api/agent-send') ? await answer(body) : { status: 404, body: {} }; return { status: a.status, ok: a.status < 300, json: async () => a.body }; },
  };
  const document = { documentElement: { dataset: {} }, body: { appendChild() {} }, createElement: mk, querySelector: () => null };
  vm.runInNewContext(source, { window, document, location: { href: 'http://box.test/wizard-os-home/', origin: 'http://box.test' }, innerHeight: 900,
    localStorage: { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) }, File, Blob, URL, AbortController, CustomEvent: class {},
    requestAnimationFrame: f => f(), setTimeout: () => 0, clearTimeout: () => {}, console });
  const S = window.WosShareSheet;
  const tapPerson = id => els[0].handlers.click({ detail: 0, target: { closest: s => (s === '.shs-b' ? {} : s === '[data-shs-app]' ? { dataset: { shsApp: 'messenger', shsTarget: id } } : null) } });
  const tap = (el, attr, extra = {}) => el.handlers.click({ detail: 0, isTrusted: true, ...extra, target: { closest: s => (s === '.shs-b' ? {} : s === attr ? { disabled: false } : null) } });
  return { S, els, calls, opened, window, tapPerson, tap, flush: () => new Promise(r => setImmediate(r)) };
}
const preview = b => (b.preview && !b.request_id ? { status: 200, body: { state: 'preview', network_label: b.chat_id === 'wz-ana' ? 'Wizard' : 'WhatsApp', text: (b.as_agent && b.chat_id !== 'wz-ana' ? `From ${b.as_agent.name}\n\n` : '') + b.text } } : { status: 200, body: { state: 'sent', message_id: 'm1' } });

test('send plan: an agent reply goes as that agent, the owner\'s words go plain', () => {
  const { S } = boot();
  const plan = (p, from) => JSON.parse(JSON.stringify(S._sendPlan(p, from))); // vm objects: compare as plain JSON
  assert.deepEqual(plan({ text: 'From Wizard:\n\nLunch at 1' }, { agent: 'archimedes' }), { text: 'Lunch at 1', as: { name: 'Archimedes', owner: 'James' } });
  assert.deepEqual(plan({ text: 'From Oscar:\n\nHi' }, {}).as, { name: 'Oscar', owner: 'James' });
  assert.deepEqual(plan({ text: 'my own words', url: 'https://example.test/x' }, {}), { text: 'my own words\nhttps://example.test/x', as: null });
});

test('a person opens the send sheet, the preview cannot send, one trusted Send posts once', async () => {
  const b = boot({ answer: preview });
  const r = b.S.show({ text: 'From Wizard:\n\nLunch at 1' }, () => 'unsupported');
  b.tapPerson('wa-miguel'); await b.flush();
  assert.equal(b.S._layer(), 'send'); assert.deepEqual(b.opened, [], 'Messenger is not opened');
  const sheet = b.els[1];
  assert.match(sheet.innerHTML, /Send to Miguel/); assert.match(sheet.innerHTML, /Sends as Wizard · James’s agent/);
  assert.equal(b.calls.length, 1); assert.equal(b.calls[0].url, '/messenger/api/agent-send'); assert.equal(b.calls[0].headers['X-Wizard-Send'], '1');
  assert.equal(b.calls[0].body.preview, true); assert.equal(b.calls[0].body.request_id, undefined, 'the preview carries no request id');
  assert.equal(sheet.sendBtn?.disabled, false, 'Send is ready after the preview');
  b.tap(sheet, '[data-shsn-send]', { isTrusted: false }); await b.flush();
  assert.equal(b.calls.length, 1, 'a script click sends nothing');
  assert.equal(sheet.querySelector('[data-shsn-text]').value, 'Lunch at 1'); sheet.ta.value = 'Lunch at 2';
  b.tap(sheet, '[data-shsn-send]'); await b.flush(); await b.flush();
  assert.equal(await r, 'shared'); assert.equal(b.S._layer(), '');
  const sent = b.calls.filter(c => c.body.request_id);
  assert.equal(sent.length, 1); assert.equal(sent[0].body.text, 'Lunch at 2'); assert.equal(sent[0].body.chat_id, 'wa-miguel');
  assert.match(sent[0].body.request_id, /^[A-Za-z0-9_-]{8,64}$/); assert.equal(sent[0].body.as_agent.owner, 'James');
  assert.match(b.els.at(-1).innerHTML, /Sent to Miguel/);
});

test('Back unwinds the send sheet to the share sheet and sends nothing', async () => {
  const b = boot({ answer: preview });
  const r = b.S.show({ text: 'hello' }, () => 'unsupported');
  b.tapPerson('wz-ana'); await b.flush();
  assert.equal(b.S.back(), 'share-send'); assert.equal(b.S.isOpen(), true);
  assert.equal(b.S.back(), 'share-sheet'); assert.equal(await r, 'cancelled');
  assert.equal(b.calls.filter(c => c.body.request_id).length, 0);
});

test('locked and an older Messenger: the bar says locked; a 404 route falls back to today\'s handoff', async () => {
  const locked = boot({ answer: b => (b.preview ? preview(b) : { status: 403, body: { code: 'owner_unlock_required' } }) });
  locked.S.show({ text: 'hi' }, () => 'unsupported'); locked.tapPerson('wa-miguel'); await locked.flush();
  locked.tap(locked.els[1], '[data-shsn-send]'); await locked.flush(); await locked.flush();
  assert.match(locked.els.at(-1).innerHTML, /Messenger is locked/); assert.match(locked.els.at(-1).innerHTML, /Unlock/);
  const old = boot({ answer: () => ({ status: 404, body: {} }) });
  const r = old.S.show({ text: 'hi' }, () => 'unsupported'); old.tapPerson('wa-miguel'); await old.flush();
  assert.equal(await r, 'shared'); assert.deepEqual(old.opened, ['messenger']); assert.equal(old.window.ops.pending('messenger')[0].target, 'wa-miguel');
});

test('a Messenger with no preview (wizard-messenger#878): the From line shown is sent as words; a Wizard chat gets the agent field', async () => {
  const refuse = b => (b.request_id ? { status: 200, body: { state: 'sent', message_id: 'm1' } } : { status: 400, body: { ok: false, state: 'failed', error: 'invalid', code: 'invalid_client_id' } });
  for (const [person, detail] of [['wa-miguel', 'WhatsApp'], ['wz-ana', 'Wizard']]) {
    const b = boot({ answer: refuse });
    b.S.show({ text: 'From Archimedes:\n\nLunch at 1' }, () => 'unsupported'); b.tapPerson(person); await b.flush();
    const sheet = b.els[1];
    assert.equal(sheet.sendBtn?.disabled, false, `${detail}: Send is ready when the preview is refused`);
    b.tap(sheet, '[data-shsn-send]'); await b.flush(); await b.flush();
    const sent = b.calls.filter(c => c.body.request_id);
    assert.equal(sent.length, 1);
    if (person === 'wa-miguel') { assert.equal(sent[0].body.text, 'From Archimedes\n\nLunch at 1'); assert.equal(sent[0].body.as_agent, undefined); }
    else { assert.equal(sent[0].body.text, 'Lunch at 1'); assert.equal(sent[0].body.as_agent.name, 'Archimedes'); }
  }
});

test('an older Messenger answering the preview late: the handoff keeps the words the owner already edited', async () => {
  let release; const late = new Promise(r => { release = r; });
  const b = boot({ answer: () => late.then(() => ({ status: 404, body: { error: 'not found' } })) });
  const r = b.S.show({ text: 'From Archimedes:\n\noriginal' }, () => 'unsupported'); b.tapPerson('wa-miguel'); await b.flush();
  b.els[1].querySelector('[data-shsn-text]').value = 'edited words';
  release(); await b.flush(); await b.flush();
  assert.equal(await r, 'shared'); assert.deepEqual(b.opened, ['messenger']);
  const item = b.window.ops.pending('messenger')[0];
  assert.equal(item.target, 'wa-miguel'); assert.equal(item.text, 'From Archimedes:\n\nedited words');
});

test('issue 3099: a merged contact replying on Wizard gets no From line and the agent field when Messenger cannot preview', async () => {
  const refuse = b => (b.request_id ? { status: 200, body: { state: 'sent', message_id: 'm1' } } : { status: 400, body: { ok: false, state: 'failed', error: 'invalid' } });
  for (const [person, wiz] of [['mg-miguel', true], ['mg-ben', false]]) {
    const b = boot({ answer: refuse });
    b.S.show({ text: 'From Archimedes:\n\nLunch at 1' }, () => 'unsupported'); b.tapPerson(person); await b.flush();
    const sheet = b.els[1];
    assert.equal(/data-shsn-pre hidden/.test(sheet.innerHTML), wiz, `${person}: the From line is ${wiz ? 'hidden' : 'shown'}`);
    b.tap(sheet, '[data-shsn-send]'); await b.flush(); await b.flush();
    const sent = b.calls.filter(c => c.body.request_id);
    assert.equal(sent.length, 1);
    if (wiz) { assert.equal(sent[0].body.text, 'Lunch at 1'); assert.equal(sent[0].body.as_agent.name, 'Archimedes'); }
    else { assert.equal(sent[0].body.text, 'From Archimedes\n\nLunch at 1'); assert.equal(sent[0].body.as_agent, undefined); }
  }
});

test('issue 3099: a Messenger that sends on the preview call: exactly one message, the bar says Sent, logged', async () => {
  const warns = [], warn = console.warn; console.warn = (...a) => warns.push(a.join(' '));
  try {
    const b = boot({ answer: () => ({ status: 200, body: { ok: true, state: 'sent', message_id: 'm1' } }) });
    const r = b.S.show({ text: 'From Archimedes:\n\nLunch at 1' }, () => 'unsupported'); b.tapPerson('mg-miguel'); await b.flush(); await b.flush();
    assert.equal(b.S._layer(), '', 'no send sheet is left to send a second copy');
    assert.equal(await r, 'shared');
    assert.equal(b.calls.length, 1, 'only the one call Messenger already sent on');
    assert.match(b.els.at(-1).innerHTML, /Sent to Miguel M/);
    assert.ok(warns.some(w => /preview/.test(w)), 'logged');
    b.tap(b.els[1], '[data-shsn-send]'); await b.flush();
    assert.equal(b.calls.length, 1, 'a late tap on the closed sheet sends nothing');
  } finally { console.warn = warn; }
});
