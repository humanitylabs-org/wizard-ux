// About & updates in rows (wizard-ux issue 3252, switch wizard/about-updates-rows): runs the real core/os-updates.js over a
// stand-in App Manager and compares what the rows offer with the one long page (the switch off) in every update state:
// the same buttons, sent to the same act(), with only an update that installs by itself keeping its button under
// Details. The browser proof with both shells is tests/qa-about-updates-rows.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };
const SYSTEM = { aboutTabbed: true, aboutTab: 'system' }, APPS = { aboutTabbed: true, aboutTab: 'apps' };
const NIGHT = { from: 2, to: 6, zone: 'UTC', zone_source: 'owner', quiet_minutes: 45, tonight: false, skip: null };
const HERMES = { behind: true, can_update: false, running_version: 'v0.23.3', move_to: { tag: 'v0.23.6', commit: 'a6d60eda2aa6ffff' } };
const BASE = { mode: 'auto', chosen: true, installed: '0.3.1', latest: '0.3.2', update_available: true, unpinned: false, checked: true, installing: false, channel: 'latest', night: NIGHT };

async function load({ status = BASE, code = 200, mac = null, web = null, flow = null } = {}) {
  const registered = [], posts = [];
  const fetch = async (url, o = {}) => {
    if (o.method === 'POST') posts.push(JSON.parse(o.body));
    return /_updates$/.test(url) ? { ok: code === 200, status: code, json: async () => (code === 200 ? status : { error: 'busy' }) } : { ok: false, status: 404, json: async () => ({}) };
  };
  const window = { WosSettings: { register: f => registered.push(f), refresh() {} }, addEventListener() {},
    ...(web ? { WizWebUpdate: web } : {}), ...(flow ? { WosUpdateFlow: flow } : {}),
    ...(mac ? { WizCore: { bridge: { native: () => 'mac', call: async () => mac } } } : {}) };
  const document = { currentScript: { src: 'https://box.test/wizard-os-home/core/os-updates.js' }, hidden: false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  new Function('window', 'document', 'fetch', 'location', 'setInterval', src)(window, document, fetch, { href: 'https://box.test/wizard-os-home/' }, () => ({ unref() {} }));
  await tick();
  const macF = registered.find(f => f.id === 'mac-app-updates'); if (macF) { macF.available(); await tick(); }
  return { U: window.WosUpdates, posts, macF };
}
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// Details hold everything between <details> and </details>, except the row's own summary line.
const insight = h => h.replace(/<div class="osr-body">.*?<\/div><\/details>|<div class="osr-body">.*<\/div><\/div><\/details>/gs, '</details>');
const buttons = h => [...h.matchAll(/<button[^>]*?data-(?:osu|mau)="([^"]+)"([^>]*)>/g)].filter(m => !/ disabled/.test(m[2]) && !/^app-/.test(m[1])).map(m => m[1]).sort();

const STATES = {
  'automatic, scheduled': [{}, 'WizardOS 0.3.2 installs tonight', { folded: 'apply' }],
  'automatic, For everyone': [{ channel: 'stable' }, 'WizardOS 0.3.2 installs tonight', { folded: 'apply' }],
  'automatic, hourly tester timer': [{ night: undefined, auto_installs: 'soon' }, 'WizardOS 0.3.2 installs soon', { folded: 'apply' }],
  'automatic, version unknown': [{ latest: null }, 'WizardOS update installs tonight', { folded: 'apply' }],
  'always automatic': [{ always_auto: true, night: undefined }, 'WizardOS 0.3.2 installs tonight', { folded: 'apply' }],
  'ask me': [{ mode: 'ask' }, 'WizardOS 0.3.2 is ready'],
  'ask me, older App Manager': [{ mode: 'ask', night: undefined }, 'WizardOS 0.3.2 is ready'],
  'ask me, Tonight chosen': [{ mode: 'ask', night: { ...NIGHT, tonight: true } }, 'WizardOS 0.3.2 installs tonight', { folded: 'apply' }],
  'ask me, skipped': [{ mode: 'ask', night: { ...NIGHT, skip: '0.3.2' } }, 'WizardOS 0.3.2 skipped'],
  off: [{ mode: 'off' }, 'WizardOS 0.3.2 is available'],
  'off, an old Tonight': [{ mode: 'off', night: { ...NIGHT, tonight: true } }, 'WizardOS 0.3.2 is available'],
  installing: [{ installing: true }, 'Updating WizardOS…'],
  draining: [{ installing: true, draining: true }, 'Updating WizardOS…'],
  interrupted: [{ interrupted: true }, 'WizardOS update didn’t finish'],
  'up to date': [{ update_available: false }, 'WizardOS is up to date'],
  'could not check': [{ update_available: false, checked: false }, 'Couldn’t check for updates'],
  'not on a release': [{ unpinned: true }, 'WizardOS'],
  'hermes, by hand': [{ hermes: HERMES }, 'Hermes is behind the tested version', { folded: 'apply' }],
  'hermes, Update': [{ hermes: { ...HERMES, can_update: true } }, 'Hermes is behind the tested version', { folded: 'apply' }],
};
for (const [name, [extra, title, { folded = '' } = {}]] of Object.entries(STATES)) test(`rows, ${name}: the same buttons as the long page`, async () => {
  const { U, posts } = await load({ status: { ...BASE, ...extra } });
  const old = U.html(), rows = U.html(SYSTEM);
  assert.deepEqual(buttons(rows), buttons(old), 'every button is there, and no other');
  assert.deepEqual(buttons(insight(rows)), buttons(old).filter(b => b !== folded), folded ? 'only the scheduled update keeps its button under Details' : 'no button hides under Details');
  assert.ok(text(insight(rows)).includes(title), text(rows)); assert.ok(text(insight(rows)).includes('0.3.1 installed'));
  for (const s of rows.match(/<summary.*?<\/summary>/gs) || []) assert.doesNotMatch(s, /data-osu="|data-mau="|<button/, 'a row that opens is never a button that acts');
  assert.deepEqual(posts, []);
});

test('failures and progress are in sight, the exact Hermes build only under Details', async () => {
  const seen = async extra => text(insight((await load({ status: { ...BASE, ...extra } })).U.html(SYSTEM)));
  assert.match(await seen({ interrupted: true }), /Tries again tonight/);
  assert.match(await seen({ installing: true }), /Takes 10–20 minutes/);
  assert.match(await seen({ installing: true, draining: true }), /Waiting for your agent to finish what it is doing/);
  assert.match(await seen({ hermes: { ...HERMES, can_update: true, receipt: { state: 'rolled_back' } } }), /The last update didn’t finish Try again/);
  assert.match(await seen({ hermes: { ...HERMES, updating: true } }), /Updating Hermes….*your agent reconnects by itself/);
  const { U } = await load({ status: { ...BASE, hermes: HERMES } });
  assert.match(text(insight(U.html(SYSTEM))), /v0\.23\.3 installed v0\.23\.6 tested/);
  assert.doesNotMatch(insight(U.html(SYSTEM)), /a6d60eda2aa6/); assert.match(U.html(SYSTEM), /exactly v0\.23\.6 \(a6d60eda2aa6\)/);
});

test('Schedule says the real hours, quiet time and mode', async () => {
  const schedule = async extra => text((await load({ status: { ...BASE, ...extra } })).U.html(SYSTEM)).match(/Schedule (.*?)(?: Release channel|$)/)?.[1];
  assert.equal(await schedule({}), '2–6 a.m. after 45 minutes of inactivity');
  assert.equal(await schedule({ mode: 'off' }), 'Never checks or asks');
  assert.equal(await schedule({ mode: 'ask' }), 'Only when you say so');
  assert.equal(await schedule({ mode: 'ask', night: { ...NIGHT, tonight: true } }), 'Tonight, 2–6 a.m.');
  assert.equal(await schedule({ night: undefined }), 'Overnight, never during a chat');
  assert.equal(await schedule({ night: undefined, auto_installs: 'soon' }), 'Soon after release, never during a chat');
  assert.equal(await schedule({ by_host: true }), '2–6 a.m. when you’re not using your Mac');
});

test('an unreachable App Manager: the failure and Try again in sight, no choices that would do nothing', async () => {
  const { U } = await load({ code: 500 });
  const h = U.html(SYSTEM);
  assert.match(text(h), /Could not check server updates Reason: busy\./); assert.deepEqual(buttons(h), ['retry']); assert.doesNotMatch(h, /radiogroup/);
});

test('a new interface waiting keeps its own Update row beside the WizardOS row', async () => {
  const { U } = await load({ web: { pending: true, reloadStatus: () => ({ reason: 'Waits for your recording' }), rescueHtml: () => '<button data-osu="rescue-open">Open</button>' } });
  const h = insight(U.html(SYSTEM));
  assert.deepEqual(buttons(h).filter(b => /re/.test(b)), ['reload', 'rescue-open']);
  assert.match(text(h), /Wizard update ready Waits for your recording Update Open WizardOS 0\.3\.2 installs tonight/);
  assert.match(U.html(), /data-osu-card="reload"/); assert.doesNotMatch(U.html(), /Update available/, 'the long page still shows one card');
});

test('apps are on the Apps tab only, and on the long page as before', async () => {
  const { U } = await load();
  assert.doesNotMatch(U.html(SYSTEM), /data-osu-apps/); assert.match(U.html(APPS), /data-osu-apps/); assert.doesNotMatch(U.html(APPS), /data-osu-auto/); assert.match(U.html(), /data-osu-apps/);
});

test('Wizard for Mac: its own row, with the same button in every phase', async () => {
  const flow = { card: () => ({ state: 'behind', title: 'WizardOS update ready', line: '0.3.2 · installs tonight', action: 'apply', label: 'Update now', disabled: false }) };
  for (const [phase, extra] of [['current', {}], ['downloading', { progress: 0.4 }], ['ready', {}], ['manual', { manual: { url: 'https://www.aiwizards.com/downloads' } }], ['failed', { error: 'No space' }]]) {
    const { U, macF } = await load({ status: { ...BASE, by_host: true }, flow, mac: { schema: 1, installed: { version: '0.8.1', build: '312' }, latest: { version: '0.8.2' }, phase, ...extra } });
    const old = macF.html({}), row = macF.html(SYSTEM);
    assert.deepEqual(buttons(insight(row)), buttons(old), phase); assert.match(text(row), /0\.8\.1 \(312\)/, phase);
    assert.match(text(insight(U.html(SYSTEM))), /WizardOS 0\.3\.2 installs tonight 0\.3\.1 installed/);
    assert.deepEqual(buttons(U.html(SYSTEM)), buttons(U.html()));
  }
});
