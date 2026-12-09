import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';
const source=withServicesParts(readFileSync(new URL('../web/core/app-services.js',import.meta.url),'utf8'));
// Minimal DOM: a window with a bar, enough for the shell to render tools from data.
class El { constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attrs={};this.listeners={};this.classList={s:new Set(),add:(...c)=>c.forEach(x=>this.classList.s.add(x)),remove:(...c)=>c.forEach(x=>this.classList.s.delete(x)),contains:c=>this.classList.s.has(c)};this.className='';this.textContent='';}
 append(...k){for(const c of k){c.parentNode=this;this.children.push(c);}} insertBefore(c,ref){c.parentNode=this;const i=ref?this.children.indexOf(ref):-1;if(i<0)this.children.push(c);else this.children.splice(i,0,c);}
 replaceChildren(){this.children=[];} remove(){const p=this.parentNode;if(p)p.children.splice(p.children.indexOf(this),1);}
 setAttribute(k,v){this.attrs[k]=v;} addEventListener(e,f){(this.listeners[e]||=[]).push(f);}
 querySelector(sel){ if(sel===':scope > .wtools') return this.children.find(c=>c.className==='wtools')||null; if(sel===':scope > .wbar') return this.children.find(c=>c.className==='wbar')||null; return null; }
 matches(){return false;} closest(sel){ return sel==='.win'?this.win:null; } getClientRects(){return [1];} get offsetHeight(){return 30;} set innerHTML(v){this._html=v;} }
function fixture(id='morning-report') {
 const location=new URL('https://wizard.example/wizard-os-home/'), posted=[];
 const win=new El('article'), bar=new El('header'); bar.className='wbar'; win.append(bar);
 const child={location:new URL('/'+id+'/',location),document:{},addEventListener(){},postMessage:(m)=>posted.push(m)};
 const frame={tagName:'IFRAME',src:child.location.href,isConnected:true,contentWindow:child,hasAttribute:()=>false,own:false,toggleAttribute(k,on){if(k==='data-app-head')this.own=!!on;},addEventListener(){},removeEventListener(){},closest:s=>s==='.win'?win:null};
 const app={id,kind:'wizard',url:'/'+id+'/'};
 const window={WizCore:{apps:()=>({APPS:[app]}),workspaceNav:{setCount(){}}},dispatchEvent(){}};
 vm.runInNewContext(source,{window,location,URL,addEventListener(){},setInterval(){},setTimeout,clearTimeout,document:{hidden:false,readyState:'loading',addEventListener(){},createElement:t=>new El(t)},CustomEvent:class{},navigator:{},JSON});
 const detach=window.WizAppServices.attach(frame,{appId:id,path:app.url,isVisible:()=>true});
 child.document=child.document; const service=window.WizAppServices.connect(child,{});
 return {bar,child,posted,detach,service,frame,titlebar:window.WizAppServices.titlebar};
}
const tools=[{id:'older',kind:'button',icon:'prev',label:'Older report'},{id:'date',kind:'select',label:'Report date',value:'2026-10-21',options:[{value:'2026-10-21',label:'Wed 21 Oct'},{value:'2026-10-20',label:'Tue 20 Oct'}]},{id:'newer',kind:'button',icon:'next',label:'Newer report',disabled:true},{id:'pdf',kind:'link',text:'PDF',label:'Open PDF',href:'api/reports/2026-10-21.pdf'}];
const box=f=>f.bar.children.find(c=>c.className==='wtools');
test('an app puts its own controls into its window bar',()=>{
 const f=fixture(); assert.equal(f.service.titlebar.set(tools),true);
 const b=box(f); assert.ok(b); assert.equal(b.children.length,5,'four tools plus the shared More button (none has an icon-only action slot)'); assert.equal(f.bar.classList.contains('has-tools'),true);
 assert.equal(b.children[1].tagName,'SELECT'); assert.equal(b.children[1].children.length,2);
 assert.equal(b.children[2].disabled,true);
 assert.equal(b.children[3].href,'https://wizard.example/morning-report/api/reports/2026-10-21.pdf');
});
test('labels are text, never markup',()=>{
 const f=fixture(); f.service.titlebar.set([{id:'x',kind:'button',text:'<img src=x onerror=alert(1)>',label:'x'}]);
 assert.equal(box(f).children[0]._html,undefined); assert.match(box(f).children[0].textContent,/^<img/);
});
test('taps are sent back to the app',()=>{
 const f=fixture(); f.service.titlebar.set(tools); const b=box(f);
 for(const fn of b.listeners.click) fn({stopPropagation(){},target:{closest:s=>s==='button[data-tool]'?{dataset:{tool:'older'},disabled:false}:null}});
 assert.equal(JSON.stringify(f.posted.at(-1)),JSON.stringify({type:'wizard:app:tool',version:1,id:'older'}));
 for(const fn of b.listeners.change) fn({target:{closest:s=>s==='select[data-tool]'?{dataset:{tool:'date'},value:'2026-10-20'}:null}});
 assert.equal(f.posted.at(-1).value,'2026-10-20');
});
test('links must stay inside the app',()=>{
 const f=fixture(); assert.throws(()=>f.service.titlebar.set([{id:'pdf',kind:'link',label:'x',href:'https://evil.example/'}]));
 assert.throws(()=>f.service.titlebar.set([{id:'pdf',kind:'link',label:'x',href:'/files/'}]));
});
test('invalid tools are refused',()=>{
 const f=fixture();
 for(const bad of [[{id:'Bad Id',kind:'button'}],[{id:'a',kind:'iframe'}],Array.from({length:7},(_,i)=>({id:'b'+i,kind:'button'})),'x']) assert.throws(()=>f.service.titlebar.set(bad));
});
test('clearing or closing removes them',()=>{
 const f=fixture(); f.service.titlebar.set(tools); f.service.titlebar.set(null); assert.equal(box(f),undefined);
 const g=fixture(); g.service.titlebar.set(tools); g.detach(); assert.equal(box(g),undefined);
});
test('a reloaded document cannot set tools',()=>{ const f=fixture(); f.child.document={}; assert.throws(()=>f.service.titlebar.set(tools)); });
test('layout-owned slots share validated tools, preserve controls on no-op paint, and reject stale documents',()=>{
 const f=fixture(), slot=new El('span');
 assert.equal(f.titlebar.render(f.frame,slot),false);
 f.service.titlebar.set(tools); assert.equal(f.titlebar.render(f.frame,slot),true);
 const control=slot.children[1]; f.titlebar.render(f.frame,slot); assert.equal(slot.children[1],control,'keep picker identity during unrelated paints');
 const click=id=>slot.listeners.click.forEach(fn=>fn({stopPropagation(){},target:{closest:()=>({dataset:{tool:id}})}}));
 const pick=value=>slot.listeners.change.forEach(fn=>fn({target:{closest:()=>({dataset:{tool:'date'},value})}}));
 click('older'); assert.equal(f.posted.at(-1).id,'older');
 pick('2026-10-20'); assert.equal(f.posted.at(-1).value,'2026-10-20');
 const n=f.posted.length; click('newer'); click('missing'); pick('not-an-option'); assert.equal(f.posted.length,n);
 f.child.document={}; click('older'); assert.equal(f.posted.length,n,'stale document cannot receive tool actions');
 assert.equal(f.titlebar.render(f.frame,slot),false); assert.equal(slot.children.length,0,'clear tools after reload');
});
test('layout tools clear when a frame closes or the slot switches to no app',()=>{
 const f=fixture(),slot=new El('span'); f.service.titlebar.set(tools); f.titlebar.render(f.frame,slot);
 f.detach(); assert.equal(f.titlebar.render(f.frame,slot),false); assert.equal(slot.children.length,0);
 const g=fixture(); g.service.titlebar.set(tools); g.titlebar.render(g.frame,slot); assert.equal(slot.children.length,5);
 assert.equal(g.titlebar.render(null,slot),false); assert.equal(slot.children.length,0);
});
test('search, QR and settings icons are shell-drawn, with an optional attention dot',()=>{
 const f=fixture(); f.service.titlebar.set([{id:'qr',kind:'button',icon:'qr',label:'My QR codes'},{id:'search',kind:'button',icon:'search',label:'Search'},{id:'settings',kind:'button',icon:'settings',label:'Settings',dot:true},{id:'odd',kind:'button',icon:'<svg>',label:'Odd'}]);
 const [qr,search,settings,odd]=box(f).children;
 for(const b of [qr,search]){ assert.equal(b.classList.contains('wtool-ic'),true); assert.match(b._html,/^<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M[0-9a-zA-Z .-]+"\/><\/svg>$/); }
 // settings is scaled into the frame's one ink box (issue 2544), so it carries a transform and a different stroke-width.
 assert.equal(settings.classList.contains('wtool-ic'),true); assert.match(settings._html,/^<svg viewBox="0 0 24 24" aria-hidden="true"><path transform="[^"]+" stroke-width="[\d.]+" d="M[0-9a-zA-Z .-]+"\/><\/svg>$/);
 assert.equal(settings.classList.contains('wtool-dot'),true); assert.equal(search.classList.contains('wtool-dot'),false);
 assert.equal(odd._html,undefined); assert.equal(odd.textContent,'Odd');
 assert.equal(settings.attrs['aria-label'],'Settings');
});
test('phone icon tools keep a 44px tap target over the slim skin bars',()=>{
 const css=readFileSync(new URL('../web/styles.css',import.meta.url),'utf8');
 // the bar the shell really drew, copied into a mini-dom page (tag, classes, attributes, data-*)
 const f=fixture(); f.service.titlebar.set([{id:'search',kind:'button',icon:'search',label:'Search'},{id:'settings',kind:'button',icon:'settings',label:'Settings',dot:true}]);
 const q=v=>String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
 const html=el=>{ const cls=[...new Set([...(el.className?el.className.split(/\s+/):[]),...el.classList.s])].filter(Boolean).join(' ');
  const attrs=[cls?` class="${q(cls)}"`:'',...Object.entries(el.attrs).map(([k,v])=>` ${k}="${q(v)}"`),...Object.entries(el.dataset).map(([k,v])=>` data-${k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())}="${q(v)}"`)].join('');
  const t=el.tagName.toLowerCase(); return `<${t}${attrs}>${el.children.map(html).join('')}</${t}>`; };
 const page=shell=>{ const doc=createDocument(); doc.documentElement.setAttribute('data-shell',shell); doc.body.innerHTML=`<article class="win">${html(f.bar)}</article>`; return doc; };
 const doc=page('phone'), [search,settings]=doc.querySelectorAll('.wtools > *');
 assert.ok(settings && settings.matches('.wtool.wtool-ic[data-tool]'),'the shell draws icon tools as .wtool.wtool-ic[data-tool]');
 for(const b of [search,settings]){
  assert.equal(cascade(b,css)['min-width']?.value,'44px');
  assert.equal(cascade(b,css,{pseudo:'::before'}).height?.value,'44px','the tap area reaches 44px over a slim bar');
 }
 assert.equal(cascade(settings,css,{pseudo:'::after'}).background?.value,'var(--amber)','the attention dot');
 assert.equal(cascade(search,css,{pseudo:'::after'}).background,undefined,'no dot without one');
 const desk=page('desktop').querySelector('.wtools > *');
 assert.notEqual(cascade(desk,css)['min-width']?.value,'44px','the desktop bar keeps its compact tools');
});
test('an app may not draw its own header: the shell keeps its one header over the window (wizard-messenger issue 640)',()=>{
 const f=fixture(); assert.equal(f.service.titlebar.set(tools),true); assert.equal(f.frame.own,false);
 assert.equal(f.service.titlebar.set({own:true}),false,'the frame refuses an own-header request'); assert.equal(f.frame.own,false);
 assert.equal(box(f),undefined,'no buttons are left: the own-header request cleared the tools');
 f.service.titlebar.set(tools); assert.equal(f.frame.own,false); assert.equal(box(f).children.length,5);
 for(const bad of [{own:false},{own:true,tools:[]},{own:'yes'},{}]) assert.throws(()=>fixture().service.titlebar.set(bad),'only exactly {own: true} is taken');
});
test('the phone hides its header only over a window that asked; the desktop keeps its title bar',()=>{
 const css=readFileSync(new URL('../web/core/home-screen-apps.css',import.meta.url),'utf8');
 const shown=(shell,asked)=>{
  const d=createDocument(); if(shell) d.documentElement.setAttribute('data-shell',shell);
  d.body.innerHTML='<div class="device"><article class="win app-frame"><header class="wbar"><span class="wt">Messenger</span></header><div class="wbody"><iframe></iframe></div></article></div>';
  if(asked) d.querySelector('iframe').setAttribute('data-app-head','');
  return cascade(d.querySelector('.wbar'),css).display?.value;
 };
 assert.equal(shown('',true),'none','phone: the header steps aside for the app that asked');
 assert.notEqual(shown('',false),'none','phone: every other app keeps it');
 assert.notEqual(shown('desktop',true),'none','desktop: the title bar stays');
 const single=asked=>{
  const d=createDocument(); d.documentElement.setAttribute('data-app-session','');
  d.body.innerHTML='<div id="device"><div id="singleApp" class="win full"><header class="wbar wapp-head"><span class="wt">Messenger</span></header><iframe></iframe></div></div>';
  if(asked) d.querySelector('iframe').setAttribute('data-app-head','');
  return {head:cascade(d.querySelector('.wapp-head'),css).display?.value,inset:cascade(d.querySelector('iframe'),css).inset?.value};
 };
 assert.equal(single(true).head,'none','home-screen icon: no header'); assert.equal(single(true).inset,'var(--single-cut, 0px) 0 0','the app starts under the status bar');
 assert.notEqual(single(false).head,'none'); assert.match(single(false).inset,/44px/);
});
