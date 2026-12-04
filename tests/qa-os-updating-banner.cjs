'use strict';
// While WizardOS updates itself, the shell says so over every screen and app window (wizard-ux#2367).
// The real phone shell (412 px) and desktop shell on a synthetic origin. The App Manager is a fake `_updates` that says
// `installing: true` the way wam `updates.status()` does while the installer runs; app pages answer like a restarting
// box (a plain "Offline. Showing last reading." page, the ChatGPT case from the issue).
//  1. Mid-update with an app window open: the top banner says "Your Wizard is updating. Back in a minute." and sits
//     above the app page; no "Reconnecting" / "Can't reach Wizard" pill even when Wizard reads fail.
//  2. Settings › Updates while it runs says the apps restart.
//  3. Once the App Manager says it finished, the banner goes by itself (the shell's minute check).
// QA_OUT=<dir> saves shots. QA_WEB=<tree>/web points at another build; QA_EXPECT=broken asserts the old behaviour.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-updating.test',prefix='/wizard-os-home/';
const broken=process.env.QA_EXPECT==='broken';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const WORDS='Your Wizard is updating. Back in a minute.';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const ST=over=>({mode:'auto',chosen:true,channel:'latest',installed:'0.3.558',latest:'0.3.578',stable:'0.3.550',update_available:true,unpinned:false,checked:true,installing:true,interrupted:false,...over});
const APP_PAGE='<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#111;color:#f77;font:16px sans-serif;padding:24px"><h3 style="color:#ddd">ACCOUNTS</h3><p>Offline. Showing last reading.</p></body>';
async function run(browser,shell){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:phone?{width:412,height:915}:{width:1280,height:800},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.channel.v1':'latest'}))localStorage.setItem(k,v);
 },{shell});
 const box={st:ST(),gets:0,posts:[],failing:false};const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'){ if(q.method()!=='GET'){box.posts.push(q.postData());return r.fulfill({status:405,json:{}});} box.gets++; return r.fulfill({json:box.st}); }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith('/chatgpt/'))return r.fulfill({contentType:'text/html',body:APP_PAGE});
  if(p.startsWith(prefix)&&!p.includes('/store-data/')&&!p.includes('/store-install/')){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
  if(p==='/wizard/v1/bootstrap')return r.fulfill({json:{bootstrap:1,settings:{},capabilities:{},endpoints:{apps:'/wizard/v1/apps'}}});
  if(p==='/wizard/v1/apps')return r.fulfill({json:{apps:[{id:'chatgpt',name:'ChatGPT',type:'app',source:'apps.json',url:'/chatgpt/'}]}});
  if(p.includes('/store-data/api/apps/installed'))return r.fulfill({json:{installed:[]}});
  // Mid-update the Agent Service restarts: chat reads fail.
  if(p.startsWith('/wizard/')&&box.failing&&box.st.installing)return r.fulfill({status:502,body:'bad gateway'});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push('pageerror: '+e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosUpdates&&(window.__wos||window.__wux)&&WosUpdates.state);
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 await pg.evaluate(()=>window.WizOpenApp('chatgpt'));
 try{await pg.waitForFunction(()=>[...document.querySelectorAll('iframe')].some(f=>(f.getAttribute('src')||'').includes('/chatgpt/')&&f.getClientRects().length),null,{timeout:15000});}
 catch(e){console.log(await pg.evaluate(()=>({ifr:[...document.querySelectorAll('iframe')].map(f=>f.src+' '+f.getClientRects().length),can:window.WizCanOpen?.('chatgpt'),apps:Object.keys(WizCore.apps?.('phone')?.APP||{})})));throw e;}
 box.failing=true;try{await pg.evaluate(()=>window.WizLive?.refresh?.());}catch(_){}
 await pg.waitForTimeout(10000);   // past the connection pill's grace: a failing read would show it by now
 const banner=()=>pg.evaluate(()=>{const b=document.querySelector('#wxBanners:not([hidden]) .wx-banner');if(!b)return null;const r=b.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {hit:hit?.className+'|'+hit?.id+'|'+hit?.tagName,text:b.innerText.trim(),cls:b.className,top:hit===b||b.contains(hit),box:r.toJSON(),fits:r.right<=innerWidth&&r.left>=0};});
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 const res={shell};
 res.during=await banner();
 if(out)await pg.screenshot({path:path.join(out,`${broken?'before':'after'}-${shell}-app-updating.png`)});
 if(broken){
  assert.ok(!res.during||res.during.text!==WORDS,'old build has no updating banner');
 } else {
  assert.equal(res.during?.text,WORDS,'the updating banner shows over the app');
  assert.ok(res.during.top,'the banner is on top of the app window');assert.ok(res.during.fits,'the banner fits the screen');
  assert.equal(await pg.locator('.wx-banner.net').count(),0,'no connection pill while it updates');
  // 2. Settings › Updates says the apps restart.
  const card=await pg.evaluate(()=>WosUpdates.card());
  assert.equal(card.line,'Takes 10–20 minutes · Apps restart; Wizard reconnects by itself');res.card=card.line;
  // 3. Finished: the next minute's check clears the banner by itself.
  box.st=ST({installing:false,installed:'0.3.578',update_available:false});
  const t0=Date.now();
  await pg.waitForFunction(()=>!document.querySelector('#wxBanners:not([hidden]) .wx-banner.upd'),null,{timeout:75000});
  res.clearedAfterMs=Date.now()-t0;
  assert.equal(await pg.locator('.wx-banner.upd').count(),0);
 }
 assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);
 await ctx.close();return res;
}
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{ for(const shell of ['phone','desktop'])results.push(await run(browser,shell)); }
 finally{await browser.close();}
 console.log(JSON.stringify(results,null,1));
})().catch(e=>{console.error(e);process.exit(1);});
