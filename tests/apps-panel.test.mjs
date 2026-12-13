// wizard-ux issue 1955: the phone Apps tile's Favorites panel and the Recent step-through (the nine bubbles went with issue 2232)
// (web/app-appspanel.js, on for everyone) run in node:vm against a fake page. Without the four-section bar (the desktop)
// nothing opens, nothing steps and nothing is saved; on the phone the panel lists Favorites then Recent (every remembered app, not Favorites, × each; issue 2878),
// search puts the best match first, the × and Favorites are saved to ui-preferences (one item operation each), opening an app puts it back on
// Recent, and a bar swipe steps one app and stops at the ends.
import test from 'node:test';
import assert from 'node:assert/strict';

import { harness } from './fixtures/apps-panel.mjs';

test('no switch: up on the phone bar for everyone; without the four-section bar nothing opens, steps or is saved', () => {
  assert.equal(harness().api.appsPanelOn(), true, 'no tweak attribute is needed');
  for (const h of [harness({ sections: false })]) {
    assert.equal(h.api.appsPanelOn(), false);
    assert.equal(h.api.appsPanelOpen(), false, 'no panel: app-sections.js opens the Apps sheet');
    assert.equal(h.api.appsStepping(), false, 'the bar swipe stays the section swipe');
    assert.equal(h.api.appsPanelToggled(), false);
    h.ctx.window.WizCore.appsPanelOpened('notes');
    assert.deepEqual(h.puts, []); assert.deepEqual(h.opened, []);
  }
});

test('Pinned then Recent: every recent app that is not pinned, newest first (no limit of four, issue 2878); × takes one off on every device', () => {
  const h = harness({ favs: ['calendar', 'gone-app', 'music'] });
  assert.deepEqual(h.A.favorites(), ['calendar', 'music'], 'in the owner\'s order; an app not installed here is skipped');
  assert.deepEqual(h.A.recent(), ['notes', 'podcasts', 'maps', 'messenger']);
  assert.equal(h.api.appsPanelOpen(), true); assert.equal(h.A.isOpen(), true);
  // Messenger shows in the Messenger slot, so the Apps menu leaves it out of Recent (wizard-ux issue 2463).
  assert.deepEqual(h.rows(), ['h:Pinned', 'calendar', 'music', 'h:Recent', 'x:notes', 'x:podcasts', 'x:maps']);
  // The × on Notes: off Recent (the next one moves up) and off this device's list, saved for the other devices.
  h.click({ apx: 'notes' });
  assert.deepEqual(h.rows().slice(3), ['h:Recent', 'x:podcasts', 'x:maps']);
  assert.deepEqual(h.puts.at(-1), { op: 'add', key: 'appRecentHidden', item: 'notes' }); assert.deepEqual(JSON.parse(h.local.get('wos.apps.recentHidden.v1')), ['notes']); assert.ok(!h.store.get('recent').includes('notes'));
  // Edit, minus on Calendar; Add favorites, star Notes: the order is kept and saved each time.
  h.click({ apedit: '' }); h.click({ apminus: 'calendar' }); assert.deepEqual(h.puts.at(-1), { op: 'remove', key: 'appFavorites', item: 'calendar' }); assert.deepEqual(JSON.parse(h.local.get('wos.apps.favorites.v1')), ['gone-app', 'music']);
  h.click({ apadd: '' }); h.click({ apstar: 'notes' }); h.click({ apdone: '' }); h.click({ apdone: '' });
  assert.deepEqual(h.A.favorites(), ['music', 'notes']);
  // Search: matching apps, the best (a name that starts with it) first, a description match last.
  h.q('cal'); assert.deepEqual(h.rows(), ['calendar', 'books']);
  h.q('');
  // A new owner: the empty line, then Recent.
  const n = harness(); n.api.appsPanelOpen();
  assert.deepEqual(n.rows(), ['h:Pinned', 'empty:Pin apps to keep them here', 'h:Recent', 'x:notes', 'x:music', 'x:calendar', 'x:podcasts', 'x:maps']);
  // Picking an app closes the panel and opens it (back on Recent everywhere).
  n.click({ apopen: 'files' }); assert.equal(n.A.isOpen(), false); assert.deepEqual(n.opened, ['tap:files']);
});

test('the × and Favorites are box preferences; opening an app again puts it back on Recent', () => {
  const h = harness({ hidden: ['podcasts'] });
  assert.deepEqual(h.A.recent(), ['notes', 'music', 'calendar', 'maps', 'messenger'], 'a removal from another device hides it here');
  h.ctx.window.WizCore.appsPanelOpened('podcasts');
  assert.deepEqual(h.puts.at(-1), { op: 'remove', key: 'appRecentHidden', item: 'podcasts' }, 'opened again: back on Recent on the box');
  assert.deepEqual(h.A.recent(), ['notes', 'music', 'calendar', 'podcasts', 'maps', 'messenger']);
  h.ctx.window.WizCore.appsPanelOpened('notes');
  assert.equal(h.puts.length, 1, 'opening an app that was never removed saves nothing');
});

test('Apps in front: a bar swipe steps one recent app (left = older), the tile follows, and it stops at the ends', () => {
  const h = harness({ front: 'notes' });
  assert.equal(h.api.appsStepping(), true);
  assert.deepEqual(h.A.stepList(), ['notes', 'music', 'calendar', 'podcasts', 'maps'], 'Chats and the Messenger slot are their own sections');
  assert.equal(h.api.appsStep(1), true); assert.deepEqual(h.opened, ['music']); assert.match(h.toasts.at(-1), /Music · 2 of 5/);
  assert.equal(h.api.appsStep(1), true); assert.equal(h.opened.at(-1), 'calendar');
  assert.equal(h.api.appsStep(-1), true); assert.equal(h.opened.at(-1), 'music', 'right goes back toward the newest');
  assert.equal(h.api.appsStep(-1), true); assert.equal(h.opened.at(-1), 'notes');
  assert.equal(h.api.appsStep(-1), false, 'at the newest it stays (no wrap)'); assert.equal(h.opened.length, 4);
  for (let k = 0; k < 4; k++) h.api.appsStep(1);
  assert.equal(h.opened.at(-1), 'maps'); assert.equal(h.api.appsStep(1), false, 'at the oldest it stays');
  assert.deepEqual(h.store.get('recent'), ['notes', 'music', 'calendar', 'podcasts', 'maps', 'messenger'], 'stepping never reorders Recent');
});

test('Home, Chats or Messenger in front, or the panel up: the bar swipe is not taken', () => {
  for (const current of ['home', 'chats', 'slot']) assert.equal(harness({ current }).api.appsStepping(), false, current);
  const h = harness(); h.api.appsPanelOpen(); assert.equal(h.api.appsStepping(), false, 'panel up');
  assert.equal(h.api.appsPanelToggled(), true, 'the Apps tile again closes the panel'); assert.equal(h.A.isOpen(), false);
  assert.equal(h.api.appsStepping(), true);
});

// wizard-ux issue 1989: other agents' chats star, stay starred after a reload (box prefs), land on Recent and open;
// connectors (wizard.md `type: external`) and screenless agent apps are not listed anywhere in the panel.
const PHIL = { id: 'agent:philosopher', kind: 'chats', agent: 'philosopher', name: 'Philosopher Agent', desc: 'Chats with Philosopher Agent' };
const CLAUDE = { id: 'wizard-claude', name: 'Claude', desc: 'Your Claude subscription', url: '/wizard-claude/', kind: 'wizard', type: 'external', category: 'app' };
const BRIGHT = { id: 'wizard-brightdata', name: 'Bright Data', desc: 'Web data for your agent and apps.', url: '/brightdata/', kind: 'wizard', type: 'external', category: 'app' };

test('an agent\'s chats star, survive a reload from the box, land on Recent after opening, and open its chats', () => {
  const h = harness({ extra: [PHIL] });
  h.api.appsPanelOpen(); h.click({ apadd: '' });
  assert.ok(h.rows().includes('agent:philosopher'), 'listed in Add favorites');
  h.click({ apstar: 'agent:philosopher' });
  assert.deepEqual(h.A.favorites(), ['agent:philosopher'], 'the star sticks');
  // ui-preferences takes app ids without a colon: the box gets agent.philosopher.
  assert.deepEqual(h.puts.at(-1), { op: 'add', key: 'appFavorites', item: 'agent.philosopher' });
  // A reload, or another device, reading the box's list: still a Favorite.
  const r = harness({ extra: [PHIL], favs: JSON.parse(h.local.get('wos.apps.favorites.v1')) });
  assert.deepEqual(r.A.favorites(), ['agent:philosopher']);
  r.api.appsPanelOpen(); assert.deepEqual(r.rows().slice(0, 2), ['h:Pinned', 'agent:philosopher']);
  // Reorder by drag keeps it, and the minus takes it off again.
  r.click({ apedit: '' }); r.click({ apminus: 'agent:philosopher' }); assert.deepEqual(r.puts.at(-1), { op: 'remove', key: 'appFavorites', item: 'agent.philosopher' });
  // Opened from All apps: the panel closes, the tile opens (openApp → the agent's chats), and it is on Recent.
  const o = harness({ extra: [PHIL] }); o.api.appsPanelOpen(); o.click({ apall: '' });
  o.click({ apopen: 'agent:philosopher' });
  assert.equal(o.A.isOpen(), false); assert.deepEqual(o.opened, ['tap:agent:philosopher']);
  assert.equal(o.A.recent()[0], 'agent:philosopher');
  // Taken off Recent: stored for the box the same way, and back on Recent once opened again.
  o.click({ apx: 'agent:philosopher' }); assert.deepEqual(o.puts.at(-1), { op: 'add', key: 'appRecentHidden', item: 'agent.philosopher' });
  assert.ok(!o.A.recent().includes('agent:philosopher'));
  o.ctx.window.WizCore.appsPanelOpened('agent:philosopher'); assert.deepEqual(o.puts.at(-1), { op: 'remove', key: 'appRecentHidden', item: 'agent.philosopher' });
});

test('connectors are absent from search, All apps, Add favorites, Favorites and Recent; apps and agents stay', () => {
  const h = harness({ extra: [PHIL, CLAUDE, BRIGHT], recent: ['wizard-claude', 'notes'], favs: ['wizard-claude', 'music'] });
  h.api.appsPanelOpen();
  assert.deepEqual(h.A.favorites(), ['music']); assert.ok(!h.A.recent().includes('wizard-claude'));
  h.q('claude'); assert.deepEqual(h.rows(), [], 'search finds no connector');
  h.q('bright'); assert.deepEqual(h.rows(), []);
  h.q('philo'); assert.deepEqual(h.rows(), ['agent:philosopher'], 'an agent is found');
  h.q('');
  h.click({ apall: '' });
  const all = h.rows();
  assert.ok(!all.includes('wizard-claude') && !all.includes('wizard-brightdata'), 'All apps has no connector');
  assert.ok(all.includes('notes') && all.includes('agent:philosopher'), 'a view app and an agent are listed');
  h.click({ apback: '' }); h.click({ apadd: '' });
  const add = h.rows();
  assert.ok(!add.includes('wizard-claude') && add.includes('notes') && add.includes('agent:philosopher'), 'Add favorites the same');
});

// wizard-ux issue 2001: long-pressing a row (Favorites, Recent, All apps, a search result) offers Add to Home Screen for
// every app the home-screen sheet can pin, next to Add to / Remove from Favorites; choosing it opens that sheet for the
// app (WizHomeScreenApps.offer). An app it can't pin (an agent's chats) shows only the Favorites item.
function withMenu(h) {
  const menus = [], offered = [];
  let t = 0; h.ctx.Date = { now: () => (t += 1000) }; // each long-press is its own finger
  h.ctx.window.WosContextMenu = { open: o => menus.push(o) };
  h.ctx.window.WizHomeScreenApps = { canOffer: a => !!a && a.kind === 'wizard' && !!a.url, offer: a => { offered.push(a.id); return true; } };
  const press = id => {
    const btn = { dataset: { apopen: id }, getBoundingClientRect: () => ({ left: 10, top: 100, right: 300, bottom: 144 }) };
    const before = menus.length;
    h.panel.listeners.contextmenu.forEach(f => f({ target: { closest: () => btn }, preventDefault() {} }));
    assert.equal(menus.length, before + 1, `a menu opens on ${id}`);
    return menus.at(-1);
  };
  return { press, offered, labels: m => Array.from(m.items, i => i.label), pick: (m, label) => m.items.find(i => i.label === label).action() };
}

test('long-press a row: Add to home screen first, then Pin or Unpin, in every list; choosing it opens the home-screen sheet', () => {
  const h = harness({ favs: ['calendar'], extra: [PHIL] }), m = withMenu(h);
  h.api.appsPanelOpen();
  const lists = [['Pinned', 'calendar', 'Unpin'], ['Recent', 'notes', 'Pin']];
  for (const [list, id, fav] of lists) {
    assert.ok(h.rows().some(r => r.replace(/^x:/, '') === id), `${id} is on ${list}`);
    const menu = m.press(id);
    assert.deepEqual(m.labels(menu), ['Add to home screen', fav], `${list}: ${m.labels(menu)}`);
    m.pick(menu, 'Add to home screen'); assert.equal(m.offered.at(-1), id, 'the home-screen sheet opens for that app');
  }
  h.click({ apall: '' }); assert.ok(h.rows().includes('files'), 'Files is in All apps');
  let menu = m.press('files'); assert.deepEqual(m.labels(menu), ['Add to home screen', 'Pin']);
  m.pick(menu, 'Add to home screen'); assert.equal(m.offered.at(-1), 'files');
  h.click({ apback: '' }); h.q('book'); assert.deepEqual(h.rows(), ['books'], 'a search result');
  menu = m.press('books'); assert.deepEqual(m.labels(menu), ['Add to home screen', 'Pin']);
  m.pick(menu, 'Add to home screen'); assert.equal(m.offered.at(-1), 'books');
  // An app the sheet can't add to the home screen: only Pin, which still works.
  h.q('philo'); assert.deepEqual(h.rows(), ['agent:philosopher']);
  menu = m.press('agent:philosopher'); assert.deepEqual(m.labels(menu), ['Pin'], 'no Add to home screen for an agent\'s chats');
  m.pick(menu, 'Pin'); assert.deepEqual(h.A.favorites(), ['calendar', 'agent:philosopher']);
  assert.deepEqual(m.offered, ['calendar', 'notes', 'files', 'books']);
  // No home-screen module on this page (an old shell part): the Pin menu still opens.
  delete h.ctx.window.WizHomeScreenApps; assert.deepEqual(m.labels(m.press('files')), ['Pin']);
});

/* The Messages tile's tap with the slot app's own menu (wizard-ux issue 2854, on for everyone since issue 2860):
 * core/app-services.js menu.of gives the menu (tests/app-frame.test.mjs), so here it stands in for that answer. */
test('Messages tile: a tap with the slot app in front opens its menu in this card; a pick goes back to the app; a hold still picks apps', () => {
  const picks = [], items = [{ id: 'all', label: 'All', group: '', icon: 'all', on: false, count: null }, { id: 'unread', label: 'Unread', group: '', icon: 'unread', on: true, count: 3 },
    { id: 'label-0', label: 'Family', group: 'Labels', icon: 'label', on: false, count: null }];
  let offered = true;
  const h = harness({ current: 'slot', front: 'messenger' });
  h.ctx.window.WizAppServices = { menu: { of: id => offered && id === 'messenger' ? { appId: id, name: 'Messenger', items, pick: x => picks.push(x) } : null } };
  assert.equal(h.A.openFor('slot', 'tap'), true);
  assert.equal(h.A.view().view, 'menu');
  const body = h.panel.querySelector('[data-apbody]').innerHTML;
  assert.deepEqual([...body.matchAll(/data-apmenu="([^"]+)"/g)].map(m => m[1]), ['all', 'unread', 'label-0']);
  assert.match(body, /<div class="ap-row ap-cur"><button[^>]*data-apmenu="unread"/, 'the chosen one is marked');
  assert.match(body, /class="ap-ht">Labels</, 'a group gets its header');
  assert.match(body, /class="ap-mn"[^>]*>3</, 'its count');
  assert.equal(h.panel.querySelector('[data-apfoot]').hidden, true, 'no View all apps row');
  assert.equal(h.panel.attrs['aria-label'], 'Messenger');
  h.click({ apmenu: 'label-0' });
  assert.deepEqual(picks, ['label-0']); assert.equal(h.A.isOpen(), false, 'one tap picks and closes');
  assert.equal(h.A.openFor('slot', 'hold'), true); assert.equal(h.A.view().view, 'home', 'a hold: the app menu, to swap the slot');
  h.A.close();
  assert.equal(h.A.openFor('apps', 'tap'), true); assert.equal(h.A.view().view, 'home', 'the Apps tile is untouched'); h.A.close();
  offered = false;
  assert.equal(h.A.openFor('slot', 'tap'), true); assert.equal(h.A.view().view, 'home', 'no menu (an app without one): the app menu as before');
  h.A.close();
  const away = harness({ current: 'apps', front: 'notes' }); offered = true;
  away.ctx.window.WizAppServices = h.ctx.window.WizAppServices;
  assert.equal(away.A.openFor('slot', 'tap'), true); assert.equal(away.A.view().view, 'home', 'the slot app not in front: the app menu');
});
// owner-correction: humanitylabs-org/wizard-ux#2860 · 2026-12-13 · "Make networks one row with just app icons, multiselect or unselect"
test('Messages tile icon row (issue 2860): networks are one row of their own icons; a tap toggles one and the card stays open', () => {
  const IMG = 'data:image/png;base64,iVBORw0KGgo=';
  const picks = [];
  let items = [{ id: 'all', label: 'All', group: '', icon: 'all', on: false, count: null },
    { id: 'net-0', label: 'WhatsApp', group: 'Networks', icon: '', img: IMG, toggle: true, on: false, count: 2 },
    { id: 'net-1', label: 'LINE', group: 'Networks', icon: '', img: IMG, toggle: true, on: false, count: null },
    { id: 'type-direct', label: 'Direct', group: 'Type', icon: 'person', on: false, count: null }];
  const h = harness({ current: 'slot', front: 'messenger' });
  h.ctx.window.WizAppServices = { menu: { of: id => id === 'messenger' ? { appId: id, name: 'Messenger', items, pick: x => picks.push(x) } : null } };
  assert.equal(h.A.openFor('slot', 'tap'), true);
  let body = h.panel.querySelector('[data-apbody]').innerHTML;
  const row = body.match(/<div class="ap-icons" role="group" aria-label="Networks">([\s\S]*?)<\/div>/);
  assert.ok(row, 'Networks is one icon row: ' + body);
  assert.deepEqual([...row[1].matchAll(/data-apmenu="([^"]+)"/g)].map(m => m[1]), ['net-0', 'net-1']);
  assert.doesNotMatch(row[1], /ap-nm/, 'no names under the icons');
  assert.match(row[1], /role="menuitemcheckbox" aria-checked="false" data-apmenu="net-0" title="WhatsApp" aria-label="WhatsApp, 2"/, 'its name stays the accessible label');
  assert.match(row[1], /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="">/);
  assert.doesNotMatch(row[1], / dim/, 'none on: every icon looks normal');
  assert.match(body, /<div class="ap-list" role="group" aria-label="Type">/, 'other groups stay text rows');
  h.click({ apmenu: 'net-0' });
  assert.deepEqual(picks, ['net-0']); assert.equal(h.A.isOpen(), true, 'a toggle keeps the card open');
  items = items.map(x => x.id === 'net-0' ? { ...x, on: true } : x);
  h.fire('wizard:app-menu'); // (the app sent its new list)
  assert.equal(h.A.isOpen(), true);
  body = h.panel.querySelector('[data-apbody]').innerHTML;
  assert.match(body, /class="ap-micon on"[^>]*aria-checked="true" data-apmenu="net-0"/, 'the on one is marked');
  assert.match(body, /class="ap-micon dim"[^>]*data-apmenu="net-1"/, 'the off one is dimmed while one is on');
  h.click({ apmenu: 'type-direct' });
  assert.deepEqual(picks, ['net-0', 'type-direct']); assert.equal(h.A.isOpen(), false, 'a plain row still picks and closes');
});
test('Messages tile icon row (issue 2860): a network without a usable mark keeps its place in the row as its first letter', () => {
  const IMG = 'data:image/png;base64,iVBORw0KGgo=';
  const items = [{ id: 'net-0', label: 'WhatsApp', group: 'Networks', icon: '', img: IMG, toggle: true, on: false, count: null },
    { id: 'net-1', label: 'Matrix', group: 'Networks', icon: '', toggle: true, on: false, count: null }];
  const h = harness({ current: 'slot', front: 'messenger' });
  h.ctx.window.WizAppServices = { menu: { of: id => id === 'messenger' ? { appId: id, name: 'Messenger', items, pick() {} } : null } };
  assert.equal(h.A.openFor('slot', 'tap'), true);
  const body = h.panel.querySelector('[data-apbody]').innerHTML;
  assert.match(body, /<div class="ap-icons" role="group" aria-label="Networks">/, 'still one icon row');
  assert.match(body, /data-apmenu="net-1" title="Matrix" aria-label="Matrix"><span class="ap-mletter" aria-hidden="true">M<\/span>/);
});
test('Messages tile icon row (issue 2874): a mark whose own colour would vanish on the skin is drawn in its text colour', () => {
  const IMG = 'data:image/svg+xml;base64,PHN2Zy8+';
  const items = [{ id: 'net-0', label: 'X', group: 'Networks', icon: '', img: IMG, tint: '#000000', toggle: true, on: false, count: null },
    { id: 'net-1', label: 'Slack', group: 'Networks', icon: '', img: IMG, tint: '#4a154b', toggle: true, on: false, count: null },
    { id: 'net-2', label: 'WhatsApp', group: 'Networks', icon: '', img: IMG, tint: '#25d366', toggle: true, on: false, count: null },
    { id: 'net-3', label: 'Pale', group: 'Networks', icon: '', img: IMG, tint: '#f4f4f4', toggle: true, on: false, count: null },
    { id: 'net-4', label: 'Wizard', group: 'Networks', icon: '', img: IMG, toggle: true, on: false, count: null }];
  const marks = scheme => {
    const h = harness({ current: 'slot', front: 'messenger' });
    if (scheme) h.ctx.getComputedStyle = () => ({ colorScheme: scheme });
    h.ctx.window.WizAppServices = { menu: { of: id => id === 'messenger' ? { appId: id, name: 'Messenger', items, pick() {} } : null } };
    assert.equal(h.A.openFor('slot', 'tap'), true);
    const body = h.panel.querySelector('[data-apbody]').innerHTML;
    return Object.fromEntries([...body.matchAll(/data-apmenu="(net-\d)"[^>]*>(<img|<span class="ap-mmono" aria-hidden="true" style="--ap-mask:url\(&quot;data:image\/svg\+xml;base64,PHN2Zy8\+&quot;\)">)/g)].map(m => [m[1], m[2] === '<img' ? 'own' : 'text']));
  };
  assert.deepEqual(marks('dark'), { 'net-0': 'text', 'net-1': 'text', 'net-2': 'own', 'net-3': 'own', 'net-4': 'own' }, 'dark skin: black X and dark-purple Slack in the text colour');
  assert.deepEqual(marks('light'), { 'net-0': 'own', 'net-1': 'own', 'net-2': 'own', 'net-3': 'text', 'net-4': 'own' }, 'light skin: only the pale mark');
  assert.deepEqual(marks(''), marks('dark'), 'no scheme said: dark, as the Appearance contract reads it');
});
test('Messages tile: holding it while the app\'s menu is up swaps to the app menu (the slot can still be swapped)', async () => {
  const h = harness({ current: 'slot', front: 'messenger' });
  h.ctx.window.WizAppServices = { menu: { of: id => id === 'messenger' ? { appId: id, name: 'Messenger', items: [{ id: 'all', label: 'All', group: '', icon: 'all', on: true, count: null }], pick() {} } : null } };
  assert.equal(h.A.openFor('slot', 'tap'), true); assert.equal(h.A.view().view, 'menu');
  h.api.appsPanelHold({ clientX: 10, clientY: 10 }, 'slot');
  await new Promise(r => setTimeout(r, 400));
  assert.equal(h.A.isOpen(), true); assert.equal(h.A.view().view, 'home'); assert.equal(h.A.view().hold, true, 'held: letting go on an app picks it');
});
