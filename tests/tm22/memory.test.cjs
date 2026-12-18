'use strict';
// Only the surrounding browser DOM and the synthetic transport are supplied.
// The memory view, private account, TripStore, Cloud Sync and locks execute their normal code.
const test=require('node:test');
const assert=require('node:assert/strict');
const {runtime,ledger,trip,copy}=require('./runtime.cjs');
const advance=()=>new Promise(r=>setImmediate(r));
const pause=async()=>{for(let i=0;i<12;i++)await advance();};
const memory=(id,attachments=[])=>({id,attachments,note:'text-'+id,date:'2026-12-18T12:23:07Z'});
const privateFile={storagePath:'A/one/private',cloud:true};
const key='travelmate-experience:A:one:memories';
async function boot(t,memories,extra={}){
  const c=await runtime(t,ledger([trip('one','A',{memories,expenses:[{id:'keep',currency:'EUR',amount:10}],...extra})]));
  const from=await c.cloud.getTrip('one','A'),win=c.win;
  assert.equal(from.memories.length,memories.length);
  const request=c.nav.locks.request;
  c.nav.locks.request=(name,opt,action)=>typeof opt==='function'?request(name,{},opt):request(name,opt,action);
  c.nav.onLine=false;
  const controls={},toasts=[],calls=[];
  const node=()=>({style:{},dataset:{},classList:{toggle(){},contains(){return false;}},
    querySelector:select,querySelectorAll:()=>[],appendChild(){},setAttribute(){},remove(){},addEventListener(){}});
  const list=node();
  let buttons=[];
  Object.defineProperty(list,'innerHTML',{set(html){buttons=[...html.matchAll(/data-memory-delete="([^"]*)"/g)].map(m=>({dataset:{memoryDelete:m[1]}}));}});
  list.querySelectorAll=k=>k==='[data-memory-delete]'?buttons:[];
  function select(k){return controls[k]||null;}
  const body=node();body.dataset.tripView='memories';body.appendChild=n=>toasts.push(n.textContent);
  Object.assign(controls,{'.content':node(),'#budget[data-v121-budget-route]':node(),'[data-memory-list]':list,
    '[data-album-form]':{url:{}},'[data-memory-form]':{attachments:{}},'[data-summary-refresh]':node(),'[data-summary-ai]':node(),'[data-summary-copy]':node()});
  const location={hash:'',search:'?id=one&owner=A',pathname:'/trip/custom/index.html',href:'http://127.0.0.1/trip/custom/index.html?id=one&owner=A'};
  Object.assign(win,{URLSearchParams,location,confirm:()=>true,travelMateTripReady:Promise.resolve(copy(from)),
    document:{body,querySelector:select,querySelectorAll:()=>[],getElementById:()=>null,createElement:()=>node()},
    TravelMateNext25Source:{snapshot:()=>({userId:'A',ownerId:'A',tripId:'one',epoch:1})}});
  const original=win.TravelMateTripStore;
  win.TravelMateTripStore={...original,saveTripFields(...args){calls.push({fields:[...args[2]],draft:copy(args[0])});return original.saveTripFields(...args);}};
  c.load('assets/currency-metadata.js');c.load('assets/trip-experience.js');await pause();
  assert.equal(buttons.length,memories.length,'view rendered from canonical rows');
  return {...c,toasts,calls,from,buttons:()=>buttons,
    async click(id){const control=buttons.find(x=>x.dataset.memoryDelete===String(id));assert.ok(control?.onclick);control.onclick();await pause();}};
}
test('M01 an ambiguous memory ID never removes a second row with a private attachment',async t=>{
  const c=await boot(t,[memory('m'),memory('m',[privateFile])]);
  await c.click('m');
  assert.equal(c.calls.length,0);
  assert.equal(c.disk().memories.length,2);
  assert.deepEqual(c.disk().memories[1].attachments,[privateFile]);
});
test('M02 canonical and text-equivalent numeric IDs are ambiguous and preserved',async t=>{
  const c=await boot(t,[memory(7),memory('7')]);
  await c.click(7);
  assert.equal(c.calls.length,0);
  assert.equal(c.disk().memories.length,2);
});
test('M03 no attachment retirement takes place without durable reference proof',async t=>{
  const c=await boot(t,[memory('m',[privateFile]),memory('n',[{local:true,localKey:'A:secret'}])]);
  await c.click('m');await c.click('n');
  assert.equal(c.calls.length,0);
  assert.equal(c.disk().memories.length,2);
  assert.equal(c.toasts.length,2);
});
test('M04 one unique text-only shared row is removed offline without saving unrelated budget fields',async t=>{
  const c=await boot(t,[memory('m'),memory('n',[privateFile])]);
  const before=c.disk();
  await c.click('m');
  assert.equal(c.calls.length,1);
  assert.deepEqual(c.disk().memories,[before.memories[1]]);
  assert.deepEqual(c.backup().memories,c.disk().memories);
  assert.deepEqual(c.disk().expenses,before.expenses);
  assert.equal(c.disk().budget,before.budget);
  assert.deepEqual(c.calls[0].fields,['memories']);
});
test('M05 deletion preserves all pre-existing fields including absence of financial settings',async t=>{
  const c=await boot(t,[memory('m')]);
  const before=c.disk();await c.click('m');
  const saved=c.disk();
  assert.equal(saved.memories.length,0);
  for(const field of ['budget','budgetFx','budgetCategories','currencyFee','expenses','photoAlbumUrl','budgetSpecified','secondaryCurrency','budgetUnlimited']){
    assert.equal(Object.hasOwn(saved,field),Object.hasOwn(before,field),field);
    assert.deepEqual(saved[field],before[field],field);
  }
});
test('M06 stale view cannot retire an updated canonical memory with a new attachment',async t=>{
  const c=await boot(t,[memory('m')]);
  const saved=await c.store.saveTripFields({...copy(c.from),memories:[memory('m',[privateFile])]},
    c.from,['memories'],{userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000});
  assert.ok(saved);
  await c.click('m');
  assert.deepEqual(c.disk().memories[0].attachments,[privateFile]);
});
test('M07 stale delete control cannot mutate data for another user',async t=>{
  const c=await boot(t,[memory('m')]);
  const old=c.buttons()[0],before=c.backup();
  await c.switchTo('B');old.onclick();await pause();
  assert.equal(c.calls.length,0);
  assert.equal(c.backup('one','A','A').memories.length,before.memories.length);
  assert.equal(c.disk('one','B'),undefined);
});
test('M08 an unavailable save cannot publish local removal or lose a retry',async t=>{
  const c=await boot(t,[memory('m')]);
  const real=c.win.TravelMateTripStore.saveTripFields;
  c.win.TravelMateTripStore.saveTripFields=async()=>{throw Error('persist denied');};
  await c.click('m');
  assert.equal(c.disk().memories.length,1);
  assert.equal(c.toasts.length,1);
  c.win.TravelMateTripStore.saveTripFields=real;
  await c.click('m');
  assert.equal(c.disk().memories.length,0);
});
test('M09 owner text survives a canonical refresh, is never published and remains separately removable',async t=>{
  const c=await boot(t,[memory('m'),memory('k')]),local=c.win.TravelMateLocalTextMemories;
  const scope={userId:'A',tripId:'one',epoch:1,generation:c.cloud.currentIdentityGeneration()};
  await local.add(scope,'  זיכרון מקומי  ',()=>true);
  const [mine]=local.read(scope);
  assert.equal(mine.note,'זיכרון מקומי');
  await c.click('m');
  assert.equal(local.read(scope)[0].id,mine.id);
  assert.equal(c.disk().memories.length,1);
  assert.equal(c.disk().memories[0].id,'k');
  assert.ok(!JSON.stringify(c.backup()).includes(mine.id));
  await local.remove(scope,mine.id,()=>true);
  assert.equal(local.read(scope).length,0);
  assert.equal(JSON.parse(c.storage.get(key))[0].id,'k');
});
test('M10 local text rejects stale identity, revoked view and missing locks without touching the mirror',async t=>{
  const c=await boot(t,[]), local=c.win.TravelMateLocalTextMemories;
  const scope={userId:'A',tripId:'one',epoch:1,generation:c.cloud.currentIdentityGeneration()};
  const before=c.storage.get(key);
  for(const patch of [{generation:scope.generation+1},{tripId:'two'},{userId:'B'},{epoch:2}]){
    await assert.rejects(local.add({...scope,...patch},'no',()=>true),/LOCAL_MEMORY_UNAVAILABLE/);
  }
  await assert.rejects(local.add(scope,'no',()=>false),/LOCAL_MEMORY_UNAVAILABLE/);
  c.nav.locks=undefined;
  await assert.rejects(local.add(scope,'no',()=>true),/LOCAL_MEMORY_UNAVAILABLE/);
  assert.equal(c.storage.get(key),before);
});
test('M11 saving a memory must not overwrite the separate budget mode mirror or its previous absence',async t=>{
  for(const prior of [undefined,'true']){
    const c=await boot(t,[memory('m')]);
    const mode='travelmate-experience:A:one:budget-unlimited';
    if(prior!==undefined)c.storage.set(mode,prior);
    else c.storage.delete(mode);
    await c.click('m');
    assert.equal(c.disk().memories.length,0);
    assert.equal(c.storage.get(mode),prior);
  }
});
