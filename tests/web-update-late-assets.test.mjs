import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withShellParts } from './fixtures/shell-parts.mjs';

// wizard-ux#2804: an owner box had no ux-version.txt (404), so web-update.js fingerprinted every script and stylesheet
// the page had loaded. The shell loads core/unified-inbox.css minutes later, the list grew by one, and "Wizard update
// ready" showed with no update, again after every Update. Later checks now fingerprint the first check's files only.
// The real web/core/web-update.js in node:vm, a synthetic document and a fake server answering 404 for the version file.
function page() {
  const etags = new Map([['desktop.html', 'W/"d1"'], ['core/app.js', 'W/"a1"'], ['core/app.css', 'W/"c1"']]);
  const links = [{ src: '/wizard-os-home/core/app.js' }, { href: '/wizard-os-home/core/app.css' }];
  const asked = [];
  const el = a => ({ getAttribute: k => a[k] ?? null });
  const banner = { id: 'dvWeb', dataset: {}, classList: { toggle() {} }, setAttribute() {}, addEventListener() {}, remove() {}, innerHTML: '' };
  let mounted = false;
  const body = { appendChild() { mounted = true; }, prepend() { mounted = true; } };
  const document = { currentScript: { src: 'https://box.invalid/wizard-os-home/core/web-update.js' }, body, hidden: false, activeElement: null,
    querySelector: () => null, querySelectorAll: () => links.map(el), getElementById: id => (id === 'dvWeb' && mounted ? banner : null),
    createElement: () => banner, addEventListener() {} };
  const window = { WizAppServices: { update: { announce() {}, reloadPlan: () => ({ ok: true, blocking: [] }) } }, WizCore: { apps: () => ({ APPS: [] }) } };
  const fetch = async u => {
    const p = new URL(u).pathname.replace('/wizard-os-home/', ''); asked.push(p);
    if (!etags.has(p)) return { ok: false, status: 404, text: async () => '', json: async () => ({}), headers: { get: () => null } };
    return { ok: true, status: 200, body: { cancel() {} }, headers: { get: k => (k === 'etag' ? etags.get(p) : null) } };
  };
  const context = { window, document, URL, JSON, String, Promise, Date, navigator: { onLine: true }, fetch,
    sessionStorage: { getItem: () => null, setItem() {} },
    location: { href: 'https://box.invalid/wizard-os-home/desktop.html', pathname: '/wizard-os-home/desktop.html', origin: 'https://box.invalid', reload() {} },
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, addEventListener() {} };
  vm.runInNewContext(withShellParts(readFileSync(new URL('../web/core/web-update.js', import.meta.url), 'utf8')), context);
  const web = window.WizWebUpdate;
  web.init({ shell: 'desktop', mount: () => body, prepend: true, toast() {} });
  return { web, etags, links, asked, banner: () => (mounted ? banner.innerHTML : '') };
}

test('a stylesheet loaded after the first check is not an update (ux-version.txt 404)', async () => {
  const p = page();
  await p.web.check(true);
  assert.ok(p.asked.includes('ux-version.txt'), 'asks the version file first');
  assert.ok(p.web.version.includes('core/app.css'), 'falls back to the loaded files');
  // Minutes later the shell loads one more file of the same build.
  p.links.push({ href: '/wizard-os-home/core/unified-inbox.css' });
  p.etags.set('core/unified-inbox.css', 'W/"u1"');
  for (let i = 0; i < 3; i++) await p.web.check(true);
  assert.equal(p.web.pending, false);
  assert.doesNotMatch(p.banner(), /Wizard update ready/);
});

test('a changed ETag on a file from the first check still shows the banner', async () => {
  const p = page();
  await p.web.check(true);
  p.links.push({ href: '/wizard-os-home/core/unified-inbox.css' });
  p.etags.set('core/unified-inbox.css', 'W/"u1"');
  await p.web.check(true);
  assert.equal(p.web.pending, false);
  p.etags.set('core/app.js', 'W/"a2"');
  await p.web.check(true);
  assert.equal(p.web.pending, true);
  assert.match(p.banner(), /Wizard update ready/);
});

test('a failed first header read does not pin the file list', async () => {
  const p = page();
  const realGet = p.etags.get.bind(p.etags);
  let fail = true; p.etags.get = k => { if (fail && k === 'core/app.js') { fail = false; throw new Error('offline'); } return realGet(k); };
  await p.web.check(true);
  assert.equal(p.web.version, '', 'a network error gives no fingerprint');
  p.links.push({ href: '/wizard-os-home/core/later.css' }); p.etags.set('core/later.css', 'W/"l1"');
  await p.web.check(true);
  assert.ok(p.web.version.includes('core/later.css'), 'the first successful check sets the list');
  assert.equal(p.web.pending, false);
});

// The Dockerfile's own line, run on a small tree: 64 hex, the same for the same files, new when a shipped file changes,
// unchanged by owner-generated data.js/summaries.js and build.json.
test('the image writes ux-version.txt from the shipped files only', () => {
  const docker = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const line = docker.split('\n').find(l => /^RUN .*> ux-version\.txt$/.test(l));
  assert.ok(line, 'Dockerfile writes ux-version.txt');
  assert.ok(docker.indexOf('stamp-assets.sh /usr/share') < docker.indexOf(line), 'after the assets are stamped');
  const dir = mkdtempSync(join(tmpdir(), 'uxv-2804-'));
  const root = join(dir, 'usr/share/nginx/wizard-ux'); mkdirSync(join(root, 'core'), { recursive: true });
  const cmd = line.slice(4).replace('/usr/share/nginx/wizard-ux', root);
  const version = () => { execFileSync('sh', ['-c', cmd]); return readFileSync(join(root, 'ux-version.txt'), 'utf8').trim(); };
  try {
    writeFileSync(join(root, 'desktop.html'), '<html>'); writeFileSync(join(root, 'core/app.js'), 'a');
    writeFileSync(join(root, 'ux-version.txt'), 'from a dev checkout');
    const v1 = version();
    assert.match(v1, /^[0-9a-f]{64}$/);
    assert.equal(version(), v1, 'same files, same version');
    for (const f of ['data.js', 'summaries.js', 'build.json']) writeFileSync(join(root, f), String(Math.random()));
    assert.equal(version(), v1, 'owner data and build.json do not count');
    writeFileSync(join(root, 'core/app.js'), 'b');
    assert.notEqual(version(), v1, 'a shipped change is a new version');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
