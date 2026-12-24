'use strict';
// About & updates as compact rows (wizard-ux issue 3252, switch wizard/about-updates-rows). The real phone and desktop
// shells on a synthetic origin with a stand-in App Manager (../store-install/_updates and _app-updates) and app list.
// Checks, per case: System, Apps and About & help tabs; the WizardOS and Hermes rows; Details never sends anything; the
// buttons that must stay in sight; Installation, Schedule, Release channel and the failed-update choice; keyboard and
// touch; focus kept over a refresh; deep links and search open the right tab; nothing wider than the pane; and with the
// switch off the page as it was. QA_CASES=<names>  QA_OUT=<dir> saves shots.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://about-updates.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const SW='wizard/about-updates-rows',NAV='wizard/compact-settings',REPORT='wizard/update-bug-reports';
const NIGHT={from:1,to:5,zone:'UTC',zone_source:'owner',quiet_minutes:30,tonight:false,skip:null};
const HERMES={behind:true,can_update:false,running_version:'v0.23.3',move_to:{tag:'v0.23.6',commit:'a6d60eda2aa6ffff'}};
const BASE={mode:'auto',chosen:true,installed:'0.3.901',latest:'0.3.926',update_available:true,checked:true,installing:false,channel:'latest',night:NIGHT,hermes:HERMES};
const APPS={installed:[['notes','Notes',12,14],['calendar','Calendar',30,30],['wizard-ux','Wizard UX',901,926]].map(([id,name,v,l])=>({info:{id,name,urn:id+':wizardapps'},app:{version:v,status:'running'},metadata:{latestVersion:l}}))};
const AU={app_mode:'auto',holds:[],failed:{},last:{at:'2026-12-24T03:10:00Z',updated:[],rolled_back:[]},notes:{notes:{version:14,text:'Faster search.'}}};
const type=f=>({'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(f)]||'application/octet-stream';
const CASES=[
 {name:'desktop',shell:'desktop',w:1010,h:726,skin:'nebula',on:true,full:true},
 {name:'desktop-light',shell:'desktop',w:1010,h:726,skin:'obsidian-light',on:true},
 {name:'desktop-oldnav',shell:'desktop',w:1010,h:726,skin:'nebula',on:true,nav:false},
 {name:'narrow',shell:'desktop',w:680,h:800,skin:'obsidian-light',on:true,full:true},
 {name:'phone320',shell:'phone',w:320,h:640,skin:'obsidian-light',on:true,full:true},
 {name:'phone393',shell:'phone',w:393,h:852,skin:'nebula',on:true,full:true},
 {name:'phone412',shell:'phone',w:412,h:892,skin:'nebula',on:true,nav:false},
 {name:'off412',shell:'phone',w:412,h:892,skin:'nebula',on:false,nav:false},
 {name:'off',shell:'desktop',w:1010,h:726,skin:'nebula',on:false},
];
const only=(process.env.QA_CASES||CASES.map(c=>c.name).join(',')).split(',');
(async()=>{
 const browser=await chromium.launch({headless:true}),report=[];let now=null;
 try{for(const v of CASES.filter(c=>only.includes(c.name))){
  const phone=v.shell==='phone',label=v.name;
  const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:2,serviceWorkers:'block'});
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  const mix={...(v.on?{[SW]:true}:{}),...(v.nav===false?{}:{[NAV]:true})};
  await ctx.addInitScript(({shell,mix,skin})=>{if(window!==window.top)return;for(const[k,val]of Object.entries({'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wux.desk.homeOpen':'true','wos.skin':skin,'wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})}))localStorage.setItem(k,val);},{shell:v.shell,mix,skin:v.skin});
  const box={up:{...BASE},down:false},posts=[],errors=[];
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
   if(u.origin!==origin)return r.abort();
   if(p.endsWith('/store-install/_updates')){
    if(box.down)return r.fulfill({status:503,json:{error:'restarting'}});
    if(m==='POST'){const b=JSON.parse(q.postData()||'{}');posts.push(b);
     if(b.mode)box.up={...box.up,mode:b.mode};if(b.channel)box.up={...box.up,channel:b.channel};
     if(b.action==='tonight')box.up={...box.up,night:{...NIGHT,tonight:true}};if(b.action==='skip')box.up={...box.up,night:{...NIGHT,skip:b.version}};
     if(b.action==='apply'){box.up={...box.up,installing:true};return r.fulfill({json:{started:true}});}
     if(b.action==='hermes_update')return r.fulfill({json:{started:true}});}
    return r.fulfill({json:box.up});}
   if(p.endsWith('/store-install/_app-updates')){if(m==='POST'){posts.push({apps:JSON.parse(q.postData()||'{}')});return r.fulfill({json:{started:true}});}return r.fulfill({json:AU});}
   if(p.endsWith('/store-data/api/apps/installed'))return r.fulfill({json:APPS});
   if(p.startsWith(prefix)&&['GET','HEAD'].includes(m)){const f=path.join(root,decodeURIComponent(p.slice(prefix.length))||'index.html');if(f.startsWith(root)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({body:fs.readFileSync(f),contentType:type(f)});}
   if(!['GET','HEAD'].includes(m))return r.fulfill({status:405,json:{error:'refused by test'}});
   if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
   if(p.startsWith('/wizard/v1/skins'))return r.fulfill({json:{skins:[],active:null}});
   if(p.startsWith('/wizard/v1/my-skin'))return r.fulfill(u.searchParams.get('format')==='json'?{json:{exists:false}}:{contentType:'text/css',body:''});
   if(p.startsWith('/wizard/v1/pages/'))return r.fulfill({status:404,json:{error:'file_not_found'}});
   return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
  });
  const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
  await pg.goto(origin+prefix+(phone?'':'desktop.html'));
  await pg.waitForFunction(()=>window.WosSettings&&window.WosUpdates?.state&&(window.__wos||window.__wux));
  await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
  await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
  if(v.on)await pg.waitForFunction(sw=>(document.documentElement.dataset.tweaks||'').split(' ').includes(sw),SW,{timeout:15000});
  const open=async id=>{await pg.evaluate(id=>(window.__wos?.openSettings||window.__wux?.openSettings)(id),id);await pg.waitForTimeout(600);};
  await pg.waitForFunction(()=>{(window.__wos?.openSettings||window.__wux?.openSettings)('about');return [...document.querySelectorAll('.st-page')].some(e=>e.getClientRects().length);},null,{timeout:15000});
  await pg.waitForTimeout(900);
  const vis=sel=>pg.locator(sel+':visible').first();
  const tap=async sel=>{const el=vis(sel);await el.scrollIntoViewIfNeeded();if(phone)await el.tap();else await el.click();await pg.waitForTimeout(350);};
  const shot=async name=>{if(out)await pg.screenshot({path:path.join(out,`${label}-${name}.png`)});};
  const set=async(up,down=false)=>{box.up={...BASE,...up};box.down=down;await pg.evaluate(()=>window.WosUpdates.load(true));await pg.waitForTimeout(300);};
  const text=()=>pg.evaluate(()=>[...document.querySelectorAll('.st-page')].find(e=>e.getClientRects().length)?.innerText||'');
  const fit=()=>pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(e=>e.getClientRects().length),s=p.closest('.st-root'),r=p.getBoundingClientRect();
   const over=[...p.querySelectorAll('*')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&b.right>r.right+1;}).map(e=>e.className||e.tagName);
   const cut=[...p.querySelectorAll('.osr *, .osk *, .sta-tabs button')].filter(e=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.className||e.tagName);
   const small=[...p.querySelectorAll('button, summary')].filter(e=>e.getClientRects().length).map(e=>[e.textContent.trim().slice(0,20),Math.round(e.getBoundingClientRect().height)]).filter(x=>x[1]<44);
   return {over,cut,small,scroll:[p.scrollHeight,p.clientHeight,s.scrollHeight,s.clientHeight]};});
  const r={case:label};now=r;
  await shot('system');
  if(!v.on){
   const t=await text();
   assert.equal(await pg.locator('[data-st-tab]:visible').count(),0,`${label}: no tabs`);
   assert.equal(await pg.locator('.osr').count(),0,`${label}: no rows`);
   assert.ok(await vis('.osu-card [data-osu="apply"]').count(),`${label}: the card keeps Update now`);
   for(const w of ['Update available: 0.3.926','WizardOS (server) 0.3.901','Hermes is behind the tested version','Notes','Gestures & help','Tell the team about failed updates'])assert.ok(t.includes(w),`${label}: ${w}`);
  }else{
   const tabs=()=>pg.evaluate(()=>[...document.querySelectorAll('[data-st-tab]')].filter(e=>e.getClientRects().length).map(b=>b.textContent+(b.getAttribute('aria-selected')==='true'?'*':'')).join('|'));
   assert.equal(await tabs(),'System*|Apps|About & help',`${label}: opens on System`);
   let t=await text();r.system=t.replace(/\n+/g,' / ');
   for(const w of ['WizardOS 0.3.926 installs tonight','0.3.901 installed','Hermes is behind the tested version','v0.23.3 installed','v0.23.6 tested','WizardOS updates','Installation','Automatic','Ask me','Off','Schedule','1–5 a.m. after 30 minutes of inactivity','Release channel','For testers','For everyone','Report failed updates to the team'])assert.ok(t.includes(w),`${label}: ${w} in ${t}`);
   for(const w of ['Update now','a6d60eda2aa6','Notes','Gestures'])assert.ok(!t.includes(w),`${label}: ${w} is not on the collapsed page`);
   const f=r.fit=await fit();assert.deepEqual(f.over,[],`${label}: nothing past the edge`);assert.deepEqual(f.cut,[],`${label}: nothing cut off`);
   if(phone)assert.deepEqual(f.small,[],`${label}: tap targets of 44 px`);
   if(v.w===1010&&v.nav!==false)assert.ok(f.scroll[0]<=f.scroll[1]+1,`${label}: System fits without scrolling ${f.scroll}`);
   // Details: opens in place, sends nothing, stays open and focused over a refresh.
   const before=posts.length;
   await tap('.osr[data-osr="os"] summary');t=await text();assert.ok(t.includes('Update now'),`${label}: Update now under Details`);
   await tap('.osr[data-osr="hermes"] summary');t=await text();assert.ok(t.includes('a6d60eda2aa6')&&t.includes('v0.23.6'),`${label}: exact build under Details`);
   await shot('details');
   await vis('.osr[data-osr="os"] summary').focus();
   await set({latest:'0.3.927'});
   const kept=await pg.evaluate(()=>({focus:document.activeElement?.closest('.osr')?.dataset.osr+':'+document.activeElement?.tagName,open:[...document.querySelectorAll('.osr details')].filter(e=>e.getClientRects().length).map(d=>d.open)}));
   assert.deepEqual(kept,{focus:'os:SUMMARY',open:[true,true]},`${label}: focus and open rows survive a refresh`);
   await pg.keyboard.press('Enter');await pg.waitForTimeout(200);
   assert.ok(!(await text()).includes('Update now'),`${label}: Enter folds the row`);
   assert.equal(posts.length,before,`${label}: opening and closing Details sent nothing`);
   assert.deepEqual((await fit()).over,[],`${label}: open rows stay inside`);
   if(v.full){
    // Every state keeps what needs a person, a failure or progress in sight, without opening Details.
    await tap('.osr[data-osr="hermes"] summary');
    const seen=async(name,up,want,no=[],down=false)=>{await set(up,down);const t=await text();await shot('state-'+name);for(const w of want)assert.ok(t.includes(w),`${label} ${name}: ${w} in ${t}`);for(const w of no)assert.ok(!t.includes(w),`${label} ${name}: no ${w}`);assert.deepEqual((await fit()).over,[],`${label} ${name}: inside`);};
    await seen('ask',{mode:'ask'},['WizardOS 0.3.926 is ready','Install now','Tonight','Skip','0.3.901 installed'],['installs tonight']);
    await seen('ask-tonight',{mode:'ask',night:{...NIGHT,tonight:true}},['WizardOS 0.3.926 installs tonight'],['Install now']);
    await seen('ask-skipped',{mode:'ask',night:{...NIGHT,skip:'0.3.926'}},['WizardOS 0.3.926 skipped','Install now'],['installs tonight']);
    await seen('off',{mode:'off'},['WizardOS 0.3.926 is available','Install now','Never checks or asks'],['installs tonight']);
    await seen('soon',{night:undefined,auto_installs:'soon'},['WizardOS 0.3.926 installs soon'],['Update now','1–5']);
    await seen('installing',{installing:true},['Updating WizardOS…','Takes 10–20 minutes'],['Update now']);
    await seen('draining',{installing:true,draining:true},['Updating WizardOS…','Waiting for your agent to finish what it is doing']);
    await seen('failed',{interrupted:true},['WizardOS update didn’t finish','Tries again tonight','Try again']);
    await seen('current',{update_available:false,latest:'0.3.901',hermes:null},['WizardOS is up to date','0.3.901 installed','Check for updates'],['Hermes']);
    await seen('unchecked',{update_available:false,checked:false,hermes:null},['Couldn’t check for updates','Check for updates']);
    await seen('hermes-update',{hermes:{...HERMES,can_update:true}},['Hermes is behind the tested version','Update'],['a6d60eda2aa6']);
    await seen('hermes-failed',{hermes:{...HERMES,can_update:true,receipt:{state:'rolled_back'}}},['The last update didn’t finish','Try again']);
    await seen('hermes-updating',{hermes:{...HERMES,updating:true}},['Updating Hermes…','your agent reconnects by itself']);
    await seen('unpinned',{unpinned:true,hermes:null},['Updated by hand','This Wizard isn’t on a release'],['Installation','Release channel']);
    await seen('no-channel',{channel:undefined},['Installation'],['Release channel']);
    await seen('unreachable',{},['Could not check server updates','Try again','0.3.901'],['Installation'],true);
    // Automatic, Ask me, Off and the channel send what they always sent.
    await set({});let n=posts.length;
    for(const m of ['ask','off','auto'])await tap(`[data-osu="${m}"]`);
    await tap('[data-osu="ch-stable"]');await tap('[data-osu="ch-latest"]');
    assert.deepEqual(posts.slice(n),[{mode:'ask'},{mode:'off'},{mode:'auto'},{channel:'stable'},{channel:'latest'}],`${label}: choices`);
    n=posts.length;await set({mode:'ask'});await tap('.osr [data-osu="tonight"]');assert.deepEqual(posts.slice(n),[{action:'tonight'}],`${label}: Tonight`);
    await set({mode:'ask'});n=posts.length;await tap('.osr [data-osu="skip"]');assert.deepEqual(posts.slice(n),[{action:'skip',version:'0.3.926'}],`${label}: Skip`);
    await set({});n=posts.length;await tap('.osr[data-osr="os"] summary');if(!(await vis('.osr[data-osr="os"] [data-osu="apply"]').count()))await tap('.osr[data-osr="os"] summary');
    await tap('.osr[data-osr="os"] [data-osu="apply"]');assert.deepEqual(posts.slice(n),[{action:'apply'}],`${label}: Update now`);await set({});
    // The failed-update choice: off until chosen, says what it sends, and is saved like before.
    const rep=`[data-tweak-toggle="${REPORT}"]`;assert.equal(await vis(rep).getAttribute('aria-checked'),'false',`${label}: reporting starts off`);
    await tap('.osk-about summary');assert.ok((await text()).includes('files a bug for the team'),`${label}: says what it sends`);
    await tap(rep);await pg.waitForTimeout(500);assert.equal(await vis(rep).getAttribute('aria-checked'),'true',`${label}: reporting on`);await tap(rep);await pg.waitForTimeout(500);
   }
   await tap('[data-st-tab="apps"]');t=await text();r.apps=t.replace(/\n+/g,' / ');
   for(const w of ['Notes','Version 12 · latest 14','Update ready','Update now','Hold','Calendar','Up to date','App updates'])assert.ok(t.includes(w),`${label}: Apps has ${w}`);
   assert.ok(!t.includes('Installation')&&!t.includes('Hermes is behind'),`${label}: only apps`);await shot('apps');assert.deepEqual((await fit()).over,[],`${label}: Apps inside`);
   await vis('[data-st-tab="apps"]').focus();await pg.keyboard.press('ArrowRight');await pg.waitForTimeout(300);
   assert.equal(await tabs(),'System|Apps|About & help*',`${label}: arrow keys move`);assert.equal(await pg.evaluate(()=>document.activeElement?.dataset.stTab),'help',`${label}: focus follows`);
   t=await text();r.help=t.replace(/\n+/g,' / ');assert.ok(t.includes('Gestures & help')&&t.includes('Technical details'),`${label}: About & help`);await shot('help');
   // Deep links.
   for(const[id,want]of [['updates','System*'],['failed-updates','System*'],['wizard','About & help*'],['about','System*']]){await open(id);assert.ok((await tabs()).includes(want),`${label}: ${id} opens ${want}`);}
   // Search: the tab that holds the words.
   const stacked=await pg.evaluate(()=>![...document.querySelectorAll('.st-index')].some(e=>e.getClientRects().length));
   if(stacked){await tap('[data-st-back]');}
   await pg.waitForTimeout(v.full?1500:10500); // a search reads the pages again once its words are 10 s old
   for(const[words,want]of [['gestures','About & help*'],['calendar','Apps*'],['inactivity','System*'],['a6d60','System*']]){
    await vis('[data-st-search]').fill(words);await pg.waitForTimeout(700);
    if(!(await pg.locator('[data-st-page="about"]:visible').count()))assert.fail(`${label}: search ${words} finds About`);
    await tap('[data-st-page="about"]');assert.ok((await tabs()).includes(want),`${label}: search ${words} → ${want}, got ${await tabs()}`);
    assert.ok(await pg.evaluate(()=>[...document.querySelectorAll('mark.st-hit-first')].some(e=>e.getClientRects().length)),`${label}: ${words} is marked in sight`);
    if(words==='calendar'){await tap('[data-st-tab="system"]');assert.ok((await tabs()).includes('System*'),`${label}: a tab can be picked while searching`);}
    if(stacked)await tap('[data-st-back]');
   }
   await vis('[data-st-search]').fill('');await pg.waitForTimeout(500);
   if(stacked)assert.ok(await pg.locator('[data-st-page="about"]:visible').count(),`${label}: Back shows the list`);
   if(!phone){await open('about');const close=vis('.st-close');if(await close.count()){await close.click();await pg.waitForTimeout(400);assert.equal(await pg.locator('.st-page:visible').count(),0,`${label}: Close closes`);}}
  }
  assert.deepEqual(errors,[],`${label}: no page errors`);report.push(r);await ctx.close();console.log('ok',label);
 }}catch(e){console.error(JSON.stringify(now,null,1));throw e;}finally{await browser.close();}
 if(out)fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,1));
 console.log(JSON.stringify(report.map(r=>({case:r.case,fit:r.fit?.scroll}))));
})().catch(e=>{console.error(e.message||e);process.exit(1);});
