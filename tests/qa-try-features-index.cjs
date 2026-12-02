'use strict';
// Try new features sections you can see and jump to (wizard-ux issue 2288, switch wizard/try-features-index, folded into wizard/feature-groups 2 Dec 2026, off by
// default). Real phone (390 px) and desktop (1280 px) shells on a synthetic origin, For testers channel, every box write
// refused. With wizard/feature-groups on and the switch on: each group heading is stronger than the row text, says its
// count (and "N off" when some are off), and stays pinned at the top while you scroll its section; one row of chips at
// the top, one per section in the same order, pinned too; a chip tap brings its section's heading to the top. Phone: the
// chip row is one line that scrolls sideways; desktop: it fits the 680 px column. QA_SWITCH=off: page as today (small
// headings, no chips). QA_GROUPS=off: no sections, nothing new. QA_OUT saves screenshots. QA_WEB=<checkout>/web runs
// another build (the baseline). QA_PHONE_W sets the phone width (390 by default).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://try-features-index.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',GROUPS=ON,ID='wizard/feature-groups',GID='wizard/feature-groups',LOOK='wizard/skins-look-only';
const only=(process.env.QA_CASES||'phone,desktop').split(',');
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const tag=`${ON?'on':'off'}${GROUPS?'':'-nogroups'}`;
(async()=>{
 const browser=await chromium.launch({headless:true});const report=[];
 try{
  for(const v of [{shell:'phone',w:Number(process.env.QA_PHONE_W)||390,h:844},{shell:'desktop',w:1280,h:800}].filter(v=>only.includes(v.shell))){
   const phone=v.shell==='phone',label=`${v.shell} (switch ${ON?'on':'off'}, groups ${GROUPS?'on':'off'})`;
   const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   const mix={[LOOK]:true,...(GROUPS?{[GID]:true}:{}),...(ON?{[ID]:true}:{})};
   await ctx.addInitScript(({shell,mix})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})};for(const[k,val]of Object.entries(ls))localStorage.setItem(k,val);},{shell:v.shell,mix});
   const appSw=[{kind:'app',id:'wizard-calendar:drag-events',name:'Drag events',app_name:'Calendar',on:false},{kind:'app',id:'wizard-calendar:week-numbers',name:'Week numbers',app_name:'Calendar',on:true}];
   const errors=[],writes=[];
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
    if(u.origin!==origin)return r.abort();
    if(p.endsWith('/store-install/_feature-switches')){if(m!=='GET')writes.push(m+' '+p);return r.fulfill({json:{switches:appSw,apps:[{id:'wizard-calendar',name:'Calendar',ok:true}]}});}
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
   await pg.waitForTimeout(1500);
   // Everything read from the visible Try new features block and its scroll container.
   const read=()=>pg.evaluate(()=>{
    const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);if(!box)return null;
    let sc=box.parentElement;while(sc&&!(/(auto|scroll)/.test(getComputedStyle(sc).overflowY)&&sc.scrollHeight>sc.clientHeight))sc=sc.parentElement;
    const R=n=>{const r=n.getBoundingClientRect();return {top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),height:Math.round(r.height)};};
    const nav=box.querySelector('[data-try-jump-bar]');
    const groups=[...box.querySelectorAll('[data-try-area]')].map(g=>{const h=g.querySelector('h5');const sw=[...g.querySelectorAll('[role=switch]')],ch=[...g.querySelectorAll('[data-try-choice]')];return {key:g.dataset.tryArea,heading:h?.textContent.trim(),title:h?.querySelector('span')?.textContent.trim()||h?.textContent.trim(),hSize:parseFloat(getComputedStyle(h).fontSize),hWeight:Number(getComputedStyle(h).fontWeight),hPos:getComputedStyle(h).position,h:R(h),rows:sw.length+ch.length,off:sw.filter(b=>b.getAttribute('aria-checked')!=='true').length+ch.filter(c=>c.querySelector('[data-choice-pick=""][aria-checked="true"]')).length,box:R(g)};});
    const rowB=box.querySelector('.st-row b');
    return {sc:sc?{top:Math.round(sc.getBoundingClientRect().top+sc.clientTop+parseFloat(getComputedStyle(sc).paddingTop)),scrollTop:sc.scrollTop,max:sc.scrollHeight-sc.clientHeight}:null,list:R(box.querySelector('.tw-list')),rowSize:rowB?parseFloat(getComputedStyle(rowB).fontSize):0,
     nav:nav?{...R(nav),scrollWidth:nav.firstElementChild.scrollWidth,clientWidth:nav.firstElementChild.clientWidth,ox:getComputedStyle(nav.firstElementChild).overflowX,pos:getComputedStyle(nav).position,chips:[...nav.querySelectorAll('[data-try-jump]')].map(c=>({key:c.dataset.tryJump,text:c.textContent.trim(),...R(c)}))}:null,groups};});
   const scrollTo=y=>pg.evaluate(y=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);let sc=box.parentElement;while(sc&&!(/(auto|scroll)/.test(getComputedStyle(sc).overflowY)&&sc.scrollHeight>sc.clientHeight))sc=sc.parentElement;sc.scrollTop=y;return sc.scrollTop;},y);
   // A smooth jump takes a while on a slow machine: wait until the page stops moving.
   const settle=async()=>{let last=-1,same=0;for(let i=0;i<40;i++){await pg.waitForTimeout(250);const st=await pg.evaluate(()=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);let sc=box.parentElement;while(sc&&!(/(auto|scroll)/.test(getComputedStyle(sc).overflowY)&&sc.scrollHeight>sc.clientHeight))sc=sc.parentElement;return sc.scrollTop;});if(st===last&&++same>=3)return;if(st!==last)same=0;last=st;}};
   const r={case:label};let seen=await read();
   assert.ok(seen&&seen.sc,`${label}: Try new features shows in a scrolling page`);
   if(out){await pg.evaluate(()=>{const b=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);b?.scrollIntoView({block:'start'});});await pg.waitForTimeout(300);await pg.screenshot({path:path.join(out,`index-${v.shell}-${tag}.png`)});}
   if(!GROUPS){
    assert.equal(seen.groups.length,0,`${label}: no sections with groups off`);assert.equal(seen.nav,null,`${label}: no chips with groups off`);
   }else if(!ON){
    assert.ok(seen.groups.length>=4,`${label}: groups show`);assert.equal(seen.nav,null,`${label}: no chips with the switch off`);
    for(const g of seen.groups){assert.equal(g.heading,g.title,`${label}: plain heading`);assert.equal(g.hPos,'static',`${label}: heading not pinned`);assert.ok(g.hSize<seen.rowSize,`${label}: today's heading is smaller than the row text`);}
    r.headingPx=seen.groups[0].hSize;r.rowPx=seen.rowSize;
   }else{
    // 1. Headings: stronger than the row text, with the count and how many are off.
    r.headings=seen.groups.map(g=>g.heading);r.headingPx=seen.groups[0].hSize;r.rowPx=seen.rowSize;
    for(const g of seen.groups){
     assert.ok(g.hSize>seen.rowSize&&g.hWeight>=700,`${label}: ${g.title} heading (${g.hSize}px/${g.hWeight}) is stronger than the rows (${seen.rowSize}px)`);
     const want=`${g.title} · ${g.rows}${g.off?` · ${g.off} off`:''}`;
     assert.equal(g.heading.replace(/\s+/g,' '),want,`${label}: ${g.title} heading says its count and how many are off`);
     assert.equal(g.hPos,'sticky',`${label}: ${g.title} heading is pinned`);
    }
    // 2. Chips: one per section, same order, one line.
    const nav=seen.nav;assert.ok(nav,`${label}: a chip row`);
    assert.deepEqual(nav.chips.map(c=>c.text),seen.groups.map(g=>g.title),`${label}: one chip per section, same order`);
    assert.ok(nav.top<seen.groups[0].h.top,`${label}: the chips sit above the sections`);
    assert.equal(new Set(nav.chips.map(c=>c.top)).size,1,`${label}: the chips are one row`);
    r.chipRow={width:nav.width,scrollWidth:nav.scrollWidth,clientWidth:nav.clientWidth,height:nav.height};
    if(phone){assert.ok(nav.scrollWidth>nav.clientWidth&&/auto|scroll/.test(nav.ox),`${label}: the chip row scrolls sideways (${nav.scrollWidth} in ${nav.clientWidth})`);
     assert.ok(nav.right<=v.w,`${label}: the chip row stays inside the screen`);
     // A sideways swipe on the chips moves them, not the page.
     const before=await pg.evaluate(()=>document.querySelector('[data-try-features] [data-try-jump-bar] .tw-jump-in').scrollLeft);
     await pg.evaluate(()=>{const n=[...document.querySelectorAll('[data-try-jump-bar] .tw-jump-in')].find(n=>n.getClientRects().length);n.scrollLeft=n.scrollWidth;});
     const after=await pg.evaluate(()=>[...document.querySelectorAll('[data-try-jump-bar] .tw-jump-in')].find(n=>n.getClientRects().length).scrollLeft);
     assert.ok(after>before,`${label}: the chip row scrolls to its last chip`);
     await pg.evaluate(()=>{[...document.querySelectorAll('[data-try-jump-bar] .tw-jump-in')].find(n=>n.getClientRects().length).scrollLeft=0;});
    }else{assert.ok(seen.list.width<=680,`${label}: the column is at most 680 px (${seen.list.width})`);assert.ok(nav.width<=seen.list.width&&nav.scrollWidth<=nav.clientWidth+1,`${label}: the chip row fits the column (${nav.scrollWidth} in ${nav.clientWidth})`);}
    // 1b. Pinned while scrolling through a section: scroll to the middle of the longest section.
    const g=[...seen.groups].sort((a,b)=>b.box.height-a.box.height)[0];
    await scrollTo(seen.sc.scrollTop+(g.box.top-seen.sc.top)+g.box.height/2);await pg.waitForTimeout(200);
    let mid=await read();const gm=mid.groups.find(x=>x.key===g.key);
    if(out){await pg.screenshot({path:path.join(out,`index-${v.shell}-${tag}-scrolled.png`)});}
    assert.ok(Math.abs(mid.nav.top-mid.sc.top)<=2,`${label}: the chips stay pinned at the top (${mid.nav.top} vs ${mid.sc.top})`);
    assert.ok(Math.abs(gm.h.top-mid.nav.bottom)<=2,`${label}: ${g.title}'s heading stays pinned under the chips mid-section (${gm.h.top} vs ${mid.nav.bottom})`);
    assert.ok(gm.box.top<gm.h.top-20,`${label}: the section really scrolled under its heading`);
    r.pinned={section:g.title,headingTop:gm.h.top,chipsBottom:mid.nav.bottom,scrollTop:mid.sc.scrollTop};
    // 2b. Every chip jumps to its section: its heading lands right under the chips (or the page is at its end).
    await scrollTo(0);await pg.waitForTimeout(200);r.jumps=[];const tweaksBefore=await pg.evaluate(()=>document.documentElement.dataset.tweaks);
    for(const c of seen.nav.chips){
     await pg.locator(`[data-try-features] [data-try-jump="${c.key}"]:visible`).first().click();
     await settle();
     const now=await read();const gh=now.groups.find(x=>x.key===c.key);
     const atEnd=now.sc.scrollTop>=now.sc.max-2;
     assert.ok(Math.abs(gh.box.top-now.nav.bottom)<=3||(atEnd&&gh.h.top>=now.nav.bottom-2&&gh.h.bottom<=v.h),`${label}: chip ${c.text} brings its section to the top (${gh.box.top} vs ${now.nav.bottom}${atEnd?', page end':''}, scrollTop ${now.sc.scrollTop} of ${now.sc.max})`);
     r.jumps.push(`${c.text}:${gh.box.top - now.nav.bottom}${atEnd?' (end)':''}`);
    }
    assert.equal(await pg.evaluate(()=>document.documentElement.dataset.tweaks),tweaksBefore,`${label}: a chip flips no switch`);assert.ok(!writes.some(w=>w.includes('_feature-switches')),`${label}: a chip flips no app switch`);
    if(out){await pg.locator(`[data-try-features] [data-try-jump="${seen.nav.chips[Math.min(3,seen.nav.chips.length-1)].key}"]:visible`).first().click();await settle();await pg.screenshot({path:path.join(out,`index-${v.shell}-${tag}-jumped.png`)});}
   }
   assert.deepEqual(errors,[],`${label}: no page errors`);
   report.push(r);
   await ctx.close();
  }
 }finally{await browser.close();}
 console.log(JSON.stringify(report,null,1));
 console.log(`qa-try-features-index: ${report.length} cases passed (switch ${ON?'on':'off'}, groups ${GROUPS?'on':'off'})`);
})().catch(e=>{console.error(e);process.exit(1);});
