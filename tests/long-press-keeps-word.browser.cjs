/* Browser proof for issue 3018: a long-press on a word then a drag keeps the pressed word in the selection.
 * On Android, Chrome's own long-press drag keeps one end of the pressed word and moves the other; when the finger goes
 * the other way past it (a wobble as the drag starts, a change of direction) the selection runs from the word's far
 * edge and the pressed word drops out. Android also sends the page a touchcancel as soon as its selection starts.
 * Headless Chromium makes no native long-press selection, so this replays what the phone does: real sel-menu.js, real
 * CDP touch input for the press, then the selection steps Chrome's drag makes (setBaseAndExtent for its first step,
 * extend() for the steps after it, which keep the base the way Chrome's MoveRangeSelectionExtent does).
 * Both orders: Chrome's selection first (it arrives during the hold) and the shell's own hold first (issue 1708).
 * Also: long, short and line-start words, forward and backward, 10 tries each way; and what must stay as it is: a
 * correct drag, a handle drag after the selection was still, a new touch, a selection elsewhere, a mouse drag.
 * QA_WEB=<other checkout>/web runs it against another tree (main: QA_EXPECT=broken). */
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const WEB=process.env.QA_WEB?path.resolve(process.env.QA_WEB):path.resolve(__dirname,'..','web');
const BROKEN=process.env.QA_EXPECT==='broken';
const links=[...fs.readFileSync(path.join(WEB,'index.html'),'utf8').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
const PAGE=`<!doctype html><html data-shell="phone" data-layout="ai-apps" data-skin="nebula"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${links.map(h=>`<link rel="stylesheet" href="/${h}">`).join('\n')}
<link rel="stylesheet" href="/layouts/ai-apps/layout.css">
<style>body{touch-action:auto;background:#111}.ch-thread{padding-top:90px}</style>
<script>window.__tell=[];window.WizardOSNative={selection:s=>window.__tell.push(s)};window.__wos={toast(){}};</script>
<script src="/core/sel-menu.js"></script></head><body>
<div data-chats="w1"><div data-part="thread" class="ch-thread"><div class="ch-msgs">
<div class="msg a"><div class="bub md-doc" id="m1"><p>So it is a test of selection behaviour today, and the pressed word should always stay in what gets selected when the finger keeps going along the line and on to the next one.</p></div></div>
<div class="msg a"><div class="bub md-doc" id="m2"><p>Another message far below with other words.</p></div></div>
</div></div></div>
</body></html>`;
const MIME={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname;
  if(p==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(PAGE);}
  const file=path.join(WEB,p);
  if(file.startsWith(WEB+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()){res.setHeader('Content-Type',MIME[path.extname(file)]||'application/octet-stream');return res.end(fs.readFileSync(file));}
  res.statusCode=404;res.end();
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const results=[];const check=(c,n,x)=>results.push([!!c,n,x]);
  try{
    const page=await browser.newPage({viewport:{width:412,height:892},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errs=[];page.on('pageerror',e=>errs.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForLoadState('networkidle');await page.waitForFunction(()=>window.WosSelMenu);
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,pt)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[{x:pt.x,y:pt.y,id:1}]:[]});
    await page.evaluate(()=>{
      // Word k of a message's text: its text node, offsets and centre.
      window.__w=(id,k)=>{const n=document.getElementById(id).querySelector('p').firstChild;const ws=[...n.data.matchAll(/[\p{L}]+/gu)];const m=ws[k];const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);const q=r.getBoundingClientRect();return {k,word:m[0],i:m.index,j:m.index+m[0].length,x:q.left+q.width/2,y:q.top+q.height/2,left:q.left,top:q.top};};
      window.__n=id=>document.getElementById(id).querySelector('p').firstChild;
    });
    const W=(id,k)=>page.evaluate(([id,k])=>__w(id,k),[id,k]);
    const sel=()=>page.evaluate(()=>String(getSelection()));
    const reset=()=>page.evaluate(()=>getSelection().removeAllRanges());
    // Chrome's long-press selects the word under the finger (during the hold, before the shell's own 600 ms hold).
    const chromeSelects=w=>page.evaluate(w=>{const n=__n('m1');getSelection().setBaseAndExtent(n,w.i,n,w.j);},w);
    // Chrome's drag: its first step sets the base it picked, the steps after it move only the extent.
    const dragStep=(base,ext)=>page.evaluate(([b,e])=>{const n=__n('m1');getSelection().setBaseAndExtent(n,b,n,e);},[base,ext]);
    const extend=off=>page.evaluate(o=>getSelection().extend(__n('m1'),o),off);
    const tick=(ms=60)=>page.waitForTimeout(ms);
    // One long-press then a drag that goes wrong the way the phone does; returns the selection after lift.
    async function press(w,{chromeFirst,toward}){
      await reset();await tick(30);
      await touch('touchStart',w);
      if(chromeFirst){await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);}else await page.waitForTimeout(900);
      const held=await sel();
      await touch('touchCancel');await tick(); // Android: the selection took the touch
      if(toward.k>w.k){ // forward, but Chrome kept the word's start... the wrong end: base at its end
        await dragStep(w.j,toward.i);await tick();await extend(toward.j);await tick();
      }else{ // backward, base left at the word's start
        await dragStep(w.i,toward.j);await tick();await extend(toward.i);await tick();
      }
      await tick(300);
      return {held,s:await sel()};
    }
    const words=[];for(let k=0;k<30;k++)words.push(await W('m1',k));
    // A word that starts the second line (a line-start word).
    const lineStart=words.find((w,i)=>i&&w.top>words[0].top+4);
    const picks=[['test',words[4]],['a',words[3]],['it',words[1]],['selection',words[6]],['line start',lineStart]];
    let fwdOk=0,backOk=0,tries=0,backTries=0;
    for(const chromeFirst of [true,false]){
      for(const [name,w] of picks){
        const k=w.k,fw=words[k+3],bw=words[Math.max(0,k-3)];
        const f=await press(w,{chromeFirst,toward:fw});
        const want=await page.evaluate(([a,b])=>__n('m1').data.slice(a,b),[w.i,fw.j]);
        tries++;if(f.s===want)fwdOk++;
        check(f.held===w.word,`${chromeFirst?'Chrome':'shell'} first, "${name}": the long-press selects the word`,f);
        check(f.s===want,`${chromeFirst?'Chrome':'shell'} first, "${name}": drag forward keeps it ("${want}")`,f);
        if(bw.k<k){
          const b=await press(w,{chromeFirst,toward:bw});
          const wantB=await page.evaluate(([a,c])=>__n('m1').data.slice(a,c),[bw.i,w.j]);
          backTries++;if(b.s===wantB)backOk++;
          check(b.s===wantB,`${chromeFirst?'Chrome':'shell'} first, "${name}": drag backward keeps it ("${wantB}")`,b);
        }
      }
    }
    console.log(`forward ${fwdOk}/${tries}, backward ${backOk}/${backTries}`);
    // A drag that already keeps the word is left exactly as Chrome makes it.
    {const w=words[4],to=words[7];await reset();await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');
      await dragStep(w.i,to.i);await tick();await extend(to.j);await tick(300);
      check((await sel())===await page.evaluate(([a,b])=>__n('m1').data.slice(a,b),[w.i,to.j]),'a drag that keeps the word is unchanged',await sel());
      // The selection stayed still past the drag (the finger lifted): a handle drag past the word later is the owner's.
      await page.waitForTimeout(3300);await dragStep(words[5].i,to.j);await tick(300);
      check((await sel())===await page.evaluate(([a,b])=>__n('m1').data.slice(a,b),[words[5].i,to.j]),'a handle drag after the drag was still is left alone',await sel());}
    // A handle the owner drags off the pressed word soon after lifting is the owner's choice (the tester's case): Chrome
    // keeps the other handle as the base and moves the dragged one; also replayed in plain document order.
    const slice=(a,b)=>page.evaluate(([a,b])=>__n('m1').data.slice(a,b),[a,b]);
    const lpWord=async w=>{await reset();await tick(30);await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');await tick();};
    for(const after of [400,1200]){
      for(const order of ['handle','doc']){
        {const w=words[4],to=words[6];await lpWord(w);await dragStep(w.i,to.i);await tick();await extend(to.j);await tick(after);
          const nw=words[5];if(order==='handle')await dragStep(to.j,nw.i);else await dragStep(nw.i,to.j);await tick(400);
          check((await sel())===await slice(nw.i,to.j),`start handle moved off the word ${after} ms after a forward drag (${order}) stays`,await sel());}
        {const w=words[6],to=words[3];await lpWord(w);await dragStep(w.j,to.j);await tick();await extend(to.i);await tick(after);
          const nw=words[5];if(order==='handle')await dragStep(to.i,nw.j);else await dragStep(to.i,nw.j);await tick(400);
          check((await sel())===await slice(to.i,nw.j),`end handle pulled back off the word ${after} ms after a backward drag (${order}) stays`,await sel());}
      }
      // After a drag that was mended (the word put back), the start handle dragged off it is left where the owner put it.
      {const w=words[4],to=words[7];await lpWord(w);await dragStep(w.j,to.i);await tick();await extend(to.j);await tick(300);
        const mended=await sel();await tick(after);await dragStep(to.j,w.j);await tick(400);
        check(mended===await slice(w.i,to.j)&&(await sel())===await slice(w.j,to.j),`start handle moved off the word ${after} ms after a mended drag stays`,{mended,s:await sel()});}
    }
    // Chrome re-setting its own base on a mended drag (its next step from the word's far edge) is mended again.
    {const w=words[4],to=words[7];await lpWord(w);await dragStep(w.j,to.i);await tick();await extend(to.j);await tick(300);
      await dragStep(w.j,to.j);await tick(300);
      check((await sel())===await slice(w.i,to.j),'Chrome re-setting its base after a mend is mended again',await sel());}
    // A double tap selecting a word quickly is not a long-press: a later selection beside it is left alone.
    {const w=words[4];await reset();await touch('touchStart',w);await tick(80);await chromeSelects(w);await touch('touchEnd');await tick();
      await dragStep(w.j,words[7].j);await tick(300);
      check((await sel())===await slice(w.j,words[7].j),'a quick (double-tap) word selection is not mended',await sel());}
    // The drag passing back over the word itself: left as Chrome steps it while it moves, the whole word once it stops.
    {const w=words[4];await reset();await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');await tick();
      await dragStep(w.j,w.i+2);await tick(80);const moving=await sel();await extend(w.i+1);await tick(80);const moving2=await sel();await tick(400);
      check(moving==='st'&&moving2==='est'&&(await sel())==='test','a drag passing back over the word is left alone while it moves and is the whole word once still',{moving,moving2,s:await sel()});}
    // Paused on the word on the way back (base at its start, the finger going left): the whole word, its start the moving
    // end, so the drag carries on to the left from there.
    {const w=words[4];await reset();await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');await tick();
      await dragStep(w.i,w.i+2);await tick(300);const o=await page.evaluate(()=>{const s=getSelection();return [String(s),s.anchorOffset,s.focusOffset];});
      await extend(words[2].i);await tick(300);
      check(o[0]==='test'&&o[1]===w.j&&o[2]===w.i&&(await sel())==='is a test','a pause on the word on the way back keeps the drag going back from it',{o,s:await sel()});}
    // A new touch ends it: a selection made after it is left alone.
    {const w=words[4];await reset();await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');await tick();
      const m2=await W('m2',2);await touch('touchStart',m2);await tick(80);await touch('touchEnd');await tick();
      await dragStep(w.j,words[7].j);await tick(300);
      check((await sel())===await page.evaluate(([a,b])=>__n('m1').data.slice(a,b),[w.j,words[7].j]),'after a new touch the next selection is left alone',await sel());}
    // A selection far from the pressed word (another message) is left alone.
    {const w=words[4];await reset();await touch('touchStart',w);await page.waitForTimeout(250);await chromeSelects(w);await page.waitForTimeout(650);await touch('touchCancel');await tick();
      await page.evaluate(()=>{const n=document.getElementById('m2').querySelector('p').firstChild;getSelection().setBaseAndExtent(n,0,n,7);});await tick(300);
      check((await sel())==='Another','a selection elsewhere is left alone',await sel());}
    // A mouse drag is the browser's own: one that starts inside a word stays there (a touch drag would get the word).
    {await reset();const a=words[4],b=words[6];const cx=await page.evaluate(a=>{const n=__n('m1'),r=document.createRange();r.setStart(n,a.i+2);r.setEnd(n,a.i+3);const q=r.getBoundingClientRect();return q.left+1;},a);
      await page.mouse.move(cx,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:6});await page.mouse.move(b.left+b.x-b.left+30,b.y,{steps:2});await page.mouse.up();await tick(300);
      const s=await sel();check(s.length>0&&s.startsWith(a.word.slice(2))&&!s.startsWith(a.word),'a mouse drag from inside a word is left as the browser makes it',s);}
    check(errs.length===0,'no page errors',errs);
  }finally{await browser.close();server.close();}
  for(const [ok,name,extra] of results) console.log(ok?'PASS':'FAIL',name,ok?'':JSON.stringify(extra));
  const failed=results.filter(r=>!r[0]).map(r=>r[1]);
  if(BROKEN){
    assert.ok(failed.some(n=>/keeps it/.test(n)),'expected the dropped-word bug on this tree');
    console.log('baseline reproduces the bug: '+failed.length+' check(s) fail');
  }else{
    assert.deepEqual(failed,[],'all checks pass');
    console.log('pass: a long-press drag keeps the pressed word in either direction, and everything else is left as the browser makes it');
  }
})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
