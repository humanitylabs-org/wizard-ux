'use strict';
// wizard-ux#2690 (switch wizard/always-wizard-switcher): on the phone, Home and AI Chats always show the current
// Wizard's name at the top left, also with one Wizard; a tap opens a sheet from the bottom (56 px rows) with every
// Wizard (check on the current one), Add a Wizard (in the Android app: the camera at once; a scanned Wizard opens
// straight away), Enter an address instead, and Manage Wizards with two or more. Real phone and desktop shells on a
// synthetic origin; the Android bridge is a fake WizardOSNative whose scanWizardQr answers like the app does.
// QA_SWITCH=off: the switch stays off and the script checks today's behaviour (hidden with one Wizard, icon + menu
// with two); with QA_WEB=<git archive origin/main>/web the same run proves switch-off is unchanged.
// QA_OUT=<dir> keeps phone screenshots.
const {chromium}=require('../tools/qa-playwright.cjs');
const {ownerRead}=require('../tools/qa-settings-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://studio.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',ID='wizard/always-wizard-switcher',MAC='https://mac.example.ts.net';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
async function open(browser,{shell='phone',app=true,two=false,on=ON}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:phone?{width:412,height:915}:{width:1280,height:800},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,app,on,ID,MAC})=>{
  if(window!==window.top)return;
  for(const[k,val]of Object.entries({'wos.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.tour.done':'1','wos.welcome.v1':'done','wos.skin':'nebula','wos.desktop-view.v1':'classic'}))localStorage.setItem(k,val);
  if(on)localStorage.setItem('wos.skin-tweaks.v1',JSON.stringify({version:1,preset:'none',off:{},mix:{[ID]:true}}));
  window.__scan={next:'wizard://connect?origin='+encodeURIComponent(MAC),started:0,switched:[]};
  if(!app)return;
  const parse=t=>{try{let s=t;const m=/^wizard:\/\/connect\?origin=([^&]+)$/.exec(s);if(m)s=decodeURIComponent(m[1]);const u=new URL(s);return u.protocol==='https:'&&!u.username&&(u.pathname==='/'||u.pathname==='/wizard-os-home/')&&!u.search&&!u.hash?u.origin:null;}catch(_){return null;}};
  window.WizardOSNative={insetTop:()=>0,cutoutTop:()=>0,platform:()=>'android:qa',knownWizards:()=>'[]',
   switchWizard:o=>{window.__scan.switched.push(o);return 'started';},
   scanWizardQr:()=>{window.__scan.started++;const t=window.__scan.next,o=t==null?null:parse(t);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('wos-wizard-scan',{detail:t==null?{ok:false,why:'cancelled'}:o?{ok:true,origin:o}:{ok:false,why:'not-wizard'}})),50);return 'started';}};
 },{shell,app,on,ID,MAC});
 const errors=[],box={savedWizards:two?[{id:'remote-mac',name:'Studio Mac',url:MAC+'/'}]:[],launcher:{},migrations:{'launcher-seed-v1':'2026-11-01T00:00:00Z'}};
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p==='/wizard/v1/ui-preferences'){
   if(q.method()==='GET')return r.fulfill({json:box});
   if(q.method()==='PATCH'){for(const o of JSON.parse(q.postData()).ops)if(o.key==='savedWizards'&&o.op==='add'&&!box.savedWizards.some(w=>w.id===o.item.id))box.savedWizards.push(o.item);return r.fulfill({json:box});}
  }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/api/system/devices')return r.fulfill({json:{this:{wizard:'Studio'},devices:[],managed:[]}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  const o=ownerRead(p);if(o)return r.fulfill({json:o});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WizWorkspaces);
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 if(on)await pg.waitForFunction(id=>(document.documentElement.dataset.tweaks||'').split(' ').includes(id),ID);
 await pg.waitForTimeout(1200);
 return {ctx,pg,errors,box};
}
const control=pg=>pg.evaluate(()=>{const b=document.querySelector('.wz-workspaces-control');if(!b)return null;const r=b.getBoundingClientRect();
 return {shown:r.width>0&&getComputedStyle(b).display!=='none',name:b.querySelector('.wz-workspaces-name')?.textContent||'',avatar:b.querySelector('.wz-workspaces-avatar')?.textContent||'',icon:!!b.querySelector('svg')&&getComputedStyle(b.querySelector('svg')).display!=='none',x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),html:b.outerHTML};});
const picker=pg=>pg.evaluate(()=>{const p=document.querySelector('.wz-workspaces-panel.is-picker');if(!p)return null;const r=p.getBoundingClientRect();
 const rows=[...p.querySelectorAll('button')].map(b=>({text:b.querySelector('b')?.textContent||b.textContent.trim(),h:Math.round(b.getBoundingClientRect().height),checked:b.getAttribute('aria-checked'),pick:b.dataset.workspacesPickAdd!=null}));
 return {bottom:Math.round(r.bottom),top:Math.round(r.top),width:Math.round(r.width),vh:innerHeight,vw:innerWidth,rows,error:p.querySelector('.wz-workspaces-error')?.textContent||'',anim:getComputedStyle(p).animationName};});
const toChats=pg=>pg.evaluate(()=>window.__wos.openApp(WizCore.apps('mobile').APPS.find(a=>a.id==='wizard'))).then(()=>pg.waitForTimeout(1000));
const shot=(pg,n)=>out?pg.screenshot({path:path.join(out,n)}):null;
const tap=(pg,sel)=>pg.locator(sel).first().tap();
(async()=>{
 const browser=await chromium.launch({headless:true});
 const report=[];
 try{
  if(!ON){
   // Switch off: one Wizard hides the switcher on Home and in AI Chats; two show the bare icon and its menu.
   let {ctx,pg,errors}=await open(browser,{});
   let c=await control(pg);report.push({step:'off-one-home',c});assert.equal(c.shown,false,'one Wizard: hidden on Home');await shot(pg,'off-one-home.png');
   await toChats(pg);c=await control(pg);report.push({step:'off-one-chats',c});assert.equal(c.shown,false,'one Wizard: hidden in AI Chats');await shot(pg,'off-one-chats.png');
   assert.deepEqual(errors,[]);await ctx.close();
   ({ctx,pg,errors}=await open(browser,{two:true}));await toChats(pg);
   c=await control(pg);report.push({step:'off-two-chats',c});assert.equal(c.shown,true);assert.equal(c.icon,true);assert.equal(c.name,'');
   await tap(pg,'.wz-workspaces-control');await pg.waitForSelector('.wz-workspaces-panel');
   report.push({step:'off-two-menu',menu:await pg.evaluate(()=>{const p=document.querySelector('.wz-workspaces-panel');return {sheet:p.classList.contains('is-sheet'),role:p.getAttribute('role'),rows:[...p.querySelectorAll('button')].map(b=>b.querySelector('b')?.textContent||b.textContent.trim())};})});
   assert.equal(await pg.$('.wz-workspaces-panel.is-picker'),null,'switch off: the anchored menu, no bottom sheet');
   await shot(pg,'off-two-menu.png');assert.deepEqual(errors,[]);await ctx.close();
   console.log(JSON.stringify(report,null,1));console.log('qa-always-wizard-switcher (off): ok');return;
  }
  // 1. One Wizard: name at the top left on Home and in AI Chats.
  let {ctx,pg,errors,box}=await open(browser,{});
  let c=await control(pg);report.push({step:'home',c:{...c,html:undefined}});
  assert.equal(c.shown,true,'Home shows the switcher with one Wizard');assert.equal(c.name,'Studio');assert.equal(c.avatar,'S');assert.equal(c.icon,false);
  assert.ok(c.x<=20&&c.y<=20,'top left on Home');await shot(pg,'on-one-home.png');
  await toChats(pg);c=await control(pg);report.push({step:'chats',c:{...c,html:undefined}});
  assert.equal(c.shown,true,'AI Chats shows the switcher with one Wizard');assert.equal(c.name,'Studio');assert.ok(c.x<=20&&c.y<=20,'top left in AI Chats');
  await shot(pg,'on-one-chats.png');
  // Another app open (Settings): the switcher hides, as with the switch off.
  await pg.evaluate(()=>window.__wos.openApp(WizCore.apps('mobile').APPS.find(a=>a.id==='settings')));await pg.waitForTimeout(700);
  c=await control(pg);report.push({step:'other-app',shown:c.shown,hiddenAttr:await pg.evaluate(()=>document.querySelector('.wz-workspaces-control').hidden)});
  assert.equal(c.shown,false,'hidden while another app is open');
  await toChats(pg);assert.equal((await control(pg)).shown,true,'back in AI Chats: shown again');
  // 2. Tap: a sheet from the bottom, this Wizard checked, Add a Wizard first under it, typed address second, no Manage.
  await tap(pg,'.wz-workspaces-control');await pg.waitForSelector('.wz-workspaces-panel.is-picker');await pg.waitForTimeout(400);
  let s=await picker(pg);report.push({step:'one-sheet',s});
  assert.equal(s.bottom,s.vh,'sheet sits on the bottom edge');assert.equal(s.width,s.vw,'full width');assert.equal(s.anim,'wzPickerUp','slides up');
  assert.deepEqual(s.rows.map(r=>r.text),['Studio','Add a Wizard','Enter an address instead']);
  assert.equal(s.rows[0].checked,'true');assert.ok(s.rows[1].pick);
  for(const r of s.rows)assert.ok(r.h>=56,`row ${r.text} is ${r.h} px tall`);
  await shot(pg,'on-one-sheet.png');
  // A non-Wizard QR: plain error, nothing added, sheet stays.
  await pg.evaluate(()=>{window.__scan.next='https://login.tailscale.com/a/1a2b3c';});
  await tap(pg,'[data-workspaces-pick-add]');await pg.waitForFunction(()=>document.querySelector('.is-picker .wz-workspaces-error')?.textContent);
  s=await picker(pg);assert.match(s.error,/isn’t a Wizard address/);assert.equal(box.savedWizards.length,0);
  // Back out of the camera: nothing happens.
  await pg.evaluate(()=>{window.__scan.next=null;});await tap(pg,'[data-workspaces-pick-add]');await pg.waitForTimeout(300);
  s=await picker(pg);assert.equal(s.error,'');
  // 4. The Mac's QR: one tap from the sheet to the camera; the scanned Wizard is saved and opens at once (no Wizard added step).
  await pg.evaluate(id=>{window.__scan.next='wizard://connect?origin='+encodeURIComponent(id);},MAC);
  await tap(pg,'[data-workspaces-pick-add]');await pg.waitForFunction(()=>window.__scan.switched.length>0);await pg.waitForTimeout(300);
  const after=await pg.evaluate(()=>({started:window.__scan.started,switched:window.__scan.switched,sheets:[...document.querySelectorAll('.wz-workspaces-panel h2')].map(h=>h.textContent),active:window.WizWorkspaces.snapshot().active}));
  report.push({step:'scanned',after,saved:box.savedWizards});
  assert.equal(after.started,3,'Add a Wizard opened the camera each tap');assert.deepEqual(after.switched,[MAC],'switched to the scanned Wizard');
  assert.deepEqual(after.sheets,[],'no Wizard added sheet');assert.ok(box.savedWizards.some(w=>w.url===MAC+'/'),'saved on the box');
  assert.deepEqual(errors,[],'page errors (one)');await ctx.close();
  // 3. Two Wizards: each listed, check on the current one, Add + Manage at the bottom; a tap switches in place.
  ({ctx,pg,errors,box}=await open(browser,{two:true}));await toChats(pg);
  await tap(pg,'.wz-workspaces-control');await pg.waitForSelector('.wz-workspaces-panel.is-picker');await pg.waitForTimeout(400);
  s=await picker(pg);report.push({step:'two-sheet',s});
  assert.deepEqual(s.rows.map(r=>r.text),['Studio','Studio Mac','Add a Wizard','Enter an address instead','Manage Wizards']);
  assert.deepEqual(s.rows.slice(0,2).map(r=>r.checked),['true','false']);for(const r of s.rows)assert.ok(r.h>=56,`row ${r.text} is ${r.h} px tall`);
  await shot(pg,'on-two-sheet.png');
  await tap(pg,'.is-picker [data-workspace-id="remote-mac"]');await pg.waitForFunction(()=>window.__scan.switched.length>0);
  assert.deepEqual(await pg.evaluate(()=>window.__scan.switched),[MAC]);assert.equal(await pg.$('.is-picker'),null,'sheet closes on switch');
  // Back closes the sheet.
  await pg.evaluate(()=>window.WizWorkspaces.switchFailed());await tap(pg,'.wz-workspaces-control');await pg.waitForSelector('.is-picker');
  await pg.evaluate(()=>window.__wos.onBack());await pg.waitForTimeout(200);assert.equal(await pg.$('.is-picker'),null,'Back closes the sheet');
  assert.deepEqual(errors,[],'page errors (two)');await ctx.close();
  // A phone browser without the app's camera: Add a Wizard opens the typed Add a Wizard sheet.
  ({ctx,pg,errors}=await open(browser,{app:false}));
  await tap(pg,'.wz-workspaces-control');await pg.waitForSelector('.is-picker');s=await picker(pg);report.push({step:'browser-sheet',s});
  assert.deepEqual(s.rows.map(r=>r.text),['Studio','Add a Wizard']);
  await tap(pg,'[data-workspaces-pick-add]');await pg.waitForSelector('.wz-workspaces-panel.is-sheet input[name=url]');
  assert.equal(await pg.evaluate(()=>document.querySelector('.wz-workspaces-panel h2')?.textContent),'Add a Wizard');
  assert.deepEqual(errors,[],'page errors (browser)');await ctx.close();
  // Desktop with the switch on: untouched (one Wizard, no switcher).
  ({ctx,pg,errors}=await open(browser,{shell:'desktop',app:false}));
  c=await control(pg);report.push({step:'desktop',c:{shown:c?.shown,name:c?.name}});assert.ok(!c||!c.shown,'desktop: no switcher with one Wizard');
  assert.deepEqual(errors,[],'page errors (desktop)');await ctx.close();
  console.log(JSON.stringify(report,null,1));console.log('qa-always-wizard-switcher: ok');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
