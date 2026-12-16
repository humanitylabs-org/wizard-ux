// wizard-messenger issue 818: the app SDK side of a hold on a `hold: true` tab (web/core/app-client.js). The shell sends
// `--tab-hold` with the tab's id; the app's tabs callback gets { id, hold: true }; a tap stays { id }; neither reaches
// the title-bar tools callback; WizardApp.tabs.hold says this Wizard supports holds. Shell side: tests/app-frame.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appClient } from './fixtures/app-client-harness.mjs';

test('a hold comes to the tabs callback as { id, hold: true }; a tap stays { id }', async () => {
  const h = appClient({ path: '/messenger/' });
  assert.equal(h.api.tabs.hold, true);
  const tabs = [], tools = [];
  h.api.titlebar.set([], t => tools.push(t));
  h.api.tabs.set([{ id: 'unread', label: 'Unread', hold: true }], t => tabs.push({ ...t }));
  await h.hello();
  const tool = (id, value) => { const e = new h.ctx.MessageEvent(); Object.assign(e, { source: h.ctx.parent, origin: 'https://wizard.example', isTrusted: true, data: { type: 'wizard:app:tool', version: 1, id, value } }); for (const fn of h.listeners.message || []) fn(e); };
  tool('--tab', 'unread'); tool('--tab-hold', 'unread');
  assert.deepEqual(tabs, [{ id: 'unread' }, { id: 'unread', hold: true }]);
  assert.deepEqual(tools, []);
});

// wizard-messenger issue 828: the shell's rect for the held tab comes to the tabs callback; a bad or missing one is left out.
test('a hold passes the held tab\'s rect on; a bad rect is dropped', async () => {
  const h = appClient({ path: '/messenger/' });
  const tabs = [];
  h.api.tabs.set([{ id: 'unread', label: 'Unread', hold: true }], t => tabs.push(JSON.parse(JSON.stringify(t))));
  await h.hello();
  const tool = data => { const e = new h.ctx.MessageEvent(); Object.assign(e, { source: h.ctx.parent, origin: 'https://wizard.example', isTrusted: true, data: { type: 'wizard:app:tool', version: 1, ...data } }); for (const fn of h.listeners.message || []) fn(e); };
  const rect = { x: 176, y: 712, width: 164, height: 36 };
  tool({ id: '--tab-hold', value: 'unread', rect });
  tool({ id: '--tab-hold', value: 'unread', rect: { x: 'a', y: 1, width: 2, height: 3 } });
  tool({ id: '--tab', value: 'unread', rect });
  assert.deepEqual(tabs, [{ id: 'unread', hold: true, rect }, { id: 'unread', hold: true }, { id: 'unread' }]);
});
