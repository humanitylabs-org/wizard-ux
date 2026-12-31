import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { launcherFixture } from './launcher-fixture.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import { withServicesParts } from './fixtures/app-services-parts.mjs';
const source=withServicesParts(readFileSync(new URL('../web/core/app-services.js',import.meta.url),'utf8'));
function fixture({id='wizard-manager',installed=true,path='/wizard-manager/'}={}){
 const calls=[],options=[],doc={},location=new URL('https://wizard.example/wizard-os-home/');
 const child={location:new URL(path,location),document:doc,addEventListener(){},postMessage(){}};
 const frame={tagName:'IFRAME',src:child.location.href,isConnected:true,contentWindow:child,contentDocument:doc,hasAttribute:()=>false,addEventListener(){},removeEventListener(){}};
 const app={id,kind:'wizard',url:'/'+id+'/'};
 const window={WizCore:{apps:()=>({APPS:installed?[app]:[]})},dispatchEvent(){}};
 const context={window,location,URL,crypto:{randomUUID},addEventListener(){},setInterval(){},setTimeout,clearTimeout,document:{hidden:false,readyState:'loading',addEventListener(){}},CustomEvent:class{},navigator:{}};
 launcherFixture(context); vm.runInNewContext(readFileSync(new URL('../web/core/chat-kit.js',import.meta.url),'utf8'), {...context, window, localStorage:{getItem:()=>null}, document:{addEventListener(){},querySelector:()=>null,createElement:()=>({style:{}})}}); vm.runInNewContext(source,context); const host=window.WizAppServices,state={visible:true};
 const detach=host.attach(frame,{appId:id,path,openThread:(sid,opts)=>{calls.push(sid);options.push(opts);return true;},isVisible:()=>state.visible});
 const service=host.connect(child,{back:()=>false});
 return {calls,options,doc,child,frame,app,host,state,service,detach,context};
}
test('verified current Manager opens exact ID without normalizing it',()=>{const f=fixture();assert.equal(f.service.nav.openThread('thread/one'),true);assert.deepEqual(f.calls,['thread/one']);});
test('Wisdom uses the same verified nav.openThread with exact draft and app-keyed passage',()=>{
 const f=fixture({id:'wisdom',path:'/wisdom/'}),text='  Synthetic pinned question\nkept exactly  ';
 const reply={key:'wisdom:synthetic-passage',title:'Synthetic passage',message:'Quoted source data only'};
 assert.equal(f.service.nav.openThread('synthetic-thread',{draft:{text},reply}),true);
 assert.equal(f.options[0].draft.text,text);assert.equal(f.options[0].reply.key,reply.key);
 f.state.visible=false;assert.throws(()=>f.service.nav.openThread('synthetic-thread',{draft:{text},reply}));
 assert.equal(f.calls.length,1);
});
// The real pinned host (core/single-app-session.js + core/home-screen-policy.js + core/apps.js) with a recording Chats
// host and app-services attach, as in tests/pin-fast-open.test.mjs.
function pinnedHost() {
  const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
  const store = new Map([['wux.apps.v1', JSON.stringify([{ id: 'wisdom', name: 'Wisdom', url: '/wisdom/', source: 'apps.json' }])]]);
  const ls = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const rwin = { WizCore: {}, location: { origin: 'https://box.example', pathname: '/' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, localStorage: ls };
  const rctx = vm.createContext({ window: rwin, document: { addEventListener() {}, hidden: false }, CustomEvent: class {}, localStorage: ls, location: rwin.location, addEventListener() {}, fetch: async () => ({ ok: false }), setTimeout, clearTimeout });
  vm.runInContext(read('core/apps.js'), rctx);
  const pwin = {};
  vm.runInContext(read('core/home-screen-policy.js'), vm.createContext({ window: pwin, document: { documentElement: { setAttribute() {} } }, location: { origin: 'https://box.example', search: '?app-session=wisdom' }, URL, URLSearchParams, Object, Proxy, Reflect, localStorage: { getItem: () => null, setItem() {} } }));
  const created = [], log = [];
  const el = tag => { created.push(tag); return { tag, dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {} }, children: [], isConnected: true, setAttribute() {}, addEventListener() {}, remove() {},
    appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; } }; };
  const host = el('host');
  let hosted = false, opts = null, recorder = null;
  const chats = { bind() {}, forget() {}, isHosted: () => hosted, closeOverlay: () => false, beforeLeave: () => true, PW: { paintMic: (...a) => log.push(['paintMic', ...a]) },
    refreshCompose: w => log.push(['refreshCompose', w]), threadBack: w => log.push(['threadBack', w]),
    openHosted: (...a) => { log.push(['openHosted', ...a]); return true; }, renderChats: w => log.push(['renderChats', w.id]),
    openContextDraft: (...a) => { log.push(['openContextDraft', ...a]); return { sent: false }; } };
  let attached = null;
  const window = { WizHomeScreenPolicy: pwin.WizHomeScreenPolicy, WizCore: { apps: () => rwin.WizCore.apps('mobile'), appsLoaded: () => new Promise(() => {}) }, WosSelMenu: { back: () => false },
    WizAppServices: { attach: (frame, o) => { attached = { frame, o }; return () => {}; }, guardBack() {}, back: () => 'atRoot' },
    WizChatsHost: { create: o => { opts = o; return chats; },
      replyRecorder: o => { recorder = o; return { recordReply: (w, sid) => log.push(['recordReply', w, sid]), recordingFor: () => 'sid-r', back: () => false }; } } };
  const document = { documentElement: el('html'), getElementById: () => host, addEventListener() {}, createElement: el, title: '', visibilityState: 'visible', hasFocus: () => true };
  vm.runInContext(read('core/single-app-session.js'), vm.createContext({ window, document, localStorage: ls, location: { origin: 'https://box.example' }, URL, addEventListener() {}, setInterval() {}, setTimeout() {} }));
  return { window, created, log, opts, recorder, attached: () => attached, setHosted: v => { hosted = v; } };
}

test('pinned host supplies the shared Chats callback and live visibility, not a custom composer', async () => {
  const h = pinnedHost();
  await new Promise(setImmediate);
  // The real Chats host is made, keyed to the single-app window.
  assert.ok(h.opts, 'WizChatsHost.create is called');
  const tw = h.opts.win('single-app');
  assert.equal(tw.id, 'single-app'); assert.equal(tw.appId, 'wisdom');
  assert.equal(h.opts.win('other'), null);
  assert.deepEqual([...h.opts.visible()], ['single-app']); assert.equal(h.opts.front(), 'single-app');
  // Voice replies go through the shared reply recorder, repainting the shared mic.
  h.opts.recordReply('single-app', 'sid-1');
  assert.deepEqual(h.log.at(-1), ['recordReply', 'single-app', 'sid-1']);
  h.recorder.repaint();
  assert.deepEqual(h.log.slice(-2), [['refreshCompose', 'single-app'], ['paintMic', true, 'sid-r']]);
  // The app frame's openThread opens the hosted thread in the shared Chats host.
  const a = h.attached();
  assert.ok(a && a.frame.tag === 'iframe');
  assert.equal(a.o.openThread('sid-2', { draft: { text: 'q' } }), true);
  assert.deepEqual(h.log.at(-1).slice(0, 3), ['openHosted', 'single-app', a.frame]);
  assert.equal(h.log.at(-1)[3], 'sid-2');
  // An app's item in a new unsent chat opens over the app too (humanitylabs-org/tasks#10).
  const item = { title: 'Draft a note', message: 'about it' };
  assert.equal(a.o.openContextDraft('wisdom:1', item, 'Draft a note.').sent, false);
  assert.deepEqual(h.log.slice(-3), [['openHosted', 'single-app', a.frame, '__new__'], ['openContextDraft', 'single-app', 'wisdom:1', item, 'Draft a note.'], ['renderChats', 'single-app']]);
  // Visibility is live: the app is not visible while the hosted thread covers it.
  assert.equal(a.o.isVisible(), true);
  h.setHosted(true);
  assert.equal(a.o.isVisible(), false);
  // Back from the hosted thread uses the shared thread Back.
  assert.equal(h.window.__wosNativeBack(), 'thread');
  assert.deepEqual(h.log.at(-1), ['threadBack', tw]);
  assert.ok(!h.created.includes('textarea'), 'no composer of its own');
});
test('Manager owns only marked canonical links, preserving ordinary link handling',()=>{const f=fixture(),a={href:'https://wizard.example/wizard-os-home/?session=thread%2Fone',dataset:{wizardNativeThread:'thread/one'}};assert(f.host.ownsThreadLink(f.child,a));a.dataset.wizardNativeThread='thread/two';assert.equal(f.host.ownsThreadLink(f.child,a),false);a.dataset={};assert.equal(f.host.ownsThreadLink(f.child,a),false);});
for(const [name,alter] of [
 ['hidden app',f=>f.state.visible=false],['detached frame',f=>f.detach()],['closed frame',f=>f.frame.isConnected=false],['reloaded document',f=>f.child.document={}],['foreign navigation',f=>f.child.location=new URL('https://foreign.example/wizard-manager/')],['revoked catalog path',f=>f.app.url='/other/'],
])test(name+' cannot request a hosted thread',()=>{const f=fixture();alter(f);assert.throws(()=>f.service.nav.openThread('thread/one'));assert.deepEqual(f.calls,[]);});
// Any installed Wizard app opens its own thread over its own window (wizard-ux issue 1838); not installed or not its own path: refused.
test('an installed app other than Manager/Wisdom opens its own thread',()=>{const f=fixture({id:'other-app',path:'/other-app/'});assert.equal(f.service.nav.openThread('thread/one',{reply:{key:'other-app:x',title:'T',message:'M'}}),true);assert.deepEqual(f.calls,['thread/one']);assert.throws(()=>f.service.nav.openThread('thread/one',{reply:{key:'wisdom:x',title:'T',message:'M'}}),/keyed to this app/);});
for(const options of [{installed:false},{id:'other-app',installed:false,path:'/other-app/'},{path:'/other-app/'}])test(JSON.stringify(options)+' cannot grant native Manager navigation',()=>{const f=fixture(options);assert.throws(()=>f.service.nav.openThread('thread/one'));assert.deepEqual(f.calls,[]);});
for(const id of ['', '__new__', 'thread one', 'x\n', 123, 'x'.repeat(513)])test('reject malformed/non-canonical ID '+JSON.stringify(id).slice(0,40),()=>{const f=fixture();assert.throws(()=>f.service.nav.openThread(id));assert.deepEqual(f.calls,[]);});
test('visibility is live and fails closed when the document changes',()=>{const f=fixture();assert(f.service.view.isVisible());f.state.visible=false;assert.equal(f.service.view.isVisible(),false);f.state.visible=true;f.context.document.hidden=true;assert.equal(f.service.view.isVisible(),false);f.child.document={};assert.throws(()=>f.service.view.isVisible());});
test('admitted native draft is exact trusted text, not a reply or send request',()=>{const f=fixture();assert.equal(f.service.nav.threadDrafts,true);assert.equal(f.service.nav.openThread('sid',{draft:{text:'  My question\nwith spacing  ',send:true}}),true);assert.equal(f.options[0].draft.text,'  My question\nwith spacing  ');assert.equal('send' in f.options[0].draft,false);assert.equal('reply' in f.options[0],false);});
for(const draft of [{text:123},{text:'x'.repeat(8001)},'wrong',{}])test('reject malformed draft '+typeof draft+JSON.stringify(draft).slice(0,25),()=>{const f=fixture();assert.throws(()=>f.service.nav.openThread('sid',{draft}));assert.equal(f.calls.length,0);});
for(const alter of [f=>f.state.visible=false,f=>f.detach(),f=>f.child.document={}])test('draft has no extra authority across frame lifecycle',()=>{const f=fixture();alter(f);assert.throws(()=>f.service.nav.openThread('sid',{draft:{text:'kept'}}));assert.equal(f.calls.length,0);});
