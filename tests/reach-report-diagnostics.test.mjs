import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Wizard-ux issue 2313: the phone's Send a report (can't-reach screen) rides in the private diagnostics report. The box
// keeps numbers and short codes and leaves anything else out, so no page text or URL lands.
const root = new URL('..', import.meta.url).pathname;
const store = body => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'ux2313-'));
  try {
    const out = execFileSync('python3', ['-c', `
import sys, json
sys.path.insert(0, ${JSON.stringify(root)})
import scroll_diagnostics as d
try:
    name = d.store(sys.stdin.buffer.read(), root=${JSON.stringify(dir)})
    print(json.dumps({'ok': True, 'saved': open(${JSON.stringify(dir)} + '/' + name).read()}))
except ValueError as e:
    print(json.dumps({'ok': False, 'error': str(e)}))
`], { input: JSON.stringify(body) }).toString();
    return JSON.parse(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const reach = { at: 1764000000000, why: 'NOT_ANSWERING', error: 'ERR_CONNECTION_TIMED_OUT', health: 502, network: true, vpn: true, restarts: 1, safe: false };
const report = r => ({ schema: 1, session: { id: 'x', appVersion: '0.10.97', versionCode: 161, reach: r }, events: [{ seq: 1, uptimeMs: 1, thread: 'main', method: 'arm', data: { reason: 'reach' } }] });

test('the box keeps a reach report from the phone', () => {
  const r = store(report(reach));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(JSON.parse(r.saved).session.reach, reach);
  for (const why of ['NO_NETWORK', 'TAILSCALE_OFF', 'CONNECTING']) assert.equal(store(report({ ...reach, why })).ok, true, why);
  assert.equal(store(report({ ...reach, health: -1, error: '' })).ok, true);
});

test('a reach report with something unsafe in it is kept without that piece, and says which', () => {
  for (const [bad, left, name] of [
    [{ ...reach, url: 'https://wizard.example/x' }, reach, '.url'],
    [{ ...reach, error: 'https://wizard.example/secret' }, (({ error, ...r }) => r)(reach), '.error'],
    [{ ...reach, health: '200' }, (({ health, ...r }) => r)(reach), '.health'],
    ['not an object', undefined, ''],
  ]) {
    const r = store(report(bad));
    assert.equal(r.ok, true, r.error);
    const saved = JSON.parse(r.saved);
    assert.deepEqual([saved.session.reach, saved.dropped], [left, ['session.reach' + name]], JSON.stringify(bad));
  }
  // A reason a newer app adds is kept (wizard-ux issue 3263).
  assert.equal(JSON.parse(store(report({ ...reach, why: 'SOMETHING' })).saved).session.reach.why, 'SOMETHING');
});
