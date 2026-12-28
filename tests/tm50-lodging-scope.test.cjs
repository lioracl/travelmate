'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/custom-trip.js','utf8');
function fixture(savedPlaces,activities=[]){
 const trip={id:'T',ownerId:'A',city:'QA',savedPlaces,activities};
 const context={document:{body:{dataset:{screenId:'06'}}},window:{TravelMateToday:require('../assets/custom-trip.js')},localTrip:()=>trip,tripUser:'A',tripId:'T',tripEpoch:1};
 vm.createContext(context);
 vm.runInContext(src.slice(src.indexOf('  function isLodgingRecord('),src.indexOf('  function formatOverviewDate(')),context);
 const snap=()=>JSON.parse(JSON.stringify(context.window.TravelMateLodging41Source.snapshot()));
 return {context,trip,snap,overview:()=>context.overviewLodging(trip)};
}
const hotel=(extra={})=>({id:'hotel',name:'QA Hotel',category:'hotel',...extra});
for(const extra of [{ownerId:'B'},{tripId:'U'},{deleted:true},{deletedAt:'2026-01-01'},{deleted_at:'gone'},{deletePending:true},{id:' '},{id:false}]){
 test('Lodging hides inadmissible saved row '+JSON.stringify(extra),()=>{
  const f=fixture([hotel(extra)]);assert.equal(f.snap().places.length,0);assert.equal(f.overview(),null);
 });
 test('Lodging hides inadmissible activity '+JSON.stringify(extra),()=>{
  const f=fixture([],[{...hotel(extra),title:'QA Activity'}]);assert.equal(f.snap().places.length,0);assert.equal(f.overview(),null);
 });
}
test('Lodging preserves old unscoped and valid owned rows; rejects foreign linked source',()=>{
 const f=fixture([hotel({id:'a'}),hotel({id:'b',ownerId:'A',tripId:'T'}),hotel({id:'foreign',ownerId:'B'})],[{id:'activity',category:'hotel',title:'Valid Activity',linkedHotelId:'foreign'}]);
 assert.deepEqual(f.snap().places.map(x=>x.id),['a','b','activity']);assert.equal(f.overview().id,'a');
});
test('Lodging hides ambiguous saved and activity identifiers even if collision is foreign',()=>{
 const f=fixture([hotel({id:7}),hotel({id:'7',ownerId:'B'})],[{id:9,category:'hotel',title:'Owned'},{id:'9',category:'hotel',title:'Other',tripId:'U'}]);
 assert.equal(f.snap().places.length,0);assert.equal(f.overview(),null);
});
test('Lodging does not duplicate a valid linked hotel activity',()=>{
 const f=fixture([hotel()],[{id:'act',category:'hotel',title:'Activity',linkedHotelId:'hotel'}]);assert.deepEqual(f.snap().places.map(x=>x.id),['hotel']);
});

for(const [label,items,expected] of [
 ['hotel',[hotel()],true],['guest house',[hotel({category:'guest_houses'})],true],
 ['explicit base',[hotel({category:'',isTripBase:true})],true],
 ['name only',[hotel({name:'Hotel walking tour',category:''})],false],
 ['retired',[hotel({deletedAt:'then'})],false],['ignored',[hotel({ignored:true})],false],
 ['foreign',[hotel({tripId:'U'})],false],['collision',[hotel(),hotel({ownerId:'B'})],false]
]){
 test('06 readiness admits only related lodging: '+label,()=>{
  const {context,trip}=fixture(items);
  const brief=fs.readFileSync('assets/today-brief.js','utf8');
  context.w=context.window;context.t=String;
  vm.runInContext(brief.slice(brief.indexOf('function lodging('),brief.indexOf('function docs(')),context);
  assert.equal(context.lodging(trip),expected);
  trip.activities=[{id:'visit',date:'2028-02-29',ownerId:'B'}];
  assert.equal(context.planned(trip),false);
  trip.activities[0].ownerId='A';assert.equal(context.planned(trip),true);
 });
}
