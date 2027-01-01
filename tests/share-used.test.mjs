// owner-correction: humanitylabs-org/wizard-ux#3440 · 2027-01-01 · "it opens a third menu option so probably we should just skip that second one as it's useless and also have it recommend the people who I actually forward messages to frequently"
// One searchable picker with every Messenger chat; the People row and the picker start with the people the owner
// really shares to, counted on the box. Runs the real share-sheet.js against a fake box (Pages file API + Messenger).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src = readFileSync(new URL('../web/core/share-sheet.js', import.meta.url), 'utf8');
const PAGES = '/wizard/v1/pages/wizard-share/', DAY = 864e5, NOW = Date.now();
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const GROUPS = Array.from({ length: 12 }, (_, i) => ({ id: 'g' + i, name: 'Busy group ' + i, detail: 'Group', lastActivity: NOW - i }));
const DIRECTORY = { people: [['wz-miguel', 'Miguel', 'messenger'], ['tg-ben', 'Ben', 'telegram'], ['wa-zoe', 'Zoë', 'whatsapp']].map(([id, display_name, network]) => ({ id, display_name, identities: [{ network }] })),
  groups: GROUPS.map(g => ({ id: g.id, display_name: g.name, identities: [{ network: 'telegram' }] })) };
function fakeBox() {
  const box = { files: {}, n: 0, away: false, directory: () => reply(200, { ok: true, result: DIRECTORY }), session: () => reply(401, {}), asked: [] };
  box.fetch = async (url, o = {}) => {
    if (box.away) throw new Error('offline');
    if (url === '/messenger/api/unified/directory') { box.asked.push('directory'); return box.directory(); }
    if (url === '/messenger/api/view/session') { box.asked.push('session'); return box.session(); }
    if (url === '/messenger/api/agent-send') { const b = JSON.parse(o.body); return reply(200, b.preview ? { state: 'preview', text: b.text } : { state: 'sent' }); }
    if (!url.startsWith(PAGES)) return reply(404, {});
    const f = box.files[url.slice(PAGES.length)];
    if (!o.method) return f ? reply(200, f) : reply(404, { error: 'file_not_found' });
    const { text, version } = JSON.parse(o.body);
    if ((version ?? null) !== (f?.version ?? null)) return reply(409, { current: { text: f?.text || '', version: f?.version ?? null, exists: !!f } });
    box.files[url.slice(PAGES.length)] = { text, version: 'v' + (++box.n) }; return reply(200, { version: 'v' + box.n });
  };
  box.used = () => JSON.parse(box.files['used.json']?.text || '{"used":{}}').used;
  return box;
}
function device(box, { used = null, targets = GROUPS, ls = store({ 'wos.share.receivers.v1': JSON.stringify({ messenger: { accepts: ['text', 'url', 'image', 'file'], targets } }), ...(used ? { 'wos.share.used.v1': JSON.stringify(used) } : {}) }) } = {}) {
  const els = [], opened = [];
  const mk = () => {
    const el = { style: {}, dataset: {}, innerHTML: '', on: {}, parts: {}, classList: { add() {}, remove() {} }, setAttribute() {}, remove() {}, focus() {},
      addEventListener: (n, f) => { el.on[n] = f; }, querySelector: s => (/^\[data-shsn-(find|list|text|send)\]$/.test(s) ? el.parts[s] ??= mk() : null) };
    return el;
  };
  const window = { WizCore: { apps: () => ({ APP: { messenger: { kind: 'wizard', name: 'Messenger', url: '/messenger/' } } }) }, WizConfig: { owner: () => 'James' },
    WizOpenApp: id => { opened.push(id); return true; }, dispatchEvent() {}, fetch: box.fetch, WizAppServices: { claimShare: o => { window.ops = o; return true; } } };
  vm.runInNewContext(src, { window, localStorage: ls, location: { href: 'https://box.test/wizard-os-home/', origin: 'https://box.test' }, URL, File, Blob, console, innerHeight: 900, CustomEvent: class {},
    document: { body: { appendChild: e => els.push(e) }, documentElement: { dataset: {} }, createElement: mk }, requestAnimationFrame: f => f(), setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)), clearTimeout });
  const S = window.WosShareSheet, tap = (attr, dataset = {}) => els.at(-1).on.click({ detail: 0, isTrusted: true, target: { closest: s => (s === '.shs-b' ? {} : s === attr ? { dataset, disabled: false } : null) } });
  const list = () => [...els.at(-1).parts['[data-shsn-list]'].innerHTML.matchAll(/class="shsn-nm">([^<]*)</g)].map(m => m[1]);
  return { S, ls, opened, els, tap, list, window, people: () => [...S._people('text')],
    pick: async (text = 'From Archimedes:\n\nLunch at 1') => { const r = S.show({ text }, () => 'unsupported'); tap('[data-shs-app]', { shsApp: 'messenger' }); await settle(); return r; },
    more: () => els.at(-1).parts['[data-shsn-list]'].innerHTML,
    search: v => { const f = els.at(-1).parts['[data-shsn-find]']; f.value = v; f.on.input(); } };
}
const settle = (ms = 60) => new Promise(r => setTimeout(r, ms));
const times = (...days) => days.map(d => NOW - d * DAY);

test('who he shares to often and lately comes before busy groups, also when Messenger did not publish them', () => {
  const d = device(fakeBox(), { used: { 'messenger|tg-ben': { name: 'Ben', at: times(40, 41, 42) }, 'messenger|wz-miguel': { name: 'Miguel', detail: 'Messenger', at: times(1, 2, 3) }, 'messenger|wa-zoe': { name: 'Zoë', at: times(1) }, 'messenger|old': { name: 'Old', at: times(70) } } });
  assert.deepEqual(d.people().slice(0, 5), ['wz-miguel', 'wa-zoe', 'tg-ben', 'g0', 'g1']);
  assert.ok(!d.people().includes('old'), 'a share older than 60 days no longer counts');
});

test('Messenger\'s own forward times count too, and are not added to the shell\'s', () => {
  const targets = [...GROUPS, { id: 'tg-ben', name: 'Ben', used: times(1, 2) }, { id: 'wz-miguel', name: 'Miguel', used: times(1, 2, 3) }];
  assert.deepEqual(device(fakeBox(), { targets }).people().slice(0, 3), ['wz-miguel', 'tg-ben', 'g0']);
  assert.deepEqual(device(fakeBox(), { targets, used: { 'messenger|tg-ben': { name: 'Ben', at: times(1, 2) } } }).people().slice(0, 2), ['wz-miguel', 'tg-ben'], 'a share both saw counts once');
});

test('a forward count on a directory row is suggested too, also when that chat was never published', async () => {
  const box = fakeBox(); box.directory = () => reply(200, { ok: true, result: { ...DIRECTORY, people: DIRECTORY.people.map(p => (p.id === 'wa-zoe' ? { ...p, used: times(1, 2, 3, 4) } : p)) } });
  const d = device(box, { used: { 'messenger|tg-ben': { name: 'Ben', at: times(1) } } }); void d.pick(); await settle();
  assert.deepEqual(d.list().slice(0, 3), ['Zoë', 'Ben', 'Busy group 0']); assert.equal(new Set(d.list()).size, 15);
  assert.equal(d.people()[0], 'wa-zoe');
});

test('a tap means the person who was drawn, however the ranking moves while the sheet is open', async () => {
  for (const [text, opens] of [['From Archimedes:\n\nLunch at 1', 'sheet'], ['', 'messenger']]) {
    const used = Object.fromEntries(['Ana', 'Ben', 'Cy', 'Dee', 'Eva', 'Flo', 'Gus', 'Hal', 'Ida'].map(n => ['messenger|u' + n, { name: n, at: times(1, 2) }]));
    const box = fakeBox(); box.files['used.json'] = { text: JSON.stringify({ version: 1, used }), version: 'v1' };
    const d = device(box), r = d.S.show(text ? { text } : { file: new File(['x'], 'x.txt') }, () => 'unsupported');
    assert.ok(d.people().includes('g7')); await settle(); assert.ok(!d.people().includes('g7'), 'the box\'s count arrived: the busy group left the top');
    d.tap('[data-shs-app]', { shsApp: 'messenger', shsTarget: 'g7' }); await settle();
    if (opens === 'sheet') assert.match(d.els.at(-1).innerHTML, /Send to Busy group 7/);
    else { assert.equal(await r, 'shared'); assert.equal(d.window.ops.pending('messenger')[0].target, 'g7'); assert.ok(d.S._state().recent.includes('messenger|g7')); }
  }
});

test('a chat Messenger published stays listed when its directory leaves it out; a Wizard group goes as the agent without a preview', async () => {
  const box = fakeBox(), groups = DIRECTORY.groups.filter(g => g.id !== 'g3').map(g => (g.id === 'g1' ? { ...g, identities: [{ network: 'messenger' }] } : g));
  box.directory = () => reply(200, { ok: true, result: { people: DIRECTORY.people, groups } });
  const d = device(box); void d.pick(); await settle();
  assert.equal(d.list().length, 15); assert.ok(d.list().includes('Busy group 3'));
  const inner = box.fetch, posts = []; d.window.fetch = async (u, o) => (u.endsWith('agent-send') ? (posts.push(JSON.parse(o.body)), reply(400, { state: 'failed', error: 'invalid' })) : inner(u, o));
  d.tap('[data-shsn-pick]', { shsnPick: 'g1' }); await settle();
  assert.match(d.els.at(-1).innerHTML, /data-shsn-pre hidden/, 'no From line on a Wizard group');
  d.tap('[data-shsn-send]'); await settle();
  assert.equal(posts.at(-1).as_agent.name, 'Archimedes'); assert.equal(posts.at(-1).text, 'Lunch at 1');
});

test('two devices sharing at once, and one that was offline, all end up on the box', async () => {
  const box = fakeBox(), one = device(box, { used: { 'messenger|wz-miguel': { name: 'Miguel', at: times(1, 2) } } }), two = device(box, { used: { 'messenger|wz-miguel': { name: 'Miguel', at: times(3) }, 'messenger|tg-ben': { name: 'Ben', at: times(1) } } });
  await settle(150);
  assert.deepEqual(box.used()['messenger|wz-miguel'].at, times(1, 2, 3)); assert.equal(box.used()['messenger|tg-ben'].at.length, 1);
  box.away = true; const late = device(box, { used: { 'messenger|wa-zoe': { name: 'Zoë', at: times(0) } } }); await settle();
  assert.equal(late.people()[0], 'wa-zoe', 'works offline from its own copy');
  box.away = false; device(box, { ls: late.ls }); await settle(150); // the same browser, back online
  assert.deepEqual(Object.keys(box.used()).sort(), ['messenger|tg-ben', 'messenger|wa-zoe', 'messenger|wz-miguel']);
  const fresh = device(box); await settle();
  assert.deepEqual(fresh.people().slice(0, 3), ['wz-miguel', 'wa-zoe', 'tg-ben'], 'a device that never shared agrees');
  void one; void two;
});

test('one picker: every chat, search without accents, the send sheet on a pick, and only a real send counts', async () => {
  const box = fakeBox(), d = device(box); void d.pick(); await settle();
  assert.equal(d.list().length, 15); assert.equal(new Set(d.list()).size, 15); assert.doesNotMatch(d.more(), /Another chat/);
  d.search('zoe'); assert.deepEqual(d.list(), ['Zoë']);
  d.search('nobody'); assert.match(d.more(), /No one matches/);
  d.search('migu'); assert.deepEqual(d.list(), ['Miguel']);
  d.tap('[data-shsn-pick]', { shsnPick: 'wz-miguel' }); await settle();
  assert.match(d.els.at(-1).innerHTML, /Sends as Archimedes · James’s agent/); assert.equal(d.opened.length, 0);
  assert.ok(!d.people().includes('wz-miguel'), 'a pick alone is not a share');
  d.els.at(-1).querySelector('[data-shsn-text]').value = 'Lunch at 1'; d.tap('[data-shsn-send]'); await settle(150);
  assert.equal(d.people()[0], 'wz-miguel'); assert.equal(box.used()['messenger|wz-miguel'].at.length, 1);
});

test('no Messenger session yet: asked for once; locked: open Messenger, nothing pasted, then choose; failed: try again', async () => {
  const box = fakeBox(), ready = box.directory; box.directory = () => reply(401, { code: 'unauthorized' });
  box.session = () => { box.directory = ready; return reply(200, { ok: true }); };
  const a = device(box); void a.pick(); await settle(); assert.equal(a.list().length, 15); assert.deepEqual(box.asked, ['directory', 'session', 'directory']);
  box.directory = () => reply(401, { code: 'unauthorized' }); box.session = () => reply(401, { code: 'session_unlock_required' });
  const b = device(box); void b.pick(); await settle(); assert.equal(b.list().length, 12); assert.match(b.more(), /data-shsn-unlock/);
  b.tap('[data-shsn-unlock]'); assert.deepEqual(b.opened, ['messenger']); assert.equal(b.window.ops.pending('messenger').length, 0);
  box.directory = ready; b.els.at(-1).on.click({ target: { closest: () => ({ dataset: { wsb: 'choose' } }) } }); await settle(); assert.equal(b.list().length, 15);
  box.directory = () => reply(502, {}); const c = device(box); void c.pick(); await settle(); assert.match(c.more(), /data-shsn-retry/); assert.match(c.more(), /data-shsn-unlock/);
  box.directory = ready; c.tap('[data-shsn-retry]'); await settle(); assert.equal(c.list().length, 15);
});
