'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/trip-context.js','utf8');
function fixture(mode, flags={}){
 const actor=mode==='guest'?'':'A',owner=mode==='shared'?'B':actor;
 let trip={id:'T',ownerId:owner,...flags},calls=0;
 const win={location:{pathname:'/trip/custom/',search:'?id=T'+(mode==='shared'?'&owner=B':'')},navigator:{onLine:true},
 TravelMateTripStore:{getRouteTrip:()=>trip},TravelMateCloud:{
 currentUserId:()=>actor,currentIdentityGeneration:()=>1,localStorageStatus:()=>({state:'READY',userId:actor}),
 getSession:async()=>{calls++;return {user:{id:actor},expires_at:Date.now()/1000+60}},
 subscribeToSharedTrip:async()=>()=>{},listTripMembers:async()=>[{user_id:'A',role:'viewer'}]}};
 vm.runInNewContext(source,{window:win,URLSearchParams,Date});
 const read=win.TravelMateTripContext.captureRouteRead(win,()=>{});
 return {read,calls:()=>calls,replace:row=>{trip={...trip,...row}}};
}
for(const mode of ['guest','owner','shared']){
 test(mode+' rejects a trip with the historical boolean deletion marker before proof',async()=>{
  const h=fixture(mode,{deleted:true});assert.equal(await h.read.verify(),null);assert.equal(h.read.current(),null);assert.equal(h.calls(),0);h.read.close();
 });
 test(mode+' retires a previously admitted projection immediately after boolean deletion',async()=>{
  const h=fixture(mode);assert.equal((await h.read.verify()).id,'T');h.replace({deleted:true});assert.equal(h.read.current(),null);assert.equal(await h.read.verify(),null);h.read.close();
 });
 test(mode+' permits an active projection with explicit deleted false',async()=>{
  const h=fixture(mode,{deleted:false});assert.equal((await h.read.verify()).id,'T');h.read.close();
 });
}

