// App cards and widgets on Home (humanitylabs-org/wizard-ux#2219, switch wizard/home-widgets, off by default; it wears
// wizard/settings-home). Runs the real web/core/home-cards.js: app pins share the owner's one ordered pins file with the
// Settings cards (old files keep working, app pins survive saves while the switch is off), and an app's widget list
// (wizard.app-widgets/1) is read safely: a page outside the app's own address is never offered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/home-cards.js', import.meta.url), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));
function cardsModule() {
  const ctx = { console, JSON, Promise, Set, Map, Date, URL, URLSearchParams, setTimeout, clearTimeout, location: { origin: 'https://box.example' }, window: {} };
  ctx.window = ctx; ctx.document = undefined;
  vm.runInNewContext(src, ctx);
  return ctx.WosHomeCards;
}
function pagesBox(text = null) {
  const box = { text, version: text == null ? 0 : 1 };
  const answer = (code, body) => ({ ok: code >= 200 && code < 300, status: code, json: async () => clone(body) });
  box.req = async (url, init = {}) => {
    const cur = box.text == null ? null : String(box.version);
    if ((init.method || 'GET') === 'PUT') {
      const b = JSON.parse(init.body);
      if ((b.version ?? null) !== cur) return answer(409, { error: 'version_conflict', current: { exists: box.text != null, text: box.text, version: cur } });
      box.text = b.text; box.version++; return answer(200, { version: String(box.version) });
    }
    return box.text == null ? answer(404, { error: 'file_not_found' }) : answer(200, { text: box.text, version: cur });
  };
  box.file = () => JSON.parse(box.text);
  return box;
}
const device = box => { const mem = new Map(); return cardsModule().store({ req: box.req, storage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) }, wait: () => 0 }); };

test('pin ids: Settings pages as before, app cards and widgets as app:<app>/<widget>[:size][?options]; anything else is refused', () => {
  const { apply } = cardsModule(), run = (...ops) => clone(ops.reduce(apply, ['ai', 'storage']));
  for (const id of ['app:messenger/card', 'app:messenger/chat?chat=ana', 'app:wizard-calendar/day:tall', 'app:messenger/chat:wide?chat=bo%20x&mode=1'])
    assert.deepEqual(run({ op: 'pin', id }), ['ai', 'storage', id], id);
  for (const id of ['app:Messenger/card', 'app:messenger', 'app:messenger/chat:huge', 'app:messenger/chat?x=<b>', 'app:../x/card', 'https://evil/card', 'app:messenger/chat?' + 'a'.repeat(250)])
    assert.deepEqual(run({ op: 'pin', id }), ['ai', 'storage'], id);
  // a new size takes the old pin's place: pin before it, then unpin it
  assert.deepEqual(run({ op: 'pin', id: 'app:m/chat' }, { op: 'pin', id: 'app:m/chat:tall', before: 'app:m/chat' }, { op: 'unpin', id: 'app:m/chat' }, { op: 'move', id: 'storage', before: '' }), ['ai', 'app:m/chat:tall', 'storage']);
});

test('one ordered pins file: an old file keeps working, app pins move among Settings cards, and survive any save', async () => {
  const box = pagesBox(JSON.stringify({ version: 1, pins: ['ai', 'storage'] }));
  const a = device(box); await a.read(true);
  assert.deepEqual([...a.pins()], ['ai', 'storage'], 'an existing file reads as before');
  a.pin('app:messenger/card'); a.pin('app:messenger/chat?chat=bo'); a.move('app:messenger/card', 'ai'); await a.save();
  assert.deepEqual(box.file().pins, ['app:messenger/card', 'ai', 'storage', 'app:messenger/chat?chat=bo']);
  assert.equal(box.file().version, 1, 'the file stays version 1');
  // a device with the switch off changes only a Settings card: the app pins stay where they are
  const b = device(box); await b.read(true); b.pin('backups'); b.unpin('storage'); await b.save();
  assert.deepEqual(box.file().pins, ['app:messenger/card', 'ai', 'app:messenger/chat?chat=bo', 'backups']);
});

test('widgets (wizard.app-widgets/1): only pages inside the app, known sizes, options with choices; junk dropped', () => {
  const H = cardsModule(), app = { id: 'messenger', url: '/messenger/' };
  const list = clone(H.cleanWidgets(app, { schema: 'wizard.app-widgets/1', widgets: [
    { id: 'chat', name: 'Chat', sizes: ['wide', 'tall', 'huge'], page: '/messenger/widget.html?w=chat', options: [{ id: 'chat', name: 'Chat with', choices: [{ id: 'ana', name: 'Ana' }, { name: 'no id' }] }, { id: 'size', name: 'clashes with Home\'s own' }, { id: 'from', from: 'https://evil.example/list' }] },
    { id: 'today', name: 'Today', page: 'widget.html?w=today' },
    { id: 'card', name: 'Home\'s default card id', page: '/messenger/w.html' },
    { id: 'away', page: '/calendar/steal.html' },
    { id: 'up', page: '/messenger/../calendar/x.html' },
    { id: 'off', page: 'https://evil.example/w.html' },
    { id: 'Bad Id', page: '/messenger/w.html' },
    { id: 'chat', name: 'duplicate', page: '/messenger/dup.html' },
  ] }));
  assert.deepEqual(list, [
    { id: 'chat', name: 'Chat', sizes: ['wide', 'tall'], page: '/messenger/widget.html?w=chat', options: [{ id: 'chat', name: 'Chat with', choices: [{ id: 'ana', name: 'Ana' }], from: '' }, { id: 'from', name: 'from', choices: [], from: '' }] },
    { id: 'today', name: 'Today', sizes: ['small'], page: '/messenger/widget.html?w=today', options: [] },
  ]);
  assert.deepEqual(clone(H.cleanWidgets(app, [{ id: 'a', page: '/messenger/a.html', sizes: ['small'] }])).map(w => w.id), ['a'], 'a bare list reads the same');
  assert.equal(H.cleanWidgets(app, { nope: true }), null, 'not a widget list');
  assert.deepEqual(clone(H.cleanWidgets({ id: 'root', url: '/' }, [{ id: 'a', page: '/a.html' }])), [], 'an app at the site root offers no widget page');
});

test('switch off: no app pin is drawn or offered (Home cards alone, or nothing at all)', () => {
  const H = cardsModule();
  assert.equal(H.appsOn(), false);
  assert.equal(H.appsHtml(), '');
  assert.equal(H.appRows('messenger'), '');
  assert.equal(H.rowAct({ closest: () => ({ dataset: { hcPin: 'app:messenger/card' } }) }), false);
  assert.equal(H.repaint({ querySelector: () => ({}) }, '<div></div>'), false);
});
