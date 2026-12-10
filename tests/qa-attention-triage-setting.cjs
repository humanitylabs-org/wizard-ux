'use strict';
// Inbox: the 3 things that matter now as an owner setting (wizard-agent-service issue 771, wizard-ux issue 2195;
// James, 9 Dec 2026, umbrella wizard-ux issue 2665). Real phone (412 px) and desktop shells on a synthetic origin, on
// For testers and For everyone, every box write refused. Try new features no longer lists it; Settings › Chats & app
// screens shows it under Inbox, off by default, and one tap turns it on (the shell wears wizard/attention-triage) and
// off again, on both channels. Tell the team about failed updates (wizard-ux issue 2051, same decision) goes the same
// way to Settings › About & updates under Updates. Bottom app bar on desktop (wizard-ux issue 1692, same decision) goes
// to Settings › Appearance under Desktop, with Chats left, Apps right and Send and go; Short answer first to Chats › Replies;
// Private first setup to AI › Setup (umbrella wizard-ux issue 2665). QA_WEB=<main>/web QA_EXPECT=broken checks the baseline (no row on its page,
// locked on For everyone); QA_SETTINGS=<id,...> picks the settings. QA_OUT saves shots. Smart inbox: only what
// needs you (wizard-ux issue 2409, same decision) sits next to Inbox: the 3 things under Inbox.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://attention-setting.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const SETTINGS=[{id:'wizard/attention-triage',page:'chats',name:'Inbox: the 3 things that matter now',group:'Inbox'},{id:'wizard/smart-inbox',page:'chats',name:'Smart inbox: only what needs you',group:'Inbox'},{id:'wizard/update-bug-reports',page:'about',name:'Tell the team about failed updates',group:'Updates'},{id:'wizard/desktop-bottom-bar',page:'appearance',name:'Bottom app bar on desktop',group:'Desktop'},{id:'wizard/two-sidebars',page:'appearance',name:'Chats left, Apps right',group:'Desktop'},{id:'miguel/send-and-go',page:'appearance',name:'Send and go',group:'Desktop'},{id:'miguel/reply-summary',page:'chats',name:'Short answer first',group:'Replies'},{id:'wizard/private-first-setup',page:'ai',name:'Private first setup',group:'Setup'}].filter(x=>!process.env.QA_SETTINGS||process.env.QA_SETTINGS.split(',').includes(x.id));
const BROKEN=process.env.QA_EXPECT==='broken';
const only=(process.env.QA_CASES||'phone,desktop').split(',');
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
(async()=>{
 const browser=await chromium.launch({headless:true});const report=[];
 try{
  for(const v of [{shell:'phone',w:412,h:892},{shell:'desktop',w:1366,h:860}].filter(v=>only.includes(v.shell))){
   for(const channel of ['latest','stable']){
    const phone=v.shell==='phone',label=`${v.shell} ${channel==='latest'?'For testers':'For everyone'}`;
    const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
    await ctx.routeWebSocket('**/*',ws=>ws.close());
    await ctx.addInitScript(({shell,channel})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':shell,'wos.channel.v1':channel,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix:{}})};for(const[k,val]of Object.entries(ls))localStorage.setItem(k,val);},{shell:v.shell,channel});
    const errors=[],writes=[];
    await ctx.route('**/*',async r=>{
     const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
     if(u.origin!==origin)return r.abort();
     if(!['GET','HEAD'].includes(m)){writes.push(m+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}
     if(p.startsWith(prefix)&&!p.includes('/store-install/')){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});return r.fulfill({status:404,body:''});}
     if(p.startsWith('/wizard/v1/my-skin')){if(p.endsWith('/script'))return r.fulfill({status:404,body:''});if(u.searchParams.get('format')==='json')return r.fulfill({json:{exists:false}});return r.fulfill({contentType:'text/css',body:''});}
     if(p==='/wizard/v1/skins')return r.fulfill({json:{skins:[],active:null}});
     if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
     if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
     if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
     if(p.startsWith('/wizard/v1/pages/'))return r.fulfill({status:404,json:{error:'file_not_found'}});
     if(p.includes('/store-install/'))return r.fulfill({status:404,json:{error:'none'}});
     if(p==='/wizard/v1/attention')return r.fulfill({status:404,json:{error:'off'}});
     return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
    });
    const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
    await pg.goto(origin+prefix+(phone?'':'desktop.html'));
    await pg.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux)&&window.WosExperience);
    await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
    await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
    await pg.waitForFunction(()=>(window.WosExperience.state.tweaks||[]).length>0,null,{timeout:15000});
    await pg.waitForFunction(()=>{const o=window.__wos?.openSettings||window.__wux?.openSettings;o();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
    const openPage=async id=>{
     const back=pg.locator('.st-root .st-back:visible, .st-root [data-st-back]:visible').first();
     const btn=pg.locator(`.st-index [data-st-page="${id}"]:visible`).first();
     if(!(await btn.count())&&(await back.count()))await back.click();
     await pg.locator(`.st-index [data-st-page="${id}"]:visible`).first().click();
     await pg.waitForTimeout(600);
    };
    const pages=await pg.evaluate(()=>[...document.querySelectorAll('.st-index [data-st-page]')].map(b=>b.dataset.stPage));
    const rows=()=>pg.evaluate(()=>[...document.querySelectorAll('[data-tweak-toggle]')].filter(b=>b.getClientRects().length).map(b=>({id:b.dataset.tweakToggle,name:b.querySelector('b')?.textContent.trim(),on:b.getAttribute('aria-checked'),disabled:b.disabled,try:!!b.closest('[data-try-features]'),group:b.closest('[data-owner-settings]')?.querySelector('h4')?.textContent||''})));
    for(const {id:ID,page,name,group} of SETTINGS){
    const wearing=()=>pg.evaluate(c=>(document.documentElement.dataset.tweaks||'').split(' ').includes(c),ID);
    const r={case:label+' '+ID};
    if(pages.includes('try-features')){await openPage('try-features');r.inTryNewFeatures=(await rows()).some(x=>x.try&&x.id===ID);}else r.inTryNewFeatures=false;
    await openPage(page);
    const row=(await rows()).filter(x=>x.id===ID);
    r.settingsRow=row.map(x=>`${x.group} › ${x.name} (${x.on==='true'?'on':'off'})`);
    r.wornAtStart=await wearing();
    if(BROKEN){
     assert.equal(row.length,0,`${label}: main has no ${page} row for ${ID}`);
     if(channel==='stable')assert.equal(await pg.evaluate(c=>window.WosExperience.state.tweaks.find(t=>t.id===c)?.locked,ID),true,`${label}: main locks it on For everyone`);
    }else{
     assert.equal(r.inTryNewFeatures,false,`${label}: Try new features no longer lists it`);
     assert.equal(row.length,1,`${label}: ${page} has one row for ${ID}`);
     assert.equal(row[0].name,name);assert.equal(row[0].group,group);
     assert.equal(row[0].on,'false',`${label}: off by default`);assert.equal(r.wornAtStart,false);
     const el=pg.locator(`[data-owner-settings] [data-tweak-toggle="${ID}"]:visible`).first();
     await el.scrollIntoViewIfNeeded();
     if(out)await pg.screenshot({path:path.join(out,`${page}-${ID.split("/")[1]}-${v.shell}-${channel}-off.png`)});
     await el.click();
     await pg.waitForFunction(c=>(document.documentElement.dataset.tweaks||'').split(' ').includes(c),ID,{timeout:8000});
     await pg.waitForTimeout(400);
     assert.equal((await rows()).find(x=>x.id===ID)?.on,'true',`${label}: one tap turns it on`);
     if(out){await pg.locator(`[data-owner-settings] [data-tweak-toggle="${ID}"]:visible`).first().scrollIntoViewIfNeeded();await pg.screenshot({path:path.join(out,`${page}-${ID.split("/")[1]}-${v.shell}-${channel}-on.png`)});}
     await pg.locator(`[data-owner-settings] [data-tweak-toggle="${ID}"]:visible`).first().click();
     await pg.waitForFunction(c=>!(document.documentElement.dataset.tweaks||'').split(' ').includes(c),ID,{timeout:8000});
     r.flow='off → on (worn) → off';
    }
    report.push(r);
    }
    assert.deepEqual(errors,[],`${label}: page errors`);
    await ctx.close();
   }
  }
  console.log(JSON.stringify({ok:true,expect:BROKEN?'broken':'fixed',report},null,1));
 }catch(e){console.log(JSON.stringify({ok:false,error:e.message,report},null,1));process.exitCode=1;}
 finally{await browser.close();}
})();
