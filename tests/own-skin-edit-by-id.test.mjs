// Personal skin editing by id (wizard-ux issue 3183, switch wizard/compact-settings): WosMySkin.update takes an explicit
// id and a name, sends only PATCH /wizard/v1/skins/<id> (the box keeps the folder's files and the worn skin), and never
// wears an inactive skin; every skin write carries its own Idempotency-Key, so delete, Undo, delete again reaches the box
// through the shell's write guard. The Settings side: the Edit sheet writes nothing on open or Cancel and saves only what
// changed, by id.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { withSettingsParts } from './fixtures/settings-parts.mjs';
const source = readFileSync(new URL('../web/core/my-skin.js', import.meta.url), 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
function box(older = false) {
  const data = { active: 'day', skins: [{ id: 'day', name: 'Day', base: 'nebula', tweaks: {} }, { id: 'night', name: 'Night', base: 'nebula', tweaks: {} }] }, calls = [];
  const reply = (value, status = 200, type = 'application/json') => ({ ok: status === 200, status, headers: { get: () => type }, json: async () => copy(value), text: async () => value });
  const fetch = async (url, init = {}) => {
    const method = init.method || 'GET', input = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, input, init });
    if (!url.startsWith('/wizard/v1/skins')) return reply('', 200, 'text/css');
    if (older) return reply({}, 405);
    const path = url.slice('/wizard/v1/skins'.length), id = decodeURIComponent(path.slice(1));
    if (!path) return reply(data);
    if (method === 'PATCH') { Object.assign(data.skins.find(s => s.id === id), input); return reply(data); }
    if (method === 'DELETE') { data.skins = data.skins.filter(s => s.id !== id); return reply({ trash: 't-' + id, list: data }); }
    throw new Error(method + ' ' + path);
  };
  return { data, calls, fetch };
}
async function boot(server) {
  const store = new Map(), sets = [];
  const ctx = { fetch: server.fetch, crypto: webcrypto, Event, URLSearchParams, location: { search: '' },
    localStorage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    addEventListener() {}, dispatchEvent() {},
    WosSkin: { current: 'nebula', list: [{ id: 'nebula' }, { id: 'obsidian-light' }], set(id) { sets.push(id); this.current = id; } } };
  ctx.window = ctx; vm.runInNewContext(source, ctx); await ctx.WosMySkin.refresh();
  return { M: ctx.WosMySkin, ctx, sets };
}
test('box: Edit saves an inactive skin by id, never wears it, and keeps the worn one', async () => {
  const server = box(), { M, ctx, sets } = await boot(server);
  assert.equal(M.active.id, 'day');
  await M.update({ id: 'night', name: 'Late night', base: 'obsidian-light' });
  const patch = server.calls.filter(c => c.method === 'PATCH');
  assert.equal(patch.length, 1); assert.equal(patch[0].url, '/wizard/v1/skins/night');
  assert.deepEqual(patch[0].input, { name: 'Late night', base: 'obsidian-light' }, 'only the changed values, no id in the body');
  assert.equal(M.active.id, 'day', 'the worn skin stays worn'); assert.equal(ctx.WosSkin.current, 'nebula'); assert.deepEqual(sets, []);
  assert.equal(M.recipes.find(s => s.id === 'night').name, 'Late night');
  await assert.rejects(M.update({ id: 'night', name: 'day' }), /already have a skin with that name/);
  await assert.rejects(M.update({ id: 'night', name: '  ' }), /Give your skin a name/);
  assert.equal(server.calls.filter(c => c.method === 'PATCH').length, 1, 'a refused name sends nothing');
});
test('every skin write is its own owner action (a fresh Idempotency-Key)', async () => {
  const server = box(), { M } = await boot(server);
  await M.update({ id: 'night', name: 'A' }); await M.update({ id: 'night', name: 'B' });
  const keys = server.calls.filter(c => c.method !== 'GET').map(c => c.init.headers['Idempotency-Key']);
  assert.equal(keys.length, 2); assert.ok(keys.every(Boolean)); assert.notEqual(keys[0], keys[1]);
});
test('older box (on this device): editing an inactive skin by id renames it without wearing it', async () => {
  const server = box(true), { M, sets } = await boot(server);
  M.create({ name: 'Worn', base: 'nebula' }); M.create({ name: 'Other', base: 'nebula' });
  const other = M.recipes.find(s => s.name === 'Other'), worn = M.recipes.find(s => s.name === 'Worn');
  await M.wear(worn.id); sets.length = 0;
  await M.update({ id: other.id, name: 'Other two', base: 'obsidian-light' });
  assert.equal(M.active.id, worn.id); assert.deepEqual(sets, []);
  assert.deepEqual([M.recipes.find(s => s.id === other.id).name, M.recipes.find(s => s.id === other.id).base], ['Other two', 'obsidian-light']);
  await M.update({ id: worn.id, base: 'obsidian-light' });
  assert.deepEqual(sets, ['obsidian-light'], 'the worn skin changes colour on screen');
});
test('Settings Edit sheet: open and Cancel write nothing; Save sends only what changed, by id', async () => {
  const updates = [], skins = [{ id: 'day', name: 'Day', base: 'nebula' }, { id: 'night', name: 'Night', base: 'nebula' }];
  const c = { window: null, document: { documentElement: { dataset: { tweaks: 'wizard/compact-settings' } } }, navigator: { userAgent: 'Fixture' }, location: { host: 'fixture' }, localStorage: { getItem: () => null }, addEventListener() {}, setTimeout, CSS: { escape: s => s } };
  c.window = c;
  c.WosSkin = { current: 'nebula', list: [{ id: 'nebula', name: 'Nebula' }, { id: 'obsidian-light', name: 'Light' }] };
  c.WosMySkin = { on() {}, recipes: skins, active: skins[0], update: v => { updates.push(v); return Promise.resolve(); } };
  const src = withSettingsParts(readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8')).replace('window.WosSettings = {', 'window.__features = features; window.WosSettings = {');
  vm.runInNewContext(src, c);
  const look = c.__features.get('look');
  const ctx = { lookTabbed: true, lookTab: 'skins', root: { querySelector: () => null }, render() { this.html = look.html(this); }, toast() {} };
  const tap = sel => look.act(ctx, { closest: s => s === sel ? { dataset: { ownskinEdit: 'night', ownskinDelete: 'night' } } : null });
  ctx.render();
  assert.match(ctx.html, /data-ownskin-row="night"/); assert.match(ctx.html, /class="cs-edit" data-ownskin-edit="night"/);
  assert.doesNotMatch(ctx.html, /class="skp"[^>]*>[^]*data-ownskin-edit/, 'built-ins carry no Edit');
  tap('[data-ownskin-edit]');
  assert.equal(ctx.skinEdit.id, 'night'); assert.match(ctx.html, /data-skin-edit-name[^>]*value="Night"/);
  tap('[data-skin-edit-cancel]'); assert.equal(ctx.skinEdit, null);
  tap('[data-ownskin-edit]'); tap('[data-skin-edit-save]'); assert.equal(ctx.skinEdit, null, 'nothing changed: Save just closes');
  assert.deepEqual(updates, [], 'open, Cancel and an unchanged Save write nothing');
  tap('[data-ownskin-edit]'); ctx.skinEdit.name = ' Late '; tap('[data-skin-edit-save]');
  assert.deepEqual(copy(updates), [{ id: 'night', name: 'Late' }]);
  // Delete from the sheet asks the same name-specific confirmation as the right-click menu.
  for (const from of ['[data-skin-edit-delete]', '[data-ownskin-delete]']) {
    ctx.skinRemove = null; ctx.skinEdit = null; await Promise.resolve();
    if (from === '[data-skin-edit-delete]') tap('[data-ownskin-edit]');
    tap(from); assert.equal(ctx.skinRemove?.id, 'night'); assert.match(ctx.html, /Remove Night\?/);
  }
});
