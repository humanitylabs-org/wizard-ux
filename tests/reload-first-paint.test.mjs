// wizard-ux#3459 (James, 2 Jan 2027: "reloading Wizard shows only the blank nebula background for several seconds, then
// the orb alone"): a reload draws the last chat list and the orb in its first paint, and the shell then draws once.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createDocument } from './fixtures/mini-dom.mjs';
import { block } from './fixtures/source-slice.mjs';
const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');

const PICTURE = { v: 1, w: 412, h: 892, place: 'd1|1', top: 0, count: 336,
  desks: '<main id="desks"><div id="track"><section class="desk"><div class="ch-list"><div class="ch-scroll"><div class="ch-row-wrap"><button data-chopen="s1">One</button></div></div></div><script>bad()</script><b onclick="bad()" id="secL">x</b></section></div></main>',
  dock: '<div id="dock"><div id="orbWrap"><img class="orb orb-kept"><span id="orbApp" class="orb-app"><b></b></span></div></div>', root: { 'data-skin-frame': 'borderless', 'data-shell': 'desktop' }, vars: [['--sk-space', '1']] };
function page({ stored = PICTURE, search = '', hash = '', width = 412, place = ['d1', 1], orb = null, shell = 'phone', stalled = false } = {}) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/' });
  document.documentElement.setAttribute('data-shell', shell);
  document.body.innerHTML = '<div id="device"><main id="desks"><div id="track"></div></main><div id="dock"><div id="orbWrap"></div></div><div id="scrim"></div></div>';
  const make = document.createElement.bind(document); // (the small DOM has no template content)
  document.createElement = tag => { const el = make(tag); if (tag === 'template') Object.defineProperty(el, 'content', { get: () => el }); return el; };
  const store = new Map(Object.entries({ 'wos.idxDesk': place[0], 'wos.idx4': String(place[1]), ...(orb ? { 'wos.boot-orb.v1': JSON.stringify(orb) } : {}), ...(stored ? { 'wos.boot-picture.v1': JSON.stringify(stored) } : {}) }));
  const frames = [], asked = [], limits = [], window = {};
  const clock = { now: 1 }, heard = new Map();
  const ctx = { window, document, performance: { now: () => clock.now }, location: { search, hash }, innerWidth: width, innerHeight: 892, URL, JSON, Map, Set, Promise,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    AbortSignal: { timeout: ms => { const c = new AbortController(); limits.push({ ms, end: () => c.abort() }); return c.signal; } },
    fetch: (u, { signal } = {}) => { asked.push(u); return stalled ? new Promise((_, no) => signal?.addEventListener('abort', () => no(new Error('timeout')))) : Promise.resolve({ ok: true, json: async () => ({ from: u }) }); },
    addEventListener: (t, f) => heard.set(t, f), removeEventListener: t => heard.delete(t), setTimeout() {}, requestAnimationFrame: f => frames.push(f), MutationObserver: class { observe() {} disconnect() {} } };
  vm.runInNewContext(read('core/boot-picture.js'), ctx);
  return { P: window.WizBootPicture, clock, heard, document, store, asked, limits, frame: () => frames.splice(0).forEach(f => f()), pictures: () => document.querySelectorAll('[data-boot-picture]').length };
}

test('a reload shows the kept list and the orb before the shell runs, and takes them away in one step', () => {
  const p = page();
  assert.equal(p.pictures(), 2, 'the list and the bottom bar'); assert.equal(p.P.count, 336, 'the title keeps its number until the first read');
  assert.equal(p.P.shown, true); assert.equal(p.P.short, true);
  const kept = p.document.querySelector('[data-boot-picture]');
  assert.equal(kept.getAttribute('aria-hidden'), 'true', 'a picture: a screen reader waits for the real list');
  assert.equal(p.document.querySelectorAll('#desks')[0].hasAttribute('data-boot-picture'), false, 'the shell finds its own parts first');
  p.P.done(); assert.equal(p.pictures(), 2); p.frame();
  assert.equal(p.pictures(), 0); assert.equal(p.P.shown, false);
  assert.equal(p.document.getElementById('device').classList.contains('boot-picture'), false);
});
const ORB = { src: 'data:image/png;base64,AAAA', t: 5, look: 'nebula|0|0', w: 412, skin: '' };
test('the orb in it is the one this phone last drew; for another skin or width there is none, so the live orb starts at once', () => {
  const p = page({ orb: ORB }), at = p.document.querySelector('[data-boot-picture] .orb-kept');
  assert.equal(at.getAttribute('src'), ORB.src); assert.equal(p.P.orb.t, 5);
  const own = p.document.getElementById('orbApp'); assert.equal(own.closest('[data-boot-picture]'), null, 'the shell finds its own icon, and the one in the picture keeps the id its size comes from');
  assert.ok(p.document.querySelector('[data-boot-picture] #orbApp'));
  for (const o of [null, { ...ORB, skin: 'grove' }, { ...ORB, w: 360 }, { ...ORB, src: 'https://x.test/a.png' }]) { const q = page({ orb: o }); assert.equal(q.P.orb, null); assert.equal(q.document.querySelectorAll('.orb-kept').length, 0); }
  p.P.keepOrb({ src: ORB.src, t: 9, look: 'x' }); assert.deepEqual(JSON.parse(p.store.get('wos.boot-orb.v1')), { src: ORB.src, t: 9, look: 'x', w: 412, skin: '' });
});
test('a finger on the picture keeps it until the swipe is over, three seconds at most', () => {
  const p = page(); p.heard.get('touchstart')({ type: 'touchstart' }); p.P.done(); p.frame(); assert.equal(p.pictures(), 2);
  p.heard.get('touchend')({ type: 'touchend', touches: [] }); p.clock.now = 500; p.frame(); assert.equal(p.pictures(), 0);
  const q = page(); q.heard.get('touchstart')({ type: 'touchstart' }); q.P.done(); q.frame(); q.clock.now = 3100; q.frame(); assert.equal(q.pictures(), 0);
});
test('nothing in the picture runs, and no part the shell has yet to make is found in it', () => {
  const { document } = page();
  assert.equal(document.querySelectorAll('[data-boot-picture] script').length, 0);
  assert.equal(document.querySelectorAll('[onclick]').length, 0);
  assert.equal(document.getElementById('secL'), null, 'the bar makes its own tiles (app-sections.js)');
  assert.equal(document.documentElement.getAttribute('data-shell'), 'phone', 'only what the look sets is carried over');
  assert.equal(document.documentElement.getAttribute('data-skin-frame'), 'borderless');
});
test('a link, another width, the desktop or no picture: the page starts as before; another desk: the bar and the orb only', () => {
  for (const o of [{ search: '?thread=x' }, { hash: '#x' }, { width: 800 }, { shell: 'desktop' }, { stored: null }, { stored: { v: 2 } }]) assert.equal(page(o).pictures(), 0, JSON.stringify(o));
  const other = page({ place: ['d2', 2] });
  assert.equal(other.pictures(), 1); assert.equal(other.P.short, false); assert.equal(other.document.querySelectorAll('[data-chopen]').length, 0);
});
test('the files every start reads one by one are asked for at once, and each is handed over once', async () => {
  const p = page();
  assert.deepEqual(p.asked, ['tweaks/catalog.json', 'core/core-features.json', 'core/slots.json']);
  assert.deepEqual({ ...await p.P.take('core/slots.json') }, { from: 'core/slots.json' });
  assert.equal(p.P.take('core/slots.json'), null);
});
test('an early read that hangs gives up after 6 s, so the one waiting for it asks again itself', async () => {
  const p = page({ stalled: true }), got = p.P.take('tweaks/catalog.json').then(() => 'read', () => 'gave up');
  assert.deepEqual(p.limits.map(l => l.ms), [6000, 6000, 6000]);
  p.limits.forEach(l => l.end()); assert.equal(await got, 'gave up');
});
test('only the chats it may hold are written to the phone: no word of another row, on screen or below it', () => {
  const p = page({ stored: null }), d = p.document, row = (id, text) => `<div class="ch-row-wrap"><button data-chopen="${id}">${text}</button></div>`;
  d.getElementById('track').innerHTML = `<section class="desk"><div class="win app-chats solo"><div class="chats"><div class="ch-list"><div class="ch-ptr"></div><div class="ch-scroll">${row('ok', 'Garden fence')}${row('secret', 'Private matter')}${row('low', 'Far below')}<button data-chopen="secret">Private matter</button></div></div></div></div></section>`;
  const at = (sel, r) => { d.querySelector(sel).getBoundingClientRect = () => ({ left: 0, right: 412, top: 0, bottom: 800, width: 412, height: 800, ...r }); };
  at('.win'); at('.ch-scroll'); [...d.querySelectorAll('.ch-row-wrap')].at(-1).getBoundingClientRect = () => ({ top: 1500 });
  d.documentElement.style[Symbol.iterator] = function* () {};
  p.P.save(new Set(['ok', 'low']));
  const text = p.store.get('wos.boot-picture.v1'); assert.ok(text, 'a picture is kept');
  assert.match(JSON.parse(text).desks, /Garden fence/);
  assert.doesNotMatch(text, /Private matter|secret/); assert.doesNotMatch(text, /Far below/, 'nor a row under the screen');
  p.P.save(new Set(['another'])); assert.doesNotMatch(p.store.get('wos.boot-picture.v1'), /Garden fence|Private matter/, 'no allowed chat on screen: no list');
});
test('a private main agent keeps nothing', () => {
  const p = page(); p.P.save(null);
  assert.equal(p.store.has('wos.boot-picture.v1'), false);
});

test('a private agent\'s chat is never allowed into the picture, not even under the id of a stored chat', () => {
  const ctx = vm.createContext({ readSnap: () => ({ sessions: [{ id: 'main1' }, { id: 'twin' }] }), readAgentSnap: () => ({ lists: { phil: { rows: [{ id: 'p1' }] }, was: { rows: [{ id: 'w1' }] } } }),
    AG: () => ({ get: id => ({ id, privacy: id === 'phil' ? 'standard' : 'private' }), isPrivate: a => a.privacy === 'private' }) });
  vm.runInContext(block(read('live.js'), '  function pictureIds(store) {') + '\nglobalThis.ids = pictureIds;', ctx);
  const ids = ctx.ids({ agentSessions: { phil: [{ id: 'p1' }], secret: [{ id: 'twin' }, { id: 'x' }], was: [{ id: 'w1' }] } });
  assert.deepEqual([...ids], ['main1', 'p1']);
});

/* ---- live.js: one repaint ---- */
function live() {
  const src = read('live.js'), timers = [], on = new Map();
  const ctx = vm.createContext({ console, Date, Map, Set, Math, window: {}, setTimeout: (f, ms) => { timers.push(f); return timers.length; }, clearTimeout() {},
    addEventListener: (t, f) => on.set(t, f), removeEventListener: t => on.delete(t) });
  const methods = src.slice(src.indexOf('    emit() {\n'), src.indexOf('    // Archived threads are read (James, 24 Oct 2026): Archive (Done'));
  vm.runInContext(`let bootQuiet = null; globalThis.L = { listeners: new Set(), ticks: 0, cached: true, error: '', onChange(fn) { this.listeners.add(fn); },\n${methods} };`, ctx);
  return { L: ctx.L, ctx, fire: t => on.get(t)?.(), run: () => { while (timers.length) timers.shift()(); } };
}
test('a reload into the list: the small reads wait for the first one, then everything is painted once', () => {
  const h = live(); let paints = 0, looks = new Set(); h.L.onChange(l => { paints++; looks.add(l.look); }); h.L.onChange(l => looks.add(l.look));
  h.L.quietBoot(); for (let i = 0; i < 6; i++) h.L.emit();
  assert.equal(paints, 0, 'the stored list is on screen already');
  h.L.cached = false; h.ctx.window.WosExperience = { loading: true }; h.L.emit();
  assert.equal(paints, 0, 'the switches still loading draw the same list again: they are waited for');
  h.ctx.window.WosExperience.loading = false; h.fire('wos:experience'); h.run();
  assert.equal(paints, 1); assert.equal(looks.size, 1, 'the groups worked out for one are there for the next'); assert.equal(h.L.look, null);
  h.L.emit(); assert.equal(paints, 2, 'from then on every change paints at once');
});
for (const [what, act] of [['a touch', h => h.fire('pointerdown')], ['a failed read', h => { h.L.error = 'offline'; h.L.emit(); }], ['too long a wait', h => h.run()]])
  test(`a reload into the list: ${what} ends the wait`, () => {
    const h = live(); let paints = 0; h.L.onChange(() => paints++); h.L.quietBoot(); h.L.emit(); act(h); h.run();
    assert.ok(paints >= 1); assert.equal(h.L.quiet(), false);
  });
test('a reload into the list: the change that ends the wait paints the list once, not twice', () => {
  const h = live(); let paints = 0; h.L.onChange(() => paints++); h.L.quietBoot(); h.L.cached = false; h.ctx.window.WosExperience = { loading: true }; h.L.emit();
  h.ctx.window.WosExperience.loading = false; h.L.emit(); h.run(); assert.equal(paints, 1);
});
test('without a stored list on screen nothing waits', () => {
  const h = live(); let paints = 0; h.L.onChange(() => paints++); h.L.cached = false; h.L.quietBoot(); h.L.emit(); assert.equal(paints, 1);
});

/* ---- sw.js: a file by its content ---- */
const v = body => createHash('sha1').update(body).digest('hex').slice(0, 12);
function worker() {
  const src = read('sw.js'), cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
  const store = new Map(), asked = [], server = { body: 'new' }, http = new Map();
  const cache = { keys: async () => [...store.keys()].map(url => ({ url })), delete: async k => store.delete(k.url), match: async k => store.get(k.url || k), put: async (k, r) => store.set(k.url || k, r) };
  const ctx = vm.createContext({ URL, Map, Set, Uint8Array, Promise, caches: { open: async () => cache }, CACHE: 'c', MAX_ENTRIES: 800, self: { crypto: globalThis.crypto },
    fetch: async (r, o = {}) => { const url = r.url || r; const kept = o.cache !== 'reload' && http.get(url); if (!kept) asked.push(url); return new Response(kept || server.body); } });
  vm.runInContext(cut('const versionOf', 'const SLOW_MS').replace(/^\/\/ A link that is up[\s\S]*$/m, '') + '\nglobalThis.out = { namedBy, prune, readStamped };', ctx);
  return { ...ctx.out, store, asked, server, http };
}
test('after a release the unchanged files keep their saved copy; only other versions of the files in use go', async () => {
  const w = worker(), at = 'https://box.test/wizard-os-home/';
  for (const u of ['a.js?v=1', 'a.js?v=2', 'b.js?v=1', 'skins/x.js?v=1', 'skins/x.js?v=3', 'desk-only.js?v=9', 'orb.png']) w.store.set(at + u, 1);
  await w.prune(w.namedBy('<script src="a.js?v=2"></script><link href="b.js?v=1">', at, [at + 'skins/x.js?v=3', at + 'a.js?v=1']));
  assert.deepEqual([...w.store.keys()].map(u => u.slice(at.length)), ['a.js?v=2', 'b.js?v=1', 'skins/x.js?v=3', 'desk-only.js?v=9', 'orb.png']);
});
test('a file that is not what its address names (a deploy under way) is asked for again and never kept as that file', async () => {
  const w = worker(), old = 'https://box.test/x.js?v=' + v('old'), now = 'https://box.test/x.js?v=' + v('new');
  assert.equal((await w.readStamped({ url: now })).good, true); assert.equal(w.asked.length, 1);
  assert.equal((await w.readStamped({ url: old })).good, false);
  w.http.set(old, 'new'); w.server.body = 'old'; // rolled back, and the browser still holds the wrong copy
  const r = await w.readStamped({ url: old }); assert.equal(r.good, true); assert.equal(await r.res.text(), 'old');
});

/* ---- styles ---- */
test('no `:has()` rule ends in "any element": it makes the browser re-style the whole page at every change', () => {
  const bad = [];
  for (const f of ['styles.css', ...readdirSync(new URL('../web/core/', import.meta.url)).filter(n => n.endsWith('.css')).map(n => 'core/' + n)]) {
    for (const [, sel] of read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[{}])\s*([^{}@]*:has\([^{}]*)\{/g)) {
      if (/data-shell="desktop"\]/.test(sel)) continue;
      if (/:has\((?:[^()]|\([^()]*\))*\)[^ >+~]*[ >+~]+(?:\*|:not\((?:[^()]|\([^()]*\))*\))\s*(?:,|$)/.test(sel.trim())) bad.push(`${f}: ${sel.trim()}`);
    }
  }
  assert.deepEqual(bad, []);
});
