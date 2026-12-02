'use strict';
// Typing in Settings search never blocks the page (humanitylabs-org/wizard-ux#2311). Real phone shell, 412 px wide, on a
// synthetic origin with every write refused and every Try new features switch on. Opens Settings, types "voice" one key
// at a time and times each keystroke's input handling inside the page; every letter must be in the box, the box must stay
// the same element (also while an IME composes) and the list must narrow. A Settings row whose html() throws and one that
// takes 40 ms are added on Voice & typing: typing never builds the slow one again. Then the same right after Settings
// opens, before its pages were read ahead: the slow row is built once at most, and the list still narrows. A third row
// asks for a repaint every time it is built: tapping the result still opens the page, and on a 1280 px desktop typing
// "dictat" (only Voice & typing has it) shows that page beside the list with every key answered.
// QA_OUT=<dir> saves screenshots (before.png / after.png). QA_WEB=<checkout>/web points at another build.
// QA_EXPECT=broken: exit 0 only when the build under test misses the budget (for a baseline run on main).
// QA_BUDGET_MS (default 16): the most one keystroke after the first may take.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://settings-search-speed.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const BUDGET=Number(process.env.QA_BUDGET_MS||16),WORD=process.env.QA_WORD||'voice',EXPECT=process.env.QA_EXPECT||'fixed';
const catalog=JSON.parse(fs.readFileSync(path.join(root,'tweaks/catalog.json'),'utf8'));
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
(async()=>{
 const browser=await chromium.launch({headless:true});const r={budget:BUDGET};
 try{
  const ctx=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const mix=Object.fromEntries(catalog.tweaks.map(id=>[id,true]));
  const errors=[],writes=[];
  const setup=async(ctx,shell)=>{
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   await ctx.addInitScript(({mix,shell})=>{if(window!==window.top)return;for(const[k,val]of Object.entries({'wos.shell':shell,'wux.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.onboarded':'1','wos.desktop-view.v1':'classic','wos.channel.v1':'latest','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})}))localStorage.setItem(k,val);},{mix,shell});
   // The made-up Settings rows on Voice & typing: one whose html() throws, one that takes 40 ms to build, and one that
   // asks for a repaint (ctx.render and a wos:prefs event) every time it is built.
   await ctx.addInitScript(()=>{window.__qaRows=()=>{
    window.WosSettings.register({id:'qa-throws',page:'voice',html(){throw new Error('qa: html() throws');},act(){return false;}});
    window.WosSettings.register({id:'qa-slow',page:'voice',html(){window.__qaSlow=(window.__qaSlow||0)+1;const t=Date.now();while(Date.now()-t<40);return '<p>qa slow voice row</p>';},act(){return false;}});
    window.WosSettings.register({id:'qa-asks',page:'voice',html(ctx){window.__qaAsks=(window.__qaAsks||0)+1;ctx.render?.();window.dispatchEvent(new Event('wos:prefs'));return '<p>qa row that asks for a repaint</p>';},act(){return false;}});
   };});
   await ctx.route('**/*',async q=>{
    const req=q.request(),u=new URL(req.url()),p=u.pathname;
    if(u.origin!==origin)return q.abort();
    if(!['GET','HEAD'].includes(req.method())){writes.push(req.method()+' '+p);return q.fulfill({status:405,json:{error:'refused by test'}});}
    if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return q.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
    if(p==='/wizard/v1/ui-preferences')return q.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
    if(p.endsWith('/v1/setup'))return q.fulfill({json:{first_run:false}});
    if(p.endsWith('/v1/apps'))return q.fulfill({json:{apps:[]}});
    return q.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
   });
  };
  await setup(ctx,'phone');
  const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
  await pg.goto(origin+prefix);
  await pg.waitForFunction(()=>window.WosSettings&&window.__wos&&window.WosExperience);
  await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
  await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
  await pg.waitForFunction(()=>(window.WosExperience.state?.tweaks||[]).filter(t=>t.on).length>20,null,{timeout:20000}).catch(()=>{});
  r.switchesOn=await pg.evaluate(()=>(window.WosExperience.state?.tweaks||[]).filter(t=>t.on).length);
  // A Settings feature that throws and one that takes 40 ms to build, on the Voice & typing page.
  await pg.evaluate(()=>{
   window.__qaRows();
  });
  await pg.evaluate(()=>window.__wos.openSettings());
  await pg.waitForFunction(()=>document.querySelector('[data-st-search]')&&document.querySelector('.st-index nav'),null,{timeout:15000});
  await pg.waitForTimeout(800);
  const cats=()=>pg.evaluate(()=>[...document.querySelectorAll('.st-index [data-st-page]')].map(b=>b.dataset.stPage));
  r.all=await cats();
  if(out)await pg.screenshot({path:path.join(out,'before.png')});
  // Time each keystroke as the page handles it: from keydown until the input event's handlers have all returned.
  await pg.evaluate(()=>{window.__qaKeys=[];window.__qaLong=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__qaLong.push(Math.round(e.duration));}).observe({type:'longtask'});}catch(_){}document.addEventListener('keydown',e=>{if(e.target.matches?.('[data-st-search]'))window.__qaT=performance.now();},true);
   window.addEventListener('input',e=>{if(e.target.matches?.('[data-st-search]'))window.__qaKeys.push({value:e.target.value,ms:+(performance.now()-window.__qaT).toFixed(1)});},false);});
  const box=pg.locator('[data-st-search]');await box.click();await pg.evaluate(()=>{window.__qaSlow=0;});await pg.evaluate(()=>{window.__qaBox=document.querySelector('[data-st-search]');});
  r.keys=[];r.tweaksOn=await pg.evaluate(()=>(window.WosExperience.state?.tweaks||[]).filter(t=>t.on).map(t=>t.id).length);
  for(const ch of WORD){const t=Date.now();await box.press(ch,{timeout:10000});r.keys.push({key:ch,wall:Date.now()-t});await pg.waitForTimeout(60);}
  await pg.waitForTimeout(400);
  r.timed=await pg.evaluate(()=>window.__qaKeys);r.slowBuilds=await pg.evaluate(()=>window.__qaSlow);r.longTasks=await pg.evaluate(()=>window.__qaLong.slice());
  r.value=await pg.evaluate(()=>document.querySelector('[data-st-search]')?.value);
  r.focused=await pg.evaluate(()=>!!document.activeElement?.matches?.('[data-st-search]'));
  r.sameBox=await pg.evaluate(()=>window.__qaBox===document.querySelector('[data-st-search]')&&window.__qaBox.isConnected);
  // A keyboard that composes whole words (Gboard): the list narrows while the word is still being composed, and the
  // box is never replaced under the composition.
  await box.fill('');await pg.waitForTimeout(200);
  const cdp2=await ctx.newCDPSession(pg);r.composed=[];
  for(let i=1;i<=WORD.length;i++){const t=Date.now();await cdp2.send('Input.imeSetComposition',{text:WORD.slice(0,i),selectionStart:i,selectionEnd:i});await pg.waitForTimeout(80);
   r.composed.push(await pg.evaluate(()=>({value:document.querySelector('[data-st-search]').value,same:window.__qaBox===document.querySelector('[data-st-search]'),cats:document.querySelectorAll('.st-index [data-st-page]').length})));r.composed.at(-1).wall=Date.now()-t;}
  await cdp2.send('Input.insertText',{text:WORD});await pg.waitForTimeout(200);
  r.composedEnd=await pg.evaluate(()=>({value:document.querySelector('[data-st-search]').value,same:window.__qaBox===document.querySelector('[data-st-search]'),focused:document.activeElement===window.__qaBox}));
  r.filtered=await cats();
  r.marked=await pg.locator('.st-index .st-category mark.st-hit').count();
  // Opening the result: the page with the rows that throw, crawl and ask for repaints opens and the page keeps answering.
  {const t=Date.now();let ok=true;try{await pg.locator('.st-index [data-st-page="voice"]').click({timeout:8000});}catch(_){ok=false;}
   r.opened={clicked:ok,ms:Date.now()-t,...await Promise.race([pg.evaluate(()=>({head:document.querySelector('.st-page-head h3')?.textContent,asks:window.__qaAsks})),new Promise(res=>setTimeout(()=>res({head:'NO ANSWER'}),8000))])};
   if(ok){await pg.locator('[data-st-back]').click({timeout:8000}).catch(()=>{});await pg.waitForTimeout(200);}}
  r.responsive=await pg.evaluate(()=>new Promise(res=>{const t=performance.now();requestAnimationFrame(()=>res(+(performance.now()-t).toFixed(1)));}));
  if(out)await pg.screenshot({path:path.join(out,'after.png')});
  r.worst=Math.max(...r.timed.slice(1).map(k=>k.ms));
  // Typing the moment Settings opens, before its pages were read ahead: no keystroke builds every page; the pages
  // that were not read yet join the results as their words come in.
  await pg.reload();
  await pg.waitForFunction(()=>window.WosSettings&&window.__wos&&window.WosExperience);
  await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
  await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
  await pg.waitForFunction(()=>(window.WosExperience.state?.tweaks||[]).filter(t=>t.on).length>20,null,{timeout:20000}).catch(()=>{});
  await pg.evaluate(()=>{
   window.__qaRows();
   window.__qaLong=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__qaLong.push(Math.round(e.duration));}).observe({type:'longtask'});}catch(_){}
   window.__qaSlow=0;window.__wos.openSettings();
   const box=document.querySelector('[data-st-search]');box.focus();
   for(const v of ['v','vo','voi','voic','voice']){box.value=v;box.dispatchEvent(new InputEvent('input',{bubbles:true,data:v.at(-1),inputType:'insertText'}));}
  });
  await pg.waitForFunction(()=>[...document.querySelectorAll('.st-index [data-st-page]')].some(b=>b.dataset.stPage==='voice')&&document.querySelectorAll('.st-index [data-st-page]').length<6,null,{timeout:10000}).catch(()=>{});
  r.early=await pg.evaluate(()=>({value:document.querySelector('[data-st-search]')?.value,cats:[...document.querySelectorAll('.st-index [data-st-page]')].map(b=>b.dataset.stPage),longTasks:window.__qaLong.slice(),slowBuilds:window.__qaSlow}));
  // Desktop, with the page beside the list: a word only Voice & typing has ("dictat"), typed one key at a time, shows
  // that page beside the list with the three made-up rows on it, and every key returns.
  {
   const dctx=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});await setup(dctx,'desktop');
   const dp=await dctx.newPage();dp.on('pageerror',e=>errors.push(e.message));
   await dp.goto(origin+prefix+'desktop.html');
   await dp.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux)&&window.WosExperience,null,{timeout:20000});
   await dp.addStyleTag({content:'#wosWelcome{display:none!important}'});
   await dp.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();window.__qaRows();});
   await dp.waitForFunction(()=>{(window.__wos?.openSettings||window.__wux?.openSettings)();return !!document.querySelector('.st-inner [data-st-search]');},null,{timeout:15000});
   await dp.waitForTimeout(800);
   const dbox=dp.locator('[data-st-search]');await dbox.click();
   r.desktop={keys:[]};
   for(const ch of 'dictat'){let ok=true;try{await dbox.press(ch,{timeout:8000});}catch(_){ok=false;}r.desktop.keys.push(ok);if(!ok)break;await dp.waitForTimeout(80);}
   await dp.waitForTimeout(400);
   Object.assign(r.desktop,await Promise.race([dp.evaluate(()=>({value:document.querySelector('[data-st-search]')?.value,head:document.querySelector('.st-page-head h3')?.textContent,cats:[...document.querySelectorAll('.st-index [data-st-page]')].map(b=>b.dataset.stPage)})),new Promise(res=>setTimeout(()=>res({value:'NO ANSWER'}),8000))]));
   if(out)await dp.screenshot({path:path.join(out,'desktop-dictat.png')}).catch(()=>{});
   await dctx.close().catch(()=>{});
  }
  r.errors=errors.filter(m=>!/qa: html\(\) throws/.test(m));r.writes=writes;
  console.log(JSON.stringify(r,null,1));
  const checks=()=>{
   assert.ok(r.switchesOn>=catalog.tweaks.length-5,`most switches are on (${r.switchesOn})`);
   assert.equal(r.value,WORD,'every letter is in the box');
   assert.ok(r.focused,'the box keeps focus');
   assert.ok(r.sameBox,'the box is never replaced while typing');
   assert.ok(r.composed.every(c=>c.same),'composing never replaces the box');
   assert.deepEqual(r.composed.map(c=>c.value),[...WORD].map((_,i)=>WORD.slice(0,i+1)),'each composed letter shows');
   assert.ok(r.composed.at(-1).cats<r.all.length,'the list narrows while a word is composed');
   assert.ok(r.composedEnd.value===WORD&&r.composedEnd.same&&r.composedEnd.focused,'the committed word stays, box focused '+JSON.stringify(r.composedEnd));
   assert.equal(r.timed.length,WORD.length,'each key fired one input');
   assert.deepEqual(r.timed.map(k=>k.value),[...WORD].map((_,i)=>WORD.slice(0,i+1)),'each letter appeared as typed');
   // Long tasks are reported, not asserted: on a shared, loaded machine they measure the machine. What a keystroke
   // runs is asserted instead: the slow Voice & typing row is never built again while typing.
   assert.equal(r.slowBuilds,0,'typing never builds the slow Settings row again');
   assert.ok(r.worst<BUDGET,`every keystroke after the first is under ${BUDGET} ms (worst ${r.worst} ms)`);
   assert.ok(r.filtered.length>0&&r.filtered.length<r.all.length,'the list narrows');
   assert.ok(r.filtered.includes('voice'),'Voice & typing is listed for "voice"');
   assert.ok(r.marked>0,'the words are marked in the list');
   assert.ok(r.opened.clicked&&/^Voice/.test(r.opened.head||''),'tapping Voice & typing opens it and the page keeps answering '+JSON.stringify(r.opened));
   assert.ok(r.desktop.keys.every(Boolean)&&r.desktop.value==='dictat'&&/^Voice/.test(r.desktop.head||''),'desktop: "dictat" shows Voice & typing beside the list and every key returns '+JSON.stringify(r.desktop));
   assert.equal(r.early.value,WORD,'typed right after opening: every letter is in the box');
   assert.ok(r.early.cats.includes('voice')&&r.early.cats.length<r.all.length,'typed right after opening: the list narrows to Voice & typing as pages are read '+JSON.stringify(r.early));
   assert.ok(r.early.slowBuilds<=1,'typed right after opening: the slow row is built once at most, not per keystroke '+JSON.stringify(r.early));
   assert.deepEqual(r.errors,[],'no page errors');
  };
  if(EXPECT==='broken'){let failed=false;try{checks();}catch(e){failed=true;console.log('baseline fails as expected: '+e.message);}assert.ok(failed,'QA_EXPECT=broken but every check passed');}
  else checks();
  console.log('ok');
 }catch(e){console.error(e.message);if(EXPECT==='broken'&&!/QA_EXPECT=broken but/.test(e.message))console.log('baseline fails as expected (it stops answering)');else process.exitCode=1;}
 finally{await browser.close();}
})();
