// Try new features says "by <who filed the switch's issue>", not "by James" for every wizard/* switch (wizard-ux issue
// 2141). The builder ships every core switch under tweaks/wizard/ (profile name "James"), so each manifest names its
// filer in `filed_by` (tools/switch-filed-by.mjs works it out from GitHub) and the row reads that first.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readdirSync, existsSync } from 'node:fs';
import { read } from './fixtures/tweaks.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { block, between, runRecording } from './fixtures/source-slice.mjs';
import { read as readRaw } from './fixtures/r5B-parts.mjs';
import { NAMES, nameOf, isBot } from '../tools/switch-filed-by.mjs';

const wizardIds = readdirSync(new URL('../web/tweaks/wizard/', import.meta.url)).filter(d => existsSync(new URL(`../web/tweaks/wizard/${d}/manifest.json`, import.meta.url))).map(d => `wizard/${d}`);
const manifest = id => JSON.parse(read(`web/tweaks/${id}/manifest.json`));

test('every wizard/* switch names who filed it (filed_by), from the team list or "Wizard team"', () => {
  // The threshold only guards against a broken directory scan (not a fixed switch count): wizard-ux's
  // switch-remove sweep is actively retiring switches (wizard-ux#2674, #2675 among them), so this stays a loose
  // floor, not a target.
  assert.ok(wizardIds.length > 10);
  for (const id of wizardIds) {
    const m = manifest(id);
    assert.equal(typeof m.filed_by, 'string', `${id}: manifest has filed_by (run node tools/switch-filed-by.mjs --write)`);
    assert.ok(NAMES.includes(m.filed_by), `${id}: filed_by "${m.filed_by}" is one of ${NAMES.join(', ')}`);
    assert.equal(m.author, 'wizard', `${id}: the package author (trust namespace) stays wizard`);
  }
  // Known filers from the issue (wizard-ux#2088 by Oscar, #2120 by Miguel, #2195 by James, no issue = Wizard team).
  assert.equal(manifest('wizard/matched-chats').filed_by, 'Miguel');
  assert.equal(manifest('wizard/thread-no-bar').filed_by, 'Miguel');
  assert.equal(manifest('wizard/attention-triage').filed_by, 'James');
  assert.equal(manifest('wizard/update-bug-reports').filed_by, 'Wizard team');
});

test('team logins map to people: Oscar is Miguel\'s agent, Archimedes is James\'s, the builder is no person', () => {
  assert.deepEqual(['jdefleur', 'defleur-agents', 'mistermizel', 'oscarhenrycollins', 'JanMesaric'].map(nameOf), ['James', 'James', 'Miguel', 'Miguel', 'Jan']);
  assert.ok(isBot('wizardos-builder[bot]') && isBot('app/wizardos-builder') && !isBot('mistermizel'));
  assert.equal(nameOf('someone-else'), '');
});

// The real Settings rows (web/core/settings.js tweakRows with tweakSwitches), For testers.
function rows(tweaks) {
  const s = readRaw('web/core/settings.js');
  const ctx = runRecording(`${between(s, '  const tweakSwitches =', '\n')}\n${block(s, '  function tweakRows(')}\nthis.tweakRows = tweakRows;`, { window: { WosExperience: { state: { tweaks, channel: 'latest', shell: 'phone' }, authors: async () => [] }, WosMySkin: { active: null } },
    esc: v => String(v), shellTweaks: l => l, tweakOpts: new Map(), mounts: [], authorList: [{ id: 'miguel', name: 'Miguel' }, { id: 'wizard', name: 'James' }], groupedHtml: list => list.map(t => t.html).join('') });
  const doc = createDocument(); doc.body.innerHTML = ctx.tweakRows({}, 'try');
  return Object.fromEntries(doc.body.querySelectorAll('[data-tweak-toggle]').map(b => [b.dataset.tweakToggle, b.querySelector('.tw-by').textContent]));
}
test('Try new features: a row says by <filed_by>, and falls back to the id prefix\'s profile name without it', () => {
  const by = rows([
    { id: 'wizard/matched-chats', name: 'Matched', author: 'wizard', filedBy: 'Miguel', on: false },
    { id: 'wizard/attention-triage', name: 'Reply', author: 'wizard', filedBy: 'James', on: false },
    { id: 'wizard/update-bug-reports', name: 'Failure', author: 'wizard', filedBy: 'Wizard team', on: false },
    { id: 'wizard/older', name: 'Older', author: 'wizard', on: false },
    { id: 'miguel/send-and-go', name: 'Send', author: 'miguel', on: false }]);
  assert.deepEqual(by, { 'wizard/matched-chats': 'by Miguel', 'wizard/attention-triage': 'by James', 'wizard/update-bug-reports': 'by Wizard team', 'wizard/older': 'by James', 'miguel/send-and-go': 'by Miguel' });
});

test('the shell state carries each manifest\'s filed_by as filedBy (experience.js, run for real)', async () => {
  const storage = new Map([['wos.skin', 'nebula'], ['wos.channel.v1', 'latest']]); let active = [];
  const window = { WosSkin: { current: 'nebula', families: [{ id: 'wizard', tweaks: 'wizard', palettes: ['nebula'] }], familyOf: () => 'wizard' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } }, addEventListener() {}, dispatchEvent() {} };
  const ctx = { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + String(url.pathname || url).split('/wizard-os-home/')[1])) }) };
  vm.runInNewContext(read('web/core/experience.js'), ctx);
  await window.WosExperience.refresh();
  const by = Object.fromEntries(window.WosExperience.state.tweaks.map(t => [t.id, t.filedBy]));
  assert.equal(by['wizard/matched-chats'], 'Miguel');
  assert.equal(by['wizard/attention-triage'], 'James');
  assert.equal(by['wizard/update-bug-reports'], 'Wizard team');
  assert.equal(by['miguel/send-and-go'], '', 'no filed_by: empty, so the row falls back to the author profile');
});
