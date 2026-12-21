const QA_ROOT = require('node:path').resolve(__dirname, '../..'); // repo root (this script lives in qa/scripts/)
// Candidate shell screenshots + real picker/hold regression. CI or approved Forum worker only.
// QA_PREVIEW_URL can target the delivered private route; otherwise starts the same synthetic preview origin.
const { chromium } = require('../../tools/qa-playwright.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const out = process.env.QA_SHOTS || path.join(QA_ROOT, 'qa-results/backgrounds-orb');
fs.mkdirSync(out,{recursive:true});
let origin=process.env.QA_PREVIEW_URL, server, browser;
const cases=[],errors=[];
const record=(name,value=true)=>{assert.ok(value,name);cases.push({name,pass:true});console.log('PASS',name);};
const shot=(p,name)=>p.screenshot({path:path.join(out,name+'.png')});
// Compact Settings (wizard-ux issue 3183, on for everyone): Skins, Background (Mode + the cards) and Window are
// separate Look tabs now; switch tabs explicitly before touching a control that moved onto one of them.
const tab=(p,name)=>p.locator(`[data-st-tab="${name}"]`).click();
// Include resolved layout colours: inline tokens alone missed the photo CSS swap.
const paletteState=p=>p.evaluate(()=>{
  const s=getComputedStyle(document.documentElement),tokens={};
  for(const k of Array.from(s).sort()) if(/^--(?:wz-|ink|glass|line|bg$|violet|cyan|sk-win|sk-bar|sk-line|aad-)/.test(k)) tokens[k]=s.getPropertyValue(k).trim();
  const panel=document.getElementById('dsettings'),c=panel&&getComputedStyle(panel);
  return {skin:document.documentElement.dataset.skin,scheme:s.colorScheme,tokens,panel:c&&{bg:c.backgroundColor,color:c.color}};
});
// CSS Color 4 serializes color-mix differently by palette. Test rendered alpha, not a string format.
async function surfaces(p, selector) {
  return p.locator(selector).evaluateAll(ns => {
    const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');
    return ns.map(n=>{const bg=getComputedStyle(n).backgroundColor;x.clearRect(0,0,1,1);x.fillStyle=bg;x.fillRect(0,0,1,1);return {id:n.id,classes:n.className,bg,alpha:x.getImageData(0,0,1,1).data[3]};});
  });
}
const ready=p=>p.waitForFunction(()=>window.WosSkin && window.WosExperience && !WosExperience.state.busy && (window.__wux || window.__wos),null,{timeout:30000});
async function main(){
  if(!origin){
    origin='http://127.0.0.1:9376';
    server=spawn(process.execPath,['tools/qa-origin.cjs','9376'],{cwd:QA_ROOT,env:{...process.env,QA_SAMPLE_BG_ORB:'1'},stdio:['ignore','inherit','inherit']});
    let response;for(let i=0;i<40;i++){try{response=await fetch(origin+'/__preview/receipt');if(response.ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    assert.ok(response?.ok,'synthetic origin bound');
  }
  browser=await chromium.launch({executablePath:process.env.QA_CHROME || undefined});
  const desktop=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:true});
  const p=await desktop.newPage();p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(origin+'/wizard-os-home/?shell=desktop&view=skin');await ready(p);
  await tab(p,'background');await p.waitForSelector('[data-bgpick="living"]');
  record('fresh desktop starts on living canvas',await p.evaluate(()=>WosSkin.wallpaper==='living'));
  for(const [palette,image] of [['nebula','lake'],['grove','landscapes']]){
    await tab(p,'skins');await p.locator(`[data-skinpick="${palette}"]`).click();
    await p.waitForFunction(id=>WosSkin.current===id,palette);
    await tab(p,'background');await p.locator('[data-bgpick="living"]').click();await p.waitForTimeout(350);
    const canvasPalette=await paletteState(p);await shot(p,'desktop-'+palette+'-living-picker');
    await p.locator(`[data-bgpick="${image}"]`).click();
    await p.waitForFunction(([id,img])=>WosSkin.current===id&&WosSkin.wallpaper===img,[palette,image]);
    await p.waitForFunction(()=>{const c=document.getElementById('skinA');if(!c?.width||+c.style.opacity<.9)return false;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let min=255,max=0;for(let i=0;i<d.length;i+=Math.max(4,Math.floor(d.length/400/4)*4)){min=Math.min(min,d[i]);max=Math.max(max,d[i]);}return max-min>20;});
    assert.deepEqual(await paletteState(p),canvasPalette,palette+': image and canvas keep identical resolved colours');
    record(palette+': real Background card preserves resolved palette and paints an image');
    const panels=await surfaces(p,'.win:visible, #dsettings:visible');console.log('PANELS',palette,JSON.stringify(panels));
    await shot(p,'desktop-'+palette+'-'+image+'-picker');
    record(palette+': text windows are fully opaque',panels.length>0&&panels.every(c=>c.alpha===255));
    await p.evaluate(()=>{__wux.closeSettings();__wux.goHome();});
    const homePanels=await surfaces(p,'.home-card:visible, .home .rs-widget:visible');console.log('HOME PANELS',palette,JSON.stringify(homePanels));
    record(palette+': Home text panels are fully opaque',homePanels.length>0&&homePanels.every(c=>c.alpha===255));
    await shot(p,'desktop-'+palette+'-'+image+'-home');
    await p.reload();await ready(p);
    record(palette+': selection survives reload',await p.evaluate(img=>WosSkin.wallpaper===img,image));
    await p.evaluate(()=>__wux.openSettings('look'));await tab(p,'background');await p.waitForSelector('[data-bgpick="living"]');
  }
  // Every Wizard palette, every shared background, real Settings controls.
  for(const palette of ['nebula','grove','tide','ember','signal']){
    await tab(p,'skins');await p.locator(`[data-skinpick="${palette}"]`).click();
    await tab(p,'background');await p.locator('[data-bgpick="living"]').click();await p.waitForTimeout(350);
    const expected=await paletteState(p);
    for(const image of await p.evaluate(()=>WosSkin.wallpapers.map(w=>w.id))){
      await p.locator(`[data-bgpick="${image}"]`).click();await p.waitForTimeout(250);
      assert.deepEqual(await paletteState(p),expected,palette+' / '+image);
    }
    record(palette+': every background has identical resolved colour tokens and Settings material');
  }
  await tab(p,'skins');await p.locator('[data-skinpick="grove"]').click();
  await tab(p,'background');await p.locator('[data-bgpick="living"]').click();
  record('Living canvas restores scenery without changing color',await p.evaluate(()=>WosSkin.current==='grove'&&WosSkin.wallpaper==='living'&&!document.documentElement.hasAttribute('data-image-background')));
  await tab(p,'skins');await p.locator('[data-skinpick="obsidian"]').click();await tab(p,'background');await p.waitForSelector('[data-bgpick="sea"]');
  await p.locator('[data-bgpick="sea"]').click();await p.waitForFunction(()=>WosSkin.current==='landscapes'&&WosSkin.wallpaper==='sea');
  await p.waitForTimeout(800);await shot(p,'desktop-mizel-sea-picker');
  await p.evaluate(()=>{__wux.closeSettings();__wux.goHome();});await shot(p,'desktop-mizel-sea-home');
  record('Mizel keeps its existing Background/Mode picker and independent preference');
  await p.evaluate(()=>__wux.openSettings('look'));await tab(p,'background');await p.locator('[data-skinmode="light"]').click();
  await p.waitForFunction(()=>WosSkin.current==='landscapes-light'&&WosSkin.wallpaper==='sea');record('Mizel light mode preserves chosen image');
  await tab(p,'skins');await p.locator('[data-skinpick="grove"]').click();await tab(p,'background');await p.waitForSelector('[data-bgpick="living"]');
  record('switching back to Wizard keeps living-canvas reset',await p.evaluate(()=>WosSkin.wallpaper==='living'));
  await p.locator('[data-bgpick="lake"]').click();
  await tab(p,'window');await p.locator('[data-desktop-view="ai-apps"]').click();
  await p.waitForFunction(()=>WosExperience.desktopView==='ai-apps'&&!WosExperience.state.busy);
  await p.evaluate(()=>__wux.closeSettings());await p.waitForTimeout(500);
  record('default desktop AI apps view retains chosen Wizard background',await p.evaluate(()=>WosSkin.wallpaper==='lake'&&document.documentElement.hasAttribute('data-image-background')));
  const sidePanels=await surfaces(p,'.aad-side:visible, .aad-vt:visible');
  record('AI apps text sidebars are fully opaque',sidePanels.length===2&&sidePanels.every(c=>c.alpha===255));
  await shot(p,'desktop-grove-lake-ai-apps');
  for(const palette of ['nebula','grove']){
    await p.evaluate(id=>{WosSkin.set(id);WosSkin.setWallpaper('living');},palette);await p.waitForTimeout(350);
    const expected=await paletteState(p),panelBefore=await surfaces(p,'.aad-side:visible, .aad-vt:visible');
    await shot(p,'desktop-'+palette+'-living-ai-apps');
    for(const image of await p.evaluate(()=>WosSkin.wallpapers.map(w=>w.id))){
      await p.evaluate(id=>WosSkin.setWallpaper(id),image);await p.waitForTimeout(250);
      assert.deepEqual(await paletteState(p),expected,palette+' AI apps / '+image);
      assert.deepEqual(await surfaces(p,'.aad-side:visible, .aad-vt:visible'),panelBefore);
    }
    await p.evaluate(()=>WosSkin.setWallpaper('lake'));await p.waitForTimeout(350);
    await shot(p,'desktop-'+palette+'-lake-ai-apps-palette');
    record(palette+': AI apps palette and opaque sidebars match canvas for every background');
  }
  const phone=await browser.newContext({viewport:{width:412,height:892},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:true,userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'});
  const q=await phone.newPage();q.on('pageerror',e=>errors.push(String(e)));
  await q.goto(origin+'/wizard-os-home/?shell=phone');await ready(q);await q.waitForFunction(()=>window.WizCore?.phoneSections?.on());
  record('phone starts with no radial activation tweak',await q.evaluate(()=>!WosExperience.state.tweaks.some(t=>t.id==='wizard/orb-radial')));
  await q.evaluate(()=>__wos.openSheet('settings'));await q.locator('[data-st-page="appearance"]').click();await tab(q,'background');
  record('phone Wizard background behaviour is unchanged',await q.locator('[data-bgpick]').count()===0);
  await q.evaluate(()=>__wos.closeSheets());
  // The phone's four-section bar retires the radial Orb switcher (wizard-ux#1958): a hold is the plain hold-to-command.
  await q.evaluate(()=>{localStorage.setItem('wos.orbSwitcher.v1',JSON.stringify({pins:['preview-notes','preview-calendar']}));navigator.mediaDevices&&(navigator.mediaDevices.getUserMedia=()=>new Promise(()=>{}));});
  const cdp=await phone.newCDPSession(q);
  const orb=await q.locator('#orbWrap').boundingBox();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:orb.x+orb.width/2,y:orb.y+orb.height/2,id:1}]});
  await q.waitForTimeout(700);
  record('physical phone hold is a command, never the radial',await q.evaluate(()=>!document.querySelector('.wor')&&!window.WosOrbSwitcher?.isOpen&&__wos.voice==='command'));
  await shot(q,'phone-nebula-hold-command');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await q.waitForTimeout(300);
  await q.evaluate(()=>__wos.cancelVoice(true));
  await q.reload();await ready(q);record('saved radial pins stay untouched',await q.evaluate(()=>JSON.parse(localStorage.getItem('wos.orbSwitcher.v1')).pins.join(',')==='preview-notes,preview-calendar'&&!window.WosOrbSwitcher?.available));
  record('zero unexpected page errors',errors.length===0);
  const receipt=await (await fetch(origin+'/__preview/receipt')).json();record('no sends or runs admitted',receipt.synthetic&&receipt.upstream===false&&receipt.runs===0);
  record('server refuses real mutation path',(await fetch(origin+'/wizard/hermes/v1/runs',{method:'POST',body:'{}'})).status===403);
  await desktop.close();await phone.close();
}
main().catch(e=>{console.error(e);errors.push(String(e));process.exitCode=1;}).finally(async()=>{
  if(browser)await browser.close();if(server)server.kill();
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({cases,pass:cases.length,errors,origin,sha:process.env.GITHUB_SHA||process.env.PREVIEW_SHA||null},null,2));
});
