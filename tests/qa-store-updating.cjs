// App Store while WizardOS updates itself (wizard-ux#2367): fixture-only browser proof. Nothing reaches a real
// Wizard: this tree's web/ is served from disk, every Store read is a fixture and every write is refused.
// Mid-update the box answers like James's did on 3 Dec 2026: the installed snapshot is incomplete (the shell list is
// unavailable while runtipi and the shell restart) and the App Manager's `_updates` says installing.
//   node tests/qa-store-updating.cjs                    candidate assertions + screenshots
// Also: an update that starts while the Store is open is noticed within its minute check.
//   QA_MODE=baseline QA_ROOT=<main tree> node tests/qa-store-updating.cjs   the same fixtures on main (before shots)
// Env: QA_ROOT=<tree> (default: this checkout), QA_OUTPUT=<dir> (default: <tmp>/store-updating-qa).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const ROOT=process.env.QA_ROOT || path.resolve(__dirname,'..'), OUT=process.env.QA_OUTPUT || path.join(os.tmpdir(),'store-updating-qa');
const BASELINE=process.env.QA_MODE==='baseline', origin='https://store-updating.test';
const C='a'.repeat(40);
const app=(id,name,summary)=>{const a={id,name,summary,repo:'example/'+id,version:'1.0.0',commit:C,source:'standard',source_name:'Standard',channel:'standard',type:'view',category:'app',tags:['tools'],publisher:'example',uses:[],provides:[id]};return {...a,releases:[{...a}]};};
const catalog=[app('ledger','Ledger','Review transactions.'),app('notes','Notes','Write things down.'),app('cards','Cards','Your profile card.')];
const UPDATING_WORDS='Your Wizard is updating. Back in a minute.';
(async()=>{
 fs.mkdirSync(OUT,{recursive:true});
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']}); const results=[];
 try { for(const vp of [{width:412,height:915,touch:true},{width:1280,height:800,touch:false}]) {
  const tag=`${BASELINE?'before':'after'}-${vp.width}`;
  const context=await browser.newContext({viewport:{width:vp.width,height:vp.height},hasTouch:vp.touch,isMobile:vp.touch,serviceWorkers:'block'});
  // phase: updating (installer running, shell list unavailable) → manager-down (App Manager restarting) → done.
  const st={phase:'updating',writes:[],updateReads:0,snapshotReads:0};
  const errors=[];
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(!['GET','HEAD'].includes(req.method())) { st.writes.push(req.method()+' '+p); return route.fulfill({status:409,json:{error:'fixture refuses writes'}}); }
   if(p==='/wizard-os-home/store-install/_updates') {
    st.updateReads++;
    if(st.phase==='manager-down') return route.fulfill({status:502,contentType:'text/plain',body:'bad gateway'});
    return route.fulfill({json:{mode:'auto',chosen:true,installed:st.phase==='done'?'0.3.578':'0.3.558',latest:'0.3.578',update_available:st.phase!=='done',unpinned:false,checked:true,installing:st.phase!=='done',channel:'latest'}});
   }
   if(p.startsWith('/wizard-os-home/store-install/')) return route.fulfill({status:404,json:{error:'no job'}});
   if(p.includes('/store-data/')) {
    if(p.includes('/index/search')) return route.fulfill({json:{apps:catalog,sources:[{id:'standard',name:'Standard',stale:false}],next_offset:null}});
    const done=st.phase==='done';
    if(p.endsWith('/api/apps/installed')) return route.fulfill({json:{installed:['ledger','cards'].map(id=>({info:{id,urn:id+':wizardapps'},app:{status:'running'}}))}});
    if(p.endsWith('/wizard/v1/installed-apps')) { st.snapshotReads++; return route.fulfill({json:{architecture:'amd64',complete:done,unavailable:done?[]:['shell'],
      wam:[{id:'ledger',repo:'example/ledger',commit:C,version:'1.0.0',status:'running',source:'standard',type:'view'},{id:'cards',repo:'example/cards',commit:C,version:'1.0.0',status:'running',source:'standard',type:'view'}],
      shell:done?[{id:'ledger',url:'/ledger/'},{id:'cards',url:'/cards/'}]:[]}}); }
    if(p.includes('/router/v1/')) return route.fulfill({json:{models:[],services:[],providers:[]}});
    return route.fulfill({status:404,json:{error:'fixture_only'}});
   }
   if(p==='/host') return route.fulfill({contentType:'text/html',body:`<!doctype html><html data-skin="nebula"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/wizard-os-home/core/base.css"><style>html,body{margin:0;width:100%;height:100%;background:var(--bg)}.win{width:100%;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><script>window.shellOpen=false;window.WizCore={apps:()=>({APPS:[{url:'/wizard-os-home/store/'}]}),refreshApps:async()=>{}};window.WizCanOpen=id=>window.shellOpen&&['ledger','cards'].includes(id);</script><script src="/wizard-os-home/core/skins.js"></script><script src="/wizard-os-home/core/appearance-host.js"></script><body><div class="win"><iframe src="/wizard-os-home/store/index.html"></iframe></div></body></html>`});
   if(p.startsWith('/wizard-os-home/')) {
    const file=path.join(ROOT,'web',decodeURIComponent(p.slice('/wizard-os-home/'.length)));
    if(file.startsWith(path.join(ROOT,'web')) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream',body:fs.readFileSync(file)});
   }
   return route.abort();
  });
  const page=await context.newPage(); page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/host');
  const f=page.frames().find(x=>x.url().includes('/store/index.html')); assert.ok(f,'store frame');
  await f.waitForFunction(()=>window.__store?.state().loaded);
  const tap=async loc=>vp.touch?loc.tap():loc.click();
  const shot=async name=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(OUT,`${tag}-${name}.png`),animations:'disabled'});};
  await tap(f.locator('[data-kind="apps"]')); await f.locator('.row').first().waitFor();
  await page.waitForTimeout(300);
  const statusText=async()=>(await f.locator('#source-status').isVisible())?(await f.locator('#source-status').innerText()):'';
  const actions=async()=>Object.fromEntries(await f.locator('.row').evaluateAll(rows=>rows.map(r=>[r.dataset.app.split('|')[0],{text:r.querySelector('.get')?.textContent||'',button:r.querySelector('button.get')?!r.querySelector('button.get').disabled:false}])));
  const out={tag,width:vp.width};
  out.during={status:await statusText(),actions:await actions()};
  await shot('during');
  if(BASELINE) {
   // Expected on untouched main: the alarming words and no word that Wizard is updating.
   assert.match(out.during.status,/Installed status is incomplete/);
   assert.doesNotMatch(await f.locator('#app').innerText(),/updating/i);
   assert.equal(out.during.actions.notes.text,'Status unavailable');
  } else {
   // 1. The updating words replace the incomplete/unavailable text; no row says Status unavailable or Starting….
   assert.equal(out.during.status,UPDATING_WORDS);
   assert.doesNotMatch(await f.locator('#app').innerText(),/Installed status is incomplete|Status unavailable|Starting…/);
   // 2. Get is not offered while it runs, and a tap on the row's action posts nothing.
   assert.equal(out.during.actions.notes.button,false,'Get is disabled'); assert.equal(out.during.actions.notes.text,'Updating…');
   // Tapping the row's "Updating…" only opens the app page, like any tap on the row.
   await tap(f.locator('.row[data-app^="notes|"] .get')); await f.locator('#detail h2').waitFor();
   assert.equal(await f.locator('#detail [data-get]').count(),0,'no Get on the app page'); assert.equal(await f.locator('#detail .get').innerText(),'Updating…');
   assert.equal(await f.locator('#detail [data-remove]').count(),0);
   await shot('during-detail'); await tap(f.locator('#detail [data-back]'));
   assert.deepEqual(st.writes,[],'nothing was posted');
   // The App Manager itself restarts: the Store keeps saying it is updating, never "incomplete".
   st.phase='manager-down'; const reads=st.updateReads;
   await new Promise(r=>{const t=setInterval(()=>{if(st.updateReads>reads){clearInterval(t);r();}},100);});
   await page.waitForTimeout(300);
   assert.equal(await statusText(),UPDATING_WORDS,'still updating while the App Manager restarts');
   // 3. It refreshes by itself when the update finishes: no tap on Refresh.
   st.phase='done'; await f.evaluate(()=>{parent.shellOpen=true;});
   const t0=Date.now();
   await f.waitForFunction(()=>!document.querySelector('#source-status')?.textContent.includes('updating'),null,{timeout:20000});
   await f.locator('.row[data-app^="ledger|"] [data-open]').waitFor({timeout:20000});
   out.refreshedAfterMs=Date.now()-t0;
   out.after={status:await statusText(),actions:await actions()};
   assert.equal(out.after.status,''); assert.equal(out.after.actions.notes.text,'Get'); assert.equal(out.after.actions.notes.button,true);
   assert.equal(out.after.actions.ledger.text,'Open');
   assert.ok(out.refreshedAfterMs<15000,'refreshed within 15 s of the update finishing');
   await shot('finished');
   // 4. An update that starts while the Store is already open (Automatic, another device) is noticed by itself.
   st.phase='updating'; const t1=Date.now();
   await f.waitForFunction(w=>document.querySelector('#source-status')?.textContent===w,UPDATING_WORDS,{timeout:75000});
   out.noticedStartAfterMs=Date.now()-t1;
   assert.equal((await actions()).notes.button,false,'Get goes away once it starts');
   assert.deepEqual(st.writes,[],'nothing was posted');
  }
  assert.deepEqual(errors,[],'no page errors');
  results.push(out); await context.close();
 } } finally { await browser.close(); }
 fs.writeFileSync(path.join(OUT,`${BASELINE?'before':'after'}.json`),JSON.stringify(results,null,1));
 console.log(JSON.stringify(results,null,1)); console.log('screenshots:',OUT);
})().catch(e=>{console.error(e);process.exit(1);});
