// Shell views (Miguel, 1 Nov 2026, "maximum simplicity"; per device type since 4 Nov). The Orb and Apps views went in
// wizard-ux issue 1338: the one view left is AI apps (desktop only), picked in the desktop's Shell view radio beside
// Desks; the phone has no view to pick and wears its stock shell. A device that saved Orb or Apps loads cleanly: the
// phone on its stock shell, the desktop on the standard view. Runs the real web/core/experience.js and
// web/core/settings.js together, per device (the tweak mix in wos.skin-tweaks.v1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import vm from 'node:vm';
import { read, fixture } from './fixtures/tweaks.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { styles } from './fixtures/w5-css.mjs'; // settings.js parts moved out verbatim (issue 1665)

const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const REMOVED = ['miguel/orb-shell', 'miguel/apps-home'];
const KEY = 'wos.skin-tweaks.v1';

function box({ shell = 'desktop', storage = new Map() } = {}) {
  let active = [];
  const loads = [];
  const s = { console, Map, Set, Date, String, URL, Event, AbortSignal, CSS: { escape: String }, setTimeout, clearTimeout, setInterval, clearInterval, JSON,
    document: { activeElement: null, documentElement: { dataset: { shell } }, baseURI: 'https://box.test/wizard-os-home/', addEventListener() {}, querySelector: () => null },
    navigator: { userAgent: 'Desktop' }, location: { host: 'box.test', href: 'https://box.test/wizard-os-home/index.html', origin: 'https://box.test' },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) } };
  s.window = s;
  s.addEventListener = () => {}; s.dispatchEvent = () => {};
  s.WizCore = { refreshApps: async () => {} };
  s.WizChatsHost = { defaultId: () => 'wizard-chats', installed: () => [] };
  s.WosSkin = { current: 'obsidian-light', list: ['obsidian', 'obsidian-light'], families: [], familyOf: () => null };
  s.WosSkinHost = { layouts:[{id:'ai-apps', name:'AI apps', credit:'designed by Miguel'}], personalState: { ready: false }, get tweakState() { return active; }, layout: 'classic', setLayout() {}, setStandardLayout(id) { this.layout=id; }, loadTweaks: async ids => { active = [...ids]; loads.push([...ids]); } };
  s.fetch = async url => {
    const path = String(url.pathname || url).split('/wizard-os-home/')[1] || '';
    if (/^tweaks\/|^core\/(slots|core-features)\.json/.test(path)) return { ok: true, status: 200, json: async () => JSON.parse(read('web/' + path.replace(/\?.*$/, ''))) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  vm.runInNewContext(read('web/core/experience.js'), s);
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true, onChange: () => () => {} } });
  // a tap on a Look row, as the click handler passes it to the Look feature
  const on = (attr, dataset) => view.dispatch({ classList: { contains: () => false }, closest: sel => sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'look' } } : sel === attr ? { dataset } : null });
  const tap = id => on('[data-tweak-toggle]', { tweakToggle: id });
  const views = () => s.WosExperience.state.tweaks.filter(t=>t.on && t.view).map(t=>t.id);
  return { s, root, view, tap, storage, views, active: () => [...new Set([...active, ...s.WosExperience.state.tweaks.filter(t=>t.view && t.on).map(t=>t.id)])], loads, E: s.WosExperience };
}
// the switches as rendered: [id, name, on]
const switches = html => [...html.matchAll(/data-tweak-toggle="([^"]+)" role="switch" aria-checked="(true|false)"[^>]*><span class="st-tx"><b>([^<]+)<\/b>/g)].map(m => [m[1], m[3], m[2] === 'true']);
const look = async b => { b.view.focus('look'); await tick(); return b.root.innerHTML; };

for (const shell of ['desktop', 'phone']) test(`${shell}: Look offers no Orb or Apps view; the desktop picks Desks or AI apps, the phone none`, async () => {
  const b = box({ shell }); await b.E.refresh();
  const html = await look(b);
  for (const id of REMOVED) assert.doesNotMatch(html, new RegExp(id.replace('/', '\\/')), id + ' is not offered');
  assert.doesNotMatch(html, /data-desktop-view="(orb|apps)"/);
  if (shell === 'phone') {
    assert.doesNotMatch(html, /Shell view|data-shellview|sv-seg|sv-group|data-desktop-view/, 'phone: no view row');
    assert.deepEqual(b.views(), [], 'the phone wears its stock shell');
  } else {
    const picker = html.match(/<div role="radiogroup" aria-label="Shell view">([^]*?)<\/div>/)?.[1];
    assert.deepEqual([...picker.matchAll(/data-desktop-view="([^"]+)"/g)].map(m => m[1]), ['classic', 'ai-apps']);
    assert.doesNotMatch(picker, /designed by|credit|<small>/i, 'layout picker ignores even supplied credit metadata; skin and tweak names stay unchanged');
    assert.equal(b.E.desktopView, 'ai-apps', 'a fresh desktop wears the standard view');
  }
  assert.doesNotMatch(html, /tw-author|data-tweakauthor|All of /, 'no per-author quick buttons');
});

test('desktop: AI apps off = Desks, on again = AI apps; one tweak reload per pick; survives a reload', async () => {
  const storage = new Map();
  const b = box({ storage }); await b.E.refresh();
  const n = b.loads.length;
  await b.E.chooseDesktopView('classic'); assert.equal(b.E.desktopView, 'classic');
  assert.equal(b.loads.length, n + 1, 'one reload of the tweaks per pick');
  assert.deepEqual(JSON.parse(storage.get(KEY)).views, { desktop: '' }, 'Desks stored for this device type');
  const again = box({ storage }); await again.E.refresh(); assert.equal(again.E.desktopView, 'classic', 'a reload keeps Desks');
  // api.settings.toggleTweak (WosExperience.toggle) takes the same path
  await again.E.toggle('miguel/ai-apps'); assert.equal(again.E.desktopView, 'ai-apps');
  assert.deepEqual(JSON.parse(storage.get(KEY)).views, { desktop: 'miguel/ai-apps' });
});

test('a device that saved Orb or Apps loads cleanly: phone stock, desktop standard view, the rest of the mix untouched', async () => {
  const saved = views => new Map([[KEY, JSON.stringify({ version: 1, off: {}, preset: 'none', machinesHomeMoved: true, mix: { 'miguel/orb-shell': true, 'miguel/apps-home': true, 'miguel/snooze-someday': true }, ...(views ? { views } : {}) })]]);
  for (const views of [null, { desktop: 'miguel/orb-shell', phone: 'miguel/apps-home' }, { desktop: 'miguel/apps-home', phone: 'miguel/orb-shell' }]) {
    const desk = box({ storage: saved(views) }); await desk.E.refresh();
    assert.equal(desk.E.state.error, ''); assert.equal(desk.E.desktopView, 'ai-apps', JSON.stringify(views));
    assert.ok(desk.active().includes('miguel/snooze-someday'), 'the rest of the mix is untouched');
    for (const id of REMOVED) assert.ok(!desk.active().includes(id) && !desk.E.state.tweaks.some(t => t.id === id), id);
    const phone = box({ shell: 'phone', storage: saved(views) }); await phone.E.refresh();
    assert.equal(phone.E.state.error, ''); assert.deepEqual(phone.views(), []);
    assert.ok(phone.active().includes('miguel/snooze-someday'));
    for (const id of REMOVED) assert.ok(!phone.active().includes(id), id);
  }
});

for (const shell of ['desktop', 'phone']) test(`${shell}: each choice wears its layout; Desks is exactly the stock shell`, async () => {
  for (const [pick, layout] of shell === 'desktop' ? [['classic', 'classic'], ['ai-apps', 'ai-apps']] : [['', 'classic']]) {
    const b = box({ shell }); await b.E.refresh(); if (shell === 'desktop') await b.E.chooseDesktopView(pick);
    const f = fixture({ shell });
    if (shell === 'desktop') f.host.setStandardLayout(b.E.desktopView);
    await f.host.loadTweaks(shell === 'desktop' ? [] : b.views(), f.slots, { teamAuthors: ['miguel'] });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(f.host.layout, layout, `${shell} ${pick || 'Desks'}`);
    if (layout === 'classic') {
      assert.deepEqual([...f.host.tweakState], [], 'Desks: no view tweak runs');
      assert.equal(f.doc.documentElement.dataset.layout, undefined, 'no layout hook on <html>');
      assert.equal(f.doc.documentElement.dataset.viewChrome, undefined);
      assert.equal(f.host.orbSwipes(), null, 'stock orb swipes');
      assert.ok(!f.doc.head.children.some(l => /layouts\/|tweaks\/miguel\/(orb-shell|apps-home)/.test(l.href || '')), 'no view CSS loaded');
    }
    await f.clear();
  }
});

test('core keeps only the exclusivity: no Shell view row on the phone, no chooseView, the removed views and their code are gone', async () => {
  const settings = withSettingsParts(read('web/core/settings.js')), css = read('web/core/settings.css'), exp = read('web/core/experience.js');
  assert.doesNotMatch(settings, /data-shellview/);
  assert.doesNotMatch(css, /\.sv-(group|seg)/);
  assert.doesNotMatch(exp, /chooseView/);
  assert.doesNotMatch(settings, /orb-shell|apps-home/);
  // The real Look page: the desktop picks its view in the Shell view radio, and that built-in view is not repeated
  // as a personal switch; the phone has no view row.
  const desk = box(); await desk.E.refresh();
  const dh = await look(desk);
  assert.equal(typeof desk.E.chooseView, 'undefined', 'no chooseView in the experience API');
  assert.match(dh, /data-desktop-view="ai-apps"/);
  assert.ok(desk.E.state.tweaks.some(t => t.id === 'miguel/ai-apps' && t.layout), 'AI apps is a built-in layout view (issue 1352)');
  assert.ok(!switches(dh).some(([id]) => id === 'miguel/ai-apps'), 'built-in desktop views are not duplicate personal switches');
  const phone = box({ shell: 'phone' }); await phone.E.refresh();
  assert.doesNotMatch(await look(phone), /data-desktop-view|data-shellview/, 'no Shell view row on the phone');
  const cat = JSON.parse(read('web/tweaks/catalog.json')), prof = JSON.parse(read('web/tweaks/miguel/profile.json'));
  for (const id of [...REMOVED, 'miguel/orb-switch']) {
    assert.ok(!existsSync(new URL(`../web/tweaks/${id}`, import.meta.url)), id + ' package removed');
    assert.ok(!cat.tweaks.includes(id) && !cat.defaults.includes(id) && !prof.tweaks.includes(id) && !prof.off.includes(id), id + ' unlisted');
  }
  for (const f of ['web/layouts/orb/layout.js', 'web/layouts/orb/phone.js', 'web/layouts/orb/layout.css', 'web/layouts/orb/phone.css', 'web/layouts/orb/phone-boot.css',
    'web/layouts/apps/layout.js', 'web/layouts/apps/desktop.js', 'web/layouts/apps/layout.css', 'web/layouts/two-orb'])
    assert.ok(!existsSync(new URL('../' + f, import.meta.url)), f + ' removed');
  // still used by AI apps: the shared view chrome and the orb helpers
  for (const f of ['web/layouts/apps/chrome.js', 'web/layouts/apps/chrome.css', 'web/layouts/orb/shared.js', 'web/layouts/orb/keys.js', 'web/layouts/orb/styles.js'])
    assert.ok(existsSync(new URL('../' + f, import.meta.url)), f + ' kept');
  assert.doesNotMatch(read('web/layouts/apps/chrome.css'), /os-switch|os-side/);
  // The desktop bar: a view's centre content takes the clock's place; an empty centre leaves the clock.
  const bar = center => { const doc = createDocument(); doc.body.innerHTML = `<div id="bar"><div class="bar-center" data-slot="bar-center">${center}</div><button id="clock" class="clock"></button></div>`; return styles(doc.getElementById('clock'), [read('web/desktop/desktop.css')]).display; };
  assert.equal(bar('<span>AI apps</span>'), 'none');
  assert.notEqual(bar(''), 'none');
  assert.doesNotMatch(read('web/layouts/apps/chrome.css').replace(/\/\*[\s\S]*?\*\//g, ''), /#settingsBtn[^{]*\{[^}]*display:\s*none|\.gear[^{]*\{[^}]*display:\s*none/, 'Settings stays reachable');
});

/* wizard-ux issue 2119 (switch wizard/chats-messenger-view, off by default): a third desktop view, Chats + Messenger,
 * offered next to Desks and AI apps only while the switch is on. It wears Desks underneath (html[data-desk-view] tells
 * the desktop shell to dock the two columns) and is kept on this device only: the shared per-shell view stays as it was,
 * so another device keeps its view. Switch off: only Desks and AI apps, and the stored view, whatever was picked. */
function cmBox(storage, mix) {
  storage.set(KEY, JSON.stringify({ version: 1, preset: 'none', off: {}, mix }));
  const b = box({ storage });
  const html = b.s.document.documentElement, load = b.s.WosSkinHost.loadTweaks;
  b.s.WosSkinHost.loadTweaks = async (ids, ...rest) => { html.dataset.tweaks = ids.join(' '); return load(ids, ...rest); };
  return { ...b, html };
}
test('desktop: the Chats + Messenger view is a third Shell view only while its switch is on, kept per device', async () => {
  const storage = new Map();
  const off = cmBox(storage, {}); await off.E.refresh();
  let picker = (await look(off)).match(/<div role="radiogroup" aria-label="Shell view">([^]*?)<\/div>/)?.[1];
  assert.deepEqual([...picker.matchAll(/data-desktop-view="([^"]+)"/g)].map(m => m[1]), ['classic', 'ai-apps'], 'switch off: two views');
  await off.E.chooseDesktopView('chats-messenger'); assert.equal(off.E.desktopView, 'ai-apps', 'switch off: it cannot be picked');
  assert.equal(off.html.dataset.deskView, undefined);

  const on = cmBox(storage, { 'wizard/chats-messenger-view': true }); await on.E.refresh();
  picker = (await look(on)).match(/<div role="radiogroup" aria-label="Shell view">([^]*?)<\/div>/)?.[1];
  assert.deepEqual([...picker.matchAll(/data-desktop-view="([^"]+)"/g)].map(m => m[1]), ['classic', 'ai-apps', 'chats-messenger'], 'switch on: the third view');
  assert.match(picker, /<b>Chats \+ Messenger<\/b>/);
  assert.equal(on.E.desktopView, 'ai-apps', 'switch on alone changes nothing: still AI apps');
  assert.equal(on.html.dataset.deskView, undefined, 'and no columns');
  const shared = JSON.parse(storage.get(KEY)).views;
  await on.E.chooseDesktopView('chats-messenger');
  assert.equal(on.E.desktopView, 'chats-messenger');
  assert.equal(on.s.WosSkinHost.layout, 'classic', 'it wears Desks underneath');
  assert.equal(on.html.dataset.deskView, 'chats-messenger', 'the desktop docks the columns');
  assert.deepEqual(JSON.parse(storage.get(KEY)).views, shared, 'the shared view is untouched (another device keeps its own)');
  assert.equal(storage.get('wos.desktop-view.v1'), 'classic', 'a reload paints Desks under it, never AI apps first');
  const again = cmBox(storage, { 'wizard/chats-messenger-view': true }); await again.E.refresh();
  assert.equal(again.E.desktopView, 'chats-messenger', 'kept after a reload'); assert.equal(again.html.dataset.deskView, 'chats-messenger');
  await again.E.chooseDesktopView('ai-apps');
  assert.equal(again.E.desktopView, 'ai-apps'); assert.equal(again.s.WosSkinHost.layout, 'ai-apps'); assert.equal(again.html.dataset.deskView, undefined, 'AI apps: no columns');
  await again.E.chooseDesktopView('chats-messenger');
  // the switch goes off (Settings, the Tracker): the third view is gone and the stored view is back
  await again.E.toggle('wizard/chats-messenger-view');
  assert.equal(again.E.desktopView, 'ai-apps'); assert.equal(again.s.WosSkinHost.layout, 'ai-apps'); assert.equal(again.html.dataset.deskView, undefined);
  assert.deepEqual([...again.E.desktopViews.map(v => v.id)], ['classic', 'ai-apps']);
});

test('the dropped wizard/twin-panels switch (issue 2087) is just cleared, never carried over', async () => {
  const storage = new Map();
  const b = cmBox(storage, { 'wizard/twin-panels': true }); await b.E.refresh();
  assert.equal(JSON.parse(storage.get(KEY)).mix['wizard/twin-panels'], undefined);
  assert.equal(JSON.parse(storage.get(KEY)).mix['wizard/chats-messenger-view'], undefined, 'no alias to carry it onto');
  assert.equal(b.E.desktopView, 'ai-apps', 'AI apps stays exactly as it was: no panels over it');
  assert.equal(b.html.dataset.deskView, undefined);
});
