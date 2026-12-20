'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/v121-places40.js','utf8');
const start=source.indexOf('  function freeTimePlanOwner('),end=source.indexOf('  function openFreeTimeFromPlan(',start);
const owner={trip:{id:'T',ownerId:'A',start:'2026-12-20',end:'2026-12-22'},tripId:'T',ownerId:'A',userId:'A',generation:7,epoch:3};
const scope={trip:owner.trip,userId:'A',generation:7,epoch:3};
function check(active,view='plan',overrides={}) {
 const env={context:()=>active,disposed:false,root:null,window:{TravelMateHistory:{}},document:{body:{dataset:{tripView:view}}},...overrides};
 return vm.runInNewContext(source.slice(start,end)+'\nfreeTimePlanOwner',env);
}
test('free-time entry admits exactly the current owned plan day',()=>{
 assert.ok(start>=0&&end>start);
 const gate=check(owner);
 assert.equal(gate(scope,'2026-12-21'),owner);
 for(const candidate of [{...scope,userId:'B'},{...scope,generation:8},{...scope,epoch:4},{...scope,trip:{...owner.trip,ownerId:'B'}}])assert.equal(gate(candidate,'2026-12-21'),null);
 assert.equal(gate(scope,'2026-12-23'),null);
 assert.equal(gate(scope,'invalid'),null);
 assert.equal(check(null)(scope,'2026-12-21'),null);
 assert.equal(check(owner,'places')(scope,'2026-12-21'),null);
 // Plan renders before the Places viewchange listener removes its previous root.
 assert.equal(check(owner,'plan',{root:{}})(scope,'2026-12-21'),owner);
});
test('plan control uses the exact navigation admission instead of offering a guest no-op',()=>{
 const plan=fs.readFileSync('assets/v121-plan-activity.js','utf8');
 assert.match(plan,/free\.disabled=!window\.TravelMatePlaces40\?\.canOpenFreeTimeFromPlan\?\.\(c,selectedDate\)/);
 assert.match(source,/var owner=freeTimePlanOwner\(scope,day\)/);
 assert.match(source,/if\(!owner \|\| root \|\| !trigger\?\.isConnected/);
});
