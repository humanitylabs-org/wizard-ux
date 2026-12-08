// Subject avatars in Chats (wizard-ux issue 2078, switch wizard/chat-avatars, off by default): like TG style, every
// chat row without a tag emoji of its own shows a tinted disc with an emoji for its subject instead of the same agent
// icon. Runs the real chats-inboxrows.js part (Inbox, Working, Archived and background-task rows; Sent's thread rows
// are the same ibThreadRow) with the switch off and on.
// Run: node --test tests/chat-avatars.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/chat-avatars';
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

function part(tweaks, { records = [] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, Math });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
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

test('switch off (the catalog default): every untagged row keeps the agent icon, nothing new in the markup', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json')), man = JSON.parse(read('web/tweaks/wizard/chat-avatars/manifest.json'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID) && !cat.promotedDefaults.includes(ID), 'offered, off by default');
  assert.equal(man.id, ID);
  assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2078']);
  const { draw } = part('wizard/desktop-chats');
  const html = draw(), r = rowsOf(html);
  assert.equal(Object.keys(r).length, ROWS().length);
  assert.doesNotMatch(html, /data-chat-avatar|ch-ib-subj|data-tint/);
  for (const id of ['whoop', 'amex', 'sniper', 'wos', 'plain', 'lead', 'picked']) assert.match(avOf(r[id]).inner, /<span class="ag-sig">hermes<\/span>/, id);
  assert.match(avOf(r.host).inner, /ag-sig">host-ops/);
  assert.match(avOf(r.tagged).inner, /data-icon="folder"/, 'a tag emoji with no icon of its own gets the folder outline (issue 2515)');
});

test('switch on: subject emoji per chat, same mapping as TG style, a chat bubble when nothing matches', () => {
  const { draw, ctx } = part('wizard/desktop-chats ' + ID);
  const r = rowsOf(draw());
  const emo = Object.fromEntries(Object.entries(r).map(([id, b]) => [id, avOf(b)]));
  const want = { whoop: '❤️', amex: '💰', sniper: '🎯', wos: '🧙', plain: '💬', lead: '🦄', subj: '❤️', picked: '🐙', host: '✈️', box: '🎵', locked: '💬' };
  // Tinted tag icons (wizard-ux issue 2324, on for everyone): an emoji with a line icon is drawn as that icon.
  const T = ctx.WizCore.tagIcons;
  for (const [id, e] of Object.entries(want)) {
    assert.equal(emo[id].inner, T.icon(e) || e, id);
    assert.equal(emo[id].cls, 'ch-ib-subj', id + ': the subject disc, not the agent icon');
    assert.match(emo[id].attrs, /data-tint="[0-6]"/, id + ': one of the seven tints');
  }
  assert.match(emo.tagged.inner, /data-icon="folder"/, 'a chat with its own tag emoji and no icon gets the folder outline (issue 2515)');
  assert.ok(new Set(Object.values(emo).filter(x => x.cls === 'ch-ib-subj').map(x => x.attrs)).size >= 4, 'not one colour for all');
  assert.doesNotMatch(Object.values(r).join(''), /ag-sig/, 'no agent icon left on any thread row');
});

test('switch on: colours are stable per chat (same chat, same colour on every paint and device)', () => {
  const a = rowsOf(part(ID).draw()), b = rowsOf(part(ID).draw());
  for (const id of Object.keys(a)) assert.equal(avOf(a[id]).attrs, avOf(b[id]).attrs, id);
});

test('switch on: a background task row gets its subject avatar too; off it keeps the agent icon', () => {
  const rec = [{ id: 'inbox_' + 'a'.repeat(24), agent: 'container', thread: 'bgw', title: 'Renew WHOOP membership', ask: 'Card expired', updatedAt: NOW }];
  const on = rowsOf(part(ID, { records: rec }).draw()).bgw, off = rowsOf(part('', { records: rec }).draw()).bgw;
  assert.match(avOf(on).inner, /data-icon="heart"/, 'its subject emoji ❤️ as its line icon (issue 2324)');
  assert.match(avOf(off).inner, /ag-sig">container/);
});

test('flipping the switch repaints the open lists at once', () => {
  const p = part('');
  assert.ok(p.listeners['wos:experience']?.length, 'listens for wos:experience');
  p.ctx.document.documentElement.dataset.tweaks = ID;
  for (const fn of p.listeners['wos:experience']) fn();
  assert.equal(p.repaints.length, 1, 'repainted once');
  for (const fn of p.listeners['wos:experience']) fn();
  assert.equal(p.repaints.length, 1, 'no repaint when nothing changed');
});
