'use strict';
// About & updates on a Wizard signed out of Tailscale (humanitylabs-org/wizard-ux#2518).
// The real phone shell (412 px) and desktop shell on a synthetic origin. The App Manager is a fake that refuses
// `_updates` the way wam store_install.check_request does (403 {"error": "store installs need Tailscale (no owner
// login known)"}), and the Agent Service's Phone Setup status (/wizard/v1/setup/phone) answers `signin` with a
// Tailscale sign-in link, as on a Mac that was signed out of Tailscale.
//  1. Signed out: WizardOS (server) says "This Wizard is signed out of Tailscale", names the device to approve and
//     offers Sign in to Tailscale with that link; no Try again.
//  2. Tapping it opens the link outside Wizard and the section says it waits for the sign-in.
//  3. The box signs in (status turns `serving`, `_updates` answers): the server section shows its version and
//     controls by itself, no tap.
//  4. Refused for another reason (403 owner only, Phone Setup refuses too): today's text, the reason in plain words,
//     and Try again.
//  5. Signed in but `_updates` still refuses for a while (wizard-app-manager#1392): "Finishing setup…", then the
//     section loads by itself once it answers.
//  6. Desktop shell: the same as 1.
// QA_OUT=<dir> saves shots (412 px wide). QA_WEB=<checkout>/web points at another build. QA_EXPECT=broken: a build
// with the bug (only "Sign in as this Wizard’s owner…" and a Try again).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-updates-ts-2518.test',prefix='/wizard-os-home/';
const broken=process.env.QA_EXPECT==='broken';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const SIGNIN='https://login.tailscale.com/a/2518abcdef';
const NO_OWNER={error:'store installs need Tailscale (no owner login known)'};
const PINNED={mode:'ask',chosen:true,channel:'stable',installed:'0.3.613',latest:'0.3.613',stable:'0.3.613',update_available:false,unpinned:false,checked:true,installing:false,interrupted:false};
const SIGNED_OUT={step:'signin',auth_url:SIGNIN,this_device:'wizard-mac',phones:[]};
const SIGNED_IN={step:'serving',wizard_url:'https://wizard-mac.example.ts.net',this_device:'wizard-mac',phones:[]};
async function boot(browser,{shell='phone',w=412,h=915,updates=[403,NO_OWNER],phone=[200,SIGNED_OUT]}={}){
 const isPhone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:isPhone,hasTouch:isPhone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic'}))localStorage.setItem(k,v);
 },{shell});
 const box={updates,phone,opened:[],updatesGets:0,phoneGets:0,posts:[]};
 const errors=[];
 ctx.on('page',p=>box.opened.push(p.url()||'(pending)'));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin){box.opened.push(q.url());return r.abort();}
  if(p===prefix+'store-install/_updates'){
   if(q.method()!=='GET'){box.posts.push(q.postData());return r.fulfill({status:405,json:{error:'refused by test'}});}
   box.updatesGets++;const [status,json]=box.updates;return r.fulfill({status,json});
  }
  if(p==='/wizard/v1/setup/phone'){
   if(q.method()!=='GET'){box.posts.push(p);return r.fulfill({status:405,json:{error:'refused by test'}});}
   box.phoneGets++;const [status,json]=box.phone;return r.fulfill({status,json});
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
 await pg.waitForFunction(()=>[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].some(n=>n.getClientRects().length&&!/Checking server updates…/.test(n.innerText)),null,{timeout:15000});
 await pg.waitForTimeout(1500);
}
const group=pg=>pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].find(n=>n.getClientRects().length);if(!g)return null;
 const vis=[...g.querySelectorAll('[data-osu]')].filter(b=>b.getClientRects().length&&!b.dataset.osu.startsWith('app-'));
 return {text:g.innerText.replace(/\s+/g,' ').trim(),head:g.querySelector('.osu-head:not([data-osu-quiet])')?.innerText.replace(/\s+/g,' ').trim()||'',
  controls:vis.map(b=>b.dataset.osu),labels:vis.map(b=>b.innerText.trim()),links:vis.filter(b=>b.href).map(b=>b.href)};});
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
  if(broken){
   const {ctx,pg}=await boot(browser);await start(pg,true);
   const g=await group(pg);
   assert.match(g.text,/Sign in as this Wizard’s owner to manage server updates\./,'the bug: the owner is told to sign in, not how');
   assert.ok(g.controls.includes('retry')&&!g.controls.includes('ts-signin'),'the bug: only Try again');
   await pg.locator('[data-osu-group] [data-osu="retry"]:visible').first().click();await pg.waitForTimeout(1200);
   const again=await group(pg);assert.match(again.text,/Sign in as this Wizard’s owner/,'the bug: Try again fails the same way');
   await shot(pg,'os-updates-tailscale-before.png');
   console.log(JSON.stringify([{check:'broken: Try again only',text:g.text,controls:g.controls}],null,1));await ctx.close();return;
  }
  // 1-3. Signed out, sign in, the section loads by itself.
  {
   const {ctx,pg,errors,box}=await boot(browser);await start(pg,true);
   let g=await group(pg);
   assert.match(g.text,/This Wizard is signed out of Tailscale\./,g.text);
   assert.match(g.text,/Sign in to manage updates and reach Wizard from your phone\. Approve the device called wizard-mac\./,g.text);
   assert.deepEqual(g.labels,['Sign in to Tailscale']);assert.deepEqual(g.links,[SIGNIN]);
   assert.ok(!g.controls.includes('retry'),'no Try again');
   await shot(pg,'os-updates-tailscale-after.png');
   results.push({check:'1 signed out',text:g.text,labels:g.labels,links:g.links});
   await pg.locator('[data-osu-group] [data-osu="ts-signin"]:visible').first().click();
   await pg.waitForFunction(()=>/Waiting for the sign-in in your browser…/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-group]')?.innerText||''),null,{timeout:5000});
   await pg.waitForTimeout(500);
   g=await group(pg);
   assert.ok(box.opened.some(u=>u===SIGNIN),'the sign-in page opened outside Wizard: '+box.opened.join(' '));
   assert.deepEqual(g.labels,['Open the sign-in page again']);assert.deepEqual(g.links,[SIGNIN]);
   await shot(pg,'os-updates-tailscale-waiting.png');
   results.push({check:'2 waiting',text:g.text,labels:g.labels,opened:box.opened});
   const t0=Date.now();box.phone=[200,SIGNED_IN];box.updates=[200,PINNED];
   await pg.waitForFunction(()=>/WizardOS \(server\) 0\.3\.613/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-group]')?.innerText||''),null,{timeout:15000});
   g=await group(pg);
   assert.ok(!/signed out|Try again|could not be verified/i.test(g.text),g.text);
   assert.ok(g.controls.includes('auto')&&g.controls.includes('ch-latest'),'the server controls are back');
   await shot(pg,'os-updates-tailscale-signed-in.png');
   results.push({check:'3 signed in, loaded by itself',seconds:((Date.now()-t0)/1000).toFixed(1),text:g.text});
   assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);await ctx.close();
  }
  // 4. Another reason: old text + reason + Try again.
  {
   const {ctx,pg,errors,box}=await boot(browser,{updates:[403,{error:'owner only'}],phone:[403,{error:'owner only'}]});await start(pg,true);
   const g=await group(pg);
   assert.match(g.text,/Sign in as this Wizard’s owner to manage server updates\./);
   assert.match(g.text,/Reason: this device isn’t signed in as this Wizard’s owner \(owner only\)\./,g.text);
   assert.ok(g.controls.includes('retry')&&!g.controls.includes('ts-signin'));
   assert.ok(!/signed out of Tailscale/.test(g.text));
   await shot(pg,'os-updates-tailscale-other-reason.png');
   results.push({check:'4 other reason',text:g.text,controls:g.controls});
   assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);await ctx.close();
  }
  // 5. Signed in, _updates still refuses a while (wizard-app-manager#1392): Finishing setup…, then loads.
  {
   const {ctx,pg,errors,box}=await boot(browser);await start(pg,true);
   box.phone=[200,SIGNED_IN];box.updates=[403,{error:'wrong origin'}];
   await pg.waitForFunction(()=>/Finishing setup…/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-group]')?.innerText||''),null,{timeout:10000});
   const g=await group(pg);assert.ok(!g.controls.includes('retry')&&!g.controls.includes('ts-signin'),g.controls.join());
   await shot(pg,'os-updates-tailscale-finishing.png');
   results.push({check:'5 finishing',text:g.text});
   box.updates=[200,PINNED];
   await pg.waitForFunction(()=>/WizardOS \(server\) 0\.3\.613/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-group]')?.innerText||''),null,{timeout:15000});
   results.push({check:'5 loaded after finishing',text:(await group(pg)).text});
   assert.deepEqual(box.posts,[]);assert.deepEqual(errors,[]);await ctx.close();
  }
  // 6. Desktop shell, signed out.
  {
   const {ctx,pg,errors}=await boot(browser,{shell:'desktop',w:1280,h:800});await start(pg,false);
   const g=await group(pg);
   assert.match(g.text,/This Wizard is signed out of Tailscale\./);assert.deepEqual(g.labels,['Sign in to Tailscale']);assert.deepEqual(g.links,[SIGNIN]);
   assert.deepEqual(errors,[]);results.push({check:'6 desktop signed out',text:g.text});await ctx.close();
  }
  console.log(JSON.stringify(results,null,1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
