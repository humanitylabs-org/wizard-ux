'use strict';
// Compact Settings and skin editing (wizard-ux issue 3183, switch wizard/compact-settings). Real phone (412 px, touch) and
// desktop shells (1440x900 and the narrow 900x800 that shows the phone's bar) on a synthetic origin, in a dark and a light
// skin. A fake box keeps two own skins (/wizard/v1/skins: GET, PUT /active, PATCH /<id>, DELETE /<id>, POST /restore);
// every other write is refused. Checks: icon rows under Preferences/System/Other with About & updates last and an update
// dot instead of the card; Appearance's Skins/Background/Window tabs; My skins rows with Edit above the built-ins (which
// have no Edit); Edit prefilled, Cancel/Esc write nothing, Save sends PATCH by id and never wears an inactive skin; a failed
// save keeps the sheet; a right-click menu (desktop) with Edit skin / Delete skin; inactive and worn deletions with the same
// confirm and Undo; the saved name after a reload; and with the switch off, Settings as before.
// QA_CASES=phone,desktop,narrow,off  QA_OUT=<dir> saves shots.
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.QA_WEB||path.join(__dirname,'../web')),origin='https://compact-settings.test',prefix='/wizard-os-home/';
const out=process.env.QA_OUT||'';if(out)fs.mkdirSync(out,{recursive:true});
const only=(process.env.QA_CASES||'phone,desktop,narrow,off,looks').split(',');
const SW='wizard/compact-settings';
const type=f=>f.endsWith('.js')||f.endsWith('.mjs')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.jpg')?'image/jpeg':f.endsWith('.webp')?'image/webp':f.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
const CASES=[
 {name:'phone',shell:'phone',w:412,h:892,skin:'nebula',on:true},
 {name:'desktop',shell:'desktop',w:1440,h:900,skin:'nebula',on:true},
 {name:'narrow',shell:'desktop',w:900,h:800,skin:'obsidian-light',on:true},
 {name:'off',shell:'desktop',w:1440,h:900,skin:'nebula',on:false},
 {name:'looks',shell:'desktop',w:1440,h:900,skin:'nebula',on:true,looks:true},
];
(async()=>{
 const browser=await chromium.launch({headless:true});const report=[];let r_last=null;
 try{
  for(const v of CASES.filter(c=>only.includes(c.name))){
   const phone=v.shell==='phone',label=v.name;
   const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
   await ctx.routeWebSocket('**/*',ws=>ws.close());
   const mix={...(v.on?{[SW]:true}:{}),...(v.looks?{'wizard/looks':true}:{})};
   await ctx.addInitScript(({shell,mix,skin})=>{if(window!==window.top)return;if(sessionStorage.getItem('qa.boot'))return;sessionStorage.setItem('qa.boot','1');for(const[k,val]of Object.entries({'wos.shell':shell,'wos.channel.v1':'latest','wos.coached':'true','wos.tour.v1':'true','wos.welcome.v1':'done','wos.desktop-view.v1':'classic','wos.skin':skin,'wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix})}))localStorage.setItem(k,val);},{shell:v.shell,mix,skin:v.skin});
   const box={skins:[{id:'work',name:'Work look',base:'grove',tweaks:{},files:['skin.css','bg.webp']},{id:'night',name:'Night look',base:'obsidian',tweaks:{}}],active:null,failPatch:false,failDelete:false,trash:{}};
   const list=()=>({skins:box.skins,active:box.active});
   const errors=[],writes=[],skinWrites=[];
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,m=q.method();
    if(u.origin!==origin)return r.abort();
    if(p==='/wizard/v1/skins'||p.startsWith('/wizard/v1/skins/')){
     if(m==='GET')return r.fulfill({json:list()});
     const body=(()=>{try{return JSON.parse(q.postData()||'{}');}catch(_){return {};}})();
     skinWrites.push({m,p,body});
     const id=decodeURIComponent(p.slice('/wizard/v1/skins/'.length));
     if(m==='PUT'&&id==='active'){box.active=body.id||null;return r.fulfill({json:list()});}
     if(m==='POST'&&id==='restore'){const s=box.trash[body.trash];if(!s)return r.fulfill({status:404,json:{error:'trash_not_found'}});delete box.trash[body.trash];box.skins.push(s);return r.fulfill({json:{id:s.id,list:list()}});}
     if(m==='PATCH'&&box.skins.some(s=>s.id===id)){if(box.failPatch)return r.fulfill({status:500,json:{error:'disk full'}});box.skins=box.skins.map(s=>s.id===id?{...s,...(body.name!==undefined?{name:body.name}:{}),...(body.base!==undefined?{base:body.base}:{})}:s);return r.fulfill({json:list()});}
     if(m==='DELETE'&&box.skins.some(s=>s.id===id)){if(box.failDelete)return r.fulfill({status:500,json:{error:'busy'}});const s=box.skins.find(s=>s.id===id),t='trash-'+id;box.trash[t]=s;box.skins=box.skins.filter(x=>x.id!==id);if(box.active===id)box.active=null;return r.fulfill({json:{trash:t,list:list()}});}
     return r.fulfill({status:405,json:{error:'refused by test'}});
    }
    if(p.startsWith('/wizard/v1/my-skin')){if(m!=='GET'){writes.push(m+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}if(u.searchParams.get('format')==='json')return r.fulfill({json:{exists:false}});return r.fulfill({contentType:'text/css',body:''});}
    if(!['GET','HEAD'].includes(m)){writes.push(m+' '+p);return r.fulfill({status:405,json:{error:'refused by test'}});}
    if(p.startsWith(prefix)){const f=path.resolve(root,p.slice(prefix.length)||'index.html');if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({contentType:type(f),body:fs.readFileSync(f)});return r.fulfill({status:404,body:''});}
    if(p==='/wizard/v1/ui-preferences')return r.fulfill({json:{launcher:{},migrations:{'launcher-seed-v1':true}}});
    if(p.endsWith('/v1/setup'))return r.fulfill({json:{first_run:false}});
    if(p.endsWith('/v1/apps'))return r.fulfill({json:{apps:[]}});
    if(p.startsWith('/wizard/v1/pages/'))return r.fulfill({status:404,json:{error:'file_not_found'}});
    return r.fulfill({json:{sessions:[],agents:[],apps:[],connected:false}});
   });
   const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));
   const boot=async()=>{
    await pg.goto(origin+prefix+(phone?'':'desktop.html'));
    await pg.waitForFunction(()=>window.WosSettings&&(window.__wos||window.__wux)&&window.WosMySkin);
    await pg.addStyleTag({content:'#wosWelcome{display:none!important}'});
    await pg.evaluate(()=>{if(window.WosWelcome?.active)window.WosWelcome.close?.();});
    await pg.waitForFunction(()=>(window.WosMySkin.recipes||[]).length===2,null,{timeout:15000});
    if(v.on)await pg.waitForFunction(sw=>(document.documentElement.dataset.tweaks||'').split(' ').includes(sw),SW,{timeout:15000});
    await pg.waitForFunction(()=>{const o=window.__wos?.openSettings||window.__wux?.openSettings;o();return !!document.querySelector('.st-inner .st-index nav');},null,{timeout:15000});
    await pg.waitForTimeout(600);
   };
   await boot();
   const vis=sel=>pg.locator(sel+':visible').first();
   const tap=async(sel,how)=>{const el=vis(sel);await el.scrollIntoViewIfNeeded();if(how==='right')await el.click({button:'right'});else if(phone)await el.tap();else await el.click();await pg.waitForTimeout(500);};
   const shot=async name=>{if(out)await pg.screenshot({path:path.join(out,`${label}-${name}.png`)});};
   const r={case:label};r_last=r;
   const nav=await pg.evaluate(()=>{const i=[...document.querySelectorAll('.st-inner')].find(e=>e.getClientRects().length)||document.querySelector('.st-inner');return {compact:i.classList.contains('st-compact'),groups:[...i.querySelectorAll('.st-navgroup')].map(h=>h.textContent.trim()),icons:i.querySelectorAll('.cs-cat .cs-ic svg').length,rows:i.querySelectorAll('[data-st-page]').length,last:[...i.querySelectorAll('[data-st-page]')].pop()?.dataset.stPage,search:!!i.querySelector('.st-index [data-st-search]'),searchFirst:i.querySelector('.st-index')?.children[1]?.classList.contains('st-search')};});
   r.nav=nav;
   const openLook=async()=>{
    const stacked=await pg.evaluate(()=>{const p=document.querySelector('.st-root .st-page');return !p||!p.getClientRects().length||!p.getBoundingClientRect().height;});
    if(stacked||!(await pg.locator('[data-stgroup="look"]:visible').count()))await tap('.st-index [data-st-page="appearance"]');
    await vis('[data-stgroup="look"]').waitFor({timeout:10000});await pg.waitForTimeout(400);
   };
   if(v.looks){
    // Whole-window Looks on: Look keeps its own picker (no tabs); the tabs and My skins go to Display.
    await pg.waitForFunction(()=>window.WosLooks?.on,null,{timeout:15000});
    await tap('.st-index [data-st-page="appearance"]');
    const look=await pg.evaluate(()=>({tabs:document.querySelectorAll('.cs-tabs').length,looks:!!document.querySelector('[data-settings-feature="looks"]')}));
    await tap('.st-index [data-st-page="display"]');
    const disp=await pg.evaluate(()=>({tabs:[...document.querySelectorAll('.cs-tabs [role="tab"]')].map(b=>b.textContent),rows:document.querySelectorAll('[data-ownskin-row]').length}));
    r.looks={look,disp};await shot('display');
    assert.ok(look.looks&&!look.tabs,`${label}: Look keeps its picker alone ${JSON.stringify(look)}`);
    assert.deepEqual(disp.tabs,['Skins','Background','Window'],`${label}: Display has the tabs`);assert.equal(disp.rows,2,`${label}: My skins on Display`);
   }else if(!v.on){
    assert.ok(!nav.compact,`${label}: no compact list with the switch off`);
    assert.ok(nav.groups.every(g=>g!=='Other'),`${label}: old groups ${nav.groups}`);
    await openLook();
    const o=await pg.evaluate(()=>({tabs:document.querySelectorAll('.cs-tabs').length,own:document.querySelectorAll('.skp [data-ownskin]').length,edit:document.querySelectorAll('[data-ownskin-edit]').length,heads:[...document.querySelectorAll('[data-stgroup="look"] h4')].map(h=>h.textContent.trim())}));
    r.off=o;await shot('look');
    assert.equal(o.tabs,0,`${label}: no tabs`);assert.equal(o.own,2,`${label}: own skins stay tiles in the one list`);assert.equal(o.edit,0,`${label}: no Edit buttons`);
    assert.ok(o.heads.includes('Skins'),`${label}: one Skins list`);
    await pg.mouse.click(5,5).catch(()=>{});
    assert.deepEqual(skinWrites,[],`${label}: nothing written`);
   }else{
    assert.ok(nav.compact,`${label}: compact list`);
    assert.deepEqual(nav.groups.filter(g=>['Preferences','System','Other'].includes(g)),nav.groups,`${label}: section labels ${nav.groups}`);
    assert.ok(nav.groups.includes('Preferences')&&nav.groups.includes('Other'),`${label}: Preferences and Other ${nav.groups}`);
    assert.equal(nav.icons,nav.rows,`${label}: an icon on every row`);
    assert.equal(nav.last,'about',`${label}: About & updates last`);
    assert.ok(nav.search,`${label}: search kept`);
    // An update waiting: a small dot on About & updates, no card above the list.
    const upd=await pg.evaluate(async()=>{const U=window.WosUpdates;const was=U.cardHtml;U.cardHtml=()=>'<div class="qa-card">Update ready</div>';window.dispatchEvent(new Event('wos:prefs'));await new Promise(r=>setTimeout(r,300));const i=document.querySelector('.st-inner');const res={dot:!!i.querySelector('[data-st-page="about"] .cs-dot'),card:!!i.querySelector('.st-index .qa-card')};U.cardHtml=was;window.dispatchEvent(new Event('wos:prefs'));return res;});
    r.update=upd;assert.ok(upd.dot&&!upd.card,`${label}: update dot instead of the card ${JSON.stringify(upd)}`);
    await shot('menu');
    await openLook();
    const tabs=await pg.evaluate(()=>[...document.querySelectorAll('.cs-tabs [role="tab"]')].filter(e=>e.getClientRects().length).map(b=>b.textContent+':'+b.getAttribute('aria-selected')));
    r.tabs=tabs;assert.deepEqual(tabs,['Skins:true','Background:false','Window:false'],`${label}: tabs`);
    const sk=await pg.evaluate(()=>{const g=[...document.querySelectorAll('[data-stgroup="look"]')].find(e=>e.getClientRects().length);return {heads:[...g.querySelectorAll('h4')].map(h=>h.textContent.trim()),rows:[...g.querySelectorAll('[data-ownskin-row]')].map(x=>x.querySelector('.cs-nm').textContent),edits:[...g.querySelectorAll('.cs-edit')].filter(b=>b.getClientRects().length).length,builtinEdit:g.querySelectorAll('.skp [data-ownskin-edit], .skp [data-ownskin]').length,newskin:!!g.querySelector('.cs-head [data-newskin]')};});
    r.skins=sk;
    assert.deepEqual(sk.heads.slice(0,2),['My skins','Built-in skins'],`${label}: My skins above built-ins ${sk.heads}`);
    assert.deepEqual(sk.rows,['Work look','Night look'],`${label}: rows`);assert.equal(sk.edits,2,`${label}: Edit always visible`);
    assert.equal(sk.builtinEdit,0,`${label}: built-ins have no Edit or own skins`);assert.ok(sk.newskin,`${label}: New skin`);
    await shot('skins');
    // Background and Window tabs.
    await tap('[data-st-tab="background"]');
    const bg=await pg.evaluate(()=>({hint:document.querySelector('[data-look-tab="background"]')?.textContent.slice(0,200),wb:!!window.WosSkin.wizardBackgrounds,bg:!!document.querySelector('[data-look-tab="background"] [aria-label="Background"]'),rows:document.querySelectorAll('[data-ownskin-row]').length}));
    await shot('background');r.background=bg.bg?'gallery':bg.hint;assert.ok((bg.bg||/no other backgrounds/.test(bg.hint))&&!bg.rows,`${label}: Background tab ${JSON.stringify(bg)}`);await shot('background');
    await tap('[data-st-tab="window"]');
    const win=await pg.evaluate(()=>({glass:!!document.querySelector('.st-page [data-wg-range]'),rows:document.querySelectorAll('[data-ownskin-row]').length}));
    assert.ok(win.glass&&!win.rows,`${label}: Window tab ${JSON.stringify(win)}`);await shot('window');
    // Keyboard: arrows move between tabs.
    await vis('[data-st-tab="window"]').focus();await pg.keyboard.press('Home');await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(()=>document.activeElement?.dataset.stTab),'skins',`${label}: Home goes to Skins`);
    // A deep link to a setting on a tab opens that tab (Window opacity), and search reads every tab, not the one on screen.
    await pg.evaluate(()=>(window.__wos?.openSettings||window.__wux?.openSettings)('window-glass'));await pg.waitForTimeout(600);
    const deep=await pg.evaluate(()=>({tab:[...document.querySelectorAll('.cs-tabs [aria-selected="true"]')].filter(e=>e.getClientRects().length).map(e=>e.dataset.stTab)[0],glass:!![...document.querySelectorAll('[data-wg-range]')].find(e=>e.getClientRects().length)}));
    r.deepLink=deep;assert.deepEqual(deep,{tab:'window',glass:true},`${label}: deep link opens the Window tab`);
    await tap('[data-st-tab="skins"]');
    if(v.w>=1100){ // the wide desktop shows the list and the page side by side
     await pg.waitForTimeout(1500);await vis('[data-st-search]').fill('opacity');await pg.waitForTimeout(900);
     const found=await pg.evaluate(()=>[...document.querySelectorAll('.st-index [data-st-page]')].filter(e=>e.getClientRects().length).map(b=>b.dataset.stPage));
     await vis('[data-st-search]').fill('');await pg.waitForTimeout(600);
     r.search=found;assert.ok(found.includes('appearance'),`${label}: search finds Window opacity under Appearance ${found}`);
     if(!(await pg.locator('[data-stgroup="look"]:visible').count()))await tap('.st-index [data-st-page="appearance"]');
     if(!(await pg.locator('[data-st-tab="skins"][aria-selected="true"]:visible').count()))await tap('[data-st-tab="skins"]');
    }
    const before=await pg.evaluate(()=>window.WosSkin.current);
    // Edit (inactive skin): prefilled; Cancel and Esc write nothing.
    await tap('.cs-edit[data-ownskin-edit="work"]');
    const ed=await pg.evaluate(()=>({name:document.querySelector('[data-skin-edit-name]')?.value,base:document.querySelector('[data-skin-edit-base]')?.value,focus:document.activeElement?.matches('[data-skin-edit-name]')}));
    r.edit=ed;assert.deepEqual(ed,{name:'Work look',base:'grove',focus:true},`${label}: prefilled`);
    await shot('edit');
    await tap('[data-skin-edit-cancel]');assert.equal(await pg.locator('[data-skin-edit]').count(),0,`${label}: Cancel closes`);
    await tap('.cs-edit[data-ownskin-edit="work"]');await pg.keyboard.press('x');await pg.keyboard.press('Escape');await pg.waitForTimeout(400);if(await pg.locator('[data-skin-edit]').count()){await pg.keyboard.press('Escape');await pg.waitForTimeout(400);}
    assert.equal(await pg.locator('[data-skin-edit]').count(),0,`${label}: Esc closes`);
    assert.deepEqual(skinWrites,[],`${label}: open/cancel/Esc wrote nothing`);
    // A failed save keeps the sheet and says why.
    box.failPatch=true;
    await tap('.cs-edit[data-ownskin-edit="work"]');await vis('[data-skin-edit-name]').fill('Work two');
    await pg.locator('[data-skin-edit-base]:visible').selectOption('tide');await pg.waitForTimeout(300);
    await tap('[data-skin-edit-save]');await pg.waitForTimeout(500);
    const failed=await pg.evaluate(()=>({open:!!document.querySelector('[data-skin-edit]'),alert:document.querySelector('[data-skin-edit] [role="alert"]')?.textContent||'',name:document.querySelector('[data-skin-edit-name]')?.value}));
    r.failed=failed;assert.ok(failed.open&&/500/.test(failed.alert)&&failed.name==='Work two',`${label}: failed save kept ${JSON.stringify(failed)}`);
    box.failPatch=false;skinWrites.length=0;
    await tap('[data-skin-edit-save]');await pg.waitForTimeout(800);
    assert.equal(await pg.locator('[data-skin-edit]').count(),0,`${label}: saved and closed`);
    assert.deepEqual(skinWrites,[{m:'PATCH',p:'/wizard/v1/skins/work',body:{name:'Work two',base:'tide'}}],`${label}: one PATCH by id ${JSON.stringify(skinWrites)}`);
    const saved=await pg.evaluate(()=>({active:window.WosMySkin.active?.id||null,cur:window.WosSkin.current,name:document.querySelector('[data-ownskin-row="work"] .cs-nm')?.textContent}));
    r.saved=saved;assert.deepEqual(saved,{active:null,cur:before,name:'Work two'},`${label}: inactive skin not worn`);
    assert.deepEqual(box.skins.find(s=>s.id==='work').files,['skin.css','bg.webp'],`${label}: files kept`);
    // Right-click (desktop) on an inactive skin: Edit skin / Delete skin, not worn; Delete, confirm, Undo.
    skinWrites.length=0;
    const del=async how=>{
     if(how==='menu'){await tap('[data-ownskin="night"]','right');const menu=await pg.evaluate(()=>[...document.querySelectorAll('.cs-menu [role="menuitem"]')].map(b=>b.textContent.trim()));assert.deepEqual(menu,['Edit skin','Delete skin'],`${label}: menu ${menu}`);const fill=await pg.evaluate(()=>getComputedStyle(document.querySelector('.cs-menu')).backgroundColor);r.menuFill=fill;assert.ok(!/^(transparent|rgba\([^)]*,\s*0(\.\d+)?\))$/.test(fill),`${label}: the menu is painted solid (${fill})`);assert.equal(await pg.evaluate(()=>window.WosMySkin.active?.id||null),box.active,`${label}: right-click does not wear`);await shot('menu-open');await tap('.cs-menu [data-ownskin-delete="night"]');}
     else{await tap('.cs-edit[data-ownskin-edit="night"]');await tap('[data-skin-edit-delete]');}
     const t=await pg.evaluate(()=>document.querySelector('#skin-remove-title')?.textContent);assert.equal(t,'Remove Night look?',`${label}: same confirm`);
     await shot('confirm-'+how);await tap('[data-skin-remove-confirm]');await pg.waitForTimeout(800);
    };
    if(!phone){
     await del('menu');
     assert.equal(await pg.evaluate(()=>window.WosSkin.current),before,`${label}: inactive deletion leaves the choice`);
     assert.ok(!box.skins.some(s=>s.id==='night'),`${label}: deleted`);
     await tap('[data-skin-undo]');await pg.waitForTimeout(800);
     assert.ok(box.skins.some(s=>s.id==='night'),`${label}: Undo restored`);
     // Right-click Edit skin opens the sheet without wearing it.
     await tap('[data-ownskin="night"]','right');await tap('.cs-menu [data-ownskin-edit="night"]');
     assert.equal(await pg.evaluate(()=>document.querySelector('[data-skin-edit-name]')?.value),'Night look',`${label}: menu Edit opens the sheet`);
     await pg.keyboard.press('Escape');await pg.waitForTimeout(300);if(await pg.locator('[data-skin-edit]').count()){await pg.keyboard.press('Escape');await pg.waitForTimeout(400);}
     assert.equal(await pg.locator('[data-skin-edit]').count(),0,`${label}: Esc closes the menu's sheet`);
    }
    // Wear by tapping the row, then delete the worn one: falls back to its base.
    await tap('[data-ownskin="night"]');await pg.waitForTimeout(600);
    assert.equal(await pg.evaluate(()=>window.WosMySkin.active?.id),'night',`${label}: tapping the row wears it`);
    await del('edit');
    const worn=await pg.evaluate(()=>({active:window.WosMySkin.active?.id||null,cur:window.WosSkin.current}));
    r.wornDelete=worn;assert.deepEqual(worn,{active:null,cur:'obsidian'},`${label}: worn deletion falls back to its base`);
    await tap('[data-skin-undo]');await pg.waitForTimeout(800);
    assert.equal(await pg.evaluate(()=>window.WosMySkin.active?.id),'night',`${label}: Undo wears it again`);
    // A failed delete keeps the skin.
    box.failDelete=true;await del('edit');box.failDelete=false;
    assert.ok(await pg.locator('[data-ownskin-row="night"]').count(),`${label}: failed delete keeps the row`);
    await pg.evaluate(()=>{const c=document.querySelector('[data-skin-remove-cancel]');c?.click();});await pg.waitForTimeout(300);
    // Reload: the saved name and the peers are as they were.
    await pg.evaluate(()=>sessionStorage.removeItem('qa.boot'));
    await boot();await openLook();
    const after=await pg.evaluate(()=>[...document.querySelectorAll('[data-ownskin-row] .cs-nm')].map(e=>e.textContent));
    r.afterReload=after;assert.deepEqual(after,['Work two','Night look'],`${label}: kept after reload`);
    await shot('after');
   }
   r.errors=errors;r.writes=writes;
   assert.deepEqual(errors,[],`${label}: page errors`);
   report.push(r);await ctx.close();
  }
  console.log(JSON.stringify(report,null,1));
  console.log(`PASS ${report.length} cases`);
 }catch(e){console.log(JSON.stringify(report,null,1));console.log(JSON.stringify(r_last));console.log('FAIL',e.message);process.exitCode=1;}
 finally{await browser.close();}
})();
