'use strict';
// Try new features as its own item in the new Settings menu (humanitylabs-org/wizard-os#1202, switch
// wizard/try-features-menu, folded into wizard/feature-groups 2 Dec 2026, off by default). Real phone (412 px) and desktop shells on a synthetic origin, For testers
// channel, every box write refused. On (only this switch: the catalog bundle brings wizard/settings-home): the menu reads
// Appearance, Try new features (with how many are on), ...; its page holds the switches; Updates does not. QA_SWITCH=off
// (wizard/settings-home alone): no own item, the list sits on Updates, as before. QA_OUT saves screenshots;
// QA_WEB=<checkout>/web runs another build (the baseline).
const {chromium}=require('../tools/qa-playwright.cjs');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://t1202.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const ON=process.env.QA_SWITCH!=='off';
const mix=ON?{'wizard/feature-groups':true,'wizard/settings-home':true}:{'wizard/settings-home':true};
(async()=>{
 const browser=await chromium.launch({headless:true});
 for(const shell of (process.env.QA_CASES||'phone,desktop').split(',')){const phone=shell==='phone';
 const ctx=await browser.newContext({viewport:phone?{width:412,height:892}:{width:1366,height:860},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.addInitScript(({shell,mix})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');const ls={'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.skin':'nebula','wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})};for(const[k,val]of Object.entries(ls))localStorage.setItem(k,val);},{shell,mix});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
  if(u.origin!==origin)return r.abort();
  if(!['GET','HEAD'].includes(m))return r.fulfill({status:405,json:{error:'refused by test'}});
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
 await pg.goto(origin+prefix+(phone?'':'desktop.html'));
 await pg.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux)&&window.WosExperience);
 await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
 await pg.waitForTimeout(2500);
 await pg.waitForFunction(()=>(document.documentElement.dataset.tweaks||'').split(' ').includes('wizard/settings-home'),null,{timeout:15000});
 await pg.waitForFunction(()=>(window.WosExperience.state.tweaks||[]).length>0,null,{timeout:15000});
 await pg.waitForFunction(()=>{(window.__wos||window.__wux).openSettings();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
 await pg.waitForTimeout(1200);
 const menu=await pg.$$eval('.st-index [data-st-page]',b=>b.filter(x=>x.getClientRects().length).map(x=>({id:x.dataset.stPage,title:x.querySelector('b')?.textContent.trim(),val:x.querySelector('.st-val')?.textContent.trim()})));
 if(out)await pg.screenshot({path:`${out}/${shell}-menu-${ON?'on':'off'}.png`});
 const listOn=async id=>{await pg.locator(`.st-index [data-st-page="${id}"]:visible`).first().click();await pg.waitForTimeout(1000);return pg.evaluate(()=>[...document.querySelectorAll('[data-try-features] [data-tweak-toggle]')].filter(n=>n.getClientRects().length).length);};
 const back=async()=>{if(phone){await pg.locator('[data-st-back]:visible').first().click();await pg.waitForTimeout(600);}};
 if(ON){
  assert.deepEqual(menu.slice(0,2).map(m=>m.title),['Appearance','Try new features'],`${shell}: Try new features second in the menu`);
  assert.match(menu[1].val||'',/^\d+ on$/,`${shell}: the row says how many are on`);
  const rows=await listOn('try-features');assert.ok(rows>0,`${shell}: its page holds the switches`);
  assert.ok(await pg.locator('[data-st-pin="try-features"]:visible').count(),`${shell}: Pin to Home`);
  await back();assert.equal(await listOn('updates'),0,`${shell}: Updates no longer holds them`);
  console.log(`${shell}: menu ${menu.map(m=>m.title).join(', ')}; ${rows} switches on its own page`);
 }else{
  assert.ok(!menu.some(m=>m.id==='try-features'),`${shell}: no own item with the switch off`);
  const rows=await listOn('updates');assert.ok(rows>0,`${shell}: the list stays on Updates`);
  console.log(`${shell} (switch off): menu ${menu.map(m=>m.title).join(', ')}; ${rows} switches on Updates`);
 }
 assert.deepEqual(errors,[],`${shell}: no page errors`);
 await ctx.close();}
 await browser.close();
 console.log('PASS');
})().catch(e=>{console.error(e);process.exit(1);});
