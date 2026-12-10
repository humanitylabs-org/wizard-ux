// Filled phone bar (wizard-ux issue 2484, on for everyone since 6 Dec 2026): core/phone-bar.js, the one bar both
// shells draw, always gives its four tiles filled shapes and the names Home, AI chats, Messages, Apps. Runs the real
// file in node:vm against a fake page. The browser run, with the bar's height, sizes, colours and the orb's mic, is
// tests/qa-phone-bar-filled.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { skinPage, colour } from './fixtures/r8A-skin-paint.mjs';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core({ pin = '', tweaks = '' } = {}) {
  const local = new Map(pin ? [['wos.phone.slot.v1', pin]] : []);
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: tweaks ? { tweaks } : {} } }, localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return ctx.window.WizCore.phoneBar;
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const names = m => [...(m.left + m.right).matchAll(/<span class="sec-nm">([^<]+)</g)].map(x => x[1]);
const shapes = m => [...(m.left + m.right).matchAll(/data-pbf="(\w+)"/g)].map(x => x[1]);

test('filled shapes and the names Home, AI chats, Messages, Apps; the count stays on the chats tile', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => ({ wizard: '12', messenger: '2' })[id] || '' }), { here: 'chats' });
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
  // filled, no outline: every shape takes its tile's sheen, none is stroked; no app sigil or per-app colour
  for (const n of ['home', 'chats', 'slot', 'apps']) assert.match(m.left + m.right, new RegExp(`<linearGradient id="pbf-${n}"[^>]*>.*?currentColor 85%, white.*?currentColor 91%, black.*?<g fill="url\\(#pbf-${n}\\)" stroke="none">`));
  assert.doesNotMatch(m.left + m.right, /sgi|--c:|sec-empty|sec-grid/);
  assert.match(m.left, /aria-label="AI Chats, 12 waiting"[^>]*aria-current="page"/);
  assert.match(m.left, /<b class="sec-bg">12<\/b>/);
  assert.match(m.right, /aria-label="Messages, 2 waiting"/);
  // no Messenger installed: still Messages (its menu offers to get it)
  assert.deepEqual(names(PB.html(PB.tiles({ CHATS_APP }), {})), ['Home', 'AI Chats', 'Messages', 'Apps']);
});

// owner-correction: humanitylabs-org/wizard-ux#2586 · 2026-12-08 · "Rename it to \"AI chats\" in the main navigation"
test('AI chats in the bar (wizard-ux issue 2586, on for everyone since 8 Dec 2026): the chats tile reads AI chats, badge unchanged', () => {
  const tiles = PB => PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => ({ wizard: '12', messenger: '2' })[id] || '' }), { here: 'chats' });
  const on = tiles(core({ tweaks: 'wizard/image-zoom' }));
  assert.deepEqual(names(on), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.match(on.left, /aria-label="AI Chats, 12 waiting"[^>]*aria-current="page"/);
  assert.match(on.left, /<b class="sec-bg">12<\/b>/);
  assert.deepEqual(shapes(on), ['home', 'chats', 'slot', 'apps']);
  // no tweaks at all: still AI chats, same badge (there is no off path any more)
  const bare = tiles(core());
  assert.deepEqual(names(bare), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.match(bare.left, /aria-label="AI Chats, 12 waiting"/);
  assert.equal(on.left, bare.left);
  assert.equal(on.right, bare.right);
  // with AI and Humans on as well, that switch's own AI / AI chats words show as before
  const PB = core();
  assert.match(PB.html(PB.tiles({ CHATS_APP, named: true }), {}).left, /sec-short">AI<.*sec-long">AI Chats</);
});

// owner-correction: humanitylabs-org/wizard-ux#2605 · 2026-12-08 · "Capitalize C in Chats"
test('AI Chats with a capital C (wizard-ux issue 2605): the tile, its spoken name and the wide AI / Humans words', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => (id === 'wizard' ? '3' : '') }), {});
  assert.equal(names(m)[1], 'AI Chats');
  assert.match(m.left, /aria-label="AI Chats, 3 waiting"/);
  const wide = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), named: true }), {});
  assert.deepEqual([...(wide.left + wide.right).matchAll(/sec-long">([^<]+)</g)].map(x => x[1]), ['AI Chats', 'Human Chats']);
  assert.doesNotMatch(m.left + m.right + wide.left + wide.right, /AI chats|Human chats/);
});

test('an app pinned into the third slot, or open in Apps, keeps its own icon and name', () => {
  const PB = core({ pin: 'notes' });
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('notes', 'Notes'), isPinned: true, appsApp: app('wizard-calendar', 'Calendar'), badge: () => '3' }), {});
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Notes', 'Calendar']);
  assert.deepEqual(shapes(m), ['home', 'chats']);
  assert.doesNotMatch(m.right, /waiting/, 'a pinned app carries no Messages count');
});

test('no page at all, as in a worker: still filled', () => {
  const ctx = { window: { WizCore: {} }, JSON, Object, String }; ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  const W = ctx.window.WizCore.phoneBar;
  assert.deepEqual(names(W.html(W.tiles({ CHATS_APP }), {})), ['Home', 'AI Chats', 'Messages', 'Apps']);
});

/* The two bubbles (wizard-ux issue 2514): the chats tile's shape is Lucide's message-circle and Messages its message-square, each filled
 * plus its 2 px round stroke, as one silhouette (not a body and a separately drawn tail), scaled to the ink it had:
 * Agents 19.7 px at 2.15,2.95, Messages 18.7 px at 2.65,2.95. Checked point by point on a 0.05 px grid against the
 * stroked Lucide original, flattened here (M L H V A Z, absolute and relative). */
function flatten(d) {
  const pts = []; let x = 0, y = 0, sx = 0, sy = 0;
  const toks = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g); let i = 0, cmd = '';
  const num = () => +toks[i++];
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), c = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (c === 'Z') { x = sx; y = sy; pts.push([x, y]); continue; }
    if (c === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; pts.push([x, y]); cmd = rel ? 'l' : 'L'; continue; }
    if (c === 'L') { x = ox + num(); y = oy + num(); pts.push([x, y]); continue; }
    if (c === 'H') { x = ox + num(); pts.push([x, y]); continue; }
    if (c === 'V') { y = oy + num(); pts.push([x, y]); continue; }
    if (c === 'A') {
      const r = num(); num(); num(); const large = num(), sweep = num(), ex = ox + num(), ey = oy + num();
      // endpoint to centre (circular arcs only)
      const mx = (x + ex) / 2, my = (y + ey) / 2, dx = ex - x, dy = ey - y, half = Math.hypot(dx, dy) / 2;
      const h = Math.sqrt(Math.max(0, r * r - half * half)), s = (large !== sweep ? 1 : -1);
      const cx = mx - s * h * dy / (2 * half), cy = my + s * h * dx / (2 * half);
      let a0 = Math.atan2(y - cy, x - cx), a1 = Math.atan2(ey - cy, ex - cx), da = a1 - a0;
      if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
      for (let k = 1; k <= 64; k++) pts.push([cx + r * Math.cos(a0 + da * k / 64), cy + r * Math.sin(a0 + da * k / 64)]);
      x = ex; y = ey; continue;
    }
    throw new Error('unexpected path command ' + cmd);
  }
  return pts;
}
const inside = (P, [px, py]) => { let n = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) n = !n; } return n; };
const near = (P, [px, py], d) => P.some(([x1, y1], i) => { const [x2, y2] = P[(i + 1) % P.length], vx = x2 - x1, vy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(px - x1 - t * vx, py - y1 - t * vy) <= d; });

test('the chats tile and Messages are the stroked Lucide message-circle and message-square, at their 19.7 and 18.7 px ink', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger') }), {});
  const all = m.left + m.right;
  const glyph = n => all.match(new RegExp(`data-pbf="${n}".*?<g fill="url\\(#pbf-${n}\\)" stroke="none">(.*?)</g>`))[1];
  const cases = {
    chats: { lucide: 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z', ink: 19.7, at: [2.15, 2.95], from: [1, 2], box: 21 },
    slot: { lucide: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', ink: 18.7, at: [2.65, 2.95], from: [2, 2], box: 20 },
  };
  for (const [n, c] of Object.entries(cases)) {
    const g = glyph(n);
    // one silhouette: a single path, no circle or rectangle body, no hand-drawn curled tail
    assert.equal((g.match(/<path /g) || []).length, 1, `${n} is one path: ${g}`);
    assert.doesNotMatch(g, /<circle|<rect|stroke=|Q/, `${n} has no separate body, stroke or curled tail`);
    const mine = flatten(g.match(/d="([^"]+)"/)[1]), ref = flatten(c.lucide), s = c.ink / c.box;
    // a point of the 24 px box in Lucide's own units
    const back = (x, y) => [c.from[0] + (x - c.at[0]) / s, c.from[1] + (y - c.at[1]) / s];
    let diff = 0, ink = 0; const bb = [1e9, 1e9, -1e9, -1e9];
    for (let x = 0.025; x < 24; x += 0.05) for (let y = 0.025; y < 24; y += 0.05) {
      const p = back(x, y), want = inside(ref, p) || near(ref, p, 1), got = inside(mine, [x, y]);
      if (got) { ink++; bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
      if (want !== got && !near(ref, p, 1.03) === !near(ref, p, 0.97)) diff++; // a mismatch away from the outline's edge
    }
    assert.ok(diff <= ink * 0.002, `${n} matches the stroked Lucide silhouette (${diff} of ${ink} points differ)`);
    // the ink box it had: left and top where they were, 19.7 / 18.7 px wide and tall
    assert.ok(Math.abs(bb[0] - c.at[0]) < 0.06 && Math.abs(bb[1] - c.at[1]) < 0.06, `${n} ink starts at ${c.at}: ${bb}`);
    assert.ok(Math.abs(bb[2] - bb[0] - c.ink) < 0.12 && Math.abs(bb[3] - bb[1] - c.ink) < 0.12, `${n} ink ${c.ink} px: ${bb}`);
  }
});

/* Smaller chat bubbles (wizard-ux issue 2633, on for everyone since 9 Dec 2026): core/phone-sections.css scales only
 * the two bubbles' svgs about their own ink centre (AI chats 12px 12.8px, Messages 12px 12.3px). Here the real shapes
 * are drawn and their ink measured on a 0.05 px grid, so a reshaped bubble that would drift off centre fails. The
 * browser run, at 320, 393 and 412 px in two skins, is tests/qa-phone-bar-filled.cjs. */
test('smaller bubbles: scaled about the bubbles\' own ink centres', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger') }), {});
  const all = m.left + m.right;
  const want = { chats: { cx: 12, cy: 12.8, half: 9.85 }, slot: { cx: 12, cy: 12.3, half: 9.35 } };
  for (const [n, w] of Object.entries(want)) {
    const P = flatten(all.match(new RegExp(`data-pbf="${n}".*?<path d="([^"]+)"`))[1]);
    const bb = [1e9, 1e9, -1e9, -1e9];
    for (let x = 0.025; x < 24; x += 0.05) for (let y = 0.025; y < 24; y += 0.05) if (inside(P, [x, y])) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
    const got = { cx: (bb[0] + bb[2]) / 2, cy: (bb[1] + bb[3]) / 2, half: (bb[2] - bb[0]) / 2 };
    for (const k of ['cx', 'cy', 'half']) assert.ok(Math.abs(got[k] - w[k]) < .06, `${n} ink ${k} ${got[k]} (the css scales about ${w[k]})`);
  }
});

test('a link page or preview in Apps (no installed app: no id) leaves the tile Apps, never the page title (wizard-ux issue 2723)', () => {
  const PB = core();
  const page = { name: 'WizardOS · Importer: bring your AI · mockup', icon: '◇', url: '/morning-previews/bring-exports-later/' };
  const t = PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: page });
  assert.equal(t.apps.label, 'Apps'); assert.equal(t.apps.full, 'Apps');
  const m = PB.html(t, { here: 'apps' });
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
  assert.doesNotMatch(m.left + m.right, /Importer/);
  // a real app in Apps still names the tile
  assert.equal(PB.tiles({ CHATS_APP, appsApp: app('notes', 'Notes') }).apps.label, 'Notes');
});

/* The selected bar icon on the phone is white (wizard-ux issue 2771: it showed the lavender accent #C4B5FD): the lit
 * label's own colour (the skin's strongest text colour, so the dark ink on a light skin), and its glow follows it.
 * Runs the real bar markup (core/phone-bar.js) through the phone page's real stylesheets and skins.js tokens. */
test('the selected phone bar icon is the lit label\'s white, glow included, never the accent', () => {
  // (the bar writes its own colours as color(srgb r g b), which the fixture's colour() does not read)
  const rgbOf = t => { const x = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(t.trim()); return x ? x.slice(1).map(v => Math.round(v * 255)).concat(1) : colour(t); };
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger') }), { here: 'home' });
  const body = `<div id="device" class="device"><div id="dock" class="dock" data-sections=""><div class="sec-side">${m.left}</div><div class="sec-side">${m.right}</div></div></div>`;
  for (const skin of ['nebula', 'grove', 'sepia', 'obsidian-light']) {
    const p = skinPage(skin, 'phone', body), on = p.doc.querySelector('.sec-tile.on'), off = p.doc.querySelector('.sec-tile:not(.on)');
    assert.equal(on.dataset.sec, 'home');
    const icon = rgbOf(p.value(on.querySelector('.dsg'), 'color')), label = rgbOf(p.value(on.querySelector('.sec-nm'), 'color'));
    assert.deepEqual(icon, label, `${skin}: the lit icon is the lit label's colour`);
    assert.notDeepEqual(icon.slice(0, 3), [196, 181, 253], `${skin}: not the lavender accent`);
    if (['nebula', 'grove'].includes(skin)) assert.ok(icon.slice(0, 3).every(v => v >= 230), `${skin}: white on a dark skin ${icon}`);
    assert.match(p.value(on.querySelector('.dsg'), 'filter'), /^drop-shadow\(.*currentColor/, `${skin}: the glow follows the icon's colour`);
    // the others keep their quiet #8F8CA3
    assert.deepEqual(rgbOf(p.value(off.querySelector('.dsg'), 'color')).slice(0, 3), [143, 140, 163], `${skin}: resting icons unchanged`);
  }
});
