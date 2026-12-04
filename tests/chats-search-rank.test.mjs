import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { listFixture } from './fixtures/chats-list-render.mjs';
const window = {};
vm.runInNewContext(fs.readFileSync(new URL('../web/core/chat-search.js', import.meta.url), 'utf8'), { window });
const { rank, rankDetails, bodyEvidence, relevance, SEARCH_RELEVANCE: B } = window.WizCore.chatSearch;
const HOUR = 3600000, NOW = Date.parse('2026-10-31T12:00:00Z');
const row = (id, title = '', hours = 0, more = {}) => ({ id, title, activityAt: new Date(NOW - hours * HOUR).toISOString(), ...more });
const sorted = (rows, q = 'usage', hits) => Array.from(rank(rows, q, s => s.activityAt, hits, NOW), s => s.id);
// owner-correction: humanitylabs-org/wizard-ux#2446 · 2026-12-04 · "Please display search results in most recent threads first, descending order. This order is random and impossible to find the threads I'm looking for."
test('results are newest first for any query: dates never go up down the list', () => {
  const rows=[row('t1','Miguel sync',72),row('m9','Call Miguel',600),row('s7','Miguel invoice',648),row('today','YouTube ads access',2,{searchSnippet:'forward this to Miguel or Oscar'}),row('f6','',672,{preview:'miguel'}),row('w2','Plan with Miguel',768)];
  for (const q of ['miguel','miguel oscar','call','ads access','']) {
    const at=rankDetails(rows,q,s=>s.activityAt,null,NOW).map(d=>d.at);
    assert.ok(at.every((t,i)=>!i||at[i-1]>=t),q);
  }
  assert.deepEqual(sorted(rows,'miguel'),['today','t1','m9','s7','f6','w2']);
});
test('a body-only hit from today sits above a title hit from last week (also partial, phrase and dense hits)', () => {
  assert.deepEqual(sorted([row('title','Usage burn audit',168,{archived:true}),row('body','New unrelated',1,{searchSnippet:'one usage mention'})]),['body','title']);
  const hits=new Map([['all',{query:'cloud usage',body:bodyEvidence(['cloud here','usage elsewhere'],'cloud usage') }]]);
  assert.deepEqual(sorted([row('all','usage',1000),row('partial','cloud',0)],'cloud usage',hits),['partial','all']);
  assert.deepEqual(sorted([row('phrase','cloud usage',5),row('reverse','usage cloud',1)],'cloud usage'),['reverse','phrase']);
  assert.deepEqual(sorted([row('prefix','Usage audit',3),row('substring','preusage',2),row('preview','',1,{preview:'usage'})]),['preview','substring','prefix']);
});
test('rows that arrive later (server, body scan) slot into their date place, not appended', () => {
  const rows=[row('a','usage',1),row('c','usage',30)];
  assert.deepEqual(sorted(rows),['a','c']);
  const hits=new Map([['b',{query:'usage',body:bodyEvidence(['usage'],'usage')}]]);
  assert.deepEqual(sorted([...rows,row('b','',10,{searchSnippet:'usage'})],'usage',hits),['a','b','c']);
});
test('relevance details are still computed (IDF, density cap) for matching, not order', () => {
  const rows = [row('common','usage'),row('rare','cloud'),...Array.from({length:8},(_,i)=>row('c'+i,'usage'))];
  const d=rankDetails(rows,'cloud usage',s=>s.activityAt,null,NOW)[0]; assert.ok(d.idf.cloud>d.idf.usage);
  assert.equal(B.titlePrefix,8); assert.equal(B.titleSubstring,5); assert.equal(B.preview,3);
  const a=relevance({},'usage',{query:'usage',body:bodyEvidence(['usage '.repeat(B.densityCap)],'usage')});
  const b=relevance({},'usage',{query:'usage',body:bodyEvidence(['usage '.repeat(1000)],'usage')});
  assert.equal(a.fields[0].weight,b.fields[0].weight); assert.equal(a.strong,true);
});
test('single-word body strength requires two distinct locations, not messageCount or duplicated snippet', () => {
  assert.equal(relevance({searchSnippet:'usage',messageCount:9999},'usage').strong,false);
  assert.equal(relevance({searchSnippet:'usage usage'},'usage').strong,true);
  assert.equal(relevance({searchSnippet:'usage'},'usage',{query:'usage',body:bodyEvidence(['usage'],'usage'),snippet:'usage'}).fields[0].count,1);
});
test('query-bound evidence cannot leak counts from a previous query', () => {
  assert.equal(relevance({},'cloud',{query:'usage',body:{counts:{cloud:10}}}).coverage,0);
});
test('recency multiplier gently orders equal relevance with a 4-day half-life and .5 floor', () => {
  const rows=[row('old','usage',96),row('new','usage')];
  assert.deepEqual(sorted(rows),['new','old']);
  const d=rankDetails(rows,'usage',s=>s.activityAt,null,NOW);
  assert.equal(d[0].multiplier,1); assert.equal(d[1].multiplier,.75);
  assert.equal(B.halfLifeDays,4); assert.equal(B.recencyFloor,.5);
});
test('uses the injected live card clock, not stale updatedAt or active/pin priority', () => {
  assert.deepEqual(sorted([row('stale','usage',200,{updatedAt:new Date(NOW).toISOString(),status:'running',pinned:true}),row('new','usage')]),['new','stale']);
});
test('ties are stable, ranking does not mutate inputs; invalid clocks rank deterministically', () => {
  const rows=[row('z','usage'),row('a','usage')]; assert.deepEqual(sorted(rows),['z','a']); assert.deepEqual(rows.map(s=>s.id),['z','a']);
  assert.deepEqual(sorted([row('invalid','usage',0,{activityAt:''}),row('valid','usage')]),['valid','invalid']);
});
test('empty, repeated and odd input are deterministic and regex-safe', () => {
  assert.deepEqual(Array.from(rank(null,null)),[]); assert.deepEqual(Array.from(rank([null,{},false],'' )).map(r=>Object.keys(r).length),[0]);
  assert.deepEqual(sorted([row('a','usage'),row('b')],'usage usage'),['a','b']);
  assert.deepEqual(sorted([row('a','[x]'),row('b','λ')],'[x]'),['a','b']);
  assert.deepEqual(sorted([row('a','usage',1),row('b','usage')],''),['b','a']);
});
test('main and routed agents (host profile, container, restricted) list their search hits newest first alike', () => {
  // Agent chat parity (AGENTS.md): the same real list renderer, scoped to each agent's own window.
  for (const [agent, kind] of [['', 'main'], ['host-ops', 'host'], ['box', 'container'], ['locked', 'restricted']]) {
    const own = (id, title, hours, more = {}) => ({ ...row(id, title, hours, more), agent: agent || 'hermes', section: 'ready' });
    const rows = [own('t1', 'Miguel sync', 72), own('m9', 'Call Miguel', 600), own('today', 'YouTube ads access', 1, { searchSnippet: 'forward the note to Miguel' }), own('w2', 'Plan with Miguel', 768, { archived: true })];
    const f = listFixture({ query: 'miguel', inputRows: rows }), asked = [];
    Object.assign(f.ctx, { winAgent: () => agent, agentName: a => a, agentRec: a => ({ label: a, privacy: kind === 'restricted' ? 'private' : 'standard' }) });
    f.ctx.LIVE.searchRows = a => { asked.push(a); return rows; };
    const q = f.ctx.window.WizCore.chatSearch.query; f.ctx.window.WizCore.chatSearch.query = (...a) => { asked.push(a[3]); return q(...a); };
    const ids = [...f.render().matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids, ['today', 't1', 'm9', 'w2'], kind);
    assert.ok(asked.length && asked.every(a => a === agent), kind + ' searched its own scope ' + JSON.stringify(asked));
  }
});
test('real list renderer mixes pinned/archived matches, labels status and pages once', () => {
  const rows = Array.from({ length: 55 }, (_, i) => row('r' + i, 'match', i, { section: i === 1 ? 'archive' : 'ready' }));
  const f = listFixture({ query: 'match', inputRows: rows, pinned: ['r54'] });
  let html = f.render();
  const ids = h => [...h.matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids(html).length, 40); assert.deepEqual(ids(html).slice(0, 2), ['r0', 'r1']);
  assert.doesNotMatch(html, /ch-sec-h|data-sec="pinned"/);
  assert.equal((html.match(/data-secmore="search"/g) || []).length, 1);
  f.state.more.search = true; html = f.render();
  assert.equal(ids(html).length, 55); assert.doesNotMatch(html, /data-secmore/); assert.match(html, /ch-search-status">Archived/);
});
