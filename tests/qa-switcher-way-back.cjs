'use strict';
// Phone: after the Android app switches to another Wizard, that Wizard's switcher lists the one you came from, by
// name, and one tap asks the app to switch back (wizard-ux issue 3043). Real phone and desktop shells on a synthetic
// new Wizard (https://new.test) with a fake WizardOSNative that knows the main Wizard (https://main.test, "Archimedes").
// Cases: a brand-new box whose saved list stays empty because every save is refused; a reused address whose old flags
// already count the main Wizard as saved; Agent Service preferences failing; the app answering [] while Welcome shows.
// QA_WEB=<another checkout>/web runs it on that code (baseline); QA_OUT=<dir> keeps screenshots.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://new.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const only=process.env.QA_CASE||'';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const MAIN={url:'https://main.test',name:'Archimedes'};
const cases=[
 {id:'fresh-box-save-refused',prefs:'refuse'},
 {id:'reused-address-old-flags',prefs:'ok',seed:{'wos.workspaces.auto.v1':JSON.stringify([MAIN.url]),'wos.workspaces.moved.v1':'1','wos.workspaces.box.v1':'[]'}},
 {id:'prefs-unreachable',prefs:'down'},
 {id:'welcome-answers-empty-first',prefs:'ok',emptyFirst:3},
];
const layouts=[{shell:'phone',w:390,h:844},{shell:'desktop',w:1440,h:900},{shell:'desktop',w:900,h:800}];
(async()=>{
 const browser=await chromium.launch({headless:true});const results=[];let failed=0;
 try{
  for(const c of cases.filter(c=>!only||c.id===only))for(const v of layouts){
   const phone=v.shell==='phone',label=`${c.id} · ${v.shell} ${v.w}x${v.h}`;
   const box={savedWizards:[],launcher:{},migrations:{'launcher-seed-v1':'2026-11-01T00:00:00Z'}};
   const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   await ctx.addInitScript(([shell,seed,main,emptyFirst])=>{
    if(window!==window.top)return;
    for(const[k,val]of Object.entries({'wos.shell':shell,'wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic',...seed}))localStorage.setItem(k,val);
    let calls=0;window.__switched=[];
    window.WizardOSNative={knownWizards(){calls++;return calls<=emptyFirst?'[]':JSON.stringify([main]);},switchWizard(o){window.__switched.push(o);return 'started';},nameThisWizard(){},platform(){return 'android:0.10.136';}};
   },[v.shell,c.seed||{},MAIN,c.emptyFirst||0]);
   const errors=[];let writes=0;
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname;
    if(u.origin!==origin)return r.abort();
    if(p==='/wizard/v1/ui-preferences'){
     if(c.prefs==='down')return r.fulfill({status:503,json:{error:'down'}});
     if(q.method()==='GET')return r.fulfill({json:box});
     writes++;
     if(c.prefs==='refuse')return r.fulfill({status:400,json:{error:'invalid'}});
     const ops=JSON.parse(q.postData()||'{}').ops||[];for(const o of ops)if(o.key==='savedWizards'&&o.op==='add')box.savedWizards.push(o.item);return r.fulfill({json:box});
    }
    if(!['GET','HEAD'].includes(q.method()))return r.fulfill({status:405,json:{error:'refused by test'}});
    if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});}
    if(p==='/api/system/devices')return r.fulfill({json:{this:{wizard:'Privacy test'},devices:[],managed:[]}});
    if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
    return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
   });
   const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
   await pg.goto(origin+prefix+(phone?'':'desktop.html'));
   await pg.waitForFunction(()=>window.WizWorkspaces&&(window.__wos||window.__wux));
   await pg.evaluate(()=>document.getElementById('wosWelcome')?.remove());
   await pg.waitForTimeout(1200);
   const r={case:label};
   const b=await pg.evaluate(()=>{const b=[...document.querySelectorAll('.wz-workspaces-control')].find(n=>!n.hidden&&n.getClientRects().length);if(b){b.click();return true;}window.WizWorkspaces.openMenu(null);return false;});
   r.control=b;
   await pg.waitForSelector('.wz-workspaces-panel',{timeout:3000}).catch(()=>{});await pg.waitForTimeout(300);
   if(out)await pg.screenshot({path:path.join(out,`way-back-${c.id}-${v.shell}-${v.w}.png`)});
   r.listed=await pg.evaluate(()=>[...document.querySelectorAll('.wz-workspaces-panel .wz-workspaces-item b')].map(n=>n.textContent));
   const row=await pg.$('.wz-workspaces-panel .wz-workspaces-item[data-workspace-id]:not([aria-checked="true"])');
   if(row){await row.click();await pg.waitForTimeout(300);}
   r.switched=await pg.evaluate(()=>window.__switched);
   r.writes=writes;r.errors=errors;results.push(r);await ctx.close();
   try{
    assert.ok(r.listed.includes('Archimedes'),`${label}: the switcher lists the Wizard you came from by name (got ${JSON.stringify(r.listed)})`);
    assert.deepEqual(r.switched,[MAIN.url],`${label}: one tap asks the app to switch back`);
    assert.ok(writes<=4,`${label}: a refused save is not retried in a loop (${writes} writes)`);
    assert.deepEqual(errors,[],`${label}: page errors`);
   }catch(e){failed++;console.error('FAIL',e.message);}
  }
  console.log(JSON.stringify(results));
  if(failed){console.error(`${failed} failed`);process.exitCode=1;}else console.log('ok');
 }catch(e){console.error(e.stack||e.message);process.exitCode=1;}
 finally{await browser.close();}
})();
