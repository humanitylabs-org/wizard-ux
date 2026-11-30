'use strict';
// Try new features names who filed each switch (wizard-ux issue 2141): real phone (412 px) and desktop shells on a
// synthetic origin, For testers channel, every box write refused. Every wizard/* row reads "by <manifest filed_by>"
// (Miguel, James, Jan or Wizard team), never the wizard/ profile name for all of them; a switch without filed_by
// (miguel/*) keeps its author's profile name. QA_OUT saves screenshots, QA_WEB=<checkout>/web runs another build.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://feature-groups.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=false,ID='wizard/feature-groups',LOOK='wizard/skins-look-only';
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
   const by=await pg.evaluate(()=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);return [...box.querySelectorAll('[data-tweak-toggle]')].map(b=>[b.dataset.tweakToggle,b.querySelector('.tw-by')?.textContent.trim()||'']);});
   if(out){await pg.evaluate(()=>{const b=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);b?.scrollIntoView({block:'start'});});await pg.waitForTimeout(200);await pg.screenshot({path:path.join(out,`try-by-${v.shell}.png`)});}
   const want=([id])=>{const m=JSON.parse(fs.readFileSync(path.join(root,'tweaks',id,'manifest.json'),'utf8'));return m.filed_by?`by ${m.filed_by}`:id.startsWith('miguel/')?'by Miguel':'by James';};
   assert.ok(by.length>20,`${label}: Try new features lists the switches`);
   for(const row of by)assert.equal(row[1],want(row),`${label}: ${row[0]} names who filed it`);
   assert.ok(by.some(r=>r[0].startsWith('wizard/')&&r[1]!=='by James'),`${label}: not every wizard/ switch says by James`);
   report.push({case:label,by});assert.deepEqual(errors,[],`${label}: no page errors`);await ctx.close();
  }
 }finally{await browser.close();}
 console.log(JSON.stringify(report));
 console.log(`qa-try-features-by: ${report.length} cases passed`);
})().catch(e=>{console.error(e);process.exit(1);});
