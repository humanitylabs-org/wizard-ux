// Phone media player for Music and Podcasts (wizard-ux issue 1661, on for everyone: switch wizard/lock-screen-player removed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const SWITCH = 'wizard/lock-screen-player';
const origin = 'https://wizard.example';
const APPS = {
  'wizard-music': { url: '/wizard-music/', provides: ['background-audio'] },
  'wizard-podcasts': { url: '/wizard-podcasts/', provides: ['background-audio'] },
  'wizard-notes': { url: '/wizard-notes/', provides: ['background-audio'] },
};

function shell() {
  const sent = [], frames = [], listeners = {};
  const root = { dataset: { tweaks: 'wizard/feature-counts-privacy' } };
  const c = { location: { origin, href: origin + '/wizard-os-home/' }, URL, console,
    document: { documentElement: root, querySelectorAll: () => frames },
    setTimeout: () => 1, clearTimeout: () => {}, addEventListener: (name, fn) => { listeners[name] = fn; },
    wizardAudioPort: { postMessage: raw => sent.push(JSON.parse(raw)) } };
  c.window = c; vm.createContext(c);
  vm.runInContext(read('web/core/background-audio-legacy.js'), c);
  vm.runInContext(read('web/core/background-audio.js'), c);
  c.WizBackgroundAudio.init(() => APPS, () => true);
  const frame = id => {
    const win = { location: { href: origin + '/' + id + '/' }, document: { documentElement: {} }, postMessage: () => {} };
    frames.push({ contentWindow: win, isConnected: true, hasAttribute: () => false, getAttribute: () => '/' + id + '/' });
    return win;
  };
  return { c, sent, root, frame, listeners };
}

test('Music and Podcasts each reach the player under their own id, with no switch on', () => {
  const f = shell();
  for (const id of ['wizard-music', 'wizard-podcasts']) {
    const win = f.frame(id);
    assert.equal(f.c.WizBackgroundAudio.frameOk(win, origin), true, id);
    f.c.WizBackgroundAudio.request(win, 'load', { sessionId: 's', queue: [], skip: { back: 15, forward: 30 } }).catch(() => {});
    const m = f.sent.at(-1);
    assert.equal(m.appId, id); assert.equal(m.method, 'load');
    assert.deepEqual({ ...m.skip }, { back: 15, forward: 30 }, 'the skip ask travels to the player unchanged');
  }
});

test('no other app gets the player, even with provides background-audio', async () => {
  const f = shell();
  const win = f.frame('wizard-notes');
  assert.equal(f.c.WizBackgroundAudio.frameOk(win, origin), false);
  await assert.rejects(f.c.WizBackgroundAudio.request(win, 'play'), /refused/);
  assert.equal(f.sent.length, 0);
  assert.equal(f.c.WizBackgroundAudio.canAttach(win), false);
});

test('Podcasts keeps its own id for its whole session (pause and stop after load)', () => {
  const f = shell();
  const win = f.frame('wizard-podcasts');
  for (const method of ['load', 'pause', 'state', 'stop']) {
    f.c.WizBackgroundAudio.request(win, method, { sessionId: 's' }).catch(() => {});
    assert.deepEqual([f.sent.at(-1).method, f.sent.at(-1).appId], [method, 'wizard-podcasts']);
  }
});

test('the switch is gone: not in the catalog, and nothing else to turn on', () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  const ids = JSON.stringify(catalog);
  assert.ok(!ids.includes(SWITCH));
});

// Not run here (wizard-ux issue 1674): this pinned Java/Swift source text and no JDK runs it in this suite. Android lock-screen player wiring: the admitted apps and the open path run in the JVM suite (AudioPolicyTest).
