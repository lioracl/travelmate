'use strict';
// The sibling reference folder travels with the TM23 handoff, outside the 204-file product.
// Fail on absent or changed fixtures rather than accepting a reduced Plan suite.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const qa=path.resolve(__dirname,'../../../reference/13-W19-Plan/qa');
for(const [file,hash] of Object.entries({
 'p05-context.cjs':'b1a97420c035dc5c1aa72bdc1a11032eaa97a6fdd9de0d28d91be9b6b8edf209',
 'v121-p05-plan-places.test.js':'7702eeea08f96f83e19d5c0ec8ce220976070d91cf6a4bee315e630b14d3953a',
 'plan-local-ledger.cjs':'8bc17f2effffdfdca71e682cdbd6ee92eed760955723c5cc51a4e42b59e2381c',
 'plan-reopen.test.cjs':'0cef670120a77e714413346d53a7fb72d3f10552dad7d73e2b6fcd3ec57aa6ad'
}))assert.equal(createHash('sha256').update(fs.readFileSync(path.join(qa,file))).digest('hex'),hash,file);
const {open,flush,active,mirror,day}=require(path.join(qa,'plan-local-ledger.cjs'));
const ids=c=>c.log.filter(k=>k===active||k===mirror);
function changeProjection(c,fn){
 const t=c.read();fn(t.activities[2],t);
 for(const key of [active,mirror])c.m.set(key,JSON.stringify([t]));
}
function act(c,mode){
 if(mode==='row'){c.done().click();return;}
 const note=c.note(),panel=c.h.find('.v121-activity-page');
 const box=panel.querySelectorAll('input').find(n=>n.type==='checkbox');
 const control=mode==='note'?note:box;
 if(mode==='note')note.value='עדכון לבדיקה';else box.checked=true;
 control.dispatchEvent({type:'change',target:control});
}
async function suspended(t,mode){
 const c=await open();t.after(()=>c.stop());
 let resume;c.controls.wait=()=>new Promise(resolve=>{resume=resolve;});
 act(c,mode);await flush();
 assert.equal(typeof resume,'function');assert.deepEqual(ids(c),[]);
 return {c,release:async()=>{resume();await flush();}};
}
for(const mode of ['row','note','detail']) {
 for(const [reason,mutate]of Object.entries({
  ownerArray:r=>{r.ownerId=['A'];},tripArray:r=>{r.tripId=['T'];},
  alias:(r,t)=>{t.activities.push({...r,id:r.id+' '});},
  moved:r=>{r.date='2026-11-12';},deleted:r=>{r.deletedAt=1;},pending:r=>{r.deletePending=true;},
  duplicate:(r,trip)=>{trip.activities.push({...r,ownerId:'B'});},tombstone:r=>{r.deleted_at='2026-11-11';},
  wrongTrip:r=>{r.tripId='other';},foreign:r=>{r.ownerId='other';},conflict:r=>{if(mode==='note')r.notes='other';else r.done=true;}
 })){
  test('25/26 • '+mode+' must preserve both offline copies when '+reason+' arises inside the wait',async t=>{
   const {c,release}=await suspended(t,mode);
   changeProjection(c,mutate);const prior=c.m.get(active);await release();
   assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
  });
 }
 test('25/26 • '+mode+' rejects expired account and never persists into another user’s copy',async t=>{
  const {c,release}=await suspended(t,mode);const prior=c.m.get(active);c.expire();await release();
  assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
 });
 test('25/26 • '+mode+' persists to both mirrors across offline reopen under original user and selected day',async t=>{
  const {c,release}=await suspended(t,mode);await release();assert.ok(ids(c).length>=2);
  assert.equal(c.m.get(active),c.m.get(mirror));
  const restored=await open(new Map(c.m));t.after(()=>restored.stop());assert.equal(restored.selected(),day);
  const row=restored.read().activities[2];
  assert.equal(row.ownerId,'A');assert.equal(row.tripId,'T');assert.equal(row.date,day);
  if(mode==='note')assert.equal(restored.note().value,'עדכון לבדיקה');else assert.equal(row.done,true);
 });
}

for(const [risk,change] of Object.entries({
 foreign:r=>{r.ownerId='B';},wrongTrip:r=>{r.tripId='another';},removed:r=>{r.deleted=true;},
 held:r=>{r.deletePending=true;},duplicate:(r,tr)=>tr.activities.push({...r,tripId:'F'})
})){
 test('07-01 • hide non-admissible Plan row on reopen: '+risk,async t=>{
  const base=await open();t.after(()=>base.stop());
  changeProjection(base,change);const copy=await open(new Map(base.m));t.after(()=>copy.stop());
  assert.equal(copy.h.all('[data-wave-activity-id="third"]').length,0);
  assert.deepEqual(ids(copy),[]);
 });
}
for(const change of ['moved','retired','scope','collision','alias','ownerArray','tripArray'])test('Plan storage • reject '+change+' at the canonical writer even without UI',async t=>{
 const c=await open();t.after(()=>c.stop());
 const base=c.read(),request=structuredClone(base);request.activities[2].notes='new';
 changeProjection(c,(r,tr)=>{
   if(change==='moved')r.date='2026-11-12';
   if(change==='retired')r.deletePending=true;
   if(change==='scope')r.ownerId='B';
   if(change==='collision')tr.activities.push({...r});
   if(change==='ownerArray')r.ownerId=['A'];
   if(change==='tripArray')r.tripId=['T'];
   if(change==='alias')tr.activities.push({...r,id:' '+r.id});
 });
 const prior=c.m.get(active),store=c.h.window.TravelMateTripStore;
 await assert.rejects(async()=>store.saveTripFields(request,base,['activities'],{
  userId:'A',generation:c.service.currentIdentityGeneration(),itineraryCurrent:()=>true
 }),/ACTIVITY|TRIP_FIELD_CONFLICT/);
 assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
});

for(const [reason,edit] of Object.entries({
 ownerArray:r=>{r.ownerId=['A'];},tripArray:r=>{r.tripId=['T'];},
 tombstone:r=>{r.deleted=true;},moved:r=>{r.date='2026-11-12';},
 foreign:r=>{r.tripId='B';},removed:(r,t)=>{t.activities.pop();},
 duplicate:(r,t)=>t.activities.push({...r}),alias:(r,t)=>t.activities.push({...r,id:r.id+' '}),range:(r,t)=>{t.days=1;}
})){
 test('26 • open note loses visibility and editability on '+reason+' notification',async t=>{
  const c=await open();t.after(()=>c.stop());const note=c.note();assert.equal(note.value,'מקור');
  changeProjection(c,edit);const prior=c.m.get(active);
  c.h.window.dispatchEvent({type:'travelmate:local-trips-updated'});await flush();
  assert.equal(note.value,'');assert.equal(note.disabled,true);assert.deepEqual(ids(c),[]);
  note.value='must not save';note.dispatchEvent({type:'change',target:note});
  await flush();assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
 });
}
test('26 • unrelated price update does not clear the text being edited',async t=>{
 const c=await open();t.after(()=>c.stop());const note=c.note();note.value='טיוטה';
 changeProjection(c,(r,d)=>{d.budget=1234;});
 c.h.window.dispatchEvent({type:'travelmate:local-trips-updated'});await flush();
 assert.equal(note.value,'טיוטה');assert.equal(!!note.disabled,false);assert.deepEqual(ids(c),[]);
});

for(const mode of ['row','note','detail'])test('25/26 • '+mode+' checks selected day against the current trip range while waiting',async t=>{
 const {c,release}=await suspended(t,mode);
 changeProjection(c,(r,d)=>{d.days=1;});const prior=c.m.get(active);await release();
 assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
});

for (const draft of [false,true]) test('26 • notification of a newer local note '+(draft?'retains a draft and does not overwrite the other writer':'updates pristine controls before the next edit'),async t=>{
 const c=await open();t.after(()=>c.stop());
 const note=c.note(),box=c.h.find('.v121-activity-page').querySelectorAll('input').find(n=>n.type==='checkbox');
 if(draft)note.value='important unsaved draft';
 changeProjection(c,r=>{r.notes='latest';r.done=true;});
 c.h.window.dispatchEvent({type:'travelmate:local-trips-updated'});await flush();
 assert.equal(note.value,draft?'important unsaved draft':'latest');
 assert.equal(box.checked,true);assert.deepEqual(ids(c),[]);
 if(!draft)note.value='after seeing latest';
 note.dispatchEvent({type:'change',target:note});await flush();
 assert.equal(c.read().activities[2].notes,draft?'latest':'after seeing latest');
 assert.equal(c.read().activities[2].done,true);assert.equal(c.m.get(active),c.m.get(mirror));
 if(draft)assert.deepEqual(ids(c),[]);
});

function detailButton(c,label){
 return c.h.find('.v121-activity-page')?.querySelectorAll('button').find(n=>n.textContent===label);
}
for (const state of ['moved','silentlyMoved','refresh','cancel','dialog','lock','positive'])test('26 • ordinary removal stays with the open day: '+state,async t=>{
 const c=await open();t.after(()=>c.stop());
 let refreshes=0,release;
 function move(){changeProjection(c,r=>{r.date='2026-11-12';});}
 c.service.refreshOwnedItineraryProjection=async (trip,admitted)=>{
  assert.equal(trip.id,'T');refreshes++;
  if(state==='refresh')move();
  return admitted();
 };
 c.note();
 const opener=detailButton(c,'מחיקת הפעילות');assert.ok(opener);
 if(state==='moved'||state==='silentlyMoved')move();
 if(state==='moved')c.h.window.dispatchEvent({type:'travelmate:local-trips-updated'});
 opener.click();await flush();
 const confirm=detailButton(c,'מחיקה');
 if(['moved','silentlyMoved','refresh'].includes(state)){
  assert.equal(!!confirm,false);assert.equal(refreshes,Number(state==='refresh'));
 }else{
  assert.ok(confirm);assert.equal(refreshes,1);
  if(state==='dialog')move();
  if(state==='lock')c.controls.wait=()=>new Promise(resolve=>{release=resolve;});
  if(state==='cancel')detailButton(c,'ביטול').click();else confirm.click();
  await flush();
  if(state==='lock'){assert.equal(typeof release,'function');move();release();await flush();}
 }
 if(state==='positive'){
  assert.equal(c.read().activities.length,2);assert.equal(c.read().activities.some(r=>r.id==='third'),false);
  assert.equal(!!c.h.find('.v121-activity-page'),false);
 }else{
  assert.deepEqual(ids(c),[]);assert.equal(c.read().activities[2].date,state==='cancel'?day:'2026-11-12');
 }
 assert.equal(c.m.get(active),c.m.get(mirror));
});
