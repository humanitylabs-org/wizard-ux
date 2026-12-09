// The phone's bottom bar hiding in an open chat (wizard-ux#2120, switch wizard/thread-no-bar) was dropped (James
// said no, session with Miguel, 9 Dec 2026, umbrella #2665) and its code removed (wizard-ux#2679): the bar always
// stays while a chat is open; a saved on/off for the switch is cleared from the device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/thread-no-bar';

test('the switch, its package, its help line and its code are gone', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes(ID) && !(cat.defaults || []).includes(ID));
  assert.equal(existsSync(new URL('../web/tweaks/wizard/thread-no-bar', import.meta.url)), false);
  assert.ok(!Object.values(JSON.parse(read('skill/help.json'))).some(g => g && typeof g === 'object' && Object.hasOwn(g, ID)));
  for (const f of ['app.js', 'core/chats-focus.js']) {
    const js = read('web/' + f);
    assert.doesNotMatch(js, /thread-no-bar|thread-nobar|nobar-lift|threadOpenSolo|syncNobarLift/, f);
  }
});

test('a saved on/off for the switch is cleared from the device and never requested', async () => {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { [ID]: true, 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  const now = JSON.parse(storage.get('wos.skin-tweaks.v1'));
  assert.equal(Object.hasOwn(now.mix, ID), false); assert.equal(now.mix['miguel/send-and-go'], true, 'other choices kept');
  assert.ok(!active.includes(ID));
  assert.ok(!window.WosExperience.state.tweaks.some(t => t.id === ID), 'not offered as a switch');
});
