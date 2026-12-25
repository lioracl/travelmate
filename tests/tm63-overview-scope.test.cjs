'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/custom-trip.js','utf8');
const ctx={window:{TravelMateToday:require('../assets/custom-trip.js')},normalizedTime:x=>x,overviewTimingMode:()=> 'planned'};
vm.createContext(ctx);vm.runInContext(src.slice(src.indexOf('  function overviewItems('),src.indexOf('  function overviewTimeMinutes('))+src.slice(src.indexOf('  function isLodgingRecord('),src.indexOf('  function overviewLodging(')),ctx);
const row=(extra={})=>({id:'a',title:'Activity',name:'Place',date:'2026-12-20',time:'10:00',...extra});
for(const extra of [{ownerId:'B'},{tripId:'U'},{deleted:true},{deletedAt:'gone'},{deleted_at:'gone'},{deletePending:true},{id:false}]){
 test('Overview excludes inadmissible activity '+JSON.stringify(extra),()=>assert.equal(ctx.overviewItems({id:'T',ownerId:'A',activities:[row(extra)],savedPlaces:[]},true).length,0));
 test('Overview excludes inadmissible saved place '+JSON.stringify(extra),()=>assert.equal(ctx.overviewItems({id:'T',ownerId:'A',activities:[],savedPlaces:[row(extra)]},true).length,0));
}
test('Overview rejects ambiguous identifiers including foreign collision',()=>assert.equal(ctx.overviewItems({id:'T',ownerId:'A',activities:[row(),row({ownerId:'B'})],savedPlaces:[]},true).length,0));
test('Overview preserves valid legacy and owned records, includes done only when requested',()=>{const trip={id:'T',ownerId:'A',activities:[row(),row({id:'b',done:true,ownerId:'A',tripId:'T'})],savedPlaces:[row({id:'c'})]};assert.equal(ctx.overviewItems(trip,true).length,3);assert.equal(ctx.overviewItems(trip,false).length,2)});
