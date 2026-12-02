import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Wizard-ux issue 2313: the phone's Send a report (can't-reach screen) rides in the private diagnostics report. The box
// keeps exactly the reach fields (numbers and short codes), and refuses anything else, so no page text or URL lands.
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

test('the box refuses a reach report with anything else in it', () => {
  for (const bad of [
    { ...reach, url: 'https://wizard.example/x' },
    { ...reach, error: 'https://wizard.example/secret' },
    { ...reach, why: 'SOMETHING' },
    { ...reach, health: '200' },
    { ...reach, health: 1000 },
    { ...reach, vpn: 'yes' },
    (({ safe, ...r }) => r)(reach),
    'not an object',
  ]) assert.deepEqual(store(report(bad)), { ok: false, error: 'reach' }, JSON.stringify(bad));
});
