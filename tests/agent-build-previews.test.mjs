// Apps the agent built open beside their chat as previews (Jan, 26 Nov 2026; on for everyone, humanitylabs-org/
// wizard-ux#2410; the App Manager runs them under store-install/_previews). Runs the real code: core/chats-threadpaint.js
// (one row per app at the end of the chat, the newest link wins), core/chats-attach.js turnHtml (the reply drops its
// build link and hand-over sentence, Copy keeps them) and core/apps.js (a preview is out of Apps, search and pickers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { partBody, withParts } from './fixtures/chats-parts.mjs';
import { jobSelection } from '../web/store/store-install.js';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SHA1 = 'a'.repeat(64), SHA2 = 'b'.repeat(64), SHA3 = 'c'.repeat(64);
const link64 = id => `https://w.example/wizard-os-home/?view=install&build=${id}&sha256=${'d'.repeat(64)}`;
const link = (id, sha) => `https://wizard.example-tailnet.ts.net:8796/wizard-os-home/?view=install&build=${id}&sha256=${sha}`;

// ── chats-threadpaint.js: the preview rows ───────────────────────────────────────────────────────────────────────────
function paint({ previews = {}, installed = [] } = {}) {
  const opened = new Map();
  const win = { WizCore: { appPreviews: () => previews, appMetadata: id => (installed.includes(id) ? { name: id } : null) } };
  const ctx = { window: win, document: { hidden: true, addEventListener() {}, querySelectorAll: () => [] }, CSS: { escape: s => s },
    localStorage: { getItem: k => opened.get(k) ?? null, setItem: (k, v) => opened.set(k, v) }, location: { href: 'https://wizard.example/', pathname: '/' },
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), setTimeout, URL, Map, Date, console };
  vm.createContext(ctx);
  const body = partBody('threadpaint');
  return vm.runInContext(`(() => { ${body}\n return { chatBuilds, previewFor, pvBar, pvSel, pvThread, PV }; })()`, ctx);
}
const turns = [
  { a: { at: 10, text: `Here is Iron Throne.\n\n${link('iron-throne', SHA1)}\nTap Install to add it to your Apps.` } },
  { a: { at: 20, text: `Tally Counter, first try.\n${link('tally-counter', SHA2)}` } },
  { a: { at: 30, text: 'Not an app reply.' } },
  { a: { at: 40, text: `Tally Counter, now with reset.\n${link('tally-counter', SHA3)}` } },
];

test('one row per app built in the chat, in first-seen order, each at its newest link', () => {
  const P = paint();
  const b = P.chatBuilds(turns);
  assert.deepEqual(JSON.parse(JSON.stringify(b.map(x => [x.id, x.sha]))), [['iron-throne', SHA1], ['tally-counter', SHA3]]);
});

test('a running preview of this chat gets Open · Save to my apps; a saved app gets Open', () => {
  const P = paint({ previews: { 'tally-counter': { session: 't1', sha256: SHA3 } }, installed: ['iron-throne'] });
  P.previewFor({ thread: 't1' }, turns);
  const bar = P.pvBar('t1');
  assert.equal((bar.match(/class="ch-pvrow"/g) || []).length, 2, bar);
  assert.match(bar, /^<div class="ch-preview" role="status" aria-label="Apps built in this chat" data-pv-bar="t1">/);
  assert.ok(bar.indexOf('iron-throne') < bar.indexOf('tally-counter'), 'rows keep the order the apps first appeared');
  assert.match(bar, /<b>iron-throne<\/b> · in your apps<\/span><button type="button" data-pv-open="t1\niron-throne">Open<\/button>/);
  assert.match(bar, /<b>Tally Counter<\/b> · preview<\/span><button type="button" data-pv-open="t1\ntally-counter">Open<\/button><button type="button" class="pv-save" data-pv-save="t1\ntally-counter">Save to my apps<\/button>/);
  assert.equal(P.PV.get('t1\ntally-counter').sha, SHA3, 'the newest link wins');
  assert.equal(P.pvBar('t2'), '', 'another chat shows no rows');
});

test('a preview start posts the build and follows the job the App Manager reports for that same build', () => {
  const sel = paint().pvSel({ id: 'tally-counter', sha: SHA3 });
  assert.deepEqual({ ...sel }, { source: 'build', build: 'tally-counter', sha256: SHA3, operation: 'preview' });
  // followInstall (store-install.js) accepts the finished job only when its selection equals jobSelection(sel)
  assert.deepEqual(jobSelection(sel), { source: 'build', repo: 'local/tally-counter', commit: SHA3.slice(0, 40), operation: 'preview' });
});

// Agent chat parity (AGENTS.md): thread ids are unique per agent only. The main agent and a host-profile, container and
// restricted agent each have a chat with the SAME thread id; each one's preview belongs to that chat alone, recorded as
// the bare thread id for the main agent and `<agent>:<thread>` for a routed one (the App Manager's `session`).
const KINDS = { main: '', 'host-profile': 'qa-host-profile', container: 'qa-container', restricted: 'qa-restricted' };
for (const [kind, agent] of Object.entries(KINDS)) test(`main versus routed: a ${kind} chat shows only its own preview, even with the same thread id`, () => {
  const own = agent ? `${agent}:sid` : 'sid';
  assert.equal(paint().pvThread('sid', agent), own);
  for (const [other, oagent] of Object.entries(KINDS)) {
    const theirs = oagent ? `${oagent}:sid` : 'sid';
    const P = paint({ previews: { 'tally-counter': { session: theirs, sha256: SHA3 } }, installed: ['iron-throne'] });
    P.previewFor({ thread: 'sid', agent }, turns, agent);
    const bar = P.pvBar(own);
    assert.match(bar, /<b>iron-throne<\/b> · in your apps/, `${kind}: a saved app shows in every chat that built it`);
    if (other === kind) {
      assert.match(bar, new RegExp(`<b>Tally Counter</b> · preview</span><button type="button" data-pv-open="${own}\ntally-counter">Open</button><button type="button" class="pv-save" data-pv-save="${own}\ntally-counter">Save to my apps</button>`), `${kind}: its own preview`);
    } else {
      assert.match(bar, new RegExp(`<b>Tally Counter</b> · preview in another chat</span><button type="button" data-pv-open="${own}\ntally-counter">Open</button></div>`), `${kind}: ${other}'s preview of a same-id chat is not this chat's`);
      assert.ok(!bar.includes('Save to my apps'), `${kind}: only the chat that owns the preview saves it`);
      assert.equal(P.pvBar(theirs), '', `${kind}: nothing is drawn for ${other}'s chat from this one`);
    }
  }
});

test('main versus routed: a new preview from a routed chat is started for that agent\'s chat', () => {
  for (const [kind, agent] of Object.entries(KINDS)) {
    const P = paint({ previews: {}, installed: [] });
    P.previewFor({ thread: 'sid', agent }, turns.slice(1), agent);
    const own = agent ? `${agent}:sid` : 'sid';
    assert.deepEqual([...P.PV.keys()], [`${own}\ntally-counter`], `${kind}: the start (session ${own}) belongs to this chat`);
  }
});

test("another chat's preview of the same app stays with that chat", () => {
  const P = paint({ previews: { 'tally-counter': { session: 'other', sha256: SHA3 } }, installed: ['iron-throne'] });
  P.previewFor({ thread: 't1' }, turns);
  const bar = P.pvBar('t1');
  assert.match(bar, /<b>Tally Counter<\/b> · preview in another chat<\/span><button type="button" data-pv-open="t1\ntally-counter">Open<\/button><\/div>/, 'this chat can still open it');
  assert.ok(!bar.includes('Save to my apps') && !bar.includes('data-pv-retry'), 'Save stays with the chat that owns it; nothing is started here');
  assert.equal(P.PV.get('t1\ntally-counter').state, 'elsewhere');
});

test('a preview whose app never answers is reported as failed with Try again, not opened', () => {
  const src = read('web/core/chats-threadpaint.js');
  assert.match(src, /if \(!\(await pvReady\(b\.id\)\)\) throw new Error\('The app did not answer yet\. Try again in a moment\.'\);\n {6}pvSet\(\{ thread, id: b\.id, sha: b\.sha, state: 'ready' \}\);/);
});

test('an app id as long as a build link allows (64) opens through the deep link', () => {
  const dl = read('web/core/deeplink.js');
  const id = 'a'.repeat(64);
  const parse = dl.match(/const open = \(q\.get\('open'\) \|\| ''\)\.trim\(\); if \(!out\.session && !out\.view && \((\/[^/]+\/i)\.test\(open\)/);
  assert.ok(parse, 'the ?open= parser');
  assert.ok(new RegExp(parse[1].slice(1, -2), 'i').test(id), '64-character id accepted');
  const got = paint().chatBuilds([{ a: { at: 1, text: link64(id) } }]);
  assert.equal(got[0].id, id);
});

test('renderThread adds the rows right after the transcript', () => {
  const src = read('web/core/chats-threadpaint.js');
  assert.match(src, /msgs \+= syncStream\(w, c, turns, TAG\);\n {4}if \(turns\) \{ const pvAgent = winAgent\(w\) \|\| TAG \|\| ''; previewFor\(w, turns, pvAgent\); msgs \+= pvBar\(pvThread\(w\.thread, pvAgent\)\); \}\n/);
});

// ── chats-attach.js turnHtml: the reply text ─────────────────────────────────────────────────────────────────────────
const kitCtx = { window: null, URL, Intl, Date, navigator: {}, location: { origin: 'https://wizard.example', href: 'https://wizard.example/' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] }, addEventListener() {}, setTimeout, clearTimeout };
kitCtx.window = kitCtx; modelContext(kitCtx); vm.runInContext(read('web/core/chat-kit.js'), kitCtx); vm.runInContext(read('web/core/action-cards.js'), kitCtx);
const KIT = kitCtx.WosChat, AC = kitCtx.WosActionCards;
const chats = withParts(read('web/core/chats.js'));
const line = start => { const a = chats.indexOf(start); assert.ok(a >= 0, start); return chats.slice(a, chats.indexOf('\n', a) + 1); };
const slice = (start, end) => { const a = chats.indexOf(start), b = chats.indexOf(end, a); assert.ok(a >= 0 && b > a, `${start} .. ${end}`); return chats.slice(a, b); };
function reply(content, tweaks) {
  const ctx = { getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: { documentElement: { dataset: { tweaks } } }, window: { WizConfig: { agent: () => 'Fixture' } }, KIT: { time: { full: String, stamp: String }, tapsOf: KIT.tapsOf }, esc: KIT.esc, md: KIT.md, PW: null,
    WosActionCards: AC, replyCard: () => '', msgIds: () => '', quoteBtn: () => '', userMedia: () => '', mediaBlock: () => '', clip: s => s, CHECK_SVG: '', COPY_SVG: '', SHARE_SVG: '', noteHtml: () => '', runContextHtml: () => '' };
  modelContext(ctx);
  vm.runInContext(`${['  const regenOn = ', '  const summaryOn = ', '  const SUMMARY_WORDS = ', '  const summaryOf = ', '  const summaryStartsOpen = ', '  const leadText = ', '  const COG_SVG = ', '  const CHEV_SVG = ', '  const timeTag = '].map(line).join('')}${slice('  function turnHtml(', '  const turnAt = ')}this.turnHtml = turnHtml;`, ctx);
  const tns = KIT.parseRows([{ role: 'user', timestamp: 1, content: 'Build me a tally counter' }, { id: 7, role: 'assistant', timestamp: 2, content }]);
  const c = { texts: [], rbPicks: AC.replyPicks(tns, 'qa-sid') };
  return { html: tns.map((tn, i, all) => ctx.turnHtml(c, tn, i === all.length - 1, false, null, null, true, '')).join(''), texts: c.texts };
}
const HANDOVER = `Tally Counter counts taps, big and green.\n\n${link('tally-counter', SHA3)}\nIt opens next to this chat as a preview; save it to your apps when you like it.`;

test('the reply hides the build link and the hand-over sentence; Copy keeps the full text', () => {
  const { html, texts } = reply(HANDOVER, 'wizard/desktop-chats');
  assert.ok(html.includes('Tally Counter counts taps, big and green.'));
  assert.ok(!html.includes('view=install'), 'no build link on screen');
  assert.ok(!html.includes('opens next to this chat'), 'no hand-over sentence');
  assert.ok(!reply(`Done.\n${link('x', SHA1)}\nTap Install to add it to your Apps.`, '').html.includes('Tap Install'), 'the older hand-over goes too');
  assert.ok(texts.some(t => t.includes('view=install') && t.includes('opens next to this chat')), 'Copy and Share keep every word');
});

test('a reply without a build link is unchanged', () => {
  assert.equal(reply('Plain words, no link.', 'wizard/desktop-chats').html, reply('Plain words, no link.', '').html);
});

test('blank lines inside a code block (no build link) are preserved, even with triple newlines', () => {
  const { html } = reply('```\nalpha\n\n\nbeta\n```', '');
  assert.match(html, /<pre><code[^>]*>alpha\n\n\nbeta/, `expected the fence's blank lines kept, got: ${html}`);
  assert.ok(!html.includes('view=install'));
});

// ── apps.js: a preview is out of Apps, search and pickers ────────────────────────────────────────────────────────────
function apps({ previews }) {
  const store = new Map([['wz.app-previews.v1', JSON.stringify(previews)]]);
  const win = { WizCore: {}, location: { origin: 'http://x', pathname: '/' }, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } };
  const fetches = [];
  const ctx = { window: win, document: { addEventListener() {}, hidden: false, documentElement: { dataset: {} } }, CustomEvent: class { constructor(type) { this.type = type; } },
    localStorage: win.localStorage, location: win.location, addEventListener() {}, fetch: async u => { fetches.push(String(u)); return { ok: false, status: 404 }; }, setTimeout, clearTimeout, console };
  vm.createContext(ctx);
  win.WizCore.norm = s => String(s || '').toLowerCase();
  vm.runInContext(read('web/core/apps.js'), ctx);
  return { W: win.WizCore, fetches };
}

test('a preview is a maintenance app (hidden from Apps, search and pickers) and _previews is read', () => {
  const { W, fetches } = apps({ previews: { 'tally-counter': { session: 't1', sha256: SHA3 } } });
  assert.equal(W.isMaintenanceApp({ id: 'tally-counter' }), true);
  assert.equal(W.isMaintenanceApp({ id: 'iron-throne' }), false);
  assert.equal(W.isMaintenanceApp({ id: 'wizard-supervisor' }), true);
  assert.ok(fetches.includes('/wizard-os-home/store-install/_previews'));
});

// The switch is gone on both sides (James's yes, ux#2410). The App Manager half went first:
// humanitylabs-org/wizard-app-manager#1504 (merged, 839e42ab) deleted its previews_on/PREVIEWS_SWITCH gate, so
// store-install/_previews always answers and every build link starts a preview with no box switch to set.
// So the id leaves the shell catalog (and the box-switch list) and is cleared from stored state like any retired switch.
test('wizard/agent-build-previews is no longer a switch anywhere in the shell: on for everyone', () => {
  const catalog = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(catalog).includes('wizard/agent-build-previews'));
  const exp = readFileSync(new URL('../web/core/experience.js', import.meta.url), 'utf8');
  const gone = exp.match(/const GONE = \[([^\]]*)\]/)[1];
  assert.ok(gone.includes("'wizard/agent-build-previews'"), 'stored on/off values for the old switch are cleared');
});
