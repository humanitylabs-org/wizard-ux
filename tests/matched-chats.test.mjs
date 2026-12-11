// Chats and Messenger as a matched pair (wizard-ux issue 2088, switch wizard/matched-chats, off by default), the Chats
// half: the real experience.js asks the tweak loader for the TG style Chats switches (catalog `bundles`) together with
// this one, so the Chats list and thread wear the whole TG set; with it off none of them load, a member the release no
// longer ships is skipped, and switching it off live drops the set again.
// Browser run (what a person sees on the phone and the desktop, live flip): tests/qa-matched-chats.cjs. The Messenger
// half reads the same id on the Wizard page: humanitylabs-org/wizard-messenger tests/matched_chats_browser.cjs.
// Run: node --test tests/matched-chats.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fixture } from './fixtures/tweaks.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/matched-chats', KEY = 'wos.skin-tweaks.v1';
// No TG style Chats switch ships any more (wizard-ux issue 2827 removed wizard/tg-sizing), so the catalog's own
// bundle is empty. The bundling mechanism itself (wizard-ux issue 2088) still has to work once a member exists
// again, so these tests exercise it with a stand-in member grafted onto a copy of the real catalog, never the
// production bundles list.
const MEMBERS = ['wizard/offers-lapse'];
const MEMBER = MEMBERS[0];

async function device(mix, { drop = [], skin = null } = {}) {
  const f = fixture(), requested = [];
  if (skin) f.ctx.window.WosMySkin = skin;
  f.host.loadTweaks = async ids => { requested.splice(0, requested.length, ...ids); };
  f.lsMap.set(KEY, JSON.stringify({ version: 1, preset: 'none', off: {}, mix, machinesHomeMoved: true }));
  f.ctx.window.addEventListener = () => {};
  f.ctx.AbortSignal = AbortSignal;
  f.ctx.fetch = async url => {
    const rel = new URL(url).pathname.replace('/wizard-os-home/', '');
    if (rel === 'tweaks/catalog.json') {
      const c = JSON.parse(read('web/' + rel));
      c.bundles = { ...c.bundles, [ID]: MEMBERS }; // graft a stand-in member onto the real catalog for this test
      // A release that no longer ships a member (its switch was removed from the catalog) but still names it in the bundle.
      if (drop.length) c.tweaks = c.tweaks.filter(id => !drop.includes(id));
      return { ok: true, json: async () => c };
    }
    return { ok: true, json: async () => JSON.parse(read('web/' + rel)) };
  };
  vm.runInNewContext(read('web/core/experience.js'), f.ctx);
  const E = f.ctx.window.WosExperience;
  await E.refresh();
  assert.equal(E.state.error, '');
  return { E, requested };
}

test('switch on: every TG style Chats switch loads with it, all of them shipped and linked to the issue', async () => {
  const { E, requested } = await device({ [ID]: true });
  assert.ok(requested.includes(ID));
  const offered = E.state.tweaks.find(t => t.id === ID);
  assert.ok(offered, 'offered in Try new features');
  assert.equal(offered.area, 'chats', 'listed with the Chats features');
  assert.equal(offered.on, true, 'shown as on');
  for (const id of MEMBERS) assert.ok(requested.includes(id), id + ' loads with the pair');
});

test('switch off: none of them load (nothing changes)', async () => {
  const { requested } = await device({});
  for (const id of [ID, ...MEMBERS]) assert.ok(!requested.includes(id), id + ' stays off');
  // A member switched on by itself still loads alone, as before.
  const alone = await device({ [MEMBER]: true });
  assert.ok(alone.requested.includes(MEMBER));
  assert.ok(!alone.requested.includes(ID));
});

test('a member the release no longer ships is skipped, the rest still load', async () => {
  const { E, requested } = await device({ [ID]: true }, { drop: [MEMBER] });
  assert.equal(E.state.error, '');
  assert.ok(!requested.includes(MEMBER));
  for (const id of MEMBERS.filter(x => x !== MEMBER)) assert.ok(requested.includes(id), id);
});

test('flipping the switch live wears and drops the whole set', async () => {
  const { E, requested } = await device({});
  await E.toggle(ID);
  for (const id of [ID, ...MEMBERS]) assert.ok(requested.includes(id), 'on: ' + id);
  await E.toggle(ID);
  for (const id of [ID, ...MEMBERS]) assert.ok(!requested.includes(id), 'off: ' + id);
});

// wizard-ux issue 2117: Matched Chats wore the header model pill (dropped feature 2083) over its own off, so a phone showed
// "Opus 5.5" in the chat header and the chat title got cut. The pill is no longer in the bundle, and any member the owner
// switched off himself stays off while the bundle is on.
test('issue 2117: the header model pill never comes with Matched Chats', async () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.bundles[ID].includes('wizard/header-model'));
  const { requested } = await device({ [ID]: true });
  assert.ok(requested.includes(ID));
  assert.ok(!requested.includes('wizard/header-model'), 'no pill in the chat header');
});

test('issue 2117: a member switched off here stays off with the bundle on, and comes back when switched on', async () => {
  const { E, requested } = await device({ [ID]: true });
  await E.toggle(MEMBER); // shown off (only the bundle wears it): the first tap turns it on
  assert.ok(requested.includes(MEMBER));
  await E.toggle(MEMBER); // the owner's own off
  assert.ok(!requested.includes(MEMBER), 'his off wins over the bundle');
  for (const id of MEMBERS.filter(x => x !== MEMBER)) assert.ok(requested.includes(id), id);
  assert.ok(E.chosenOff.includes(MEMBER), 'kept as his own off');
  await E.toggle(MEMBER);
  assert.ok(requested.includes(MEMBER), 'switching it on again brings it back');
});

test('issue 2117: an off from look.json (another device, the Tracker) stays off with the bundle on', async () => {
  const { E, requested } = await device({});
  await E.adopt({ [ID]: true, [MEMBER]: false });
  assert.ok(requested.includes(ID));
  assert.ok(!requested.includes(MEMBER), 'the shared off wins over the bundle');
  for (const id of MEMBERS.filter(x => x !== MEMBER)) assert.ok(requested.includes(id), id);
  // A plain adopt that only lists what is on (older look sync) leaves the off as it was.
  await E.adopt({ [ID]: true });
  assert.ok(!requested.includes(MEMBER));
  // Turned on again elsewhere: it loads again.
  await E.adopt({ [ID]: true, [MEMBER]: true });
  assert.ok(requested.includes(MEMBER));
});

test('issue 2117, skins are a look only (#1190): an off made while an own skin is worn is a shared off, never saved in the skin', async () => {
  const writes = [];
  const skin = { active: { tweaks: {} }, async update(p) { writes.push(p); } };
  const { E, requested } = await device({ [ID]: true }, { skin });
  assert.ok(requested.includes(MEMBER));
  await E.toggle(MEMBER); await E.toggle(MEMBER); // on, then off: a shared choice
  await E.refresh();
  assert.ok(!requested.includes(MEMBER), 'the off holds while the pair is on');
  assert.ok(E.chosenOff.includes(MEMBER), 'a shared off');
  assert.deepEqual(writes, [], 'nothing written into the skin');
  skin.active = null; // back to a built-in color: the same features run
  await E.refresh();
  assert.ok(!requested.includes(MEMBER) && requested.includes(ID));
});
