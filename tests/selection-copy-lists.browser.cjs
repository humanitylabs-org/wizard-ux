/* Browser proof for wizard-ux#2180: copying a selected part of a chat reply keeps its list numbers and bullets.
 * Chrome's Selection.toString() drops CSS list markers, so a selection over a heading and a numbered list pasted as
 * unlabeled paragraphs. Real chat-kit.js (Markdown + rich copy) and sel-menu.js in Chromium, phone and desktop sizes.
 * Checks: the menu's Copy (text/plain and text/html), Share and Quote; keyboard copy (Ctrl+C); a selection that starts
 * mid-list keeps the items' real numbers; <ol start>; bullets; words inside one item get no marker; text hidden in the
 * bubble never leaks into the copy; a selection outside a message keeps the browser's own copy.
 * QA_WEB=<other checkout>/web runs it against another tree (main: QA_EXPECT=broken). */
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('fs'),path=require('path'),http=require('http');
const WEB=process.env.QA_WEB?path.resolve(process.env.QA_WEB):path.resolve(__dirname,'..','web');
const BROKEN=process.env.QA_EXPECT==='broken';
const SHOTS=process.env.QA_SHOTS||'';
const links=[...fs.readFileSync(path.join(WEB,'index.html'),'utf8').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
const REPLY=['## When to start ads','','1. Let it run organically first: 48 hours.','2. Promote only if the first post lands.','3. Keep the budget small.','4. Stop if nothing moves.','','Then:','','- watch the replies','- **answer** every one','','5. Five comes after a break.','6. Six follows.'].join('\n');
// route: '' (main Wizard thread) or a routed agent thread (host-profile, container, restricted): same message markup,
// renderThread only adds `.agent` and the agent colour.
const ROUTES=['host-profile','container','restricted'];
const PAGE=(shell,route)=>`<!doctype html><html data-shell="${shell}" data-layout="ai-apps" data-skin="nebula"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${links.map(h=>`<link rel="stylesheet" href="/${h}">`).join('\n')}
<style>body{background:#111}.ch-thread{padding-top:90px}.qa-hidden{display:none}</style>
<script>window.__tell=[];window.__toasts=[];window.__shared=[];window.__quoted=[];
window.WizardOSNative={selection:s=>window.__tell.push(s),shareText:(t)=>{window.__shared.push(t);return JSON.stringify({status:'shared'});}};
window.__wos={toast:(i,t)=>window.__toasts.push(t),chats:{insertText:(w,q)=>{window.__quoted.push(q);return true;},lookupScope:()=>({private:true})}};</script>
<script src="/core/chat-kit.js"></script><script src="/core/sel-menu.js"></script></head><body>
<div data-chats="w1"><div data-part="thread" class="ch-thread${route?' agent':''}"${route?` data-route="${route}" style="--agc:#7aa2ff"`:''}><div class="ch-msgs">
<div class="msg a"><div class="bub md-doc" id="m1"></div><div class="mmeta" id="meta1"><span class="t">14:57</span> STATUS-LINE</div></div>
<div class="msg u"><div class="bub" id="m2">My own question</div></div>
<p id="outside">Text outside any message.</p>
</div></div></div>
<script>document.getElementById('m1').innerHTML=WosChat.md(${JSON.stringify(REPLY)});
document.querySelector('#m1 h2,#m1 h3,#m1 p').insertAdjacentHTML('beforeend','<span class="qa-hidden">SECRET-HIDDEN</span>');</script>
</body></html>`;
const MIME={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x'),p=u.pathname;
  if(p==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(PAGE(u.searchParams.get('shell')==='desktop'?'desktop':'phone',ROUTES.find(r=>r===u.searchParams.get('route'))||''));}
  const file=path.join(WEB,p);
  if(file.startsWith(WEB+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()){res.setHeader('Content-Type',MIME[path.extname(file)]||'application/octet-stream');return res.end(fs.readFileSync(file));}
  res.statusCode=404;res.end();
});
// Every clipboard write in the page, whichever path made it (copy event, async Clipboard API, textarea fallback).
const RECORD=`(()=>{window.__clip=[];const set=DataTransfer.prototype.setData;DataTransfer.prototype.setData=function(t,v){window.__clip.push({type:t,value:String(v)});return set.call(this,t,v);};
  const cw=navigator.clipboard&&navigator.clipboard.writeText&&navigator.clipboard.writeText.bind(navigator.clipboard);if(cw)navigator.clipboard.writeText=t=>{window.__clip.push({type:'text/plain',value:String(t),via:'writeText'});return Promise.resolve();};
  if(navigator.clipboard&&navigator.clipboard.write)navigator.clipboard.write=async items=>{for(const it of items)for(const t of it.types)window.__clip.push({type:t,value:await (await it.getType(t)).text(),via:'write'});};
  const ex=document.execCommand.bind(document);document.execCommand=(c,...a)=>{if(c==='copy'){const ae=document.activeElement;if(ae&&ae.tagName==='TEXTAREA')window.__clip.push({type:'text/plain',value:ae.value,via:'textarea'});}return ex(c,...a);};})()`;
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const results=[];
  try{
  for(const [shell,route] of [['phone',''],['desktop',''],['phone','host-profile'],['desktop','container'],['phone','restricted']]){
    const check=(cond,name,extra)=>results.push([!!cond,`${shell} ${route||'main'}: `+name,extra]);
    const vp=shell==='phone'?{width:412,height:892}:{width:1280,height:900};
    const ctx=await browser.newContext({viewport:vp,isMobile:shell==='phone',hasTouch:shell==='phone',deviceScaleFactor:shell==='phone'?2:1,permissions:['clipboard-read','clipboard-write']});
    const page=await ctx.newPage();await page.addInitScript(RECORD);
    const errs=[];page.on('pageerror',e=>errs.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?shell=${shell}&route=${route}`);await page.waitForFunction(()=>window.WosSelMenu&&window.WosChat);
    // Select from a node+offset to a node+offset; nodes found by text inside #m1.
    const select=(a,ao,b,bo)=>page.evaluate(([a,ao,b,bo])=>{const root=document.getElementById('m1');const find=s=>{const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);for(let n;(n=w.nextNode());)if(n.data.includes(s))return n;throw new Error('no text '+s);};
      const an=find(a),bn=find(b);const r=document.createRange();r.setStart(an,ao<0?an.length+ao+1:ao);r.setEnd(bn,bo<0?bn.length+bo+1:bo);const s=getSelection();s.removeAllRanges();s.addRange(r);return String(s);},[a,ao,b,bo]);
    const menuOpen=()=>page.waitForFunction(()=>window.WosSelMenu.state.open,null,{timeout:3000}).then(()=>true,()=>false);
    const tap=id=>page.evaluate(id=>document.querySelector(`.selmenu [data-sm="${id}"]`).click(),id);
    const clip=()=>page.evaluate(()=>window.__clip.splice(0));
    const plain=c=>(c.filter(x=>x.type==='text/plain').pop()||{}).value||'';
    const html=c=>(c.filter(x=>x.type==='text/html').pop()||{}).value||'';

    // 1 heading + two numbered items, menu Copy
    const raw=await select('When to start ads',0,'Promote only',-1);
    check(!/^1\. /m.test(raw),'(setup) Chrome\'s own selection text has no numbers',raw);
    check(await menuOpen(),'selection menu opens');
    await clip();await tap('copy');await page.waitForTimeout(150);
    let c=await clip();let t=plain(c);
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,`selection-copy-${shell}-${route||'main'}.png`)});
    check(/When to start ads\n+1\. Let it run organically first: 48 hours\.\n2\. Promote only if the first post lands\./.test(t),'menu Copy: text/plain keeps "1. " and "2. " under the heading',t);
    check(!/SECRET-HIDDEN/.test(t)&&!/SECRET-HIDDEN/.test(html(c)),'menu Copy: hidden text in the bubble never leaks',{t,h:html(c)});
    check(/1\. Let it run/.test(html(c))&&/2\. Promote only/.test(html(c))&&/When to start ads/.test(html(c)),'menu Copy: text/html carries the heading and the numbered items',html(c));
    check(!/class=|style=/.test(html(c)),'menu Copy: text/html is clean (no classes or styles)',html(c));
    check(await page.evaluate(()=>getSelection().isCollapsed),'menu Copy lets go of the selection');

    // 2 a selection that starts in item 2 keeps the real numbers (2., 3.), not 1., 2.
    await select('Promote only',3,'Keep the budget',4);await menuOpen();await clip();await tap('copy');await page.waitForTimeout(150);
    t=plain(await clip());
    check(/^2\. mote only if the first post lands\.\n3\. Keep$/.test(t),'mid-list selection keeps the items\' own numbers 2. and 3.',t);

    // 3 <ol start> after a break: items 5 and 6
    await select('Five comes',0,'Six follows',-1);await menuOpen();await clip();await tap('copy');await page.waitForTimeout(150);
    t=plain(await clip());
    check(/^5\. Five comes after a break\.\n6\. Six follows\.$/.test(t),'a list that starts at 5 copies as 5. and 6.',t);

    // 4 bullets
    await select('Then:',0,'every one',-1);await menuOpen();await clip();await tap('copy');await page.waitForTimeout(150);
    t=plain(await clip());
    check(/^Then:\n+• watch the replies\n• answer every one$/.test(t),'bulleted items copy with "• " (as the message Copy does)',t);

    // 5 words inside one item: no marker added
    await select('Let it run',4,'Let it run',10);await menuOpen();await clip();await tap('copy');await page.waitForTimeout(150);
    t=plain(await clip());
    check(t==='it run','words inside one item copy as just those words',t);

    // 6 Share and Quote use the same text
    await page.evaluate(()=>{window.__shared.length=0;window.__quoted.length=0;});
    await select('When to start ads',0,'Promote only',-1);await menuOpen();await tap('share');await page.waitForTimeout(200);
    const sh=await page.evaluate(()=>window.__shared.slice());
    check(sh.length===1&&/1\. Let it run organically first: 48 hours\.\n2\. Promote only/.test(sh[0]),'menu Share sends the numbers',sh);
    await select('When to start ads',0,'Promote only',-1);await menuOpen();await tap('quote');await page.waitForTimeout(200);
    const q=await page.evaluate(()=>window.__quoted.slice());
    check(q.length===1&&/> 1\. Let it run organically first: 48 hours\.\n> 2\. Promote only/.test(q[0]),'menu Quote quotes the numbered lines',q);

    // 7 keyboard copy (Ctrl+C) of a selection in a message
    await select('When to start ads',0,'Promote only',-1);await page.waitForTimeout(250);await clip();
    await page.keyboard.press('Control+C');await page.waitForTimeout(150);
    c=await clip();t=plain(c);
    check(/When to start ads\n+1\. Let it run organically first: 48 hours\.\n2\. Promote only/.test(t),'Ctrl+C keeps the numbers in text/plain',c);
    check(/1\. Let it run/.test(html(c)),'Ctrl+C carries the numbered items in text/html',html(c));
    check(await page.evaluate(()=>!getSelection().isCollapsed),'Ctrl+C keeps the selection');

    // 8 words inside bold keep the bold in text/html
    await select('answer',0,'answer',6);await menuOpen();await clip();await tap('copy');await page.waitForTimeout(150);
    c=await clip();
    check(plain(c)==='answer'&&/<strong>answer<\/strong>/.test(html(c)),'words inside bold copy as bold',c);

    // 9 a keyboard selection from one message into the next leaves out the unselectable time/status line between them
    await page.evaluate(()=>{const a=[...document.querySelectorAll('#m1 li')].pop().firstChild,b=document.getElementById('m2').firstChild;const r=document.createRange();r.setStart(a,0);r.setEnd(b,b.length);const s=getSelection();s.removeAllRanges();s.addRange(r);});
    await page.waitForTimeout(250);await clip();await page.keyboard.press('Control+C');await page.waitForTimeout(150);
    c=await clip();t=plain(c);
    check(/^6\. Six follows\.\n+My own question$/.test(t)&&!/STATUS-LINE|14:57/.test(html(c)),'Ctrl+C across two messages keeps the number and leaves out the status line',c);

    // 10 a selection outside a message keeps the browser's own copy
    await page.evaluate(()=>{const n=document.getElementById('outside').firstChild;const r=document.createRange();r.setStart(n,0);r.setEnd(n,4);const s=getSelection();s.removeAllRanges();s.addRange(r);});
    await clip();await page.keyboard.press('Control+C');await page.waitForTimeout(150);c=await clip();
    check(!c.some(x=>x.type==='text/html'),'Ctrl+C outside a message is left to the browser',c);
    check(!errs.length,'no page errors',errs);
    await ctx.close();
  }
  }finally{await browser.close();server.close();}
  let fail=0;for(const [ok,name,extra] of results){console.log(ok?'PASS':'FAIL',name,ok?'':JSON.stringify(extra));if(!ok)fail++;}
  console.log(`${results.length-fail}/${results.length} passed`);
  if(BROKEN){if(!fail){console.log('expected the broken tree to fail');process.exit(1);}process.exit(0);}
  process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
