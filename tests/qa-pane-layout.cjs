'use strict';
// Real shell, synthetic origin, no owner reads or sends. The AI apps desktop's panes as the core pane geometry
// (core/pane-layout.js) places them, with the Apps column on the left as its 56 px strip (wizard-ux issue 2237): AI
// chats alone, one app at a time, AI chats beside an app (right-click › Open in split view; the 1/3 and 2/3 ratios),
// and two apps side by side. (The old right-hand column's pinned baseline went with the switch wizard/app-rail.)
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', origin = 'https://panes.test';
const out = process.env.QA_OUT || 'pane-layout-evidence'; fs.mkdirSync(out, { recursive: true });
const selectors = { side: '.aad-side', dock: '.aad-vt', chat: '#stage > .wsp[data-aad-role="chat"]', app: '#stage > .wsp[data-aad-role="app"]', header: '.aad-ptop', ctop: '.aad-ctop' };
(async () => {
 const browser = await chromium.launch({ ...(process.env.QA_CHROME ? { executablePath: process.env.QA_CHROME } : {}) });
 let page;
 const report = { cases: [] };
 try {
  for (const skin of ['nebula', 'sepia']) {
   {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    const writes = [], runs = [], errors = [];
    await context.routeWebSocket('**/*', ws => ws.close());
    await context.addInitScript(skin => {
     if (window !== top) return;
     for (const [k,v] of Object.entries({ 'wos.shell':'desktop', 'wos.desktop-view.v1':'ai-apps', 'wos.coached':'true', 'wos.tour.v1':'true', 'wos.welcome.v1':'done', 'wos.skin':skin,
      'wos.skin-tweaks.v1':JSON.stringify({version:1,preset:'none',off:{},mix:{}}) })) localStorage.setItem(k,v);
    }, skin);
    await context.route('**/*', async r => {
     const q = r.request(), u = new URL(q.url());
     if (u.origin !== origin) return r.abort();
     if (u.pathname.includes('/v1/runs')) { runs.push(u.pathname); return r.abort(); }
     if (!['GET','HEAD'].includes(q.method())) { writes.push(q.method()+' '+u.pathname); return r.fulfill({status:403,json:{error:'QA refuses all writes'}}); }
     if ([prefix+'store/index.html',prefix+'agents/index.html'].includes(u.pathname)) return r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{background:#fff;color:#111}</style><h1>Synthetic app</h1><input value="unsent">'});
     if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({json:{migrations:{'launcher-seed-v1':true}}});
     if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({json:{ data:[{id:'qa-thread',title:'Synthetic chat',status:'completed',updatedAt:'2026-11-05T00:00:00Z'}],has_more:false }});
     if (u.pathname.startsWith('/wizard/')) return r.fulfill({json:ownerRead(u.pathname)});
     if (u.pathname.startsWith(prefix)) {
      const f = decodeURIComponent(u.pathname.slice(prefix.length) || 'index.html'), root = path.join(repo,'web'), abs = path.resolve(root,f);
      if (abs.startsWith(root+path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
       return r.fulfill({path:abs});
      }
     }
     return r.fulfill({json:{apps:[],agents:[],sessions:[],connected:false}});
    });
    page = await context.newPage(); page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+prefix+'desktop.html');
    await page.waitForFunction(()=>window.__wux && document.documentElement.dataset.aiApps==='desktop' && !WosWelcome.active && !WosExperience.state.busy && document.querySelector('.ch-compose'));
    const settle = async () => { await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running' && Number.isFinite(a.effect?.getComputedTiming().endTime))); await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))); };
    const boxes = () => page.evaluate(selectors => Object.fromEntries(Object.entries(selectors).map(([k,s])=>{ const n=document.querySelector(s); if(!n) return [k,null]; const b=n.getBoundingClientRect(); return [k,{x:b.x,y:b.y,width:b.width,height:b.height}]; })), selectors);
    const STRIP = 56, W = 1440, near = (a, b) => Math.abs(a - b) <= 1/64;
    const state = () => page.evaluate(() => window.WosAppRail?.state || null);
    await page.waitForFunction(() => window.WosAppRail?.state);
    await page.mouse.move(900, 500); await settle();   // (the pointer off the strip: hover slides the column out)
    // AI chats alone: the strip on the left, the chats sidebar right after it
    const home = await boxes(); report.cases.push({ skin, home });
    assert.deepEqual([home.dock.x, home.dock.width], [0, STRIP], 'the Apps column: the 56 px strip on the left edge');
    assert.ok(near(home.side.x, STRIP), 'the chats sidebar right after the strip: ' + JSON.stringify(home.side));
    await page.evaluate(()=>__wux.openThread('qa-thread'));
    await page.waitForFunction(()=>document.documentElement.hasAttribute('data-aad-chat'));
    await settle(); const chat = await boxes(); report.cases.push({ skin, chat });
    assert.ok(near(chat.chat.x, chat.side.x + chat.side.width) && near(chat.chat.x + chat.chat.width, W), 'the chat fills the rest: ' + JSON.stringify(chat.chat));
    // one app at a time: the app fills the main area right of the strip
    await page.evaluate(()=>__wux.openApp(WizCore.apps('desktop').APP['app-store']));
    await page.frameLocator('iframe[src*="/store/index.html"]').locator('input').waitFor();
    await settle(); const one = await boxes(); report.cases.push({ skin, one });
    assert.ok(near(one.app.x, STRIP) && near(one.app.width, W - STRIP), 'one app fills the main area: ' + JSON.stringify(one.app));
    assert.equal(await page.locator(selectors.side).isVisible(), false, 'no fixed chats column beside it');
    // AI chats beside the app (from AI chats, Open in split view): the chats-plus-app layout, as the core geometry says
    await page.evaluate(() => WosAppRail.pick('wizard')); await settle();
    await page.evaluate(() => WosAppRail.openSplit('app-store'));
    await page.waitForFunction(() => WosAppRail.state?.left === 'wizard' && WosAppRail.state?.right === 'app-store' && document.documentElement.hasAttribute('data-aad-split'));
    await page.evaluate(()=>__wux.openThread('qa-thread')); await page.waitForFunction(()=>document.documentElement.hasAttribute('data-aad-chat'));
    await settle();
    for (const patch of [{}, {ratio:'1/3'}, {ratio:'2/3'}]) {
     if (Object.keys(patch).length) { await page.evaluate(p=>WizCore.panes.set(p),patch); await settle(); }
     const actual = await boxes();
     const expected = await page.evaluate(STRIP => {
      const root=document.documentElement, s=getComputedStyle(root), px=k=>parseFloat(s.getPropertyValue(k)), m=WizCore.panes.get();
      return WizCore.panes.geometry({ ...m, side:'start', dock:{ ...m.dock, edge:'start' }, slots:m.slots.filter(x=>x!=='app2'), app2:null },{width:innerWidth,height:innerHeight},{sideWidth:root.dataset.aadSide==='open'?px('--aad-side-w'):52,dockWidth:STRIP,appWidth:px('--aad-app-px'),chatOn:true,appOn:true});
     }, STRIP);
     for (const [id,want] of Object.entries({side:expected.sidebar,dock:expected.dock,chat:expected.panes.chats,app:expected.panes.app})) {
      for (const k of ['x','width']) assert.ok(Math.abs(actual[id][k]-want[k])<=1/64,JSON.stringify(patch)+' '+id+' '+k+' '+JSON.stringify({actual:actual[id],want}));
     }
     assert.ok(near(actual.app.x + actual.app.width, W), 'the app at the right edge');
     const rects=['side','dock','chat','app'].map(k=>actual[k]);
     for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++)assert.ok(Math.min(rects[i].x+rects[i].width,rects[j].x+rects[j].width)-Math.max(rects[i].x,rects[j].x)<=1/64,'no pane overlap');
     report.cases.push({skin,patch,actual,expected});
    }
    await page.evaluate(()=>WizCore.panes.set({ratio:null})); await settle();
    await page.screenshot({path:path.join(out,skin+'-chats-and-app.png')});
    await page.evaluate(()=>WosSkin.set(WosSkin.current==='nebula'?'sepia':'nebula')); await settle();
    assert.equal(await page.frameLocator('iframe[src*="/store/index.html"]').locator('input').inputValue(),'unsent','skin switch retains app');
    await page.evaluate(skin=>WosSkin.set(skin),skin); await settle();
    // two apps side by side: the main area halved right of the strip
    await page.locator('[data-rail-close="left"]').click(); await settle();
    await page.waitForFunction(() => WosAppRail.state && !WosAppRail.state.split);
    await page.evaluate(()=>__wux.openApp(WizCore.apps('desktop').APP.agents)); await settle();
    await page.evaluate(() => WosAppRail.openSplit('app-store'));
    await page.waitForFunction(()=>document.querySelector('#stage > .wsp[data-aad-role="app2"]') && WosAppRail.state?.split);
    await settle();
    assert.equal(await page.frameLocator('iframe[src*="/store/index.html"]').locator('input').inputValue(),'unsent');
    const second=await page.locator('#stage > .wsp[data-aad-role="app2"]').boundingBox(), two=await boxes();
    assert.ok(near(two.app.x, STRIP) && near(two.app.x+two.app.width, second.x) && near(second.x+second.width, W) && Math.abs(two.app.width-second.width)<=1, 'two apps, half each: ' + JSON.stringify([two.app, second]));
    report.cases.push({ skin, chatBehind: two.chat });
    // (the Chats desk may stay laid out behind them; the two apps are what shows and takes the pointer)
    const top = await page.evaluate(([a, b]) => [a, b].map(r => { const n = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return n?.closest('#stage > .wsp')?.dataset.aadRole || n?.tagName; }), [two.app, second]);
    assert.deepEqual(top, ['app', 'app2'], 'the two apps are on top: ' + JSON.stringify(top));
    report.cases.push({skin,two:two.app,second});
    await page.screenshot({path:path.join(out,skin+'-two-apps.png')});
    assert.deepEqual(errors,[]); assert.deepEqual(runs,[]);
    assert.ok(writes.every(w=>w==='PUT /wizard/thread-seen'),'only explicitly refused read receipts: '+JSON.stringify(writes));
    report.cases.push({skin,writes,runs,errors});
    await context.close();
   }
  }
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log('PASS the strip, AI chats, one app, AI chats beside an app (1/3, 2/3), two apps; two skins; no sends');
 } catch(e) { await page?.screenshot({path:path.join(out,'failure.png')}).catch(()=>{}); fs.writeFileSync(path.join(out,'partial-report.json'),JSON.stringify(report,null,2)); throw e; }
 finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
