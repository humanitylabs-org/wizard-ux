// App Store search finds a just-published app (wizard-social#41): fixture-only browser proof. Nothing reaches a real
// Wizard: this tree's web/ is served from disk, every Store read is a fixture and every write is refused. The fixture
// data service answers like a box's: a plain catalog read gets the copy it made when the Store opened (the 60 s cache),
// a fresh=1 / refresh=1 read gets the live index. Social is published after the Store opened; the owner types "social".
//   node tests/qa-store-search-fresh.cjs                                 candidate assertions + screenshots
//   QA_MODE=baseline QA_ROOT=<main tree> node tests/qa-store-search-fresh.cjs   the same steps on main (before shots)
// Env: QA_ROOT=<tree> (default: this checkout), QA_OUTPUT=<dir> (default: <tmp>/store-search-fresh-qa).
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const ROOT=process.env.QA_ROOT || path.resolve(__dirname,'..'), OUT=process.env.QA_OUTPUT || path.join(os.tmpdir(),'store-search-fresh-qa');
const BASELINE=process.env.QA_MODE==='baseline', origin='https://store-search-fresh.test';
const C='a'.repeat(40);
const app=(id,name,summary)=>{const a={id,name,summary,repo:'example/'+id,version:'1.0.0',commit:C,source:'standard',source_name:'Standard',channel:'standard',type:'view',category:'app',tags:['tools'],publisher:'example',uses:[],provides:[id]};return {...a,releases:[{...a}]};};
(async()=>{
 fs.mkdirSync(OUT,{recursive:true});
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']}); const results=[];
 try { for(const vp of [{width:412,height:915,touch:true},{width:1440,height:900,touch:false},{width:900,height:800,touch:false}]) {
  const tag=`${BASELINE?'before':'after'}-${vp.width}`;
  const context=await browser.newContext({viewport:{width:vp.width,height:vp.height},hasTouch:vp.touch,isMobile:vp.touch,serviceWorkers:'block'});
  const live=[app('ledger','Ledger','Review transactions.'),app('notes','Notes','Write things down.')];
  const st={cached:null,reads:[],writes:[]}; const errors=[];
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(!['GET','HEAD'].includes(req.method())) { st.writes.push(req.method()+' '+p); return route.fulfill({status:409,json:{error:'fixture refuses writes'}}); }
   if(p==='/wizard-os-home/store-install/_updates') return route.fulfill({json:{installing:false,update_available:false}});
   if(p.startsWith('/wizard-os-home/store-install/')) return route.fulfill({status:404,json:{error:'no job'}});
   if(p.includes('/store-data/')) {
    if(p.includes('/index/search')) {
     const fresh=u.searchParams.get('fresh')==='1' || u.searchParams.get('refresh')==='1'; st.reads.push(fresh?'fresh':'cached');
     if(fresh || !st.cached) st.cached=[...live];
     return route.fulfill({json:{apps:st.cached,sources:[{id:'standard',name:'Standard',stale:false}],next_offset:null}});
    }
    if(p.endsWith('/api/apps/installed')) return route.fulfill({json:{installed:[{info:{id:'ledger',urn:'ledger:wizardapps'},app:{status:'running'}}]}});
    if(p.endsWith('/wizard/v1/installed-apps')) return route.fulfill({json:{architecture:'amd64',complete:true,unavailable:[],
      wam:[{id:'ledger',repo:'example/ledger',commit:C,version:'1.0.0',status:'running',source:'standard',type:'view'}],shell:[{id:'ledger',url:'/ledger/'}]}});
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
  // Published while the Store is open; the window never reloads and nobody taps Refresh.
  live.push(app('social','Social','Your feeds in one place.'));
  await f.locator('#q').click(); await f.locator('#q').pressSequentially('social',{delay:40});
  const found=await f.waitForFunction(()=>[...document.querySelectorAll('#results .rows b, #results .rows .name, #results .rows')].some(e=>/Social/.test(e.textContent)),null,{timeout:4000}).then(()=>true,()=>false);
  const text=(await f.locator('#results').innerText()).replace(/\s+/g,' ').slice(0,200);
  await page.waitForTimeout(200); await page.screenshot({path:path.join(OUT,`${tag}-search.png`),animations:'disabled'});
  const out={tag,found,text,reads:st.reads,writes:st.writes,errors};
  if(BASELINE) assert.equal(found,false,'main: the stale list misses the new app');
  else {
   assert.equal(found,true,'the first search shows the app published after the Store opened: '+text);
   assert.ok(st.reads.filter(r=>r==='fresh').length<=1,'one fresh index read per search, not one per key: '+st.reads);
   assert.equal(await f.inputValue('#q'),'social','typing is kept');
  }
  assert.deepEqual(st.writes,[]); assert.deepEqual(errors,[]);
  results.push(out); await context.close();
 } } finally { await browser.close(); }
 fs.writeFileSync(path.join(OUT,`${BASELINE?'before':'after'}-results.json`),JSON.stringify(results,null,2));
 console.log(JSON.stringify(results,null,1)); console.log('screenshots:',OUT);
})().catch(e=>{console.error(e);process.exit(1);});
