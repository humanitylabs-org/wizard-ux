// App Store Refresh feedback (wizard-ux#2369): fixture-only browser proof. Nothing reaches a real Wizard: this tree's
// web/ is served from disk, every Store read is a fixture and every write is refused. The box answers like a
// boundary-on box did on 3 Dec 2026 (wizard-ux#2368): installed-apps says complete:false, unavailable:["shell"].
//   node tests/qa-store-refresh.cjs                        candidate assertions + screenshots
//   QA_MODE=baseline QA_ROOT=<main tree> node tests/qa-store-refresh.cjs   the same taps on main (before shots)
// Env: QA_ROOT=<tree> (default: this checkout), QA_OUTPUT=<dir> (default: <tmp>/store-refresh-qa).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const ROOT=process.env.QA_ROOT || path.resolve(__dirname,'..'), OUT=process.env.QA_OUTPUT || path.join(os.tmpdir(),'store-refresh-qa');
const BASELINE=process.env.QA_MODE==='baseline', origin='https://store-refresh.test';
const C='a'.repeat(40);
const app=(id,name,summary)=>{const a={id,name,summary,repo:'example/'+id,version:'1.0.0',commit:C,source:'standard',source_name:'Standard',channel:'standard',type:'view',category:'app',tags:['tools'],publisher:'example',uses:[],provides:[id]};return {...a,releases:[{...a}]};};
const catalog=[app('ledger','Ledger','Review transactions.'),app('notes','Notes','Write things down.')];
const FIRST='Installed status is incomplete. Refresh before requesting a release change.';
(async()=>{
 fs.mkdirSync(OUT,{recursive:true});
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']}); const results=[];
 try { for(const vp of [{width:412,height:915,touch:true},{width:1280,height:800,touch:false}]) {
  const tag=`${BASELINE?'before':'after'}-${vp.width}`;
  const context=await browser.newContext({viewport:{width:vp.width,height:vp.height},hasTouch:vp.touch,isMobile:vp.touch,serviceWorkers:'block'});
  // complete: false until st.healthy; each installed-apps read waits st.delay ms so the check is visible.
  const st={healthy:false,delay:0,writes:[],snapshotReads:0};
  const errors=[];
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(!['GET','HEAD'].includes(req.method())) { st.writes.push(req.method()+' '+p); return route.fulfill({status:409,json:{error:'fixture refuses writes'}}); }
   if(p==='/wizard-os-home/store-install/_updates') return route.fulfill({json:{installing:false,update_available:false}});
   if(p.startsWith('/wizard-os-home/store-install/')) return route.fulfill({status:404,json:{error:'no job'}});
   if(p.includes('/store-data/')) {
    if(p.includes('/index/search')) return route.fulfill({json:{apps:catalog,sources:[{id:'standard',name:'Standard',stale:false}],next_offset:null}});
    if(p.endsWith('/api/apps/installed')) return route.fulfill({json:{installed:[{info:{id:'ledger',urn:'ledger:wizardapps'},app:{status:'running'}}]}});
    if(p.endsWith('/wizard/v1/installed-apps')) { st.snapshotReads++; if(st.delay) await new Promise(r=>setTimeout(r,st.delay));
     const ok=st.healthy; return route.fulfill({json:{architecture:'amd64',complete:ok,unavailable:ok?[]:['shell'],
      wam:[{id:'ledger',repo:'example/ledger',commit:C,version:'1.0.0',status:'running',source:'standard',type:'view'}],shell:ok?[{id:'ledger',url:'/ledger/'}]:[]}}); }
    if(p.includes('/router/v1/')) return route.fulfill({json:{models:[],services:[],providers:[]}});
    return route.fulfill({status:404,json:{error:'fixture_only'}});
   }
   if(p==='/host') return route.fulfill({contentType:'text/html',body:`<!doctype html><html data-skin="nebula"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/wizard-os-home/core/base.css"><style>html,body{margin:0;width:100%;height:100%;background:var(--bg)}.win{width:100%;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><script>window.WizCore={apps:()=>({APPS:[{url:'/wizard-os-home/store/'}]}),refreshApps:async()=>{}};window.WizCanOpen=id=>id==='ledger';</script><script src="/wizard-os-home/core/skins.js"></script><script src="/wizard-os-home/core/appearance-host.js"></script><body><div class="win"><iframe src="/wizard-os-home/store/index.html"></iframe></div></body></html>`});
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
  await page.waitForTimeout(300);
  const tap=async loc=>vp.touch?loc.tap():loc.click();
  const shot=async name=>{await page.waitForTimeout(250);await page.screenshot({path:path.join(OUT,`${tag}-${name}.png`),animations:'disabled'});};
  const status=async()=>(await f.locator('#source-status').isVisible())?(await f.locator('#source-status').innerText()):'';
  const button=()=>f.locator('#refresh').evaluate(b=>({text:b.textContent,disabled:b.disabled,busy:b.getAttribute('aria-busy')}));
  // What the button looks like in the very frame of the tap: record it from the click handler's own task.
  await f.evaluate(()=>{window.__seen=[];document.getElementById('refresh').addEventListener('click',e=>{const b=e.currentTarget;window.__seen.push({text:b.textContent,disabled:b.disabled});});});
  const out={tag,width:vp.width,first:await status()};
  assert.equal(out.first,FIRST,'first load says the existing sentence');
  await shot('first');
  const refreshOnce=async name=>{
   st.delay=1500; const reads=st.snapshotReads;
   await tap(f.locator('#refresh'));
   const seen=await f.evaluate(()=>window.__seen.at(-1));
   await new Promise(r=>{const t=setInterval(()=>{if(st.snapshotReads>reads){clearInterval(t);r();}},50);});
   const during={button:await button(),status:await status(),seenInTap:seen};
   await shot(name+'-checking');
   await f.waitForFunction(()=>!document.getElementById('refresh').disabled,null,{timeout:15000}); st.delay=0;
   await page.waitForTimeout(150);
   const after={button:await button(),status:await status()}; await shot(name+'-done');
   return {during,after};
  };
  out.refresh1=await refreshOnce('refresh1');
  out.refresh2=await refreshOnce('refresh2');
  if(BASELINE) {
   // Untouched main: nothing changes on the tap and the same sentence comes back.
   assert.equal(out.refresh1.during.button.text,'Refresh');
   assert.equal(out.refresh1.after.status,FIRST); assert.equal(out.refresh2.after.status,FIRST);
  } else {
   // 1. The tap paints at once: Checking…, disabled and busy until the reload ends, then back to Refresh.
   for(const r of [out.refresh1,out.refresh2]) {
    assert.equal(r.during.button.text,'Checking…'); assert.equal(r.during.button.disabled,true); assert.equal(r.during.button.busy,'true');
    assert.equal(r.after.button.text,'Refresh'); assert.equal(r.after.button.disabled,false); assert.equal(r.after.button.busy,null);
   }
   // 2. Still incomplete after a refresh: plain, different words naming what didn't answer, with the time; no "Refresh before…".
   assert.match(out.refresh1.after.status,/^Still can’t read which apps are running \(the Wizard Agent Service didn’t answer\)\. Tried at \d{1,2}[:.]\d{2}/);
   assert.doesNotMatch(out.refresh1.after.status,/Refresh/);
   // 3. After a second failed refresh it points to the Troubleshooter, and still never says Refresh.
   assert.match(out.refresh2.after.status,/Troubleshooter/); assert.doesNotMatch(out.refresh2.after.status,/Refresh/);
   // 4. Once it works, the banner goes away and the next failure starts over.
   st.healthy=true; await tap(f.locator('#refresh'));
   await f.waitForFunction(()=>document.getElementById('source-status').hidden,null,{timeout:15000});
   out.healthy={status:await status(),button:await button()}; assert.equal(out.healthy.button.text,'Refresh');
   await shot('healthy');
  }
  assert.deepEqual(st.writes,[],'nothing was posted');
  assert.deepEqual(errors,[],'no page errors');
  results.push(out); await context.close();
 } } finally { await browser.close(); }
 fs.writeFileSync(path.join(OUT,`${BASELINE?'before':'after'}.json`),JSON.stringify(results,null,1));
 console.log(JSON.stringify(results,null,1)); console.log('screenshots:',OUT);
})().catch(e=>{console.error(e);process.exit(1);});
