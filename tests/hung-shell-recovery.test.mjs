// Wizard-ux issue 2312 (bug, on for everyone): a frozen shell on the phone was reported as "Tailscale is on, but your
// Wizard isn't answering" while the box answered. The native rules run in the JVM suite (ReachPolicyTest,
// TailscaleGuideTest) and on the emulator (HungShellScenario); here the shell's safe mode runs for real in a vm, and the
// native wiring is checked from source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

async function loaded(search) {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = null;
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active || []; }, loadTweaks: async ids => { active = ids; } },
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

test('the phone asks the box before any can’t-reach wording, and recovers a page that does not paint', () => {
  const src = read('android/app/src/main/java/ai/wizards/os/MainActivity.java');
  assert.match(src, /private final Runnable reachGiveUp = \(\) -> giveUp\(null, false\);/, 'the give-up mark goes through the health check');
  assert.match(src, /retryQuietly\(w, since, reach\.isOffline\(\)\)\) \{ giveUp\(why, false\); return; \}/, 'a final load error too');
  const giveUp = src.slice(src.indexOf('private void giveUp('), src.indexOf('private void keepWaiting('));
  assert.match(giveUp, /!= ReachPolicy\.Why\.NOT_ANSWERING\) \{ showOffline\(why\); return; \}/, 'no network / Tailscale off still say so at once');
  assert.match(giveUp, /PinInstant\.health\(app\)/);
  assert.equal(giveUp.split('showOffline(').length - 1, 2, 'showOffline only before (no network, Tailscale off) and after a failed health check');
  assert.match(giveUp, /case CANT_REACH: showOffline\(why\)/);
  assert.match(src, /getWebViewRenderProcess\(\)/, 'a hung page process is ended');
  assert.match(src, /\.terminate\(\)/);
  assert.match(src, /pageUnresponsive\(v, p\)/, 'the WebView’s unresponsive signal is acted on, not only logged');
  assert.match(src, /LOAD_NO_CACHE/, 'the rebuilt page loads past the cache');
  assert.match(src, /ReachPolicy\.recoveryUrl\(home, safeLoad\)/, 'safe mode on the second try');
  assert.match(src, /evaluateJavascript\("1"/, 'the hang probe');
});
