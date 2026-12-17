// Sealed push previews on the iPhone (wizard-ux issue 3063). The box (humanitylabs-org/notifications mcp/push_seal.py,
// AES-256-GCM checked there against the NIST vectors) seals each preview before anything goes to Apple; the iPhone app
// pairs once for the keys and its Notification Service Extension opens the preview before it is shown. Here the Swift
// rules compile and run against a payload the box made (ios/tests/push/run.sh: no readable word in what Apple carries,
// the opener gets the right key, nonce, tag and install-bound associated data, every failure keeps the generic alert;
// on a Mac it also opens that payload for real with CryptoKit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const swiftc = spawnSync('swiftc', ['--version'], { encoding: 'utf8' });
test('iPhone native: the sealed-preview rules compile and pass', { skip: swiftc.status === 0 ? false : 'no Swift toolchain here' }, () => {
  const run = spawnSync('bash', [new URL('../ios/tests/push/run.sh', import.meta.url).pathname], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmpdir() } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /what Apple carries has no readable preview/);
  assert.match(run.stdout, /push checks passed/);
});
