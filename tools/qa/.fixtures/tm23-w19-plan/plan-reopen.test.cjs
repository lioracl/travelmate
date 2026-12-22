'use strict';
// Real Plan rows, activity editor, metadata commit, plan persistence, trip field merge and readback.
// Substitute only browser peripherals and cloud storage service (synthetic map, no server ACK).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const load=n=>fs.readFileSync('assets/'+n+'.js','utf8');
const p05=fs.readFileSync(path.join(__dirname,'p05-context.cjs'),'utf8'),box={require,process,__dirname,module:{exports:{}},URL,URLSearchParams,Date,Intl,AbortController,setTimeout,clearTimeout,console,queueMicrotask,structuredClone};
vm.runInNewContext(p05+'\nthis.launch=fixture',box);
const {details,unbind}=box.module.exports;
const full=load('custom-trip'),store=load('trip-store'),plan=load('auto-planner'),day='2026-11-11',key='A:T';
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const plannerFunctions=cut(plan,'function buildMetadata(draft,','function invalidatePlanner()')+cut(plan,' function planCopy(value){',' function save(onAccepted,')+
  'window.TravelMatePlanner={'+cut(plan,'context:function(){if(planRetired||!samePlanAuthority())','commitActivity:function(context,activityId,fields,view,selectedWindow')+'};';
const clock=full.slice(0,full.indexOf('\n});')+4);
const flush=async()=>{for(let i=0;i<3;i++)await new Promise(resolve=>setImmediate(resolve))};
function boot(reuse,actor='A',id='T'){
 const h=box.launch('v121-plan-activity.js'),w=h.window,s=h.sandbox;
 const disk=reuse||{trips:new Map(),selection:new Map(),transactions:[]};
 const composite=actor+':'+id;
 if(!disk.trips.has(composite)){
   const t=structuredClone(h.trip);Object.assign(t,{ownerId:actor,id});
   t.activities.push({id:'third',ownerId:actor,tripId:id,title:'מוזיאון '+actor,date:day,time:'23:59',duration:5,scheduleMode:'fixed',notes:'מקור '+actor});
   disk.trips.set(composite,JSON.stringify(t));
 }
 function read(){return JSON.parse(disk.trips.get(composite))}
 const opts={};
 const address=new URL('https://local.test/trip/custom/index.html?id='+id+'&owner='+actor+'&view=plan');
 s.location=address;w.location=address;
 s.localStorage={getItem:k=>disk.selection.get(k)??null,setItem:(k,v)=>{if(opts.noStorage)throw Error('QUOTA');disk.selection.set(k,v)}};
 let generation=7;
 const service={currentUserId:()=>actor,currentIdentityGeneration:()=>generation,
   getLocalTrips:()=>Array.from(disk.trips.values(),t=>JSON.parse(t)),
   async editTripFields(tripId,owner,user,epoch,delay,callback,unused,intent){
     assert.deepEqual([tripId,owner,user,epoch],[id,actor,actor,7]);assert.equal(intent.activities,true);
     if(opts.before)await opts.before();
     if(epoch!==generation||!intent.stillCurrent())throw Error('RETIRED');
     if(opts.deny)throw Error('STALE_VERSION');
     const result=callback(read());assert.ok(result&&result.id===id&&result.ownerId===actor);
     if(!opts.noCommit){
       disk.trips.set(composite,JSON.stringify(result));disk.transactions.push(composite);
     }
     return result;
   }};
 w.TravelMateCloud=service;delete w.TravelMateTripStore;
 vm.runInNewContext(store,s);vm.runInNewContext(clock,s);
 w.TravelMateNext25Source={snapshot:()=>({userId:actor,ownerId:actor,tripId:id,epoch:3,title:'טיול',model:{today:'2026-11-10',phase:'ACTIVE',todayItems:[]}})};
 const trip=w.TravelMateTripStore.getRouteTrip(id,actor);assert.ok(trip);
 Object.assign(s,{planRetired:false,planCloud:service,planStore:w.TravelMateTripStore,planUserId:actor,planGeneration:generation,
   planRouteOwner:actor,id,trip,container:h.find('#plan'),planWritePending:false,planRouteRevision:0,planBaseline:structuredClone(trip),
   noteFlushActive:false,noteFlushRequested:false,render(){}});
 vm.runInNewContext(plannerFunctions,s);h.emit('travelmate:planner-ready');
 function selected(){return h.find('[aria-pressed=true]')&&h.all('[data-wave-plan-date]').find(n=>n.getAttribute('aria-pressed')==='true')?.dataset.wavePlanDate}
 function choose(){h.find('[data-wave-plan-date="'+day+'"]').click();assert.equal(selected(),day)}
 function detail(){
   const row=h.find('[data-wave-activity-id="third"]');assert.ok(row);const btn=row.querySelector('[data-wave-activity-open]');btn.focus();btn.click();
   const modal=details(h);assert.equal(modal?.dataset.waveScreen,'26');assert.equal(modal.dir,'rtl');
   const note=modal.querySelectorAll('input').find(t=>t.type==='text');assert.equal(note.getAttribute('aria-label'),'הערה לפעילות');
   return {btn,modal,note,change(v){note.value=v;note.dispatchEvent({type:'change',target:note})}};
 }
 return {h,disk,read,selected,choose,detail,opts,retire(){generation++;w.dispatchEvent({type:'travelmate:account-context-changed'})},stop(){unbind(h);assert.equal(h.queue.size,0)}};
}
test('PLAN-REOPEN-01 | actual 07 → 26 → note change once → local readback → new controllers and same selected day',async()=>{
 const c=boot();assert.equal(c.selected(),'2026-11-10');c.choose();
 const {disk}=c,prior=c.read(),a=c.detail();
 assert.equal(a.note.value,'מקור A');a.change('הערה חדשה');a.change('הערה חדשה');await flush();
 assert.deepEqual(disk.transactions,[key]);assert.match(a.modal.textContent,/נשמר מקומית וממתין לסנכרון/);assert.doesNotMatch(a.modal.textContent,/נשמר וסונכרן/);
 prior.activities[2].notes='הערה חדשה';assert.deepEqual(c.read(),prior);
 assert.equal(c.h.window.TravelMateTripStore.getRouteTrip('T','A').activities[2].notes,'הערה חדשה');
 c.stop();const again=boot(disk);assert.equal(again.selected(),day);assert.equal(again.h.history.state.travelMatePlanDay.day,day);
 assert.equal(again.detail().note.value,'הערה חדשה');assert.deepEqual(disk.transactions,[key]);again.stop();
});
test('PLAN-REOPEN-02 | selected day and activity note isolated A → B → A, same trip and activity ids',async()=>{
 const a=boot();a.choose();a.detail().change('A only');await flush();a.stop();
 const b=boot(a.disk,'B');assert.equal(b.selected(),'2026-11-10');b.choose();
 const d=b.detail();assert.equal(d.note.value,'מקור B');assert.doesNotMatch(d.modal.textContent,/A only/);
 d.change('B only');await flush();b.stop();
 const back=boot(b.disk);assert.equal(back.selected(),day);assert.equal(back.detail().note.value,'A only');
 assert.equal(back.disk.selection.size,2);assert.deepEqual(back.disk.transactions,[key,'B:T']);back.stop();
});
test('PLAN-REOPEN-03 | same user and activity id in two trips never select or edit the other trip',async()=>{
 const a=boot();a.choose();a.detail().change('Trip One');await flush();a.stop();
 const second=boot(a.disk,'A','U');assert.equal(second.selected(),'2026-11-10');second.choose();
 const row=second.detail();assert.equal(row.note.value,'מקור A');row.change('Trip Two');await flush();second.stop();
 const first=boot(second.disk);assert.equal(first.detail().note.value,'Trip One');assert.deepEqual(first.disk.transactions,[key,'A:U']);first.stop();
});
for(const reason of ['deny','noCommit'])test('PLAN-REOPEN-04 '+reason+' | no synthetic success without storage readback, draft and explicit retry survive',async()=>{
 const c=boot();c.choose();const a=c.detail(),before=c.read();c.opts[reason]=true;
 a.change('ניסיון ידני');await flush();
 assert.equal(a.note.value,'ניסיון ידני');assert.match(a.modal.textContent,/תוכן ההערה לא נשמר/);assert.doesNotMatch(a.modal.textContent,/נשמר מקומית וממתין/);
 assert.deepEqual(c.read(),before);assert.deepEqual(c.disk.transactions,[]);
 const retry=a.modal.querySelectorAll('button').find(n=>n.textContent.includes('נסה שוב לשמור את ההערה'));assert.equal(retry.hidden,false);
 c.opts[reason]=false;retry.click();await flush();assert.equal(retry.hidden,true);assert.deepEqual(c.disk.transactions,[key]);
 c.stop();const d=boot(c.disk);assert.equal(d.detail().note.value,'ניסיון ידני');d.stop();
});
test('PLAN-REOPEN-05 | account retirement while a simulated write waits cancels the admission and cannot republish',async()=>{
 const a=boot();a.choose();const old=a.detail(),prev=a.read();let release;
 a.opts.before=()=>new Promise(resolve=>{release=resolve});old.change('פרטי');await flush();assert.equal(typeof release,'function');
 a.retire();assert.equal(details(a.h),null);release();await flush();
 assert.deepEqual(a.read(),prev);assert.deepEqual(a.disk.transactions,[]);assert.equal(details(a.h),null);
 const b=boot(a.disk,'B');assert.equal(b.selected(),'2026-11-10');b.choose();
 assert.equal(b.detail().note.value,'מקור B');b.stop();a.stop();
});
test('PLAN-REOPEN-06 | conflicting note edited before local update is never silently overwritten',async()=>{
 const c=boot();c.choose();const a=c.detail();const updated=c.read();updated.activities[2].notes='נכתב בלשונית אחרת';
 c.disk.trips.set(key,JSON.stringify(updated));a.change('טיוטה מקומית');await flush();
 assert.deepEqual(c.read(),updated);assert.deepEqual(c.disk.transactions,[]);assert.equal(a.note.value,'טיוטה מקומית');
 assert.match(a.modal.textContent,/תוכן ההערה לא נשמר/);c.stop();
});
test('PLAN-REOPEN-07 | read-only browser storage keeps selection in this tab without claiming restart persistence',()=>{
 const c=boot();c.opts.noStorage=true;c.choose();assert.equal(c.disk.selection.size,0);assert.equal(c.h.history.state.travelMatePlanDay.day,day);
 c.h.emit('travelmate:planner-rendered');assert.equal(c.selected(),day);c.stop();
 const d=boot(c.disk);assert.equal(d.selected(),'2026-11-10');assert.deepEqual(c.disk.transactions,[]);d.stop();
});
test('PLAN-REOPEN-08 | removed day cannot resurrect a stale selection on cold load',()=>{
 const c=boot();c.choose();c.stop();const changed=c.read();changed.end='2026-11-10';changed.days=1;changed.activities.pop();
 c.disk.trips.set(key,JSON.stringify(changed));const d=boot(c.disk);assert.equal(d.selected(),'2026-11-10');
 assert.equal(d.h.find('[data-wave-activity-id="third"]'),null);assert.equal(d.h.history.state.travelMatePlanDay.day,'2026-11-10');d.stop();
});
test('PLAN-REOPEN-09 | input after changing day on a detached row cannot open 26 or write',async()=>{
 const c=boot();c.choose();const btn=c.h.find('[data-wave-activity-open]');
 c.h.find('[data-wave-plan-date="2026-11-10"]').click();assert.equal(btn.isConnected,false);
 btn.click();await flush();assert.equal(!!details(c.h),false);assert.deepEqual(c.disk.transactions,[]);c.stop();
});
