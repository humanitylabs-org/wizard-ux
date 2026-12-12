// An app's own tabs in the phone's app frame (WizardApp.tabs, core/app-services.js paintTabs) fade into the page colour
// apps paint (the skin's base), not the lighter panel (wizard-messenger issue 761: Messages got a lighter band above the
// phone bar). The real paintTabs builds the dock; the real stylesheets, in index.html's order, decide its background.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const index = read('index.html');
// one sheet at a time keeps mini-css's source order right; each rule below lives in the named sheet
const phone = read('core/phone-sections.css'), ist = read('core/inbox-sent-tabs.css'), frame = read('core/app-title-frame.css');
const sheets = [frame, phone, ist];

function page() {
  const doc = createDocument();
  doc.body.innerHTML = '<div class="device"><article class="win app-frame solo wz-themed has-app-tabs"><iframe></iframe>'
    + '<div class="ch-pdock wapp-tabs"><div class="ch-pbar"><button class="ch-ppill on">All</button></div></div></article>'
    + '<article class="win app-chats"><div class="wbody"><div class="chats"><div class="ch-list ch-pills ch-ist">'
    + '<div class="ch-pdock"><div class="ch-pbar"></div></div></div></div></div></article></div>';
  return doc;
}

test('the phone shell loads these stylesheets', () => {
  for (const f of ['app-title-frame', 'phone-sections', 'inbox-sent-tabs']) assert.match(index, new RegExp(`href="core/${f}\\.css"`));
});

test("an app frame's tab dock fades into the page colour, not the panel", () => {
  const doc = page();
  const bg = cascade(doc.querySelector('.wapp-tabs'), phone).background?.value || '';
  assert.match(bg, /var\(--wz-base, var\(--bg, black\)\) 78%\)$/, bg);
  assert.doesNotMatch(bg, /--wz-panel/, 'no lighter panel colour at the bottom');
});

test("AI chats' own dock and both bars are as before", () => {
  const doc = page();
  const ai = cascade(doc.querySelector('.ch-ist > .ch-pdock'), ist).background?.value || '';
  assert.match(ai, /var\(--wz-base, var\(--bg, black\)\) 78%\)$/);
  const bar = { ...cascade(doc.querySelector('.wapp-tabs > .ch-pbar'), phone), ...cascade(doc.querySelector('.wapp-tabs > .ch-pbar'), frame) };
  assert.equal(bar['background-color']?.value, 'var(--wz-base, black)');
  assert.equal(bar.bottom?.value, '25px');
  assert.equal(bar['min-width']?.value, '224px');
});

test('the desktop shell is untouched', () => {
  const doc = page(); doc.documentElement.setAttribute('data-shell', 'desktop');
  for (const css of sheets) assert.equal(cascade(doc.querySelector('.wapp-tabs'), css).background, undefined);
});
