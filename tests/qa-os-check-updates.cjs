'use strict';
// Check for updates in Settings › About & updates (humanitylabs-org/wizard-os#1111, switch wizard/os-check-updates).
// The real phone shell (412 px) and desktop shell on a synthetic origin. The App Manager is a fake that behaves like
// wam `updates`: GET answers from its ~10 minute cache (still "0.3.495, up to date"), POST {"action":"check"} reads the
// channel pointer again and finds 0.3.499 (the #1110 case). With `old: true` it is an App Manager without the check
// action (400), so the button falls back to a fresh GET.
//  1. Switch off: no Check for updates button, nothing POSTs a check, the group reads as it always did.
//  2. Switch on, phone: the button; a tap shows Checking…, POSTs {"action":"check"} once, then the head row says
//     "Checked just now" and the card says Update available: 0.3.499 with Update now.
//  3. Switch on, nothing newer: "Checked just now · Up to date" and an Up to date toast.
//  4. Switch on, the App Manager can't be reached: a plain toast, the last status stays.
//  5. Switch on, an App Manager without the check action: the button still finds 0.3.499 through a fresh read.
//  6. Desktop shell: same button, same result.
// QA_OUT=<dir> saves shots (412 px wide). QA_WEB=<checkout>/web points at another build. QA_EXPECT=broken: a build
// without the feature (no button even with the switch on).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-check-updates.test',prefix='/wizard-os-home/';
const broken=process.env.QA_EXPECT==='broken';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const SW='wizard/os-check-updates';
// QA_WAM_URL=<url>: _updates goes to a server running the real wam `updates.status()` / `updates.check()` whose channel
// already names a newer release than its cache; only the phone check runs then.
const wamUrl=process.env.QA_WAM_URL||'';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const BASE={mode:'ask',chosen:true,channel:'latest',installed:'0.3.495',latest:'0.3.495',stable:'0.3.480',update_available:false,unpinned:false,checked:true,installing:false,interrupted:false};
const NEWER={...BASE,latest:'0.3.499',update_available:true};
async function boot(browser,{shell='phone',w=412,h=915,on=true,fresh=NEWER,old=false,down=false}={}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 const mix=on?{[SW]:true}:{};
 await ctx.addInitScript(({shell,mix})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.channel.v1':'latest','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})}))localStorage.setItem(k,v);
 },{shell,mix});
 const box={gets:0,posts:[],cached:{...BASE}};
 const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'&&wamUrl){   // the real App Manager code (QA_WAM_URL), not the fake
   const res=await fetch(wamUrl,{method:q.method(),headers:{'Content-Type':'application/json'},body:q.method()==='POST'?q.postData():undefined});
   if(q.method()==='POST')box.posts.push(JSON.parse(q.postData()||'{}'));
   return r.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  }
  if(p===prefix+'store-install/_updates'){
   if(q.method()==='GET'){box.gets++;if(down&&box.posts.length)return r.abort();return r.fulfill({json:box.cached});}
   const body=JSON.parse(q.postData()||'{}');box.posts.push(body);
   if(down)return r.abort();
   if(body.action==='check'){
    if(old)return r.fulfill({status:400,json:{error:'send {"mode": "auto"|"ask"} …'}});
    await new Promise(ok=>setTimeout(ok,600));box.cached={...fresh};return r.fulfill({json:{...fresh,checked_at:Math.floor(Date.now()/1000)}});
   }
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
 pg.on('console',m=>{if(m.type()==='error'&&/os-updates|_updates|check/i.test(m.text()))errors.push('console: '+m.text());});
 return {ctx,pg,errors,box};
}
async function start(pg,phone){
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&window.WosUpdates&&(window.__wos||window.__wux));
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 await pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)('updates'));
 await pg.waitForFunction(()=>[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].some(n=>n.getClientRects().length),null,{timeout:15000});
 await pg.waitForTimeout(900);
}
const group=pg=>pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].find(n=>n.getClientRects().length);if(!g)return null;
 return {text:g.innerText.replace(/\s+/g,' ').trim(),tweaks:document.documentElement.dataset.tweaks||'',buttons:[...g.querySelectorAll('button')].map(b=>({t:b.textContent.trim(),dis:b.disabled,k:b.dataset.osu})).filter(b=>!/^(auto|ask|ch-)/.test(b.k))};});
const until=async(pg,fn,label,ms=8000)=>{const t=Date.now();let g;while(Date.now()-t<ms){g=await group(pg);if(g&&fn(g))return g;await pg.waitForTimeout(120);}throw new Error(`${label}: ${JSON.stringify(g)}`);};
async function shot(pg,name){
 if(!out)return;
 await pg.waitForTimeout(3000);   // the toast is gone
 await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const g=p?.querySelector('[data-osu-group]');if(p&&g)p.scrollTop+=g.getBoundingClientRect().top-p.getBoundingClientRect().top-70;});
 await pg.waitForTimeout(120);
 const box=await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const r=p.getBoundingClientRect();return {x:r.x,y:r.y,width:Math.min(r.width,412),height:Math.min(r.height,innerHeight-r.y,760)};});
 await pg.screenshot({path:path.join(out,name),clip:box});
}
const toastSeen=(pg,re)=>pg.waitForFunction(s=>new RegExp(s).test(document.body.innerText),re.source,{timeout:5000});
const tap=pg=>pg.locator('[data-osu-group] [data-osu="check"]:visible').first().click();
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{
  if(wamUrl){
   const {ctx,pg,errors,box}=await boot(browser,{on:true});await start(pg,true);
   let g=await until(pg,x=>x.buttons.some(b=>b.k==='check'),'button shows');
   const before=g.text;await tap(pg);
   g=await until(pg,x=>/Update available: /.test(x.text),'the real App Manager found the newer release',15000);
   assert.deepEqual(box.posts,[{action:'check'}]);assert.deepEqual(errors,[]);
   await shot(pg,'os-check-updates-real-wam.png');
   console.log(JSON.stringify([{check:'real App Manager',before,after:g.text}],null,1));await ctx.close();return;
  }
  if(broken){
   const {ctx,pg,box}=await boot(browser,{on:true});await start(pg,true);
   const g=await group(pg);
   assert.ok(!g.buttons.some(b=>b.k==='check'),'a build without the feature has no Check for updates');
   assert.match(g.text,/WizardOS \(server\) 0\.3\.495 Up to date/,'and says Up to date on the stale cache');
   await shot(pg,'os-check-updates-before.png');
   results.push({check:'broken: no button, stale Up to date',text:g.text,posts:box.posts});await ctx.close();
   console.log(JSON.stringify(results,null,1));return;
  }
  // 1. Switch off.
  {
   const {ctx,pg,errors,box}=await boot(browser,{on:false});await start(pg,true);
   const g=await group(pg);
   assert.ok(!g.tweaks.split(' ').includes(SW));
   assert.deepEqual(g.buttons,[],'switch off: no Check for updates');
   assert.match(g.text,/^WizardOS \(server\) 0\.3\.495 Up to date Updates/);
   await pg.waitForTimeout(500);assert.deepEqual(box.posts,[],'switch off: nothing asks the App Manager to check');
   await shot(pg,'os-check-updates-off.png');
   assert.deepEqual(errors,[]);results.push({check:'switch off',text:g.text});await ctx.close();
  }
  // 2. Switch on, phone, a newer release on the channel.
  {
   const {ctx,pg,errors,box}=await boot(browser,{on:true});await start(pg,true);
   let g=await until(pg,x=>x.buttons.some(b=>b.k==='check'),'button shows');
   assert.ok(g.tweaks.split(' ').includes(SW));
   assert.match(g.text,/WizardOS \(server\) 0\.3\.495 Up to date/);
   assert.deepEqual(g.buttons,[{t:'Check for updates',dis:false,k:'check'}]);
   await shot(pg,'os-check-updates-on-before-tap.png');
   const t0=Date.now();await tap(pg);
   g=await until(pg,x=>x.buttons.some(b=>b.k==='check'&&b.t==='Checking…'),'Checking…',2000);
   assert.equal(g.buttons.find(b=>b.k==='check').dis,true);
   g=await until(pg,x=>/Update available: 0\.3\.499/.test(x.text),'update found');
   const ms=Date.now()-t0;
   assert.deepEqual(box.posts,[{action:'check'}],'one check POST');
   assert.match(g.text,/^Update available: 0\.3\.499 Takes 10–20 minutes Update now WizardOS \(server\) 0\.3\.495 Checked just now Installed on your Wizard Updates/);
   assert.ok(g.buttons.some(b=>b.k==='apply'&&b.t==='Update now'&&!b.dis),'Update now');
   assert.ok(!g.buttons.some(b=>b.k==='check'),'the card has the button now; no second check button');
   await shot(pg,'os-check-updates-on.png');
   assert.deepEqual(errors,[]);results.push({check:'phone: found 0.3.499',ms,text:g.text});await ctx.close();
  }
  // 3. Nothing newer.
  {
   const {ctx,pg,errors,box}=await boot(browser,{on:true,fresh:BASE});await start(pg,true);
   await until(pg,x=>x.buttons.some(b=>b.k==='check'),'button shows');
   await tap(pg);
   await toastSeen(pg,/Up to date · 0\.3\.495 is the newest/);
   const g=await until(pg,x=>/WizardOS \(server\) 0\.3\.495 Checked just now Up to date Check for updates/.test(x.text)&&x.buttons.some(b=>b.k==='check'&&!b.dis),'up to date');
   assert.deepEqual(box.posts,[{action:'check'}]);
   await shot(pg,'os-check-updates-current.png');
   assert.deepEqual(errors,[]);results.push({check:'up to date',text:g.text});await ctx.close();
  }
  // 4. App Manager unreachable during the check.
  {
   const {ctx,pg,errors}=await boot(browser,{on:true,down:true});await start(pg,true);
   await until(pg,x=>x.buttons.some(b=>b.k==='check'),'button shows');
   await tap(pg);
   await toastSeen(pg,/Couldn’t check for updates/);
   const g=await until(pg,x=>x.buttons.some(b=>b.k==='check'&&!b.dis),'button back');
   assert.match(g.text,/WizardOS \(server\) 0\.3\.495/);
   results.push({check:'unreachable',text:g.text,errors});await ctx.close();
  }
  // 5. Older App Manager without the check action.
  {
   const {ctx,pg,errors,box}=await boot(browser,{on:true,old:true});
   await start(pg,true);
   await until(pg,x=>x.buttons.some(b=>b.k==='check'),'button shows');
   const before=box.gets;box.cached={...NEWER};   // its cache ran out meanwhile: a fresh GET sees the new release
   await tap(pg);
   const g=await until(pg,x=>/Update available: 0\.3\.499/.test(x.text),'fallback found it');
   assert.deepEqual(box.posts,[{action:'check'}]);assert.ok(box.gets>before,'fell back to a fresh read');
   assert.deepEqual(errors,[]);results.push({check:'old App Manager fallback',text:g.text});await ctx.close();
  }
  // 6. Desktop shell.
  {
   const {ctx,pg,errors,box}=await boot(browser,{shell:'desktop',w:1280,h:800,on:true});await start(pg,false);
   await until(pg,x=>x.buttons.some(b=>b.k==='check'),'desktop button');
   await tap(pg);
   const g=await until(pg,x=>/Update available: 0\.3\.499/.test(x.text),'desktop found it');
   assert.deepEqual(box.posts,[{action:'check'}]);
   assert.deepEqual(errors,[]);results.push({check:'desktop',text:g.text});await ctx.close();
  }
  console.log(JSON.stringify(results,null,1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
