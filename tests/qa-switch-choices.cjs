'use strict';
// Pick one where switches clash (wizard-ux issue 2269, switch wizard/switch-choices, folded into wizard/feature-groups 2 Dec 2026, off by default), on the real phone
// shell (412 px) of a synthetic origin, For testers channel. The box's look.json (Agent Service Pages, GET/PUT, versioned)
// is faked here and holds today's clash: Chat tabs at the bottom (switched on at revision 5) and the AI chats pill bar
// (revision 9) both on. Every other write is refused.
// Switch on: after load only the pill bar is worn, the box copy is fixed once (bottom tabs off), Try new features shows
// the AI chats tabs row with the pill bar picked; picking Chat tabs at the bottom wears it, writes the pill bar off and
// draws the bottom menu; Neither wears none. QA_SWITCH=off: today's behaviour (both on in look.json and in the
// page's switches, no row; the AI chats list draws only the pill bar).
// QA_OUT saves screenshots. QA_WEB=<checkout>/web runs another build (the baseline).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://switch-choices-2269.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const ON=process.env.QA_SWITCH!=='off',ID='wizard/feature-groups',BOTTOM='wizard/phone-bottom-tabs',PILL='wizard/ai-chats-pill-bar',LOOKPATH='/wizard/v1/pages/wizard-look/look.json';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const ctx=await browser.newContext({viewport:{width:412,height:892},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  const tweaks={[BOTTOM]:{on:true,at:5},[PILL]:{on:true,at:9},...(ON?{[ID]:{on:true,at:3}}:{})};
  const box={text:JSON.stringify({version:1,skin:{id:'nebula',at:1},tweaks}),rev:1,puts:[]};
  const mix=Object.fromEntries(Object.keys(tweaks).map(k=>[k,true]));
  await ctx.addInitScript(({mix})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':'phone','wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix,machinesHomeMoved:true})};for(const[k,v]of Object.entries(ls))localStorage.setItem(k,v);},{mix});
  const writes=[];
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
   if(u.origin!==origin)return r.abort();
   if(p===LOOKPATH){
    if(m==='GET')return r.fulfill({json:{exists:true,text:box.text,version:'v'+box.rev}});
    if(m==='PUT'){const b=JSON.parse(q.postData()||'{}');if(b.version!=='v'+box.rev)return r.fulfill({status:409,json:{error:'stale_version',current:{exists:true,text:box.text,version:'v'+box.rev}}});
     box.text=b.text;box.rev++;box.puts.push(JSON.parse(b.text).tweaks);return r.fulfill({json:{version:'v'+box.rev,changed:true}});}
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
  const pg=await ctx.newPage();const errors=[];pg.on('pageerror',e=>errors.push(e.message));
  await pg.goto(origin+prefix);
  await pg.waitForFunction(()=>window.WosSettings&&window.__wos&&window.WosExperience);
  await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
  const worn=()=>pg.evaluate(()=>(document.documentElement.dataset.tweaks||'').split(' ').filter(Boolean));
  const boxOn=()=>Object.keys(JSON.parse(box.text).tweaks).filter(k=>JSON.parse(box.text).tweaks[k].on);
  await pg.waitForFunction(on=>(document.documentElement.dataset.tweaks||'').split(' ').includes(ID)===on,ON,{timeout:15000});
  await pg.waitForTimeout(2500);
  const r={switch:ON?'on':'off'};
  r.wornAfterLoad=(await worn()).filter(id=>[BOTTOM,PILL].includes(id));r.boxAfterLoad=boxOn().filter(id=>[BOTTOM,PILL].includes(id));r.putsAfterLoad=box.puts.length;
  if(ON){
   assert.deepEqual(r.wornAfterLoad,[PILL],'only the newest (the pill bar) is worn');
   assert.deepEqual(r.boxAfterLoad,[PILL],'the box copy keeps only the newest');
   assert.equal(r.putsAfterLoad,1,'fixed with one write (with the defaults seed main writes anyway)');
   // The Tracker (or an older client) switches Chat tabs at the bottom on while the pill bar is still on: this device
   // wears the newer one and writes the pill bar off itself (look sync settle, no other change pending).
   const doc=JSON.parse(box.text);doc.tweaks[BOTTOM]={on:true,at:1e12};doc.tweaks[PILL]={on:true,at:9};box.text=JSON.stringify(doc);box.rev++;
   const before=box.puts.length;await pg.waitForTimeout(3200);await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await pg.waitForFunction(id=>(document.documentElement.dataset.tweaks||'').split(' ').includes(id),BOTTOM,{timeout:15000});await pg.waitForTimeout(2000);
   r.wornAfterTracker=(await worn()).filter(id=>[BOTTOM,PILL].includes(id));r.boxAfterTracker=boxOn().filter(id=>[BOTTOM,PILL].includes(id));r.putsForTracker=box.puts.length-before;
   assert.deepEqual(r.wornAfterTracker,[BOTTOM],'the newest one is worn');assert.deepEqual(r.boxAfterTracker,[BOTTOM],'the clash is written off on the box');
   assert.equal(r.putsForTracker,1,'with one write');
   // Back to the starting point for the Settings steps (the pill bar picked).
   await pg.evaluate(()=>window.WosExperience.choose('ai-chats-tabs','wizard/ai-chats-pill-bar'));await pg.waitForTimeout(1800);
   r.putsAfterLoad=box.puts.length;
  }else{
   assert.deepEqual(r.wornAfterLoad.sort(),[BOTTOM,PILL].sort(),'switch off: both worn, as today');
   // (a box file without `defaults` gets them seeded once, as on main; the two switches stay as they are)
   assert.ok(box.puts.every(t=>t[BOTTOM]?.on&&t[PILL]?.on),'switch off: look.json keeps both on');
  }
  // The AI chats list as the phone draws it: open Chats.
  const listClass=async()=>{await pg.evaluate(()=>window.__wos.openSheet?.('inbox'));await pg.waitForTimeout(900);return pg.evaluate(()=>[...document.querySelectorAll('.ch-list')].filter(n=>n.getClientRects().length).map(n=>n.className)[0]||'');};
  r.listAfterLoad=await listClass();
  if(out)await pg.screenshot({path:path.join(out,`chats-${r.switch}-after-load.png`)});
  await pg.evaluate(()=>window.__wos.closeSheet?.());
  // Settings › Try new features.
  const openTry=async()=>{await pg.waitForFunction(()=>{window.__wos.openSettings();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
   await pg.locator('.st-index [data-st-page="try-features"]:visible').first().click();await pg.waitForTimeout(900);};
  await openTry();
  const row=()=>pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-try-choice="ai-chats-tabs"]')].find(n=>n.getClientRects().length);if(!g)return null;
   return [...g.querySelectorAll('[data-choice-pick]')].map(b=>({id:b.dataset.choicePick,name:b.querySelector('b').textContent,on:b.getAttribute('aria-checked')==='true',mark:b.lastElementChild.textContent}));});
  const shot=async name=>{if(!out)return;const g=pg.locator('[data-try-choice="ai-chats-tabs"]:visible > .st-row').first();if(await g.count()){await g.evaluate(n=>n.scrollIntoView({block:'center'}));await pg.waitForTimeout(300);}await pg.screenshot({path:path.join(out,name)});};
  r.row=await row();
  if(!ON){
   assert.equal(r.row,null,'switch off: no pick-one row');
   const sw=await pg.evaluate(ids=>ids.map(id=>[...document.querySelectorAll(`[data-tweak-toggle="${id}"]`)].find(n=>n.getClientRects().length)?.getAttribute('aria-checked')),[BOTTOM,PILL]);
   assert.deepEqual(sw,['true','true'],'switch off: both shown as on switches, as today');
   const t=pg.locator(`[data-tweak-toggle="${PILL}"]:visible`).first();await t.evaluate(n=>n.scrollIntoView({block:'center'}));await pg.waitForTimeout(300);
   if(out)await pg.screenshot({path:path.join(out,'try-features-off.png')});
  }else{
   assert.deepEqual(r.row.map(x=>x.name),['AI chats pill bar','Chat tabs at the bottom','Chats tabs at the top','Neither (the standard look)']);
   assert.deepEqual(r.row.filter(x=>x.on).map(x=>x.id),[PILL],'the row shows the winner');
   assert.equal(r.row.find(x=>x.on).mark,'●');
   assert.equal(await pg.locator(`[data-tweak-toggle="${BOTTOM}"]:visible, [data-tweak-toggle="${PILL}"]:visible`).count(),0,'members are not separate switches');
   await shot('try-features-on.png');
   // Pick Chat tabs at the bottom.
   await pg.locator(`[data-choice-pick="${BOTTOM}"]:visible`).first().click();
   await pg.waitForFunction(id=>(document.documentElement.dataset.tweaks||'').split(' ').includes(id),BOTTOM,{timeout:10000});
   await pg.waitForTimeout(1800);
   r.wornAfterPick=(await worn()).filter(id=>[BOTTOM,PILL,'wizard/top-tabs'].includes(id));r.boxAfterPick=boxOn().filter(id=>[BOTTOM,PILL,'wizard/top-tabs'].includes(id));r.putsAfterPick=box.puts.length;
   r.rowAfterPick=(await row()).filter(x=>x.on).map(x=>x.id);
   assert.deepEqual(r.wornAfterPick,[BOTTOM]);assert.deepEqual(r.boxAfterPick,[BOTTOM],'the other device sees the pick');
   assert.equal(r.putsAfterPick-r.putsAfterLoad,1,'one look.json write per pick');
   assert.deepEqual(r.rowAfterPick,[BOTTOM]);
   await shot('try-features-on-picked.png');
   await pg.evaluate(()=>window.__wos.closeSettings?.());await pg.keyboard.press('Escape');
   r.listAfterPick=await listClass();
   assert.match(r.listAfterPick,/ch-menu-bottom/,'the AI chats menu now sits at the bottom');assert.doesNotMatch(r.listAfterPick,/ch-pills/);
   if(out)await pg.screenshot({path:path.join(out,'chats-on-bottom-picked.png')});
   await pg.evaluate(()=>window.__wos.closeSheet?.());
   // Neither.
   await openTry();
   await pg.locator('[data-try-choice="ai-chats-tabs"]:visible [data-choice-pick=""]').first().click();
   await pg.waitForFunction(id=>!(document.documentElement.dataset.tweaks||'').split(' ').includes(id),BOTTOM,{timeout:10000});
   await pg.waitForTimeout(1800);
   r.wornAfterNeither=(await worn()).filter(id=>[BOTTOM,PILL,'wizard/top-tabs'].includes(id));r.boxAfterNeither=boxOn().filter(id=>[BOTTOM,PILL,'wizard/top-tabs'].includes(id));
   assert.deepEqual(r.wornAfterNeither,[]);assert.deepEqual(r.boxAfterNeither,[]);
   assert.deepEqual((await row()).filter(x=>x.on).map(x=>x.id),['']);
  }
  assert.deepEqual(writes.filter(w=>!w.endsWith('/thread-seen')),[],'no other write (refused anyway)');
  assert.deepEqual(errors,[],'no page errors');
  console.log(JSON.stringify(r,null,1));
  console.log('PASS qa-switch-choices',ON?'(switch on)':'(switch off)');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
