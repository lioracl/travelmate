'use strict';
// N16 owner budget: source functions with synthetic DOM and owner persistence adapter. No network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const read=n=>fs.readFileSync('assets/'+n+'.js','utf8'), view=read('v121-budget-31-33');
const segment=(start,end)=>{const i=view.indexOf('  function '+start+'('),j=view.indexOf('  function '+end+'(',i);assert.ok(i>=0&&j>i);return view.slice(i,j)};
const time=Date.UTC(2026,11,17,14);

function setup(currency,fx,online=true){
 let now=time;
 class Clock extends Date{static now(){return now}}
 let row={ownerId:'A',id:'same',budget:50,budgetSpecified:true,budgetCurrency:currency,expenses:[]};
 let actor='A',gen=1,commit=0,exit=0,release,checkCount=0,controls,button,retired=false;
 const signal=new AbortController(),boxes={},calls=[];
 const node=()=>({append(){},setAttribute(){},addEventListener(k,fn){this[k]=fn}});
 const cloud={currentUserId:()=>actor,currentIdentityGeneration:()=>gen,getLocalTrips:()=>[structuredClone(row)],
   async editOwnedBudgetSettings(before,delta,user,generation,current){
     calls.push(structuredClone(delta));
     assert.deepEqual([before.id,before.ownerId,user,generation],['same','A','A',1]);
     await new Promise(r=>release=r);
     if(!current())throw Error('retired');commit++;
     row={...row,...structuredClone(delta),syncMutationId:'local1'};return structuredClone(row);
   }};
 const window={TravelMateCloud:cloud,TravelMateNext25Source:{snapshot:()=>({ownerId:'A',tripId:'same',userId:'A',epoch:1}),ownerBudgetCurrent:()=>true}};
 const ctx=vm.createContext({window,global:window,Date:Clock,URLSearchParams,location:{search:'?id=same&owner=A'},navigator:{onLine:online},
 localStorage:{getItem:k=>k==='travelmate-eur-rates:'+currency?JSON.stringify(fx):null}});
 vm.runInContext(read('trip-store'),ctx);vm.runInContext(read('v121-budget-read-service'),ctx);
 const reader=window.TravelMateBudgetRead,active={identity:reader.snapshot(),screenController:signal,status:{scrollIntoView(){}}};
 Object.assign(ctx,{reader,active,owner:null,header(){},card:node,option(){},control(tag,key){return boxes[key]={field:node(),input:node()}},
  el(tag){const n=node();if(tag==='form')controls=n;if(tag==='button')button=n;return n},
  retire(){retired=true;ctx.active=null},returnFromSubview(){exit++}});
 vm.runInContext(segment('current','unavailable')+segment('budgetSettings','converter')+'\nbudgetSettings(active.identity)',ctx);
 return {calls,button,active,reader,
 setNow(value){now=value}, timeNow:()=>now, setQuote(value){fx=value}, setOnline(value){ctx.navigator.onLine=value},
 unlimited(){boxes.budgetMode.input.value='unlimited';return controls.submit({preventDefault(){}})},release:()=>release(),revoke(){actor='B';gen++},rotate(){gen++},abort(){signal.abort()},
 submit(value){boxes.budgetMode.input.value='amount';boxes.budgetAmount.input.valueAsNumber=value;return controls.submit({preventDefault(){}})},
 status:()=>[commit,exit,retired],stored:()=>JSON.parse(JSON.stringify(row))};
}
const quote={source:'Synthetic',savedAt:time-1000,rates:{ILS:4,USD:2},date:'2026-12-17'};

// PR 156: bind the actual submit to the rate that produced its EUR value.
// This retains the stock test's deferred commit and real TripStore/read service.
for (const [cause, invalidate] of [
  ['12-hour retrieval deadline', h => h.setNow(quote.savedAt + 43200000)],
  ['offline', h => h.setOnline(false)],
  ['no quote', h => h.setQuote(null)],
  ['changed rate', h => h.setQuote({...quote, rates:{ILS:4, USD:3}})],
  ['changed source', h => h.setQuote({...quote, source:'New feed'})],
  ['changed source URL', h => h.setQuote({...quote, sourceUrl:'https://fixture.invalid/other'})],
  ['changed publication', h => h.setQuote({...quote, date:'2026-12-16'})],
  ['new retrieval identity', h => h.setQuote({...quote, savedAt:time})]
]) test('USD write cannot consume a retired conversion: ' + cause, async () => {
  const h=setup('USD',quote), before=h.stored();
  const first=h.submit(140);
  assert.equal(h.calls.length,1);
  invalidate(h);
  h.release();
  await first;
  assert.deepEqual(h.stored(),before);
  assert.deepEqual(h.status(),[0,0,false]);
  assert.ok(h.active.status.textContent);
  assert.equal(h.button.disabled,false);
  h.setOnline(true);h.setQuote({...quote,savedAt:h.timeNow(),rates:{ILS:4,USD:4}});
  const retry=h.submit(140);
  assert.equal(h.calls.length,2);
  h.release();
  await retry;
  assert.deepEqual(h.status(),[1,1,false]);
  assert.equal(h.stored().budget,35);
  assert.equal(h.stored().budgetFx.eurToEnteredCurrencyRate,4);
  assert.equal(h.stored().budgetFx.enteredAmount,140);
  assert.equal(h.stored().ownerId,'A');
});
test('non-participating FX symbol cannot suppress a legitimate save',async () => {
  const h=setup('USD',quote), pending=h.submit(140);
  h.setQuote({...quote,rates:{ILS:4,USD:2,CHF:0.9}});
  h.release();
  await pending;
  assert.deepEqual(h.status(),[1,1,false]);
  assert.equal(h.stored().budget,70);
});
for(const [currency,amount] of [['EUR',140],['USD',0]]) test(currency + ' native or zero save needs no quote after interruption', async () => {
  const h=setup(currency,quote), pending=h.submit(amount);
  h.setOnline(false);h.setQuote(null);
  h.release();
  await pending;
  assert.deepEqual(h.status(),[1,1,false]);
  assert.equal(h.stored().budget,amount);
});
test('unlimited mode after losing connectivity saves no conversion', async () => {
  const h=setup('USD',quote), pending=h.unlimited();
  h.setQuote(null);h.setOnline(false);
  h.release();
  await pending;
  assert.deepEqual(h.status(),[1,1,false]);
  assert.equal(h.stored().budgetUnlimited,true);
  assert.equal(Object.hasOwn(h.calls[0],'budgetFx'),false);
});
