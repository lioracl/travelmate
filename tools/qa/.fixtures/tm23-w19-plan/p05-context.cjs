'use strict';
// Reuse P05's existing DOM model. Supply the missing browser APIs and deterministic clock,
// and expose the same context so the shipped controllers can be exercised together.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'v121-p05-plan-places.test.js');
const frozen=fs.readFileSync(file,'utf8');
const cut=frozen.indexOf("test('07 completion");assert.ok(cut>0);
const ctx={require,process:{env:{P05_SOURCE_ROOT:process.cwd()}},__dirname,URL,URLSearchParams,AbortController,console,Intl,queueMicrotask,setTimeout,clearTimeout,
  Date:class Clock extends Date{constructor(...args){super(...(args.length?args:['2026-11-10T09:00:00']))}static now(){return +new this()}}};
const old=frozen.slice(0,cut);
const fixtureCode=old.replace("  get isConnected()", "  scrollLeft=0;getBoundingClientRect(){return {left:0,right:44,top:0,bottom:44,width:44,height:44}}removeAttribute(k){delete this.attrs[k]} get childElementCount(){return this.children.length} get isConnected()")
  .replace(" const sandbox={window,document",String.raw` const storage=new Map(), history={state:null,replaceState(s){this.state=s}}, queue=new Map();
 const sandbox={history,navigator:{onLine:false},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},window,document`)
  .replace('vm.runInNewContext(read(file),sandbox);',String.raw`sandbox.setTimeout=(f,ms)=>{queue.set(++counter,{f,ms});return counter};sandbox.clearTimeout=n=>queue.delete(n);
    vm.runInNewContext(read(file),sandbox);`)
  .replace('return{window,document,trip,dock','return{sandbox,queue,history,storage,window,document,trip,dock');
vm.runInNewContext(fixtureCode+'\nthis.fixture=fixture',ctx);
const {fixture}=ctx;
function openPlan(){const h=fixture('v121-plan-activity.js');const full=fs.readFileSync('assets/custom-trip.js','utf8'),end=full.indexOf('\n});');assert.ok(end>0);
  vm.runInNewContext(full.slice(0,end+4),h.sandbox);const bound=h.window.TravelMatePlanner.context;
  h.window.TravelMatePlanner.context=()=>structuredClone(bound());
  h.emit('travelmate:planner-ready');return h;}
function button(h){return h.all('[data-wave-activity-open]')[1]}
function details(h){return h.find('.v121-activity-page')}
function unbind(h){h.window.dispatchEvent({type:'pagehide',persisted:false})}
module.exports={openPlan,button,details,unbind};
