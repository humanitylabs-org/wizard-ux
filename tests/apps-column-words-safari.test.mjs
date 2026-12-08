// wizard-os issue 1415: on desktop in the AI apps view, the Apps column slid out (hover, the keyboard in it, a drag,
// its right-click menu) but in Safari and the Mac app (WebKit) its names, its Apps heading, Add an app and Tidy stayed
// invisible. The column widened by a rule on itself (.aad-vt:hover), while its words were hidden by a separate rule,
// `html:not(:has(.aad-appmenu)) .aad-vt:not(:hover):not(:has(:focus-visible)) ... { opacity: 0 }`; WebKit does not
// re-style an element's descendants when its hover changes if the selector holds a :has() (Chromium does), so there the
// two came apart. Now the rules that slide the column out also set --aad-vt-out: 1 on it, and the words read their
// opacity (and the strip rows their 40 px) from it: wide and worded always go together. Runs the real AI apps desktop
// view (tests/fixtures/ai-apps-world.mjs) under desktop.css and the wizard/two-sidebars tweak.css (tests/fixtures/
// mini-css.mjs). Browser proof in Chromium and WebKit: tests/qa-apps-column-words.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { El, FakePointerEvent, deskWorld, layout } from './fixtures/ai-apps-world.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'));
const SHEETS = [css('layouts/ai-apps/desktop.css'), css('tweaks/wizard/two-sidebars/tweak.css'), css('tweaks/wizard/apps-strip-full/tweak.css')];
const WIDE = 'var(--aad-tabs-px, 200px)';

// The real AI apps desktop view at 1440 px; `tweaks` is the root's data-tweaks.
async function desk(tweaks = '') {
  const had = globalThis.innerWidth; globalThis.innerWidth = 1440;
  const d = deskWorld(), { w } = d;
  const stage = new El('div'); stage.id = 'stage'; const chatDesk = new El('div'); chatDesk.className = 'wsp'; const dchats = new El('div'); dchats.className = 'dchats';
  chatDesk.append(dchats); stage.append(chatDesk); w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  if (tweaks) w.html.setAttribute('data-tweaks', tweaks);
  const hadAdd = globalThis.addEventListener; globalThis.addEventListener = () => {};
  try { (await layout()).default(w.api); } finally { if (hadAdd) globalThis.addEventListener = hadAdd; else delete globalThis.addEventListener; globalThis.innerWidth = had; }
  return w;
}

// What a person sees of the column in `states`: is it slid out, and how opaque is each of its words (the value with
// --aad-vt-out as the column sets it: mini-css has no inheritance or var(), so this does those two steps).
function look(w, states = [], extra = () => ({})) {
  const vt = w.q('.aad-vt'), c = cascade(vt, SHEETS, { states });
  const out = c['--aad-vt-out']?.value ?? '0';
  const seen = n => {
    const v = (cascade(n, SHEETS, { states }).opacity?.value ?? '1').replace(/var\(--aad-vt-out, 0\)/g, out);
    const m = /^calc\(([\d.]+) \* ([\d.]+)\)$/.exec(v), d = /^calc\(([\d.]+) - ([\d.]+)\)$/.exec(v);
    return m ? Number(m[1]) * Number(m[2]) : d ? Number(d[1]) - Number(d[2]) : Number(v);
  };
  const words = { name: w.q('.aad-vt .aad-vtl .aad-vtn'), heading: w.q('.aad-vt .aad-vtt'), foot: w.q('.aad-vt .aad-vtf'), ...extra(w) };
  for (const [k, n] of Object.entries(words)) assert.ok(n, 'the column draws its ' + k);
  return { wide: c.width?.value === WIDE, ...Object.fromEntries(Object.entries(words).map(([k, n]) => [k, seen(n)])) };
}

for (const [label, tweaks, edge] of [['the Apps column on the left', '', 'start'], ['Chats left, Apps right (wizard/two-sidebars)', 'wizard/two-sidebars', 'end']]) {
  test(`${label}: slid out, it shows every name, its heading, Add an app and Tidy; collapsed, only the icons`, async () => {
    const w = await desk(tweaks);
    assert.deepEqual([w.html.dataset.aadDockEdge, w.html.dataset.aadTabs], [edge, 'open']);
    assert.deepEqual(look(w), { wide: false, name: 0, heading: 0, foot: 0 }, 'collapsed: the icon strip, no words');
    const all = { wide: true, name: 1, heading: 1, foot: 1 };
    assert.deepEqual(look(w, [':hover']), all, 'the pointer over it');
    assert.deepEqual(look(w, [':focus-visible']), all, 'the keyboard in it');
    const row = w.q('.aad-vt .aad-vtab'); row.classList.add('is-drag');
    assert.deepEqual(look(w), all, 'a row being dragged'); row.classList.remove('is-drag');
    const menu = new El('div'); menu.className = 'aad-appmenu'; w.html.children[0].append(menu);
    assert.deepEqual(look(w), all, 'its right-click menu open'); menu.remove();
    assert.deepEqual(look(w), { wide: false, name: 0, heading: 0, foot: 0 }, 'collapsed again');
  });
}

test('Safari: no rule that hides the column\'s words depends on its hover next to :has()', () => {
  // (WebKit leaves such a rule matched after the pointer comes in, so the words stay hidden in a wide column)
  const bad = SHEETS.flatMap(s => s.filter(r => 'opacity' in r.decls || 'width' in r.decls || 'max-width' in r.decls)
    .flatMap(r => r.selectors).map(sel => sel.replace(/,\s+/g, ',')).filter(sel => /\.aad-vt\b[^ ]*:hover[^ ]*\s+\S/.test(sel) && /:has\(/.test(sel)));
  assert.deepEqual(bad, []);
});

// Full collapsed Apps sidebar (wizard-ux issue 2620, switch wizard/apps-strip-full): collapsed, the strip keeps the
// other open apps, the dividers, + and Tidy as a mini clock; slid out, the column's own words and no mini clock. Its
// rules read --aad-vt-out too (the Safari test above covers its sheet). Browser proof: tests/qa-apps-strip-full.cjs.
test('wizard/apps-strip-full: collapsed, the foot (+ and the mini clock) and the dividers show, no words; slid out, as before', async () => {
  const w = await desk('wizard/apps-strip-full');
  assert.deepEqual([w.html.dataset.aadDockEdge, w.html.dataset.aadTabs], ['start', 'open']);
  const parts = x => ({ divider: x.q('.aad-vt .aad-vtsep'), mini: x.q('.aad-vt .aad-tidy-m'), tidyWord: x.q('.aad-vt .aad-tidy-w') });
  assert.deepEqual(look(w, [], parts), { wide: false, name: 0, heading: 0, foot: 1, divider: 1, mini: 1, tidyWord: 0 }, 'collapsed');
  const all = { wide: true, name: 1, heading: 1, foot: 1, divider: 1, mini: 0, tidyWord: 1 };
  assert.deepEqual(look(w, [':hover'], parts), all, 'the pointer over it');
  assert.deepEqual(look(w, [':focus-visible'], parts), all, 'the keyboard in it');
  w.q('.aad-tidy').dispatchEvent(new FakePointerEvent('click'));
  assert.ok(w.q('.aad-vtf .aad-tidyx'), 'the mini clock opens Tidy');
  assert.deepEqual(look(w, [], parts), all, 'Tidy\'s chooser open: slid out');
  // (the switch off: the strip as before, no foot, no dividers, no mini clock)
  const off = await desk();
  assert.deepEqual(look(off, [], x => ({ divider: x.q('.aad-vt .aad-vtsep') })), { wide: false, name: 0, heading: 0, foot: 0, divider: 0 }, 'switch off');
  assert.equal(cascade(off.q('.aad-vt .aad-tidy-m'), SHEETS).display?.value, 'none', 'switch off: no mini clock');
});
