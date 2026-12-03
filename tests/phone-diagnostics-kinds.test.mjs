import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Wizard-messenger issue 598: the box refused every phone report holding a hang kind it did not list ("touch"), so no
// restart reason reached it. The private diagnostics tests (tools/test_scroll_diagnostics.py) check the box takes
// exactly the kinds the phone's HangLog writes; run them with npm test so CI keeps the two lists equal.
test('the box takes every page-rebuild kind the phone writes', () => {
  const result = spawnSync('python3', ['-m', 'unittest', 'tools.test_scroll_diagnostics', '-v'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
