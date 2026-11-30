'use strict';
// Settings pages and Home cards (humanitylabs-org/wizard-ux#2174, switch wizard/settings-home). Real phone (412 px) and
// desktop (AI apps and Desks) shells on a synthetic box; every write is refused except the one owner file the pins live
// in (Pages/wizard-home/cards.json, a fake versioned Pages file API with 409s).
//   Switch off: Settings lists today's pages and Home has no cards (nothing changes).
//   Switch on: Settings lists exactly the new pages with those names, Resources and Unsent & recovered are gone, every
//   page has Pin to Home; Home shows exactly the pinned cards (AI and Storage at first) in order; Pin from a page adds a
//   card; hold and drag reorders it; a tap opens its page; a second device shows the same pins; unpinning all = blank.
// QA_OUT=<dir> saves screenshots. QA_WEB=<checkout>/web points at another build. QA_SWITCH=off runs only the off checks.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://settings-home.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const SW='wizard/settings-home',ONLY_OFF=process.env.QA_SWITCH==='off';
const OLD=['Appearance','Chats & app screens','Notifications','Voice & typing','Phones & devices','Privacy','Connections','Unsent & recovered','Resources','Schedules','About & updates'];
const NEW=['Appearance','Chats','Notifications','Voice','AI','Agents','Devices','Network','Storage','Backups','Security','Schedules','Updates'];  // Phone: the Android app only
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const now=()=>new Date().toISOString();
// One box for every device in a run: the pins file, versioned like the Agent Service Pages file API.
const box={text:null,version:0,puts:[]};
async function device(browser,v,on){
 const phone=v.shell==='phone';
 const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 const mix=on?{[SW]:true}:{};
 await ctx.addInitScript(({shell,mix,view})=>{if(window!==window.top)return;for(const[k,val]of Object.entries({'wos.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':view,'wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})}))localStorage.setItem(k,val);},{shell:v.shell,mix,view:v.view||'ai-apps'});
 const errors=[],writes=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p==='/wizard/v1/pages/wizard-home/cards.json'){
   const cur=box.text==null?null:String(box.version);
   if(q.method()==='PUT'){const b=JSON.parse(q.postData()||'{}');if((b.version??null)!==cur)return r.fulfill({status:409,json:{error:'version_conflict',current:{exists:box.text!=null,text:box.text,version:cur}}});box.text=b.text;box.version++;box.puts.push(JSON.parse(b.text).pins);return r.fulfill({json:{version:String(box.version)}});}
   return box.text==null?r.fulfill({status:404,json:{error:'file_not_found'}}):r.fulfill({json:{text:box.text,version:cur}});
  }
  if(!['GET','HEAD'].includes(q.method())){writes.push(q.method()+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  if(p==='/api/system/load')return r.fulfill({json:{cpuLoad:23,percentUsedMemory:41,percentUsed:57,memoryTotal:16,diskUsed:280,diskSize:490,netRxBps:183000,netTxBps:42000}});
  if(p==='/wizard/ai-usage')return r.fulfill({json:{fetchedAt:now(),providers:[{id:'claude:a',name:'Claude',status:'ok',fetchedAt:now(),limits:[{id:'weekly',label:'Weekly',remainingPercent:62}]},{id:'codex:b',name:'ChatGPT',status:'ok',fetchedAt:now(),limits:[{id:'weekly',label:'Weekly',remainingPercent:18}]}]}});
  if(p.endsWith('store-install/_backup-health'))return r.fulfill({json:{available:true,checks:[{key:'box-backup',label:'Backup',status:'ok',value:'Last backup 11h ago, checked, 4 kept',detail:''}]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux));
 await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
 await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
 if(on)await pg.waitForFunction(sw=>(document.documentElement.dataset.tweaks||'').split(' ').includes(sw),SW,{timeout:15000});
 await pg.waitForTimeout(2500);
 // The Desks view opens a Chats window at start: its Home is one key away (⌥`).
 if(v.view==='classic'){await pg.evaluate(()=>window.__wux?.goHome?.());await pg.waitForTimeout(600);}
 return {ctx,pg,errors,writes};
}
const cards=pg=>pg.evaluate(()=>[...document.querySelectorAll('[data-hc-host] [data-hc-card]')].filter(c=>c.getClientRects().length&&getComputedStyle(c).visibility!=='hidden').map(c=>c.dataset.hcCard));
const settings=async pg=>{await pg.evaluate(()=>{(window.__wos?.openSettings||window.__wux?.openSettings)();});await pg.waitForTimeout(700);};
const pageNames=pg=>pg.evaluate(()=>[...document.querySelectorAll('.st-index [data-st-page]')].filter(b=>b.getClientRects().length).map(b=>b.querySelector('b').textContent));
const openPage=async(pg,id)=>{await pg.evaluate(id=>{(window.__wos?.openSettings||window.__wux?.openSettings)(id);},id);await pg.waitForTimeout(500);};
const closeSettings=async(pg,phone,v)=>{if(phone){await pg.evaluate(()=>{for(let i=0;i<4;i++)window.__wos?.onBack?.();});}else{await pg.keyboard.press('Escape');await pg.keyboard.press('Escape');if(v?.view==='classic')await pg.evaluate(()=>window.__wux?.goHome?.());}await pg.waitForTimeout(600);};
const shot=(pg,name)=>out?pg.screenshot({path:path.join(out,name+'.png')}):null;
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{
  const variants=[{shell:'phone',w:412,h:860},{shell:'desktop',w:1440,h:900,view:'ai-apps'},{shell:'desktop',w:1440,h:900,view:'classic'}];
  for(const v of variants){
   const label=`${v.shell}${v.view?' '+v.view:''}`,phone=v.shell==='phone',r={variant:label};
   box.text=null;box.version=0;box.puts=[];
   // ---- switch off: nothing changes
   {const d=await device(browser,v,false);
    r.offHome=await cards(d.pg);assert.deepEqual(r.offHome,[],`${label} off: no cards on Home`);
    r.offHosts=await d.pg.evaluate(()=>document.querySelectorAll('[data-hc-host]').length);assert.equal(r.offHosts,0,`${label} off: no card host at all`);
    await shot(d.pg,`${label.replace(' ','-')}-off-home`);
    await settings(d.pg);r.offPages=await pageNames(d.pg);assert.deepEqual(r.offPages,OLD,`${label} off: today's Settings pages`);
    r.offPin=await d.pg.locator('[data-st-pin]').count();assert.equal(r.offPin,0,`${label} off: no Pin to Home`);
    await shot(d.pg,`${label.replace(' ','-')}-off-settings`);
    assert.deepEqual(d.errors,[],`${label} off: page errors`);await d.ctx.close();}
   if(ONLY_OFF){results.push(r);continue;}
   // ---- switch on
   const d=await device(browser,v,true),pg=d.pg;
   r.home=await cards(pg);assert.deepEqual(r.home,['ai','storage'],`${label}: AI and Storage pinned at first`);
   r.values=await pg.evaluate(()=>[...document.querySelectorAll('[data-hc-host] [data-hc-card]')].filter(c=>c.getClientRects().length).map(c=>c.querySelector('.hc-val').textContent));
   assert.deepEqual(r.values,['18% left','57% used'],`${label}: AI shows the account with the least left, Storage the disk`);
   if(!phone&&v.view==='ai-apps'){r.underBox=await pg.evaluate(()=>{const host=[...document.querySelectorAll('[data-hc-host]')].find(h=>h.getClientRects().length),box=host?.parentElement?.querySelector(':scope > .ch-compose');if(!host||!box)return null;const a=box.getBoundingClientRect(),b=host.getBoundingClientRect();return {box:[a.top,a.bottom],cards:[b.top,b.bottom],inView:b.bottom<=innerHeight+1};});assert.ok(r.underBox&&r.underBox.cards[0]>=r.underBox.box[1]-1&&r.underBox.inView,`${label}: cards right under the message box ${JSON.stringify(r.underBox)}`);}
   await shot(pg,`${label.replace(' ','-')}-on-home`);
   await settings(pg);r.pages=await pageNames(pg);
   assert.deepEqual(r.pages,NEW,`${label}: the new Settings pages, names and order`);
   assert.ok(!r.pages.includes('Resources')&&!r.pages.includes('Unsent & recovered'),`${label}: Resources and Unsent & recovered are not pages`);
   await shot(pg,`${label.replace(' ','-')}-on-settings`);
   // every page has Pin to Home at the top (Unpin where pinned)
   r.pins={};
   for(const id of await pg.evaluate(()=>[...document.querySelectorAll('.st-index [data-st-page]')].map(b=>b.dataset.stPage))){
    await openPage(pg,id);
    r.pins[id]=await pg.evaluate(id=>{const b=[...document.querySelectorAll(`.st-page-head [data-st-pin="${id}"]`)].find(x=>x.getClientRects().length);return b?b.textContent:null;},id);
    assert.equal(r.pins[id],['ai','storage'].includes(id)?'Unpin':'Pin to Home',`${label}: ${id} page head`);
   }
   // Pin Backups from its page: a third card, at the end
   await openPage(pg,'backups');await shot(pg,`${label.replace(' ','-')}-on-backups-page`);
   await pg.locator('.st-page-head [data-st-pin="backups"]').filter({visible:true}).click();await pg.waitForTimeout(900);
   r.afterPin=await pg.evaluate(()=>window.WosHomeCards.pins());assert.deepEqual(r.afterPin,['ai','storage','backups'],`${label}: pinned`);
   assert.equal(await pg.locator('.st-page-head [data-st-pin="backups"]').filter({visible:true}).textContent(),'Unpin',`${label}: the button says Unpin`);
   await closeSettings(pg,phone,v);
   r.home2=await cards(pg);assert.deepEqual(r.home2,['ai','storage','backups'],`${label}: Home shows the pinned cards in order`);
   assert.deepEqual(JSON.parse(box.text).pins,['ai','storage','backups'],`${label}: saved on the box`);
   // Hold and drag Backups onto AI: Backups first
   const box_=async id=>{const l=pg.locator(`[data-hc-host] [data-hc-card="${id}"]`).filter({visible:true});await l.first().waitFor();for(let i=0;i<5;i++){const b=await l.first().boundingBox();if(b)return b;await pg.waitForTimeout(100);}throw new Error('no box '+id);};
   const from=await box_('backups'),to=await box_('ai');
   await pg.mouse.move(from.x+from.width/2,from.y+from.height/2);await pg.mouse.down();await pg.waitForTimeout(650);
   r.picked=await pg.evaluate(()=>!!document.querySelector('[data-hc-host] .is-picked'));
   for(let i=1;i<=8;i++){await pg.mouse.move(from.x+from.width/2+(to.x+to.width*0.25-from.x-from.width/2)*i/8,from.y+from.height/2+(to.y+to.height/2-from.y-from.height/2)*i/8);await pg.waitForTimeout(30);}
   r.target=await pg.evaluate(()=>[...document.querySelectorAll('[data-hc-host] .is-target')].map(c=>c.dataset.hcCard));
   await shot(pg,`${label.replace(' ','-')}-on-dragging`);
   await pg.mouse.up();await pg.waitForTimeout(1200);
   r.dragged=await cards(pg);assert.deepEqual(r.dragged,['backups','ai','storage'],`${label}: hold and drag reorders ${JSON.stringify({picked:r.picked,target:r.target,from,to})}`);
   r.settings_open_after_drag=await pg.evaluate(()=>!!document.querySelector('.st-root .st-page:not([hidden])')?.getClientRects().length&&!!window.__wos?.sheet);
   assert.deepEqual(JSON.parse(box.text).pins,['backups','ai','storage'],`${label}: order saved on the box`);
   await shot(pg,`${label.replace(' ','-')}-on-reordered`);
   // Dropping the second card on the right half of the first leaves it second (never sent to the end).
   {const a=await box_('ai'),b=await box_('backups');
    await pg.mouse.move(a.x+a.width/2,a.y+a.height/2);await pg.mouse.down();await pg.waitForTimeout(650);
    for(let i=1;i<=8;i++){await pg.mouse.move(a.x+a.width/2+(b.x+b.width*0.8-a.x-a.width/2)*i/8,a.y+a.height/2+(b.y+b.height/2-a.y-a.height/2)*i/8);await pg.waitForTimeout(30);}
    await pg.mouse.up();await pg.waitForTimeout(1200);
    r.rightHalf=await cards(pg);assert.deepEqual(r.rightHalf,['backups','ai','storage'],`${label}: a drop just after itself keeps the order`);}
   // A tap opens its page
   await pg.locator('[data-hc-host] [data-hc-card="storage"] [data-hc-open]').filter({visible:true}).click();await pg.waitForTimeout(800);
   r.opened=await pg.evaluate(()=>[...document.querySelectorAll('.st-page-head h3')].filter(h=>h.getClientRects().length).map(h=>h.textContent));
   assert.ok(r.opened.includes('Storage'),`${label}: tapping Storage opens Storage ${JSON.stringify(r.opened)}`);
   await shot(pg,`${label.replace(' ','-')}-on-storage-page`);
   await closeSettings(pg,phone,v);
   // A second device: the same pins, same order
   {const d2=await device(browser,v,true);r.second=await cards(d2.pg);assert.deepEqual(r.second,['backups','ai','storage'],`${label}: pins follow the owner to another device`);
    // Unpin everything there: a blank Home on both
    for(const id of ['backups','ai','storage'])await d2.pg.evaluate(id=>window.WosHomeCards.toggle(id),id);
    await d2.pg.waitForTimeout(1500);r.secondBlank=await cards(d2.pg);assert.deepEqual(r.secondBlank,[],`${label}: unpinning all leaves Home blank`);
    await shot(d2.pg,`${label.replace(' ','-')}-on-blank`);
    assert.deepEqual(d2.errors,[],`${label} second device: page errors`);await d2.ctx.close();}
   await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));await pg.waitForTimeout(1500);
   r.firstAfter=await cards(pg);assert.deepEqual(r.firstAfter,[],`${label}: the first device follows (blank)`);
   assert.deepEqual(d.writes.filter(w=>/\/pages\/|home/.test(w)),[],`${label}: no other writes of the pins`);
   assert.deepEqual(d.errors,[],`${label}: page errors`);
   await d.ctx.close();
   results.push(r);
  }
  console.log(JSON.stringify(results,null,1));
  console.log('PASS settings pages and Home cards');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
