'use strict';
// wizard-ux issue 3118: dead Wizards leave the switcher. Real phone and desktop shells on a synthetic origin, a fake
// Agent Service ui-preferences (savedWizards + forgottenWizards, PATCH applied like the service) and, on the phone, a
// fake Android app (WizardOSNative) that knows the dead Wizards, forgets what it's told and answers checkWizards.
//   1. Phone: the sheet asks the app to check the listed Wizards; the ones that never answered fold under
//      "Not reachable (N)"; every row shows its host and status ("Forum" and "forum" tell apart).
//   2. The owner's agent adds one origin to forgottenWizards on the box: it leaves the phone sheet, the app is told.
//   3. Manage Wizards › Remove writes the box list; the desktop (wide and narrow) leaves out every forgotten Wizard too
//      and shows host + status on each row.
// QA_OUT=<dir> keeps screenshots (phone-sheet.png, phone-fold-open.png, desktop-menu.png, narrow-menu.png).
const {chromium}=require('../tools/qa-playwright.cjs');
const {ownerRead}=require('../tools/qa-settings-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://archimedes.tail1.ts.net',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const T='.tail1.ts.net',DEAD=['wizard-1','forum','wizard-james-private-1','wizard-james-private'].map(n=>'https://'+n+T),LIVE='https://studio'+T,MANAGED='https://wizard-james-privacy'+T;
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const OLDBOX='https://old-box'+T;
const box={savedWizards:[{id:'remote-studio',name:'Studio',url:LIVE+'/'},{id:'remote-old',name:'Old box',url:OLDBOX+'/'}],forgottenWizards:[],wizardReach:{},launcher:{},migrations:{'launcher-seed-v1':'2026-11-01T00:00:00Z'}};
const host=u=>new URL(u).origin;
function apply(ops){for(const o of ops){
 if(o.key==='savedWizards'&&o.op==='add'&&!box.savedWizards.some(w=>w.id===o.item.id||host(w.url)===host(o.item.url)))box.savedWizards.push(o.item);
 else if(o.key==='savedWizards'&&o.op==='remove')box.savedWizards=box.savedWizards.filter(w=>w.id!==o.item);
 else if(o.key==='wizardReach'){const e={...(box.wizardReach[o.item.origin]||{})};if(o.item.ok){e.ok=o.item.at;delete e.down;}else{e.fail=o.item.at;e.down=e.down||o.item.at;}box.wizardReach[o.item.origin]=e;}
 else if(o.key==='forgottenWizards'){box.forgottenWizards=box.forgottenWizards.filter(x=>x!==o.item);if(o.op==='add'){box.forgottenWizards.push(o.item);box.savedWizards=box.savedWizards.filter(w=>host(w.url)!==o.item);}}
}}
async function open(browser,{shell='phone',viewport}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:viewport||(phone?{width:412,height:915}:{width:1440,height:900}),isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,phone,DEAD,LIVE})=>{
  if(window!==window.top)return;
  for(const[k,val]of Object.entries({'wos.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.tour.done':'1','wos.welcome.v1':'done','wos.skin':'nebula','wos.desktop-view.v1':'classic'}))localStorage.setItem(k,val);
  if(!phone)return;
  let known=DEAD.map(u=>({url:u,name:new URL(u).hostname.split('.')[0]}));
  window.__app={checked:[],told:[]};
  window.WizardOSNative={insetTop:()=>0,cutoutTop:()=>0,platform:()=>'android:qa',nameThisWizard(){},switchWizard:()=>'started',
   knownWizards:()=>JSON.stringify(known),
   forgetWizards:j=>{const gone=JSON.parse(j);window.__app.told.push(gone);known=known.filter(k=>!gone.includes(new URL(k.url).origin));return 'ok';},
   checkWizards:j=>{const list=JSON.parse(j);window.__app.checked.push(list);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('wos-wizard-reach',{detail:{results:Object.fromEntries(list.map(o=>[o,o===LIVE]))}})),80);return 'started';}};
 },{shell,phone,DEAD,LIVE});
 const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p==='/wizard/v1/ui-preferences'){
   if(q.method()==='GET')return r.fulfill({json:box});
   if(q.method()==='PATCH'){apply(JSON.parse(q.postData()).ops);return r.fulfill({json:box});}
  }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/api/system/devices')return r.fulfill({json:{this:{wizard:'Archimedes'},devices:[],managed:[{id:'forum-managed',name:'Forum',url:MANAGED+'/',role:'owner',status:'ready'}]}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  const o=ownerRead(p);if(o)return r.fulfill({json:o});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WizWorkspaces);
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 await pg.waitForTimeout(1500);
 return {ctx,pg,errors};
}
const rows=pg=>pg.evaluate(()=>{const p=document.querySelector('.wz-workspaces-panel');if(!p)return null;
 const vis=n=>!n.closest('[hidden]')&&n.getBoundingClientRect().height>0;
 return {rows:[...p.querySelectorAll('.wz-workspaces-item')].map(b=>({name:b.querySelector('b')?.textContent,line:b.querySelector('small')?.textContent,shown:vis(b)})),
  fold:p.querySelector('.wz-workspaces-fold')?.textContent||'',foldShown:!!p.querySelector('.wz-workspaces-fold')&&vis(p.querySelector('.wz-workspaces-fold'))};});
const shot=(pg,n)=>out?pg.screenshot({path:path.join(out,n)}):null;
(async()=>{
 const browser=await chromium.launch({headless:true});
 const report=[];
 try{
  // 1. Phone: the switcher sheet.
  let {ctx,pg,errors}=await open(browser,{});
  await pg.locator('.wz-workspaces-control').first().tap();await pg.waitForSelector('.wz-workspaces-panel.is-picker');await pg.waitForTimeout(600);
  let r=await rows(pg),app=await pg.evaluate(()=>window.__app);report.push({step:'phone-sheet',r,app});await shot(pg,'phone-sheet.png');
  assert.deepEqual([...new Set(app.checked.flat())].sort(),[LIVE,OLDBOX,...DEAD].sort(),'every listed Wizard is checked');
  assert.equal(app.checked.flat().length,6,'each one once');
  assert.equal(r.fold,'Not reachable (5)');assert.equal(r.foldShown,true);
  assert.deepEqual(box.savedWizards.map(w=>w.name),['Studio','Old box'],'dead Wizards the app knows never land on the box list');
  assert.equal(Object.keys(box.wizardReach).length,6,'every check reaches the box');
  assert.deepEqual(r.rows.filter(x=>x.shown).map(x=>x.name),['Archimedes','Forum','Studio'],'only Wizards that answer (or the registry ones) show');
  assert.equal(r.rows.find(x=>x.name==='Studio').line,'studio'+T+' · Online');
  assert.ok(r.rows.find(x=>x.name==='Forum').line.startsWith('wizard-james-privacy'+T+' · '),'managed Forum shows its host');
  assert.equal(r.rows.find(x=>x.name==='forum').line,'forum'+T+' · Not reachable','the dead forum says where and that it is dead');
  await pg.locator('.wz-workspaces-fold').tap();await pg.waitForTimeout(200);
  r=await rows(pg);assert.equal(r.rows.filter(x=>x.shown).length,8,'the fold opens');await shot(pg,'phone-fold-open.png');
  // 2. The owner's agent forgets three on the box (one op each); the phone pulls (comes to the front) and drops them.
  apply(DEAD.slice(1).map(item=>({op:'add',key:'forgottenWizards',item})));
  await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));await pg.waitForTimeout(800);
  r=await rows(pg);app=await pg.evaluate(()=>window.__app);report.push({step:'agent-forgot',r,told:app.told});
  assert.deepEqual(r.rows.map(x=>x.name).filter(n=>n.startsWith('wizard-james-private')||n==='forum'),[],'gone from the sheet');
  assert.equal(r.fold,'Not reachable (2)');
  assert.deepEqual(app.told.at(-1),DEAD.slice(1),'the app is told to forget them');
  // 3. Remove wizard-1 in Manage Wizards: it goes on the box list.
  await pg.evaluate(()=>WizWorkspaces.close());
  const id=await pg.evaluate(()=>WizWorkspaces.snapshot().items.find(v=>v.name==='wizard-1').id);
  await pg.evaluate(i=>WizWorkspaces.remove(i),id);await pg.waitForTimeout(600);
  report.push({step:'removed',box:box.forgottenWizards});
  assert.deepEqual([...box.forgottenWizards].sort(),[...DEAD].sort(),'Remove writes the box list');
  assert.deepEqual(errors,[],'page errors (phone)');await ctx.close();
  // 4. Desktop, wide and narrow: the same Wizards are gone, each row shows host and status.
  for(const [name,viewport] of [['desktop',{width:1440,height:900}],['narrow',{width:900,height:800}]]){
   ({ctx,pg,errors}=await open(browser,{shell:'desktop',viewport}));
   await pg.evaluate(()=>WizWorkspaces.openMenu(document.querySelector('.wz-workspaces-control')));await pg.waitForTimeout(400);
   r=await rows(pg);report.push({step:name,r});
   assert.deepEqual(r.rows.map(x=>x.name),['Archimedes','Studio','Forum','Old box'],name+': no forgotten Wizard');
   assert.equal(r.fold,'Not reachable (1)',name+': the phone\'s check folds Old box here too');
   assert.deepEqual(r.rows.filter(x=>x.shown).map(x=>x.name),['Archimedes','Studio','Forum']);
   assert.equal(r.rows.find(x=>x.name==='Old box').line,'old-box'+T+' · Not reachable');
   assert.ok(r.rows.find(x=>x.name==='Studio').line.startsWith('studio'+T+' · '),name+': host on the row');
   await shot(pg,name+'-menu.png');
   assert.deepEqual(errors,[],'page errors ('+name+')');await ctx.close();
  }
  console.log(JSON.stringify({ok:true,report},null,1));
 }catch(e){console.log(JSON.stringify({ok:false,error:e.message,report},null,1));process.exitCode=1;}
 finally{await browser.close();}
})();
