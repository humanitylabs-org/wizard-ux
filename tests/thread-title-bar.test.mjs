// Open chat header like the Chats title bar (wizard-ux issue 2330, switch wizard/thread-title-bar, off by default): the
// open chat's header drops the old coloured status tile and shows the row's mark after the title (spinner while it
// works, amber dot + Needs you while it waits on the owner, nothing otherwise). Runs the real helpers
// (core/chats-threadacts.js), the real TTB statement and header line of the thread paint (core/chats-threadpaint.js) with
// the real chanNeeds (core/chats-done.js), and the switch's real style sheet. Browser proof: tests/qa-thread-title-bar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/thread-title-bar';
const paint = read('web/core/chats-threadpaint.js'), done = read('web/core/chats-done.js');
const line = (src, marker) => { const i = src.indexOf(marker); assert.ok(i >= 0, marker); return src.slice(i, src.indexOf('\n', i)); };
const ttbStmt = line(paint, '    const TTB = ');
const headLine = line(paint, '      <div class="ch-head">').trim();
const needsStmt = line(done, '  const chanNeeds = ');
const esc = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
// The real live.js list normalizer: the row a box sends (detail or compact listVersion 1, main or routed) becomes the
// session the thread paint reads.
const normalize = (() => {
  const live = withLiveParts(read('web/live.js')), a = live.indexOf('  const READY_OR_ATTENTION'), b = live.indexOf('  /* ---- thread-seen');
  assert.ok(a > 0 && b > a, 'live.js normalizer block found');
  const context = modelContext({});
  vm.runInContext(`${live.slice(a, b)}\nthis.normalize = normalize;`, context);
  return context.normalize;
})();
const isWorkingSrc = line(read('web/core/chats-setup.js'), '  const WORKING_ST = ') + '\n' + line(read('web/core/chats-setup.js'), '  const isWorking = ');
// One header, as the thread paint draws it, for the box row `raw` with the switch on or off: the real normalizer, the
// real isWorking (threadState's working), the real status marks (chats-status.js attOf / stiKind / stiBadge) and the
// real chanNeeds.
function header(on, raw, { isNew = false, NV = null } = {}) {
  const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks: on ? `wizard/archive-hold ${ID}` : 'wizard/archive-hold' } } } });
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInContext(read('web/core/chats-threadacts.js') + '\n' + read('web/core/chats-status.js'), ctx);
  vm.runInContext(`${isWorkingSrc}\nthis.isWorking = isWorking;`, ctx);
  const st = ctx.WizCore.chatsParts.status({ agentName: x => x || 'Wizard', agentRec: x => x, AGS: () => null, esc, H: {}, handledNow: () => false, isWorking: ctx.isWorking });
  st.bindLate({ snoozeLast: () => false });
  const s = normalize(raw);
  Object.assign(ctx, { s, isNew, NV, working: ctx.isWorking(s), w: { thread: s?.id }, esc, sub: '', DL: null, AC: null, NQ: false, privTag: '', chip: '', incognitoAction: '', hacts: '',
    attOf: st.attOf, stiKind: st.stiKind, stiBadge: st.stiBadge, winTitle: () => s?.title || 'New chat', noteIcon: () => '', timeTag: () => '', chanTitle: x => x, dailyName: () => '' });
  vm.runInContext(`${needsStmt}\n${ttbStmt}\nthis.out = \`${headLine}\`;`, ctx);
  return ctx.out;
}
const mark = h => { const m = /<span class="ch-head-mk[^"]*">(.*?)<\/span>(?=<\/div>)/.exec(h); return m ? m[0] : ''; };
const text = h => h.split(/<[^>]*>/).join('');
const S = (id, extra = {}) => ({ id, title: 'Dentist slot', status: 'completed', updated_at: '2026-12-02T10:00:00Z', ...extra });

test('switch on: no status tile; the row\'s mark after the title', () => {
  const needs = header(true, S('a', { wizard_attention: { state: 'needs_you', ask: 'Tue or Thu?' } }));
  assert.doesNotMatch(needs, /ch-head-sti|emo sti/, 'no tile');
  assert.match(mark(needs), /^<span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot" aria-hidden="true"><\/i>Needs you<\/span>$/, 'amber dot + Needs you');
  assert.ok(needs.indexOf('Dentist slot</b></button>') < needs.indexOf('ch-head-mk'), 'after the title, inside the title area');
  assert.ok(needs.indexOf('ch-head-mk') < needs.indexOf('data-slot="thread-header-actions"'), 'before the header buttons and the slot');
  const approval = header(true, S('b', { status: 'waiting_for_approval' }));
  assert.equal(text(mark(approval)), 'Needs you', 'an approval waits on him too');
  assert.equal(text(mark(header(true, S('c', { wizard_attention: { state: 'check', ask: 'Look?' } })))), 'Your call', 'a check');
  const work = header(true, S('d', { status: 'running', wizard_attention: { state: 'needs_you', ask: 'x' } }));
  assert.match(mark(work), /<i class="ch-spin" role="img" aria-label="Working"><\/i>/, 'the spinner while it works, over Needs you');
  assert.doesNotMatch(work, /ch-head-sti/);
  for (const s of [S('e', { wizard_attention: { state: 'done', ask: 'Done.' } }), S('f'), S('g', { archived: true, wizard_attention: { state: 'needs_you', ask: 'x' } })]) {
    const h = header(true, s);
    assert.equal(mark(h), '', 'nothing when done, plain or archived');
    assert.doesNotMatch(h, /ch-head-sti/);
  }
  assert.equal(mark(header(true, S('h', { wizard_attention: { state: 'needs_you', ask: 'x' } }), { isNew: true })), '', 'a new chat has no mark');
});

// Agent chat parity: the same state in a main thread and in host-profile, container and restricted routed threads (ids and
// agent pins as the Service sends them, detail rows and compact listVersion 1 rows) runs through the real normalizer and
// draws the same header.
const ROUTES = { main: ['wizard_1793157258294_34b4a71ae61a', ''], 'host-profile': ['20261028_101500_ab12cd', 'qa-host-profile'],
  container: ['agent-research:20261028_101501_ef34', 'agent-research'], restricted: ['restricted.vault_20261028-101502', 'restricted.vault'] };
test('agent parity: a routed agent\'s chat (host-profile, container, restricted) gets the same header as the main agent\'s', () => {
  const states = { needs: [{ wizard_attention: { state: 'needs_you', ask: 'Tue or Thu?' } }, { attention: { state: 'needs_you', ask: 'Tue or Thu?' } }], working: [{ status: 'running' }, { status: 'running' }], done: [{ wizard_attention: { state: 'done', ask: 'Done.' } }, { attention: { state: 'done', ask: 'Done.' } }] };
  for (const [k, [detail, compact]] of Object.entries(states)) {
    const seen = new Set();
    for (const [kind, [sid, agent]] of Object.entries(ROUTES)) {
      for (const raw of [S(sid, { ...detail, ...(agent ? { agent } : {}) }), { listVersion: 1, id: sid, title: 'Dentist slot', status: 'completed', ...compact, ...(agent ? { agent } : {}) }]) {
        assert.equal(normalize(raw).agent || '', agent, `${kind}: the row keeps its agent`);
        const h = header(true, raw);
        assert.doesNotMatch(h, /ch-head-sti/, `${kind} ${k}: no tile`);
        seen.add(text(mark(h)) + '|' + /ch-spin/.test(h));
      }
    }
    assert.equal(seen.size, 1, `${k}: one mark for every runtime kind and row shape ${[...seen]}`);
    assert.deepEqual([...seen], [{ needs: 'Needs you|false', working: '|true', done: '|false' }[k]], k);
  }
});

test('switch on: rename, Back and the header slot are the same markup as before', () => {
  const s = S('a', { wizard_attention: { state: 'needs_you', ask: 'x' } }), on = header(true, s), off = header(false, s);
  for (const part of ['<button class="ch-back" data-chback aria-label="Back to threads">', '<button type="button" class="ti-b" data-chrename aria-label="Rename thread"><b>Dentist slot</b></button>', '<span data-slot="thread-header-actions"></span>'])
    assert.ok(on.includes(part) && off.includes(part), part);
  assert.equal(on.replace(mark(on), ''), off.replace(/<span class="emo sti [^"]*"[^>]*><svg[^]*?<\/svg><\/span>/, ''), 'only the tile and the mark differ');
});

test('switch off: today\'s header, tile and all', () => {
  const needs = header(false, S('a', { wizard_attention: { state: 'needs_you', ask: 'x' } }));
  assert.match(needs, /<span class="emo sti needs ch-head-sti" title="Needs you" aria-label="Needs you"><svg[^]*?<\/svg><\/span><div class="ti"/);
  assert.doesNotMatch(needs, /ch-head-mk/);
  assert.match(header(false, S('d', { status: 'running' })), /emo sti working ch-head-sti/);
  assert.doesNotMatch(header(false, S('f')), /ch-head-sti|ch-head-mk/, 'no status: no tile, as before');
});

test('the switch: a listed, linked tweak whose sheet gives the header the title bar look only while it is on', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(ID)); assert.ok(!cat.defaults.includes(ID), 'off by default');
  const man = JSON.parse(read('web/tweaks/wizard/thread-title-bar/manifest.json'));
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2330']);
  const sheet = read('web/core/chats.css') + '\n' + read('web/tweaks/wizard/thread-title-bar/tweak.css');
  for (const on of [true, false]) {
    const d = createDocument(); d.documentElement.setAttribute('data-tweaks', on ? ID : 'wizard/archive-hold');
    d.body.innerHTML = '<div class="ch-thread"><div class="ch-head"><button class="ch-back" data-chback></button><div class="ti"><button type="button" class="ti-b" data-chrename><b>T</b></button><span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot"></i>Needs you</span></div><span class="ch-hacts"><button class="ch-hact" data-chact="done"></button></span></div></div>';
    const head = cascade(d.querySelector('.ch-head'), sheet), back = cascade(d.querySelector('.ch-back'), sheet), hact = cascade(d.querySelector('.ch-hact'), sheet), mk = cascade(d.querySelector('.ch-head-mk'), sheet);
    if (on) {
      assert.equal(head['min-height']?.value, '56px'); assert.equal(head['border-bottom']?.value, '0');
      assert.match(head.background?.value || '', /var\(--wz-base/, 'an opaque skin background');
      for (const b of [back, hact]) { assert.equal(b.width?.value, '40px'); assert.equal(b.height?.value, '40px'); assert.equal(b['border-radius']?.value, '50%'); }
      assert.equal(mk.flex?.value, '0 0 auto', 'the mark never shrinks');
    } else {
      assert.notEqual(head['min-height']?.value, '56px'); assert.notEqual(back.width?.value, '40px');
    }
  }
});
