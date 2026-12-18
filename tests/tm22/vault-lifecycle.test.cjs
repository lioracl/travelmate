'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {record,samplePath:path,vaultDisk,vault,pause,until,deferred}=require('./vault-runtime.cjs');
const queue='travelmate-document-cleanup:A';
const eraseOps=ctx=>ctx.history.filter(h=>h.action==='delete'||h.action==='remove');

test('V01 actual row click, durable intent, exact scoped metadata, empty readback, references, matching storage ACK',async()=>{
  const f=await vault(vaultDisk(),{rotate:true});
  await f.erase();
  const filtered=f.history.filter(h=>h.action!=='list');
  assert.deepEqual(filtered.map(h=>h.action),['delete','verify','refs','remove']);
  assert.deepEqual(filtered[0].filters,{id:'doc-1',user_id:'A',storage_path:path,trip_id:'synthetic'});
  assert.deepEqual(filtered[1].filters,filtered[0].filters);
  assert.deepEqual(filtered[2].filters,{user_id:'A',storage_path:path});
  assert.equal(f.disk.metadata.length,0);
  assert.equal(f.disk.objects.has(path),false);
  assert.deepEqual(f.pending(),[]);
  assert.match(f.status(),/נמחק לצמיתות/);
  assert.ok(filtered.every(h=>h.source==='verified'),'the authorized client must own metadata and Storage calls');
});
const uncertain=[
  ['missing payload',{}],
  ['empty list',{data:[]}],
  ['a different path',{data:[{name:path+'-other'}]}],
  ['a different bucket',{data:[{name:path,bucket_id:'other'}]}],
  ['ambiguous list',{data:[{name:path},{name:path}]}],
  ['transport rejection',null],
  ['storage denial',{error:{message:'denied'}}]
];
for(const [label,result]of uncertain)test('V02 '+label+' retains a private cleanup ticket until confirmed after restart',async()=>{
  const disk=vaultDisk(), f=await vault(disk,{remove:async()=>{if(!result)throw Error('lost');return result;}});
  await f.erase();
  assert.equal(f.actions('delete').length,1);
  assert.equal(f.actions('remove').length,1);
  assert.equal(disk.metadata.length,0);
  assert.equal(disk.objects.has(path),true);
  assert.deepEqual(f.pending(),[path]);
  assert.deepEqual(f.pending('B'),[]);
  assert.doesNotMatch(f.status(),/נמחק לצמיתות/);
  const restarted=await vault(disk);
  assert.deepEqual(restarted.pending(),[]);
  assert.equal(restarted.actions('delete').length,0);
  assert.equal(restarted.actions('remove').length,1);
  assert.equal(disk.objects.has(path),false);
});
test('V03 silent loss of the local cleanup ticket prevents any metadata or file deletion',async()=>{
  const f=await vault(vaultDisk(),{dropWrite:k=>k===queue});
  await f.erase();
  assert.deepEqual(eraseOps(f),[]);
  assert.equal(f.disk.metadata.length,1);
  assert.ok(f.disk.objects.has(path));
  assert.doesNotMatch(f.status(),/נמחק לצמיתות/);
});
test('V04 another record references the encrypted object, only the requested metadata is retired',async()=>{
  const f=await vault(vaultDisk([record(),{...record(),id:'keep',trip_id:'different'}]));
  await f.erase();
  assert.equal(f.actions('delete').length,1);
  assert.equal(f.actions('remove').length,0);
  assert.equal(f.disk.metadata[0].id,'keep');
  assert.ok(f.disk.objects.has(path));
});
test('V05 cancellation, foreign owner, foreign trip, path mismatch, traversal and revoked access deny deletion',async()=>{
  const f=await vault();
  await f.erase(record(),false);
  for(const patch of [{user_id:'B'},{trip_id:'other'},{storage_path:'A/other/a.vault'},{storage_path:'A/synthetic/../file'}]) {
    await f.erase({...record(),...patch});
  }
  f.q.accessDenied=true;
  await f.erase();
  assert.deepEqual(eraseOps(f),[]);
  assert.equal(f.disk.metadata.length,1);
  assert.deepEqual(f.pending(),[]);
});
test('V06 a switch during authorization does not use the previous grant',async()=>{
  const f=await vault(), gate=f.hold('access');
  await f.erase();
  await until(()=>gate.entered);
  f.q.switch('B');
  gate.resolve();
  await pause();
  assert.deepEqual(eraseOps(f),[]);
  assert.deepEqual(f.pending('B'),[]);
  assert.ok(f.disk.objects.has(path));
});
test('V07 two simultaneous clicks own only one deletion and one cleanup',async()=>{
  const waiting=deferred(), disk=vaultDisk();
  const f=await vault(disk,{delete:async matches=>{
    await waiting.promise;
    disk.metadata=disk.metadata.filter(row=>!matches.includes(row));
    return {data:null};
  }});
  await Promise.all([f.erase(),f.erase()]);
  const attempts=f.actions('delete').length;
  waiting.resolve();
  await pause();
  assert.equal(attempts,1);
  assert.equal(f.actions('remove').length,1);
  assert.deepEqual(f.pending(),[]);
});
test('V08 current-user switch during verification does not clean another account or publish success',async()=>{
  const gate=deferred(), f=await vault(vaultDisk(),{verify:async()=>{await gate.promise;return {data:[]};}});
  await f.erase();
  assert.equal(f.actions('verify').length,1);
  f.q.switch('B');
  gate.resolve();await pause();
  assert.deepEqual(f.pending(),[path]);
  assert.deepEqual(f.pending('B'),[]);
  assert.equal(f.actions('remove').length,0);
  assert.doesNotMatch(f.status(),/נמחק לצמיתות/);
});
test('V09 ambiguous metadata response preserves encrypted bytes and retries only after an unreferenced read',async()=>{
  const f=await vault(vaultDisk(),{verify:async()=>{throw Error('lost');}});
  await f.erase();
  assert.equal(f.actions('remove').length,0);
  assert.equal(f.disk.objects.has(path),true);
  assert.deepEqual(f.pending(),[path]);
  await f.online();
  assert.equal(f.disk.objects.has(path),false);
  assert.deepEqual(f.pending(),[]);
});
test('V10 a metadata denial never deletes a referenced object on reconnect',async()=>{
  const f=await vault(vaultDisk(),{delete:async()=>({error:{message:'refused'}})});
  await f.erase();
  await f.online();
  assert.equal(f.disk.metadata.length,1);
  assert.equal(f.actions('remove').length,0);
  assert.ok(f.disk.objects.has(path));
  assert.doesNotMatch(f.status(),/נמחק לצמיתות/);
});
test('V11 competing user cleanup and another pending item survive original cleanup completion',async()=>{
  const gate=deferred(), disk=vaultDisk();
  const f=await vault(disk,{remove:async p=>{
    await gate.promise;
    disk.objects.delete(p);
    return {data:[{name:p}]};
  }});
  await f.erase();
  assert.equal(f.actions('remove').length,1);
  disk.local.set(queue,JSON.stringify([path,'A/another/next.vault']));
  disk.local.set('travelmate-document-cleanup:B',JSON.stringify(['B/synthetic/other.vault']));
  gate.resolve();await pause();
  assert.deepEqual(f.pending(),['A/another/next.vault']);
  assert.deepEqual(f.pending('B'),['B/synthetic/other.vault']);
});
test('V12 stale row changes after confirmation cannot redirect the metadata operation',async()=>{
  const f=await vault(), gate=f.hold('access'), row=record();
  await f.erase(row);await until(()=>gate.entered);
  Object.assign(row,{id:'second',storage_path:'A/synthetic/other.vault'});
  gate.resolve();await pause();
  assert.equal(f.actions('delete')[0].filters.id,'doc-1');
  assert.equal(f.actions('remove')[0].path,path);
});
test('V13 reconnect cannot retire a live delete ticket before metadata settles',async()=>{
  const gate=deferred(),disk=vaultDisk();
  const f=await vault(disk,{delete:async()=>{await gate.promise;disk.metadata=[];return {data:null};}});
  await f.erase();
  await f.online();
  assert.equal(f.actions('refs').length,0);
  assert.deepEqual(f.pending(),[path]);
  gate.resolve();await pause();
  assert.equal(f.actions('remove').length,1);
  assert.deepEqual(f.pending(),[]);
});
test('V14 unreadable cleanup journal stays intact and no deletion is attempted',async()=>{
  const disk=vaultDisk();disk.local.set(queue,'{');
  const f=await vault(disk);
  await f.erase();
  assert.deepEqual(eraseOps(f),[]);
  assert.equal(disk.local.get(queue),'{');
});
test('V15 a row retained by another document does not report permanent file removal',async()=>{
  const disk=vaultDisk([record(),{...record(),id:'keep',trip_id:'different'}]);
  const f=await vault(disk);
  await f.erase();
  assert.equal(f.actions('delete').length,1);
  assert.equal(f.actions('remove').length,0);
  assert.doesNotMatch(f.status(),/נמחק לצמיתות/);
  assert.ok(disk.objects.has(path));
});
test('V16 account transition during a pending metadata delete preserves the original owner journal',async()=>{
  const gate=deferred(),disk=vaultDisk();
  const f=await vault(disk,{delete:async()=>{await gate.promise;disk.metadata=[];return {data:null};}});
  await f.erase();
  assert.equal(f.actions('delete').length,1);
  f.q.switch('B');gate.resolve();await pause();
  assert.equal(f.actions('remove').length,0);
  assert.deepEqual(f.pending(),[path]);
  assert.deepEqual(f.pending('B'),[]);
  const again=await vault(disk);
  assert.equal(again.actions('remove').length,1);
  assert.deepEqual(again.pending(),[]);
});
test('V17 concurrent reconnect and cleanup never submit overlapping storage deletes',async()=>{
  const gate=deferred(),disk=vaultDisk();
  const f=await vault(disk,{remove:async p=>{await gate.promise;disk.objects.delete(p);return {data:[{name:p}]};}});
  await f.erase();await Promise.all([f.online(),f.online()]);
  assert.equal(f.actions('remove').length,1);
  gate.resolve();await pause();
  assert.deepEqual(f.pending(),[]);
});
test('V18 committed remove with lost reply cannot trigger repeated deletes or false permanent success',async()=>{
  const disk=vaultDisk();
  const f=await vault(disk,{remove:async p=>{disk.objects.delete(p);throw Error('reply lost');}});
  await f.erase();
  assert.equal(f.actions('remove').length,1);
  assert.deepEqual(f.pending(),[path]);
  assert.equal(disk.objects.has(path),false);
  const next=await vault(disk);
  await next.online();
  assert.equal(next.actions('remove').length,0);
  assert.deepEqual(next.pending(),[path]);
  assert.match(next.status(),/בירור/);
  assert.doesNotMatch(next.status(),/נמחק לצמיתות/);
});
for(const operation of ['delete','verify','refs'])test('V19 '+operation+' cannot continue deletion on new same-user auth',async()=>{
  const wait=deferred(), disk=vaultDisk();
  const f=await vault(disk,{[operation]:async()=>{
    if(operation==='delete')disk.metadata=[];
    await wait.promise;return {data:[]};
  }});
  await f.erase();
  assert.equal(f.actions(operation).length,1);
  f.q.switch('A');
  wait.resolve();await pause();
  if(operation==='delete')assert.equal(f.actions('verify').length,0);
  assert.equal(f.actions('remove').length,0);
  assert.ok(disk.objects.has(path));
  assert.deepEqual(f.pending(),[path]);
});
test('V20 revoked private access during references must prevent the irreversible object removal',async()=>{
  const gate=deferred(), f=await vault(vaultDisk(),{refs:async()=>{await gate.promise;return {data:[]};}});
  await f.erase();assert.equal(f.actions('refs').length,1);
  f.q.accessDenied=true;
  gate.resolve();await pause();
  assert.equal(f.actions('remove').length,0);
  assert.deepEqual(f.pending(),[path]);
  assert.ok(f.disk.objects.has(path));
});
test('V21 a generation change before metadata ACK stops the readback and object cleanup',async()=>{
  let generation=4;
  const gate=deferred(), f=await vault(vaultDisk(),{delete:async(_,disk)=>{disk.metadata=[];await gate.promise;return {data:null};}});
  f.ctx.TravelMateCloud.currentIdentityGeneration=()=>generation;
  await f.erase();assert.equal(f.actions('delete').length,1);
  generation++;gate.resolve();await pause();
  assert.equal(f.actions('verify').length,0);
  assert.equal(f.actions('remove').length,0);
  assert.deepEqual(f.pending(),[path]);
});
for(const [label,reply,expected] of [
  ['present',{data:true,error:null},1],
  ['missing',{data:false,error:null},0],
  ['denied',{data:false,error:{status:403}},0],
  ['malformed',{data:1},0]
])test('V22 storage HEAD '+label+' gates the retry without requiring download',async()=>{
  const disk=vaultDisk();disk.metadata=[];disk.local.set(queue,JSON.stringify([path]));
  const f=await vault(disk,{exists:async()=>reply});
  assert.equal(f.actions('exists').length,1);
  assert.equal(f.actions('download').length,0);
  assert.equal(f.actions('remove').length,expected);
  assert.deepEqual(f.pending(),expected?[]:[path]);
  assert.equal(disk.objects.has(path),!expected);
});
test('V23 an unavailable authorization generation suspends online cleanup without an unhandled rejection',async()=>{
  const f=await vault(), changes=[];
  f.ctx.TravelMateCloud.currentIdentityGeneration=()=>{changes.push('unavailable');throw Error('unavailable');};
  f.disk.local.set(queue,JSON.stringify([path]));
  await f.online();
  assert.ok(changes.length>0);
  assert.deepEqual(eraseOps(f),[]);
  assert.deepEqual(f.pending(),[path]);
});
