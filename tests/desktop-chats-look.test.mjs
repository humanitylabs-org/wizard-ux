// humanitylabs-org/wizard-ux#3040: Lighter desktop Chats (switch wizard/desktop-chats-look, off by default). The real
// stylesheets (core rows, cool icons, AI apps desktop, the switch's tweak.css) through the small cascade on the markup
// the rows, the Drafts row and WizCore.pillBar render: on the AI apps desktop with the switch on, the circle is 40 px
// (48 off), the hairline starts at the text column (64 px), the Draft row has its own richer fill, the bar is centred
// before the +; with the switch off, or on the phone, none of it applies. The painted result (sizes, contrast, overlap)
// is measured in Chromium by tests/qa-desktop-chats-look.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'));
const SHEETS = ['core/polish.css', 'core/chats.css', 'core/slim-chat-rows.css', 'core/desktop-chats.css', 'core/chats-cool-icons.css', 'core/inbox-sent-tabs.css',
  'layouts/ai-apps/desktop.css', 'tweaks/wizard/desktop-chats-look/tweak.css'].map(css);
const ROW = (id, extra = '') => `<div class="ch-row-wrap ch-ib-wrap ch-ib-slim ch-ti ch-ti-1${extra}" id="${id}"><button type="button" class="ch-row ch-ib-row" id="${id}-row" data-chopen="${id}"><span class="ch-ib-av ch-ib-ti" id="${id}-av"><svg class="ch-ti-ic ch-wos-ic" id="${id}-svg" viewBox="0 0 24 24"></svg></span><span class="ch-ib-bd"></span></button></div>`;
const LIST = `<div class="aad-chan"><div class="ch-list ch-pills ch-ist">
  <section class="ch-sec open" data-sec="drafts"><div class="ch-sec-b"><div class="ch-draft"><button class="ch-row draft" id="draft" data-chdraft="new:x"><span class="emo" id="draft-emo">✎</span><span class="bd"></span></button><button class="ch-draft-x" id="draft-x">×</button></div></div></section>
  <section class="ch-sec ch-act ch-ib open" data-sec="ready"><div class="ch-sec-b" id="group">${ROW('a')}${ROW('b', ' cur')}${ROW('c')}${ROW('d')}</div></section>
  <div class="ch-pdock"><nav class="ch-pbar" id="bar" role="tablist"><button type="button" role="tab" class="ch-ppill on" id="inbox" data-chpill="inbox">Inbox</button><button type="button" role="tab" class="ch-ppill" id="sent" data-chpill="sent">Sent</button></nav></div>
</div></div>`;
function world({ shell = 'desktop', on = true, layout = 'ai-apps' } = {}) {
  const doc = createDocument();
  doc.documentElement.setAttribute('data-shell', shell); if (layout) doc.documentElement.setAttribute('data-layout', layout);
  doc.documentElement.setAttribute('data-tweaks', on ? 'wizard/unified-inbox wizard/desktop-chats-look' : 'wizard/unified-inbox');
  doc.body.innerHTML = LIST;
  return (id, prop, opts) => cascade(doc.getElementById(id), SHEETS, opts)[prop]?.value ?? '';
}

test('issue 3040: switch on, AI apps desktop: 40 px circles, finer stroke, hairline at the text column, plum group', () => {
  const on = world(), off = world({ on: false });
  assert.equal(off('a-av', 'width'), '48px', 'today: 48 px');
  assert.equal(on('a-av', 'width'), '40px'); assert.equal(on('a-av', 'height'), '40px');
  assert.equal(on('a-svg', 'stroke-width'), '1.3', 'a finer line');
  assert.equal(off('a-svg', 'stroke-width'), '', 'off: the svg keeps its own 1.6');
  assert.equal(on('a-row', 'min-height'), off('a-row', 'min-height'), 'the row keeps its height');
  assert.equal(on('d', 'left', { pseudo: '::before' }), '64px', 'the hairline starts at 12 + 40 + 12');
  assert.equal(off('d', 'left', { pseudo: '::before' }), '72px');
  assert.equal(on('c', 'content', { pseudo: '::before' }), 'none', 'no hairline under a selected row');
  assert.match(on('group', 'background'), /var\(--dcl-plum\)/, 'the plum lift');
  assert.match(on('a-av', 'background'), /var\(--ch-ti\) 15%/, 'the row\'s own tint, a lighter wash');
});

test('issue 3040: a selected row and the Draft row: two different fills, the Draft the richer', () => {
  const on = world();
  assert.equal(on('b-row', 'background'), 'var(--dcl-sel)');
  assert.equal(on('draft', 'background'), 'var(--dcl-draft)');
  assert.equal(on('draft-emo', 'width'), '40px', 'the pencil in a circle like the rows');
  assert.equal(on('draft', 'padding'), '6px 40px 6px 12px', 'its text on the rows\' text column, room kept for ×');
});

test('issue 3040: the Inbox / Sent bar is centred before the + and the active tab is violet', () => {
  const on = world(), off = world({ on: false });
  assert.notEqual(off('bar', 'right'), '64px', 'today: placed from the left');
  assert.deepEqual([on('bar', 'left'), on('bar', 'right'), on('bar', 'margin-inline'), on('bar', 'width')], ['0', '64px', 'auto', '224px']);
  assert.equal(on('bar', 'max-width'), 'calc(100% - 88px)', 'at least 12 px each side');
  assert.equal(on('inbox', 'background-color'), 'var(--dcl-on)');
  assert.equal(on('sent', 'background-color'), '', 'the other tab keeps no fill of its own');
});

test('issue 3040: switch on but the phone, or the Classic desktop: nothing changes', () => {
  for (const w of [world({ shell: 'phone', layout: '' }), world({ layout: 'classic' })]) {
    assert.notEqual(w('a-av', 'width'), '40px');
    assert.notEqual(w('draft', 'background'), 'var(--dcl-draft)');
    assert.notEqual(w('bar', 'right'), '64px');
    assert.notEqual(w('inbox', 'background-color'), 'var(--dcl-on)');
  }
  const phoneOn = world({ shell: 'phone', layout: '' }), phoneOff = world({ shell: 'phone', layout: '', on: false });
  for (const [id, prop] of [['a-av', 'width'], ['a-svg', 'stroke-width'], ['b-row', 'background'], ['draft', 'background'], ['bar', 'left'], ['inbox', 'background-color'], ['group', 'background']])
    assert.equal(phoneOn(id, prop), phoneOff(id, prop), `phone ${id} ${prop}`);
});
