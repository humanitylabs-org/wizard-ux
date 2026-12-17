// Sealed push previews on the iPhone (wizard-ux issue 3063). The box (humanitylabs-org/notifications mcp/push_seal.py)
// seals each preview with AES-256-GCM before anything goes to Apple; the iPhone app pairs once for the keys and its
// Notification Service Extension opens the preview before it is shown. Here: the payload the box made
// (ios/tests/push/box-payload.json) carries no readable word and opens with an independent AES-256-GCM (OpenSSL in Node)
// split exactly as the Swift rules split it, and the Swift rules themselves compile and pass (ios/tests/push/run.sh;
// on a Mac it also opens the payload with CryptoKit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createDecipheriv } from 'node:crypto';
import { tmpdir } from 'node:os';

const fixture = JSON.parse(readFileSync(new URL('../ios/tests/push/box-payload.json', import.meta.url), 'utf8'));

function open(pair, wz) {
  const sealed = Buffer.from(wz.c, 'base64');
  const d = createDecipheriv('aes-256-gcm', Buffer.from(pair.preview_key, 'base64'), Buffer.from(wz.n, 'base64'));
  d.setAAD(Buffer.from('wizard-push/1|' + wz.i));
  d.setAuthTag(sealed.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]).toString('utf8'));
}

test('what Apple carries holds no readable preview, only a generic alert and HMAC ids', () => {
  const wire = JSON.stringify(fixture.payload);
  for (const word of ['Carlos', 'Mendes', 'Dinner', 'Luigi', 'messenger', 'chat:carlos']) assert.ok(!wire.includes(word), word);
  assert.deepEqual(fixture.payload.aps.alert, { title: 'Wizard', body: 'New message' });
  assert.equal(fixture.payload.aps['mutable-content'], 1);
  assert.match(fixture.payload.aps['thread-id'], /^[0-9a-f]{32}$/);
  assert.equal(Buffer.from(fixture.payload.wz.n, 'base64').length, 12);
});

test('the phone opens it to the real preview; another install or a changed byte does not', () => {
  assert.deepEqual(open(fixture.pair, fixture.payload.wz), { title: 'Carlos Mendes', body: 'Dinner at Luigi\u2019s at 7', app: 'messenger' });
  assert.throws(() => open(fixture.pair, { ...fixture.payload.wz, i: 'someone-else' }));
  const c = Buffer.from(fixture.payload.wz.c, 'base64'); c[0] ^= 1;
  assert.throws(() => open(fixture.pair, { ...fixture.payload.wz, c: c.toString('base64') }));
});

const swiftc = spawnSync('swiftc', ['--version'], { encoding: 'utf8' });
test('iPhone native: the sealed-preview rules compile and pass', { skip: swiftc.status === 0 ? false : 'no Swift toolchain here' }, () => {
  const run = spawnSync('bash', [new URL('../ios/tests/push/run.sh', import.meta.url).pathname], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmpdir() } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /push checks passed/);
});
