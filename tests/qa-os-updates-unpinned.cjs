'use strict';
// Update controls on a box that isn't on a release (humanitylabs-org/wizard-ux#2296).
// The real phone shell (412 px) and desktop shell on a synthetic origin. The App Manager is a fake that answers like
// wam `updates.status()`: an unpinned box (no ~/.wizard-os/release.json) reports `unpinned: true`, and its nightly
// Automatic run refuses it, so Automatic / Ask me and the channel can never do anything there.
//  1. Unpinned, nothing reports following main: the head row says "Updated by hand", the group has no Automatic /
//     Ask me, no channel and no Check for updates, and one line says why. Nothing is POSTed.
//  2. Unpinned, the App Manager says `follows_main`: the head row says "Follows main automatically", same reason line.
//  3. A pinned box (unpinned: false) looks exactly as before: Automatic / Ask me, both channels, their hints, and a tap
//     on Automatic still POSTs {"mode":"auto"}.
//  4. Desktop shell, unpinned: the same.
// QA_WAM_URL=<url>: _updates goes to a server running the real wam `updates.status()` of an unpinned box; only the
// phone check runs then, and QA_WAM_EXPECT=follows says that box's follow-main.json is fresh.
// QA_OUT=<dir> saves shots (412 px wide). QA_WEB=<checkout>/web points at another build. QA_EXPECT=broken: a build
// with the bug (unpinned box still shows the controls).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-updates-unpinned.test',prefix='/wizard-os-home/';
const broken=process.env.QA_EXPECT==='broken';
const wamUrl=process.env.QA_WAM_URL||'',wamFollows=process.env.QA_WAM_EXPECT==='follows';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
// What wam updates.status() answers on a box with no release.json (installed None, unpinned True, update_available False).
const UNPINNED={mode:'ask',chosen:true,channel:'stable',installed:null,latest:'0.3.557',stable:'0.3.531',update_available:false,unpinned:true,checked:true,installing:false,interrupted:false};
const FOLLOWS={...UNPINNED,follows_main:{ref:'main',at:Math.floor(Date.now()/1000)-3600}};
const PINNED={...UNPINNED,installed:'0.3.557',unpinned:false};
async function boot(browser,{shell='phone',w=412,h=915,status=UNPINNED}={}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix:{'wizard/os-check-updates':true}})}))localStorage.setItem(k,v);
 },{shell});
 const box={posts:[],status:{...status}};
 const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'&&wamUrl){   // the real App Manager code, not the fake
   if(q.method()!=='GET'){box.posts.push(JSON.parse(q.postData()||'{}'));return r.fulfill({status:405,json:{error:'refused by test'}});}
   const res=await fetch(wamUrl);return r.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  }
  if(p===prefix+'store-install/_updates'){
   if(q.method()==='GET')return r.fulfill({json:box.status});
   const body=JSON.parse(q.postData()||'{}');box.posts.push(body);
   if(body.mode){box.status={...box.status,mode:body.mode,chosen:true};return r.fulfill({json:box.status});}
   return r.fulfill({status:405,json:{error:'refused by test'}});
  }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/wizard/hermes/api/model/options')return r.fulfill({status:404,json:{error:'not in this test'}});
  if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  if(p.includes('/store-data/api/apps/installed'))return r.fulfill({json:{installed:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();
 pg.on('pageerror',e=>errors.push('pageerror: '+e.message));
 return {ctx,pg,errors,box};
}
async function start(pg,phone){
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&window.WosUpdates&&(window.__wos||window.__wux));
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 await pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)('updates'));
 await pg.waitForFunction(()=>[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].some(n=>n.getClientRects().length&&n.querySelector('.osu-head')),null,{timeout:15000});
 await pg.waitForTimeout(900);
}
const group=pg=>pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].find(n=>n.getClientRects().length);if(!g)return null;
 const head=g.querySelector('.osu-head');
 return {text:g.innerText.replace(/\s+/g,' ').trim(),head:head?head.innerText.replace(/\s+/g,' ').trim():'',
  controls:[...g.querySelectorAll('button[data-osu]')].filter(b=>b.getClientRects().length).map(b=>b.dataset.osu).filter(k=>!k.startsWith('app-')),
  reason:g.querySelector('[data-osu-unpinned]')?.innerText.replace(/\s+/g,' ').trim()||''};});
async function shot(pg,name){
 if(!out)return;
 await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const g=p?.querySelector('[data-osu-group]');if(p&&g)p.scrollTop+=g.getBoundingClientRect().top-p.getBoundingClientRect().top-70;});
 await pg.waitForTimeout(150);
 const box=await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const r=p.getBoundingClientRect();return {x:r.x,y:r.y,width:Math.min(r.width,412),height:Math.min(r.height,innerHeight-r.y,760)};});
 await pg.screenshot({path:path.join(out,name),clip:box});
}
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{
  if(wamUrl){
   const {ctx,pg,errors,box}=await boot(browser);await start(pg,true);
   const g=await group(pg);
   assert.match(g.head,wamFollows?/Follows main automatically$/:/Updated by hand$/);
   assert.deepEqual(g.controls,[]);assert.ok(g.reason);assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);
   await shot(pg,'os-updates-unpinned-real-wam.png');
   console.log(JSON.stringify([{check:'real App Manager',text:g.text}],null,1));await ctx.close();return;
  }
  if(broken){
   const {ctx,pg,box}=await boot(browser);await start(pg,true);
   const g=await group(pg);
   assert.match(g.head,/Updated by hand · not on a release/);
   assert.ok(g.controls.includes('auto')&&g.controls.includes('ch-latest'),'the bug: Automatic and the channel show on an unpinned box');
   await pg.locator('[data-osu-group] [data-osu="auto"]:visible').first().click();await pg.waitForTimeout(600);
   assert.deepEqual(box.posts,[{mode:'auto'}],'the bug: Automatic is saved though nothing will ever install');
   await shot(pg,'os-updates-unpinned-before.png');
   results.push({check:'broken: controls active on an unpinned box',text:g.text,controls:g.controls,posts:box.posts});await ctx.close();
   console.log(JSON.stringify(results,null,1));return;
  }
  // 1. Unpinned, updated by hand.
  {
   const {ctx,pg,errors,box}=await boot(browser);await start(pg,true);
   const g=await group(pg);
   assert.match(g.head,/WizardOS \(server\) · version unavailable Updated by hand$/);
   assert.deepEqual(g.controls,[],'no Automatic / Ask me, no channel, no Check for updates');
   assert.ok(!/Automatic|Ask me|For testers|For everyone|Check for updates/.test(g.text.replace(g.reason,'')),g.text);
   assert.match(g.reason,/^Updates This Wizard isn’t on a release, so it doesn’t update by itself\. Automatic, Ask me and the channel don’t apply here\.$/);
   await pg.waitForTimeout(500);assert.deepEqual(box.posts,[],'nothing is changed');
   await shot(pg,'os-updates-unpinned-after.png');
   assert.deepEqual(errors,[]);results.push({check:'unpinned: updated by hand',text:g.text});await ctx.close();
  }
  // 2. Unpinned, follows main.
  {
   const {ctx,pg,errors}=await boot(browser,{status:FOLLOWS});await start(pg,true);
   const g=await group(pg);
   assert.match(g.head,/Follows main automatically$/);
   assert.deepEqual(g.controls,[]);
   assert.match(g.reason,/^Updates This Wizard installs each change from main by itself, not a release\. Automatic, Ask me and the channel don’t apply here\.$/);
   await shot(pg,'os-updates-unpinned-follows-main.png');
   assert.deepEqual(errors,[]);results.push({check:'unpinned: follows main',text:g.text});await ctx.close();
  }
  // 3. Pinned box: as before.
  {
   const {ctx,pg,errors,box}=await boot(browser,{status:PINNED});await start(pg,true);
   const g=await group(pg);
   assert.match(g.head,/WizardOS \(server\) 0\.3\.557 Up to date$/);
   for(const k of ['auto','ask','ch-latest','ch-stable'])assert.ok(g.controls.includes(k),k+' shows on a pinned box');
   assert.equal(g.reason,'');
   assert.match(g.text,/Updates Automatic Ask me Nothing installs until you tap (Install|Update now)\. Channel For testers For everyone Releases testers have used for about 3 days\./);
   await pg.locator('[data-osu-group] [data-osu="auto"]:visible').first().click();
   await pg.waitForFunction(()=>window.WosUpdates.state?.mode==='auto');
   assert.deepEqual(box.posts,[{mode:'auto'}],'Automatic still saves on a pinned box');
   await shot(pg,'os-updates-pinned.png');
   assert.deepEqual(errors,[]);results.push({check:'pinned: unchanged',text:g.text});await ctx.close();
  }
  // 4. Desktop shell, unpinned.
  {
   const {ctx,pg,errors,box}=await boot(browser,{shell:'desktop',w:1280,h:800});await start(pg,false);
   const g=await group(pg);
   assert.match(g.head,/Updated by hand$/);assert.deepEqual(g.controls,[]);assert.match(g.reason,/doesn’t update by itself/);
   assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);results.push({check:'desktop unpinned',text:g.text});await ctx.close();
  }
  console.log(JSON.stringify(results,null,1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
