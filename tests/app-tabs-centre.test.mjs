// An app's own tabs in the phone's app frame (WizardApp.tabs, core/app-services.js paintTabs) sit centred in the app's
// window (wizard-ux issue 3004: Messages' bar was centred between the left edge and AI chats' + it doesn't have), and
// only the widest tabs are shortened when the words can't all fit. Runs WizCore.pillBar.placeLike (core/chats-sent.js)
// on a dock whose sizes the browser would measure; tests/qa-app-tabs-centre.cjs measures the real shell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
function pillBar(shell = 'phone') {
  const ctx = { window: {}, document: { documentElement: { dataset: { shell } } } };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.window.WizCore.pillBar;
}
function style() {
  const props = new Map();
  return { props, setProperty: (k, v) => props.set(k, v), getPropertyValue: k => props.get(k) || '', removeProperty: k => props.delete(k),
    get maxWidth() { return props.get('max-width') || ''; }, set maxWidth(v) { props.set('max-width', v); } };
}
// widths: each tab's own width; the bar is as wide as its tabs, at least 288 px and at most the window less 32 px.
function dock(win, widths) {
  const tabs = widths.map(w => ({ style: style(), get offsetWidth() { const m = parseFloat(this.style.maxWidth); return Number.isFinite(m) ? Math.min(w, m) : w; } }));
  const sum = () => tabs.reduce((n, t) => n + t.offsetWidth, 0), width = () => Math.min(win - 32, Math.max(Math.min(288, win - 32), sum()));
  const bar = { children: tabs, get scrollWidth() { return Math.max(sum(), width()); }, get clientWidth() { return width(); }, getBoundingClientRect: () => ({ width: width() }) };
  const d = { isConnected: true, offsetWidth: win, style: style(), querySelector: q => q === ':scope > .ch-pbar' ? bar : null };
  return { d, bar, tabs, width };
}
const gaps = ({ d, width }) => { const right = parseFloat(d.style.getPropertyValue('--ch-pbar-right')); return { left: d.offsetWidth - right - width(), right }; };

test('Messages\' tabs are centred in a 393 px window, 288 px wide: even gaps, no room kept for a +', () => {
  const t = dock(393, [40, 96, 120]);
  assert.equal(pillBar().placeLike(t.d), 53);
  const g = gaps(t); assert.ok(Math.abs(g.left - g.right) <= 1, JSON.stringify(g));
  assert.equal(t.width(), 288);
  assert.ok(t.tabs.every(x => !x.style.maxWidth), 'nothing shortened');
});

test('wider words take more room, still centred; at 320 px the bar fills the window less 16 px each side', () => {
  const t = dock(393, [40, 110, 200]);
  pillBar().placeLike(t.d); let g = gaps(t);
  assert.equal(t.width(), 350); assert.ok(Math.abs(g.left - g.right) <= 1, JSON.stringify(g));
  const n = dock(320, [40, 96, 150]);
  pillBar().placeLike(n.d); g = gaps(n);
  assert.equal(n.width(), 288); assert.deepEqual(g, { left: 16, right: 16 });
});

test('words that cannot fit: only the widest tab is shortened, by exactly the overflow; placed again it measures the words whole', () => {
  const t = dock(320, [40, 108, 213]), P = pillBar();
  P.placeLike(t.d);
  assert.deepEqual(t.tabs.map(x => x.style.maxWidth), ['', '', '140px']);
  assert.equal(t.bar.scrollWidth, t.bar.clientWidth);
  assert.deepEqual(gaps(t), { left: 16, right: 16 });
  P.placeLike(t.d); // placed again (a resize): measured whole again, shortened the same
  assert.deepEqual(t.tabs.map(x => x.style.maxWidth), ['', '', '140px']);
  const wide = dock(393, [40, 108, 213]); P.placeLike(wide.d); // room for every word: nothing shortened
  assert.ok(wide.tabs.every(x => !x.style.maxWidth));
});

test('five long tabs (the most an app may hand over): the widest share one cap, short ones stay whole, nothing spills', () => {
  const t = dock(320, [150, 150, 150, 150, 150]);
  pillBar().placeLike(t.d);
  assert.deepEqual(t.tabs.map(x => x.style.maxWidth), Array(5).fill('57px'));
  assert.ok(t.bar.scrollWidth <= t.bar.clientWidth, `${t.bar.scrollWidth} > ${t.bar.clientWidth}`);
  const m = dock(320, [40, 60, 150, 200, 120]);
  pillBar().placeLike(m.d);
  assert.deepEqual(m.tabs.map(x => x.style.maxWidth), ['', '', '62px', '62px', '62px']);
  assert.ok(m.bar.scrollWidth <= m.bar.clientWidth);
});

test('the desktop shell places nothing (it draws no app tabs)', () => {
  const t = dock(393, [40, 96, 120]);
  assert.equal(pillBar('desktop').placeLike(t.d), null);
  assert.equal(t.d.style.getPropertyValue('--ch-pbar-right'), '');
});
