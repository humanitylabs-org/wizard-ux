import { modelContext } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs';

// Summary or full reply (humanitylabs-org/telegram issue 80; with Short answer first, off by default):
// a long reply shows either its summary card or the full reply, never both. Show more sits in the card and swaps the card
// for the full reply; Show less sits at the end of the full reply (outside the card) and swaps back. One Mark done is on
// screen either way. No switch, no Short answer first and no skin variable are needed.
// Runs the real chat-kit.js, action-cards.js, chats-attach.js turnHtml and chats-tracker.js setSummaryOpen.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const kitCtx = { window: null, URL, Intl, Date, navigator: {}, location: { origin: 'https://wizard.example', href: 'https://wizard.example/' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] }, addEventListener() {}, setTimeout, clearTimeout };
kitCtx.window = kitCtx; modelContext(kitCtx); vm.runInContext(read('web/core/chat-kit.js'), kitCtx); vm.runInContext(read('web/core/action-cards.js'), kitCtx);
const KIT = kitCtx.WosChat, AC = kitCtx.WosActionCards;
const chats = withParts(read('web/core/chats.js'));
const line = start => { const a = chats.indexOf(start); assert.ok(a >= 0, start); return chats.slice(a, chats.indexOf('\n', a) + 1); };
const slice = (start, end) => { const a = chats.indexOf(start), b = chats.indexOf(end, a); assert.ok(a >= 0 && b > a, `${start} .. ${end}`); return chats.slice(a, b); };
const DONE = '<button type="button" class="ch-needs-done" data-chmarkdone>Mark done</button>';

function render(rows, { tweaks = '', summary = true, needsCard = null, start = 'collapsed', chosen = null } = {}) {
  const ctx = { getComputedStyle: () => ({ getPropertyValue: name => name === '--wos-reply-summary' && summary ? ' on' : '' }),
    document: { documentElement: { dataset: { tweaks } } }, window: { WizConfig: { agent: () => 'Fixture' }, WosSkinHost: { replySummary: { get: () => ({ start }) } } }, KIT: { time: { full: String, stamp: String }, tapsOf: KIT.tapsOf }, esc: KIT.esc, md: KIT.md, PW: null,
    WosActionCards: AC, replyCard: () => '', msgIds: () => '', quoteBtn: () => '', userMedia: () => '', mediaBlock: () => '', clip: s => s, CHECK_SVG: '', COPY_SVG: '', SHARE_SVG: '', noteHtml: () => '', runContextHtml: () => '' };
  modelContext(ctx);
  vm.runInContext(`${['  const regenOn = ', '  const SUMMARY_WORDS = ', '  const summaryOf = ', '  const summaryStartsOpen = ', '  const leadText = ', '  const COG_SVG = ', '  const CHEV_SVG = ', '  const timeTag = '].map(line).join('')}${slice('  function turnHtml(', '  const turnAt = ')}this.turnHtml = turnHtml;`, ctx);
  const turns = KIT.parseRows(rows);
  const c = { texts: [], rbPicks: AC.replyPicks(turns, 'qa-sid'), ...(chosen ? { rsum: new Map(chosen) } : {}), ...(needsCard ? { needsCard } : {}) };
  return turns.map((tn, i, all) => ctx.turnHtml(c, tn, i === all.length - 1, false, null, null, true, i === all.length - 1 && needsCard ? 'NEEDS' : '')).join('');
}
const long = Array.from({ length: 160 }, (_, i) => `word${i}`).join(' ');
const ASK = 'Should I send your liked videos to YouTube, or keep your likes private on this Wizard?';
const GROUP = `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Likes', buttons: [{ id: 'send', label: 'Send likes to YouTube' }, { id: 'keep', label: 'Keep likes private' }] })}[/WIZARD_BUTTONS_V1]`;
const rows = (content = long + '\n\n' + GROUP + '\n\nThat is all.', state = 'needs_you') => [{ role: 'user', timestamp: 1, content: 'Sync my likes?' }, { id: 7, role: 'assistant', timestamp: 2, content, wizard_ask: ASK, wizard_state: state }];
const needsCard = { state: 'needs_you', done: DONE };
const count = (s, part) => s.split(part).length - 1;
const det = html => html.slice(html.indexOf('<div class="rdet"'));

test('folded: the card shows (summary, Mark done, Show more inside it); the full reply and its Show less row are folded', () => {
  const html = render(rows(), { needsCard });
  const card = html.indexOf('<div class="ch-rcard needs ch-rcard-swap" data-needs-line role="status">'), d = html.indexOf('<div class="rdet" data-reply-details="2000" hidden>');
  assert.ok(card >= 0 && d > card, 'card first (not hidden), then the folded full reply');
  const cardHtml = html.slice(card, d);
  assert.ok(cardHtml.includes(ASK) && cardHtml.includes('data-chmarkdone') && /class="ch-rcard-more" data-reply-summary="2000" aria-expanded="false"><span class="ch-rcard-ml">Show more/.test(cardHtml), 'summary, Mark done and Show more in the card');
  const end = det(html).indexOf('<div class="ch-rend">'), body = det(html).indexOf('That is all.');
  assert.ok(body >= 0 && end > body, 'Show less comes at the end of the full reply, after its last words');
  assert.match(det(html).slice(end), /^<div class="ch-rend"><span class="ch-post-st ch-rcard-st needs">.*Needs you<\/span><button type="button" class="ch-needs-done" data-chmarkdone>Mark done<\/button><button type="button" class="rless" data-reply-summary="2000" aria-expanded="true">Show less/);
  assert.ok(det(html).indexOf('data-rb="send"') < end, 'the reply buttons stay in the full reply, above Show less');
  assert.equal(count(html, 'Show less'), 1, 'no Show less in the card');
});

test('issue 3224: its own ask done and another still waiting: card and full reply name that one beside Mark done', () => {
  const html = render(rows(), { needsCard: { ...needsCard, ask: 'Choose the sofa fabric' } });
  const card = html.slice(html.indexOf('<div class="ch-rcard'), html.indexOf('<div class="rdet"'));
  assert.match(card, /<p class="ch-rcard-sum">Choose the sofa fabric\.<\/p>/);
  assert.ok(!card.includes(ASK), 'the finished ask is gone'); assert.doesNotMatch(card, /data-rb=/, 'and so are its reply buttons');
  assert.match(det(html), /<div class="ch-rend">.*Needs you<\/span><span class="ch-rend-ask">Choose the sofa fabric<\/span><button type="button" class="ch-needs-done"/);
  assert.match(det(html), /data-rb="send"/, 'they stay in the full reply');
});

test('opened: the card is hidden (no summary on screen) and the full reply shows with Show less at its end', () => {
  const html = render(rows(), { needsCard, chosen: [['2000', true]] });
  assert.match(html, /<div class="ch-rcard needs ch-rcard-swap" data-needs-line role="status" hidden>/);
  assert.match(html, /<div class="rdet" data-reply-details="2000">/);
  // the summary text only lives in the hidden card
  const shown = html.replace(/<div class="ch-rcard[^"]*"[^>]* hidden>[\s\S]*?<div class="rdet"/, '<div class="rdet"');
  assert.ok(!shown.includes(ASK), 'the summary is not on screen while the reply is open');
  assert.equal(count(shown, 'data-chmarkdone'), 1, 'one visible Mark done (at the end row)');
  assert.ok(shown.includes('class="rless" data-reply-summary="2000"'));
  // the owner's box-wide "start expanded" opens it the same way
  assert.match(render(rows(), { needsCard, start: 'expanded' }), /ch-rcard-swap" data-needs-line role="status" hidden>/);
});

test('a done reply: Done on the card and on the end row, no Mark done', () => {
  const html = render(rows(long, 'done'), {});
  assert.match(html, /<div class="ch-rcard done ch-rcard-swap">/);
  assert.match(det(html), /<div class="ch-rend"><span class="ch-post-st ch-rcard-st done">.*Done<\/span><button type="button" class="rless"/);
  assert.equal(count(html, 'data-chmarkdone'), 0);
});

test('replies without a summary get no card', () => {
  const short = rows('Send or keep?');
  assert.doesNotMatch(render(short, { needsCard }), /ch-rcard|ch-rend|rdet/);
});

test('off by default: without Short answer first the reply shows in full, no card; old saved switch ids change nothing', () => {
  const plain = render(rows(), { needsCard });
  assert.match(plain, /ch-rcard needs ch-rcard-swap/); assert.match(plain, /<div class="ch-rend">/);
  const off = render(rows(), { needsCard, summary: false });
  assert.doesNotMatch(off, /ch-rcard|ch-rend|rdet|has-rsum|Show more/, 'no fold without Short answer first');
  for (const tweaks of ['wizard/reply-card-swap', 'wizard/reply-card', 'wizard/desktop-chats']) {
    assert.equal(render(rows(), { tweaks, needsCard }), plain, tweaks);
    assert.equal(render(rows(), { tweaks, summary: false, needsCard }), off, tweaks);
  }
  assert.doesNotMatch(plain, /class="rsum"|class="rtools"/, 'the old plain short-answer button is gone');
});

test('setSummaryOpen swaps the card and the full reply', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(`${line('  const setSummaryOpen = ')}${slice('    msg.classList.toggle(', '  // A tweak asked')}this.setSummaryOpen = setSummaryOpen;`.replace('  const setSummaryOpen = (msg, open) => {\n', 'const setSummaryOpen = (msg, open) => {\n'), ctx);
  const el = () => ({ hidden: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, querySelector: () => ({ textContent: '' }) });
  const card = el(), full = el(), more = el(), cls = new Set();
  full.hidden = true;
  const msg = { classList: { toggle: (c, on) => on ? cls.add(c) : cls.delete(c) }, querySelector: q => ({ '.bub > .rdet': full, '.bub > .ch-rcard [data-reply-summary]': more, '.bub > .ch-rcard-swap': card })[q] };
  ctx.setSummaryOpen(msg, true);
  assert.equal(card.hidden, true); assert.equal(full.hidden, false); assert.ok(cls.has('rsum-open'));
  ctx.setSummaryOpen(msg, false);
  assert.equal(card.hidden, false); assert.equal(full.hidden, true);
});

test('the hidden card is not a Needs you target; CSS hides it and draws the end row', () => {
  const done = read('web/core/chats-done.js');
  // the pill counting a hidden card as its open reply runs for real in tests/needs-you-jump.test.mjs (issue 2617)
  assert.ok(done.includes("cardOrMsg(elOf(w.id)?.querySelector('.ch-msgs [data-needs-line]'))"));
  const css = read('web/core/chats.css');
  assert.ok(css.includes('.msg.a .ch-rcard[hidden] { display: none; }') && css.includes('.msg.a .ch-rend {'));
});

test('the switch is gone: not in the catalog, its package removed', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes('wizard/reply-card-swap')); assert.ok(!cat.defaults.includes('wizard/reply-card-swap'));
  assert.throws(() => read('web/tweaks/wizard/reply-card-swap/manifest.json'));
});
