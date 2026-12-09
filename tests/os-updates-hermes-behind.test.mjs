// Hermes behind the tested version (humanitylabs-org/wizard-os#1485, switch wizard/hermes-behind-pin, off by default):
// with the switch on, Settings › About & updates gets a second card and Home the same pop-up when the App Manager's
// `hermes` block says the box's Hermes is older than its release pin; Update sends {"action":"hermes_update"}. A Hermes
// installed outside WizardOS gets the exact version to move to, no button. Switch off: nothing shows, nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const SW = 'wizard/hermes-behind-pin';

async function load(reply, { tweaks = SW, answer = { started: true } } = {}) {
  let body = reply;
  const sent = [];
  const fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') { sent.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => answer }; }
    return { ok: true, status: 200, json: async () => body };
  };
  const window = { WosSettings: { register() {}, refresh() {} } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks } } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return { U: window.WosUpdates, sent, set: b => { body = b; } };
}
const STATUS = { mode: 'ask', chosen: true, installed: '0.3.726', latest: '0.3.726', update_available: false, unpinned: false, checked: true, installing: false };
const PIN = { tag: 'v0.23.3', commit: 'caafe5389ae585ef77387a962aee05b1bcf17029' };
const behind = (extra = {}) => ({ ...STATUS, hermes: { install_type: 'git', running_version: 'v0.22.2', behind: true, can_update: true, updating: false, move_to: PIN, receipt: null, ...extra } });

test('switch on: a box behind the pin gets the card with Update, and the tap asks the App Manager for exactly that', async () => {
  const { U, sent } = await load(behind());
  assert.deepEqual(U.hermesCard(), { state: 'hermes', title: 'Hermes is behind the tested version', line: 'Running v0.22.2 · tested v0.23.3', action: 'hermes', label: 'Update', disabled: false });
  assert.match(U.cardHtml(), /<b data-osu-title>Hermes is behind the tested version<\/b><span>Running v0.22.2 · tested v0.23.3<\/span><\/div><button type="button" class="osu-go" data-osu="hermes" >Update<\/button>/);
  assert.match(U.html(), /Hermes is behind the tested version/);
  assert.equal(U.card(), null, 'the WizardOS card itself has nothing to say');
  const el = { closest: () => ({ dataset: { osu: 'hermes' } }) };
  assert.equal(U.act(el, {}), true);
  await tick(); await tick();
  assert.deepEqual(sent, [{ action: 'hermes_update' }]);
  assert.equal(U.hermesCard().title, 'Updating Hermes…');
  assert.equal(U.hermesCard().disabled, true);
});

test('switch off: no card, no Home pop-up key and no request', async () => {
  const { U, sent } = await load(behind(), { tweaks: 'wizard/os-check-updates' });
  assert.equal(U.hermesCard(), null);
  assert.equal(U.cardHtml(), '');
  assert.doesNotMatch(U.html(), /Hermes/);
  assert.equal(U.act({ closest: () => ({ dataset: { osu: 'hermes' } }) }, {}), true);
  await tick();
  assert.deepEqual(sent, []);
});

test('a Hermes installed outside WizardOS gets the exact version to move to, no button', async () => {
  const { U } = await load(behind({ install_type: 'official', can_update: false }));
  const c = U.hermesCard();
  assert.equal(c.line, 'Running v0.22.2 · tested v0.23.3 · move it to exactly v0.23.3 (caafe5389ae5)');
  assert.equal(c.action, '');
  assert.doesNotMatch(U.cardHtml(), /data-osu="hermes"/);
  assert.equal(U.popKey(c), 'hermes:v0.23.3');
});

test('at the pin, or an App Manager without the fields: nothing', async () => {
  assert.equal((await load(behind({ behind: false }))).U.hermesCard(), null);
  assert.equal((await load({ ...STATUS, hermes: { state: 'up_to_date' } })).U.hermesCard(), null);
  assert.equal((await load({ ...STATUS })).U.hermesCard(), null);
});

test('a running update says so; a failed one offers Try again', async () => {
  const run = (await load(behind({ updating: true, can_update: false }))).U;
  assert.equal(run.hermesCard().title, 'Updating Hermes…');
  assert.equal(run.popKey(run.hermesCard()), '');
  const failed = (await load(behind({ receipt: { state: 'rolled_back' } }))).U.hermesCard();
  assert.equal(failed.label, 'Try again');
  assert.match(failed.line, /the last update didn’t finish$/);
});

test('the Home pop-up is keyed per pinned version (× hides it until a new pin)', async () => {
  const { U } = await load(behind());
  assert.equal(U.popKey(U.hermesCard()), 'hermes:v0.23.3');
});

test('the hermes-agent app is named by its recipe version on both sides', async () => {
  const { U } = await load(behind({ install_type: 'container', running_version: '2026.9.24-wizard3', move_to: { ...PIN, recipe: '0.23.3-wizard3' } }));
  assert.equal(U.hermesCard().line, 'Running 2026.9.24-wizard3 · tested 0.23.3-wizard3');
});
