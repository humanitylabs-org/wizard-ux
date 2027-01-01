// An external drive for the photos (wizard-os issue 1949, switch wizard/external-drive): the chat card shows what the App
// Manager says, never what the agent's line says, and nothing is asked while the switch is off.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const DRIVE = '53911693f9c70efe', MADE = 1798718400, KEY = `erase.photos.${DRIVE}.${MADE}`;
const base = (more = {}) => ({ able: true, drives: [{ id: DRIVE, name: 'SanDisk <Extreme>', size: 1e12, formats: ['exFAT'], can_erase: true, can_copy: true, opens_on_mac: true }],
  photos: { installed: true, files: 1204, bytes: 9.1e9 }, job: null, ...more });
const job = (phase, more = {}) => ({ id: 'j', phase, started: MADE + 60, drive: { id: DRIVE, name: 'SanDisk', size: 1e12 }, ...more });

function shell({ on = true, answer = base() } = {}) {
  const asked = [], timers = [], state = { answer, status: 200 };
  const document = { currentScript: { src: 'https://box.test/wizard-os-home/core/x.js' }, documentElement: { dataset: { tweaks: on ? 'wizard/external-drive' : 'a/b' } },
    visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  const ctx = vm.createContext({ document, location: new URL('https://box.test/wizard-os-home/'), URL, Date, Math, Number, JSON, Object, Error, Promise, console, crypto: { randomUUID: () => String(asked.length) },
    setTimeout: (run, ms) => { timers.push({ run, ms }); return timers.length; }, clearTimeout() {}, addEventListener() {}, CSS: { escape: String },
    fetch: async (url, init = {}) => { asked.push({ url, ...init, body: init.body && JSON.parse(init.body) }); return { ok: state.status < 400, status: state.status, json: async () => state.answer }; } });
  ctx.window = ctx;
  for (const f of ['web/core/action-cards.js', 'web/core/external-drive.js']) vm.runInContext(read(f), ctx);
  const html = (key = KEY) => ctx.WosActionCards.html([`external-drive/${key}`]);
  return { ctx, asked, timers, document, state, html, async card(key) { html(key); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); return html(key); },
    tap: (act, key = KEY) => ctx.WosActionCards.tap({ dataset: { act }, closest: () => ({ dataset: { actionCard: `external-drive/${key}` } }) }, () => {}) };
}

test('switched off, the line is an unknown app as before and nothing is asked', async () => {
  const s = shell({ on: false }), html = await s.card();
  assert.match(html, /isn’t installed on this Wizard/); assert.doesNotMatch(html, /xd-review/); assert.deepEqual(s.asked, []);
});

test('the card offers Review with the real drive and the size of the library', async () => {
  const s = shell(), html = await s.card();
  assert.match(html, /Erase and set up this drive/); assert.match(html, /SanDisk &lt;Extreme&gt; · 1 TB · 1,204 photos and videos \(9\.1 GB\)/);
  assert.match(html, /data-act="xd-review"/); assert.match(html, /Nothing happens until you confirm it/);
  assert.equal(s.asked[0].url, 'https://box.test/wizard-os-home/store-install/_external-drive'); assert.equal(s.asked[0].method, undefined);
});

test('a box that can’t, a drive that is gone, refused or busy: no Review', async () => {
  for (const [answer, words] of [
    [base({ able: false, why: 'This account can’t.', drives: [] }), /This account can’t/],
    [base({ drives: [] }), /isn’t plugged into your Wizard/],
    [base({ drives: [{ ...base().drives[0], refused: 'system', why: 'WizardOS runs from this drive.' }] }), /WizardOS runs from this drive/],
    [base({ job: job('copying', { drive: { id: 'f'.repeat(16) } }) }), /still working on another drive/],
  ]) { const html = await shell({ answer }).card(); assert.match(html, words); assert.doesNotMatch(html, /xd-review/); }
});

test('a line that is not ours to read starts nothing', async () => {
  for (const key of ['erase.photos.zz.1', 'format.photos.' + DRIVE + '.1', 'erase']) { const s = shell(), html = await s.card(key); assert.match(html, /can’t be read/); assert.deepEqual(s.asked, []); }
});

test('the card shows the job started from it, with Stop only while that is safe', async () => {
  const at = async (phase, more) => shell({ answer: base({ job: job(phase, more) }) }).card();
  const erasing = await at('erasing'); assert.match(erasing, /Erasing the drive/); assert.match(erasing, /Don’t unplug it now/); assert.doesNotMatch(erasing, /xd-stop/);
  const copying = await at('copying', { files: 1204, files_done: 300, bytes: 100, bytes_done: 25 }); assert.match(copying, /Copying 300 of 1,204 photos and videos/); assert.match(copying, /value="25"/); assert.match(copying, /xd-stop/);
  assert.match(await at('checking', { files: 1204, checked: 602 }), /Reading every copy back, 602 of 1,204.*value="50"/s);
  assert.match(await at('waiting', { message: 'The drive was unplugged.' }), /Waiting for the drive.*The drive was unplugged/s);
  const done = await at('done', { message: 'You can unplug the drive now.' }); assert.match(done, /✓ The drive is ready.*You can unplug/s); assert.doesNotMatch(done, /xd-review|xd-stop/);
  for (const phase of ['failed', 'interrupted', 'stopped']) assert.match(await shell({ answer: base({ drives: [{ ...base().drives[0], can_copy: false }], job: job(phase, { message: 'Why.' }) }) }).card(), /Why\..*Review again/s);
});

test('after a copy that stopped halfway, the same card goes on with the copy and never erases again', async () => {
  const s = shell({ answer: base({ job: job('failed', { message: 'Why.' }) }) }), html = await s.card(); assert.match(html, /Why\..*Copy the rest/s);
  s.tap('xd-review'); await new Promise(r => setImmediate(r));
  assert.deepEqual(s.asked.filter(a => a.method === 'POST').map(a => a.body), [{ op: 'review', drive: DRIVE, action: 'copy', photos: true }]);
});

test('a drive that is still in use after the end is looked at again until it can be unplugged', async () => {
  const s = shell({ answer: base({ job: job('done', { held: true, message: 'Don’t unplug the drive yet.' }) }) }); assert.match(await s.card(), /Don’t unplug the drive yet/); assert.equal(s.timers.length, 1);
});

test('a job from before this card is not this card’s: it offers Review', async () => {
  const html = await shell({ answer: base({ job: job('done', { started: MADE - 600, message: 'Old.' }) }) }).card();
  assert.doesNotMatch(html, /Old\./); assert.match(html, /xd-review/);
});

test('a card drawn again after its chat was closed follows the job again', async () => {
  const s = shell({ answer: base({ job: job('copying', { files: 9, files_done: 1 }) }) }); await s.card();
  assert.equal(s.timers.length, 1); s.timers[0].run(); // the chat is closed: no card on screen, nothing asked, no next turn
  await new Promise(r => setImmediate(r)); assert.equal(s.asked.length, 1); assert.equal(s.timers.length, 1);
  s.html(); assert.equal(s.timers.length, 2, 'reopened within the cache time');
  s.document.querySelector = () => ({}); s.timers[1].run(); await new Promise(r => setImmediate(r)); assert.equal(s.asked.length, 2);
});

test('Stop asks once, through the owner door', async () => {
  const s = shell({ answer: base({ job: job('copying', { files: 2, files_done: 1 }) }) }); await s.card();
  s.tap('xd-stop'); s.tap('xd-stop'); await new Promise(r => setImmediate(r));
  const posts = s.asked.filter(a => a.method === 'POST');
  assert.deepEqual(posts.map(p => p.body), [{ op: 'stop' }]); assert.equal(posts[0].headers['X-Wizard-Store'], '1');
});

test('other apps’ cards are drawn as before with the switch on', async () => {
  const s = shell(); assert.match(s.ctx.WosActionCards.html(['mail/draft-1']), /mail isn’t installed/);
});
