// Both real shells, fixture-only reads, no writes or agent runs.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});let results=[];
try {for(const variant of [{shell:'phone',view:'classic'},{shell:'desktop',view:'ai-apps'},{shell:'desktop',view:'classic'}]){
 const {shell,view}=variant;
 const ctx=await browser.newContext({viewport:{width:shell==='phone'?390:1280,height:844},isMobile:shell==='phone',hasTouch:shell==='phone',serviceWorkers:'block'});
 await ctx.addInitScript(({shell,view})=>{localStorage.setItem('wos.shell',shell);if(shell==='desktop'&&view==='classic')localStorage.setItem('wos.desktop-view.v1','classic');},variant);
 const errors=[],writes=[],runs=[],posts=[];const installedNow=[{id:'shared',name:'Shared app',type:'view',repo:'o/r',commit:'b'.repeat(40),source:'link',state:'running'}];
 await ctx.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.pathname.includes('/v1/runs')){runs.push(req.url());return r.abort();}
  if(req.method()==='POST'&&u.pathname.includes('/store-install/')){posts.push(JSON.parse(req.postData()||'{}'));return r.fulfill({status:409,json:{error:'Refused by test.'}});}
  if(!['GET','HEAD'].includes(req.method())){writes.push(req.method()+' '+u.pathname);return r.abort();}
  if(u.pathname.includes('/store-data/')){
   if(u.pathname.includes('/index/search'))return r.fulfill({json:{apps:[],sources:[],next_offset:null}});
   if(u.pathname.endsWith('/wizard/v1/link'))return r.fulfill({json:{id:'shared',name:'Shared app',type:'view',repo:'o/r',commit:'a'.repeat(40),source:'link'}});
   if(u.pathname.endsWith('/wizard/v1/installed-apps'))return r.fulfill({json:{complete:true,wam:installedNow,shell:[]}});
   return r.fulfill({json:{installed:[],architecture:'amd64',models:[]}});
  }
  if(u.pathname.startsWith('/wizard-os-home/')){
   const file=path.join(__dirname,'../web',u.pathname.slice('/wizard-os-home/'.length)||'index.html');
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream',body:fs.readFileSync(file)});
  }
  if(u.pathname==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(u.pathname.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.goto('https://shell.test/wizard-os-home/'+(shell==='desktop'?'desktop.html':'')+'?view=install&repo=o/r&from=Jane');
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>{try{return f.src.includes('/store/index.html')&&!!f.contentWindow.__store;}catch{return false;}})).catch(e=>{console.error(shell,errors);throw e;});
 let f=p.frames().find(f=>f.url().includes('/store/index.html'));await f.locator('[data-link-install]').waitFor().catch(async e=>{console.error(JSON.stringify({shell,view,errors,state:await p.evaluate(()=>({layout:document.documentElement.dataset.layout,front:document.documentElement.dataset.aiFront,ws:__wux?.ws,cur:__wux?.cur,wins:__wux?.wins,links:WizCore.deeplink.log}))}));throw e;});
 if(shell==='desktop'){
  // (the pointer off the Apps column's strip on the left, wizard-ux issue 2237: hovered, it slides out over the app)
  await p.mouse.move(900,400);
  await p.waitForFunction(v=>v==='classic'?!document.documentElement.dataset.layout:document.documentElement.dataset.aiFront==='app',view);
  assert.equal(await p.locator('iframe[src*="/store/index.html"]').evaluate(f=>f.closest('.win').classList.contains('focus')),true,'Store takes window focus before its first click');
  if(view==='ai-apps')assert.equal(await p.locator('iframe[src*="/store/index.html"]').evaluate(f=>f.closest('.wsp').dataset.aadRole),'app','deep link routes to the app pane');
 }
 assert.match(await f.locator('#sheet').innerText(),/Shared with you by Jane/);await f.locator('#sheet [data-back]').click();assert.ok(await f.locator('#discover').isVisible());
 // A second link reuses the same Store frame, preserves its prior screen, and invalid input never blanks.
 await p.evaluate(()=>window.WizCore.deeplink.route(location.origin+'/wizard-os-home/?view=install&repo=bad'));
 assert.equal(p.frames().filter(f=>f.url().includes('/store/index.html')).length,1);
 await f.locator('.link-error').waitFor();await f.locator('#sheet [data-back]').click();assert.ok(await f.locator('#discover').isVisible());
 // Store root hands Back to the shell (phone → Home, desktop closes the window): it must not consume it.
 assert.equal(await f.evaluate(()=>window.__wizardCloseOverlay()),false);
 // Same repo installed at another commit: the pinned link offers Switch (not Open) and posts operation switch.
 await p.evaluate(()=>window.WizCore.deeplink.route(location.origin+'/wizard-os-home/?view=install&repo=o/r&commit='+'a'.repeat(40)+'&from=Jane'));
 await f.locator('[data-link-install]').waitFor();assert.match(await f.locator('[data-link-install]').innerText(),/Switch to this release/);
 await f.locator('[data-link-install]').click();await f.locator('.link-error').waitFor();
 assert.deepEqual(posts,[{source:'link',repo:'o/r',commit:'a'.repeat(40),operation:'switch'}]);
 await f.locator('#sheet [data-back]').click();assert.ok(await f.locator('#discover').isVisible());
 assert.ok(writes.every(w=>w==='PUT /wizard/thread-seen'),JSON.stringify(writes));assert.deepEqual(runs,[]);assert.deepEqual(errors,[]);
 if(shell==='phone'){
  for(const kind of ['launcher','settings']){
   await p.evaluate(k=>__wos.openSheet(k),kind);await p.waitForFunction(k=>__wos.sheet===k,kind);
   await p.locator('#scrim').tap({position:{x:5,y:5}});assert.equal(await p.evaluate(()=>__wos.sheet),null,`${kind} outside is Back`);
  }
  await p.evaluate(()=>__wos.openSettings());await p.locator('#settings [data-st-page]').first().tap();
  assert.notEqual(await p.locator('#settings [data-settings-root]').getAttribute('data-settings-page'),'');
  await p.locator('#scrim').tap({position:{x:5,y:5}});assert.equal(await p.evaluate(()=>__wos.sheet),null,'one outside tap dismisses nested Settings');
  assert.equal(p.frames().filter(f=>f.url().includes('/store/index.html')).length,1,'app remains mounted');
 }else if(view==='ai-apps'){
  // The AI apps launcher replaces the hidden stock palette button.
  await p.locator('.aad-vall').click();assert.ok(await p.locator('.vc-pick').isVisible());
  await p.mouse.click(5,840);assert.equal(await p.locator('.vc-pick').isVisible(),false);
  // Its Keys guide is the same shell guide, reachable through Help rather than the hidden bar button.
  await p.evaluate(()=>WizCore.deeplink.route(location.origin+'/wizard-os-home/?view=help'));
  assert.ok(await p.locator('#keyHints').isVisible());
  await p.mouse.click(5,840);assert.equal(await p.locator('#keyHints').isVisible(),false);
  // (one app at a time, wizard-ux issue 2237: the workspace switcher is in AI chats' sidebar, AI chats the column's top item)
  await p.locator('.aad-vt .aad-vchats').click();await p.mouse.move(900,400);await p.waitForTimeout(400);
  await p.locator('.aad-ws').click();assert.ok(await p.locator('.aad-wspop').isVisible());
  await p.mouse.click(5,840);assert.equal(await p.locator('.aad-wspop').isVisible(),false);
  // The Orb and Apps views went in wizard-ux issue 1338: setting either is refused, the standard view stays.
  assert.deepEqual(await p.evaluate(()=>['orb','apps','two-orb'].map(id=>WosSkinHost.setLayout(id))),['classic','classic','classic']);
  await p.evaluate(async()=>{WosSkinHost.setStandardLayout('ai-apps');await WosSkinHost.whenLayoutReady();});
 }else{
  for(const [button,layer] of [['#searchBtn','#palette'],['#keysBtn','#keyHints']]){
   await p.locator(button).click();assert.ok(await p.locator(layer).isVisible());
   await p.mouse.click(5,840);assert.equal(await p.locator(layer).isVisible(),false);
  }
 }
 assert.deepEqual(errors,[]);
 results.push({shell,view,deepLink:true,reused:true,badLink:true,backStays:true,rootBackToShell:true,pinnedSwitch:true,outsideBack:shell==='phone'?['launcher','settings','nested-settings-back']:view==='ai-apps'?['app-picker','key-hints','workspaces']:['palette','key-hints'],writes:writes.length,runs:runs.length});await ctx.close();
 }}finally{await browser.close();}console.log(JSON.stringify({passed:results.length,results},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
