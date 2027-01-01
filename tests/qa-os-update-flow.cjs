'use strict';
// WizardOS updates on a Mac (wizard-app-manager#696, wizard-ux#1282). Real desktop and phone shells on a synthetic
// origin; the App Manager's update status is stood in (by_host: a Mac's VM). No owner reads or writes.
//  1. Settings › About shows the "WizardOS update ready" card (screenshots per skin with QA_OUT=<dir>).
//  2. Desktop: while the Updating panel is open, Esc minimizes the panel and does nothing else (Settings, open behind
//     it, stays as it was); the next Esc does what Esc does without the panel (one press, one owner).
//  4. Esc on an update sheet closes only that sheet; a sheet left open when an update starts elsewhere closes.
//  5. While WizardOS updates, the card at the top of Settings, About & updates and Home say so with the pill's spinner
//     and step, never "Wizard update ready", though the update already replaced the interface (wizard-ux#3391).
//  3. An Update now the Mac never took stops holding sends on the device that tapped it after 16 minutes.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-update.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'',only=process.env.QA_ONLY||'';   // QA_ONLY=card|esc|stale|sheet|updating runs one checkif(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const base={mode:'ask',chosen:true,channel:'latest',installed:'0.3.242',latest:'0.3.243',stable:'0.3.240',update_available:true,unpinned:false,checked:true,
 installing:false,interrupted:false,failed:false,failure_reason:null,retry_target:null,superseded:null,by_host:true,host_pending:null,host_headsup:null,
 receipt:'pinned',host_update:null,quick:false,waits_for_work:true,impact:{impact:'service',interrupts:'os'},waiting_for:[],when_idle:null};
async function boot(browser,{shell,skin,status,w,h,flow,version}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,skin,flow})=>{if(window!==window.top)return;for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':skin}))localStorage.setItem(k,v);
  if(flow&&!sessionStorage.getItem('qa.flow')){sessionStorage.setItem('qa.flow','1');localStorage.setItem('wos.osu.flow.v1',JSON.stringify({target:flow.target,since:Date.now()-flow.ago}));}},{shell,skin,flow:flow||null});
 const errors=[],writes=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'){if(q.method()!=='GET'){writes.push(q.method()+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}const s=status();return s?r.fulfill({json:s}):r.fulfill({status:502,body:'away'});}
  if(version&&p===prefix+'ux-version.txt')return version()?r.fulfill({contentType:'text/plain',body:version()}):r.fulfill({status:502,body:'away'});
  if(!['GET','HEAD'].includes(q.method())){writes.push(q.method()+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  // Welcome stays closed: the model options can't be read (welcome.js aiReady null), like a Wizard that is set up.
  if(p==='/wizard/hermes/api/model/options')return r.fulfill({status:404,json:{error:'not in this test'}});
  if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&window.WosUpdateFlow&&(window.__wos||window.__wux));
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 return {ctx,pg,errors,writes};
}
const openSettings=pg=>pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)('updates'));
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{
  // 1. The Settings card, two skins, both shells.
  if(!only||only==='card')for(const skin of ['nebula','grove'])for(const v of [{shell:'desktop',w:1280,h:800},{shell:'phone',w:390,h:844}]){
   const {ctx,pg,errors}=await boot(browser,{...v,skin,status:()=>base});
   await openSettings(pg);
   const card=pg.locator('.osu-card:visible').first();await card.waitFor({state:'visible',timeout:15000});
   const text=(await card.innerText()).replace(/\s+/g,' ');
   assert.match(text,/WizardOS update ready/,`${skin} ${v.shell}: card title`);
   assert.match(text,/Update now/,`${skin} ${v.shell}: Update now`);
   if(out){await card.scrollIntoViewIfNeeded();await pg.screenshot({path:path.join(out,`settings-card-${skin}-${v.shell}.png`)});}
   assert.deepEqual(errors,[],`${skin} ${v.shell}: page errors`);
   results.push({check:'settings-card',skin,shell:v.shell,text});await ctx.close();
  }
  // 2. Desktop Esc on the Updating panel: minimizes it and nothing else. `shell` is what Back can change behind it
  // (Settings open, which page, the focused window). Control: the same desk with no panel, one Esc.
  // `esc` is the desktop's own record of which owner took each Esc (desktop.js log 'esc:<owner>').
  const shell=pg=>pg.evaluate(()=>{const e=document.querySelector('.st-root[data-settings-root]');const open=!!e&&!!(e.offsetWidth||e.offsetHeight)&&!e.closest('[hidden]');
   const a=document.activeElement;return {settings:open,focus:a?.dataset?.stPage?'page:'+a.dataset.stPage:a?.tagName||'',esc:(window.__wuxLog||[]).filter(x=>x.startsWith('esc:'))};});
  // Put the keyboard in Settings the way the owner does (a click on a plain part of it), so Esc there is Settings'
  // own Back (About & updates → the Settings list): the press a stray second owner would show up in.
  const focusSettings=async pg=>{const b=await pg.locator('.st-root[data-settings-root]').boundingBox();await pg.mouse.click(b.x+b.width-40,b.y+b.height-30);await pg.waitForTimeout(200);};
  const panelHidden=pg=>pg.evaluate(()=>document.getElementById('wosUpdating')?.hidden);
  if(!only||only==='esc')for(const skin of ['nebula','grove']){
   const ctl=await boot(browser,{shell:'desktop',skin,w:1280,h:800,status:()=>base});
   await openSettings(ctl.pg);await ctl.pg.locator('.osu-card:visible').first().waitFor({timeout:15000});await ctl.pg.waitForTimeout(1500);await focusSettings(ctl.pg);
   const ctlBefore=await shell(ctl.pg);await ctl.pg.keyboard.press('Escape');await ctl.pg.waitForTimeout(300);const ctlAfter=await shell(ctl.pg);await ctl.ctx.close();
   assert.deepEqual(ctlAfter.esc,['esc:settings-page'],`${skin}: control: Esc in Settings is Settings' Back ${JSON.stringify({ctlBefore,ctlAfter})}`);
   const at=Math.floor(Date.now()/1000);
   const {ctx,pg,errors,writes}=await boot(browser,{shell:'desktop',skin,w:1280,h:800,status:()=>({...base,host_update:{id:'u1',phase:'updating',target:'0.3.243',result:null,reason:null,at}})});
   await openSettings(pg);
   assert.equal(await pg.evaluate(()=>!!window.WosWelcome?.active),false,`${skin}: no Welcome over the shell`);
   await pg.waitForFunction(()=>document.getElementById('wosUpdating')?.hidden===false,null,{timeout:15000});await pg.waitForTimeout(300);await focusSettings(pg);
   assert.equal(await panelHidden(pg),false,`${skin}: the panel is still open`);
   const before=await shell(pg);
   assert.deepEqual({...before,focus:''},{...ctlBefore,focus:''},`${skin}: same desk as the control ${JSON.stringify({before,ctlBefore})}`);
   if(out)await pg.screenshot({path:path.join(out,`updating-panel-${skin}-desktop.png`)});
   await pg.keyboard.press('Escape');await pg.waitForTimeout(300);
   const after1={panelHidden:await panelHidden(pg),shell:await shell(pg)};
   assert.deepEqual(after1,{panelHidden:true,shell:{...before,esc:['esc:os-update']}},`${skin}: the first Esc minimizes the panel and changes nothing behind it ${JSON.stringify(after1)}`);
   if(out)await pg.screenshot({path:path.join(out,`updating-minimized-${skin}-desktop.png`)});
   await pg.keyboard.press('Escape');await pg.waitForTimeout(300);
   const after2={panelHidden:await panelHidden(pg),shell:await shell(pg)};
   assert.deepEqual(after2,{panelHidden:true,shell:{...ctlAfter,esc:['esc:os-update','esc:settings-page']}},`${skin}: the next Esc does what Esc does without the panel ${JSON.stringify({after2,ctlAfter})}`);
   assert.deepEqual(errors,[],`${skin}: page errors`);assert.deepEqual(writes.filter(w=>w.includes('_updates')),[],`${skin}: no update request`);
   results.push({check:'esc-minimizes-only-the-panel',skin,before,after1,after2,control:{ctlBefore,ctlAfter}});await ctx.close();
  }
  // 3. A tapped Update now the Mac never took (the App Manager stops reporting it after 15 minutes): the device that
  // tapped stops showing Updating and stops holding sends. Control: tapped a minute ago, still waiting for the Mac.
  if(!only||only==='stale')for(const [ago,paused] of [[20*60e3,false],[60e3,true]]){
   const {ctx,pg,errors}=await boot(browser,{shell:'phone',skin:'nebula',w:390,h:844,status:()=>base,flow:{target:'0.3.243',ago}});
   await pg.waitForFunction(()=>window.WosUpdates?.state,null,{timeout:15000});await pg.waitForTimeout(2500);
   const m=await pg.evaluate(()=>({paused:window.WosUpdateFlow.paused,panel:!!document.getElementById('wosUpdating'),flow:localStorage.getItem('wos.osu.flow.v1')!==null}));
   assert.deepEqual(m,{paused,panel:paused,flow:paused},`tapped ${ago/60e3} min ago: ${JSON.stringify(m)}`);
   assert.deepEqual(errors,[],'page errors');
   results.push({check:'stale-request',minutesAgo:ago/60e3,...m});await ctx.close();
  }
  // 4. Desktop: Esc on an open update sheet (the Update now confirm) closes that sheet only, sends nothing; and a
  // sheet left open when an update starts elsewhere (Automatic, another device) closes as the Updating panel shows.
  if(!only||only==='sheet')for(const skin of ['nebula']){
   let st={...base};
   const {ctx,pg,errors,writes}=await boot(browser,{shell:'desktop',skin,w:1280,h:800,status:()=>st});
   await pg.waitForFunction(()=>window.WosUpdates?.state?.by_host===true,null,{timeout:15000});
   await pg.evaluate(()=>window.WosUpdateFlow.confirm());
   await pg.waitForFunction(()=>window.WosUpdateFlow.sheetOpen===true,null,{timeout:5000});
   await pg.keyboard.press('Escape');await pg.waitForTimeout(300);
   const esc=await pg.evaluate(()=>({sheet:window.WosUpdateFlow.sheetOpen,dialogs:document.querySelectorAll('dialog[open]').length,esc:(window.__wuxLog||[]).filter(x=>x.startsWith('esc:'))}));
   assert.deepEqual(esc,{sheet:false,dialogs:0,esc:['esc:os-update-sheet']},`Esc closes the update sheet ${JSON.stringify(esc)}`);
   await pg.evaluate(()=>window.WosUpdateFlow.confirm());
   await pg.waitForFunction(()=>window.WosUpdateFlow.sheetOpen===true,null,{timeout:5000});
   st={...base,host_update:{id:'u2',phase:'stopping',target:'0.3.243',result:null,reason:null,at:Math.floor(Date.now()/1000)}};
   await pg.evaluate(()=>window.WosUpdates.load(true));
   await pg.waitForFunction(()=>document.getElementById('wosUpdating')?.hidden===false,null,{timeout:15000});
   const stale=await pg.evaluate(()=>({sheet:window.WosUpdateFlow.sheetOpen,dialogs:document.querySelectorAll('dialog[open]').length}));
   assert.deepEqual(stale,{sheet:false,dialogs:0},`a stale sheet closes when the update starts ${JSON.stringify(stale)}`);
   assert.deepEqual(writes.filter(w=>w.includes('_updates')),[],'no update request');assert.deepEqual(errors,[],'page errors');
   results.push({check:'sheets',skin,esc,stale});await ctx.close();
  }
  // 5. A whole update, as each device sees it. `away`: nothing answers while WizardOS restarts.
  const up=phase=>({host_update:{id:'u5',phase,target:'0.3.243',result:null,reason:null,at:Math.floor(Date.now()/1000)}});
  const linux={...base,by_host:false,mode:'auto',host_update:undefined,host_pending:undefined};
  const MAC_STEPS=[['pending',{host_pending:{target:'0.3.243'}},'Backing up'],['stopping',up('stopping'),'Backing up'],['away',null,'Restarting'],['updating',up('updating'),'Installing'],['verifying',up('verifying'),'Verifying'],['restoring',up('restoring'),'']];
  const BOX_STEPS=[['draining',{installing:true,draining:true},'Waiting for your agent'],['installing',{installing:true},'Takes 10–20 minutes'],['away',null,'Takes 10–20 minutes'],['back',{installing:true},'Takes 10–20 minutes']];
  if(!only||only==='updating')for(const box of ['mac','linux'])for(const v of [{shell:'desktop',w:1280,h:800},{shell:'phone',w:412,h:915}]){
   const at0=box==='mac'?base:linux;let st=at0,ver='a'.repeat(40);
   const {ctx,pg,errors,writes}=await boot(browser,{...v,skin:'nebula',status:()=>st,version:()=>ver});const name=`${box} ${v.shell}`;
   await pg.waitForFunction(()=>window.WosUpdates?.state);await pg.evaluate(()=>window.WizWebUpdate.check(true));
   const list=()=>pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)());
   const look=()=>pg.evaluate(()=>{const vis=e=>!!e&&!!e.getClientRects().length,card=[...document.querySelectorAll('.osu-card')].find(vis),row=[...document.querySelectorAll('[data-osr="os"]')].find(vis);
    const ring=e=>{const i=e?.querySelector('.osu-ring');if(!vis(i))return null;const c=getComputedStyle(i);return {w:i.getBoundingClientRect().width,spin:c.animationName};};
    return {card:card?{state:card.dataset.osuCard,text:card.innerText.replace(/\s+/g,' '),ring:ring(card)}:null,row:row?{text:row.innerText.replace(/\s+/g,' '),ring:ring(row)}:null,
     reload:[...document.querySelectorAll('[data-osu="reload"],#dvWeb')].filter(vis).length,pop:[...document.querySelectorAll('.osu-pop')].filter(vis).length,pending:window.WizWebUpdate.pending};});
   const ready=async()=>{await pg.evaluate(async()=>{await window.WosUpdates.load(true);window.WosUpdateFlow.render();await window.WizWebUpdate.check(true);window.WosUpdates.popup();if(window.WosUpdateFlow.panelOpen)window.WosUpdateFlow.back();window.WosUpdateFlow.render();});await pg.waitForTimeout(250);};
   const home=await look();assert.equal(home.reload,0,`${name}: nothing waiting yet`);
   for(const [step,part,word] of box==='mac'?MAC_STEPS:BOX_STEPS){
    st=part&&{...at0,...part};ver=part?(step==='pending'||step==='stopping'||step==='draining'?'a':'b').repeat(40):'';
    await ready();const atHome=await look();
    await list();await pg.waitForTimeout(300);const c=await look();
    if(out)await pg.screenshot({path:path.join(out,`updating-${box}-${v.shell}-${step}.png`)});
    await openSettings(pg);await pg.waitForTimeout(300);const about=await look();
    if(out)await pg.screenshot({path:path.join(out,`updating-${box}-${v.shell}-${step}-about.png`)});
    const pill=await pg.evaluate(()=>document.querySelector('#dvOsu')?.innerText||'');
    results.push({check:'updating',name,step,home:atHome,card:c.card,row:about.row,pill});
    assert.deepEqual([atHome.reload,c.reload,about.reload,atHome.pop],[0,0,0,0],`${name} ${step}: no reload offer anywhere ${JSON.stringify(results.at(-1))}`);
    for(const [where,x] of [...(c.card?[['card',c.card]]:[]),['About row',about.row]]){
     assert.match(x?.text||'',step==='restoring'?/Putting WizardOS back.*The update didn’t finish/:/Updating WizardOS/,`${name} ${step}: ${where}`);
     assert.equal(x.ring?.spin,'osu-spin',`${name} ${step}: ${where} has the spinner`);assert.ok(x.ring.w>=12);
     if(where==='card'||box==='mac')assert.ok(x.text.includes(word),`${name} ${step}: ${where} says ${word}: ${x.text}`);
    }
    if(v.shell==='phone')assert.ok(c.card,`${name} ${step}: the card is on the list`);
    if(box==='mac'&&word)assert.ok(pill.includes(word),`${name} ${step}: the pill says the same: ${pill}`);
    await pg.evaluate(()=>{window.__wux?.closeSettings?.();window.__wos?.closeSettings?.();});
   }
   // Over, and this device keeps its page (the Mac put the old version back): the interface's own Update as before.
   st={...at0,installing:false,...(box==='mac'?{host_update:{id:'u5',phase:'done',target:'0.3.243',result:'failed',reason:'installer',at:Math.floor(Date.now()/1000)}}:{update_available:false,installed:'0.3.243'})};ver='b'.repeat(40);
   await ready();await list();await pg.waitForTimeout(300);const end=await look();results.push({check:'updating',name,step:'over',...end});
   assert.equal(end.pending,true,`${name}: the interface changed`);assert.ok(end.reload>0,`${name}: its Update is offered again ${JSON.stringify(end)}`);assert.equal(end.card?.ring||null,null);
   if(out)await pg.screenshot({path:path.join(out,`updating-${box}-${v.shell}-over.png`)});
   assert.deepEqual(errors,[],`${name}: page errors`);assert.deepEqual(writes.filter(w=>w.includes('_updates')),[],`${name}: no update request`);await ctx.close();
  }
  console.log(JSON.stringify({ok:true,results},null,1));
 }catch(e){console.error(JSON.stringify(results,null,1));console.error(e.message);process.exitCode=1;}
 finally{await browser.close();}
})();
