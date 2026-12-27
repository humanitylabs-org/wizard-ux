// Open chat header like the Chats title bar (wizard-ux issue 2330, on for everyone since James's yes, 4 Dec 2026; switch
// wizard/thread-title-bar removed): the open chat's header has no coloured status tile and shows the row's mark after the
// title (spinner while it works, amber dot + Needs you while it waits on the owner, nothing otherwise). Runs the real
// helpers (core/chats-threadacts.js), the real headMark statement and header line of the thread paint
// (core/chats-threadpaint.js) with the real chanNeeds (core/chats-done.js), and the real style sheets. Browser proof:
// tests/qa-thread-title-bar.cjs.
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
const markStmt = line(paint, '    const headMark = ');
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
// One header, as the thread paint draws it, for the box row `raw`: the real normalizer, the real isWorking
// (threadState's working), the real status marks (chats-status.js attOf / stiKind) and the real chanNeeds.
function header(raw, { isNew = false, NV = null, privTag = '', tweaks = 'wizard/update-bug-reports' } = {}) {
  const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks } } } });
  ctx.window = ctx; ctx.globalThis = ctx; ctx.WizChatsListModel = modelContext({}).WizChatsListModel;
  vm.runInContext(read('web/core/chats-inboxrows.js') + '\n' + read('web/core/chats-threadacts.js') + '\n' + read('web/core/chats-status.js'), ctx);
  vm.runInContext(`${isWorkingSrc}\nthis.isWorking = isWorking;`, ctx);
  const st = ctx.WizCore.chatsParts.status({ agentName: x => x || 'Wizard', agentRec: x => x, AGS: () => null, esc, H: {}, handledNow: () => false, isWorking: ctx.isWorking });
  st.bindLate({ snoozeLast: () => false });
  const s = normalize(raw);
  Object.assign(ctx, { s, isNew, NV, working: ctx.isWorking(s), w: { thread: s?.id }, esc, sub: '', DL: null, AC: null, privTag, chip: '', incognitoAction: '', hacts: '',
    attOf: st.attOf, stiKind: st.stiKind, winTitle: () => s?.title || 'New chat', noteIcon: () => '', timeTag: () => '', chanTitle: x => x, dailyName: () => '' });
  vm.runInContext(`${needsStmt}\n${markStmt}\nthis.out = \`${headLine}\`;`, ctx);
  return ctx.out;
}
const mark = h => { const m = /<span class="ch-head-mk[^"]*">(.*?)<\/span>(?=<\/div>)/.exec(h); return m ? m[0] : ''; };
const text = h => h.split(/<[^>]*>/).join('');
const S = (id, extra = {}) => ({ id, title: 'Dentist slot', status: 'completed', updated_at: '2026-12-02T10:00:00Z', ...extra });

test('no status tile; the row\'s mark after the title', () => {
  const needs = header(S('a', { wizard_attention: { state: 'needs_you', ask: 'Tue or Thu?' } }));
  assert.doesNotMatch(needs, /ch-head-sti|emo sti/, 'no tile');
  assert.match(mark(needs), /^<span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot" aria-hidden="true"><\/i>Needs you<\/span>$/, 'amber dot + Needs you');
  assert.ok(needs.indexOf('Dentist slot</b></button>') < needs.indexOf('ch-head-mk'), 'after the title, inside the title area');
  assert.ok(needs.indexOf('ch-head-mk') < needs.indexOf('data-slot="thread-header-actions"'), 'before the header buttons and the slot');
  const approval = header(S('b', { status: 'waiting_for_approval' }));
  assert.equal(text(mark(approval)), 'Needs you', 'an approval waits on him too');
  assert.equal(text(mark(header(S('c', { wizard_attention: { state: 'check', ask: 'Look?' } })))), 'Your call', 'a check');
  const work = header(S('d', { status: 'running', wizard_attention: { state: 'needs_you', ask: 'x' } }));
  assert.match(mark(work), /<i class="ch-spin" role="img" aria-label="Working"><\/i>/, 'the spinner while it works, over Needs you');
  assert.doesNotMatch(work, /ch-head-sti/);
  for (const s of [S('e', { wizard_attention: { state: 'done', ask: 'Done.' } }), S('f'), S('g', { archived: true, wizard_attention: { state: 'needs_you', ask: 'x' } })]) {
    const h = header(s);
    assert.equal(mark(h), '', 'nothing when done, plain or archived');
    assert.doesNotMatch(h, /ch-head-sti/);
  }
  assert.equal(mark(header(S('h', { wizard_attention: { state: 'needs_you', ask: 'x' } }), { isNew: true })), '', 'a new chat has no mark');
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
        const h = header(raw);
        assert.doesNotMatch(h, /ch-head-sti/, `${kind} ${k}: no tile`);
        seen.add(text(mark(h)) + '|' + /ch-spin/.test(h));
      }
    }
    assert.equal(seen.size, 1, `${k}: one mark for every runtime kind and row shape ${[...seen]}`);
    assert.deepEqual([...seen], [{ needs: 'Needs you|false', working: '|true', done: '|false' }[k]], k);
  }
});

test('rename, Back and the header slot keep their markup; no state draws the old tile, a failed chat included', () => {
  const s = S('a', { wizard_attention: { state: 'needs_you', ask: 'x' } }), h = header(s);
  for (const part of ['<button class="ch-back" data-chback aria-label="Back to threads">', '<button type="button" class="ti-b" data-chrename aria-label="Rename thread"><b>Dentist slot</b></button>', '<span data-slot="thread-header-actions"></span>'])
    assert.ok(h.includes(part), part);
  for (const raw of [s, S('d', { status: 'running' }), S('x', { status: 'failed' }), S('y', { status: 'unknown' }), S('f')]) {
    const out = header(raw);
    assert.doesNotMatch(out, /ch-head-sti|emo sti/, raw.status + ': no tile');
    assert.match(out, /<\/button><div class="ti"/, raw.status + ': the title follows Back');
  }
  assert.equal(mark(header(S('x', { status: 'failed' }))), '', 'a failed chat: no mark, as its row (the Needs retry card says it)');
});

test('no switch: gone from the catalog (tests/tweak-packages clears a saved choice for it)', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  for (const k of ['tweaks', 'defaults', 'promotedDefaults']) assert.ok(!(cat[k] || []).includes(ID), k);
});

test('the header wears the title bar look for everyone', () => {
  const sheet = read('web/core/chats.css') + '\n' + read('web/core/chats-title-bar.css');
  const d = createDocument(); d.documentElement.setAttribute('data-tweaks', 'wizard/update-bug-reports');
  d.body.innerHTML = '<div class="ch-thread"><div class="ch-head"><button class="ch-back" data-chback></button><div class="ti"><button type="button" class="ti-b" data-chrename><b>T</b></button><span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot"></i>Needs you</span></div></div></div>';
  const head = cascade(d.querySelector('.ch-head'), sheet), back = cascade(d.querySelector('.ch-back'), sheet), mk = cascade(d.querySelector('.ch-head-mk'), sheet);
  assert.equal(head['min-height']?.value, '56px'); assert.equal(head['border-bottom']?.value, '0');
  assert.match(head.background?.value || '', /var\(--wz-base/, 'an opaque skin background');
  assert.equal(back.width?.value, '40px'); assert.equal(back.height?.value, '40px'); assert.equal(back['border-radius']?.value, '50%');
  assert.equal(mk.flex?.value, '0 0 auto', 'the mark never shrinks');
});

// owner-correction: humanitylabs-org/wizard-ux#2441 · 2026-12-04 · "Can we right-align Needs you?"
test('the mark sits at the right end of the title area, next to the header buttons, for any title', () => {
  const sheet = read('web/core/chats.css') + '\n' + read('web/core/chats-title-bar.css');
  const d = createDocument(); d.documentElement.setAttribute('data-tweaks', 'wizard/update-bug-reports');
  d.body.innerHTML = '<div class="ch-thread"><div class="ch-head"><button class="ch-back" data-chback></button><div class="ti"><button type="button" class="ti-b" data-chrename><b>T</b></button><span class="ch-head-mk ch-post-st needs"><i class="ch-chan-dot"></i>Needs you</span></div></div></div>';
  const mk = cascade(d.querySelector('.ch-head-mk'), sheet), ti = cascade(d.querySelector('.ti'), sheet), tb = cascade(d.querySelector('.ti-b'), sheet);
  assert.equal(ti.flex?.value, '1 1 auto', 'the title area fills the header up to the buttons');
  assert.equal(mk['margin-left']?.value, 'auto', 'the mark is pushed to the title area\'s right end');
  assert.equal(mk.flex?.value, '0 0 auto', 'the mark never shrinks; the title ends in an ellipsis instead');
  assert.equal(mk['white-space']?.value, 'nowrap', 'Needs you stays on one line');
  assert.equal(tb.flex?.value, '0 1 auto', 'the Rename button keeps only the title\'s width, so its tap area never covers the mark');
  // A private agent's chat: the Private badge stays by the title and the mark is still the last thing before the buttons.
  const priv = '<span class="ch-privtag" data-wiz-private="">Private</span>';
  const h = header(S('p', { wizard_attention: { state: 'needs_you', ask: 'x' } }), { privTag: priv });
  assert.ok(h.indexOf('Dentist slot</b></button>' + priv) >= 0, 'the Private badge follows the title');
  assert.match(h, /<span class="ch-head-mk ch-post-st needs">.*?Needs you<\/span><\/div>/, 'the mark is the title area\'s last item');
});

test('a chat that only waits on its watcher: the clock with wizard/clear-chat-marks on (issue 3278), else the spinner', () => {
  const wait = S('w', { wizard_follow_up: { active: true, count: 1, names: ['Folder'] } }), tweaks = 'wizard/clear-chat-marks';
  const name = h => /role="img" aria-label="([^"]+)"/.exec(mark(h))?.[1] || '';
  assert.equal(name(header(wait)), 'Working');
  assert.equal(name(header(wait, { tweaks })), 'Waiting');
  assert.equal(name(header({ ...wait, status: 'running' }, { tweaks })), 'Working', 'live work wins');
  assert.equal(text(mark(header({ ...wait, wizard_attention: { state: 'needs_you', ask: 'Keep it?' } }, { tweaks }))), 'Needs you');
});
