// Phone Chats has no window bar (wizard-ux issue 2814): on the phone shell a Chats window never shows its window bar
// (agent name, Full screen, ×), with the list, an open thread or any other view; the desktop keeps it, and app windows
// keep theirs on the phone. The browser run (412 px phone: list, thread, Back; desktop) is
// tests/qa-chats-no-window-bar-phone.cjs; it runs here when QA_PLAYWRIGHT points at a playwright module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const css = readFileSync(new URL('../web/core/phone-sections.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// Every rule in the phone shell's sheet that hides a window bar: [selector, declarations].
const hiding = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]])
  .filter(([sel, body]) => /\.wbar\s*$/.test(sel) && /display\s*:\s*none/.test(body))
  .flatMap(([sel]) => sel.split(',').map(s => s.trim()));
const PHONE = 'html:root:not([data-shell="desktop"])';

test('the phone hides every Chats window bar, whatever the window shows', () => {
  const chats = hiding.filter(s => /\.win\.app-chats/.test(s));
  // One rule for the Chats window itself, not for one of its views (the old one needed the list's pill dock, so an open
  // thread brought the bar back).
  const whole = chats.filter(s => s.startsWith(PHONE + ' ') && /^\.win\.app-chats\s*>\s*\.wbar$/.test(s.slice(PHONE.length).trim()));
  assert.equal(whole.length, 1, `one phone rule hides .win.app-chats > .wbar for every view: ${JSON.stringify(chats)}`);
  assert.ok(chats.every(s => !/:has\(/.test(s)), 'no Chats bar rule depends on what the window holds');
});

test('the desktop and phone app windows keep their bars', () => {
  for (const s of hiding.filter(s => /app-chats|app-frame|\.win\s*>\s*\.wbar$/.test(s))) {
    assert.ok(s.startsWith(PHONE), `only the phone shell hides it: ${s}`);
    assert.doesNotMatch(s, /app-frame|singleApp/, `app windows keep their phone bar: ${s}`);
  }
});

test('browser run: phone list, thread and Back without the bar; desktop with it', { skip: !process.env.QA_PLAYWRIGHT }, () => {
  const qa = new URL('./qa-chats-no-window-bar-phone.cjs', import.meta.url).pathname;
  for (const env of [{ W: '412' }, { MODE: 'desk' }]) {
    const r = spawnSync(process.execPath, [qa], { encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stdout.slice(-3000));
  }
});
