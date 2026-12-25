'use strict';
// Reuse the P04 node model. Home runs as a complete, uninstrumented script.
// Simulate only DOM lifecycle, account snapshots and the navigation boundary.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function node(tag='div',cls='',text='') {const attrs={};return {tagName:tag,className:cls,textContent:text,children:[],dataset:{},style:{},disabled:false,isConnected:true,
 append(...a){this.children.push(...a);},prepend(...a){this.children.unshift(...a);},setAttribute(k,v){attrs[k]=String(v);},removeAttribute(k){delete attrs[k];},getAttribute:k=>attrs[k]??null,
 querySelector(s){return this.children.find(n=>s.startsWith('.')?n.className?.split(' ').includes(s.slice(1)):n.tagName===s)||this.children.map(n=>n.querySelector?.(s)).find(Boolean);}};}
const script=new vm.Script(fs.readFileSync('assets/v121-home-account.js','utf8'),{filename:'assets/v121-home-account.js'});
function mount(screen='01',preset={}){
 const x={ready:true,user:{id:'A'},generation:7,tripList:{showTrips:true,phase:'confirmed'},
    trips:['T','U'].map(id=>({id,name:'טיול '+id,city:'תל אביב',start:'2028-02-28',end:'2028-03-01',ownerId:'A',v121Active:screen==='01'})),...preset};
 const events={},routes=[],foci=[],doc={visibilityState:'visible',dir:'rtl'};
 function element(tag){
   const n=node(tag), events={};
   const attach=(values,first=false)=>{for(const el of values){if(el.parentNode)el.remove();el.parentNode=n;}
     if(first)n.children.unshift(...values);else n.children.push(...values);};
   Object.defineProperties(n,{childNodes:{get(){return n.children}},isConnected:{get(){return n===doc.body||!!n.parentNode?.isConnected}}});
   Object.assign(n,{
    style:{setProperty(k,v){this[k]=v;}},
    insertBefore(c,before){if(before&&!this.children.includes(before))throw new Error('missing sibling');c.remove();c.parentNode=this;this.children.splice(before?this.children.indexOf(before):this.children.length,0,c);return c},
    removeEventListener(k,fn){events[k]=(events[k]||[]).filter(f=>f!==fn);},
    append:(...a)=>attach(a),appendChild:c=>{attach([c]);return c},prepend:(...a)=>attach(a,true),
    replaceChildren(...a){for(const c of [...this.children])c.remove();attach(a)},
    remove(){if(!this.parentNode)return;if(this.contains(doc.activeElement))doc.activeElement=doc.body;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null},
    classList:{contains:key=>n.className.split(' ').includes(key),add:key=>{if(!n.classList.contains(key))n.className+=' '+key;},remove:key=>{n.className=n.className.split(' ').filter(k=>key!==k).join(' ')}},
    getClientRects(){return this.isConnected&&!this.hidden?[1]:[]},
    closest(sel){return this.matches(sel)?this:this.parentNode?.closest(sel)||null;},
    matches(sel){
     const exact=sel.match(/^\[data-home-action="([^"]+)"\]$/);
     if(exact)return n.dataset.homeAction===exact[1];
     const profile=sel.match(/^\[data-pf40-command="([^"]+)"\]$/);
     if(profile)return n.dataset.pf40Command===profile[1];
     if(sel==='[hidden]')return !!this.hidden;
     if(sel.includes(','))return sel.split(',').some(k=>this.matches(k.trim()));
     if(sel==='[inert]')return !!this.inert;
     if(sel.includes(' ')){let i=sel.lastIndexOf(' ');return this.matches(sel.slice(i+1))&&!!this.parentNode?.closest(sel.slice(0,i));}
     if(sel.endsWith(':not(:disabled)'))return !this.disabled&&this.matches(sel.slice(0,-15));
     if(sel.includes('[')){const [q,k]=sel.split('[');return (!q||this.matches(q))&&this.hasAttribute(k.split(']')[0]);}
     if(sel.includes('.')){const [t,c]=sel.split('.');return (!t||t===tag)&&this.classList.contains(c);}
     return sel===tag;
    },
    hasAttribute(k){return k.startsWith('data-')?Object.hasOwn(this.dataset,k.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase())):this.getAttribute(k)!==null;},
    querySelectorAll(k){return this.children.flatMap(c=>[...(c.matches(k)?[c]:[]),...c.querySelectorAll(k)])},
    querySelector(k){return this.querySelectorAll(k)[0]||null},
    contains(other){return n===other||this.children.some(c=>c.contains(other))},
    addEventListener(k,fn){(events[k]??=[]).push(fn)},emit(k,e={}){for(const f of (events[k]||[]))f.call(this,{target:this,...e})},
    click(){if(!this.disabled)this.emit('click')},focus(opts){if(!this.isConnected||this.disabled||this.hidden)return;doc.activeElement=this;foci.push([this,opts]);},
    showModal(){this.open=true;},close(){this.open=false;this.emit('close');},
    setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction}
   });return n;
 }
 doc.body=element('body');doc.body.className='home-page';doc.activeElement=doc.body;
 doc.createElement=element;doc.createTextNode=t=>Object.assign(element('#text'),{textContent:t});doc.querySelector=k=>doc.body.querySelector(k);doc.querySelectorAll=k=>doc.body.querySelectorAll(k);
 let onRoute,hook;
 const win={confirm:()=>false,addEventListener(k,f){(events[k]??=[]).push(f)},TravelMateHomeNavigation:{bind(f){onRoute=f;f({screen,tripId:''})},navigate(s,id){routes.push([s,id]);}},
  removeEventListener(k,fn){events[k]=(events[k]||[]).filter(f=>f!==fn);},dispatchEvent(e){for(const f of [...events[e.type]||[]])f(e);return true;},
  TravelMateHomeOwner:{snapshot(){return structuredClone(x)},closeAccount(){if(hook)hook()}}};
 const loc={href:'https://synthetic.invalid/index.html?screen='+screen,assign(next){this.href=next;}};
 const sessionStorage=new Map();
 sessionStorage.setItem=(k,v)=>sessionStorage.set(k,v);
 if(screen!=='06')script.runInNewContext({document:doc,window:win,location:loc,URLSearchParams,atob,sessionStorage,crypto:{randomUUID:()=>'only-synthetic'},
    FormData:class extends Map {
     constructor(form){super(form.querySelectorAll('input').filter(n=>n.name&&!n.disabled).map(n=>[n.name,String(n.value)]));}
    },history:{state:null,replaceState(state){this.state=state;}},URL,queueMicrotask,console,getComputedStyle:c=>({visibility:c.style.visibility||'visible'})});
 const find=(k,id='T',parent=doc.body)=>parent.querySelectorAll('button').find(n=>n.dataset.homeAction===k+':'+id);
 return {doc,x,loc,win,sessionStorage,find,foci,routes,onRoute,after(fn){hook=fn},refresh(event='travelmate:home-rendered'){for (const f of events[event]||[])f({})}};
}
module.exports={mount};
