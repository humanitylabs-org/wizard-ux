// The kit's one busy state for a button that starts work (wizard-ux#2879), served at /wizard-os-home/kit/wizard-busy.js,
// byte-identical to wizard-os style/busy.js; the canonical style policy mirror hash-locks it and the new wizard-ui.css.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const kit = readFileSync(new URL('web/kit/wizard-busy.js', root));
const css = readFileSync(new URL('web/kit/wizard-ui.css', root));
const policy = JSON.parse(readFileSync(new URL('tools/style/style-policy.json', root), 'utf8'));
const sha = b => createHash('sha256').update(b).digest('hex');

// static-rule: the kit mirrors and the canonical style policy must agree byte for byte (files that must agree).
test('kit copies match the canonical hashes in the style policy', () => {
  assert.deepEqual(policy.assets['wizard-busy.js'], { source: 'style/busy.js', sha256: sha(kit) });
  assert.equal(policy.assets['busy.js'].sha256, sha(kit));
  assert.equal(policy.assets['wizard-ui.css'].sha256, sha(css));
});

function load() {
  const window = {};
  vm.runInNewContext(kit.toString('utf8'), { window, globalThis: window });
  return window.WzBusy;
}
function el(tag, doc) {
  const e = { tagName: tag, ownerDocument: doc, parentNode: null, childNodes: [], attrs: {}, style: { minWidth: '' }, className: '', hidden: false, textContent: '',
    classList: { contains: c => e.className.split(' ').includes(c) },
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return k in e.attrs ? e.attrs[k] : null; }, removeAttribute(k) { delete e.attrs[k]; },
    replaceChildren(...k) { e.childNodes = k; }, getBoundingClientRect: () => ({ width: 96 }),
    get nextElementSibling() { const s = e.parentNode?.kids || []; return s[s.indexOf(e) + 1] || null; } };
  if (tag === 'button') e.disabled = false;
  return e;
}
function setup() {
  const doc = { createElement: t => el(t, doc) };
  const parent = { kids: [], insertBefore(n, ref) { n.parentNode = parent; const i = ref ? parent.kids.indexOf(ref) : -1; parent.kids.splice(i < 0 ? parent.kids.length : i, 0, n); } };
  const button = doc.createElement('button'); const label = { nodeType: 3, data: 'Import' };
  button.childNodes = [label]; parent.insertBefore(button, null);
  return { parent, button, label };
}

test('busy in the same tap, double tap ignored, button restored', async () => {
  const B = load(); const { button, label } = setup();
  let calls = 0, done; const work = () => { calls++; return new Promise(r => { done = r; }); };
  const run = B.run(button, work, { label: 'Importing…' });
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.equal(button.childNodes[0].textContent, 'Importing…');
  assert.equal(B.run(button, work), run);
  assert.equal(calls, 1);
  done('ok');
  assert.equal(await run, 'ok');
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute('aria-busy'), null);
  assert.deepEqual(button.childNodes, [label]);
});

test('failure brings the button back with the message under it, cleared on the next try', async () => {
  const B = load(); const { button, parent, label } = setup();
  assert.equal(await B.run(button, () => Promise.reject(new Error('X did not answer.')), { label: 'Importing…' }), undefined);
  assert.equal(button.disabled, false);
  assert.deepEqual(button.childNodes, [label]);
  const msg = parent.kids[1];
  assert.equal(msg.className, 'wz-busy-error');
  assert.equal(msg.getAttribute('role'), 'alert');
  assert.equal(msg.textContent, 'X did not answer.');
  let done; const next = B.run(button, () => new Promise(r => { done = r; }));
  assert.equal(msg.textContent, ''); assert.equal(msg.hidden, true);
  done(); await next;
  assert.equal(parent.kids.length, 2, 'reuses the one message slot');
});
