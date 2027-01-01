// Done chats in one line (humanitylabs-org/wizard-ux#3394, switch wizard/done-collapsed, off by default).
// Runs the real list model and the real Inbox rows part (core/chats-inboxrows.js) over one fake box. Off: Inbox is what
// origin/main draws. On: the finished chats leave the list for one closed "Done · N" row at its end; whatever still
// waits on him stays a full row. The main agent's list and routed agents' (host-profile, container, restricted) alike.
// Browser proof: tests/qa-done-collapsed.cjs. Run: node --test tests/done-collapsed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const PART = 'web/core/chats-inboxrows.js', SWITCH = 'wizard/done-collapsed';
const M = modelContext({}).WizChatsListModel, NOW = Date.now(), iso = t => new Date(t).toISOString();
const att = (state, ask = 'x') => ({ attention: { state, ask } });
const sessions = () => [
  { id: 'needs', ...att('needs_you', 'Window or aisle?') }, { id: 'check', ...att('check', 'Feels right?') },
  { id: 'failed', status: 'failed' }, { id: 'noAccess', status: 'queued', queueReason: 'provider_access' }, { id: 'asks', status: 'waiting_for_approval' }, { id: 'pinned', ...att('done') }, { id: 'back', ...att('done') },
  { id: 'done', ...att('done') }, { id: 'fyiNew', ...att('fyi'), fresh: true }, { id: 'plain' },
  { id: 'run', status: 'running' }, { id: 'slept', ...att('done'), deferred: true },
].map((s, i) => ({ title: 'T ' + s.id, status: 'completed', messageCount: 2, updatedAt: iso(NOW - (i + 1) * 60e3), lastAssistantAt: iso(NOW - (i + 1) * 60e3), ...s }));
const DONE = ['done', 'fyiNew', 'plain'];
const working = s => s.status === 'running';

function box({ on = false, secOpen = {}, rows = sessions(), src = read(PART), plan = null } = {}) {
  const ctx = vm.createContext({ console, setTimeout });
  ctx.window = ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: on ? SWITCH : '' } } };
  ctx.WizChatsListModel = M;
  ctx.WosChatPins = { ids: () => ['pinned'], unpinned: () => new Set() };
  ctx.WizCore = { chatsParts: {}, inboxPlace: () => ({ sent: new Map(), placed: s => s.id === 'back' }), ...(plan ? { attentionTriage: { on: () => true, TOP: 3, plan } } : {}) };
  vm.runInContext(src, ctx);
  const chatVars = { readyOrder: 'newest', secOpen }, c = {}, routed = { ops: 'host-profile', box: 'container', locked: 'restricted' };
  const LIVE = { workGroups: l => ({ working: l.filter(working), ready: l.filter(s => !working(s) && !s.deferred), deferred: l.filter(s => s.deferred), archive: [] }), cardAt: s => s.updatedAt,
    session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh, agentInbox: { needs: () => [], records: () => [] } };
  const ib = ctx.WizCore.chatsParts.inboxrows({ actNeeds: s => s.status === 'waiting_for_approval' || s.attention?.state === 'needs_you', actUnread: s => !working(s) && !!s.fresh,
    AGS: () => ({ sigil: () => '', defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }), ago: () => 'ago', attOf: s => s.attention || null, chanAt: s => Date.parse(s.updatedAt),
    chanFace: n => ({ emoji: '', label: n }), chanStore: () => ({ channels: [] }), chatVars, ch: () => c, clip: String, elOf: () => null, esc: String, isWorking: working, LIVE, noteAt: () => 0, noteRow: () => '',
    renderChatList() {}, rowAgent: () => 'hermes', spacesOf: () => [], threadAct() {}, toast() {}, W: {}, winAgent: w => routed[w.id] || '' });
  return { html: (id = 'main') => ib.inboxRowsBody({ id }, rows, { awake: [], later: [] }) };
}
const secs = html => Object.fromEntries([...html.matchAll(/<section class="[^"]*" data-sec="(\w+)">([\s\S]*?)<\/section>/g)].map(m => [m[1], [...m[2].matchAll(/data-chopen="([^"]+)"/g)].map(r => r[1])]));
const head = html => /data-sectoggle="inboxDone"[^>]*>.*?<\/button>/.exec(html)?.[0] || '';
const LISTS = ['main', 'ops', 'box', 'locked'];

test('off: no Done row, every finished chat is a full row, as origin/main draws it', t => {
  let main = null; try { main = execFileSync('git', ['show', 'origin/main:' + PART], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { t.diagnostic('origin/main not fetched'); }
  for (const w of LISTS) {
    const html = box().html(w);
    assert.equal(head(html), '');
    for (const id of DONE) assert.ok(secs(html).ready.includes(id), id);
    if (main) assert.equal(html, box({ src: main }).html(w), w + ': byte-identical');
  }
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(SWITCH) && !cat.defaults.includes(SWITCH), 'listed, off by default');
});

test('on: finished chats are one closed "Done · N" row after everything else; what waits on him stays a row', () => {
  for (const w of LISTS) {
    const html = box({ on: true }).html(w), s = secs(html);
    assert.match(head(html), /aria-expanded="false" aria-label="Done, 3 chats"><span>Done · 3<\/span>/, w);
    assert.deepEqual(s.inboxDone, [], 'closed: no rows');
    for (const id of ['needs', 'check', 'failed', 'noAccess', 'asks', 'pinned', 'back']) assert.ok(s.ready.includes(id), id + ' stays');
    for (const id of DONE) assert.ok(!html.includes(`data-chopen="${id}"`), id + ' is folded');
    assert.ok(html.indexOf('data-sec="inboxDone"') > html.indexOf('data-sec="ready"') && html.indexOf('data-sec="inboxDone"') > html.indexOf('data-chopen="run"'), 'below Needs you and Running');
    assert.ok(html.includes('data-chopen="slept"') || s.snoozed, 'a snoozed chat is not in Done');
  }
});

test('on: opened, it lists them newest first and every other row stays; the saved choice is its own key', () => {
  const shut = secs(box({ on: true }).html()), open = box({ on: true, secOpen: { inboxDone: true } }).html();
  assert.match(head(open), /aria-expanded="true"/);
  assert.deepEqual(secs(open).inboxDone, DONE);
  assert.deepEqual({ ...secs(open), inboxDone: [] }, shut);
});

test('on: none finished draws no row; only finished ones says nothing needs him above it', () => {
  assert.equal(head(box({ on: true, rows: sessions().filter(s => !DONE.includes(s.id)) }).html()), '');
  const html = box({ on: true, rows: sessions().filter(s => s.id === 'done') }).html();
  assert.match(html, /Nothing needs you[\s\S]*Done · 1/); assert.match(html, /aria-label="Done, 1 chat"/);
});

test('on with the 3 things that matter now: a chat the box ranked stays, the other finished ones fold', () => {
  const plan = items => ({ list: items.map(x => (x.id === 'done' ? { ...x, att: { tier: 1, why: 'read it' } } : x)), feed: [] });
  const html = box({ on: true, plan }).html();
  assert.match(head(html), /Done · 2/); assert.ok(!/data-chopen="(fyiNew|plain)"/.test(html));
});
