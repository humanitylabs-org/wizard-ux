'use strict';
// Hermes behind the tested version (humanitylabs-org/wizard-os#1485, switch wizard/hermes-behind-pin).
// The real phone shell (412 px) on a synthetic origin; the App Manager is a fake answering like wam updates.status() on a
// box whose Hermes (v0.22.2) is behind its release pin (v0.23.3), or, with QA_WAM_URL=<url>, a server running the real
// wam code (GET and POST forwarded). Checks: switch off shows nothing and sends nothing; switch on shows the card with
// Update and a tap sends exactly {"action":"hermes_update"}; Home shows the same pop-up. QA_OUT=<dir> saves shots.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-updates-hermes.test',prefix='/wizard-os-home/';
const wamUrl=process.env.QA_WAM_URL||'';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const PIN={tag:'v0.23.3',commit:'caafe5389ae585ef77387a962aee05b1bcf17029'};
const BEHIND={mode:'ask',chosen:true,channel:'latest',installed:'0.3.726',latest:'0.3.726',stable:'0.3.726',update_available:false,unpinned:false,checked:true,installing:false,interrupted:false,
 hermes:{state:'update_available',install_type:'git',running_version:'v0.22.2',target_tag:PIN.tag,target_commit:PIN.commit,behind:true,can_update:true,updating:false,move_to:PIN,receipt:null,why_not:null}};
async function boot(browser,{shell='phone',w=412,h=915,status=BEHIND,on=true}={}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,on})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix:on?{'wizard/hermes-behind-pin':true}:{}})}))localStorage.setItem(k,v);
 },{shell,on});
 const box={posts:[],status:{...status}};
 const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'&&wamUrl){   // the real App Manager code, not the fake
   if(q.method()!=='GET')box.posts.push(JSON.parse(q.postData()||'{}'));
   const res=await fetch(wamUrl,q.method()==='GET'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:q.postData()});return r.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  }
  if(p===prefix+'store-install/_updates'){
   if(q.method()==='GET')return r.fulfill({json:box.status});
   const body=JSON.parse(q.postData()||'{}');box.posts.push(body);
   if(body.action==='hermes_update'){box.status={...box.status,hermes:{...box.status.hermes,updating:true,can_update:false}};return r.fulfill({json:{started:true}});}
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
  hermes:[...g.querySelectorAll('.osu-card')].map(n=>n.innerText.replace(/\s+/g,' ').trim()).find(t=>/Hermes/.test(t))||''};});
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
  // Switch off: nothing about Hermes, nothing sent (Before).
  {
   const {ctx,pg,errors,box}=await boot(browser,{on:false});await start(pg,true);
   const g=await group(pg);
   assert.equal(g.hermes,'');assert.ok(!/Hermes/.test(g.text),g.text);assert.ok(!g.controls.includes('hermes'));
   await pg.waitForTimeout(400);assert.deepEqual(box.posts,[]);
   await shot(pg,'hermes-behind-before.png');assert.deepEqual(errors,[]);results.push({check:'switch off: unchanged',text:g.text});await ctx.close();
  }
  // Switch on: the notice with Update; a tap sends exactly hermes_update (After).
  {
   const {ctx,pg,errors,box}=await boot(browser);await start(pg,true);
   const g=await group(pg);
   assert.match(g.hermes,wamUrl?/^Hermes is behind the tested version Running /:/^Hermes is behind the tested version Running v0\.22\.2 · tested v0\.23\.3 Update$/);
   await shot(pg,'hermes-behind-after.png');
   if(g.controls.includes('hermes')){
    await pg.locator('[data-osu-group] [data-osu="hermes"]:visible').first().click();
    await pg.waitForTimeout(2500);
    assert.deepEqual(box.posts,[{action:'hermes_update'}]);
    const g2=await group(pg);results.push({check:'tap Update',after:g2.hermes});
    await shot(pg,'hermes-behind-updating.png');
   }
   assert.deepEqual(errors,[]);results.push({check:'switch on: notice',text:g.hermes,controls:g.controls});await ctx.close();
  }
  // Home pop-up (switch on).
  {
   const {ctx,pg,errors}=await boot(browser);
   await pg.goto(origin+prefix);await pg.waitForFunction(()=>window.WosUpdates&&window.__wos);
   await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
   await pg.waitForFunction(()=>document.querySelector('.osu-pop')?.innerText.includes('Hermes'),null,{timeout:15000});
   const t=await pg.evaluate(()=>document.querySelector('.osu-pop').innerText.replace(/\s+/g,' ').trim());
   if(out)await pg.screenshot({path:path.join(out,'hermes-behind-home.png')});
   assert.deepEqual(errors,[]);results.push({check:'Home pop-up',text:t});await ctx.close();
  }
  console.log(JSON.stringify(results,null,1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
