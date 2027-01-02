// humanitylabs-org/wizard-ux#3040: Lighter desktop Chats, on for everyone (James's own yes at show-and-tell,
// 16 Dec 2026, humanitylabs-org/wizard-ux#3040). The real stylesheets (core rows, cool icons, AI apps desktop) through
// the small cascade on the markup the rows, the Drafts row and WizCore.pillBar render: on the AI apps desktop the
// circle is 40 px (was 48), the hairline starts at the text column (64 px), the Draft row has its own richer fill,
// the bar is centred before the +; on the phone, or the Classic desktop, none of it applies. The painted result
// (sizes, contrast, overlap) is measured in Chromium by tests/qa-desktop-chats-look.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'));
const SHEETS = ['core/polish.css', 'core/chats.css', 'core/slim-chat-rows.css', 'core/desktop-chats.css', 'core/chats-cool-icons.css', 'core/inbox-sent-tabs.css',
  'layouts/ai-apps/desktop.css'].map(css);
const ROW = (id, extra = '') => `<div class="ch-row-wrap ch-ib-wrap ch-ib-slim ch-ti ch-ti-1${extra}" id="${id}"><button type="button" class="ch-row ch-ib-row" id="${id}-row" data-chopen="${id}"><span class="ch-ib-av ch-ib-ti" id="${id}-av"><svg class="ch-ti-ic ch-wos-ic" id="${id}-svg" viewBox="0 0 24 24"></svg></span><span class="ch-ib-bd"></span></button></div>`;
const LIST = `<div class="aad-chan"><div class="ch-list ch-pills ch-ist">
  <section class="ch-sec open" data-sec="drafts"><div class="ch-sec-b"><div class="ch-draft"><button class="ch-row draft" id="draft" data-chdraft="new:x"><span class="emo" id="draft-emo">✎</span><span class="bd"></span></button><button class="ch-draft-x" id="draft-x">×</button></div></div></section>
  <section class="ch-sec ch-act ch-ib open" data-sec="ready"><div class="ch-sec-b" id="group">${ROW('a')}${ROW('b', ' cur')}${ROW('c')}${ROW('d')}</div></section>
  <div class="ch-pdock"><nav class="ch-pbar" id="pbar" role="tablist"><button type="button" role="tab" class="ch-ppill on" id="inbox" data-chpill="inbox">Inbox</button><button type="button" role="tab" class="ch-ppill" id="sent" data-chpill="sent">Sent</button></nav></div>
  <div class="ch-pill" id="pill" data-sendpill="1" role="status"><span class="pl"><span>Sending · New chat</span></span></div>
</div></div>`;
function world({ shell = 'desktop', layout = 'ai-apps' } = {}) {
  const doc = createDocument();
  doc.documentElement.setAttribute('data-shell', shell); if (layout) doc.documentElement.setAttribute('data-layout', layout);
  doc.body.innerHTML = LIST;
  return (id, prop, opts) => cascade(id === 'root' ? doc.documentElement : doc.getElementById(id), SHEETS, opts)[prop]?.value ?? '';
}

test('issue 3040: AI apps desktop: 40 px circles, finer stroke, hairline at the text column, the phone\'s background', () => {
  const on = world();
  assert.equal(on('a-av', 'width'), '40px'); assert.equal(on('a-av', 'height'), '40px');
  assert.equal(on('a-svg', 'stroke-width'), '1.3', 'a finer line');
  assert.equal(on('d', 'left', { pseudo: '::before' }), '64px', 'the hairline starts at 12 + 40 + 12');
  assert.equal(on('c', 'content', { pseudo: '::before' }), 'none', 'no hairline under a selected row');
  assert.equal(on('group', 'background'), 'linear-gradient(var(--wz-surface), var(--wz-surface)), var(--wz-canvas)', "the phone's background, no desktop layer (wizard-ux#3078)");
  assert.match(on('a-av', 'background'), /var\(--ch-ti\) 15%/, 'the row\'s own tint, a lighter wash');
});

test('issue 3040: a selected row and the Draft row: two different fills, the Draft the richer', () => {
  const on = world();
  assert.equal(on('b-row', 'background'), 'var(--ocb-fill)', 'the open row (wizard-ux#3424)');
  assert.equal(on('draft', 'background'), 'var(--dcl-draft)');
  assert.equal(on('draft-emo', 'width'), '40px', 'the pencil in a circle like the rows');
  assert.equal(on('draft', 'padding'), '6px 40px 6px 12px', 'its text on the rows\' text column, room kept for ×');
});

test('issue 3040: the Inbox / Sent bar is centred before the + and the active tab is violet', () => {
  const on = world();
  assert.deepEqual([on('pbar', 'left'), on('pbar', 'right'), on('pbar', 'margin-inline'), on('pbar', 'width')], ['0', '64px', 'auto', 'var(--aad-pbar-w)']);
  assert.equal(on('root', '--aad-pbar-w'), '288px');
  assert.equal(on('pbar', 'max-width'), 'calc(100% - 88px)', 'at least 12 px each side');
  assert.equal(on('inbox', 'background-color'), 'var(--dcl-on)');
  assert.equal(on('sent', 'background-color'), '', 'the other tab keeps no fill of its own');
});

test('issue 3392: the sending / not sent pill is placed from the bar itself, one --wz-space-3 over it', () => {
  const on = world();
  assert.equal(on('pbar', 'bottom'), 'var(--aad-pbar-b)'); assert.equal(on('pbar', 'height'), 'var(--aad-pbar-h)');
  assert.equal(on('pill', 'bottom'), 'calc(var(--aad-pbar-b) + var(--aad-pbar-h) + var(--wz-space-3, 12px))', 'moves with the bar');
  assert.match(on('pill', '--aad-pill-l'), /var\(--aad-pbar-w\)/, "starts at the bar's left edge");
  assert.deepEqual([on('root', '--aad-pbar-b'), on('root', '--aad-pbar-h')], ['27px', '48px'], 'the bar itself stays where it was');
  assert.equal(world({ shell: 'phone', layout: '' })('pill', 'bottom').includes('--aad-pbar'), false, 'the phone keeps its own place');
  // The painted gap in every state (sending, not sent, waiting, offline) is measured in Chromium by tests/qa-send-pill-gap.cjs.
});

test('issue 3040: the phone, or the Classic desktop: nothing changes', () => {
  for (const w of [world({ shell: 'phone', layout: '' }), world({ layout: 'classic' })]) {
    assert.notEqual(w('a-av', 'width'), '40px');
    assert.notEqual(w('draft', 'background'), 'var(--dcl-draft)');
    assert.notEqual(w('pbar', 'right'), '64px');
    assert.notEqual(w('inbox', 'background-color'), 'var(--dcl-on)');
  }
});

// humanitylabs-org/wizard-ux#3385 (Robert's approved mockup): one barely-there glow, the same for a tag's row, an untagged
// row and a project card, on the phone and both desktops; drawn for dark skins only, and never on the disc.
test('issue 3385: every outlined chat and project icon has the same one-pass glow', () => {
  const projects = css('tweaks/wizard/projects/tweak.css');
  const AV = (id, kind) => `<span class="ch-ib-av ${kind}" id="${id}-av"><svg class="ch-ti-ic ch-wos-ic" id="${id}" viewBox="0 0 24 24"></svg></span>`;
  for (const [shell, layout] of [['phone', ''], ['desktop', 'ai-apps'], ['desktop', 'classic']]) {
    const doc = createDocument(), where = `${shell} ${layout}`;
    for (const [k, v] of Object.entries({ shell, layout, tweaks: 'wizard/projects' })) doc.documentElement.setAttribute('data-' + k, v);
    doc.body.innerHTML = `<div class="aad-chan"><div class="ch-list">
      <div class="ch-ib-wrap ch-ib-slim ch-ti ch-ti-1"><button class="ch-row ch-ib-row">${AV('tag', 'ch-ib-ti')}</button></div>
      <div class="ch-ib-wrap ch-ib-slim ch-ti ch-ti-wos"><button class="ch-row ch-ib-row">${AV('wos', 'ch-ib-ti')}</button></div>
      <div class="ch-ib-wrap ch-ib-slim"><button class="ch-row ch-ib-row">${AV('plain', 'ch-ib-subj')}</button></div>
      <div class="ch-ib-wrap ch-ib-slim ch-pjw ch-ti ch-ti-1"><button class="ch-row ch-ib-row ch-pjc">${AV('pinned', 'ch-ib-ti')}</button></div>
      <div class="ch-pjcs"><button class="ch-pjc"><span class="ch-pj-ic ch-ti ch-ti-1">${AV('card', 'ch-ib-ti')}</span></button></div></div></div>
      <div class="ch-pj-hello"><span class="ch-pj-ic ch-ti ch-ti-1">${AV('hello', 'ch-ib-ti')}</span></div>`;
    const filter = id => cascade(doc.getElementById(id), [...SHEETS, projects]).filter?.value ?? '';
    for (const id of ['tag', 'wos', 'plain', 'pinned', 'card']) {
      assert.equal(filter(id), 'drop-shadow(0 0 1.25px light-dark(transparent, color-mix(in srgb, var(--ch-ib-tint, var(--ch-ti)) 13%, transparent)))', `${where}: ${id}`);
      assert.equal(filter(id + '-av'), '', `${where}: ${id} no glow on the disc`);
    }
    assert.equal(filter('hello'), '', `${where}: other project icons are left alone`);
  }
});
