import { modelContext } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs';

// Reply buttons on the folded reply (wizard-os issue 1071, switch wizard/reply-card-buttons, off): while a long reply is
// folded to its summary (the One reply card, or the plain short answer), its quick reply buttons sit right under the
// summary, so it can be answered without Show more. Same buttons and picks as the full reply; opened, the copy hides
// (chats.css) and the buttons stay in place in the full reply. Off, the thread renders byte for byte as before.
// Runs the real chat-kit.js, action-cards.js and chats-attach.js turnHtml.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const kitCtx = { window: null, URL, Intl, Date, navigator: {}, location: { origin: 'https://wizard.example', href: 'https://wizard.example/' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] }, addEventListener() {}, setTimeout, clearTimeout };
kitCtx.window = kitCtx; modelContext(kitCtx); vm.runInContext(read('web/core/chat-kit.js'), kitCtx); vm.runInContext(read('web/core/action-cards.js'), kitCtx);
const KIT = kitCtx.WosChat, AC = kitCtx.WosActionCards;
const chats = withParts(read('web/core/chats.js'));
const line = start => { const a = chats.indexOf(start); assert.ok(a >= 0, start); return chats.slice(a, chats.indexOf('\n', a) + 1); };
const slice = (start, end) => { const a = chats.indexOf(start), b = chats.indexOf(end, a); assert.ok(a >= 0 && b > a, `${start} .. ${end}`); return chats.slice(a, b); };
const DONE = '<button type="button" class="ch-needs-done" data-chmarkdone>Mark done</button>';

function render(rows, { tweaks = '', summary = false, needsCard = null, start = 'collapsed', chosen = null, picks = null } = {}) {
  const ctx = { getComputedStyle: () => ({ getPropertyValue: name => name === '--wos-reply-summary' && summary ? ' on' : '' }),
    document: { documentElement: { dataset: { tweaks } } }, window: { WizConfig: { agent: () => 'Fixture' }, WosSkinHost: { replySummary: { get: () => ({ start }) } } }, KIT: { time: { full: String, stamp: String }, tapsOf: KIT.tapsOf }, esc: KIT.esc, md: KIT.md, PW: null,
    WosActionCards: AC, replyCard: () => '', msgIds: () => '', quoteBtn: () => '', userMedia: () => '', mediaBlock: () => '', clip: s => s, CHECK_SVG: '', COPY_SVG: '', SHARE_SVG: '', noteHtml: () => '', runContextHtml: () => '' };
  modelContext(ctx);
  vm.runInContext(`${['  const regenOn = ', '  const summaryOn = ', '  const SUMMARY_WORDS = ', '  const summaryOf = ', '  const summaryStartsOpen = ', '  const leadText = ', '  const COG_SVG = ', '  const CHEV_SVG = ', '  const timeTag = '].map(line).join('')}${slice('  function turnHtml(', '  const turnAt = ')}this.turnHtml = turnHtml;`, ctx);
  const turns = KIT.parseRows(rows);
  const c = { texts: [], rbPicks: picks ? AC.replyPicks(turns.concat(picks), 'qa-sid') : AC.replyPicks(turns, 'qa-sid'), ...(chosen ? { rsum: new Map(chosen) } : {}), ...(needsCard ? { needsCard } : {}) };
  return turns.map((tn, i, all) => ctx.turnHtml(c, tn, i === all.length - 1, false, null, null, true, i === all.length - 1 && needsCard ? 'NEEDS' : '')).join('');
}
const long = Array.from({ length: 160 }, (_, i) => `word${i}`).join(' ');
const ASK = 'Should I send your liked videos to YouTube, or keep your likes private on this Wizard?';
const GROUP = `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Likes', buttons: [{ id: 'send', label: 'Send likes to YouTube' }, { id: 'keep', label: 'Keep likes private' }] })}[/WIZARD_BUTTONS_V1]`;
const CHOICES = '[WIZARD_CHOICES_V1]{"choices":["Ask me later"]}[/WIZARD_CHOICES_V1]';
const rows = (content = long + '\n\n' + GROUP + '\n\nThat is all.') => [{ role: 'user', timestamp: 1, content: 'Sync my likes?' }, { id: 7, role: 'assistant', timestamp: 2, content, wizard_ask: ASK, wizard_state: 'needs_you' }];
const CARD = 'wizard/desktop-chats wizard/reply-card', BOTH = `${CARD} wizard/reply-card-buttons`;
const needsCard = { state: 'needs_you', done: DONE };
const count = (s, part) => s.split(part).length - 1;

test('on with the card: the buttons sit on the collapsed card, under the Needs you summary, above Mark done and Show more', () => {
  const html = render(rows(), { tweaks: BOTH, needsCard });
  const card = html.indexOf('<div class="ch-rcard needs"'), sum = html.indexOf('class="ch-rcard-sum"'), quick = html.indexOf('<div class="ch-rquick" data-reply-quick>');
  const acts = html.indexOf('<div class="ch-rcard-acts">'), det = html.indexOf('<div class="rdet" data-reply-details="2000" hidden>');
  assert.ok(card >= 0 && card < sum && sum < quick && quick < acts && acts < det, `card, summary, buttons, Mark done / Show more, then the folded reply (${[card, sum, quick, acts, det]})`);
  const onCard = html.slice(quick, acts);
  assert.ok(onCard.includes('data-rb="send"') && onCard.includes('Send likes to YouTube') && onCard.includes('Keep likes private'), 'both buttons on the card');
  assert.ok(onCard.includes('data-rb-group="Likes" data-rb-msg="7"'), 'the same group and message a tap needs (core/chats-bind.js .ch-rb [data-rb])');
  assert.ok(onCard.includes('data-morph-key="rbq:7:Likes"') && !onCard.includes('data-morph-key="rb:'), 'its own morph key, never the full reply\'s');
  assert.ok(html.slice(det).includes('data-morph-key="rb:7:Likes"'), 'the full reply keeps its buttons in place');
  assert.equal(count(html, 'data-chmarkdone'), 1, 'still one Mark done');
});

test('on: a pick shows on the card too, the same pick as in the full reply', () => {
  const tap = { role: 'user', timestamp: 3, content: AC.replyMessage([{ thread: 'qa-sid', message: '7', group: 'Likes', button: 'keep', label: 'Keep likes private' }]) };
  const html = render([...rows(), tap], { tweaks: BOTH, needsCard: null });
  const q = html.indexOf('data-reply-quick'), d = html.indexOf('data-reply-details');
  const quick = html.slice(q, d);
  assert.match(quick, /class="ch-rb-btn on" data-rb="keep" aria-pressed="true"[^>]*>✓ Keep likes private/);
  assert.match(quick, /class="ch-rb-btn dim" data-rb="send"/);
  assert.match(html.slice(d), /class="ch-rb-btn on" data-rb="keep"/, 'and in the full reply');
});

test('on with the card: the newest answer\'s tap-to-pick replies come onto the card too', () => {
  const html = render(rows(long + '\n\n' + GROUP + '\n\n' + CHOICES), { tweaks: BOTH, needsCard });
  const q = html.indexOf('data-reply-quick'), acts = html.indexOf('<div class="ch-rcard-acts">');
  assert.ok(html.slice(q, acts).includes('data-chchoice="Ask me later"'), 'the pick on the card');
});

test('on without the card: the buttons sit under the plain short answer, outside the folded reply', () => {
  const html = render(rows(), { tweaks: 'wizard/desktop-chats wizard/reply-card-buttons', summary: true, needsCard });
  const rsum = html.indexOf('<button type="button" class="rsum"'), quick = html.indexOf('data-reply-quick'), det = html.indexOf('<div class="rdet"');
  assert.ok(rsum >= 0 && rsum < quick && quick < det, 'short answer, buttons, then the folded reply');
  assert.ok(html.slice(quick, det).includes('Send likes to YouTube'));
  assert.ok(!html.slice(quick, det).includes('data-chchoice'), 'picks already show there; no second copy');
});

test('a reply without buttons, a short reply and a reply without a summary get no extra row', () => {
  assert.doesNotMatch(render(rows(long), { tweaks: BOTH, needsCard }), /ch-rquick/);
  assert.doesNotMatch(render(rows('Send or keep?\n\n' + GROUP), { tweaks: BOTH, needsCard }), /ch-rquick/);
  assert.doesNotMatch(render(rows(), { tweaks: 'wizard/desktop-chats wizard/reply-card-buttons', needsCard }), /ch-rquick/, 'no summary shown: the buttons are in the reply already');
});

test('off: byte-identical to today, with the card, with the short answer and with neither', () => {
  for (const [tweaks, summary] of [[CARD, false], ['wizard/desktop-chats', true], ['wizard/desktop-chats', false]]) {
    const html = render(rows(), { tweaks, summary, needsCard });
    assert.doesNotMatch(html, /ch-rquick|rbq:/);
    assert.equal(count(html, 'data-rb="send"'), 1, 'the buttons only in the reply, as today');
  }
});

test('opened, the copy under the summary hides (CSS) and an open thread repaints when the switch flips', () => {
  const css = read('web/core/chats.css');
  assert.ok(css.includes('.msg.a.rsum-open .ch-rquick { display: none; }'));
  const ev = read('web/core/chats-events.js');
  assert.ok(ev.includes("t.includes('wizard/reply-card-buttons')"), 'the data-tweaks observer watches this switch too');
});

test('the switch is a catalogued, linked, off-by-default no-op package', () => {
  const m = JSON.parse(read('web/tweaks/wizard/reply-card-buttons/manifest.json')), cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.equal(m.id, 'wizard/reply-card-buttons'); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-os#1071']);
  assert.ok(cat.tweaks.includes('wizard/reply-card-buttons')); assert.ok(!cat.defaults.includes('wizard/reply-card-buttons'));
});

test('action buttons (wizard/reply-actions): a repaint keeps the folded copy\'s own key and puts focus back on the row that had it (Codex P2)', async () => {
  const docEl = { dataset: { tweaks: 'wizard/reply-actions wizard/reply-card-buttons' } }, focused = [];
  const ctx = { URL, Intl, Date, JSON, Promise, Map, Set, navigator: {}, setTimeout, clearTimeout, CSS: { escape: s => String(s) },
    location: { origin: 'https://box.example', href: 'https://box.example/' }, addEventListener() {}, WizLive: { agentOf: () => '' },
    document: { documentElement: docEl, activeElement: null, addEventListener() {} },
    fetch: (url, init = {}) => init.method === 'POST' ? new Promise(() => {}) : Promise.resolve({ ok: true, json: async () => ({ actions: [] }) }) };
  ctx.window = ctx; modelContext(ctx); vm.createContext(ctx);
  vm.runInContext(read('web/core/chat-kit.js'), ctx); vm.runInContext(read('web/core/action-cards.js'), ctx);
  const A = ctx.WosActionCards;
  const content = long + '\n\n' + `[WIZARD_BUTTONS_V1]${JSON.stringify({ group: 'Likes', buttons: [{ id: 'send', label: 'Send likes to YouTube', action: { app: 'youtube-music', tool: 'likes_send', args: {} } }, { id: 'keep', label: 'Keep likes private' }] })}[/WIZARD_BUTTONS_V1]`;
  const [tn] = ctx.WosChat.parseRows([{ id: 7, role: 'assistant', timestamp: 2, content }]);
  const picks = A.replyPicks([tn], 'qa-sid');
  const full = A.replyHtml('', tn.a.buttons, () => '', picks), quick = full.replace(/data-morph-key="rb:/g, 'data-morph-key="rbq:');
  // Two rows of the same group on the page, the folded copy first (as in the thread), each in its own parent.
  const node = (html, parent, name) => {
    const n = { name, parentNode: parent, dataset: { rbSid: 'qa-sid', rbMsg: '7', rbGroup: 'Likes', morphKey: /data-morph-key="([^"]+)"/.exec(html)[1] },
      get outerHTML() { return html; }, set outerHTML(v) { parent.children[parent.children.indexOf(n)] = node(v, parent, name + "'"); },
      contains: el => el?.row === n, querySelector: q => { const id = /data-rb="([^"]+)"/.exec(q)?.[1]; return id ? { row: n, dataset: { rb: id }, focus() { focused.push(n.name); } } : null; } };
    return n;
  };
  const pa = { children: [] }, pb = { children: [] };
  pa.children.push(node(quick, pa, 'quick')); pb.children.push(node(full, pb, 'full'));
  ctx.document.querySelectorAll = () => [pa.children[0], pb.children[0]];
  ctx.document.querySelector = q => pa.children[0].querySelector(q); // what a page-wide lookup finds first: the folded copy
  const btn = pb.children[0].querySelector('[data-rb="send"]'); ctx.document.activeElement = btn;
  const box = { dataset: { rbMsg: '7', rbGroup: 'Likes' }, classList: { contains: c => c === 'ch-rb-acts' } };
  const tapped = { dataset: { rb: 'send' }, textContent: 'Send likes to YouTube', disabled: false, hasAttribute: a => a === 'data-rb-act', getAttribute: () => 'false', closest: q => (q === '.ch-rb' ? box : null) };
  assert.equal(A.replyTap(tapped, { sid: 'qa-sid', send: async () => ({}), repaint() {} }), true);
  await new Promise(r => setTimeout(r, 0));
  assert.match(pa.children[0].outerHTML, /data-morph-key="rbq:7:Likes"/, 'the folded copy keeps its own key');
  assert.match(pb.children[0].outerHTML, /data-morph-key="rb:7:Likes"/, 'the full reply keeps its key');
  assert.match(pa.children[0].outerHTML, /aria-busy="true"/, 'both copies show the running action');
  assert.deepEqual(focused, ["full'"], 'focus comes back to the visible row that had it, never the folded copy');
});
