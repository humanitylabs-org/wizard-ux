'use strict';
// wizard-ux#2599 (switch wizard/scan-to-add-wizard): in the Android app, Add a Wizard leads with Scan QR code and the
// typed address sits under it; a scanned Wizard joins the switcher next to the current one, a non-Wizard QR adds
// nothing. Real phone and desktop shells on a synthetic origin; the Android bridge is a fake WizardOSNative whose
// scanWizardQr answers the way the app does (a wos-wizard-scan event, android WizardScan). Switch off, or no app
// scanner (desktop browser), keeps today's typed sheet. QA_OUT=<dir> keeps phone screenshots (before = off, after = on).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://studio.test',prefix='/wizard-os-home/',SW='wizard/scan-to-add-wizard';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
async function open(browser,{shell='phone',on=true,app=true}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:phone?{width:412,height:915}:{width:1280,height:800},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,on,app,SW})=>{
  if(window!==window.top)return;
  for(const[k,val]of Object.entries({'wos.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic'}))localStorage.setItem(k,val);
  localStorage.setItem('wos.skin-tweaks.v1',JSON.stringify({version:1,preset:'none',off:{},mix:on?{[SW]:true}:{}}));
  if(!app)return;
  // The owner had this phone on the Mac once and removed it from the list since (the app still knows its name).
  localStorage.setItem('wos.workspaces.auto.v1',JSON.stringify(['https://mac.example.ts.net']));
  // The Android app's bridge, as far as this sheet uses it. next = what the scanner reads next (null = Back).
  window.__scan={next:'wizard://connect?origin=https%3A%2F%2Fmac.example.ts.net',started:0,switched:[]};
  const parse=t=>{try{let s=t;const m=/^wizard:\/\/connect\?origin=([^&]+)$/.exec(s);if(m)s=decodeURIComponent(m[1]);const u=new URL(s);return u.protocol==='https:'&&!u.username&&(u.pathname==='/'||u.pathname==='/wizard-os-home/')&&!u.search&&!u.hash?u.origin:null;}catch(_){return null;}};
  window.WizardOSNative={insetTop:()=>0,cutoutTop:()=>0,platform:()=>'android:qa',
   knownWizards:()=>JSON.stringify([{url:'https://mac.example.ts.net',name:'Studio Mac'}]),
   switchWizard:o=>{window.__scan.switched.push(o);return 'started';},
   scanWizardQr:()=>{window.__scan.started++;const t=window.__scan.next,o=t==null?null:parse(t);
    setTimeout(()=>window.dispatchEvent(new CustomEvent('wos-wizard-scan',{detail:t==null?{ok:false,why:'cancelled'}:o?{ok:true,origin:o}:{ok:false,why:'not-wizard'}})),50);return 'started';}};
 },{shell,on,app,SW});
 const errors=[],box={savedWizards:[],launcher:{},migrations:{'launcher-seed-v1':'2026-11-01T00:00:00Z'}};
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p==='/wizard/v1/ui-preferences'){
   if(q.method()==='GET')return r.fulfill({json:box});
   if(q.method()==='PATCH'){for(const o of JSON.parse(q.postData()).ops){
    if(o.key==='savedWizards'&&o.op==='add'&&!box.savedWizards.some(w=>w.id===o.item.id))box.savedWizards.push(o.item);
    const m=/^savedWizards\/(.+)\/name$/.exec(o.key);if(m&&o.op==='set')box.savedWizards=box.savedWizards.map(w=>w.id===m[1]?{...w,name:o.item}:w);}
    return r.fulfill({json:box});}
  }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/api/system/devices')return r.fulfill({json:{this:{wizard:'Studio'},devices:[],managed:[]}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WizWorkspaces);
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 if(on)await pg.waitForFunction(SW=>(document.documentElement.dataset.tweaks||'').split(' ').includes(SW),SW);
 await pg.waitForTimeout(1200);
 return {ctx,pg,errors};
}
const sheet=pg=>pg.evaluate(()=>{
 const p=document.querySelector('.wz-workspaces-panel.is-sheet');if(!p)return null;
 const ctl=[...p.querySelectorAll('form button,form input')].filter(n=>n.getClientRects().length);
 return {title:p.querySelector('h2')?.textContent,first:ctl[0]?.dataset.workspacesScan!=null?'scan':ctl[0]?.name||ctl[0]?.textContent,
  order:ctl.map(n=>n.name||n.textContent.trim().split('\n')[0]),or:p.querySelector('.wz-workspaces-or')?.textContent||'',
  error:p.querySelector('.wz-workspaces-error')?.textContent||'',name:p.querySelector('input[name=name]')?.value??null,
  scanTop:p.querySelector('[data-workspaces-scan]')?.getBoundingClientRect().top??null,urlTop:p.querySelector('input[name=url]')?.getBoundingClientRect().top??null};
});
const items=pg=>pg.evaluate(()=>window.WizWorkspaces.snapshot().items.map(v=>v.name+'@'+v.url));
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  // 1. Switch on, Android app: Scan QR code first, the typed address under it.
  let {ctx,pg,errors}=await open(browser,{});
  await pg.evaluate(()=>window.WizWorkspaces.add());await pg.waitForSelector('.wz-workspaces-panel.is-sheet');
  let s=await sheet(pg);console.log(JSON.stringify({step:'on',s}));
  assert.equal(s.first,'scan','first control is Scan QR code');
  assert.equal(s.or,'Or enter its address');
  assert.ok(s.urlTop>s.scanTop,'typed address sits below the scan row');
  assert.deepEqual(s.order.slice(-4),['url','name','Cancel','Add a Wizard']);
  if(out)await pg.screenshot({path:path.join(out,'add-wizard-scan-after.png')});
  // 2. A non-Wizard QR (the Tailscale sign-in one): the plain error, nothing added.
  const before=await items(pg);
  await pg.evaluate(()=>{window.__scan.next='https://login.tailscale.com/a/1a2b3c';});
  await pg.click('[data-workspaces-scan]');await pg.waitForFunction(()=>document.querySelector('.wz-workspaces-error')?.textContent);
  s=await sheet(pg);assert.match(s.error,/That QR isn’t a Wizard address/);assert.deepEqual(await items(pg),before,'nothing added');
  if(out)await pg.screenshot({path:path.join(out,'add-wizard-scan-not-wizard.png')});
  // Back out of the scanner: nothing happens, the error clears.
  await pg.evaluate(()=>{window.__scan.next=null;});await pg.click('[data-workspaces-scan]');await pg.waitForTimeout(300);
  s=await sheet(pg);assert.equal(s.error,'');assert.equal(s.title,'Add a Wizard');
  // 3. The Mac's Setup QR: added next to the current Wizard, its own name, editable, Switch to it.
  await pg.evaluate(()=>{window.__scan.next='wizard://connect?origin=https%3A%2F%2Fmac.example.ts.net';});
  await pg.click('[data-workspaces-scan]');await pg.waitForFunction(()=>document.querySelector('.wz-workspaces-panel.is-sheet h2')?.textContent==='Wizard added');
  s=await sheet(pg);console.log(JSON.stringify({step:'added',s,items:await items(pg)}));
  assert.equal(s.name,'Studio Mac','name from the Wizard itself');
  assert.deepEqual(s.order,['name','Done','Switch to it']);
  let list=await items(pg);assert.ok(list.some(v=>v.startsWith('Studio@'+origin)),'current Wizard stays listed');
  assert.ok(list.includes('Studio Mac@https://mac.example.ts.net/'),'scanned Wizard is in the switcher');
  assert.equal(await pg.evaluate(()=>window.WizWorkspaces.snapshot().active),'this','current Wizard stays the active one');
  if(out)await pg.screenshot({path:path.join(out,'add-wizard-scan-added.png')});
  await pg.fill('.wz-workspaces-panel input[name=name]','James Mac');
  await pg.click('.wz-workspaces-panel button[type=submit]');await pg.waitForTimeout(300);
  assert.deepEqual(await pg.evaluate(()=>window.__scan.switched),['https://mac.example.ts.net'],'Switch to it asks the app to switch');
  assert.ok((await items(pg)).includes('James Mac@https://mac.example.ts.net/'),'edited name kept');
  // Scanning it again says it is already there (no duplicate).
  await pg.evaluate(()=>{window.WizWorkspaces.switchFailed();window.WizWorkspaces.add();});await pg.waitForSelector('[data-workspaces-scan]');
  await pg.click('[data-workspaces-scan]');await pg.waitForFunction(()=>document.querySelector('.wz-workspaces-panel.is-sheet h2')?.textContent==='Already in your Wizards');
  assert.equal((await items(pg)).filter(v=>v.includes('mac.example')).length,1,'no duplicate');
  assert.deepEqual(errors,[],'page errors (on)');await ctx.close();
  // 4. Switch off, same app: today's typed sheet, no scan row.
  ({ctx,pg,errors}=await open(browser,{on:false}));
  await pg.evaluate(()=>window.WizWorkspaces.add());await pg.waitForSelector('.wz-workspaces-panel.is-sheet');
  s=await sheet(pg);console.log(JSON.stringify({step:'off',s}));
  assert.equal(s.first,'url');assert.equal(s.or,'');assert.deepEqual(s.order,['url','name','Cancel','Add a Wizard']);
  if(out)await pg.screenshot({path:path.join(out,'add-wizard-scan-before.png')});
  assert.equal(await pg.evaluate(()=>window.__scan.started),0);assert.deepEqual(errors,[],'page errors (off)');await ctx.close();
  // 5. Switch on, desktop browser without the app's scanner: today's typed sheet.
  ({ctx,pg,errors}=await open(browser,{shell:'desktop',app:false}));
  await pg.evaluate(()=>window.WizWorkspaces.add());await pg.waitForSelector('.wz-workspaces-panel.is-sheet');
  s=await sheet(pg);console.log(JSON.stringify({step:'desktop',s}));
  assert.equal(s.first,'url');assert.equal(s.or,'');assert.deepEqual(errors,[],'page errors (desktop)');await ctx.close();
  console.log('qa-add-wizard-scan: ok');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
