// Settings → About & updates when the App Manager can't check what the agent is doing (wizard-app-manager#2034): its
// `check_stuck` says the update is on hold and why, instead of "installs tonight" night after night.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const WHY = 'Docker didn’t answer <b>';
const STATUS = { mode: 'auto', chosen: true, channel: 'stable', installed: '0.3.1003', latest: '0.3.1050', update_available: true, unpinned: false, checked: true, installing: false,
  night: { from: 1, to: 5, quiet_minutes: 30 } };
const stuck = hours => ({ since: Math.floor(Date.now() / 1000) - hours * 3600 - 60, what: 'Couldn’t read the agent’s running work', why: WHY });

async function load(reply, extra = {}) {
  let page = null;
  const window = { WosSettings: { register(f) { page = f; }, refresh() {} }, ...extra };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, async () => ({ ok: true, status: 200, json: async () => reply }), { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return { card: window.WosUpdates.card(), html: window.WosUpdates.cardHtml(), page };
}

test('a stuck check says the update is on hold, for how long, and keeps the button', async () => {
  const { card } = await load({ ...STATUS, check_stuck: stuck(3) });
  assert.equal(card.line, 'WizardOS couldn’t check what your agent is doing for 3 hours, so updates wait');
  assert.equal(card.action, 'apply');
  assert.match((await load({ ...STATUS, check_stuck: stuck(72) })).card.line, / for 3 days, /);
  assert.match((await load({ ...STATUS, check_stuck: { since: null } })).card.line, /is doing, so updates wait$/);
});

test('it also replaces “Updates when Wizard finishes”', async () => {
  const { card } = await load({ ...STATUS, when_idle: { target: '0.3.1050' }, check_stuck: stuck(3) }, { WosUpdateFlow: {} });
  assert.match(card.line, /so updates wait$/);
  assert.equal(card.action, 'waitopts');
});

test('a running or failed update, and an App Manager without it, keep today’s text', async () => {
  assert.match((await load({ ...STATUS, installing: true, check_stuck: stuck(3) })).card.line, /^Takes 10–20 minutes/);
  for (const check_stuck of [null, undefined]) assert.equal((await load({ ...STATUS, check_stuck })).card.line, 'Installs tonight when it’s quiet');
});
