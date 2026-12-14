// Subject avatars in Chats (wizard-ux issue 2078, on for everyone since James's yes, 9 Dec 2026): like TG style, every
// chat row without a tag emoji of its own shows a tinted disc with an emoji for its subject instead of the same agent
// icon. Runs the real chats-inboxrows.js part (Inbox, Working, Archived and background-task rows; Sent's thread rows
// are the same ibThreadRow).
// Run: node --test tests/chat-avatars.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const NOW = Date.now(), iso = t => new Date(t).toISOString();
const row = (id, title, extra = {}) => ({ id, title, status: 'completed', at: NOW - 60e3, updatedAt: iso(NOW - 60e3), lastAssistantAt: iso(NOW - 60e3), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
const ROWS = () => [
  row('whoop', 'WHOOP recovery check'), row('amex', 'Amex statement November'), row('sniper', 'Sniper Kakao scan'),
  row('wos', 'WizardOS desktop skins'), row('plain', 'Random question about lunch'), row('lead', '🦄 Unicorn ideas'),
  row('subj', 'Follow up', { attention: { state: 'done', subject: 'Garmin sync', ask: 'ok' } }),
  row('picked', 'WHOOP recovery, picked'), row('tagged', 'Health tagged', {}),
  // Every agent kind gets the same avatar (main, host-profile, container, restricted).
  row('host', 'Tokyo trip', { agent: 'host-ops' }), row('box', 'Spotify playlist', { agent: 'box' }), row('locked', 'Unknown words', { agent: 'locked' }),
];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

function part({ records = [] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: '' } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  // The shell's own topic emoji store: the owner picked 🐙 for one chat; otherwise its guess, else 💬.
  ctx.WosTopicEmoji = { get: (key, text, fallback = '💬') => key === 'thread:picked' ? '🐙' : fallback };
  // (the picked chat's title matches WHOOP, so the owner's pick must beat the topic list)
  const listeners = {};
  ctx.addEventListener = (t, fn) => { (listeners[t] ||= []).push(fn); };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const repaints = [];
  const LIVE = { quietReply: () => false, cardAt: s => iso(s.at), workGroups: groups, chanDaily: { state: () => null }, sentLog: { state: () => ({ ok: true, rows: [] }) }, agentInbox: { needs: () => records } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: () => false,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => 'ago', attOf: s => s.attention || null, chanAt: s => s.at,
    chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => ({ querySelector: () => ({}) }), esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, renderChatList: (w, el) => repaints.push(w), rowAgent: s => s.agent || 'hermes',
    spacesOf: id => id === 'tagged' ? [{ name: '🏃 Running' }] : [], threadAct: () => {}, toast: () => {}, W: { w: { id: 'w' } }, winAgent: () => '',
  });
  return { api, ctx, listeners, repaints, draw: () => api.inboxRowsBody({ id: 'w' }, ROWS(), { awake: [], later: [] }) };
}
const rowsOf = html => Object.fromEntries([...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap[^"]*"[^>]*>([\s\S]*?)<\/button><\/div>/g)]
  .map(m => [(/data-ch(?:open|runopen)="([^"]+)"/.exec(m[1]) || [])[1], m[1]]));
const avOf = body => { const m = /<span class="ch-ib-av([^"]*)"([^>]*)>([\s\S]*?)<\/span>(?=<span class="ch-ib-bd">)/.exec(body); return m && { cls: m[1].trim(), attrs: m[2], inner: m[3] }; };

test('every untagged row gets a subject avatar, same mapping as TG style, the wand when nothing matches', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes('wizard/chat-avatars'), 'no switch left: on for everyone');
  const { draw, ctx } = part();
  const r = rowsOf(draw());
  assert.equal(Object.keys(r).length, ROWS().length);
  const emo = Object.fromEntries(Object.entries(r).map(([id, b]) => [id, avOf(b)]));
  const want = { whoop: '❤️', amex: '💰', sniper: '🎯', wos: '🧙', subj: '❤️', host: '✈️', box: '🎵' };
  // Tinted tag icons (wizard-ux issue 2324, on for everyone): an emoji with a line icon is drawn as that icon.
  const T = ctx.WizCore.tagIcons;
  for (const [id, e] of Object.entries(want)) {
    assert.equal(emo[id].inner, T.icon(e) || e, id);
    assert.equal(emo[id].cls, 'ch-ib-subj', id + ': the subject disc, not the agent icon');
    assert.match(emo[id].attrs, /data-tint="[0-6]"/, id + ': one of the seven tints');
  }
  // Nothing matched, or an emoji the set has no drawing for (wizard-ux issue 2835, on for everyone): the neutral
  // wand, never the chat bubble or the tag's folder outline.
  for (const id of ['plain', 'locked', 'lead', 'picked']) {
    assert.match(emo[id].inner, /data-icon="wand"/, id + ': nothing matched, the wand');
    assert.equal(emo[id].cls, 'ch-ib-subj', id + ': the subject disc, not the agent icon');
  }
  assert.match(emo.tagged.inner, /data-icon="footprints"/, 'a chat with its own tag emoji now has a wider symbol match too (issue 2852: 🏃 is a footprints outline)');
  assert.ok(new Set(Object.values(emo).filter(x => x.cls === 'ch-ib-subj').map(x => x.attrs)).size >= 4, 'not one colour for all');
  assert.doesNotMatch(Object.values(r).join(''), /ag-sig/, 'no agent icon left on any thread row');
});

test('colours are stable per chat (same chat, same colour on every paint and device)', () => {
  const a = rowsOf(part().draw()), b = rowsOf(part().draw());
  for (const id of Object.keys(a)) assert.equal(avOf(a[id]).attrs, avOf(b[id]).attrs, id);
});

test('a background task row gets its subject avatar too', () => {
  const rec = [{ id: 'inbox_' + 'a'.repeat(24), agent: 'container', thread: 'bgw', title: 'Renew WHOOP membership', ask: 'Card expired', updatedAt: NOW }];
  const on = rowsOf(part({ records: rec }).draw()).bgw;
  assert.match(avOf(on).inner, /data-icon="heart"/, 'its subject emoji ❤️ as its line icon (issue 2324)');
});
