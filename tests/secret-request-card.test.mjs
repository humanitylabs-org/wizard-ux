// A credential request as a card in the chat (secret-drop issue 3, switch wizard/chat-secret-requests): drawn only from
// what the Agent Service says, the value leaves the browser encrypted only, and nothing is asked while the switch is off.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDecipheriv, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, webcrypto } from 'node:crypto';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'a1'.repeat(32), KEY = `secret-drop/${ID}`, SECRET = 'dummy-value-123';
const wait = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
// The agent's own key pair, and the open it does (RFC 9180 base mode, as Secret Drop's client does with `cryptography`).
const agent = generateKeyPairSync('x25519'), raw = agent.publicKey.export({ type: 'spki', format: 'der' }).subarray(12), PUBLIC = raw.toString('base64url');
function open({ enc, ct }, info) {
  const B = Buffer, none = B.alloc(0), mac = (k, d) => createHmac('sha256', k).update(d).digest(), kem = B.from('4b454d0020', 'hex'), suite = B.from('48504b45002000010002', 'hex');
  const extract = (s, salt, label, ikm) => mac(salt.length ? salt : B.alloc(32), B.concat([B.from('HPKE-v1'), s, B.from(label), ikm]));
  const expand = (s, prk, label, data, n) => mac(prk, B.concat([B.from([0, n]), B.from('HPKE-v1'), s, B.from(label), data, B.from([1])])).subarray(0, n);
  const pk = B.from(enc, 'base64url'), blob = B.from(ct, 'base64url');
  const dh = diffieHellman({ privateKey: agent.privateKey, publicKey: createPublicKey({ key: B.concat([B.from('302a300506032b656e032100', 'hex'), pk]), type: 'spki', format: 'der' }) });
  const shared = expand(kem, extract(kem, none, 'eae_prk', dh), 'shared_secret', B.concat([pk, raw]), 32);
  const context = B.concat([B.from([0]), extract(suite, none, 'psk_id_hash', none), extract(suite, none, 'info_hash', B.from(info))]), secret = extract(suite, shared, 'secret', none);
  const d = createDecipheriv('aes-256-gcm', expand(suite, secret, 'key', context, 32), expand(suite, secret, 'base_nonce', context, 12)); d.setAuthTag(blob.subarray(-16));
  return B.concat([d.update(blob.subarray(0, -16)), d.final()]).toString();
}
const pending = (more = {}) => ({ id: ID, key: 'DUMMY_API_KEY', label: 'Dummy <key>', requester: 'Scout', status: 'pending', expires_at: Math.floor(Date.now() / 1000) + 600,
  suite: 'HPKE-base/DHKEM-X25519-HKDF-SHA256/HKDF-SHA256/AES-256-GCM', info: `wizard-secret-drop/v1|${ID}|DUMMY_API_KEY`, public_key: PUBLIC, ...more });

function shell({ on = true, answer = pending(), status = 200, reply = null, service = null } = {}) {
  const asked = [], sent = [], toasts = [], timers = [], saved = [], state = { answer, status, reply };
  const document = { currentScript: { src: 'https://box.test/wizard-os-home/core/x.js' }, documentElement: { dataset: { tweaks: on ? 'a/b wizard/chat-secret-requests' : 'a/b' } },
    visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ remove() {} }),
    head: { appendChild(s) { vm.runInContext(read('web/vendor/secret-drop/' + s.src.split('/').pop()), ctx); s.onload(); } } };
  const store = { getItem: () => null, setItem: (...a) => saved.push(a), removeItem() {} };
  const ctx = vm.createContext({ document, location: new URL('https://box.test/wizard-os-home/'), URL, Error, console, crypto: webcrypto, TextEncoder, Uint8Array, atob, btoa, localStorage: store, sessionStorage: store,
    setTimeout: (run, ms) => { timers.push({ run, ms }); return timers.length; }, clearTimeout() {}, addEventListener() {}, CSS: { escape: String },
    fetch: async (url, init = {}) => { asked.push({ url, method: init.method || 'GET', body: init.body && JSON.parse(init.body) });
      if (service) return service(init.method || 'GET', init.body && JSON.parse(init.body));
      const r = init.method === 'POST' && state.reply ? state.reply : { status: state.status, answer: state.answer };
      if (r.down) throw Error('offline');
      return { ok: r.status < 400, status: r.status, json: async () => r.answer }; } });
  ctx.window = ctx;
  for (const f of ['web/core/action-cards.js', 'web/core/secret-request.js']) vm.runInContext(read(f), ctx);
  const html = () => ctx.WosActionCards.html([KEY]), field = { value: '', focus() {} };
  return { ctx, asked, sent, toasts, timers, saved, state, field, html, async card() { html(); await wait(); return html(); },
    async submit(value, send = async text => { sent.push(text); return {}; }) {
      field.value = value;
      ctx.WosActionCards.tap({ dataset: { act: 'sr-submit' }, closest: () => ({ dataset: { actionCard: KEY }, querySelector: () => field }) }, (i, t) => toasts.push(t), { send });
      await wait(); return html();
    } };
}

test('switched off, the line is an unknown app as before and nothing is asked', async () => {
  const s = shell({ on: false }), html = await s.card();
  assert.match(html, /isn’t installed on this Wizard/); assert.doesNotMatch(html, /sr-value/); assert.deepEqual(s.asked, []);
});

test('text alone makes no card: an id the box does not know, or a malformed one, draws nothing', async () => {
  const s = shell({ status: 404, answer: { error: 'not_found' } });
  assert.match(s.html(), / hidden><\/div>$/); assert.match(await s.card(), / hidden><\/div>$/); await s.card(); assert.equal(s.asked.length, 1, 'asked once');
  const other = shell(); assert.match(other.ctx.WosActionCards.html(['secret-drop/hello']), / hidden><\/div>$/); await wait(); assert.deepEqual(other.asked, []);
  const wrong = shell({ answer: pending({ id: 'b2'.repeat(32) }) }); assert.match(await wrong.card(), / hidden><\/div>$/, 'an answer about another request is no answer');
});

test('the card says who asks, for what, and holds a masked field and Submit', async () => {
  const s = shell(), html = await s.card();
  assert.match(html, /aria-label="Secure request"/); assert.match(html, /Dummy &lt;key&gt;/); assert.match(html, /Scout <span class="sr-ok">✓ your agent/); assert.match(html, /<code>DUMMY_API_KEY<\/code>/);
  assert.match(html, /<input class="sr-value"[^>]*type="password"[^>]*autocomplete="off"/); assert.match(html, /data-act="sr-submit">Submit</);
  assert.deepEqual(s.asked, [{ url: `/wizard/v1/secret-requests/${ID}`, method: 'GET', body: undefined }]);
});

test('Submit sends ciphertext only, says submitted and tells the agent to go on without the value', async () => {
  const s = shell(); await s.card();
  s.state.reply = { status: 200, answer: { ...pending({ status: 'submitted' }), public_key: undefined } };
  const html = await s.submit(`  ${SECRET} `);
  const post = s.asked.find(a => a.method === 'POST');
  assert.deepEqual(Object.keys(post.body).sort(), ['ct', 'enc', 'suite', 'version']);
  assert.equal(open(post.body, pending().info), SECRET, 'the agent opens it with its own key, trimmed'); assert.throws(() => open(post.body, 'another request'));
  assert.match(html, /✓ Submitted/); assert.doesNotMatch(html, /sr-value|sr-submit/); assert.equal(s.field.value, '');
  assert.deepEqual(s.sent, ['I submitted DUMMY_API_KEY.']);
  for (const text of [JSON.stringify(s.asked), JSON.stringify(s.saved), html, ...s.sent, ...s.toasts]) assert.ok(!text.includes(SECRET));
  await s.submit('again'); assert.equal(s.asked.filter(a => a.method === 'POST').length, 1, 'once');
});

test('a message that could not be saved is said, the value stays submitted', async () => {
  const s = shell(); await s.card(); s.state.reply = { status: 200, answer: pending({ status: 'submitted' }) };
  assert.match(await s.submit(SECRET, async () => null), /✓ Submitted/); assert.deepEqual(s.toasts, ['Submitted. Tell Scout to go on.']);
});

test('nothing sent: the card says why, keeps what was typed and can be tried again', async () => {
  const s = shell(); await s.card();
  assert.match(await s.submit('  '), /Type it first/);
  assert.match(await s.submit('x'.repeat(33 * 1024)), /too long/); assert.equal(s.asked.filter(a => a.method === 'POST').length, 0);
  for (const [reply, words] of [[{ status: 503, answer: { error: 'secret_drop_unavailable' } }, /isn’t answering\. Nothing was sent/], [{ status: 400, answer: {} }, /wasn’t accepted/], [{ status: 429, answer: {} }, /Too many tries/]]) {
    s.state.reply = reply; const html = await s.submit(SECRET);
    assert.match(html, words); assert.match(html, /data-act="sr-submit">Submit</); assert.equal(s.field.value, SECRET); assert.deepEqual(s.sent, []);
  }
});

test('a lost answer is not called unsent: the card finds out and tells the agent once', async () => {
  for (const lost of [{ down: true }, { status: 504, answer: { error: 'no_answer' } }]) {
    const s = shell(); await s.card(); s.ctx.document.querySelector = () => ({}); s.state.reply = lost;
    const html = await s.submit(SECRET); assert.match(html, /may have arrived/); assert.doesNotMatch(html, /Nothing was sent/); assert.match(html, /sr-submit">Submit</); assert.deepEqual(s.sent, []);
    s.state.answer = pending({ status: 'submitted', submitted_at: 5 }); s.timers.at(-1).run(); await wait();
    assert.match(s.html(), /✓ Submitted/); assert.doesNotMatch(s.html(), /may have arrived/); assert.deepEqual(s.sent, ['I submitted DUMMY_API_KEY.']);
    s.timers.at(-1).run(); await wait(); assert.equal(s.sent.length, 1);
  }
});

test('a retry after a lost answer still tells the agent when the first value had arrived', async () => {
  for (const retry of [{ status: 409, answer: { error: 'submitted' } }, { status: 503, answer: { error: 'secret_drop_unavailable' } }]) {
    const s = shell(); await s.card(); s.state.reply = { down: true }; assert.match(await s.submit(SECRET), /may have arrived/);
    s.state.reply = retry; if (retry.status === 503) assert.match(await s.submit(SECRET), /may have arrived/, 'still not called unsent');
    s.state.answer = pending({ status: 'submitted', submitted_at: 5 }); await s.submit(SECRET); await wait();
    assert.match(s.html(), /✓ Submitted/); assert.deepEqual(s.sent, ['I submitted DUMMY_API_KEY.']);
  }
});

test('expired or used elsewhere while typing: the card reads what happened', async () => {
  const s = shell(); await s.card();
  s.state.reply = { status: 409, answer: { error: 'expired' } }; s.state.answer = pending({ status: 'expired' });
  const html = await s.submit(SECRET);
  assert.match(html, /Expired/); assert.match(html, /Nothing was sent\. Ask Scout/); assert.doesNotMatch(html, /sr-value/); assert.deepEqual(s.sent, []);
});

// One box, two devices: the Agent Service takes one envelope and answers everyone with the same request.
function box() {
  const s = { doc: pending(), taken: [], hold: null };
  const say = (status, answer) => ({ ok: status < 400, status, json: async () => answer });
  s.service = async (method, body) => {
    if (method === 'GET') { const seen = { ...s.doc }; if (s.hold) await s.hold; return say(200, seen); }
    if (s.doc.status !== 'pending') return say(409, { error: s.doc.status });
    s.taken.push(body); s.doc = { ...s.doc, status: 'submitted' }; return say(200, { ...s.doc });
  };
  return s;
}

test('two devices, one is stale: it learns that the other submitted, and its own Submit sends nothing more', async () => {
  const b = box(), phone = shell({ service: b.service }), desk = shell({ service: b.service });
  await phone.card(); await desk.card();
  assert.match(await phone.submit(SECRET), /✓ Submitted/);
  assert.match(desk.html(), /sr-submit/, 'still the old card');
  assert.match(await desk.submit('other-value'), /✓ Submitted/); assert.equal(b.taken.length, 1); assert.equal(open(b.taken[0], b.doc.info), SECRET);
  assert.deepEqual([phone.sent.length, desk.sent.length], [1, 0], 'the agent is told once');
});

test('two devices submit at the same moment: one value is taken and both cards agree', async () => {
  const b = box(), phone = shell({ service: b.service }), desk = shell({ service: b.service });
  await phone.card(); await desk.card();
  const both = await Promise.all([phone.submit('value-one'), desk.submit('value-two')]);
  for (const html of both) { assert.match(html, /✓ Submitted/); assert.doesNotMatch(html, /sr-value/); }
  assert.equal(b.taken.length, 1); assert.equal(phone.sent.length + desk.sent.length, 1);
});

test('an answer from before Submit that arrives late never brings the field back', async () => {
  const b = box(), s = shell({ service: b.service }); await s.card();
  let free; b.hold = new Promise(r => { free = r; }); s.ctx.document.querySelector = () => ({}); s.timers.at(-1).run(); // a read is under way
  assert.match(await s.submit(SECRET), /✓ Submitted/); free(); await wait();
  assert.match(s.html(), /✓ Submitted/); assert.doesNotMatch(s.html(), /sr-value/);
});

test('past its time with the box away, the card asks again every few seconds, not in a rush', async () => {
  const s = shell({ answer: pending({ expires_at: Math.floor(Date.now() / 1000) - 5 }) }); await s.card(); s.ctx.document.querySelector = () => ({});
  s.state.status = 503; for (let i = 0; i < 3; i++) { assert.ok(s.timers.at(-1).ms >= 5000, String(s.timers.at(-1).ms)); s.timers.at(-1).run(); await wait(); }
});

test('every ending has its words, and only an open request is asked about again', async () => {
  for (const [more, words, again] of [[{ status: 'submitted' }, /Encrypted for Scout/, true], [{ status: 'picked_up' }, /Scout has it/, false], [{ status: 'expired', submitted_at: 1 }, /didn’t collect it in time/, false],
    [{ status: 'superseded' }, /Replaced/, false], [{ status: 'cancelled' }, /No longer needed/, false]]) {
    const s = shell({ answer: pending(more) }); assert.match(await s.card(), words); assert.equal(s.timers.length > 0, again, more.status);
  }
  const soon = shell({ answer: pending({ expires_at: Math.floor(Date.now() / 1000) + 3 }) }); await soon.card();
  assert.ok(soon.timers.at(-1).ms < 4000, 'looked at again when its time is up');
});

test('main and routed chats: the message after Submit goes to the thread’s own agent', async () => {
  const src = read('web/core/chats-bind.js'), body = src.slice(src.indexOf('  function tapRoute('), src.indexOf('  /* Clicks inside a Chats window.'));
  for (const [row, agent] of [[{}, undefined], [{ agent: 'host-profile' }, 'host-profile'], [{ agent: 'container' }, 'container'], [{ agent: 'restricted' }, 'restricted']]) {
    const calls = [], W = { w1: { id: 'w1', thread: 't1', agent: row.agent } };
    const route = vm.runInNewContext(`(W, winAgent, owner, LIVE, sendChat) => { ${body}; return tapRoute; }`)(W, w => w.agent || '', id => id, { sessionFor: () => row, agentOf: () => row.agent || '' }, (...a) => { calls.push(a); return {}; });
    await route('w1', W.w1, 'submitting a secure card').send('I submitted DUMMY_API_KEY.');
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['w1', 'I submitted DUMMY_API_KEY.', 'submitting a secure card', null, { sid: 't1', away: true, ...(agent ? { agent } : {}) }]]);
  }
});
