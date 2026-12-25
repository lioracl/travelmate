'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const today=require('../assets/custom-trip.js');
const now=new Date(2026,11,20,10,0),date='2026-12-20';
const row=(extra={})=>({id:'a',title:'Activity',name:'Place',date,time:'11:00',duration:60,...extra});
const trip=(activities=[],savedPlaces=[])=>({id:'T',ownerId:'A',start:date,end:'2026-12-21',activities,savedPlaces});
for(const extra of [{ownerId:'B'},{ownerId:['A']},{tripId:'U'},{deleted:true},{deletedAt:'gone'},{deleted_at:'gone'},{deletePending:true},{id:false}]){
 for(const kind of ['activity','place'])test('Today excludes invalid '+kind+' '+JSON.stringify(extra),()=>{
  const t=kind==='activity'?trip([row(extra)]):trip([],[row(extra)]),m=today.model(t,now);
  assert.equal(m.todayItems.length,0);assert.equal(m.items.length,0);assert.equal(m.firstScheduled,null);assert.equal(m.currentOrNext,null);assert.equal(today.summary(t).total,0);
 });
}
test('Today rejects ambiguous ids including foreign collision',()=>{const t=trip([row(),row({ownerId:'B'})]); assert.equal(today.model(t,now).items.length,0)});
test('Today retains valid legacy and scoped rows and separates activity and place namespace',()=>{const t=trip([row(),row({id:'b',done:true,ownerId:'A',tripId:'T'})],[row({ownerId:'A'})]); const m=today.model(t,now);assert.equal(m.todayItems.length,3);assert.equal(m.completedToday,1);assert.equal(m.remainingToday,2);assert.equal(today.summary(t).completed,1)});
test('Today does not throw on malformed collection containers',()=>{const t=trip({},false);assert.equal(today.model(t,now).items.length,0)});
