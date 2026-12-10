import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {helperWorkingHarness, liveSource} from './helpers/helper-working-harness.mjs';
import { withParts } from './fixtures/chats-parts.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const chats=withParts(read('web/core/chats.js'));

// wizard-os issue 1514: a message waiting because another chat's turn holds the agent was shown as a failure
// ("Not sent · message saved", "Needs retry"). The box now lists it with queue_reason other_chat; it stays a sending
// thread (never Errors) and says it is waiting, in the open thread and on its Chats row.
test('the open thread says it waits for another chat, and still counts as working',()=>{
 const start=chats.indexOf('  function threadState(s, agent) {'),end=chats.indexOf('  function renderThread(',start);
 const working=chats.match(/  const isWorking = .*;/)[0];
 const ctx={WORKING_ST:new Set(['queued','running']),window:{},agentName:()=> 'Wizard',ago:()=> 'now',snoozeLast:()=>false,stiKind:()=>'',globalThis:{}};
 vm.runInNewContext(working+'\n'+chats.slice(start,end),ctx);
 const state=ctx.threadState({id:'synthetic',status:'running',queueReason:'other_chat'},'');
 assert.equal(state.working,true);
 assert.equal(state.sub,'Waiting for another chat to finish · message saved');
 assert.equal(ctx.threadState({id:'synthetic',status:'running',queueReason:''},'').sub,'Wizard is working','a reply that started is unchanged');
});
test('the Chats row says Waiting for another chat',()=>{
 const src=read('web/core/chats-drafts.js');
 const start=src.indexOf('  const PEND_LABEL'),end=src.indexOf('  /* ---- Drafts',start);
 const ctx={window:{},globalThis:{}};vm.runInNewContext(src.slice(start,end).replace('const PEND_LABEL','var PEND_LABEL'),ctx);
 assert.equal(ctx.workLabel({status:'running',queueReason:'other_chat'}),'Waiting for another chat');
 assert.equal(ctx.workLabel({status:'running',queueReason:'other_chat',pend:'sending'}),'Sending…','the phone\'s own send state comes first');
 assert.equal(ctx.workLabel({status:'running',queueReason:''}),'Working');
});
for(const agent of ['', 'host-profile','container','restricted']) test(`a reply waiting behind another chat stays in Working, never Errors: ${agent||'main'}`,async()=>{
 const row={id:'synthetic-other-chat',title:'Synthetic waiting reply',status:'running',queue_reason:'other_chat',wizard_run_id:'wizardq_wait'};
 const h=helperWorkingHarness({source:liveSource(),row,detail:row,agent});
 await h.poll();
 const s=h.rows()[0];assert.equal(s.queueReason,'other_chat');
 assert.equal(h.L.workGroups(h.rows()).errors.length,0);assert.equal(h.L.workGroups(h.rows()).working.length,1);
 h.setRow({...row,queue_reason:''});await h.poll();assert.equal(h.rows()[0].queueReason,'','the line clears once the reply starts');
});
test('the live work line in the open thread says it waits for another chat (what the phone shows under the message)',()=>{
 const sb={window:{}};vm.runInNewContext(read('web/core/chat-work.js'),sb);
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const opts={live:true,open:false,key:'t',md:esc,esc,clip:(s,n)=>s.slice(0,n)},turn={u:{at:Date.now()-5000},notes:[],work:[]};
 assert.match(sb.window.WosWork.html(turn,{...opts,otherChat:true}),/class="wk-l">Waiting for another chat to finish/);
 assert.doesNotMatch(sb.window.WosWork.html(turn,opts),/another chat/,'a reply that started is unchanged');
 assert.match(sb.window.WosWork.html(turn,{...opts,otherChat:true,stopping:true}),/Stopping…/,'Stop still shows Stopping…');
 // The open thread wires it from the box's row (chats-threadpaint.js -> chat-power.js workHtml): browser proof in
 // qa/scripts/qa-wait-behind-other-chat.cjs.
});
test('an open chat repaints when the box starts or stops holding its message behind another chat (no reopen needed)',async()=>{
 // The real thread reader (core/chats-outbox.js loadThread) against a fake LIVE, as tests/background-continue.test.mjs does.
 const window={WizCore:{}},renders=[],el={};
 vm.runInNewContext(read('web/core/chats-outbox.js'),{window,globalThis:{},Date,JSON,Number,Object,Promise,setTimeout,clearTimeout});
 const session={id:'s1',status:'running',messageCount:2,queueReason:''};
 const w={id:'w1',thread:'s1'},c={readNav:1};
 const LIVE={session:()=>session,busy:()=>false,messages:async()=>[{role:'user',content:'??'}],cachedMessages:null,sessionInfo:async()=>{}};
 const part=window.WizCore.chatsParts.outbox({ch:()=>c,CH:{w1:c},elOf:()=>el,H:{},INC:null,isWorking:()=>false,KIT:{},LIVE,loadApproval:async()=>false,
  needsLand:null,OUTBOX:{unsent:()=>[],items:()=>[],forThread:()=>[]},PEND:{},renderLive:(x,e)=>renders.push(e),renderChatList(){},renderThread(){},toTurns:rows=>rows,syncListTitle(){},
  track:{querySelector:()=>el},W:{w1:w},rowOf:()=>null,reach:null});
 const tick=()=>new Promise(r=>setTimeout(r,0));
 await part.loadThread(w);await tick();const first=renders.length;
 await part.loadThread(w);await tick();assert.equal(renders.length,first,'nothing changed: no repaint');
 session.queueReason='other_chat';await part.loadThread(w);await tick();
 assert.equal(renders.length,first+1,'the box now holds it behind another chat: the open chat repaints');
 session.queueReason='';await part.loadThread(w);await tick();
 assert.equal(renders.length,first+2,'and repaints again once it starts');
});
