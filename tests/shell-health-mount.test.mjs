// wizard-ux#2347: the phone's health check must reach the shell through an owner edge that forwards only the shell's
// own mount (/wizard-os-home/...). James's edge answered /shell-health with 404 on every probe. The shell now also
// answers /wizard-os-home/shell-health, and the Android app asks that path. The real nginx config, not its text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nginxShell } from './fixtures/w1-nginx.mjs';

test('the shell answers its health check inside its own mount, and still at the root', () => {
  const s = nginxShell({});
  try {
    for (const uri of ['/wizard-os-home/shell-health', '/shell-health']) {
      const r = s.request({ method: 'GET', uri });
      assert.equal(r.status, 200, `${uri}: ${JSON.stringify(r).slice(0, 300)}`);
      assert.match(String(r.body ?? r.text ?? ''), /"component":"wizard-shell"/, `${uri} says it is the shell`);
      assert.ok(!r.proxy, `${uri} is answered by the shell itself, never passed to the Agent Service`);
    }
  } finally { s.done(); }
});

