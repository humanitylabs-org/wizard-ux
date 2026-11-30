// ux#2156: while the update's Hermes restart waits for the agent's running turns, Settings › About & updates says
// so and by when at the latest (App Manager `draining` / `drain_deadline_at`), then goes back to its usual line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const STATUS = { mode: 'ask', chosen: true, installed: '0.3.15', latest: '0.3.16', update_available: true, unpinned: false, checked: true, installing: true };

async function load(reply) {
  const window = { WosSettings: { register() {}, refresh() {} } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  const fetch = async (url, opts = {}) => { const body = reply(opts.method || 'GET'); return { ok: true, status: 200, json: async () => body }; };
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  return window.WosUpdates;
}
const local = s => new Date(s * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

test('while the restart waits for the agent, the card says so and when it installs at the latest (local time)', async () => {
  const end = Math.floor(Date.now() / 1000) + 1800;
  const U = await load(() => ({ ...STATUS, draining: true, drain_started_at: end - 1885, drain_deadline_at: end }));
  const c = U.card();
  assert.equal(c.state, 'building');
  assert.equal(c.title, 'Updating WizardOS…');
  assert.equal(c.line, `Waiting for your agent to finish what it is doing · installs by ${local(end)} at the latest`);
  assert.equal(c.disabled, true);
  assert.match(U.cardHtml(), /data-osu-card="building"[^]*<span>Waiting for your agent to finish what it is doing · installs by [^<]+ at the latest<\/span>/);
});

test('the wait shows even once the install step itself has recorded done (installing false, nothing left to install)', async () => {
  const end = Math.floor(Date.now() / 1000) + 600;
  const U = await load(() => ({ ...STATUS, installing: false, installed: '0.3.16', update_available: false, draining: true, drain_started_at: end - 1885, drain_deadline_at: end }));
  assert.equal(U.card().line, `Waiting for your agent to finish what it is doing · installs by ${local(end)} at the latest`);
});

test('when the wait ends the card goes back to the normal Updating line, or to no card once the update is done', async () => {
  let st = { ...STATUS, draining: false, drain_started_at: null, drain_deadline_at: null };
  let U = await load(() => st);
  assert.equal(U.card().line, 'Takes 10–20 minutes · Wizard reconnects by itself');
  const past = Math.floor(Date.now() / 1000) - 5;   // the App Manager still says draining, but the deadline is past
  U = await load(() => ({ ...STATUS, draining: true, drain_started_at: past - 1885, drain_deadline_at: past }));
  assert.equal(U.card().line, 'Takes 10–20 minutes · Wizard reconnects by itself');
  U = await load(() => ({ ...STATUS, installing: false, installed: '0.3.16', update_available: false, draining: false }));
  assert.equal(U.card(), null);
});

test('an older App Manager without the drain fields keeps today’s text', async () => {
  const U = await load(() => ({ ...STATUS }));
  assert.equal(U.card().line, 'Takes 10–20 minutes · Wizard reconnects by itself');
  const bad = await load(() => ({ ...STATUS, draining: true, drain_deadline_at: 'soon' }));
  assert.equal(bad.card().line, 'Takes 10–20 minutes · Wizard reconnects by itself', 'no deadline the box gave: no time is made up');
});

test('the card keeps checking every minute while the restart waits, so it changes back by itself', async () => {
  const end = Math.floor(Date.now() / 1000) + 600;
  let st = { ...STATUS, installing: false, installed: '0.3.16', update_available: false, draining: true, drain_started_at: end - 1885, drain_deadline_at: end };
  let gets = 0;
  const timers = [];
  const window = { WosSettings: { register() {}, refresh() {} } };
  const document = { hidden: false, currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  const fetch = async (url, opts = {}) => { if ((opts.method || 'GET') === 'GET' && /_updates$/.test(url)) gets++; return { ok: true, status: 200, json: async () => st }; };
  new Function('window', 'document', 'fetch', 'location', 'setInterval', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, (f, ms) => { timers.push([f, ms]); return 0; });
  await tick(); await tick();
  const U = window.WosUpdates;
  assert.match(U.card().line, /^Waiting for your agent/);
  const minute = timers.find(([, ms]) => ms === 60e3)[0];
  st = { ...st, draining: false, drain_started_at: null, drain_deadline_at: null };   // the restart is over
  const before = gets;
  minute(); await tick(); await tick();
  assert.equal(gets, before + 1, 'looked again within the minute, not after the 10-minute idle wait');
  assert.equal(U.card(), null, 'the wait line is gone once the box says the wait is over');
});

test('a deadline that passes while the box still says draining repaints Settings back to the normal line', async () => {
  const end = Math.ceil(Date.now() / 1000) + 1;
  const st = { ...STATUS, draining: true, drain_started_at: end - 1885, drain_deadline_at: end };
  let refreshes = 0;
  const window = { WosSettings: { register() {}, refresh: () => refreshes++ } };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' } };
  const fetch = async () => ({ ok: true, status: 200, json: async () => st });
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await tick(); await tick();
  const U = window.WosUpdates;
  assert.match(U.card().line, /^Waiting for your agent/);
  await new Promise(r => setTimeout(r, end * 1000 - Date.now() + 50));
  const before = refreshes;
  await U.load(true);
  assert.equal(U.card().line, 'Takes 10–20 minutes · Wizard reconnects by itself');
  assert.equal(refreshes, before + 1, 'same answer from the box, but the card changed: Settings redraws');
});
