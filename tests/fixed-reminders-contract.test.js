const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
function reminderApi(){
  const storage=new Map();
  const window={addEventListener(){}};
  const document={readyState:'loading',addEventListener(){},querySelector(){return null},getElementById(){return null}};
  const localStorage={getItem:key=>storage.has(key)?storage.get(key):null,setItem:(key,value)=>storage.set(key,String(value))};
  const context={window,document,localStorage,navigator:{},location:{search:'?id=qa',href:'https://example.test/trip/custom/index.html?id=qa'},URL,URLSearchParams,setInterval(){return 1},clearInterval(){},requestAnimationFrame(fn){fn()},Date,console};
  vm.runInNewContext(read('assets/fixed-reminders.js'),context);
  return{api:window.TravelMateFixedReminders,storage};
}

test('fixed reminder helper only accepts explicit future fixed commitments',()=>{
  const {api}=reminderApi();
  assert.equal(api.scheduleMode({scheduleMode:'fixed'}),'fixed');
  assert.equal(api.scheduleMode({scheduleMode:'window'}),'window');
  assert.equal(api.enabled({scheduleMode:'fixed',date:'2026-10-03',time:'14:00',reminderEnabled:true,done:false}),true);
  assert.equal(api.enabled({scheduleMode:'flexible',date:'2026-10-03',time:'14:00',reminderEnabled:true}),false);
  assert.equal(api.enabled({scheduleMode:'window',date:'2026-10-03',time:'14:00',reminderEnabled:true}),false);
  assert.equal(api.enabled({scheduleMode:'fixed',date:'2026-10-03',time:'14:00',reminderEnabled:false}),false);
  assert.equal(api.enabled({scheduleMode:'fixed',date:'2026-10-03',time:'14:00',reminderEnabled:true,done:true}),false);
});
test('due reminder stays inside its lead window and excludes stale events',()=>{
  const {api}=reminderApi(),trip={id:'qa',activities:[
    {id:'soon',scheduleMode:'fixed',date:'2026-10-03',time:'14:00',reminderEnabled:true,reminderLeadMinutes:45},
    {id:'later',scheduleMode:'fixed',date:'2026-10-03',time:'16:00',reminderEnabled:true,reminderLeadMinutes:45},
    {id:'flex',scheduleMode:'flexible',date:'2026-10-03',time:'13:50',reminderEnabled:true}
  ],savedPlaces:[]};
  const due=api.dueReminders(trip,new Date('2026-10-03T13:20:00'));
  assert.equal(due.length,1);
  assert.equal(due[0].record.id,'soon');
  assert.equal(due[0].leadMinutes,45);
  assert.equal(api.dueReminders(trip,new Date('2026-10-03T14:01:00')).length,0);
});

test('reminder runtime is core-loaded, consent driven and cacheable offline',()=>{
  const app=read('assets/app.js'),sw=read('sw.js'),source=read('assets/fixed-reminders.js'),css=read('assets/fixed-reminders.css');
  assert.match(app,/baseStyles=\[[^\]]*'fixed-reminders\.css'/);
  assert.match(app,/loadSequence\(\[[^\]]*'fixed-reminders\.js'/);
  assert.match(sw,/\.\/assets\/fixed-reminders\.css/);
  assert.match(sw,/\.\/assets\/fixed-reminders\.js/);
  assert.match(sw,/notificationclick/);
  assert.match(source,/async function onReminderClick\(button\)[\s\S]*var permission=turnOn\?await requestPermission\(\):null/);
  assert.doesNotMatch(source,/function start\(\)[^{]*\{[^}]*requestPermission/);
  assert.equal((css.match(/!important/g)||[]).length,0);
});
test('future eligibility is revalidated at action time',()=>{
  const {api}=reminderApi(),record={id:'fixed',scheduleMode:'fixed',date:'2026-10-03',time:'14:00',reminderEnabled:false};
  assert.equal(api.futureFixed(record,new Date('2026-10-03T13:59:00')),true);
  assert.equal(api.futureFixed(record,new Date('2026-10-03T14:00:00')),false);
  assert.equal(api.futureFixed(Object.assign({},record,{scheduleMode:'window'}),new Date('2026-10-03T13:00:00')),false);
});

test('trip selection fails closed on owner ambiguity and respects resolved owner',()=>{
  const {api}=reminderApi(),trips=[{id:'same',ownerId:'owner-a'},{id:'same',ownerId:'owner-b'}];
  assert.equal(api.selectTrip('same',trips,'',false),null);
  assert.equal(api.selectTrip('same',trips,'owner-b',true).ownerId,'owner-b');
  assert.equal(api.selectTrip('unique',[{id:'unique'}],'',false).id,'unique');
});

test('fired reminder identity is a structured owner trip record tuple',()=>{
  const {api}=reminderApi(),record={id:'event',date:'2026-10-03',time:'14:00',reminderLeadMinutes:45};
  const first=api.firedKey({ownerId:'a|b',id:'c'},'activity',record);
  const second=api.firedKey({ownerId:'a',id:'b|c'},'activity',record);
  assert.notEqual(first,second);
  assert.deepEqual(JSON.parse(first).slice(0,3),['a|b','c','activity']);
});
test('owner binding, permission provenance and notification click stay fail-closed',()=>{
  const source=read('assets/fixed-reminders.js'),sw=read('sw.js');
  assert.match(source,/travelMateTripReady/);
  assert.match(source,/activeTripIdentity/);
  assert.match(source,/getCachedTrips\?cloud\.getCachedTrips\(\):\(store\.getTrips\?store\.getTrips\(\):\[\]\)/);
  assert.match(source,/turnOn&&!futureFixed\(record\)[\s\S]*?return\}\s*var scope=button\.editScope\|\|window\.TravelMateTripStore\.captureEditScope\(trip\);\s*if\(!scope\.current\(trip\)\)return;[\s\S]*?turnOn\?await requestPermission\(\):null/);
  assert.equal((source.match(/Notification\.requestPermission/g)||[]).length,1);
  assert.match(source,/TravelMateTripStore\.saveTripFields\(draft,trip,\[field\],scope\.options\)/);
  assert.match(source,/if\(!scope\.admitted\(saved\)\|\|!scope\.current\(currentTrip\(\)\)\)return;/);
  assert.match(source,/\|\|!trip\.ownerId\)return Promise\.resolve\(false\)/);
  assert.match(source,/url\.searchParams\.set\('owner',String\(trip\.ownerId\)\)/);
  assert.match(sw,/function reminderNotificationTarget\(raw\)/);
  assert.match(sw,/target\.origin!==self\.location\.origin/);
  assert.match(sw,/target\.pathname\.slice\(base\.pathname\.length\)/);
  assert.match(sw,/match\.navigate\(target\.href\)/);
});

function reminderRuntime() {
  const keys=new Map(),events={},notifications=[],when=new Date('2026-10-13T12:00:00');
  class Clock extends Date {static now(){return +when}constructor(...args){super(...(args.length?args:[+when]))}}
  const fixed={id:'1',date:'2026-10-13',time:'12:30',scheduleMode:'fixed',reminderEnabled:true};
  const trip={id:'qa',ownerId:'A',activities:[{...fixed,title:'One'}],savedPlaces:[{...fixed,name:'Two'}]};
  const fields={title:{},copy:{}};
  const banner={hidden:true,isConnected:true,querySelector(s){return fields[s.includes('title')?'title':'copy']}};
  const document={readyState:'loading',addEventListener(name,fn){events[name]=fn},getElementById(){return null},querySelector(){return banner}};
  const state={trip,keys,banner,fields,events,notifications};
  const localStorage={getItem:k=>{if(state.readBlocked)throw Error('read');return keys.get(k)},setItem(k,v){if(state.full)throw Error('quota');keys.set(k,v)}};
  const window={TravelMateTripStore:{getTrips:()=>[trip],saveTripFields:async draft=>Object.assign(trip,draft),captureEditScope:()=>({options:{userId:'A',generation:1},admitted:t=>t===trip,current:t=>t===trip})},
    addEventListener(name,fn){events[name]=fn},Notification:{permission:'granted'}};
  const ready=new Promise(resolve=>{state.release=()=>resolve({showNotification:async(title)=>notifications.push(title)})});
  vm.runInNewContext(read('assets/fixed-reminders.js'),{window,document,localStorage,Date:Clock,Notification:window.Notification,
    navigator:{serviceWorker:{ready}},location:new URL('https://example.test/trip/custom/?id=qa&owner=A'),URL,URLSearchParams});
  return Object.assign(state,{when,win:window,api:window.TravelMateFixedReminders});
}
test('coincident reminders retain distinct activity and place, drop retired items and clear the private banner',async()=>{
  const r=reminderRuntime();
  r.api.refresh();
  assert.match(r.fields.copy.textContent,/One.*Two/);
  r.trip.activities[0].done=true;
  r.events['travelmate:local-trips-updated']();
  assert.equal(r.fields.title.textContent,'Two');
  r.release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(r.notifications,['TravelMate · Two']);
  r.events['travelmate:account-context-changed']();
  assert.ok(r.banner.hidden);
  assert.equal(r.fields.title.textContent+r.fields.copy.textContent,'');
});
for(const fault of ['full','readBlocked'])test('fixed reminder recovery keeps unrelated keys and suppresses repeat delivery during '+fault,async()=>{
  const r=reminderRuntime(),key='travelmate-fixed-reminders-fired-v1';
  r.keys.set(key,JSON.stringify({other:+new Date('2026-10-13T11:00:00')}));
  r[fault]=true;
  r.api.refresh();
  r.events.click({target:{closest:selector=>selector.includes('dismiss')}});
  r.api.refresh();
  assert.ok(r.banner.hidden);
  assert.deepEqual(Object.keys(JSON.parse(r.keys.get(key))),['other']);
  r[fault]=false;
  r.api.refresh();
  const value=JSON.parse(r.keys.get(key));
  assert.ok(value.other);
  assert.equal(Object.keys(value).length,3);
  r.release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(r.notifications,['TravelMate · One','TravelMate · Two']);
});
test('delayed service worker cannot deliver an abandoned reminder after re-enabling the same row',async()=>{
  const r=reminderRuntime();
  r.trip.savedPlaces=[];
  const row={matches:()=>false,dataset:{activityId:'1'}},button={closest:()=>row};
  const click=async()=>{
    r.events.click({target:{closest:selector=>selector==='[data-fixed-reminder]'?button:null},preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(button.disabled,false);
  };
  r.api.refresh();
  await click();
  assert.equal(r.trip.activities[0].reminderEnabled,false);
  await click();
  assert.equal(r.trip.activities[0].reminderEnabled,true);
  r.release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(r.notifications,['TravelMate · One']);
});

for(const kind of ['activity','place'])for(const mode of ['valid','equal','elapsed','moved','completed','deleted','duplicate','switched','concurrent enable','permission denied']){
 test('Deferred '+kind+' reminder permission: '+mode,async()=>{
  const r=reminderRuntime(),list=kind==='place'?r.trip.savedPlaces:r.trip.activities;
  const record=list[0];record.reminderEnabled=false;
  const calls=[],messages=[];let resolve;
  r.win.Notification.permission='default';
  r.win.Notification.requestPermission=()=>new Promise(done=>{resolve=done});
  r.win.showDayToast=m=>messages.push(m);
  const write=r.win.TravelMateTripStore.saveTripFields;
  r.win.TravelMateTripStore.saveTripFields=async(...args)=>{calls.push(args[2][0]);return write(...args)};
  const row={matches:()=>kind==='place',dataset:{activityId:'1',savedPlaceId:'1'}},button={closest:()=>row};
  const click=()=>r.events.click({target:{closest:s=>s==='[data-fixed-reminder]'?button:null},preventDefault(){}});
  click();click();assert.equal(button.disabled,true);assert.equal(calls.length,0);
  if(mode==='equal')r.when.setMinutes(30);
  if(mode==='elapsed')r.when.setMinutes(31);
  if(mode==='moved')record.time='13:15';
  if(mode==='completed')record.done=true;
  if(mode==='deleted')record.deletedAt='2026-10-13';
  if(mode==='duplicate')list.push({...record});
  if(mode==='switched')r.win.TravelMateTripStore.getTrips=()=>[{...r.trip,ownerId:'B'}];
  if(mode==='concurrent enable')record.reminderEnabled=true;
  resolve(mode==='permission denied'?'denied':'granted');
  await new Promise(done=>setImmediate(done));
  const ok=['valid','permission denied'].includes(mode);
  assert.equal(button.disabled,false);assert.equal(calls.length,ok?1:0);
  assert.equal(messages.some(m=>m.includes('תזכורת הופעלה')),ok);
  assert.equal((kind==='place'?r.trip.savedPlaces:r.trip.activities)[0].reminderEnabled,ok||mode==='concurrent enable');
  if(ok)assert.equal(calls[0],kind==='place'?'savedPlaces':'activities');
  if(mode==='switched')assert.deepEqual(messages,[]);
 });
}
