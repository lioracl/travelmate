'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {runtime,copy,trip,ledger}=require('./tm22/runtime.cjs');
const source=fs.readFileSync('assets/trip-experience.js','utf8');
test('legacy quote fence rejects changes to the exact submitted conversion',()=>{
 const a=source.indexOf('  function budgetEditorEuros'),b=source.indexOf('  function budgetEditorDisplay',a);
 const now=Date.now(),state={localCurrency:'CZK',rates:{CZK:25},rateDate:new Date(now).toISOString().slice(0,10),rateRetrievedAt:now-1000,rateSource:'synthetic',rateSourceUrl:'https://example.invalid'};
 const ctx={state,navigator:{onLine:true},Date};vm.runInNewContext(source.slice(a,b),ctx);
 const fx={enteredAmount:250,enteredCurrency:'CZK',eurToEnteredCurrencyRate:25,rateDate:state.rateDate,retrievedAt:state.rateRetrievedAt,source:'synthetic',sourceUrl:state.rateSourceUrl};
 assert.equal(ctx.budgetQuoteCurrent(fx,10),true);
 for(const [key,value] of [['rateRetrievedAt',now],['rateDate','2000-01-01'],['rateSource','other'],['rateSourceUrl','https://other.invalid'],['localCurrency','USD'],['rates',{CZK:30}]]){
  const before=state[key];state[key]=value;assert.equal(ctx.budgetQuoteCurrent(fx,10),false,key);state[key]=before;
 }
 ctx.navigator.onLine=false;assert.equal(ctx.budgetQuoteCurrent(fx,10),false);
 assert.equal(ctx.budgetQuoteCurrent({enteredCurrency:'CZK',enteredAmount:0},0),true);
});
test('legacy budget guard is rechecked at the final canonical write after async authority',async t=>{
 const c=await runtime(t),before=await c.cloud.getTrip('one','A'),draft={...copy(before),budget:100};
 let calls=0;
 const options={userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000,budgetWriteCurrent:()=>true};
 // Revoke on the second confirmation, at or before the locked write.
 options.budgetWriteCurrent=()=>++calls<3;
 await assert.rejects(c.store.saveTripFields(draft,before,['budget'],options),/BUDGET_QUOTE_RETIRED/);
 assert.equal(calls,3);assert.equal(c.disk().budget,before.budget);assert.equal(c.server.writes.length,0);
 // Valid quote can still admit the intended delta.
 options.budgetWriteCurrent=()=>true;
 const saved=await c.store.saveTripFields(draft,before,['budget'],options);
 assert.equal(saved.budget,100);assert.equal(c.disk().budget,100);
});

test('an itinerary editor cannot use legacy budget guard to acquire financial access',async t=>{
 const server=ledger([trip('shared','B',{budget:950})]);
 server.share('shared','B','A','editor');
 const c=await runtime(t,server),before=await c.cloud.getTrip('shared','B');
 assert.equal(before.budget,undefined);
 await assert.rejects(c.store.saveTripFields({...copy(before),budget:100},before,['budget'],
   {userId:'A',generation:c.cloud.currentIdentityGeneration(),budgetWriteCurrent:()=>true}),/BUDGET_ACCESS_FORBIDDEN/);
 assert.equal(server.get('shared','B').doc.budget,950);assert.equal(server.writes.length,0);
});
