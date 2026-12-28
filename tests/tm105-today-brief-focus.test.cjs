'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file=path.resolve(__dirname,'../assets/today-brief.js');
const source=fs.readFileSync(file,'utf8');
const keys=['[data-brief-weather]','a[href="#budget"]','[data-brief-smart]'];
const doc={};
const body={};
doc.activeElement=body;
const node=()=>({ isConnected:true, focus(){doc.activeElement=this;} });
const opener=node(),h2={},small={};
let rendered=[],controls={};
const header={querySelector(key){return key==='small'?small:key==='h2'?h2:opener;}};
Object.defineProperty(header,'nextElementSibling',{get(){return rendered[0]||null;}});
const brief={
 firstElementChild:header,
 querySelector(key){return controls[key]||null;},
 set innerHTML(value){
  if(value===''){this.firstElementChild=null;controls={};rendered=[];return;}
  this.firstElementChild=header;
 }
};
header.insertAdjacentHTML=(_,markup)=>{
  controls=Object.fromEntries(keys.filter((key,index)=>markup.includes(['data-brief-weather','href="#budget"','data-brief-smart'][index])).map(key=>[key,node()]));
  rendered=markup?[{remove(){for(const value of Object.values(controls)){value.isConnected=false;if(doc.activeElement===value)doc.activeElement=body;}controls={};rendered=[];}}]:[];
};
let currentScope={trip:{id:'synthetic',expenses:[{date:'2026-12-24'}]},route:'http://localhost/trip?id=synthetic',owner:'A',actor:'A',epoch:'1',generation:'1'};
let weather='22°C', smart={title:'Visit place',reason:'Free hour',href:'#places',label:'Open',action:node()};
const hooks={
 document:doc,w:{TravelMateToday:{localDateKey:()=> '2026-12-24'}},ensureBrief:()=>brief,tripScope:()=>currentScope,
 weather:()=>weather, free:()=>60,smart:()=>smart,phase:()=>({small:'Today',title:'Upcoming'}),e:String,console
};
const run=source.slice(source.indexOf('function sameScope('),source.indexOf('function lodging('))+
 '\n'+source.slice(source.indexOf('var briefRender=null;'),source.indexOf('function ensureDialog(){'))+
 '\nthis.call=render;';
vm.runInNewContext(run,hooks);
hooks.call();
for(const key of keys){
 const control=controls[key];
 control.focus();
 hooks.call();
 assert.equal(doc.activeElement,control,key+' retains focus when content is unchanged');
 assert.equal(controls[key],control,key+' retains its DOM node');
}
const old=controls[keys[0]];
old.focus();
weather='24°C';
hooks.call();
assert.notEqual(controls[keys[0]],old);
assert.equal(doc.activeElement,controls[keys[0]],'changed weather preserves logical action focus');
assert.equal(Object.hasOwn(brief,'_todayBriefRender'),false,'render identity is not stored on the DOM');
assert.deepEqual(Object.keys(controls[keys[2]]._todayBriefSuggestion.scope.trip),['id'],'MATE action keeps only trip identity');
const priorAction=smart.action;
smart={...smart,action:node()};
hooks.call();
assert.notEqual(controls[keys[2]]._todayBriefSuggestion.action,priorAction,'unchanged markup adopts the current MATE action');
weather='';
hooks.call();
assert.equal(doc.activeElement,opener,'disappearing focused signal returns focus to readiness');
const originalTrip=currentScope.trip;
controls[keys[1]].focus();
currentScope={...currentScope,trip:{...originalTrip,expenses:{invalid:true}}};
assert.doesNotThrow(()=>hooks.call(),'invalid canonical expense list must not interrupt rendering');
assert.equal(controls[keys[1]],undefined,'retire stale expense count when list becomes unavailable');
assert.equal(doc.activeElement,opener,'disappearing expense action returns focus to readiness');
const today=hooks.w.TravelMateToday;
delete hooks.w.TravelMateToday;
currentScope={...currentScope,trip:{...originalTrip,expenses:[null,{},...originalTrip.expenses]}};
hooks.call();
assert.equal(controls[keys[1]],undefined,'an unknown local day never matches undated expenses');
hooks.w.TravelMateToday=today;
currentScope={...currentScope,trip:originalTrip};
hooks.call();
assert.ok(controls[keys[1]],'valid owner expenses return after recovery');
controls[keys[2]].focus();
currentScope={...currentScope,actor:'B',owner:'A',generation:'2'};
hooks.call();
assert.equal(controls[keys[1]],undefined,'shared actor cannot view owner expense count');
assert.equal(doc.activeElement,body,'focus is not transferred across account boundaries');
console.log('Today Brief focus: PASS (unchanged, changed, removed, MATE rebind, account transition)');

const test=require('node:test');
for(const mode of ['current','stale cache','no controller','bad reply','timeout','rotated','slow match','rejected']){
 test('06 offline readiness | '+mode,async()=>{
  const cacheRevision='travelmate-smart-v266-20261015-03';
  const location=new URL('https://synthetic.invalid/site/trip/custom/?id=T');
  const calls=[],timers=new Set();let closed=0;
  const worker={postMessage(msg,ports){
    assert.equal(msg.type,'GET_BUILD');
    if(mode==='timeout')return;
    ports[0].reply({data:{sha:'20261015-03',cacheRevision:mode==='bad reply'?'unrelated':cacheRevision}});
  }};
  class Channel{
    constructor(){
      this.port1={close(){closed++;}};
      this.port2={reply:event=>this.port1.onmessage(event)};
    }
  }
  const navigator={serviceWorker:{controller:mode==='no controller'?null:worker}};
  const caches={keys:async()=>['unrelated',cacheRevision],open:async()=>({match:async()=>true}),
    match:async(url,options)=>{
      calls.push([url,options.cacheName,options.ignoreSearch]);
      if(mode==='rotated')navigator.serviceWorker.controller={};
      if(mode==='rejected')throw Error('cache unavailable');
      if(mode==='slow match')return new Promise(()=>{});
      return mode==='stale cache'?undefined:{ok:true};
    }};
  const w={location,navigator,caches,MessageChannel:Channel,TravelMateTripStore:{getTrip:()=>({id:'T',ownerId:'A'})}};
  const ctx={w,navigator,caches,URL,MessageChannel:Channel,
    setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)};
  vm.runInNewContext(source.slice(source.indexOf('async function offline('),source.indexOf('function weather()')),ctx);
  const result=ctx.offline({id:'T',ownerId:'A'});
  await new Promise(resolve=>setImmediate(resolve));
  for(const timer of timers)timer();
  const state=await result;
  if(mode==='current'||mode==='stale cache')assert.equal(state.ready,mode==='current');
  else assert.equal(state.unknown,true);
  assert.equal(closed,mode==='no controller'?0:1);
  assert.equal(timers.size,0);
  assert.deepEqual(calls,['bad reply','timeout','no controller'].includes(mode)?[]:
    [['https://synthetic.invalid/site/trip/custom/index.html',cacheRevision,true]]);
 });
}

for(const mode of ['dismissed','account change','changed controller','slow profile','updated trip']){
 test('06 readiness dialog | '+mode,async()=>{
  const timers=new Set(),summary={},list={},dialog={hidden:true,querySelector:key=>
   key==='[data-readiness-summary]'?summary:key==='[data-readiness-list]'?list:{focus(){}}};
  let resolveProfile,actor='A',budgetUnlimited=true;
  const ctx={readinessRequest:0,w:{navigator:{serviceWorker:{controller:{}}}},ensureDialog:()=>dialog,
   sameScope:(a,b)=>a.actor===b.actor,tripScope:()=>({actor,owner:actor,trip:{budgetUnlimited}}),
   profile:()=>new Promise(resolve=>{resolveProfile=resolve}),
   offline:async()=>({ready:true,worker:ctx.w.navigator.serviceWorker.controller}),
   setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn),
   row:item=>item.unknown?'?':'!',planned:()=>true,lodging:()=>true,docs:()=>({ready:true})};
  vm.runInNewContext(source.slice(source.indexOf('function briefBudgetReady('),source.indexOf('function retire()')),ctx);
  const done=ctx.open({isConnected:true});
  if(mode==='updated trip')budgetUnlimited=false;
  if(mode==='dismissed')ctx.readinessRequest++;
  if(mode==='account change')actor='B';
  if(mode==='changed controller')ctx.w.navigator.serviceWorker.controller={};
  if(mode==='slow profile')for(const timer of timers)timer();
  else resolveProfile({ready:true});
  await done;
  if(mode==='dismissed'||mode==='account change'){
    assert.equal(dialog.hidden,true);assert.equal(list.innerHTML,undefined);
  }else if(mode==='updated trip'){
    assert.equal(dialog.hidden,false);assert.match(summary.textContent,/נשארו 1/);
  }else{
    assert.equal(dialog.hidden,false);assert.equal(list.innerHTML,mode==='slow profile'?'!!!!?!':'!!!!!?');
    assert.match(summary.textContent,/לא אומתו/);
    resolveProfile({ready:true});await Promise.resolve();assert.match(summary.textContent,/לא אומתו/);
  }
  assert.equal(timers.size,0);
 });
}
