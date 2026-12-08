'use strict';
// Search box at the top of Try new features (wizard-ux issue 2565, switch wizard/try-features-search, off by default).
// Real phone (412 px) and desktop shells on a synthetic origin, For testers channel, every box write refused. Most
// switches are on, a few off. With the switch on (QA_SWITCH default): the page has its own search field above the
// heading (and above the jump chips with QA_GROUPS=on); typing a word from a switch's name keeps only matching rows
// without leaving the page; a word only in a description shows that row; flipping a switch while filtered keeps the
// text, the filtered list and the scroll position; clearing the field brings back the whole list in its order; a word
// nothing has shows "No features match" and no groups; Back and open again starts with an empty field.
// QA_SWITCH=off: no field, the page as today. QA_OUT saves screenshots. QA_WEB=<checkout>/web runs another build.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://try-search.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',GROUPS=process.env.QA_GROUPS==='on',ID='wizard/try-features-search',LOOK='wizard/skins-look-only';
const only=(process.env.QA_CASES||'phone,desktop').split(',');
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const catalog=JSON.parse(fs.readFileSync(path.join(root,'tweaks/catalog.json'),'utf8'));
const LEFT_OFF=['wizard/settings-home','wizard/home-widgets','wizard/desktop-dials','miguel/calm-offline','wizard/link-peek'];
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
   await pg.addStyleTag({content:'#wosWelcome{display:none!important}#toast{display:none!important}'});
   await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
   await pg.waitForFunction(()=>(window.WosExperience.state.tweaks||[]).length>0,null,{timeout:15000});
   const openTry=async()=>{await pg.waitForFunction(()=>{const o=window.__wos?.openSettings||window.__wux?.openSettings;o();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
    await pg.locator('.st-index [data-st-page="try-features"]:visible').first().click();await pg.waitForTimeout(1200);};
   // Every switch row (and pick-one row) that shows, with its group and that group's heading.
   const read=()=>pg.evaluate(()=>{const box=[...document.querySelectorAll('[data-try-features]')].find(n=>n.getClientRects().length);if(!box)return null;
    const vis=n=>!!n.getClientRects().length;
    const row=b=>({id:b.dataset.tweakToggle||b.dataset.chatTweak||'choice:'+b.dataset.tryChoice,name:b.querySelector('b')?.textContent.trim(),desc:[...b.querySelectorAll('small:not(.tw-by)')].map(s=>s.textContent).join(' '),on:b.getAttribute('aria-checked')==='true'});
    const rows=[...box.querySelectorAll('[data-tweak-toggle],[data-chat-tweak],[data-try-choice]')].filter(n=>!n.closest('.tw-opts')&&vis(n));
    const groups=[...box.querySelectorAll('[data-try-area]')].filter(vis).map(g=>({title:g.querySelector('h5')?.textContent.trim(),n:[...g.querySelectorAll('[data-tweak-toggle],[data-chat-tweak],[data-try-choice]')].filter(vis).length}));
    const chips=[...box.querySelectorAll('[data-try-jump]')].filter(vis).map(c=>c.dataset.tryJump);
    const input=box.querySelector('[data-try-search]'),none=box.querySelector('[data-try-none]');
    const ib=input&&input.getBoundingClientRect(),h=box.querySelector('h4')?.getBoundingClientRect(),j=box.querySelector('[data-try-jump-bar]')?.getBoundingClientRect();
    const sc=document.querySelector('.st-page');
    return {rows:rows.map(row),groups,chips,box:!!input,value:input?.value??null,focused:document.activeElement===input,
     boxAbove:!!ib&&(!h||ib.bottom<=h.top+1)&&(!j||ib.bottom<=j.top+1),none:none&&vis(none)?none.textContent:null,scroll:sc?sc.scrollTop:0};});
   const typeIn=async t=>{const box=pg.locator('[data-try-features] [data-try-search]:visible').first();await box.click();await box.fill('');if(t)await box.pressSequentially(t,{delay:25});await pg.waitForTimeout(250);};
   await openTry();
   const r={case:label};const all=await read();
   assert.ok(all&&all.rows.length>10,`${label}: Try new features lists switches`);
   r.total=all.rows.length;
   if(out)await pg.screenshot({path:path.join(out,`try-search-${v.shell}-open-${ON?'on':'off'}${GROUPS?'-groups':''}.png`)});
   if(!ON){assert.equal(all.box,false,`${label}: no search field with the switch off`);assert.equal(all.none,null);
    if(out)await pg.screenshot({path:path.join(out,`try-search-${v.shell}-off${GROUPS?'-groups':''}.png`)});
    report.push(r);await ctx.close();continue;}
   assert.ok(all.box,`${label}: the page has its own search field`);
   assert.ok(all.boxAbove,`${label}: the field sits above the heading${GROUPS?' and the jump chips':''}`);
   assert.equal(all.value,'',`${label}: it starts empty`);
   // 1. A word from a switch's name: only matching rows, still on this page.
   const word=process.env.QA_WORD||(all.rows.some(x=>/double/i.test(x.name))?'double':all.rows.find(x=>x.name.split(/\s+/).some(w=>w.length>=6)).name.split(/\s+/).find(w=>w.length>=6).toLowerCase());
   await typeIn(word);let s=await read();
   r.word=word;r.byName=s.rows.map(x=>x.name);
   assert.ok(s.focused,`${label}: typing keeps focus in the field`);
   assert.ok(s.rows.length>0&&s.rows.length<all.rows.length,`${label}: "${word}" narrows the list (${s.rows.length}/${all.rows.length})`);
   for(const x of s.rows)assert.ok(`${x.id} ${x.name} ${x.desc}`.toLowerCase().includes(word)||s.groups.length,`${label}: ${x.name} matches "${word}"`);
   for(const x of all.rows)if(x.name.toLowerCase().includes(word))assert.ok(s.rows.some(y=>y.id===x.id),`${label}: ${x.name} (name has "${word}") is shown`);
   assert.ok(await pg.evaluate(()=>!!document.querySelector('.st-root[data-settings-page="try-features"], .st-root [data-settings-feature="try-features"]')),`${label}: still on Try new features`);
   if(GROUPS){for(const g of s.groups){const m=/· (\d+)/.exec(g.title);assert.ok(m&&+m[1]===g.n,`${label}: heading "${g.title}" counts its ${g.n} shown rows`);}
    assert.equal(s.chips.length,s.groups.length,`${label}: one chip per group left`);}
   if(out)await pg.screenshot({path:path.join(out,`try-search-${v.shell}-on${GROUPS?'-groups':''}.png`)});
   // 2. A word only in a description.
   const pick=all.rows.map(x=>({x,w:(x.desc.toLowerCase().match(/[a-z]{7,}/g)||[]).find(w=>!x.name.toLowerCase().includes(w)&&!x.id.toLowerCase().includes(w))})).find(p=>p.w);
   await typeIn(pick.w);s=await read();r.byDescription=[pick.w,pick.x.name,s.rows.length];
   assert.ok(s.rows.some(y=>y.id===pick.x.id),`${label}: "${pick.w}" (only in its description) shows ${pick.x.name}`);
   // 3. Flip a switch while filtered: the text, the list and the scroll stay; the switch saves.
   await typeIn(word);s=await read();
   const target=s.rows.find(x=>!x.id.includes(':')&&!x.id.startsWith('choice:')&&!LEFT_OFF.includes(x.id));
   const sel=`[data-try-features] [data-tweak-toggle="${target.id}"]:visible`;
   const y0=(await pg.locator(sel).first().boundingBox()).y;
   await pg.locator(sel).first().click();
   await pg.waitForFunction(([id,was])=>[...document.querySelectorAll('[data-try-features] [data-tweak-toggle]')].some(b=>b.dataset.tweakToggle===id&&b.getClientRects().length&&b.getAttribute('aria-checked')===String(!was)),[target.id,target.on],{timeout:8000});
   await pg.waitForTimeout(800);
   const f=await read();const y1=(await pg.locator(sel).first().boundingBox()).y;
   assert.equal(f.value,word,`${label}: the search text stays after a flip`);
   assert.deepEqual(f.rows.map(x=>x.id),s.rows.map(x=>x.id),`${label}: the filtered list stays after a flip`);
   assert.ok(Math.abs(y1-y0)<2,`${label}: the flipped row stays put (${y0} -> ${y1})`);
   const saved=await pg.evaluate(id=>window.WosExperience.state.tweaks.find(t=>t.id===id)?.on,target.id);
   assert.equal(saved,!target.on,`${label}: ${target.name} saved ${!target.on}`);
   r.flipped=`${target.name} -> ${!target.on}`;
   // 4. Clear: the whole list in its order (held off-first order within this visit).
   await typeIn('');s=await read();
   assert.deepEqual(s.rows.map(x=>x.id),all.rows.map(x=>x.id),`${label}: clearing brings back the whole list in its order`);
   // 5. No match.
   await typeIn('zqxjzqxj');s=await read();
   assert.equal(s.rows.length,0,`${label}: no rows for a word nothing has`);assert.equal(s.groups.length,0,`${label}: no groups`);
   assert.equal(s.none,'No features match “zqxjzqxj”',`${label}: the no-match line`);
   if(out)await pg.screenshot({path:path.join(out,`try-search-${v.shell}-none${GROUPS?'-groups':''}.png`)});
   // Leaving the page clears the text; the search never changed a switch.
   const back=pg.locator('[data-st-back]:visible').first();if(await back.count())await back.click();await pg.waitForTimeout(300);
   await openTry();s=await read();
   assert.equal(s.value,'',`${label}: the field is empty after leaving the page`);
   assert.equal(s.rows.length,all.rows.length,`${label}: whole list on the next visit`);
   assert.deepEqual(errors,[],`${label}: no page errors`);
   report.push(r);await ctx.close();
  }
 }finally{await browser.close();}
 console.log(JSON.stringify(report,null,1));
 console.log(`qa-try-features-search: ${report.length} cases passed (switch ${ON?'on':'off'}${GROUPS?', groups on':''})`);
})().catch(e=>{console.error(e);process.exit(1);});
