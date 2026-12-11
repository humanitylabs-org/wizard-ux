// Phone Chats has no window bar (wizard-ux issue 2814): on the phone shell a Chats window never shows its window bar
// (agent name, Full screen, ×), with the list, an open thread or any other view; the desktop keeps it, and app windows
// keep theirs on the phone. The real stylesheets are cascaded on the window markup app-windows.js makeWin() draws
// (tests/fixtures/mini-css.mjs). The browser run (412 px phone: list, thread, Back, four skins; desktop) is
// tests/qa-chats-no-window-bar-phone.cjs; it runs here too when QA_PLAYWRIGHT points at a playwright module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const web = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
// Every sheet that styles a window bar on either shell, the skins' too (core/pin-doc.js loads phone-sections.css on both).
const SHEETS = ['styles.css', 'core/base.css', 'core/chats.css', 'core/skin-frame.css', 'core/app-title-frame.css', 'core/home-screen-apps.css',
  'core/phone-sections.css', 'desktop/desktop.css', ...readdirSync(new URL('../web/skins/', import.meta.url), { withFileTypes: true })
    .filter(d => d.isDirectory()).map(d => `skins/${d.name}/skin.css`)].map(web);

// A window as app-windows.js makeWin() draws it (its bar: the agent title, Full screen, ×), holding one Chats view.
const VIEWS = {
  list: '<div class="ch-list ch-pills"><div class="ch-scroll"></div><div class="ch-pdock"><div class="ch-pbar"></div></div></div>',
  thread: '<div class="chats"><div class="ch-thread"><header class="ch-thead"><button data-chback>‹</button><b>Dentist slot</b></header></div></div>',
  tag: '<div class="ch-list"><div class="ch-scroll"></div></div>',
  empty: '',
};
function shellWindow({ shell, app = 'chats', view = 'thread', frame = '' }) {
  const doc = createDocument();
  doc.documentElement.setAttribute('data-shell', shell);
  doc.documentElement.setAttribute('data-skin', 'nebula');
  if (frame) doc.documentElement.setAttribute('data-skin-frame', frame);
  doc.body.innerHTML = `<div class="device"><div class="tiles"><div class="win solo app-${app}"><header class="wbar"><span class="wic"></span><span class="wt">Hermes Main Agent</span>`
    + `<button class="wb" data-wact="full"></button><button class="wb" data-wact="close"></button></header><div class="wbody">${VIEWS[view] ?? ''}</div></div></div></div>`;
  return doc.querySelector('.win > .wbar');
}
const display = o => cascade(shellWindow(o), SHEETS).display?.value ?? '';

test('phone: no Chats window bar with the list, an open thread or any other Chats view, framed or not', () => {
  for (const frame of ['', 'borderless']) for (const view of Object.keys(VIEWS)) {
    assert.equal(display({ shell: 'phone', view, frame }), 'none', `phone, ${view}${frame ? ', ' + frame + ' frame' : ''}: the Chats window bar is hidden`);
  }
});

test('desktop keeps the Chats window bar; phone app windows keep theirs', () => {
  for (const view of Object.keys(VIEWS)) assert.notEqual(display({ shell: 'desktop', view }), 'none', `desktop, ${view}: the Chats window keeps its bar`);
  assert.notEqual(display({ shell: 'phone', app: 'frame', view: 'empty' }), 'none', 'phone: an app window keeps its bar');
});

test('browser run: phone list, thread and Back without the bar; desktop with it', { skip: !process.env.QA_PLAYWRIGHT }, () => {
  const qa = new URL('./qa-chats-no-window-bar-phone.cjs', import.meta.url).pathname;
  for (const env of [{ W: '412' }, { MODE: 'desk' }]) {
    const r = spawnSync(process.execPath, [qa], { encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stdout.slice(-3000));
  }
});
