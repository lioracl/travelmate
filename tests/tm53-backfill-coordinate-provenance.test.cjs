'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/app.js','utf8');
const chunk=src.slice(src.indexOf('  var savedPlaceImageBackfillBusy=false;'),src.indexOf('  function insertByTime('));
function fixture(place,valid=true){
 const captures=[],writes=[];let scope=valid;
 const c={trip:{savedPlaces:[place]},placesWritePending:false,placesBaseline:Object.freeze({}),tripStore:{},placeWriteScope:()=>({current:()=>scope}),safePlannerUrl:x=>typeof x==='string'?x:'',window:{TravelMateNearby:{resolveMedia:async p=>{captures.push(p);return {image:'https://example.invalid/photo.png',imageSource:'QA'}}}},persist:async f=>{writes.push(f);},renderSaved(){}};
 vm.createContext(c);vm.runInContext(chunk,c);
 return {run:()=>c.backfillSavedPlaceImages(),captures,writes,retire:()=>{scope=false}};
}
for(const [lat,lon] of [[null,null],['',''],[false,false],[0,0],['0','0']]){
 test('backfill preserves provider coordinate provenance '+JSON.stringify([lat,lon]),async()=>{
  const f=fixture({id:'p',name:'POI',lat,lon});
  await f.run();assert.equal(f.captures[0].lat,lat);assert.equal(f.captures[0].lon,lon);assert.equal(f.writes.length,1);
 });
}
test('retired backfill scope cannot persist media',async()=>{
 const p={id:'p',name:'POI',lat:0,lon:0},f=fixture(p);const work=f.run();f.retire();assert.equal(await work,false);assert.equal(f.writes.length,0);assert.equal(p.image,undefined);
});
