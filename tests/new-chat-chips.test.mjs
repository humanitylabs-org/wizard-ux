// wizard-ux issue 1965 (on for everyone; switch wizard/new-chat-chips removed): a new, empty chat shows quick-link chips
// above the message box, in this order: Catch me up, What's waiting on me, Plan my day; each sends its prompt as the
// owner's message. Runs the real core/chats-status.js in a vm. The full paint, tap and send run in a real browser in
// tests/qa-new-chat-chips.cjs (phone and AI apps desktop, two skins).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/chats-status.js', import.meta.url), 'utf8');
function status(tweaks, env = {}) {
  const window = { WizCore: { chatsParts: {} }, WizConfig: { owner: () => 'Sam', agent: () => 'Wizard' } };
  const document = env.document || { documentElement: { dataset: { tweaks } } };
  vm.runInNewContext(src, { window, document, globalThis: window, Date, ...env.globals });
  if (env.out) env.out.window = window;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return window.WizCore.chatsParts.status({ agentName: () => 'Wizard', agentRec: () => null, AGS: () => null, esc, H: {}, handledNow: () => 0, isWorking: () => false });
}
// A chip's label as drawn: its full words (a chip with a short label also keeps both in data-chfull/data-chshort).
const chips = html => [...html.matchAll(/<button type="button" data-chquick="([^"]*)"[^>]*>([^<]*)<\/button>/g)].map(m => [m[2], m[1].replace(/&#39;/g, "'")]);
const ORDER = [['Catch me up', 'catch me up'], ['What’s waiting on me', "What's waiting on me?"], ['Plan my day', 'Plan my day']];

test('three chips in the order James asked, each with its exact prompt', () => {
  const S = status('');
  assert.deepEqual(chips(S.quickLinksHtml()), ORDER);
  assert.match(S.quickLinksHtml(), /^<div class="ch-quick ch-quick-main" role="group" aria-label="Quick links">/);
});

test('the chips are data: the drawn row follows QUICK_LINKS', () => {
  const S = status('');
  assert.deepEqual(chips(S.quickLinksHtml()), JSON.parse(JSON.stringify(S.QUICK_LINKS.map(q => [q.label, q.prompt]))));
});

test('no switch: drawn whatever tweaks are running, also with none at all', () => {
  for (const t of ['', 'wizard/smart-inbox', undefined]) assert.deepEqual(chips(status(t).quickLinksHtml()), ORDER);
});

test('the old switch is gone from the catalog', () => {
  const catalog = JSON.parse(fs.readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(catalog).includes('wizard/new-chat-chips'));
});

// Issue 3005: the second link also carries its short label; it still sends the same question.
test('What needs me? is the second chip\'s short label, sending the same prompt', () => {
  const html = status('').quickLinksHtml();
  assert.match(html, /<button type="button" data-chquick="What&#39;s waiting on me\?" data-chfull="What’s waiting on me" data-chshort="What needs me\?">What’s waiting on me<\/button>/);
  assert.equal((html.match(/data-chshort/g) || []).length, 1);
});

// Issue 3005: the fit takes the first step whose row fits its pane, and starts over when the pane changes size.
// A fake row whose drawn width follows its data-fit step (the widths a 320 px phone measured in the browser).
function fitHarness() {
  const W = { full: 464, short: 424, 'short tight': 394, 'short tight lines': 314, 'short tight lines wrap': 300 };
  const chip = { dataset: { chfull: 'What’s waiting on me', chshort: 'What needs me?' }, textContent: 'What’s waiting on me' };
  const row = { isConnected: true, clientWidth: 320, offsetHeight: 50, dataset: {}, writes: 0, querySelectorAll: () => [chip],
    get scrollWidth() { return Math.max(this.clientWidth, W[this.dataset.fit]); } };
  const data = new Proxy(row.dataset, { set(t, k, v) { row.writes++; t[k] = v; return true; } });
  Object.defineProperty(row, 'dataset', { value: data });
  let ro;
  const out = {};
  status('', { out, document: { documentElement: { dataset: {} }, querySelectorAll: () => [row] }, globals: {
    getComputedStyle: () => ({ fontSize: '16px' }), WeakSet, WeakMap,
    ResizeObserver: class { constructor(cb) { ro = cb; } observe(n) { this.n = n; } } } });
  return { row, chip, fit: out.window.WizCore.quickLinks.fit, resize: w => { row.clientWidth = w; ro([{ target: row }]); } };
}
test('fit: full labels with room, short then tighter then two-line labels as the pane narrows, back when it widens', () => {
  const { row, chip, fit, resize } = fitHarness();
  fit();
  assert.equal(row.dataset.fit, 'short tight lines'); // 320 px: one row only with labels broken inside their chips
  assert.equal(chip.textContent, 'What needs me?');
  resize(393); assert.equal(row.dataset.fit, 'short tight');
  resize(430); assert.equal(row.dataset.fit, 'short');
  assert.equal(chip.textContent, 'What needs me?');
  resize(900); assert.equal(row.dataset.fit, 'full');
  assert.equal(chip.textContent, 'What’s waiting on me');
  resize(200); assert.equal(row.dataset.fit, 'short tight lines wrap'); // even two lines overflow: the row may wrap
  const n = row.writes; resize(200); assert.equal(row.writes, n, 'an unchanged room writes nothing');
});
