// Regression: every bare URL in an assistant message renders as a clickable link, whatever Markdown wraps it.
// Run: node --test tests/autolink.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const store = new Map();
const ctx = {
  location: { origin: 'https://wizard.example.ts.net', hostname: 'wizard.example.ts.net', href: 'https://wizard.example.ts.net/wizard-os-home/' },
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  navigator: {}, document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
  addEventListener() {}, setTimeout, clearTimeout, console, URL, Intl, Date,
};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
// Installed apps, as the shell's registry lists them (core/apps.js WizCore.apps(kind).APPS).
ctx.WizCore = { apps: () => ({ APPS: [
  { id: 'messenger', url: '/messenger/' }, { id: 'movies', url: '/movies/' }, { id: 'wizardos-tracker', url: '/wizardos-tracker/' },
  { id: 'other-host', url: 'https://elsewhere.example/home/' }, { id: 'side-button', kind: 'native' },
] }) };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const { md } = ctx.WosChat;

const U = 'https://preview.example/';
const linked = (html, url = U) => html.includes(`<a href="${url}"`);
const cases = {
  plain: `Open ${U} now`,
  bold: `Preview: **${U}**`,
  boldUnderscore: `Preview: __${U}__`,
  italic: `see *${U}*`,
  italicUnderscore: `see _${U}_`,
  strike: `~~${U}~~`,
  colon: `Link:${U}`,
  bracket: `[${U}]`,
  listItem: `- **Preview:** ${U}.`,
  lineStart: `${U}`,
  parenthesised: `(${U})`,
  quoted: `"${U}"`,
};
for (const [name, text] of Object.entries(cases)) {
  test(`bare URL is clickable: ${name}`, () => {
    const html = md(text);
    assert.ok(linked(html), `${name}: ${html}`);
    assert.ok(!html.includes(`${U}*`) && !html.includes(`${U}_`), `${name}: emphasis leaked into href`);
  });
}

test('markdown links keep their text and are not double-linked', () => {
  const html = md(`[Open the preview](${U})`);
  assert.ok(linked(html) && html.includes('>Open the preview</a>'), html);
  assert.equal((html.match(/<a /g) || []).length, 1, html);
});

test('URLs with underscores and query strings survive intact', () => {
  const url = 'https://x.example/a_b/c?d=e_f&g=1';
  assert.ok(md(`see ${url}`).includes(`<a href="${url.replace(/&/g, '&amp;')}"`), md(`see ${url}`));
});

test('a URL ending in an underscore keeps it in the link', () => {
  const url = 'https://oscarvps.example.ts.net:8445/2nZynT3XWhyUlafOJHWo1-ulljLGCVs_';
  for (const text of [url, `Open:\n${url}\n`, `Yours: ${url}`, `see ${url}.`, `**${url}**`]) {
    assert.ok(md(text).includes(`<a href="${url}"`), md(text));
  }
});

test('underscore emphasis around a URL ending in an underscore stays outside the link', () => {
  const url = 'https://x.example/token_';
  const html = md(`see _${url}_`);
  assert.ok(html.includes(`<a href="${url}"`) && html.includes('<em>'), html);
});

test('URLs inside inline code stay code', () => {
  const html = md('`https://x.example/`');
  assert.ok(html.includes('<code>https://x.example/</code>') && !html.includes('<a '), html);
});

test('a linked image never renders as the word "undefined"', () => {
  const html = md('Preview: [![preview](https://x.example/a.jpg)](https://x.example/full)');
  assert.ok(!html.includes('undefined'), html);
  assert.ok(html.includes('href="https://x.example/full"'), html);
  assert.ok(html.includes('[Image: preview]'), html);
});

// ux#2793: agents write Wizard pages as bare relative paths ("Here's the chat: /messenger/.").
const pathLink = p => `<a href="${p}" target="_blank" rel="noopener noreferrer">${p}</a>`;
test('a bare installed-app path becomes a link, trailing punctuation outside', () => {
  const cases = [
    ["Here's the chat: /messenger/.", '/messenger/', '</a>.'],
    ['Movies (/movies/), then', '/movies/', '</a>),'],
    ['See /wizardos-tracker/#item/humanitylabs-org/wizard-ux/1, now', '/wizardos-tracker/#item/humanitylabs-org/wizard-ux/1', '</a>,'],
    ['/messenger/:', '/messenger/', '</a>:'],
    ['**/messenger/**', '/messenger/', '</a></strong>'],
    ['Home: /wizard-os-home/?view=chats', '/wizard-os-home/?view=chats', '</a>'],
    ['Open /movies/watchlist/ please', '/movies/watchlist/', '</a> please'],
  ];
  for (const [text, path, after] of cases) {
    const html = md(text);
    assert.ok(html.includes(pathLink(path) + after.slice(4)), `${text}: ${html}`);
    assert.equal((html.match(/<a /g) || []).length, 1, html);
  }
});

test('filesystem paths, unknown folders and tricks stay plain text', () => {
  for (const text of ['/home/oscar/x', 'cat /etc/hosts', 'in /usr/bin', 'a//b', '//messenger/', '/\\messenger/',
    'x/messenger/', '~/movies/', '/messenger//evil', '/notinstalled/', '/home/', 'https:/messenger/']) {
    const html = md(text);
    assert.ok(!html.includes('<a '), `${text}: ${html}`);
  }
});

test('a bare app path keeps a trailing underscore unless underscores wrap it', () => {
  const kept = md('Open /wizard-os-home/?session=qa_ now');
  assert.ok(kept.includes('data-session="qa_"'), kept);
  const wrapped = md('see _/movies/_ there');
  assert.ok(wrapped.includes(`<em>${pathLink('/movies/')}</em>`), wrapped);
});

test('bare paths in code spans and code blocks stay code', () => {
  assert.ok(!md('Run `/messenger/` now').includes('<a '), md('Run `/messenger/` now'));
  const block = md('```\n/messenger/\n```');
  assert.ok(!block.includes('<a ') && block.includes('/messenger/'), block);
});

test('a bare app path beside a Markdown link and a URL is linked once each', () => {
  const html = md('[Messenger](/messenger/) or /movies/ or https://x.example/movies/');
  assert.equal((html.match(/<a /g) || []).length, 3, html);
  assert.ok(html.includes(pathLink('/movies/')), html);
});

test('the same reply has the app path linked and the filesystem path plain', () => {
  const html = md("Here's the chat: /messenger/. Logs are in /home/oscar/x");
  assert.ok(html.includes(pathLink('/messenger/')) && html.includes('/home/oscar/x</p>'), html);
});
