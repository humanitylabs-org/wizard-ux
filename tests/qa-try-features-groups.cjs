'use strict';
// Try new features grouped by where the owner notices them (wizard-ux issue 2073, switch wizard/feature-groups, off by
// default). Real phone (412 px) and desktop shells on a synthetic origin, For testers channel, every box write refused
// except the App Manager's switch flip (answered by the fake catalog below). Switch on: the page shows the groups
// Chats, Phone, Desktop, Settings, one group per app by its display name (app switches from the App Manager's catalog,
// store-install/_feature-switches), then Behind the scenes, each A to Z; every shell switch sits in the group its
// manifest's `area` names. QA_SWITCH=off checks today's flat A-to-Z list (no groups, no app switches). QA_OUT saves
// screenshots. QA_WEB=<checkout>/web runs another build (the baseline).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://feature-groups.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',ID='wizard/feature-groups',LOOK='wizard/skins-look-only';
const only=(process.env.QA_CASES||'phone,desktop').split(',');
const ORDER=['Chats','Phone','Desktop','Settings'];
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const catalog=JSON.parse(fs.readFileSync(path.join(root,'tweaks/catalog.json'),'utf8'));
const areaOf=id=>{try{return JSON.parse(fs.readFileSync(path.join(root,'tweaks',id,'manifest.json'),'utf8')).area||'';}catch(e){return '';}};
const AREA={chats:'Chats',phone:'Phone',desktop:'Desktop',settings:'Settings','behind-the-scenes':'Behind the scenes'};
(async()=>{
 const browser=await chromium.launch({headless:true});const report=[];
 try{
  for(const v of [{shell:'phone',w:412,h:892},{shell:'desktop',w:1366,h:860}].filter(v=>only.includes(v.shell))){
   const phone=v.shell==='phone',label=`${v.shell}${ON?'':' (switch off)'}`;
   const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   const mix={[LOOK]:true,...(ON?{[ID]:true}:{})};
   await ctx.addInitScript(({shell,mix})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})};for(const[k,val]of Object.entries(ls))localStorage.setItem(k,val);},{shell:v.shell,mix});
   // The App Manager's one switch catalog: two apps with switches (Calendar, Messenger), one switch already on.
   const appSw=[{kind:'app',id:'wizard-calendar:drag-events',name:'Drag events',description:'Move an event by dragging it',app_name:'Calendar',on:false},
    {kind:'app',id:'wizard-calendar:week-numbers',name:'Week numbers',app_name:'Calendar',on:true},
    {kind:'app',id:'messenger:line-photo-groups',name:'Photo groups',app_name:'Messenger',on:false}];
   const errors=[],writes=[],catalogReads=[];
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
    if(u.origin!==origin)return r.abort();
    if(p.endsWith('/store-install/_feature-switches')){
     catalogReads.push(m);
     if(m==='POST'){const b=JSON.parse(q.postData()||'{}');const s=appSw.find(x=>x.id===b.id);if(s)s.on=!!b.on;writes.push('POST _feature-switches '+b.id+' '+b.on);}
     return r.fulfill({json:{switches:appSw,apps:[{id:'wizard-calendar',name:'Calendar',ok:true},{id:'messenger',name:'Messenger',ok:true}]}});
    }
    if(!['GET','HEAD'].includes(m)){writes.push(m+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}
    if(p.startsWith(prefix)&&!p.includes('/store-install/')){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});return r.fulfill({status:404,body:''});}
    if(p.startsWith('/wizard/v1/my-skin')){if(p.endsWith('/script'))return r.fulfill({status:404,body:''});if(u.searchParams.get('format')==='json')return r.fulfill({json:{exists:false}});return r.fulfill({contentType:'text/css',body:''});}
    if(p==='/wizard/v1/skins')return r.fulfill({json:{skins:[],active:null}});
    if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
    if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
    if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
    if(p.startsWith('/wizard/v1/pages/'))return r.fulfill({status:404,json:{error:'file_not_found'}});
    if(p.includes('/store-install/'))return r.fulfill({status:404,json:{error:'none'}});
    return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
   });
   const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
   await pg.goto(origin+prefix+(phone?'':'desktop.html'));
   await pg.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux)&&window.WosExperience);
   await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
   await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
   await pg.waitForFunction(([id,on])=>(document.documentElement.dataset.tweaks||'').split(' ').includes(id)===on,[ID,ON],{timeout:15000});
   await pg.waitForFunction(()=>(window.WosExperience.state.tweaks||[]).length>0,null,{timeout:15000});
   await pg.waitForFunction(()=>{const o=window.__wos?.openSettings||window.__wux?.openSettings;o();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
   await pg.locator('.st-index [data-st-page="try-features"]:visible').first().click();
   await pg.waitForTimeout(1200);
   const read=()=>pg.evaluate(()=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);if(!box)return null;
    const groups=[...box.querySelectorAll('[data-try-area]')].map(g=>({area:g.dataset.tryArea,title:g.querySelector('h5')?.textContent.trim(),rows:[...g.querySelectorAll('[data-tweak-toggle],[data-chat-tweak]')].map(b=>({id:b.dataset.tweakToggle||b.dataset.chatTweak,name:b.querySelector('b')?.textContent.trim(),on:b.getAttribute('aria-checked')==='true'}))}));
    const flat=[...box.querySelectorAll('[data-tweak-toggle],[data-chat-tweak]')].map(b=>({id:b.dataset.tweakToggle||b.dataset.chatTweak,name:b.querySelector('b')?.textContent.trim()}));
    return {groups,flat};});
   const r={case:label};let seen=await read();
   assert.ok(seen&&seen.flat.length,`${label}: Try new features lists switches`);
   r.titles=seen.groups.map(g=>`${g.title} (${g.rows.length})`);r.flat=seen.flat.map(x=>x.name);
   const shellIds=seen.flat.filter(x=>!x.id.includes(':')).map(x=>x.id);
   if(!ON){
    assert.equal(seen.groups.length,0,`${label}: no groups with the switch off`);
    assert.ok(!seen.flat.some(x=>x.id.includes(':')),`${label}: no app switches with the switch off`);
    const names=seen.flat.map(x=>x.name);assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b)),`${label}: today's A to Z list`);
   }else{
    const titles=seen.groups.map(g=>g.title);
    const want=[...ORDER.filter(t=>titles.includes(t)),...['Calendar','Messenger'],...(titles.includes('Behind the scenes')?['Behind the scenes']:[])];
    assert.deepEqual(titles,want,`${label}: groups in order Chats, Phone, Desktop, Settings, apps by name, Behind the scenes`);
    for(const g of seen.groups){const n=g.rows.map(x=>x.name);assert.deepEqual(n,[...n].sort((a,b)=>a.localeCompare(b)),`${label}: ${g.title} is A to Z`);}
    for(const g of seen.groups.filter(g=>!['Calendar','Messenger'].includes(g.title)))for(const x of g.rows)assert.equal(g.title,AREA[areaOf(x.id)]||'Behind the scenes',`${label}: ${x.id} sits under its area`);
    const cal=seen.groups.find(g=>g.title==='Calendar');assert.deepEqual(cal.rows.map(x=>`${x.name}:${x.on}`),['Drag events:false','Week numbers:true'],`${label}: Calendar's switches with their live state`);
    assert.deepEqual(seen.groups.find(g=>g.title==='Messenger').rows.map(x=>x.id),['messenger:line-photo-groups']);
    // Every installed shell switch is still listed exactly once.
    assert.equal(new Set(shellIds).size,shellIds.length,`${label}: no switch twice`);
    // An app switch flips from here through the App Manager's POST, and the row shows the new state.
    const row=pg.locator('[data-try-features] [data-chat-tweak="wizard-calendar:drag-events"]:visible').first();
    await row.scrollIntoViewIfNeeded();await row.click();
    await pg.waitForFunction(()=>[...document.querySelectorAll('[data-try-features] [data-chat-tweak="wizard-calendar:drag-events"]')].some(b=>b.getClientRects().length&&b.getAttribute('aria-checked')==='true'),null,{timeout:5000});
    r.flip=writes.filter(w=>w.includes('_feature-switches'));
    assert.deepEqual(r.flip,['POST _feature-switches wizard-calendar:drag-events true'],`${label}: one flip through the App Manager`);
    // Another device (or the Tracker) flips an app switch: the open page follows within one 15 s read.
    appSw.find(x=>x.id==='messenger:line-photo-groups').on=true;
    const t0=Date.now();
    await pg.waitForFunction(()=>[...document.querySelectorAll('[data-try-features] [data-chat-tweak="messenger:line-photo-groups"]')].some(b=>b.getClientRects().length&&b.getAttribute('aria-checked')==='true'),null,{timeout:25000});
    r.followedInMs=Date.now()-t0;
    seen=await read();
   }
   const want=catalog.tweaks.filter(id=>{const s=JSON.parse(fs.readFileSync(path.join(root,'tweaks',id,'manifest.json'),'utf8')).shells;return !Array.isArray(s)||s.includes(v.shell);});
   r.shellSwitches=shellIds.length;
   r.catalogReads=catalogReads.length;
   if(out){await pg.evaluate(()=>{const b=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);b?.scrollIntoView({block:'start'});});await pg.waitForTimeout(200);await pg.screenshot({path:path.join(out,`try-groups-${v.shell}-${ON?'on':'off'}.png`)});}
   if(out&&ON){await pg.locator('[data-try-features] [data-try-area="app:wizard-calendar"]:visible').first().evaluate(n=>n.scrollIntoView({block:'center'}));await pg.waitForTimeout(200);await pg.screenshot({path:path.join(out,`try-groups-${v.shell}-on-apps.png`)});}
   assert.deepEqual(errors,[],`${label}: no page errors`);
   r.want=want.length;report.push(r);
   await ctx.close();
  }
 }finally{await browser.close();}
 console.log(JSON.stringify(report,null,1));
 console.log(`qa-try-features-groups: ${report.length} cases passed (switch ${ON?'on':'off'})`);
})().catch(e=>{console.error(e);process.exit(1);});
