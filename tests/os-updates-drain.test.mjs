// Settings → About & updates while the update's Hermes restart waits for the agent to finish (Miguel, 30 Nov 2026):
// the App Manager's `draining` + `drain_deadline_at` turn "Updating WizardOS… 10–20 minutes" into "Waiting for your
// agent to finish what it is doing · installs by 14:32 at the latest"; an App Manager without them keeps today's text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

async function load(reply, extra = {}) {
  let body = reply;
  const fetch = async () => ({ ok: true, status: 200, json: async () => (typeof body === 'function' ? body() : body) });
  const window = { WosSettings: { register() {}, refresh() {} }, ...extra };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return { U: window.WosUpdates, set: b => { body = b; } };
}
const STATUS = { mode: 'ask', chosen: true, installed: '0.3.503', latest: '0.3.504', update_available: true, unpinned: false, checked: true, installing: true, waits_for_work: true };
const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); if (d <= Date.now()) d.setDate(d.getDate() + 1); return d; };
// The owner's clock (core/config.js WizConfig.hm) gets the deadline rounded up to the minute.
const clock = { WizConfig: { hm: t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; } } };

test('a restart waiting for the agent says so, with the latest install time in the owner’s clock', async () => {
  const end = at(14, 32).getTime() / 1000 - 20;   // 14:31:40 → never shown earlier than the real deadline
  const { U } = await load({ ...STATUS, draining: true, drain_started_at: end - 1885, drain_deadline_at: end }, clock);
  const c = U.card();
  assert.equal(c.state, 'building');
  assert.equal(c.title, 'Updating WizardOS…');
  assert.equal(c.line, 'Waiting for your agent to finish what it is doing · installs by 14:32 at the latest');
  assert.equal(c.disabled, true);
  assert.match(U.cardHtml(), /<b data-osu-title>Updating WizardOS…<\/b><span>Waiting for your agent to finish what it is doing · installs by 14:32 at the latest<\/span>/);
  assert.doesNotMatch(U.cardHtml(), /10–20 minutes/);
});

test('without the owner clock helper the device’s own clock is used', async () => {
  const end = at(9, 5).getTime() / 1000;
  const { U } = await load({ ...STATUS, draining: true, drain_deadline_at: end });
  const want = new Date(end * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  assert.equal(U.card().line, `Waiting for your agent to finish what it is doing · installs by ${want} at the latest`);
});

test('when the App Manager can’t tell the deadline, no time is made up', async () => {
  for (const drain_deadline_at of [null, undefined, 'soon', Date.now() / 1000 - 5]) {
    const { U } = await load({ ...STATUS, draining: true, drain_deadline_at }, clock);
    assert.equal(U.card().line, 'Waiting for your agent to finish what it is doing', String(drain_deadline_at));
  }
});

test('the restart that waits after the installer finished still shows the card', async () => {
  const end = at(14, 32).getTime() / 1000;
  const { U } = await load({ ...STATUS, installing: false, update_available: false, latest: '0.3.503', draining: true, drain_deadline_at: end }, clock);
  assert.equal(U.card().line, 'Waiting for your agent to finish what it is doing · installs by 14:32 at the latest');
});

test('once the wait ends the card goes back to the normal Updating line', async () => {
  const end = at(14, 32).getTime() / 1000;
  const { U, set } = await load({ ...STATUS, draining: true, drain_deadline_at: end }, clock);
  assert.match(U.card().line, /^Waiting for your agent/);
  set({ ...STATUS, draining: false, drain_started_at: null, drain_deadline_at: null });
  await U.load(true); await tick();
  assert.equal(U.card().line, 'Takes 10–20 minutes · Apps restart; Wizard reconnects by itself');
});

test('an App Manager from before this keeps today’s text', async () => {
  const { U } = await load({ ...STATUS }, clock);
  assert.deepEqual(U.card(), { state: 'building', title: 'Updating WizardOS…', line: 'Takes 10–20 minutes · Apps restart; Wizard reconnects by itself', action: 'apply', label: 'Install', disabled: true });
  const quick = await load({ ...STATUS, quick: true }, clock);
  assert.equal(quick.U.card().line, 'Takes about 2 minutes');
});
