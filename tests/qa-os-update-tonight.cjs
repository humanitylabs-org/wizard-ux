'use strict';
// WizardOS updates overnight + Ask me's Install now / Tonight / Skip + Off (humanitylabs-org/wizard-os#1672).
// The real shell (phone 412 px, desktop 1440x900 and 900x800) on a synthetic origin; the App Manager is a fake answering
// like wam updates.status() on an Ask me, For testers box, or, with QA_WAM_URL=<url>, a server running the real wam
// code (GET and POST forwarded). Checks: Settings words for the three modes, the card's three answers, Tonight sends
// {"action":"tonight"} and the card then says "Installs tonight" with Install now and no Home prompt; Off says it never
// checks; Skip hides the Home prompt; the Home prompt shows the same three answers. QA_OUT=<dir> saves shots.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://os-update-tonight.test',prefix='/wizard-os-home/';
const wamUrl=process.env.QA_WAM_URL||'';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const NIGHT={from:1,to:5,zone:'America/New_York',zone_source:'owner',quiet_minutes:30,check_minutes:30,tonight:false,skip:null,asked_today:false,later:false};
const ASK={mode:'ask',chosen:true,channel:'latest',installed:'0.3.840',latest:'0.3.843',stable:'0.3.840',update_available:true,unpinned:false,checked:true,installing:false,interrupted:false,auto_installs:'tonight',night:NIGHT,prompt:{show:true,version:'0.3.843'}};
const CAP={auto:'Installs between 1 and 5 a.m. your time, once Wizard has been quiet for 30 minutes.',ask:'Nothing installs until you tap Install.',off:'Never checks or asks. Use Check for updates when you want one.'};
async function boot(browser,{shell='phone',w=412,h=915}={}){
 const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,serviceWorkers:'block',...(process.env.QA_TZ?{timezoneId:process.env.QA_TZ}:{})});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell})=>{
  if(window!==window.top)return;
  for(const[k,v]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic'}))localStorage.setItem(k,v);
 },{shell});
 const box={posts:[],status:{...ASK}};
 const errors=[];
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==origin)return r.abort();
  if(p===prefix+'store-install/_updates'&&wamUrl){   // the real App Manager code, not the fake
   if(q.method()!=='GET')box.posts.push(JSON.parse(q.postData()||'{}'));
   const res=await fetch(wamUrl,q.method()==='GET'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:q.postData()});return r.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  }
  if(p===prefix+'store-install/_updates'){
   if(q.method()==='GET')return r.fulfill({json:box.status});
   const body=JSON.parse(q.postData()||'{}');box.posts.push(body);
   const P=(show)=>({show,version:box.status.latest});
   if(body.mode)box.status={...box.status,mode:body.mode,prompt:P(body.mode==='ask'&&!box.status.night.tonight&&!box.status.night.asked_today)};
   if(body.action==='tonight')box.status={...box.status,night:{...box.status.night,tonight:true,asked_today:true,later:true},prompt:P(false)};
   if(body.action==='skip')box.status={...box.status,night:{...box.status.night,skip:body.version,asked_today:true,later:true},prompt:P(false)};
   return r.fulfill({json:box.status});
  }
  if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
  if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
  if(p==='/wizard/hermes/api/model/options')return r.fulfill({status:404,json:{error:'not in this test'}});
  if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
  if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
  if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
  if(p.includes('/store-data/api/apps/installed'))return r.fulfill({json:{installed:[]}});
  return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
 });
 const pg=await ctx.newPage();
 pg.on('pageerror',e=>errors.push('pageerror: '+e.message));
 return {ctx,pg,errors,box};
}
async function settings(pg,phone){
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&window.WosUpdates&&(window.__wos||window.__wux));
 await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
 await pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)('updates'));
 await pg.waitForFunction(()=>[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].some(n=>n.getClientRects().length&&n.querySelector('.osu-card')),null,{timeout:15000});
 await pg.waitForTimeout(900);
}
const group=pg=>pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-group]')].find(n=>n.getClientRects().length);if(!g)return null;
 const card=g.querySelector('.osu-card');
 const btns=[...card.querySelectorAll('button[data-osu]')].filter(b=>b.getClientRects().length);
 const rs=btns.map(b=>b.getBoundingClientRect()),cr=card.getBoundingClientRect();
 return {card:card.innerText.replace(/\s+/g,' ').trim(),hint:g.querySelector('[data-osu-auto] .st-hint')?.innerText||'',
  buttons:btns.map(b=>b.innerText.trim()),inside:rs.every(r=>r.left>=cr.left-0.5&&r.right<=cr.right+0.5),clipped:btns.some(b=>b.scrollWidth>b.clientWidth+1)};});
async function shot(pg,name){
 if(!out)return;
 await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const g=p?.querySelector('[data-osu-group]');if(p&&g)p.scrollTop+=g.getBoundingClientRect().top-p.getBoundingClientRect().top-70;});
 await pg.waitForTimeout(150);
 const box=await pg.evaluate(()=>{const p=[...document.querySelectorAll('.st-page')].find(n=>n.getClientRects().length);const r=p.getBoundingClientRect();return {x:r.x,y:r.y,width:Math.min(r.width,412),height:Math.min(r.height,innerHeight-r.y,640)};});
 await pg.screenshot({path:path.join(out,name),clip:box});
}
// QA_LAYOUTS=phone (comma list) for one pass against a real App Manager: its answers stick between layouts.
const LAYOUTS=[{name:'phone',shell:'phone',w:412,h:915},{name:'desktop-wide',shell:'desktop',w:1440,h:900},{name:'desktop-narrow',shell:'desktop',w:900,h:800}]
 .filter(L=>!process.env.QA_LAYOUTS||process.env.QA_LAYOUTS.split(',').includes(L.name));
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];
 try{
  for(const L of LAYOUTS){
   // Ask me: three answers in Settings; Tonight is saved and the card says so.
   const {ctx,pg,errors,box}=await boot(browser,L);await settings(pg,L.shell==='phone');
   const g=await group(pg);
   assert.deepEqual(g.buttons,['Install now','Tonight','Skip'],L.name+': '+JSON.stringify(g));
   assert.ok(g.inside&&!g.clipped,L.name+': buttons fit the card');
   assert.equal(g.hint,CAP.ask);
   assert.deepEqual(await pg.evaluate(()=>[...document.querySelectorAll('[data-settings-feature="updates"] [data-osu-auto] [role=radio]')].filter(b=>b.getClientRects().length).map(b=>b.innerText.trim())),['Automatic','Ask me','Off']);
   await shot(pg,`ask-${L.name}.png`);
   await pg.locator('[data-osu-group] .osu-card [data-osu="tonight"]:visible').first().click();
   await pg.waitForFunction(()=>/Installs tonight/.test(document.querySelector('[data-settings-feature="updates"] .osu-card')?.innerText||''),null,{timeout:10000});
   const t=await group(pg);
   assert.deepEqual(t.buttons,['Install now']);assert.match(t.card,/Installs tonight \(1–5 a\.m\. your time\)/);
   assert.deepEqual(box.posts.filter(b=>b.action),[{action:'tonight'}]);
   await shot(pg,`tonight-${L.name}.png`);
   // Automatic: the overnight words.
   await pg.locator('[data-osu-group] [data-osu="auto"]:visible').first().click();
   await pg.waitForFunction(()=>/Installs between/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-auto] .st-hint')?.innerText||''),null,{timeout:10000});
   const a=await group(pg);
   assert.equal(a.hint,CAP.auto);
   await shot(pg,`auto-${L.name}.png`);
   // Off: only in Settings; never checks or asks.
   await pg.locator('[data-osu-group] [data-osu="off"]:visible').first().click();
   await pg.waitForFunction(()=>/Never checks/.test(document.querySelector('[data-settings-feature="updates"] [data-osu-auto] .st-hint')?.innerText||''),null,{timeout:10000});
   const o=await group(pg);
   assert.equal(o.hint,CAP.off);assert.deepEqual(o.buttons,['Install now']);
   await shot(pg,`off-${L.name}.png`);
   assert.deepEqual(errors,[]);results.push({layout:L.name,ask:g,tonight:t.card,auto:a.hint,off:o.hint,posts:box.posts});await ctx.close();
  }
  // Home prompt (phone): the same three answers; Later hides it.
  if(!process.env.QA_LAYOUTS||process.env.QA_HOME){
   const {ctx,pg,errors,box}=await boot(browser);
   await pg.goto(origin+prefix);await pg.waitForFunction(()=>window.WosUpdates&&window.__wos);
   await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
   await pg.waitForFunction(()=>document.querySelector('.osu-pop')?.innerText.includes('Update available'),null,{timeout:15000});
   const pop=await pg.evaluate(()=>{const p=document.querySelector('.osu-pop'),r=p.getBoundingClientRect();return {text:p.innerText.replace(/\s+/g,' ').trim(),buttons:[...p.querySelectorAll('[data-osu]')].map(b=>b.innerText.trim()),inside:[...p.querySelectorAll('button')].every(b=>{const q=b.getBoundingClientRect();return q.left>=r.left-0.5&&q.right<=r.right+0.5&&q.bottom<=r.bottom+0.5;})};});
   assert.deepEqual(pop.buttons,['Install now','Tonight','Skip']);assert.ok(pop.inside,'pop-up buttons inside');
   if(out)await pg.screenshot({path:path.join(out,'home-prompt-phone.png')});
   await pg.locator('.osu-pop [data-osu="skip"]').click();
   await pg.waitForFunction(()=>!document.querySelector('.osu-pop'),null,{timeout:10000});
   assert.deepEqual(box.posts.filter(b=>b.action),[{action:'skip',version:'0.3.843'}]);
   assert.deepEqual(errors,[]);results.push({check:'Home prompt',pop,skip:'hidden'});await ctx.close();
  }
  console.log(JSON.stringify(results,null,1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
