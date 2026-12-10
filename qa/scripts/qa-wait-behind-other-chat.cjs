/* Browser proof for wizard-os issue 1514: a message the box holds behind another chat's turn (queue_reason other_chat)
 * shows as waiting in the real phone shell, never as Not sent / Needs retry. Synthetic box answers only; every write
 * is refused. node qa/scripts/qa-wait-behind-other-chat.cjs   (QA_PLAYWRIGHT=<path> if Playwright is not installed)
 *   WEB_ROOT=<other checkout> MODE=before -> the old box answer (failed, Needs retry), for a baseline screenshot.
 *   OUT=<file.png> saves a phone screenshot. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const ROOT=path.resolve(process.env.WEB_ROOT||path.join(__dirname,'..','..')),MODE=process.env.MODE||'after',OUT=process.env.OUT||'';
const {chromium}=require(path.join(ROOT,'tools/qa-playwright.cjs'));
const sid='wizard_synthetic_r2_update',at=Math.floor(Date.now()/1000);
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const png='iVBORw0KGgoAAAANSUhEUgAAAMgAAACACAIAAADcP0gCAAAA0klEQVR42u3BAQ0AAADCoPdPbQ8HFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPwYrQAAAbLWuBkAAAAASUVORK5CYII=';
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://l');const rel=u.pathname.replace(/^\/wizard-os-home\/?/,'')||'index.html',file=path.resolve(ROOT,'web',rel);
 if(!file.startsWith(path.join(ROOT,'web')+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(file).pipe(res);});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:412,height:892},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});
 const failed=MODE==='before';let reason=failed?'':'',listVersion=1;
 const row=()=>({id:sid,title:'R2 storage projects and next',source:'wizard-mobile',status:failed?'failed':'running',queue_reason:reason,
  wizard_run_id:failed?undefined:'wizardq_wait',wizard_last_run_id:'wizardq_wait',wizard_last_run_status:failed?'failed':'running',
  wizard_retry_run_id:failed?'wizardq_wait':undefined,wizard_retry_input:failed?'??':undefined,
  wizard_safe_error:failed?'Your agent took this message but never started on it, even after Wizard sent it again. Your message is saved. Tap Retry, or open Troubleshooter if it keeps happening.':undefined,
  model:'gpt-6.1-terra',provider:'openai-codex',archived:false,hidden:false,message_count:3,started_at:at-900,last_active:at-60,updated_at:at-60});
 await ctx.addInitScript(()=>{for(const k of ['wos.coached','wos.tour.v1','wos.tour.done','wos.voiceTipSeen','wos.onboarded'])localStorage.setItem(k,'true');localStorage.setItem('wos.welcome.v1','done');});
 await ctx.route('**/*',async r=>{const q=r.request(),u=new URL(q.url()),p=u.pathname;const json=(v,c=200)=>r.fulfill({status:c,contentType:'application/json',body:JSON.stringify(v)});
  if(u.origin!==origin)return r.abort();
  if(!['GET','HEAD'].includes(q.method())){if(/thread-seen|ui-preferences|thread-dispositions/.test(p))return json({state:{initializedAt:Date.now(),threads:{}},ok:true});return json({error:'blocked'},403);}
  if(p==='/wizard/v1/bootstrap')return json({bootstrap:1,settings:{owner:{name:'Owner'},agent:{name:'Wizard'},clock:{timezone:'UTC'},voice:{}},endpoints:{apps:'/wizard/v1/apps',sessions:'/wizard/hermes/api/sessions',runs:'/wizard/hermes/v1/runs'}});
  if(p==='/wizard/v1/apps')return json({apps:[]});
  if(p==='/wizard/hermes/api/sessions')return json({data:[row()],has_more:false,total:1,list_version:listVersion});
  if(p===`/wizard/hermes/api/sessions/${sid}`)return json({session:row()});
  if(p===`/wizard/hermes/api/sessions/${sid}/messages`)return json({data:[
   {id:1,role:'user',content:'Where are we with the R2 storage projects?',timestamp:at-900},
   {id:2,role:'assistant',content:'Two buckets are live; the migration script is next.',timestamp:at-880},
   {id:3,role:'user',content:[{type:'text',text:'??'},{type:'image_url',image_url:{url:'data:image/png;base64,'+png}}],timestamp:at-120}],pagination:{returned:3,total:3},has_more:false});
  if(p.startsWith('/wizard/hermes/v1/runs/'))return json({id:'wizardq_wait',status:failed?'failed':'running',queue_reason:reason});
  if(p==='/wizard/hermes/api/model/options')return json({model:'gpt-6.1-terra',provider:'openai-codex',providers:[{slug:'openai-codex',name:'ChatGPT',authenticated:true}],options:[{value:'gpt-6.1-terra',provider:'openai-codex',name:'GPT 6.1 Terra',default:true}]});
  if(p==='/wizard/thread-seen')return json({state:{initializedAt:Date.now(),threads:{}}});
  if(p==='/wizard/thread-dispositions')return json({state:{}});
  if(p.includes('ui-preferences'))return json({preferences:{}});
  if(p==='/wizard/agents')return json({agents:[]});
  if(p.startsWith('/wizard/'))return json({});
  if(p.endsWith('/ux-version.txt'))return r.fulfill({status:200,body:'synthetic'});
  if(p.endsWith('/ux-changes.json'))return json([]);
  return r.continue();});
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/wizard-os-home/?shell=phone',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(id=>window.WizLive?.session(id)&&(window.__wos||window.__wux),sid,{timeout:30000});
 await page.waitForTimeout(800);
 await page.evaluate(id=>window.__wos?__wos.openWizardThread(id):__wux.openThread(id),sid);
 await page.waitForTimeout(2500);
 // The owner stays on the open chat: the box only now reports that another chat holds the agent (the list's next read).
 if(!failed){
  const early=await page.evaluate(()=>document.body.innerText);
  if(/Waiting for another chat/.test(early))throw new Error('fixture: waiting line before the box said so');
  reason='other_chat';listVersion++;await page.evaluate(()=>WizLive.refresh());
  await page.waitForFunction(()=>/Waiting for another chat to finish/.test(document.body.innerText),null,{timeout:10000}).catch(()=>{});
 }
 const text=await page.evaluate(()=>document.body.innerText);
 console.log(MODE,'| waiting line:',/Waiting for another chat to finish/.test(text),'| Not sent:',/Not sent/.test(text),'| Needs retry:',/Needs retry/i.test(text),'| errors',errors.length);
 if(OUT)await page.screenshot({path:OUT});
 if(MODE!=='before'){
  if(!/Waiting for another chat to finish/.test(text))throw new Error('the open thread does not say it waits for another chat');
  if(/Not sent|Needs retry|Reply not sent/i.test(text))throw new Error('a waiting message is shown as a failure');
  if(errors.length)throw new Error('page errors: '+errors.join('; '));
  console.log('ok: a message waiting behind another chat says so');
 }
 await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
