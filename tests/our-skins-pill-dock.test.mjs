// The core hook (#orbApp, the current desk icon in the orb) and where its styles may live.
// The core hook (#orbApp) is created hidden; James's approved .orb-app rules may also show it; the pill dock stays skin-only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { withoutApprovedOrbIcon } from './approved-orb-icon-css.mjs';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { phoneDock } from './fixtures/phone-dock-harness.mjs';
import { block, runRecording } from './fixtures/source-slice.mjs';
const web = new URL('../web/', import.meta.url);
const read = p => withShellParts(readFileSync(new URL(p, web), 'utf8'));

test('core mirrors the current desk icon into a hidden #orbApp', () => {
  const d = phoneDock({ idx: 2 });
  d.render();
  const el = d.els.orbApp;
  assert.ok(el, 'the orb gets its #orbApp');
  assert.equal(el.className, 'orb-app'); assert.equal(el.hidden, true, 'hidden unless a skin shows it');
  assert.equal(el.attrs['aria-hidden'], 'true');
  assert.equal(el.innerHTML, '<span class="dsg">2</span>', 'it shows the current desk');
  d.ctx.appVars.idx = 3; d.render();
  assert.equal(el.innerHTML, '<span class="dsg">3</span>', 'and follows the desk in view');
  assert.equal(el.attrs['data-orb-app'], 'app3', 'naming the app a tap talks to');
  assert.equal(d.els.orbWrap.kids.length, 1, 'made once');
});

// owner-correction: humanitylabs-org/wizard-ux#2580 · 2026-12-08 · "Change it back so whatever app is in focus is the icon that appears in the center of the orb. So it's clear to the user which app the orb is going to route to."
test('the orb wears the icon of the app a tap talks to, and is the mic on Home, in a chat or over a hosted chat (wizard-ux#2580)', () => {
  const d = phoneDock({ idx: 2, apps: [2] });
  d.render(); const el = d.els.orbApp;
  assert.equal(el.innerHTML, '<span class="dsg">2</span>', 'an app in front: its icon');
  d.ctx.appVars.idx = 0; d.render();
  assert.equal(el.innerHTML, '', 'Home: empty, so the mic shows');
  d.ctx.appVars.idx = 3; d.render();
  assert.equal(el.innerHTML, '', 'a desk with no app in front: the mic');
  d.ctx.appVars.idx = 2; d.ctx.appVars.W.w2 = { app: 'chats', thread: 't' }; d.render();
  assert.equal(el.innerHTML, '', 'a chat in front: the mic');
  d.ctx.appVars.W.w2 = { app: 'frame', appId: 'app2' }; d.ctx.CHATS.isHosted = id => id === 'w2'; d.render();
  assert.equal(el.innerHTML, '', 'a chat hosted over the app: the take goes to the chat, so the mic');
  d.ctx.CHATS.isHosted = () => false; d.ctx.appVars.W.w2 = { app: 'frame', appId: 'app2', from: { sid: 's1' } }; d.render();
  assert.equal(el.innerHTML, '', 'a page opened from a thread (a review of that thread): the mic');
  d.ctx.winApp = w => ({ id: w.appId, receives_voice_input: true }); d.render();
  assert.equal(el.innerHTML, '<span class="dsg">2</span>', 'unless the app takes voice itself: its icon');
});

test('pill dock and #orbApp rules stay skin-scoped, never core; approved owner skins may show #orbApp', () => {
  for (const dir of ['obsidian', 'landscapes']) {
    const css = read(`skins/${dir}/skin.css`);
    for (const line of css.split('\n').filter(l => l.includes('.orb-app') || l.includes('--pill-'))) {
      assert.match(line, /^html\[data-skin(\^="obsidian"|="obsidian-light"|\^="landscapes"|="landscapes-light")\]|^\s|^\/\*| \*/, line.slice(0, 90));
    }
  }
  for (const f of readdirSync(new URL('core/', web)).filter(f => f.endsWith('.css')).concat(['styles.css'])) {
    const src = withoutApprovedOrbIcon(read(f.includes('/') || f === 'styles.css' ? f : `core/${f}`));
    assert.ok(!src.includes('.orb-app'), `${f} must not style .orb-app (skin-only)`);
  }
});

test('the orb follows a tap on another window of the same desk (focusWin, wizard-ux#2580)', () => {
  const d = phoneDock({ idx: 2, apps: [2] }), V = d.ctx.appVars;
  V.desks[2].wins = ['w2', 'c2']; V.W.c2 = { app: 'chats', thread: 't' };
  d.render(); const el = d.els.orbApp;
  assert.equal(el.innerHTML, '<span class="dsg">2</span>', 'the app in front: its icon');
  const overview = read('app-overview.js');
  const ctx = { appVars: V, deskOf: id => V.desks.findIndex(x => x.wins.includes(id)), renderDots: d.render, applyLayout() {}, save() {}, window: {} };
  runRecording(block(overview, '  function focusWin(id) {') + '\nthis.focusWin = focusWin;', ctx);
  ctx.focusWin('c2');
  assert.equal(el.innerHTML, '', 'the chat beside it in front: the mic');
  ctx.focusWin('w2');
  assert.equal(el.innerHTML, '<span class="dsg">2</span>', 'the app again: its icon');
});
