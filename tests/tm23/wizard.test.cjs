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
