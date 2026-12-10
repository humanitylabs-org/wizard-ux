// Install beside an agent's build handoff (humanitylabs-org/wizard-ux#2715, switch wizard/build-install-action, off by
// default). Runs the real code: core/chats-attach.js turnHtml with buildInstallHtml/trustedBuild (the reply's action
// row) and the tap's line in core/chats-bind.js (it opens the Store's Install sheet through the shell's deep link and
// sends nothing). Browser proof on phone and desktop: tests/qa-build-install-action.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withParts } from './fixtures/chats-parts.mjs';
import { freshDevice } from './fixtures/w1-experience.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ID = 'wizard/build-install-action', ORIGIN = 'https://wizard.example';
const OLD = 'a'.repeat(64), NEW = 'b'.repeat(64);
const link = (sha, id = 'tally-counter', host = '') => `${host}/wizard-os-home/?view=install&build=${id}&sha256=${sha}`;

const kitCtx = { window: null, URL, Intl, Date, navigator: {}, location: { origin: ORIGIN, href: ORIGIN + '/' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] }, addEventListener() {}, setTimeout, clearTimeout };
kitCtx.window = kitCtx; modelContext(kitCtx); vm.runInContext(read('web/core/chat-kit.js'), kitCtx); vm.runInContext(read('web/core/action-cards.js'), kitCtx);
const KIT = kitCtx.WosChat, AC = kitCtx.WosActionCards;
const chats = withParts(read('web/core/chats.js'));
const line = start => { const a = chats.indexOf(start); assert.ok(a >= 0, start); return chats.slice(a, chats.indexOf('\n', a) + 1); };
const slice = (start, end) => { const a = chats.indexOf(start), b = chats.indexOf(end, a); assert.ok(a >= 0 && b > a, `${start} .. ${end}`); return chats.slice(a, b); };

// The thread as the shell paints it: every turn through turnHtml, c.binTurns set as renderThread sets it.
function thread(rows, { on = true } = {}) {
  const ctx = { getComputedStyle: () => ({ getPropertyValue: () => '' }), location: { origin: ORIGIN },
    document: { documentElement: { dataset: { tweaks: on ? `wizard/desktop-chats ${ID}` : 'wizard/desktop-chats' } } }, window: { WizConfig: { agent: () => 'Fixture' } },
    KIT: { time: { full: String, stamp: String }, tapsOf: KIT.tapsOf }, esc: KIT.esc, md: KIT.md, PW: null,
    WosActionCards: AC, replyCard: () => '', msgIds: () => '', quoteBtn: () => '', userMedia: () => '', mediaBlock: () => '', clip: s => s, CHECK_SVG: '', COPY_SVG: '', SHARE_SVG: '', noteHtml: () => '', runContextHtml: () => '' };
  modelContext(ctx);
  vm.runInContext(`${['  const regenOn = ', '  const SUMMARY_WORDS = ', '  const summaryOf = ', '  const summaryStartsOpen = ', '  const leadText = ', '  const COG_SVG = ', '  const CHEV_SVG = ', '  const timeTag = '].map(line).join('')}${slice('  function turnHtml(', '  const turnAt = ')}this.turnHtml = turnHtml;`, ctx);
  const tns = KIT.parseRows(rows.map((r, i) => ({ id: i + 1, timestamp: i + 1, ...r })));
  const c = { texts: [], rbPicks: AC.replyPicks(tns, 'sid'), binTurns: tns };
  return [...tns].map((tn, i, all) => ctx.turnHtml(c, tn, i === all.length - 1, false, null, null, true, ''));
}
const acts = html => [...html.matchAll(/<button type="button" class="ch-binst"([^>]*)>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<\/button>/g)].map(m => [m[2], m[1].trim()]);

const BUILD_CHAT = [
  { role: 'user', content: 'Build me a tally counter' },
  { role: 'assistant', content: `Tally Counter is ready.\n\n${link(OLD)}\nTap Install to add it to your Apps.` },
  { role: 'user', content: `Make it count down too. The old one: ${link(OLD)}` },
  { role: 'assistant', content: `Tally Counter now counts down.\n\n${link(NEW)}\nTap Install to add it to your Apps.` },
];

test('switch on: the newest handoff gets one Install, the older one says Out of date, the owner\'s own message nothing', () => {
  const out = thread(BUILD_CHAT); // two turns: each the owner's message and the reply to it
  assert.deepEqual(out.map(acts), [[['Out of date', 'data-binst-stale disabled title="This app changed: the newer link is further down this chat"']],
    [['Install', `data-binst="tally-counter" data-binst-sha="${NEW}" aria-label="Install tally-counter" title="Install this app"`]]]);
  const own = out[1].slice(0, out[1].indexOf('<div class="msg a'));
  assert.ok(own.includes('view=install') && !own.includes('ch-binst'), 'the owner\'s own message with the old link gets nothing');
  const rep = out[1].slice(out[1].indexOf('<div class="msg a'));
  assert.match(rep, /<div class="mmeta">[\s\S]*data-mcopy="\d+"[\s\S]*data-mshare="\d+"[\s\S]*<button type="button" class="ch-binst" data-binst="tally-counter"/, 'Install sits in the reply\'s own action row, after Copy and Share');
  assert.ok(!rep.includes('view=install'), 'the link itself still never shows as text');
});

test('switch off: the same chat renders exactly as before (no Install anywhere)', () => {
  const off = thread(BUILD_CHAT, { on: false });
  assert.ok(off.every(h => !h.includes('ch-binst')));
  // With the switch on only the Install/Out of date buttons are added; everything else is byte for byte the same.
  assert.deepEqual(thread(BUILD_CHAT).map(h => h.replace(/<button type="button" class="ch-binst"[\s\S]*?<\/button>/g, '')), off);
});

test('this Wizard\'s own full address counts; another origin, a quote, a bad hash, words around it or extra fields never do', () => {
  const one = content => acts(thread([{ role: 'user', content: 'Build it' }, { role: 'assistant', content }])[0]);
  assert.deepEqual(one(`Here:\n\n${link(NEW, 'tally-counter', ORIGIN)}`).map(a => a[0]), ['Install'], 'this origin');
  assert.deepEqual(one(`Here:\n\n<${link(NEW)}>`).map(a => a[0]), ['Install'], 'an autolink');
  assert.deepEqual(one(`Here:\n\n\`${link(NEW)}\``).map(a => a[0]), ['Install'], 'inline code');
  for (const [why, content] of [
    ['another origin', `Here:\n\n${link(NEW, 'tally-counter', 'https://other.example')}`],
    ['another port', `Here:\n\n${link(NEW, 'tally-counter', ORIGIN + ':8443')}`],
    ['plain http', `Here:\n\n${link(NEW, 'tally-counter', 'http://wizard.example')}`],
    ['a quote', `You sent:\n> ${link(NEW)}`],
    ['a short hash', `Here:\n\n${link('abc')}`],
    ['an upper-case hash', `Here:\n\n${link('B'.repeat(64))}`],
    ['words around it', `See ${link(NEW)} when you like.`],
    ['an extra field', `Here:\n\n${link(NEW)}&from=me`],
    ['a bad app id', `Here:\n\n${link(NEW, '-tally')}`],
    ['a markdown link', `[Install](${link(NEW)})`],
  ]) assert.deepEqual(one(content), [], why);
  assert.deepEqual(acts(thread([{ role: 'user', content: link(NEW) }])[0]), [], 'the owner\'s own message');
});

test('two apps in one chat: each newest handoff gets its own Install', () => {
  const out = thread([{ role: 'user', content: 'One' }, { role: 'assistant', content: `One.\n${link(OLD, 'app-one')}` }, { role: 'user', content: 'Two' }, { role: 'assistant', content: `Two.\n${link(NEW, 'app-two')}` }]);
  assert.deepEqual(out.map(h => acts(h).map(a => a[0])), [['Install'], ['Install']]);
});

// Agent chat parity (AGENTS.md): the main agent's chat and a host-profile, container and restricted agent's chat load
// through their own routes in tests/qa-build-install-action.cjs (the production shell, each read with ?agent=<id>; each
// gets one Install, the Store's sheet and no install request). Here: the action reads only the reply's own text and
// this chat's turns, so a routed agent's rows (which carry their agent) render the same single Install.
test('main versus routed rows: the same single Install and Out of date', () => {
  const main = thread(BUILD_CHAT).map(h => acts(h).map(a => a[0]));
  assert.deepEqual(main, [['Out of date'], ['Install']]);
  for (const kind of ['host-profile', 'container', 'restricted']) assert.deepEqual(thread(BUILD_CHAT.map(r => ({ ...r, agent: `qa-${kind}` }))).map(h => acts(h).map(a => a[0])), main, kind);
});

test('the tap opens the Store\'s Install sheet through the deep link and sends nothing', () => {
  const src = read('web/core/chats-bind.js'), a = src.indexOf("    const bi = e.target.closest('[data-binst]');");
  assert.ok(a > 0);
  const routed = [], fetches = [];
  const ctx = { window: { WizCore: { deeplink: { route: u => { routed.push(u); return true; } } } }, location: { origin: ORIGIN }, URLSearchParams, fetch: u => fetches.push(u) };
  const click = vm.runInNewContext(`(e => { ${src.slice(a, src.indexOf('\n', a))} return false; })`, ctx);
  const btn = { dataset: { binst: 'tally-counter', binstSha: NEW } };
  assert.equal(click({ target: { closest: s => (s === '[data-binst]' ? btn : null) } }), true);
  assert.deepEqual(routed, [`${ORIGIN}/wizard-os-home/?view=install&build=tally-counter&sha256=${NEW}`]);
  assert.equal(click({ target: { closest: () => null } }), false, 'Out of date (no data-binst) does nothing');
  assert.deepEqual(fetches, [], 'no install request from the tap');
});

test('the switch is offered and off by default', async () => {
  const d = freshDevice();
  assert.ok((await d.E.tweakIds()).includes(ID), 'listed in Try new features');
  assert.ok(!d.active().includes(ID), 'off on a fresh device');
});
