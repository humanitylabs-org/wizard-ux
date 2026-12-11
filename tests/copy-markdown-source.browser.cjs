/* Browser proof for wizard-ux#2810: the chat's Copy keeps the message's Markdown source, so Notes can paste it as
 * Markdown. Real chat-kit.js in Chromium: WosChat.copyRich(src) (what message Copy [data-mcopy] and quote Copy
 * [data-quotecopy] call), then a real Ctrl+V into a page with a paste listener. Checks: getData('text/markdown') equals
 * the source byte for byte (emoji, Thai); text/html ends with <!--wizard-markdown:BASE64--> that decodes to the same
 * source; the visible HTML and text/plain are exactly what they were before; a selection copy (copyParts without a
 * source) adds neither. QA_WEB=<other checkout>/web runs it against another tree (main: QA_EXPECT=broken). */
const {chromium}=require('../tools/qa-playwright.cjs');
const fs=require('fs'),path=require('path'),http=require('http');
const WEB=process.env.QA_WEB?path.resolve(process.env.QA_WEB):path.resolve(__dirname,'..','web');
const BROKEN=process.env.QA_EXPECT==='broken';
const SRC=['## Plan 🚀','','Some **bold** and `code` and ภาษาไทย.','','- first item','- second *item*','  - nested','','1. one','2. two','','> quoted'].join('\n');
const PAGE=`<!doctype html><html><head><meta charset="utf-8"><script src="/core/chat-kit.js"></script></head><body>
<div id="paste" contenteditable="true" style="min-height:40px">x</div>
<script>window.__pastes=[];document.addEventListener('paste',e=>{const d=e.clipboardData;window.__pastes.push({types:[...d.types],md:d.getData('text/markdown'),html:d.getData('text/html'),text:d.getData('text/plain')});e.preventDefault();});</script>
</body></html>`;
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname;
  if(p==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(PAGE);}
  const file=path.join(WEB,p);
  if(file.startsWith(WEB+path.sep)&&fs.existsSync(file)){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(file));}
  res.statusCode=404;res.end();
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const results=[];const check=(c,n,x)=>results.push([!!c,n,x]);
  try{
    const ctx=await browser.newContext({viewport:{width:412,height:892},permissions:['clipboard-read','clipboard-write']});
    const page=await ctx.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForFunction(()=>window.WosChat);
    const paste=async()=>{await page.click('#paste');await page.keyboard.press('ControlOrMeta+V');await page.waitForTimeout(150);return page.evaluate(()=>window.__pastes.pop()||{});};
    const visible=await page.evaluate(s=>WosChat.richParts(s),SRC);
    check(await page.evaluate(s=>WosChat.copyRich(s),SRC),'message Copy reports success');
    let p=await paste();
    check(p.md===SRC,'paste: text/markdown is the source byte for byte',p.md);
    const m=/<!--wizard-markdown:([A-Za-z0-9+/=]+)-->\s*$/.exec(p.html||'');
    const decoded=m?Buffer.from(m[1],'base64').toString('utf8'):null;
    check(decoded===SRC,'paste: text/html ends with the wizard-markdown comment that decodes to the source',decoded);
    check((p.html||'').includes(visible.html)&&(p.html||'').replace(/<!--wizard-markdown:[^>]*-->/,'').includes(visible.html),'paste: visible HTML unchanged',p.html);
    check(p.text===visible.text&&/• first item/.test(p.text)&&!/\*\*|##/.test(p.text),'paste: text/plain unchanged (readable bullets, no Markdown)',p.text);
    // Selection copy: no source to give, so no markdown flavour and no marker.
    check(await page.evaluate(()=>WosChat.copyParts({html:'<b>sel</b>',text:'sel'})),'selection copy reports success');
    p=await paste();
    check(!p.md&&!/wizard-markdown/.test(p.html||'')&&p.text==='sel','selection copy: unchanged (no text/markdown, no marker)',p);
  }finally{await browser.close();server.close();}
  let bad=0;for(const [ok,n,x] of results){console.log(`${ok?'PASS':'FAIL'} ${n}`+(ok?'':`\n    ${JSON.stringify(x)}`));if(!ok)bad++;}
  if(BROKEN){console.log(bad?`broken as expected (${bad} failing)`:'expected broken, but all passed');process.exit(bad?0:1);}
  process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
