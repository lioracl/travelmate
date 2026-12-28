'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,trip,ledger,copy,pause}=require('../tm22/runtime.cjs');
const {mount}=require('./runtime.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(condition,reason){
  for(let i=0;i<100;i++){if(condition())return;await tick();}
  assert.ok(condition(),reason);
}
const text=n=>n?[n.textContent,...n.children.map(text)].join(' '):'';
const today='2028-02-29',tomorrow='2028-03-01';
const entries=(date,id)=>[
  {id:'booked-'+id,date,time:'12:00',title:'Train',duration:60,scheduleMode:'fixed'},
  {id,date,time:'13:10',title:'Park '+id,duration:30,scheduleMode:'planned',note:'private'}
];
async function smart(t,day=today,extra={},isolated=false){
  const record=trip('one','A',{activities:[...entries(today,'X'),...entries(tomorrow,'Y')],...extra});
  const h=await runtime(t,ledger([record]));
  await h.cloud.getTrip('one','A');
  const {doc}=mount('06'),win=h.win,events=[],loads=[],chosen={day,clock:[2028,1,29,12,0]},url=new URL('https://synthetic.invalid/trip/custom/?id=one&owner=A');
  const plan=doc.createElement('section'),trigger=doc.createElement('button');
  doc.body.dataset.screenId='06';doc.body.dataset.tripView='plan';
  plan.className='v121-plan-native';trigger.dataset.wavePlanSmart='';plan.append(trigger);doc.body.append(plan);
  const select=plan.querySelector.bind(plan);
  plan.querySelector=k=>k==='[data-wave-plan-date][aria-pressed="true"]'?{dataset:{wavePlanDate:chosen.day}}:select(k);
  const query=doc.querySelector;
  doc.querySelector=k=>k==='#plan .v121-plan-native'?plan:query(k);
  trigger.closest=k=>k==='#plan .v121-plan-native'?plan:plan.closest(k);
  doc.addEventListener=doc.body.addEventListener.bind(doc.body);
  doc.dispatchEvent=e=>events.push(e.type);
  class Clock extends Date { constructor(...args){super(...(args.length?args:chosen.clock));} }
  Object.assign(win,{document:doc,Event,AbortController,Date:Clock,URLSearchParams,location:url,queueMicrotask,
    TravelMateHistory:{pushOverlay(){},closeOverlay(){}},TravelMateFeatures:{load:async()=>true},
    TravelMateNext25Source:{snapshot:()=>({userId:'A',ownerId:'A',tripId:'one',epoch:1})},
    TravelMateTripContext:{transitionAssessmentsForDate(candidate,date){
      const row=candidate.activities.find(r=>r.date===date&&r.scheduleMode==='planned');
      if(!row)return {};
      const risk=row.time==='13:10';
      return {['activity:'+row.id]:{date,risk,shortfallMinutes:risk?20:0,source:'estimate'}};
    }}});
  for(const asset of ['smart-trip-actions','smart-trip-decisions','v121-mate-30'])h.load('assets/'+asset+'.js');
  if(isolated)win.module={exports:{}};
  h.load('assets/v121-smart-28.js');
  let journal;
  if(isolated){
    const module={exports:{}};
    require('node:vm').runInNewContext(require('../tm22/runtime.cjs').read('assets/trip-store.js'),{module,crypto:win.crypto,navigator:h.nav});
    const account={actor:'A',epoch:'one',verified:true,generation:3};
    const kv=new Map([['travelmate-active-user','A'],['travelmate-storage-context:r5',JSON.stringify({...account,phase:'READY'})],
      ['travelmate-trips-user:A',JSON.stringify({...account,format:'trip-storage-r5-v1',rows:[{id:'one',version:1,revision:1,deleted:false,pending:[],trip:record}]})]]);
    const store=module.exports.openStorageCandidate({verifiedSession:()=>account,exclusiveCohort:()=>true,
      storage:{getItem:k=>kv.get(k)??null,setItem:(k,v)=>kv.set(k,v)}});
    journal=()=>store.inspect(store.identity())[0];
    win.TravelMateCloud=Object.assign(Object.create(null),{currentUserId:()=>account.actor,currentIdentityGeneration:()=>account.generation});
    win.TravelMateTripStore=Object.assign(Object.create(null),{getTrip:()=>journal().trip,getTrips:()=>[journal().trip]});
    win.module.exports.mountCandidate(store,{});
  }
  h.nav.onLine=false;
  const ui=win.TravelMateSmart28,at=k=>doc.querySelector(k),cmd=k=>doc.querySelectorAll('button').find(n=>n.dataset.m30Command===k);
  const review=()=>at('[data-v121-open-review30]')?.click();
  const original=h.store.saveTripFields;
  if(!isolated)win.TravelMateTripStore={...h.store,saveTripFields(...args){loads.push(args[2]);return original(...args);}};
  const open=()=>ui.open(trigger);
  await open();
  return {...h,doc,chosen,journal,events,loads,trigger,ui,at,cmd,open,review,words:()=>text(at('.v121-smart-page'))};
}
test('B1 Smart Trip from Plan analyzes the selected day and not a different day with identical times',async t=>{
  const b=await smart(t,tomorrow);
  assert.match(b.words(),/Park Y/);assert.doesNotMatch(b.words(),/Park X/);
  b.review();
  assert.equal(b.at('.m30-product')?.dataset.activityId,'Y');
  assert.match(text(b.at('.m30-product')),/2028-03-01/);assert.equal(b.loads.length,0);
});
test('B1 replacing a same-time record before review cannot rebase a proposal onto a different day',async t=>{
  const b=await smart(t);
  assert.match(b.words(),/Park X/);
  b.win.TravelMateTripStore.getTrip=(...args)=>{
    const row=copy(b.store.getTrip(...args));
    Object.assign(row.activities[1],{date:tomorrow,title:'Train elsewhere'});
    return row;
  };
  b.review();assert.ok(!b.at('.m30-product'));
  assert.match(b.words(),/תוקף|השתנתה/);
  assert.equal(b.loads.length,0);
});
test('B1 a changed neighboring commitment invalidates Smart Trip before MATE and direct review',async t=>{
  const b=await smart(t);
  assert.equal(b.ui.hasMateProposal(),true);
  b.win.TravelMateTripStore.getTrip=(...args)=>({...b.store.getTrip(...args),savedPlaces:[{id:'museum',date:today,time:'13:30'}]});
  assert.equal(b.ui.hasMateProposal(),false);b.review();
  assert.ok(!b.at('.m30-product'));assert.equal(b.loads.length,0);
});
test('B1 cancel and confirm are read-only, double Apply updates one row, Undo restores it once',async t=>{
  const b=await smart(t),before=b.disk();
  b.review();b.cmd('cancel').click();
  assert.ok(!b.at('.m30-product'));assert.deepEqual(b.disk(),before);
  b.review();b.cmd('confirm').click();assert.equal(b.loads.length,0);assert.equal(b.cmd('apply').hidden,false);
  b.cmd('apply').click();b.cmd('apply').click();
  await until(()=>!b.cmd('undo')?.hidden,'Undo available after an acknowledged local move');
  assert.equal(b.loads.length,1);
  assert.deepEqual(b.disk().activities,before.activities.map(x=>x.id==='X'?{...x,time:'13:30'}:x));
  assert.ok(b.disk().syncSmartUndo);
  b.cmd('undo').click();b.cmd('undo').click();
  await until(()=>b.disk().activities[1].time==='13:10','undo durable local readback');
  assert.deepEqual(b.disk().activities,before.activities);
  assert.equal(b.loads.length,2);
  assert.equal(b.server.writes.length,0);
});
test('B1 selected-day change between confirm and apply prevents any write',async t=>{
  const b=await smart(t),before=b.disk();
  b.review();b.cmd('confirm').click();assert.ok(!b.cmd('apply').hidden);b.chosen.day=tomorrow;b.cmd('apply').click();
  await until(()=>!b.at('.m30-product') || b.loads.length || !b.cmd('apply')?.getAttribute('aria-disabled'),'terminal control');
  assert.equal(b.loads.length,0);assert.deepEqual(b.disk(),before);
});

test('B1 expired past day does not move an activity on the current day',async t=>{
  const b=await smart(t,'2028-02-28');
  assert.ok(!b.at('[data-v121-open-review30]'));
  assert.match(b.words(),/הסתיים|עבר/);assert.equal(b.loads.length,0);
});
test('B1 planning for tomorrow morning does not apply current weather, lateness or the current clock',()=>{
  const engine=require('../../assets/smart-trip-decisions.js');
  const x=entries(tomorrow,'Y');
  x[0].time='08:00';x[1].time='09:10';x[1].category='park';
  let start;
  const r=engine.analyze({trip:trip('one','A',{activities:x}),date:tomorrow,now:new Date(2028,1,29,18,0),
    weather:{ready:true,weatherCode:63},routingById:{'booked-Y':{minutes:9999}},
    context:{
      transitionAssessmentsForDate(candidate,date){return {'activity:Y':{date,risk:candidate.activities[1].time==='09:10',shortfallMinutes:15}};},
      freeTimeWindowsForDate(candidate,date,opts){start=opts.startTime;return [];}
    }});
  assert.equal(r.date,tomorrow);assert.equal(start,'09:00');
  assert.ok(!r.recommendations.some(x=>/^(weather:|late:|routing-unknown:)/.test(x.key)));
  assert.equal(r.alternatives.find(x=>x.activityId==='Y')?.newTime,'09:25');
});
test('B1 durable Undo is limited to its own selected date and can run after reopening that date',async t=>{
  const b=await smart(t),before=b.disk();
  b.review();b.cmd('confirm').click();b.cmd('apply').click();
  await until(()=>!b.cmd('undo')?.hidden,'applied');
  b.ui.close();b.chosen.day=tomorrow;await b.open();
  assert.ok(!b.at('[data-v121-smart-undo]'));
  b.ui.close();b.chosen.day=today;await b.open();
  const undo=b.at('[data-v121-smart-undo]');assert.ok(undo);
  undo.click();undo.click();await until(()=>!undo.isConnected,'undo complete');
  assert.deepEqual(b.disk().activities,before.activities);assert.equal(b.loads.length,2);
  b.ui.close();await b.open();assert.ok(!b.at('[data-v121-smart-undo]'));
});
test('B1 late Plan opening ignores an obsolete selected date even without a click event',async t=>{
  const b=await smart(t);
  b.ui.close();const gate=pause();b.win.TravelMateFeatures.load=gate.wait;
  const opening=b.open();await gate.started;b.chosen.day=tomorrow;gate.resume();await opening;
  assert.ok(!b.at('.v121-smart-page'));assert.equal(b.loads.length,0);
});
test('B1 selected day is revalidated at the actual write lock, after confirmation and session checks',async t=>{
  const b=await smart(t),before=b.disk(),gate=pause();
  const request=b.nav.locks.request;
  b.nav.locks.request=(name,opts,fn)=>request(name,opts,async lock=>{await gate.wait();return fn(lock);});
  b.review();b.cmd('confirm').click();b.cmd('apply').click();
  await gate.started;
  b.chosen.day=tomorrow;gate.resume();
  await until(()=>!b.cmd('apply')?.getAttribute('aria-disabled'),'lock released');
  assert.deepEqual(b.disk(),before);assert.equal(b.server.writes.length,0);
  assert.equal(b.events.filter(n=>n==='travelmate:activities-updated').length,0);
});

for(const change of ['midnight','after-start','account','lease'])test('B1 no apply on change: '+change,async t=>{
  const b=await smart(t),before=b.disk();b.review();b.cmd('confirm').click();
  const button=b.cmd('apply');
  if(change==='midnight')b.chosen.clock=[2028,2,1,0,1];
  if(change==='after-start')b.chosen.clock=[2028,1,29,13,12];
  if(change==='account')await b.switchTo('B');
  if(change==='lease')await b.switchTo('A','SIGNED_IN',3600,'new-lineage');
  button.click();await until(()=>!button.getAttribute('aria-disabled'),'apply settled');
  assert.equal(b.loads.length,0);assert.equal(b.server.writes.length,0);
  if(!['account','lease'].includes(change))assert.deepEqual(b.disk(),before);
});
test('B1 applying a future date writes only its activity and does not alter today or earlier notes',async t=>{
  const b=await smart(t,tomorrow);const before=b.disk();
  b.review();b.cmd('confirm').click();b.cmd('apply').click();
  await until(()=>b.cmd('undo')&&!b.cmd('undo').hidden,'future target committed locally');
  assert.deepEqual(b.disk().activities,before.activities.map(x=>x.id==='Y'?{...x,time:'13:30'}:x));
  assert.equal(b.loads.length,1);assert.equal(b.server.writes.length,0);
});
test('B1 a concurrent store commit invalidates a stale move when the neighboring schedule changed',async t=>{
  const b=await smart(t);b.review();b.cmd('confirm').click();
  const current=b.store.getTrip('one','A');
  const revised={...current,activities:current.activities.map((x,i)=>i?x:{...x,duration:80})};
  await b.store.saveTripFields(revised,current,['activities'],{userId:'A',itineraryCurrent:()=>true});
  const before=b.disk();assert.equal(before.activities[0].duration,80);
  b.cmd('apply').click();await until(()=>!b.cmd('apply').getAttribute('aria-disabled'),'settled');
  assert.deepEqual(b.disk(),before);assert.equal(b.loads.length,0);
});

for(const when of ['before','in lock','undo'])test('B1 candidate journal after midnight: '+when,async t=>{
  const b=await smart(t,today,{},true),before=b.journal(),gate=pause();
  b.review();b.cmd('confirm').click();
  const request=b.nav.locks.request;
  let waiting=false;
  if(when==='in lock')b.nav.locks.request=(name,opts,fn)=>request(name,opts,async lock=>{waiting=true;await gate.wait();return fn(lock);});
  const advance=()=>{b.chosen.clock=[2028,2,1,0,1];};
  if(when==='before')advance();
  b.cmd('apply').click();
  if(when==='in lock'){
    await until(()=>!b.cmd('apply')?.getAttribute('aria-disabled')||waiting,'timing boundary entered');
    assert.ok(waiting);advance();gate.resume();
  }
  await until(()=>!b.cmd('apply')?.getAttribute('aria-disabled'),'journal admission settled');
  if(when==='undo'){
    assert.equal(b.journal().trip.activities[1].time,'13:30');advance();
    b.cmd('undo').click();
    await until(()=>b.journal().version===3,'undo still admitted');
    assert.deepEqual(b.journal().trip,before.trip);
  }else assert.deepEqual(b.journal(),before);
  assert.equal(b.server.writes.length,0);
});

const calendar=require('../../assets/calendar-export.js');
const place={id:'p',date:today,name:'שוק הלילה',time:'23:40',duration:45,scheduleMode:'planned',notes:'PRIVATE'};
function calendarUI(extra={},options={}){
  const {doc}=mount('06'),downloads=[],frames=[];
  const model={trip:trip('one','A',{activities:[],savedPlaces:[copy(place)],...extra}),userId:'A',generation:3,epoch:1};
  doc.body.dataset.screenId='06';doc.body.dataset.tripView='plan';
  doc.addEventListener=doc.body.addEventListener.bind(doc.body);
  const create=doc.createElement;
  doc.createElement=tag=>{
    const n=create(tag),query=n.querySelector.bind(n);
    n.querySelector=s=>query(s.replace(' > ',' '));
    return n;
  };
  const trigger=doc.createElement('button');doc.body.append(trigger);
  const win={document:doc,TravelMatePlanner:{context:()=>copy(model)},TravelMateTripContext:{scheduleMode:x=>x.scheduleMode||'planned'},
    TravelMateCalendarExport:{...calendar,...options},TravelMateCalendarExportUI:{download:events=>downloads.push(events)},
    TravelMateHistory:{pushOverlay:(_,fn)=>frames.push(fn),closeOverlay(){}},addEventListener(){}};
  const code=require('../tm22/runtime.cjs').read('assets/v121-plan-activity.js');
  function source(begin,end){
    const from=code.indexOf(begin),to=code.indexOf(end,from+begin.length);
    assert.ok(from>=0&&to>from,begin);return code.slice(from,to);
  }
  const scope={window:win,document:doc,navigator:{onLine:false},AbortController,selectedDate:today,active:null,planHeaderSync:null};
  require('node:vm').runInNewContext(source(' function el(', ' function savedPlacePicker(')+
    source(' function uniquePlanRecord(', ' function linkedPlanPlace(')+
    source(' function contactTrip(', ' function watchContactExpiry(')+
    source(' function deriveCalendarItem(', ' function savedPlacePlanContext(')+
    source(' function openTripCalendar(', ' var selectedDate='),scope);
  const at=selector=>doc.querySelector(selector);
  const button=label=>doc.querySelectorAll('button').find(n=>n.textContent===label);
  const open=(direct=false)=>scope.openTripCalendar(trigger,direct);
  return {doc,scope,at,button,open,downloads,model,back:()=>frames.at(-1)()};
}
test('B2 44 shows scheduled unlinked places on the correct calendar day before export (leap day)',async()=>{
  const b=calendarUI();b.open();
  assert.match(text(b.at('.v121-calendar-agenda')),/שוק הלילה/);
  assert.doesNotMatch(text(b.at('.v121-calendar-agenda')),/אין פעילויות|PRIVATE/);
  const selected=b.at('.v121-calendar-grid').querySelectorAll('button').find(x=>x.getAttribute('aria-pressed')==='true');
  assert.ok(selected.hasAttribute('data-has-activities'));
  assert.equal(b.at('.v121-calendar-agenda').querySelectorAll('button').length,0,'a place cannot use the activity editor');
  const download=b.button('ייצוא ליומן');assert.ok(!download.disabled);download.click();
  await until(()=>!b.button('הורדת קובץ ICS').disabled,'prepared ICS');
  b.button('הורדת קובץ ICS').click();const [event]=b.downloads[0];
  assert.equal(event.start,'20280229T234000');assert.equal(event.end,'20280301T002500');
  assert.equal(event.uid,(await calendar.deriveEvent({id:'one'},{...place,id:JSON.stringify(['place','p'])})).uid);
  assert.ok(!calendar.buildIcs(b.downloads[0]).includes('PRIVATE'));
  b.back();assert.equal(b.doc.activeElement,b.button('ייצוא ליומן'));
});
test('B2 activities and scheduled places share chronological order, linked and flexible places stay excluded',()=>{
  const b=calendarUI({activities:[{id:'a',title:'Late',date:today,time:'15:00',savedPlaceId:'link'}],
    savedPlaces:[{...place,time:'10:00'},{...place,id:'link',name:'duplicate'},{...place,id:'flex',name:'Floating',scheduleMode:'flexible'}]});
  b.open();const line=text(b.at('.v121-calendar-agenda'));
  assert.match(line,/שוק הלילה.*Late/);assert.doesNotMatch(line,/duplicate|Floating/);
  assert.equal(b.at('.v121-calendar-agenda').querySelectorAll('button').length,1);
  // The calendar now reads the current owner's sync state while rendering.
  for(const generation of [3,4]){
    const c=calendarUI({syncStatus:'conflict'});
    c.scope.window.TravelMateCloud={currentSessionLease:()=>({actor:'A',generation,expiresAt:Date.now()+60000})};
    c.open();
    const agenda=text(c.at('.v121-calendar-agenda'));
    assert.match(agenda,/שוק הלילה/);
    assert.equal(agenda.includes('התנגשות בין גרסאות הטיול'),generation===3);
  }
});
test('B2 export cancels when dates no longer contain the selected day during async preparation',async()=>{
  const gate=pause(),b=calendarUI({activities:entries(today,'A'),savedPlaces:[]},{async deriveEvent(...args){await gate.wait();return calendar.deriveEvent(...args);}});
  b.open(true);await gate.started;b.model.trip.start=tomorrow;gate.resume();
  await until(()=>!text(b.doc.body).includes('מכין את פרטי'),'preparation settled');
  assert.ok(b.button('הורדת קובץ ICS').disabled);
  b.button('הורדת קובץ ICS').click();assert.equal(b.downloads.length,0);
  assert.match(text(b.doc.body),/השתנתה/);
});
test('B2 multiple rows with the same ICS identity do not silently overwrite each other',async()=>{
  const b=calendarUI({activities:[{...place,id:'a',title:'first'},{...place,id:'a',title:'second',time:'13:10'}],savedPlaces:[]});
  b.open(true);
  await until(()=>!text(b.doc.body).includes('מכין את פרטי'),'export validation');
  assert.ok(b.button('הורדת קובץ ICS').disabled);assert.ok(b.at('[data-wave-google-event]').disabled);
  assert.match(text(b.doc.body),/כפול|זהות|מזהה/);
  assert.equal(b.downloads.length,0);
});
test('B2 explicit offline ICS does not send data and rejects a changed day snapshot',async()=>{
  const b=calendarUI({activities:[{...place,id:'p',title:'A',time:'01:00'}]});b.open(true);
  await until(()=>!b.button('הורדת קובץ ICS').disabled,'ICS prepared');
  assert.equal(b.downloads.length,0);assert.ok(b.button('Google Calendar').disabled);
  b.button('הורדת קובץ ICS').click();
  const events=b.downloads[0];
  assert.equal(events.length,2);assert.notEqual(events[0].uid,events[1].uid);
  assert.equal(events[0].uid,(await calendar.deriveEvent({id:'one'},b.model.trip.activities[0])).uid);
  b.model.trip.savedPlaces[0].time='21:00';b.button('הורדת קובץ ICS').click();
  assert.equal(b.downloads.length,1);assert.ok(b.button('הורדת קובץ ICS').disabled);
});

test('B2 foreign rows are absent in both agenda and local calendar, not exported or named',async()=>{
  const b=calendarUI({activities:[{...place,title:'private-other',ownerId:'B'}],
    savedPlaces:[place,{...place,name:'other-place',id:'ab',tripId:'other'}]});
  b.open();assert.doesNotMatch(text(b.doc.body),/private-other|other-place/);
  b.button('ייצוא ליומן').click();
  await until(()=>!b.button('הורדת קובץ ICS').disabled,'allowed place');
  b.button('הורדת קובץ ICS').click();assert.equal(b.downloads[0].length,1);
  assert.equal(b.downloads[0][0].title,place.name);
});
test('B2 stale detail button must not export a replacement occupying the same ID',async()=>{
  const b=calendarUI();let row=place;
  const btn=b.scope.singleCalendarControl(b.doc.body,()=>b.scope.calendarRecord('place','one',row),()=>true);
  row={...place,date:tomorrow,name:'different meeting'};
  btn.click();await until(()=>!btn.getAttribute('aria-busy'),'read settled');
  assert.equal(b.downloads.length,0);assert.match(text(b.doc.body),/השתנ|כבר לא/);
});
test('B2 pending focused event export cannot leak a stale result and stays single-flight',async()=>{
  const gate=pause();let calls=0;
  const b=calendarUI({},{async deriveEvent(...args){calls++;await gate.wait();return calendar.deriveEvent(...args);}});
  let row=place;
  const btn=b.scope.singleCalendarControl(b.doc.body,()=>b.scope.calendarRecord('place','one',row),()=>true);
  btn.click();btn.click();await gate.started;row={...place,time:'21:00'};gate.resume();
  await until(()=>!btn.getAttribute('aria-busy'),'settled');
  assert.equal(b.downloads.length,0);assert.equal(calls,1);assert.match(text(b.doc.body),/השתנ|כבר לא/);
});
test('B2 same day button can download exactly the shown event, with no private fields',async()=>{
  const b=calendarUI();
  const btn=b.scope.singleCalendarControl(b.doc.body,()=>b.scope.calendarRecord('place','one',place),()=>true);
  btn.click();await until(()=>b.downloads.length,'single ICS');
  assert.equal(b.downloads[0].title,place.name);
  assert.equal(b.downloads[0].uid,(await calendar.deriveEvent({id:'one'},{...place,id:JSON.stringify(['place','p'])})).uid);
  assert.doesNotMatch(calendar.buildIcs(b.downloads[0]),/PRIVATE/);
});

test('B2 detail rendering and the initial ICS read cannot bind different versions of the same ID',async()=>{
  const b=calendarUI(),displayed=b.scope.calendarRecord('activity','one',{...place,title:'displayed'});
  const current=b.scope.calendarRecord('activity','one',{...place,title:'replacement',time:'14:10'});
  const btn=b.scope.singleCalendarControl(b.doc.body,()=>current,()=>true,displayed);
  btn.click();await until(()=>!btn.getAttribute('aria-busy'),'render binding');
  assert.equal(b.downloads.length,0);
  assert.match(text(b.doc.body),/השתנ|כבר לא/);
});

test('B2 a foreign activity reference cannot remove a legitimate owned place from agenda and export',async()=>{
  const b=calendarUI({activities:[{id:'elsewhere',tripId:'another',savedPlaceId:'p',date:today,time:'11:00',title:'NOT ADMITTED'}]});
  b.open();assert.match(text(b.at('.v121-calendar-agenda')),/שוק הלילה/);assert.doesNotMatch(text(b.doc.body),/NOT ADMITTED/);
  b.button('ייצוא ליומן').click();await until(()=>b.button('הורדת קובץ ICS')&&!b.button('הורדת קובץ ICS').disabled,'place from owned agenda');
  b.button('הורדת קובץ ICS').click();
  assert.equal(b.downloads[0].length,1);assert.equal(b.downloads[0][0].title,place.name);
});

function plannerBuffer(){
 const {doc}=mount('06'),env={document:doc,window:{},Date};
 const {read}=require('../tm22/runtime.cjs'),vm=require('node:vm');
 vm.runInNewContext(read('assets/trip-context.js'),env);
 const src=read('assets/auto-planner.js'),left=src.indexOf('function arrivalBufferValue('),right=src.indexOf('// Placement uses',left);
 assert.ok(left>0&&right>left);
 vm.runInNewContext(src.slice(left,right),env);
 const input=doc.createElement('select'),label=doc.createElement('div'),mode={value:'fixed'};
 for(const value of [0,5,10,15,20,30,45]){const n=doc.createElement('option');n.value=String(value);input.append(n);}
 Object.defineProperty(input,'options',{get:()=>input.children});
 const form={elements:{scheduleMode:mode,arrivalBufferMinutes:input},querySelector:key=>{assert.equal(key,'[data-arrival-buffer]');return label;}};
 return {env,input,form,label,mode,ctx:env.window.TravelMateTripContext,edit:d=>{
  const a=d.activities[0],data={title:'Train',date:today,time:'11:00',scheduleMode:mode.value,duration:'45'};
  if(!input.disabled)data.arrivalBufferMinutes=input.value;
  return env.applyActivityFields(d,a?.id,data,{trip:copy(d)},date=>date===today,'activity');
 }};
}
for(const [value,expected] of [[false,10],[true,10],[[],10],[['5'],10],['  ',10],[-1,10],['0',0],[0,0],[5,5],[23,23],[' 15 ',15],[null,10]]) {
 test('25 • arrival buffer loads '+JSON.stringify(value)+' consistently with 28 advice through edit and reopen',()=>{
  const {env,form,input,edit,ctx,mode,label}=plannerBuffer();
  const record={id:'station',scheduleMode:'fixed',time:'11:00',lat:32.11,lon:34.85,arrivalBufferMinutes:value};
  const prev={time:'09:00',duration:50,lat:32.08,lon:34.78};
  assert.equal(ctx.transitionAssessment(prev,record).bufferMinutes,expected);
  env.loadArrivalBuffer(form,record);
  assert.equal(input.value,String(expected));assert.equal(label.hidden,false);
  const d={activities:[record]};
  edit(d);const saved=copy(d).activities[0];assert.equal(saved.arrivalBufferMinutes,expected);
  env.loadArrivalBuffer(form,saved);assert.equal(input.options.filter(n=>n.value===input.value).length,1);
  mode.value='flexible';env.syncArrivalBuffer(form);
  assert.equal(label.hidden,true);assert.equal(input.disabled,true);edit(d);
  assert.equal(Object.hasOwn(d.activities[0],'arrivalBufferMinutes'),false);
 });
}
test('25 • explicit zero on fixed creation persists as a number and does not leak to the next composer',()=>{
 const {env,form,input,edit}=plannerBuffer(),d={activities:[]};
 env.loadArrivalBuffer(form,null);input.value='0';edit(d);assert.equal(copy(d).activities[0].arrivalBufferMinutes,0);
 env.loadArrivalBuffer(form,{arrivalBufferMinutes:17});assert.equal(input.options.length,8);
 env.loadArrivalBuffer(form,null);assert.equal(input.options.length,7);assert.equal(input.value,'10');
});
test('28 • explicit zero buffer at a fixed commitment differs from legacy default and no completed record consumes time',()=>{
 const {ctx}=plannerBuffer(),now=new Date(2028,1,29,10,0);
 const t={activities:[{date:today,time:'11:00',scheduleMode:'fixed',duration:30}],savedPlaces:[]};
 for(const [buf,available] of [[undefined,30],[0,60],['0',60],[5,55],[80,0],[true,30],['  ',30],[-1,30]]){
  assert.equal(ctx.availableMinutesUntilNextFixed(t,now,buf),available,JSON.stringify(buf));
 }
 t.activities[0].done=true;assert.equal(ctx.availableMinutesUntilNextFixed(t,now,0),null);
});

test('28 • Nearby and Smart Trip must not spend the fixed activity’s longer arrival lead',()=>{
 const {ctx}=plannerBuffer(),now=new Date(2028,1,29,10,0);
 const item={date:today,time:'11:20',title:'Train',duration:30,id:'ride',scheduleMode:'fixed',arrivalBufferMinutes:45};
 const t={id:'T',start:today,end:tomorrow,days:2,activities:[item],savedPlaces:[]};
 const api=require('../../assets/smart-trip-mode.js'),helpers={context:ctx,today:require('../../assets/custom-trip.js')};
 const suggest=()=>api.buildSuggestion(t,now,{},{ready:false},helpers);
 const request=()=>ctx.buildNearbyRequest({trip:t,now,position:{lat:32.1,lon:34.8},bufferMinutes:30});
 assert.equal(request().availableMinutes,35);
 assert.doesNotMatch(suggest().kind,/^(free|weather|rest)-window$/);
 item.arrivalBufferMinutes=0;
 // Zero removes the extra arrival lead; suggestions still reserve their own caller-provided 30 minutes.
 assert.equal(ctx.availableMinutesUntilNextFixed(t,now,0),80);
 assert.equal(request().availableMinutes,50);
 assert.match(suggest().kind,/^(free|weather|rest)-window$/);
 item.arrivalBufferMinutes=95;
 assert.equal(request().availableMinutes,0);
 assert.doesNotMatch(suggest().kind,/^(free|weather|rest)-window$/);
});

for(const candidate of [false,true])test('E1 • Smart Trip publishes one normalized, scoped event per confirmed move and Undo, candidate='+candidate,async t=>{
  const b=await smart(t,today,{},candidate);
  b.load('assets/event-contracts.js');
  const out=[],read=()=>candidate?b.journal().trip:b.disk();
  b.doc.dispatchEvent=e=>{
    if(e.type==='travelmate:activities-updated')out.push({detail:copy(e.detail),stored:read().activities[1].time});
  };
  b.review();b.cmd('confirm').click();assert.deepEqual(out,[]);
  b.cmd('apply').click();b.cmd('apply').click();
  await until(()=>!b.cmd('undo')?.hidden,'confirmed and Undo available');
  b.cmd('undo').click();b.cmd('undo').click();
  await until(()=>read().activities[1].time==='13:10','Undo durably restored');await tick();
  const shown=(action,stored)=>({detail:{tripId:'one',activityId:'X',action,source:'smart-trip'},stored});
  assert.deepEqual(out,[shown('updated','13:30'),shown('undo','13:10')]);
});

test('E1 • Smart Trip plan control Apply/Undo preserve the proposed id until the promise resolves',async()=>{
  const events=[],listeners={},tag=()=>({dataset:{},setAttribute(){},removeAttribute(){},
   addEventListener(k,fn){(listeners[k]??=[]).push(fn);}});
  let row={id:'T',ownerId:'A',activities:[{id:'a',title:'museum',date:'2026-10-13',time:'15:00',scheduleMode:'flexible'}],savedPlaces:[]},writes=0;
  const panel={...tag(),querySelector(){return null;}},card={...tag(),querySelector(){return panel;}};
  const plan={...tag(),prepend(check){check.nextSibling=card;},querySelector(){return null;}};
  const win={location:{pathname:'/trip',search:'?id=T&owner=A'},navigator:{onLine:false},addEventListener(){},
    TravelMateCloud:{currentIdentityGeneration:()=>9,currentUserId:()=>'A'},
    TravelMateTripContext:{scheduleMode:a=>a.scheduleMode},
    TravelMateTripStore:{getRouteTrip:()=>copy(row),captureEditScope:()=>({current:()=>true}),
      async saveTripFields(next){await tick();row={...next,syncMutationId:'event-test-'+(++writes)};return copy(row);}},
    TravelMateEvents:{names:{activitiesUpdated:'updated'},emit(n,d){events.push({...d});}},
    TravelMateSmartTripDecisions:{...require('../../assets/smart-trip-decisions.js'),
      analyze:()=>({recommendations:[],date:'2026-10-13'})},
    document:{querySelector:k=>k==='#plan'?plan:card,createElement:tag,addEventListener(){}}};
  require('../../assets/smart-trip-actions.js').mount(win);
  listeners.click[0]();
  listeners.submit[0]({target:{matches:()=>true,elements:{activity:{value:'a'},time:{value:'16:00'}}},preventDefault(){}});
  async function step(name){
    const button={...tag(),dataset:{smartStep:name},isConnected:true};
    listeners.click.at(-1)({target:{closest:k=>k==='[data-smart-step]'?button:null}});
    await tick();await tick();
  }
  await step('confirm');assert.deepEqual(events,[]);
  await step('apply');assert.equal(row.activities[0].time,'16:00');
  await step('undo');assert.equal(row.activities[0].time,'15:00');assert.equal(writes,2);
  assert.deepEqual(events,['updated','undo'].map(action=>({tripId:'T',activityId:'a',action,source:'smart-trip'})));
});

async function viaMate(t) {
  const b=await smart(t);
  const panel=b.doc.createElement('aside'),button=b.doc.createElement('button');
  panel.id='travelmate-ai-panel';panel.dataset.waveScreen='14';panel.append(button);b.doc.body.append(panel);
  let backs=0;
  b.win.navigation={currentEntry:{key:'start-14'}};
  b.win.history={state:{travelMateOverlay:'ai'},back:()=>{backs++;}};
  b.win.TravelMateMateHandoff={pushExistingProposalDetail(parent,key){
    assert.equal(parent,panel);
    if(b.win.history.state?.travelMateOverlay!=='ai'||b.win.history.state.travelMateMateProposalDetail)return false;
    b.win.navigation.currentEntry.key='detail-30';
    b.win.history.state={...b.win.history.state,travelMateMateProposalDetail:key};return true;
  }};
  const read=b.cloud.getSession, gate=pause();let pauseRead=false;
  b.win.TravelMateCloud={...b.cloud,getSession:async()=>{if(pauseRead)await gate.wait();return read();}};
  assert.ok(await b.ui.openMateProposal(button,panel),'explicit MATE 14 → existing selected proposal');
  b.cmd('confirm').click();
  await until(()=>!b.cmd('apply').hidden,'confirmed separately');
  function completeBack(){
    b.win.navigation.currentEntry.key='start-14';b.win.history.state={travelMateOverlay:'ai'};
    b.win.dispatchEvent({type:'popstate',isTrusted:true,stopImmediatePropagation(){}});
    assert.equal(b.at('.m30-product'),null);
    assert.equal(b.doc.activeElement,button);
  }
  return {...b,gate,delay(){pauseRead=true;},backs:()=>backs,completeBack};
}
for(const exit of ['back','cancel','Escape'])test('D6 pending MATE 30 approval then '+exit+' cannot commit before history catches up',async t=>{
  const b=await viaMate(t),before=b.disk();
  b.delay();const apply=b.cmd('apply');apply.click();
  await b.gate.started;
  if(exit==='Escape')b.at('.m30-product').emit('keydown',{key:'Escape',preventDefault(){},stopPropagation(){}});
  else b.cmd(exit).click();
  assert.equal(b.backs(),1);
  b.gate.resume();
  await until(()=>!apply.disabled||!apply.isConnected,'late authorization settled');
  for(let i=0;i<8;i++)await tick();
  assert.deepEqual(b.disk(),before);assert.equal(b.loads.length,0);assert.equal(b.server.writes.length,0);
  b.completeBack();
});
test('D6 rapid MATE Back is one return, never skips the opener',async t=>{
  const b=await viaMate(t),back=b.cmd('back');
  back.click();back.click();
  assert.equal(b.backs(),1);
  b.completeBack();assert.equal(b.loads.length,0);
});
test('D6 MATE 30 cancellation while awaiting the itinerary lock retires the pending change',async t=>{
  const b=await viaMate(t),before=b.disk(), gate=pause(), request=b.nav.locks.request;
  b.nav.locks.request=(name,opts,fn)=>request(name,opts,async lock=>{await gate.wait();return fn(lock);});
  const apply=b.cmd('apply');apply.click();
  await gate.started;
  b.cmd('cancel').click();gate.resume();
  await until(()=>!apply.disabled && !apply.getAttribute('aria-disabled'),'write settled');
  for(let i=0;i<10;i++)await tick();
  assert.deepEqual(b.disk(),before);assert.equal(b.server.writes.length,0);assert.equal(b.backs(),1);
  b.completeBack();
});
test('D6 valid explicit MATE 30 move commits once and remains after returning to the conversation',async t=>{
  const b=await viaMate(t);
  b.cmd('apply').click();b.cmd('apply').click();
  await until(()=>!b.cmd('undo')?.hidden,'move accepted');
  assert.equal(b.loads.length,1);assert.equal(b.disk().activities[1].time,'13:30');
  b.cmd('cancel').click();assert.equal(b.backs(),1);
  b.completeBack();
  assert.equal(b.disk().activities[1].time,'13:30');assert.equal(b.server.writes.length,0);
});

test('D6 native history refusal still retires a pending proposal and restores the MATE opener',async t=>{
  const b=await viaMate(t),before=b.disk(),apply=b.cmd('apply'),parent=b.at('.m30-product').parentNode;
  b.delay();apply.click();await b.gate.started;
  b.win.history.back=()=>{throw Error('unavailable');};
  b.cmd('cancel').click();b.gate.resume();await tick();await tick();
  assert.equal(b.at('.m30-product'),null);
  assert.equal(b.doc.activeElement,parent.children[0]);assert.equal(b.loads.length,0);
  assert.deepEqual(b.disk(),before);
});
test('D6 cancelling pending Undo before popstate preserves the previously accepted move',async t=>{
  const b=await viaMate(t);
  b.cmd('apply').click();await until(()=>!b.cmd('undo').hidden,'applied');
  const after=b.disk();assert.equal(after.activities[1].time,'13:30');
  b.delay();const undo=b.cmd('undo');undo.click();await b.gate.started;
  b.cmd('back').click();
  assert.equal(b.at('.m30-product').hidden,true);
  b.gate.resume();await until(()=>!undo.disabled,'obsolete admission settled');
  await tick();await tick();
  assert.equal(b.loads.length,1);assert.deepEqual(b.disk(),after);
  b.completeBack();
});

for(const turn of ['ignored','foreign entry','late callback after trusted return'])test('D6 no inert MATE when history return is '+turn,async t=>{
  const b=await viaMate(t),panel=b.at('.m30-product').parentNode,button=panel.children[0],other=b.doc.createElement('button');
  b.doc.body.append(other);
  let deadline,delay,changed=0;
  b.win.setTimeout=(fn,ms)=>{deadline=fn;delay=ms;return 1;};
  b.win.history.state.saved='keep';
  b.win.history.replaceState=function(value){changed++;this.state=value;};
  b.cmd('back').click();assert.equal(b.backs(),1);
  if(turn==='foreign entry'){b.win.navigation.currentEntry.key='elsewhere';other.focus();}
  if(turn.startsWith('late'))b.completeBack();
  if(deadline && delay>0 && delay<=3000)deadline();
  assert.equal(!!b.at('.m30-product'),false);assert.ok(!button.inert);
  assert.equal(changed,turn==='ignored'?1:0);
  if(turn==='ignored'){
    assert.deepEqual({...b.win.history.state},{travelMateOverlay:'ai',saved:'keep'});
    assert.ok(await b.ui.openMateProposal(button,panel));
  }else if(turn==='foreign entry')assert.equal(b.doc.activeElement,other);
  assert.equal(b.loads.length,0);
});

test('D6 ignored Back after expiry releases only its retired marker without restoring stale focus',async t=>{
  const b=await viaMate(t),panel=b.at('.m30-product').parentNode,button=panel.children[0];
  let deadline;
  b.win.setTimeout=fn=>{deadline=fn;return 1;};
  b.win.history.replaceState=function(value){this.state=value;};
  b.win.Date.now=()=>Number.MAX_SAFE_INTEGER;
  b.cmd('back').click();assert.equal(b.backs(),1);
  deadline();assert.equal(b.at('.m30-product'),null);assert.notEqual(b.doc.activeElement,button);
  delete b.win.Date.now;
  assert.ok(await b.ui.openMateProposal(button,panel));
  assert.equal(b.loads.length,0);assert.equal(b.server.writes.length,0);
});
