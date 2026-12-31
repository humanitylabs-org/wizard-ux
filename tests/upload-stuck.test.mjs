// wizard-ux issue 3372: a photo message whose upload stops getting through becomes a failed message with a way out,
// never a permanent "Uploading attachment…". The real web/core/uploads.js and web/outbox.js run together in node:vm on
// a clock 200 times faster, against a small stand-in for the Agent Service's resumable uploads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const SPEED = 200, nap = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 4000) { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) return null; await nap(3); } }

// A picked file the device can take back: from then on nothing can read it (what Android does with a revoked pick).
class Picked extends File {
  gone = false; size0 = null;
  get size() { return this.size0 ?? super.size; }
  arrayBuffer() { return this.gone ? Promise.reject(new DOMException('gone', 'NotReadableError')) : super.arrayBuffer(); }
  slice(...a) { const b = super.slice(...a), own = this; b.arrayBuffer = () => own.gone ? Promise.reject(new DOMException('gone', 'NotReadableError')) : Blob.prototype.arrayBuffer.call(b); b.slice = (...x) => own.slice(...x); b.from = this; return b; }
}
function box(t, rows = new Map()) {
  const net = { log: [], block: '', runs: [], onCreate: null, sizes: new Map() }, timers = new Set(), t0 = Date.now(), on = {};
  const now = () => t0 + (Date.now() - t0) * SPEED;
  const clock = class extends Date { static now() { return now(); } };
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const fetchIt = async (url, init = {}) => {
    const m = init.method || 'GET', id = /uploads\/(up_\d+)/.exec(url)?.[1];
    if (/\/v1\/uploads/.test(url)) {
      net.log.push(m + (/complete$/.test(url) ? ' complete' : ''));
      if (net.block === 'all') throw new TypeError('Failed to fetch');
      if (!id) { const up = 'up_' + (net.sizes.size + 1); net.sizes.set(up, { offset: 0, total: JSON.parse(init.body).bytes }); await net.onCreate?.(); return reply(201, { upload_id: up, offset: 0, status: 'uploading', chunk_bytes: 8388608 }); }
      const u = net.sizes.get(id);
      return m === 'GET' ? reply(200, { offset: u.offset, status: 'uploading' }) : reply(200, { file: { id: 'drop_' + id, filename: '1000195788.jpg', mime: 'image/jpeg', bytes: u.total } });
    }
    if (/\/v1\/runs/.test(url)) { net.runs.push(JSON.parse(init.body)); return reply(202, { run_id: 'run-1', status: 'queued' }); }
    return reply(200, {});
  };
  class XHR {
    upload = {}; open(m, url) { this.id = /up_\d+/.exec(url)[0]; } setRequestHeader() {} abort() { this.dead = true; this.onabort?.(); }
    getResponseHeader() { return String(net.sizes.get(this.id).offset); }
    send(b) { setTimeout(() => {
      if (this.dead) return;
      if (b.from?.gone) return this.onerror(); // the browser can't read the body: nothing leaves the device
      net.log.push('PATCH');
      if (net.block === 'hang') return;
      if (net.block) return this.onerror();
      net.sizes.get(this.id).offset += b.size; this.status = 204; this.onload();
    }, 1); }
  }
  const indexedDB = { open() { const r = {}; queueMicrotask(() => { r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction() {
    const tx = { objectStore: () => ({ getAll: () => ({ result: [...rows.values()].map(x => ({ ...x })) }), get: id => ({ result: rows.get(id) }), put(v) { rows.set(v.id, { ...v, files: (v.files || []).map(f => ({ ...f })) }); return {}; }, delete(id) { rows.delete(id); return {}; } }) };
    setImmediate(() => tx.oncomplete?.()); return tx; } }; r.onsuccess(); }); return r; } };
  const ctx = { console, Blob, File, AbortController, AbortSignal, Event, DOMException, URL, indexedDB, crypto: { randomUUID }, Date: clock, XMLHttpRequest: XHR, fetch: fetchIt,
    navigator: { onLine: true }, document: { documentElement: { dataset: {} }, body: null, addEventListener() {}, dispatchEvent() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener: (k, f) => (on[k] ||= []).push(f), dispatchEvent: e => (on[e.type] || []).forEach(f => f(e)), CustomEvent,
    clearTimeout: h => { clearTimeout(h); timers.delete(h); }, setTimeout(f, ms) { const h = setTimeout(f, (ms || 0) / SPEED); timers.add(h); return h; },
    WosModels: { snapshot: (_, r) => r, resolveRoute: async r => r }, WosAgents: { isOther: a => a === 'agent-research', get: () => null },
    WizConfig: { raw: { bootstrap: {} }, has: () => true, endpoint: () => '/wizard/v1/uploads' } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('core/uploads.js'), ctx); vm.runInContext(read('outbox.js'), ctx);
  t.after(() => { for (const h of timers) clearTimeout(h); });
  const U = ctx.WizUploads, O = ctx.WosOutbox;
  // The composer: attach (the upload starts), then Send while it runs.
  const attach = file => { const row = { name: file.name, mime: file.type, bytes: file.size, uploading: true }, st = U.pending.track(row, file);
    U.upload(file).then(f => { Object.assign(row, f, { uploading: false }); st.ok(f); }, e => st.fail(e)); return row; };
  const send = async (files, agent = '') => { const rows = [files].flat().map(attach); return O.enqueue({ kind: 'reply', sessionId: 'chat-1', text: 'Twice?', files: rows.map(U.pending.ref), model: 'm', provider: 'p', agent }); };
  return { net, rows, now, U, O, send, ctx };
}
const photo = () => new Picked([new Uint8Array(3000)], '1000195788.jpg', { type: 'image/jpeg' });

for (const agent of ['', 'agent-research']) test(`Wizard answers but the bytes never arrive: failed within about a minute, then quiet (${agent || 'main'})`, async t => {
  for (const block of ['patch', 'hang']) {
    const b = box(t); b.net.block = block; const at = b.now(), it = await b.send(photo(), agent);
    assert.ok(await until(() => b.O.uploadStuck(it.id)), 'its bubble offers Retry and Discard while it still tries');
    assert.ok(await until(() => it.state === 'failed'), 'it ends as a failed message');
    assert.ok(b.now() - at < 85000, `${b.now() - at} ms`);
    assert.equal(it.error, 'The photo stopped uploading'); assert.equal(b.O.canRetry(it), true);
    const n = b.net.log.length; await nap(400); assert.equal(b.net.log.length, n, 'no more status reads'); assert.equal(b.net.runs.length, 0);
    b.net.block = ''; assert.ok(b.O.retry(it.id));
    const run = await until(() => b.net.runs[0]); assert.equal(run.wizard_file_ids.length, 1, 'Retry sends it with its photo');
  }
});
test('a failed upload stays failed after a reload; its kept photo goes out on Retry', async t => {
  const b = box(t); b.net.block = 'patch'; const it = await b.send(photo()); await until(() => it.state === 'failed'); await nap(20);
  const c = box(t, b.rows); await c.O.load(); await nap(200);
  assert.equal(c.O.get(it.id).state, 'failed'); assert.equal(c.net.log.length, 0, 'nothing resumes by itself');
  assert.ok(c.O.retry(it.id)); assert.equal((await until(() => c.net.runs[0])).wizard_file_ids.length, 1);
});
test('a photo Android takes back after it was picked still goes out', async t => {
  const b = box(t), f = photo(); b.net.onCreate = () => { f.gone = true; };
  await b.send(f); assert.equal((await until(() => b.net.runs[0])).wizard_file_ids.length, 1);
});
test('a file that can no longer be read says so at once instead of asking Wizard forever', async t => {
  const b = box(t), f = photo(); f.size0 = 30 * 1048576; // too big for the device to keep its own copy
  b.net.onCreate = () => { f.gone = true; return nap(20); };
  const it = await b.send(f); assert.ok(await until(() => it.state === 'failed'));
  assert.equal(it.error, 'Photo is no longer on this device · attach it again');
  assert.deepEqual(b.net.log, ['POST'], 'no status reads'); assert.equal(b.net.runs.length, 0, 'the words never go without the photo they are about');
  assert.equal(it.files[0].gone, true, 'Edit leaves it out');
});
test('while Wizard does not answer at all the upload waits, and goes out when it is back', async t => {
  const b = box(t); b.net.block = 'all'; const it = await b.send(photo());
  assert.ok(await until(() => b.O.uploadStuck(it.id)), 'with Retry and Discard'); const at = b.now(); await until(() => b.now() - at > 150000);
  assert.equal(it.state, 'sending'); b.net.block = '';
  assert.equal((await until(() => b.net.runs[0])).wizard_file_ids.length, 1); assert.equal(b.O.uploadStuck(it.id), false);
});
test('the connection drops while the bytes are stuck: that is a wait, not a failed photo', async t => {
  const b = box(t); b.net.block = 'patch'; const at = b.now(), it = await b.send(photo());
  await until(() => b.now() - at > 45000); b.net.block = 'all'; await until(() => b.now() - at > 150000);
  assert.equal(it.state, 'sending'); b.net.block = '';
  assert.equal((await until(() => b.net.runs[0])).wizard_file_ids.length, 1);
});
test('Retry on a stuck upload starts a new one; Discard withdraws the message and stops it', async t => {
  const b = box(t); b.net.block = 'patch'; const it = await b.send(photo()); await until(() => b.O.uploadStuck(it.id));
  b.net.block = ''; assert.ok(b.O.retry(it.id)); assert.equal((await until(() => b.net.runs[0])).wizard_file_ids.length, 1);
  assert.equal(b.net.log.filter(x => x === 'POST').length, 2, 'a new upload'); await nap(50); assert.equal(b.net.runs.length, 1, 'sent once');
  const c = box(t); c.net.block = 'patch'; const x = await c.send([photo(), photo()]); await until(() => c.O.uploadStuck(x.id));
  assert.equal(await c.O.discardUpload(x.id), true); const n = c.net.log.length; await nap(200);
  assert.equal(c.net.log.length, n, 'every photo of the message stops'); assert.equal(c.net.runs.length, 0); assert.equal(c.O.unsent().length, 0); assert.equal(c.O.forThread('chat-1').length, 0);
});
