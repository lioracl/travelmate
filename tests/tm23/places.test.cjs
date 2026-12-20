'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const {createRequire}=require('node:module');
const {read,pause,trip,runtime,ledger}=require('../tm22/runtime.cjs');

// Same TripStore and member/session fixture as the frozen TM21 selection tests.
const file=require.resolve('../tm21-places-selection.test.js');
const code=read('tests/tm21-places-selection.test.js');
const first=code.indexOf('for(const [name,search]');
assert.ok(first>0);
const {fixture,slice}=vm.runInNewContext(code.slice(0,first)+'\n({fixture,slice})',
  {require:createRequire(file),__dirname:path.dirname(file),URLSearchParams});
function view(){
  const f=fixture(), s=f.ctx;
  let picks=[],opened=[],back=0,status={};
  const node=()=>({isConnected:true,dataset:{},children:[],listeners:{},textContent:'',
    setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];},removeAttribute(k){delete this[k];},
    append(...nodes){this.children.push(...nodes);},prepend(...nodes){this.children.unshift(...nodes);},
    addEventListener(k,fn){this.listeners[k]=fn;},click(){if(!this.disabled)this.listeners.click();}});
  Object.assign(s,{screen:'08',query:'',category:'all',disposed:false,root:{isConnected:true,querySelector:()=>status},
    history:{back(){back++;}},document:{createElement:node,body:{dataset:{tripView:'places'}}},URL,
    renderVersion:1,placeViewVersion:1,identity:s.context(),assetBase:'https://offline.invalid/assets/',
    open:(...args)=>opened.push(args),media:node,dispose:()=>{s.disposed=true;},
    label:()=>'',location:{...s.location,href:'https://offline.invalid/index.html?id=T&owner=A'}});
  vm.runInContext(slice('el','back')+slice('matchesCategory','returnFromPlan')+
    slice('rowsFor','renderResults')+slice('matchingProviderPlaces','providerShelf'),s);
  function button(picker=false){
    s.draftPicker=picker?{select:p=>{picks.push(p.name);return true;}}:null;
    const scope=s.context(),p=s.places(scope)[0];
    return s.row(p,scope).children[0];
  }
  return {...f,s,button,picks,opened,status,back:()=>back};
}
for(const invalid of [{ownerId:'B'},{tripId:'U'},{deletedAt:'2028-01-02'},{deletePending:true},{deleted_at:'gone'}]){
  test('08/11/12/53 | a nested place with '+JSON.stringify(invalid)+' cannot disclose private data',()=>{
    const f=view();Object.assign(f.trip.savedPlaces[0],invalid);
    const c=f.s.context();
    assert.equal(f.s.places(c).length,0);
    assert.equal(f.s.uniquePlace(c,'7'),null);
    assert.equal(f.render().includes('A only'),false);
  });
}
for(const bad of ['','  ',{},false,[]]){
  test('08 | reject ambiguous row identifiers '+JSON.stringify(bad),()=>{
    const f=view();f.trip.savedPlaces[0].id=bad;
    assert.equal(f.s.places(f.s.context()).length,0);
    assert.equal(f.s.uniquePlace(f.s.context(),String(bad)),null);
  });
}
test('08 | same local ID held by an unowned row still blocks access to the visible duplicate',()=>{
  const f=view();f.trip.savedPlaces.push({id:7,ownerId:'B',name:'PRIVATE'});
  assert.equal(f.s.places(f.s.context()).length,1);
  assert.equal(f.s.uniquePlace(f.s.context(),7),null);
  assert.equal(f.button().disabled,true);
});
test('08 | a retired live user blocks the previous owner even before the navigation snapshot changes',()=>{
  const f=view();
  f.s.window.TravelMateCloud.currentUserId=()=> 'B';
  assert.equal(f.s.context(),null);
});
for(const picker of [true,false])for(const changed of [true,false]){
  test('08 | '+(picker?'activity picker':'details')+' admits only the rendered place, replacement='+changed,()=>{
    const f=view();const click=f.button(picker);
    f.trip.savedPlaces=[{...f.trip.savedPlaces[0],name:changed?'Replacement':'Park'}];
    click.click();
    assert.deepEqual(f.picks,(!changed&&picker)?['Park']:[]);
    assert.equal(f.opened.length,(!changed&&!picker)?1:0);
    assert.equal(f.back(),(!changed&&picker)?1:0);
    if(changed)assert.ok(f.status.textContent);
  });
}
for(const extra of [{tripId:'U'},{ownerId:'B'},{deletedAt:'2028-01-02'},{deletePending:true}]){
  test('12/65 | linked activity with '+JSON.stringify(extra)+' cannot be edited or exported from this trip',()=>{
    const f=view(), p=f.trip.savedPlaces[0];p.linkedActivityId='linked';
    f.trip.activities=[{id:'linked',savedPlaceId:7,date:'2028-03-01',...extra}];
    const relation=f.s.relationship(f.trip,p);
    assert.ok(relation.protected);
    assert.equal(relation.activity,undefined);
    assert.equal(relation.scheduled,null);
  });
}
test('12 | two places cannot both claim the same visit, including an invalid hidden row',()=>{
  const f=view(),p=f.trip.savedPlaces[0];p.linkedActivityId='a';
  f.trip.savedPlaces.push({id:'x',name:'',linkedActivityId:'a'});
  f.trip.activities=[{id:'a',savedPlaceId:7,date:'2028-03-01'}];
  assert.ok(f.s.relationship(f.trip,p).protected);
});
test('12 | a fully matching legacy relationship and unrelated null rows are safe to read',()=>{
  const f=view(),p=f.trip.savedPlaces[0];p.linkedActivityId='a';
  f.trip.savedPlaces.push(null);
  f.trip.activities=[null,{id:'a',savedPlaceId:7,ownerId:'A',tripId:'T',date:'2028-03-01'}];
  assert.equal(f.s.relationship(f.trip,p).activity.id,'a');
  assert.equal(f.s.uniquePlace(f.s.context(),'7').name,'Park');
});

function syntheticView(){
  const f=view(),s=f.s;
  const src=read('assets/v121-places40.js');
  const a=src.indexOf('async function openWithLinks('), b=src.indexOf('function open(',a+1);
  assert.ok(a>0&&b>a);
  vm.runInContext(src.slice(a,b)+slice('providerDetailSave','details'),s);
  s.savedRead=null;
  const projected=pause(), active=s.window.TravelMateCloud;
  active.currentSessionLease=()=>({actor:'A',generation:7,lineage:'test'});
  active.refreshOwnedItineraryProjection=async()=>{await projected.wait();return true;};
  return {...f,projected,active};
}
for(const effect of ['load','new name','in place','new owner','duplicate','expired route','observer gone']){
  test('11 | delayed list admission validates what was selected after '+effect,async()=>{
    const f=syntheticView(),s=f.s,button=f.button(),scope=s.context();
    const pending=s.openWithLinks(scope,'11',button,'7',f.active);
    await f.projected.started;
    assert.equal(button['aria-busy'],'true');
    if(effect==='new name')f.trip.savedPlaces=[{...f.trip.savedPlaces[0],name:'new'}];
    if(effect==='in place')f.trip.savedPlaces[0].address='new';
    if(effect==='load')f.trip.savedPlaces=[{...f.trip.savedPlaces[0],linkedActivityId:'link'}];
    if(effect==='new owner')f.trip.savedPlaces[0].ownerId='B';
    if(effect==='duplicate')f.trip.savedPlaces.push({id:7,name:''});
    if(effect==='expired route')s.location.href+='#left';
    if(effect==='observer gone')button.isConnected=false;
    f.projected.resume();await pending;
    assert.equal(f.opened.length,effect==='load'?1:0);
    assert.equal(button['aria-busy'],undefined);
  });
}
for(const mode of ['foreign','unrelated','matched','retired','duplicate']){
  test('11 | stored identity for local source marker: '+mode,()=>{
    const f=syntheticView(),s=f.s;
    const place={name:'Park',providerIds:['park'],sourceId:'park'};
    s.providerDetail={place};
    const p=f.trip.savedPlaces[0];
    p.sourceId=mode==='unrelated'?'else':'park';
    f.trip.savedPlaces.push(null);
    if(mode==='foreign')p.tripId='OTHER';
    if(mode==='retired')p.deletedAt='2028-01-01';
    if(mode==='duplicate')f.trip.savedPlaces.push({...p,id:'8'});
    const save=s.providerDetailSave(s.context(),place);
    assert.equal(save.getAttribute('aria-pressed'),String(mode==='matched'));
    if(mode==='matched')assert.match(save.textContent,/הסרה/);
    if(mode==='unrelated')assert.match(save.textContent,/שמירת/);
    if(!['matched','unrelated'].includes(mode)) {
      assert.equal(save.disabled,true);
      assert.doesNotMatch(save.textContent,/הסרה/);
    }
  });
}

async function placesWriter(t,extra={}){
  const savedPlaces=[{id:'7',name:'Museum',tripId:'one',ownerId:'A',...extra}];
  const c=await runtime(t,ledger([trip('one','A',{savedPlaces})]));
  await c.cloud.getTrip('one','A');
  const f=view(), s=f.s;
  c.win.TravelMateNext25Source={snapshot:()=>({tripId:'one',ownerId:'A',userId:'A',epoch:11})};
  s.window=c.win;s.crypto=c.win.crypto;s.document.dispatchEvent=()=>true;s.Event=Event;
  s.location={search:'?id=one&owner=A',href:'https://fixture.invalid/?id=one&owner=A'};
  const scope=s.context(),place=scope.trip.savedPlaces[0],guard=s.itemGuard(scope);
  const fields={date:'2028-02-29',time:'11:00',duration:55,title:'Museum',locationName:'Park'};
  const lineage=c.cloud.currentSessionLease().lineage;
  return {...c,s,scope,guard,place,schedule:()=>s.createPlaceSchedule(scope,place,fields,guard,lineage)};
}
test('65 | a local visit and its undo re-read both owned storage copies',async t=>{
  const x=await placesWriter(t), receipt=await x.schedule();
  assert.ok(receipt.activityId);
  for(const row of [x.disk(),x.backup()]){
    assert.equal(row.savedPlaces[0].linkedActivityId,receipt.activityId);
    assert.equal(row.activities.filter(a=>a.savedPlaceId==='7').length,1);
    assert.equal(row.budget,75);
  }
  await receipt.undo(x.guard);
  for(const row of [x.disk(),x.backup()]){
    assert.equal(row.savedPlaces[0].linkedActivityId,undefined);
    assert.deepEqual(row.activities.map(a=>a.id),['x']);
  }
});
test('65 | under-lock writer refuses a nested foreign place even with an admitted parent trip',async t=>{
  const x=await placesWriter(t,{ownerId:'B'}),before=JSON.stringify(x.disk());
  await assert.rejects(x.schedule(),/PLACE_CHANGED/);
  assert.equal(JSON.stringify(x.disk()),before);
  assert.equal(x.server.writes.length,0);
});

for(const linked of [false,true]) for(const changed of [false,true]) {
  test('12 | single ICS pinned to screen, linked='+linked+' replacement='+changed,async()=>{
    const f=view(),s=f.s, downloads=[];
    const item={id:'visit',savedPlaceId:'7',title:'Park activity',time:'10:00',date:'2028-02-29'};
    if(linked){f.trip.savedPlaces[0].linkedActivityId=item.id;f.trip.activities=[item];}
    else Object.assign(f.trip.savedPlaces[0],{date:item.date,time:item.time});
    const src=read('assets/v121-plan-activity.js'),a=src.indexOf('function deriveCalendarItem('),b=src.indexOf('function calendarRows(',a+1);
    assert.ok(a>0&&b>a);
    vm.runInContext(src.slice(a,b),s);
    s.window.TravelMateActivityPresentation={calendarRecord:s.calendarRecord,singleCalendarControl:s.singleCalendarControl};
    s.window.TravelMateCalendarExportUI={download:event=>downloads.push(event)};
    s.window.TravelMateCalendarExport={eligible:r=>!!r.date&&!!r.time,deriveEvent:async(t,row)=>row};
    s.btn=(text,run)=>{const k=s.document.createElement('button');k.click=run;return k;};
    const container=s.document.createElement('div'),scope=s.context();
    if(changed) {
      if(linked)f.trip.activities=[{...item,time:'23:00'}];
      else f.trip.savedPlaces=[{...f.trip.savedPlaces[0],time:'23:00'}];
    }
    s.itemTools(container,scope,scope.trip.savedPlaces[0]);
    await container.children.find(k=>k.dataset.waveSingleIcs==='').click();
    assert.deepEqual(downloads.map(x=>x.time),changed?[]:['10:00']);
  });
}
