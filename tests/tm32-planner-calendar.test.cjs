'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/smart-plan-tools.js'),'utf8');
function fixture(start){
 const buttons=[],events={},calls=[];
 const days=Array.from({length:3},()=>{const actions={querySelector(){return this.button||null},insertBefore(b){this.button=b;buttons.push(b)}};const heading={querySelector(){return actions}};return{querySelector(){return heading}}});
 const document={readyState:'complete',querySelectorAll(selector){return selector.startsWith('[data-generated-days]')?days:[]},createElement(){return{dataset:{},setAttribute(k,v){this[k]=v}}},addEventListener(name,fn){events[name]=fn}};
 const window={TravelMateTripStore:{getTrip(){return {start}}},TravelMateAutoPlaces:{replaceDay(value){calls.push(value)}}};
 vm.runInNewContext(source,{document,window,location:{search:'?id=T'},URLSearchParams,Date});
 events['travelmate:planner-rendered'](); // idempotence
 for(const b of buttons)events.click({target:{closest(selector){return selector==='[data-smart-replace-day]'?b:null}}});
 return {dates:buttons.map(b=>b.dataset.smartReplaceDay),calls,labels:buttons.map(b=>b['aria-label'])};
}
for(const zone of ['Pacific/Kiritimati','Pacific/Auckland','America/Los_Angeles','Asia/Jerusalem']){
 test('replace-day preserves calendar-date and dispatches correct day in '+zone,()=>{
  const prior=process.env.TZ;process.env.TZ=zone;
  try{
   const result=fixture('2026-12-31');
   assert.deepEqual(result.dates,['2026-12-31','2027-01-01','2027-01-02']);
   assert.deepEqual(result.calls,result.dates);
   assert.equal(new Set(result.labels).size,3);
   assert.deepEqual(fixture('2027-03-13').dates,['2027-03-13','2027-03-14','2027-03-15']);
  }finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior}
 });
}

