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
controls[keys[2]].focus();
currentScope={...currentScope,actor:'B',owner:'A',generation:'2'};
hooks.call();
assert.equal(controls[keys[1]],undefined,'shared actor cannot view owner expense count');
assert.equal(doc.activeElement,body,'focus is not transferred across account boundaries');
console.log('Today Brief focus: PASS (unchanged, changed, removed, MATE rebind, account transition)');
