'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const {createRequire} = require('node:module');
const {runtime, ledger, trip, pause, read} = require('../tm22/runtime.cjs');

// Reuse the TM21 synthetic DOM. Its submit/close handlers are from the current home.js.
const fixture = read('tests/tm21-date-route.test.js');
const split = fixture.indexOf('for (const kind of ');
assert.ok(split > 0);
const root = path.dirname(require.resolve('../tm21-date-route.test.js'));
const openEditor = vm.runInNewContext(fixture.slice(0, split) + '\nopenEditor',
  {__dirname:root, require:createRequire(path.join(root,'tm21-date-route.test.js'))});

function owner(cloud, row, candidate) {
  const home = read('assets/home.js');
  function part(start,stop) {
    const a=home.indexOf(start), b=home.indexOf(stop,a+start.length);
    assert.ok(a>=0 && b>a,start);
    return home.slice(a,b);
  }
  const env = {
    window:{TravelMateCloud:cloud, addEventListener(){}}, document:{addEventListener(){}},
    location:{href:'https://test.invalid/?screen=22'}, candidate,
    closeAccountModal(){}, hydrateCachedTrips(){}, sessionGeneration:3, storageUnavailable:false,
    renderedTrips:new Map([[JSON.stringify(['one','A']), row]])
  };
  vm.runInNewContext([
    part('var cloud = window.TravelMateCloud;', 'var reconcileCreationSession ='),
    part('function daysBetween(', '\n'),
    part('function isHomeDemonstration(', 'function stopDemoAuthentication('),
    part('function homeTripKey(', 'function tripFromHomeCard('),
    part('async function saveHomeTripChange(', "document.addEventListener('click', async function (event)"),
    part('window.TravelMateHomeOwner = Object.freeze({',"window.addEventListener('travelmate:profile-change'")
  ].join('\n'),env,{filename:'assets/home.js'});
  env.currentSession={user:{id:'A'}};
  return (fields,values) => env.window.TravelMateHomeOwner.update('one', fields, {
    userId:'A', generation:cloud.currentIdentityGeneration(), values, isCurrent:()=>true
  });
}

for (const mode of ['start','end']) test('22 | a stale '+mode+' edit cannot silently combine with the other changed endpoint', async t=>{
  const newer=mode==='start'?{end:'2028-03-03',days:5}:{start:'2028-02-27',days:5};
  const server=ledger([trip('one','A',newer)]);
  const c=await runtime(t,server), row=await c.cloud.getTrip('one','A');
  const save=owner(c.cloud,row);
  const fields=mode==='start'?{start:'2028-02-29'}:{end:'2028-03-01'};
  await assert.rejects(save(fields,trip()),/TRIP_EDIT_CONFLICT/);
  assert.equal(c.server.writes.length,0);
  for(const k of ['start','end','days'])assert.equal(c.disk()[k],row[k]);
});

test('22 | dates stay independent of another field and retain adjacent data under the real lock',async t=>{
  const server=ledger([trip('one','A',{description:'new',budget:0})]);
  const c=await runtime(t,server), row=await c.cloud.getTrip('one','A');
  const save=owner(c.cloud,row);
  await save({start:'2028-02-29'},trip());
  assert.equal(c.server.writes.length,1);
  for(const d of [c.server.get().doc,c.disk(),c.backup()]){
    assert.deepEqual([d.start,d.end,d.days,d.description,d.budget],['2028-02-29','2028-03-02',3,'new',0]);
  }
});

for(const bad of ['','2028-02-30','bad','2028-02-28T00:00:00Z','2027-02-29']) {
  test('22 | invalid civil date never admitted into the candidate store: '+JSON.stringify(bad), async t=>{
    const c=await runtime(t);
    const writes=[];
    const save=owner(c.cloud,trip(),{bind(){return{};},verify(){},async edit(row,delta){
      writes.push({...delta});return {remote:'CONFIRMED',trip:{...row,...delta}};
    }});
    await assert.rejects(save({start:bad},trip()),/INVALID_TRIP_DATES/);
    assert.deepEqual(writes,[]);
  });
  test('21 | invalid date stays in the dialog, announces error and never writes: '+JSON.stringify(bad), async ()=>{
    const h=openEditor({previewOnly:true});
    const {start,end}=h.dialog.editor.elements;
    start.value=bad;end.value='2028-03-02';
    await h.submit();
    assert.equal(h.writes.length,0);
    assert.equal(h.dialog.isConnected,true);
    assert.equal(start.value,bad);
    assert.match(h.dialog.error.textContent,/תאריך|תאריכ/);
    start.value='2028-02-29';
    await h.submit();
    assert.deepEqual(Array.from(h.writes,d=>d.days),[3]);
  });
}

test('21 | a pending date save freezes exactly the submitted pair until a rejection, then allows one retry',async()=>{
  const gate=pause(),h=openEditor();
  let n=0;
  const edit=h.window.TravelMateCloud.editOwnedHomeFields;
  h.window.TravelMateCloud.editOwnedHomeFields=async(...args)=>{
    if(++n===1){await gate.wait();return {saved:false};}
    return edit(...args);
  };
  const {start,end}=h.dialog.editor.elements;
  const saving=h.submit();await gate.started;
  try {
    assert.deepEqual([start.disabled,end.disabled,h.dialog.save.disabled],[true,true,true]);
    await h.submit();assert.equal(n,1);
  } finally {gate.resume();await saving;}
  assert.deepEqual([start.disabled,end.disabled,h.dialog.save.disabled],[false,false,false]);
  assert.equal(h.dialog.isConnected,true);
  assert.match(h.dialog.error.textContent,/שמירת|נשמר/);
  assert.equal(h.writes.length,0);
  start.value='2028-03-25';
  await h.submit();
  assert.equal(h.writes.length,1);
  assert.equal(h.writes[0].start,start.value);
  assert.equal(h.dialog.isConnected,false);
});

test('21 | a switched user cannot reopen a second editor from a retained card',()=>{
  const h=openEditor();
  h.switchTo('B');
  h.openAnother();
  assert.equal(h.dialog.isConnected,false);
  assert.equal(h.notices(),1);
  assert.equal(h.calls.length,0);
});

for(const [start,end,days] of [
  ['2024-02-29','2024-02-29',1], ['2028-02-01','2028-03-31',60],
  ['2028-02-01','2028-04-01',null], ['2028-03-26','2028-03-25',null]
]) test('21 | inclusive range '+start+'..'+end, async()=>{
  const h=openEditor({previewOnly:true});
  h.dialog.editor.elements.start.value=start;
  h.dialog.editor.elements.end.value=end;
  await h.submit();
  if(days===null){
    assert.equal(h.writes.length,0);
    assert.ok(h.dialog.error.textContent);
    assert.equal(h.dialog.isConnected,true);
  } else {
    assert.equal(h.writes.length,1);
    assert.equal(h.writes[0].days,days);
  }
});

test('21 | archiving alone preserves old unparseable dates, rather than repairing them silently',async t=>{
  const base=trip('one','A',{start:'2028-02-30',end:'2028-03-02',days:4,isActive:true});
  const c=await runtime(t,ledger([base])), row=await c.cloud.getTrip('one','A');
  const updated=await owner(c.cloud,row)({isActive:false},{isActive:true});
  assert.equal(c.server.writes.length,1);
  for(const d of [updated,c.server.get().doc,c.disk(),c.backup()]){
    assert.deepEqual([d.start,d.end,d.days,d.isActive],[base.start,base.end,4,false]);
  }
});

// Exercise native date field events and the calendar together, including the handoff to 04.
function datePicker(){
  const code=read('assets/home.js');
  function part(a,b){const i=code.indexOf(a), j=code.indexOf(b,i+1);assert.ok(i>=0&&j>i);return code.slice(i,j);}
  function target(){
    return {
      value:'',textContent:'',disabled:false, dataset:{}, listeners:{},hidden:false,
      addEventListener(k,f){this.listeners[k]=f;},removeAttribute(k){delete this[k];},
      setAttribute(k,v){this[k]=String(v);},focus(){env.document.activeElement=this;},
      emit(type){this.listeners[type]({target:this});}
    };
  }
  const panel=target(), selectors=new Map(), handed=[];
  const field=k=>panel.querySelector('[data-wizard-dates-'+k+']');
  panel.querySelector=k=>{if(!selectors.has(k))selectors.set(k,target());return selectors.get(k);};
  const env={
    datesPanel:panel, preferencesPanel:{}, document:{visibilityState:'visible'},window:{},
    creationModal:{classList:{contains:()=>true},dispatchEvent:event=>{handed.push(event.detail);}},
    wizardStage:'dates',wizardDraftIdentity:()=>({active:true}),cloud:{currentUserId:()=>"A"},
    creationGeneration:()=>2,currentSession:{user:{id:"A"}},creation:null,creationPresentation:2,preferencesRevision:0,
    draftOwner:'A',draftGeneration:2, destinationStep02B:{destination:()=>({city:'Tokyo',country:'JP'})},
    passDestination02BToExistingForm:()=>true,advanceWizardStep(){},showPreferencesStep04(){},
    form:{elements:{start:{},end:{}}},CustomEvent:class{constructor(k,x){this.detail=x.detail;}},
    Date:class extends Date{constructor(...args){super(...(args.length?args:[new Date(2028,1,4,12).getTime()]));}}
  };
  vm.runInNewContext([
    part('function validWizardDate03(', '// Dates 03 state end'),
    part('function localDateString(', '\n'),
    part('function wizardDatesCurrent(', 'function wizardPreferencesActive('),
    part('function renderWizardDuration(', 'function showSummaryStep05('),
    'var datesStep03=createDatesStep03({owner:()=>draftOwner,generation:()=>draftGeneration});',
    part('var pendingDateFields =', 'function expiredWizardRange('),
    'renderDatesStep03("open");'
  ].join('\n'),env,{filename:'assets/home.js'});
  function set(name,value){const f=field(name);f.value=value;f.emit('input');f.emit('change');}
  function click(selector,date){const n=target();n.dataset.wizardDate=date;n.closest=q=>q===selector?n:null;panel.listeners.click({target:n});}
  return {field,set,handed,day:d=>click('[data-wizard-date]',d),
    next:()=>click('[data-wizard-dates-continue]'),month:()=>click('[data-wizard-dates-next]')};
}

for (const [fieldName,bad] of [['departure',''],['departure','2028-02-03'],['return','2028-02-09'],['return','2028-04-30']]) {
  test('03 | calendar after invalid '+fieldName+' '+bad+' must never reuse an invisible date',()=>{
    const p=datePicker();
    p.set('departure','2028-02-10');
    p.set(fieldName,bad);
    p.next();assert.equal(p.handed.length,0);
    assert.equal(p.field('continue').disabled,true);
    assert.equal(p.field(fieldName).value,bad);
    assert.ok(p.field('status').textContent);
    assert.equal(p.field('departure')['aria-invalid'],'true');
    assert.doesNotMatch(p.field('calendar').innerHTML,/aria-pressed="true"/);
    p.day('2028-02-15');
    assert.equal(p.field('departure').value,'2028-02-15');
    assert.equal(p.field('return').value,'');
    assert.equal(p.field('continue').disabled,true);
    assert.equal(p.field('duration').textContent,'—');
    p.next();assert.equal(p.handed.length,0);
    p.day('2028-02-19');
    assert.equal(p.field('continue').disabled,false);
    assert.equal(p.field('return')['aria-invalid'],undefined);
    p.next();
    assert.equal(p.handed.length,1);
    assert.deepEqual({...p.handed[0]}, {city:'Tokyo',country:'JP',start:'2028-02-15',end:'2028-02-19',
      days:5,flexible:false,owner:'A',generation:2});
  });
}
test('03 | a valid visible start can still be combined with a cross-month calendar end',()=>{
  const p=datePicker();
  p.set('departure','2028-02-29');p.month();p.day('2028-03-01');p.next();
  assert.equal(p.handed.length,1);
  assert.equal(p.handed[0].days,2);
});
test('03 | explicit field repair and same-day selection retain one inclusive day',()=>{
  const p=datePicker();
  p.set('departure','2028-02-15');p.set('return','2028-02-09');p.set('return','2028-02-15');
  p.next();
  assert.equal(p.handed.length,1);assert.equal(p.handed[0].days,1);
  assert.equal(p.field('duration').textContent,'1 יום');
});

function tripDialog(id='modal-day'){
 const frames=[],trace=[],openDialogs=new Set(),scope={};
 const doc={activeElement:null,contains:n=>n.connected!==false,querySelectorAll:()=>Array.from(openDialogs),
   querySelector:()=>Array.from(openDialogs)[0]};
 const model={document:doc,window:{},requestAnimationFrame:f=>frames.push(f),
  CustomEvent:class {constructor(type){this.type=type;}}};
 const src=read('assets/app.js'),begin=src.indexOf('var lastModalTrigger=null;'),end=src.indexOf('function showDayToast',begin);
 assert.ok(begin>0&&end>begin);vm.runInNewContext(src.slice(begin,end),model);
 function control(name){
  return {name,connected:true,offsetParent:{},tabIndex:0,focus(){doc.activeElement=this;trace.push(name);},
    closest(q){return this.blocked&&q.includes('inert')?{}:null;},matches:q=>false};
 }
 const opener=control('open'),a=control('first'),b=control('last'),modal={id,connected:true,
  contains:n=>modal.fields.includes(n),querySelectorAll:()=>modal.fields,querySelector:()=>null,
  fields:[a,b],classList:{contains:()=>openDialogs.has(modal),remove:()=>openDialogs.delete(modal)},
  dispatchEvent(){scope.visibility?.();}};
 function open(button=opener){
  model.lastModalTrigger=button;openDialogs.add(modal);model.notifyDestinationModal(modal);model.focusModal(modal);
 }
 function press(shiftKey){
  let stopped=false;model.trapGenericModalFocus({key:'Tab',shiftKey,preventDefault(){stopped=true;}});
  assert.equal(stopped,true);
 }
 Object.assign(scope,{doc,modal,a,b,trace,opener,control,open,press,routeTab:model.trapGenericModalFocus,close:model.closeModal,frame:()=>frames.shift()?.()});
 return scope;
}
for(const id of ['modal-day','modal-map','modal-destination']){
 test('F1 • '+id+' opening, reverse and forward Tab, closing restores one trigger',()=>{
  const f=tripDialog(id);
  f.open();f.frame();f.press(true);f.press(false);f.close();f.close();
  assert.deepEqual(f.trace,['first','last','first','open']);
 });
 test('F1 • '+id+' a closed dialog cannot reclaim focus on the next frame',()=>{
  const f=tripDialog(id);
  f.open();f.close();f.frame();
  assert.deepEqual(f.trace,['open']);
 });
 test('F1 • '+id+' uses a replacement field when the initial target retires before paint',()=>{
  const f=tripDialog(id);f.open();f.a.connected=false;f.modal.fields=[f.b];f.frame();
  assert.deepEqual(f.trace,['last']);
 });
 test('F1 • '+id+' preserves a selection the user already made before the animation frame',()=>{
  const f=tripDialog(id);
  f.open();f.b.focus();f.frame();
  assert.deepEqual(f.trace,['last']);
 });
 test('F1 • '+id+' reopening the same node does not inherit an old focus request',()=>{
  const f=tripDialog(id);
  f.open();f.close();f.open(f.control('new'));f.frame();
  assert.deepEqual(f.trace,['open']);
  f.frame();f.close();assert.deepEqual(f.trace,['open','first','new']);
 });
 test('F1 • '+id+' an opener made inert by a new layer cannot reclaim focus',()=>{
  const f=tripDialog(id);f.open();f.frame();f.opener.blocked=true;f.close();assert.deepEqual(f.trace,['first']);
 });
}
test('F1 • close callbacks cannot clear or steal the new wizard opener',()=>{
 const f=tripDialog('modal-destination');f.open();f.frame();
 f.visibility=()=>{f.visibility=null;f.open(f.control('new'));};
 f.close();f.doc.activeElement=null;f.frame();f.close();
 assert.deepEqual(f.trace,['first','first','new']);
});

test('F1 • foreground dialog keeps focus through background paint, Tab and close',()=>{
 const f=tripDialog('modal-destination');
 f.open();
 const control=f.control('front'),front={contains:()=>false,getClientRects:()=>[{}]};
 control.closest=k=>k.includes('aria-modal')?front:null;control.focus();f.frame();
 let trapped=false;
 // Keyboard routing and close of the background view must defer to the front dialog.
 f.routeTab({key:'Tab',shiftKey:true,preventDefault(){trapped=true;}});
 f.close();assert.equal(trapped,false);assert.deepEqual(f.trace,['front']);
});
test('F1 • an already hidden dialog does not block the opener on close',()=>{
 const f=tripDialog('modal-destination');f.open();f.frame();
 f.a.closest=q=>q.includes('aria-modal')?{getClientRects:()=>[]}:null;
 f.close();assert.deepEqual(f.trace,['first','open']);
});

test('03 | keyboard month navigation stays inside the four-digit calendar and recovers',()=>{
  const p=datePicker();
  p.set('departure','9999-12-31');
  assert.equal(p.field('next').disabled,true);
  p.month();
  assert.match(p.field('month').textContent,/9999/);
  assert.equal(p.field('departure').value,'9999-12-31');
  p.set('departure','2028-02-29');
  assert.equal(p.field('next').disabled,false);
  p.month();
  assert.match(p.field('month').textContent,/2028/);
});

test('05 | confirm civil years before creation even across New Year and leap day',()=>{
  const code=read('assets/home.js');
  const facts=vm.runInNewContext(code.slice(code.indexOf('function summaryFacts05('),code.indexOf('// Summary 05 state end'))+'\nsummaryFacts05');
  const dates=(start,end)=>facts({dates:{start,end},destination:{},preferences:{}}).dates;
  assert.match(dates('2028-02-29','2028-02-29'),/29.*2028/);
  assert.match(dates('2028-12-31','2029-01-01'),/31.*2028.*1.*2029/);
  assert.match(dates('2029-03-10','2029-03-24'),/10.*24.*2029/);
});
