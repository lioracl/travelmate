'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const crypto=require('node:crypto');
const {vault,vaultDisk,deferred,until,pause}=require('./vault-runtime.cjs');
const ids=d=>[...d.local].filter(([k])=>k.startsWith('travelmate-document-upload:v1:')).map(([,v])=>JSON.parse(v));
const digest=async blob=>crypto.createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('base64');
const success=/נשמרו בהצלחה/;
const create=options=>vault(vaultDisk([]),options);
const choose=async f=>{await f.select();await f.done();};
function committed(f){
  assert.equal(f.disk.metadata.length,1);
  assert.equal(f.disk.objects.size,1);
  const [record]=f.disk.metadata;
  const [intent]=ids(f.disk);
  assert.equal(intent.state,'committed');
  assert.equal(intent.owner,'A');
  assert.equal(record.storage_path,intent.path);
  assert.equal(record.trip_id,'synthetic');
  assert.equal(record.user_id,'A');
  assert.equal(record.file_name,'synthetic.txt');
  assert.equal(record.file_size,3);
  assert.equal(record.encryption_salt,intent.salt);
  assert.equal(record.encryption_iv,intent.iv);
  assert.equal(f.disk.objects.get(intent.path)?.size,19);
  assert.match(f.status(),success);
}
test('U01 private upload uses the verified client and stores metadata pointing to the actual encrypted bytes',async()=>{
  const f=await create({rotate:true});await choose(f);
  committed(f);
  const [intent]=ids(f.disk);
  assert.equal(await digest(f.disk.objects.get(intent.path)),intent.cipherDigest);
  assert.equal(intent.fileDigest,crypto.createHash('sha256').update(Buffer.from([1,2,3])).digest('base64'));
  assert.ok(f.history.filter(x=>['upload','insert'].includes(x.action)).every(x=>x.source==='verified'));
});
test('U02 overlapping submit during encryption and duplicate re-selection commit one logical document',async()=>{
  const f=await create(),gate=f.hold('encrypt');
  await f.select();
  await until(()=>gate.entered);
  await f.form.emit('submit');
  gate.resolve();await f.done();committed(f);
  await choose(f);committed(f);
  assert.equal(f.actions('upload').length,1);
  assert.equal(f.actions('insert').length,1);
});
test('U03 lost insert ACK with an exact row is verified without duplicate upload or insert',async()=>{
  const f=await create({insert:async(row,d)=>{d.metadata.push({...row,id:'kept'});throw Error('reply lost');}});
  await choose(f);committed(f);
  const again=await vault(f.disk);await choose(again);committed(again);
  assert.equal(again.actions('insert').length+again.actions('upload').length,0);
});
test('U04 uncertain metadata commit retains encrypted bytes and retries only the missing insert after restart',async()=>{
  const f=await create({insert:async()=>{throw Error('transport');}});
  await choose(f);
  assert.equal(ids(f.disk)[0].state,'pending');
  assert.doesNotMatch(f.status(),success);
  assert.equal(f.disk.objects.size,1);
  assert.equal(f.actions('remove').length,0);
  const next=await vault(f.disk);
  await choose(next);committed(next);
  assert.equal(next.actions('upload').length,0);
  assert.equal(next.actions('insert').length,1);
});
test('U05 explicit metadata refusal removes only a confirmed unreferenced object',async()=>{
  const f=await create({insert:async()=>({error:{message:'denied'},status:403})});
  await choose(f);
  assert.equal(f.disk.metadata.length,0);
  assert.equal(f.disk.objects.size,0);
  assert.equal(f.actions('remove').length,1);
  assert.equal(ids(f.disk)[0].state,'aborted');
  assert.deepEqual(f.pending(),[]);
  assert.doesNotMatch(f.status(),success);
});
for(const [label,update]of [
  ['foreign name',{file_name:'different.txt'}],['different encoded length',{file_size:4}],
  ['different IV',{encryption_iv:'different'}],['unencrypted',{encrypted:false}],['unrelated category',{category:'other'}]
])test('U06 a recovered metadata row with '+label+' is not the requested document',async()=>{
  const f=await create({insert:async(row,d)=>{d.metadata.push({...row,...update,id:'inconsistent'});throw Error('transport');}});
  await choose(f);
  assert.doesNotMatch(f.status(),success);
  assert.equal(ids(f.disk)[0].state,'pending');
  const next=await vault(f.disk);
  await choose(next);
  assert.doesNotMatch(next.status(),success);
  assert.equal(next.actions('upload').length+next.actions('insert').length+next.actions('remove').length,0);
  assert.equal(next.disk.metadata.length,1);
  assert.equal(ids(f.disk)[0].state,'pending');
});
test('U07 a nominal insert without a durable row is uncertain and repeatable after restart',async()=>{
  const f=await create({insert:async()=>({status:201,error:null})});
  await choose(f);
  assert.doesNotMatch(f.status(),success);
  assert.equal(ids(f.disk)[0].state,'pending');
  const next=await vault(f.disk);await choose(next);
  committed(next);assert.equal(next.actions('upload').length,0);
});
test('U08 a durable row and different object bytes after restart cannot be accepted as this retry',async()=>{
  const f=await create();
  await choose(f);committed(f);
  const [intent]=ids(f.disk);
  f.disk.objects.set(intent.path,new Blob([new Uint8Array(19)]));
  const again=await vault(f.disk);await choose(again);
  assert.doesNotMatch(again.status(),success);
  assert.equal(again.actions('remove').length+again.actions('insert').length+again.actions('upload').length,0);
});
for(const event of ['user','renewal','revoked'])test('U09 '+event+' between object upload and metadata insert stops the write',async()=>{
  const gate=deferred();
  const f=await create({upload:async path=>{gate.entered=true;await gate.promise;return {data:{path}};}});
  await f.select();await until(()=>gate.entered);
  if(event==='revoked')f.q.accessDenied=true;else f.q.switch(event==='renewal'?'A':'B');
  gate.resolve();await f.done();await pause();
  assert.equal(f.actions('insert').length,0);
  assert.equal(f.disk.metadata.length,0);
  assert.equal(ids(f.disk)[0].state,'pending');
  assert.doesNotMatch(f.status(),success);
  assert.deepEqual(f.pending('B'),[]);
});
test('U10 a rejected private grant before encryption has no network effect',async()=>{
  const f=await create();f.q.accessDenied=true;await choose(f);
  assert.equal(f.calls.encrypted,0);
  assert.equal(f.disk.objects.size+f.disk.metadata.length,0);
  assert.equal(f.actions('upload').length,0);
});
test('U11 lost upload ACK and restart use the same encrypted object and one insert',async()=>{
  const f=await create({upload:async()=>{throw Error('lost');}});
  await choose(f);assert.doesNotMatch(f.status(),success);
  assert.equal(f.disk.objects.size,1);assert.equal(f.disk.metadata.length,0);
  const again=await vault(f.disk);await choose(again);committed(again);
  assert.equal(again.actions('upload').length,0);
  assert.equal(again.actions('insert').length,1);
});
test('U12 a response for a different storage key cannot authorize writing metadata',async()=>{
  const f=await create({upload:async key=>({data:{path:key+'-other'}})});
  await choose(f);
  assert.equal(f.actions('insert').length,0);
  assert.equal(ids(f.disk)[0].state,'pending');
  assert.doesNotMatch(f.status(),success);
});
test('U13 ambiguous duplicate metadata rows cannot confirm a stored file',async()=>{
  const f=await create({insert:async(row,d)=>{d.metadata.push({...row,id:'r1'},{...row,id:'r2'});throw Error('interrupted');}});
  await choose(f);
  assert.doesNotMatch(f.status(),success);
  assert.equal(ids(f.disk)[0].state,'pending');
});
test('U14 loss of access during encryption prevents a subsequent object upload',async()=>{
  const f=await create(),gate=f.hold('encrypt');
  await f.select();await until(()=>gate.entered);
  f.q.accessDenied=true;gate.resolve();await f.done();
  assert.equal(f.actions('upload').length,0);
  assert.equal(f.actions('insert').length,0);
  assert.doesNotMatch(f.status(),success);
});
test('U15 identity rotation during local file selection prevents use of a different session',async()=>{
  const f=await create(),gate=f.hold('read');
  await f.select();await until(()=>gate.entered);
  f.q.switch('A');gate.resolve();await f.done();
  assert.equal(f.actions('upload').length,0);
  assert.equal(f.actions('insert').length,0);
  assert.doesNotMatch(f.status(),success);
});
test('U16 an immediate repeated attempt never consumes an unrelated metadata row after a lost response',async()=>{
  const f=await create({insert:async(row,d)=>{d.metadata.push({...row,id:'changed',note:'other'});throw Error('lost');}});
  await choose(f);await choose(f);
  assert.equal(f.actions('insert').length,1);
  assert.equal(f.actions('upload').length,1);
  assert.doesNotMatch(f.status(),success);
});
for(const [label,response] of [['empty',{}],['null',{data:null,error:null}],['pathless',{data:{},error:null}]]){
  test('U17 '+label+' upload result and no durable object do not start a metadata write',async()=>{
    const disk=vaultDisk([]);
    const f=await vault(disk,{upload:async p=>{disk.objects.delete(p);return response;}});
    await choose(f);
    assert.equal(f.actions('insert').length,0);
    assert.equal(disk.metadata.length,0);assert.equal(disk.objects.size,0);
    assert.doesNotMatch(f.status(),success);
    assert.equal(ids(disk)[0].state,'pending');
    const next=await vault(disk);await choose(next);committed(next);
  });
}
test('U18 committed retry under another key cannot claim a new authenticated save',async()=>{
  const f=await create();await choose(f);committed(f);
  const before=structuredClone(f.disk.metadata);
  const next=await vault(f.disk);next.pass.value='second synthetic key';
  await choose(next);
  assert.doesNotMatch(next.status(),success);
  assert.deepEqual(f.disk.metadata,before);
  assert.equal(next.actions('insert').length+next.actions('upload').length,0);
  next.pass.value='synthetic-original-passphrase';await choose(next);committed(next);
});
test('U19 missing object acknowledgment can be recovered with independently matching encrypted bytes',async()=>{
  const f=await create({upload:async()=>({data:null,error:null})});
  await choose(f);committed(f);
  assert.equal(f.actions('download').length,1);
  assert.equal(f.actions('upload').length,1);
  assert.equal(f.actions('insert').length,1);
});
// Companion of the immutable PR187 assertions with distinct receipt and vault objects.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const sourceRoot=path.resolve(__dirname,'../..');
async function overlappingStorage() {
  const f=await create(), {ctx,q}=f, cloud=ctx.TravelMateCloud;
  Object.defineProperties(f.calls,{
    uploads:{get:()=>f.actions('upload')},
    inserts:{get:()=>f.actions('insert').map(event=>event.record)}
  });
  const client=await cloud.getClient(), payload=new Blob(['synthetic receipt']);
  ctx.crypto.subtle.digest=(...args)=>crypto.webcrypto.subtle.digest(...args);
  const receipt={id:'e',receiptPath:'A/receipts/synthetic/e-e.pdf'};
  const trip={id:'synthetic',ownerId:'A',expenses:[{...receipt}]};
  const foreign={...trip,ownerId:'B',expenses:[]};
  const pending=deferred(), requests=[];
  const from=client.storage.from;
  client.storage.from=bucket=>({...from(bucket),download:async path=>{
    if(path!==receipt.receiptPath)return from(bucket).download(path);
    requests.push({bucket,path});await pending.promise;return {data:payload};
  }});
  cloud.getLocalTripsStrict=()=>[foreign,trip];
  const session=q.user, scope={userId:'A',trip};
  vm.runInContext(fs.readFileSync(path.join(sourceRoot,'assets/budget-expense-service.js'),'utf8'),ctx);
  const service=ctx.TravelMateExpenseService.create({cloud,owned:true,tripId:()=>trip.id,
    experienceContext:()=>scope,experienceIsCurrent:x=>x===scope&&session===q.user,
    activeOwnerId:()=>trip.ownerId});
  const doc=f.hold('read');
  await f.select();
  assert.equal(doc.entered,true);
  const reading=service.receiptBlob(receipt).then(data=>({data}),error=>({error}));
  await until(()=>requests.length===1);
  assert.equal(requests[0].path,receipt.receiptPath);
  return {f,trip,foreign,reading,requests,readReceipt:()=>{pending.resolve();return reading;},release:async()=>{
    pending.resolve();doc.resolve();await f.done();return reading;
  }};
}
for(const mode of ['logout','switch','ABA']) {
  test('U20 companion PR187 | '+mode+' retires the receipt reply and pending vault selection',async()=>{
    const x=await overlappingStorage();
    x.f.q.switch(mode==='logout'?null:'B');
    if (mode==='ABA') x.f.q.switch('A');
    const result=await x.release();
    assert.match(result.error.message,/AUTH_CONTEXT_CHANGED/);
    assert.equal(x.f.calls.uploads.length,0);assert.equal(x.f.calls.inserts.length,0);
    assert.equal(x.foreign.expenses.length,0);assert.equal(x.requests.length,1);
  });
}
for(const key of ['','synthetic second key']) {
  test('U20 companion PR187 | '+(key?'replacing the key':'locking')+' survives a concurrent receipt and completed upload',async()=>{
    const x=await overlappingStorage();
    x.f.pass.value=key;
    const result=await x.release();
    assert.equal(await result.data.text(),'synthetic receipt');
    assert.equal(x.f.calls.uploads.length,1,JSON.stringify(x.f.calls.errors));
    assert.equal(x.f.calls.inserts.length,1);assert.equal(x.f.calls.inserts[0].user_id,'A');
    assert.match(x.f.calls.inserts[0].storage_path,/^A\/synthetic\//);
    assert.equal(x.f.pass.value,key);assert.equal(x.requests.length,1);
    assert.equal(x.trip.expenses[0].receiptPath,x.requests[0].path);
    committed(x.f);
  });
}
test('U21 an explicit selection after a verified permanent delete starts a fresh operation under the new key',async()=>{
  const f=await create();await choose(f);committed(f);
  const [original]=ids(f.disk);
  await f.erase({...f.disk.metadata[0]});
  assert.match(f.status(),/נמחק לצמיתות/);
  assert.equal(f.disk.objects.size+f.disk.metadata.length,0);
  const next=await vault(f.disk);next.pass.value='approved different key';
  await choose(next);
  assert.equal(next.actions('upload').length,1);
  assert.equal(next.actions('insert').length,1);
  assert.match(next.status(),success);
  const [first,second]=ids(next.disk);
  assert.equal(first.state,'aborted');assert.equal(second.state,'committed');
  assert.notEqual(second.path,original.path);
  assert.equal(next.disk.metadata[0]?.storage_path,second.path);
  assert.equal(await digest(next.disk.objects.get(second.path)),second.cipherDigest);
});
