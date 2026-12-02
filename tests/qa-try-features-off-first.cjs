'use strict';
// Try new features: switches that are off sort to the top (wizard-ux issue 2287, switch wizard/off-first, off by
// default). Real phone (412 px) and desktop shells on a synthetic origin, For testers channel, every box write refused.
// Almost every switch is on and a few are off, as on Miguel's Wizard. Switch on: the off ones come first, then the on
// ones, A to Z inside each part (also inside every group when wizard/feature-groups is on, QA_GROUPS=on); flipping a
// row leaves every row where it is until the page is opened again (Back, then Try new features), which re-sorts.
// QA_SWITCH=off checks today's one A-to-Z list. QA_OUT saves screenshots. QA_WEB=<checkout>/web runs another build.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://off-first.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',GROUPS=process.env.QA_GROUPS==='on',ID='wizard/off-first',LOOK='wizard/skins-look-only';
const only=(process.env.QA_CASES||'phone,desktop').split(',');
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const catalog=JSON.parse(fs.readFileSync(path.join(root,'tweaks/catalog.json'),'utf8'));
// Left off on purpose: the ones that move Settings itself or the shell's frame (so this run stays on today's pages), plus
// three ordinary ones. Everything else in the catalog is on.
const LEFT_OFF=['wizard/settings-home','wizard/try-features-menu','wizard/home-widgets','wizard/desktop-dials','wizard/switch-choices','miguel/calm-offline','wizard/auto-tags','wizard/link-peek'];
const az=a=>[...a].sort((x,y)=>x.localeCompare(y));
(async()=>{
 const browser=await chromium.launch({headless:true});const report=[];
 try{
  for(const v of [{shell:'phone',w:412,h:892},{shell:'desktop',w:1366,h:860}].filter(v=>only.includes(v.shell))){
   const phone=v.shell==='phone',label=`${v.shell}${ON?'':' (switch off)'}${GROUPS?' in groups':''}`;
   const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   const mix={};for(const id of catalog.tweaks)if(!LEFT_OFF.includes(id))mix[id]=true;
   mix[LOOK]=true;if(GROUPS)mix['wizard/feature-groups']=true;else delete mix['wizard/feature-groups'];
   if(ON)mix[ID]=true;else delete mix[ID];
   await ctx.addInitScript(({shell,mix})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})};for(const[k,val]of Object.entries(ls))localStorage.setItem(k,val);},{shell:v.shell,mix});
   const appSw=[{kind:'app',id:'wizard-calendar:drag-events',name:'Drag events',app_name:'Calendar',on:true},{kind:'app',id:'wizard-calendar:week-numbers',name:'Week numbers',app_name:'Calendar',on:false}];
   const errors=[],writes=[];
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
    if(u.origin!==origin)return r.abort();
    if(p.endsWith('/store-install/_feature-switches'))return r.fulfill({json:{switches:appSw,apps:[{id:'wizard-calendar',name:'Calendar',ok:true}]}});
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
   await pg.waitForFunction(()=>(window.WosExperience.state.tweaks||[]).length>0,null,{timeout:15000});
   const openTry=async()=>{await pg.waitForFunction(()=>{const o=window.__wos?.openSettings||window.__wux?.openSettings;o();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
    await pg.locator('.st-index [data-st-page="try-features"]:visible').first().click();await pg.waitForTimeout(1200);};
   const read=()=>pg.evaluate(()=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);if(!box)return null;
    const row=b=>({id:b.dataset.tweakToggle||b.dataset.chatTweak,name:b.querySelector('b')?.textContent.trim(),on:b.getAttribute('aria-checked')==='true'});
    const groups=[...box.querySelectorAll('[data-try-area]')].map(g=>({title:g.querySelector('h5')?.textContent.trim(),rows:[...g.querySelectorAll('[data-tweak-toggle],[data-chat-tweak]')].map(row)}));
    return {groups,flat:[...box.querySelectorAll('[data-tweak-toggle],[data-chat-tweak]')].map(row)};});
   await openTry();
   const r={case:label};let seen=await read();
   assert.ok(seen&&seen.flat.length>10,`${label}: Try new features lists switches`);
   const lists=GROUPS?seen.groups.map(g=>({title:g.title,rows:g.rows})):[{title:'(one list)',rows:seen.flat}];
   assert.equal(lists.length>1,GROUPS,`${label}: groups only with wizard/feature-groups on`);
   r.total=seen.flat.length;r.offAt=seen.flat.map((x,i)=>x.on?null:`${i+1}. ${x.name}`).filter(Boolean);r.firstRows=seen.flat.slice(0,8).map(x=>`${x.on?'on ':'OFF'} ${x.name}`);
   for(const l of lists){const n=l.rows.map(x=>x.name);
    if(ON){const k=l.rows.findIndex(x=>x.on),offPart=k<0?l.rows:l.rows.slice(0,k),onPart=k<0?[]:l.rows.slice(k);
     assert.ok(onPart.every(x=>x.on),`${label}: ${l.title}: every off switch is above every on switch`);
     assert.deepEqual(offPart.map(x=>x.name),az(offPart.map(x=>x.name)),`${label}: ${l.title}: off part A to Z`);
     assert.deepEqual(onPart.map(x=>x.name),az(onPart.map(x=>x.name)),`${label}: ${l.title}: on part A to Z`);}
    else assert.deepEqual(n,az(n),`${label}: ${l.title}: today's A to Z`);}
   if(out){await pg.addStyleTag({content:'#toast{display:none!important}'});if(phone&&process.env.QA_SHOT_H)await pg.setViewportSize({width:v.w,height:+process.env.QA_SHOT_H});await pg.waitForTimeout(300);await pg.evaluate(()=>{const b=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);b?.scrollIntoView({block:'start'});});await pg.waitForTimeout(200);await pg.screenshot({path:path.join(out,`off-first-${v.shell}-${ON?'on':'off'}${GROUPS?'-groups':''}.png`)});if(phone&&process.env.QA_SHOT_H)await pg.setViewportSize({width:v.w,height:v.h});}
   if(ON){
    // Flip the first off row on: the row stays under the finger, nothing moves.
    const before=seen.flat.map(x=>x.id),target=seen.flat.find(x=>!x.on&&!x.id.includes(":")&&!LEFT_OFF.slice(0,5).includes(x.id));
    const btn=pg.locator(`[data-try-features] [data-tweak-toggle="${target.id}"]:visible`).first();
    const y0=(await btn.boundingBox()).y;await btn.click();
    await pg.waitForFunction(id=>[...document.querySelectorAll('[data-try-features] [data-tweak-toggle]')].some(b=>b.dataset.tweakToggle===id&&b.getClientRects().length&&b.getAttribute('aria-checked')==='true'),target.id,{timeout:8000});
    await pg.waitForTimeout(800);
    const after=await read();const y1=(await pg.locator(`[data-try-features] [data-tweak-toggle="${target.id}"]:visible`).first().boundingBox()).y;
    assert.deepEqual(after.flat.map(x=>x.id),before,`${label}: flipping ${target.name} on moves no row`);
    assert.ok(Math.abs(y1-y0)<2,`${label}: the flipped row stays under the finger (${y0} -> ${y1})`);
    r.flipped=target.name;r.rowMovedPx=Math.abs(y1-y0);
    // Leave the page and open it again: now it sorts with the new state.
    const back=pg.locator('[data-st-back]:visible').first();if(await back.count())await back.click();await pg.waitForTimeout(300);
    await openTry();const again=await read();
    const l2=GROUPS?again.groups.find(g=>g.rows.some(x=>x.id===target.id)).rows:again.flat,k=l2.findIndex(x=>x.on);
    assert.ok(l2.slice(k).every(x=>x.on),`${label}: after reopening every off switch is still above every on switch`);
    assert.ok(l2.findIndex(x=>x.id===target.id)>=k,`${label}: ${target.name} (now on) moved down into the on part after reopening`);
    r.reopenedFirst=again.flat.slice(0,6).map(x=>`${x.on?'on ':'OFF'} ${x.name}`);
   }
   assert.deepEqual(errors,[],`${label}: no page errors`);
   report.push(r);await ctx.close();
  }
 }finally{await browser.close();}
 console.log(JSON.stringify(report,null,1));
 console.log(`qa-try-features-off-first: ${report.length} cases passed (switch ${ON?'on':'off'}${GROUPS?', groups on':''})`);
})().catch(e=>{console.error(e);process.exit(1);});
