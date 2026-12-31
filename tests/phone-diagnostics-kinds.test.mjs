import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Wizard-messenger issue 598 and wizard-ux issue 3263: a report was refused whole for one hang kind or event field the
// box did not list. tools/test_scroll_diagnostics.py sends every kind and field the phone app writes; it runs with npm
// test so CI fails when the app gains one the box would leave out.
test('the box keeps every kind and event field the phone app writes', () => {
  const result = spawnSync('python3', ['-m', 'unittest', 'tools.test_scroll_diagnostics', '-v'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
