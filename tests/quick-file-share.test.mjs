// Share on a chat's file card, and Wizard's picker of chat files and Wizard Files for an app's + menu
// (humanitylabs-org/wizard-os#1856, switch wizard/quick-file-share). The whole path in real browsers with the real
// Messenger: tests/qa-quick-file-share.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs';
import { between, runRecording } from './fixtures/source-slice.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const settle = () => new Promise(r => setTimeout(r, 20));
const plain = v => JSON.parse(JSON.stringify(v));

test('Share on a file card hands that file to the share list, and never opens or downloads it', () => {
  const chats = withParts(read('../web/core/chats.js'));
  const start = chats.indexOf('  function mediaBtn(c, m) {'), end = chats.indexOf('  function mediaBlock(', start);
  const mediaBtn = vm.runInNewContext('(' + chats.slice(start, end).trim() + ')', { esc: String, fsize: String, PLAY_SVG: '', CLIP_SVG: '', DL_SVG: '', SHARE_SVG: '' });
  const doc = createDocument(), c = { media: [] }, m = { kind: 'file', name: 'report.pdf', mime: 'application/pdf', bytes: 3, url: '/wizard/attachments/abc' };
  doc.body.innerHTML = mediaBtn(c, m);
  const ctx = runRecording(`globalThis.tap = e => {\n${between(chats, "    const mshr = e.target.closest('[data-mshr]');", "    const ml = e.target.closest('a[data-mlink]');")}\n  return false; };`, { id: 'w1', ch: () => c });
  const button = doc.querySelector('.mfile > .mshr');
  assert.equal(button.getAttribute('aria-label'), 'Share report.pdf');
  assert.equal(ctx.tap({ target: button, preventDefault() {} }), true);
  assert.deepEqual(ctx.calls.map(x => [x[0], x[1].url]), [['KIT.shareItem', m.url]]);
  doc.body.innerHTML = mediaBtn(c, { ...m, url: '' });
  assert.equal(doc.querySelector('.mshr'), null, 'nothing to share until the upload has an address');
});

function sheet() {
  let ops = null; const told = [], opened = [];
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const window = { WizCore: { apps: () => ({ APP: { messenger: { kind: 'wizard', name: 'Messages' } } }) }, WizOpenApp: id => { opened.push(id); return true; }, dispatchEvent: e => told.push(e.detail.appId), WizAppServices: { claimShare: o => { ops = o; return true; } } };
  vm.runInNewContext(read('../web/core/share-sheet.js'), { window, localStorage: store, sessionStorage: store, CustomEvent: class { constructor(t, o) { this.detail = o?.detail; } }, document: {}, requestAnimationFrame: f => f(), setTimeout, clearTimeout });
  return { ops, told, opened };
}
test('a picked file waits only for the window that asked, with its chat, and opens nothing', () => {
  const { ops, told, opened } = sheet(), asked = { owner: {}, alive: () => true }, other = { owner: {}, alive: () => true };
  assert.equal(ops.place('messenger', { file: new File(['x'], 'a.pdf', { type: 'application/pdf' }) }, 'ann', asked), true);
  assert.deepEqual(told, ['messenger']); assert.deepEqual(opened, []);
  assert.equal(ops.pending('messenger', other).length, 0, 'a second Messages window never takes it');
  const [item] = ops.pending('messenger', asked);
  assert.deepEqual([item.kind, item.name, item.target], ['file', 'a.pdf', 'ann']);
  assert.equal(ops.place('messenger', { file: 'not a file' }, 'ann', asked), false);
});

// The real app-services answer to WizardApp.share.pick.
test('share.pick: off says no, check opens nothing, and a file reaches the sheet only while the window is there', () => {
  const src = read('../web/core/app-services.js'), body = between(src, '  function pickShare(st, args, alive) {', "  const uid = () => 'as-'");
  let on = false; const placed = [], picks = [];
  const ctx = vm.createContext({ window: { WosFiles: { canPick: () => on, pick: o => { picks.push(o); return true; } } }, shareOps: { place: (...a) => { placed.push(a); return true; } } });
  vm.runInContext(body + '\nglobalThis.pickShare = pickShare;', ctx);
  let live = true; const st = { appId: 'messenger' }, ask = args => ctx.pickShare(st, args, () => live);
  assert.equal(ask({ from: 'chats', target: 'ann' }), false); assert.equal(ask({ check: true }), false);
  on = true;
  assert.equal(ask({ check: true }), true); assert.equal(picks.length, 0);
  assert.equal(ask({ from: 'files', target: 'ann' }), true); assert.equal(picks[0].from, 'files');
  assert.equal(picks[0].place('FILE'), true); assert.deepEqual(plain(placed[0].slice(0, 3)), ['messenger', { file: 'FILE' }, 'ann']);
  live = false; assert.equal(picks[0].place('FILE'), false, 'a closed or replaced window gets nothing'); assert.equal(placed.length, 1);
});

/* The real picker (core/files.js) on the tiny DOM. */
const CHATS = [{ id: 'one', title: 'Invoice', at: 300 }, { id: 'broken', title: 'Broken', at: 200 }];
const SEALED = [{ id: 'lab', title: 'Lab', agent: 'private', at: 250 }];
const TURNS = {
  one: [{ at: 300, u: { files: [{ id: 'up1', name: 'mine.docx', mime: 'application/msword', bytes: 5 }, { id: 'v1', name: 'wizard-voice-1.m4a', mime: 'audio/mp4', bytes: 5 }] }, steers: [], media: [{ url: '/wizard/attachments/a', name: 'invoice.pdf', mime: 'application/pdf', bytes: 9 }, { url: '/wizard/attachments/a', name: 'invoice.pdf', mime: 'application/pdf', bytes: 9 }] }],
  lab: [{ at: 250, u: null, steers: [], media: [{ url: '/wizard/attachments/b', name: '<b>lab</b>.pdf', mime: 'application/pdf', bytes: 40 * 1048576 }] }],
};
function picker({ folders = {}, status = 200, tweaks = 'wizard/quick-file-share', read: asFile = async f => ({ name: f.name }) } = {}) {
  const document = createDocument(), said = [], placed = [], asked = [];
  document.documentElement.dataset.tweaks = tweaks;
  const chatSearch = { candidates: (agent = '') => (agent === 'private' ? SEALED : CHATS), rowsOf: async s => { asked.push([s.id, s.agent || '']); if (!TURNS[s.id]) throw new Error('gone'); return TURNS[s.id]; } };
  const window = { WizCore: { chatSearch }, WosAgents: { others: () => [{ id: 'private', privacy: 'private' }, { id: 'helper', privacy: 'standard' }] }, WizLive: { cardAt: s => new Date(s.at * 1000).toISOString() },
    WosChat: { parseRows: rows => rows, time: { day: () => 'Today', clock: () => '09:00' }, asFile, K: { notify: (i, t) => said.push(t) } } };
  const fetch = async url => {
    if (url === '/wizard/files') return { ok: true, json: async () => ({ files: [{ id: 'f1', filename: 'stored.txt', mime: 'text/plain', bytes: 3 }] }) };
    return { ok: status === 200, status, json: async () => ({ entries: folders[decodeURIComponent(url.split('folder=')[1])] || [] }) };
  };
  vm.runInNewContext(read('../web/core/files.js'), { window, document, fetch, AbortController, requestAnimationFrame: f => f(), setTimeout: (f, ms) => (ms === 160 ? f() : setTimeout(f, ms)), console });
  const F = window.WosFiles, names = () => [...document.querySelectorAll('[data-fpfile] b')].map(b => b.textContent);
  const click = sel => { const el = document.querySelector(sel); assert.ok(el, sel); el.click(); };
  return { F, document, said, placed, asked, names, click, open: from => F.pick({ from, place: f => { placed.push(f.name); return true; } }) };
}
test('AI chats: every agent\'s chats newest first, his files and theirs once each, voice notes left out, an unreadable chat said', async () => {
  const p = picker(); assert.equal(p.F.canPick(), true); p.open('chats'); await settle();
  assert.deepEqual(p.asked, [['one', ''], ['lab', 'private'], ['broken', '']]);
  assert.deepEqual(p.names(), ['mine.docx', 'invoice.pdf', '<b>lab</b>.pdf']);
  assert.equal(p.document.querySelectorAll('[data-fpfile]')[2].hasAttribute('disabled'), true, 'over 32 MB cannot be handed over');
  assert.match(p.document.querySelector('.fp-list').textContent, /1 chat couldn’t be read/);
  p.click('[data-fpfile="1"]'); await settle();
  assert.deepEqual(p.placed, ['invoice.pdf']); assert.equal(p.F.pickOpen(), false);
});
test('Wizard Files: folders open, Back leaves the folder before it closes the picker, and an old box lists its stored files', async () => {
  const p = picker({ folders: { '': [{ name: 'Tax & co', is_dir: true }], 'Tax & co': [{ name: 'lease.pdf', is_dir: false, size: 4, mtime: '2026-01-01T00:00:00Z' }] } });
  p.open('files'); await settle(); p.click('[data-fpdir]'); await settle();
  assert.deepEqual(p.names(), ['lease.pdf']);
  assert.equal(p.F.pickBack(), 'file-pick-folder'); await settle(); assert.deepEqual(p.names(), []); assert.equal(p.F.pickOpen(), true);
  assert.equal(p.F.pickBack(), 'file-pick'); assert.equal(p.F.pickOpen(), false); assert.equal(p.F.pickBack(), '');
  const old = picker({ status: 503 }); old.open('files'); await settle(); assert.deepEqual(old.names(), ['stored.txt']);
});
test('a file that can\'t be read stays in the list and says so; closing while it is read attaches nothing', async () => {
  const p = picker({ read: async () => { throw new Error('offline'); } }); p.open('chats'); await settle();
  p.click('[data-fpfile="0"]'); await settle();
  assert.deepEqual([p.said, p.placed, p.F.pickOpen()], [['Couldn’t read this file'], [], true]);
  let done; const slow = picker({ read: () => new Promise(r => { done = r; }) }); slow.open('chats'); await settle();
  slow.click('[data-fpfile="0"]'); slow.F.pickBack(); done({ name: 'late.pdf' }); await settle();
  assert.deepEqual(slow.placed, []);
  assert.equal(picker({ tweaks: '' }).F.canPick(), false);
});
