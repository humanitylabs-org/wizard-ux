// humanitylabs-org/wizard-os#799: Settings › Privacy › Installed app files, behind wizard/app-files-lock (off by
// default). Runs the real web/core/privacy.js against a fake box whose Agent Service answers /wizard/v1/setup the way
// wizard-agent-service server/phone-setup.mjs does: `launch_mode: 'alongside'` only on a Wizard installed next to an
// existing Hermes (its agent runs on the computer as the owner), nothing on a fresh Wizard (agent in its own container).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../web/core/privacy.js', import.meta.url), 'utf8');
const catalog = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../web/tweaks/wizard/app-files-lock/manifest.json', import.meta.url), 'utf8'));

function shell({ tweaks = '', setup = {}, status = 200, answer = null } = {}) {
  const features = [], fetched = [];
  let refreshes = 0;
  const root = { dataset: { tweaks } };
  const window = { WosSettings: { register: f => features.push(f), refresh() { refreshes++; } } };
  const document = { documentElement: root, addEventListener() {}, createElement: () => ({ dataset: {}, classList: { add() {} } }), body: { appendChild() {} } };
  const fetch = async url => {
    fetched.push(String(url));
    if (String(url) === '/wizard/v1/setup') {
      const [st, body] = answer ? answer(fetched.filter(u => u === '/wizard/v1/setup').length) : [status, setup];
      return { ok: st < 400, status: st, json: async () => body };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'not_found' }) };
  };
  const ctx = { window, document, fetch, console, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: fn => setTimeout(fn, 0), AbortSignal };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'privacy.js' });
  const feature = features.find(f => f.id === 'app-files-lock');
  // Settings shows a registration only while available() holds (web/core/settings.js `filled`), then calls html().
  const page = () => features.filter(f => f.page === 'privacy' && (!f.available || f.available())).map(f => f.id);
  const draw = async () => { feature.html(); await new Promise(r => setTimeout(r, 5)); return feature.html(); };
  return { root, feature, page, draw, fetched, get refreshes() { return refreshes; } };
}

test('switch off: Settings › Privacy is unchanged and the box is never asked', () => {
  const s = shell();
  assert.ok(s.feature, 'registered once, both shells');
  assert.equal(s.feature.page, 'privacy');
  assert.ok(s.page().includes('private-mode'));
  assert.ok(!s.page().includes('app-files-lock'));
  assert.deepEqual(s.fetched, []);
  // The switch the line hangs on is listed, off by default and linked to its issue.
  assert.ok(catalog.tweaks.includes('wizard/app-files-lock'));
  assert.ok(!JSON.stringify(catalog.defaults || {}).includes('wizard/app-files-lock'));
  assert.deepEqual(manifest.issues, ['humanitylabs-org/wizard-os#799']);
  assert.equal(manifest.reason, 'experimental');
});

test('fresh Wizard (agent in its own container): Locked', async () => {
  const s = shell({ tweaks: 'wizard/unified-inbox wizard/app-files-lock', setup: { first_run: false } });
  assert.ok(s.page().includes('app-files-lock'));
  const html = await s.draw();
  assert.match(html, /<h4>Installed app files<\/h4>/);
  assert.match(html, /data-app-files-lock="locked"/);
  assert.match(html, /<b>Locked<\/b>/);
  assert.match(html, /own container and can only read your apps’ files and skills/);
  assert.ok(s.fetched.includes('/wizard/v1/setup'));
  assert.ok(s.refreshes > 0, 'Settings repaints once the answer is in');
});

test('Wizard installed alongside a Hermes on the computer: Not locked, with why', async () => {
  const s = shell({ tweaks: 'wizard/app-files-lock', setup: { launch_mode: 'alongside' } });
  const html = await s.draw();
  assert.match(html, /data-app-files-lock="open"/);
  assert.match(html, /<b>Not locked<\/b>/);
  assert.match(html, /runs directly on this computer as you/);
});

test('a box that cannot answer says so instead of claiming Locked', async () => {
  const s = shell({ tweaks: 'wizard/app-files-lock', status: 503, setup: { error: 'down' } });
  const html = await s.draw();
  assert.match(html, /data-app-files-lock="unknown"/);
  assert.doesNotMatch(html, /<b>Locked<\/b>/);
});

test('turning the switch on later shows it without a reload; off hides it again', () => {
  const s = shell();
  assert.ok(!s.page().includes('app-files-lock'));
  s.root.dataset.tweaks = 'wizard/app-files-lock';
  assert.ok(s.page().includes('app-files-lock'));
  s.root.dataset.tweaks = '';
  assert.ok(!s.page().includes('app-files-lock'));
});

test('no answer at first (a box still starting): the open page asks again by itself and then shows the state', async () => {
  const s = shell({ tweaks: 'wizard/app-files-lock', answer: n => (n === 1 ? [502, { error: 'service' }] : [200, { launch_mode: 'alongside' }]) });
  const first = await s.draw();
  assert.match(first, /data-app-files-lock="unknown"/);
  // privacy.js repaints after about 3 s; Settings then draws the line again, which asks the box again.
  await new Promise(r => setTimeout(r, 3300));
  const again = await s.draw();
  assert.match(again, /data-app-files-lock="open"/);
  assert.equal(s.fetched.filter(u => u === '/wizard/v1/setup').length, 2);
});
