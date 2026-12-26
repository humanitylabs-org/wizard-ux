// An app the owner's agent built: its install link opens the Install sheet in both shells, Install posts the `build`
// selection and follows the job, and every other state shows its words (wizard-app-manager issue 997, wizard-ux 1777).
// Fixture-only reads; the only write it answers is the Store's own store-install POST.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const H='ab'.repeat(32),H2='cd'.repeat(32),OUT=process.env.QA_OUT||'';
const INFO={id:'galaxy-calc',agent:'hermes-agent',name:'Galaxy Calc',summary:'A plus/minus calculator, Star Wars style.',version:'0.2.0',sha256:H,check:'ok',installed:false};
const SCENES={
 new:INFO,
 update:{...INFO,installed:{sha256:H2,version:'0.1.0'}},
 current:{...INFO,installed:{sha256:H,version:'0.2.0'}},
 stale:{...INFO,sha256:H2},
 beside:{...INFO,other_install:true,copy:{id:'galaxy-calc-preview',name:'Galaxy Calc (your build)',installed:false}},
 running:{...INFO,other_install:true,copy:{id:'galaxy-calc-preview',name:'Galaxy Calc (your build)',installed:{sha256:H,version:'0.2.0'},preview:{session:'store',sha256:H,of:'galaxy-calc'}}},
 saved:{...INFO,other_install:true,copy:{id:'galaxy-calc-preview',name:'Galaxy Calc (your build)',installed:{sha256:H,version:'0.2.0'}}},
 failed:{...INFO,check:'failed',problems:['container asks for no host-level access: galaxy-calc: network_mode: host']},
};
(async()=>{const browser=await chromium.launch({headless:true});const results=[];
try {for(const shell of ['phone','desktop']){
 const ctx=await browser.newContext({viewport:{width:shell==='phone'?412:1280,height:shell==='phone'?892:820},isMobile:shell==='phone',hasTouch:shell==='phone',serviceWorkers:'block'});
 await ctx.addInitScript(s=>localStorage.setItem('wos.shell',s),shell);
 const errors=[],writes=[],posts=[];let scene='new',job=null,polls=0,old=false,saves=0;const installedNow=[];
 await ctx.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.pathname.endsWith('/store-install/_builds/galaxy-calc'))return old?r.fulfill({status:404,json:{error:'no install for that app'}}):r.fulfill({json:SCENES[scene]});
  if(u.pathname.endsWith('/store-install/_feature-switches'))return r.fulfill({json:old?{switches:[]}:{switches:[],install_agent_builds:true}});
  if(u.pathname.endsWith('/store-install/_previews/galaxy-calc-preview/save')&&req.method()==='POST'){saves++;scene='saved';return r.fulfill({json:{app:'galaxy-calc-preview',state:'saved'}});}
  if(u.pathname.endsWith('/store-install/galaxy-calc')){
   if(req.method()==='POST'){const b=JSON.parse(req.postData()||'{}');posts.push(b);polls=0;
    job={app:'galaxy-calc',state:'installing',started:Math.floor(Date.now()/1000),selection:{source:'build',repo:'local/galaxy-calc',commit:b.sha256.slice(0,40),operation:b.operation}};return r.fulfill({status:202,json:job});}
   if(!job)return r.fulfill({status:404,json:{error:'no install for that app'}});
   if(++polls>=1&&job.state==='installing'){job={...job,state:'installed',status:'running'};installedNow.push({id:'galaxy-calc',name:'Galaxy Calc',type:'view',repo:'local/galaxy-calc',commit:H.slice(0,40),source:'agent-build',state:'running'});}
   return r.fulfill({json:job});
  }
  if(!['GET','HEAD'].includes(req.method())){writes.push(req.method()+' '+u.pathname);return r.abort();}
  if(u.pathname.includes('/store-data/')){
   if(u.pathname.includes('/index/search'))return r.fulfill({json:{apps:[],sources:[],next_offset:null}});
   if(u.pathname.endsWith('/wizard/v1/installed-apps'))return r.fulfill({json:{complete:true,wam:installedNow,shell:[]}});
   return r.fulfill({json:{installed:[],architecture:'amd64',models:[]}});
  }
  if(u.pathname.startsWith('/wizard-os-home/')){
   const file=path.join(__dirname,'../web',u.pathname.slice('/wizard-os-home/'.length)||'index.html');
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({contentType:file.endsWith('.js')||file.endsWith('.mjs')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream',body:fs.readFileSync(file)});
  }
  if(u.pathname==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(u.pathname.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 const link=(sha=H)=>`/wizard-os-home/?view=install&build=galaxy-calc&sha256=${sha}`;
 await p.goto('https://shell.test/wizard-os-home/'+(shell==='desktop'?'desktop.html':''));
 await p.waitForFunction(()=>!!window.WizCore?.deeplink);
 const open=async(sha)=>{await p.evaluate(l=>window.WizCore.deeplink.route(location.origin+l),link(sha));
  await p.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>{try{return f.src.includes('/store/index.html')&&!!f.contentWindow.__store;}catch{return false;}}));
  return p.frames().find(f=>f.url().includes('/store/index.html'));};
 const shot=async name=>{if(OUT){await p.waitForTimeout(500);fs.mkdirSync(OUT,{recursive:true});await p.screenshot({path:path.join(OUT,`${shell}-${name}.png`)});}};
 const sheet=async(f,state)=>{await f.locator(`#sheet [data-build-sheet="${state}"]`).waitFor({timeout:15000});return f.locator('#sheet').innerText();};
 const back=async f=>{await f.locator('#sheet [data-back]').first().click();await f.locator('#discover').waitFor();};
 // 1. new: Install, progress, then the app is in Apps
 let f=await open();let t=await sheet(f,'new');
 assert.match(t,/Install Galaxy Calc\?/);assert.match(t,/Your agent built this app on your Wizard\. It runs here, and only you can open it\./);assert.match(t,/Star Wars style/);
 await shot('1-new');
 await f.locator('[data-build-install]').click();
 t=await sheet(f,'installing');assert.match(t,/Installing Galaxy Calc…/);assert.match(t,/This takes about a minute\./);
 assert.equal(await f.locator('[data-build-install]').count(),0,'no second Install while it runs');await shot('2-installing');
 await f.locator('#toast:not([hidden])').waitFor({timeout:20000});assert.match(await f.locator('#toast').innerText(),/Galaxy Calc is in your Apps/);
 assert.deepEqual(posts,[{source:'build',build:'galaxy-calc',sha256:H,operation:'install'}]);
 // 2. a second tap while a job runs: follows it, no Install button
 scene='update';job={...job,state:'installing'};polls=-3;f=await open();t=await sheet(f,'installing');
 assert.equal(posts.length,1,'the running job is followed, not posted again');
 await f.locator('#sheet [data-back]').click();await f.locator('#discover').waitFor();
 await p.waitForTimeout(12000);
 // 3. update
 f=await open();t=await sheet(f,'update');assert.match(t,/Update Galaxy Calc\?/);assert.match(t,/Your agent changed this app\. Your saved data stays\./);await shot('3-update');await back(f);
 // 4. already current
 scene='current';f=await open();t=await sheet(f,'current');assert.match(t,/Galaxy Calc is up to date/);assert.match(t,/This is the version you have\./);assert.equal(await f.locator('[data-build-open]').count(),1);await shot('4-current');await back(f);
 // 5. changed since the link
 scene='stale';f=await open();t=await sheet(f,'stale');assert.match(t,/This link is out of date/);assert.match(t,/Ask your agent for a new link\./);await shot('5-stale');await back(f);
 // 6. failed check: the App Manager's reason and Ask my agent (a draft in a new chat)
 scene='failed';f=await open();t=await sheet(f,'failed');assert.match(t,/Couldn’t install Galaxy Calc/);assert.match(t,/network_mode: host/);await shot('6-failed');
 await f.locator('[data-build-ask]').click();
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(t=>/you built didn't install on my Wizard/.test(t.value)),null,{timeout:10000});
 await shot('7-ask-draft');
 // 6b. the App Store's app of that id is installed (wizard-health#42): a preview next to it, then Save and Open
 scene='beside';job=null;f=await open();t=await sheet(f,'beside');assert.match(t,/Preview Galaxy Calc \(your build\)\?/);assert.match(t,/Your Galaxy Calc from the App Store stays as it is\./);await shot('6b-beside');
 const before=posts.length;polls=-1;await f.locator('[data-build-install]').click();await sheet(f,'installing');scene='running';
 t=await sheet(f,'preview');assert.match(t,/Galaxy Calc \(your build\) is running as a preview/);await shot('6c-preview');
 assert.deepEqual(posts.slice(before),[{source:'build',build:'galaxy-calc',sha256:H,operation:'preview',session:'store'}]);
 await f.locator('[data-build-save]').click();t=await sheet(f,'current');assert.equal(saves,1);assert.match(t,/Galaxy Calc \(your build\) is up to date/);await shot('6d-saved');await back(f);
 // 7. a short sha256 or an extra field: refused like any bad link
 f=await open('abc');await f.locator('.link-error').waitFor();assert.match(await f.locator('.link-error').innerText(),/unknown or repeated field/);await back(f);
 // 8. a Wizard whose App Manager can't do this yet
 old=true;scene='new';f=await open();t=await sheet(f,'unsupported');assert.match(t,/can’t install apps your agent builds yet/);assert.match(t,/It comes with a WizardOS update; nothing to do now\./);await shot('8-unsupported');await back(f);
 assert.ok(writes.every(w=>/^PUT \/wizard\/thread-seen$|ui-preferences|drafts/.test(w)),JSON.stringify(writes));
 assert.deepEqual(errors,[]);
 results.push({shell,posts:posts.length,ok:true});await ctx.close();
}} finally {await browser.close();}
console.log(JSON.stringify({passed:results.length,results}));})().catch(e=>{console.error(e);process.exit(1);});
