// Wizard-ux issue 2312 (bug, on for everyone): a frozen shell on the phone was reported as "Tailscale is on, but your
// Wizard isn't answering" while the box answered. The native rules run in the JVM suite (ReachPolicyTest,
// TailscaleGuideTest) and on the emulator (HungShellScenario); here the shell's safe mode runs for real in a vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fixture } from './fixtures/web-update-harness.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// core/shell.js, the page's first script of the two: picks the shell, and takes safe=1 out of the address.
function shellStart(search, { hash = '', state = null } = {}) {
  const at = [], window = {}, location = { search, hash, pathname: '/wizard-os-home/', protocol: 'https:', href: 'https://wizard.test/wizard-os-home/' + search + hash, replace: u => at.push('moved ' + u) };
  const store = new Map([['wux.shell', 'phone']]);
  vm.runInNewContext(read('web/core/shell.js'), { window, location, navigator: { userAgent: '' }, URL, URLSearchParams, matchMedia: () => ({ matches: false }), document: { documentElement: { dataset: { shell: 'phone' }, style: {} } },
    history: { state, replaceState: (s, _t, u) => at.push([s, u]) }, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } });
  return { at, safe: window.WIZ_SAFE };
}

async function loaded(search) {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { 'miguel/send-and-go': true }, defaultsMigrated: true, miguelLayoutMoved: true })]]);
  let active = null;
  const window = { WIZ_SAFE: shellStart(search).safe, WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active || []; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, location: { search }, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, URLSearchParams, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  return { active, storage };
}

test('safe mode (?safe=1) loads no Try new features switch, only the release-wide defaults, and keeps the owner’s choices', async () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  const normal = await loaded('');
  assert.ok(normal.active.includes('miguel/send-and-go'), 'a normal open wears the switch the owner turned on');
  const safe = await loaded('?safe=1');
  assert.ok(!safe.active.includes('miguel/send-and-go'), 'safe mode leaves it off');
  for (const id of safe.active) assert.ok(!id.startsWith('miguel/') || (catalog.defaults || []).includes(id), `${id}: only release-wide defaults`);
  assert.ok(safe.active.every(id => normal.active.includes(id)), 'safe mode only ever drops switches, never adds one');
  assert.ok(safe.active.length < normal.active.length);
  assert.equal(JSON.parse(safe.storage.get('wos.skin-tweaks.v1')).mix['miguel/send-and-go'], true, 'the saved choice is kept for the next normal open');
});

test('safe mode is one load: the address loses safe=1 (and nothing else) as the page starts (wizard-ux issue 3463)', () => {
  assert.deepEqual(shellStart('?safe=1'), { at: [[null, '/wizard-os-home/']], safe: true });
  assert.deepEqual(shellStart('?open=wizard-music&safe=1', { hash: '#x', state: { wos: 'guard' } }), { at: [[{ wos: 'guard' }, '/wizard-os-home/?open=wizard-music#x']], safe: true });
  for (const normal of ['', '?open=wizard-music', '?safe=0', '?unsafe=1']) assert.deepEqual(shellStart(normal), { at: [], safe: false }, normal);
  const moved = shellStart('?safe=1&shell=desktop').at; assert.equal(moved.length, 1); assert.match(moved[0], /^moved .*desktop\.html\?safe=1$/, 'the other shell still opens in safe mode');
});

test('the shell says it is in safe mode, with Start normally, until the reload that leaves it; a normal page shows nothing (wizard-ux issue 3463)', async () => {
  assert.equal(fixture().body.line, undefined, 'a normal page has no such line');
  const f = fixture({ safe: true });
  assert.match(f.body.line.innerHTML, /Safe mode<\/span><button data-web="go">Start normally</);
  assert.doesNotMatch(f.body.line.innerHTML, /data-web="x"/, 'it stays for as long as safe mode does');
  await f.update(); f.web.render();
  assert.match(f.body.line.innerHTML, /Safe mode<\/span><button data-web="go">Start normally</, 'also with a new build waiting: the same reload loads it');
  f.plan = { ok: false, blocking: [{ kind: 'capture', appId: 'recorder' }], capture: { safe: true, waitForEnd: true }, recording: true };
  f.web.reload('tap', true); assert.equal(f.reloads, 0, 'a recording that a reload would end is waited for');
  assert.match(f.body.line.innerHTML, /Starts after your recording/);
});
