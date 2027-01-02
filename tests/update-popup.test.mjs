// Home update pop-up (core/os-updates.js): the Settings update card's words and button on Home with ×, per-state
// dismiss, and the "Wizard update ready" banner stepping aside so only one notice shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { fixture as webUpdate } from './fixtures/web-update-harness.mjs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const ST = (o = {}) => ({ mode: 'ask', chosen: true, channel: 'stable', installed: '0.3.32', latest: '0.3.33', stable: '0.3.33', update_available: true, unpinned: false, checked: true, installing: false, interrupted: false, ...o });

const body = { kids: [], appendChild(e) { this.kids.push(e); } };
function el(tag) {
  return { tag, className: '', dataset: {}, style: {}, attrs: {}, innerHTML: '', listeners: {}, removed: false,
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this.listeners[t] = f; }, remove() { this.removed = true; body.kids = body.kids.filter(k => k !== this); } };
}
async function boot({ status, home = true, storage = new Map(), web, desktop = false, overlay = null, timers = [], now = null } = {}) {
  body.kids = [];
  const posts = [];
  const fetch = async (url, opts = {}) => {
    if (opts.method === 'POST') { posts.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ started: true }) }; }
    return { ok: true, json: async () => status };
  };
  const window = { innerHeight: 874, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) }, WizWebUpdate: web };
  if (desktop) window.__wux = { homeOpen: home, ws: [{ wins: home ? [] : [1] }], cur: 0, toast() {} };
  else window.__wos = { idx: home ? 0 : 1, sheet: null, desks: [{ wins: [] }], toast() {} };
  const document = { body, hidden: false, currentScript: { src: 'https://box/wizard-os-home/core/os-updates.js' },
    createElement: el, querySelector: sel => sel === '#dock, .dock' ? { getBoundingClientRect: () => ({ top: 790, height: 84 }) } : overlay && sel.includes(overlay) ? {} : null, addEventListener() {} };
  const D = now ? { now: () => now.t } : Date;
  new Function('window', 'document', 'fetch', 'location', 'setInterval', 'clearInterval', 'Date', src)(window, document, fetch, { href: 'https://box/wizard-os-home/', reload() {} }, (f, ms) => { timers.push({ f, ms }); return 0; }, () => {}, D);
  await tick(); await tick(); await tick();
  return { U: window.WosUpdates, window, storage, posts, setStatus: v => { status = v; }, pop: () => body.kids.find(k => k.className === 'osu-pop' && !k.removed) };
}
const tapGo = pop => pop.listeners.click({ target: { closest: s => s === '[data-osu]' ? { dataset: { osu: 'apply' } } : null } });
const tapX = pop => pop.listeners.click({ target: { closest: s => s === '[data-osu-dismiss]' ? {} : null } });

test('pop-up shows Update with the same words and button as the Settings card', async () => {
  const b = await boot({ status: ST() });
  b.U.popup();
  const p = b.pop(); assert.ok(p, 'pop-up on Home');
  assert.match(p.innerHTML, /<b>Update available: 0\.3\.33<\/b><span>Takes 10–20 minutes<\/span><\/div><button type="button" class="osu-pop-go" data-osu="apply" >Update now<\/button>/);
  assert.match(b.U.cardHtml(), /<b data-osu-title>Update available: 0\.3\.33<\/b><span>Takes 10–20 minutes<\/span>[^]*>Update now<\/button>/, 'same words in Settings');
  assert.match(p.innerHTML, /data-osu-dismiss aria-label="Dismiss">×/);
  tapGo(p); await tick();
  assert.deepEqual(b.posts, [{ action: 'apply' }], 'tapping Update does what Settings does');
});
test('interrupted says Try again; up to date, updating and unpinned show no pop-up', async () => {
  const f = await boot({ status: ST({ interrupted: true }) }); f.U.popup();
  assert.match(f.pop().innerHTML, /WizardOS update didn’t finish.*Try again/s);
  for (const s of [ST({ update_available: false, latest: '0.3.32' }), ST({ installing: true }), ST({ unpinned: true })]) {
    const n = await boot({ status: s }); n.U.popup();
    assert.equal(n.pop(), undefined, JSON.stringify(s));
  }
});
test('× hides it for that release only; it survives a page reload; a newer release brings it back; never off Home', async () => {
  const storage = new Map();
  const b = await boot({ status: ST(), storage }); b.U.popup();
  tapX(b.pop());
  assert.equal(b.pop(), undefined); assert.equal(storage.get('wos.osu.dismissed'), 'behind:0.3.33');
  b.U.popup(); assert.equal(b.pop(), undefined, 'stays dismissed for the same release');
  const again = await boot({ status: ST(), storage }); again.U.popup();
  assert.equal(again.pop(), undefined, 'dismissal survives a reload of the page');
  const newer = await boot({ status: ST({ latest: '0.3.34' }), storage }); newer.U.popup();
  assert.equal(newer.pop()?.dataset.key, 'behind:0.3.34', 'a newer release shows again');
  const away = await boot({ status: ST(), home: false }); away.U.popup();
  assert.equal(away.pop(), undefined, 'not on Home: no pop-up');
  const desk = await boot({ status: ST(), desktop: true }); desk.U.popup();
  assert.equal(desk.pop()?.dataset.shell, 'desktop', 'desktop Home shows it too, placed by CSS');
});
test('only one notice: the old web banner steps aside while the pop-up carries the reload, and after its ×', async () => {
  const storage = new Map();
  const web = { pending: true, version: 'v:abc', render() {}, armed: false };
  const b = await boot({ status: ST({ update_available: false, latest: '0.3.32' }), web, storage }); b.U.popup();
  const drawn = b.pop().className;
  assert.match(b.pop().innerHTML, /<b>Wizard update ready<\/b><span>Takes a few seconds<\/span>[^]*data-osu="reload" >Update</);
  assert.equal(b.U.ownsReload(), true);
  tapX(b.pop()); assert.equal(storage.get('wos.osu.dismissed'), 'reload:v:abc');
  assert.equal(b.U.ownsReload(), true, 'dismissed: the old banner does not come back for the same build');
  const off = await boot({ status: ST({ update_available: false }), web, home: false }); off.U.popup();
  assert.equal(off.U.ownsReload(), false, 'off Home and not dismissed: the old banner keeps telling');
  // the old banner's real render() step: while the pop-up owns the reload the banner goes and nothing is drawn
  const w = readFileSync(new URL('../web/core/web-update.js', import.meta.url), 'utf8');
  for (const owns of [true, false]) {
    const gone = [];
    const R = runRecording(`this.f = () => {\n${between(w, '    if (window.WosUpdates?.ownsReload?.()', '\n')}\n  return 'drawn';\n};`,
      { window: { WosUpdates: { ownsReload: () => owns } }, gone: () => gone.push('dvWeb'), hiddenBuild: '', printNow: 'v:abc' });
    assert.equal(R.f(), owns ? undefined : 'drawn', owns ? 'owned: not drawn' : 'not owned: the banner draws'); assert.deepEqual(gone, owns ? ['dvWeb'] : []);
  }
  // the pop-up keys its dismiss on the build the banner would reload to (WizWebUpdate.version, the real file)
  const wu = webUpdate(); await wu.update(); assert.equal(wu.web.version, 'v:' + 'b'.repeat(40), 'the new build (the same v:<build> the dismiss key above carries)');
  const css = readFileSync(new URL('../web/core/update-banner.css', import.meta.url), 'utf8');
  const page = createDocument(), pop = page.createElement('div'); pop.className = drawn; page.body.appendChild(pop);
  assert.match(cascade(pop, css)['--wz-text']?.value || '', /^var\(--ink/, 'the pop-up as drawn is styled with --wz-* tokens');
});
test('desktop: the pop-up never sits above an open overlay (palette, keys, Inbox, Usage, Settings)', async () => {
  for (const o of ['#palette', '#keys', '#inbox', '.usage-ov', '.dsettings']) {
    const b = await boot({ status: ST(), desktop: true, overlay: o }); b.U.popup();
    assert.equal(b.pop(), undefined, o);
  }
});
test('Home hears about a new release without a reload: the status is re-read every 10 minutes', async () => {
  const now = { t: 1e6 }, timers = [];
  const b = await boot({ status: ST({ update_available: false, latest: '0.3.32' }), timers, now }); b.U.popup();
  assert.equal(b.pop(), undefined);
  b.setStatus(ST());
  const tick = timers.find(t => t.ms === 60e3); assert.ok(tick, 'a one-minute tick');
  now.t += 5 * 60e3; tick.f(); await tick0(); b.U.popup(); assert.equal(b.pop(), undefined, 'not before 10 minutes');
  now.t += 5 * 60e3; tick.f(); await tick0(); await tick0(); b.U.popup();
  assert.match(b.pop().innerHTML, /Update available:/);
});
const tick0 = () => new Promise(r => setTimeout(r, 0));
test('the stock module reads no personal release file and has no release-layer states', () => {
  assert.doesNotMatch(src, /my-release|\bmine\b|Propose|behind > 0|data-mine/);
});

// Two kinds of update, two names (Miguel, 27 Oct 2026): "WizardOS" means only the box's own install; the screens'
// update is already here and a tap away, in plain words (James, 1 Dec 2026, wizard-ux#2283: "Wizard update ready" · Update). Automatic says when it will install; Ask me says how long it takes.
test('words: the interface never says WizardOS; WizardOS says overnight (Automatic) or how long (Ask me)', async () => {
  const fs = await import('node:fs');
  const web = fs.readFileSync(new URL('../web/core/web-update.js', import.meta.url), 'utf8');
  const shown = (web.match(/'[^'\n]*'|`[^`\n]*`/g) || []).filter(x => /WizardOS/.test(x));
  assert.ok(!shown.length, 'no interface notice string names WizardOS: ' + shown.join(', '));
  // the reload burst the interface draws (real web-update.js burst()) says Updating
  const doc = createDocument();
  runRecording(`${block(web, "  function burst(word = 'Updating') {")}\nburst();`, { document: doc, Array, Math });
  assert.match(doc.querySelector('.wos-burst .wb-text')?.textContent || '', /^Updating/);
  // the real cards (core/os-updates.js card()) in each state
  const cardOf = async (status, web) => (await boot({ status, web })).U.card();
  const pick = c => c && { title: c.title, line: c.line, action: c.action, label: c.label };
  assert.deepEqual(pick(await cardOf(ST(), { pending: true })), { title: 'Wizard update ready', line: 'Takes a few seconds', action: 'reload', label: 'Update' }, 'the interface: plain words, never WizardOS');
  assert.deepEqual(pick(await cardOf(ST())), { title: 'Update available: 0.3.33', line: 'Takes 10–20 minutes', action: 'apply', label: 'Update now' }, 'Ask me says how long');
  assert.equal((await cardOf(ST({ quick: true }))).line, 'Takes about 2 minutes', 'about 2 minutes only when the App Manager says quick');
  assert.equal((await cardOf(ST({ quick: 'yes' }))).line, 'Takes 10–20 minutes');
  assert.deepEqual(pick(await cardOf(ST({ mode: 'auto' }))), { title: 'Update available: 0.3.33', line: 'Installs tonight when it’s quiet', action: 'apply', label: 'Update now' }, 'Automatic says when');
});

// While WizardOS updates, its card wins over the interface reload (wizard-ux#3391): the update replaces the interface's
// files halfway, and "Wizard update ready · Update" then reloaded the page in the middle of it.
const WEB = () => ({ pending: true, version: 'v:abc', drawn: 0, render() { this.drawn++; }, armed: false });
const shown = b => b.U.cardHtml() + b.U.html({ aboutTab: 'system' });
test('a running update wins over a waiting interface: card, About row and pop-up, also while nothing answers', async () => {
  for (const s of [{ installing: true }, { installing: true, quick: true }, { installing: true, draining: true }, { draining: true }]) {
    let status = ST(s); const web = WEB(), now = { t: 1e9 }, b = await boot({ status, web, now });
    const check = why => {
      assert.equal(b.U.card().state, 'building', why); b.U.popup(); assert.equal(b.pop(), undefined, `${why}: no pop-up`);
      assert.match(b.U.cardHtml(), /data-osu-card="building"[^>]*><i class="osu-ring" aria-hidden="true"><\/i><div class="osu-tx"><b data-osu-title>Updating WizardOS…</, why);
      assert.match(b.U.html({ aboutTab: 'system' }), /data-osr="os"[^]*osu-ring[^]*Updating WizardOS…/, why);
      assert.doesNotMatch(shown(b), /Wizard update ready|data-osu="reload"/, why);
    };
    check(JSON.stringify(s));
    b.setStatus({ error: 'down' }); await b.U.load(true); assert.ok(b.U.issue); check('the App Manager restarts');
    // Never for good: a box that stays silent half an hour stops saying so.
    now.t += 31 * 60e3; assert.equal(b.U.card().state, 'reload', 'silent for 31 minutes');
    const drawn = web.drawn; b.setStatus(ST({ update_available: false, latest: '0.3.32' })); await b.U.load(true);
    assert.equal(b.U.card().state, 'reload', 'over: the new interface is offered again'); assert.ok(web.drawn > drawn, 'and its slim notice is asked to draw again');
    assert.match(shown(b), /Wizard update ready/); assert.doesNotMatch(shown(b), /osu-ring/);
  }
});
test('an update that only waits for Wizard, or finished, leaves the interface its Update', async () => {
  for (const s of [{}, { when_idle: { target: '0.3.33' } }, { interrupted: true }]) assert.equal((await boot({ status: ST(s), web: WEB() })).U.card().state, 'reload', JSON.stringify(s));
});
test('an outage answer (502) is not a new interface', async () => {
  for (const file of [true, false]) {   // a box with ux-version.txt, and one that only has headers
    let down = false; const session = new Map();
    const page = createDocument(); page.currentScript = { src: 'https://box.test/w/core/web-update.js' };
    const w = { WizAppServices: null }; const src = readFileSync(new URL('../web/core/web-update.js', import.meta.url), 'utf8');
    const reply = u => down ? { ok: false, status: 502, headers: new Headers() } : /ux-version/.test(u) && !file ? { ok: false, status: 404, headers: new Headers() }
      : { ok: true, status: 200, text: async () => 'a'.repeat(40), json: async () => ({}), headers: new Headers({ etag: 'one' }) };
    new Function('window', 'document', 'fetch', 'location', 'navigator', 'sessionStorage', src)(w, page, async u => reply(String(u)), new URL('https://box.test/w/index.html'), { onLine: true }, { getItem: k => session.get(k) ?? null, setItem: (k, v) => session.set(k, v) });
    await w.WizWebUpdate.check(true); down = true; await w.WizWebUpdate.check(true);
    assert.equal(w.WizWebUpdate.pending, false, file ? 'with ux-version.txt' : 'from headers');
  }
});
