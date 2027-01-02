import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { withSkinHostParts } from './fixtures/skin-host-parts.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';

// Robert's iPhone (24 Oct 2026) started a new shell against a cached old notif-bell.js and died at boot.
// The image build stamps every local script/stylesheet with its file hash so a release only ever loads its own files.
const STAMP = new URL('../tools/stamp-assets.sh', import.meta.url).pathname;
const WEB = new URL('../web', import.meta.url).pathname;
function stamped(t, edit = () => {}) { // (edit: a change to the copy before the stamp runs)
  const d = mkdtempSync(join(tmpdir(), 'stamp-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  cpSync(WEB, d, { recursive: true }); edit(d);
  execFileSync('sh', [STAMP, d]); return d;
}

// a file of a tree the stamp (or the image build) just wrote: its output, not source
const inTree = (dir, f) => readFileSync(join(dir, f), 'utf8');

const RE = /^[0-9a-f]{12}$/;
const tokenOf = h => h.match(/<meta name="wos-release" content="([0-9a-f]+)">/)?.[1];

const sha = (d, f) => createHash('sha1').update(readFileSync(join(d, f))).digest('hex').slice(0, 12);
const refsOf = h => [...h.matchAll(/(?:src|href)="((?:\/wizard-os-home\/)?[A-Za-z0-9._][A-Za-z0-9._/-]*\.(?:js|css))(?:\?v=([0-9a-f]+))?"/g)].map(m => [m[1].replace('/wizard-os-home/', ''), m[2]]);
const allRefs = d => new Map(['index.html', 'desktop.html'].flatMap(p => refsOf(inTree(d, p))));

test('every local script and stylesheet in both shells carries the version of its own content', t => {
  const d = stamped(t);
  for (const page of ['index.html', 'desktop.html']) {
    const h = inTree(d, page);
    assert.match(tokenOf(h) || '', RE, `${page} has its release meta`);
    const refs = refsOf(h);
    assert.ok(refs.length > 40, `${page} has its links`);
    for (const [ref, got] of refs) {
      if (/(^|\/)(data|summaries)\.js$/.test(ref)) { assert.equal(got, undefined, `${ref} stays unstamped`); continue; }
      assert.equal(got, sha(d, ref), `${page}: ${ref} is named by what the server sends (sw.js checks it)`);
    }
  }
});

// wizard-ux#3459: every release gave all 307 files a new address, so the first reload after one downloaded 6.5 MB.
test('a release renews only what it changed', t => {
  const changed = ['app-pinch.js', 'core/os-updates.js', 'core/phone-sections.css'];
  const a = allRefs(stamped(t)), b = allRefs(stamped(t, d => changed.forEach(f => writeFileSync(join(d, f), inTree(d, f) + '\n/* next release */\n'))));
  const renewed = [...b].filter(([f, v]) => a.get(f) !== v).map(([f]) => f);
  assert.deepEqual([...a.keys()], [...b.keys()], 'the same parts');
  // (phone and desktop may hold a changed file in a part each; core/file-versions.js names every file, so its part moves too)
  assert.ok(renewed.length >= changed.length && renewed.length <= changed.length * 2 + 2, `renewed: ${renewed.join(', ')}`);
});

test('the parts hold every script and stylesheet of the page, in the page\'s order, each file by itself', t => {
  const d = stamped(t);
  for (const page of ['index.html', 'desktop.html']) {
    const names = h => [...h.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"?]+\.(?:js|css))[^"]*"(?:[^>]*? data-files="([^"]+)")?[^>]*>/g)].flatMap(m => m[2] ? m[2].split(' ') : [m[1]]);
    const source = names(readFileSync(new URL('../web/' + page, import.meta.url), 'utf8')), built = names(inTree(d, page));
    assert.deepEqual(built, source, page);
  }
  const parts = [...allRefs(d).keys()].filter(f => f.startsWith('bundle/'));
  assert.ok(parts.length > 30 && parts.length < 140, String(parts.length));
  for (const f of parts.filter(f => f.endsWith('.js'))) assert.doesNotThrow(() => new vm.Script(inTree(d, f)), f);
  assert.ok(!parts.some(f => inTree(d, f).includes('/* core/pin-doc.js */')), 'a pinned app\'s page stops at pin-doc.js: nothing below it may share its part');
});

test('in a part an error stops only its own file, strict mode stays in its own file, and a file that reads its address is not in one', t => {
  const d = stamped(t, d => {
    writeFileSync(join(d, 'core/one-a.js'), "'use strict';\nwindow.a = (function () { return this; })() === undefined;\n");
    writeFileSync(join(d, 'core/one-b.js'), 'window.b0 = 1; throw new Error("b broke");\n');
    writeFileSync(join(d, 'core/one-c.js'), 'window.c = (function () { return !!this; })();\n');
    writeFileSync(join(d, 'core/one-d.js'), 'window.at = document?.currentScript?.src;\n');
    writeFileSync(join(d, 'index.html'), '<meta charset="utf-8">\n  <script src="core/one-a.js"></script>\n  <script src="core/one-b.js"></script>\n  <script src="core/one-c.js"></script>\n  <script src="core/one-d.js"></script>\n');
  });
  const window = {}, told = [];
  for (const [f] of refsOf(inTree(d, 'index.html'))) vm.runInNewContext(inTree(d, f), { window, URL, reportError: e => told.push(e.message), document: { currentScript: { src: 'https://box.test/wizard-os-home/' + f } } });
  assert.deepEqual({ ...window }, { a: true, b0: 1, c: true, at: 'https://box.test/wizard-os-home/core/one-d.js' });
  assert.deepEqual(told, ['b broke']);
  assert.ok(refsOf(inTree(d, 'index.html')).some(([f]) => f.startsWith('bundle/')), 'and some of them did share a part');
});

// core/app-capture.js is its own microphone module: in a part it handed the whole part to the microphone, and no recording
// could start (wizard-ux#3459, found in review). However a file asks for its address, it keeps its own tag.
test('a script that may read its own address, and a stylesheet that does not end, never share a part', t => {
  const asks = ['W.document?.currentScript?.src', "document['currentScript'].src", "import('./x.js')", 'import.meta.url', '[...document.scripts].at(-1).src', `document.querySelector('script[src*="ask"]')`];
  const d = stamped(t, d => {
    const js = asks.map((_, i) => `core/ask-${i}.js`), css = ['core/ok-a.css', 'core/open.css', 'core/ok-b.css', 'core/ok-c.css'];
    asks.forEach((a, i) => writeFileSync(join(d, js[i]), `window.x${i} = () => ${a};\n`));
    css.forEach(f => writeFileSync(join(d, f), f.includes('open') ? '.a { color: red;\n' : '.b::after { content: "}{"; } /* { */\n'));
    writeFileSync(join(d, 'index.html'), '<meta charset="utf-8">\n' + css.map(f => `  <link rel="stylesheet" href="${f}">\n`).join('') + js.map(f => `  <script src="${f}"></script>\n`).join(''));
  });
  const own = refsOf(inTree(d, 'index.html')).map(([f]) => f);
  asks.forEach((a, i) => assert.ok(own.includes(`core/ask-${i}.js`), a));
  assert.ok(own.includes('core/open.css'));
  const real = stamped(t);
  for (const page of ['index.html', 'desktop.html']) for (const f of ['core/app-capture.js', 'core/app-services.js', 'core/chat-kit.js', 'live.js'])
    assert.ok(refsOf(inTree(real, page)).some(([r]) => r === f), `${page}: ${f} has its own tag`);
});

test('module imports carry the version too, so a changed dependency gets a new URL (Codex, #428)', t => {
  const d = stamped(t);
  const has = (f, ref, dep) => assert.ok(inTree(d, f).includes(`from '${ref}?v=${sha(d, dep)}'`), `${f} imports ${ref} by its version`);
  has('core/thread-swipe-back.js', './swipe-intent.js', 'core/swipe-intent.js'); has('store/store.js', './store-status.js', 'store/store-status.js');
  has('skins/obsidian/skin.js', './intro.js', 'skins/obsidian/intro.js'); has('skins/landscapes/skin.js', '../obsidian/intro.js', 'skins/obsidian/intro.js');
  const e = stamped(t, d => writeFileSync(join(d, 'core/swipe-intent.js'), inTree(d, 'core/swipe-intent.js') + '\n// next release\n'));
  assert.notEqual(allRefs(e).get('core/thread-swipe-back.js'), allRefs(d).get('core/thread-swipe-back.js'), 'and so does the module that imports it');
});

// Live box, 18 Nov 2026: kit/controls.css came back as a 304 on every open because phone-connect.css @imports it
// unstamped, so it never got the year-long cache the stamped files get (wizard-ux#1583).
test('relative CSS @imports carry the version; other origins and absolute paths stay plain', t => {
  const d = stamped(t);
  assert.ok(inTree(d, 'core/phone-connect.css').includes(`@import url("../kit/controls.css?v=${sha(d, 'kit/controls.css')}");`));
  writeFileSync(join(d, 'b.css'), 'b{}\n');
  writeFileSync(join(d, 'probe.css'), '@import url("https://x.org/a.css");\n@import "/abs.css";\n@import \'./b.css\';\n');
  execFileSync('sh', [STAMP, d]);
  const css = inTree(d, 'probe.css');
  assert.ok(css.includes('@import url("https://x.org/a.css");') && css.includes('@import "/abs.css";'));
  assert.ok(css.includes(`@import './b.css?v=${sha(d, 'b.css')}';`));
  const pc = inTree(d, 'core/phone-connect.css');
  assert.ok(pc.includes(`controls.css?v=${sha(d, 'kit/controls.css')}"`) && !/\?v=[0-9a-f]+\?v=/.test(pc), 'a restamp swaps the version, never adds a second');
});

test('files the shell loads by name (skins, tweaks, the pinned page) get their own version too', t => {
  const d = stamped(t), window = {}, v = tokenOf(inTree(d, 'index.html'));
  vm.runInNewContext(inTree(d, 'core/file-versions.js'), { window, URL, document: { baseURI: 'https://box.test/wizard-os-home/', currentScript: { src: 'https://box.test/wizard-os-home/core/file-versions.js?v=x' }, querySelector: () => ({ content: v }) } });
  const V = window.WizFileVersions;
  assert.equal(V.of('https://box.test/wizard-os-home/skins/nebula/skin.js'), v, 'a file this release does not have: the release');
  assert.equal(V.of('core/unified-inbox.js'), sha(d, 'core/unified-inbox.js'));
  assert.equal(V.add('tweaks/catalog.json'), `tweaks/catalog.json?v=${sha(d, 'tweaks/catalog.json')}`);
  const versions = JSON.parse(/\/\*versions\*\/(\{.*?\})\/\*end\*\//.exec(inTree(d, 'core/offline-session-config.js'))[1]);
  assert.equal(versions['core/base.css'], sha(d, 'core/base.css'), 'the pinned-app worker knows them as well');
  const catalog = JSON.parse(inTree(d, 'tweaks/catalog.json')), one = catalog.tweaks[0];
  assert.deepEqual(catalog.manifests[one], JSON.parse(inTree(d, `tweaks/${one}/manifest.json`)), 'the catalog brings every switch\'s manifest');
});
