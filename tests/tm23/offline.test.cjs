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

// Use the same W19 DOM and real local ledger; expose the editor part omitted by that metadata-only fixture.
async function edit27(t,kind='edit'){
 const base=await open();t.after(()=>base.stop());
 if(kind==='zero')changeProjection(base,row=>{row.id=0;});
 const c=await open(new Map(base.m));t.after(()=>c.stop());
 const {sandbox:s,window:w}=c.h;
 const code=fs.readFileSync('assets/auto-planner.js','utf8');
 const cut=(a,b)=>{const i=code.indexOf(a),j=code.indexOf(b,i);assert.ok(i>=0&&j>i,a);return code.slice(i,j);};
 const proto=Object.getPrototypeOf(c.h.document.createElement('select'));
 Object.defineProperty(proto,'options',{get(){return this.children;}});
 proto.hasAttribute=function(key){return this.getAttribute(key)!=null;};
 s.FormData=class {
  constructor(form){this.form=form;}
  *[Symbol.iterator](){for(const [k,v]of Object.entries(this.form.elements))if(!v.disabled)yield [k,String(v.value??'')];}
 };
 s.crypto=w.crypto;s.candidate=false;s.requestAnimationFrame=callback=>queueMicrotask(callback);
 s.dateOptions=Array.from({length:c.read().days},(_,n)=>({value:'2026-11-'+(10+n)}));
 require('node:vm').runInNewContext(cut('function arrivalBufferValue(value)','function makeActivity(')+
  code.split('\n').find(s=>s.startsWith('function makeActivity('))+'\n'+
  cut('function buildActivity(draft,','function buildMetadata(draft,')+
  'Object.assign(window.TravelMatePlanner,{loadArrivalBuffer,syncArrivalBuffer,'+
  cut('commitActivity:function(context,activityId,fields,view,selectedWindow','};sortChronologically();')+'});',s);
 if(kind==='add')c.h.find('.v121-plan-actions').querySelector('[data-wave-plan-add]').click();
 else{
  const id=kind==='zero'?'0':'third';
  c.h.all('.v121-plan-row').find(row=>String(row.dataset.waveActivityId)===id).querySelector('[data-wave-activity-open]').click();
  detailButton(c,'עריכת הפעילות').click();
 }
 const form=c.h.find('.v121-activity-form');
 assert.ok(form);const fields=form.elements;
 fields.title.value='מוזיאון יפן';fields.category.value='תרבות';
 form.dispatchEvent({type:'input',target:fields.title});
 return {c,form,fields,submit:async()=>{form.dispatchEvent({type:'submit',preventDefault(){}});await flush();}};
}
for(const kind of ['edit','zero','add'])test('27-02 • persist exactly one '+kind+' on the selected day, read both copies on return',async t=>{
 const {c,form,fields,submit}=await edit27(t,kind);assert.equal(fields.date.value,day);
 await submit();
 const rows=c.read().activities;
 assert.equal(rows.length,kind==='add'?4:3);
 const row=kind==='add'?rows.at(-1):rows[2];
 assert.equal(row.title,'מוזיאון יפן');assert.equal(row.date,day);
 if(kind!=='add'){assert.equal(row.id,kind==='zero'?0:'third');assert.equal(row.notes,'מקור');}
 assert.equal(c.m.get(active),c.m.get(mirror));assert.equal(form.isConnected,false);
 const again=await open(new Map(c.m));t.after(()=>again.stop());
 assert.equal(again.read().activities.filter(r=>r.title==='מוזיאון יפן').length,1);
});
for (const kind of ['edit','add'])for(const elapsed of ['before','during'])test('27-02 • '+kind+' refuses dates removed '+elapsed+' the save',async t=>{
 const {c,submit}=await edit27(t,kind);
 let resolve;
 if(elapsed==='during'){
  c.controls.wait=()=>new Promise(r=>{resolve=r;});await submit();assert.equal(typeof resolve,'function');
 }
 changeProjection(c,(r,tr)=>{tr.end=tr.start;tr.days=1;});
 const before=c.m.get(active);
 if(elapsed==='during'){resolve();await flush();}else await submit();
 assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),before);assert.equal(c.m.get(mirror),before);
});

test('27-03 • discard and resume conserve the draft, cancellation writes no bytes',async t=>{
 const {c,fields,form}=await edit27(t);
 const prior=c.m.get(active),cancel=form.querySelector('.v121-activity-cancel');
 cancel.click();detailButton(c,'המשך עריכה').click();assert.equal(fields.title.value,'מוזיאון יפן');
 cancel.click();detailButton(c,'יציאה ללא שמירה').click();
 assert.equal(form.isConnected,false);assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);
});
test('27 • duplicate submit under a held projection lock creates one itinerary entry',async t=>{
 const {c,submit}=await edit27(t,'add');let release,calls=0;
 c.controls.wait=()=>{calls++;return new Promise(r=>{release=r;});};await submit();await submit();
 assert.equal(calls,1);release();await flush();
 assert.equal(c.read().activities.filter(r=>r.title==='מוזיאון יפן').length,1);
 assert.equal(c.m.get(active),c.m.get(mirror));
});
test('27 • secondary selection cannot modify the place while the save is in progress',async t=>{
 const {c,form,submit,fields}=await edit27(t);
 const picker=form.querySelector('.v121-activity-saved-place').querySelector('button');
 const w=c.h.window;let opened=0,release;
 w.TravelMatePlaces40={openSavedPicker:(_n,done)=>{opened++;done({id:'x',name:'Late'});return true;}};
 picker.disabled=false;
 const before=fields.locationName.value;
 c.controls.wait=()=>new Promise(r=>{release=r;});await submit();
 picker.click();release();await flush();
 assert.equal(opened,0);assert.equal(fields.locationName.value,before);assert.equal(c.read().activities[2].title,'מוזיאון יפן');
});
for (const change of ['earlierEnd','shorter','lateStart','calendar'])test('27 • canonical day validation '+change,async t=>{
 const c=await open();t.after(()=>c.stop());
 const base=c.read(),request=structuredClone(base);request.activities[2].title='new title';
 if(change==='calendar')request.activities[2].date='2026-11-31';
 changeProjection(c,(r,tr)=>{
  if(change==='calendar'){tr.end='2026-12-06';tr.days=27;}
  if(change==='earlierEnd')tr.end='2026-11-10';
  if(change==='shorter')tr.days=1;
  if(change==='lateStart')tr.start='2026-11-12';
 });
 const prior=c.m.get(active),store=c.h.window.TravelMateTripStore;
 await assert.rejects(async()=>store.saveTripFields(request,base,['activities'],{
  userId:'A',generation:c.service.currentIdentityGeneration(),itineraryCurrent:()=>true
 }),/ACTIVITY|TRIP_FIELD_CONFLICT/);
 assert.deepEqual(ids(c),[]);assert.equal(c.m.get(active),prior);assert.equal(c.m.get(mirror),prior);
});

test('27 • usable compact scheduling and accessible correctable date error (DOM and styles, not pixels)',async t=>{
 const {c,form,fields,submit}=await edit27(t,'add');
 const css=fs.readFileSync('assets/v121-plan-activity.css','utf8');
 assert.equal(form.closest('[data-wave-screen="27"]').dir,'rtl');
 for(const key of ['time','date','duration','title','category','locationName']){
  const label=fields[key].closest('label');assert.ok(label.textContent.trim());assert.ok(label.querySelector('i'));
 }
 changeProjection(c,(r,tr)=>{tr.days=1;tr.end=tr.start;});
 await submit();assert.deepEqual(ids(c),[]);assert.ok(form.isConnected);
 assert.match(form.querySelector('p').textContent,/היום כבר אינו בטווח הטיול/);
 assert.equal(fields.title.value,'מוזיאון יפן');
 assert.equal(fields.date.max,c.read().end);
 assert.equal(c.h.document.activeElement===fields.date,true);
 fields.date.value=c.read().start;
 await submit();
 assert.equal(c.read().activities.at(-1).date,'2026-11-10');
 assert.equal(c.read().activities.at(-1).title,'מוזיאון יפן');
 assert.match(css,/@container activity-editor\s*\(min-width:\s*\d+rem\)[^{]*\{[^{}]*data-field="date"[^{}]*data-field="time"[^{}]*\{[^}]*grid-column:\s*auto/);
 assert.match(css,/data-theme="dark"[^{}]*data-wave-screen="27"[^{}]*\.v121-activity-field[^{}]* i\s*\{[^}]*color:/);
});

test('27 • a fresh calendar in a different month can correct a refused draft without a second append',async t=>{
 const {c,submit,form,fields}=await edit27(t,'add');
 changeProjection(c,(r,tr)=>{tr.start='2026-12-10';tr.end='2026-12-13';tr.days=4;});
 await submit();assert.deepEqual(ids(c),[]);assert.equal(fields.date.min,'2026-12-10');assert.equal(fields.date.max,'2026-12-13');
 fields.date.value='2026-12-13';await submit();
 assert.equal(c.read().activities.length,4);assert.equal(c.read().activities[3].date,'2026-12-13');
 assert.equal(c.read().activities[3].title,'מוזיאון יפן');
 assert.equal(c.m.get(active),c.m.get(mirror));assert.equal(form.isConnected,false);
});
